import { expect, test } from '@playwright/test';
import { groupSummaries, installAuthenticatedAppWithOptions } from './fixtures/app-fixture';

test('never flashes a join button while the channel detail is still loading', async ({ page }) => {
  // Record any moment the join action exists, not just the final state.
  await page.addInitScript(() => {
    const state = window as Window & { __joinButtonSeen?: boolean };
    state.__joinButtonSeen = false;
    const scan = () => {
      if (state.__joinButtonSeen) return;
      for (const button of document.querySelectorAll('button')) {
        if (button.textContent?.includes('加入频道')) {
          state.__joinButtonSeen = true;
          return;
        }
      }
    };
    document.addEventListener('DOMContentLoaded', () => {
      scan();
      new MutationObserver(scan).observe(document.documentElement, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    });
  });
  await installAuthenticatedAppWithOptions(page, {
    // The list response is a summary: no member array, membership as a flag.
    groupsResponse: { status: 200, body: groupSummaries },
    groupDetailDelayMs: 1500,
  });
  await page.goto('/groups/group-1');

  // The workspace is usable immediately, so the summary already says "member".
  await expect(page.getByTestId('workspace-composer-panel')).toBeVisible();
  const joinButton = page.getByRole('button', { name: '加入频道' });
  await expect(joinButton).toHaveCount(0);
  await page.waitForTimeout(700);
  await expect(joinButton).toHaveCount(0);

  // Once the detail resolves the member list fills in and joining is still absent.
  await expect(page.getByText('值班同学').first()).toBeVisible({ timeout: 5_000 });
  await expect(joinButton).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as Window & { __joinButtonSeen?: boolean }).__joinButtonSeen),
  ).toBe(false);
});
