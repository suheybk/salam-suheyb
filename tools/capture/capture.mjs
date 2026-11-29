#!/usr/bin/env node
/**
 * High-resolution screenshot capture for the "Damlaya Damlaya" dev build.
 *
 *   node capture.mjs [--out <dir>] [--base http://localhost:5174] [--only <prefix>[,<prefix>...]] [--headful] [--chrome <path>]
 *
 * Drives the locally installed Chrome through puppeteer-core (new headless with the GPU enabled).
 * Every scenario runs in a fresh, isolated browser context (own storage) on a fresh page.
 * Before any capture the script checks that the three.js painter is active (window.__rain.rendererKind
 * === 'gl', window.__cinema present) and that the WebGL renderer string is a hardware adapter
 * (not SwiftShader / llvmpipe / Microsoft Basic Render). If not, the scenario fails loudly and the
 * process exits non-zero.
 *
 * Output: <out>/run-YYYYMMDD-HHMMSS/*.png + index.json
 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));

// ---------------- args ----------------
const argv = process.argv.slice(2);
const arg = (name, def) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : def;
};
const BASE = arg('--base', 'http://localhost:5174').replace(/\/+$/, '');
const OUT_ROOT = path.resolve(arg('--out', path.join(HERE, 'out')));
const ONLY = (arg('--only', '') || '').split(',').map((s) => s.trim()).filter(Boolean);
const HEADFUL = argv.includes('--headful');
const CHROME = arg('--chrome', findChrome());

function findChrome() {
  const c = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    path.join(process.env.LOCALAPPDATA || '', 'Google\\Chrome\\Application\\chrome.exe'),
  ];
  const hit = c.find((p) => p && fs.existsSync(p));
  if (!hit) throw new Error('chrome.exe not found; pass --chrome <path>');
  return hit;
}

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};
const OUT = path.join(OUT_ROOT, `run-${stamp()}`);
fs.mkdirSync(OUT, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));
const t3 = (n) => String(n).padStart(3, '0');
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ---------------- viewports ----------------
const PHONE = { name: 'phone', width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const DESKTOP = { name: 'desktop', width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false };

// ---------------- browser ----------------
const PROFILE = path.join(HERE, 'profile-tmp');
fs.rmSync(PROFILE, { recursive: true, force: true });
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: HEADFUL ? false : true, // true = Chrome's new headless mode
  userDataDir: PROFILE,
  defaultViewport: null,
  args: [
    '--mute-audio',
    '--lang=tr-TR',
    '--accept-lang=tr-TR,tr',
    '--ignore-gpu-blocklist',
    '--enable-gpu',
    '--use-angle=d3d11',
    '--disable-software-rasterizer',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--hide-scrollbars',
  ],
});

const index = { base: BASE, chrome: CHROME, chromeVersion: await browser.version(), startedAt: new Date().toISOString(), captures: [], failures: [] };

// ---------------- page helpers ----------------
let lastPage = null; // most recently opened page (for reload detection on errors)
async function openPage(vp, params = {}) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: vp.width, height: vp.height, deviceScaleFactor: vp.deviceScaleFactor, isMobile: vp.isMobile, hasTouch: vp.hasTouch });
  await page.setExtraHTTPHeaders({ 'Accept-Language': 'tr-TR,tr;q=0.9' });
  page.on('pageerror', (e) => log('  [pageerror]', String(e).slice(0, 200)));
  const qs = new URLSearchParams(params).toString();
  const url = `${BASE}/${qs ? '?' + qs : ''}`;
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  // the dev server may full-reload the page (another process editing src/): detect it, the scenario is retried
  page.__reloaded = false;
  lastPage = page;
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame()) page.__reloaded = true;
  });
  await page.waitForSelector('#screen .opening button.btn.primary', { timeout: 15000 });
  // the three.js chunk loads lazily after the opening has painted
  await page.waitForFunction(() => window.__cinema && window.__rain && window.__rain.rendererKind === 'gl', { timeout: 20000 }).catch(() => undefined);
  const gl = await glInfo(page);
  if (!gl.ok) throw new Error(`WebGL painter NOT active: ${JSON.stringify(gl)}`);
  // make sure the UI language is Turkish (the default the game is designed around)
  const cur = await page.$eval('#lang', (s) => s.value);
  if (cur !== 'tr') await setLang(page, 'tr');
  await sleep(1600); // the GL canvas fades in over the 2D frame (1.3 s)
  return { ctx, page, url, gl };
}

async function glInfo(page) {
  return page.evaluate(() => {
    const c = window.__cinema;
    const kind = window.__rain && window.__rain.rendererKind;
    let renderer = null;
    let vendor = null;
    let webgl2 = false;
    try {
      const gl = c.renderer.getContext();
      webgl2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
      const e = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      vendor = e ? gl.getParameter(e.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR);
    } catch (err) {
      renderer = 'error: ' + err;
    }
    const software = /swiftshader|llvmpipe|software|basic render|microsoft basic/i.test(String(renderer));
    const glCanvasVisible = !!(c && c.canvas && !c.canvas.hidden && c.canvas.isConnected);
    return { ok: !!c && kind === 'gl' && webgl2 && !software && glCanvasVisible, kind, webgl2, renderer, vendor, software, glCanvasVisible, quality: c ? c.q : null };
  });
}

async function setLang(page, code) {
  await page.select('#lang', code);
  await page.waitForFunction((code) => document.documentElement.lang === code || document.documentElement.lang.startsWith(code), { timeout: 5000 }, code).catch(() => undefined);
  await sleep(400);
}

async function readState(page) {
  return page.evaluate(() => {
    const r = window.__rain;
    const dial = document.querySelector('#dial .dial-text');
    return {
      counter: dial ? dial.textContent.trim() : null,
      dialReady: !!document.querySelector('#dial.ready'),
      screen: document.body.dataset.screen,
      elapsed: r ? Math.round(r.elapsed * 100) / 100 : null,
      rendererKind: r ? r.rendererKind : null,
      quality: window.__cinema ? window.__cinema.q : null,
      caughtCount: r ? r.caught.size : null,
      focusId: r ? r.focusId : null,
      loupeName: (() => {
        const l = document.querySelector('.loupe-name:not(.measure)');
        return l && !l.hidden ? l.textContent.trim() : null;
      })(),
      lang: document.documentElement.lang,
    };
  });
}

async function shot(page, { vp, name, start, desc, scenario, extra = {}, t0 }) {
  const file = `${name}.png`;
  if (page.__reloaded) throw new Error(`RELOADED: dev server reloaded the page before ${file}`);
  const before = await readState(page);
  const at = t0 ? (Date.now() - t0) / 1000 : null;
  await page.screenshot({ path: path.join(OUT, file), type: 'png', captureBeyondViewport: false, optimizeForSpeed: true });
  const rec = {
    file,
    scenario,
    viewport: { width: vp.width, height: vp.height, deviceScaleFactor: vp.deviceScaleFactor, touch: vp.hasTouch, pixels: `${vp.width * vp.deviceScaleFactor}x${vp.height * vp.deviceScaleFactor}` },
    startSecond: start,
    secondsAfterAction: at === null ? null : Math.round(at * 100) / 100,
    counter: before.counter,
    elapsedGameSeconds: before.elapsed,
    screen: before.screen,
    lang: before.lang,
    painter: before.rendererKind,
    glQuality: before.quality,
    description: desc,
    ...extra,
  };
  if (before.loupeName) rec.loupeLabel = before.loupeName;
  index.captures.push(rec);
  if (page.__reloaded) throw new Error(`RELOADED: dev server reloaded the page during ${file}`);
  if (before.screen === 'rain' && before.rendererKind !== 'gl') throw new Error(`painter fell back to ${before.rendererKind} at ${file}`);
  log(`  ${file}  counter=${before.counter} t=${before.elapsed}${before.loupeName ? ' loupe=' + before.loupeName : ''}`);
  return rec;
}

async function pressStart(page, vp) {
  const sel = '#screen .opening button.btn.primary';
  if (vp.hasTouch) await page.tap(sel);
  else await page.click(sel);
  const t0 = Date.now();
  await page.waitForFunction(() => document.body.dataset.screen === 'rain', { timeout: 5000 });
  return t0;
}

async function until(t0, sec) {
  await sleep(t0 + sec * 1000 - Date.now());
}

/** falling drops (positions in CSS px) plus geometry, from the dev hook window.__rain */
async function liveDrops(page) {
  return page.evaluate(() => {
    const r = window.__rain;
    const out = [];
    for (const l of r.live) {
      if (l.s !== 1) continue; // S.Falling
      const size = r.size(l.d);
      out.push({
        id: l.d.id,
        type: l.d.type,
        featured: !!l.d.isFeatured,
        x: l.x,
        y: l.y,
        hitR: r.hitR(l),
        size,
        fall: l.d.fall,
      });
    }
    return { drops: out, w: r.w, h: r.h, ground: r.ground };
  });
}

/** is the point free of DOM overlays (i.e. does the canvas receive the pointer)? */
async function canvasAt(page, x, y) {
  return page.evaluate((x, y) => {
    const el = document.elementFromPoint(x, y);
    return !!el && el.tagName === 'CANVAS';
  }, x, y);
}

function rank(d) {
  // prefer named, larger drops (big / featured blue), never grey streaks or the last drop
  return (d.type === 'big' ? 3 : 0) + (d.featured ? 2 : 0) + (d.type === 'blue' ? 1 : 0);
}

/** pick a falling drop with room to fall and a clear spot for the finger below it */
async function pickForTouch(page, { exclude = new Set(), mode }) {
  const g = await liveDrops(page);
  const cands = g.drops
    .filter((d) => (d.type === 'blue' || d.type === 'big') && !exclude.has(d.id))
    .filter((d) => d.y > 250 && d.y < g.ground - (mode === 'catch' ? 60 : 190) && d.x > 50 && d.x < g.w - 50)
    .sort((a, b) => rank(b) - rank(a) || a.y - b.y);
  for (const d of cands) {
    if (mode === 'catch') {
      // tap where the drop will be ~60 ms from now
      const speed = (g.ground + 40) / d.fall;
      const p = { x: d.x, y: d.y + speed * 0.06 };
      if (await canvasAt(page, p.x, p.y)) return { d, p };
    } else {
      // finger below the drop, outside its hit circle, inside the touch loupe's reach (>= 96 px)
      const off = Math.min(Math.max(96, d.hitR + 40) - 8, d.hitR + 38);
      const p = { x: d.x, y: d.y + off };
      // no other falling drop may be under the finger (the press would catch it)
      const clash = g.drops.some((o) => o.id !== d.id && Math.hypot(o.x - p.x, (o.type === 'grey' ? o.y - 14 : o.y) - p.y) <= o.hitR + 12);
      if (clash) continue;
      if (await canvasAt(page, p.x, p.y)) return { d, p };
    }
  }
  return null;
}

// ---------------- scenarios ----------------
const scenarios = [];
const add = (id, fn) => scenarios.push({ id, fn });
const PHONE_TIMES = [2, 12, 28, 45, 56, 70, 85, 92, 100, 108];

// opening screens
add('phone-opening', async () => {
  const { ctx, page } = await openPage(PHONE);
  await shot(page, { vp: PHONE, name: 'phone-opening', start: null, desc: 'Phone, opening screen with the Start button (Turkish UI).', scenario: 'phone-opening' });
  await ctx.close();
});

for (const s of PHONE_TIMES) {
  add(`phone-t${t3(s)}`, async () => {
    const { ctx, page } = await openPage(PHONE, { t: s });
    const t0 = await pressStart(page, PHONE);
    for (const [sec, sfx] of [[3, 'a'], [7, 'b']]) {
      await until(t0, sec);
      await shot(page, { vp: PHONE, name: `phone-t${t3(s)}-${sfx}`, start: s, t0, desc: `Phone, rain started at t=${s}s, ${sec}s after pressing Start.`, scenario: `phone-t${t3(s)}` });
    }
    await ctx.close();
  });
}

// phone magnify (finger resting next to a drop)
for (const s of [28, 60, 92]) {
  add(`phone-magnify-t${t3(s)}`, async () => {
    const id = `phone-magnify-t${t3(s)}`;
    let ok = false;
    const tried = new Set();
    for (let attempt = 1; attempt <= 4 && !ok; attempt++) {
      const { ctx, page } = await openPage(PHONE, { t: s });
      await pressStart(page, PHONE);
      await sleep(1500 + attempt * 400);
      const pick = await pickForTouch(page, { exclude: tried, mode: 'magnify' });
      if (!pick) {
        log(`  attempt ${attempt}: no suitable drop on screen`);
        await ctx.close();
        continue;
      }
      tried.add(pick.d.id);
      const caughtBefore = (await readState(page)).caughtCount;
      await page.touchscreen.touchStart(pick.p.x, pick.p.y);
      const t0 = Date.now();
      await sleep(300);
      const st = await readState(page);
      if (st.focusId !== pick.d.id || st.caughtCount !== caughtBefore) {
        log(`  attempt ${attempt}: focus=${st.focusId} expected ${pick.d.id}, caught ${caughtBefore}->${st.caughtCount}; retrying`);
        await page.touchscreen.touchEnd();
        await ctx.close();
        continue;
      }
      const extra = { targetDrop: pick.d.id, targetType: pick.d.type + (pick.d.featured ? ' (featured)' : ''), touchPoint: { x: Math.round(pick.p.x), y: Math.round(pick.p.y) } };
      await until(t0, 0.6);
      const a = await shot(page, { vp: PHONE, name: `${id}-a`, start: s, t0, desc: `Phone, finger resting just below a falling drop (not on it) at t=${s}s run, ~0.6s into the hold: loupe magnification.`, scenario: id, extra });
      await until(t0, 1.5);
      const b = await shot(page, { vp: PHONE, name: `${id}-b`, start: s, t0, desc: `Phone, same finger hold ~1.5s in: magnified drop with its name.`, scenario: id, extra });
      await page.touchscreen.touchEnd();
      ok = !!(a.loupeLabel && b.loupeLabel);
      if (!ok) log(`  attempt ${attempt}: loupe label missing in capture; retrying`);
      if (!ok) index.captures.splice(index.captures.indexOf(a), 2);
      await ctx.close();
    }
    if (!ok) throw new Error('could not produce a magnified drop after 4 attempts');
  });
}

// phone catch burst
for (const s of [28, 92]) {
  add(`phone-catch-t${t3(s)}`, async () => {
    const id = `phone-catch-t${t3(s)}`;
    let ok = false;
    for (let attempt = 1; attempt <= 4 && !ok; attempt++) {
      const { ctx, page } = await openPage(PHONE, { t: s });
      await pressStart(page, PHONE);
      await sleep(1500 + attempt * 400);
      const pick = await pickForTouch(page, { mode: 'catch' });
      if (!pick) {
        log(`  attempt ${attempt}: no suitable drop on screen`);
        await ctx.close();
        continue;
      }
      const before = (await readState(page)).caughtCount;
      await page.touchscreen.tap(pick.p.x, pick.p.y);
      const t0 = Date.now();
      const caught = await page.evaluate((id) => window.__rain.caught.has(id), pick.d.id);
      if (!caught) {
        const after = (await readState(page)).caughtCount;
        log(`  attempt ${attempt}: tap missed ${pick.d.id} (caught ${before}->${after}); retrying`);
        await ctx.close();
        continue;
      }
      const extra = { caughtDrop: pick.d.id, caughtType: pick.d.type + (pick.d.featured ? ' (featured)' : ''), tapPoint: { x: Math.round(pick.p.x), y: Math.round(pick.p.y) } };
      const burst = [[0.15, 'a'], [0.5, 'b'], [1.0, 'c'], [1.6, 'd']];
      for (const [sec, sfx] of burst) {
        await until(t0, sec);
        await shot(page, { vp: PHONE, name: `${id}-${sfx}`, start: s, t0, desc: `Phone, catch at t=${s}s run: ${sec}s after tapping a falling drop.`, scenario: id, extra });
      }
      ok = true;
      await ctx.close();
    }
    if (!ok) throw new Error('could not catch a drop after 4 attempts');
  });
}

// every chapter's title card: frames at the chapter's start +1.2 s and +2.5 s (the roots era travels
// through three scenes at 0, 6.5 and 12 s; the last era's card is on the water)
const CHAPTER_STARTS = [
  [0, 'kokler'], [6.5, 'lahore'], [12, 'canada'], [18, 'atolye'], [40, 'urunler'], [78, 'saganak'], [106, 'bulusmalar'], [118, 'son'],
];
for (const [cs, name] of CHAPTER_STARTS) {
  for (const vp of name === 'urunler' || name === 'kokler' ? [PHONE, DESKTOP] : [PHONE]) {
    add(`${vp.name}-era-${name}`, async () => {
      const lead = cs > 0 ? 0.8 : 0;
      const { ctx, page } = await openPage(vp, cs > 0 ? { t: cs - lead } : {});
      if (!vp.hasTouch) await page.mouse.move(vp.width - 20, 80);
      const t0 = await pressStart(page, vp);
      if (!vp.hasTouch) await page.mouse.move(vp.width - 20, 80);
      for (const [d, sfx] of [[1.2, 'a'], [2.5, 'b']]) {
        await until(t0, lead + d);
        await shot(page, { vp, name: `${vp.name}-era-${name}-${sfx}`, start: cs - lead, t0, desc: `${vp.name === 'phone' ? 'Phone' : 'Desktop'}, chapter "${name}" ${d}s after it begins (its title card).`, scenario: `${vp.name}-era-${name}` });
      }
      await ctx.close();
    });
  }
}

/** tap whatever catchable drops are on screen, up to n, spaced out (the lake fills) */
async function gather(page, n, gap = 450) {
  let got = 0;
  for (let i = 0; i < n * 3 && got < n; i++) {
    const pick = await pickForTouch(page, { mode: 'catch' });
    if (pick) {
      const before = (await readState(page)).caughtCount;
      await page.touchscreen.tap(pick.p.x, pick.p.y);
      if ((await readState(page)).caughtCount > before) got++;
    }
    await sleep(gap);
  }
  return got;
}

// the lake filling: a player who catches in the downpour
add('phone-lakefill', async () => {
  const { ctx, page } = await openPage(PHONE, { t: 84 });
  const t0 = await pressStart(page, PHONE);
  await sleep(1200);
  const got = await gather(page, 8, 500);
  log(`  gathered ${got}`);
  await until(t0, 14);
  await shot(page, { vp: PHONE, name: 'phone-lakefill', start: 84, t0, desc: `Phone, downpour after catching ${got} drops: the lake holds them.`, scenario: 'phone-lakefill' });
  await ctx.close();
});

// phone ending and the screens after it
add('phone-end', async () => {
  const id = 'phone-end';
  const s = 104;
  const { ctx, page } = await openPage(PHONE, { t: s });
  const t0 = await pressStart(page, PHONE);
  // gather a few drops first, so the ending shows a lake this player filled
  await sleep(900);
  log(`  gathered ${await gather(page, 4, 400)}`);
  await page.waitForFunction(() => window.__rain.elapsed >= 111, { timeout: 15000 });
  const t1 = Date.now();
  let k = 0;
  for (;;) {
    await until(t1, 1.5 * (k + 1));
    k++;
    const st = await readState(page);
    if (st.dialReady || (st.counter || '').includes('2:3')) break;
    await shot(page, { vp: PHONE, name: `${id}-t111-${String(k).padStart(2, '0')}`, start: s, t0, desc: `Phone, ending sequence from t=111s (after gathering a few drops from t=104), ${(1.5 * k).toFixed(1)}s after t=111.`, scenario: id });
    if (k > 20) throw new Error('dial never reached 2:3');
  }
  await page.waitForSelector('#dial.ready', { timeout: 10000 });
  await sleep(700);
  await shot(page, { vp: PHONE, name: `${id}-23`, start: s, t0, desc: 'Phone, rain over: the dial shows 2:3 and waits for a tap.', scenario: id });
  await page.tap('#dial');
  await page.waitForSelector('#screen .verse', { timeout: 5000 });
  await sleep(1500);
  await shot(page, { vp: PHONE, name: `${id}-verse`, start: s, desc: 'Phone, verse card after tapping 2:3.', scenario: id });
  await page.tap('#screen .verse button.btn.primary');
  await page.waitForSelector('#screen .lake .drop-btn', { timeout: 5000 });
  await sleep(1200);
  await shot(page, { vp: PHONE, name: `${id}-lake`, start: s, desc: 'Phone, lake list of all drops.', scenario: id });
  await page.tap('#screen .lake .drop-btn');
  await page.waitForFunction(() => { const b = document.querySelector('#screen .lake .backdrop'); return b && !b.hidden; }, { timeout: 5000 });
  await sleep(900);
  await shot(page, { vp: PHONE, name: `${id}-card`, start: s, desc: 'Phone, a drop card opened from the lake list.', scenario: id });
  await page.tap('#screen .lake .sheet .sheet-actions button');
  await sleep(400);
  await page.tap('#screen .lake footer.bar button.btn.primary');
  await page.waitForSelector('#screen .support-card', { timeout: 5000 });
  await sleep(1000);
  await shot(page, { vp: PHONE, name: `${id}-support`, start: s, desc: 'Phone, support corner.', scenario: id });
  await page.tap('#screen .support-card .row button.linkish');
  await page.waitForSelector('#screen .form-card form.contact', { timeout: 5000 });
  await sleep(1000);
  await shot(page, { vp: PHONE, name: `${id}-form`, start: s, desc: 'Phone, contact form (empty; not submitted).', scenario: id });
  // skip link only; the submit button is never pressed
  await page.tap('#screen .form-card form.contact .row button.linkish[type="button"]');
  await page.waitForSelector('#screen .thanks-card', { timeout: 5000 });
  await sleep(1000);
  await shot(page, { vp: PHONE, name: `${id}-thanks`, start: s, desc: 'Phone, thank-you screen reached via the skip link.', scenario: id });
  await ctx.close();
});

// desktop
add('desktop-opening', async () => {
  const { ctx, page } = await openPage(DESKTOP);
  await shot(page, { vp: DESKTOP, name: 'desktop-opening', start: null, desc: 'Desktop, opening screen with the Start button (Turkish UI).', scenario: 'desktop-opening' });
  await ctx.close();
});
for (const s of [2, 28, 56, 92, 108]) {
  add(`desktop-t${t3(s)}`, async () => {
    const { ctx, page } = await openPage(DESKTOP, { t: s });
    await page.mouse.move(DESKTOP.width - 20, 80); // keep the mouse away from the drops
    const t0 = await pressStart(page, DESKTOP);
    await page.mouse.move(DESKTOP.width - 20, 80);
    await until(t0, 4);
    await shot(page, { vp: DESKTOP, name: `desktop-t${t3(s)}`, start: s, t0, desc: `Desktop, rain started at t=${s}s, 4s after pressing Start.`, scenario: `desktop-t${t3(s)}` });
    await ctx.close();
  });
}
for (const s of [28, 92]) {
  add(`desktop-magnify-t${t3(s)}`, async () => {
    const id = `desktop-magnify-t${t3(s)}`;
    let ok = false;
    for (let attempt = 1; attempt <= 4 && !ok; attempt++) {
      const { ctx, page } = await openPage(DESKTOP, { t: s });
      const t00 = await pressStart(page, DESKTOP);
      await page.mouse.move(DESKTOP.width - 20, 80);
      await sleep(1500 + attempt * 400);
      const g = await liveDrops(page);
      const cands = g.drops
        .filter((d) => (d.type === 'blue' || d.type === 'big') && d.y > 250 && d.y < g.ground - 200)
        .sort((a, b) => rank(b) - rank(a) || a.y - b.y);
      let pick = null;
      for (const d of cands) {
        const speed = (g.ground + 40) / d.fall;
        const p = { x: d.x, y: d.y + speed * 0.05 + 6 };
        if (await canvasAt(page, p.x, p.y)) {
          pick = { d, p };
          break;
        }
      }
      if (!pick) {
        log(`  attempt ${attempt}: no suitable drop`);
        await ctx.close();
        continue;
      }
      await page.mouse.move(pick.p.x, pick.p.y, { steps: 2 });
      const t0 = Date.now();
      await sleep(250);
      const st = await readState(page);
      if (st.focusId !== pick.d.id) {
        log(`  attempt ${attempt}: hover focus=${st.focusId}, expected ${pick.d.id}; retrying`);
        await ctx.close();
        continue;
      }
      const extra = { targetDrop: pick.d.id, targetType: pick.d.type + (pick.d.featured ? ' (featured)' : ''), mousePoint: { x: Math.round(pick.p.x), y: Math.round(pick.p.y) } };
      await until(t0, 0.6);
      const a = await shot(page, { vp: DESKTOP, name: `${id}-a`, start: s, t0, desc: `Desktop, mouse resting on a falling drop at t=${s}s run, ~0.6s after arriving: loupe magnification.`, scenario: id, extra });
      await until(t0, 1.5);
      const b = await shot(page, { vp: DESKTOP, name: `${id}-b`, start: s, t0, desc: 'Desktop, same hover ~1.5s in: magnified drop with its name.', scenario: id, extra });
      ok = !!(a.loupeLabel && b.loupeLabel);
      if (!ok) index.captures.splice(index.captures.indexOf(a), 2);
      await ctx.close();
      void t00;
    }
    if (!ok) throw new Error('could not produce a hover-magnified drop after 4 attempts');
  });
}
add('desktop-end', async () => {
  const { ctx, page } = await openPage(DESKTOP, { t: 111 });
  await page.mouse.move(DESKTOP.width - 20, 80);
  const t0 = await pressStart(page, DESKTOP);
  await page.mouse.move(DESKTOP.width - 20, 80);
  await page.waitForSelector('#dial.ready', { timeout: 25000 });
  await sleep(700);
  await shot(page, { vp: DESKTOP, name: 'desktop-end-23', start: 111, t0, desc: 'Desktop, rain over: the dial shows 2:3 and waits for a click.', scenario: 'desktop-end' });
  await ctx.close();
});

// languages
add('phone-ar-opening', async () => {
  const { ctx, page } = await openPage(PHONE);
  await setLang(page, 'ar');
  await sleep(600);
  await shot(page, { vp: PHONE, name: 'phone-ar-opening', start: null, desc: 'Phone, opening screen with Arabic chosen in the language picker.', scenario: 'phone-ar-opening' });
  await ctx.close();
});
for (const code of ['ar', 'de']) {
  add(`phone-${code}-t056`, async () => {
    const { ctx, page } = await openPage(PHONE, { t: 56 });
    await setLang(page, code);
    await sleep(400);
    const t0 = await pressStart(page, PHONE);
    await until(t0, 4);
    await shot(page, { vp: PHONE, name: `phone-${code}-t056`, start: 56, t0, desc: `Phone, ${code === 'ar' ? 'Arabic' : 'German'} UI, rain started at t=56s, 4s after pressing Start.`, scenario: `phone-${code}-t056` });
    await ctx.close();
  });
}

// reduced motion
for (const s of [28, 92]) {
  add(`phone-reduced-t${t3(s)}`, async () => {
    const { ctx, page } = await openPage(PHONE, { t: s, reduced: 1 });
    const t0 = await pressStart(page, PHONE);
    await until(t0, 4);
    await shot(page, { vp: PHONE, name: `phone-reduced-t${t3(s)}`, start: s, t0, desc: `Phone, reduced-motion mode (?reduced=1), rain started at t=${s}s, 4s after pressing Start.`, scenario: `phone-reduced-t${t3(s)}` });
    await ctx.close();
  });
}

// ---------------- run ----------------
const selected = ONLY.length ? scenarios.filter((s) => ONLY.some((p) => s.id.startsWith(p))) : scenarios;
if (!selected.length) {
  console.error(`no scenario matches --only ${ONLY.join(',')}. Known: ${scenarios.map((s) => s.id).join(' ')}`);
  await browser.close();
  process.exit(2);
}
const T = Date.now();
log(`Chrome ${index.chromeVersion} (${HEADFUL ? 'headful' : 'new headless'}), ${selected.length} scenario(s) -> ${OUT}`);
let firstGl = null;
for (const sc of selected) {
  log(`> ${sc.id}`);
  try {
    if (!firstGl) {
      // one explicit, logged GL check per run (every scenario also checks in openPage)
      const { ctx, gl } = await openPage(PHONE);
      firstGl = gl;
      index.webgl = gl;
      log(`  WebGL: ${gl.renderer} (webgl2=${gl.webgl2}, painter=${gl.kind})`);
      await ctx.close();
    }
    for (let run = 1; ; run++) {
      const mark = index.captures.length;
      try {
        await sc.fn();
        break;
      } catch (e) {
        // drop this attempt's partial captures; retry only after a dev-server reload
        for (const c of index.captures.splice(mark)) fs.rmSync(path.join(OUT, c.file), { force: true });
        const reloaded = (lastPage && lastPage.__reloaded) || /^RELOADED|Execution context was destroyed|because of a navigation/.test(e.message);
        if (!reloaded || run >= 4) throw e;
        if (!/^RELOADED/.test(e.message)) e.message = `RELOADED: dev server reloaded the page (${e.message})`;
        log(`  ${e.message}; retrying scenario (${run + 1}/4)`);
        await lastPage?.browserContext().close().catch(() => undefined);
        index.reloadRetries = (index.reloadRetries || 0) + 1;
      }
    }
  } catch (e) {
    log(`  FAILED ${sc.id}: ${e.message}`);
    index.failures.push({ scenario: sc.id, error: e.message });
  }
}
index.finishedAt = new Date().toISOString();
index.durationSeconds = Math.round((Date.now() - T) / 1000);
fs.writeFileSync(path.join(OUT, 'index.json'), JSON.stringify(index, null, 2));
await browser.close();
fs.rmSync(PROFILE, { recursive: true, force: true });
log(`done in ${index.durationSeconds}s: ${index.captures.length} PNGs, ${index.failures.length} failure(s). ${OUT}`);
if (index.failures.length) process.exit(1);
