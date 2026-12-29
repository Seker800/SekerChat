import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('does not queue stale sounds, rechecks mute and recovers from a failed asset request', async () => {
  vi.useFakeTimers();
  const start = vi.fn();
  const decodeAudioData = vi.fn(async () => ({}));
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    addEventListener = vi.fn();
    decodeAudioData = decodeAudioData;
    createBufferSource = () => ({ connect: vi.fn(), start });
  });
  const fetchClip = vi.fn(async () => new Response(new Uint8Array([1])));
  fetchClip.mockRejectedValueOnce(new Error('offline'));
  vi.stubGlobal('fetch', fetchClip);
  const { playSound } = await import('./sound');
  await expect(playSound('upload')).resolves.toBeUndefined();
  expect(start).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1100);
  await playSound('upload');
  await playSound('upload');
  expect(start).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1100);
  await playSound('upload', () => false);
  expect(fetchClip).toHaveBeenCalledTimes(2);
  expect(decodeAudioData).toHaveBeenCalledTimes(1);
  const late = playSound('message');
  vi.advanceTimersByTime(2500);
  await late;
  expect(start).toHaveBeenCalledTimes(1);
});
