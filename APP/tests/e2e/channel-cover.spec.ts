import { expect, test } from '@playwright/test';
import { groupSummaries, installAuthenticatedAppWithOptions } from './fixtures/app-fixture';

for (const [role, scope] of [
  ['SUPER_ADMIN', 'active'],
  ['SUPER_ADMIN', 'archived-channel'],
  ['SUPER_ADMIN', 'archived-server'],
  ['ADMIN', 'active'],
  ['ADMIN', 'archived-channel'],
]) {
  test(`channel cover menu and sidebar for ${role} in ${scope}`, async ({ page }, testInfo) => {
    const createdAt = '2026-04-10T10:00:00.000Z';
    const groupId = 'group-1';
    const fileId = 'photo';
    const thumbnailUrl = '/api/groups/group-1/files/photo/thumbnail';
    await installAuthenticatedAppWithOptions(page, {
      currentUserOverride: { role },
      messagesResponse: {
        status: 200,
        body: {
          groupId,
          items: [{
            id: 'picture', groupId, senderId: 'user-member', type: 'image', createdAt,
            sender: { id: 'user-member', displayName: '值班同学' },
            mentionedUserIds: [], text: null, revokedAt: null,
            attachment: {
              id: fileId, fileId, groupId, kind: 'image', originalName: 'design.png',
              mimeType: 'image/png', size: 1024, width: 800, height: 600, createdAt,
              thumbnailStatus: 'READY', thumbnailUrl, contentUrl: thumbnailUrl,
            },
          }],
        },
      },
    });
    await page.route('**' + thumbnailUrl, route => route.fulfill({
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><rect width="800" height="600" fill="#5865f2"/><circle cx="400" cy="300" r="120" fill="#ffd93d"/></svg>',
    }));
    const archived = scope !== 'active';
    if (archived) {
      const group = {
        ...groupSummaries[0],
        archivedAt: scope === 'archived-channel' ? createdAt : null,
        categoryArchivedAt: scope === 'archived-server' ? createdAt : null,
        server: { id: 'server-1', name: '运维', archivedAt: scope === 'archived-server' ? createdAt : null },
        serverId: 'server-1',
      };
      await page.route('**/api/groups?*', route => route.fulfill({ json: [group] }));
      await page.route('**/api/groups/group-1', route => route.fulfill({ json: group }));
    }
    await page.goto('/groups/group-1');
    if (archived) await expect(page.getByTestId('channel-readonly-bar')).toContainText('只读');
    await page.route('**/groups/group-1/cover/picture', async route => {
      expect(route.request().method()).toBe('PATCH');
      const group = await page.evaluate(async () => (await fetch('/api/groups/group-1')).json());
      await route.fulfill({ json: { ...group, coverImage: { fileId, hasThumbnail: true } } });
    });
    await page.getByRole('img', { name: 'design.png', exact: true }).click({ button: 'right' });
    await expect(page.getByText('回复', { exact: true })).toBeVisible();
    const action = page.getByText('设为频道头图');
    if (role === 'ADMIN') {
      await expect(action).toHaveCount(0);
      return;
    }
    await action.click();
    const sidebar = page.getByTestId('channel-sidebar');
    if (archived) {
      await expect(page.getByTestId('channel-readonly-bar')).toContainText('只读');
      if (scope === 'archived-channel') await sidebar.getByRole('button', { name: /已归档/ }).click();
    }
    const row = sidebar.locator('[data-group-id="group-1"]');
    const cover = row.locator('img');
    await expect(cover).toBeVisible();
    await expect.poll(() => cover.evaluate(img => (img as HTMLImageElement).naturalWidth)).toBe(800);
    const box = (await cover.boundingBox())!;
    expect(box.width).toBeCloseTo((await row.boundingBox())!.width, 0);
    expect(box.width / box.height).toBeCloseTo(3, 2);
    const title = (await row.getByText('值班提醒群').boundingBox())!;
    expect(title.y).toBeGreaterThan(box.y + box.height / 2);
    expect(title.y + title.height).toBeLessThan(box.y + box.height);
    expect((await row.boundingBox())!.height).toBeCloseTo(box.height, 0);
    await expect(row).toHaveAttribute('aria-current', 'page');
    await sidebar.screenshot({ path: testInfo.outputPath('workspace-sidebar.png') });
  });
}

test('covers preserve original colors above the caption in both themes', async ({
  page,
}, testInfo) => {
  const covered = {
    ...groupSummaries[1],
    category: groupSummaries[0].category,
    coverImage: { fileId: 'photo', hasThumbnail: true },
  };
  await installAuthenticatedAppWithOptions(page, {
    groupsResponse: { status: 200, body: [groupSummaries[0], covered] },
  });
  await page.route('**/files/photo/thumbnail', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="#fff"/><rect width="150" height="100" fill="#000"/></svg>',
  }));
  await page.goto('/groups/group-1');
  const row = page.getByTestId('channel-sidebar').locator(`[data-group-id="${covered.id}"]`);
  await expect(row.locator('img')).toBeVisible();
  await expect(row).not.toHaveAttribute('aria-current', 'page');
  for (const theme of ['dark', 'light']) {
    if (theme === 'light') await page.getByTitle('切换浅色外观').click();
    await page.mouse.move(0, 0);
    const foreground = 'rgb(255, 255, 255)';
    await expect(row.getByText(covered.name)).toHaveCSS('color', foreground);
    await expect(row.locator('time')).toHaveCSS('color', foreground);
    await expect(row).toHaveCSS('background-color', 'rgb(16, 18, 22)');
    await expect(row.locator('img')).toHaveCSS('filter', 'none');
    await expect(row.locator('img')).toHaveCSS('mask-image', /linear-gradient/);
    const ring = () => row.evaluate(node => getComputedStyle(node).boxShadow);
    const initial = await ring();
    await row.screenshot({ path: testInfo.outputPath(`cover-${theme}.png`) });
    await row.hover();
    expect(await ring()).not.toEqual(initial);
  }
});

test('inbox shows the channel cover with unread count but keeps private conversations compact', async ({ page }, testInfo) => {
  const channel = { ...groupSummaries[0], unreadCount: 7, coverImage: { fileId: 'photo', hasThumbnail: true } };
  const dm = { ...channel, id: 'dm-1', isDM: true, name: '私聊测试', coverImage: null };
  await installAuthenticatedAppWithOptions(page, {
    groupsResponse: { status: 200, body: [channel] },
    dmsResponse: { status: 200, body: [dm] },
  });
  await page.route('**/files/photo/thumbnail', route => route.fulfill({
    contentType: 'image/svg+xml',
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#527dcc"/></svg>',
  }));
  await page.goto('/dm/__dm_attendance__');
  const sidebar = page.getByTestId('channel-sidebar');
  const row = sidebar.locator('[data-group-id="group-1"]');
  const cover = row.locator('img');
  await expect(cover).toBeVisible();
  await expect(row.locator('[data-unread="7"]')).toBeVisible();
  await expect(sidebar.locator('[data-group-id="dm-1"]')).toHaveCSS('height', '42px');
  await sidebar.screenshot({ path: testInfo.outputPath('inbox-sidebar.png') });
  await row.click();
  await expect(page).toHaveURL(/groups\/group-1\?from=inbox$/);
  await expect(cover).toBeVisible();
});
