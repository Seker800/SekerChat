import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GroupAudienceResolver } from './group-audience-resolver.service';

function fixture(read: () => Promise<Array<{ userId: string }>>) {
  return new GroupAudienceResolver({ groupMember: { findMany: read } } as never);
}

test('concurrent reads share one query but not mutable recipient sets, and expire after 30 seconds', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1 });
  let calls = 0;
  const resolver = fixture(async () => [{ userId: String(++calls) }]);
  const results = await Promise.all(Array.from({ length: 128 }, () => resolver.resolve('g')));
  results[0].add('extra');
  assert.deepEqual(results[1], new Set(['1']));
  assert.deepEqual(await resolver.resolve('g'), new Set(['1']));
  assert.equal(calls, 1);
  t.mock.timers.tick(30001);
  assert.deepEqual(await resolver.resolve('g'), new Set(['2']));
});

test('a removed member cannot return through a late read after invalidation', async () => {
  let finish!: (members: Array<{ userId: string }>) => void;
  let calls = 0;
  const resolver = fixture(async () =>
    ++calls === 1
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : [],
  );
  const first = resolver.resolve('g');
  resolver.invalidate('g');
  assert.deepEqual(await resolver.resolve('g'), new Set());
  finish([{ userId: 'removed' }]);
  assert.deepEqual(await first, new Set());
  assert.deepEqual(await resolver.resolve('g'), new Set());
  assert.equal(calls, 2);
});

test('failures are retryable and unrelated groups are evicted in insertion order', async () => {
  let calls = 0;
  const resolver = fixture(async () => {
    if (++calls === 1) throw new Error('offline');
    return [{ userId: String(calls) }];
  });
  await assert.rejects(resolver.resolve('g'), /offline/);
  assert.deepEqual(await resolver.resolve('g'), new Set(['2']));
  for (let i = 0; i < 512; i++) await resolver.resolve(String(i));
  assert.deepEqual(await resolver.resolve('g'), new Set(['515']));
});
