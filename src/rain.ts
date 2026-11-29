/**
 * Canvas 2D rain engine: schedule playback, drawing, touch/sweep catching, the in-game lake.
 */
import { ERAS, FEATURED_SCALE, MIN_HIT, RAIN_SECONDS, SCENE_SECONDS } from './config';
import { buildSchedule, hash01, prng, type Scheduled } from './data';
import { Clock } from './clock';
import { drawIdleSky, drawSky, eraAt, parallaxFor, resetSky, type SkyState } from './sky';
import { isReduced } from './dom';

const enum S {
  Pending,
  Falling,
  Flying,
  InLake,
  Gone,
}

interface Live {
  d: Scheduled;
  s: S;
  x: number;
  y: number;
  t0: number; // anim start (wall seconds)
  fx: number;
  fy: number;
  lx: number; // lake slot (fractions)
  ly: number;
}

interface Ripple {
  x: number;
  y: number;
  t0: number;
  r: number;
  color: string;
}

interface Ghost {
  x: number;
  y: number;
  t0: number;
  text: string;
}

export interface RainEvents {
  onSecond(remaining: number, t: number): void;
  onEra(index: number): void;
  onSpawn(d: Scheduled): void;
  onMissed(d: Scheduled): void;
  onCaught(d: Scheduled): void;
  onLakeItem(d: Scheduled, x: number, y: number): void;
  onTapEmpty(): void;
  onEnd(): void;
  /** press-and-hold pause started (true) or released (false) */
  onHold(on: boolean): void;
  greyLabel(d: Scheduled): string;
}

export class Rain {
  readonly canvas: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private clock: Clock;
  private live: Live[] = [];
  private ripples: Ripple[] = [];
  private ghosts: Ghost[] = [];
  private pointers = new Map<number, { x: number; y: number }>();
  private w = 0;
  private h = 0;
  private dpr = 1;
  private ground = 0;
  private colX = 0;
  private colW = 0;
  private mode: 'idle' | 'rain' | 'after' = 'idle';
  private lastSecond = -1;
  private lastEra = -1;
  private sky: SkyState = { scene: null, sceneAlpha: 0 };
  private sceneT0 = -10;
  private frameAvg = 16;
  private lowFx = false;
  private hoverId: string | null = null;
  private pointerTarget = 0;
  private pointerX = 0;
  caught = new Set<string>();

  constructor(canvas: HTMLCanvasElement, private ev: RainEvents, speed = 1) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false })!;
    this.clock = new Clock(speed);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    // parallax follows any pointer/touch position on the page (no device-orientation prompts)
    window.addEventListener('pointermove', (e) => (this.pointerTarget = (e.clientX / Math.max(1, this.w)) * 2 - 1), { passive: true });
    window.addEventListener('pointerdown', (e) => (this.pointerTarget = (e.clientX / Math.max(1, this.w)) * 2 - 1), { passive: true });
    window.visualViewport?.addEventListener('resize', () => this.resize());
    canvas.addEventListener('pointerdown', (e) => this.down(e));
    canvas.addEventListener('pointermove', (e) => this.move(e));
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.endHold(e.pointerId);
    };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', (e) => {
      up(e);
      this.hoverId = null;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    let prev = performance.now();
    const loop = (now: number) => {
      const dt = now - prev;
      prev = now;
      if (dt < 200) this.frameAvg = this.frameAvg * 0.95 + dt * 0.05;
      this.lowFx = this.frameAvg > 24;
      if (!document.hidden) this.frame(now / 1000);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
    // The counter must not depend on frame rate: a light timer advances game state between frames
    // too, so the dial (DOM) changes within ~50 ms of each second even when frames are slow.
    window.setInterval(() => {
      if (this.mode === 'rain' && !document.hidden) this.step(this.clock.t, performance.now() / 1000);
    }, 50);
  }

  get elapsed(): number {
    return this.clock.t;
  }

  get schedule(): Scheduled[] {
    return this.live.map((l) => l.d);
  }

  start(offset = 0): void {
    this.live = buildSchedule().map((d) => ({
      d,
      s: S.Pending,
      x: 0,
      y: 0,
      t0: 0,
      fx: 0,
      fy: 0,
      lx: 0.04 + hash01(d.id) * 0.92,
      ly: 0.25 + hash01(d.id + '~') * 0.55,
    }));
    this.ripples = [];
    this.ghosts = [];
    this.caught.clear();
    this.lastSecond = -1;
    this.lastEra = -1;
    this.sky = { scene: null, sceneAlpha: 0 };
    this.mode = 'rain';
    // fast-forward (dev ?from=): everything already gone counts as missed silently
    for (const l of this.live) if (l.d.spawn + l.d.fall <= offset) l.s = S.Gone;
    this.clock.start(offset);
  }

  /** Stop and clear (e.g. "play again" or skipping the game). */
  reset(): void {
    this.releaseHold();
    this.clock.stop();
    this.mode = 'idle';
    this.live = [];
    this.caught.clear();
  }

  private resize(): void {
    const box = this.canvas.parentElement?.getBoundingClientRect();
    this.w = Math.round(box?.width || window.innerWidth);
    this.h = Math.round(box?.height || window.innerHeight);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    const lakeH = Math.max(96, Math.min(170, this.h * 0.17));
    this.ground = this.h - lakeH;
    this.colW = Math.min(this.w, Math.max(320, this.h * 0.75), 680);
    this.colX = (this.w - this.colW) / 2;
    resetSky(this.w, this.h);
  }

  private size(d: Scheduled): number {
    const base = d.type === 'big' ? 22 : d.type === 'last' ? 15 : d.type === 'grey' ? 3 : 11;
    return base * (d.isFeatured ? FEATURED_SCALE : 1) * (this.w < 360 ? 0.9 : 1);
  }

  private hitR(d: Scheduled): number {
    return Math.max(MIN_HIT / 2, this.size(d) * 1.6);
  }

  // ---------- input ----------
  private pos(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  // ---------- press-and-hold pause ----------
  private holdCandidate: number | null = null;
  private holdStart = { x: 0, y: 0 };
  private holdTimer = 0;
  private holder: number | null = null;

  private endHold(id: number): void {
    if (id === this.holdCandidate) {
      window.clearTimeout(this.holdTimer);
      this.holdCandidate = null;
    }
    if (id === this.holder) this.releaseHold();
  }

  private releaseHold(): void {
    window.clearTimeout(this.holdTimer);
    this.holdCandidate = null;
    if (this.holder === null) return;
    this.holder = null;
    this.clock.hold(false);
    this.ev.onHold(false);
  }

  get paused(): boolean {
    return this.holder !== null;
  }

  private down(e: PointerEvent): void {
    const p = this.pos(e);
    this.pointers.set(e.pointerId, p);
    if (this.mode !== 'rain') return;
    // while one finger holds the rain, other fingers neither catch nor start another pause
    if (this.holder !== null) return;
    let hit = this.sweep(p, p);
    if (!hit && p.y > this.ground - 10) {
      const item = this.lakeItemAt(p.x, p.y);
      if (item) {
        this.ev.onLakeItem(item.d, item.lx * this.w, this.ground + item.ly * (this.h - this.ground));
        hit = true;
      }
    }
    if (!hit) {
      this.ev.onTapEmpty();
      // a press that stays put for 350 ms pauses the rain; a tap that caught something never does
      if (this.holdCandidate === null) {
        const id = e.pointerId;
        this.holdCandidate = id;
        this.holdStart = p;
        this.holdTimer = window.setTimeout(() => {
          if (this.holdCandidate !== id || this.mode !== 'rain' || !this.pointers.has(id)) return;
          this.holdCandidate = null;
          this.holder = id;
          this.clock.hold(true);
          this.ev.onHold(true);
        }, 350);
      }
    }
  }

  private move(e: PointerEvent): void {
    const p = this.pos(e);
    const prev = this.pointers.get(e.pointerId);
    const pressed = e.pointerType === 'mouse' ? (e.buttons & 1) === 1 : prev !== undefined;
    if (e.pointerId === this.holdCandidate && Math.hypot(p.x - this.holdStart.x, p.y - this.holdStart.y) > 12) {
      window.clearTimeout(this.holdTimer);
      this.holdCandidate = null;
    }
    if (this.holder !== null) {
      if (prev) this.pointers.set(e.pointerId, p);
      return;
    }
    if (this.mode === 'rain' && pressed && prev) {
      // coalesced events give a smoother sweep path on fast swipes
      const pts = (e.getCoalescedEvents?.() ?? []).map((c) => this.pos(c));
      let a = prev;
      for (const b of pts.length ? pts : [p]) {
        this.sweep(a, b);
        a = b;
      }
    }
    if (prev || pressed) this.pointers.set(e.pointerId, p);
    if (e.pointerType === 'mouse' && !pressed && this.mode === 'rain') {
      const item = p.y > this.ground - 10 ? this.lakeItemAt(p.x, p.y) : null;
      if (item && item.d.id !== this.hoverId) {
        this.ev.onLakeItem(item.d, item.lx * this.w, this.ground + item.ly * (this.h - this.ground));
      }
      this.hoverId = item ? item.d.id : null;
    }
  }

  private lakeItemAt(x: number, y: number): Live | null {
    let best: Live | null = null;
    let bd = MIN_HIT / 2;
    for (const l of this.live) {
      if (l.s !== S.InLake) continue;
      const dx = l.lx * this.w - x;
      const dy = this.ground + l.ly * (this.h - this.ground) - y;
      const dist = Math.hypot(dx, dy);
      if (dist < bd) {
        bd = dist;
        best = l;
      }
    }
    return best;
  }

  /** Catch every falling drop whose hit circle touches segment a→b. */
  private sweep(a: { x: number; y: number }, b: { x: number; y: number }): boolean {
    let any = false;
    for (const l of this.live) {
      if (l.s !== S.Falling) continue;
      const r = this.hitR(l.d);
      const cy = l.d.type === 'grey' ? l.y - 14 : l.y; // grey streak: aim at its middle
      if (distToSeg(l.x, cy, a.x, a.y, b.x, b.y) <= r) {
        this.catch(l);
        any = true;
      }
    }
    return any;
  }

  private catch(l: Live, auto = false): void {
    const now = performance.now() / 1000;
    l.s = S.Flying;
    l.t0 = now;
    l.fx = l.x;
    l.fy = l.y;
    this.caught.add(l.d.id);
    if (!auto) this.addRipple(l.x, l.y, l.d.type === 'big' ? 46 : 30, l.d.type === 'grey' ? '#c9c9d2' : '#f1e8d4');
    if (l.d.type === 'big' && l.d.scene) {
      this.sky.scene = l.d.scene;
      this.sceneT0 = now;
    }
    this.ev.onCaught(l.d);
  }

  private addRipple(x: number, y: number, r: number, color: string): void {
    if (this.lowFx && this.ripples.length > 6) this.ripples.shift();
    if (this.ripples.length > 24) this.ripples.shift();
    this.ripples.push({ x, y, t0: performance.now() / 1000, r: isReduced() ? r * 0.6 : r, color });
  }

  // ---------- frame ----------
  private frame(now: number): void {
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const t = this.mode === 'rain' ? this.clock.t : RAIN_SECONDS;
    const reduced = isReduced();

    if (this.mode === 'rain') this.step(t, now);

    // scene fade: 0.25s in, hold, 0.4s out
    const st = now - this.sceneT0;
    if (this.sky.scene) {
      if (st > SCENE_SECONDS) this.sky.scene = null;
      this.sky.sceneAlpha = reduced ? 1 : Math.min(1, st / 0.25, (SCENE_SECONDS - st) / 0.4);
    }

    this.pointerX += (this.pointerTarget - this.pointerX) * 0.04;
    const par = parallaxFor(now, this.pointerX, reduced);
    if (this.mode === 'idle') drawIdleSky(g, this.w, this.h, this.ground, par);
    else drawSky(g, this.w, this.h, this.ground, Math.min(t, RAIN_SECONDS - 0.01), now, reduced || this.lowFx, this.sky, par);
    this.drawLake(now, reduced);
    this.drawGrain();

    // drops
    for (const l of this.live) {
      if (l.s === S.Falling) this.drawDrop(l.d, l.x, l.y, 1, now);
      else if (l.s === S.Flying) {
        const k = Math.min(1, (now - l.t0) / (reduced ? 0.25 : 0.55));
        const e = 1 - (1 - k) * (1 - k);
        const tx = l.lx * this.w;
        const ty = this.ground + l.ly * (this.h - this.ground);
        const x = l.fx + (tx - l.fx) * e;
        const y = l.fy + (ty - l.fy) * e - Math.sin(k * Math.PI) * 30;
        this.drawDrop(l.d, x, y, 1 - 0.55 * e, now);
        if (k >= 1) {
          l.s = S.InLake;
          this.addRipple(tx, ty, 26, l.d.type === 'grey' ? '#a8a8b4' : '#9fd3ff');
        }
      }
    }

    // ripples
    g.lineWidth = 2;
    this.ripples = this.ripples.filter((r) => {
      const k = (now - r.t0) / 0.9;
      if (k >= 1) return false;
      g.strokeStyle = r.color;
      g.globalAlpha = (1 - k) * 0.8;
      g.beginPath();
      g.ellipse(r.x, r.y, r.r * (0.3 + k), r.r * (0.3 + k) * 0.45, 0, 0, Math.PI * 2);
      g.stroke();
      if (!this.lowFx && !reduced && k < 0.6) {
        g.beginPath();
        g.ellipse(r.x, r.y, r.r * (0.1 + k * 0.6), r.r * (0.1 + k * 0.6) * 0.45, 0, 0, Math.PI * 2);
        g.stroke();
      }
      return true;
    });
    g.globalAlpha = 1;

    // grey names flicker by faintly
    g.font = '16px "EB Garamond", Georgia, serif';
    g.textAlign = 'center';
    this.ghosts = this.ghosts.filter((gh) => {
      const k = (now - gh.t0) / 1.1;
      if (k >= 1) return false;
      g.fillStyle = `rgba(225,225,235,${0.55 * (1 - k)})`;
      g.fillText(gh.text, gh.x, gh.y);
      return true;
    });
  }

  private step(t: number, now: number): void {
    const sec = Math.max(0, RAIN_SECONDS - Math.floor(t));
    if (sec !== this.lastSecond) {
      this.lastSecond = sec;
      this.ev.onSecond(sec, t);
    }
    const era = eraAt(t);
    if (era !== this.lastEra) {
      this.lastEra = era;
      this.ev.onEra(era);
    }
    const top = -40;
    for (const l of this.live) {
      const d = l.d;
      if (l.s === S.Pending && t >= d.spawn) {
        l.s = S.Falling;
        this.ev.onSpawn(d);
      }
      if (l.s !== S.Falling) continue;
      const p = (t - d.spawn) / d.fall;
      l.x = this.colX + d.x * this.colW;
      l.y = top + p * (this.ground - top);
      if (p >= 1) {
        if (d.type === 'last') {
          l.y = this.ground;
          this.catch(l, true);
          continue;
        }
        l.s = S.Gone;
        this.ev.onMissed(d);
        if (d.type === 'grey') this.ghosts.push({ x: clamp(l.x, 60, this.w - 60), y: this.ground - 12, t0: now, text: this.ev.greyLabel(d) });
        else this.addRipple(l.x, this.ground, 18, 'rgba(241,232,212,0.6)');
      }
    }
    if (t >= RAIN_SECONDS) {
      // rain stops: anything still in the air (none by schedule) lands quietly
      for (const l of this.live) if (l.s === S.Falling || l.s === S.Pending) l.s = S.Gone;
      this.mode = 'after';
      this.releaseHold();
      this.clock.stop();
      this.ev.onEnd();
    }
  }

  private lakeCache: HTMLCanvasElement | null = null;
  private grain: CanvasPattern | null = null;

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
    if (this.lowFx) return;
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

  private drawLake(now: number, reduced: boolean): void {
    const g = this.g;
    const y0 = this.ground;
    const amp = reduced ? 0 : 3;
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
    if (!this.lowFx) {
      // moonlight / lamplight shimmer on the water
      const cx = this.w * 0.72;
      for (let i = 0; i < 9; i++) {
        const yy = y0 + 8 + i * ((this.h - y0) / 10);
        const k = 0.5 + 0.5 * Math.sin(now * (reduced ? 0 : 1.6) + i * 1.7);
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
    for (const l of this.live) {
      if (l.s !== S.InLake) continue;
      const x = l.lx * this.w;
      const y = y0 + l.ly * (this.h - y0);
      const d = l.d;
      if (d.type === 'grey') {
        g.fillStyle = '#8d8d99';
        g.beginPath();
        g.ellipse(x, y, 7, 4.5, 0, 0, Math.PI * 2);
        g.fill();
      } else {
        const r = d.type === 'big' ? 8 : d.type === 'last' ? 8 : 5.5;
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

  private drawDrop(d: Scheduled, x: number, y: number, scale: number, now: number): void {
    const g = this.g;
    const r = this.size(d) * scale;
    if (d.type === 'grey') {
      g.strokeStyle = 'rgba(205,205,215,0.5)';
      g.lineWidth = 2 * scale;
      g.beginPath();
      g.moveTo(x, y - 34 * scale);
      g.lineTo(x, y);
      g.stroke();
      return;
    }
    if (d.isFeatured || d.type === 'last' || d.type === 'big') {
      const halo = g.createRadialGradient(x, y, r * 0.5, x, y, r * 3);
      const c = d.type === 'last' ? '255,255,255' : '240,196,96';
      const pulse = d.isFeatured ? 0.35 + 0.15 * Math.sin(now * 4) : 0.3;
      halo.addColorStop(0, `rgba(${c},${pulse})`);
      halo.addColorStop(1, `rgba(${c},0)`);
      g.fillStyle = halo;
      g.beginPath();
      g.arc(x, y, r * 3, 0, Math.PI * 2);
      g.fill();
    }
    const grad = g.createLinearGradient(x - r, y - r * 2, x + r, y + r);
    if (d.type === 'big') {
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
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.beginPath();
    g.ellipse(x - r * 0.38, y - r * 0.2, r * 0.18, r * 0.36, -0.4, 0, Math.PI * 2);
    g.fill();
  }

  /** for the lake band height (cards are positioned above it) */
  get lakeTop(): number {
    return this.ground;
  }

  eraIndex(t: number): number {
    return Math.min(ERAS.length - 1, eraAt(t));
  }
}

function clamp(v: number, a: number, b: number): number {
  return Math.max(a, Math.min(b, v));
}

function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  let k = len ? ((px - ax) * dx + (py - ay) * dy) / len : 0;
  k = clamp(k, 0, 1);
  return Math.hypot(px - (ax + k * dx), py - (ay + k * dy));
}
