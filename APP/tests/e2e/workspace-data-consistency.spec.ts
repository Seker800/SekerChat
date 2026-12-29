import { expect, test } from '@playwright/test';
import {
  installAuthenticatedApp,
  installAuthenticatedAppWithOptions,
} from './fixtures/app-fixture';

async function captureRealtime(page: import('@playwright/test').Page) {
  // Extend the fixture socket rather than opening any network connection.
  await page.addInitScript(() => {
    const Base = window.WebSocket;
    class TestSocket extends Base {
      constructor(url: string | URL) {
        super(url);
        (window as unknown as { __consistencySocket: WebSocket }).__consistencySocket = this;
      }
    }
    window.WebSocket = TestSocket;
  });
}

const message = (index: number) => ({
  id: `history-${index}`,
  groupId: 'group-1',
  senderId: 'user-member',
  type: 'text',
  text: `历史记录 ${index}`,
  eventSequence: String(index + 1),
  mentionedUserIds: [],
  replyTo: null,
  attachment: null,
  readReceipt: null,
  revokedAt: null,
  editedAt: null,
  createdAt: new Date(Date.UTC(2026, 3, 3, 8, index)).toISOString(),
  sender: {
    id: 'user-member',
    email: 'member@local.invalid',
    displayName: '值班同学',
    avatarUrl: null,
  },
});

test('restores independent drafts through actual workspace navigation', async ({
  page,
}, testInfo) => {
  const groups = ['运维', '设计'].map((name, index) => ({
    id: `group-${index + 1}`,
    serverId: `server-${index + 1}`,
    category: name,
    name,
    isDM: false,
    members: [
      {
        userId: 'user-admin',
        email: 'admin@local.invalid',
        displayName: '管理员',
        role: 'ADMIN',
        joinedAt: '2026-04-01T00:00:00Z',
        isOnline: true,
      },
    ],
    unreadCount: 0,
    archivedAt: null,
    createdAt: '2026-04-01T00:00:00Z',
    updatedAt: '2026-04-01T00:00:00Z',
    workState: null,
    latestMessage: null,
    currentUserRole: 'ADMIN',
    createdById: 'user-admin',
    serverAvatarUrl: null,
    artifactConfirmation: {
      isConfirmed: false,
      confirmedAt: null,
      confirmedByUserId: null,
      confirmedByDisplayName: null,
    },
  }));
  await installAuthenticatedAppWithOptions(page, { groupsResponse: { status: 200, body: groups } });
  await page.goto('/groups/group-1');
  const composer = page.getByTestId('message-composer');
  await expect(composer).toBeVisible();
  await composer.fill('运维频道未发送草稿');
  await page.getByTitle(/^设计 ·/).click();
  await expect(page).toHaveURL(/\/groups\/group-2$/);
  await expect(composer).toHaveValue('');
  await composer.fill('设计频道独立草稿');
  await page.getByTitle(/^运维 ·/).click();
  await expect(page).toHaveURL(/\/groups\/group-1$/);
  await expect(composer).toHaveValue('运维频道未发送草稿');
  await page.screenshot({ path: testInfo.outputPath('restored-conversation-draft.png') });
});

test('retains loaded history and scroll position across a realtime-triggered refresh', async ({
  page,
}, testInfo) => {
  await installAuthenticatedApp(page);
  await captureRealtime(page);
  let latestRequests = 0;
  await page.route('**/api/groups/group-1/messages?**', async (route) => {
    const cursor = new URL(route.request().url()).searchParams.get('cursor');
    if (cursor)
      await route.fulfill({
        json: { groupId: 'group-1', items: [message(0), message(1)], nextCursor: null },
      });
    else {
      latestRequests++;
      await route.fulfill({
        json: {
          groupId: 'group-1',
          items: Array.from({ length: 30 }, (_, i) => message(i + 2)),
          nextCursor: 'older',
        },
      });
    }
  });
  await page.goto('/groups/group-1');
  const stream = page.getByTestId('workspace-surface');
  await expect(page.locator('[data-message-id="history-31"]')).toBeVisible();
  await stream.evaluate((node) => {
    node.scrollTop = 0;
    node.dispatchEvent(new Event('scroll'));
  });
  await expect(page.locator('[data-message-id="history-0"]')).toBeAttached();
  const initialLatestRequests = latestRequests;
  const anchor = page.locator('[data-message-id="history-2"]');
  await expect(anchor).toBeVisible();
  const before = await anchor.evaluate((node) => node.getBoundingClientRect().top);
  await page.evaluate(() => {
    const socket = (window as unknown as { __consistencySocket: WebSocket }).__consistencySocket;
    socket.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({
          eventVersion: 1,
          eventId: 'refresh-share',
          type: 'group.updated.v1',
          groupId: 'group-1',
          occurredAt: '2026-10-30T00:00:00Z',
          payload: { groupId: 'group-1', reason: 'file_share_updated' },
        }),
      }),
    );
  });
  await expect.poll(() => latestRequests).toBe(initialLatestRequests + 1);
  await expect(page.locator('[data-message-id="history-0"]')).toBeAttached();
  await expect
    .poll(async () =>
      Math.abs((await anchor.evaluate((node) => node.getBoundingClientRect().top)) - before),
    )
    .toBeLessThan(2);
  await page.screenshot({ path: testInfo.outputPath('history-after-refresh.png') });
});

test('does not overwrite an unsaved channel name when presence changes', async ({
  page,
}, testInfo) => {
  await installAuthenticatedApp(page);
  await captureRealtime(page);
  await page.goto('/groups/group-1');
  await page.locator('[data-group-id="group-1"]').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '打开频道设置' }).click();
  const field = page.getByTestId('rename-group-field');
  await field.fill('仍未保存的频道名称');
  await page.evaluate(() => {
    const socket = (window as unknown as { __consistencySocket: WebSocket }).__consistencySocket;
    socket.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({
          eventVersion: 1,
          eventId: 'presence-while-editing',
          type: 'presence.changed.v1',
          groupId: 'group-1',
          occurredAt: '2026-10-30T00:00:00Z',
          payload: { userId: 'user-member', online: false, isDnd: false },
        }),
      }),
    );
  });
  await expect(field).toHaveValue('仍未保存的频道名称');
  await page.screenshot({ path: testInfo.outputPath('settings-after-presence.png') });
});

test('removes a quoted preview as soon as the referenced message is revoked', async ({ page }) => {
  await installAuthenticatedApp(page);
  await captureRealtime(page);
  const original = { ...message(0), text: '撤回前的原始内容' };
  const reply = {
    ...message(1),
    replyTo: {
      id: original.id,
      senderId: original.senderId,
      sender: original.sender,
      type: original.type,
      textPreview: original.text,
      attachment: null,
    },
  };
  await page.route('**/api/groups/group-1/messages?**', (route) =>
    route.fulfill({ json: { groupId: original.groupId, items: [original, reply], nextCursor: null } }),
  );
  await page.goto('/groups/group-1');
  const quote = page.locator('[data-message-id="history-1"]');
  await expect(quote).toContainText(original.text);
  await page.evaluate((payload) => {
    const socket = (window as unknown as { __consistencySocket: WebSocket }).__consistencySocket;
    socket.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({
          eventVersion: 1,
          eventId: 'revoke-original',
          type: 'message.updated.v1',
          groupId: payload.groupId,
          occurredAt: payload.revokedAt,
          payload,
        }),
      }),
    );
  }, { ...original, text: null, revokedAt: '2026-12-29T00:00:00Z' });
  await expect(page.locator('[data-message-id="history-0"]')).toContainText('消息已撤回');
  await expect(quote).toContainText(reply.text);
  await expect(page.getByText(original.text)).toHaveCount(0);
});

test('unread dwell resets on blur and a quick Server change, keeping the divider after read', async ({
  page,
}) => {
  const { groupSummaries } = await import('./fixtures/app-fixture');
  const groups = groupSummaries.slice(0, 2).map((g, i) => ({
    ...g,
    serverId: 'server-' + i,
    unreadCount: i ? 0 : 3,
  }));
  await installAuthenticatedAppWithOptions(page, { groupsResponse: { status: 200, body: groups } });
  await page.route('**/api/groups/group-1/messages?**', (route) =>
    route.fulfill({
      json: { groupId: 'group-1', items: [message(0), message(1), message(2)], nextCursor: null },
    }),
  );
  const writes: string[] = [];
  await page.route('**/api/groups/group-1/read-cursor', (route) => {
    writes.push(route.request().postDataJSON().eventSequence);
    return route.fulfill({ json: {} });
  });
  await page.goto('/groups/group-1');
  const divider = page.getByTestId('unread-divider');
  const badge = page.getByTitle(/^运维 ·/).locator('[data-unread]');
  await expect(divider).toBeInViewport();
  await expect(badge).toHaveText('3');
  await page.getByTitle(/^设计 ·/).click();
  await expect(page).toHaveURL(/group-2$/);
  await page.waitForTimeout(2100);
  await expect(badge).toHaveText('3');
  await page.getByTitle(/^运维 ·/).click();
  await expect(divider).toBeInViewport();
  await page.waitForTimeout(900);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(2200);
  await expect(badge).toHaveText('3');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.waitForTimeout(1200);
  await expect(badge).toHaveText('3');
  expect(writes).toEqual([]);
  await expect(badge).toHaveCount(0, { timeout: 2200 });
  await expect(divider).toBeVisible();
  await expect.poll(() => writes).toEqual(['3']);
});

test('unread progress starts at the first unread across pages and cannot skip hidden rows', async ({
  page,
}, info) => {
  const { groupSummaries } = await import('./fixtures/app-fixture');
  const groups = [{ ...groupSummaries[0], unreadCount: 110 }];
  await installAuthenticatedAppWithOptions(page, { groupsResponse: { status: 200, body: groups } });
  await page.route('**/api/groups/group-1/messages?**', (route) => {
    const end = Number(new URL(route.request().url()).searchParams.get('cursor') || 150);
    return route.fulfill({
      json: {
        groupId: 'group-1',
        items: Array.from({ length: 50 }, (_, i) => message(end - 50 + i)),
        nextCursor: end > 50 ? String(end - 50) : null,
      },
    });
  });
  const writes: number[] = [];
  await page.route('**/api/groups/group-1/read-cursor', (route) => {
    writes.push(Number(route.request().postDataJSON().eventSequence));
    return route.fulfill({ json: {} });
  });
  await page.goto('/groups/group-1');
  await expect(page.getByTestId('unread-divider')).toBeInViewport();
  await expect(page.locator('[data-message-id="history-40"]')).toBeInViewport();
  await page.screenshot({ path: info.outputPath('unread.png') });
  await expect.poll(() => writes.length, { timeout: 8000 }).toBe(1);
  expect(writes[0]).toBeGreaterThan(40);
  expect(writes[0]).toBeLessThan(100);
  const badge = page.locator('[data-group-id="group-1"] [data-unread]');
  await expect(badge).toHaveAttribute('data-unread', String(150 - writes[0]));
  const stream = page.getByTestId('workspace-surface');
  await stream.evaluate((el) => {
    el.scrollTop = el.scrollHeight;
  });
  await page.waitForTimeout(2300);
  await expect(badge).toHaveAttribute('data-unread', String(150 - writes[0]));
  await page.getByTestId('jump-unread').click();
  await expect(page.locator('[data-message-id="history-' + writes[0] + '"]')).toBeInViewport();
});

test('unread float brings a live arrival into view without interrupting history', async ({
  page,
}, info) => {
  await installAuthenticatedApp(page);
  await captureRealtime(page);
  await page.route('**/api/groups/group-1/messages?**', (route) =>
    route.fulfill({
      json: {
        groupId: 'group-1',
        items: Array.from({ length: 50 }, (_, i) => message(i)),
        nextCursor: null,
      },
    }),
  );
  const writes: string[] = [];
  await page.route('**/api/groups/group-1/read-cursor', (route) => {
    writes.push(route.request().postDataJSON().eventSequence);
    return route.fulfill({ json: {} });
  });
  await page.goto('/groups/group-1');
  const stream = page.getByTestId('workspace-surface');
  await expect(page.locator('[data-message-id="history-49"]')).toBeInViewport();
  await stream.evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect(page.locator('[data-message-id="history-0"]')).toBeInViewport();
  await page.evaluate((payload) => {
    const socket = (window as unknown as { __consistencySocket: WebSocket }).__consistencySocket;
    socket.dispatchEvent(
      new MessageEvent('message', {
        data: JSON.stringify({
          eventVersion: 1,
          eventId: 'created:history-50',
          type: 'message.created.v1',
          groupId: 'group-1',
          occurredAt: payload.createdAt,
          payload,
        }),
      }),
    );
  }, message(50));
  const jump = page.getByTestId('jump-unread');
  await expect(jump).toBeInViewport();
  await page.waitForTimeout(2200);
  await expect(jump).toContainText('1 条新消息');
  await expect(page.locator('[data-message-id="history-0"]')).toBeInViewport();
  await page.screenshot({ path: info.outputPath('jump.png') });
  await jump.click();
  await expect(page.locator('[data-message-id="history-50"]')).toBeInViewport();
  await page.waitForTimeout(1000);
  expect(writes).toEqual([]);
  await expect.poll(() => writes, { timeout: 6000 }).toEqual(['51']);
});

test('unread timers pause while mobile navigation covers the conversation', async ({ page }) => {
  const { groupSummaries } = await import('./fixtures/app-fixture');
  await page.setViewportSize({ width: 390, height: 844 });
  await installAuthenticatedAppWithOptions(page, {
    groupsResponse: { status: 200, body: [{ ...groupSummaries[0], unreadCount: 1 }] },
    messagesResponse: {
      status: 200,
      body: { groupId: 'group-1', items: [message(0)], nextCursor: null },
    },
  });
  const writes: string[] = [];
  await page.route('**/api/groups/group-1/read-cursor', (route) => {
    writes.push(route.request().postDataJSON().eventSequence);
    return route.fulfill({ json: {} });
  });
  await page.goto('/groups/group-1');
  await expect(page.getByTestId('unread-divider')).toBeVisible();
  await page.getByTestId('sidebar-toggle-button').click();
  await page.waitForTimeout(2400);
  await expect(page.locator('[data-group-id="group-1"] [data-unread]')).toHaveText('1');
  expect(writes).toEqual([]);
  await page.getByTestId('sidebar-close-button').click();
  await page.waitForTimeout(1100);
  expect(writes).toEqual([]);
  await expect.poll(() => writes).toEqual(['1']);
});

test('bubble sounds decode and play once for each message and action type', async ({ page }) => {
  const { groupSummaries } = await import('./fixtures/app-fixture');
  const dm = { ...groupSummaries[0], id: 'dm-sound', isDM: true };
  await installAuthenticatedAppWithOptions(page, { dmsResponse: { status: 200, body: [dm] } });
  await captureRealtime(page);
  await page.addInitScript(() => localStorage.setItem('debug:sound', '1'));
  const cues: string[] = [];
  page.on('console', async (event) => {
    if (event.text().startsWith('[sound] playing clip')) {
      cues.push((await event.args()[1].jsonValue()).cue);
    }
  });
  const today = {
    workDate: '2026-12-29', status: 'NOT_CHECKED_IN', checkInAt: null,
    checkOutAt: null, checkInMinutes: 0, onlineMinutes: 0,
  };
  await page.route('**/api/attendance/me/checkin/today', (route) => route.fulfill({ json: today }));
  await page.route('**/api/attendance/me/checkin', (route) => {
    today.status = 'CHECKED_IN';
    return route.fulfill({ json: today });
  });
  let fail = true;
  await page.route('**/api/uploads/**', (route) => {
    if (fail) return route.fulfill({ status: 400, json: { message: '文件过大' } });
    const path = new URL(route.request().url()).pathname;
    const json = path.endsWith('/initiate')
      ? { id: 'sound-upload', partSizeBytes: 33554432 }
      : path.endsWith('/complete')
        ? { kind: 'ARTIFACT', artifact: { id: 'done' } }
        : { uploadSessionId: 'sound-upload', partNumber: 1, etag: 'ok', parts: [] };
    return route.fulfill({ json });
  });
  await page.goto('/groups/group-1');
  await page.getByRole('button', { name: '提醒动作' }).click();
  await expect.poll(() => cues).toEqual(['checkIn']);
  const deliver = (groupId: string, index: number, mention = false) =>
    page.evaluate((payload) => {
      const socket = (window as unknown as { __consistencySocket: WebSocket }).__consistencySocket;
      socket.dispatchEvent(new MessageEvent('message', {
        data: JSON.stringify({
          type: 'message.created.v1', groupId: payload.groupId, eventVersion: 1,
          eventId: 'created:' + payload.id, occurredAt: payload.createdAt, payload,
        }),
      }));
    }, { ...message(index), groupId, mentionedUserIds: mention ? ['user-admin'] : [] });
  await deliver('group-1', 10);
  await expect.poll(() => cues.at(-1)).toBe('message');
  await deliver(dm.id, 11);
  await expect.poll(() => cues.at(-1)).toBe('direct');
  await deliver('group-1', 12, true);
  await expect.poll(() => cues.at(-1)).toBe('mention');
  const toggle = page.getByTestId('open-info-sidebar-button');
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click();
  const input = page.locator('#channel-overview input[type=file]').first();
  const file = { name: 'sound.txt', mimeType: 'text/plain', buffer: Buffer.from('test') };
  await input.setInputFiles(file);
  await expect.poll(() => cues.at(-1)).toBe('error');
  fail = false;
  await input.setInputFiles([file, { ...file, name: 'second.txt' }]);
  await expect.poll(() => cues).toEqual(['checkIn', 'message', 'direct', 'mention', 'error', 'upload']);
  await deliver('group-1', 10);
  await page.waitForTimeout(200);
  expect(cues).toHaveLength(6);
});
