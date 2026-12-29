import { errorCategory } from '../common/error-category';
import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { MessageType, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { FileRetirementService } from '../files/file-retirement.service';
import { RetentionConfigService } from '../system-config/retention-config.service';

type FileKind = 'image' | 'file';
const BATCH_SIZE = 500;
const RETENTION_TIME_ZONE = 'Asia/Shanghai';
const retentionWeekday = new Intl.DateTimeFormat('en-US', {
  timeZone: RETENTION_TIME_ZONE,
  weekday: 'short',
});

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
    timeZone: RETENTION_TIME_ZONE,
    waitForCompletion: true,
  })
  async enforceRetention() {
    const config = await this.retentionConfigService.getPolicy();

    if (config.schedule === 'manual') {
      this.logger.log('Retention schedule is manual, skipping');
      return;
    }

    if (config.schedule === 'weekly') {
      const dayOfWeek = retentionWeekday.format(new Date());
      if (dayOfWeek !== 'Sun') {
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
    let cursor: string | undefined;
    let retired = 0;
    while (true) {
      // Advance past rejected candidates too. The retirement service rechecks under lock.
      const orphans: Array<{ id: string; storageKey: string }> = await this.prisma.$queryRaw`
        SELECT f.id, f."storageKey"
        FROM "FileObject" f
        WHERE (f."attachedAt" IS NOT NULL OR f."createdAt" < NOW() - INTERVAL '1 day')
          ${cursor ? Prisma.sql`AND f.id > ${cursor}` : Prisma.empty}
          AND NOT EXISTS (SELECT 1 FROM "Message" m WHERE m."attachmentFileId" = f.id)
          AND NOT EXISTS (SELECT 1 FROM "Message" avatar WHERE avatar."externalAvatarFileId" = f.id)
          AND NOT EXISTS (SELECT 1 FROM "GroupArtifact" a WHERE a."sourceFileId" = f.id)
          AND NOT EXISTS (
            SELECT 1 FROM "FileShare" fs
            WHERE fs."fileId" = f.id AND fs."revokedAt" IS NULL AND fs."expiresAt" > NOW()
          )
        ORDER BY f.id
        LIMIT ${BATCH_SIZE}
      `;
      for (const file of orphans) {
        try {
          const external = /^external-(images|files)\//.test(file.storageKey);
          const removed = external
            ? await this.fileRetirement.retireExternal(file.id)
            : await this.fileRetirement.retire(file.id);
          if (removed) retired++;
        } catch (error) {
          this.logger.warn(
            'file_retirement_failed',
            JSON.stringify({ fileId: file.id, errorType: errorCategory(error) }),
          );
        }
      }
      if (orphans.length < BATCH_SIZE) break;
      cursor = orphans.at(-1)!.id;
    }
    if (retired) {
      this.logger.log(
        `Retired ${retired} unreferenced file records; object deletion is retryable.`,
      );
    }
  }

  private async enforceTextRetention(days: number) {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

    let deleted = 0;
    while (true) {
      const { count } = await this.prisma.message.deleteMany({
        where: { createdAt: { lt: cutoff }, type: MessageType.TEXT },
        limit: BATCH_SIZE,
      });
      deleted += count;
      if (count < BATCH_SIZE) break;
    }

    if (deleted > 0) {
      this.logger.log(
        `Retention (text days=${days}): deleted ${deleted} messages older than ${cutoff.toISOString()}`,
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
        take: BATCH_SIZE,
      });
      if (!messages.length) break;

      detached += await this.detachAttachments(
        { id: { in: messages.map((message) => message.id) } },
        messages.flatMap((message) => (message.attachmentFileId ? [message.attachmentFileId] : [])),
      );
      cursor = messages[messages.length - 1]!.id;
      if (messages.length < BATCH_SIZE) break;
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

    // EXISTS counts each file once, even when many messages reference it.
    const attached = Prisma.sql`
      FROM "FileObject" f
      WHERE EXISTS (
        SELECT 1 FROM "Message" m
        WHERE m."attachmentFileId" = f.id AND m.type = ${targetType}::"MessageType"
      )
    `;
    const bytes = Prisma.sql`f.size + COALESCE(f."thumbnailSize", 0)`;
    // PostgreSQL promotes SUM(bigint) to numeric. Keep the Prisma result a bigint.
    const [totalRow] = await this.prisma.$queryRaw<Array<{ total: bigint }>>`
      SELECT COALESCE(SUM(${bytes}), 0)::bigint AS total ${attached}
    `;
    const excess = (totalRow?.total ?? 0n) - maxBytes;
    if (excess <= 0n) return;

    let freed = 0n;
    let detachedMessages = 0;
    let detachedFiles = 0;
    // Each committed batch ceases to match EXISTS, so the next read starts at the oldest
    // remaining file. No offset or unbounded list of message IDs is needed.
    while (freed < excess) {
      const files = await this.prisma.$queryRaw<Array<{ file_id: string; file_bytes: bigint }>>`
        SELECT f.id AS file_id, ${bytes} AS file_bytes ${attached}
        ORDER BY f."attachedAt" ASC NULLS FIRST, f.id ASC
        LIMIT ${BATCH_SIZE}
      `;
      if (!files.length) break;
      const ids: string[] = [];
      let batchBytes = 0n;
      for (const file of files) {
        ids.push(file.file_id);
        batchBytes += file.file_bytes;
        if (freed + batchBytes >= excess) break;
      }
      const count = await this.detachAttachments(
        { type: targetType, attachmentFileId: { in: ids } },
        ids,
      );
      if (!count) break;
      freed += batchBytes;
      detachedFiles += ids.length;
      detachedMessages += count;
      if (files.length < BATCH_SIZE) break;
    }

    this.logger.log(
      `Retention (${kind} sizeGB=${sizeGB}): detached ${detachedFiles} file objects across ${detachedMessages} messages, freed ~${Number(freed / 1024n / 1024n)} MB`,
    );
  }

  private getMessageTypeForKind(kind: FileKind): MessageType {
    return kind === 'image' ? MessageType.IMAGE : MessageType.FILE;
  }

  private async detachAttachments(where: Prisma.MessageWhereInput, fileIds: string[]) {
    return this.prisma.$transaction(async (transaction) => {
      const result = await transaction.message.updateMany({
        where,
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
      return result.count;
    });
  }
}
