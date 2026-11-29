// Build-time checks (run by `npm run build`): i18n completeness + drops.json sanity.
// Missing keys only WARN (the app falls back to English at runtime); broken data FAILS the build.
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const warn = (m) => console.warn(`\x1b[33m[i18n] ${m}\x1b[0m`);
const errors = [];

const langSrc = readFileSync(resolve(root, 'src/i18n/languages.ts'), 'utf8');
const codes = [...langSrc.matchAll(/code:\s*'([^']+)'/g)].map((m) => m[1]);
const flatten = (o, p = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    if (k.startsWith('_')) continue;
    const key = p ? `${p}.${k}` : k;
    if (v && typeof v === 'object') flatten(v, key, out);
    else out[key] = v;
  }
  return out;
};
const load = (code) => {
  const f = resolve(root, `i18n/${code}.json`);
  if (!existsSync(f)) return null;
  try {
    return flatten(JSON.parse(readFileSync(f, 'utf8')));
  } catch (e) {
    errors.push(`i18n/${code}.json is not valid JSON: ${e.message}`);
    return {};
  }
};

const en = load('en');
if (!en) errors.push('i18n/en.json (fallback language) is missing');
let warnings = 0;
for (const code of codes) {
  if (code === 'en') continue;
  const d = load(code);
  if (!d) {
    warn(`${code}: i18n/${code}.json missing — whole language falls back to English`);
    warnings++;
    continue;
  }
  // drops.<id>.name keys are optional overrides; everything else should exist in every language
  const missing = Object.keys(en || {}).filter((k) => !(k in d) && !/^drops\.[^.]+\.name$/.test(k));
  if (missing.length) {
    warnings++;
    warn(`${code}: ${missing.length} key(s) missing, English used: ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', …' : ''}`);
  }
}

// drops.json
const data = JSON.parse(readFileSync(resolve(root, 'data/drops.json'), 'utf8'));
const drops = data.drops || [];
const ids = new Set();
const TYPES = ['blue', 'grey', 'big', 'last'];
const ERAS = ['kokler', 'atolye', 'urunler', 'saganak', 'bulusmalar', 'son'];
for (const d of drops) {
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/.test(d.id)) errors.push(`drop id "${d.id}" does not match ^[a-z0-9][a-z0-9_-]{0,63}$`);
  if (ids.has(d.id)) errors.push(`duplicate drop id "${d.id}"`);
  ids.add(d.id);
  if (!TYPES.includes(d.type)) errors.push(`${d.id}: bad type ${d.type}`);
  if (!ERAS.includes(d.era)) errors.push(`${d.id}: bad era ${d.era}`);
  if ('rain' in d && typeof d.rain !== 'boolean') errors.push(`${d.id}: "rain" must be true or false`);
  if ('soon' in d && typeof d.soon !== 'boolean') errors.push(`${d.id}: "soon" must be true or false`);
  if (d.image && !existsSync(resolve(root, 'public/img/drops', d.image))) errors.push(`${d.id}: image public/img/drops/${d.image} not found`);
  if (d.featured && d.rain === false) warn(`${d.id}: featured but rain:false — it will not fall`);
  if (d.descKey && en && !(d.descKey in en)) {
    warn(`${d.id}: ${d.descKey} missing in en.json`);
    warnings++;
  }
}
if (drops.length > 300) errors.push(`${drops.length} drops; the backend accepts at most 300 ids`);
if (drops.filter((d) => d.type === 'last').length !== 1) errors.push('exactly one "last" drop is required');
const featured = drops.filter((d) => d.featured).length;
if (featured > 12) warn(`${featured} featured drops (max 12): featured is ignored until fixed`);
if (data._status) console.log(`[drops] ${drops.length} drops, ${drops.filter((d) => d.rain !== false).length} falling — status: ${data._status}`);

if (errors.length) {
  errors.forEach((e) => console.error(`\x1b[31m[check] ${e}\x1b[0m`));
  process.exit(1);
}
console.log(`[i18n] ${codes.length} languages checked, ${warnings} warning(s)`);
