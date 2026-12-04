import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  StreamableFile,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import type { Response } from 'express';

/**
 * Ties the lifetime of a streamed object to the lifetime of the response.
 *
 * Nest pipes a `StreamableFile` into the response, and `pipe` never tears the
 * source down when the destination closes. A client that aborts an image or a
 * download therefore leaves the object-storage body half-consumed, and the
 * socket it holds can be handed back to the connection pool in an unusable
 * state. That is how a handful of aborted requests could poison the shared S3
 * client for every later read.
 *
 * Handling it here instead of in each controller makes the invariant hold for
 * every endpoint that ever streams an object, including future ones.
 */
@Injectable()
export class StreamedResponseCleanupInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();

    return next.handle().pipe(
      tap((value) => {
        if (!(value instanceof StreamableFile)) return;

        const response = http.getResponse<Response>();
        const stream = value.getStream();

        response.once('close', () => {
          if (!response.writableEnded && !stream.destroyed) stream.destroy();
        });
      }),
    );
  }
}
