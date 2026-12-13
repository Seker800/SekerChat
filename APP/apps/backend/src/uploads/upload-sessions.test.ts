import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ForbiddenException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { UploadSessions } from './upload-sessions';

test('part and abort read only their six required columns and check ownership', async () => {
  const prisma = new PrismaService();
  const sessions = new UploadSessions(prisma);
  const queries: string[][] = [];
  Object.assign(prisma.uploadSession, {
    findUnique: async ({ select }: { select: Record<string, boolean> }) => {
      queries.push(Object.keys(select).sort());
      return { id: 's', uploaderId: 'owner', status: 'INITIATED' };
    },
  });
  const common = ['id', 'uploaderId', 'status', 'objectKey', 'multipartUploadId'];
  await sessions.getActiveSessionOrThrow('s', 'owner');
  await sessions.getAbortSessionOrThrow('s', 'owner');
  assert.deepEqual(queries, [
    [...common, 'size'].sort(),
    [...common, 'subscriptionAttachmentId'].sort(),
  ]);
  await assert.rejects(sessions.getActiveSessionOrThrow('s', 'other'), ForbiddenException);
  await assert.rejects(sessions.getAbortSessionOrThrow('s', 'other'), ForbiddenException);
});
