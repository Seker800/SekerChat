import { strict as assert } from 'node:assert';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { DriveController } from './drive.controller';

function createController(mimeType: string, name = 'file.bin') {
  const entry = {
    id: 'entry-1',
    ownerId: 'user-1',
    parentId: null,
    kind: 'FILE',
    name,
    storageKey: 'users/user-1/file',
    mimeType,
    size: 3n,
    createdAt: new Date('2026-12-04T00:00:00.000Z'),
    updatedAt: new Date('2026-12-04T00:00:00.000Z'),
  };
  const service = {
    getEntryOrThrow: async () => entry,
    getEntryStream: async () => ({
      entry,
      stream: Readable.from(['abc']),
      contentLength: 3,
    }),
  };
  return new DriveController(service as never);
}

async function contentHeaders(mimeType: string): Promise<Map<string, string>> {
  const headers = new Map<string, string>();
  const response = {
    setHeader: (key: string, value: string) => {
      headers.set(key, value);
    },
    vary: () => undefined,
  };
  await createController(mimeType).content(
    { sub: 'user-1' } as never,
    'entry-1',
    undefined,
    response as never,
  );
  return headers;
}

test('drive content always sets a sandbox CSP and never inlines active content', async () => {
  const html = await contentHeaders('text/html');
  assert.equal(html.get('Content-Security-Policy'), "sandbox; default-src 'none'");
  assert.match(html.get('Content-Disposition') ?? '', /^attachment;/);

  const svg = await contentHeaders('image/svg+xml');
  assert.match(svg.get('Content-Disposition') ?? '', /^attachment;/);
  assert.equal(svg.get('Content-Security-Policy'), "sandbox; default-src 'none'");
});

test('drive content inlines only passive images', async () => {
  const png = await contentHeaders('image/png');
  assert.match(png.get('Content-Disposition') ?? '', /^inline;/);
  assert.equal(png.get('Content-Security-Policy'), "sandbox; default-src 'none'");
});
