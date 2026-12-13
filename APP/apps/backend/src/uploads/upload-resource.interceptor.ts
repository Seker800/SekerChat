import { MAX_FINALIZATION_ATTEMPTS } from './upload-limits';
import {
  CallHandler,
  ExecutionContext,
  HttpException,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { defer, finalize, from, mergeMap, Observable } from 'rxjs';
import type { Response } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { UPLOAD_SESSION_RESUME_WINDOW_MS } from '@sekerchat/shared';

const LIMITS: Record<string, { perUser: number; total: number }> = {
  // The web client uploads two files at a time; both phases must admit that
  // concurrency or the second file fails with UPLOAD_BUSY.
  initiateUpload: { perUser: 2, total: 8 },
  uploadPart: { perUser: 12, total: 24 },
  completeUpload: { perUser: 2, total: 4 },
};

/**
 * Upper bound on how long one permit may be held.
 *
 * A permit is normally returned when the handler settles, and immediately when
 * the client disconnects. These values only matter for the pathological case
 * where neither happens, and they are slightly larger than the matching object
 * storage deadlines so a slow-but-alive upload is never cut short.
 */
const LEASE_MS: Record<string, number> = {
  initiateUpload: 30_000,
  // Streamed parts run as long as the client's uplink needs (nginx allows 600s).
  uploadPart: 600_000,
  // Completion can wait behind the serialized image pipeline during a burst.
  completeUpload: 600_000,
};

const DEFAULT_LEASE_MS = 60_000;

@Injectable()
export class UploadResourceInterceptor implements NestInterceptor {
  // Production currently has one active backend. Durable session usage is read
  // from PostgreSQL; these permits only bound in-flight work in this instance.
  private readonly active = new Map<string, number>();
  private readonly logger = new Logger(UploadResourceInterceptor.name);

  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return defer(() => {
      const phase = context.getHandler().name;
      const limits = LIMITS[phase];
      if (!limits) return next.handle();

      const http = context.switchToHttp();
      const request = http.getRequest<{ user: { sub: string }; body?: { size?: number } }>();
      const response = http.getResponse<Response>();
      const key = `${phase}:${request.user.sub}`;
      const total = this.active.get(phase) ?? 0;
      const user = this.active.get(key) ?? 0;
      if (total >= limits.total || user >= limits.perUser) {
        throw new HttpException('上传处理繁忙，请稍后重试。', 429);
      }
      this.active.set(phase, total + 1);
      this.active.set(key, user + 1);

      const leaseMs = LEASE_MS[phase] ?? DEFAULT_LEASE_MS;
      let released = false;

      // Every release path goes through here so a permit can only be counted
      // down once, whatever order the signals arrive in.
      const release = () => {
        if (released) return;
        released = true;
        clearTimeout(leaseTimer);
        for (const entry of [phase, key]) {
          const remaining = (this.active.get(entry) ?? 1) - 1;
          if (remaining) this.active.set(entry, remaining);
          else this.active.delete(entry);
        }
      };

      // The safety net: a permit whose request stopped reporting back is
      // reclaimed instead of locking the user out of uploads indefinitely.
      const leaseTimer = setTimeout(() => {
        this.logger.warn(
          'upload_permit_lease_expired',
          JSON.stringify({ phase, userId: request.user.sub, leaseMs }),
        );
        release();
      }, leaseMs);
      leaseTimer.unref();

      // The client gave up, so the work behind this permit is already waste.
      response.once('close', release);

      const admission =
        phase === 'initiateUpload'
          ? this.assertSessionBudget(request.user.sub, request.body?.size)
          : Promise.resolve();

      return from(admission).pipe(
        mergeMap(() => next.handle()),
        finalize(release),
      );
    });
  }

  private async assertSessionBudget(userId: string, size?: number) {
    const usage = await this.prisma.uploadSession.aggregate({
      where: {
        uploaderId: userId,
        createdAt: { gt: new Date(Date.now() - UPLOAD_SESSION_RESUME_WINDOW_MS) },
        OR: [
          { status: { in: ['INITIATED', 'ASSEMBLED', 'FINALIZING'] } },
          { status: 'FAILED', finalizationAttempts: { lt: MAX_FINALIZATION_ATTEMPTS } },
        ],
      },
      _count: true,
      _sum: { size: true },
    });
    const requested =
      typeof size === 'number' && Number.isSafeInteger(size) && size > 0 ? BigInt(size) : 0n;
    if (usage._count >= 8 || (usage._sum.size ?? 0n) + requested > 20n * 1024n ** 3n) {
      throw new HttpException(
        '未完成上传会话过多或预留容量超过 20GB，请先完成或取消已有上传。',
        429,
      );
    }
  }
}
