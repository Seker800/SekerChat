import { afterEach, describe, expect, it, vi } from 'vitest';
import { readClipboardContent, resolveClipboardImages } from './clipboard-content';

function clipboard(html: string, files: File[] = [], text = '') {
  return {
    files,
    items: [],
    getData: (type: string) => (type === 'text/html' ? html : text),
  } as unknown as DataTransfer;
}

function imageResult(parts: Awaited<ReturnType<typeof resolveClipboardImages>>) {
  return parts[0];
}

// 1x1 transparent PNG.
const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

describe('rich clipboard content', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('preserves text/image order, paragraphs, and repeated images without executing HTML', () => {
    expect(
      readClipboardContent(
        clipboard(
          '<p>第一段<br>第二行</p><img src="https://example.com/a.png"><div>中间</div><img src="https://example.com/a.png"><p>结尾</p><script>bad()</script>',
        ),
      ),
    ).toEqual([
      { kind: 'text', text: '第一段\n第二行' },
      { kind: 'image', source: 'https://example.com/a.png' },
      { kind: 'text', text: '中间' },
      { kind: 'image', source: 'https://example.com/a.png' },
      { kind: 'text', text: '结尾' },
    ]);
  });

  it('uses clipboard files for local references when the mapping is unambiguous', () => {
    const file = new File(['image'], 'a.png', { type: 'image/png' });
    expect(
      readClipboardContent(clipboard('<p>文字</p><img src="file:///private/a.png">', [file])),
    ).toEqual([
      { kind: 'text', text: '文字' },
      { kind: 'image', file },
    ]);
  });

  it('maps clipboard files onto repeated sources and positional images', () => {
    const first = new File(['a'], 'a.png', { type: 'image/png' });
    const second = new File(['b'], 'b.png', { type: 'image/png' });
    expect(
      readClipboardContent(
        clipboard('<img src="https://x/a.png"><img src="https://x/a.png">', [first, second]),
      ),
    ).toMatchObject([
      { kind: 'image', file: first },
      { kind: 'image', file: second },
    ]);
    expect(
      readClipboardContent(
        clipboard('<img src="https://x/a.png"><img src="https://x/b.png">', [first, second]),
      ),
    ).toMatchObject([
      { kind: 'image', file: first },
      { kind: 'image', file: second },
    ]);
  });

  it('leaves text-only pastes alone and keeps plain text alongside image files', () => {
    expect(readClipboardContent(clipboard('<b>hello</b>'))).toBeNull();
    const file = new File(['image'], 'a.png', { type: 'image/png' });
    expect(readClipboardContent(clipboard('', [file], 'caption'))).toEqual([
      { kind: 'text', text: 'caption' },
      { kind: 'image', file },
    ]);
  });

  it('reports local file references as unreadable instead of dropping them', async () => {
    await expect(
      resolveClipboardImages(
        [{ kind: 'image', source: 'file:///private/image.png' }],
        1000,
        new AbortController().signal,
      ),
    ).resolves.toMatchObject([
      { kind: 'unreadable', reason: expect.stringContaining('file:') },
    ]);
  });

  it('resolves embedded images and enforces the attachment limit', async () => {
    const parts = [{ kind: 'image' as const, source: `data:image/png;base64,${PNG_BASE64}` }];
    expect(await resolveClipboardImages(parts, 100, new AbortController().signal)).toMatchObject([
      { kind: 'image', file: expect.any(File) },
    ]);
    expect(
      imageResult(await resolveClipboardImages(parts, 1, new AbortController().signal)),
    ).toMatchObject({ kind: 'unreadable', reason: expect.stringContaining('限制') });
  });

  it('accepts mislabelled embedded images and sniffs the real format', async () => {
    const jpg = await resolveClipboardImages(
      [{ kind: 'image', source: 'data:image/jpg;base64,aGVsbG8=' }],
      100,
      new AbortController().signal,
    );
    expect(jpg[0]).toMatchObject({ kind: 'image', file: expect.objectContaining({ type: 'image/jpeg' }) });
    const sniffed = await resolveClipboardImages(
      [{ kind: 'image', source: `data:application/octet-stream;base64,${PNG_BASE64}` }],
      100,
      new AbortController().signal,
    );
    expect(sniffed[0]).toMatchObject({ kind: 'image', file: expect.objectContaining({ type: 'image/png' }) });
    expect(
      (await resolveClipboardImages(
        [{ kind: 'image', source: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=' }],
        100,
        new AbortController().signal,
      ))[0],
    ).toMatchObject({ kind: 'unreadable' });
  });

  it('splits long text within the existing API limit without breaking emoji', () => {
    const parts = readClipboardContent(clipboard(`<p>${'a'.repeat(9999)}😀end</p><img src="x">`))!;
    expect(parts[0]).toEqual({ kind: 'text', text: 'a'.repeat(9999) });
    expect(parts[1]).toEqual({ kind: 'text', text: '😀end' });
  });

  it('reads cross-origin images without credentials', async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        async () => new Response(PNG_BASE64, { headers: { 'content-type': 'image/png' } }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const parts = [{ kind: 'image' as const, source: 'https://example.com/image.png' }];
    const result = await resolveClipboardImages(parts, 10_000, new AbortController().signal);
    expect(result[0]).toMatchObject({ kind: 'image', file: expect.any(File) });
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
  });

  it('reads same-origin attachments with the current session', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(PNG_BASE64, { headers: { 'content-type': 'image/png' } }));
    vi.stubGlobal('fetch', fetchMock);
    const source = `${window.location.origin}/api/groups/g/files/f/content`;
    await resolveClipboardImages([{ kind: 'image', source }], 10_000, new AbortController().signal, {
      accessToken: 'token-1',
    });
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      credentials: 'include',
      headers: { Authorization: 'Bearer token-1' },
    });
  });

  it('explains CORS failures and rejects non-images, unsafe schemes and credential URLs', async () => {
    const parts = [{ kind: 'image' as const, source: 'https://example.com/image.png' }];
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
    expect(
      imageResult(await resolveClipboardImages(parts, 100, new AbortController().signal)),
    ).toMatchObject({ kind: 'unreadable', reason: expect.stringContaining('跨站') });
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('html', { headers: { 'content-type': 'text/html' } })),
    );
    expect(
      imageResult(await resolveClipboardImages(parts, 100, new AbortController().signal)),
    ).toMatchObject({ kind: 'unreadable' });
    for (const source of [
      'javascript:alert(1)',
      'https://user:password@example.com/a.png',
      '',
    ]) {
      expect(
        imageResult(
          await resolveClipboardImages([{ kind: 'image', source }], 100, new AbortController().signal),
        ),
      ).toMatchObject({ kind: 'unreadable' });
    }
  });

  it('reuses downloaded bytes for repeated references and respects abort', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(PNG_BASE64, { headers: { 'content-type': 'image/png' } }));
    vi.stubGlobal('fetch', fetchMock);
    const part = { kind: 'image' as const, source: 'https://example.com/image.png' };
    expect(
      await resolveClipboardImages([part, part], 100, new AbortController().signal),
    ).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const controller = new AbortController();
    controller.abort();
    await expect(resolveClipboardImages([part], 100, controller.signal)).rejects.toThrow();
  });

  it('gives unnamed clipboard files uploadable names and supports item-only files', () => {
    const file = new File(['image'], '', { type: 'image/png' });
    const data = {
      files: [],
      items: [{ kind: 'file', type: 'image/png', getAsFile: () => file }],
      getData: () => '',
    } as unknown as DataTransfer;
    expect(readClipboardContent(data)).toMatchObject([
      {
        kind: 'image',
        file: expect.objectContaining({ name: expect.stringMatching(/^clipboard-image-.*\.png$/) }),
      },
    ]);
  });

  it('reports HTTP errors and advertised oversized images', async () => {
    const parts = [{ kind: 'image' as const, source: 'https://example.com/image.png' }];
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('denied', { status: 403 })));
    expect(
      imageResult(await resolveClipboardImages(parts, 100, new AbortController().signal)),
    ).toMatchObject({ kind: 'unreadable', reason: expect.stringContaining('登录') });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response('image', {
            headers: { 'content-type': 'image/png', 'content-length': '200' },
          }),
        ),
    );
    expect(
      imageResult(await resolveClipboardImages(parts, 100, new AbortController().signal)),
    ).toMatchObject({ kind: 'unreadable', reason: expect.stringContaining('限制') });
  });
});
