/**
 * The contract between the rain engine (schedule, clock, input, catching) and whatever paints it.
 * Two painters exist: the Canvas 2D one (always available, the fallback) and the three.js one
 * (lazy chunk). Everything here is in CSS pixels of the stage; the engine never knows which
 * painter is active, so hit-testing is identical in both.
 */
import type { Scheduled } from './data';

export interface DropView {
  d: Scheduled;
  /** body centre (the round part of the drop), CSS px */
  x: number;
  y: number;
  /** current body radius in px (already includes the hover swell) */
  r: number;
  /** 0..1 hover/finger magnification */
  mag: number;
  /** 0..1 */
  alpha: number;
  /** 0 while falling; 0..1 progress of the flight into the lake after a catch */
  fly: number;
  /** the magnified drop is drawn away from its own path (above a finger) */
  lens?: boolean;
}

export interface LakeView {
  d: Scheduled;
  /** slot in the lake band, fractions (x across, y from shoreline to bottom) */
  lx: number;
  ly: number;
  /** wall seconds when it landed */
  born: number;
}

/** a catch in the last few seconds: where it was touched, where it lands, and when */
export interface CatchView {
  d: Scheduled;
  fx: number;
  fy: number;
  lx: number;
  ly: number;
  /** wall seconds of the catch and of the landing (0 while still flying) */
  at: number;
  landed: number;
}

export type RippleKind = 'air' | 'lake' | 'miss';

export interface RippleView {
  x: number;
  y: number;
  t0: number;
  r: number;
  color: string;
  kind: RippleKind;
}

export interface FrameState {
  /** wall clock, seconds */
  now: number;
  /** game seconds (RAIN_SECONDS outside the rain) */
  t: number;
  mode: 'idle' | 'rain' | 'after';
  /** wall seconds when the rain ended (mode 'after'), else 0 */
  endAt: number;
  w: number;
  h: number;
  ground: number;
  /**
   * the emergence line (CSS px): the HUD band, reaching lower while the era card or the pause note
   * shows. Painters draw nothing of the rain above it (feathered over layout.EMERGE px); the engine
   * never lets a drop above it be caught. Negative outside the rain.
   */
  top: number;
  drops: DropView[];
  lake: LakeView[];
  catches: CatchView[];
  ripples: RippleView[];
  scene: string | null;
  sceneAlpha: number;
  reduced: boolean;
  lowFx: boolean;
  /** press-and-hold pause is active */
  held: boolean;
  /** -1..1 smoothed pointer x, for parallax */
  pointerX: number;
}

export interface SceneRenderer {
  readonly kind: '2d' | 'gl';
  readonly canvas: HTMLCanvasElement;
  resize(w: number, h: number, dpr: number, ground: number): void;
  render(f: FrameState): void;
  dispose(): void;
}
