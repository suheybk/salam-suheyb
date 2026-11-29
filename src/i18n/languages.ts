/**
 * The ONE list of supported languages (same 15 as 632games; native names from its I18N table).
 * Adding a language = add one line here + add `i18n/<code>.json`.
 * A language listed here without a json file still works: every key falls back to English.
 * `code` must match the json file name and a BCP 47 primary tag (matched against navigator.languages).
 * Narration audio is Turkish only; other languages get subtitles in their own language.
 */
export interface Language {
  code: string;
  native: string;
  rtl: boolean;
}

export const LANGUAGES: Language[] = [
  { code: 'tr', native: 'Türkçe', rtl: false },
  { code: 'en', native: 'English', rtl: false },
  { code: 'ar', native: 'العربية', rtl: true },
  { code: 'es', native: 'Español', rtl: false },
  { code: 'fr', native: 'Français', rtl: false },
  { code: 'de', native: 'Deutsch', rtl: false },
  { code: 'ru', native: 'Русский', rtl: false },
  { code: 'pt', native: 'Português', rtl: false },
  { code: 'id', native: 'Bahasa Indonesia', rtl: false },
  { code: 'hi', native: 'हिन्दी', rtl: false },
  { code: 'ur', native: 'اردو', rtl: true },
  { code: 'bn', native: 'বাংলা', rtl: false },
  { code: 'zh', native: '中文', rtl: false },
  { code: 'ja', native: '日本語', rtl: false },
  { code: 'ms', native: 'Bahasa Melayu', rtl: false },
];

export const FALLBACK_LANG = 'en';
