/**
 * Canvas 2D painter: the original look, kept as the automatic fallback when WebGL is missing,
 * fails, or its context is lost. Sky layers come from sky.ts.
 */
import { prng } from './data';
import type { Scheduled } from './data';
import { drawIdleSky, drawSky, parallaxFor, resetSky } from './sky';
import { RAIN_SECONDS } from './config';
import type { FrameState, SceneRenderer } from './render';
import { eraVeil } from './layout';

export class Renderer2D implements SceneRenderer {
  readonly kind = '2d' as const;
  private g: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private ground = 0;
  private lakeCache: HTMLCanvasElement | null = null;
  private grain: CanvasPattern | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d', { alpha: false })!;
  }

  resize(w: number, h: number, dpr: number, ground: number): void {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.ground = ground;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.lakeCache = null;
    resetSky(w, h);
  }

  dispose(): void {
    /* nothing to free */
  }

  render(f: FrameState): void {
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const par = parallaxFor(f.now, f.pointerX, f.reduced);
    if (f.mode === 'idle') drawIdleSky(g, this.w, this.h, this.ground, par);
    else
      drawSky(g, this.w, this.h, this.ground, Math.min(f.t, RAIN_SECONDS - 0.01), f.now, f.reduced || f.lowFx, { scene: f.scene, sceneAlpha: f.sceneAlpha }, par);
    // an era change happens under a bank of mist: the scenery swaps while it is fully covered
    const v = f.mode === 'rain' ? eraVeil(Math.min(f.t, RAIN_SECONDS - 0.01), f.reduced) : 0;
    if (v > 0) {
      const mist = g.createLinearGradient(0, 0, 0, this.ground);
      mist.addColorStop(0, `rgba(120,128,150,${v})`);
      mist.addColorStop(1, `rgba(170,170,180,${v})`);
      g.fillStyle = mist;
      g.fillRect(0, 0, this.w, this.ground + 2);
    }
    this.drawLake(f);
    if (!f.lowFx) this.drawGrain();

    // drops: unfocused first, the magnified one on top; nothing above the emergence line (the HUD
    // band, the era card, the pause note), and a drop fades in as it comes out from under it
    const list = [...f.drops].sort((a, b) => a.mag - b.mag);
    g.save();
    if (f.top > 0) {
      g.beginPath();
      g.rect(0, f.top + 4, this.w, this.h);
      g.clip();
    }
    for (const v of list) {
      const shrink = v.fly ? 1 - 0.55 * (1 - (1 - v.fly) * (1 - v.fly)) : 1;
      g.globalAlpha = v.alpha;
      if (g.globalAlpha > 0) this.drawDrop(v.d, v.x, v.y, v.r * shrink, v.mag, f.now, v.fly > 0);
    }
    g.restore();
    g.globalAlpha = 1;

    // ripples
    g.lineWidth = 2;
    for (const r of f.ripples) {
      const k = (f.now - r.t0) / 0.9;
      if (k < 0 || k >= 1) continue;
      g.strokeStyle = r.color;
      g.globalAlpha = (1 - k) * 0.8;
      g.beginPath();
      g.ellipse(r.x, r.y, r.r * (0.3 + k), r.r * (0.3 + k) * 0.45, 0, 0, Math.PI * 2);
      g.stroke();
      if (!f.lowFx && !f.reduced && k < 0.6) {
        g.beginPath();
        g.ellipse(r.x, r.y, r.r * (0.1 + k * 0.6), r.r * (0.1 + k * 0.6) * 0.45, 0, 0, Math.PI * 2);
        g.stroke();
      }
    }
    g.globalAlpha = 1;
  }

  /** Painted water: deep gradient, soft horizontal streaks and grain, cached per size. */
  private lakeLayer(): HTMLCanvasElement {
    const w = Math.max(1, this.w);
    const hh = Math.max(1, this.h - this.ground + 8);
    if (this.lakeCache && this.lakeCache.width === w && this.lakeCache.height === hh) return this.lakeCache;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = hh;
    const g = c.getContext('2d')!;
    const grad = g.createLinearGradient(0, 0, 0, hh);
    grad.addColorStop(0, '#2a5578');
    grad.addColorStop(0.25, '#1b3a5a');
    grad.addColorStop(1, '#081424');
    g.fillStyle = grad;
    g.fillRect(0, 0, w, hh);
    const side = g.createLinearGradient(0, 0, w, 0);
    side.addColorStop(0, 'rgba(4,10,20,0.45)');
    side.addColorStop(0.5, 'rgba(4,10,20,0)');
    side.addColorStop(1, 'rgba(4,10,20,0.45)');
    g.fillStyle = side;
    g.fillRect(0, 0, w, hh);
    const r = prng(404);
    for (let i = 0; i < 70; i++) {
      const y = r() * hh;
      g.fillStyle = `rgba(180,215,240,${0.03 + r() * 0.06 * (1 - y / hh)})`;
      g.fillRect(r() * w, y, 20 + r() * 90, 1);
    }
    this.lakeCache = c;
    return c;
  }

  /** Subtle paper-like grain over the whole scene (one small tile, repeated). */
  private drawGrain(): void {
    if (!this.grain) {
      const t = document.createElement('canvas');
      t.width = t.height = 96;
      const g = t.getContext('2d')!;
      const img = g.createImageData(96, 96);
      const r = prng(1987);
      for (let i = 0; i < img.data.length; i += 4) {
        const v = r() * 255;
        img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
        img.data[i + 3] = 14;
      }
      g.putImageData(img, 0, 0);
      this.grain = this.g.createPattern(t, 'repeat');
    }
    if (!this.grain) return;
    this.g.fillStyle = this.grain;
    this.g.fillRect(0, 0, this.w, this.h);
  }

  private drawLake(f: FrameState): void {
    const g = this.g;
    const now = f.now;
    const y0 = this.ground;
    const amp = f.reduced ? 0 : 3;
    const surface = (x: number) => y0 + Math.sin(x * 0.03 + now * 1.3) * amp + Math.sin(x * 0.011 - now * 0.7) * amp * 0.6;
    g.save();
    g.beginPath();
    g.moveTo(0, y0);
    for (let x = 0; x <= this.w + 12; x += 12) g.lineTo(x, surface(x));
    g.lineTo(this.w, this.h);
    g.lineTo(0, this.h);
    g.closePath();
    g.clip();
    g.drawImage(this.lakeLayer(), 0, y0 - 4);
    if (!f.lowFx) {
      // moonlight / lamplight shimmer on the water
      const cx = this.w * 0.72;
      for (let i = 0; i < 9; i++) {
        const yy = y0 + 8 + i * ((this.h - y0) / 10);
        const k = 0.5 + 0.5 * Math.sin(now * (f.reduced ? 0 : 1.6) + i * 1.7);
        const len = (34 - i * 2.2) * (0.6 + 0.4 * k);
        g.fillStyle = `rgba(243,210,142,${0.1 + 0.22 * k * (1 - i / 10)})`;
        g.fillRect(cx - len / 2 + Math.sin(i * 2.3 + now * 0.5) * 6, yy, len, 1.5);
      }
    }
    g.restore();
    // gilded shoreline
    g.beginPath();
    for (let x = 0; x <= this.w + 12; x += 12) (x === 0 ? g.moveTo(x, surface(x)) : g.lineTo(x, surface(x)));
    g.strokeStyle = 'rgba(214,170,90,0.7)';
    g.lineWidth = 1.5;
    g.stroke();
    for (const l of f.lake) {
      const x = l.lx * this.w;
      const y = y0 + l.ly * (this.h - y0);
      const d = l.d;
      if (d.type === 'grey') {
        g.fillStyle = '#8d8d99';
        g.beginPath();
        g.ellipse(x, y, 7, 4.5, 0, 0, Math.PI * 2);
        g.fill();
      } else {
        const r = d.type === 'big' ? 10 : d.type === 'last' ? 10 : 7.5;
        const c = d.type === 'big' ? '#e2b65c' : d.type === 'last' ? '#ffffff' : '#8fd0ff';
        g.fillStyle = c;
        g.globalAlpha = 0.25;
        g.beginPath();
        g.arc(x, y, r * 2.2, 0, Math.PI * 2);
        g.fill();
        g.globalAlpha = 1;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  private drawDrop(d: Scheduled, x: number, y: number, r: number, mag: number, now: number, flying: boolean): void {
    const g = this.g;
    if (d.type === 'grey' && mag < 0.5) {
      const s = r / 3;
      g.strokeStyle = 'rgba(205,205,215,0.5)';
      g.lineWidth = 2 * Math.min(1.5, s);
      g.beginPath();
      g.moveTo(x, y - 34 * Math.min(1.5, s));
      g.lineTo(x, y);
      g.stroke();
      return;
    }
    if (!flying && (d.isFeatured || d.type === 'last' || d.type === 'big' || mag > 0)) {
      const halo = g.createRadialGradient(x, y, r * 0.5, x, y, r * 3);
      const c = d.type === 'last' ? '255,255,255' : '240,196,96';
      const pulse = mag > 0 ? 0.18 * mag + 0.12 : d.isFeatured ? 0.35 + 0.15 * Math.sin(now * 4) : 0.3;
      halo.addColorStop(0, `rgba(${c},${pulse})`);
      halo.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = halo;
      g.beginPath();
      g.arc(x, y, r * 3, 0, Math.PI * 2);
      g.fill();
    }
    const grad = g.createLinearGradient(x - r, y - r * 2, x + r, y + r);
    if (mag > 0.5) {
      // magnified: clear glass, a shade deeper in the middle where the name is set
      grad.addColorStop(0, 'rgba(210,232,255,0.42)');
      grad.addColorStop(0.55, 'rgba(40,70,120,0.5)');
      grad.addColorStop(1, 'rgba(120,170,230,0.45)');
    } else if (d.type === 'big') {
      grad.addColorStop(0, '#f6d78f');
      grad.addColorStop(1, '#a8741f');
    } else if (d.type === 'last') {
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(1, '#cfd8e6');
    } else {
      grad.addColorStop(0, '#bfe6ff');
      grad.addColorStop(1, '#2f74c0');
    }
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x, y - r * 2.1);
    g.bezierCurveTo(x + r * 0.35, y - r * 1.2, x + r, y - r * 0.6, x + r, y);
    g.arc(x, y, r, 0, Math.PI);
    g.bezierCurveTo(x - r, y - r * 0.6, x - r * 0.35, y - r * 1.2, x, y - r * 2.1);
    g.fill();
    // an ink hairline holds the edge on bright skies; magnified, a bright rim of light
    g.strokeStyle = mag > 0.5 ? 'rgba(255,250,236,0.85)' : 'rgba(8,12,24,0.55)';
    g.lineWidth = mag > 0.5 ? 2 : 1.2;
    g.stroke();
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath();
    g.ellipse(x - r * 0.38, y - r * 0.2 - (mag > 0.5 ? r * 0.35 : 0), r * 0.18, r * 0.36, -0.4, 0, Math.PI * 2);
    g.fill();
  }
}
