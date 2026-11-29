/**
 * The stage layout: reserved zones that live drops never visually cross.
 *
 *  - the HUD band at the top (dial, year, sound, caught tally): drops emerge below it;
 *  - while the era title card or the "paused" note shows, the band reaches below them too;
 *  - the caption band lies over the water, from just under the shoreline down: drops end at the
 *    shoreline, so captions never cover the last stretch where drops are caught.
 *
 * The HUD (DOM) reports how far the top band must reach; the rain engine eases its "emergence
 * line" toward that and hands it to the painter every frame. Painters mask everything above the
 * line, and the engine never lets a drop above it be caught or focused, so what can be touched is
 * exactly what is drawn.
 */
import { ERAS } from './config';

let hudBottom = 112;
let reserve = 0;

/** bottom of the fixed HUD band, CSS px (measured by the HUD) */
export function setHudBottom(px: number): void {
  hudBottom = Math.max(60, Math.round(px));
}

/** extra reserved band below the HUD (era title card, pause note); 0 when none */
export function setReserve(px: number): void {
  reserve = Math.max(0, Math.round(px));
}

/** where drops may start to show (target; the engine eases toward it) */
export function topTarget(): number {
  return Math.max(hudBottom, reserve);
}

export function hudBand(): number {
  return hudBottom;
}

let safe = { t: 0, r: 0, b: 0, l: 0 };
/** safe-area insets in CSS px (measured from a probe element by the HUD) */
export function setSafeInsets(s: { t: number; r: number; b: number; l: number }): void {
  safe = s;
}
export function safeInsets(): { t: number; r: number; b: number; l: number } {
  return safe;
}

/** fade length (px) under the emergence line */
export const EMERGE = 26;

/**
 * Era changes are covered by a bank of mist: its density peaks on the era boundary, where the
 * old scenery is swapped for the new one in a single frame while nothing of either shows.
 * Returns 0..1 (1 = the scenery is fully hidden).
 */
/** scene changes inside the roots era (Mecca → Lahore → Canada), seconds; also under the mist */
export const ROOTS_SCENES = [6.5, 12];

export function eraVeil(t: number, reduced: boolean, extra: number[] = []): number {
  const half = reduced ? 0.45 : 1.25;
  const hold = reduced ? 0.12 : 0.22;
  let v = 0;
  const bounds = [...ERAS.slice(1).map((e) => e.start), ...extra];
  for (const b of bounds) {
    const d = Math.abs(t - b);
    if (d >= half) continue;
    const k = d <= hold ? 1 : 1 - (d - hold) / (half - hold);
    v = Math.max(v, k * k * (3 - 2 * k));
  }
  return v;
}
