export const RAIN_SECONDS = 123;

export type EraId = 'kokler' | 'atolye' | 'urunler' | 'saganak' | 'bulusmalar' | 'son';
export type DropType = 'blue' | 'grey' | 'big' | 'last';

export interface Era {
  id: EraId;
  /** elapsed seconds [start, end); counter shows 123 - floor(elapsed) */
  start: number;
  end: number;
  /** fractional Gregorian years shown by the year indicator across the era */
  years: [number, number];
  sky: [string, string, string];
}

// Counter 123–106 ⇒ elapsed 0–18, 105–84 ⇒ 18–40, 83–46 ⇒ 40–78, 45–18 ⇒ 78–106, 17–6 ⇒ 106–118, 5–0 ⇒ 118–123.
export const ERAS: Era[] = [
  { id: 'kokler', start: 0, end: 18, years: [1987.0, 2009.99], sky: ['#16223f', '#5b4a63', '#c89262'] },
  { id: 'atolye', start: 18, end: 40, years: [2010.0, 2022.4], sky: ['#1d3560', '#4f6d93', '#a9b9c9'] },
  { id: 'urunler', start: 40, end: 78, years: [2022.4, 2026.0], sky: ['#1e1a30', '#4a3448', '#8a5a36'] },
  { id: 'saganak', start: 78, end: 106, years: [2026.0, 2026.85], sky: ['#050a18', '#0d1730', '#1f2c50'] },
  { id: 'bulusmalar', start: 106, end: 118, years: [2026.85, 2027.1], sky: ['#120b26', '#2e1a40', '#5a3350'] },
  { id: 'son', start: 118, end: 123, years: [2027.1, 2027.1], sky: ['#0b1730', '#1a2c4e', '#33476b'] },
];

/** Fall durations in seconds (grey ≥ 3× faster than blue). */
export const FALL: Record<DropType, number> = { blue: 5.75, grey: 1.8, big: 7, last: 7 };
/** Featured drops fall 25% slower and are 30% larger. */
export const FEATURED_SPEED = 0.75;
export const FEATURED_SCALE = 1.3;
export const MAX_FEATURED = 12;

export const MIN_HIT = 56; // px, hit box side
export const SEED = 0x2a3; // fixed PRNG seed: everyone sees the same rain
export const CARD_MS = 4000;
export const HINT_SECONDS = 5;
export const ERA_FADE = 2.5; // seconds of cross-fade between era skies
export const SCENE_SECONDS = 2;
/** missed-drop subtitles stay at least this long (ms) */
export const SUBTITLE_MS = 3400;

export const COLORS = {
  paper: '#f1e8d4',
  paperDeep: '#e8dcc1',
  ink: '#1c1610',
  gold: '#b08332',
  goldDeep: '#8a6420',
  crimson: '#7a1f15',
  navy: '#0f1b33',
};
