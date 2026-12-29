import { expect, test } from '@playwright/test';
import { installAuthenticatedApp } from './fixtures/app-fixture';

test.describe('workspace sidebar responsive behavior', () => {
  test('only hovering the status icon reveals its label without moving the channel', async ({ page }) => {
    await installAuthenticatedApp(page);
    await page.goto('/groups/group-1');
    const row = page.locator('[data-group-id="group-1"]').first();
    const icon = row.getByRole('img');
    const bubble = (property: string) =>
      icon.evaluate((el, prop) => getComputedStyle(el, '::after').getPropertyValue(prop), property);
    await expect(icon).toHaveAttribute('title', '');
    const before = await row.boundingBox();
    await row.hover();
    expect(await bubble('visibility')).toBe('hidden');
    await icon.hover();
    await expect.poll(() => bubble('opacity')).toBe('1');
    expect(await bubble('content')).toBe(JSON.stringify(await icon.getAttribute('aria-label')));
    expect(await row.boundingBox()).toEqual(before);
    await row.hover();
    await expect.poll(() => bubble('visibility')).toBe('hidden');
  });

  test('collapses the sidebar on narrow screens and allows manual reopen', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await installAuthenticatedApp(page);
    await page.goto('/groups/group-1');

    await expect(page.getByTestId('groups-workspace')).toBeVisible();
    await expect(page.getByTestId('sidebar-toggle-button')).toBeVisible();
    await expect(page.getByTestId('sidebar-backdrop')).toBeHidden();
    await expect(page.locator('#channel-overview')).toBeHidden();
    await expect(page.getByTestId('sidebar-close-button')).toBeHidden();
    await expect(page.getByTestId('groups-workspace')).toHaveScreenshot('workspace-mobile-collapsed.png', {
      animations: 'disabled',
      caret: 'hide',
    });

    await page.getByTestId('sidebar-toggle-button').click();
    await expect(page.getByTestId('sidebar-backdrop')).toBeVisible();
    await expect(page.getByTestId('sidebar-close-button')).toBeVisible();
    await expect(page.getByTestId('groups-sidebar')).toBeVisible();
    await page.getByTestId('sidebar-close-button').click();
    await expect(page.getByTestId('sidebar-backdrop')).toBeHidden();

    await expect(page.getByTestId('members-surface')).toBeVisible();
    await page.getByTestId('open-info-sidebar-button').click();
    await expect(page.locator('#channel-overview')).toBeVisible();
    await page.reload();
    await expect(page.locator('#channel-overview')).toBeVisible();
    await page.getByTestId('open-info-sidebar-button').click();
    await page.reload();
    await expect(page.getByTestId('members-surface')).toBeVisible();
    await expect(page.locator('#channel-overview')).toBeHidden();
  });

  test('uses available chat width and opens server management without moving the rail', async ({ page }) => {
    await installAuthenticatedApp(page);
    await page.goto('/groups/group-1');
    const sidebar = page.getByTestId('groups-sidebar');
    const toggle = page.getByTestId('server-management-toggle');
    const server = page.getByTestId('server-rail-category').first();
    const panel = page.getByTestId('open-info-sidebar-button');
    await expect(server).toBeVisible();
    for (const width of [1280, 1080, 880, 840, 760, 720, 719, 680, 580, 579, 390]) {
      await page.setViewportSize({ width, height: 840 });
      await expect(page.getByTestId('sidebar-toggle-button')).toHaveCount(width < 720 ? 1 : 0);
      if (width >= 720) await expect(sidebar).toBeVisible();
      else await expect(sidebar).toBeHidden();
      await expect(panel).toBeInViewport();
      const header = page.locator('header:has(#channel-overview)');
      const layout = await header.evaluate((node) => {
        const roster = node.querySelector('[data-testid="members-surface"]')!.getBoundingClientRect();
        const control = node.querySelector('[data-testid="open-info-sidebar-button"]')!.getBoundingClientRect();
        return { overflow: node.scrollWidth - node.clientWidth, sameLine: roster.top < control.bottom };
      });
      expect(layout.overflow).toBeLessThan(2);
      if (width >= 760) expect(layout.sameLine).toBe(true);
      if (width >= 720) expect((await sidebar.boundingBox())!.width).toBeGreaterThanOrEqual(342);
    }
    await page.setViewportSize({ width: 840, height: 840 });
    await expect(sidebar).toBeVisible();
    const initial = await server.boundingBox();
    await toggle.click();
    await expect(page.locator('#server-rail-actions')).toBeVisible();
    expect(await server.boundingBox()).toEqual(initial);
    await page.keyboard.press('Escape');
    await expect(toggle).toBeFocused();
    await expect(page.locator('#server-rail-actions')).toBeHidden();
    await toggle.click();
    await panel.click();
    await expect(page.locator('#server-rail-actions')).toBeHidden();
  });

  test('uses dark by default and remembers appearance and overview across servers', async ({ page }) => {
    await installAuthenticatedApp(page);
    await page.goto('/groups/group-1');
    const workspace = page.getByTestId('groups-workspace');
    const toggle = page.getByTestId('open-info-sidebar-button');
    await expect(workspace).toHaveAttribute('data-theme', 'dark');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await page.getByTitle('切换浅色外观').click();
    await toggle.click();
    await page.goto('/groups/group-2');
    await expect(workspace).toHaveAttribute('data-theme', 'light');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('members-surface')).toBeVisible();
    await toggle.click();
    await page.getByTitle('切换深色外观').click();
    await page.goto('/groups/group-1');
    await expect(workspace).toHaveAttribute('data-theme', 'dark');
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('keeps secondary surfaces usable on compact desktop widths', async ({ page }) => {
    await page.setViewportSize({ width: 1002, height: 953 });
    await installAuthenticatedApp(page);
    await page.goto('/groups/group-1');

    await expect(page.getByTestId('groups-workspace')).toBeVisible();
    await expect(page.locator('#channel-overview')).toBeHidden();

    await page.getByTestId('open-info-sidebar-button').click();
    await expect(page.locator('#channel-overview')).toBeVisible();
    await expect(page.getByText('产出', { exact: true })).toBeVisible();

    await page.locator('[data-group-id="group-1"]').dispatchEvent('contextmenu', {
      button: 2,
      bubbles: true,
      cancelable: true,
      clientX: 180,
      clientY: 180,
    });
    await expect(page.getByRole('menuitem', { name: '打开频道设置' })).toBeVisible();
    await page.getByRole('menuitem', { name: '打开频道设置' }).dispatchEvent('click');
    await expect(page.getByTestId('channel-settings-dialog')).toBeVisible();
    await page.getByTestId('channel-settings-dialog').getByRole('button', { name: '关闭', exact: true }).click();

    await page.getByTestId('open-info-sidebar-button').click();
    await expect(page.locator('#channel-overview')).toBeHidden();
  });
});
