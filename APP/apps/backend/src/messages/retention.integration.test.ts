import 'reflect-metadata';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { RetentionService } from './retention.service';

const url = process.env.TEST_DATABASE_URL;

test(
  'capacity retention counts distinct files and thumbnails, batches work and preserves references',
  {
    skip: !url,
  },
  async () => {
    assert.ok(url);
    const source = new URL(url);
    assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(source.hostname));
    // Retention intentionally spans every group. Never run it against the caller's schema.
    const database = 'retention_' + randomUUID().replaceAll('-', '');
    const admin = new PrismaClient({ datasourceUrl: url });
    source.pathname = '/' + database;
    const isolated = source.toString();
    const db = new PrismaClient({ datasourceUrl: isolated });
    try {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${database}"`);
      execFileSync(
        process.execPath,
        [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
        {
          env: { ...process.env, DATABASE_URL: isolated },
          stdio: 'pipe',
        },
      );
      const user = await db.user.create({ data: { email: 'retention@example.invalid' } });
      const group = await db.group.create({ data: { name: 'test', createdById: user.id } });
      const gib = 1024n ** 3n;
      const files = Array.from({ length: 501 }, (_, i) => ({
        id: 'old-' + i.toString().padStart(3, '0'),
        size: 1n,
        attachedAt: new Date(1),
        thumbnailSize: 1,
      }));
      files.push({ id: 'keep', size: gib - 1n, attachedAt: new Date(2), thumbnailSize: 0 });
      await db.fileObject.createMany({
        data: files.map((file) => ({
          ...file,
          storageKey: file.id,
          groupId: group.id,
          uploaderId: user.id,
          mimeType: 'application/octet-stream',
          originalName: file.id,
        })),
      });
      await db.message.createMany({
        data: [...files, files[0]!, files.at(-1)!].map(({ id }) => ({
          groupId: group.id,
          senderId: user.id,
          type: 'FILE',
          attachmentFileId: id,
        })),
      });

      const extra = {
        size: 10n,
        uploaderId: user.id,
        groupId: group.id,
        originalName: 'protected',
        mimeType: 'application/octet-stream',
      };
      await db.fileObject.createMany({
        data: ['avatar', 'artifact', 'share', 'recent'].map((id) => ({
          ...extra,
          id,
          storageKey: id,
          attachedAt: id === 'recent' ? null : new Date(),
        })),
      });
      await db.message.create({
        data: {
          senderId: user.id,
          groupId: group.id,
          type: 'TEXT',
          externalAvatarFileId: 'avatar',
        },
      });
      await db.groupArtifact.create({
        data: {
          ...extra,
          storedName: 'artifact',
          relativePath: 'artifact',
          sourceFileId: 'artifact',
        },
      });
      await db.fileShare.create({
        data: {
          fileId: 'share',
          creatorId: user.id,
          publicTokenHash: 'fixture',
          encryptedPublicToken: 'fixture',
          passwordHash: 'fixture',
          encryptedPassword: 'fixture',
          expiresAt: new Date(Date.now() + 60000),
        },
      });
      await db.message.createMany({
        data: Array.from({ length: 501 }, () => ({
          senderId: user.id,
          groupId: group.id,
          type: 'TEXT' as const,
          createdAt: new Date(1),
        })),
      });
      const candidates = new Set<string>();
      let capacity = 2;
      const service = new RetentionService(
        db as never,
        {
          getPolicy: async () => ({
            textRetentionDays: 30,
            fileRetentionSizeGB: capacity,
            imageRetentionSizeGB: 1,
          }),
        } as never,
        {
          retire: async (id: string) => {
            candidates.add(id);
            return false;
          },
        } as never,
      );
      await service.enforceRetention();
      assert.equal(candidates.size, 0);
      assert.equal(await db.message.count({ where: { type: 'TEXT' } }), 1);
      assert.equal(await db.message.count({ where: { type: 'FILE', attachmentFileId: null } }), 0);

      capacity = 1;
      await service.enforceRetention();
      assert.equal(
        await db.message.count({ where: { type: 'FILE', attachmentFileId: null } }),
        502,
      );
      assert.equal(await db.message.count({ where: { attachmentFileId: 'keep' } }), 2);
      assert.equal(candidates.size, 501);
      assert.ok(!candidates.has('keep'));
    } finally {
      await db.$disconnect();
      await admin.$executeRawUnsafe(`DROP DATABASE IF EXISTS "${database}"`);
      await admin.$disconnect();
    }
  },
);
