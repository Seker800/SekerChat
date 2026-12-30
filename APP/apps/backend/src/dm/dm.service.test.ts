import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { test } from 'node:test';
import { DmService } from './dm.service';

for (const isBot of [false, true]) {
  test(`createOrGetDM rejects CLI bot targets (isBot=${isBot})`, async () => {
    const service = new DmService(
      { user: { findUnique: async () => ({ id: 'bot', role: 'CLI_BOT', isBot }) } } as never,
      {} as never,
      {} as never,
    );
    await assert.rejects(
      () => service.createOrGetDM('user-1', 'bot'),
      (error: unknown) => error instanceof BadRequestException && error.message.includes('机器人已停用'),
    );
  });
}

test('a concurrent DM winner is read outside the failed transaction', async () => {
  const { Prisma } = await import('@prisma/client');
  let failed = false;
  const winner = { id: 'dm', members: [{ user: { id: 'a' } }, { user: { id: 'b' } }], latestMessage: null };
  const service = new DmService({
    user: { findUnique: async () => ({ id: 'b', role: 'MEMBER', isBot: false }) },
    group: { findUnique: async () => failed ? winner : null, findMany: async () => [] },
    message: { findFirst: async () => null },
    $transaction: async (fn: (tx: unknown) => unknown) => fn({ group: {
      findUnique: async () => { if (failed) throw new Error('transaction aborted'); return null; },
      create: async () => { failed = true; throw new Prisma.PrismaClientKnownRequestError('unique', { code: 'P2002', clientVersion: '6.19.3' }); },
    } }),
  } as never, { serializeGroup: async (group: unknown) => group } as never, {} as never);
  assert.equal((await service.createOrGetDM('a', 'b') as { id: string }).id, 'dm');
});

test('reopening a DM restores a participant removed by older leave behavior', async () => {
  const restored: string[] = [];
  const group = { id: 'dm', members: [{ user: { id: 'b' } }], latestMessage: null };
  const tx = {
    groupMember: { upsert: async ({ create }: { create: { userId: string } }) => { restored.push(create.userId); } },
    group: { findUniqueOrThrow: async () => ({ ...group, members: [{ user: { id: 'a' } }, ...group.members] }) },
  };
  const service = new DmService({
    user: { findUnique: async () => ({ id: 'b', role: 'MEMBER', isBot: false }) },
    group: { findUnique: async () => group },
    message: { findFirst: async () => null },
    $transaction: async (fn: (tx: unknown) => unknown) => fn(tx),
  } as never, { serializeGroup: async (value: unknown) => value } as never, {} as never);
  await service.createOrGetDM('a', 'b');
  assert.deepEqual(restored, ['a']);
});
