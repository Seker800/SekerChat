import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { UploadsService } from './uploads.service';

const completedDriveSession = {
  id: 'session-1',
  kind: 'DRIVE_FILE',
  status: 'COMPLETED',
  originalName: 'report.txt',
  mimeType: 'text/plain',
  size: 12n,
  objectKey: 'users/user-1/report.txt',
  multipartUploadId: 'multipart-1',
  completionParts: null,
  uploaderId: 'user-1',
  groupId: null,
  subscriptionAttachmentId: null,
  albumPhotoId: null,
  driveParentId: null,
  objectCleanupPending: false,
  assembledAt: null,
  finalizationStartedAt: null,
  finalizationAttempts: 1,
  lastError: null,
  completedAt: new Date('2026-12-04T00:00:00.000Z'),
  abortedAt: null,
  createdAt: new Date('2026-12-04T00:00:00.000Z'),
  updatedAt: new Date('2026-12-04T00:00:00.000Z'),
};

function createService(
  driveService: Record<string, unknown> = {},
  session: Record<string, unknown> = completedDriveSession,
) {
  const prisma = {
    uploadSession: {
      findUnique: async () => session,
    },
  };
  const files = {
    normalizeDirectUploadOriginalName: (name: string) => name,
  };
  return new UploadsService(
    prisma as never,
    files as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    undefined,
    undefined,
    driveService as never,
  );
}

function responseCode(error: unknown): unknown {
  return error instanceof BadRequestException || error instanceof NotFoundException
    ? (error.getResponse() as { code?: string }).code
    : undefined;
}

test('a completed drive session whose file was deleted ends instead of resuming', async () => {
  const service = createService({ findEntryByStorageKey: async () => null });

  await assert.rejects(service.getUploadedParts('user-1', 'session-1'), (error) => {
    assert.ok(error instanceof NotFoundException);
    assert.equal(responseCode(error), 'UPLOAD_SESSION_ENDED');
    return true;
  });
});

test('a completed drive session still resumes to its existing file', async () => {
  const service = createService({ findEntryByStorageKey: async () => ({ id: 'entry-1' }) });

  await assert.rejects(service.getUploadedParts('user-1', 'session-1'), (error) => {
    assert.ok(error instanceof BadRequestException);
    assert.equal(responseCode(error), 'UPLOAD_SESSION_COMPLETED');
    return true;
  });
});

test('a drive file name that cannot be stored is rejected before any bytes move', async () => {
  const service = createService();

  await assert.rejects(
    service.initiateUpload('user-1', {
      kind: 'DRIVE_FILE',
      fileName: `${'x'.repeat(121)}.txt`,
      mimeType: 'text/plain',
      size: 10,
    } as never),
    BadRequestException,
  );
});

test('completing an already-finished drive upload whose file was deleted returns 404', async () => {
  const service = createService({ findEntryByStorageKey: async () => null });

  await assert.rejects(service.completeUpload('user-1', 'session-1', []), (error) => {
    assert.ok(error instanceof NotFoundException);
    assert.equal(responseCode(error), 'UPLOAD_SESSION_ENDED');
    return true;
  });
});

test('completing an already-finished drive upload returns the existing file', async () => {
  const service = createService({
    findEntryByStorageKey: async () => ({
      id: 'entry-1',
      name: 'report.txt',
      mimeType: 'text/plain',
      size: 12n,
      createdAt: new Date('2026-12-04T00:00:00.000Z'),
    }),
    toUploadFileView: (entry: { id: string; name: string; size: bigint }) => ({
      ...entry,
      size: Number(entry.size),
      contentUrl: 'http://api.local/api/drive/entries/entry-1/content',
      downloadUrl: 'http://api.local/api/drive/entries/entry-1/download-url',
    }),
  });

  const result = await service.completeUpload('user-1', 'session-1', []);

  assert.equal(result.kind, 'DRIVE_FILE');
  assert.equal(result.kind === 'DRIVE_FILE' ? result.file.id : '', 'entry-1');
});

test('a terminally failed upload session ends instead of resuming forever', async () => {
  const service = createService(
    {},
    { ...completedDriveSession, status: 'FAILED', finalizationAttempts: 10 },
  );

  await assert.rejects(service.getUploadedParts('user-1', 'session-1'), (error) => {
    assert.ok(error instanceof NotFoundException);
    assert.equal(responseCode(error), 'UPLOAD_SESSION_ENDED');
    return true;
  });
});

test('completing a terminally failed upload session ends instead of retrying storage', async () => {
  const service = createService(
    {},
    { ...completedDriveSession, status: 'FAILED', finalizationAttempts: 10 },
  );

  await assert.rejects(service.completeUpload('user-1', 'session-1', []), (error) => {
    assert.ok(error instanceof NotFoundException);
    assert.equal(responseCode(error), 'UPLOAD_SESSION_ENDED');
    return true;
  });
});
