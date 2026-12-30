import { test, expect } from '@playwright/test';
import { installAuthenticatedAppWithOptions } from './fixtures/app-fixture';
test('administrator can issue and revoke a device credential with read scopes only', async ({
  page,
}) => {
  await installAuthenticatedAppWithOptions(page, { currentUserOverride: { role: 'SUPER_ADMIN' } });
  let granted = false;
  await page.route('**/api/mcp-access**', async (route) => {
    const req = route.request();
    if (req.method() === 'POST') {
      expect(req.postDataJSON()).toEqual({ name: '笔记本', days: 30, scopes: ['notes'] });
      granted = true;
      return route.fulfill({ json: { token: 'scm_test_only' } });
    }
    if (req.method() === 'DELETE') {
      granted = false;
      return route.fulfill({ json: { count: 1 } });
    }
    const expiresAt = new Date(Date.now() + 3600000).toISOString();
    return route.fulfill({
      json: {
        grants: granted ? [{ id: 'device', name: '笔记本', scopes: ['notes'], expiresAt }] : [],
        pending: granted
          ? [
              {
                id: 'action',
                kind: 'message',
                grantId: 'device',
                expiresAt,
                preview: {
                  target: { name: '交付群', server: '测试项目' },
                  input: { groupId: 'group-1', text: '交付确认', requestId: 'request-1' },
                },
              },
            ]
          : [],
        recent: [],
      },
    });
  });
  await page.goto('/admin');
  await page.getByRole('button', { name: '消息与附件', exact: true }).click();
  await expect(page.getByRole('heading', { name: '消息与附件' })).toBeVisible();

  await page.getByRole('button', { name: 'MCP 接入' }).click();
  await page.getByLabel('设备名称').fill('笔记本');
  await expect(page.getByText('申请发送消息')).toHaveCount(0);
  await page.getByLabel('读取本人频道备注').check();
  await page.getByRole('button', { name: '创建凭据' }).click();
  await expect(page.getByLabel('访问令牌')).toHaveValue('scm_test_only');
  await page.getByRole('button', { name: '已保存，隐藏令牌' }).click();
  await expect(page.getByText('交付确认')).toHaveCount(0);
  for (const [width, colorScheme] of [
    [1440, 'light'],
    [840, 'dark'],
    [390, 'light'],
  ] as const) {
    await page.setViewportSize({ width, height: 900 });
    await page.emulateMedia({ colorScheme });
    await expect(page.getByRole('button', { name: '确认发送' })).toHaveCount(0);
    await expect(page.getByText(/所有凭据均为只读/)).toBeVisible();
    expect(
      await page.locator('main').evaluate((el) => el.scrollWidth - el.clientWidth),
    ).toBeLessThanOrEqual(1);
  }
  await page.getByRole('button', { name: '撤销' }).click();
  await expect(page.getByText('暂无有效凭据')).toBeVisible();
});
