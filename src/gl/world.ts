/**
 * The procedural world: one set of layered silhouettes per era (far ridge, mid landmarks, near
 * foreground), plus glows (lit windows, lamps, the clock face), light shafts, mist banks and
 * dust motes. Everything is flat geometry at depth; depth, haze and light come from shaders.
 * No assets are downloaded. No project names here: eras are scenery only.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LineSegments,
  Mesh,
  NormalBlending,
  Path,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  type IUniform,
  type Texture,
} from 'three';
import { prng } from '../data';
import * as S from './shaders';

export type U<T> = IUniform<T>;

/** world uniforms shared by every material (blended per frame from the era looks) */
export interface Globals {
  uTime: U<number>;
  uSil: U<Color>;
  uFogCol: U<Color>;
  uMist: U<number>;
  uMistCol: U<Color>;
  uRim: U<Color>;
  uFlash: U<number>;
  uPR: U<number>;
  tNoise: U<Texture>;
  /** game seconds since the current chapter began (lamps light one by one) */
  uEraT: U<number>;
}

export const FAR = 330;
export const MID = 140;
export const NEAR = 62;
export const BANK = 41;

// ---------- shapes ----------
function poly(pts: number[][]): Shape {
  const s = new Shape();
  pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

function rect(x: number, y: number, w: number, h: number): Shape {
  return poly([
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ]);
}

function ridge(x0: number, x1: number, step: number, base: number, fn: (x: number) => number): Shape {
  const pts: number[][] = [[x0, base]];
  for (let x = x0; x <= x1 + 1e-6; x += step) pts.push([x, fn(x)]);
  pts.push([x1, base]);
  return poly(pts);
}

function ellipse(x: number, y: number, rx: number, ry: number, a0 = 0, a1 = Math.PI * 2): Shape {
  const s = new Shape();
  s.absellipse(x, y, rx, ry, a0, a1, false, 0);
  return s;
}

/** Ottoman pencil minaret: shaft, two balconies, a tall cone and a finial */
function minaret(x: number, h: number, w: number): Shape[] {
  return [
    rect(x - w / 2, -2, w, h + 2),
    rect(x - w * 0.85, h * 0.58, w * 1.7, w * 0.45),
    rect(x - w * 0.8, h * 0.8, w * 1.6, w * 0.4),
    poly([
      [x - w * 0.56, h],
      [x + w * 0.56, h],
      [x, h + w * 4.2],
    ]),
    rect(x - w * 0.06, h + w * 4.0, w * 0.12, w * 1.2),
  ];
}

function dome(x: number, base: number, r: number, drum = 0): Shape[] {
  const out: Shape[] = [];
  if (drum) out.push(rect(x - r * 0.92, base, r * 1.84, drum));
  out.push(ellipse(x, base + drum, r, r * 0.92, 0, Math.PI));
  out.push(rect(x - r * 0.05, base + drum + r * 0.9, r * 0.1, r * 0.35));
  return out;
}

function blocks(x0: number, x1: number, seed: number, hMin: number, hMax: number, wMin: number, wMax: number, skip: [number, number][] = []) {
  const r = prng(seed);
  const shapes: Shape[] = [];
  const tops: { x: number; w: number; h: number }[] = [];
  let x = x0;
  while (x < x1) {
    const w = wMin + r() * (wMax - wMin);
    const hh = hMin + Math.pow(r(), 1.6) * (hMax - hMin);
    if (!skip.some(([a, b]) => x + w > a && x < b)) {
      shapes.push(rect(x, -12, w - 0.25, hh + 12));
      tops.push({ x, w: w - 0.25, h: hh });
    }
    x += w;
  }
  return { shapes, tops };
}

function palm(x: number, h: number, lean: number): Shape[] {
  const out: Shape[] = [];
  const pts: number[][] = [];
  const back: number[][] = [];
  const N = 10;
  for (let i = 0; i <= N; i++) {
    const k = i / N;
    const cx = x + lean * k * k;
    const cy = -2 + (h + 2) * k;
    const w = 0.42 - 0.18 * k;
    pts.push([cx - w, cy]);
    back.unshift([cx + w, cy]);
  }
  out.push(poly([...pts, ...back]));
  const tx = x + lean;
  const ty = h;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.3;
    const dir = Math.cos(a);
    const len = 4.2 + (i % 3) * 0.6;
    const up = Math.sin(a) * 0.9 + 0.6;
    const leaf: number[][] = [];
    const leafB: number[][] = [];
    for (let j = 0; j <= 8; j++) {
      const k = j / 8;
      const lx = tx + dir * len * k;
      const ly = ty + up * len * k * 0.6 - k * k * 3.0;
      const w = Math.sin(k * Math.PI) * 0.38;
      leaf.push([lx, ly + w]);
      leafB.unshift([lx, ly - w]);
    }
    out.push(poly([...leaf, ...leafB]));
  }
  return out;
}

function reeds(x0: number, x1: number, seed: number, n: number, hMax: number, denseEdges = true): Shape[] {
  const r = prng(seed);
  const out: Shape[] = [];
  for (let i = 0; i < n; i++) {
    let k = r();
    if (denseEdges) k = k < 0.5 ? Math.pow(k * 2, 2.2) / 2 : 1 - Math.pow((1 - k) * 2, 2.2) / 2;
    const x = x0 + k * (x1 - x0);
    const h = hMax * (0.35 + r() * 0.65);
    const lean = (r() - 0.5) * h * 0.35;
    const w = 0.05 + r() * 0.05;
    out.push(
      poly([
        [x - w, -1],
        [x + w, -1],
        [x + lean * 0.6 + w * 0.3, h * 0.7],
        [x + lean, h],
        [x + lean * 0.6 - w * 0.3, h * 0.7],
      ]),
    );
    if (r() < 0.35) out.push(ellipse(x + lean, h - 0.2, 0.09, 0.45));
  }
  return out;
}

function heads(x0: number, x1: number, seed: number, y: number, s: number): Shape[] {
  const r = prng(seed);
  const out: Shape[] = [];
  let x = x0;
  while (x < x1) {
    const k = s * (0.85 + r() * 0.3);
    out.push(ellipse(x, y + k * 1.35 + r() * 0.2, k * 0.42, k * 0.5));
    out.push(poly([
      [x - k * 1.0, -3],
      [x + k * 1.0, -3],
      [x + k * 0.95, y + k * 0.55],
      [x + k * 0.45, y + k * 0.9],
      [x - k * 0.45, y + k * 0.9],
      [x - k * 0.95, y + k * 0.55],
    ]));
    x += k * (1.2 + r() * 0.6);
  }
  return out;
}

function pointedArch(cx: number, w: number, sill: number, spring: number, apex: number): Path {
  const p = new Path();
  const hw = w / 2;
  p.moveTo(cx - hw, sill);
  p.lineTo(cx + hw, sill);
  p.lineTo(cx + hw, spring);
  p.quadraticCurveTo(cx + hw, apex - (apex - spring) * 0.25, cx, apex);
  p.quadraticCurveTo(cx - hw, apex - (apex - spring) * 0.25, cx - hw, spring);
  p.closePath();
  return p;
}

// ---------- materials ----------
export class Era {
  readonly group = new Group();
  readonly opacity: U<number> = { value: 0 };
  /** extra per-era animated hooks */
  readonly tick: ((t: number) => void)[] = [];
  /** scenes within the era, shown one at a time (the roots travel) */
  subs?: Group[];
  constructor(readonly id: string) {}
}

function silMesh(shapes: Shape[], g: Globals, era: Era, depth: number, fog: number, mistH = 6, color?: Color): Mesh {
  const geo = new ShapeGeometry(shapes, 14);
  const mat = new ShaderMaterial({
    uniforms: {
      uCol: color ? { value: color } : g.uSil,
      uFogCol: g.uFogCol,
      uFog: { value: fog },
      uOpacity: era.opacity,
      uMist: g.uMist,
      uMistH: { value: mistH },
      uRim: g.uRim,
      uRimAmt: { value: fog * 0.6 },
      uFlash: g.uFlash,
      tNoise: g.tNoise,
    },
    vertexShader: S.silVert,
    fragmentShader: S.silFrag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
  });
  const m = new Mesh(geo, mat);
  m.position.z = -depth;
  m.renderOrder = 1000 - depth;
  m.frustumCulled = false;
  return m;
}

interface GlowSpec {
  x: number;
  y: number;
  z: number;
  size: number;
  aspect?: number;
  pane?: boolean;
  color: [number, number, number];
  flicker?: number;
  /** chapter second at which this light comes on (0: always on) */
  on?: number;
}

function glowMesh(list: GlowSpec[], g: Globals, era: Era, depth: number, opacity?: U<number>): Mesh {
  const geo = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const aP = new Float32Array(list.length * 4);
  const aC = new Float32Array(list.length * 4);
  const aS = new Float32Array(list.length * 3);
  list.forEach((s, i) => {
    aP.set([s.x, s.y, s.z, s.size], i * 4);
    aC.set([...s.color, s.flicker ?? 0], i * 4);
    aS.set([s.aspect ?? 1, s.pane ? 1 : 0, s.on ?? 0], i * 3);
  });
  geo.setAttribute('aP', new InstancedBufferAttribute(aP, 4));
  geo.setAttribute('aC', new InstancedBufferAttribute(aC, 4));
  geo.setAttribute('aS', new InstancedBufferAttribute(aS, 3));
  geo.instanceCount = list.length;
  const mat = new ShaderMaterial({
    uniforms: { uTime: g.uTime, uOpacity: opacity ?? era.opacity, uEraT: g.uEraT },
    vertexShader: S.glowVert,
    fragmentShader: S.glowFrag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
  });
  const m = new Mesh(geo, mat);
  m.position.z = -depth + 0.1;
  m.renderOrder = 1000 - depth + 0.5;
  m.frustumCulled = false;
  return m;
}

function trapezoid(topW: number, botW: number, len: number): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute([-topW / 2, 0, 0, topW / 2, 0, 0, -botW / 2, -len, 0, botW / 2, -len, 0], 3));
  g.setAttribute('uv', new Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2));
  g.setIndex([0, 2, 1, 1, 2, 3]);
  return g;
}

/** a beam of light from (x, y) pointing at angle (radians, 0 = straight down) */
function shaft(g: Globals, era: Era, x: number, y: number, depth: number, topW: number, botW: number, len: number, angle: number, color: string, intensity: number, seed = 0): Mesh {
  const mat = new ShaderMaterial({
    uniforms: {
      tNoise: g.tNoise,
      uCol: { value: new Color(color) },
      uInt: { value: intensity },
      uOpacity: era.opacity,
      uTime: g.uTime,
      uSeed: { value: seed },
    },
    vertexShader: S.uvVert,
    fragmentShader: S.shaftFrag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
    side: DoubleSide,
  });
  const m = new Mesh(trapezoid(topW, botW, len), mat);
  m.position.set(x, y, -depth);
  m.rotation.z = angle;
  m.renderOrder = 1000 - depth + 0.7;
  m.frustumCulled = false;
  return m;
}

function mist(g: Globals, era: Era, depth: number, width: number, height: number, y: number, amt: number, seed: number, color?: Color): Mesh {
  const mat = new ShaderMaterial({
    uniforms: {
      tNoise: g.tNoise,
      uCol: color ? { value: color } : g.uMistCol,
      uAmt: { value: amt },
      uOpacity: { value: 1 },
      uTime: g.uTime,
      uSeed: { value: seed },
    },
    vertexShader: S.uvVert,
    fragmentShader: S.mistFrag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: NormalBlending,
  });
  // global mist strength × era opacity
  const amtU = mat.uniforms.uAmt;
  const base = amt;
  era.tick.push(() => (amtU.value = base * g.uMist.value));
  mat.uniforms.uOpacity = era.opacity;
  const m = new Mesh(new PlaneGeometry(width, height), mat);
  m.position.set(0, y + height / 2, -depth);
  m.renderOrder = 1000 - depth + 0.8;
  m.frustumCulled = false;
  return m;
}

function motes(g: Globals, era: Era, x: number, y: number, depth: number, w: number, h: number, n: number): Points {
  const r = prng(77);
  const pos = new Float32Array(n * 3);
  const ph = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const k = r();
    pos.set([x + (r() - 0.5) * w * (0.3 + k * 0.7), y - k * h, -depth + (r() - 0.5) * 3], i * 3);
    ph[i] = r();
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('aPhase', new Float32BufferAttribute(ph, 1));
  const mat = new ShaderMaterial({
    uniforms: { uTime: g.uTime, uPR: g.uPR, uOpacity: era.opacity, uCol: { value: new Color('#ffd9a0') } },
    vertexShader: S.moteVert,
    fragmentShader: S.moteFrag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
  });
  const p = new Points(geo, mat);
  p.renderOrder = 1000 - depth + 0.9;
  p.frustumCulled = false;
  return p;
}

// ---------- the shared ground: shore bank and near ground strip ----------
function ground(g: Globals, era: Era, seed: number, rough = 0.6): Mesh[] {
  const r = prng(seed);
  const ph = r() * 10;
  const near = ridge(-180, 180, 2, -20, (x) => 0.6 + Math.sin(x * 0.11 + ph) * rough * 0.8 + Math.sin(x * 0.37 + ph * 2) * rough * 0.3);
  const bank = ridge(-120, 120, 1.5, -6, (x) => 0.12 + Math.abs(Math.sin(x * 0.7 + ph)) * 0.08);
  return [silMesh([near], g, era, NEAR + 4, 0.04, 2.5), silMesh([bank], g, era, BANK, 0.0, 0.6)];
}

const W = (h: string): [number, number, number] => {
  const c = new Color(h);
  return [c.r, c.g, c.b];
};

function windowsFor(tops: { x: number; w: number; h: number }[], seed: number, lit: number, color: string, z = 0.05, size = 0.42, onSpan = 0): GlowSpec[] {
  const r = prng(seed);
  const out: GlowSpec[] = [];
  const c = W(color);
  for (const b of tops) {
    for (let yy = 1.2; yy < b.h - 0.8; yy += 1.25)
      for (let xx = b.x + 0.7; xx < b.x + b.w - 0.5; xx += 1.0)
        if (r() < lit) {
          const k = 0.55 + r() * 0.6;
          out.push({ x: xx, y: yy, z, size, aspect: 1.25, pane: true, color: [c[0] * k, c[1] * k, c[2] * k], flicker: r() < 0.08 ? r() : 0, on: onSpan && r() < 0.7 ? 0.3 + r() * onSpan : 0 });
        }
  }
  return out;
}

// ---------- illustrative detail ----------
/**
 * Manuscript gold line work: a hairline traced along the outline of the nearest silhouettes,
 * as an illuminator would gild the edge of a drawing. Additive, faint, fading with the era.
 */
function goldLines(shapes: Shape[], g: Globals, era: Era, depth: number, strength = 0.42, minY = -0.4, outline = false): LineSegments {
  const pts: number[] = [];
  if (outline) {
    for (const s of shapes) {
      const ring = s.extractPoints(10).shape;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i];
        const b = ring[(i + 1) % ring.length];
        // only the drawn edges above the waterline; never the hidden base
        if (a.y < minY && b.y < minY) continue;
        pts.push(a.x, a.y, 0, b.x, b.y, 0);
      }
    }
  } else {
    // the upper envelope of the whole layer: one continuous profile, no inner lines
    const polys = shapes.map((s) => {
      const ring = s.extractPoints(10).shape;
      let x0 = Infinity;
      let x1 = -Infinity;
      for (const p of ring) {
        x0 = Math.min(x0, p.x);
        x1 = Math.max(x1, p.x);
      }
      return { ring, x0, x1 };
    });
    const lo = Math.min(...polys.map((p) => p.x0));
    const hi = Math.max(...polys.map((p) => p.x1));
    const step = 0.08;
    let prev: [number, number] | null = null;
    for (let x = lo; x <= hi; x += step) {
      let top = -Infinity;
      for (const p of polys) {
        if (x < p.x0 || x > p.x1) continue;
        const r = p.ring;
        for (let i = 0; i < r.length; i++) {
          const a = r[i];
          const b = r[(i + 1) % r.length];
          if ((a.x <= x && b.x > x) || (b.x <= x && a.x > x)) top = Math.max(top, a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y));
        }
      }
      const cur: [number, number] | null = top > minY ? [x, top] : null;
      // a jump between separate objects is not drawn as a line
      if (prev && cur && Math.abs(cur[1] - prev[1]) < 1.2) pts.push(prev[0], prev[1], 0, cur[0], cur[1], 0);
      prev = cur;
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pts, 3));
  const mat = new ShaderMaterial({
    uniforms: { uCol: { value: new Color('#d9a95a') }, uA: { value: strength }, uOpacity: era.opacity, uFlash: g.uFlash },
    vertexShader: S.lineVert,
    fragmentShader: S.lineFrag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: AdditiveBlending,
  });
  const l = new LineSegments(geo, mat);
  l.position.z = -depth + 0.05;
  l.renderOrder = 1000 - depth + 0.6;
  l.frustumCulled = false;
  return l;
}

/** the drawn contour of a layer in iron-gall ink, as under the gilding of a miniature */
function inkLines(shapes: Shape[], g: Globals, era: Era, depth: number, strength = 0.55): LineSegments {
  const l = goldLines(shapes, g, era, depth, strength);
  const m = l.material as ShaderMaterial;
  m.uniforms.uCol.value = new Color('#020205');
  m.blending = NormalBlending;
  l.position.z = -depth + 0.04;
  l.renderOrder = 1000 - depth + 0.55;
  return l;
}

/** a few birds crossing the sky, slowly (small life) */
function birds(g: Globals, era: Era, depth: number, y: number, n: number, seed: number, speed = 1.2): Group {
  const r = prng(seed);
  const grp = new Group();
  const items: { m: Mesh; x0: number; y0: number; s: number; ph: number }[] = [];
  for (let i = 0; i < n; i++) {
    const s = 0.35 + r() * 0.25;
    const wing = poly([[-1, 0.35], [-0.5, 0.05], [0, 0], [0.5, 0.05], [1, 0.35], [0.5, 0.15], [0, 0.12], [-0.5, 0.15]].map(([a, b]) => [a * s * 1.6, b * s * 1.6]));
    const m = silMesh([wing], g, era, depth, 0.15, 0.1);
    const x0 = -40 + r() * 30;
    const y0 = y + r() * 6;
    m.position.set(x0, y0, -depth);
    grp.add(m);
    items.push({ m, x0, y0, s, ph: r() * 6 });
  }
  era.tick.push((t) => {
    for (const b of items) {
      const span = 110;
      b.m.position.x = ((((b.x0 + t * speed + 60) % span) + span) % span) - 60;
      b.m.position.y = b.y0 + Math.sin(t * 0.7 + b.ph) * 0.6;
      b.m.scale.y = 0.75 + 0.25 * Math.sin(t * 6 + b.ph * 3);
    }
  });
  return grp;
}

/** an arcade wall: pointed arches cut through it (the haze behind shows through), crenellated top */
function arcade(x0: number, x1: number, base: number, height: number, bay: number, archW: number, archH: number): Shape {
  const top = base + height;
  const s = new Shape();
  s.moveTo(x0, -14);
  s.lineTo(x1, -14);
  s.lineTo(x1, top);
  // crenellations (merlons) along the top
  const m = bay / 2;
  for (let x = x1; x > x0 + 0.01; x -= m) {
    const xa = Math.max(x0, x - m);
    s.lineTo(x, top);
    s.lineTo(x, top + 0.55);
    s.lineTo(x - m * 0.55, top + 0.55);
    s.lineTo(x - m * 0.55, top);
    s.lineTo(xa, top);
  }
  s.lineTo(x0, top);
  s.closePath();
  for (let x = x0 + bay / 2; x < x1 - bay / 2 + 0.01; x += bay) s.holes.push(pointedArch(x, archW, base, base + archH * 0.62, base + archH));
  return s;
}

/** a canopy with depth: a hazier back mass and a dark, ragged front of leaf clusters */
function canopy(x: number, r: number, seed: number): { back: Shape[]; front: Shape[] } {
  const rnd = prng(seed);
  const back: Shape[] = [];
  const front: Shape[] = [rect(x - 0.28, -2, 0.56, r * 1.35 + 2)];
  for (let i = 0; i < 5; i++) {
    const a = rnd() * Math.PI * 2;
    back.push(ellipse(x + Math.cos(a) * r * 0.5 + r * 0.25, r * 1.75 + Math.sin(a) * r * 0.5, r * (0.6 + rnd() * 0.3), r * (0.55 + rnd() * 0.25)));
  }
  for (let i = 0; i < 11; i++) {
    const a = rnd() * Math.PI * 2;
    const k = 0.35 + rnd() * 0.6;
    front.push(ellipse(x + Math.cos(a) * r * k * 0.85, r * 1.5 + Math.sin(a) * r * k * 0.6, r * (0.28 + rnd() * 0.22), r * (0.24 + rnd() * 0.2)));
  }
  return { back, front };
}

/** reflective window grid for buildings by day: dim panes catching the sky */
function paneGrid(tops: { x: number; w: number; h: number }[], seed: number, color: [number, number, number], fill = 0.75): GlowSpec[] {
  const r = prng(seed);
  const out: GlowSpec[] = [];
  for (const b of tops)
    for (let yy = 1.4; yy < b.h - 0.6; yy += 1.3)
      for (let xx = b.x + 0.6; xx < b.x + b.w - 0.4; xx += 0.9)
        if (r() < fill) {
          const k = 0.6 + r() * 0.5;
          out.push({ x: xx, y: yy, z: 0.05, size: 0.36, aspect: 1.3, pane: true, color: [color[0] * k, color[1] * k, color[2] * k] });
        }
  return out;
}

// ---------- eras ----------
export function buildEras(g: Globals): Era[] {
  return [roots(g), ankara(g), workshop(g), downpour(g), gatherings(g), stillSky(g)];
}

/**
 * The roots travel: Mecca at dawn, then Lahore under the Karakoram, then a Canadian winter street.
 * Three scenes in one era (`subs`); each change happens under the mist, like an era change.
 */
function roots(g: Globals): Era {
  const e = new Era('kokler');
  const mecca = new Group();
  const lahore = new Group();
  const canada = new Group();
  e.subs = [mecca, lahore, canada];
  e.group.add(mecca, lahore, canada);

  // ---- Mecca at dawn: rugged hills, the arcade, many slender minarets, the clock tower, palms, rays
  {
    const r = prng(11);
    mecca.add(
      silMesh([ridge(-420, 420, 6, -40, (x) => 22 + Math.abs(Math.sin(x * 0.021)) * 26 + Math.sin(x * 0.083) * 7 + r() * 5)], g, e, FAR, 0.72, 30),
      silMesh([ridge(-260, 260, 4, -30, (x) => 12 + Math.abs(Math.sin(x * 0.037 + 1.7)) * 16 + r() * 3)], g, e, 230, 0.55, 18),
      silMesh(blocks(-200, 200, 8, 2, 7, 4, 10, [[-50, 50]]).shapes, g, e, 190, 0.4, 10),
    );
    const mid: Shape[] = [arcade(-46, 46, 0.6, 6.2, 3.6, 2.4, 4.6), arcade(-40, 40, 6.8, 3.6, 3.6, 2.0, 2.8)];
    for (const [x, h] of [[-40, 30], [-31, 33], [-20, 31], [-9, 34], [27, 32], [38, 30], [46, 28]]) mid.push(...minaret(x, h, 1.5));
    const tx = 15;
    mid.push(rect(tx - 9, -14, 18, 36), rect(tx - 6.5, 22, 13, 20), rect(tx - 5, 42, 10, 12), rect(tx - 4.2, 54, 8.4, 9));
    mid.push(poly([[tx - 1.6, 63], [tx + 1.6, 63], [tx + 0.35, 76], [tx - 0.35, 76]]));
    mid.push(ellipse(tx, 78, 1.1, 1.1));
    mid.push(...blocks(-150, 150, 5, 3, 11, 4, 9, [[-48, 48]]).shapes);
    mecca.add(silMesh(mid, g, e, MID, 0.2, 9), inkLines(mid, g, e, MID, 0.5), goldLines(mid, g, e, MID, 0.3));
    mecca.add(
      glowMesh(
        [
          { x: tx, y: 58.5, z: 0.05, size: 5.6, pane: true, aspect: 1, color: [0.62, 0.46, 0.2] },
          { x: tx, y: 58.5, z: 0.06, size: 4.2, color: [0.5, 0.38, 0.16] },
          { x: tx, y: 58.5, z: 0.06, size: 16, color: [0.22, 0.15, 0.05] },
          { x: tx, y: 78, z: 0.06, size: 3.2, color: [0.9, 0.7, 0.35] },
          // the arcade's lamps come on one by one as the dawn grows
          ...[-38, -28, -18, -8, 2, 24, 34, 44].map((x, i) => ({ x, y: 3.2, z: 0.06, size: 1.6, color: W('#ffcf86'), on: 0.6 + i * 0.6 })),
        ],
        g,
        e,
        MID,
      ),
    );
    const near: Shape[] = [...palm(-14, 9, 1.6), ...palm(-21, 7, -1.2), ...palm(16, 8.5, -1.8), ...palm(28, 10, 1.2), ...palm(-36, 8, 1), ...palm(42, 7.5, -1)];
    mecca.add(silMesh(near, g, e, NEAR, 0.02, 3), goldLines(near, g, e, NEAR, 0.5));
    mecca.add(...ground(g, e, 3));
    mecca.add(mist(g, e, 170, 900, 40, -6, 0.5, 0.33));
    for (let i = 0; i < 7; i++) {
      const a = Math.PI + (i - 3) * 0.2 + 0.05;
      mecca.add(shaft(g, e, -82, -2, 300, 4, 60 + i * 6, 240, a, '#ffb46a', 0.15, i * 0.17));
    }
    mecca.add(birds(g, e, 120, 34, 5, 3, 1.4));
    mecca.add(mist(g, e, 200, 900, 26, -6, 0.85, 0.1), mist(g, e, 100, 500, 14, -5, 0.7, 0.6), mist(g, e, 52, 300, 6, -2, 0.55, 0.9));
  }

  // ---- Lahore under the Karakoram: snow peaks, the great mosque's domes and minarets, the minar
  {
    const r = prng(17);
    const peaks = ridge(-460, 460, 5, -40, (x) => 34 + Math.abs(Math.sin(x * 0.019)) * 46 + Math.abs(Math.sin(x * 0.061 + 1.3)) * 18 + r() * 4);
    lahore.add(silMesh([peaks], g, e, FAR, 0.66, 40));
    // snow on the summits: the same profile, only its upper part, pale
    // snow only on the summits: a thin cap that follows each peak
    const r2 = prng(17);
    const capTop: number[][] = [];
    const capBot: number[][] = [];
    for (let x = -460; x <= 460; x += 5) {
      const y = 34 + Math.abs(Math.sin(x * 0.019)) * 46 + Math.abs(Math.sin(x * 0.061 + 1.3)) * 18 + r2() * 4;
      capTop.push([x, y]);
      capBot.unshift([x, y - Math.max(0, Math.min(9, (y - 66) * 0.45))]);
    }
    lahore.add(silMesh([poly([...capTop, ...capBot])], g, e, FAR - 1, 0.85, 0.1, new Color('#d9dde6')));
    lahore.add(silMesh([ridge(-300, 300, 4, -30, (x) => 10 + Math.abs(Math.sin(x * 0.04 + 0.7)) * 9 + r() * 2)], g, e, 220, 0.5, 14));
    const city = blocks(-200, 200, 19, 2, 8, 3, 7, [[-34, 40]]);
    lahore.add(silMesh(city.shapes, g, e, 180, 0.38, 10));
    // the mosque: a long red-stone base, three bulbous domes, four tall minarets with pavilions
    const mx = -10;
    const mid: Shape[] = [rect(mx - 22, -14, 44, 21)];
    for (const [dx, rr] of [[-11, 4.2], [0, 6], [11, 4.2]]) {
      mid.push(rect(mx + dx - rr * 0.8, 7, rr * 1.6, 2.2));
      mid.push(ellipse(mx + dx, 9.2 + rr * 0.55, rr, rr * 1.05));
      mid.push(poly([[mx + dx - 0.4, 9.2 + rr * 1.5], [mx + dx + 0.4, 9.2 + rr * 1.5], [mx + dx, 9.2 + rr * 1.5 + 2.6]]));
    }
    for (const x of [mx - 26, mx + 26]) mid.push(rect(x - 1.1, -14, 2.2, 42), rect(x - 1.8, 28, 3.6, 1.2), ellipse(x, 30.5, 1.6, 1.9), rect(x - 1.5, 14, 3, 0.8));
    // the minar: a tapering tower on a flared base
    const px = 24;
    mid.push(poly([[px - 6, -14], [px + 6, -14], [px + 4.5, 6], [px + 1.2, 10], [px + 0.8, 40], [px - 0.8, 40], [px - 1.2, 10], [px - 4.5, 6]]));
    mid.push(ellipse(px, 41, 1.3, 1.6), rect(px - 0.08, 42, 0.16, 3));
    lahore.add(silMesh(mid, g, e, MID, 0.24, 8), inkLines(mid, g, e, MID, 0.5), goldLines(mid, g, e, MID, 0.32));
    lahore.add(glowMesh([{ x: mx, y: 3, z: 0.06, size: 22, color: [0.2, 0.12, 0.05] }, ...windowsFor(city.tops, 21, 0.12, '#ffcf86', 0.05, 0.5, 5)], g, e, MID));
    const trees: Shape[] = [];
    for (const [x, rr] of [[-30, 3], [-22, 2.4], [18, 2.6], [32, 3.2], [44, 2.6], [-44, 2.8]]) trees.push(...canopy(x, rr, x * 5).front);
    lahore.add(silMesh(trees, g, e, NEAR, 0.04, 3), goldLines(trees, g, e, NEAR, 0.3));
    lahore.add(...ground(g, e, 5, 0.4));
    lahore.add(birds(g, e, 110, 30, 6, 9, 1.1));
    lahore.add(mist(g, e, 200, 900, 30, -6, 0.75, 0.2), mist(g, e, 100, 500, 14, -5, 0.55, 0.5));
  }

  // ---- a Canadian winter street at dusk: pines, snowy roofs, lit windows, a church spire
  {
    const r = prng(23);
    canada.add(silMesh([ridge(-420, 420, 6, -40, (x) => 10 + Math.sin(x * 0.02) * 5 + r() * 2)], g, e, FAR, 0.6, 20));
    const pines = (x0: number, x1: number, seed: number, hMin: number, hMax: number): Shape[] => {
      const rp = prng(seed);
      const out: Shape[] = [];
      for (let x = x0; x < x1; x += 1.2 + rp() * 2.4) {
        const hh = hMin + rp() * (hMax - hMin);
        const wd = hh * 0.3;
        out.push(poly([[x - wd, -2], [x + wd, -2], [x + wd * 0.55, hh * 0.35], [x + wd * 0.8, hh * 0.35], [x + wd * 0.3, hh * 0.68], [x + wd * 0.5, hh * 0.68], [x, hh], [x - wd * 0.5, hh * 0.68], [x - wd * 0.3, hh * 0.68], [x - wd * 0.8, hh * 0.35], [x - wd * 0.55, hh * 0.35]]));
      }
      return out;
    };
    canada.add(silMesh(pines(-260, 260, 31, 6, 12), g, e, 210, 0.45, 12));
    // the street: houses with steep roofs, snow on the roofs, a church with its spire
    const houses = blocks(-60, 60, 29, 5, 9, 5, 9, [[6, 15]]);
    const roofs: Shape[] = [];
    const snowRoofs: Shape[] = [];
    for (const b of houses.tops) {
      const apex = b.h + b.w * 0.5;
      roofs.push(poly([[b.x - 0.5, b.h], [b.x + b.w + 0.5, b.h], [b.x + b.w * 0.5, apex]]));
      snowRoofs.push(poly([[b.x - 0.5, b.h], [b.x - 0.1, b.h - 0.05], [b.x + b.w * 0.5, apex - 0.55], [b.x + b.w + 0.1, b.h - 0.05], [b.x + b.w + 0.5, b.h], [b.x + b.w * 0.5, apex + 0.05]]));
      if (r() < 0.6) roofs.push(rect(b.x + b.w * 0.72, b.h, 0.7, b.w * 0.42 + 1));
    }
    const church: Shape[] = [rect(6.5, -14, 8, 25), poly([[6, 11], [15, 11], [10.5, 16]]), rect(9, 11, 3, 12), poly([[8.6, 23], [12.4, 23], [10.5, 34]]), rect(10.4, 34, 0.2, 2), rect(9.8, 35, 1.4, 0.2)];
    const midS = [...houses.shapes, ...roofs, ...church];
    canada.add(silMesh(midS, g, e, MID - 40, 0.16, 6), inkLines(midS, g, e, MID - 40, 0.5));
    canada.add(silMesh(snowRoofs, g, e, MID - 40.2, 0.3, 0.1, new Color('#e8edf4')));
    // windows light up one by one as the dusk deepens
    canada.add(glowMesh([...windowsFor(houses.tops, 33, 0.5, '#ffc77a', 0.05, 0.75, 4.5), { x: 10.5, y: 6, z: 0.06, size: 3, aspect: 1.6, pane: true, color: W('#ffd89a'), on: 1.2 }], g, e, MID - 40));
    // snowy ground, lamps, pines in front
    const near: Shape[] = [...pines(-60, -18, 41, 5, 9), ...pines(20, 60, 43, 5, 9)];
    const lamps: GlowSpec[] = [];
    for (const x of [-14, 0, 16]) {
      near.push(rect(x - 0.1, -2, 0.2, 5.6), rect(x - 0.7, 5.4, 1.4, 0.3));
      lamps.push({ x, y: 5.2, z: 0.1, size: 0.9, color: W('#ffe2a8'), on: 0.4 }, { x, y: 5, z: 0.1, size: 6, color: [0.45, 0.32, 0.14], on: 0.4 });
    }
    canada.add(silMesh(near, g, e, NEAR, 0.03, 2), goldLines(near, g, e, NEAR, 0.2), glowMesh(lamps, g, e, NEAR));
    canada.add(silMesh([ridge(-180, 180, 2, -20, (x) => 0.9 + Math.sin(x * 0.13) * 0.4)], g, e, NEAR + 4, 0.5, 0.1, new Color('#c9d3e2')));
    canada.add(mist(g, e, 160, 900, 26, -6, 0.7, 0.4), mist(g, e, 80, 500, 10, -4, 0.5, 0.7));
  }
  return e;
}

/** Ankara by day: the plateau, the great mosque's domes, the tower, apartment rows, trees. */
function ankara(g: Globals): Era {
  const e = new Era('atolye');
  const r = prng(21);
  e.group.add(silMesh([ridge(-420, 420, 8, -40, (x) => 12 + Math.sin(x * 0.017) * 7 + Math.sin(x * 0.05) * 3 + r() * 2)], g, e, FAR, 0.78, 25));
  e.group.add(silMesh([ridge(-280, 280, 5, -30, (x) => 7 + Math.sin(x * 0.03 + 2) * 4 + r() * 1.5)], g, e, 220, 0.6, 14));
  const mx = -15;
  const mid: Shape[] = [rect(mx - 15, -14, 30, 23), ...dome(mx, 9, 9.5, 3), ...dome(mx - 9.5, 9, 4, 1), ...dome(mx + 9.5, 9, 4, 1)];
  for (const x of [mx - 17.5, mx - 14.8, mx + 14.8, mx + 17.5]) mid.push(...minaret(x, 34, 1.15));
  const ax = 16;
  mid.push(rect(ax - 1.3, -14, 2.6, 60), ellipse(ax, 47, 5.2, 2.4), rect(ax - 3.6, 44.5, 7.2, 2.5), rect(ax - 0.2, 49, 0.4, 11));
  const b = blocks(-170, 170, 9, 4, 15, 3, 8, [[mx - 18, mx + 18], [ax - 3, ax + 3]]);
  mid.push(...b.shapes);
  // the courtyard wall of the mosque is an arcade too
  mid.push(arcade(mx - 26, mx - 15, 0, 5, 2.2, 1.4, 3.4), arcade(mx + 15, mx + 26, 0, 5, 2.2, 1.4, 3.4));
  // a flagpole in the courtyard
  mid.push(rect(mx + 22, -14, 0.22, 30));
  e.group.add(silMesh(blocks(-260, 260, 27, 3, 10, 4, 9, [[-40, 30]]).shapes, g, e, 200, 0.5, 10));
  e.group.add(silMesh(mid, g, e, MID, 0.28, 8), inkLines(mid, g, e, MID, 0.45));
  e.group.add(goldLines(mid, g, e, MID, 0.26), birds(g, e, 120, 36, 6, 21, 1.6));
  // the one crimson in the daylight: the flag
  e.group.add(silMesh([poly([[mx + 22.2, 15.8], [mx + 25.6, 15.3], [mx + 25.4, 13.1], [mx + 22.2, 13.5]])], g, e, MID - 0.2, 0.1, 0.1, new Color('#8a2418')));
  // the apartment rows by day: window grids catching the sky
  e.group.add(glowMesh(paneGrid(b.tops, 12, [0.1, 0.13, 0.19], 0.8), g, e, MID));
  const backT: Shape[] = [];
  const near: Shape[] = [];
  for (const [x, rr] of [[-9, 2.6], [-13, 3.1], [-27, 2.8], [11, 2.4], [14.5, 3], [30, 3.3], [-44, 3], [46, 2.6], [-20, 2.2], [22, 2.4]]) {
    const t = canopy(x, rr, x * 7);
    backT.push(...t.back);
    near.push(...t.front);
  }
  e.group.add(silMesh(backT, g, e, NEAR + 3, 0.22, 3), silMesh(near, g, e, NEAR, 0.04, 3), goldLines(near, g, e, NEAR, 0.3));
  e.group.add(mist(g, e, 170, 900, 36, -6, 0.45, 0.6));
  e.group.add(...ground(g, e, 7));
  e.group.add(shaft(g, e, 90, 160, 320, 10, 120, 330, -0.38, '#fff1d6', 0.12, 0.3), shaft(g, e, 60, 160, 320, 8, 90, 330, -0.28, '#fff1d6', 0.09, 0.7));
  e.group.add(mist(g, e, 200, 900, 20, -6, 0.7, 0.2), mist(g, e, 100, 500, 12, -5, 0.6, 0.4));
  return e;
}

/** set an explicit draw order (lower draws first) and return the object */
function at<T extends { renderOrder: number }>(o: T, order: number): T {
  o.renderOrder = order;
  return o;
}

/** a lit room behind a facade: only what the facade's openings leave uncovered is ever seen */
function room(g: Globals, era: Era, x: number, y: number, size: { w: number; h: number }, depth: number, lamp: [number, number], dark: string, warm: string, flicker: U<number>): Mesh {
  const m = new Mesh(
    new PlaneGeometry(size.w, size.h),
    new ShaderMaterial({
      uniforms: {
        uOpacity: era.opacity, uLamp: { value: lamp }, uDark: { value: new Color(dark) }, uWarm: { value: new Color(warm) },
        uFlicker: flicker, tNoise: g.tNoise,
      },
      vertexShader: S.uvVert,
      fragmentShader: S.roomFrag,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    }),
  );
  m.position.set(x, y, -depth);
  m.frustumCulled = false;
  return m;
}

/** a facade lit from within: the lamp warms the stone around the openings */
function litWall(shapes: Shape[], era: Era, depth: number, col: string, lampCol: string, lamp: [number, number], flicker: U<number>): Mesh {
  const mat = new ShaderMaterial({
    uniforms: { uCol: { value: new Color(col) }, uLampCol: { value: new Color(lampCol) }, uLamp: { value: lamp }, uOpacity: era.opacity, uFlicker: flicker },
    vertexShader: S.silVert,
    fragmentShader: S.wallFrag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
  });
  const m = new Mesh(new ShapeGeometry(shapes, 8), mat);
  m.position.z = -depth;
  m.frustumCulled = false;
  return m;
}

/** shelves of books between x0 and x1 (some spines crimson, some leaning) */
function shelves(x0: number, x1: number, ys: number[], seed: number): { wood: Shape[]; crimson: Shape[] } {
  const rb = prng(seed);
  const wood: Shape[] = [];
  const crimson: Shape[] = [];
  for (const sy of ys) {
    wood.push(rect(x0, sy, x1 - x0, 0.24));
    let bx = x0 + 0.15;
    while (bx < x1 - 0.5) {
      const bw = 0.26 + rb() * 0.3;
      const bh = 1.0 + rb() * 1.1;
      const lean = rb() < 0.1;
      const s = lean ? poly([[bx, sy + 0.24], [bx + bw, sy + 0.24], [bx + bw + bh * 0.38, sy + 0.24 + bh * 0.9], [bx + bh * 0.38, sy + 0.24 + bh]]) : rect(bx, sy + 0.24, bw, bh);
      if (rb() > 0.12) (rb() < 0.16 ? crimson : wood).push(s);
      bx += bw + (lean ? bh * 0.4 : 0.05);
    }
  }
  return { wood, crimson };
}

/**
 * The workshop, seen across the water at dusk: a stone house with three tall pointed-arch windows
 * glowing amber; through them the shelves of books and the hanging lamp. Rain falls outside.
 */
function workshop(g: Globals): Era {
  const e = new Era('urunler');
  const r = prng(31);
  e.group.add(silMesh([ridge(-500, 500, 8, -40, (x) => 9 + Math.sin(x * 0.02) * 4 + r() * 2)], g, e, FAR, 0.7, 20));
  const city = blocks(-260, 260, 33, 3, 14, 3, 9, [[-30, 30]]);
  e.group.add(silMesh(city.shapes, g, e, 260, 0.45, 10));
  e.group.add(glowMesh(windowsFor(city.tops, 4, 0.32, '#ffb35c', 0.05, 0.55, 32), g, e, 260));
  // a far minaret and dome behind the house, for the city's shape
  e.group.add(silMesh([...dome(-34, 0, 6, 2), ...minaret(-44, 22, 1.1), ...minaret(30, 20, 1.0)], g, e, 200, 0.5, 8));

  const D = 84;
  const O = 1000 - D; // the facade's draw order: the room is drawn under it, the frames over it
  const flick: U<number> = { value: 1 };
  e.tick.push((t) => (flick.value = 0.93 + 0.07 * Math.sin(t * 7.3) * Math.sin(t * 2.1)));
  const opens = [-9.4, 0, 9.4];
  const win = (x: number) => pointedArch(x, 5.4, 2.4, 12.2, 16.6);

  // inside: plaster warmed by the lamp, the shelves along the back wall, the lamp itself
  e.group.add(at(room(g, e, 0, 9, { w: 30, h: 20 }, D + 3, [0.5, 0.52], '#2a160a', '#e8a14e', flick), O - 3));
  const sh = shelves(-14.5, 14.5, [4.4, 8.2], 5);
  e.group.add(at(silMesh(sh.wood, g, e, D + 2, 0, 0.1, new Color('#1a0d07')), O - 2));
  e.group.add(at(silMesh(sh.crimson, g, e, D + 2, 0, 0.1, new Color('#5a140c')), O - 1.9));
  e.group.add(at(silMesh([rect(-0.05, 12.6, 0.1, 8), poly([[-1.3, 11.4], [1.3, 11.4], [0.6, 12.7], [-0.6, 12.7]])], g, e, D + 1.5, 0, 0.1, new Color('#120905')), O - 1.5));
  e.group.add(at(glowMesh([{ x: 0, y: 11.2, z: 0.1, size: 1.7, color: W('#ffe0a0') }, { x: 0, y: 10.6, z: 0.1, size: 9, color: [0.42, 0.24, 0.07] }], g, e, D + 1.2), O - 1.2));
  e.group.add(at(motes(g, e, 0, 10, D + 1, 5, 7, 40), O - 1));

  // the house: stone facade with the window openings, a cornice, a hipped roof, a lantern dome
  const facade = rect(-15, -12, 30, 31);
  for (const x of opens) facade.holes.push(win(x));
  const roofs: Shape[] = [
    rect(-16, 18.4, 32, 0.9),
    poly([[-17.2, 19.3], [17.2, 19.3], [12.5, 24.2], [-12.5, 24.2]]),
    rect(9, 22, 1.3, 4.2),
    ...dome(0, 24.2, 2.6, 1.2),
  ];
  e.group.add(at(litWall([facade, ...roofs], e, D, '#1b110c', '#6b3b16', [0, 8], flick), O));
  // mullions and sills, in front of the glass
  const bars: Shape[] = [];
  for (const x of opens) bars.push(rect(x - 0.09, 2.4, 0.18, 14), rect(x - 2.7, 9.2, 5.4, 0.18), rect(x - 3.2, 1.9, 6.4, 0.5));
  e.group.add(at(silMesh(bars, g, e, D - 0.1, 0, 0.1, new Color('#140b07')), O + 0.1));
  // window light spilling onto the stone and the rain outside
  e.group.add(at(glowMesh(opens.map((x) => ({ x, y: 8.5, z: 0.1, size: 9, aspect: 1.3, color: [0.36, 0.2, 0.06] as [number, number, number] })), g, e, D - 0.2), O + 0.2));
  // gilt line work: window frames, the roof line, the finial
  e.group.add(at(goldLines(opens.map((x) => new Shape(win(x).getPoints(16))), g, e, D - 0.3, 0.55, -20, true), O + 0.3));
  e.group.add(at(goldLines([poly([[-17.2, 19.3], [17.2, 19.3], [12.5, 24.2], [-12.5, 24.2]]), ...dome(0, 24.2, 2.6, 1.2)], g, e, D - 0.3, 0.38), O + 0.31));
  e.group.add(at(glowMesh([{ x: 0, y: 28.9, z: 0.1, size: 1.2, color: W('#f3c77a') }], g, e, D - 0.3), O + 0.32));
  // a gilt rosette on the facade, the same eight petals as the page's illumination
  const ros: GlowSpec[] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    ros.push({ x: Math.cos(a) * 0.9, y: 17.6 + Math.sin(a) * 0.9, z: 0.1, size: 0.55, color: [0.55, 0.4, 0.15] });
  }
  ros.push({ x: 0, y: 17.6, z: 0.1, size: 0.6, color: [0.5, 0.12, 0.06] });
  e.group.add(at(glowMesh(ros, g, e, D - 0.3), O + 0.33));
  e.group.add(at(inkLines([facade, ...roofs], g, e, D - 0.05, 0.6), O + 0.05));
  // small life: a boat with a lantern crossing the water, slowly
  const boat = new Group();
  boat.add(silMesh([poly([[-1.8, 0.2], [1.8, 0.2], [1.3, -0.35], [-1.3, -0.35]]), rect(-0.05, 0.2, 0.1, 1.8)], g, e, 52, 0.05, 0.1));
  boat.add(glowMesh([{ x: 0.3, y: 1.5, z: 0.1, size: 0.35, color: W('#ffd28a') }, { x: 0.3, y: 1.5, z: 0.1, size: 2.4, color: [0.35, 0.2, 0.06] }], g, e, 52));
  e.group.add(boat);
  e.tick.push((t) => {
    boat.position.set(-22 + ((t * 0.55) % 60), Math.sin(t * 1.3) * 0.05, 0);
  });

  // neighbours: lower houses with a lamp in a window or two
  const nb = blocks(-46, 46, 37, 5, 11, 5, 9, [[-16.5, 16.5]]);
  const roofsN: Shape[] = nb.tops.map((b) => poly([[b.x - 0.4, b.h], [b.x + b.w + 0.4, b.h], [b.x + b.w * 0.5, b.h + b.w * 0.32]]));
  e.group.add(silMesh([...nb.shapes, ...roofsN], g, e, D + 6, 0.16, 6));
  e.group.add(glowMesh(windowsFor(nb.tops, 12, 0.32, '#ffb35c', 0.05, 0.7, 30), g, e, D + 6));
  e.group.add(inkLines([...nb.shapes, ...roofsN], g, e, D + 6, 0.4));
  const trees: Shape[] = [];
  for (const [x, rr] of [[-27, 2.8], [29, 3.1], [-40, 2.4], [42, 2.6]]) trees.push(...canopy(x, rr, x * 3).front);
  e.group.add(silMesh(trees, g, e, NEAR, 0.05, 3), goldLines(trees, g, e, NEAR, 0.22));
  e.group.add(...ground(g, e, 31, 0.3));
  e.group.add(mist(g, e, 160, 700, 16, -5, 0.55, 0.5), mist(g, e, 70, 400, 6, -3, 0.45, 0.2));
  return e;
}

/** Ankara at night in the downpour: lit windows, the tower's red light, sodium lamps. */
function downpour(g: Globals): Era {
  const e = new Era('saganak');
  const r = prng(41);
  e.group.add(silMesh([ridge(-420, 420, 8, -40, (x) => 14 + Math.sin(x * 0.019) * 7 + r() * 2)], g, e, FAR, 0.6, 25));
  const far = blocks(-300, 300, 43, 3, 12, 3, 8);
  e.group.add(silMesh(far.shapes, g, e, 230, 0.45, 10));
  e.group.add(glowMesh(windowsFor(far.tops, 8, 0.22, '#e8b062', 0.05, 0.6), g, e, 230));
  const mx = -15;
  const ax = 16;
  const mid: Shape[] = [rect(mx - 15, -14, 30, 23), ...dome(mx, 9, 9.5, 3), ...dome(mx - 9.5, 9, 4, 1), ...dome(mx + 9.5, 9, 4, 1)];
  for (const x of [mx - 17.5, mx - 14.8, mx + 14.8, mx + 17.5]) mid.push(...minaret(x, 34, 1.15));
  mid.push(rect(ax - 1.3, -14, 2.6, 60), ellipse(ax, 47, 5.2, 2.4), rect(ax - 3.6, 44.5, 7.2, 2.5), rect(ax - 0.2, 49, 0.4, 11));
  const b = blocks(-170, 170, 45, 5, 26, 3, 7, [[mx - 18, mx + 18], [ax - 3, ax + 3]]);
  mid.push(...b.shapes);
  e.group.add(silMesh(mid, g, e, MID, 0.12, 10), goldLines(mid, g, e, MID, 0.2), inkLines(mid, g, e, MID, 0.4));
  const glows = windowsFor(b.tops, 46, 0.36, '#ffc46e', 0.05, 0.42, 24);
  glows.push(
    { x: ax, y: 60.3, z: 0.1, size: 1.2, color: W('#ff3b30'), flicker: 0.5 },
    { x: ax, y: 60.3, z: 0.1, size: 5, color: [0.5, 0.06, 0.04], flicker: 0.5 },
    { x: ax, y: 47, z: 0.1, size: 9, color: [0.12, 0.1, 0.16] },
    { x: mx, y: 14, z: 0.1, size: 26, color: [0.1, 0.11, 0.17] },
  );
  for (const x of [mx - 17.5, mx - 14.8, mx + 14.8, mx + 17.5]) glows.push({ x, y: 34 * 0.6, z: 0.1, size: 1.4, color: W('#d9f0c8') }, { x, y: 34 * 0.81, z: 0.1, size: 1.2, color: W('#d9f0c8') });
  e.group.add(glowMesh(glows, g, e, MID));
  // street lamps by the water
  const near: Shape[] = [];
  const lamps: GlowSpec[] = [];
  for (const x of [-26, -10.5, 7.5, 22, 40, -42]) {
    near.push(rect(x - 0.11, -2, 0.22, 7.6), rect(x - 0.9, 5.4, 1.1, 0.16));
    lamps.push({ x: x - 0.7, y: 5.25, z: 0.1, size: 0.9, color: W('#ffd79a') }, { x: x - 0.7, y: 5.2, z: 0.1, size: 7, color: [0.5, 0.32, 0.12] });
  }
  const backT: Shape[] = [];
  for (const [x, rr, s] of [[-17, 2.4, 3], [14, 2.2, 9], [31, 2.6, 4], [-33, 2.3, 6]]) {
    const t = canopy(x, rr, s);
    backT.push(...t.back);
    near.push(...t.front);
  }
  e.group.add(silMesh(backT, g, e, NEAR + 3, 0.16, 3), silMesh(near, g, e, NEAR, 0.03, 3), goldLines(near, g, e, NEAR, 0.22));
  e.group.add(glowMesh(lamps, g, e, NEAR));
  e.group.add(...ground(g, e, 13));
  e.group.add(mist(g, e, 200, 900, 30, -6, 1, 0.3), mist(g, e, 100, 500, 18, -5, 0.9, 0.7), mist(g, e, 55, 300, 8, -2, 0.7, 0.2));
  return e;
}

export interface SceneSet {
  groups: Map<string, Group>;
  opacity: U<number>;
}

/**
 * The gatherings: a hall seen from the back rows. A pointed proscenium arch frames a lit stage
 * with a speaker at the lectern; an eight-pointed star glows on the backdrop; lanterns hang in rows;
 * crimson banners with gold; spotlights converge on the lectern; three rows of the audience,
 * the nearest gilded at the edges. Warm gold and crimson on navy, never pink.
 */
function gatherings(g: Globals): Era {
  const e = new Era('bulusmalar');
  const r = prng(61);
  e.group.add(silMesh([ridge(-420, 420, 8, -40, (x) => 8 + Math.sin(x * 0.018) * 4 + r() * 1.5)], g, e, FAR, 0.62, 18));
  const far = blocks(-300, 300, 63, 2, 9, 3, 8, [[-30, 30]]);
  e.group.add(silMesh(far.shapes, g, e, 240, 0.4, 8));
  e.group.add(glowMesh(windowsFor(far.tops, 9, 0.16, '#e8b062', 0.05, 0.6), g, e, 240));

  const D = 86;
  const O = 1000 - D;
  const flick: U<number> = { value: 1 };
  e.tick.push((t) => (flick.value = 0.95 + 0.05 * Math.sin(t * 5.1) * Math.sin(t * 1.7)));
  const bays = [-14, -7, 0, 7, 14];
  const arch = (x: number) => pointedArch(x, 5.4, 1.6, 9.6, 13.4);

  // inside: the warm hall, the stage with the speaker, the star on the back wall, lanterns, the audience
  e.group.add(at(room(g, e, 0, 8, { w: 36, h: 16 }, D + 4, [0.5, 0.42], '#1c0c10', '#d9934a', flick), O - 4));
  const star: Shape[] = [];
  for (const rot of [0, Math.PI / 4]) star.push(poly([0, 1, 2, 3].map((i) => [Math.cos(rot + (i * Math.PI) / 2 + Math.PI / 4) * 1.9, 9.6 + Math.sin(rot + (i * Math.PI) / 2 + Math.PI / 4) * 1.9])));
  e.group.add(at(silMesh(star, g, e, D + 3.5, 0, 0.1, new Color('#a77a2c')), O - 3.5));
  const stage: Shape[] = [rect(-11, 1.6, 22, 1.4), rect(-0.8, 3, 1.6, 2.2), poly([[-1.1, 5.2], [1.1, 5.2], [0.9, 5.5], [-0.9, 5.5]])];
  stage.push(ellipse(0.1, 7, 0.42, 0.5), poly([[-0.75, 5.2], [0.85, 5.2], [0.75, 6.3], [0.4, 6.5], [-0.3, 6.5], [-0.65, 6.3]]));
  e.group.add(at(silMesh(stage, g, e, D + 3, 0, 0.1, new Color('#0c0608')), O - 3));
  const lan: GlowSpec[] = [];
  const chains: Shape[] = [];
  for (const x of bays) {
    chains.push(rect(x - 0.04, 11.4, 0.08, 4));
    lan.push({ x, y: 11.2, z: 0.1, size: 0.8, color: W('#ffdca0'), flicker: (x + 20) / 40 }, { x, y: 11.1, z: 0.1, size: 4.2, color: [0.34, 0.2, 0.07] });
  }
  lan.push({ x: 0, y: 5.5, z: 0.12, size: 9, color: [0.3, 0.2, 0.08] });
  e.group.add(at(silMesh(chains, g, e, D + 2, 0, 0.1, new Color('#0a0406')), O - 2));
  e.group.add(at(glowMesh(lan, g, e, D + 2), O - 1.9));
  e.group.add(at(silMesh(heads(-19, 19, 31, 1.2, 0.95), g, e, D + 1, 0, 0.1, new Color('#09050a')), O - 1));

  // the pavilion: an open arcade of five pointed arches on a stone platform, a cornice, eaves, a dome
  const arcadeWall = rect(-19.6, -12, 39.2, 28.6);
  for (const x of bays) arcadeWall.holes.push(arch(x));
  const top: Shape[] = [
    rect(-18.6, 16.2, 37.2, 1.1),
    poly([[-20.5, 17.3], [20.5, 17.3], [18.2, 18.6], [-18.2, 18.6]]),
    ...dome(0, 18.6, 7.2, 1.6),
    ...dome(-13.5, 18.6, 2.6, 1),
    ...dome(13.5, 18.6, 2.6, 1),
  ];
  e.group.add(at(litWall([arcadeWall, ...top, rect(-19.6, -12, 39.2, 13.6)], e, D, '#130a10', '#5a2a14', [0, 7], flick), O));
  e.group.add(at(inkLines([arcadeWall, ...top], g, e, D - 0.05, 0.6), O + 0.05));
  // crimson banners at the ends, edged in gold
  const banners: Shape[] = [];
  for (const x of [-10.5, 10.5]) banners.push(poly([[x - 0.72, 15.9], [x + 0.72, 15.9], [x + 0.72, 9.4], [x, 8.6], [x - 0.72, 9.4]]));
  e.group.add(at(silMesh(banners, g, e, D - 0.2, 0, 0.1, new Color('#5c150d')), O + 0.2), at(goldLines(banners, g, e, D - 0.25, 0.6, -20, true), O + 0.25));
  // gilt: arch outlines, the cornice line, the dome and its crescent finial
  e.group.add(at(goldLines(bays.map((x) => new Shape(arch(x).getPoints(16))), g, e, D - 0.3, 0.5, -20, true), O + 0.3));
  e.group.add(at(goldLines([poly([[-20.5, 17.3], [20.5, 17.3], [18.2, 18.6], [-18.2, 18.6]]), ...dome(0, 18.6, 7.2, 1.6)], g, e, D - 0.3, 0.42), O + 0.31));
  // lantern strings along the eaves and the warm light the arches throw out into the rain
  const out: GlowSpec[] = [];
  for (let x = -20; x <= 20.01; x += 2) out.push({ x, y: 17 - Math.cos((x / 20) * Math.PI * 2.5) * 0.3, z: 0.1, size: 0.5, color: W('#ffd790'), flicker: (x + 20) / 40 });
  out.push({ x: 0, y: 28.8, z: 0.1, size: 1.2, color: W('#f3c77a') });
  for (const x of bays) out.push({ x, y: 6.5, z: 0.1, size: 8, aspect: 1.4, color: [0.3, 0.16, 0.06] });
  e.group.add(at(glowMesh(out, g, e, D - 0.4), O + 0.4));

  // the near bank: lamp posts by the water, reeds
  const near: Shape[] = [...reeds(-40, 40, 9, 60, 2.4)];
  const lamps: GlowSpec[] = [];
  for (const x of [-27, 27, 40, -40]) {
    near.push(rect(x - 0.1, -2, 0.2, 6.4), rect(x - 0.8, 4.3, 1, 0.14));
    lamps.push({ x: x - 0.65, y: 4.15, z: 0.1, size: 0.8, color: W('#ffd79a') }, { x: x - 0.65, y: 4.1, z: 0.1, size: 6, color: [0.42, 0.26, 0.1] });
  }
  e.group.add(silMesh(near, g, e, NEAR, 0.03, 2), goldLines(near, g, e, NEAR, 0.18), glowMesh(lamps, g, e, NEAR));
  e.group.add(...ground(g, e, 17, 0.2));
  e.group.add(mist(g, e, 150, 700, 14, -5, 0.5, 0.4), mist(g, e, 64, 400, 6, -3, 0.4, 0.7));
  return e;
}

/** Gathering scenes shown for two seconds when a big drop is caught: five distinct vignettes. */
export function buildScenes(g: Globals): SceneSet {
  const opacity: U<number> = { value: 0 };
  const host = new Era('scene');
  (host as { opacity: U<number> }).opacity = opacity;
  const D = 98;
  const map = new Map<string, Group>();
  const mk = (id: string, shapes: Shape[], glows: GlowSpec[], extra: (grp: Group) => void = () => undefined) => {
    const grp = new Group();
    grp.add(silMesh(shapes, g, host, D, 0.04, 5, new Color('#0b0507')));
    grp.add(goldLines(shapes, g, host, D, 0.35));
    if (glows.length) grp.add(glowMesh(glows, g, host, D, opacity));
    extra(grp);
    grp.visible = false;
    map.set(id, grp);
  };
  const warm = W('#ffd28e');
  // hall: a summit hall with an arcaded balcony, chandeliers and rows of the audience
  {
    const s: Shape[] = [arcade(-70, 70, 12, 3, 7, 4, 2.6), rect(-70, 10, 140, 1.2), ...heads(-70, 70, 41, -1, 1.5), ...heads(-60, 60, 43, 3.5, 1.2)];
    const gl: GlowSpec[] = [];
    for (let x = -48; x <= 48; x += 24) {
      s.push(rect(x - 0.08, 30, 0.16, 20), ellipse(x, 29, 4, 1.6, Math.PI, Math.PI * 2));
      for (let k = -3; k <= 3; k++) gl.push({ x: x + k * 1.1, y: 28 + Math.abs(k) * 0.25, z: 0.1, size: 0.9, color: warm });
      gl.push({ x, y: 28, z: 0.1, size: 14, color: [0.32, 0.2, 0.07] });
    }
    mk('hall', s, gl);
  }
  // fair: booths under crimson-and-gold striped awnings, string lights, visitors
  {
    const s: Shape[] = [...heads(-80, 80, 47, -1, 1.4)];
    const gl: GlowSpec[] = [];
    for (let x = -66; x <= 66; x += 12) {
      s.push(rect(x - 5, -14, 0.5, 23), rect(x + 4.5, -14, 0.5, 23), rect(x - 5, 4, 10, 0.6));
      for (let k = 0; k < 5; k++) gl.push({ x: x - 4 + k * 2, y: 9.6, z: 0.08, size: 2, aspect: 0.6, pane: true, color: k % 2 ? [0.42, 0.1, 0.06] : [0.46, 0.33, 0.12] });
      gl.push({ x, y: 6.5, z: 0.08, size: 8, aspect: 0.3, pane: true, color: [0.28, 0.18, 0.08] });
      for (let k = 0; k <= 6; k++) gl.push({ x: x - 6 + k * 2, y: 13.2 - Math.sin((k / 6) * Math.PI) * 1.4, z: 0.1, size: 0.7, color: warm });
    }
    mk('fair', s, gl);
  }
  // forum: a great double arch, flags, a round table of speakers lit from above
  {
    const s: Shape[] = [rect(-90, -14, 180, 6)];
    for (const [ro, ri] of [[31, 28], [24, 22.6]]) {
      const arch = new Shape();
      arch.absarc(0, -2, ro, 0, Math.PI, false);
      arch.absarc(0, -2, ri, Math.PI, 0, true);
      s.push(arch);
    }
    for (let x = -44; x <= 44; x += 11) s.push(rect(x - 0.1, -6, 0.2, 20), poly([[x + 0.1, 14], [x + 3.4, 12.8], [x + 0.1, 11.6]]));
    s.push(ellipse(0, 2.2, 9, 1.4), ...heads(-8, 8, 53, 2.6, 1.2));
    mk('forum', s, [{ x: 0, y: 6, z: 0.1, size: 22, color: [0.36, 0.25, 0.1] }, { x: 0, y: 26, z: 0.1, size: 5, color: W('#ffe3b0') }], (grp) =>
      grp.add(shaft(g, host, 0, 27, D - 1, 1, 14, 24, 0, '#ffe3b0', 0.35, 0.2)),
    );
  }
  // table: a long table, glowing screens, people on both sides, pendant lamps
  {
    const s: Shape[] = [rect(-36, 5, 72, 1.1), rect(-35, -14, 1, 19), rect(34, -14, 1, 19), ...heads(-32, 32, 23, 6.6, 1.3), ...heads(-40, 40, 29, -1.4, 1.7)];
    const gl: GlowSpec[] = [];
    for (let x = -28; x <= 28; x += 8) {
      gl.push({ x, y: 7.7, z: 0.12, size: 2.8, aspect: 0.62, pane: true, color: W('#8fc4ff') }, { x, y: 7.7, z: 0.12, size: 8, color: [0.08, 0.17, 0.3] });
      s.push(rect(x - 0.05, 16, 0.1, 30), ellipse(x, 15.6, 1.2, 0.6, 0, Math.PI));
      gl.push({ x, y: 15.4, z: 0.12, size: 1, color: warm }, { x, y: 14, z: 0.12, size: 7, color: [0.28, 0.18, 0.07] });
    }
    mk('table', s, gl);
  }
  // skyline: Doha by night across the bay, a dhow's sail in front
  {
    const s: Shape[] = [];
    const gl: GlowSpec[] = [];
    const towers: [number, number, number][] = [[-56, 20, 6], [-46, 28, 5], [-32, 22, 7], [-8, 30, 5], [24, 26, 6], [36, 34, 5], [50, 18, 7], [62, 24, 5]];
    for (const [x, hh, w] of towers) s.push(rect(x - w / 2, -14, w, hh + 14));
    s.push(rect(-21, -14, 8, 50), ellipse(-17, 36, 4, 9, 0, Math.PI));
    s.push(poly([[6, -14], [14, -14], [12.4, 12], [13.6, 36], [6.4, 36], [7.6, 12]]));
    for (const [x, hh, w] of towers) for (let y = 2; y < hh; y += 2.2) for (let xx = x - w / 2 + 0.8; xx < x + w / 2 - 0.5; xx += 1.2) if ((xx * 13 + y * 7) % 3 < 1.4) gl.push({ x: xx, y, z: 0.1, size: 0.5, aspect: 1.3, pane: true, color: warm });
    for (let y = 2; y < 44; y += 1.6) gl.push({ x: -17, y, z: 0.1, size: 0.45, aspect: 0.4, pane: true, color: [0.5, 0.42, 0.26] });
    gl.push({ x: -17, y: 30, z: 0.1, size: 30, color: [0.26, 0.17, 0.07] });
    for (let x = -80; x <= 80; x += 6) gl.push({ x, y: 1.2, z: 0.12, size: 1.1, color: warm });
    mk('skyline', s, gl, (grp) => {
      const sail: Shape[] = [poly([[18, 0.5], [32, 0.5], [30, 2.4], [19, 2.4]]), poly([[24, 2.4], [24.4, 2.4], [24.3, 15], [24.1, 15]]), poly([[24.4, 3.2], [33, 3.6], [24.4, 14.2]])];
      grp.add(silMesh(sail, g, host, 72, 0.0, 0.5, new Color('#070406')), goldLines(sail, g, host, 72, 0.5));
    });
  }
  return { groups: map, opacity };
}

/** The still sky of the last drop: low hills, reeds at the water, nothing else. */
function stillSky(g: Globals): Era {
  const e = new Era('son');
  e.group.add(silMesh([ridge(-420, 420, 8, -40, (x) => 6 + Math.sin(x * 0.015) * 3 + Math.sin(x * 0.06) * 1)], g, e, FAR, 0.5, 15));
  e.group.add(silMesh([ridge(-280, 280, 5, -30, (x) => 3 + Math.sin(x * 0.025 + 1) * 2)], g, e, 200, 0.3, 8));
  const rt = prng(71);
  e.group.add(silMesh([ridge(-220, 220, 3, -20, (x) => 2.2 + Math.abs(Math.sin(x * 0.11)) * 1.4 + rt() * 0.6)], g, e, 130, 0.4, 4));
  const rd = reeds(-38, 38, 5, 90, 3.2);
  e.group.add(silMesh(rd, g, e, NEAR - 10, 0.0, 0.5), goldLines(rd, g, e, NEAR - 10, 0.22));
  e.group.add(...ground(g, e, 23, 0.15));
  e.group.add(mist(g, e, 160, 900, 14, -6, 0.6, 0.15), mist(g, e, 70, 400, 6, -3, 0.5, 0.55));
  return e;
}
