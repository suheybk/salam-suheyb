/**
 * Narration (public/audio/<id>.mp3, Turkish only) + synthesized water sounds.
 * Missing files are silent: only ids listed in /audio/manifest.json (generated at build time
 * from the files that exist) are requested at all. Subtitles are handled elsewhere and always show.
 */
const STORAGE_KEY = 'damlaya.muted';

let ctx: AudioContext | null = null;
let muted = false;
let available: Set<string> | null = null;
const cache = new Map<string, HTMLAudioElement>();
let queue: string[] = [];
let playing: HTMLAudioElement | null = null;

try {
  muted = localStorage.getItem(STORAGE_KEY) === '1';
} catch {
  /* ignore */
}

export function isMuted(): boolean {
  return muted;
}

export function setMuted(m: boolean): void {
  muted = m;
  try {
    localStorage.setItem(STORAGE_KEY, m ? '1' : '0');
  } catch {
    /* ignore */
  }
  if (m) {
    queue = [];
    if (playing) {
      playing.pause();
      playing = null;
    }
  }
}

/** Must be called from a user gesture (the Start tap). */
export function unlockAudio(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!ctx && AC) ctx = new AC();
    void ctx?.resume();
  } catch {
    ctx = null;
  }
  if (!available) {
    available = new Set();
    fetch('/audio/manifest.json', { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : []))
      .then((ids: unknown) => {
        if (Array.isArray(ids)) available = new Set(ids.filter((x) => typeof x === 'string'));
      })
      .catch(() => {
        /* no manifest: everything stays silent */
      });
  }
}

function element(id: string): HTMLAudioElement | null {
  if (!available?.has(id)) return null;
  let el = cache.get(id);
  if (!el) {
    el = new Audio();
    el.preload = 'auto';
    el.src = `/audio/${encodeURIComponent(id)}.mp3`;
    cache.set(id, el);
  }
  return el;
}

/** Era-by-era lazy preloading. */
export function preload(ids: string[]): void {
  if (muted) return;
  ids.forEach((id) => element(id));
}

/** One voice at a time; if more than two names wait, the oldest is skipped. */
export function narrate(id: string): void {
  if (muted || !available?.has(id)) return;
  queue.push(id);
  while (queue.length > 2) queue.shift();
  if (!playing) next();
}

function next(): void {
  const id = queue.shift();
  if (!id || muted) {
    playing = null;
    return;
  }
  const el = element(id);
  if (!el) return next();
  playing = el;
  const done = () => {
    el.onended = el.onerror = null;
    if (playing === el) next();
  };
  el.onended = done;
  el.onerror = () => {
    available?.delete(id);
    done();
  };
  try {
    el.currentTime = 0;
  } catch {
    /* not loaded yet */
  }
  el.play().catch(done);
}

export function stopNarration(): void {
  queue = [];
  if (playing) playing.pause();
  playing = null;
}

/** Short synthesized "plop"; no file needed. */
export function plop(pitch = 1, gain = 0.18): void {
  if (muted || !ctx || ctx.state !== 'running') return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(900 * pitch, now);
  osc.frequency.exponentialRampToValueAtTime(260 * pitch, now + 0.12);
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(gain, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);
  osc.connect(g).connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.2);
}

export function buzz(ms = 12): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}
