import { FALLBACK_LANG, LANGUAGES, type Language } from './languages';

type Dict = { [k: string]: string | Dict };

// Each language file becomes its own lazily loaded chunk.
const loaders = import.meta.glob<Dict>('../../i18n/*.json', { import: 'default' });
const STORAGE_KEY = 'damlaya.lang';

let current: Language = LANGUAGES.find((l) => l.code === FALLBACK_LANG) ?? LANGUAGES[0];
let dict: Dict = {};
let fallback: Dict = {};
const listeners: Array<() => void> = [];

function loaderFor(code: string) {
  return loaders[`../../i18n/${code}.json`];
}

export function detectLanguage(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved && LANGUAGES.some((l) => l.code === saved)) return saved;
  } catch {
    /* storage blocked */
  }
  const prefs = (navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]) || [];
  for (const p of prefs) {
    if (!p) continue;
    const primary = p.toLowerCase().split('-')[0];
    const hit = LANGUAGES.find((l) => l.code.toLowerCase() === p.toLowerCase() || l.code.toLowerCase() === primary);
    if (hit) return hit.code;
  }
  return FALLBACK_LANG;
}

export async function setLanguage(code: string, persist = false): Promise<void> {
  const lang = LANGUAGES.find((l) => l.code === code) ?? LANGUAGES.find((l) => l.code === FALLBACK_LANG)!;
  const [main, fb] = await Promise.all([
    loaderFor(lang.code)?.().catch(() => ({} as Dict)) ?? Promise.resolve({} as Dict),
    Object.keys(fallback).length
      ? Promise.resolve(fallback)
      : loaderFor(FALLBACK_LANG)?.().catch(() => ({} as Dict)) ?? Promise.resolve({} as Dict),
  ]);
  current = lang;
  dict = main;
  fallback = fb;
  if (persist) {
    try {
      localStorage.setItem(STORAGE_KEY, lang.code);
    } catch {
      /* ignore */
    }
  }
  const html = document.documentElement;
  html.lang = lang.code;
  html.dir = lang.rtl ? 'rtl' : 'ltr';
  document.title = t('meta.title');
  listeners.forEach((fn) => fn());
}

export function onLanguageChange(fn: () => void): void {
  listeners.push(fn);
}

export function lang(): Language {
  return current;
}

function lookup(d: Dict, key: string): string | undefined {
  let node: string | Dict | undefined = d;
  for (const part of key.split('.')) {
    if (node == null || typeof node === 'string') return undefined;
    node = node[part];
  }
  return typeof node === 'string' ? node : undefined;
}

export function has(key: string): boolean {
  return lookup(dict, key) !== undefined || lookup(fallback, key) !== undefined;
}

/** Translate; missing keys fall back to English, then to the key itself. */
export function t(key: string, vars?: Record<string, string | number>): string {
  let s = lookup(dict, key) ?? lookup(fallback, key) ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

/** Optional translation: undefined when neither language has it. */
export function tOpt(key: string | null | undefined): string | undefined {
  if (!key) return undefined;
  return lookup(dict, key) ?? lookup(fallback, key);
}

/** Only the current language, no English fallback. */
export function tOwn(key: string): string | undefined {
  return lookup(dict, key);
}

/** Locale-correct upper case (Turkish dotted/dotless i). */
export function upper(s: string): string {
  return s.toLocaleUpperCase(current.code === 'tr' ? 'tr' : current.code);
}
