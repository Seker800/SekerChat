/**
 * Runs `work` with a hard deadline and aborts it when the deadline passes.
 *
 * The abort signal matters as much as the rejection: the AWS SDK hangs up the
 * underlying socket when it is aborted, so a stuck request releases its
 * connection instead of sitting in the pool forever.
 */
export class DeadlineExceededError extends Error {
  readonly cause?: unknown;

  constructor(
    readonly deadlineMs: number,
    options?: { cause?: unknown },
  ) {
    super(`Operation exceeded its ${deadlineMs}ms deadline.`);
    this.name = 'DeadlineExceededError';
    if (options?.cause !== undefined) this.cause = options.cause;
  }
}

export async function withDeadline<T>(
  work: (signal: AbortSignal) => Promise<T>,
  deadlineMs: number,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Rejecting here as well as aborting keeps the deadline hard even if the
  // underlying operation ignores the abort signal.
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new DeadlineExceededError(deadlineMs));
      controller.abort();
    }, deadlineMs);
    timer.unref();
  });

  try {
    const result = await Promise.race([work(controller.signal), deadline]);
    // Work that finished only after being aborted is not a usable result.
    if (controller.signal.aborted) throw new DeadlineExceededError(deadlineMs);
    return result;
  } catch (error) {
    if (error instanceof DeadlineExceededError) throw error;
    if (controller.signal.aborted) throw new DeadlineExceededError(deadlineMs, { cause: error });
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
