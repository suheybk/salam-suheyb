import './styles.css';
import { ERAS, HINT_SECONDS, RAIN_SECONDS, SUBTITLE_MS } from './config';
import { DROPS, dropDesc, dropName } from './data';
import { $, h, isReduced } from './dom';
import { detectLanguage, lang, onLanguageChange, setLanguage, t } from './i18n';
import { LANGUAGES } from './i18n/languages';
import {
  buzz,
  chime,
  deepDrop,
  holdRain,
  isMuted,
  narrate,
  plink,
  preload,
  preloadRecitation,
  riseTone,
  setMuted,
  setRainIntensity,
  startRainBed,
  stone,
  stopNarration,
  stopRainBed,
  stopRecitation,
  unlockAudio,
} from './audio';
import * as audioMod from './audio';
import { sendEvent, session } from './api';
import { Rain } from './rain';
import * as hud from './hud';
import * as screens from './screens';
import type { AppState, Nav, ScreenId } from './screens';

// Dev-only helpers for manual testing: ?speed=4 (time multiplier), ?from=100 or ?t=100 (start at
// elapsed second), ?gl=0 (force the 2D painter). Production ignores all of them: real time only.
const params = new URLSearchParams(location.search);
const DEV = import.meta.env.DEV;
const speed = DEV ? Math.max(0.1, Math.min(20, Number(params.get('speed')) || 1)) : 1;
const from = DEV ? Math.max(0, Math.min(RAIN_SECONDS - 1, Number(params.get('from') ?? params.get('t')) || 0)) : 0;
const glOff = DEV && params.get('gl') === '0';

const state: AppState = {
  played: false,
  caught: new Set(),
  pledges: new Set(),
  interests: new Set(),
  submitted: false,
  formFromHunt: false,
  form: {},
  consent: false,
};
let screen: ScreenId = 'opening';
/** where the 2:3 stood when it was tapped: the verse card carries it in from there */
let carry: DOMRect | null = null;

// ---------- touch / scroll lockdown ----------
document.addEventListener('gesturestart', (e) => e.preventDefault());
document.addEventListener('dblclick', (e) => e.preventDefault());
document.addEventListener(
  'touchmove',
  (e) => {
    const el = e.target as HTMLElement | null;
    if (!el?.closest('.scroll')) e.preventDefault();
  },
  { passive: false },
);

// rain-bed loudness per era: sparse early years, thick 2026 downpour
const RAIN_LEVEL: Record<string, number> = { kokler: 0.25, atolye: 0.32, urunler: 0.45, saganak: 1, bulusmalar: 0.45, son: 0.25 };

// ---------- rain engine ----------
const timing: { sec: number; at: number; t: number }[] = [];
const rain = new Rain(
  $('#sky') as HTMLCanvasElement,
  {
    onSecond(remaining, t) {
      hud.setDial(remaining);
      hud.setHint(t < HINT_SECONDS);
      if (DEV) timing.push({ sec: remaining, at: performance.now(), t });
    },
    onEra(i) {
      const era = ERAS[i];
      const next = ERAS[i + 1];
      preload(DROPS.filter((d) => (d.era === era.id || d.era === next?.id) && d.type !== 'grey' && d.rain !== false).map((d) => d.id));
      setRainIntensity(RAIN_LEVEL[era.id] ?? 0.3);
      // only at the very start of its era (not when a session begins mid-era)
      hud.eraCard(i, rain.elapsed - era.start);
    },
    onSpawn(d) {
      // the closing line has the water to itself, then leaves the last seconds to the drop alone
      if (d.type === 'last') hud.lastLine(t('rain.lastLine'), 5000);
    },
    onMissed(d) {
      if (d.type === 'grey') {
        // the undone pass quietly: a faint, short caption in the same lower third
        hud.subtitle(dropName(d), 1900, 'grey');
        return;
      }
      narrate(d.id);
      hud.subtitle(dropName(d), SUBTITLE_MS);
    },
    onCaught(d, x, y) {
      state.caught.add(d.id);
      if (d.type === 'last') return deepDrop();
      if (d.type === 'grey') stone();
      else if (d.type === 'big') chime();
      else plink();
      buzz(12);
      // the reward: the caught name rises in gold from the touch, and the tally counts it
      hud.setTally([...state.caught].filter((id) => DROPS.find((x) => x.id === id)?.type !== 'last').length);
      if (d.type !== 'big') hud.catchName(dropName(d), x, y, d.type !== 'grey');
      // a short stage (landscape phone, small window) shows the gathering's name alone
      if (d.type === 'big') hud.subtitle(window.innerHeight < 560 ? dropName(d) : `${dropName(d)} — ${dropDesc(d)}`, SUBTITLE_MS, 'scene');
    },
    onLakeItem(d, x) {
      hud.showMini(d, x, rain.lakeTop);
    },
    onTapEmpty() {
      hud.hideMini();
    },
    onEnd() {
      state.played = true;
      sendEvent('finish', { caught_count: state.caught.size, caught_ids: [...state.caught] });
      if (DEV) reportTiming();
      stopRainBed(1.2);
      preloadRecitation();
      riseTone(2.2);
      hud.letterbox(true);
      hud.transform(() => undefined);
    },
    onHold(on) {
      holdRain(on);
      hud.pauseSubtitles(on);
      hud.setPausedNote(on);
      hud.hideMini();
    },
    onStage: (ground) => hud.setStage(ground),
    labelRadius: (d) => hud.measureDropLabel(dropName(d)),
    focusLabel: (d, x, y, r, k, full) => hud.setDropLabel(d ? dropName(d) : null, x, y, r, k, full),
  },
  speed,
);

if (DEV) Object.assign(window, { __rain: rain, __audio: audioMod });

// ---------- three.js painter: a lazy chunk, loaded after the opening screen has painted ----------
function loadCinema(): void {
  if (glOff) return;
  const go = () =>
    import('./gl/cinema')
      .then((m) => {
        const r = m.createCinema(rain2dCanvas, () => {
          // WebGL context lost: the 2D painter takes over for the rest of the session
          rain.fallbackTo2D();
        });
        if (r) rain.useRenderer(r);
        if (DEV) Object.assign(window, { __cinema: r });
      })
      .catch(() => {
        /* chunk failed to load (offline?): the 2D painter stays */
      });
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  requestAnimationFrame(() => requestAnimationFrame(() => (idle ? idle(go, { timeout: 600 }) : window.setTimeout(go, 50))));
}
const rain2dCanvas = $('#sky') as HTMLCanvasElement;

function reportTiming(): void {
  if (timing.length < 2) return;
  // drift = how late (in game seconds) each number appeared after its exact boundary
  let worst = 0;
  for (const s of timing) worst = Math.max(worst, Math.abs(s.t - (RAIN_SECONDS - s.sec)));
  const total = (timing[timing.length - 1].at - timing[0].at) / 1000;
  // eslint-disable-next-line no-console
  console.info(`[damlaya] ${timing[0].sec}→${timing[timing.length - 1].sec}: ${total.toFixed(3)} s wall, worst display drift ${worst.toFixed(3)} s (speed ${speed})`);
  (window as unknown as { __damlayaTiming: unknown }).__damlayaTiming = { timing, worstDrift: worst, totalSec: total, speed };
}

// ---------- ring follows the clock smoothly ----------
const ringLoop = () => {
  if (document.body.classList.contains('in-game') && !document.body.classList.contains('transforming')) {
    hud.setRing(1 - rain.elapsed / RAIN_SECONDS);
    hud.setYear(rain.elapsed);
  }
  requestAnimationFrame(ringLoop);
};

// ---------- navigation ----------
function show(id: ScreenId): void {
  if (id !== 'verse') stopRecitation();
  hud.letterbox(false);
  screen = id;
  document.body.dataset.screen = id;
  if (id !== 'rain') hud.showHud(false);
  switch (id) {
    case 'opening':
      return screens.opening(nav);
    case 'verse': {
      hud.resetDial();
      const from = carry;
      carry = null;
      return screens.verse(nav, from);
    }
    case 'lake':
      return screens.lake(nav, state);
    case 'support':
      return screens.support(nav, state);
    case 'form':
      return screens.form(nav, state);
    case 'thanks':
      return screens.thanks(nav, state);
    case 'rain':
      return;
  }
}

function startGame(): void {
  unlockAudio();
  const de = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    if (de.requestFullscreen) de.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined);
    else de.webkitRequestFullscreen?.();
  } catch {
    /* unsupported: 100dvh stage continues */
  }
  state.caught = new Set();
  state.played = false;
  $('#screen').replaceChildren();
  screen = 'rain';
  document.body.dataset.screen = 'rain';
  hud.resetDial();
  hud.resetYear();
  hud.clearSubtitles();
  hud.showHud(true);
  sendEvent('start');
  timing.length = 0;
  stopRainBed(0.1);
  startRainBed();
  rain.start(from);
}

const nav: Nav = {
  go: show,
  start: startGame,
  again() {
    stopNarration();
    rain.reset();
    state.formFromHunt = false;
    startGame();
  },
  skipToList() {
    rain.reset();
    state.played = false;
    state.caught = new Set();
    show('lake');
  },
};

// ---------- top bar: language + sound ----------
function buildTopbar(): void {
  const select = $('#lang') as HTMLSelectElement;
  select.replaceChildren(...LANGUAGES.map((l) => h('option', { value: l.code, lang: l.code }, l.native)));
  select.value = lang().code;
  select.addEventListener('change', () => void setLanguage(select.value, true));
  const sound = $('#sound') as HTMLButtonElement;
  const paint = () => {
    const m = isMuted();
    sound.classList.toggle('muted', m);
    sound.setAttribute('aria-pressed', String(!m));
    sound.setAttribute('aria-label', m ? t('ui.soundOn') : t('ui.soundOff'));
    sound.title = sound.getAttribute('aria-label') || '';
  };
  sound.addEventListener('click', () => {
    setMuted(!isMuted());
    if (!isMuted()) unlockAudio();
    paint();
  });
  $('#lang-label').textContent = t('ui.language');
  paint();
  onLanguageChange(() => {
    select.value = lang().code;
    $('#lang-label').textContent = t('ui.language');
    paint();
  });
}

onLanguageChange(() => {
  const desc = document.querySelector('meta[name="description"]');
  desc?.setAttribute('content', t('meta.description'));
  if (screen !== 'rain' && !(screen === 'opening' && document.body.classList.contains('transforming'))) show(screen);
});

async function boot(): Promise<void> {
  session();
  hud.initHud();
  hud.setStage(rain.lakeTop);
  hud.onDialActivate(() => {
    carry = hud.dialRect();
    show('verse');
  });
  await setLanguage(detectLanguage());
  buildTopbar();
  document.body.classList.toggle('reduced', isReduced());
  show('opening');
  requestAnimationFrame(ringLoop);
  loadCinema();
}

void boot();
