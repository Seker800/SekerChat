import { expect, test } from '@playwright/test';
import { installAuthenticatedAppWithOptions } from './fixtures/app-fixture';

test('keeps quoted messages and the reply draft compact in both directions', async ({ page }) => {
  const messages = ['角色的披风可以再短一点吗？', '可以，我再出一版。', '好，记得保留衣摆上的刺绣。', '这版明天上午发你。'].map((text, index) => {
    const id = index % 2 ? 'user-admin' : 'user-member';
    return {
      id: 'quote-' + index, groupId: 'group-1', type: 'text', senderId: id, text,
      mentionedUserIds: [], attachment: null,
      createdAt: '2026-04-03T08:20:0' + index + '.000Z',
      sender: { id, email: id + '@local.invalid', displayName: index % 2 ? '西克' : '小满' },
    };
  });
  const items = messages.map((message, i) => ({
    ...message,
    replyTo: i === 1 || i === 2 ? { ...messages[i - 1], textPreview: messages[i - 1].text } : null,
  }));
  await installAuthenticatedAppWithOptions(page, {
    messagesResponse: { status: 200, body: { groupId: 'group-1', items } },
  });
  await page.goto('/groups/group-1');
  const cards = page.getByTestId('message-card');
  await expect(cards).toHaveCount(4);
  await cards.nth(2).getByRole('button', { name: '回复', exact: true }).click();
  const banner = page.getByTestId('reply-banner');
  const input = page.getByTestId('message-composer');
  await expect(input).toBeFocused();
  await expect(banner).toContainText(messages[2].text);
  const quotes = page.getByTestId('message-quote');
  await expect(quotes).toHaveCount(2);
  await expect(quotes.first()).toContainText(messages[0].text);
  const bubbles = page.getByTestId('reply-bubble');
  await expect(bubbles).toHaveCount(2);
  for (const [i, bubble] of (await bubbles.all()).entries()) {
    await expect(bubble.getByTestId('message-quote')).toContainText(messages[i].text);
    await expect(bubble.locator('p')).toHaveText(messages[i + 1].text);
    await expect(bubble.getByText(messages[i].sender.displayName, { exact: true })).toBeVisible();
    await expect(bubble.getByTestId('message-quote')).not.toContainText('回复');
  }
  await page.mouse.move(0, 0);
  for (const width of [1080, 390, 320]) {
    await page.setViewportSize({ width, height: 758 });
    await expect(banner).toBeVisible();
    for (const el of [banner, bubbles.first(), bubbles.last(), quotes.first(), quotes.last()]) {
      expect(await el.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
  await input.fill('保留这段草稿');
  await banner.getByRole('button', { name: '关闭' }).click();
  await expect(banner).toBeHidden();
  await expect(input).toHaveValue('保留这段草稿');
});
