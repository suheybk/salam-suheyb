/**
 * Era backgrounds, drawn procedurally (no image downloads).
 * Each era has three cached layers — far (sky, stars), mid (silhouettes), near (foreground at the
 * lake edge) — that drift at different speeds and shift slightly with the pointer (parallax).
 * Skies cross-fade between eras; big-drop scenes overlay the sky for 2 seconds.
 */
import { ERAS, type EraId } from './config';
import { prng } from './data';

type Ctx = CanvasRenderingContext2D;
type Painter = (g: Ctx, w: number, ground: number) => void;
const SIL = '#0a0f1e';
const NEAR = '#05080f';
/** extra width on each side so shifted layers never show an edge */
export const MARGIN = 48;

type LayerName = 'far' | 'mid' | 'near';
const cache = new Map<string, HTMLCanvasElement>();
let cacheKey = '';

function layer(eraIndex: number, name: LayerName, w: number, h: number, ground: number): HTMLCanvasElement {
  const era = ERAS[eraIndex];
  const key = `${era.id}:${name}`;
  let c = cache.get(key);
  if (c) return c;
  const W = Math.round(w + MARGIN * 2);
  c = document.createElement('canvas');
  c.width = Math.max(1, W);
  c.height = Math.max(1, Math.round(name === 'far' ? h : ground + 2));
  const g = c.getContext('2d')!;
  if (name === 'far') {
    const grad = g.createLinearGradient(0, 0, 0, ground);
    grad.addColorStop(0, era.sky[0]);
    grad.addColorStop(0.6, era.sky[1]);
    grad.addColorStop(1, era.sky[2]);
    g.fillStyle = grad;
    g.fillRect(0, 0, W, h);
  }
  painters[era.id][name](g, W, ground);
  cache.set(key, c);
  return c;
}

/** keep memory low: only the current and the previous era stay cached */
function prune(eraIndex: number): void {
  for (const k of [...cache.keys()]) {
    const i = ERAS.findIndex((e) => k.startsWith(e.id + ':'));
    if (i !== eraIndex && i !== eraIndex - 1) cache.delete(k);
  }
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
  g.moveTo(0, ground + 2);
  const steps = 9;
  for (let i = 0; i <= steps; i++) g.lineTo((i / steps) * w, ground - amp * (0.4 + r() * 0.6));
  g.lineTo(w, ground + 2);
  g.closePath();
  g.fill();
}

function minaret(g: Ctx, x: number, ground: number, hgt: number, wd: number): void {
  g.fillRect(x - wd / 2, ground - hgt, wd, hgt + 2);
  g.fillRect(x - wd, ground - hgt * 0.72, wd * 2, wd * 0.6);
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
    g.fillRect(x, ground - bh, bw - 2, bh + 2);
    if (lit > 0) {
      g.fillStyle = 'rgba(236,196,110,0.85)';
      for (let yy = ground - bh + 6; yy < ground - 6; yy += 9)
        for (let xx = x + 4; xx < x + bw - 8; xx += 7) if (r() < lit) g.fillRect(xx, yy, 3, 4);
    }
    x += bw;
  }
}

/** Atakule-like tower; returns the antenna tip y (for the blinking light) */
function tower(g: Ctx, x: number, ground: number, hgt: number): number {
  g.fillStyle = SIL;
  g.fillRect(x - 4, ground - hgt, 8, hgt + 2);
  g.beginPath();
  g.ellipse(x, ground - hgt, 22, 12, 0, 0, Math.PI * 2);
  g.fill();
  g.fillRect(x - 1.5, ground - hgt - 34, 3, 24);
  return ground - hgt - 34;
}

function palm(g: Ctx, x: number, ground: number, hgt: number, lean: number): void {
  g.strokeStyle = NEAR;
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(x, ground + 2);
  g.quadraticCurveTo(x + lean * 0.3, ground - hgt * 0.6, x + lean, ground - hgt);
  g.stroke();
  g.fillStyle = NEAR;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.beginPath();
    g.ellipse(x + lean + Math.cos(a) * 18, ground - hgt + Math.sin(a) * 6 + 4, 22, 5, a, 0, Math.PI * 2);
    g.fill();
  }
}

function tree(g: Ctx, x: number, ground: number, r: number): void {
  g.fillStyle = NEAR;
  g.fillRect(x - 3, ground - r * 1.4, 6, r * 1.4 + 2);
  g.beginPath();
  g.arc(x, ground - r * 1.6, r, 0, Math.PI * 2);
  g.arc(x - r * 0.6, ground - r * 1.2, r * 0.7, 0, Math.PI * 2);
  g.arc(x + r * 0.6, ground - r * 1.2, r * 0.7, 0, Math.PI * 2);
  g.fill();
}

function reeds(g: Ctx, w: number, ground: number, seed: number, n: number): void {
  const r = prng(seed);
  g.strokeStyle = NEAR;
  g.lineWidth = 2;
  for (let i = 0; i < n; i++) {
    const x = r() < 0.5 ? r() * w * 0.22 : w - r() * w * 0.22;
    const hgt = 18 + r() * 34;
    g.beginPath();
    g.moveTo(x, ground + 2);
    g.quadraticCurveTo(x + (r() - 0.5) * 10, ground - hgt * 0.6, x + (r() - 0.5) * 16, ground - hgt);
    g.stroke();
  }
}

function groundStrip(g: Ctx, w: number, ground: number, hgt: number): void {
  g.fillStyle = NEAR;
  g.beginPath();
  g.moveTo(0, ground + 2);
  for (let x = 0; x <= w; x += 24) g.lineTo(x, ground - hgt * (0.5 + 0.5 * Math.sin(x * 0.02)));
  g.lineTo(w, ground + 2);
  g.closePath();
  g.fill();
}

const painters: Record<EraId, Record<LayerName, Painter>> = {
  kokler: {
    far(g, w, ground) {
      stars(g, w, ground, 40, 11, 0.5);
      hills(g, w, ground, '#2b2433', ground * 0.22, 3);
    },
    mid(g, w, ground) {
      hills(g, w, ground, '#1a1624', ground * 0.12, 5);
      g.fillStyle = SIL;
      minaret(g, w * 0.2, ground, ground * 0.28, 7);
      minaret(g, w * 0.8, ground, ground * 0.3, 7);
      g.fillRect(w * 0.66 - 9, ground - ground * 0.42, 18, ground * 0.42 + 2);
      g.beginPath();
      g.arc(w * 0.66, ground - ground * 0.36, 7, 0, Math.PI * 2);
      g.fillStyle = 'rgba(176,131,50,0.9)';
      g.fill();
      const k = Math.min(w * 0.13, 70);
      g.fillStyle = '#05070d';
      g.fillRect(w * 0.43 - k / 2, ground - k, k, k + 2);
      g.fillStyle = '#b08332';
      g.fillRect(w * 0.43 - k / 2, ground - k * 0.72, k, k * 0.08);
    },
    near(g, w, ground) {
      groundStrip(g, w, ground, 8);
      palm(g, w * 0.06, ground, ground * 0.22, 16);
      palm(g, w * 0.95, ground, ground * 0.18, -14);
    },
  },
  atolye: {
    far(g, w, ground) {
      hills(g, w, ground, '#40597a', ground * 0.2, 7);
    },
    mid(g, w, ground) {
      blocks(g, w, ground, 21, ground * 0.14, 0);
      const cx = w * 0.3;
      g.fillStyle = SIL;
      g.fillRect(cx - 50, ground - ground * 0.2, 100, ground * 0.2 + 2);
      g.fillStyle = '#3a5272';
      for (let i = 0; i < 9; i++) g.fillRect(cx - 44 + i * 11, ground - ground * 0.18, 4, ground * 0.12);
      tower(g, w * 0.76, ground, ground * 0.42);
    },
    near(g, w, ground) {
      groundStrip(g, w, ground, 10);
      tree(g, w * 0.05, ground, 20);
      tree(g, w * 0.12, ground, 14);
      tree(g, w * 0.93, ground, 18);
    },
  },
  urunler: {
    far(g, w, ground) {
      const glow = g.createRadialGradient(w * 0.7, ground * 0.8, 10, w * 0.7, ground * 0.8, Math.max(w, ground) * 0.6);
      glow.addColorStop(0, 'rgba(236,180,90,0.45)');
      glow.addColorStop(1, 'rgba(236,180,90,0)');
      g.fillStyle = glow;
      g.fillRect(0, 0, w, ground);
      blocks(g, w, ground, 33, ground * 0.12, 0.25);
    },
    mid(g, w, ground) {
      // the workshop across the water: a stone house, three tall arched windows lit amber
      const cx = w / 2; // painters get the layer width (screen + 2 margins)
      const fw = Math.min(w * 0.82, 340);
      const fh = Math.min(ground * 0.36, fw * 0.62);
      const x0 = cx - fw / 2;
      const top = ground - fh;
      g.fillStyle = '#1b110c';
      g.fillRect(x0, top, fw, fh + 2);
      g.beginPath();
      g.moveTo(x0 - fw * 0.05, top);
      g.lineTo(x0 + fw * 1.05, top);
      g.lineTo(x0 + fw * 0.88, top - fh * 0.2);
      g.lineTo(x0 + fw * 0.12, top - fh * 0.2);
      g.closePath();
      g.fill();
      g.beginPath();
      g.arc(cx, top - fh * 0.2, fw * 0.08, Math.PI, 0);
      g.fill();
      const ww = fw * 0.18;
      for (const k of [-1, 0, 1]) {
        const wx = cx + k * fw * 0.31;
        const sill = ground - fh * 0.1;
        const apex = top + fh * 0.18;
        const spring = apex + ww * 0.9;
        const pane = g.createLinearGradient(0, apex, 0, sill);
        pane.addColorStop(0, '#c97a32');
        pane.addColorStop(0.5, k === 0 ? '#f6c46e' : '#e9a656');
        pane.addColorStop(1, '#8a4a1c');
        g.fillStyle = pane;
        g.beginPath();
        g.moveTo(wx - ww / 2, sill);
        g.lineTo(wx - ww / 2, spring);
        g.quadraticCurveTo(wx - ww / 2, apex + ww * 0.2, wx, apex);
        g.quadraticCurveTo(wx + ww / 2, apex + ww * 0.2, wx + ww / 2, spring);
        g.lineTo(wx + ww / 2, sill);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(214,170,90,0.6)';
        g.lineWidth = 1;
        g.stroke();
        // shelves and the books on them, seen through the glass
        g.fillStyle = '#1a0d07';
        const r = prng(9 + k);
        for (const sy of [0.45, 0.72]) {
          const y = apex + (sill - apex) * sy;
          g.fillRect(wx - ww / 2, y, ww, 2);
          let bx = wx - ww / 2 + 2;
          while (bx < wx + ww / 2 - 4) {
            const bw = 2 + r() * 3;
            const bh = 6 + r() * 7;
            g.fillStyle = r() < 0.15 ? '#5a140c' : '#1a0d07';
            g.fillRect(bx, y - bh, bw, bh);
            bx += bw + 1;
          }
        }
        g.fillStyle = '#140b07';
        g.fillRect(wx - 1, apex + 4, 2, sill - apex - 4);
      }
    },
    near(g, w, ground) {
      groundStrip(g, w, ground, 8);
    },
  },
  saganak: {
    far(g, w, ground) {
      stars(g, w, ground, 25, 31, 0.35);
      hills(g, w, ground, '#0c1328', ground * 0.2, 17);
    },
    mid(g, w, ground) {
      blocks(g, w, ground, 41, ground * 0.26, 0.28);
      tower(g, w * 0.68, ground - ground * 0.04, ground * 0.46);
    },
    near(g, w, ground) {
      groundStrip(g, w, ground, 9);
      for (const fx of [0.08, 0.92]) {
        const x = w * fx;
        g.fillStyle = NEAR;
        g.fillRect(x - 2, ground - 70, 4, 72);
        g.fillRect(x - 10, ground - 72, 20, 4);
        const glow = g.createRadialGradient(x, ground - 66, 1, x, ground - 66, 26);
        glow.addColorStop(0, 'rgba(255,214,140,0.8)');
        glow.addColorStop(1, 'rgba(255,214,140,0)');
        g.fillStyle = glow;
        g.fillRect(x - 26, ground - 92, 52, 52);
      }
    },
  },
  bulusmalar: {
    far(g, w, ground) {
      stars(g, w, ground, 20, 52, 0.3);
      blocks(g, w, ground, 63, ground * 0.08, 0.15);
    },
    mid(g, w, ground) {
      // the pavilion across the water: an open arcade lit from within, a dome above
      const cx = w / 2; // painters get the layer width (screen + 2 margins)
      const fw = Math.min(w * 0.9, 380);
      const fh = Math.min(ground * 0.24, fw * 0.4);
      const x0 = cx - fw / 2;
      const top = ground - fh;
      g.fillStyle = '#130a10';
      g.fillRect(x0, top, fw, fh + 2);
      g.fillRect(x0 - fw * 0.04, top - 6, fw * 1.08, 6);
      g.beginPath();
      g.arc(cx, top - 6, fw * 0.2, Math.PI, 0);
      g.fill();
      const bay = fw / 5;
      for (let i = 0; i < 5; i++) {
        const wx = x0 + bay * (i + 0.5);
        const aw = bay * 0.76;
        const sill = ground - fh * 0.08;
        const apex = top + fh * 0.12;
        const warm = g.createLinearGradient(0, apex, 0, sill);
        warm.addColorStop(0, '#8a4a1c');
        warm.addColorStop(0.6, '#f0b25e');
        warm.addColorStop(1, '#7a3a14');
        g.fillStyle = warm;
        g.beginPath();
        g.moveTo(wx - aw / 2, sill);
        g.lineTo(wx - aw / 2, apex + aw * 0.7);
        g.quadraticCurveTo(wx - aw / 2, apex + aw * 0.15, wx, apex);
        g.quadraticCurveTo(wx + aw / 2, apex + aw * 0.15, wx + aw / 2, apex + aw * 0.7);
        g.lineTo(wx + aw / 2, sill);
        g.closePath();
        g.fill();
        g.strokeStyle = 'rgba(214,170,90,0.6)';
        g.lineWidth = 1;
        g.stroke();
        g.fillStyle = '#0c0608';
        for (let k = -2; k <= 2; k++) {
          g.beginPath();
          g.arc(wx + k * aw * 0.2, sill - 3, aw * 0.09, 0, Math.PI * 2);
          g.fill();
        }
      }
    },
    near(g, w, ground) {
      groundStrip(g, w, ground, 6);
    },
  },
  son: {
    far(g, w, ground) {
      stars(g, w, ground, 90, 63, 0.75);
      g.fillStyle = '#f1e8d4';
      g.beginPath();
      g.arc(w * 0.22, Math.max(ground * 0.2, 130), 18, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#0b1730';
      g.beginPath();
      g.arc(w * 0.22 + 8, Math.max(ground * 0.2, 130) - 4, 16, 0, Math.PI * 2);
      g.fill();
    },
    mid(g, w, ground) {
      hills(g, w, ground, '#111d36', ground * 0.05, 2);
    },
    near(g, w, ground) {
      reeds(g, w, ground, 5, 26);
    },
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
    g.globalAlpha = alpha * 0.14;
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

/** Parallax offsets in px per layer, from slow drift + pointer (-1..1). Zero when still. */
export interface Parallax {
  far: number;
  mid: number;
  near: number;
}

export function parallaxFor(time: number, px: number, still: boolean): Parallax {
  if (still) return { far: 0, mid: 0, near: 0 };
  const drift = (k: number, phase: number) => Math.sin(time * 0.045 + phase) * MARGIN * k;
  return {
    far: drift(0.08, 0) + px * 3,
    mid: drift(0.2, 1.3) + px * 8,
    near: drift(0.32, 2.1) + px * 14,
  };
}

function drawLayers(g: Ctx, i: number, name: LayerName, w: number, h: number, ground: number, dx: number, alpha: number): void {
  if (alpha <= 0) return;
  const c = layer(i, name, w, h, ground);
  g.globalAlpha = alpha;
  g.drawImage(c, Math.round(-MARGIN + dx), 0);
  g.globalAlpha = 1;
}

let lastEra = -1;
export function drawSky(g: Ctx, w: number, h: number, ground: number, t: number, time: number, reduced: boolean, sky: SkyState, p: Parallax): void {
  const i = eraAt(t);
  if (i !== lastEra) {
    lastEra = i;
    prune(i);
  }
  // one era at a time: the change is covered by a mist veil (see layout.eraVeil, drawn by the painter)
  const a = 1;
  const prev = -1;

  if (prev >= 0) drawLayers(g, prev, 'far', w, h, ground, p.far, 1);
  drawLayers(g, i, 'far', w, h, ground, p.far, a);
  if (prev >= 0) drawLayers(g, prev, 'mid', w, h, ground, p.mid, 1 - a);
  drawLayers(g, i, 'mid', w, h, ground, p.mid, a);

  const era = ERAS[i];
  if (era.id === 'saganak' && Math.floor(time * 1.2) % 2 === 0) {
    g.fillStyle = '#ff3b30';
    g.globalAlpha = a;
    g.beginPath();
    g.arc(-MARGIN + p.mid + (w + MARGIN * 2) * 0.68, ground - ground * 0.04 - ground * 0.46 - 34, 2.5, 0, Math.PI * 2);
    g.fill();
    g.globalAlpha = 1;
  }
  void reduced;

  if (prev >= 0) drawLayers(g, prev, 'near', w, h, ground, p.near, 1 - a);
  drawLayers(g, i, 'near', w, h, ground, p.near, a);

  if (sky.scene && sky.sceneAlpha > 0) sceneOverlay(g, w, ground, sky.scene, sky.sceneAlpha, time);
}

/** Calm sky for non-game screens (last era, still parallax allowed). */
export function drawIdleSky(g: Ctx, w: number, h: number, ground: number, p: Parallax): void {
  const i = ERAS.length - 1;
  drawLayers(g, i, 'far', w, h, ground, p.far, 1);
  drawLayers(g, i, 'mid', w, h, ground, p.mid, 1);
  drawLayers(g, i, 'near', w, h, ground, p.near, 1);
}
