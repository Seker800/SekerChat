import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { UploadCleanupService } from './upload-cleanup.service';

const url = process.env.TEST_DATABASE_URL;
test(
  'one reference lookup per candidate protects originals, thumbnails and drive entries',
  { skip: !url },
  async () => {
    assert.ok(url && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname));
    let queries = 0;
    const db = new PrismaClient({ datasourceUrl: url }).$extends({
      query: {
        $queryRaw({ args, query }) {
          queries++;
          return query(args);
        },
      },
    });
    const key = randomUUID();
    try {
      await db.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { email: key + '@example.invalid' } });
        await tx.driveEntry.create({
          data: {
            name: 'file',
            ownerId: user.id,
            storageKey: key,
            kind: 'FILE',
          },
        });
        await tx.albumPhoto.create({
          data: {
            originalName: 'photo',
            storageKey: key + 'p',
            smallThumbnailStorageKey: key + 's',
            thumbnailStorageKey: key + 't',
            mimeType: 'image/png',
            size: 1n,
            width: 1,
            height: 1,
            uploaderId: user.id,
            revision: -BigInt(Date.now()),
          },
        });
        const keys = [key, key + 'p', key + 's', key + 't', key + 'missing'];
        const attempted: string[] = [];
        let batch = 0;
        const service = new UploadCleanupService(
          {
            $queryRaw: tx.$queryRaw.bind(tx),
            uploadSession: {
              findMany: async () =>
                batch++ ? [] : keys.map((objectKey) => ({ id: objectKey, objectKey })),
              updateMany: async () => ({ count: 1 }),
            },
          } as never,
          {
            hasS3Object: async () => true,
            deleteS3Object: async (id: string) => {
              attempted.push(id);
              return true;
            },
          } as never,
        );
        const before = queries;
        await service.cleanupExpiredUnreferencedObjects();
        assert.deepEqual(attempted, [key + 'missing']);
        assert.equal(queries - before, keys.length);
        await tx.albumPhoto.deleteMany({ where: { uploaderId: user.id } });
        await tx.user.delete({ where: { id: user.id } });
      });
    } finally {
      await db.$disconnect();
    }
  },
);
