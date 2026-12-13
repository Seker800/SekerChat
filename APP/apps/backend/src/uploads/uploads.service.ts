import { UploadSessions } from './upload-sessions';
import { assertPartSize, parseCompletionParts } from './multipart-parts';
import { UploadAssembly } from './upload-assembly';
import { AlbumUploadInspection } from '../album/album-upload-inspection';
import { createChatAttachment } from '../files/chat-attachment-upload';
import { completeSubscriptionAttachment } from '../subscriptions/subscription-upload';
import { validateAlbumUpload, createAlbumMedia } from '../album/album-upload';
import { createDriveUpload, validateDriveUpload } from '../drive/drive-upload';
import type { Readable } from 'node:stream';
import { WorkQueueSignals } from '../work-queues/work-queue-signals.service';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  Optional,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  Prisma,
  SubscriptionAttachmentStatus,
  SubscriptionAttachmentUsage,
  SubscriptionPostStatus,
  UploadKind,
  UploadSessionStatus,
} from '@prisma/client';
import { ArtifactRepository } from '../artifacts/artifact.repository';
import { ArtifactStorageService } from '../artifacts/artifact-storage.service';
import { ArtifactWorkflowService } from '../artifacts/artifact-workflow.service';
import { FilesService } from '../files/files.service';
import { previewJobForImage } from '../files/file-preview-state';
import { PrismaService } from '../prisma/prisma.service';
import { FileUploadConfigService } from '../system-config/file-upload-config.service';
import { PermissionService } from '../system-config/permission.service';
import {
  assertSubscriptionAttachmentAllowed,
  isSubscriptionManagerRole,
} from '../subscriptions/subscription-policy';
import { SubscriptionStorageService } from '../subscriptions/subscription-storage.service';
import {
  uploadSessionSelect,
  type FinalizedUploadResult,
  type UploadSessionRecord,
} from './upload-session.types';
import { InitiateUploadDto } from './dto/initiate-upload.dto';
import { MAX_FINALIZATION_ATTEMPTS, UPLOAD_PART_SIZE_BYTES } from './upload-limits';
import { AlbumStorageService, type StoredThumbnails } from '../album/album-storage.service';
import { AlbumRealtimePublisher } from '../album/album-realtime-publisher.service';
import { DriveQuotaService } from '../drive/drive-quota.service';
import { DriveService } from '../drive/drive.service';
import { DriveStorageService } from '../drive/drive-storage.service';
import { AlbumVideoService } from '../album/album-video.service';
import { UploadSessionAlreadyFinalizedError } from './upload-session.types';
import { presentUploadSession } from './upload-session.presenter';
import {
  presentAlbumPhoto,
  presentArtifact,
  presentChatAttachment,
  presentSubscriptionAttachment,
  type TransactionResult,
} from './upload-result.presenter';

type UploadMetadata = {
  subscriptionSha256: string | null;
  albumSha256: string | null;
  videoMetadata: { width: number; height: number; durationMs: number } | null;
  imageDimensions: { width: number; height: number } | null;
  albumThumbnail: StoredThumbnails | null;
};

const BUILT_IN_UPLOAD_KINDS = new Set<UploadKind>([
  UploadKind.CHAT_ATTACHMENT,
  UploadKind.ARTIFACT,
  UploadKind.SUBSCRIPTION_ATTACHMENT,
  UploadKind.ALBUM_PHOTO,
  UploadKind.DRIVE_FILE,
]);

@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);
  private readonly artifactMaxUploadBytes = 10n * 1024n * 1024n * 1024n;

  private readonly sessions: UploadSessions;
  private readonly assembly: UploadAssembly;
  private readonly albumInspection: AlbumUploadInspection;
  constructor(
    private readonly prismaService: PrismaService,
    private readonly filesService: FilesService,
    private readonly artifactRepository: ArtifactRepository,
    private readonly artifactStorageService: ArtifactStorageService,
    private readonly artifactWorkflowService: ArtifactWorkflowService,
    private readonly fileUploadConfigService: FileUploadConfigService,
    private readonly permissionService: PermissionService,
    private readonly subscriptionStorageService: SubscriptionStorageService,
    private readonly albumStorageService: AlbumStorageService,
    albumVideoService: AlbumVideoService,
    private readonly driveService: DriveService,
    private readonly driveStorageService: DriveStorageService,
    private readonly driveQuotaService: DriveQuotaService,
    @Optional() private readonly workSignals?: WorkQueueSignals,
    @Optional() private readonly realtime?: AlbumRealtimePublisher,
  ) {
    this.sessions = new UploadSessions(prismaService);
    this.assembly = new UploadAssembly(prismaService, filesService);
    this.albumInspection = new AlbumUploadInspection(albumStorageService, albumVideoService);
  }

  async initiateUpload(userId: string, dto: InitiateUploadDto) {
    if (!BUILT_IN_UPLOAD_KINDS.has(dto.kind)) {
      throw new ServiceUnavailableException('上传目标暂时不可用。');
    }
    if (dto.kind === UploadKind.DRIVE_FILE) return this.initiateDriveUpload(userId, dto);
    if (dto.kind === UploadKind.ALBUM_PHOTO) return this.initiateAlbumUpload(userId, dto);
    if (dto.kind === UploadKind.SUBSCRIPTION_ATTACHMENT) {
      return this.initiateSubscriptionUpload(userId, dto);
    }
    if (!dto.groupId) {
      throw new BadRequestException('群组上传必须提供 groupId。');
    }
    const group = await this.getWritableGroupOrThrow(dto.groupId, userId, dto.kind);
    const normalizedOriginalName = this.normalizeOriginalName(dto.fileName);
    const sizeBigInt = BigInt(dto.size);
    await this.assertUploadAllowed(dto.kind, sizeBigInt);

    const objectKey =
      dto.kind === UploadKind.CHAT_ATTACHMENT
        ? this.filesService.buildDirectUploadStorageKey(group.id, normalizedOriginalName)
        : this.artifactStorageService.buildStorageKey(
            group.id,
            this.resolveArtifactStoredName(normalizedOriginalName),
          );

    return this.startSession({
      kind: dto.kind,
      originalName: normalizedOriginalName,
      mimeType: dto.mimeType || 'application/octet-stream',
      size: sizeBigInt,
      objectKey,
      uploaderId: userId,
      groupId: group.id,
    });
  }

  private async initiateAlbumUpload(userId: string, dto: InitiateUploadDto) {
    if (dto.groupId || dto.postId) throw new BadRequestException('相册照片不能绑定群组或文章。');
    const mimeType = validateAlbumUpload(dto);
    const originalName = this.normalizeOriginalName(dto.fileName);
    const objectKey = this.albumStorageService.buildStorageKey();
    return this.startSession({
      kind: UploadKind.ALBUM_PHOTO,
      originalName,
      mimeType,
      size: BigInt(dto.size),
      objectKey,
      uploaderId: userId,
    });
  }

  private async initiateDriveUpload(userId: string, dto: InitiateUploadDto) {
    if (dto.groupId || dto.postId) {
      throw new BadRequestException('网盘上传不能绑定群组或文章。');
    }
    const sizeBigInt = BigInt(dto.size);
    const originalName = this.normalizeOriginalName(dto.fileName);
    validateDriveUpload(originalName, sizeBigInt);
    const parentId = dto.driveParentId?.trim() || null;
    await this.driveService.assertUploadTarget(userId, parentId);
    // Fail before any byte moves; finalization repeats this under a lock.
    await this.driveQuotaService.assertCanAdd(userId, sizeBigInt);

    const mimeType = dto.mimeType || 'application/octet-stream';
    const objectKey = this.driveStorageService.buildStorageKey(userId, originalName);
    return this.startSession({
      kind: UploadKind.DRIVE_FILE,
      originalName,
      mimeType,
      size: sizeBigInt,
      objectKey,
      uploaderId: userId,
      driveParentId: parentId,
    });
  }

  private async initiateSubscriptionUpload(userId: string, dto: InitiateUploadDto) {
    if (!dto.postId) {
      throw new BadRequestException('文章附件上传必须提供 postId。');
    }
    if (dto.groupId) {
      throw new BadRequestException('文章附件不能绑定群组。');
    }

    const [user, post] = await Promise.all([
      this.prismaService.user.findUnique({
        where: { id: userId },
        select: { role: true },
      }),
      this.prismaService.subscriptionPost.findUnique({
        where: { id: dto.postId },
        select: { id: true, status: true },
      }),
    ]);
    if (!user) {
      throw new ForbiddenException('用户不存在。');
    }
    if (!isSubscriptionManagerRole(user.role)) {
      throw new ForbiddenException('仅管理员可以管理文章。');
    }
    await this.permissionService.assertPermission(user.role, 'manage_subscription_posts');
    if (
      !post ||
      (post.status !== SubscriptionPostStatus.DRAFT &&
        post.status !== SubscriptionPostStatus.PUBLISHED)
    ) {
      throw new BadRequestException('只能向文章草稿或已发布文章上传附件。');
    }

    const normalizedOriginalName = this.normalizeOriginalName(dto.fileName);
    const sizeBigInt = BigInt(dto.size);
    const maxBytes = BigInt(await this.fileUploadConfigService.getSubscriptionAttachmentMaxBytes());
    assertSubscriptionAttachmentAllowed({
      attachmentCount: 0,
      sizeBytes: sizeBigInt,
      maxBytes,
    });

    const mimeType = dto.mimeType || 'application/octet-stream';
    const usage = dto.subscriptionUsage ?? SubscriptionAttachmentUsage.DOWNLOADABLE_FILE;
    if (usage === SubscriptionAttachmentUsage.INLINE_IMAGE && !mimeType.startsWith('image/')) {
      throw new BadRequestException('正文插图必须是图片文件。');
    }
    const objectKey = this.subscriptionStorageService.buildStorageKey(
      post.id,
      normalizedOriginalName,
    );
    return this.startMultipart(objectKey, mimeType, (uploadId) => {
      return this.prismaService.$transaction(async (transaction) => {
        await transaction.$queryRaw(
          Prisma.sql`SELECT "id" FROM "SubscriptionPost" WHERE "id" = ${post.id} FOR UPDATE`,
        );
        const lockedPost = await transaction.subscriptionPost.findUnique({
          where: { id: post.id },
          select: { status: true },
        });
        if (
          !lockedPost ||
          (lockedPost.status !== SubscriptionPostStatus.DRAFT &&
            lockedPost.status !== SubscriptionPostStatus.PUBLISHED)
        ) {
          throw new BadRequestException('只能向文章草稿或已发布文章上传附件。');
        }
        const attachmentCount = await transaction.subscriptionAttachment.count({
          where: { postId: post.id },
        });
        assertSubscriptionAttachmentAllowed({
          attachmentCount,
          sizeBytes: sizeBigInt,
          maxBytes,
        });

        const attachment = await transaction.subscriptionAttachment.create({
          data: {
            postId: post.id,
            uploaderId: userId,
            status: SubscriptionAttachmentStatus.UPLOADING,
            usage,
            storageKey: objectKey,
            originalName: normalizedOriginalName,
            mimeType,
            size: sizeBigInt,
          },
          select: { id: true },
        });
        return transaction.uploadSession.create({
          data: {
            kind: UploadKind.SUBSCRIPTION_ATTACHMENT,
            originalName: normalizedOriginalName,
            mimeType,
            size: sizeBigInt,
            objectKey,
            multipartUploadId: uploadId,
            uploaderId: userId,
            subscriptionAttachmentId: attachment.id,
          },
          select: uploadSessionSelect,
        });
      });
    });
  }

  private startSession(data: Omit<Prisma.UploadSessionUncheckedCreateInput, 'multipartUploadId'>) {
    return this.startMultipart(data.objectKey, data.mimeType, (multipartUploadId) =>
      this.prismaService.uploadSession.create({
        data: { ...data, multipartUploadId },
        select: uploadSessionSelect,
      }),
    );
  }

  private async startMultipart(
    objectKey: string,
    mimeType: string,
    persist: (uploadId: string) => Promise<UploadSessionRecord>,
  ) {
    const { uploadId } = await this.filesService.initiateMultipartUpload(objectKey, mimeType);
    try {
      return presentUploadSession(await persist(uploadId));
    } catch (error) {
      try {
        await this.filesService.abortMultipartUpload(objectKey, uploadId);
      } catch (abortError) {
        this.logger.error(
          'multipart_abort_failed_after_session_create_error',
          abortError instanceof Error ? abortError.name : 'Unknown',
        );
      }
      throw error;
    }
  }

  async uploadPart(
    userId: string,
    sessionId: string,
    partNumber: number,
    body: Readable,
    contentLength: number,
  ) {
    if (!Number.isSafeInteger(contentLength) || contentLength <= 0) {
      throw new BadRequestException('上传分片不能为空。');
    }

    const session = await this.sessions.getActiveSessionOrThrow(sessionId, userId);
    assertPartSize(session.size, partNumber, contentLength);
    const completed = await this.filesService.uploadMultipartPart(
      session.objectKey,
      session.multipartUploadId,
      partNumber,
      body,
      contentLength,
    );

    return {
      uploadSessionId: session.id,
      partNumber: completed.PartNumber,
      etag: completed.ETag,
    };
  }

  async completeUpload(
    userId: string,
    sessionId: string,
    parts: Array<{ partNumber: number; etag: string }>,
  ): Promise<FinalizedUploadResult> {
    const session = await this.sessions.getCompletableSessionOrThrow(sessionId, userId);
    if (session.status === UploadSessionStatus.COMPLETED) {
      return this.getFinalizedUploadResult(session);
    }
    // Terminal failures also stop here: the assembled object may already be
    // gone, so retrying would fail on object storage instead of telling the
    // client to start a fresh upload.
    if (
      session.status === UploadSessionStatus.FAILED &&
      session.finalizationAttempts >= MAX_FINALIZATION_ATTEMPTS
    ) {
      throw new NotFoundException({
        code: 'UPLOAD_SESSION_ENDED',
        message: '上传会话已结束，请重新上传。',
      });
    }
    if (!BUILT_IN_UPLOAD_KINDS.has(session.kind)) {
      throw new ServiceUnavailableException('上传目标暂时不可用。');
    }
    await this.assembly.prepare(session, parts);
    let metadata: UploadMetadata;
    try {
      metadata = await this.inspectUpload(session);
    } catch (error) {
      await this.recordFailure(session, error);
      throw error;
    }

    let txResult: TransactionResult;
    try {
      txResult = await this.finalizeUploadTransaction(session, metadata);
    } catch (error) {
      await this.albumInspection.discard(session.id, metadata.albumThumbnail);
      if (error instanceof UploadSessionAlreadyFinalizedError) {
        this.logger.log(
          'complete_duplicate_returned_existing_result',
          JSON.stringify({ sessionId: session.id }),
        );
        const finalizedSession = await this.sessions.getSessionOrThrow(
          session.id,
          session.uploaderId,
        );
        if (finalizedSession.status !== UploadSessionStatus.COMPLETED) {
          throw new BadRequestException('上传会话已结束或状态已改变，请刷新。');
        }
        return this.getFinalizedUploadResult(finalizedSession);
      }

      await this.recordFailure(session, error);
      throw error;
    }
    return this.afterCommit(session, txResult, metadata.albumThumbnail);
  }

  private async inspectUpload(session: UploadSessionRecord): Promise<UploadMetadata> {
    const base = {
      albumSha256: null,
      videoMetadata: null,
      imageDimensions: null,
      albumThumbnail: null,
      subscriptionSha256: null,
    };
    if (session.kind === UploadKind.ALBUM_PHOTO) {
      return {
        ...base,
        ...(await this.albumInspection.inspect(session.objectKey, session.mimeType)),
      };
    }
    if (session.kind === UploadKind.SUBSCRIPTION_ATTACHMENT) {
      return {
        ...base,
        subscriptionSha256: await this.subscriptionStorageService.computeSha256(session.objectKey),
      };
    }
    return base;
  }

  private async recordFailure(session: UploadSessionRecord, error: unknown) {
    // Retryable failures keep the assembled object so a later recovery pass
    // can finalize it without forcing another upload.
    const isPermanentFailure = error instanceof BadRequestException;
    try {
      const updated = await this.prismaService.uploadSession.updateMany({
        where: {
          id: session.id,
          finalizationAttempts: { lt: MAX_FINALIZATION_ATTEMPTS },
          status: {
            in: [UploadSessionStatus.ASSEMBLED, UploadSessionStatus.FAILED],
          },
        },
        data: {
          status: UploadSessionStatus.FAILED,
          finalizationAttempts: isPermanentFailure ? MAX_FINALIZATION_ATTEMPTS : { increment: 1 },
          lastError: error instanceof Error ? error.message.slice(0, 2000) : 'Unknown',
        },
      });
      if (!updated.count) return;
    } catch (statusError) {
      this.logger.error(
        'upload_finalization_status_update_failed',
        JSON.stringify({
          sessionId: session.id,
          error: statusError instanceof Error ? statusError.name : 'Unknown',
        }),
      );
      return;
    }
    if (isPermanentFailure && session.kind === UploadKind.DRIVE_FILE) {
      // No recovery pass will ever use an assembled object whose drive
      // finalization failed permanently (quota, deleted target folder, …).
      // Drop it now instead of leaving it for the 7-day sweep.
      await this.cleanupUnusedObject(session);
    }
  }

  private async cleanupUnusedObject(session: UploadSessionRecord) {
    try {
      if (await this.filesService.deleteS3Object(session.objectKey)) {
        await this.prismaService.uploadSession.update({
          where: { id: session.id },
          data: { objectCleanupPending: false },
        });
        return;
      }
    } catch {
      // The scheduled sweep can retry cleanup. Never turn a committed write into a failed response.
    }
    this.logger.warn('upload_cleanup_deferred', JSON.stringify({ sessionId: session.id }));
  }

  private async afterCommit(
    session: UploadSessionRecord,
    txResult: TransactionResult,
    albumThumbnail: StoredThumbnails | null,
  ): Promise<FinalizedUploadResult> {
    if (txResult.kind === UploadKind.CHAT_ATTACHMENT && previewJobForImage(session.mimeType))
      this.workSignals?.notify('file-preview');
    if (txResult.kind === UploadKind.ALBUM_PHOTO) {
      this.workSignals?.notify('album-media');
      if (!txResult.duplicate && txResult.photo.revision !== undefined) {
        try {
          this.realtime?.publishRevision(txResult.photo.revision, 'content');
        } catch {
          this.logger.warn(
            'album_revision_notification_failed',
            JSON.stringify({ sessionId: session.id }),
          );
        }
      }
    }

    if (txResult.kind === UploadKind.CHAT_ATTACHMENT) {
      return presentChatAttachment(txResult.createdFileObject, this.filesService);
    }
    if (txResult.kind === UploadKind.SUBSCRIPTION_ATTACHMENT) {
      return presentSubscriptionAttachment(txResult.attachment);
    }

    if (txResult.kind === UploadKind.ALBUM_PHOTO) {
      const photo = txResult.photo;
      if (txResult.duplicate) {
        await this.albumInspection.discard(session.id, albumThumbnail);
        await this.cleanupUnusedObject(session);
      }
      return presentAlbumPhoto(
        photo,
        session.mimeType,
        txResult.duplicate,
        this.albumStorageService,
      );
    }

    if (txResult.kind === UploadKind.DRIVE_FILE) {
      return {
        kind: UploadKind.DRIVE_FILE,
        file: this.driveService.toUploadFileView(txResult.file),
      } satisfies FinalizedUploadResult;
    }

    return presentArtifact(txResult.createdArtifact, this.artifactStorageService);
  }

  private async finalizeUploadTransaction(
    session: UploadSessionRecord,
    context: UploadMetadata,
  ): Promise<TransactionResult> {
    return this.prismaService.$transaction(async (transaction) => {
      // Optimistic lock: one request owns finalization at a time. A failed
      // transaction rolls this state change back to ASSEMBLED/FAILED.
      const updated = await transaction.uploadSession.updateMany({
        where: {
          id: session.id,
          finalizationAttempts: { lt: MAX_FINALIZATION_ATTEMPTS },
          status: {
            in: [UploadSessionStatus.ASSEMBLED, UploadSessionStatus.FAILED],
          },
        },
        data: {
          status: UploadSessionStatus.FINALIZING,
          finalizationStartedAt: new Date(),
          finalizationAttempts: { increment: 1 },
          lastError: null,
        },
      });

      if (updated.count === 0) {
        throw new UploadSessionAlreadyFinalizedError();
      }

      const result = await this.writeUploadTarget(transaction, session, context);
      await transaction.uploadSession.update({
        where: { id: session.id },
        data: {
          status: UploadSessionStatus.COMPLETED,
          completedAt: new Date(),
          lastError: null,
          ...(result.kind === UploadKind.ALBUM_PHOTO
            ? {
                albumPhotoId: result.photo.id,
                objectCleanupPending: result.duplicate,
              }
            : {}),
        },
      });
      return result;
    });
  }

  private async writeUploadTarget(
    transaction: Prisma.TransactionClient,
    session: UploadSessionRecord,
    context: UploadMetadata,
  ): Promise<TransactionResult> {
    const kind = session.kind;
    switch (kind) {
      case UploadKind.CHAT_ATTACHMENT:
        return {
          kind,
          createdFileObject: await createChatAttachment(
            transaction,
            session,
            context.imageDimensions,
          ),
        };
      case UploadKind.SUBSCRIPTION_ATTACHMENT:
        return {
          kind,
          attachment: await completeSubscriptionAttachment(
            transaction,
            session,
            context.subscriptionSha256,
          ),
        };
      case UploadKind.ALBUM_PHOTO:
        return { kind, ...(await createAlbumMedia(transaction, session, context)) };
      case UploadKind.DRIVE_FILE: {
        return { kind, file: await createDriveUpload(this.driveService, transaction, session) };
      }

      case UploadKind.ARTIFACT:
        return this.writeArtifact(transaction, session);
    }
    throw new ServiceUnavailableException('上传目标暂时不可用。');
  }

  private async writeArtifact(
    transaction: Prisma.TransactionClient,
    session: UploadSessionRecord,
  ): Promise<TransactionResult> {
    if (!session.groupId) throw new BadRequestException('产出上传缺少群组。');
    const groupId = session.groupId;
    const existingArtifacts = await this.artifactRepository.listByGroupAscending(
      groupId,
      transaction,
    );
    const storedName = this.resolveArtifactStoredName(
      session.originalName,
      existingArtifacts.map((item) => item.storedName),
    );
    const created = await this.artifactRepository.create(
      {
        groupId,
        uploaderId: session.uploaderId,
        originalName: session.originalName,
        storedName,
        relativePath: this.artifactStorageService.serializeStorageKey(session.objectKey),
        mimeType: session.mimeType,
        size: session.size,
      },
      transaction,
    );

    await this.artifactWorkflowService.prepareArtifactUploaded(
      groupId,
      session.uploaderId,
      session.originalName,
      transaction,
    );

    return {
      kind: UploadKind.ARTIFACT,
      createdArtifact: created,
    };
  }

  async abortUpload(userId: string, sessionId: string) {
    const session = await this.sessions.getAbortSessionOrThrow(sessionId, userId);
    if (session.status === UploadSessionStatus.ABORTED) {
      return {
        uploadSessionId: session.id,
        aborted: true,
      };
    }
    if (session.status !== UploadSessionStatus.INITIATED) {
      throw new BadRequestException('已组装或完成的上传不能中止。');
    }

    await this.filesService.abortMultipartUpload(session.objectKey, session.multipartUploadId);
    await this.prismaService.$transaction(async (transaction) => {
      const updated = await transaction.uploadSession.updateMany({
        where: {
          id: session.id,
          status: UploadSessionStatus.INITIATED,
        },
        data: {
          status: UploadSessionStatus.ABORTED,
          abortedAt: new Date(),
        },
      });
      if (updated.count === 0) {
        throw new BadRequestException('上传会话状态已变化，请重试。');
      }
      if (session.subscriptionAttachmentId) {
        await transaction.subscriptionAttachment.delete({
          where: { id: session.subscriptionAttachmentId },
        });
      }
    });

    return {
      uploadSessionId: session.id,
      aborted: true,
    };
  }

  async recoverUploadSession(sessionId: string): Promise<FinalizedUploadResult> {
    const session = await this.prismaService.uploadSession.findUnique({
      where: { id: sessionId },
      select: uploadSessionSelect,
    });
    if (!session) {
      throw new NotFoundException('上传会话不存在。');
    }
    if (
      session.status !== UploadSessionStatus.INITIATED &&
      session.status !== UploadSessionStatus.ASSEMBLED &&
      session.status !== UploadSessionStatus.FAILED
    ) {
      throw new BadRequestException('上传会话当前不需要恢复。');
    }
    try {
      return await this.completeUpload(
        session.uploaderId,
        session.id,
        parseCompletionParts(session.completionParts),
      );
    } catch (error) {
      // completeUpload owns retry accounting after assembly. Only count failures that
      // happen while the multipart upload is still INITIATED.
      await this.prismaService.uploadSession.updateMany({
        where: {
          id: session.id,
          status: UploadSessionStatus.INITIATED,
        },
        data: {
          finalizationAttempts: { increment: 1 },
          lastError: error instanceof Error ? error.message.slice(0, 2000) : 'Unknown',
        },
      });
      throw error;
    }
  }

  async getUploadedParts(userId: string, sessionId: string) {
    const session = await this.sessions.getSessionOrThrow(sessionId, userId);
    if (session.status === UploadSessionStatus.COMPLETED) {
      await this.assertDriveUploadResultAvailable(session);
      throw new BadRequestException({
        code: 'UPLOAD_SESSION_COMPLETED',
        message: '上传已完成，请恢复原上传结果。',
      });
    }
    // A session that exhausted its finalization budget can never finish.
    // Reporting it as resumable makes clients retry forever with the same
    // persisted parts, so end it and let the client start a fresh upload.
    if (
      session.status === UploadSessionStatus.FAILED &&
      session.finalizationAttempts >= MAX_FINALIZATION_ATTEMPTS
    ) {
      throw new NotFoundException({
        code: 'UPLOAD_SESSION_ENDED',
        message: '上传会话已结束，请重新上传。',
      });
    }
    if (
      session.status === UploadSessionStatus.ASSEMBLED ||
      session.status === UploadSessionStatus.FAILED
    ) {
      return {
        uploadSessionId: session.id,
        partSizeBytes: UPLOAD_PART_SIZE_BYTES,
        parts: parseCompletionParts(session.completionParts).map((part) => ({
          ...part,
          size: 0,
        })),
      };
    }
    if (session.status === UploadSessionStatus.FINALIZING)
      throw new ServiceUnavailableException('上传正在完成，请稍后重试。');
    if (session.status !== UploadSessionStatus.INITIATED) {
      throw new BadRequestException({ code: 'UPLOAD_SESSION_ENDED', message: '上传会话已结束。' });
    }
    const parts = await this.filesService.listMultipartParts(
      session.objectKey,
      session.multipartUploadId,
    );

    return {
      uploadSessionId: session.id,
      partSizeBytes: UPLOAD_PART_SIZE_BYTES,
      parts: parts.map((p) => ({
        partNumber: p.PartNumber,
        etag: p.ETag,
        size: p.Size,
      })),
    };
  }

  private async assertUploadAllowed(kind: UploadKind, sizeBytes: bigint): Promise<void> {
    if (kind === UploadKind.CHAT_ATTACHMENT) {
      const limitBytes = BigInt(await this.fileUploadConfigService.getChatAttachmentMaxBytes());
      if (sizeBytes > limitBytes) {
        throw new BadRequestException(`上传文件过大，限制为 ${limitBytes / 1024n / 1024n}MB。`);
      }
      return;
    }

    if (sizeBytes > this.artifactMaxUploadBytes) {
      throw new BadRequestException('上传产出文件过大，当前限制为 10GB。');
    }
  }

  private async getFinalizedUploadResult(
    session: UploadSessionRecord,
  ): Promise<FinalizedUploadResult> {
    if (session.kind === UploadKind.CHAT_ATTACHMENT) {
      const file = await this.prismaService.fileObject.findFirst({
        where: { storageKey: session.objectKey },
        select: {
          id: true,
          groupId: true,
          originalName: true,
          mimeType: true,
          size: true,
          createdAt: true,
          uploaderId: true,
          thumbnailStorageKey: true,
          imageWidth: true,
          imageHeight: true,
        },
      });
      if (!file) {
        throw new ServiceUnavailableException('上传已完成，但文件记录暂时不可用。');
      }
      return presentChatAttachment(file, this.filesService);
    }

    if (session.kind === UploadKind.DRIVE_FILE) {
      const entry = await this.driveService.findEntryByStorageKey(session.objectKey);
      if (!entry) {
        throw new NotFoundException({
          code: 'UPLOAD_SESSION_ENDED',
          message: '网盘文件已被删除，请重新上传。',
        });
      }
      return {
        kind: UploadKind.DRIVE_FILE,
        file: this.driveService.toUploadFileView(entry),
      };
    }

    if (session.kind === UploadKind.SUBSCRIPTION_ATTACHMENT) {
      if (!session.subscriptionAttachmentId) {
        throw new ServiceUnavailableException('上传已完成，但文章附件记录缺失。');
      }
      const attachment = await this.prismaService.subscriptionAttachment.findUnique({
        where: { id: session.subscriptionAttachmentId },
        select: {
          id: true,
          postId: true,
          uploaderId: true,
          originalName: true,
          mimeType: true,
          size: true,
          sha256: true,
          downloadCount: true,
          usage: true,
          createdAt: true,
        },
      });
      if (!attachment?.sha256) {
        throw new ServiceUnavailableException('上传已完成，但文章附件记录暂时不可用。');
      }
      return presentSubscriptionAttachment(attachment);
    }

    if (session.kind === UploadKind.ALBUM_PHOTO) {
      const photo = await this.prismaService.albumPhoto.findFirst({
        where: session.albumPhotoId
          ? { id: session.albumPhotoId, deletedAt: null }
          : { storageKey: session.objectKey, deletedAt: null },
        select: { id: true, width: true, height: true, createdAt: true, storageKey: true },
      });
      if (!photo) throw new ServiceUnavailableException('上传已完成，但相册记录暂时不可用。');
      return presentAlbumPhoto(
        photo,
        session.mimeType,
        session.objectKey !== photo.storageKey,
        this.albumStorageService,
      );
    }

    const artifact = await this.prismaService.groupArtifact.findFirst({
      where: {
        relativePath: this.artifactStorageService.serializeStorageKey(session.objectKey),
      },
      select: {
        id: true,
        groupId: true,
        uploaderId: true,
        originalName: true,
        storedName: true,
        relativePath: true,
        mimeType: true,
        size: true,
        createdAt: true,
      },
    });
    if (!artifact) {
      throw new ServiceUnavailableException('上传已完成，但产出记录暂时不可用。');
    }
    return presentArtifact(artifact, this.artifactStorageService);
  }

  /**
   * A completed DRIVE_FILE session normally resumes to its drive entry. Once
   * that entry is deleted the session can never produce a result again, so it
   * must end instead of sending the client into a permanent 503 loop.
   */
  private async assertDriveUploadResultAvailable(session: UploadSessionRecord): Promise<void> {
    if (session.kind !== UploadKind.DRIVE_FILE) return;
    const entry = await this.driveService.findEntryByStorageKey(session.objectKey);
    if (!entry) {
      throw new NotFoundException({
        code: 'UPLOAD_SESSION_ENDED',
        message: '网盘文件已被删除，请重新上传。',
      });
    }
  }

  private normalizeOriginalName(originalName: string) {
    return this.filesService.normalizeDirectUploadOriginalName(originalName);
  }

  private resolveArtifactStoredName(originalName: string, existingStoredNames: string[] = []) {
    const baseName = originalName.trim() || 'artifact.bin';
    if (!existingStoredNames.includes(baseName)) {
      return baseName;
    }

    let suffix = 2;
    while (existingStoredNames.includes(`${suffix}-${baseName}`)) {
      suffix += 1;
    }

    return `${suffix}-${baseName}`;
  }

  private async getWritableGroupOrThrow(groupId: string, userId: string, kind: UploadKind) {
    const group = await this.prismaService.group.findFirst({
      where: {
        id: groupId,
        members: {
          some: {
            userId,
          },
        },
      },
      select: {
        id: true,
        archivedAt: true,
        artifactsConfirmedAt: true,
      },
    });

    if (!group) {
      throw new ForbiddenException('Group access denied.');
    }
    if (group.archivedAt) {
      throw new BadRequestException('Archived group is read-only.');
    }
    if (kind === UploadKind.ARTIFACT && group.artifactsConfirmedAt) {
      throw new BadRequestException('当前产出已确认，请先解除确认再继续编辑。');
    }

    return group;
  }
}
