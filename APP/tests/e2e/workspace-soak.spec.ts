import { expect, test } from '@playwright/test';
import { groupSummaries, installAuthenticatedAppWithOptions } from './fixtures/app-fixture';

const rounds = Number(process.env.WORKSPACE_SOAK_ROUNDS ?? 0);

test('workspace navigation releases detached views and preserves draft isolation', async ({
  page,
}, info) => {
  test.skip(!rounds, 'Set WORKSPACE_SOAK_ROUNDS for the opt-in Chromium memory profile');
  expect(Number.isSafeInteger(rounds) && rounds >= 50).toBe(true);
  const idleMs = Number(process.env.WORKSPACE_IDLE_MS ?? 0);
  expect(Number.isSafeInteger(idleMs) && idleMs >= 0).toBe(true);
  test.setTimeout(120_000 + rounds * 5000 + idleMs);
  const groups = groupSummaries.slice(0, 2).map((group, index) => ({
    ...group,
    serverId: 'server-' + (index + 1),
  }));
  await installAuthenticatedAppWithOptions(page, { groupsResponse: { status: 200, body: groups } });
  const session = await page.context().newCDPSession(page);
  await session.send('Performance.enable');
  const samples: Record<string, number>[] = [];
  async function sample(round: number) {
    await session.send('HeapProfiler.collectGarbage');
    const { metrics } = await session.send('Performance.getMetrics');
    const values = Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
    const { JSHeapUsedSize, Nodes, JSEventListeners, Documents, TaskDuration } = values;
    samples.push({ round, JSHeapUsedSize, Nodes, JSEventListeners, Documents, TaskDuration });
    console.log('workspace sample', JSON.stringify(samples.at(-1)));
  }
  await page.goto('/groups/group-1');
  const composer = page.getByTestId('message-composer');
  await expect(composer).toBeVisible();
  await composer.pressSequentially('keep this draft');
  for (let i = 1; i <= rounds; i++) {
    await page.getByTitle(/^设计 ·/).click();
    await expect(page).toHaveURL(/\/groups\/group-2$/);
    await expect(composer).toHaveValue('');
    await page.getByTitle(/^运维 ·/).click();
    await expect(page).toHaveURL(/\/groups\/group-1$/);
    await expect(composer).toHaveValue('keep this draft');
    if (i === 10 || i % 50 === 0 || i === rounds) await sample(i);
  }
  if (idleMs > 0) {
    let requests = 0;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.startsWith('/api/')) requests++;
    });
    await page.waitForTimeout(idleMs);
    await sample(rounds);
    const before = samples.at(-2);
    const after = samples.at(-1);
    if (!before || !after) throw new Error('Missing idle samples');
    const idle = after.TaskDuration - before.TaskDuration;
    console.log('workspace idle', { idleMs, requests, taskSeconds: idle });
  }
  await info.attach('workspace-metrics', {
    body: JSON.stringify(samples),
    contentType: 'application/json',
  });
  const baseline = samples[0],
    end = samples[samples.length - 1];
  // Allow delayed React cleanup, but fail sustained retention of a view every round.
  expect(end.Documents).toBeLessThanOrEqual(baseline.Documents + 2);
  expect(end.JSEventListeners).toBeLessThan(baseline.JSEventListeners + 100);
  expect(end.Nodes).toBeLessThan(baseline.Nodes + 2000);
  expect(end.JSHeapUsedSize).toBeLessThan(baseline.JSHeapUsedSize + 16 * 1024 * 1024);
});
