/**
 * In-game DOM layer: dial (counter), year indicator, caught tally, captions, hint, small cards,
 * era title cards, the name inside a magnified drop, the turn of 123 into 2:3.
 *
 * Layout (see layout.ts): the HUD band at the top and, while they show, the era title card and the
 * pause note are reserved: drops emerge only below them. Captions live in a band over the water,
 * just under the shoreline, at most two at a time.
 */
import { CARD_MS, ERAS, RAIN_SECONDS } from './config';
import { dropDesc, dropName, dropWhen, type Drop } from './data';
import { $, h, isReduced, ltr, svg } from './dom';
import { t } from './i18n';
import { safeInsets, setHudBottom, setReserve, setSafeInsets, topTarget } from './layout';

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
let pauseEl: HTMLElement;
let mini: HTMLElement;
let tally: HTMLElement;
let tallyN: HTMLElement;
let probe: HTMLElement;
let miniTimer = 0;
let stageGround = 0;

/** a small drop, drawn once, used by the tally (gold line work) */
function dropGlyph(cls: string): SVGElement {
  return svg(
    'svg',
    { viewBox: '0 0 24 24', class: cls, 'aria-hidden': 'true' },
    svg('path', { d: 'M12 2.8c3.6 4.6 6.4 8.4 6.4 11.6a6.4 6.4 0 01-12.8 0C5.6 11.2 8.4 7.4 12 2.8z' }),
    svg('path', { d: 'M9.2 14.6a3 3 0 002.6 2.9', class: 'glint' }),
  );
}

export function initHud(): void {
  dial = $('#dial');
  ring = svg('circle', { cx: 50, cy: 50, r: R, class: 'dial-ring', 'stroke-dasharray': CIRC.toFixed(2), 'stroke-dashoffset': '0' });
  const ticks: SVGElement[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    ticks.push(svg('line', { x1: 50 + Math.cos(a) * 38.5, y1: 50 + Math.sin(a) * 38.5, x2: 50 + Math.cos(a) * (i % 3 ? 40 : 41), y2: 50 + Math.sin(a) * (i % 3 ? 40 : 41), class: 'dial-tick' }));
  }
  const face = svg(
    'svg',
    { viewBox: '0 0 100 100', class: 'dial-svg', 'aria-hidden': 'true' },
    svg('circle', { cx: 50, cy: 50, r: 48, class: 'dial-face' }),
    svg('circle', { cx: 50, cy: 50, r: 49.2, class: 'dial-rim' }),
    svg('circle', { cx: 50, cy: 50, r: R, class: 'dial-track' }),
    ...ticks,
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
  pauseEl = h('p', { class: 'pause-note', 'aria-live': 'polite' });
  tallyN = h('span', { class: 'tally-n' });
  tally = h('div', { class: 'tally', 'aria-hidden': 'true' }, dropGlyph('tally-ico'), tallyN);
  probe = h('div', { class: 'safe-probe', 'aria-hidden': 'true' });
  const bars = h('div', { class: 'letterbox-bars', 'aria-hidden': 'true' }, h('span', { class: 'lb-top' }), h('span', { class: 'lb-bottom' }));
  app.insertBefore(bars, $('.topbar'));
  app.insertBefore(eraEl, subs);
  app.insertBefore(lastEl, subs);
  app.insertBefore(label, subs);
  app.insertBefore(pauseEl, subs);
  app.insertBefore(tally, subs);
  app.append(probe);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hideMini();
  });
  window.addEventListener('resize', measure);
  window.visualViewport?.addEventListener('resize', measure);
  measure();
}

/** the HUD band and the safe area, for the layout */
function measure(): void {
  const p = probe.getBoundingClientRect();
  setSafeInsets({ t: p.top, l: p.left, r: Math.max(0, window.innerWidth - p.right), b: Math.max(0, window.innerHeight - p.bottom) });
  // the dial's resting box (it is display:none outside the game): safe top + 8 + 92
  setHudBottom(p.top + 8 + 92 + 12);
}

/** the rain engine reports the shoreline; captions sit just under it */
export function setStage(ground: number): void {
  stageGround = ground;
  if (subs) subs.style.top = Math.round(ground + 8) + 'px';
  if (hint) hint.style.top = Math.round(ground + 10) + 'px';
  if (lastEl) lastEl.style.top = Math.round(ground + 8) + 'px';
}

export function showHud(on: boolean): void {
  document.body.classList.toggle('in-game', on);
  if (on) measure();
}

export function setDial(remaining: number): void {
  dialText.replaceChildren(ltr(String(remaining)));
  dial.setAttribute('aria-label', t('rain.timeLeft', { n: remaining }));
}

export function setRing(fraction: number): void {
  ring.setAttribute('stroke-dashoffset', (CIRC * (1 - Math.max(0, Math.min(1, fraction)))).toFixed(2));
}

// ---------- caught tally, beside the dial ----------
export function setTally(n: number): void {
  if (!tally) return;
  tallyN.replaceChildren(ltr(String(n)));
  tally.classList.toggle('on', n > 0);
  if (n > 0 && !isReduced()) {
    tally.classList.remove('bump');
    void tally.offsetWidth;
    tally.classList.add('bump');
  }
}

// ---------- the caught name rises in gold from where it was touched ----------
const rising: HTMLElement[] = [];
export function catchName(text: string, x: number, y: number, gold = true): void {
  const el = h('div', { class: `catch-name${gold ? '' : ' grey'}${isReduced() ? ' still' : ''}`, 'aria-hidden': 'true' }, text);
  $('#app').append(el);
  rising.push(el);
  while (rising.length > 2) rising.shift()!.remove();
  const w = el.offsetWidth;
  const hh = el.offsetHeight;
  const left = Math.max(14, Math.min(window.innerWidth - w - 14, x - w / 2));
  // it rises ~44 px: it starts low enough never to reach the HUD band (or the title card)
  const top = Math.max(topTarget() + 50, Math.min(y - hh - 26, (stageGround || window.innerHeight) - hh - 6));
  el.style.left = Math.round(left) + 'px';
  el.style.top = Math.round(top) + 'px';
  window.setTimeout(() => {
    el.remove();
    const i = rising.indexOf(el);
    if (i >= 0) rising.splice(i, 1);
  }, 1500);
}

// ---------- year indicator: Gregorian + Hijri ----------
function hijriYear(gregorianFraction: number): number {
  const jd = 2451545 + (gregorianFraction - 2000) * 365.2425;
  return Math.floor((jd - 1948439.5) / 354.36707) + 1;
}

/** the Hijri label with its number (or range) isolated left-to-right, so it reads the same in RTL */
function hijriNode(y: string): HTMLElement {
  const tpl = t('rain.hijri', { y: '\u0000' });
  const [a, b = ''] = tpl.split('\u0000');
  return h('span', {}, a, ltr(y), b);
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
  yearH.replaceChildren(hijriNode(String(hy)));
  $('#year').setAttribute('aria-label', t('rain.yearLabel', { g, h: hy }));
}

export function resetYear(): void {
  lastYear = '';
}

// ---------- captions: film subtitles over the water, just under the shoreline ----------
// Names enter one at a time with a calm rhythm (at least CAPTION_GAP apart); at most two stand at
// once, the oldest bowing out first. Nothing is dropped unless names pile up.
const CAPTION_GAP = 620;
const MAX_LINES = 2;
const pending: { text: string; ms: number; cls: string }[] = [];
let lastCaption = -1e9;
let pumpTimer = 0;

export function subtitle(text: string, ms = 2200, cls = ''): void {
  pending.push({ text, ms, cls });
  while (pending.length > 3) {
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
  // the last drop's line has the water to itself
  if (lastEl?.classList.contains('on')) {
    pending.length = 0;
    return;
  }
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
  setHint(false);
  const line = h('p', { class: `sub ${cls}`.trim() }, h('span', { class: 'sub-text' }, text));
  subs.append(line);
  const standing = [...subs.children].filter((c) => !c.classList.contains('out')) as HTMLElement[];
  for (let i = 0; i < standing.length - MAX_LINES; i++) retire(standing[i], true);
  while (subs.children.length > MAX_LINES + 2) subs.firstElementChild?.remove();
  layoutLowerThird();
  if (import.meta.env.DEV) {
    const w = window as unknown as { __subShown?: string[] };
    (w.__subShown ??= []).push(text);
  }
  const timer: SubTimer = { line, left: ms, since: performance.now(), id: 0 };
  subTimers.add(timer);
  arm(timer);
}

function retire(line: HTMLElement, now = false): void {
  for (const s of subTimers)
    if (s.line === line) {
      window.clearTimeout(s.id);
      subTimers.delete(s);
    }
  if (now) {
    line.remove();
    return;
  }
  line.classList.add('out');
  window.setTimeout(() => line.remove(), 650);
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
  s.id = window.setTimeout(() => retire(s.line), s.left);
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

/** "paused, release to continue": just under the dial; the band it takes is reserved */
export function setPausedNote(on: boolean): void {
  pauseEl.textContent = on ? t('rain.paused') : '';
  pauseEl.classList.toggle('on', on);
  if (on) dismissEraCard();
  updateReserve();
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
  dismissEraCard();
  pauseEl?.classList.remove('on');
  for (const r of rising.splice(0)) r.remove();
  setTally(0);
  updateReserve();
}

// ---------- era title cards: once per era, about three seconds, then gone ----------
let eraEl: HTMLElement | null = null;
let eraTimer = 0;
let eraGone = 0;

/** "Roots, 1987–2009" → ["Roots", "1987–2009"]; titles without years stay whole. */
function splitEra(s: string): [string, string] {
  const m = /^(.*?)[,،、]\s*([^,،、]*\d[^,،、]*)$/.exec(s);
  return m ? [m[1].trim(), m[2].trim()] : [s, ''];
}

/** a number range "1443–1447" kept in reading order in every direction */
function rangeText(a: number, b: number): string {
  return a === b ? String(a) : `${a}–${b}`;
}

/**
 * The era's title card. `into`: game seconds since the era began; a card is only shown at the
 * very start of its era (a session that starts mid-era, or comes back from a pause, skips it).
 */
export function eraCard(index: number, into = 0): void {
  const era = ERAS[index];
  if (!eraEl || !era || era.id === 'son' || into > 1.2) return; // the last drop has its own line
  if (document.body.classList.contains('loupe') || pauseEl.classList.contains('on')) return;
  const [title, years] = splitEra(t(`era.${era.id}`));
  const h0 = hijriYear(era.years[0]);
  const h1 = hijriYear(era.years[1] - 0.01);
  eraEl.replaceChildren(
    h('span', { class: 'era-kicker', 'aria-hidden': 'true' }),
    h('span', { class: 'era-title' }, title),
    ...(years ? [h('span', { class: 'era-years' }, ltr(years))] : []),
    h('span', { class: 'era-hijri' }, hijriNode(rangeText(h0, h1))),
  );
  window.clearTimeout(eraTimer);
  window.clearTimeout(eraGone);
  eraEl.classList.remove('on', 'shown');
  eraEl.classList.add('shown');
  void eraEl.offsetWidth; // restart the transition
  eraEl.classList.add('on');
  updateReserve();
  eraTimer = window.setTimeout(() => {
    eraEl?.classList.remove('on');
    eraGone = window.setTimeout(dismissEraCard, 650);
  }, 3000);
}

/** the card leaves at once and for good (pause, magnifier, the last drop, a new screen) */
function dismissEraCard(): void {
  window.clearTimeout(eraTimer);
  window.clearTimeout(eraGone);
  eraEl?.classList.remove('on', 'shown');
  updateReserve();
}

/** the reserved band below the HUD: the era card or the pause note, whichever shows */
function updateReserve(): void {
  let bottom = 0;
  if (eraEl?.classList.contains('shown')) bottom = Math.max(bottom, eraEl.getBoundingClientRect().bottom + 10);
  if (pauseEl?.classList.contains('on')) bottom = Math.max(bottom, pauseEl.getBoundingClientRect().bottom + 12);
  setReserve(document.body.classList.contains('in-game') ? bottom : 0);
}

// ---------- the name inside a magnified drop ----------
let label: HTMLElement | null = null;
let labelText = '';
let measureEl: HTMLElement | null = null;
const radiusCache = new Map<string, number>();

/** Smallest body radius (px) whose inner circle holds the name, capped for small screens. */
export function measureDropLabel(text: string): number {
  const key = `${document.documentElement.lang}|${text}`;
  const hit = radiusCache.get(key);
  if (hit) return hit;
  if (!measureEl) {
    measureEl = h('div', { class: 'loupe-name measure', 'aria-hidden': 'true' });
    document.body.append(measureEl);
    // measure whole words: the drop grows until no word has to break
    measureEl.style.overflowWrap = 'normal';
  }
  measureEl.textContent = text;
  const max = Math.max(64, Math.min(112, window.innerWidth * 0.29));
  let r = 52;
  for (; r < max; r += 4) {
    measureEl.style.width = Math.round(r * 1.3) + 'px';
    if (measureEl.scrollHeight <= r * 1.1 && measureEl.scrollWidth <= r * 1.3 + 1) break;
  }
  radiusCache.set(key, r);
  return r;
}

/**
 * The name is set in the glass from the first moment: laid out at the lens's full size and scaled
 * with it, so it visibly grows with the lens.
 */
export function setDropLabel(text: string | null, x: number, y: number, r: number, k: number, full = r): void {
  if (!label) return;
  const vis = text ? Math.max(0, Math.min(1, (k - 0.05) / 0.25)) : 0;
  const on = vis > 0;
  if (on !== document.body.classList.contains('loupe')) {
    document.body.classList.toggle('loupe', on);
    if (on) dismissEraCard();
  }
  if (!text || !on) {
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
  const w = Math.round(full * 1.3);
  const s = Math.max(0.3, Math.min(1, r / Math.max(1, full)));
  label.style.width = w + 'px';
  label.style.transform = `translate(${(x - w / 2).toFixed(1)}px, ${(y + r * 0.04).toFixed(1)}px) translateY(-50%) scale(${s.toFixed(3)})`;
  label.style.opacity = vis.toFixed(3);
}

// ---------- the last drop's line: it has the water to itself ----------
let lastEl: HTMLElement | null = null;
let lastTimer = 0;
export function lastLine(text: string, ms: number): void {
  if (!lastEl) return;
  lastEl.textContent = text;
  lastEl.classList.add('on');
  dismissEraCard();
  pending.length = 0;
  for (const el of [...subs.children] as HTMLElement[]) if (!el.classList.contains('out')) retire(el);
  window.clearTimeout(lastTimer);
  lastTimer = window.setTimeout(() => lastEl?.classList.remove('on'), ms);
}

/**
 * Lower third. Captions stack downward from the shoreline; they never run past the bottom of the
 * screen: when space is short the oldest leaves at once, and a lone caption that is still too
 * tall turns compact.
 */
function layoutLowerThird(): void {
  if (!subs || !document.body.classList.contains('in-game')) return;
  const limit = window.innerHeight - 10 - safeInsets().b;
  const standing = () => [...subs.children].filter((c) => !c.classList.contains('out')) as HTMLElement[];
  const bottomOf = () => subs.getBoundingClientRect().bottom;
  if (bottomOf() > limit) for (const el of [...subs.children] as HTMLElement[]) if (el.classList.contains('out')) el.remove();
  let lines = standing();
  while (lines.length > 1 && bottomOf() > limit) {
    retire(lines[0], true);
    lines = standing();
  }
  if (lines.length === 1) lines[0].classList.toggle('compact', bottomOf() > limit);
}

// ---------- letterbox for the turn at 0 ----------
export function letterbox(on: boolean): void {
  document.body.classList.toggle('letterbox', on);
}

/** the first seconds' hint, over the water where the captions will be */
export function setHint(on: boolean): void {
  if (on && subs.children.length) on = false;
  if (on === hint.classList.contains('on')) return;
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
  const desc = dropDesc(d);
  // the year is not repeated when the note already says it ("1998, HTML ile")
  if (when && !(desc && desc.includes(when))) parts.push(h('p', { class: 'card-when' }, when));
  if (desc) parts.push(h('p', { class: 'card-desc' }, desc));
  if (d.type === 'grey') parts.push(h('p', { class: 'card-grey' }, t('card.grey')));
  if (d.url && opts.link !== false) parts.push(h('a', { class: 'card-link', href: d.url, target: '_blank', rel: 'noopener' }, t('card.open')));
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

// ---------- 123 → "123 sn" → "2 dk 3 sn" → 2:3, as one morph of the numerals ----------
const fineHover = () => !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

/**
 * The digits 2 and 3 stay on stage throughout; the "1", the units and the colon open and close
 * around them, so the number reshapes itself instead of being swapped. Needs the localized
 * patterns to put minutes before seconds; any other order falls back to calm cross-fades.
 */
function buildMorph(): { el: HTMLElement; stage: (n: 1 | 2 | 3) => void } | null {
  const sec = t('transform.seconds', { n: '\u0001' }).split('\u0001');
  const ms = t('transform.minSec', { m: '\u0001', s: '\u0002' });
  const iM = ms.indexOf('\u0001');
  const iS = ms.indexOf('\u0002');
  if (sec.length !== 2 || iM < 0 || iS < iM) return null;
  const preMS = ms.slice(0, iM);
  const mid = ms.slice(iM + 1, iS);
  const postMS = ms.slice(iS + 1);
  // the glyphs are drawn from data-t (CSS ::before), so the element's text is always exactly
  // what is read at that stage: "123 sn", then "2 dk 3 sn", then "2:3"
  const segs: HTMLElement[] = [];
  const seg = (text: string, stages: number[], cls = '') => {
    const s = h('span', { class: `seg ${stages.map((n) => 'u' + n).join(' ')} ${cls}`.trim(), 'data-t': text, 'aria-hidden': 'true' });
    segs.push(s);
    return s;
  };
  const keep = (text: string) => h('span', { class: 'digit', 'data-t': text, 'aria-hidden': 'true' });
  const said = h('span', { class: 'visually-hidden' });
  const texts: Record<number, string> = { 1: t('transform.seconds', { n: 123 }), 2: t('transform.minSec', { m: 2, s: 3 }), 3: '2:3' };
  const parts = [
    sec[0] ? seg(sec[0], [1]) : null,
    preMS ? seg(preMS, [2]) : null,
    seg('1', [1], 'num'),
    keep('2'),
    mid ? seg(mid, [2]) : null,
    seg(':', [3], 'colon'),
    keep('3'),
    ...(sec[1] === postMS ? [sec[1] ? seg(sec[1], [1, 2]) : null] : [sec[1] ? seg(sec[1], [1]) : null, postMS ? seg(postMS, [2]) : null]),
  ].filter(Boolean) as HTMLElement[];
  const el = h('bdi', { dir: 'ltr', class: 'morph s1' }, said, ...parts);
  return {
    el,
    stage(n) {
      said.textContent = texts[n];
      el.classList.remove('s1', 's2', 's3');
      el.classList.add('s' + n);
      // each opening segment gets its own measured width, so the digits glide instead of jumping
      // generous: the dial's type is still growing while this is measured (max-width, so no gap)
      for (const s of segs) s.style.setProperty('--w', Math.ceil(s.scrollWidth * 1.8 + 6) + 'px');
    },
  };
}

export function transform(onReady: () => void): void {
  hideMini();
  setHint(false);
  setRing(0);
  dismissEraCard();
  document.body.classList.add('transforming');
  dial.classList.add('center');
  const finish = () => {
    dialText.replaceChildren(ltr('2:3', 'two-three'));
    dial.classList.add('ready');
    dialTap.textContent = fineHover() ? t('transform.click') : t('transform.tap');
    dial.setAttribute('role', 'button');
    dial.setAttribute('tabindex', '0');
    dial.setAttribute('aria-label', t('transform.label'));
    onReady();
    dial.focus({ preventScroll: true });
  };
  if (isReduced()) return finish();
  const m = buildMorph();
  if (!m) {
    const step = (text: string) => {
      dialText.classList.add('swap');
      window.setTimeout(() => {
        dialText.replaceChildren(ltr(text));
        dialText.classList.remove('swap');
      }, 220);
    };
    step(t('transform.seconds', { n: 123 }));
    window.setTimeout(() => step(t('transform.minSec', { m: 2, s: 3 })), 950);
    window.setTimeout(finish, 2000);
    return;
  }
  dialText.replaceChildren(m.el);
  m.stage(1);
  window.setTimeout(() => m.stage(2), 1000);
  window.setTimeout(() => {
    m.stage(3);
    dial.classList.add('grown');
  }, 1900);
  window.setTimeout(finish, 2650);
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

/** where the 2:3 stands, so the verse card can carry it in */
export function dialRect(): DOMRect | null {
  return dial.classList.contains('ready') ? (dialText.querySelector('.two-three') ?? dialText).getBoundingClientRect() : null;
}

export function resetDial(): void {
  document.body.classList.remove('transforming');
  dial.classList.remove('center', 'ready', 'grown');
  dial.removeAttribute('tabindex');
  dial.setAttribute('role', 'timer');
  dialTap.textContent = '';
  setDial(RAIN_SECONDS);
  setRing(1);
}
