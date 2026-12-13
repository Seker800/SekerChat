import { expect, test } from '@playwright/test';
import { groupSummaries, installAuthenticatedApp } from './fixtures/app-fixture';

test('ten thousand channel members remain reachable with bounded rendering', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 960 });
  await installAuthenticatedApp(page);
  const members = Array.from({ length: 10000 }, (_, i) => ({
    userId: i === 0 ? 'user-admin' : 'user-' + i,
    displayName: 'Member ' + i,
    email: 'member-' + i + '@local.invalid',
    avatarUrl: null,
    role: i === 0 ? 'ADMIN' : 'MEMBER',
    isOnline: false,
    joinedAt: '2026-03-29T09:00:00.000Z',
  }));
  await page.route('**/api/groups/group-1', (route) =>
    route.fulfill({ json: { ...groupSummaries[0], members, memberCount: members.length } }),
  );
  const start = Date.now();
  await page.goto('/groups/group-1');
  const sidebar = page.getByTestId('members-surface');
  await expect(sidebar.getByText('Member 1', { exact: true })).toBeVisible({ timeout: 30000 });
  const rows = sidebar.getByText(/^Member [0-9]+$/);
  const count = await rows.count();
  console.log({ rows: count, readyMs: Date.now() - start });
  expect(count).toBeLessThan(80);
  const list = sidebar.getByRole('list').filter({ hasText: 'Member 1' });
  await list.evaluate((element) => element.scrollIntoView({ block: 'end' }));
  await expect(sidebar.getByText('Member 9999', { exact: true })).toBeInViewport();
  expect(await rows.count()).toBeLessThan(80);
  await sidebar.getByRole('listitem').filter({ hasText: 'Member 9999' }).click({ button: 'right' });
  await expect(page.getByRole('menu')).toBeVisible();
  await page.keyboard.press('Escape');
});
