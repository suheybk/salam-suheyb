import raw from '../data/drops.json';
import { ERAS, FALL, FEATURED_SPEED, MAX_FEATURED, RAIN_SECONDS, SEED, type DropType, type EraId } from './config';
import { lang, t, tOpt, tOwn } from './i18n';

export interface Drop {
  id: string;
  type: DropType;
  era: EraId;
  order: number;
  name: string;
  year: number | null;
  url: string | null;
  featured: boolean;
  descKey: string | null;
  /** still blue, but the card shows a "coming soon" badge */
  soon?: boolean;
  scene?: string;
}

export interface Scheduled extends Drop {
  index: number;
  spawn: number; // elapsed seconds when it appears at the top
  fall: number; // seconds to reach the ground
  x: number; // 0..1 across the rain column
  isFeatured: boolean; // effective featured flag for this schedule
}

export const DROPS: Drop[] = (raw as { drops: Drop[] }).drops;

/** mulberry32 */
export function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let r = Math.imul(a ^ (a >>> 15), 1 | a);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 100000) / 100000;
}

/** Featured flags only count when 1..12 drops are marked ("hepsi öne çıkarsa hiçbiri çıkmaz"). */
export function featuredActive(): boolean {
  const n = DROPS.filter((d) => d.featured).length;
  return n > 0 && n <= MAX_FEATURED && n < DROPS.length;
}

export function fallTime(type: DropType, featured: boolean): number {
  return FALL[type] / (featured ? FEATURED_SPEED : 1);
}

/** Deterministic schedule: same rain for every player. */
export function buildSchedule(): Scheduled[] {
  const rnd = prng(SEED);
  const useFeatured = featuredActive();
  const out: Scheduled[] = [];
  for (const era of ERAS) {
    const inEra = DROPS.filter((d) => d.era === era.id).sort((a, b) => a.order - b.order);
    const ordered = inEra.filter((d) => d.type !== 'grey');
    const greys = inEra.filter((d) => d.type === 'grey');
    const span = era.end - era.start;
    // Featured drops get their own even spread across the era (in `order`), so that at most one is on
    // screen at a time; the rest spread evenly by `order` as usual.
    const feat = ordered.filter((d) => useFeatured && d.featured);
    const rest = ordered.filter((d) => !(useFeatured && d.featured));
    const slot = (d: Drop) => {
      const list = feat.includes(d) ? feat : rest;
      return era.start + ((list.indexOf(d) + 0.5) * span) / list.length;
    };
    ordered.forEach((d) => {
      const featured = useFeatured && d.featured;
      const fall = fallTime(d.type, featured);
      let spawn = d.type === 'last' ? RAIN_SECONDS - fall : slot(d);
      spawn = Math.min(spawn, RAIN_SECONDS - fall - 0.05);
      const x = featured ? 0.36 + rnd() * 0.28 : d.type === 'last' ? 0.5 : 0.08 + rnd() * 0.84;
      out.push({ ...d, index: 0, spawn, fall, x, isFeatured: featured });
    });
    greys.forEach((d) => {
      const fall = fallTime('grey', false);
      const spawn = era.start + rnd() * Math.max(0.1, span - fall);
      out.push({ ...d, index: 0, spawn, fall, x: 0.05 + rnd() * 0.9, isFeatured: false });
    });
  }
  out.sort((a, b) => a.spawn - b.spawn);
  // At most one featured drop on screen at a time: demote overlapping ones.
  let featuredUntil = -1;
  for (const d of out) {
    if (!d.isFeatured) continue;
    if (d.spawn < featuredUntil) {
      d.isFeatured = false;
      d.fall = fallTime(d.type, false);
      d.x = 0.08 + hash01(d.id) * 0.84;
    } else featuredUntil = d.spawn + d.fall;
  }
  out.forEach((d, i) => (d.index = i));
  return out;
}

/** drops.json names are Turkish; i18n may override per language (English override is the fallback elsewhere). */
export function dropName(d: Drop): string {
  const key = `drops.${d.id}.name`;
  return (lang().code === 'tr' ? tOwn(key) : tOpt(key)) ?? d.name;
}

export function dropDesc(d: Drop): string {
  return tOpt(d.descKey) ?? '';
}

export function dropWhen(d: Drop): string {
  return tOpt(`drops.${d.id}.when`) ?? (d.year ? String(d.year) : '');
}

export function eraName(id: EraId): string {
  return t(`era.${id}`);
}
