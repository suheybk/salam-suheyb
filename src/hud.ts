/** In-game DOM layer: dial (counter), year indicator, subtitles, hint, small cards. */
import { CARD_MS, ERAS, RAIN_SECONDS } from './config';
import { dropDesc, dropName, dropWhen, type Drop } from './data';
import { $, h, isReduced, ltr, svg } from './dom';
import { t } from './i18n';

const R = 44;
const CIRC = 2 * Math.PI * R;

let dial: HTMLElement;
let dialText: HTMLElement;
let dialTap: HTMLElement;
let ring: SVGElement;
let yearG: HTMLElement;
let yearH: HTMLElement;
let subs: HTMLElement;
let hint: HTMLElement;
let mini: HTMLElement;
let miniTimer = 0;

export function initHud(): void {
  dial = $('#dial');
  ring = svg('circle', { cx: 50, cy: 50, r: R, class: 'dial-ring', 'stroke-dasharray': CIRC.toFixed(2), 'stroke-dashoffset': '0' });
  const face = svg(
    'svg',
    { viewBox: '0 0 100 100', class: 'dial-svg', 'aria-hidden': 'true' },
    svg('circle', { cx: 50, cy: 50, r: 48, class: 'dial-face' }),
    svg('circle', { cx: 50, cy: 50, r: R, class: 'dial-track' }),
    ring,
  );
  dialText = h('span', { class: 'dial-text' }, ltr(String(RAIN_SECONDS)));
  dialTap = h('span', { class: 'dial-tap', 'aria-hidden': 'true' });
  dial.replaceChildren(face, dialText, dialTap);
  yearG = $('#year-g');
  yearH = $('#year-h');
  subs = $('#subs');
  hint = $('#hint');
  mini = $('#mini');
  const app = $('#app');
  eraEl = h('div', { class: 'era-card', 'aria-hidden': 'true' });
  label = h('div', { class: 'loupe-name', 'aria-hidden': 'true', hidden: true });
  lastEl = h('p', { class: 'last-line', 'aria-live': 'polite' });
  const bars = h('div', { class: 'letterbox-bars', 'aria-hidden': 'true' }, h('span', { class: 'lb-top' }), h('span', { class: 'lb-bottom' }));
  app.insertBefore(bars, $('.topbar'));
  app.insertBefore(eraEl, subs);
  app.insertBefore(lastEl, subs);
  app.insertBefore(label, subs);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideMini();
  });
}

export function showHud(on: boolean): void {
  document.body.classList.toggle('in-game', on);
}

export function setDial(remaining: number): void {
  dialText.replaceChildren(ltr(String(remaining)));
  dial.setAttribute('aria-label', t('rain.timeLeft', { n: remaining }));
}

export function setRing(fraction: number): void {
  ring.setAttribute('stroke-dashoffset', (CIRC * (1 - Math.max(0, Math.min(1, fraction)))).toFixed(2));
}

// ---------- year indicator: Gregorian + Hijri ----------
function hijriYear(gregorianFraction: number): number {
  const jd = 2451545 + (gregorianFraction - 2000) * 365.2425;
  return Math.floor((jd - 1948439.5) / 354.36707) + 1;
}

let lastYear = '';
export function setYear(elapsed: number): void {
  let i = ERAS.length - 1;
  while (i > 0 && elapsed < ERAS[i].start) i--;
  const era = ERAS[i];
  const k = Math.max(0, Math.min(1, (elapsed - era.start) / (era.end - era.start)));
  const y = era.years[0] + (era.years[1] - era.years[0]) * k;
  const g = Math.floor(y);
  const hy = hijriYear(y);
  const key = `${g}/${hy}`;
  if (key === lastYear) return;
  lastYear = key;
  yearG.replaceChildren(ltr(String(g)));
  yearH.replaceChildren(ltr(t('rain.hijri', { y: hy })));
  $('#year').setAttribute('aria-label', t('rain.yearLabel', { g, h: hy }));
}

export function resetYear(): void {
  lastYear = '';
}

// ---------- subtitles: film captions in the lower third ----------
// Captions enter one at a time with a calm rhythm (at least CAPTION_GAP apart); at most three
// lines stand on screen, the oldest bowing out first. Nothing is dropped unless names pile up.
const CAPTION_GAP = 620;
const MAX_LINES = 3;
const pending: { text: string; ms: number; cls: string }[] = [];
let lastCaption = -1e9;
let pumpTimer = 0;

export function subtitle(text: string, ms = 2200, cls = ''): void {
  pending.push({ text, ms, cls });
  while (pending.length > 4) {
    const lost = pending.shift()!;
    if (import.meta.env.DEV) {
      const w = window as unknown as { __subEvicted?: string[] };
      (w.__subEvicted ??= []).push(lost.text);
    }
  }
  pump();
}

function pump(): void {
  window.clearTimeout(pumpTimer);
  if (subsPaused || !pending.length) return;
  const wait = lastCaption + CAPTION_GAP - performance.now();
  if (wait > 0) {
    pumpTimer = window.setTimeout(pump, wait);
    return;
  }
  const { text, ms, cls } = pending.shift()!;
  lastCaption = performance.now();
  showCaption(text, ms, cls);
  if (pending.length) pumpTimer = window.setTimeout(pump, CAPTION_GAP);
}

function showCaption(text: string, ms: number, cls: string): void {
  const line = h('p', { class: `sub ${cls}`.trim() }, h('span', { class: 'sub-text' }, text));
  subs.append(line);
  queueMicrotask(layoutLowerThird);
  const standing = [...subs.children].filter((c) => !c.classList.contains('out')) as HTMLElement[];
  for (let i = 0; i < standing.length - MAX_LINES; i++) retire(standing[i]);
  while (subs.children.length > MAX_LINES + 2) subs.firstElementChild?.remove();
  if (import.meta.env.DEV) {
    const w = window as unknown as { __subShown?: string[] };
    (w.__subShown ??= []).push(text);
  }
  const timer: SubTimer = { line, left: ms, since: performance.now(), id: 0 };
  subTimers.add(timer);
  arm(timer);
}

function retire(line: HTMLElement): void {
  for (const s of subTimers) if (s.line === line) {
    window.clearTimeout(s.id);
    subTimers.delete(s);
  }
  line.classList.add('out');
  window.setTimeout(() => line.remove(), 700);
}

// Subtitle timers pause with the rain (press-and-hold), so a name never expires while frozen.
interface SubTimer {
  line: HTMLElement;
  left: number;
  since: number;
  id: number;
}
const subTimers = new Set<SubTimer>();
let subsPaused = false;

function arm(s: SubTimer): void {
  s.since = performance.now();
  s.id = window.setTimeout(() => {
    subTimers.delete(s);
    s.line.classList.add('out');
    window.setTimeout(() => s.line.remove(), 700);
  }, s.left);
}

export function pauseSubtitles(on: boolean): void {
  if (on === subsPaused) return;
  subsPaused = on;
  for (const s of subTimers) {
    if (on) {
      window.clearTimeout(s.id);
      s.left = Math.max(0, s.left - (performance.now() - s.since));
    } else arm(s);
  }
  if (!on) pump();
  else window.clearTimeout(pumpTimer);
}

/** calm "paused — release to continue" note while a finger holds the rain */
export function setPausedNote(on: boolean): void {
  hint.textContent = on ? t('rain.paused') : '';
  hint.classList.toggle('on', on);
  hint.classList.toggle('paused', on);
}

export function clearSubtitles(): void {
  for (const s of subTimers) window.clearTimeout(s.id);
  subTimers.clear();
  subsPaused = false;
  pending.length = 0;
  window.clearTimeout(pumpTimer);
  subs.replaceChildren();
  lastEl?.classList.remove('on');
  window.clearTimeout(lastTimer);
  window.clearTimeout(eraTimer);
  eraEl?.classList.remove('on');
}

// ---------- era title cards ----------
let eraEl: HTMLElement | null = null;
let eraTimer = 0;

/** "Roots, 1987–2009" → ["Roots", "1987–2009"]; titles without years stay whole. */
function splitEra(s: string): [string, string] {
  const m = /^(.*?)[,،、]\s*([^,،、]*\d[^,،、]*)$/.exec(s);
  return m ? [m[1].trim(), m[2].trim()] : [s, ''];
}

export function eraCard(index: number): void {
  const era = ERAS[index];
  if (!eraEl || !era || era.id === 'son') return; // the last drop has its own line
  const [title, years] = splitEra(t(`era.${era.id}`));
  const h0 = hijriYear(era.years[0]);
  const h1 = hijriYear(era.years[1] - 0.01);
  const hijri = t('rain.hijri', { y: h0 === h1 ? String(h0) : `${h0}–${h1}` });
  eraEl.replaceChildren(
    h('span', { class: 'era-kicker', 'aria-hidden': 'true' }),
    h('span', { class: 'era-title' }, title),
    ...(years ? [h('span', { class: 'era-years' }, ltr(years))] : []),
    h('span', { class: 'era-hijri' }, hijri),
  );
  eraEl.classList.remove('on', 'yield');
  void eraEl.offsetWidth; // restart the transition
  eraEl.classList.add('on');
  layoutLowerThird();
  window.clearTimeout(eraTimer);
  eraTimer = window.setTimeout(() => eraEl?.classList.remove('on'), index === 0 ? 4200 : 3600);
}

// ---------- the name inside a magnified drop ----------
let label: HTMLElement | null = null;
let labelText = '';
let measure: HTMLElement | null = null;
const radiusCache = new Map<string, number>();

/** Smallest body radius (px) whose inner circle holds the name, capped for small screens. */
export function measureDropLabel(text: string): number {
  const key = `${document.documentElement.lang}|${text}`;
  const hit = radiusCache.get(key);
  if (hit) return hit;
  if (!measure) {
    measure = h('div', { class: 'loupe-name measure', 'aria-hidden': 'true' });
    document.body.append(measure);
    // measure whole words: the drop grows until no word has to break
    measure.style.overflowWrap = 'normal';
  }
  measure.textContent = text;
  const max = Math.max(64, Math.min(112, window.innerWidth * 0.29));
  let r = 50;
  for (; r < max; r += 4) {
    measure.style.width = Math.round(r * 1.24) + 'px';
    if (measure.scrollHeight <= r * 1.06 && measure.scrollWidth <= r * 1.24 + 1) break;
  }
  radiusCache.set(key, r);
  return r;
}

/**
 * The name rides inside the swelling drop from the first moment: laid out at the drop's full size
 * and scaled with it, so it is never a grown drop without a name.
 */
export function setDropLabel(text: string | null, x: number, y: number, r: number, k: number, full = r): void {
  if (!label) return;
  const vis = text ? Math.max(0, Math.min(1, (k - 0.04) / 0.2)) : 0;
  document.body.classList.toggle('loupe', vis > 0);
  if (!text || vis <= 0) {
    if (!label.hidden) label.hidden = true;
    return;
  }
  if (text !== labelText) {
    labelText = text;
    label.textContent = text;
    label.lang = document.documentElement.lang;
    // the page direction, so mixed names (Latin + Arabic punctuation) order correctly in RTL
    label.dir = document.documentElement.dir || 'ltr';
  }
  label.hidden = false;
  const w = Math.round(full * 1.24);
  const s = Math.max(0.3, Math.min(1, r / Math.max(1, full)));
  label.style.width = w + 'px';
  label.style.transform = `translate(${(x - w / 2).toFixed(1)}px, ${y.toFixed(1)}px) translateY(-50%) scale(${s.toFixed(3)})`;
  label.style.opacity = vis.toFixed(3);
}
// ---------- the last drop's line: a title of its own, above the lower third ----------
let lastEl: HTMLElement | null = null;
let lastTimer = 0;
export function lastLine(text: string, ms: number): void {
  if (!lastEl) return;
  lastEl.textContent = text;
  lastEl.classList.add('on');
  eraEl?.classList.remove('on');
  // names already standing in the lower third bow out, so the line has the stage to itself
  for (const el of [...subs.children] as HTMLElement[]) if (!el.classList.contains('out')) retire(el);
  window.clearTimeout(lastTimer);
  lastTimer = window.setTimeout(() => lastEl?.classList.remove('on'), ms);
  layoutLowerThird();
}

/**
 * Lower-third layout. The caption stack never rises into the HUD (dial, year, sound) or the last
 * drop's line: when space is short the oldest lines leave at once, and a lone caption that is
 * still too tall turns compact. The era card yields whenever captions would reach it.
 */
function layoutLowerThird(): void {
  if (!subs || !document.body.classList.contains('in-game')) return;
  const bottomOf = (el: Element | null) => {
    if (!el) return 0;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || +cs.opacity < 0.05) return 0;
    return el.getBoundingClientRect().bottom;
  };
  let limit = Math.max(bottomOf(dial), bottomOf($('#year')), bottomOf($('#sound'))) + 8;
  if (lastEl?.classList.contains('on')) limit = Math.max(limit, lastEl.getBoundingClientRect().bottom + 8);
  const standing = () => [...subs.children].filter((c) => !c.classList.contains('out')) as HTMLElement[];
  const topOf = () => Math.min(...[...subs.children].map((c) => c.getBoundingClientRect().top), Infinity);
  let lines = standing();
  // retiring lines still take space: on a short stage they leave at once
  if (topOf() < limit) for (const el of [...subs.children] as HTMLElement[]) if (el.classList.contains('out')) el.remove();
  while (lines.length > 1 && topOf() < limit) {
    const old = lines[0];
    for (const s of subTimers) if (s.line === old) {
      window.clearTimeout(s.id);
      subTimers.delete(s);
    }
    old.remove();
    lines = standing();
  }
  if (lines.length === 1) lines[0].classList.toggle('compact', topOf() < limit);
  // the last drop's line has the stage to itself: on a stage too short for both, the name gives way
  if (lines.length === 1 && lastEl?.classList.contains('on') && topOf() < limit) {
    for (const s of subTimers) if (s.line === lines[0]) {
      window.clearTimeout(s.id);
      subTimers.delete(s);
    }
    lines[0].remove();
  }
  if (eraEl?.classList.contains('on') && lines.length && topOf() < eraEl.getBoundingClientRect().bottom + 14) eraEl.classList.add('yield');
}
window.setInterval(layoutLowerThird, 250);
// ---------- letterbox for the turn at 0 ----------
export function letterbox(on: boolean): void {
  document.body.classList.toggle('letterbox', on);
}

export function setHint(on: boolean): void {
  if (hint.classList.contains('paused')) return;
  hint.textContent = on ? t('rain.hint') : '';
  hint.classList.toggle('on', on);
}

// ---------- cards ----------
export function cardContent(d: Drop, opts: { link?: boolean; image?: boolean } = {}): HTMLElement[] {
  const parts: HTMLElement[] = [];
  if (d.image && opts.image !== false) {
    // created only when the card opens, so the picture is never part of the first screen
    const img = h('img', { class: 'card-img', src: `/img/drops/${d.image}`, alt: '', decoding: 'async', width: '480', height: '252' }) as HTMLImageElement;
    img.addEventListener('error', () => img.remove());
    parts.push(img);
  }
  parts.push(h('h3', { class: 'card-name' }, dropName(d)));
  if (d.soon) parts.push(h('p', { class: 'card-soon' }, t('card.soon')));
  const when = dropWhen(d);
  if (when) parts.push(h('p', { class: 'card-when' }, when));
  const desc = dropDesc(d);
  if (desc) parts.push(h('p', { class: 'card-desc' }, desc));
  if (d.type === 'grey') parts.push(h('p', { class: 'card-grey' }, t('card.grey')));
  if (d.url && opts.link !== false)
    parts.push(h('a', { class: 'card-link', href: d.url, target: '_blank', rel: 'noopener' }, t('card.open')));
  return parts;
}

/** Small in-game card: the clock keeps running; closes after 4 s or on an outside tap. */
export function showMini(d: Drop, x: number, lakeTop: number): void {
  mini.replaceChildren(...cardContent(d, { image: false }));
  mini.hidden = false;
  const w = Math.min(280, window.innerWidth - 32);
  const left = Math.max(16, Math.min(window.innerWidth - w - 16, x - w / 2));
  mini.style.width = w + 'px';
  mini.style.left = left + 'px';
  mini.style.bottom = Math.max(8, window.innerHeight - lakeTop + 12) + 'px';
  mini.classList.toggle('still', isReduced());
  window.clearTimeout(miniTimer);
  miniTimer = window.setTimeout(hideMini, CARD_MS);
}

export function hideMini(): void {
  if (mini) mini.hidden = true;
  window.clearTimeout(miniTimer);
}

// ---------- 123 → "2 dk 3 sn" → 2:3 ----------
export function transform(onReady: () => void): void {
  hideMini();
  setHint(false);
  setRing(0);
  document.body.classList.add('transforming');
  dial.classList.add('center');
  const finish = () => {
    dialText.replaceChildren(ltr('2:3', 'two-three'));
    dial.classList.add('ready');
    dialTap.textContent = t('transform.tap');
    dial.setAttribute('role', 'button');
    dial.setAttribute('tabindex', '0');
    dial.setAttribute('aria-label', t('transform.label'));
    onReady();
    dial.focus({ preventScroll: true });
  };
  if (isReduced()) return finish();
  const step = (text: string) => {
    dialText.classList.add('swap');
    window.setTimeout(() => {
      dialText.replaceChildren(ltr(text));
      dialText.classList.remove('swap');
    }, 150);
  };
  step(t('transform.seconds', { n: 123 }));
  window.setTimeout(() => step(t('transform.minSec', { m: 2, s: 3 })), 900);
  window.setTimeout(finish, 1900);
}

export function onDialActivate(fn: () => void): void {
  const go = () => {
    if (dial.classList.contains('ready')) fn();
  };
  dial.addEventListener('click', go);
  dial.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      go();
    }
  });
}

export function resetDial(): void {
  document.body.classList.remove('transforming');
  dial.classList.remove('center', 'ready');
  dial.removeAttribute('tabindex');
  dial.setAttribute('role', 'timer');
  dialTap.textContent = '';
  setDial(RAIN_SECONDS);
  setRing(1);
}
