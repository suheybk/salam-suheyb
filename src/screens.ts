/** DOM screens: opening, verse, lake, support corner, contact form, thanks + treasure-hunt offer. */
import { post, sendInterest, sendPledge } from './api';
import { DROPS, dropName, eraName, featuredActive, type Drop } from './data';
import { ERAS } from './config';
import site from '../data/site.json';
import { $, h, ltr, svg } from './dom';
import { cardContent } from './hud';
import { corners, divider, icon } from './ornament';
import { lang, t, upper } from './i18n';
import { TANZIL_URL, VERSE_ARABIC } from './verse';
import { mountTurnstile, turnstileEnabled } from './turnstile';
import { isMuted, onRecitationEnd, playRecitation, recitationAvailable, stopRainBed } from './audio';

export type ScreenId = 'opening' | 'rain' | 'verse' | 'lake' | 'support' | 'form' | 'thanks';

export interface AppState {
  played: boolean;
  caught: Set<string>;
  pledges: Set<PledgeItem>;
  interests: Set<string>;
  submitted: boolean;
  formFromHunt: boolean;
  form: Record<string, string>;
  consent: boolean;
}

export interface Nav {
  go(id: ScreenId): void;
  start(): void;
  again(): void;
  skipToList(): void;
}

type PledgeItem = 'flight' | 'hotel' | 'tour' | 'gift';

const root = () => $('#screen');

function mount(cls: string, ...children: (Node | null | false)[]): HTMLElement {
  const panel = h('section', { class: `screen ${cls}` }, ...children);
  root().replaceChildren(panel);
  const focusable = panel.querySelector<HTMLElement>('h1, h2');
  if (focusable) {
    focusable.setAttribute('tabindex', '-1');
    focusable.focus({ preventScroll: true });
  }
  return panel;
}

// ---------- 1. opening ----------
export function opening(nav: Nav): void {
  mount(
    'opening scroll',
    h('div', { class: 'opening-inner' },
      h('p', { class: 'byline' }, t('opening.byline')),
      h('h1', { class: 'title' }, upper(t('opening.title'))),
      h('div', { class: 'rule', 'aria-hidden': 'true' }),
      h('p', { class: 'tagline' }, t('opening.tagline')),
      h('button', { class: 'btn primary big', type: 'button', onclick: () => nav.start() }, t('opening.start')),
      h('button', { class: 'linkish', type: 'button', onclick: () => nav.skipToList() }, t('opening.skip')),
    ),
  );
}

// ---------- 5. verse card: an illuminated page over the night lake ----------
/** the medallion that carries the 2:3 from the dial into the page */
function medallion(): HTMLElement {
  const ticks: SVGElement[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ticks.push(svg('line', { x1: (50 + Math.cos(a) * 41).toFixed(2), y1: (50 + Math.sin(a) * 41).toFixed(2), x2: (50 + Math.cos(a) * (i % 2 ? 43 : 44.5)).toFixed(2), y2: (50 + Math.sin(a) * (i % 2 ? 43 : 44.5)).toFixed(2), class: 'm-tick' }));
  }
  return h(
    'div',
    { class: 'medallion', 'aria-hidden': 'true' },
    svg('svg', { viewBox: '0 0 100 100' }, svg('circle', { cx: 50, cy: 50, r: 47, class: 'm-face' }), svg('circle', { cx: 50, cy: 50, r: 38.5, class: 'm-ring' }), ...ticks) as unknown as Node,
    ltr('2:3', 'm-text'),
  );
}

export function verse(nav: Nav, from: DOMRect | null = null): void {
  const listenBtn = h('button', { class: 'btn ghost small listen', type: 'button' }) as HTMLButtonElement;
  const listenLabel = h('span', {}, t('verse.listen'));
  listenBtn.append(icon('listen') as unknown as Node, listenLabel);
  const play = (force: boolean) => {
    void playRecitation(force).then((ok) => {
      if (ok) listenLabel.textContent = t('verse.replay');
    });
  };
  listenBtn.addEventListener('click', () => play(true));
  onRecitationEnd(() => (listenLabel.textContent = t('verse.replay')));
  const audioRow = h('div', { class: 'recite' }, listenBtn, h('span', { class: 'source' }, t('verse.reciter')));
  if (!recitationAvailable()) audioRow.hidden = true;
  const med = medallion();
  mount(
    'verse',
    h('article', { class: 'panel night card-verse scroll' },
      corners(),
      med,
      h('h2', { class: 'visually-hidden' }, t('verse.title')),
      h('p', { class: 'arabic', lang: 'ar', dir: 'rtl' }, VERSE_ARABIC),
      divider(),
      h('p', { class: 'meal' }, t('verse.translation')),
      h('p', { class: 'ref' }, refText()),
      audioRow,
      h('div', { class: 'sources' },
        h('p', { class: 'source' }, t('verse.source')),
        h('p', { class: 'source' }, h('a', { href: TANZIL_URL, target: '_blank', rel: 'noopener' }, t('verse.arabicSource'))),
      ),
      h('div', { class: 'actions single' }, h('button', { class: 'btn primary', type: 'button', onclick: () => nav.go('lake') }, t('verse.continue'))),
    ),
  );
  // the 2:3 that was tapped travels into the medallion (a short glide, then the page opens round it)
  const text = med.querySelector('.m-text') as HTMLElement | null;
  if (from && text && !document.body.classList.contains('reduced') && typeof text.animate === 'function') {
    const to = text.getBoundingClientRect();
    if (to.width > 0) {
      const dx = from.left + from.width / 2 - (to.left + to.width / 2);
      const dy = from.top + from.height / 2 - (to.top + to.height / 2);
      const s = Math.max(0.5, Math.min(3, from.height / Math.max(1, to.height)));
      text.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { transform: 'none' }], { duration: 750, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' });
    }
  }
  // the 2:3 tap that opened this card is the user gesture; play once unless sound is off
  if (!isMuted()) play(false);
  else stopRainBed(0.2);
  window.setTimeout(() => {
    if (!recitationAvailable()) audioRow.hidden = true;
  }, 1500);
}

/** "Bakara 2:3" with the 2:3 kept LTR in every direction. */
function refText(): HTMLElement {
  const s = t('verse.ref');
  const i = s.indexOf('2:3');
  if (i < 0) return h('span', {}, s);
  return h('span', {}, s.slice(0, i), ltr('2:3'), s.slice(i + 3));
}

// ---------- 6. lake: the drops resting on the water ----------
const canHover = () => !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

export function lake(nav: Nav, st: AppState): void {
  const total = DROPS.length;
  const order = (d: Drop) => ERAS.findIndex((e) => e.id === d.era) * 1000 + d.order;
  const feat = featuredActive();
  const list = [...DROPS].sort((a, b) => {
    if (feat && a.featured !== b.featured) return a.featured ? -1 : 1;
    return order(a) - order(b);
  });

  // Click/tap: one modal card at a time. Bottom sheet on phones, centred dialog on wide screens.
  const sheet = h('div', { class: 'sheet paper', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' });
  const backdrop = h('div', { class: 'backdrop', hidden: true }, sheet);
  const dialog = { open: false, btn: null as HTMLButtonElement | null };

  // Hover preview (mouse only): exists exactly while the pointer is over a drop and never takes the pointer.
  const peek = h('div', { class: 'peek paper', 'aria-hidden': 'true', hidden: true });
  let suppress: HTMLElement | null = null; // after closing the dialog: no preview until the pointer leaves
  const hidePeek = () => (peek.hidden = true);
  const showPeek = (d: Drop, btn: HTMLElement) => {
    if (dialog.open || suppress === btn) return;
    peek.replaceChildren(...cardContent(d, { link: false, image: false }));
    peek.hidden = false;
    const r = btn.getBoundingClientRect();
    const pw = Math.min(300, window.innerWidth - 24);
    peek.style.width = pw + 'px';
    peek.style.left = Math.max(12, Math.min(window.innerWidth - pw - 12, r.left + r.width / 2 - pw / 2)) + 'px';
    const ph = peek.offsetHeight;
    const below = r.bottom + 8;
    peek.style.top = (below + ph < window.innerHeight - 90 ? below : Math.max(12, r.top - ph - 8)) + 'px';
  };

  const close = () => {
    if (!dialog.open) return;
    dialog.open = false;
    backdrop.hidden = true;
    const b = dialog.btn;
    dialog.btn = null;
    if (b) {
      b.setAttribute('aria-expanded', 'false');
      suppress = b;
      b.focus({ preventScroll: true });
    }
  };
  const open = (d: Drop, btn: HTMLButtonElement) => {
    hidePeek();
    dialog.btn?.setAttribute('aria-expanded', 'false');
    const content = cardContent(d);
    content.find((el) => el.tagName === 'H3')?.setAttribute('id', 'sheet-title');
    const closeBtn = h('button', { class: 'btn small', type: 'button' }, t('card.close'));
    closeBtn.addEventListener('click', close);
    sheet.replaceChildren(h('div', { class: 'sheet-body' }, ...content), h('div', { class: 'sheet-actions' }, closeBtn));
    dialog.open = true;
    dialog.btn = btn;
    btn.setAttribute('aria-expanded', 'true');
    backdrop.hidden = false;
    closeBtn.focus({ preventScroll: true });
  };
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  const onKey = (e: KeyboardEvent) => {
    if (!dialog.open) return;
    if (e.key === 'Escape') close();
    else if (e.key === 'Tab') {
      // keep focus inside the dialog
      const f = [...sheet.querySelectorAll<HTMLElement>('a, button')];
      if (!f.length) return;
      const first = f[0];
      const last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    }
  };
  document.addEventListener('keydown', onKey);

  const groups: HTMLElement[] = [];
  let currentGroup: HTMLElement | null = null;
  let currentKey = '';
  for (const d of list) {
    const key = feat && d.featured ? 'featured' : d.era;
    if (key !== currentKey) {
      currentKey = key;
      currentGroup = h('ul', { class: 'drop-list' });
      groups.push(h('h3', { class: 'era-h' }, h('span', {}, key === 'featured' ? t('lake.featured') : eraName(d.era))), currentGroup);
    }
    const caught = st.caught.has(d.id);
    const status = st.played ? (caught ? t('lake.caught') : t('lake.missed')) : '';
    const btn = h(
      'button',
      {
        type: 'button',
        class: `drop-btn t-${d.type} ${st.played ? (caught ? 'caught' : 'missed') : 'listed'} ${feat && d.featured ? 'feat' : ''}`,
        'aria-expanded': 'false',
        'aria-haspopup': 'dialog',
      },
      h('span', { class: 'gem', 'aria-hidden': 'true' }, icon('drop', 'gem-ico') as unknown as Node),
      h('span', { class: 'drop-label' }, dropName(d)),
      status ? h('span', { class: 'visually-hidden' }, `, ${status}`) : null,
    ) as HTMLButtonElement;
    btn.addEventListener('click', () => open(d, btn));
    btn.addEventListener('pointerenter', (e) => {
      if ((e as PointerEvent).pointerType === 'mouse' && canHover()) showPeek(d, btn);
    });
    btn.addEventListener('pointerleave', () => {
      hidePeek();
      if (suppress === btn) suppress = null;
    });
    currentGroup!.append(h('li', {}, btn));
  }

  const scroller = h('div', { class: 'scroll lake-scroll' }, h('div', { class: 'lake-inner' }, ...groups));
  scroller.addEventListener('scroll', hidePeek, { passive: true });
  const legend = st.played
    ? h('p', { class: 'lake-legend', 'aria-hidden': 'true' },
        h('span', { class: 'lg caught' }, h('span', { class: 'gem' }, icon('drop', 'gem-ico') as unknown as Node), t('lake.caught')),
        h('span', { class: 'lg missed' }, h('span', { class: 'gem' }, icon('drop', 'gem-ico') as unknown as Node), t('lake.missed')),
      )
    : null;
  const panel = mount(
    'lake',
    h('header', { class: 'lake-head' },
      h('h2', {}, t('lake.title')),
      h('p', { class: 'lake-sum' }, st.played ? t('lake.summary', { caught: st.caught.size, total }) : t('lake.summaryList', { total })),
      divider('small'),
      h('p', { class: 'lake-hint' }, t('lake.hint')),
      legend,
    ),
    scroller,
    h('footer', { class: 'bar' }, h('button', { class: 'btn primary', type: 'button', onclick: () => nav.go('support') }, t('lake.continue'))),
    peek,
    backdrop,
  );
  // drop the global key handler once this screen is replaced
  new MutationObserver((_, obs) => {
    if (!panel.isConnected) {
      document.removeEventListener('keydown', onKey);
      obs.disconnect();
    }
  }).observe(root(), { childList: true });
}

// ---------- 7. Doha support corner ----------
const PLEDGE_ICON: Record<PledgeItem, string> = { flight: 'flight', hotel: 'hotel', tour: 'tour', gift: 'gift' };

/** a short status line that floats over the panel's foot (it never takes room in the layout) */
function toastEl(): { el: HTMLElement; show: (text: string, ms?: number) => void } {
  const el = h('p', { class: 'toast', role: 'status', 'aria-live': 'polite' });
  let timer = 0;
  return {
    el,
    show(text, ms = 2000) {
      el.textContent = text;
      el.classList.add('on');
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        el.classList.remove('on');
        window.setTimeout(() => (el.textContent = ''), 300);
      }, ms);
    },
  };
}

export function support(nav: Nav, st: AppState): void {
  const toast = toastEl();
  const items: PledgeItem[] = ['flight', 'hotel', 'tour', 'gift'];
  const cont = h('button', { class: 'btn primary', type: 'button', onclick: () => nav.go('form') }, t('support.continue'));
  cont.hidden = st.pledges.size === 0;
  const grid = h(
    'div',
    { class: 'pledge-grid' },
    ...items.map((item) => {
      const sel = st.pledges.has(item);
      const state = h('span', { class: 'pledge-state' }, t('support.selected'));
      const b = h(
        'button',
        { type: 'button', class: `pledge ${sel ? 'on' : ''}`, 'aria-pressed': String(sel) },
        h('span', { class: 'pledge-check', 'aria-hidden': 'true' }, icon('check') as unknown as Node),
        icon(PLEDGE_ICON[item], 'pledge-icon') as unknown as Node,
        h('span', { class: 'pledge-label' }, t(`support.${item}`)),
        state,
      );
      b.addEventListener('click', () => {
        const on = !st.pledges.has(item);
        if (on) st.pledges.add(item);
        else st.pledges.delete(item);
        b.classList.toggle('on', on);
        b.setAttribute('aria-pressed', String(on));
        sendPledge(item, on);
        cont.hidden = st.pledges.size === 0;
        if (on) {
          const r = b.getBoundingClientRect();
          const drop = h('span', { class: 'rise-drop', 'aria-hidden': 'true' });
          drop.style.left = r.left + r.width / 2 - 8 + 'px';
          drop.style.top = r.top + 8 + 'px';
          document.body.append(drop);
          window.setTimeout(() => drop.remove(), 1400);
          toast.show(t('support.thanks'));
        }
      });
      return b;
    }),
  );
  mount(
    'support',
    h('div', { class: 'panel paper support-card invite scroll' },
      corners(),
      h('h2', {}, t('support.title')),
      h('p', { class: 'sub-h' }, ltrDates(t('support.subtitle'))),
      divider(),
      h('p', { class: 'intro' }, t('support.intro')),
      grid,
      h('div', { class: 'row actions' }, cont, h('button', { class: 'linkish', type: 'button', onclick: () => nav.go('form') }, t('support.skip'))),
      toast.el,
    ),
  );
}

/** keep number ranges ("31 Ocak – 3 Şubat 2027") in reading order inside any direction */
function ltrDates(s: string): HTMLElement {
  const m = /(\d[\d\s.,–-]*\d)/.exec(s);
  if (!m || document.documentElement.dir !== 'rtl') return h('span', {}, s);
  return h('span', {}, s.slice(0, m.index), ltr(m[1]), s.slice(m.index + m[1].length));
}

// ---------- 8. contact form ----------
const CALLING: Record<string, string> = {
  TR: '+90', US: '+1', CA: '+1', GB: '+44', DE: '+49', FR: '+33', NL: '+31', SA: '+966', AE: '+971', QA: '+974',
  PK: '+92', EG: '+20', JO: '+962', MA: '+212', DZ: '+213', TN: '+216', ID: '+62', MY: '+60', IN: '+91', BD: '+880',
  AZ: '+994', KZ: '+7', RU: '+7', IR: '+98', ES: '+34', IT: '+39', BA: '+387', AL: '+355', KW: '+965', BH: '+973', OM: '+968',
};
const LANG_REGION: Record<string, string> = { tr: 'TR', ar: 'SA', ur: 'PK', ms: 'MY', id: 'ID', fa: 'IR', az: 'AZ', de: 'DE', fr: 'FR', ru: 'RU', bn: 'BD' };

function suggestedCode(): string {
  for (const l of navigator.languages || [navigator.language]) {
    const parts = (l || '').split('-');
    const region = parts.find((p, i) => i > 0 && /^[A-Z]{2}$/.test(p));
    if (region && CALLING[region]) return CALLING[region];
  }
  const primary = (navigator.language || '').split('-')[0];
  return CALLING[LANG_REGION[primary] || ''] || '';
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const IG_RE = /^[A-Za-z0-9._]{1,30}$/;
const PHONE_RE = /^\+?[0-9 ().\/-]+$/;
const phoneOk = (p: string) => PHONE_RE.test(p) && (p.match(/[0-9]/g) || []).length >= 6 && (p.match(/[0-9]/g) || []).length <= 15;

/** Backend error codes (see DEPLOY.md) → translated message keys. Unknown → generic. */
function errorKey(code: string): string {
  const map: Record<string, string> = {
    missing_contact: 'form.errEmpty',
    consent_required: 'form.errConsent',
    turnstile_failed: 'form.errBot',
    rate_limited: 'form.errRate',
    invalid_email: 'form.errEmail',
    invalid_phone: 'form.errPhone',
    invalid_instagram: 'form.errInstagram',
  };
  if (map[code]) return map[code];
  if (code.startsWith('invalid_') && code !== 'invalid_json') return 'form.errField';
  return 'form.errNetwork';
}

export function form(nav: Nav, st: AppState): void {
  const err = h('p', { class: 'form-err', role: 'alert' });
  let token = '';
  let sending = false;
  const field = (id: string, type: string, autocomplete: string, label: string, extra: Record<string, string> = {}, cls = '') => {
    const input = h('input', { id: `f-${id}`, name: id, type, autocomplete, value: st.form[id] || '', ...extra }) as HTMLInputElement;
    input.addEventListener('input', () => (st.form[id] = input.value));
    return h('div', { class: `field ${cls}`.trim() }, h('label', { for: `f-${id}` }, label), input);
  };
  const phone = field('phone', 'tel', 'tel', t('form.phone'), { inputmode: 'tel', dir: 'ltr', placeholder: suggestedCode() ? `${suggestedCode()} …` : '' }, 'half');
  const phoneInput = phone.querySelector('input')!;
  phoneInput.addEventListener('focus', () => {
    const c = suggestedCode();
    if (!phoneInput.value && c) {
      phoneInput.value = c + ' ';
      st.form.phone = phoneInput.value;
    }
  });
  phoneInput.addEventListener('blur', () => {
    if (phoneInput.value.trim() === suggestedCode()) {
      phoneInput.value = '';
      st.form.phone = '';
    }
  });
  const consent = h('input', { id: 'f-consent', type: 'checkbox' }) as HTMLInputElement;
  consent.checked = st.consent;
  consent.addEventListener('change', () => (st.consent = consent.checked));
  const honeypot = h('div', { class: 'hp', 'aria-hidden': 'true' },
    h('label', { for: 'f-website' }, 'Website'),
    h('input', { id: 'f-website', name: 'website', type: 'text', tabindex: '-1', autocomplete: 'off' }),
  );
  const tsBox = h('div', { class: 'turnstile' });
  const submit = h('button', { class: 'btn primary', type: 'submit' }, t('form.submit')) as HTMLButtonElement;

  const f = h('form', { class: 'contact', novalidate: true },
    field('name', 'text', 'given-name', t('form.name'), {}, 'full name-field'),
    h('fieldset', { class: 'anyone' },
      h('legend', {}, h('span', {}, t('form.hint'))),
      h('div', { class: 'fields' },
        field('city', 'text', 'address-level2', t('form.city'), {}, 'half'),
        phone,
        field('email', 'email', 'email', t('form.email'), { inputmode: 'email', spellcheck: 'false', dir: 'ltr' }, 'half'),
        field('instagram', 'text', 'username', t('form.instagram'), { dir: 'ltr', placeholder: t('form.instagramPlaceholder'), autocapitalize: 'none', spellcheck: 'false' }, 'half'),
      ),
    ),
    h('div', { class: 'consent' },
      consent,
      h('label', { for: 'f-consent' }, t('form.consent'), ' ', h('a', { href: '/aydinlatma.html', target: '_blank', rel: 'noopener', class: 'privacy-link' }, t('form.privacy'))),
    ),
    honeypot,
    tsBox,
    err,
    h('div', { class: 'row actions' }, submit, h('button', { class: 'linkish', type: 'button', onclick: () => nav.go('thanks') }, t('form.skip'))),
  ) as HTMLFormElement;

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (sending) return;
    const v = (k: string) => (st.form[k] || '').trim();
    const city = v('city');
    const phoneV = v('phone') === suggestedCode() ? '' : v('phone');
    const email = v('email');
    const ig = v('instagram')
      .replace(/^(https?:\/\/)?(www\.)?instagram\.com\//i, '')
      .replace(/[/?#].*$/, '')
      .replace(/^@/, '');
    const fail = (key: string, focus?: string) => {
      err.textContent = t(key);
      if (focus) (document.getElementById(`f-${focus}`) as HTMLElement | null)?.focus();
    };
    if (!city && !phoneV && !email && !ig) return fail('form.errEmpty', 'city');
    if (email && !EMAIL_RE.test(email)) return fail('form.errEmail', 'email');
    if (phoneV && !phoneOk(phoneV)) return fail('form.errPhone', 'phone');
    if (v('name').length > 80 || city.length > 80 || email.length > 254) return fail('form.errField');
    if (ig && !IG_RE.test(ig)) return fail('form.errInstagram', 'instagram');
    if (!consent.checked) return fail('form.errConsent', 'consent');
    if (turnstileEnabled() && !token) return fail('form.errBot');
    err.textContent = '';
    sending = true;
    submit.disabled = true;
    submit.textContent = t('form.sending');
    const res = await post('/api/contact', {
      name: v('name') || undefined,
      city: city || undefined,
      phone: phoneV || undefined,
      email: email || undefined,
      instagram: ig || undefined,
      caught_count: st.caught.size,
      caught_ids: [...st.caught],
      consent: true,
      turnstile_token: token,
      website: (document.getElementById('f-website') as HTMLInputElement).value,
    }, 15000);
    sending = false;
    submit.disabled = false;
    submit.textContent = t('form.submit');
    if (res && res.ok) {
      st.submitted = true;
      nav.go('thanks');
    } else {
      err.textContent = t(errorKey(res && typeof res.error === 'string' ? res.error : ''));
      token = '';
      resetTs?.();
    }
  });

  mount(
    'form-screen',
    h('div', { class: 'panel paper form-card scroll' },
      corners(),
      h('h2', {}, t('form.lead')),
      st.formFromHunt ? h('p', { class: 'intro' }, t('form.huntNote')) : null,
      divider(),
      f,
    ),
  );
  let resetTs: (() => void) | null = null;
  if (turnstileEnabled()) {
    resetTs = mountTurnstile(tsBox, lang().code, (tok) => (token = tok));
  }
}

// ---------- 9. thanks + Istanbul treasure hunt ----------
/** booking page from data/site.json; shown only for a non-empty https URL (never with session data appended) */
function meetingUrl(): string | null {
  const u = (site as { meetingUrl?: unknown }).meetingUrl;
  if (typeof u !== 'string' || !u.trim()) return null;
  try {
    return new URL(u.trim()).protocol === 'https:' ? u.trim() : null;
  } catch {
    return null;
  }
}

/** a button or link with a line icon before its label */
function withIcon<T extends HTMLElement>(el: T, name: string, label: string): T {
  el.append(icon(name) as unknown as Node, h('span', {}, label));
  return el;
}

export function thanks(nav: Nav, st: AppState): void {
  const n = st.caught.size;
  const toast = toastEl();
  const share = async () => {
    const text = t('thanks.shareText', { n });
    const url = location.origin + '/';
    try {
      if (navigator.share) {
        await navigator.share({ title: t('meta.title'), text, url });
        return;
      }
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast.show(t('thanks.copied'));
    } catch {
      /* cancelled */
    }
  };
  const interest = (kind: 'hunt' | 'private_tour' | 'bursa_tour', btn: HTMLButtonElement) => {
    if (!st.interests.has(kind)) {
      st.interests.add(kind);
      sendInterest(kind);
    }
    btn.classList.add('on');
    btn.setAttribute('aria-pressed', 'true');
    if (!st.submitted) {
      // without contact details nobody can get back to this interest: go to the form first
      st.formFromHunt = true;
      nav.go('form');
      return;
    }
    toast.show(t('hunt.noted'));
  };
  const mk = (kind: 'hunt' | 'private_tour' | 'bursa_tour', label: string, cls: string, ico = '') => {
    const b = h('button', { type: 'button', class: cls, 'aria-pressed': String(st.interests.has(kind)) }) as HTMLButtonElement;
    if (ico) withIcon(b, ico, label);
    else b.textContent = label;
    b.addEventListener('click', () => interest(kind, b));
    return b;
  };
  const more = h('div', { class: 'more', hidden: true },
    mk('private_tour', t('hunt.privateTour'), 'linkish'),
    mk('bursa_tour', t('hunt.bursaTour'), 'linkish'),
  );
  const moreBtn = h('button', { class: 'linkish', type: 'button', 'aria-expanded': 'false' }, t('hunt.more'));
  moreBtn.addEventListener('click', () => {
    more.hidden = !more.hidden;
    moreBtn.setAttribute('aria-expanded', String(!more.hidden));
  });
  const meet = meetingUrl();
  const quiet = [
    st.played ? withIcon(h('button', { class: 'linkish', type: 'button', onclick: share }), 'share', t('thanks.share')) : null,
    meet ? withIcon(h('a', { class: 'linkish', href: meet, target: '_blank', rel: 'noopener noreferrer' }), 'meet', t('thanks.meeting')) : null,
    withIcon(h('button', { class: 'linkish', type: 'button', onclick: () => nav.again() }), 'again', t('thanks.again')),
    withIcon(h('a', { class: 'linkish', href: 'https://suheybk.com' }), 'site', t('thanks.site')),
  ].filter(Boolean) as HTMLElement[];

  mount(
    'thanks',
    h('div', { class: 'panel paper thanks-card scroll' },
      corners(),
      h('h2', {}, t('thanks.title')),
      h('p', { class: 'intro' }, st.submitted ? t('thanks.body') : t('thanks.bodyAnon')),
      divider(),
      // the one primary action: keep in touch
      h('div', { class: 'keep-in-touch' },
        // decorative; created only on this screen, so it never costs the first screen
        h('img', { class: 'avatar', src: '/img/suheyb.jpg', alt: '', width: '56', height: '56', loading: 'lazy', decoding: 'async' }),
        // static vCard; contact details live only in that file
        withIcon(h('a', { class: 'btn primary', href: '/suheyb-karaman.vcf', type: 'text/vcard' }), 'contact', t('thanks.addContact')),
      ),
      h('section', { class: 'hunt' },
        h('div', { class: 'hunt-head' }, icon('hunt', 'hunt-ico') as unknown as Node, h('h3', {}, t('hunt.title'))),
        h('p', { class: 'sub-h' }, t('hunt.subtitle')),
        h('div', { class: 'hunt-actions' }, mk('hunt', t('hunt.join'), 'btn'), moreBtn),
        more,
      ),
      h('nav', { class: 'row end quiet-links' }, ...quiet),
      toast.el,
    ),
  );
}
