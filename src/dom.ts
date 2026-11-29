type Attrs = Record<string, string | number | boolean | undefined | null | EventListener>;
type Child = Node | string | null | undefined | false;

/** Tiny element builder. Text is always set as text (never innerHTML). */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
export function svg(tag: string, attrs: Record<string, string | number> = {}, ...children: Element[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  children.forEach((c) => el.append(c));
  return el;
}

/** LTR island inside any direction: counter, 2:3, numbers. */
export function ltr(text: string, cls = ''): HTMLElement {
  return h('bdi', { dir: 'ltr', class: cls || undefined }, text);
}

export function $(sel: string): HTMLElement {
  return document.querySelector(sel) as HTMLElement;
}

export const reducedMotion = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
// dev-only: ?reduced=1 forces the reduced-motion path for testing
const forceReduced = import.meta.env.DEV && new URLSearchParams(location.search).get('reduced') === '1';
export function isReduced(): boolean {
  return forceReduced || !!reducedMotion?.matches;
}
