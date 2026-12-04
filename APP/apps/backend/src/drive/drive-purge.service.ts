import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { FilesService } from '../files/files.service';
import { PrismaService } from '../prisma/prisma.service';

const MAX_PURGE_ATTEMPTS = 10;
const PURGE_BATCH_SIZE = 100;

/**
 * Retries object deletion after the database row is already gone.
 *
 * S3 DeleteObject is idempotent, so a job is removed once MinIO confirms the
 * call; a failed call keeps the key here instead of leaking the object.
 */
@Injectable()
export class DrivePurgeService {
  private readonly logger = new Logger(DrivePurgeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: FilesService,
  ) {}

  @Cron('0 */10 * * * *', {
    name: 'drive-object-purge',
    timeZone: 'Asia/Shanghai',
    waitForCompletion: true,
  })
  async purgeDeletedObjects(): Promise<void> {
    const jobs = await this.prisma.drivePurgeJob.findMany({
      where: { attempts: { lt: MAX_PURGE_ATTEMPTS } },
      orderBy: { createdAt: 'asc' },
      take: PURGE_BATCH_SIZE,
      select: { id: true, storageKey: true, attempts: true },
    });
    if (jobs.length === 0) return;

    let deleted = 0;
    for (const job of jobs) {
      const removed = await this.files.deleteS3Object(job.storageKey);
      if (removed) {
        await this.prisma.drivePurgeJob.deleteMany({ where: { id: job.id } });
        deleted += 1;
        continue;
      }
      const nextAttempts = job.attempts + 1;
      await this.prisma.drivePurgeJob.updateMany({
        where: { id: job.id },
        data: { attempts: nextAttempts, lastError: 'object_storage_delete_failed' },
      });
      if (nextAttempts >= MAX_PURGE_ATTEMPTS) {
        // The object is still in MinIO; surface it instead of failing silently.
        this.logger.error(
          'drive_object_purge_gave_up',
          JSON.stringify({ jobId: job.id, attempts: nextAttempts }),
        );
      }
    }

    if (deleted > 0) {
      this.logger.log(`Purged ${deleted} personal drive object(s)`);
    }
  }
}
