import { Injectable } from '@nestjs/common';
import { AlbumMediaJobStatus, Prisma } from '@prisma/client';
import { advanceAlbumRevision } from './album-revision';
import { PrismaService } from '../prisma/prisma.service';
import { ImageDecodeBudgetExceededError } from '../files/image-processing-policy';

export interface ClaimedAlbumMediaJob {
  id: string;
  photoId: string;
  kind: 'GENERATE_THUMBNAIL' | 'HASH_CONTENT' | 'PURGE_PHOTO';
  attempts: number;
}

@Injectable()
export class AlbumMediaJobService {
  constructor(private readonly prisma: PrismaService) {}

  async claimNext(): Promise<ClaimedAlbumMediaJob | null> {
    return this.prisma.$transaction(async (transaction) => {
      // Stale leases are rare and small; check them first so the common pending
      // scan stays a straight index walk on (status, priority, availableAt).
      const stale = await transaction.$queryRaw<ClaimedAlbumMediaJob[]>(Prisma.sql`
        SELECT "id", "photoId", "kind", "attempts"
        FROM "AlbumMediaJob"
        WHERE "status" = 'PROCESSING' AND "lockedAt" < CURRENT_TIMESTAMP - INTERVAL '10 minutes'
        ORDER BY "lockedAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT 1
      `);
      const candidate =
        stale[0] ??
        (
          await transaction.$queryRaw<ClaimedAlbumMediaJob[]>(Prisma.sql`
            SELECT "id", "photoId", "kind", "attempts"
            FROM "AlbumMediaJob"
            WHERE "status" = 'PENDING' AND "availableAt" <= CURRENT_TIMESTAMP
            ORDER BY "priority" ASC, "availableAt" ASC, "createdAt" ASC
            FOR UPDATE SKIP LOCKED
            LIMIT 1
          `)
        )[0];
      if (!candidate) return null;
      return transaction.albumMediaJob.update({
        where: { id: candidate.id },
        data: {
          status: AlbumMediaJobStatus.PROCESSING,
          attempts: { increment: 1 },
          lockedAt: new Date(),
          lastError: null,
        },
      }) as Promise<ClaimedAlbumMediaJob>;
    });
  }

  markCompleted(jobId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const job = await transaction.albumMediaJob.delete({ where: { id: jobId } });
      let revision: bigint | null = null;
      if (job.kind === 'GENERATE_THUMBNAIL') {
        revision = (await advanceAlbumRevision(transaction)).revision;
      }
      return { job, revision };
    });
  }

  markFailed(job: ClaimedAlbumMediaJob, error: unknown) {
    // Oversized images keep their original and simply have no generated
    // thumbnail; retrying cannot succeed and would only add queue noise.
    const exhausted =
      error instanceof ImageDecodeBudgetExceededError || job.attempts >= 12;
    const delaySeconds = Math.min(3_600, 2 ** Math.min(job.attempts, 12));
    return this.prisma.albumMediaJob.update({
      where: { id: job.id },
      data: {
        status: exhausted ? AlbumMediaJobStatus.FAILED : AlbumMediaJobStatus.PENDING,
        ...(exhausted ? {} : { availableAt: new Date(Date.now() + delaySeconds * 1_000) }),
        lockedAt: null,
        lastError: error instanceof Error ? error.message.slice(0, 2_000) : 'Unknown',
      },
    });
  }
}
