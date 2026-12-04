import { ServiceUnavailableException } from '@nestjs/common';

/**
 * Raised when an object-storage call outlives its deadline.
 *
 * This is deliberately an `HttpException` rather than a plain `Error` so every
 * caller — control plane (initiate/complete) and data plane (streamed reads) —
 * fails fast with 503 instead of hanging the request forever. A hung await is
 * what turned one bad connection into a wedged backend that needed a restart.
 */
export class ObjectStorageTimeoutError extends ServiceUnavailableException {
  constructor(
    readonly operation: string,
    readonly deadlineMs: number,
    options?: { cause?: Error },
  ) {
    super(`对象存储响应超时（${operation}，超过 ${deadlineMs}ms）。`);
    this.name = 'ObjectStorageTimeoutError';
    if (options?.cause) this.cause = options.cause;
  }
}
