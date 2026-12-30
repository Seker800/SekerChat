import message from '../assets/bubble/01-Message.mp3?inline';
import direct from '../assets/bubble/02-Direct.mp3?inline';
import mention from '../assets/bubble/03-Mention.mp3?inline';
import upload from '../assets/bubble/04-Upload.mp3?inline';
import error from '../assets/bubble/05-Error.mp3?inline';
import checkIn from '../assets/bubble/06-CheckIn.mp3?inline';

const clips = { message, direct, mention, upload, error, checkIn };
type Cue = keyof typeof clips;
const decoded = new Map<Cue, Promise<AudioBuffer>>();
const lastPlayed = new Map<Cue, number>();

let audioContext: AudioContext | null = null;

const AudioCtor: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
let blocked = false;
const listeners = new Set<() => void>();

export const isSoundBlocked = () => blocked;

export function subscribeSoundBlocked(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function setBlocked(value: boolean) {
  if (blocked === value) return;
  blocked = value;
  listeners.forEach((listener) => listener());
}

export function isSoundDebugEnabled(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }

  try {
    return window.localStorage.getItem('debug:sound') === '1';
  } catch {
    return false;
  }
}

export function logSoundDebug(message: string, details?: Record<string, unknown>): void {
  if (!isSoundDebugEnabled()) {
    return;
  }

  if (details) {
    console.debug(`[sound] ${message}`, details);
    return;
  }

  console.debug(`[sound] ${message}`);
}

function canUseWebAudio(): boolean {
  return typeof window !== 'undefined' && typeof AudioCtor === 'function';
}

function observeAudioContext(context: AudioContext): void {
  context.addEventListener('statechange', () => {
    if (context === audioContext && context.state === 'running') setBlocked(false);
    logSoundDebug('audio context state changed', { state: context.state });
  });
}

function createAudioContext(): AudioContext {
  const context = new AudioCtor();
  observeAudioContext(context);
  return context;
}

function getAudioContext(): AudioContext {
  if (!audioContext || audioContext.state === 'closed') {
    audioContext = createAudioContext();
  }
  return audioContext;
}

let preloaded = false;

async function warmupAudio(): Promise<void> {
  try {
    const context = getAudioContext();
    if (context.state !== 'running') await context.resume();
    if (context.state !== 'running' || context !== audioContext) return;
    setBlocked(false);
    if (preloaded) return;
    preloaded = true;
    for (const cue of Object.keys(clips) as Cue[]) {
      void loadClip(context, cue).catch(() => undefined);
    }
  } catch (error) {
    logSoundDebug('warmup failed', { error });
  }
}

function registerWarmupListeners(): void {
  if (!canUseWebAudio()) return;
  // Focus can precede a trusted click without granting autoplay permission.
  // Always retry inside the gesture, even when a previous resume is pending.
  for (const event of ['click', 'keydown', 'touchend']) {
    document.addEventListener(event, warmupAudio, true);
  }
  const recover = () => {
    if (audioContext && document.visibilityState === 'visible') void warmupAudio();
  };
  document.addEventListener('visibilitychange', recover);
  window.addEventListener('focus', recover);
}

registerWarmupListeners();

// The page CSP disallows fetching data URLs. Decode the bundled bytes locally.
async function decodeClip(context: AudioContext, cue: Cue) {
  const encoded = clips[cue].split(',')[1];
  const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
  return context.decodeAudioData(bytes.buffer);
}

function loadClip(context: AudioContext, cue: Cue) {
  const cached = decoded.get(cue);
  if (cached) return cached;
  const pending = decodeClip(context, cue).catch((cause) => {
    decoded.delete(cue);
    throw cause;
  });
  decoded.set(cue, pending);
  return pending;
}

async function within<T>(pending: Promise<T>, milliseconds: number): Promise<T | undefined> {
  let timer: number | undefined;
  const timeout = new Promise<undefined>((resolve) => {
    timer = window.setTimeout(() => resolve(undefined), milliseconds);
  });
  try {
    return await Promise.race([pending, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function playFallback(context: AudioContext, cue: Cue) {
  const tone = context.createOscillator();
  const gain = context.createGain();
  const start = context.currentTime;
  tone.frequency.value = cue === 'mention' ? 1000 : cue === 'error' ? 440 : 800;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.2, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.001, start + 0.2);
  tone.connect(gain);
  gain.connect(context.destination);
  tone.start(start);
  tone.stop(start + 0.2);
}

export async function playSound(cue: Cue, allowed: () => boolean = () => true) {
  const now = Date.now();
  const last = lastPlayed.get(cue);
  if (last !== undefined && now - last < 1000) return;
  lastPlayed.set(cue, now);
  try {
    const context = getAudioContext();
    if (context.state !== 'running') {
      // Browsers may leave resume pending indefinitely until a user gesture.
      await within(context.resume(), 1500).catch((error) => logSoundDebug('resume failed', { error }));
    }
    if (context !== audioContext || !allowed()) return;
    if (context.state !== 'running') {
      setBlocked(true);
      return;
    }
    setBlocked(false);
    const buffer = await within(loadClip(context, cue), 300).catch((error) => {
      logSoundDebug('clip unavailable', { cue, error });
    });
    if (Date.now() - now > 2000 || lastPlayed.get(cue) !== now || !allowed()) return;
    if (context !== audioContext || context.state !== 'running') return;
    if (!buffer) {
      playFallback(context, cue);
      return;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    logSoundDebug('playing clip', { cue });
  } catch (error) {
    logSoundDebug('playback failed', { cue, error });
  }
}
