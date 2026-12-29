import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { groupSummaries, installAuthenticatedAppWithOptions } from './fixtures/app-fixture';

const script = readFileSync(
  'native/desktop-pet/src/SekerChat.DesktopPet/DesktopBridge.js',
  'utf8',
).replace("'__SEKERCHAT_ORIGIN__'", '"http://127.0.0.1:4173"');

interface Snapshot {
  kind: string;
  connected?: boolean;
  silent?: boolean;
  user?: { id: string };
  groups?: Array<{ id: string; unreadCount: number; isDM: boolean }>;
  messages?: Array<{ messageId: string }>;
}

declare global {
  interface Window {
    desktopRecords: Snapshot[];
    testSocket: WebSocket;
    host: EventTarget;
  }
}

async function installBridge(page: Page) {
  await page.addInitScript({
    content: `
    window.desktopRecords = [];
    window.host = new EventTarget();
    window.host.postMessage = data => window.desktopRecords.push(structuredClone(data));
    window.chrome ??= {};
    window.chrome.webview = window.host;
    window.WebSocket = class extends window.WebSocket {
      constructor(...args) { super(...args); window.testSocket = this; }
    };
    ${script}`,
  });
}

function records(page: Page) {
  return page.evaluate(() => window.desktopRecords);
}

async function open(page: Page, groupId: string, isDM: boolean, userId = 'user-admin') {
  await page.evaluate(
    (data) => {
      window.host.dispatchEvent(new MessageEvent('message', { data }));
    },
    { kind: 'open', groupId, isDM, userId },
  );
}

async function deliver(page: Page, groupId: string, id: string) {
  await page.evaluate(
    ({ groupId, id }) => {
      const occurredAt = '2026-04-10T12:00:00.000Z';
      const data = JSON.stringify({
        eventVersion: 1,
        eventId: 'created:' + id,
        type: 'message.created.v1',
        groupId,
        occurredAt,
        payload: {
          id,
          groupId,
          senderId: 'user-member',
          type: 'text',
          text: 'hello',
          mentionedUserIds: [],
          replyTo: null,
          attachment: null,
          readReceipt: null,
          revokedAt: null,
          editedAt: null,
          createdAt: occurredAt,
          sender: {
            id: 'user-member',
            email: 'member@local.invalid',
            displayName: 'Member',
            avatarUrl: null,
          },
        },
      });
      window.testSocket.dispatchEvent(new MessageEvent('message', { data }));
    },
    { groupId, id },
  );
}

const dm = { ...groupSummaries[0], id: 'dm-1', name: '同学', isDM: true, unreadCount: 3 };
const groups = groupSummaries.map((group, index) => ({
  ...group,
  notificationsMuted: index === 1,
}));

test('desktop reuses the workspace, deduplicates messages and preserves drafts across DM clicks', async ({
  page,
}) => {
  await installAuthenticatedAppWithOptions(page, {
    groupsResponse: { status: 200, body: groups },
    dmsResponse: { status: 200, body: [dm] },
  });
  let legacyReads = 0;
  await page.route('**/api/workspace/bootstrap**', (route) => {
    if (!new URL(route.request().url()).searchParams.has('mode')) legacyReads++;
    return route.fulfill({
      json: {
        mode: 'server',
        groups,
        dms: [dm],
        selectedGroupId: 'group-1',
        selectedGroup: null,
        messages: null,
        systemConfig: {},
      },
    });
  });
  await page.route('**/api/groups/dm-1', (route) => route.fulfill({ json: dm }));
  await installBridge(page);
  await page.goto('/groups/group-1');
  const composer = page.getByTestId('message-composer');
  await composer.fill('保留这份草稿');
  await expect
    .poll(async () => (await records(page)).some((record) => record.connected))
    .toBe(true);
  await deliver(page, 'dm-1', 'new-dm');
  await deliver(page, 'dm-1', 'new-dm');
  await deliver(page, groups[1]!.id, 'muted');
  await expect
    .poll(async () =>
      (await records(page))
        .flatMap((record) => record.messages ?? [])
        .map((item) => item.messageId),
    )
    .toEqual(['new-dm']);
  const snapshot = (await records(page)).filter((item) => item.kind === 'snapshot').at(-1)!;
  expect(snapshot.groups?.find((group) => group.id === dm.id)).toMatchObject({
    isDM: true,
    unreadCount: 4,
  });
  expect(snapshot.silent).toBe(false);
  await open(page, dm.id, true, 'previous-account');
  await expect(page).toHaveURL(/groups\/group-1$/);
  await open(page, dm.id, true);
  await expect(page).toHaveURL(/dm\/dm-1$/);
  await expect(composer).toBeVisible();
  await open(page, 'group-1', false);
  await expect(composer).toHaveValue('保留这份草稿');
  expect(legacyReads).toBe(0);
});

test('older sites coalesce sync, keep DMs and do not poll during idle time', async ({ page }) => {
  await installAuthenticatedAppWithOptions(page);
  await installBridge(page);
  await page.clock.install();
  let requests = 0;
  await page.route('**/api/workspace/bootstrap**', async (route) => {
    requests++;
    await route.fulfill({ json: { groups, dms: [dm] } });
  });
  await page.route('**/old-site', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<script>new WebSocket("ws://127.0.0.1:4173/realtime")</script>',
    }),
  );
  await page.goto('/old-site');
  await page.clock.runFor(1500);
  await expect
    .poll(async () => {
      await page.clock.runFor(500);
      return (await records(page)).some((item) => item.kind === 'snapshot');
    })
    .toBe(true);
  const before = requests;
  await page.clock.runFor(65000);
  expect(requests).toBe(before);
  for (let i = 0; i < 12; i++) await deliver(page, dm.id, 'burst-' + i);
  await page.clock.runFor(500);
  await expect
    .poll(async () => {
      await page.clock.runFor(500);
      return (await records(page)).find((item) => item.messages?.length)?.messages?.length;
    })
    .toBe(12);
  expect(requests).toBe(before + 1);
  expect((await records(page)).at(-1)?.silent).toBe(true);
  await open(page, dm.id, true);
  await expect(page).toHaveURL(/dm\/dm-1$/);
  await page.evaluate(() => window.testSocket.close());
  await expect.poll(async () => (await records(page)).at(-1)?.connected).toBe(false);
});

test('a delayed legacy request cannot overwrite a new account or revive an expired session', async ({
  page,
}) => {
  await installAuthenticatedAppWithOptions(page);
  await installBridge(page);
  await page.route('**/old-site', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<script>new WebSocket("ws://127.0.0.1:4173/realtime")</script>',
    }),
  );
  let release: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let reads = 0;
  await page.route('**/api/workspace/bootstrap**', async (route) => {
    const attempt = ++reads;
    if (attempt === 1) await gate;
    await route.fulfill({
      json: { groups: [], dms: [{ ...dm, unreadCount: attempt === 1 ? 0 : 4 }] },
    });
  });
  await page.goto('/old-site');
  await expect.poll(() => reads).toBe(1);
  await page.route('**/api/users/me', (route) =>
    route.fulfill({ json: { id: 'new-account', email: 'new@example.com' } }),
  );
  await page.evaluate(() => {
    new WebSocket('ws://127.0.0.1:4173/realtime');
  });
  await expect.poll(async () => (await records(page)).at(-1)?.user?.id).toBe('new-account');
  release!();
  await page.evaluate(() =>
    window.testSocket.dispatchEvent(new CloseEvent('close', { code: 4401 })),
  );
  await expect.poll(async () => (await records(page)).at(-1)?.kind).toBe('auth');
  await page.clock.install();
  await page.clock.runFor(3000);
  const log = await records(page);
  expect(
    log.filter((event) => event.kind === 'snapshot').map((item) => item.groups?.[0]?.unreadCount),
  ).toEqual([4]);
  expect(log.at(-1)?.kind).toBe('auth');
});

test('a delayed legacy response cannot take over when the web workspace attaches', async ({
  page,
}) => {
  await installAuthenticatedAppWithOptions(page);
  await installBridge(page);
  await page.route('**/old-site', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<script>new WebSocket("ws://127.0.0.1:4173/realtime")</script>',
    }),
  );
  await page.goto('/old-site');
  await page.evaluate((dm) => {
    const bridge = (
      window as unknown as {
        sekerDesktop: {
          attach: (id: string, open: () => void) => void;
          connection: (id: string, state: string) => void;
          snapshot: (user: { id: string; email: string }, dnd: boolean, groups: unknown[]) => void;
        };
      }
    ).sekerDesktop;
    bridge.attach('member', () => {});
    bridge.connection('member', 'offline');
    bridge.snapshot({ id: 'member', email: 'member@local.invalid' }, false, [dm]);
  }, dm);
  await expect.poll(async () => (await records(page)).at(-1)?.user?.id).toBe('member');
  expect((await records(page)).filter((item) => item.kind === 'connection').at(-1)?.connected).toBe(
    false,
  );
});

test('a hidden desktop discovers a new DM and reconciles a read from another device', async ({
  page,
}) => {
  await installAuthenticatedAppWithOptions(page, {
    groupsResponse: { status: 200, body: groups },
    dmsResponse: { status: 200, body: [] },
  });
  await page.route('**/api/workspace/bootstrap**', (route) =>
    route.fulfill({
      json: {
        groups,
        dms: [],
        mode: 'server',
        selectedGroupId: 'group-1',
        selectedGroup: null,
        messages: null,
        systemConfig: {},
      },
    }),
  );
  await installBridge(page);
  await page.goto('/groups/group-1');
  await expect
    .poll(async () => (await records(page)).some((item) => item.kind === 'snapshot'))
    .toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  let unreadCount = 4;
  await page.route('**/api/dm', (route) => route.fulfill({ json: [{ ...dm, unreadCount }] }));
  await deliver(page, dm.id, 'first-contact');
  const lastDM = async () =>
    (await records(page))
      .filter((item) => item.kind === 'snapshot')
      .at(-1)
      ?.groups?.find((group) => group.id === dm.id);
  await expect.poll(lastDM).toMatchObject({ isDM: true, unreadCount: 4 });
  expect(
    (await records(page)).flatMap((item) => item.messages ?? []).map((item) => item.messageId),
  ).toEqual(['first-contact']);
  unreadCount = 2;
  await page.evaluate((groupId) => {
    const data = JSON.stringify({
      eventId: 'read:2',
      eventVersion: 1,
      groupId,
      type: 'message.read-cursor.changed.v1',
      occurredAt: '2026-04-10T12:01:00.000Z',
      payload: { userId: 'user-admin', lastReadEventSequence: '2' },
    });
    window.testSocket.dispatchEvent(new MessageEvent('message', { data }));
  }, dm.id);
  await expect.poll(lastDM).toMatchObject({ isDM: true, unreadCount: 2 });
});
