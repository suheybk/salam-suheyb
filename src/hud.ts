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

// ---------- subtitles (lower third, translucent band) ----------
export function subtitle(text: string, ms = 2200, cls = ''): void {
  const line = h('p', { class: `sub ${cls}`.trim() }, text);
  subs.append(line);
  while (subs.children.length > 4) {
    const old = subs.firstElementChild as HTMLElement;
    if (import.meta.env.DEV && !old.classList.contains('out')) {
      const w = window as unknown as { __subEvicted?: string[] };
      (w.__subEvicted ??= []).push(old.textContent || '');
    }
    old.remove();
  }
  if (import.meta.env.DEV) {
    const w = window as unknown as { __subShown?: string[] };
    (w.__subShown ??= []).push(text);
  }
  const timer: SubTimer = { line, left: ms, since: performance.now(), id: 0 };
  subTimers.add(timer);
  if (!subsPaused) arm(timer);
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
    window.setTimeout(() => s.line.remove(), 300);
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
  subs.replaceChildren();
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
