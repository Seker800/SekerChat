import { errorCategory } from '../common/error-category';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { MessageType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { FileRetirementService } from '../files/file-retirement.service';
import { RetentionConfigService } from '../system-config/retention-config.service';

type FileKind = 'image' | 'file';

@Injectable()
export class RetentionService {
  private readonly logger = new Logger(RetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly retentionConfigService: RetentionConfigService,
    private readonly fileRetirement: FileRetirementService,
  ) {}

  @Cron(CronExpression.EVERY_DAY_AT_3AM, {
    name: 'message-retention',
    timeZone: 'Asia/Shanghai',
    waitForCompletion: true,
  })
  async enforceRetention() {
    const config = await this.retentionConfigService.getPolicy();

    if (config.schedule === 'manual') {
      this.logger.log('Retention schedule is manual, skipping');
      return;
    }

    if (config.schedule === 'weekly') {
      const dayOfWeek = new Date().getDay();
      if (dayOfWeek !== 0) {
        this.logger.log(`Retention schedule is weekly, skipping (today is day ${dayOfWeek})`);
        return;
      }
    }

    this.logger.log('Retention check started (Asia/Shanghai)');

    if (config.textRetentionDays > 0) {
      await this.enforceTextRetention(config.textRetentionDays);
    }

    if (config.imageRetentionDays > 0) {
      await this.enforceAttachmentDayRetention('image', config.imageRetentionDays);
    }
    if (config.fileRetentionDays > 0) {
      await this.enforceAttachmentDayRetention('file', config.fileRetentionDays);
    }

    if (config.imageRetentionSizeGB > 0) {
      await this.enforceAttachmentSizeRetention('image', config.imageRetentionSizeGB);
    }
    if (config.fileRetentionSizeGB > 0) {
      await this.enforceAttachmentSizeRetention('file', config.fileRetentionSizeGB);
    }

    await this.purgeOrphanedFiles();

    this.logger.log('Retention check complete');
  }

  private async purgeOrphanedFiles() {
    const orphans = await this.prisma.$queryRaw<
      Array<{ id: string; storageKey: string; thumbnailStorageKey: string | null }>
    >`
      SELECT f.id, f."storageKey", f."thumbnailStorageKey"
      FROM "FileObject" f
      LEFT JOIN "Message" m ON m."attachmentFileId" = f.id
      LEFT JOIN "FileShare" fs ON fs."fileId" = f.id
      LEFT JOIN "Group" g ON g.id = f."groupId"
      WHERE m.id IS NULL
        AND NOT EXISTS (SELECT 1 FROM "Message" avatar WHERE avatar."externalAvatarFileId" = f.id)
        AND (f."attachedAt" IS NOT NULL OR f."createdAt" < NOW() - INTERVAL '1 day')
        AND NOT (
          fs.id IS NOT NULL
          AND fs."revokedAt" IS NULL
          AND fs."expiresAt" > NOW()
          AND g."archivedAt" IS NULL
        )
    `;

    if (orphans.length === 0) return;

    this.logger.log(`Found ${orphans.length} orphaned FileObjects to purge`);

    let retired = 0;
    for (const file of orphans) {
      try {
        const external = /^external-(images|files)\//.test(file.storageKey ?? '');
        if (
          await (external
            ? this.fileRetirement.retireExternal(file.id)
            : this.fileRetirement.retire(file.id))
        )
          retired++;
      } catch (error) {
        this.logger.warn(
          'file_retirement_failed',
          JSON.stringify({
            fileId: file.id,
            errorType: errorCategory(error),
          }),
        );
      }
    }
    this.logger.log(`Retired ${retired} unreferenced file records; object deletion is retryable.`);
  }

  private async enforceTextRetention(days: number) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    const deleted = await this.prisma.message.deleteMany({
      where: {
        createdAt: { lt: cutoff },
        type: MessageType.TEXT,
      },
    });

    if (deleted.count > 0) {
      this.logger.log(
        `Retention (text days=${days}): deleted ${deleted.count} messages older than ${cutoff.toISOString()}`,
      );
    }
  }

  private async enforceAttachmentDayRetention(kind: FileKind, days: number) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const targetType = this.getMessageTypeForKind(kind);

    // Keep each transaction bounded. A single `IN` for a large first-time
    // retention run can exceed PostgreSQL's bind parameter limit.
    let cursor: string | undefined;
    let detached = 0;
    while (true) {
    const messages = await this.prisma.message.findMany({
      where: {
        createdAt: { lt: cutoff },
        type: targetType,
        attachmentFileId: { not: null },
          ...(cursor ? { id: { gt: cursor } } : {}),
      },
        select: { id: true, attachmentFileId: true },
        orderBy: [{ id: 'asc' }],
        take: 500,
    });
      if (!messages.length) break;

    await this.detachAttachments(
      messages.map((message) => message.id),
      messages.flatMap((message) => (message.attachmentFileId ? [message.attachmentFileId] : [])),
    );
      detached += messages.length;
      cursor = messages[messages.length - 1]!.id;
      if (messages.length < 500) break;
    }

    if (detached > 0) {
    this.logger.log(
        `Retention (${kind} days=${days}): detached ${detached} attachments older than ${cutoff.toISOString()}`,
    );
  }
  }

  private async enforceAttachmentSizeRetention(kind: FileKind, sizeGB: number) {
    const maxBytes = BigInt(sizeGB) * 1024n * 1024n * 1024n;
    const targetType = this.getMessageTypeForKind(kind);

    const [totalRow] = await this.prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COALESCE(SUM(COALESCE(f."size", 0) + COALESCE(f."thumbnailSize", 0)), 0) AS total
      FROM "FileObject" f
      WHERE f.id IN (
        SELECT DISTINCT m."attachmentFileId"
        FROM "Message" m
        WHERE m."type" = ${targetType}
          AND m."attachmentFileId" IS NOT NULL
      )
    `;

    const totalBytes = totalRow?.total ?? 0n;
    if (totalBytes <= maxBytes) return;

    const files = await this.prisma.$queryRaw<Array<{ file_id: string; file_bytes: bigint }>>`
      SELECT f.id AS file_id,
             COALESCE(f."size", 0) + COALESCE(f."thumbnailSize", 0) AS file_bytes
      FROM "FileObject" f
      WHERE f.id IN (
        SELECT DISTINCT m."attachmentFileId"
        FROM "Message" m
        WHERE m."type" = ${targetType}
          AND m."attachmentFileId" IS NOT NULL
      )
      ORDER BY f."attachedAt" ASC NULLS FIRST, f.id ASC
    `;

    const fileIdsToDetach: string[] = [];
    let freed = 0n;
    const excessBytes = totalBytes - maxBytes;

    for (const file of files) {
      fileIdsToDetach.push(file.file_id);
      freed += file.file_bytes;
      if (freed >= excessBytes) break;
    }

    if (!fileIdsToDetach.length) return;

    let detachedMessages = 0;
    for (let index = 0; index < fileIdsToDetach.length; index += 500) {
      const fileChunk = fileIdsToDetach.slice(index, index + 500);
      const messageIds = await this.listMessageIdsByAttachmentFileIds(fileChunk, targetType);
      await this.detachAttachments(messageIds, fileChunk);
      detachedMessages += messageIds.length;
    }

    this.logger.log(
      `Retention (${kind} sizeGB=${sizeGB}): detached ${fileIdsToDetach.length} file objects across ${detachedMessages} messages, freed ~${Number(freed / 1024n / 1024n)} MB`,
    );
  }

  private getMessageTypeForKind(kind: FileKind): MessageType {
    return kind === 'image' ? MessageType.IMAGE : MessageType.FILE;
  }

  private async listMessageIdsByAttachmentFileIds(fileIds: string[], type: MessageType) {
    if (!fileIds.length) return [];

    const messages = await this.prisma.message.findMany({
      where: {
        type,
        attachmentFileId: { in: fileIds },
      },
      select: {
        id: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });

    return messages.map((message) => message.id);
  }

  private async detachAttachments(messageIds: string[], fileIds: string[]) {
    if (!messageIds.length) return;

    await this.prisma.$transaction(async (transaction) => {
      await transaction.message.updateMany({
        where: { id: { in: messageIds } },
        data: {
          attachmentFileId: null,
          text: '该附件已过期回收',
        },
      });

      if (fileIds.length > 0) {
        await transaction.fileShare.deleteMany({
          where: {
            fileId: { in: [...new Set(fileIds)] },
            file: { messages: { none: {} } },
          },
        });
      }
    });
  }
}
