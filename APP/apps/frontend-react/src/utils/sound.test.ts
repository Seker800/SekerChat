import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it('deduplicates sounds, rechecks mute and drops stale requests', async () => {
  vi.useFakeTimers();
  const start = vi.fn();
  const decodeAudioData = vi.fn(async () => ({}));
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    addEventListener = vi.fn();
    decodeAudioData = decodeAudioData;
    createBufferSource = () => ({ connect: vi.fn(), start });
  });
  const { playSound } = await import('./sound');
  await playSound('upload');
  await playSound('upload');
  expect(start).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(1100);
  await playSound('upload', () => false);
  expect(decodeAudioData).toHaveBeenCalledTimes(1);
  const late = playSound('message');
  vi.advanceTimersByTime(2500);
  await late;
  expect(start).toHaveBeenCalledTimes(1);
});

it('falls back once on slow or broken decoding and checks mute before the fallback', async () => {
  vi.useFakeTimers();
  const tone = vi.fn();
  const start = vi.fn();
  let finish!: (buffer: AudioBuffer) => void;
  const slow = new Promise<AudioBuffer>((resolve) => { finish = resolve; });
  const decode = vi.fn().mockReturnValueOnce(slow).mockRejectedValue(new Error('codec'));
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    currentTime = 0;
    addEventListener = vi.fn();
    decodeAudioData = decode;
    createBufferSource = () => ({ connect: vi.fn(), start });
    createOscillator = () => ({ frequency: {}, connect: vi.fn(), start: tone, stop: vi.fn() });
    createGain = () => ({
      connect: vi.fn(),
      gain: { setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() },
    });
  });
  const { playSound } = await import('./sound');
  const first = playSound('message');
  await vi.advanceTimersByTimeAsync(350);
  await first;
  expect(tone).toHaveBeenCalledTimes(1);
  finish({} as AudioBuffer);
  await vi.advanceTimersByTimeAsync(1000);
  expect(start).not.toHaveBeenCalled();
  await playSound('message');
  expect(start).toHaveBeenCalledTimes(1);
  await playSound('direct');
  expect(tone).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1100);
  decode.mockResolvedValueOnce({});
  await playSound('direct');
  expect(start).toHaveBeenCalledTimes(2);
  let enabled = true;
  const muted = playSound('mention', () => enabled);
  enabled = false;
  await muted;
  expect(tone).toHaveBeenCalledTimes(2);
});

it('recovers on a captured click immediately after focus without replaying expired audio', async () => {
  vi.useFakeTimers();
  const start = vi.fn();
  let unlocked = false;
  vi.stubGlobal('AudioContext', class {
    state = 'suspended';
    addEventListener = vi.fn();
    resume() {
      if (!unlocked) return new Promise<void>(() => {});
      this.state = 'running';
      return Promise.resolve();
    }
    decodeAudioData = async () => ({});
    createBufferSource = () => ({ connect: vi.fn(), start });
  });
  const { playSound, isSoundBlocked } = await import('./sound');
  const first = playSound('direct');
  await vi.advanceTimersByTimeAsync(2100);
  await first;
  expect(isSoundBlocked()).toBe(true);
  window.dispatchEvent(new Event('focus'));
  unlocked = true;
  document.body.addEventListener('click', (e) => e.stopPropagation(), { once: true });
  document.body.click();
  await vi.advanceTimersByTimeAsync(1);
  expect(isSoundBlocked()).toBe(false);
  expect(start).not.toHaveBeenCalled();
  await playSound('direct');
  expect(start).toHaveBeenCalledTimes(1);
});
