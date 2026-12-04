import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { DriveEntryKind } from '@prisma/client';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { DRIVE_ENTRY_PAGE_LIMIT } from '@sekerchat/shared';
import { DriveService } from './drive.service';

const now = new Date('2026-12-01T10:00:00.000Z');
const urls = {
  content: (id: string) => `http://api.local/api/drive/entries/${id}/content`,
  download: (id: string) => `http://api.local/api/drive/entries/${id}/download-url`,
};

function record(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: 'entry-1',
    ownerId: 'user-1',
    parentId: null,
    kind: DriveEntryKind.FILE,
    name: 'demo.txt',
    storageKey: 'users/user-1/demo.txt',
    mimeType: 'text/plain',
    size: 12n,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function createService(
  overrides: {
    prisma?: Record<string, unknown>;
    storage?: Record<string, unknown>;
    quota?: Record<string, unknown>;
  } = {},
) {
  const purgeCalls: string[][] = [];
  const prisma: Record<string, unknown> = {
    driveEntry: {
      findFirst: async () => null,
      findMany: async () => [],
      create: async () => record(),
      update: async () => record(),
      deleteMany: async () => ({ count: 0 }),
      count: async () => 0n,
      aggregate: async () => ({ _sum: { size: 0n } }),
    },
    drivePurgeJob: { createMany: async () => ({ count: 0 }) },
    $queryRaw: async () => [],
    ...(overrides.prisma ?? {}),
  };
  prisma.$transaction = async <T>(callback: (tx: unknown) => Promise<T>): Promise<T> =>
    callback(prisma);
  const storage = {
    enqueuePurge: async (keys: string[]) => {
      purgeCalls.push([...keys]);
    },
    buildStorageKey: () => 'users/user-1/new',
    ...(overrides.storage ?? {}),
  };
  const quota = {
    getQuotaBytes: async () => 100n,
    assertCanAddInTransaction: async () => undefined,
    ...(overrides.quota ?? {}),
  };
  const service = new DriveService(
    prisma as never,
    {} as never,
    quota as never,
    storage as never,
    urls as never,
  );
  return { service, prisma, purgeCalls };
}

test('listEntries maps folders and files and only files carry a content URL', async () => {
  const { service } = createService({
    prisma: {
      driveEntry: {
        findMany: async () => [
          record({
            id: 'folder-1',
            kind: DriveEntryKind.FOLDER,
            name: '图片',
            storageKey: null,
            mimeType: null,
            size: 0n,
          }),
          record({ id: 'file-1', size: 123n }),
        ],
      },
    },
  });

  const result = await service.listEntries('user-1', null);

  assert.equal(result.parentId, null);
  assert.deepEqual(result.breadcrumb, []);
  assert.equal(result.truncated, false);
  assert.equal(result.entries[0].kind, DriveEntryKind.FOLDER);
  assert.equal(result.entries[0].contentUrl, null);
  assert.equal(result.entries[1].contentUrl, 'http://api.local/api/drive/entries/file-1/content');
  assert.equal(result.entries[1].size, 123);
});

test('listEntries caps a huge folder and reports truncation', async () => {
  const rows = Array.from({ length: DRIVE_ENTRY_PAGE_LIMIT + 1 }, (_, index) =>
    record({ id: `file-${index}`, name: `file-${index}.txt` }),
  );
  const { service } = createService({
    prisma: { driveEntry: { findMany: async () => rows } },
  });

  const result = await service.listEntries('user-1', null);

  assert.equal(result.truncated, true);
  assert.equal(result.entries.length, DRIVE_ENTRY_PAGE_LIMIT);
  assert.equal(result.nextCursor, `file-${DRIVE_ENTRY_PAGE_LIMIT - 1}`);
});

test('createFolder rejects a duplicate name before inserting', async () => {
  let created = false;
  const { service } = createService({
    prisma: {
      driveEntry: {
        findFirst: async () => ({ id: 'existing' }),
        create: async () => {
          created = true;
          return record();
        },
      },
    },
  });

  await assert.rejects(service.createFolder('user-1', '图片', null), ConflictException);
  assert.equal(created, false);
});

test('createFolder rejects names that are paths', async () => {
  const { service } = createService();
  await assert.rejects(service.createFolder('user-1', 'a/b', null), BadRequestException);
});

test('deleteEntry removes the whole subtree and queues every object for purge', async () => {
  const deletedIds: string[] = [];
  let purgeKeys: string[] = [];
  const { service } = createService({
    prisma: {
      driveEntry: {
        findFirst: async () =>
          record({ id: 'root', kind: DriveEntryKind.FOLDER, storageKey: null, size: 0n }),
        deleteMany: async ({ where }: { where: { id: { in: string[] } } }) => {
          deletedIds.push(...where.id.in);
          return { count: where.id.in.length };
        },
      },
      $queryRaw: async () => [
        { id: 'root', storageKey: null, size: 0n },
        { id: 'child', storageKey: 'users/user-1/a.txt', size: 7n },
      ],
    },
    storage: {
      enqueuePurge: async (keys: string[]) => {
        purgeKeys = [...keys];
      },
    },
  });

  const result = await service.deleteEntry('user-1', 'root');

  assert.equal(result.deletedCount, 2);
  assert.equal(result.freedBytes, '7');
  assert.deepEqual(deletedIds.sort(), ['child', 'root']);
  assert.deepEqual(purgeKeys, ['users/user-1/a.txt']);
});

test('updateEntry refuses to move a folder into its own subtree', async () => {
  const { service } = createService({
    prisma: {
      driveEntry: {
        findFirst: async ({ where }: { where: { id: string } }) =>
          where.id === 'folder-1'
            ? record({ id: 'folder-1', kind: DriveEntryKind.FOLDER, storageKey: null, size: 0n })
            : record({
                id: 'child-folder',
                kind: DriveEntryKind.FOLDER,
                storageKey: null,
                size: 0n,
              }),
      },
      $queryRaw: async () => [{ id: 'child-folder' }],
    },
  });

  await assert.rejects(
    service.updateEntry('user-1', 'folder-1', { parentId: 'child-folder' }),
    BadRequestException,
  );
});

test('entries owned by someone else are reported as missing', async () => {
  const { service } = createService({
    prisma: { driveEntry: { findFirst: async () => null } },
  });
  await assert.rejects(service.getEntryOrThrow('user-1', 'foreign'), NotFoundException);
});

test('createEntryFromUpload suffixes a duplicate file name', async () => {
  const calls: string[] = [];
  let createdName = '';
  const { service, prisma } = createService({
    prisma: {
      driveEntry: {
        findFirst: async ({ where }: { where: { id?: string; name?: string } }) => {
          if (where.id) return { id: 'parent' };
          calls.push(where.name ?? '');
          return where.name === 'report.txt' ? { id: 'taken' } : null;
        },
        create: async ({ data }: { data: { name: string } }) => {
          createdName = data.name;
          return record({ name: data.name });
        },
      },
    },
  });

  const entry = await service.createEntryFromUpload(prisma as never, {
    ownerId: 'user-1',
    parentId: 'parent',
    name: 'report.txt',
    storageKey: 'users/user-1/x',
    mimeType: 'text/plain',
    size: 5n,
  });

  assert.deepEqual(calls, ['report.txt', 'report (2).txt']);
  assert.equal(createdName, 'report (2).txt');
  assert.equal(entry.name, 'report (2).txt');
});
