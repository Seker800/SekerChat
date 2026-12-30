import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { MessageType } from '@prisma/client';
import { MessageApplicationService } from './message-application.service';

function createMessage() {
  return {
    id: 'message-1',
    groupId: 'group-1',
    senderId: 'user-1',
    eventSequence: 12n,
    type: MessageType.TEXT,
    text: 'hello bot',
    attachmentFileId: null,
    mentionedUserIds: ['bot-1'],
    replyToMessageId: null,
    revokedAt: null,
    editedAt: null,
    createdAt: new Date('2026-05-01T00:00:00.000Z'),
    sender: {
      id: 'user-1',
      email: 'user-1@example.com',
      displayName: 'User 1',
      avatarStorageKey: null,
    },
    attachmentFile: null,
    replyToMessage: null,
  };
}

test('MessageApplicationService delivers persisted messages to realtime', async () => {
  const calls: string[] = [];
  const message = createMessage();

  const serializeCalls: unknown[][] = [];
  const receiptReads: string[] = [];
  const service = new MessageApplicationService(
    {
      listMessageReceiptMembers: async (groupId: string) => {
        receiptReads.push(groupId);
        return [];
      },
    } as never,
    {
      serializeMessage: (...args: unknown[]) => {
        serializeCalls.push(args);
        return { id: message.id, type: 'text', replyTo: null };
      },
    } as never,
    {
      publishCreated: async (groupId: string, eventId: bigint) => {
        calls.push(`realtime:${groupId}:${eventId.toString()}`);
      },
    } as never,
  );

  await service.deliverUserMessageCreated(message as never);

  assert.deepEqual(calls, ['realtime:group-1:12']);
  // The broadcast carries no read receipt and must not read the member list.
  assert.deepEqual(serializeCalls[0]?.slice(1), [[], false]);
  assert.deepEqual(receiptReads, []);
});

test('QQ source messages reach realtime without reading receipts', async () => {
  let deliveries = 0;
  let receiptReads = 0;
  const service = new MessageApplicationService(
    {
      listMessageReceiptMembers: async () => {
        receiptReads++;
        return [];
      },
    } as never,
    { serializeMessage: async () => ({}) } as never,
    {
      publishCreated: async () => {
        deliveries++;
      },
      publishUpdated: async () => {
        deliveries++;
      },
    } as never,
  );
  const message = {
    ...createMessage(),
    externalAuthor: {
      id: 'qq-user',
      platform: 'qq',
      displayName: '群友',
      occurredAt: new Date().toISOString(),
    },
  };
  await service.deliverUserMessageCreated(message as never);
  await service.deliverUserMessageCreated({ ...message, revokedAt: new Date() } as never);
  assert.equal(deliveries, 2);
  assert.equal(receiptReads, 0);
});

test('an outbox replay after revocation sends only an update', async () => {
  const calls: string[] = [];
  const service = new MessageApplicationService(
    {} as never,
    { serializeMessage: async () => ({ id: 'message-1' }) } as never,
    {
      publishCreated: async () => calls.push('created'),
      publishUpdated: async () => calls.push('updated'),
    } as never,
  );
  await service.deliverUserMessageCreated({ ...createMessage(), revokedAt: new Date() } as never);
  assert.deepEqual(calls, ['updated']);
});
