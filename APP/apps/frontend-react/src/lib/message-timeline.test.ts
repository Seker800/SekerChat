import { describe, expect, it } from 'vitest';
import {
  mergeLatestMessagePage,
  mergeOlderMessagePage,
  receiveCreatedMessage,
  patchTimelineMessage,
  confirmTimelineMessage,
  refreshMessageTimeline,
} from './message-timeline';
import type { MessageResponse } from './messages-files-api';
const msg = (id: string, sequence: string): MessageResponse =>
  ({
    id,
    groupId: 'a',
    eventSequence: sequence,
    type: 'text',
    text: id,
    createdAt: '2026-10-30T00:00:00Z',
  }) as MessageResponse;

describe('message timeline', () => {
  it('does not create a partial page from an isolated event', () => {
    expect(receiveCreatedMessage(undefined, 'a', msg('1', '1'))).toBeUndefined();
  });
  it('inserts out-of-order delivery by the exact event sequence', () => {
    const current = {
      groupId: 'a',
      items: [msg('1', '9007199254740993'), msg('3', '9007199254740995')],
      nextCursor: 'old',
    };
    expect(
      receiveCreatedMessage(current, 'a', msg('2', '9007199254740994'))?.items.map((x) => x.id),
    ).toEqual(['1', '2', '3']);
  });
  it('patches loaded messages without inserting unknown edits or losing render keys', () => {
    const current = {
      groupId: 'a',
      items: [{ ...msg('1', '1'), clientKey: 'local' }],
      nextCursor: 'old',
    };
    expect(patchTimelineMessage(current, 'a', msg('unknown', '0'))).toBe(current);
    expect(
      patchTimelineMessage(current, 'a', { ...msg('1', '1'), text: 'edited' })?.items[0],
    ).toMatchObject({ text: 'edited', clientKey: 'local' });
  });
  it('keeps a known read receipt when a realtime update omits it', () => {
    const receipt = {
      totalRecipients: 2,
      readCount: 1,
      unreadCount: 1,
      readBy: [{ userId: 'u2', email: 'u2@example.com', displayName: 'U2', avatarUrl: '/a' }],
      unreadBy: [{ userId: 'u3', email: 'u3@example.com', displayName: 'U3', avatarUrl: '/b' }],
    };
    const current = {
      groupId: 'a',
      items: [{ ...msg('1', '1'), readReceipt: receipt }],
      nextCursor: null,
    };
    const next = receiveCreatedMessage(current, 'a', {
      ...msg('1', '1'),
      text: 'edited',
      readReceipt: null,
    });
    expect(next?.items[0]?.text).toBe('edited');
    expect(next?.items[0]?.readReceipt).toEqual(receipt);
  });
  it('deduplicates overlapping pages and retains the oldest cursor', () => {
    const current = { groupId: 'a', items: [msg('2', '2'), msg('3', '3')], nextCursor: 'cursor' };
    const next = mergeOlderMessagePage(current, {
      groupId: 'a',
      items: [msg('1', '1'), msg('2', '2')],
      nextCursor: null,
    });
    expect(next.items.map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(next.nextCursor).toBeNull();
  });
  it('preserves history and failed optimistic messages on refresh', () => {
    const failed = { ...msg('local', '9'), eventSequence: undefined, sendError: 'offline' };
    const next = mergeLatestMessagePage(
      { groupId: 'a', items: [msg('1', '1'), failed], nextCursor: 'old' },
      { groupId: 'a', items: [msg('2', '2')], nextCursor: 'recent' },
    );
    expect(next.items.map((x) => x.id)).toEqual(['1', '2', 'local']);
    expect(next.nextCursor).toBe('old');
  });
  it('uses the authoritative cursor when filling an optimistic-only partial cache', () => {
    const next = mergeLatestMessagePage(
      { groupId: 'a', items: [{ ...msg('local', '9'), isSending: true }], isPartial: true },
      { groupId: 'a', items: [msg('1', '1')], nextCursor: 'old' },
    );
    expect(next.nextCursor).toBe('old');
    expect(next.isPartial).toBeUndefined();
  });
  it('does not regress a newer edit with a delayed HTTP response', () => {
    const next = mergeLatestMessagePage(
      {
        groupId: 'a',
        items: [{ ...msg('1', '1'), text: 'new', editedAt: '2026-10-30T02:00:00Z' }],
      },
      { groupId: 'a', items: [msg('1', '1')] },
    );
    expect(next.items[0]?.text).toBe('new');
  });
  it('replaces an optimistic send once when realtime won the race', () => {
    const current = {
      groupId: 'a',
      items: [
        { ...msg('local', '1'), isSending: true },
        msg('server', '1'),
        { ...msg('next', '2'), isSending: true },
      ],
    };
    const next = confirmTimelineMessage(current, 'a', 'local', msg('server', '1'));
    expect(next.items.map((x) => x.id)).toEqual(['server', 'next']);
    expect(next.items[0]?.clientKey).toBe('local');
  });
  it('bridges reconnect gaps until a fetched page overlaps loaded history', async () => {
    const current = { groupId: 'a', items: [msg('1', '1')], nextCursor: 'old' };
    const calls: Array<string | undefined> = [];
    const next = await refreshMessageTimeline(
      async (cursor) => {
        calls.push(cursor);
        return cursor
          ? { groupId: 'a', items: [msg('1', '1'), msg('2', '2')], nextCursor: 'old' }
          : { groupId: 'a', items: [msg('3', '3')], nextCursor: 'bridge' };
      },
      () => current,
    );
    expect(calls).toEqual([undefined, 'bridge']);
    expect(next.items.map((x) => x.id)).toEqual(['1', '2', '3']);
    expect(next.nextCursor).toBe('old');
  });
  it('includes events and local sends that arrive while HTTP is in flight', async () => {
    let current = { groupId: 'a', items: [msg('1', '1')] };
    const next = await refreshMessageTimeline(
      async () => {
        current = { ...current, items: [...current.items, msg('3', '3')] };
        return { groupId: 'a', items: [msg('1', '1'), msg('2', '2')] };
      },
      () => current,
    );
    expect(next.items.map((x) => x.id)).toEqual(['1', '2', '3']);
  });
  it('rejects broken cursor loops instead of issuing unlimited requests', async () => {
    await expect(
      refreshMessageTimeline(
        async () => ({ groupId: 'a', items: [msg('3', '3')], nextCursor: 'same' }),
        () => ({ groupId: 'a', items: [msg('1', '1')] }),
      ),
    ).rejects.toThrow('游标');
  });
});

it('bridges from the last HTTP boundary even if a newer live event is already cached', async () => {
  const current = {
    groupId: 'a',
    items: [msg('1', '1'), msg('10', '10')],
    latestReadMessageId: '1',
    nextCursor: 'old',
  };
  const calls: Array<string | undefined> = [];
  const next = await refreshMessageTimeline(
    async (cursor) => {
      calls.push(cursor);
      return cursor
        ? { groupId: 'a', items: [msg('1', '1'), msg('5', '5')], nextCursor: 'old' }
        : { groupId: 'a', items: [msg('10', '10')], nextCursor: 'gap' };
    },
    () => current,
  );
  expect(calls).toEqual([undefined, 'gap']);
  expect(next.items.map((item) => item.id)).toEqual(['1', '5', '10']);
});

it('keeps history boundaries immutable and reconciles a replay with a changed sequence', () => {
  const current = {
    groupId: 'a',
    items: [msg('1', '1')],
    latestReadMessageId: '1',
    nextCursor: 'old',
  };
  const next = receiveCreatedMessage(current, 'a', msg('2', '2'));
  expect(current.items).toHaveLength(1);
  expect(next).toEqual({ ...current, items: [msg('1', '1'), msg('2', '2')] });
  expect(receiveCreatedMessage(next, 'a', msg('1', '3'))?.items).toEqual([
    msg('2', '2'),
    msg('1', '3'),
  ]);
});

it('keeps a newer revocation when the original send confirmation arrives late', () => {
  const local = { ...msg('pending', '1'), isSending: true, clientKey: 'render' };
  const revoked = { ...msg('server', '1'), revokedAt: '2026-12-29T00:00:01Z', text: null };
  const current = { groupId: 'a', items: [revoked, local] };
  const next = confirmTimelineMessage(current, 'a', local.id, msg('server', '1'));
  expect(next.items).toEqual([{ ...revoked, clientKey: 'render' }]);
});

it('patches an edit without sorting unrelated messages or undoing a revocation', () => {
  let reads = 0;
  const items = Array.from({ length: 1000 }, (_, i) => ({
    ...msg(String(i), String(i)),
    get eventSequence() {
      reads++;
      return String(i);
    },
  }));
  const current = { groupId: 'a', items };
  const revoked = { ...msg('400', '400'), revokedAt: '2026-12-29T00:00:01Z', text: null };
  const next = patchTimelineMessage(current, 'a', revoked);
  expect(reads).toBeLessThan(10);
  expect(next?.items[400]).toBe(revoked);
  expect(next?.items[399]).toBe(items[399]);
  expect(current.items[400]?.text).toBe('400');
  expect(patchTimelineMessage(next, 'a', msg('400', '400'))).toBe(next);
});

it('reconciles a long reconnect gap once and keeps the newest overlap and HTTP boundary', async () => {
  let reads = 0;
  const current = { groupId: 'a', items: [msg('1', '1')], nextCursor: 'old' };
  const next = await refreshMessageTimeline(
    async (cursor = '200') => {
      const n = Number(cursor);
      return {
        groupId: 'a',
        items: [
          {
            ...msg(String(n - 1), String(n - 1)),
            text: 'newer page',
            get eventSequence() {
              reads++;
              return String(n - 1);
            },
          },
          msg(cursor, cursor),
        ],
        nextCursor: String(n - 1),
      };
    },
    () => current,
  );
  expect(reads).toBeLessThan(2000);
  expect(next.items).toHaveLength(200);
  expect(next.items[50]?.text).toBe('newer page');
  expect(next.latestReadMessageId).toBe('200');
  expect(next.nextCursor).toBe('old');
});

it('clears quotes outside the loaded window and ignores stale previews of a loaded revocation', () => {
  const original = msg('1', '1');
  const reply = {
    ...msg('2', '2'),
    replyTo: { ...original, textPreview: 'private' },
  };
  const revoked = { ...original, revokedAt: '2026-12-29T00:00:01Z', text: null };
  const partial = { groupId: 'a', items: [reply] };
  const next = patchTimelineMessage(partial, 'a', revoked);
  expect(next?.items).toEqual([{ ...reply, replyTo: null }]);
  expect(partial.items[0]?.replyTo.textPreview).toBe('private');

  const loaded = { groupId: 'a', items: [revoked] };
  expect(receiveCreatedMessage(loaded, 'a', reply)?.items[1]?.replyTo).toBeNull();
  expect(mergeLatestMessagePage(loaded, partial).items[1]?.replyTo).toBeNull();
});

it('does not revive a cleared quote when the original is outside the loaded window', () => {
  const original = msg('1', '1');
  const reply = {
    ...msg('2', '2'),
    replyTo: { ...original, textPreview: 'private' },
  } as MessageResponse;
  const cleared = patchTimelineMessage({ groupId: 'a', items: [reply] }, 'a', {
    ...original,
    revokedAt: '2026-12-29T00:00:01Z',
    text: null,
  });
  const stale = { groupId: 'a', items: [reply] };
  expect(mergeLatestMessagePage(cleared, stale).items[0]?.replyTo).toBeNull();
  expect(receiveCreatedMessage(cleared, 'a', reply)?.items[0]?.replyTo).toBeNull();
  expect(confirmTimelineMessage(cleared, 'a', 'local', reply).items[0]?.replyTo).toBeNull();
  const updated = patchTimelineMessage(cleared, 'a', { ...reply, text: 'edited' });
  expect(updated?.items[0]).toMatchObject({ text: 'edited', replyTo: null });
});

it('stops reconnect at a deleted HTTP boundary without dropping live or local messages', async () => {
  const older = msg('old', '9007199254740990');
  const removed = msg('removed', '9007199254740993');
  const live = msg('live', '9007199254740996');
  const local = { ...msg('local', '1'), isSending: true };
  const current = {
    groupId: 'a',
    items: [older, removed, live, local],
    latestReadMessageId: removed.id,
    nextCursor: 'older',
  };
  const next = await refreshMessageTimeline(
    async (cursor) => {
      if (cursor === undefined) {
        return { groupId: 'a', items: [msg('new', '9007199254740994')], nextCursor: 'gap' };
      }
      if (cursor !== 'gap') throw new Error('read beyond the HTTP boundary');
      return { groupId: 'a', items: [msg('prior', '9007199254740992')], nextCursor: 'prior' };
    },
    () => current,
  );
  expect(next.items.map((item) => item.id)).toEqual(['old', 'prior', 'new', 'live', 'local']);
  expect(next.nextCursor).toBe('older');
  expect(next.latestReadMessageId).toBe('new');
});

it('discards expired history when an authoritative empty page follows retention', async () => {
  const local = { ...msg('pending', '1'), isSending: true };
  const current = {
    groupId: 'a',
    items: [msg('old', '1'), msg('removed', '2'), local],
    latestReadMessageId: 'removed',
    nextCursor: '1',
  };
  const next = await refreshMessageTimeline(
    async () => ({ groupId: 'a', items: [], nextCursor: null }),
    () => current,
  );
  expect(next.items).toEqual([local]);
  expect(next.nextCursor).toBeNull();
});

it('retains a realtime update received during a refresh that crossed a deleted boundary', async () => {
  const prior = msg('old', '3');
  const updated = { ...prior, text: 'updated' };
  let current = { groupId: 'a', items: [prior, msg('gone', '4')], latestReadMessageId: 'gone' };
  const next = await refreshMessageTimeline(
    async () => {
      current = { ...current, items: [updated, current.items[1]!] };
      return { groupId: 'a', items: [msg('new', '5')], nextCursor: null };
    },
    () => current,
  );
  expect(next.items).toEqual([updated, msg('new', '5')]);
});
