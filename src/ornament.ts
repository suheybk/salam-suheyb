/**
 * The manuscript furniture of the screens, all inline SVG drawn by hand in one line weight:
 * corner illumination for panels, the gilt divider with its rosette, and the small line icons.
 * No files, no fonts: colour comes from CSS (currentColor), so the same drawings serve the cream
 * pages and the night page of the verse.
 */
import { h, svg } from './dom';

/** a corner of illumination: a double rule bending round, a tulip bud, two gilt dots */
function corner(pos: 'tl' | 'tr' | 'bl' | 'br'): SVGElement {
  return svg(
    'svg',
    { viewBox: '0 0 56 56', class: `corner ${pos}`, 'aria-hidden': 'true' },
    svg('path', { d: 'M3 54V16C3 8.8 8.8 3 16 3h38', class: 'c-line' }),
    svg('path', { d: 'M9 54V19c0-5.5 4.5-10 10-10h35', class: 'c-line thin' }),
    svg('path', { d: 'M15 15c5.6-1.9 11.2-.6 14.6 4.4-5.9 1.6-11.2.3-14.6-4.4z', class: 'c-leaf' }),
    svg('path', { d: 'M15 15c-1.9 5.6-.6 11.2 4.4 14.6 1.6-5.9.3-11.2-4.4-14.6z', class: 'c-leaf' }),
    svg('path', { d: 'M15 15l9.5 9.5', class: 'c-line thin' }),
    svg('circle', { cx: 38, cy: 6, r: 1.5, class: 'c-dot' }),
    svg('circle', { cx: 6, cy: 38, r: 1.5, class: 'c-dot' }),
    svg('circle', { cx: 25.5, cy: 25.5, r: 1.8, class: 'c-dot' }),
  );
}

/** the four corners of an illuminated panel */
export function corners(): HTMLElement {
  return h('div', { class: 'corners', 'aria-hidden': 'true' }, corner('tl') as unknown as Node, corner('tr') as unknown as Node, corner('bl') as unknown as Node, corner('br') as unknown as Node);
}

/** the gilt divider: two hairlines and an eight-petalled rosette */
export function divider(cls = ''): HTMLElement {
  const petals: SVGElement[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const x = 60 + Math.cos(a) * 4.6;
    const y = 8 + Math.sin(a) * 4.6;
    petals.push(svg('circle', { cx: x.toFixed(2), cy: y.toFixed(2), r: 1.7, class: 'r-petal' }));
  }
  return h(
    'div',
    { class: `divider ${cls}`.trim(), 'aria-hidden': 'true' },
    svg(
      'svg',
      { viewBox: '0 0 120 16' },
      svg('path', { d: 'M2 8h46M72 8h46', class: 'r-line' }),
      svg('path', { d: 'M8 5.5h34M78 10.5h34', class: 'r-line thin' }),
      ...petals,
      svg('circle', { cx: 60, cy: 8, r: 2.2, class: 'r-heart' }),
    ) as unknown as Node,
  );
}

/** hand-drawn line icons (24 × 24, round 1.5 strokes) */
const ICONS: Record<string, string[]> = {
  flight: ['M12 2.8c.9 0 1.4 1 1.4 2.3v4.7l7.1 4.3v1.8l-7.1-2.2v4.4l2.1 1.7v1.5L12 20.4l-3.5.9v-1.5l2.1-1.7v-4.4l-7.1 2.2v-1.8l7.1-4.3V5.1c0-1.3.5-2.3 1.4-2.3z'],
  hotel: ['M3.5 20.5h17', 'M5 20.5V9.6L12 4l7 5.6v10.9', 'M10 20.5v-4.3a2 2 0 014 0v4.3', 'M12 8.6v.01', 'M8 12.2h1.6M14.4 12.2H16'],
  tour: ['M3.5 6.2l5.5-2 6 2 5.5-2v13.6l-5.5 2-6-2-5.5 2z', 'M9 4.2v13.6', 'M15 6.2v13.6', 'M6 10.5c1 .9 2 1 3 .4M15 13.4c1.2-.9 2.4-1 3.6-.2'],
  gift: ['M4.5 10.5h15v10h-15z', 'M3.5 7.5h17v3h-17z', 'M12 7.5v13', 'M12 7.5C10.6 4.6 7 3.9 7 5.8s3.4 1.7 5 1.7z', 'M12 7.5c1.4-2.9 5-3.6 5-1.7s-3.4 1.7-5 1.7z'],
  contact: ['M4 5.5h16v13H4z', 'M9 11.2a2 2 0 100-.01', 'M6.4 16c.5-1.6 1.5-2.4 2.6-2.4s2.1.8 2.6 2.4', 'M14 10h3.5M14 13h3.5'],
  meet: ['M4.5 6.5h15v13h-15z', 'M4.5 10.5h15', 'M8.5 4v4M15.5 4v4', 'M9 14.5l2 2 4-4'],
  share: ['M12 3.8v11', 'M8 7.6l4-3.8 4 3.8', 'M6 11.5H5v8.7h14v-8.7h-1'],
  again: ['M5.4 12a6.6 6.6 0 1 0 2-4.7', 'M5 4.6v3.6h3.6'],
  site: ['M12 3.5a8.5 8.5 0 100 17 8.5 8.5 0 000-17z', 'M3.5 12h17', 'M12 3.5c2.4 2.4 3.4 5.2 3.4 8.5s-1 6.1-3.4 8.5c-2.4-2.4-3.4-5.2-3.4-8.5s1-6.1 3.4-8.5z'],
  hunt: ['M12 20.5s6-5.4 6-10.2a6 6 0 10-12 0c0 4.8 6 10.2 6 10.2z', 'M12 7.6l.9 1.9 2 .3-1.5 1.4.4 2-1.8-1-1.8 1 .4-2-1.5-1.4 2-.3z'],
  check: ['M6 12.5l4 4 8-9'],
  listen: ['M8 5.5v13l10-6.5z'],
  drop: ['M12 3.2c3.5 4.4 6.2 8 6.2 11.2a6.2 6.2 0 01-12.4 0c0-3.2 2.7-6.8 6.2-11.2z'],
};

export function icon(name: keyof typeof ICONS | string, cls = 'ico'): SVGElement {
  return svg('svg', { viewBox: '0 0 24 24', class: cls, 'aria-hidden': 'true', focusable: 'false' }, ...(ICONS[name] ?? []).map((d) => svg('path', { d })));
}
