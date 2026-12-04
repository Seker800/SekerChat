import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { DriveEntryKind } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DriveService } from './drive.service';
import { DriveQuotaExceededException, DriveQuotaService } from './drive-quota.service';
import { DriveStorageService } from './drive-storage.service';

const url = process.env.TEST_DATABASE_URL;
if (url && !['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(url).hostname)) {
  throw new Error('Drive integration tests require an isolated loopback database.');
}

const urls = {
  content: (id: string) => `http://api.local/api/drive/entries/${id}/content`,
  download: (id: string) => `http://api.local/api/drive/entries/${id}/download-url`,
};

test(
  'a personal drive tree, quota and cascade delete behave on PostgreSQL',
  { skip: !url },
  async () => {
    process.env.DATABASE_URL = url;
    const prisma = new PrismaService();
    await prisma.$connect();
    const suffix = randomUUID();
    const purgeKeys: string[] = [];

    try {
      const owner = await prisma.user.create({
        data: { email: `drive-owner-${suffix}@review.test`, driveQuotaBytes: 100n },
      });
      const stranger = await prisma.user.create({
        data: { email: `drive-stranger-${suffix}@review.test` },
      });
      const quota = new DriveQuotaService(prisma, {
        getDriveQuotaBytes: async () => 100n,
      } as never);
      const storage = new DriveStorageService(prisma);
      const service = new DriveService(prisma, {} as never, quota, storage, urls as never);

      const project = await service.createFolder(owner.id, '项目', null);
      const archive = await service.createFolder(owner.id, '归档', project.id);
      assert.equal(archive.parentId, project.id);

      const nested = await service.listEntries(owner.id, archive.id);
      assert.deepEqual(
        nested.breadcrumb.map((item) => item.name),
        ['项目', '归档'],
      );

      const fileKey = storage.buildStorageKey(owner.id, 'report.txt');
      const file = await prisma.$transaction((tx) =>
        service.createEntryFromUpload(tx, {
          ownerId: owner.id,
          parentId: archive.id,
          name: 'report.txt',
          storageKey: fileKey,
          mimeType: 'text/plain',
          size: 30n,
        }),
      );
      assert.equal(file.kind, DriveEntryKind.FILE);

      // A second upload with the same name is suffixed instead of failing.
      const duplicate = await prisma.$transaction((tx) =>
        service.createEntryFromUpload(tx, {
          ownerId: owner.id,
          parentId: archive.id,
          name: 'report.txt',
          storageKey: storage.buildStorageKey(owner.id, 'report.txt'),
          mimeType: 'text/plain',
          size: 30n,
        }),
      );
      assert.equal(duplicate.name, 'report (2).txt');

      const listed = await service.listEntries(owner.id, archive.id);
      assert.deepEqual(
        listed.entries.map((entry) => entry.name),
        ['report (2).txt', 'report.txt'],
      );

      // A 30-byte file already fits inside 100 bytes; 80 more must be rejected.
      await assert.rejects(
        prisma.$transaction((tx) =>
          service.createEntryFromUpload(tx, {
            ownerId: owner.id,
            parentId: archive.id,
            name: 'huge.bin',
            storageKey: storage.buildStorageKey(owner.id, 'huge.bin'),
            mimeType: 'application/octet-stream',
            size: 80n,
          }),
        ),
        DriveQuotaExceededException,
      );

      const usage = await service.getUsage(owner.id);
      assert.equal(usage.usedBytes, '60');
      assert.equal(usage.quotaBytes, '100');
      assert.equal(usage.fileCount, 2);

      await assert.rejects(service.createFolder(owner.id, '项目', null), ConflictException);
      await assert.rejects(
        service.updateEntry(owner.id, project.id, { parentId: archive.id }),
        BadRequestException,
      );
      await assert.rejects(
        service.updateEntry(owner.id, file.id, { name: 'report (2).txt' }),
        ConflictException,
      );
      await assert.rejects(service.getEntryOrThrow(stranger.id, file.id), NotFoundException);

      const storageKeys = [fileKey, duplicate.storageKey!];
      const removed = await service.deleteEntry(owner.id, project.id);
      assert.equal(removed.deletedCount, 4);
      assert.equal(removed.freedBytes, '60');
      assert.equal(await prisma.driveEntry.count({ where: { ownerId: owner.id } }), 0);

      const jobs = await prisma.drivePurgeJob.findMany({
        where: { storageKey: { in: storageKeys } },
        select: { storageKey: true },
      });
      assert.deepEqual(jobs.map((job) => job.storageKey).sort(), [...storageKeys].sort());
      purgeKeys.push(...storageKeys);

      // The UploadSession target constraint must accept DRIVE_FILE and keep
      // rejecting a group upload without a group.
      const sessionKey = storage.buildStorageKey(owner.id, 'session.bin');
      await prisma.uploadSession.create({
        data: {
          kind: 'DRIVE_FILE',
          originalName: 'session.bin',
          mimeType: 'application/octet-stream',
          size: 1n,
          objectKey: sessionKey,
          multipartUploadId: `mpu-${suffix}`,
          uploaderId: owner.id,
        },
      });
      await assert.rejects(
        prisma.uploadSession.create({
          data: {
            kind: 'CHAT_ATTACHMENT',
            originalName: 'bad.bin',
            mimeType: 'application/octet-stream',
            size: 1n,
            objectKey: `${sessionKey}-bad`,
            multipartUploadId: `mpu-bad-${suffix}`,
            uploaderId: owner.id,
          },
        }),
      );
    } finally {
      await prisma.drivePurgeJob.deleteMany({ where: { storageKey: { in: purgeKeys } } });
      await prisma.user.deleteMany({
        where: {
          email: {
            in: [`drive-owner-${suffix}@review.test`, `drive-stranger-${suffix}@review.test`],
          },
        },
      });
      await prisma.$disconnect();
    }
  },
);
