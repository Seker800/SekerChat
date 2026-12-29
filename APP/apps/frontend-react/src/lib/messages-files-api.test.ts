import { expect, it, vi } from 'vitest';
import { listMessages } from './messages-files-api';

it('propagates a cancelled history request through the shared transport', async () => {
  const controller = new AbortController();
  const transport = vi.fn((_url: string, { signal }: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
  );
  vi.stubGlobal('fetch', transport);
  try {
    const read = listMessages('token', 'group', { cursor: '42', signal: controller.signal });
    controller.abort();
    await expect(read).rejects.toMatchObject({ name: 'AbortError' });
    expect(transport).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]?.[1].signal?.aborted).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});
