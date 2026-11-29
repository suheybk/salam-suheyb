/**
 * Era backgrounds, drawn procedurally (no image downloads) and cached per era.
 * Skies cross-fade between eras; big-drop scenes overlay the sky for 2 seconds.
 */
import { ERAS, ERA_FADE, type Era, type EraId } from './config';
import { prng } from './data';

type Ctx = CanvasRenderingContext2D;
const SIL = '#0a0f1e';

const cache = new Map<string, HTMLCanvasElement>();
let cacheKey = '';

function layer(era: Era, w: number, h: number, ground: number): HTMLCanvasElement {
  const key = `${era.id}`;
  let c = cache.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, ground);
  grad.addColorStop(0, era.sky[0]);
  grad.addColorStop(0.6, era.sky[1]);
  grad.addColorStop(1, era.sky[2]);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  painters[era.id](g, w, ground);
  cache.set(key, c);
  return c;
}

function stars(g: Ctx, w: number, ground: number, n: number, seed: number, alpha = 0.7): void {
  const r = prng(seed);
  g.fillStyle = `rgba(241,232,212,${alpha})`;
  for (let i = 0; i < n; i++) {
    const s = r() * 1.6 + 0.4;
    g.fillRect(r() * w, r() * ground * 0.6, s, s);
  }
}

function hills(g: Ctx, w: number, ground: number, color: string, amp: number, seed: number): void {
  const r = prng(seed);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, ground);
  const steps = 8;
  for (let i = 0; i <= steps; i++) g.lineTo((i / steps) * w, ground - amp * (0.4 + r() * 0.6));
  g.lineTo(w, ground);
  g.closePath();
  g.fill();
}

function minaret(g: Ctx, x: number, ground: number, hgt: number, wd: number): void {
  g.fillRect(x - wd / 2, ground - hgt, wd, hgt);
  g.fillRect(x - wd, ground - hgt * 0.72, wd * 2, wd * 0.6); // balcony
  g.beginPath();
  g.moveTo(x - wd / 2, ground - hgt);
  g.lineTo(x, ground - hgt - wd * 3);
  g.lineTo(x + wd / 2, ground - hgt);
  g.fill();
}

function blocks(g: Ctx, w: number, ground: number, seed: number, maxH: number, lit: number): void {
  const r = prng(seed);
  let x = 0;
  while (x < w) {
    const bw = 18 + r() * 40;
    const bh = maxH * (0.3 + r() * 0.7);
    g.fillStyle = SIL;
    g.fillRect(x, ground - bh, bw - 2, bh);
    if (lit > 0) {
      g.fillStyle = 'rgba(236,196,110,0.85)';
      for (let yy = ground - bh + 6; yy < ground - 6; yy += 9)
        for (let xx = x + 4; xx < x + bw - 8; xx += 7) if (r() < lit) g.fillRect(xx, yy, 3, 4);
    }
    x += bw;
  }
}

function atakule(g: Ctx, x: number, ground: number, hgt: number): void {
  g.fillStyle = SIL;
  g.fillRect(x - 4, ground - hgt, 8, hgt);
  g.beginPath();
  g.ellipse(x, ground - hgt, 22, 12, 0, 0, Math.PI * 2);
  g.fill();
  g.fillRect(x - 1.5, ground - hgt - 34, 3, 24);
}

const painters: Record<EraId, (g: Ctx, w: number, ground: number) => void> = {
  kokler(g, w, ground) {
    stars(g, w, ground, 40, 11, 0.5);
    hills(g, w, ground, '#2b2433', ground * 0.22, 3);
    hills(g, w, ground, '#1a1624', ground * 0.12, 5);
    g.fillStyle = SIL;
    minaret(g, w * 0.18, ground, ground * 0.28, 7);
    minaret(g, w * 0.82, ground, ground * 0.3, 7);
    // clock tower
    g.fillRect(w * 0.66 - 9, ground - ground * 0.42, 18, ground * 0.42);
    g.beginPath();
    g.arc(w * 0.66, ground - ground * 0.36, 7, 0, Math.PI * 2);
    g.fillStyle = 'rgba(176,131,50,0.9)';
    g.fill();
    // the cube with its gold band
    const k = Math.min(w * 0.14, 70);
    g.fillStyle = '#05070d';
    g.fillRect(w * 0.42 - k / 2, ground - k, k, k);
    g.fillStyle = '#b08332';
    g.fillRect(w * 0.42 - k / 2, ground - k * 0.72, k, k * 0.08);
  },
  atolye(g, w, ground) {
    hills(g, w, ground, '#40597a', ground * 0.18, 7);
    blocks(g, w, ground, 21, ground * 0.14, 0);
    // colonnade on a hill
    const cx = w * 0.28;
    g.fillStyle = SIL;
    g.fillRect(cx - 50, ground - ground * 0.2, 100, ground * 0.2);
    g.fillStyle = '#3a5272';
    for (let i = 0; i < 9; i++) g.fillRect(cx - 44 + i * 11, ground - ground * 0.18, 4, ground * 0.12);
    atakule(g, w * 0.78, ground, ground * 0.42);
  },
  urunler(g, w, ground) {
    // workshop interior: arched window, shelves, desk, lamp glow
    const glow = g.createRadialGradient(w * 0.7, ground * 0.8, 10, w * 0.7, ground * 0.8, Math.max(w, ground) * 0.6);
    glow.addColorStop(0, 'rgba(236,180,90,0.45)');
    glow.addColorStop(1, 'rgba(236,180,90,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, w, ground);
    g.strokeStyle = 'rgba(10,15,30,0.85)';
    g.lineWidth = 10;
    const aw = Math.min(w * 0.5, 260);
    const ax = w * 0.5 - aw / 2;
    const top = ground * 0.18;
    g.beginPath();
    g.moveTo(ax, ground * 0.75);
    g.lineTo(ax, top + aw / 2);
    g.quadraticCurveTo(ax, top, w * 0.5, top - aw * 0.08);
    g.quadraticCurveTo(ax + aw, top, ax + aw, top + aw / 2);
    g.lineTo(ax + aw, ground * 0.75);
    g.stroke();
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(w * 0.5, top);
    g.lineTo(w * 0.5, ground * 0.75);
    g.stroke();
    g.fillStyle = SIL;
    const r = prng(9);
    for (let s = 0; s < 3; s++) {
      const y = ground * (0.38 + s * 0.14);
      g.fillRect(0, y, w * 0.18, 4);
      let x = 4;
      while (x < w * 0.17) {
        const bw = 4 + r() * 6;
        const bh = 14 + r() * 16;
        g.fillRect(x, y - bh, bw, bh);
        x += bw + 2;
      }
    }
    g.fillRect(0, ground - ground * 0.1, w, ground * 0.1);
    g.fillRect(w * 0.68, ground - ground * 0.2, 4, ground * 0.1);
    g.beginPath();
    g.moveTo(w * 0.66, ground - ground * 0.2);
    g.lineTo(w * 0.73, ground - ground * 0.24);
    g.lineTo(w * 0.75, ground - ground * 0.19);
    g.fill();
  },
  saganak(g, w, ground) {
    stars(g, w, ground, 25, 31, 0.35);
    hills(g, w, ground, '#0c1328', ground * 0.2, 17);
    blocks(g, w, ground, 41, ground * 0.26, 0.28);
    atakule(g, w * 0.7, ground - ground * 0.04, ground * 0.46);
  },
  bulusmalar(g, w, ground) {
    // stage + audience
    g.fillStyle = 'rgba(176,131,50,0.07)';
    g.fillRect(w * 0.1, ground * 0.3, w * 0.8, ground * 0.5);
    g.strokeStyle = 'rgba(176,131,50,0.35)';
    g.lineWidth = 2;
    g.strokeRect(w * 0.1, ground * 0.3, w * 0.8, ground * 0.5);
    g.fillStyle = SIL;
    g.fillRect(0, ground - ground * 0.16, w, ground * 0.16);
    const r = prng(77);
    for (let x = 6; x < w; x += 14 + r() * 6) {
      g.beginPath();
      g.arc(x, ground - ground * 0.16, 7 + r() * 2, 0, Math.PI * 2);
      g.fill();
    }
  },
  son(g, w, ground) {
    stars(g, w, ground, 90, 63, 0.75);
    g.fillStyle = '#f1e8d4';
    g.beginPath();
    g.arc(w * 0.78, ground * 0.18, 18, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#0b1730';
    g.beginPath();
    g.arc(w * 0.78 + 8, ground * 0.18 - 4, 16, 0, Math.PI * 2);
    g.fill();
    hills(g, w, ground, '#111d36', ground * 0.05, 2);
  },
};

export function resetSky(w: number, h: number): void {
  const key = `${Math.round(w)}x${Math.round(h)}`;
  if (key !== cacheKey) {
    cache.clear();
    cacheKey = key;
  }
}

export function eraAt(t: number): number {
  for (let i = ERAS.length - 1; i >= 0; i--) if (t >= ERAS[i].start) return i;
  return 0;
}

function spotlights(g: Ctx, w: number, ground: number, time: number, color: string, alpha: number): void {
  g.save();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const ang = Math.sin(time * 0.8 + i * 2) * 0.35;
    const x0 = w * (0.2 + i * 0.3);
    g.fillStyle = color;
    g.globalAlpha = alpha * 0.18;
    g.beginPath();
    g.moveTo(x0, 0);
    g.lineTo(x0 + Math.tan(ang - 0.18) * ground, ground);
    g.lineTo(x0 + Math.tan(ang + 0.18) * ground, ground);
    g.closePath();
    g.fill();
  }
  g.restore();
}

function sceneOverlay(g: Ctx, w: number, ground: number, scene: string, a: number, time: number): void {
  g.save();
  g.globalAlpha = a * 0.55;
  g.fillStyle = '#3a2410';
  g.fillRect(0, 0, w, ground);
  g.globalAlpha = a;
  spotlights(g, w, ground, time, '#f3c56b', 1.6);
  g.fillStyle = '#120a04';
  const r = prng(scene.length * 97);
  if (scene === 'skyline') {
    let x = 0;
    while (x < w) {
      const bw = 16 + r() * 26;
      const bh = ground * (0.15 + r() * 0.45);
      g.beginPath();
      g.moveTo(x, ground);
      g.lineTo(x, ground - bh);
      g.quadraticCurveTo(x + bw / 2, ground - bh - bw * (r() < 0.4 ? 1.2 : 0.1), x + bw - 3, ground - bh);
      g.lineTo(x + bw - 3, ground);
      g.fill();
      x += bw;
    }
  } else if (scene === 'fair') {
    for (let x = 0; x < w; x += 70) {
      g.beginPath();
      g.moveTo(x, ground - 50);
      g.lineTo(x + 35, ground - 85);
      g.lineTo(x + 70, ground - 50);
      g.fill();
      g.fillRect(x + 6, ground - 50, 58, 50);
    }
  } else if (scene === 'table') {
    g.fillRect(w * 0.1, ground - 60, w * 0.8, 10);
    g.fillStyle = 'rgba(150,200,255,0.7)';
    for (let x = w * 0.14; x < w * 0.86; x += 46) g.fillRect(x, ground - 80, 30, 20);
  } else if (scene === 'forum') {
    g.lineWidth = 14;
    g.strokeStyle = '#120a04';
    g.beginPath();
    g.arc(w / 2, ground * 0.75, Math.min(w, ground) * 0.32, Math.PI, 0);
    g.stroke();
  }
  // crowd for every scene
  g.fillStyle = '#0a0602';
  for (let x = 4; x < w; x += 12 + r() * 6) {
    g.beginPath();
    g.arc(x, ground - 4, 8 + r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
}

export interface SkyState {
  scene: string | null;
  sceneAlpha: number;
}

export function drawSky(g: Ctx, w: number, h: number, ground: number, t: number, time: number, reduced: boolean, sky: SkyState): void {
  const i = eraAt(t);
  const era = ERAS[i];
  const into = t - era.start;
  const fade = reduced ? 0.6 : ERA_FADE;
  if (i > 0 && into < fade) {
    g.drawImage(layer(ERAS[i - 1], w, h, ground), 0, 0, w, h);
    g.globalAlpha = Math.max(0, Math.min(1, into / fade));
    g.drawImage(layer(era, w, h, ground), 0, 0, w, h);
    g.globalAlpha = 1;
  } else {
    g.drawImage(layer(era, w, h, ground), 0, 0, w, h);
  }
  // live touches
  if (era.id === 'saganak') {
    const on = Math.floor(time * 1.2) % 2 === 0;
    if (on) {
      g.fillStyle = '#ff3b30';
      g.beginPath();
      g.arc(w * 0.7, ground - ground * 0.04 - ground * 0.46 - 34, 2.5, 0, Math.PI * 2);
      g.fill();
    }
  }
  if (era.id === 'bulusmalar' && !reduced) spotlights(g, w, ground, time, '#f1e8d4', 1);
  if (sky.scene && sky.sceneAlpha > 0) sceneOverlay(g, w, ground, sky.scene, sky.sceneAlpha, time);
}

/** Calm sky for non-game screens. */
export function drawIdleSky(g: Ctx, w: number, h: number, ground: number): void {
  g.drawImage(layer(ERAS[ERAS.length - 1], w, h, ground), 0, 0, w, h);
}
