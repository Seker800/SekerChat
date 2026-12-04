import { BadRequestException, Injectable } from '@nestjs/common';
import { DriveEntryKind, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { FileUploadConfigService } from '../system-config/file-upload-config.service';

const MEGABYTE = 1024n * 1024n;

export class DriveQuotaExceededException extends BadRequestException {
  constructor(
    readonly usedBytes: bigint,
    readonly quotaBytes: bigint,
  ) {
    super({
      code: 'DRIVE_QUOTA_EXCEEDED',
      message:
        `网盘空间不足：已用 ${formatBytes(usedBytes)}，配额 ${formatBytes(quotaBytes)}。` +
        '请删除不需要的文件后再上传。',
    });
  }
}

function formatBytes(bytes: bigint): string {
  if (bytes >= 1024n * 1024n * 1024n) {
    return `${(Number(bytes) / 1024 / 1024 / 1024).toFixed(1)} GB`;
  }
  if (bytes >= MEGABYTE) return `${(Number(bytes) / 1024 / 1024).toFixed(1)} MB`;
  return `${bytes} B`;
}

/**
 * Personal-drive quota.
 *
 * Usage is never cached: it is `SUM(size)` over the owner's file rows, so a
 * delete frees space immediately and a crash cannot leave a drifted counter.
 * Admission is serialized per owner with an advisory lock taken inside the
 * finalization transaction, which is the only place a file becomes visible.
 */
@Injectable()
export class DriveQuotaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly fileUploadConfig: FileUploadConfigService,
  ) {}

  async getQuotaBytes(ownerId: string): Promise<bigint> {
    const user = await this.prisma.user.findUnique({
      where: { id: ownerId },
      select: { driveQuotaBytes: true },
    });
    if (!user) {
      throw new BadRequestException('用户不存在。');
    }
    if (user.driveQuotaBytes !== null && user.driveQuotaBytes !== undefined) {
      return user.driveQuotaBytes;
    }
    return this.fileUploadConfig.getDriveQuotaBytes();
  }

  async getUsedBytes(ownerId: string): Promise<bigint> {
    return this.sumUsedBytes(ownerId);
  }

  /** Cheap pre-flight check at upload start; the transaction repeats it. */
  async assertCanAdd(ownerId: string, additionalBytes: bigint): Promise<void> {
    const [used, quota] = await Promise.all([
      this.sumUsedBytes(ownerId),
      this.getQuotaBytes(ownerId),
    ]);
    if (used + additionalBytes > quota) {
      throw new DriveQuotaExceededException(used, quota);
    }
  }

  /**
   * Strict check used while finalizing an upload. Callers must already be in a
   * transaction so the lock and the insert commit together.
   */
  async assertCanAddInTransaction(
    transaction: Prisma.TransactionClient,
    ownerId: string,
    additionalBytes: bigint,
  ): Promise<void> {
    await transaction.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${`drive-quota:${ownerId}`}, 0))::text AS "locked"`,
    );
    const rows = await transaction.$queryRaw<Array<{ total: string }>>`
      SELECT COALESCE(SUM("size"), 0)::text AS total
      FROM "DriveEntry"
      WHERE "ownerId" = ${ownerId} AND "kind" = 'FILE'
    `;
    const used = BigInt(rows[0]?.total ?? '0');
    const quota = await this.getQuotaBytes(ownerId);
    if (used + additionalBytes > quota) {
      throw new DriveQuotaExceededException(used, quota);
    }
  }

  private async sumUsedBytes(ownerId: string): Promise<bigint> {
    const result = await this.prisma.driveEntry.aggregate({
      where: { ownerId, kind: DriveEntryKind.FILE },
      _sum: { size: true },
    });
    return result._sum.size ?? 0n;
  }
}
