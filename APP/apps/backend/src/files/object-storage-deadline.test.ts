import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { DeadlineExceededError, withDeadline } from './object-storage-deadline';

test('a call that never answers is rejected at its deadline instead of hanging', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    let aborted = false;
    const work = (signal: AbortSignal) =>
      new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => {
          aborted = true;
          reject(Object.assign(new Error('The operation was aborted.'), { name: 'AbortError' }));
        });
      });

    const pending = withDeadline(work, 1_000);
    const assertion = assert.rejects(pending, (error: Error) => {
      assert.equal(error.name, 'DeadlineExceededError');
      assert.equal((error as DeadlineExceededError).deadlineMs, 1_000);
      return true;
    });
    mock.timers.tick(1_000);
    await assertion;
    assert.equal(aborted, true, 'the underlying request must be aborted');
  } finally {
    mock.timers.reset();
  }
});

test('work that finishes inside the deadline is returned untouched', async () => {
  const result = await withDeadline(async () => 'done', 5_000);
  assert.equal(result, 'done');
});

test('errors from the work itself are propagated without being relabelled', async () => {
  const original = Object.assign(new Error('boom'), { name: 'NoSuchKey' });
  await assert.rejects(
    withDeadline(async () => {
      throw original;
    }, 5_000),
    (error) => error === original,
  );
});

test('a result that arrives after the deadline is discarded', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const work = (signal: AbortSignal) =>
      new Promise<string>((resolve) => {
        signal.addEventListener('abort', () => resolve('late'));
      });

    const pending = withDeadline(work, 50);
    const assertion = assert.rejects(pending, /deadline/i);
    mock.timers.tick(50);
    await assertion;
  } finally {
    mock.timers.reset();
  }
});

test('the deadline still rejects when the work ignores the abort signal', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const pending = withDeadline(() => new Promise<never>(() => {}), 1_000);
    const assertion = assert.rejects(pending, /deadline/i);
    mock.timers.tick(1_000);
    await assertion;
  } finally {
    mock.timers.reset();
  }
});
