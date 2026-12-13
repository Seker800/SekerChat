import { errorCategory } from '../common/error-category';
import { IdlePollSchedule } from '../work-queues/idle-poll-schedule';
import { WorkQueueSignals } from '../work-queues/work-queue-signals.service';
import { Injectable, Logger, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AlbumMediaJobService } from './album-media-job.service';
import { AlbumStorageService } from './album-storage.service';
import { AlbumRealtimePublisher } from './album-realtime-publisher.service';

@Injectable()
export class AlbumMediaWorkerService {
  private readonly logger = new Logger(AlbumMediaWorkerService.name);
  private drainPromise: Promise<void> | null = null;

  private readonly poll = new IdlePollSchedule();
  private unsubscribeWakeup?: () => void;

  onModuleInit(): void {
    this.unsubscribeWakeup = this.signals?.subscribe('album-media', () => {
      this.poll.wake();
      void this.processPendingJobs().catch(() => {
        this.poll.idle();
        this.logger.warn('immediate_queue_processing_failed');
      });
    });
  }

  onModuleDestroy(): void { this.unsubscribeWakeup?.(); }

  constructor(
    private readonly jobs: AlbumMediaJobService,
    private readonly storage: AlbumStorageService,
    @Optional() private readonly signals?: WorkQueueSignals,
    @Optional() private readonly realtime?: AlbumRealtimePublisher,
  ) {}

  @Cron('*/10 * * * * *', {
    name: 'album-media-worker',
    timeZone: 'Asia/Shanghai',
    waitForCompletion: true,
  })
  async pollPendingJobs(): Promise<void> {
    if (!this.poll.ready()) return;
    try { await this.processPendingJobs(); } catch (error) { this.poll.idle(); throw error; }
  }

  processPendingJobs(): Promise<void> {
    if (this.drainPromise) return this.drainPromise;
    this.drainPromise = this.processBatch().finally(() => {
      this.drainPromise = null;
    });
    return this.drainPromise;
  }

  private async processBatch(): Promise<void> {
    const deadline = Date.now() + 30_000;
    let processed = 0;
    while (processed < 50 && Date.now() < deadline) {
      const job = await this.jobs.claimNext();
      if (!job) { this.poll.idle(); return; }
      this.poll.wake();
      try {
        if (job.kind === 'GENERATE_THUMBNAIL') {
          await this.storage.generateThumbnailForPhoto(job.photoId);
        } else if (job.kind === 'HASH_CONTENT') {
          await this.storage.hashPhotoContent(job.photoId);
        } else {
          await this.storage.purgeDeletedPhoto(job.photoId);
        }
        const completed = await this.jobs.markCompleted(job.id);
        if (completed.revision !== null) {
          this.realtime?.publishRevision(completed.revision, 'thumbnail');
        }
      } catch (error) {
        await this.jobs.markFailed(job, error);
        this.logger.warn(
          'album_media_job_failed',
          JSON.stringify({
            jobId: job.id,
            photoId: job.photoId,
            kind: job.kind,
            attempts: job.attempts,
            errorType: errorCategory(error),
          }),
        );
      }
      processed += 1;
    }
    // Work may remain after the time/size budget; make the next tick immediate.
    if (processed > 0) this.poll.wake();
  }
}
