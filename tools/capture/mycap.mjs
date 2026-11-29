// quick checks: node mycap.mjs <name> <phone|desktop> <query> <sec,sec,...> [extraParams...]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const [name, vpName, query, secs, action = ''] = process.argv.slice(2);
const OUT = path.resolve('out-my');
fs.mkdirSync(OUT, { recursive: true });
const vp = vpName === 'desktop' ? { width: 1440, height: 900, deviceScaleFactor: 1, isMobile: false, hasTouch: false } : { width: 390, height: 844, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--mute-audio', '--lang=tr-TR', '--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--disable-software-rasterizer', '--hide-scrollbars', '--disable-background-timer-throttling'],
});
const page = await browser.newPage();
await page.setViewport(vp);
page.on('pageerror', (e) => console.log('[pageerror]', String(e).slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)); });
await page.goto(`http://localhost:5181/?${query}`, { waitUntil: 'load' });
await page.waitForSelector('#screen .opening button.btn.primary');
await page.waitForFunction(() => window.__cinema && window.__rain && window.__rain.rendererKind === 'gl', { timeout: 20000 }).catch(() => console.log('no gl'));
await new Promise((r) => setTimeout(r, 1700));
if (action === 'opening') {
  await page.screenshot({ path: path.join(OUT, `${name}-opening.png`) });
  await browser.close();
  process.exit(0);
}
if (vp.hasTouch) await page.tap('#screen .opening button.btn.primary');
else { await page.mouse.move(vp.width - 20, 80); await page.click('#screen .opening button.btn.primary'); await page.mouse.move(vp.width - 20, 80); }
const t0 = Date.now();
for (const s of secs.split(',').map(Number)) {
  await new Promise((r) => setTimeout(r, Math.max(0, t0 + s * 1000 - Date.now())));
  if (action === 'catch' && s === Number(secs.split(',')[0])) {
    // tap the lowest visible blue drop
    const p = await page.evaluate(() => {
      const r = window.__rain;
      const c = r.live.filter((l) => l.s === 1 && l.d.type !== 'grey' && l.y > 300 && l.y < r.ground - 80).sort((a, b) => b.y - a.y)[0];
      return c ? { x: c.x, y: c.y + 4 } : null;
    });
    if (p) { if (vp.hasTouch) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y); }
    console.log('tapped', p);
  }
  const st = await page.evaluate(() => ({ t: window.__rain.elapsed.toFixed(2), counter: document.querySelector('#dial .dial-text').textContent }));
  await page.screenshot({ path: path.join(OUT, `${name}-${s}.png`) });
  console.log(name, s, st);
}
await browser.close();
