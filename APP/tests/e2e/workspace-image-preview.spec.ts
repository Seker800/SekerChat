import { expect, test } from '@playwright/test';
import { installAuthenticatedAppWithOptions } from './fixtures/app-fixture';
import { createLargeRasterPng } from './fixtures/large-raster';

const oversizedSvg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="900" height="2400" viewBox="0 0 900 2400">
    <rect width="900" height="2400" fill="#111827" />
    <rect x="80" y="80" width="740" height="2240" rx="48" fill="#2563eb" />
    <text x="450" y="1240" font-size="120" text-anchor="middle" fill="white">preview</text>
  </svg>
`;

test('opens image attachments in fullscreen preview', async ({ page }) => {
  await installAuthenticatedAppWithOptions(page, {
    messagesResponse: {
      status: 200,
      body: {
        groupId: 'group-1',
        items: [
          {
            id: 'message-image-1',
            groupId: 'group-1',
            senderId: 'user-admin',
            type: 'image',
            text: null,
            mentionedUserIds: [],
            replyTo: null,
            attachment: {
              id: 'attachment-image-1',
              fileId: 'file-image-1',
              groupId: 'group-1',
              originalName: 'evidence.png',
              mimeType: 'image/png',
              size: 68,
              createdAt: '2026-04-10T12:00:00.000Z',
              contentUrl: '/previews/evidence.svg',
              metadataUrl: '/previews/evidence.json',
              uploaderId: 'user-admin',
              kind: 'image',
            },
            createdAt: '2026-04-10T12:00:00.000Z',
            sender: {
              id: 'user-admin',
              email: 'admin@local.invalid',
              displayName: '管理员',
            },
          },
        ],
      },
    },
  });

  await page.route('**/previews/evidence.svg', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: oversizedSvg,
    });
  });

  await page.goto('/groups/group-1');
  await expect(page.getByTestId('groups-workspace')).toBeVisible();

  const previewTrigger = page.getByRole('button', { name: '全屏查看 evidence.png' });
  await expect(previewTrigger).toBeVisible();
  await previewTrigger.click();

  const previewDialog = page.getByRole('dialog', { name: 'evidence.png' });
  await expect(previewDialog).toBeVisible();
  const previewImage = previewDialog.getByRole('img', { name: 'evidence.png' });
  await expect(previewImage).toBeVisible();

  const previewToggle = page.getByTestId('image-preview-toggle');
  await expect(previewToggle).toHaveAttribute('aria-label', 'evidence.png');
  await expect(previewToggle).toHaveAttribute('data-preview-can-pan', 'true');

  await previewToggle.click();
  await expect(previewToggle).toHaveAttribute('aria-label', 'evidence.png');
  await expect(previewToggle).toHaveAttribute('data-preview-can-pan', 'true');

  const offsetBeforeDrag = await previewToggle.getAttribute('data-preview-offset');

  const previewBox = await previewToggle.boundingBox();
  if (!previewBox) {
    throw new Error('preview image is not visible');
  }

  const dragStartX = previewBox.x + previewBox.width / 2;
  const dragStartY = previewBox.y + previewBox.height / 2;
  const dragEndY = dragStartY + 120;

  await previewToggle.dispatchEvent('pointerdown', {
    pointerId: 1,
    clientX: dragStartX,
    clientY: dragStartY,
    pointerType: 'mouse',
    isPrimary: true,
    bubbles: true,
  });
  await page.evaluate(
    ({ dragStartX: startX, dragStartY: startY, dragEndY: endY }) => {
      window.dispatchEvent(
        new PointerEvent('pointermove', {
          pointerId: 1,
          clientX: startX,
          clientY: endY,
          pointerType: 'mouse',
          isPrimary: true,
          bubbles: true,
        }),
      );
      window.dispatchEvent(
        new PointerEvent('pointerup', {
          pointerId: 1,
          clientX: startX,
          clientY: endY,
          pointerType: 'mouse',
          isPrimary: true,
          bubbles: true,
        }),
      );
    },
    { dragStartX, dragStartY, dragEndY },
  );

  await expect(async () => {
    const offsetAfterDrag = await previewToggle.getAttribute('data-preview-offset');
    expect(offsetAfterDrag).not.toBe(offsetBeforeDrag);
  }).toPass();

  await page.getByTestId('image-preview-stage').hover({ position: { x: 320, y: 280 } });
  const offsetBeforeWheel = await previewToggle.getAttribute('data-preview-offset');
  await page.mouse.wheel(0, -120);
  await expect(async () => {
    const offsetAfterWheel = await previewToggle.getAttribute('data-preview-offset');
    expect(offsetAfterWheel).not.toBe(offsetBeforeWheel);
  }).toPass();

  await page.getByTestId('image-preview-stage').click({ position: { x: 16, y: 16 } });
  await expect(previewDialog).toHaveCount(0);
});

test('keeps image preview loading separate from failure and retries in place', async ({ page }) => {
  await installAuthenticatedAppWithOptions(page, {
    messagesResponse: {
      status: 200,
      body: {
        groupId: 'group-1',
        items: [
          {
            id: 'message-image-state-1',
            groupId: 'group-1',
            senderId: 'user-admin',
            type: 'image',
            text: null,
            mentionedUserIds: [],
            replyTo: null,
            attachment: {
              id: 'attachment-image-state-1',
              fileId: 'file-image-state-1',
              groupId: 'group-1',
              originalName: 'slow-evidence.png',
              mimeType: 'image/png',
              size: 68,
              width: 900,
              height: 2400,
              createdAt: '2026-04-10T12:00:00.000Z',
              contentUrl: '/previews/state-original.svg',
              thumbnailUrl: '/previews/state-thumbnail.svg',
              metadataUrl: '/previews/state-original.json',
              uploaderId: 'user-admin',
              kind: 'image',
            },
            createdAt: '2026-04-10T12:00:00.000Z',
            sender: {
              id: 'user-admin',
              email: 'admin@local.invalid',
              displayName: '管理员',
            },
          },
        ],
      },
    },
  });

  await page.route('**/previews/state-thumbnail.svg', async (route) => {
    await route.fulfill({ status: 200, contentType: 'image/svg+xml', body: oversizedSvg });
  });

  let originalAttempt = 0;
  let releaseFirstResponse = () => undefined;
  let releaseRetryResponse = () => undefined;
  const firstResponseReady = new Promise<void>((resolve) => {
    releaseFirstResponse = resolve;
  });
  const retryResponseReady = new Promise<void>((resolve) => {
    releaseRetryResponse = resolve;
  });

  await page.route('**/previews/state-original.svg', async (route) => {
    originalAttempt += 1;
    if (originalAttempt === 1) await firstResponseReady;
    if (originalAttempt === 1) {
      await route.fulfill({
        status: 503,
        contentType: 'text/plain',
        body: 'temporarily unavailable',
      });
      return;
    }
    if (originalAttempt === 2) await retryResponseReady;
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      headers: { 'cache-control': 'no-store' },
      body: oversizedSvg,
    });
  });

  await page.goto('/groups/group-1');
  const previewTrigger = page.getByRole('button', { name: '全屏查看 slow-evidence.png' });
  await expect(previewTrigger).toBeVisible();
  await previewTrigger.click();

  const loadingStatus = page.getByRole('status');
  await expect(loadingStatus).toContainText('正在加载大图…');
  await loadingStatus.screenshot({ path: 'test-results/image-preview-loading.png' });
  releaseFirstResponse();
  const errorAlert = page.getByRole('alert');
  await expect(errorAlert).toContainText('图片加载失败');
  await errorAlert.screenshot({ path: 'test-results/image-preview-error.png' });
  await errorAlert.getByRole('button', { name: '重新加载' }).click();
  await expect(page.getByRole('status')).toContainText('正在加载大图…');
  releaseRetryResponse();
  await expect(page.getByTestId('image-preview-image')).toBeVisible();
  expect(originalAttempt).toBe(2);
});

test('shows replied image thumbnails and opens the original through the page origin', async ({
  page,
}) => {
  const largeRasterPng = createLargeRasterPng();
  expect(largeRasterPng.length).toBeGreaterThan(8 * 1024 * 1024);
  await installAuthenticatedAppWithOptions(page, {
    messagesResponse: {
      status: 200,
      body: {
        groupId: 'group-1',
        items: [
          {
            id: 'message-reply-image-1',
            groupId: 'group-1',
            senderId: 'user-admin',
            type: 'text',
            text: '这张图可以继续使用',
            mentionedUserIds: [],
            replyTo: {
              id: 'message-image-origin-1',
              senderId: 'user-member',
              type: 'image',
              textPreview: null,
              sender: {
                id: 'user-member',
                email: 'member@local.invalid',
                displayName: '值班同学',
                avatarUrl: null,
              },
              attachment: {
                id: 'attachment-image-origin-1',
                fileId: 'file-image-origin-1',
                groupId: 'group-1',
                originalName: 'reply-evidence.png',
                mimeType: 'image/png',
                size: largeRasterPng.length,
                width: 900,
                height: 2400,
                createdAt: '2026-04-10T11:59:00.000Z',
                contentUrl:
                  'http://backend:3100/api/groups/group-1/files/file-image-origin-1/content',
                thumbnailUrl:
                  'http://backend:3100/api/groups/group-1/files/file-image-origin-1/thumbnail',
                metadataUrl:
                  'http://backend:3100/api/groups/group-1/files/file-image-origin-1/metadata',
                uploaderId: 'user-member',
                kind: 'image',
              },
            },
            attachment: null,
            createdAt: '2026-04-10T12:00:00.000Z',
            sender: {
              id: 'user-admin',
              email: 'admin@local.invalid',
              displayName: '管理员',
              avatarUrl: null,
            },
          },
        ],
      },
    },
  });

  const requestedPaths: string[] = [];
  const contentRequestStarts = new Map<string, number>();
  const completedDownloadMs: number[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/file-image-origin-1/content')) {
      contentRequestStarts.set(request.url(), performance.now());
    }
  });
  page.on('requestfinished', (request) => {
    const started = contentRequestStarts.get(request.url());
    if (started !== undefined) completedDownloadMs.push(performance.now() - started);
  });
  await page.route('**/api/groups/group-1/files/file-image-origin-1/thumbnail', async (route) => {
    requestedPaths.push(new URL(route.request().url()).pathname);
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: oversizedSvg,
    });
  });
  await page.route('**/api/groups/group-1/files/file-image-origin-1/content', async (route) => {
    requestedPaths.push(new URL(route.request().url()).pathname);
    await route.fulfill({
      status: 200,
      contentType: 'image/png',
      body: largeRasterPng,
    });
  });

  await page.goto('/groups/group-1');

  const thumbnail = page.getByRole('img', { name: 'reply-evidence.png' });
  await expect(thumbnail).toBeVisible();
  expect(requestedPaths).toContain('/api/groups/group-1/files/file-image-origin-1/thumbnail');

  const previewButton = page.getByRole('button', { name: '全屏查看 reply-evidence.png' });
  const coldStart = performance.now();
  await previewButton.click();

  await expect(page.getByRole('dialog', { name: 'reply-evidence.png' })).toBeVisible();
  const previewImage = page.getByRole('dialog', { name: 'reply-evidence.png' }).getByRole('img');
  await expect(previewImage).toBeVisible();
  const coldDecodeStart = performance.now();
  await previewImage.evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    if (image.naturalWidth !== 2048 || image.naturalHeight !== 1536) {
      throw new Error(`Unexpected raster dimensions: ${image.naturalWidth}x${image.naturalHeight}`);
    }
  });
  const coldDecodedMs = performance.now() - coldStart;
  const coldDecodeCallMs = performance.now() - coldDecodeStart;
  expect(completedDownloadMs.length).toBeGreaterThan(0);
  expect(requestedPaths).toContain('/api/groups/group-1/files/file-image-origin-1/content');
  const firstOpenContentRequests = requestedPaths.filter((path) =>
    path.endsWith('/content'),
  ).length;
  await page.getByRole('button', { name: '关闭', exact: true }).click();
  const warmStart = performance.now();
  await previewButton.click();
  await expect(previewImage).toBeVisible();
  const warmDecodeStart = performance.now();
  await previewImage.evaluate((image: HTMLImageElement) => image.decode());
  const warmDecodedMs = performance.now() - warmStart;
  const warmDecodeCallMs = performance.now() - warmDecodeStart;
  expect(requestedPaths.filter((path) => path.endsWith('/content'))).toHaveLength(
    firstOpenContentRequests,
  );
  console.log(
    JSON.stringify({
      scenario: 'mocked private 2048x1536 PNG',
      encodedBytes: largeRasterPng.length,
      firstOpenContentRequests,
      completedDownloadMs: completedDownloadMs.map(Math.round),
      coldDecodedMs: Math.round(coldDecodedMs),
      coldDecodeCallMs: Math.round(coldDecodeCallMs),
      warmDecodedMs: Math.round(warmDecodedMs),
      warmDecodeCallMs: Math.round(warmDecodeCallMs),
    }),
  );
});

test('reserves image attachment shell height from metadata before the image finishes loading', async ({
  page,
}) => {
  await installAuthenticatedAppWithOptions(page, {
    messagesResponse: {
      status: 200,
      body: {
        groupId: 'group-1',
        items: [
          {
            id: 'message-image-1',
            groupId: 'group-1',
            senderId: 'user-admin',
            type: 'image',
            text: null,
            mentionedUserIds: [],
            replyTo: null,
            attachment: {
              id: 'attachment-image-1',
              fileId: 'file-image-1',
              groupId: 'group-1',
              originalName: 'evidence.png',
              mimeType: 'image/png',
              size: 68,
              width: 900,
              height: 2400,
              createdAt: '2026-04-10T12:00:00.000Z',
              contentUrl: '/previews/evidence-delayed.svg',
              metadataUrl: '/previews/evidence-delayed.json',
              uploaderId: 'user-admin',
              kind: 'image',
            },
            createdAt: '2026-04-10T12:00:00.000Z',
            sender: {
              id: 'user-admin',
              email: 'admin@local.invalid',
              displayName: '管理员',
            },
          },
        ],
      },
    },
  });

  await page.route('**/previews/evidence-delayed.svg', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 1500));
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: oversizedSvg,
    });
  });

  await page.goto('/groups/group-1');
  await expect(page.getByTestId('groups-workspace')).toBeVisible();

  const imageShell = page.getByTestId('image-attachment-shell');
  await expect(imageShell).toBeVisible();
  await expect(imageShell).toHaveAttribute(
    'style',
    /width:\s*min\(100%, 120px\);\s*aspect-ratio:\s*120 \/ 320;/,
  );

  const shellBox = await imageShell.boundingBox();
  if (!shellBox) {
    throw new Error('image shell is not visible');
  }

  expect(shellBox.height).toBeGreaterThan(300);
  expect(shellBox.width).toBeGreaterThan(100);
  expect(shellBox.width).toBeLessThan(140);
});

for (const height of [720, 960]) {
  test(`loads stable thumbnails newest first and reuses them at ${height}px height`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height });
    const imageMessages = Array.from({ length: 12 }, (_, index) => ({
      id: `message-image-${index}`,
      groupId: 'group-1',
      senderId: 'user-admin',
      type: 'image',
      text: null,
      mentionedUserIds: [],
      replyTo: null,
      attachment: {
        id: `attachment-image-${index}`,
        fileId: `file-image-${index}`,
        groupId: 'group-1',
        originalName: `image-${index}.png`,
        mimeType: 'image/png',
        size: 68,
        width: 900,
        height: 2400,
        createdAt: `2026-04-10T12:00:${String(index).padStart(2, '0')}.000Z`,
        contentUrl: `http://127.0.0.1:4173/api/groups/group-1/files/file-image-${index}/content`,
        thumbnailUrl: `http://127.0.0.1:4173/api/groups/group-1/files/file-image-${index}/thumbnail`,
        metadataUrl: `http://127.0.0.1:4173/api/groups/group-1/files/file-image-${index}/metadata`,
        uploaderId: 'user-admin',
        kind: 'image',
      },
      createdAt: `2026-04-10T12:00:${String(index).padStart(2, '0')}.000Z`,
      sender: {
        id: 'user-admin',
        email: 'admin@local.invalid',
        displayName: '管理员',
      },
    }));
    const thumbnailRequests: string[] = [];
    const allFileRequests: string[] = [];

    await installAuthenticatedAppWithOptions(page, {
      messagesResponse: {
        status: 200,
        body: { groupId: 'group-1', items: imageMessages },
      },
    });

    page.on('request', (request) => {
      if (request.url().includes('/files/')) allFileRequests.push(request.url());
    });
    await page.route('**/api/groups/group-1/files/*/thumbnail', async (route) => {
      thumbnailRequests.push(route.request().url());
      await new Promise((resolve) => setTimeout(resolve, 50));
      await route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        body: oversizedSvg,
      });
    });

    await page.goto('/groups/group-1');
    const stream = page.getByTestId('workspace-surface');
    await expect(page.getByTestId('image-attachment-shell')).toHaveCount(imageMessages.length);
    await expect(page.locator('img[alt="image-11.png"]')).toBeInViewport();
    await expect.poll(() => stream.evaluate(root =>
      root.scrollHeight - root.scrollTop - root.clientHeight,
    )).toBeLessThanOrEqual(1);
    // Use the actual half-viewport prefetch boundary, including the packing controls.
    const newest = await stream.evaluate(root => {
      const bounds = root.getBoundingClientRect();
      return Array.from(root.querySelectorAll('[data-testid="image-attachment-shell"]'))
        .flatMap((shell, index) =>
          shell.getBoundingClientRect().bottom >= bounds.top - bounds.height / 2 ? [String(index)] : [])
        .reverse();
    });
    expect(newest[0]).toBe('11');
    expect(newest.length).toBeGreaterThan(1);
    expect(newest.length).toBeLessThan(imageMessages.length);
    await expect(page.locator('img[alt^="image-"]')).toHaveCount(newest.length);

    expect(
      await page
        .locator('img[alt^="image-"]')
        .evaluateAll((images) => images.map((image) => image.getAttribute('alt'))),
    ).toEqual(newest.slice().reverse().map((id) => `image-${id}.png`));
    // IntersectionObserver callbacks and StrictMode retries can produce more
    // than one request for the same image, and their order is not stable. The
    // contract is the *set*: exactly the newest thumbnails for this viewport, never the older
    // offscreen image.
    const requestedImageIds = () =>
      [...new Set(
        thumbnailRequests.map((url) => /file-image-(\d+)\/thumbnail/.exec(url)?.[1] ?? ''),
      )].sort((left, right) => Number(right) - Number(left));
    expect(requestedImageIds()).toEqual(newest);
    expect(allFileRequests.some((url) => url.includes('/download-url'))).toBe(false);

    await page.evaluate(() => {
      window.history.pushState({}, '', '/dm/__dm_subscription__');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page).toHaveURL(/\/dm\/__dm_subscription__$/);
    await expect(page.getByText('SekerChat Desktop 1.0')).toBeVisible();
    await page.evaluate(() => {
      window.history.pushState({}, '', '/groups/group-1');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(page).toHaveURL(/\/groups\/group-1$/);
    // The virtualizer may keep a slightly different offscreen window after
    // returning. The contract is that the newest image is restored and the
    // thumbnails are reused, not that the exact offscreen row count matches.
    for (const id of newest.slice(0, -1)) {
      await expect(page.locator(`img[alt="image-${id}.png"]`)).toBeVisible();
    }

    // Reuse means no distinct image is requested again after the round trip.
    expect(requestedImageIds()).toEqual(newest);
  });
}

test('failed large-image previews stay explicit, retry durably, and never silently download originals', async ({
  page,
}) => {
  const contentUrl = 'http://127.0.0.1:4173/api/groups/group-1/files/large-file/content';
  const thumbnailUrl = contentUrl.replace('/content', '/thumbnail');
  const attachment = {
    id: 'large-file',
    fileId: 'large-file',
    groupId: 'group-1',
    uploaderId: 'user-admin',
    originalName: 'large-artwork.png',
    mimeType: 'image/png',
    size: 151 * 1024 * 1024,
    width: 6800,
    height: 11027,
    createdAt: '2026-04-10T12:00:00.000Z',
    contentUrl,
    metadataUrl: contentUrl.replace('/content', ''),
    thumbnailUrl: null,
    thumbnailStatus: 'FAILED',
    thumbnailError: '缩略图生成失败，可重试或点击查看原图。',
    kind: 'image',
  };
  await installAuthenticatedAppWithOptions(page, {
    messagesResponse: {
      status: 200,
      body: {
        groupId: 'group-1',
        items: [
          {
            id: 'large-message',
            groupId: 'group-1',
            senderId: 'user-admin',
            type: 'image',
            text: null,
            mentionedUserIds: [],
            replyTo: null,
            attachment,
            createdAt: attachment.createdAt,
            sender: { id: 'user-admin', email: 'admin@local.invalid', displayName: '管理员' },
          },
        ],
      },
    },
  });
  let originals = 0;
  let retries = 0;
  await page.route(contentUrl, async (route) => {
    originals++;
    await route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      headers: { 'cache-control': 'no-store' },
      body: oversizedSvg,
    });
  });
  await page.route(thumbnailUrl, async (route) =>
    route.fulfill({ status: 200, contentType: 'image/svg+xml', body: oversizedSvg }),
  );
  await page.route(attachment.metadataUrl, async (route) =>
    route.fulfill({
      status: 200,
      json: { ...attachment, thumbnailStatus: 'READY', thumbnailError: null, thumbnailUrl },
    }),
  );
  await page.route(`${attachment.metadataUrl}/preview/retry`, async (route) => {
    retries++;
    await route.fulfill({
      status: 200,
      json: { ...attachment, thumbnailStatus: 'PENDING', thumbnailError: null },
    });
  });
  await page.goto('/groups/group-1');
  await expect(page.getByTestId('image-attachment-placeholder')).toContainText('缩略图生成失败');
  expect(originals).toBe(0);
  await page
    .getByTestId('image-attachment-shell')
    .screenshot({ path: 'test-results/large-image-preview-failed.png' });
  await page.getByRole('button', { name: '重试生成缩略图' }).click();
  await expect(page.getByTestId('image-attachment-placeholder')).toContainText('缩略图生成中');
  await expect(page.getByRole('img', { name: 'large-artwork.png', exact: true })).toBeVisible({
    timeout: 10000,
  });
  expect(originals).toBe(0);
  expect(retries).toBe(1);
  await page.getByRole('button', { name: '全屏查看 large-artwork.png' }).click();
  await expect(page.getByTestId('image-preview-image')).toBeVisible();
  const firstOpenRequests = originals;
  await page.getByTestId('image-preview-backdrop').click({ position: { x: 8, y: 8 } });
  await page.getByRole('button', { name: '全屏查看 large-artwork.png' }).click();
  await expect(page.getByTestId('image-preview-image')).toBeVisible();
  expect(originals).toBe(firstOpenRequests);
});

test('shows streamed original progress in a compact loader on desktop and mobile', async ({ page }) => {
  await installAuthenticatedAppWithOptions(page, {
    messagesResponse: { status: 200, body: { groupId: 'group-1', items: [{
      id: 'progress-message', groupId: 'group-1', senderId: 'user-admin', type: 'image', text: null,
      mentionedUserIds: [], replyTo: null, createdAt: '2026-04-10T12:00:00.000Z',
      sender: { id: 'user-admin', email: 'admin@local.invalid', displayName: '管理员' },
      attachment: {
        id: 'progress-file', fileId: 'progress-file', groupId: 'group-1', originalName: '旅行照片.png',
        mimeType: 'image/svg+xml', size: oversizedSvg.length, width: 900, height: 2400,
        contentUrl: 'http://127.0.0.1:4173/api/groups/group-1/files/progress/content',
        thumbnailUrl: 'http://127.0.0.1:4173/api/groups/group-1/files/progress/thumbnail',
        metadataUrl: '/previews/progress.json', uploaderId: 'user-admin', kind: 'image',
        createdAt: '2026-04-10T12:00:00.000Z',
      },
    }] } },
  });
  let thumbnailRequests = 0;
  await page.route('**/files/progress/thumbnail', (route) => {
    thumbnailRequests++;
    return route.fulfill({ contentType: 'image/svg+xml', body: oversizedSvg });
  });
  // Keep a real browser Response stream open between chunks so the UI can render
  // intermediate progress; route.fulfill buffers the complete response body.
  await page.addInitScript((body) => {
    const nativeFetch = window.fetch;
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.endsWith('/api/groups/group-1/files/progress/content')) return nativeFetch(input, init);
      const bytes = new TextEncoder().encode(body);
      const midpoint = Math.floor(bytes.length / 2);
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(bytes.slice(0, midpoint));
          window.addEventListener('finish-preview-test', () => {
            controller.enqueue(bytes.slice(midpoint));
            controller.close();
          }, { once: true });
        },
      });
      return Promise.resolve(new Response(stream, { headers: { 'content-type': 'image/svg+xml', 'content-length': String(bytes.length) } }));
    };
  }, oversizedSvg);
  await page.goto('/groups/group-1');
  await page.getByRole('button', { name: '全屏查看 旅行照片.png' }).click();
  const bar = page.getByRole('progressbar', { name: '大图加载进度' });
  const percent = Math.floor(Math.floor(oversizedSvg.length / 2) / oversizedSvg.length * 100);
  await expect(bar).toHaveAttribute('aria-valuenow', String(percent));
  await expect(page.getByRole('status')).toContainText(`${percent}%`);
  await expect(page.getByTestId('image-preview-thumbnail')).toBeVisible();
  expect(thumbnailRequests).toBe(1);
  await expect(bar.locator('span')).toHaveCSS('animation-name', 'none');
  await page.screenshot({ path: 'test-results/image-preview-progress-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  const bounds = await page.getByRole('status').boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(16);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(374);
  await page.screenshot({ path: 'test-results/image-preview-progress-mobile.png' });
  await page.evaluate(() => window.dispatchEvent(new Event('finish-preview-test')));
  await expect(page.getByTestId('image-preview-image')).toBeVisible();
  await expect(bar).toHaveCount(0);
  await expect(page.getByTestId('image-preview-thumbnail')).toHaveCount(0);
});
