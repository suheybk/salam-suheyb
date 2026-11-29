/**
 * All sound. Effects are synthesised with the Web Audio API (no files, nothing from the network).
 * Narration files (public/audio/<id>.mp3) are optional: only ids listed in /audio/manifest.json
 * (generated at build time from files that exist) are requested; today there are none.
 * The Quran 2:3 recitation is one self-hosted file, loaded only when the counter turn begins.
 * Everything obeys the sound toggle and starts only after the Start tap (unlockAudio).
 */
const STORAGE_KEY = 'damlaya.muted';
const RECITATION_URL = '/audio/quran-2-3-shuraim.mp3';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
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
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 1, ctx.currentTime, 0.05);
  if (m) {
    queue = [];
    if (playing) {
      playing.pause();
      playing = null;
    }
    recitation?.pause();
  }
}

/** Must be called from a user gesture (the Start tap). */
export function unlockAudio(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!ctx && AC) {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 1;
      master.connect(ctx.destination);
    }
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
        /* no manifest: narration stays silent */
      });
  }
}

function ready(): AudioContext | null {
  return ctx && master && ctx.state === 'running' && !muted ? ctx : null;
}

// ---------- optional narration ----------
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

// ---------- synthesised effects ----------
let noiseBuf: AudioBuffer | null = null;
function noise(c: AudioContext): AudioBuffer {
  if (noiseBuf) return noiseBuf;
  const len = c.sampleRate * 2;
  noiseBuf = c.createBuffer(1, len, c.sampleRate);
  const d = noiseBuf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    // slightly pinkish noise: softer than white
    last = 0.97 * last + 0.03 * (Math.random() * 2 - 1);
    d[i] = (Math.random() * 2 - 1) * 0.6 + last * 4;
  }
  return noiseBuf;
}

function env(c: AudioContext, peak: number, attack: number, decay: number, at = c.currentTime): GainNode {
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(peak, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  g.connect(master!);
  return g;
}

function tone(c: AudioContext, type: OscillatorType, f0: number, f1: number, glide: number, out: AudioNode, at: number, dur: number): void {
  const o = c.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, at + glide);
  o.connect(out);
  o.start(at);
  o.stop(at + dur);
}

/** Water plink on catch, pitch slightly varied. */
export function plink(): void {
  const c = ready();
  if (!c) return;
  const at = c.currentTime;
  const p = 0.85 + Math.random() * 0.3;
  tone(c, 'sine', 1400 * p, 520 * p, 0.09, env(c, 0.09, 0.005, 0.2, at), at, 0.25);
  tone(c, 'sine', 2600 * p, 1500 * p, 0.05, env(c, 0.025, 0.003, 0.08, at), at, 0.1);
}

/** Duller stone sound for grey catches. */
export function stone(): void {
  const c = ready();
  if (!c) return;
  const at = c.currentTime;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 380;
  bp.Q.value = 1.2;
  src.connect(bp).connect(env(c, 0.12, 0.004, 0.12, at));
  src.start(at, Math.random());
  src.stop(at + 0.18);
  tone(c, 'sine', 160, 90, 0.12, env(c, 0.1, 0.004, 0.16, at), at, 0.2);
}

/** Warm chime for gold gathering drops. */
export function chime(): void {
  const c = ready();
  if (!c) return;
  const at = c.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(c, 'sine', f, f, 0, env(c, 0.045, 0.01, 2.2, at + i * 0.045), at + i * 0.045, 2.4));
}

/** Single deep drop for the last drop. */
export function deepDrop(): void {
  const c = ready();
  if (!c) return;
  const at = c.currentTime;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 900;
  lp.connect(env(c, 0.2, 0.01, 2.6, at));
  tone(c, 'sine', 420, 70, 0.5, lp, at, 3);
  tone(c, 'sine', 55, 55, 0, env(c, 0.08, 0.05, 2.2, at), at, 2.4);
}

/** Gentle rising tone for 123 → 2:3. */
export function riseTone(seconds = 2.4): void {
  const c = ready();
  if (!c) return;
  const at = c.currentTime;
  for (const [f0, f1, peak] of [
    [220, 440, 0.05],
    [330, 660, 0.03],
  ] as const) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + seconds * 0.5);
    g.gain.exponentialRampToValueAtTime(0.0001, at + seconds + 0.8);
    g.connect(master!);
    tone(c, 'sine', f0, f1, seconds, g, at, seconds + 0.9);
  }
}

// ---------- rain bed ----------
let bed: { src: AudioBufferSourceNode; gain: GainNode } | null = null;

export function startRainBed(): void {
  const c = ctx;
  if (!c || !master || bed) return;
  const src = c.createBufferSource();
  src.buffer = noise(c);
  src.loop = true;
  const hp = c.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 500;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 2600;
  const gain = c.createGain();
  gain.gain.value = 0.0001;
  src.connect(hp).connect(lp).connect(gain).connect(master);
  src.start();
  bed = { src, gain };
  rainHeld = false;
}

/** 0..1: thin drizzle in the early years, thick in the 2026 downpour. */
let rainLevel = 0;
let rainHeld = false;
export function setRainIntensity(level: number): void {
  rainLevel = Math.max(0, Math.min(1, level));
  if (!ctx || !bed || rainHeld) return;
  bed.gain.gain.setTargetAtTime(0.0001 + rainLevel * 0.07, ctx.currentTime, 1.2);
}

/** press-and-hold pause: the rain sound holds its breath too */
export function holdRain(on: boolean): void {
  rainHeld = on;
  if (!ctx || !bed) return;
  bed.gain.gain.setTargetAtTime(on ? 0.0001 : 0.0001 + rainLevel * 0.07, ctx.currentTime, on ? 0.08 : 0.25);
}

export function stopRainBed(fade = 0.6): void {
  if (!ctx || !bed) return;
  const b = bed;
  bed = null;
  b.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, fade / 3);
  try {
    b.src.stop(ctx.currentTime + fade + 0.2);
  } catch {
    /* already stopped */
  }
}

// ---------- recitation (Quran 2:3, Saud Al-Shuraim) ----------
let recitation: HTMLAudioElement | null = null;
let recitationOk = true;

/** Called when the counter turn begins, never on the first screen. */
export function preloadRecitation(): void {
  if (recitation) return;
  recitation = new Audio();
  recitation.preload = 'auto';
  recitation.addEventListener('error', () => (recitationOk = false));
  recitation.src = RECITATION_URL;
}

export function recitationAvailable(): boolean {
  return recitationOk;
}

export function onRecitationEnd(fn: () => void): void {
  preloadRecitation();
  recitation!.onended = fn;
}

/** Plays once from the start. `force` plays even when muted (explicit "listen" tap). */
export function playRecitation(force = false): Promise<boolean> {
  preloadRecitation();
  stopRainBed(0.3);
  if (muted && !force) return Promise.resolve(false);
  const el = recitation!;
  try {
    el.currentTime = 0;
  } catch {
    /* not loaded yet */
  }
  return el.play().then(
    () => true,
    () => false,
  );
}

export function stopRecitation(): void {
  recitation?.pause();
}

export function buzz(ms = 12): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* ignore */
  }
}

/** dev/testing only: current audio state */
export function audioDebug(): { ctx: string; master: number; bed: boolean; bedGain: number; recitation: { src: string; paused: boolean; time: number; duration: number } | null } {
  return {
    ctx: ctx?.state ?? 'none',
    master: master?.gain.value ?? -1,
    bed: !!bed,
    bedGain: bed?.gain.gain.value ?? 0,
    recitation: recitation ? { src: recitation.currentSrc, paused: recitation.paused, time: recitation.currentTime, duration: recitation.duration } : null,
  };
}
