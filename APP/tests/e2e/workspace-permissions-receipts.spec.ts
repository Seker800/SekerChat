import { expect, test } from '@playwright/test';
import { installAuthenticatedAppWithOptions } from './fixtures/app-fixture';

test('member collaboration stays available without channel or Server management', async ({ page }) => {
  await installAuthenticatedAppWithOptions(page, { currentUserOverride: { role: 'MEMBER' } });
  await page.route('**/api/system-config', route => route.fulfill({ json: {
    rolePermissions: JSON.stringify({ MEMBER: ['create_group', 'invite_members', 'remove_members'] }),
  } }));
  await page.goto('/groups/group-1');
  await expect(page.getByRole('button', { name: '新建频道' })).toBeVisible();
  await expect(page.getByTestId('invite-members-button')).toBeVisible();
  await expect(page.getByTestId('server-management-toggle')).toHaveCount(0);
  await expect(page.getByTestId('channel-sidebar').getByText(/已归档/)).toHaveCount(0);
  await page.locator('[data-group-id="group-1"]').click({ button: 'right' });
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByTestId('server-rail-category').first().click({ button: 'right' });
  await expect(page.getByRole('menu')).toHaveCount(0);
});

test('super admin can open both management submenus with a real right click', async ({ page }) => {
  await installAuthenticatedAppWithOptions(page, { currentUserOverride: { role: 'SUPER_ADMIN' } });
  await page.goto('/groups/group-1');
  await page.locator('[data-group-id="group-1"]').click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: '打开频道设置' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: '归档频道' })).toBeVisible();
  for (const name of [/移动到 Server/, /调整工作状态/]) {
    await page.getByRole('menuitem', { name }).hover();
    await expect(page.getByRole('menu').nth(1)).toBeVisible();
  }
});

test('receipts stay visible beside the bubble and the reader list stays inside chat', async ({ page }) => {
  const people = Array.from({ length: 18 }, (_, i) => ({
    userId: String(i), email: i + '@local.invalid', displayName: '成员' + i, avatarUrl: null,
  }));
  const items = [0, 5, 18].map((readCount, i) => ({
    id: 'receipt-' + i, groupId: 'group-1', type: 'text', senderId: 'user-admin',
    text: '发送内容' + i, mentionedUserIds: [], replyTo: null, attachment: null,
    createdAt: '2026-04-03T08:20:0' + i + '.000Z',
    sender: { id: 'user-admin', email: 'admin@local.invalid', displayName: '管理员' },
    readReceipt: { totalRecipients: 18, readCount, unreadCount: 18 - readCount,
      readBy: people.slice(0, readCount), unreadBy: people.slice(readCount) },
  }));
  await installAuthenticatedAppWithOptions(page, {
    messagesResponse: { status: 200, body: { groupId: 'group-1', items } },
  });
  await page.goto('/groups/group-1');
  for (const width of [1360, 580, 390, 320]) {
    await page.setViewportSize({ width, height: 720 });
    for (const [index, item] of items.entries()) {
      const trigger = page.getByRole('button', { name: '已读回执：' + item.readReceipt.readCount + '/18' });
      await expect(trigger).toBeVisible();
      const bubble = await page.getByText('发送内容' + index, { exact: true }).locator('..').boundingBox();
      const button = await trigger.boundingBox();
      expect(button!.x).toBeGreaterThanOrEqual(bubble!.x + bubble!.width);
      expect(Math.abs(button!.y + button!.height / 2 - bubble!.y - bubble!.height)).toBeLessThan(16);
      expect(await trigger.evaluate(el => el.closest('[class*="actions"]'))).toBeNull();
      await trigger.hover();
      const panel = page.getByRole('dialog', { name: '已读回执' });
      await expect(panel).toBeVisible();
      const chat = await page.getByTestId('workspace-surface').boundingBox();
      const rect = await panel.boundingBox();
      expect(rect!.x).toBeGreaterThanOrEqual(chat!.x);
      expect(rect!.y).toBeGreaterThanOrEqual(chat!.y);
      expect(rect!.y + rect!.height).toBeLessThanOrEqual(chat!.y + chat!.height);
      await panel.hover();
      await expect(panel).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel).toHaveCount(0);
    }
  }
});
