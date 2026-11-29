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
import { setHudBottom, setReserve, setSafeInsets, topTarget } from './layout';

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
let scrim: HTMLElement | null = null;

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
  scrim = h('div', { class: 'cap-scrim', 'aria-hidden': 'true' });
  coachEl = h('div', { class: 'coach', 'aria-hidden': 'true' }, h('span', { class: 'coach-ring' }), h('span', { class: 'coach-text' }));
  const bars = h('div', { class: 'letterbox-bars', 'aria-hidden': 'true' }, h('span', { class: 'lb-top' }), h('span', { class: 'lb-bottom' }));
  app.insertBefore(bars, $('.topbar'));
  app.insertBefore(scrim, subs);
  app.insertBefore(coachEl, subs);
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
  // the dial's resting box when it shows; otherwise its size from the stylesheet
  const r = dial.getBoundingClientRect();
  const y = $('#year').getBoundingClientRect();
  const dialBottom = r.height > 0 && !dial.classList.contains('center') ? r.bottom : p.top + 8 + (window.innerWidth >= 1100 && window.innerHeight >= 760 ? 100 : 80);
  setHudBottom(Math.max(dialBottom, y.height > 0 ? y.bottom : 0) + 12);
}

/** the rain engine reports the shoreline; captions sit just under it */
export function setStage(ground: number): void {
  stageGround = ground;
  if (subs) subs.style.top = Math.round(ground + 6) + 'px';
  if (hint) hint.style.top = Math.round(ground + 8) + 'px';
  if (lastEl) lastEl.style.top = Math.round(ground + 4) + 'px';
  if (scrim) scrim.style.top = Math.round(ground - 6) + 'px';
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

// ---------- caught tally, beside the dial: from 0, it counts every catch ----------
export function setTally(n: number): void {
  if (!tally) return;
  tallyN.replaceChildren(ltr(String(n)));
  tally.classList.add('on');
}

function bumpTally(): void {
  if (isReduced()) return;
  tally.classList.remove('bump');
  void tally.offsetWidth;
  tally.classList.add('bump');
}

/** a small gold drop flies from the catch to the tally, then the tally counts it */
export function catchToTally(n: number, x: number, y: number): void {
  const to = tally.getBoundingClientRect();
  if (isReduced() || !to.width || typeof HTMLElement.prototype.animate !== 'function') {
    setTally(n);
    return bumpTally();
  }
  const fly = h('span', { class: 'fly-drop', 'aria-hidden': 'true' }, dropGlyph('fly-ico') as unknown as Node);
  $('#app').append(fly);
  fly.style.left = Math.round(x - 9) + 'px';
  fly.style.top = Math.round(y - 12) + 'px';
  const dx = to.left + 18 - x;
  const dy = to.top + to.height / 2 - y;
  const a = fly.animate(
    [
      { transform: 'translate(0, 0) scale(1.2)', opacity: 1 },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 40}px) scale(1)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.6)`, opacity: 0.9 },
    ],
    { duration: 700, easing: 'cubic-bezier(0.4, 0, 0.3, 1)' },
  );
  a.onfinish = () => {
    fly.remove();
    setTally(n);
    bumpTally();
  };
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
  // it rises ~30 px: it starts low enough never to reach the HUD band (or the title card)
  const top = Math.max(topTarget() + 40, Math.min(y - hh - 30, (stageGround || window.innerHeight) - hh - 6));
  el.style.left = Math.round(left) + 'px';
  el.style.top = Math.round(top) + 'px';
  window.setTimeout(() => {
    el.remove();
    const i = rising.indexOf(el);
    if (i >= 0) rising.splice(i, 1);
  }, 2300);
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
// One line of centred serif text, no box: a soft scrim lies behind the band while a name shows.
// One name at a time, cross-dissolving; when names arrive faster than they can be read, two share
// the line with a middle dot rather than stacking up or being dropped.
const MIN_SHOW = 1300;
interface Cap {
  text: string;
  ms: number;
  cls: string;
}
const pending: Cap[] = [];
let current: HTMLElement | null = null;
let shownAt = 0;
let capLeft = 0;
let capTimer = 0;
let pumpTimer = 0;
let subsPaused = false;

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
  // the last drop's line has the water to itself
  if (lastEl?.classList.contains('on')) {
    pending.length = 0;
    return;
  }
  const wait = current ? shownAt + MIN_SHOW - performance.now() : 0;
  if (wait > 0) {
    pumpTimer = window.setTimeout(pump, wait);
    return;
  }
  // names piling up: two share one line
  const take = pending.length >= 2 ? pending.splice(0, 2) : pending.splice(0, 1);
  showCaption(take);
}

function showCaption(items: Cap[]): void {
  setHint(false);
  const parts: (Node | string)[] = [];
  items.forEach((c, i) => {
    if (i) parts.push(h('span', { class: 'sep', 'aria-hidden': 'true' }, ' · '));
    parts.push(h('span', { class: `name ${c.cls}`.trim() }, c.text));
  });
  const line = h('p', { class: 'sub' }, ...parts);
  if (current) fadeOut(current);
  subs.append(line);
  current = line;
  shownAt = performance.now();
  scrim?.classList.add('on');
  if (import.meta.env.DEV) {
    const w = window as unknown as { __subShown?: string[] };
    (w.__subShown ??= []).push(items.map((c) => c.text).join(' · '));
  }
  capLeft = Math.max(...items.map((c) => c.ms));
  armCap();
}

function fadeOut(line: HTMLElement): void {
  line.classList.add('out');
  window.setTimeout(() => line.remove(), 700);
}

function armCap(): void {
  window.clearTimeout(capTimer);
  const since = performance.now();
  const left = capLeft;
  capTimer = window.setTimeout(() => {
    if (current) fadeOut(current);
    current = null;
    scrim?.classList.remove('on');
    pump();
  }, left);
  capSince = since;
}
let capSince = 0;

export function pauseSubtitles(on: boolean): void {
  if (on === subsPaused) return;
  subsPaused = on;
  if (on) {
    window.clearTimeout(capTimer);
    window.clearTimeout(pumpTimer);
    if (current) capLeft = Math.max(300, capLeft - (performance.now() - capSince));
  } else {
    if (current) armCap();
    pump();
  }
}

/** "paused, release to continue": a faint single line under the dial; its band is reserved */
export function setPausedNote(on: boolean): void {
  pauseEl.textContent = on ? t('rain.paused') : '';
  pauseEl.classList.toggle('on', on);
  if (on) dismissEraCard();
  updateReserve();
}

export function clearSubtitles(): void {
  window.clearTimeout(capTimer);
  window.clearTimeout(pumpTimer);
  subsPaused = false;
  pending.length = 0;
  current = null;
  subs.replaceChildren();
  scrim?.classList.remove('on');
  lastEl?.classList.remove('on');
  window.clearTimeout(lastTimer);
  dismissEraCard();
  pauseEl?.classList.remove('on');
  for (const r of rising.splice(0)) r.remove();
  coach(null, 0, 0, 0);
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
  if (!eraEl || !era || into > 1.2) return;
  if (era.id === 'son') return sonCard();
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
  document.body.classList.add('titling');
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
  document.body.classList.remove('titling');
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

/** the name's type size: it grows with the viewport (at least 20 px on a desktop) */
function labelFont(): number {
  const w = window.innerWidth;
  return w >= 900 ? Math.min(26, Math.max(20, w * 0.0145)) : 18;
}
const fontCache = new Map<string, number>();

/**
 * Smallest lens radius (px) whose inner circle holds the name without breaking a word. If a word
 * is too long even for the largest lens, the type shrinks instead (never "Hüsnüddu / a").
 */
export function measureDropLabel(text: string): number {
  const key = `${document.documentElement.lang}|${window.innerWidth}|${text}`;
  const hit = radiusCache.get(key);
  if (hit) return hit;
  if (!measureEl) {
    measureEl = h('div', { class: 'loupe-name measure', 'aria-hidden': 'true' });
    document.body.append(measureEl);
  }
  measureEl.textContent = text;
  const desk = window.innerWidth >= 900;
  const max = desk ? Math.min(150, Math.max(96, window.innerWidth * 0.085)) : Math.max(64, Math.min(112, window.innerWidth * 0.29));
  let font = labelFont();
  let r = desk ? 70 : 52;
  const fits = (rr: number) => {
    measureEl!.style.width = Math.round(rr * 1.3) + 'px';
    return measureEl!.scrollHeight <= rr * 1.12 && measureEl!.scrollWidth <= rr * 1.3 + 1;
  };
  measureEl.style.fontSize = font + 'px';
  for (; r < max && !fits(r); r += 4);
  while (!fits(r) && font > 13) {
    font -= 1;
    measureEl.style.fontSize = font + 'px';
  }
  radiusCache.set(key, r);
  fontCache.set(text, font);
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
    label.style.fontSize = (fontCache.get(text) ?? labelFont()) + 'px';
  }
  label.hidden = false;
  const w = Math.round(full * 1.3);
  const s = Math.max(0.3, Math.min(1, r / Math.max(1, full)));
  label.style.width = w + 'px';
  label.style.transform = `translate(${(x - w / 2).toFixed(1)}px, ${(y + r * 0.04).toFixed(1)}px) translateY(-50%) scale(${s.toFixed(3)})`;
  label.style.opacity = vis.toFixed(3);
}

// ---------- the last era's card: "Son damla" and the closing line, on the water ----------
let lastEl: HTMLElement | null = null;
let lastTimer = 0;
function sonCard(): void {
  if (!lastEl) return;
  lastEl.replaceChildren(
    h('span', { class: 'era-kicker', 'aria-hidden': 'true' }),
    h('span', { class: 'son-title' }, t('era.son')),
    h('span', { class: 'son-line' }, t('rain.lastLine')),
  );
  lastEl.classList.add('on');
  dismissEraCard();
  pending.length = 0;
  if (current) fadeOut(current);
  current = null;
  window.clearTimeout(capTimer);
  scrim?.classList.add('on');
  window.clearTimeout(lastTimer);
  // it leaves the very last seconds to the drop alone
  lastTimer = window.setTimeout(() => {
    lastEl?.classList.remove('on');
    scrim?.classList.remove('on');
  }, 3600);
}

/** kept for callers: the closing line now arrives with the last era's card */
export function lastLine(): void {
  sonCard();
}

// ---------- first-time hints over a drop ----------
let coachEl: HTMLElement | null = null;
let coachKind = '';
const fineHover0 = () => !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
export function coach(kind: 'tap' | 'hold' | null, x: number, y: number, r: number): void {
  if (!coachEl) return;
  if (!kind) {
    if (coachKind) {
      coachKind = '';
      coachEl.classList.remove('on');
    }
    return;
  }
  if (kind !== coachKind) {
    coachKind = kind;
    const text = kind === 'tap' ? (fineHover0() ? t('transform.click') : t('transform.tap')) : fineHover0() ? t('rain.hoverHint') : t('rain.holdHint');
    (coachEl.querySelector('.coach-text') as HTMLElement).textContent = text;
    coachEl.classList.toggle('hold', kind === 'hold');
    coachEl.classList.add('on');
  }
  const ring = Math.max(56, r * 3.4);
  coachEl.style.setProperty('--ring', Math.round(ring) + 'px');
  coachEl.style.transform = `translate(${x.toFixed(1)}px, ${(y - r * 0.5).toFixed(1)}px)`;
  // the word under the ring stays on screen near the edges
  const tx = coachEl.querySelector('.coach-text') as HTMLElement;
  const half = tx.offsetWidth / 2;
  const shift = Math.min(0, window.innerWidth - 14 - (x + half)) + Math.max(0, 14 - (x - half));
  tx.style.marginLeft = shift.toFixed(1) + 'px';
}

// ---------- letterbox for the turn at 0 ----------
export function letterbox(on: boolean): void {
  document.body.classList.toggle('letterbox', on);
}

/** the first seconds' hint, over the water where the captions will be */
export function setHint(on: boolean): void {
  if (on && subs.children.length) on = false;
  if (on === hint.classList.contains('on')) return;
  // the text stays while it fades out: never an empty line on the water
  if (on) hint.textContent = t('rain.hint');
  hint.classList.toggle('on', on);
  scrim?.classList.toggle('on', on || !!current);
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
  coach(null, 0, 0, 0);
  document.body.classList.add('transforming');
  dial.classList.add('center');
  const finish = () => {
    dialText.replaceChildren(ltr('2:3', 'two-three'));
    dial.classList.add('ready');
    dialTap.textContent = fineHover() ? t('transform.click') : t('transform.tap');
    dialTap.classList.add('invite');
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
  dialTap.classList.remove('invite');
  setDial(RAIN_SECONDS);
  setRing(1);
}
