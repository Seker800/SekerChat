import message from '../assets/bubble/01-Message.mp3';
import direct from '../assets/bubble/02-Direct.mp3';
import mention from '../assets/bubble/03-Mention.mp3';
import upload from '../assets/bubble/04-Upload.mp3';
import error from '../assets/bubble/05-Error.mp3';
import checkIn from '../assets/bubble/06-CheckIn.mp3';

const clips = { message, direct, mention, upload, error, checkIn };
type Cue = keyof typeof clips;
const decoded = new Map<Cue, Promise<AudioBuffer>>();
const lastPlayed = new Map<Cue, number>();

let audioContext: AudioContext | null = null;

const AudioCtor: typeof AudioContext = (window as any).AudioContext || (window as any).webkitAudioContext;
let isWarmupRegistered = false;
let lastWarmupAt = 0;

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
    logSoundDebug('audio context state changed', { state: context.state });
  });
}

function createAudioContext(): AudioContext {
  const context = new AudioCtor();
  observeAudioContext(context);
  return context;
}

function resetAudioContext(): void {
  if (!audioContext) {
    return;
  }

  audioContext.close().catch(() => {});
  audioContext = null;
}

async function warmupAudio(): Promise<void> {
  if (!canUseWebAudio()) {
    logSoundDebug('warmup skipped: Web Audio unavailable');
    return;
  }

  const now = Date.now();
  if (now - lastWarmupAt < 250) {
    return;
  }
  lastWarmupAt = now;

  try {
    if (!audioContext || audioContext.state === 'closed') {
      resetAudioContext();
      audioContext = createAudioContext();
      logSoundDebug('audio context created during warmup', { state: audioContext.state });
    }

    if (audioContext.state !== 'running') {
      await audioContext.resume();
      logSoundDebug('audio context resumed during warmup', { state: audioContext.state });
    }
    if (audioContext.state === 'running' && !preloaded) {
      preloaded = true;
      for (const cue of Object.keys(clips) as Cue[]) {
        void loadClip(audioContext, cue).catch(() => undefined);
      }
    }
  } catch (error) {
    logSoundDebug('warmup failed', {
      error: error instanceof Error ? error.message : 'Unknown warmup error',
    });
  }
}

function registerWarmupListeners(): void {
  if (isWarmupRegistered || typeof document === 'undefined' || !canUseWebAudio()) {
    return;
  }

  isWarmupRegistered = true;
  document.addEventListener('click', () => { void warmupAudio(); });
  document.addEventListener('touchstart', () => { void warmupAudio(); });
  document.addEventListener('keydown', () => { void warmupAudio(); });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      void warmupAudio();
    }
  });
  window.addEventListener('focus', () => { void warmupAudio(); });
}

async function getAudioContext(): Promise<AudioContext> {
  if (!canUseWebAudio()) {
    logSoundDebug('getAudioContext failed: Web Audio unavailable');
    throw new Error('Web Audio API is not supported in this browser.');
  }

  if (!audioContext) {
    registerWarmupListeners();
    audioContext = createAudioContext();
    logSoundDebug('audio context lazily created', { state: audioContext.state });
  }

  if (audioContext.state === 'closed') {
    logSoundDebug('audio context closed, recreating');
    resetAudioContext();
    audioContext = createAudioContext();
  }

  if (audioContext.state === 'suspended' || audioContext.state === 'interrupted') {
    logSoundDebug('audio context not running, attempting resume', { state: audioContext.state });
    try {
      await audioContext.resume();
    } catch (error) {
      logSoundDebug('audio context resume failed', {
        state: audioContext.state,
        error: error instanceof Error ? error.message : 'Unknown resume error',
      });
    }
  }

  if (audioContext.state !== 'running') {
    logSoundDebug('audio context still not running after resume, recreating', { state: audioContext.state });
    resetAudioContext();
    audioContext = createAudioContext();
    if (audioContext.state !== 'running') {
      await audioContext.resume();
    }
  }

  logSoundDebug('audio context ready', { state: audioContext.state });
  return audioContext;
}

let preloaded = false;
registerWarmupListeners();

function loadClip(context: AudioContext, cue: Cue) {
  const cached = decoded.get(cue);
  if (cached) return cached;
  const pending = fetch(clips[cue])
    .then((response) => {
      if (!response.ok) throw new Error('Sound unavailable');
      return response.arrayBuffer();
    })
    .then((bytes) => context.decodeAudioData(bytes))
    .catch((cause) => {
      decoded.delete(cue);
      throw cause;
    });
  decoded.set(cue, pending);
  return pending;
}

export async function playSound(cue: Cue, allowed: () => boolean = () => true) {
  const now = Date.now();
  const last = lastPlayed.get(cue);
  if (last !== undefined && now - last < 1000) return;
  lastPlayed.set(cue, now);
  try {
    const context = await getAudioContext();
    const buffer = await loadClip(context, cue);
    // Resume may wait for a user gesture. Never replay old or newly muted sounds.
    if (Date.now() - now > 2000 || lastPlayed.get(cue) !== now || !allowed()) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
    logSoundDebug('playing clip', { cue });
  } catch {
    logSoundDebug('clip unavailable', { cue });
  }
}
