import { errorCategory } from '../common/error-category';
import { isPassiveImageMimeType } from './file-content-policy';
import { Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateBucketCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
  type CreateMultipartUploadCommandOutput,
  type GetObjectCommandOutput,
  type HeadObjectCommandOutput,
  type ListObjectsV2CommandOutput,
  type ListPartsCommandOutput,
  type UploadPartCommandOutput,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import type { Readable } from 'node:stream';
import { ObjectSizeMismatchError } from './object-size-mismatch.error';
import { DeadlineExceededError, withDeadline } from './object-storage-deadline';
import { ObjectStorageTimeoutError } from './object-storage-timeout.error';
import { objectStorageErrorDetails } from './object-storage-error';
import {
  executeObjectReadWithRetry,
  isRetryableObjectReadError,
} from './object-storage-read-retry';

export type CompletedMultipartPart = { ETag: string; PartNumber: number };
const FILE_VIEW_BROWSER_CACHE_SECONDS = 3300;

/**
 * Every object-storage call is bounded.
 *
 * `send()` resolves once response headers arrive, so these deadlines bound the
 * "request never answers" failure that used to hang a request (and the upload
 * permit it held) indefinitely. They do not bound a legitimately long body
 * transfer: streamed reads are handed back as a `Readable` and streamed to the
 * client, and `UploadPart` is bounded by its own upload allowance.
 */
const READ_DEADLINE_MS = 15_000;
const METADATA_DEADLINE_MS = 10_000;
// Streamed parts include the client's own uplink time, so the deadline matches
// nginx's 600s client body timeout instead of the buffered-upload deadline.
const STREAMED_PART_DEADLINE_MS = 600_000;
const COMPLETE_DEADLINE_MS = 30_000;
const UPLOAD_DEADLINE_MS = 120_000;
// A server-side copy moves the whole object, so it gets a transfer-sized
// allowance instead of the metadata deadline.
const COPY_DEADLINE_MS = 300_000;

/**
 * A single deadline hit is a blip; repeated hits mean the pooled connections
 * themselves are unusable, so the client is rebuilt before the next call.
 */
const RECYCLE_AFTER_CONSECUTIVE_TIMEOUTS = 2;

@Injectable()
export class ObjectStorageGateway {
  private readonly logger = new Logger(ObjectStorageGateway.name);
  private readonly readinessClient: S3Client;
  private readonly publicClient: S3Client;
  private readonly hasPublicEndpoint: boolean;
  private readonly bucket: string;
  private readonly region: string;
  private readonly forcePathStyle: boolean;
  private readonly internalEndpoint: string;
  private readonly credentials: { accessKeyId: string; secretAccessKey: string };
  private bucketEnsured: Promise<void> | null = null;
  private consecutiveTimeouts = 0;
  private internalClient: S3Client;

  constructor(config: ConfigService) {
    this.bucket = config.getOrThrow<string>('S3_BUCKET');
    this.region = config.getOrThrow<string>('S3_REGION');
    this.forcePathStyle = config.get<boolean>('S3_FORCE_PATH_STYLE') ?? true;
    this.internalEndpoint = config.getOrThrow<string>('S3_ENDPOINT');
    this.credentials = {
      accessKeyId: config.getOrThrow<string>('S3_ACCESS_KEY_ID'),
      secretAccessKey: config.getOrThrow<string>('S3_SECRET_ACCESS_KEY'),
    };
    this.internalClient = this.createClient(this.internalEndpoint);
    this.readinessClient = new S3Client({
      region: this.region,
      endpoint: this.internalEndpoint,
      forcePathStyle: this.forcePathStyle,
      credentials: this.credentials,
      maxAttempts: 1,
      requestHandler: new NodeHttpHandler({
        connectionTimeout: 1_000,
        requestTimeout: 1_500,
        throwOnRequestTimeout: true,
      }),
    });
    const publicEndpoint = config.get<string>('S3_PUBLIC_ENDPOINT')?.trim();
    this.hasPublicEndpoint = Boolean(publicEndpoint);
    // Always its own instance: signing must keep working after the internal
    // client is recycled, and a destroyed client cannot be shared.
    this.publicClient = this.createClient(publicEndpoint || this.internalEndpoint);
  }

  /**
   * `connectionTimeout` is the only handler-level bound left on purpose:
   * `requestTimeout` counts the body, so it would abort a legitimately long
   * streamed download. Per-call deadlines are applied in `send()` instead.
   */
  private createClient(endpoint: string): S3Client {
    return new S3Client({
      region: this.region,
      endpoint,
      forcePathStyle: this.forcePathStyle,
      credentials: this.credentials,
      requestHandler: new NodeHttpHandler({ connectionTimeout: 5_000 }),
    });
  }

  async put(storageKey: string, body: Buffer, mimeType: string): Promise<void> {
    await this.ensureBucket();
    await this.send(
      'PutObject',
      new PutObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        Body: body,
        ContentType: mimeType,
        ContentLength: body.length,
      }),
      UPLOAD_DEADLINE_MS,
    );
  }

  async copy(sourceKey: string, destinationKey: string): Promise<void> {
    await this.ensureBucket();
    const copySource = [this.bucket, ...sourceKey.split('/')]
      .map((segment) => encodeURIComponent(segment))
      .join('/');
    await this.send(
      'CopyObject',
      new CopyObjectCommand({
        Bucket: this.bucket,
        Key: destinationKey,
        CopySource: copySource,
      }),
      COPY_DEADLINE_MS,
    );
  }

  async checkReady(): Promise<void> {
    await this.readinessClient.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }

  async delete(storageKey: string): Promise<boolean> {
    try {
      await this.send(
        'DeleteObject',
        new DeleteObjectCommand({ Bucket: this.bucket, Key: storageKey }),
        METADATA_DEADLINE_MS,
      );
      return true;
    } catch (error) {
      this.logger.warn(
        's3_delete_failed',
        JSON.stringify({ errorType: errorCategory(error) }),
      );
      return false;
    }
  }

  async get(
    storageKey: string,
    options?: { range?: string; ifNoneMatch?: string },
  ): Promise<{
    mimeType: string;
    stream: Readable;
    contentLength: number;
    contentRange?: string;
    etag?: string;
    lastModified?: Date;
  }> {
    const startedAt = performance.now();
    let object;
    try {
      object = await executeObjectReadWithRetry(
        () =>
          this.send<GetObjectCommandOutput>(
            'GetObject',
            new GetObjectCommand({
              Bucket: this.bucket,
              Key: storageKey,
              Range: options?.range,
              IfNoneMatch: options?.ifNoneMatch,
            }),
            READ_DEADLINE_MS,
          ),
        {
          onRetry: (error, delayMs) => {
            this.logger.warn(
              'object_storage_read_retry',
              JSON.stringify({
                ...objectStorageErrorDetails(
                  'GetObject',
                  error,
                  performance.now() - startedAt,
                ),
                applicationAttempt: 2,
                applicationRetryDelayMs: delayMs,
              }),
            );
          },
        },
      );
    } catch (error) {
      if (isRetryableObjectReadError(error)) {
        throw new ServiceUnavailableException('对象存储暂时不可用，请稍后重试。');
      }
      throw error;
    }
    if (!object.Body) throw new NotFoundException('S3 object not found.');
    return {
      mimeType: object.ContentType ?? 'application/octet-stream',
      stream: object.Body as Readable,
      contentLength: object.ContentLength ?? 0,
      contentRange: object.ContentRange,
      etag: object.ETag,
      lastModified: object.LastModified,
    };
  }

  async exists(storageKey: string): Promise<boolean> {
    try {
      // Existence checks go through the bounded path as well: an unbounded
      // HeadObject could hang upload finalization or artifact listings exactly
      // like the reads that started the original incident.
      await this.send(
        'HeadObject',
        new HeadObjectCommand({ Bucket: this.bucket, Key: storageKey }),
        METADATA_DEADLINE_MS,
        { shouldLogFailure: (error) => !this.isNotFoundError(error) },
      );
      return true;
    } catch (error) {
      if (this.isNotFoundError(error)) return false;
      throw error;
    }
  }

  private isNotFoundError(error: unknown): boolean {
    const awsError = error as Error & { name?: string; $metadata?: { httpStatusCode?: number } };
    return (
      awsError?.name === 'NotFound' ||
      awsError?.name === 'NoSuchKey' ||
      awsError?.$metadata?.httpStatusCode === 404
    );
  }

  /** One paginated listing replaces an existence round trip per object. */
  async listKeys(prefix: string): Promise<string[]> {
    const keys: string[] = [];
    let continuationToken: string | undefined;
    do {
      const page = await this.send<ListObjectsV2CommandOutput>(
        'ListObjectsV2',
        new ListObjectsV2Command({
          Bucket: this.bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
        METADATA_DEADLINE_MS,
      );
      for (const object of page.Contents ?? []) {
        if (object.Key) keys.push(object.Key);
      }
      continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
      if (!continuationToken) break;
      // A runaway prefix must not stall a request; callers treat truncation as unknown.
      if (keys.length >= 10_000) {
        throw new Error('Object listing exceeded the safety limit.');
      }
    } while (continuationToken);
    return keys;
  }

  isPublicEndpointConfigured(): boolean {
    return this.hasPublicEndpoint;
  }

  createViewUrl(storageKey: string, mimeType: string, expiresInSeconds = 3600): Promise<string> {
    return getSignedUrl(
      this.publicClient,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        ResponseContentType: mimeType,
        ResponseContentDisposition: isPassiveImageMimeType(mimeType) ? 'inline' : 'attachment',
        ResponseCacheControl: `private, max-age=${Math.min(FILE_VIEW_BROWSER_CACHE_SECONDS, Math.max(0, expiresInSeconds - 60))}`,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  createDownloadUrl(
    storageKey: string,
    mimeType: string,
    originalName: string,
    expiresInSeconds = 3600,
  ): Promise<string> {
    const asciiFallback =
      originalName.replace(/[^\x20-\x7E]+/g, '_').replace(/["\\]/g, '_') || 'download';
    const encoded = encodeURIComponent(originalName)
      .replace(/['()]/g, (character) => `%${character.charCodeAt(0).toString(16).toUpperCase()}`)
      .replace(/\*/g, '%2A');
    return getSignedUrl(
      this.publicClient,
      new GetObjectCommand({
        Bucket: this.bucket,
        Key: storageKey,
        ResponseContentType: mimeType,
        ResponseContentDisposition: `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encoded}`,
      }),
      { expiresIn: expiresInSeconds },
    );
  }

  async assertSize(storageKey: string, expectedSize: number): Promise<void> {
    const result = await this.send<HeadObjectCommandOutput>(
      'HeadObject',
      new HeadObjectCommand({ Bucket: this.bucket, Key: storageKey }),
      METADATA_DEADLINE_MS,
    );
    if (result.ContentLength === undefined) {
      throw new ObjectSizeMismatchError(expectedSize, null);
    }
    if (result.ContentLength !== expectedSize) {
      throw new ObjectSizeMismatchError(expectedSize, result.ContentLength);
    }
  }

  async initiateMultipart(storageKey: string, mimeType: string): Promise<{ uploadId: string }> {
    await this.ensureBucket();
    const result = await this.send<CreateMultipartUploadCommandOutput>(
      'CreateMultipartUpload',
      new CreateMultipartUploadCommand({
        Bucket: this.bucket,
        Key: storageKey,
        ContentType: mimeType,
      }),
      METADATA_DEADLINE_MS,
    );
    if (!result.UploadId) throw new ServiceUnavailableException('对象存储未返回上传会话。');
    return { uploadId: result.UploadId };
  }

  async uploadPart(
    storageKey: string,
    uploadId: string,
    partNumber: number,
    body: Readable | Buffer,
    contentLength: number,
  ): Promise<CompletedMultipartPart> {
    const result = await this.send<UploadPartCommandOutput>(
      'UploadPart',
      new UploadPartCommand({
        Bucket: this.bucket,
        Key: storageKey,
        UploadId: uploadId,
        PartNumber: partNumber,
        Body: body,
        ContentLength: contentLength,
      }),
      STREAMED_PART_DEADLINE_MS,
    );
    if (!result.ETag) throw new ServiceUnavailableException('对象存储未返回上传分片 ETag。');
    return { ETag: result.ETag.replace(/^"+|"+$/g, ''), PartNumber: partNumber };
  }

  async completeMultipart(
    storageKey: string,
    uploadId: string,
    parts: CompletedMultipartPart[],
  ): Promise<void> {
    await this.send(
      'CompleteMultipartUpload',
      new CompleteMultipartUploadCommand({
        Bucket: this.bucket,
        Key: storageKey,
        UploadId: uploadId,
        MultipartUpload: {
          Parts: [...parts]
            .sort((left, right) => left.PartNumber - right.PartNumber)
            .map((part) => ({ ETag: part.ETag, PartNumber: part.PartNumber })),
        },
      }),
      COMPLETE_DEADLINE_MS,
    );
  }

  async abortMultipart(storageKey: string, uploadId: string): Promise<void> {
    await this.send(
      'AbortMultipartUpload',
      new AbortMultipartUploadCommand({ Bucket: this.bucket, Key: storageKey, UploadId: uploadId }),
      METADATA_DEADLINE_MS,
    );
  }

  async listParts(
    storageKey: string,
    uploadId: string,
  ): Promise<Array<{ PartNumber: number; ETag: string; Size: number }>> {
    const result = await this.send<ListPartsCommandOutput>(
      'ListParts',
      new ListPartsCommand({ Bucket: this.bucket, Key: storageKey, UploadId: uploadId }),
      METADATA_DEADLINE_MS,
    );
    return (result.Parts ?? []).map((part) => ({
      PartNumber: part.PartNumber!,
      ETag: (part.ETag ?? '').replace(/^"+|"+$/g, ''),
      Size: part.Size ?? 0,
    }));
  }

  private async ensureBucket(): Promise<void> {
    if (this.bucketEnsured) return this.bucketEnsured;
    this.bucketEnsured = (async () => {
      try {
        await this.send(
          'HeadBucket',
          new HeadBucketCommand({ Bucket: this.bucket }),
          METADATA_DEADLINE_MS,
        );
      } catch (error) {
        const awsError = error as Error & {
          name?: string;
          $metadata?: { httpStatusCode?: number };
        };
        if (awsError.name !== 'NotFound' && awsError.$metadata?.httpStatusCode !== 404) {
          this.bucketEnsured = null;
          throw error;
        }
        try {
          await this.send(
            'CreateBucket',
            new CreateBucketCommand({ Bucket: this.bucket }),
            METADATA_DEADLINE_MS,
          );
        } catch (createError) {
          this.bucketEnsured = null;
          throw createError;
        }
      }
    })();
    return this.bucketEnsured;
  }

  /**
   * Single choke point for every object-storage call.
   *
   * It does three things no call site should have to repeat: bound the wait,
   * report failures with enough detail to diagnose them, and rebuild the
   * client once deadlines stop being isolated incidents. An unbounded await
   * here is what once wedged file serving and the upload permit.
   */
  private async send<T = unknown>(
    operation: string,
    command: object,
    deadlineMs: number,
    options?: { shouldLogFailure?: (error: unknown) => boolean },
  ): Promise<T> {
    const client = this.internalClient;
    const startedAt = performance.now();
    try {
      const dispatch = client.send.bind(client) as (
        payload: object,
        options: { abortSignal: AbortSignal },
      ) => Promise<T>;
      const result = await withDeadline(
        (signal) => dispatch(command, { abortSignal: signal }),
        deadlineMs,
      );
      this.consecutiveTimeouts = 0;
      return result;
    } catch (error) {
      const durationMs = performance.now() - startedAt;
      if (!(error instanceof DeadlineExceededError)) {
        const shouldLog = options?.shouldLogFailure ? options.shouldLogFailure(error) : true;
        if (shouldLog) {
          this.logger.warn(
            'object_storage_operation_failed',
            JSON.stringify(objectStorageErrorDetails(operation, error, durationMs)),
          );
        }
        throw error;
      }
      this.logger.warn(
        'object_storage_operation_timed_out',
        JSON.stringify({
          ...objectStorageErrorDetails(operation, error.cause ?? error, durationMs),
          deadlineMs,
          consecutiveTimeouts: this.consecutiveTimeouts + 1,
        }),
      );
      if (++this.consecutiveTimeouts >= RECYCLE_AFTER_CONSECUTIVE_TIMEOUTS) {
        this.recycleClient(client);
      }
      throw new ObjectStorageTimeoutError(operation, deadlineMs, {
        cause: error.cause instanceof Error ? error.cause : undefined,
      });
    }
  }

  /**
   * Drops the pooled connections that produced the timeouts. The next call
   * builds a fresh client, so recovery never depends on an operator restarting
   * the container.
   */
  private recycleClient(used: S3Client): void {
    if (this.internalClient !== used) return;
    this.consecutiveTimeouts = 0;
    this.internalClient = this.createClient(this.internalEndpoint);
    this.bucketEnsured = null;
    this.logger.warn('object_storage_client_recycled', JSON.stringify({ reason: 'deadlines' }));
    try {
      used.destroy();
    } catch {
      // The replacement is already installed; a failed teardown must not mask
      // the timeout the caller is about to receive.
    }
  }
}
