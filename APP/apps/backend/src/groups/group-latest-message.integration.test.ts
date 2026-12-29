import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { PrismaClient } from '@prisma/client';
import { loadLatestMessage, loadLatestMessages } from './group-latest-message';

const url = process.env.TEST_DATABASE_URL;

test(
  'list and detail follow the timeline sequence and omit revoked previews',
  { skip: !url },
  async () => {
    assert.ok(url && ['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname));
    const db = new PrismaClient({ datasourceUrl: url });
    try {
      await db.$transaction(async (tx) => {
        const user = await tx.user.create({ data: { email: randomUUID() + '@example.invalid' } });
        const group = await tx.group.create({ data: { name: 'sample', createdById: user.id } });
        const data = { senderId: user.id, groupId: group.id, type: 'TEXT' as const };
        await tx.message.create({ data: { ...data, text: 'older' } });
        const last = await tx.message.create({
          data: { ...data, text: 'latest', createdAt: new Date(1) },
        });
        for (const text of ['latest', null]) {
          const one = await loadLatestMessage(tx as never, group.id);
          const batch = await loadLatestMessages(tx as never, [group.id]);
          assert.equal(one?.text, text);
          assert.deepEqual(one?.createdAt, last.createdAt);
          assert.deepEqual(one, batch.get(group.id));
          if (text)
            await tx.message.update({ where: { id: last.id }, data: { revokedAt: new Date() } });
        }
        await tx.group.delete({ where: { id: group.id } });
        await tx.user.delete({ where: { id: user.id } });
      });
    } finally {
      await db.$disconnect();
    }
  },
);
