/**
 * Rain engine: schedule playback, real-time clock, touch/sweep catching, hover magnification,
 * the in-game lake. Painting is delegated to a SceneRenderer (Canvas 2D or three.js).
 *
 * Magnification ("the loupe"): a mouse hovering near a falling drop, or a finger resting near
 * one without tapping it, focuses that drop. It eases into slow motion (SLOW_RATE), swells, and
 * its name is written inside it (a DOM label tracked to the drop, so every script renders).
 * Each drop has its own fall progress, so slowing one never touches the clock or the others:
 *  - a focused drop falls at SLOW_RATE for at most SLOW_BUDGET game seconds;
 *  - once released it runs up to CATCHUP_MAXÃ— faster until it is back on its schedule
 *    (it can never run ahead of it), so it lands a moment late at most;
 *  - in the final seconds a drop is forced to land before the rain ends, and the last drop
 *    (Wasiyet) can be read but is never slowed: it always lands exactly at 0.
 * Touch: a finger that rests near a drop focuses it at once; if the finger stays still the
 * existing press-and-hold pause engages after 350 ms, and while paused, sliding the finger moves
 * the loupe from drop to drop. Moving the finger quickly is still a sweep that catches.
 */
import { ERAS, FEATURED_SCALE, MIN_HIT, RAIN_SECONDS, SCENE_SECONDS } from './config';
import { buildSchedule, hash01, type Scheduled } from './data';
import { Clock } from './clock';
import { eraAt } from './sky';
import { isReduced } from './dom';
import type { CatchView, DropView, FrameState, LakeView, RippleView, SceneRenderer } from './render';
import { Renderer2D } from './render2d';
import { EMERGE, hudBand, safeInsets, topTarget } from './layout';

const enum S {
  Pending,
  Falling,
  Flying,
  InLake,
  Gone,
}

/** speed of a focused drop (fraction of its normal speed) */
const SLOW_RATE = 0.14;
/** game seconds a single drop may spend slowed */
const SLOW_BUDGET = 7;
/** catch-up speed limit after release */
const CATCHUP_MAX = 1.9;
/** from here on nothing is slowed, and by CLEAR_AT every drop but the last one has landed */
const NO_SLOW_AFTER = 114.5;
const CLEAR_AT = 117.2;
/** a lens keeps at least this far inside the safe area (px) */
const LENS_MARGIN = 24;

interface Live {
  d: Scheduled;
  s: S;
  /** drawn position (the lens may float away from the drop's own path) */
  x: number;
  y: number;
  /** the drop's own position on its path */
  bx: number;
  by: number;
  t0: number; // anim start (wall seconds)
  fx: number;
  fy: number;
  lx: number; // lake slot (fractions)
  ly: number;
  /** own fall progress 0..1 (equals the schedule unless it was slowed) */
  prog: number;
  rate: number;
  slowUsed: number;
  mag: number;
  magR: number;
  caughtAt: number;
  landedAt: number;
  magWant: number;
  /** sideways offset that keeps two drops from ever overlapping (eased) */
  ox: number;
}

export interface RainEvents {
  onSecond(remaining: number, t: number): void;
  onEra(index: number): void;
  onSpawn(d: Scheduled): void;
  onMissed(d: Scheduled, x: number, y: number): void;
  /** x, y: where the drop was touched (CSS px) */
  onCaught(d: Scheduled, x: number, y: number): void;
  onLakeItem(d: Scheduled, x: number, y: number): void;
  onTapEmpty(): void;
  onEnd(): void;
  /** press-and-hold pause started (true) or released (false) */
  onHold(on: boolean): void;
  /** the stage was laid out: the shoreline (CSS px from the top) */
  onStage(ground: number): void;
  /** radius (px) a magnified drop needs so its name fits inside */
  labelRadius(d: Scheduled): number;
  /** every frame: the magnified drop (or null) and where its label goes */
  focusLabel(d: Scheduled | null, x: number, y: number, r: number, k: number, full: number): void;
  /** first-time hints over a drop: tap it, then rest a finger near one (null: none) */
  coach(kind: 'tap' | 'hold' | null, x: number, y: number, r: number): void;
}

export class Rain {
  private clock: Clock;
  private live: Live[] = [];
  private ripples: RippleView[] = [];
  private pointers = new Map<number, { x: number; y: number; type: string }>();
  private w = 0;
  private h = 0;
  private dpr = 1;
  private ground = 0;
  private colX = 0;
  private colW = 0;
  private mode: 'idle' | 'rain' | 'after' = 'idle';
  private endAt = 0;
  private lastSecond = -1;
  private lastEra = -1;
  private lastT = 0;
  private scene: string | null = null;
  private sceneT0 = -10;
  private frameAvg = 16;
  private lowFx = false;
  private hoverId: string | null = null;
  private hover: { x: number; y: number } | null = null;
  private focusId: string | null = null;
  private pointerTarget = 0;
  private pointerX = 0;
  private prevFrame = 0;
  /** the emergence line: nothing above it is drawn, caught or focused (eased toward layout.topTarget) */
  private top = 112;
  private renderer: SceneRenderer;
  private r2d: Renderer2D;
  private bound = new WeakSet<HTMLElement>();
  caught = new Set<string>();

  constructor(canvas: HTMLCanvasElement, private ev: RainEvents, speed = 1) {
    this.r2d = new Renderer2D(canvas);
    this.renderer = this.r2d;
    this.clock = new Clock(speed);
    this.bindInput(canvas);
    this.resize();
    window.addEventListener('resize', () => this.resize());
    // parallax follows any pointer/touch position on the page (no device-orientation prompts)
    window.addEventListener('pointermove', (e) => (this.pointerTarget = (e.clientX / Math.max(1, this.w)) * 2 - 1), { passive: true });
    window.addEventListener('pointerdown', (e) => (this.pointerTarget = (e.clientX / Math.max(1, this.w)) * 2 - 1), { passive: true });
    window.visualViewport?.addEventListener('resize', () => this.resize());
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

  /** Swap the painter (three.js when ready; back to 2D if WebGL is lost). */
  useRenderer(r: SceneRenderer): void {
    if (r === this.renderer) return;
    const old = this.renderer;
    this.renderer = r;
    this.bindInput(r.canvas);
    this.resize();
    if (old.canvas !== r.canvas) {
      r.canvas.hidden = false;
      // the new painter fades in over the old frame (no dip to black); a fallback is immediate
      const hide = () => {
        if (this.renderer !== old) old.canvas.hidden = true;
      };
      if (r.kind === 'gl') window.setTimeout(hide, 1300);
      else hide();
    }
    if (old.kind !== r.kind) old.dispose();
  }

  /** WebGL failed or its context was lost: the 2D painter takes over again. */
  fallbackTo2D(): void {
    this.useRenderer(this.r2d);
  }

  get rendererKind(): '2d' | 'gl' {
    return this.renderer.kind;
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
      bx: 0,
      by: 0,
      t0: 0,
      fx: 0,
      fy: 0,
      // the last drop rests at the centre of the lake, where the camera settles at the end
      // lake slots lie below the caption line, so arriving drops are never hidden by a name
      lx: d.type === 'last' ? 0.5 : 0.05 + hash01(d.id) * 0.9,
      ly: d.type === 'last' ? 0.52 : 0.42 + hash01(d.id + '~') * 0.5,
      prog: 0,
      rate: 1,
      slowUsed: 0,
      mag: 0,
      magR: 0,
      caughtAt: 0,
      landedAt: 0,
      magWant: 0,
      ox: 0,
    }));
    this.ripples = [];
    this.caught.clear();
    this.lastSecond = -1;
    this.lastEra = -1;
    this.lastT = offset;
    this.scene = null;
    this.focusId = null;
    this.coachTapDone = this.coachHoldDone = false;
    this.coachHoldUntil = 0;
    this.mode = 'rain';
    this.endAt = 0;
    this.top = topTarget();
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
    this.ripples = [];
    this.caught.clear();
    this.focusId = null;
    this.ev.focusLabel(null, 0, 0, 0, 0, 0);
  }

  private resize(): void {
    const box = this.renderer.canvas.parentElement?.getBoundingClientRect();
    this.w = Math.round(box?.width || window.innerWidth);
    this.h = Math.round(box?.height || window.innerHeight);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    const lakeH = Math.max(96, Math.min(170, this.h * 0.17));
    this.ground = this.h - lakeH;
    this.colW = Math.min(this.w, Math.max(320, this.h * 0.75), 680);
    this.colX = (this.w - this.colW) / 2;
    this.renderer.resize(this.w, this.h, this.dpr, this.ground);
    this.ev.onStage(this.ground);
  }

  private size(d: Scheduled): number {
    const base = d.type === 'big' ? 22 : d.type === 'last' ? 15 : d.type === 'grey' ? 3 : 11;
    // phones: drops read a little larger (the hit area is at least MIN_HIT anyway)
    // phones: a blue drop stands ~44 pt tall; large screens: drops grow with the viewport
    const k = this.w < 360 ? 1.2 : this.w < 640 ? 1.32 : Math.max(1, Math.min(1.5, Math.min(this.w, this.h) / 740));
    return base * (d.isFeatured ? FEATURED_SCALE : 1) * k;
  }

  /**
   * 0..1: a drop fades in as a whole once its tip has come out from under the emergence line
   * (never a cut shape); it is drawn with this alpha and may only be touched from 0.5 on.
   */
  private shown(l: Live): number {
    const tip = l.d.type === 'grey' && l.mag < 0.5 ? 34 : this.radius(l) * 2.1 + 4;
    return clamp((l.y - tip - this.top) / EMERGE, 0, 1);
  }

  /** drawn body radius right now (swells while magnified) */
  private radius(l: Live): number {
    const r = this.size(l.d);
    return l.mag > 0 ? r + (Math.max(r, l.magR) - r) * l.mag : r;
  }

  /** swollen = the magnified size counts (taps); a moving sweep only uses the drop's own size */
  private hitR(l: Live, swollen = true): number {
    return Math.max(MIN_HIT / 2, this.size(l.d) * 1.6, swollen ? this.radius(l) * 1.08 : 0);
  }

  // ---------- input ----------
  private bindInput(el: HTMLCanvasElement): void {
    if (this.bound.has(el)) return;
    this.bound.add(el);
    el.addEventListener('pointerdown', (e) => this.down(e));
    el.addEventListener('pointermove', (e) => this.move(e));
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      this.endHold(e.pointerId);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', (e) => {
      up(e);
      this.hoverId = null;
      if (e.pointerType === 'mouse') this.hover = null;
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  private pos(e: PointerEvent) {
    const r = this.renderer.canvas.getBoundingClientRect();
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
    this.pointers.set(e.pointerId, { ...p, type: e.pointerType });
    if (this.mode !== 'rain') return;
    // while one finger holds the rain, other fingers neither catch nor start another pause
    if (this.holder !== null) return;
    let hit = this.sweep(p, p, true);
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
    if (e.pointerType === 'mouse') this.hover = pressed ? null : p;
    if (e.pointerId === this.holdCandidate && Math.hypot(p.x - this.holdStart.x, p.y - this.holdStart.y) > 12) {
      window.clearTimeout(this.holdTimer);
      this.holdCandidate = null;
    }
    if (this.holder !== null) {
      // the holding finger may slide: the loupe follows it from drop to drop
      if (prev) this.pointers.set(e.pointerId, { ...p, type: e.pointerType });
      return;
    }
    if (this.mode === 'rain' && pressed && prev) {
      // a finger that is still "resting" (hold candidate) does not sweep yet
      if (e.pointerId !== this.holdCandidate) {
        // coalesced events give a smoother sweep path on fast swipes
        const pts = (e.getCoalescedEvents?.() ?? []).map((c) => this.pos(c));
        let a: { x: number; y: number } = prev;
        for (const b of pts.length ? pts : [p]) {
          this.sweep(a, b);
          a = b;
        }
      }
    }
    if (prev || pressed) this.pointers.set(e.pointerId, { ...p, type: e.pointerType });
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

  /** Catch every falling drop whose hit circle touches segment aâ†’b. */
  private sweep(a: { x: number; y: number }, b: { x: number; y: number }, tap = false): boolean {
    let any = false;
    for (const l of this.live) {
      // a drop still behind the HUD band (or the title card) cannot be touched: it is not drawn
      if (l.s !== S.Falling || this.shown(l) < 0.5) continue;
      const r = this.hitR(l, tap);
      const cy = l.d.type === 'grey' && l.mag < 0.5 ? l.y - 14 : l.y; // grey streak: aim at its middle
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
    l.caughtAt = now;
    l.landedAt = 0;
    if (this.focusId === l.d.id) this.focusId = null;
    this.caught.add(l.d.id);
    this.coachTapDone = true;
    if (!auto) this.addRipple(l.x, l.y, l.d.type === 'big' ? 46 : 30, l.d.type === 'grey' ? '#c9c9d2' : '#f1e8d4', 'air');
    if (l.d.type === 'big' && l.d.scene) {
      this.scene = l.d.scene;
      this.sceneT0 = now;
    }
    this.ev.onCaught(l.d, l.x, l.y);
  }

  private addRipple(x: number, y: number, r: number, color: string, kind: RippleView['kind']): void {
    if (this.lowFx && this.ripples.length > 6) this.ripples.shift();
    if (this.ripples.length > 24) this.ripples.shift();
    this.ripples.push({ x, y, t0: performance.now() / 1000, r: isReduced() ? r * 0.6 : r, color, kind });
  }

  // ---------- focus (hover / resting finger) ----------
  /** the point that may focus a drop, and whether it is a finger */
  private focusPoint(): { x: number; y: number; touch: boolean } | null {
    const id = this.holder ?? this.holdCandidate;
    if (id !== null) {
      const p = this.pointers.get(id);
      if (p) return { x: p.x, y: p.y, touch: p.type !== 'mouse' };
    }
    return this.hover ? { ...this.hover, touch: false } : null;
  }

  private updateFocus(): void {
    const fp = this.mode === 'rain' ? this.focusPoint() : null;
    let best: Live | null = null;
    if (fp) {
      let bd = Infinity;
      const t = this.clock.t;
      for (const l of this.live) {
        if (l.s !== S.Falling) continue;
        // only what is drawn can be read; nothing is focused once the rain is clearing for the last drop
        if (l.by < this.top + this.size(l.d)) continue;
        if (t > NO_SLOW_AFTER && l.d.type !== 'last') continue;
        if (l.d.type === 'last' && t > RAIN_SECONDS - 2.5) continue;
        // forgiving: a generous reach for the nearest drop, and sticky once it is focused
        const reach = Math.max(fp.touch ? 110 : 84, this.hitR(l) + (fp.touch ? 56 : 36));
        const keep = l.d.id === this.focusId ? Math.max(reach * 1.35, this.radius(l) * 1.6 + 40) : reach;
        // measured from the drop itself, and from where its lens is drawn (a mouse follows the lens)
        const dist = Math.min(Math.hypot(l.bx - fp.x, l.by - fp.y), fp.touch ? Infinity : Math.hypot(l.x - fp.x, l.y - fp.y));
        if (dist <= keep && dist < bd) {
          bd = dist;
          best = l;
        }
      }
    }
    const id = best ? best.d.id : null;
    if (id !== this.focusId) {
      this.focusId = id;
      this.renderer.canvas.style.cursor = id && !fp?.touch ? 'pointer' : '';
      if (best && !best.magR) {
        // the swell fits the name, but never more than a third of the sky on very short screens
        best.magWant = this.ev.labelRadius(best.d);
        best.magR = Math.min(best.magWant, Math.max(40, (this.ground - hudBand()) / 3));
      }
    }
  }

  /**
   * Where the lens of a focused drop is drawn. A mouse reads the drop where it is (kept clear of
   * the reserved band). A finger would hide it, so the lens opens 110–140 px above the fingertip,
   * or beside it when there is no room above; always LENS_MARGIN inside the safe area.
   */
  private lensAnchor(l: Live, fp: { x: number; y: number; touch: boolean } | null): { x: number; y: number } {
    const R = Math.max(this.size(l.d), l.magR);
    const ins = safeInsets();
    const minX = ins.l + LENS_MARGIN + R;
    const maxX = this.w - ins.r - LENS_MARGIN - R;
    const minY = this.top + EMERGE + R * 2.1 + 8; // the whole lens, tip included, stays under the line
    const maxY = this.ground - R * 0.8;
    if (!fp || !fp.touch) return { x: clamp(l.bx, minX, maxX), y: clamp(Math.max(l.by, minY), minY, Math.max(minY, maxY)) };
    const lift = clamp(R + 60, 110, 140);
    let x = fp.x;
    let y = fp.y - lift;
    if (y < minY) {
      // no room above the finger: the lens flips to the side with more room
      const side = fp.x < this.w / 2 ? 1 : -1;
      x = fp.x + side * (R + 60);
      if (x > maxX || x < minX) x = fp.x - side * (R + 60);
      y = Math.max(minY, Math.min(fp.y - 20, maxY));
    }
    return { x: clamp(x, minX, Math.max(minX, maxX)), y: clamp(y, minY, Math.max(minY, maxY)) };
  }

  /** speed multiplier for one drop this step (see the header comment) */
  private targetRate(l: Live, t: number, sched: number): number {
    const focused = l.d.id === this.focusId;
    if (focused && l.d.type !== 'last' && t < NO_SLOW_AFTER && l.slowUsed < SLOW_BUDGET) {
      // a finger below the drop: it settles just above the fingertip instead of slipping under it
      const fp = this.focusPoint();
      if (fp?.touch && Math.abs(fp.x - l.bx) < 64 && l.by > fp.y - 150 && l.by < fp.y - 6) return 0;
      return SLOW_RATE;
    }
    const lag = sched - l.prog;
    let rate = lag > 1e-4 ? Math.min(CATCHUP_MAX, 1 + lag * 3) : 1;
    if (lag > 1e-4 && t > NO_SLOW_AFTER - 1) {
      // whatever is still behind lands before the last drop has the sky to itself
      const left = Math.max(0.05, CLEAR_AT - 0.15 - t);
      rate = Math.max(rate, ((1 - l.prog) * l.d.fall) / left);
    }
    return rate;
  }

  /**
   * Two drops never overlap: when their paths would cross they lean apart sideways (eased, so it
   * reads as wind, not a jump). Hit-testing follows, since it uses the drawn position.
   */
  private separate(dt: number): void {
    if (dt <= 0) return;
    const fs = this.live.filter((l) => l.s === S.Falling && l.d.type !== 'grey');
    const want = new Map<Live, number>();
    for (const l of fs) want.set(l, 0);
    for (let i = 0; i < fs.length; i++)
      for (let j = i + 1; j < fs.length; j++) {
        const a = fs[i];
        const b = fs[j];
        const ra = this.size(a.d);
        const rb = this.size(b.d);
        if (Math.abs(a.by - b.by) > (ra + rb) * 2.3) continue;
        const ax = this.colX + a.d.x * this.colW;
        const bx = this.colX + b.d.x * this.colW;
        const minDx = (ra + rb) * 1.25 + 10;
        const dx = bx - ax;
        if (Math.abs(dx) >= minDx) continue;
        const push = ((minDx - Math.abs(dx)) / 2) * (dx >= 0 ? 1 : -1);
        want.set(a, want.get(a)! - push);
        want.set(b, want.get(b)! + push);
      }
    const k = 1 - Math.exp(-dt * 5);
    for (const l of this.live) {
      if (l.s !== S.Falling) continue;
      l.ox += ((want.get(l) ?? 0) - l.ox) * k;
      const r = this.size(l.d) + 8;
      const x0 = this.colX + l.d.x * this.colW;
      l.ox = clamp(x0 + l.ox, r, this.w - r) - x0;
    }
  }

  // ---------- first-time hints: tap a drop; then rest a finger near one ----------
  private coachTapDone = false;
  private coachHoldDone = false;
  private coachHoldUntil = 0;
  private updateCoach(now: number): void {
    if (this.mode !== 'rain' || this.holder !== null) return this.ev.coach(null, 0, 0, 0);
    const t = this.clock.t;
    const pick = () => {
      let best: Live | null = null;
      for (const l of this.live)
        if (l.s === S.Falling && l.d.type !== 'grey' && l.d.type !== 'last' && l.mag < 0.05 && this.shown(l) >= 1 && l.y < this.ground - 90 && (!best || l.d.index < best.d.index)) best = l;
      return best;
    };
    if (!this.coachTapDone) {
      if (t > 30) this.coachTapDone = true;
      const l = pick();
      if (l) return this.ev.coach('tap', l.x, l.y, this.radius(l));
    } else if (!this.coachHoldDone && t > 20 && t < 100) {
      if (this.focusId) this.coachHoldDone = true;
      const l = pick();
      if (l && !this.coachHoldDone) {
        if (!this.coachHoldUntil) this.coachHoldUntil = now + 4.5;
        if (now > this.coachHoldUntil) this.coachHoldDone = true;
        else return this.ev.coach('hold', l.x, l.y, this.radius(l));
      }
    }
    this.ev.coach(null, 0, 0, 0);
  }

  // ---------- frame ----------
  private frame(now: number): void {
    const dtWall = Math.min(0.1, Math.max(0, now - (this.prevFrame || now)));
    this.prevFrame = now;
    const t = this.mode === 'rain' ? this.clock.t : RAIN_SECONDS;
    const reduced = isReduced();

    // the emergence line follows the reserved band (title card, pause note) smoothly, in wall time
    const want = topTarget();
    this.top += (want - this.top) * (1 - Math.exp(-dtWall * (reduced ? 40 : 9)));
    if (Math.abs(want - this.top) < 0.5) this.top = want;

    if (this.mode === 'rain') this.step(t, now);

    // flights into the lake
    for (const l of this.live) {
      if (l.s !== S.Flying) continue;
      const k = Math.min(1, (now - l.t0) / (reduced ? 0.25 : 0.55));
      if (k >= 1) {
        l.s = S.InLake;
        l.t0 = now;
        l.landedAt = now;
        this.addRipple(l.lx * this.w, this.ground + l.ly * (this.h - this.ground), l.d.type === 'last' ? 60 : 26, l.d.type === 'grey' ? '#a8a8b4' : '#9fd3ff', 'lake');
      }
    }

    // magnification eases in wall time, so it also works while the rain is paused; the lens keeps
    // swelling for about a second (it visibly grows), and lets go quickly
    const grow = 1 - Math.exp(-dtWall * (reduced ? 30 : 2.3));
    const shrink = 1 - Math.exp(-dtWall * (reduced ? 30 : 9));
    let label: Live | null = null;
    for (const l of this.live) {
      const target = l.s === S.Falling && l.d.id === this.focusId ? 1 : 0;
      if (l.s === S.Flying) l.mag = Math.max(0, l.mag - dtWall * 6);
      else l.mag += (target - l.mag) * (target > l.mag ? grow : shrink);
      if (l.mag < 0.002) l.mag = 0;
      if (l.s === S.Falling && l.mag > 0.05 && (!label || l.mag > label.mag)) label = l;
    }
    if (label) this.ev.focusLabel(label.d, label.x, label.y, this.radius(label), label.mag, Math.max(this.size(label.d), label.magWant));
    else this.ev.focusLabel(null, 0, 0, 0, 0, 0);
    this.updateCoach(now);

    // scene fade: 0.25s in, hold, 0.4s out
    let sceneAlpha = 0;
    const st = now - this.sceneT0;
    if (this.scene) {
      if (st > SCENE_SECONDS) this.scene = null;
      sceneAlpha = reduced ? 1 : Math.max(0, Math.min(1, st / 0.25, (SCENE_SECONDS - st) / 0.4));
    }
    this.ripples = this.ripples.filter((r) => now - r.t0 < 3);
    this.pointerX += (this.pointerTarget - this.pointerX) * 0.04;

    const drops: DropView[] = [];
    const lake: LakeView[] = [];
    const catches: CatchView[] = [];
    for (const l of this.live) {
      if ((l.s === S.Flying || l.s === S.InLake) && l.caughtAt && now - l.caughtAt < 3)
        catches.push({ d: l.d, fx: l.fx, fy: l.fy, lx: l.lx, ly: l.ly, at: l.caughtAt, landed: l.landedAt });
      if (l.s === S.Falling) drops.push({ d: l.d, x: l.x, y: l.y, r: this.radius(l), mag: l.mag, alpha: this.mode === 'rain' ? this.shown(l) : 1, fly: 0, lens: l.mag > 0 && (Math.abs(l.x - l.bx) > 2 || Math.abs(l.y - l.by) > 2) });
      else if (l.s === S.Flying) {
        const k = Math.min(1, (now - l.t0) / (reduced ? 0.25 : 0.55));
        const e = 1 - (1 - k) * (1 - k);
        const tx = l.lx * this.w;
        const ty = this.ground + l.ly * (this.h - this.ground);
        drops.push({
          d: l.d,
          x: l.fx + (tx - l.fx) * e,
          y: l.fy + (ty - l.fy) * e - Math.sin(k * Math.PI) * 30,
          r: this.size(l.d),
          mag: l.mag,
          alpha: 1,
          fly: Math.max(0.001, k),
        });
      } else if (l.s === S.InLake) lake.push({ d: l.d, lx: l.lx, ly: l.ly, born: l.t0 });
    }
    const f: FrameState = {
      now,
      t,
      mode: this.mode,
      endAt: this.endAt,
      w: this.w,
      h: this.h,
      ground: this.ground,
      top: this.mode === 'rain' ? this.top : -100,
      drops,
      lake,
      catches,
      ripples: this.ripples,
      scene: this.scene,
      sceneAlpha,
      reduced,
      lowFx: this.lowFx,
      held: this.holder !== null,
      pointerX: this.pointerX,
    };
    this.renderer.render(f);
  }

  private step(t: number, now: number): void {
    const dtGame = Math.max(0, t - this.lastT);
    this.lastT = t;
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
    this.updateFocus();
    // drops begin their fall just inside the HUD band and emerge from under it
    const top = hudBand() - 24;
    const fp = this.focusPoint();
    for (const l of this.live) {
      const d = l.d;
      if (l.s === S.Pending && t >= d.spawn) {
        l.s = S.Falling;
        l.prog = (t - d.spawn) / d.fall;
        this.ev.onSpawn(d);
      }
      if (l.s !== S.Falling) continue;
      const sched = (t - d.spawn) / d.fall;
      const target = this.targetRate(l, t, sched);
      if (target === 1 && l.rate === 1 && sched - l.prog < 1e-4) {
        // the common case: exactly on schedule, whatever the frame rate
        l.prog = sched;
      } else {
        // ease toward the target speed over ~0.2 game seconds (instant when frozen)
        l.rate += (target - l.rate) * (1 - Math.exp(-Math.min(0.25, dtGame) * 9));
        if (target === 0 && l.rate < 0.02) l.rate = 0;
        if (Math.abs(l.rate - 1) < 0.01 && target === 1) l.rate = 1;
        if (l.rate < 1 && l.d.id === this.focusId) l.slowUsed += dtGame;
        // never ahead of the schedule; back on it exactly once caught up
        l.prog = Math.min(sched, l.prog + (dtGame / d.fall) * l.rate);
      }
      if (t >= CLEAR_AT && d.type !== 'last') l.prog = 1; // the last drop has the sky to itself
      l.bx = this.colX + d.x * this.colW + l.ox;
      l.by = top + l.prog * (this.ground - top);
      l.x = l.bx;
      l.y = l.by;
      if (l.mag > 0) {
        // the lens: kept clear of the reserved band and the screen edges, and above a finger
        const a = this.lensAnchor(l, d.id === this.focusId ? fp : null);
        const k = Math.min(1, l.mag / 0.55);
        const e = k * k * (3 - 2 * k);
        l.x += (a.x - l.x) * e;
        l.y += (a.y - l.y) * e;
      }
      if (l.prog >= 1 - 1e-9) {
        if (d.type === 'last') {
          l.y = this.ground;
          this.catch(l, true);
          continue;
        }
        l.s = S.Gone;
        if (this.focusId === d.id) this.focusId = null;
        this.ev.onMissed(d, l.bx, this.ground);
        if (d.type !== 'grey') this.addRipple(l.bx, this.ground, 18, 'rgba(241,232,212,0.6)', 'miss');
      }
    }
    this.separate(Math.min(0.1, dtGame));
    if (t >= RAIN_SECONDS) {
      // rain stops: anything still in the air lands quietly
      for (const l of this.live) if (l.s === S.Falling || l.s === S.Pending) l.s = S.Gone;
      this.mode = 'after';
      this.endAt = now;
      this.focusId = null;
      this.releaseHold();
      this.clock.stop();
      this.ev.onEnd();
    }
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
