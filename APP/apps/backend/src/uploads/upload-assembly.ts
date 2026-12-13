import { BadRequestException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { UploadSessionStatus } from '@prisma/client';
import type { FilesService } from '../files/files.service';
import { ObjectSizeMismatchError } from '../files/object-size-mismatch.error';
import type { PrismaService } from '../prisma/prisma.service';
import { validatePartsCompleteness } from './multipart-parts';
import { MAX_FINALIZATION_ATTEMPTS, UPLOAD_PART_SIZE_BYTES } from './upload-limits';
import { validateObjectMime } from './upload-mime';
import type { UploadSessionRecord } from './upload-session.types';

/** The durable ASSEMBLED boundary separates storage retries from business retries. */
export class UploadAssembly {
  private readonly logger = new Logger(UploadAssembly.name);

  constructor(
    private readonly prismaService: Pick<PrismaService, 'uploadSession'>,
    private readonly filesService: Pick<
      FilesService,
      'getStreamFromS3' | 'hasS3Object' | 'assertObjectSize' | 'completeMultipartUpload'
    >,
  ) {}

  async prepare(session: UploadSessionRecord, parts: Array<{ partNumber: number; etag: string }>) {
    if (parts.length < 1) {
      throw new BadRequestException('至少要提供一个分片。');
    }

    const expectedPartCount = Math.max(1, Math.ceil(Number(session.size) / UPLOAD_PART_SIZE_BYTES));
    const sortedParts = validatePartsCompleteness(parts, expectedPartCount);

    if (session.status === UploadSessionStatus.INITIATED) {
      await this.prismaService.uploadSession.updateMany({
        where: {
          id: session.id,
          status: UploadSessionStatus.INITIATED,
        },
        data: {
          completionParts: parts.map((part) => ({
            partNumber: part.partNumber,
            etag: part.etag,
          })),
        },
      });

      try {
        await this.filesService.completeMultipartUpload(
          session.objectKey,
          session.multipartUploadId,
          sortedParts,
        );
      } catch (error) {
        // If a prior attempt already completed the multipart upload but the DB transaction
        // failed, the object exists in S3. Recover by checking whether the object is present.
        const alreadyExists = await this.filesService.hasS3Object(session.objectKey);
        if (!alreadyExists) {
          throw error;
        }
        this.logger.warn('complete_multipart_recovered', JSON.stringify({ sessionId: session.id }));
      }

      // From this point onward the multipart object exists. Persist that boundary before
      // reading it so a transient validation or database failure can be recovered safely.
      await this.prismaService.uploadSession.updateMany({
        where: {
          id: session.id,
          status: UploadSessionStatus.INITIATED,
        },
        data: {
          status: UploadSessionStatus.ASSEMBLED,
          assembledAt: new Date(),
          lastError: null,
        },
      });
    }

    try {
      // Both checks read the assembled object independently; run them together so the
      // completion path pays one storage round trip instead of two.
      await Promise.all([
        this.filesService.assertObjectSize(session.objectKey, Number(session.size)),
        validateObjectMime(this.filesService, session.objectKey, session.mimeType),
      ]);
    } catch (error) {
      this.logger.error(
        'assembled_object_validation_failed',
        JSON.stringify({
          sessionId: session.id,
          expectedSize: Number(session.size),
          error: error instanceof Error ? error.name : 'Unknown',
        }),
      );
      const isPermanentValidationFailure =
        error instanceof ObjectSizeMismatchError || error instanceof BadRequestException;
      await this.prismaService.uploadSession.updateMany({
        where: {
          id: session.id,
          status: { in: [UploadSessionStatus.ASSEMBLED, UploadSessionStatus.FAILED] },
          finalizationAttempts: isPermanentValidationFailure
            ? { lt: MAX_FINALIZATION_ATTEMPTS }
            : session.finalizationAttempts,
        },
        data: isPermanentValidationFailure
          ? {
              status: UploadSessionStatus.FAILED,
              finalizationAttempts: MAX_FINALIZATION_ATTEMPTS,
              lastError: error.message.slice(0, 2000),
            }
          : {
              ...(session.finalizationAttempts >= MAX_FINALIZATION_ATTEMPTS - 1
                ? { status: UploadSessionStatus.FAILED }
                : {}),
              finalizationAttempts: { increment: 1 },
              lastError: error instanceof Error ? error.message.slice(0, 2000) : 'Unknown',
            },
      });
      if (error instanceof BadRequestException) throw error;
      if (error instanceof ObjectSizeMismatchError) {
        throw new BadRequestException('文件上传完整性校验失败，请重新上传。');
      }
      if (session.finalizationAttempts >= MAX_FINALIZATION_ATTEMPTS - 1) {
        throw new ServiceUnavailableException('对象存储校验重试次数已用尽，请重新上传。');
      }
      throw new ServiceUnavailableException('对象存储暂时不可用，系统将自动重试。');
    }
  }
}
