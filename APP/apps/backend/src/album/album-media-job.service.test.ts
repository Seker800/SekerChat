import assert from 'node:assert/strict';
import test from 'node:test';
import { AlbumMediaJobService } from './album-media-job.service';

test('claimNext atomically claims one due job and recovers an expired lease', async () => {
  const rawQueries: unknown[] = [];
  const updates: any[] = [];
  const transaction = {
    $queryRaw: async (query: unknown) => {
      rawQueries.push(query);
      return [{ id: 'job-1', photoId: 'photo-1', kind: 'GENERATE_THUMBNAIL', attempts: 2 }];
    },
    albumMediaJob: {
      update: async (args: unknown) => {
        updates.push(args);
        return { id: 'job-1', photoId: 'photo-1', kind: 'GENERATE_THUMBNAIL', attempts: 3 };
      },
    },
  };
  const prisma = {
    $transaction: async (callback: (tx: typeof transaction) => unknown) => callback(transaction),
  };
  const service = new AlbumMediaJobService(prisma as never);

  const claimed = await service.claimNext();

  assert.equal(claimed?.id, 'job-1');
  assert.equal(rawQueries.length, 1);
  assert.match((rawQueries[0] as { strings: string[] }).strings.join(''), /FOR UPDATE SKIP LOCKED/);
  assert.match((rawQueries[0] as { strings: string[] }).strings.join(''), /PROCESSING/);
  assert.equal(updates[0].data.status, 'PROCESSING');
  assert.deepEqual(updates[0].data.attempts, { increment: 1 });
  assert.ok(updates[0].data.lockedAt instanceof Date);
  assert.equal(updates[0].data.lastError, null);
});

test('claimNext falls back to the pending queue ordered by priority', async () => {
  const rawQueries: string[] = [];
  const transaction = {
    $queryRaw: async (query: { strings: string[] }) => {
      rawQueries.push(query.strings.join(''));
      return rawQueries.length === 1
        ? []
        : [{ id: 'job-2', photoId: 'photo-2', kind: 'PURGE_PHOTO', attempts: 0 }];
    },
    albumMediaJob: {
      update: async () => ({ id: 'job-2', photoId: 'photo-2', kind: 'PURGE_PHOTO', attempts: 1 }),
    },
  };
  const service = new AlbumMediaJobService({
    $transaction: async (callback: (tx: typeof transaction) => unknown) => callback(transaction),
  } as never);

  const claimed = await service.claimNext();

  assert.equal(claimed?.id, 'job-2');
  assert.equal(rawQueries.length, 2);
  assert.match(rawQueries[1]!, /ORDER BY "priority" ASC, "availableAt" ASC/);
});

test('markFailed retries with bounded exponential backoff before terminal failure', async () => {
  const updates: any[] = [];
  const service = new AlbumMediaJobService({
    albumMediaJob: { update: async (args: unknown) => updates.push(args) },
  } as never);

  await service.markFailed({ id: 'job-1', attempts: 3 } as never, new Error('temporary'));
  await service.markFailed({ id: 'job-2', attempts: 12 } as never, new Error('permanent'));

  assert.equal(updates[0].data.status, 'PENDING');
  assert.ok(updates[0].data.availableAt instanceof Date);
  assert.equal(updates[1].data.status, 'FAILED');
  assert.equal(updates[1].data.availableAt, undefined);
});

test('publishing a thumbnail advances the album revision in the completion transaction', async () => {
  const changes: string[] = [];
  const transaction = {
    albumMediaJob: { delete: async () => { changes.push('complete'); return { kind: 'GENERATE_THUMBNAIL' }; } },
    albumState: { upsert: async () => { changes.push('revision'); return { revision: 2n }; } },
  };
  const service = new AlbumMediaJobService({ $transaction: async (callback: (tx: unknown) => unknown) => {
    changes.push('begin'); await callback(transaction); changes.push('commit');
  } } as never);
  await service.markCompleted('job-1');
  assert.deepEqual(changes, ['begin', 'complete', 'revision', 'commit']);
});
