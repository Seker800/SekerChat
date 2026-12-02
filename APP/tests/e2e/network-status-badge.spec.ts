import { expect, test } from '@playwright/test';
import { installAuthenticatedApp } from './fixtures/app-fixture';

const overseas = {
  ip: '85.159.93.146',
  country: 'GB',
  countryName: 'United Kingdom',
  province: 'England',
  city: 'London',
  isp: null,
  showWarning: true,
};

const local = {
  ip: '61.179.126.147',
  country: 'CN',
  countryName: '中国',
  province: '山东省',
  city: '济南市',
  isp: '联通',
  showWarning: false,
};

test.beforeEach(async ({ page }) => {
  await installAuthenticatedApp(page);
});

test('pins a red badge to the top-right corner for a non-Shandong exit', async ({ page }) => {
  await page.route('**/api/network/status', (route) => route.fulfill({ json: overseas }));
  await page.goto('/groups/group-1');
  const badge = page.getByRole('status', { name: '网络出口' });
  await expect(badge).toBeVisible();
  await expect(badge).toContainText('85.159.93.146');
  await expect(badge).toContainText('英国');
  await expect(badge).toContainText('London');

  const style = await badge.evaluate((element) => {
    const computed = getComputedStyle(element);
    return {
      position: computed.position,
      background: computed.backgroundColor,
      color: computed.color,
      zIndex: Number(computed.zIndex),
    };
  });
  expect(style.position).toBe('fixed');
  expect(style.background).toBe('rgb(220, 38, 38)');
  expect(style.color).toBe('rgb(255, 255, 255)');
  expect(style.zIndex).toBeGreaterThan(1000);

  const desktop = await badge.boundingBox();
  expect(desktop).not.toBeNull();
  expect(desktop!.x + desktop!.width).toBeGreaterThan(1440 * 0.6);
  expect(desktop!.y).toBeLessThan(24);
  await page.screenshot({ path: 'test-results/network-status-badge-desktop.png' });

  await page.setViewportSize({ width: 390, height: 844 });
  const mobile = await badge.boundingBox();
  expect(mobile).not.toBeNull();
  expect(mobile!.x + mobile!.width).toBeLessThanOrEqual(390);
  expect(mobile!.x + mobile!.width).toBeGreaterThan(390 * 0.5);
  expect(mobile!.y).toBeLessThan(24);
  await page.screenshot({ path: 'test-results/network-status-badge-mobile.png' });

  // Navigating inside the workspace must not move or hide the badge.
  await page.evaluate(() => {
    history.pushState({}, '', '/dm');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(badge).toBeVisible();
});

test('stays out of the way when the exit is inside Shandong', async ({ page }) => {
  await page.route('**/api/network/status', (route) => route.fulfill({ json: local }));
  await page.goto('/groups/group-1');
  await expect(page.getByTestId('workspace-composer-panel')).toBeVisible();
  await expect(page.getByRole('status', { name: '网络出口' })).toHaveCount(0);
  await expect(page.getByTestId('groups-sidebar')).toBeVisible();
});

test('never blocks the workspace when detection fails', async ({ page }) => {
  await page.route('**/api/network/status', (route) =>
    route.fulfill({ status: 503, json: { message: 'unavailable' } }),
  );
  await page.goto('/groups/group-1');
  await expect(page.getByTestId('workspace-composer-panel')).toBeVisible();
  await expect(page.getByRole('status', { name: '网络出口' })).toHaveCount(0);
});
