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

function tree(x: number, r: number, seed: number): Shape[] {
  const rnd = prng(seed);
  const out: Shape[] = [rect(x - 0.3, -2, 0.6, r * 1.3 + 2)];
  for (let i = 0; i < 6; i++) {
    const a = rnd() * Math.PI * 2;
    out.push(ellipse(x + Math.cos(a) * r * 0.55, r * 1.55 + Math.sin(a) * r * 0.45, r * (0.55 + rnd() * 0.3), r * (0.5 + rnd() * 0.3)));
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
}

function glowMesh(list: GlowSpec[], g: Globals, era: Era, depth: number, opacity?: U<number>): Mesh {
  const geo = new InstancedBufferGeometry();
  const quad = new PlaneGeometry(1, 1);
  geo.index = quad.index;
  geo.setAttribute('position', quad.getAttribute('position'));
  const aP = new Float32Array(list.length * 4);
  const aC = new Float32Array(list.length * 4);
  const aS = new Float32Array(list.length * 2);
  list.forEach((s, i) => {
    aP.set([s.x, s.y, s.z, s.size], i * 4);
    aC.set([...s.color, s.flicker ?? 0], i * 4);
    aS.set([s.aspect ?? 1, s.pane ? 1 : 0], i * 2);
  });
  geo.setAttribute('aP', new InstancedBufferAttribute(aP, 4));
  geo.setAttribute('aC', new InstancedBufferAttribute(aC, 4));
  geo.setAttribute('aS', new InstancedBufferAttribute(aS, 2));
  geo.instanceCount = list.length;
  const mat = new ShaderMaterial({
    uniforms: { uTime: g.uTime, uOpacity: opacity ?? era.opacity },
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

function windowsFor(tops: { x: number; w: number; h: number }[], seed: number, lit: number, color: string, z = 0.05, size = 0.42): GlowSpec[] {
  const r = prng(seed);
  const out: GlowSpec[] = [];
  const c = W(color);
  for (const b of tops) {
    for (let yy = 1.2; yy < b.h - 0.8; yy += 1.25)
      for (let xx = b.x + 0.7; xx < b.x + b.w - 0.5; xx += 1.0)
        if (r() < lit) {
          const k = 0.55 + r() * 0.6;
          out.push({ x: xx, y: yy, z, size, aspect: 1.25, pane: true, color: [c[0] * k, c[1] * k, c[2] * k], flicker: r() < 0.08 ? r() : 0 });
        }
  }
  return out;
}

// ---------- eras ----------
export function buildEras(g: Globals): Era[] {
  return [roots(g), ankara(g), workshop(g), downpour(g), gatherings(g), stillSky(g)];
}

/** Dawn over Mecca: rugged hills, minarets around a low arcade, the clock tower, palms, rays. */
function roots(g: Globals): Era {
  const e = new Era('kokler');
  const r = prng(11);
  e.group.add(
    silMesh([ridge(-420, 420, 6, -40, (x) => 22 + Math.abs(Math.sin(x * 0.021)) * 26 + Math.sin(x * 0.083) * 7 + r() * 5)], g, e, FAR, 0.72, 30),
    silMesh([ridge(-260, 260, 4, -30, (x) => 12 + Math.abs(Math.sin(x * 0.037 + 1.7)) * 16 + r() * 3)], g, e, 230, 0.55, 18),
  );
  // the sanctuary: a long arcade, many slender minarets and the clock tower
  const mid: Shape[] = [rect(-46, -14, 92, 21)];
  for (let x = -44; x < 44; x += 4) mid.push(ellipse(x + 2, 7, 1.6, 1.1, 0, Math.PI));
  for (const [x, h] of [[-40, 30], [-31, 33], [-20, 31], [-9, 34], [27, 32], [38, 30], [46, 28]]) mid.push(...minaret(x, h, 1.5));
  const tx = 15;
  mid.push(rect(tx - 9, -14, 18, 36), rect(tx - 6.5, 22, 13, 20), rect(tx - 5, 42, 10, 12), rect(tx - 4.2, 54, 8.4, 9));
  mid.push(poly([[tx - 1.6, 63], [tx + 1.6, 63], [tx + 0.35, 76], [tx - 0.35, 76]]));
  mid.push(ellipse(tx, 78, 1.1, 1.1));
  mid.push(...blocks(-150, 150, 5, 3, 11, 4, 9, [[-48, 48]]).shapes);
  e.group.add(silMesh(mid, g, e, MID, 0.2, 9));
  e.group.add(
    glowMesh(
      [
        { x: tx, y: 58.5, z: 0.05, size: 5.6, pane: true, aspect: 1, color: [0.62, 0.46, 0.2] },
        { x: tx, y: 58.5, z: 0.06, size: 4.2, color: [0.5, 0.38, 0.16] },
        { x: tx, y: 58.5, z: 0.06, size: 16, color: [0.22, 0.15, 0.05] },
        { x: tx, y: 78, z: 0.06, size: 3.2, color: [0.9, 0.7, 0.35] },
      ],
      g,
      e,
      MID,
    ),
  );
  const near: Shape[] = [...palm(-14, 9, 1.6), ...palm(-21, 7, -1.2), ...palm(16, 8.5, -1.8), ...palm(28, 10, 1.2), ...palm(-36, 8, 1), ...palm(42, 7.5, -1)];
  e.group.add(silMesh(near, g, e, NEAR, 0.02, 3));
  e.group.add(...ground(g, e, 3));
  // dawn rays fanning up from behind the hills
  for (let i = 0; i < 7; i++) {
    const a = Math.PI + (i - 3) * 0.2 + 0.05;
    e.group.add(shaft(g, e, -82, -2, 300, 4, 60 + i * 6, 240, a, '#ffb46a', 0.15, i * 0.17));
  }
  e.group.add(mist(g, e, 200, 900, 26, -6, 0.85, 0.1), mist(g, e, 100, 500, 14, -5, 0.7, 0.6), mist(g, e, 52, 300, 6, -2, 0.55, 0.9));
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
  e.group.add(silMesh(mid, g, e, MID, 0.28, 8));
  const near: Shape[] = [];
  for (const [x, rr] of [[-9, 2.6], [-13, 3.1], [-27, 2.8], [11, 2.4], [14.5, 3], [30, 3.3], [-44, 3], [46, 2.6]]) near.push(...tree(x, rr, x * 7));
  e.group.add(silMesh(near, g, e, NEAR, 0.05, 3));
  e.group.add(...ground(g, e, 7));
  e.group.add(shaft(g, e, 90, 160, 320, 10, 120, 330, -0.38, '#fff1d6', 0.12, 0.3), shaft(g, e, 60, 160, 320, 8, 90, 330, -0.28, '#fff1d6', 0.09, 0.7));
  e.group.add(mist(g, e, 200, 900, 20, -6, 0.7, 0.2), mist(g, e, 100, 500, 12, -5, 0.6, 0.4));
  return e;
}

/** The workshop: a dark wall with three pointed-arch windows, a hanging lamp, dust in its beam. */
function workshop(g: Globals): Era {
  const e = new Era('urunler');
  const r = prng(31);
  e.group.add(silMesh([ridge(-500, 500, 8, -40, (x) => 9 + Math.sin(x * 0.02) * 4 + r() * 2)], g, e, FAR, 0.7, 20));
  const city = blocks(-260, 260, 33, 3, 16, 3, 9);
  e.group.add(silMesh(city.shapes, g, e, 260, 0.45, 10));
  e.group.add(glowMesh(windowsFor(city.tops, 4, 0.32, '#ffb35c', 0.05, 0.55), g, e, 260));
  const D = 50;
  const wall = rect(-260, -10, 520, 170);
  const opens = [-23, 0, 23];
  for (const x of opens) wall.holes.push(pointedArch(x, 11.5, 1.6, 13.5, 23));
  const wallMat = new ShaderMaterial({
    uniforms: {
      uCol: { value: new Color('#120a08') },
      uLampCol: { value: new Color('#7a4a1c') },
      uLamp: { value: [-9.2, 19] },
      uOpacity: e.opacity,
      uFlicker: { value: 1 },
    },
    vertexShader: S.silVert,
    fragmentShader: S.wallFrag,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    side: DoubleSide,
  });
  const lampU = wallMat.uniforms.uFlicker;
  e.tick.push((t) => (lampU.value = 0.94 + 0.06 * Math.sin(t * 7.3) * Math.sin(t * 2.1)));
  const wm = new Mesh(new ShapeGeometry([wall], 6), wallMat);
  wm.position.z = -D;
  wm.renderOrder = 1000 - D;
  wm.frustumCulled = false;
  e.group.add(wm);
  // mullions and a sill inside each window
  const bars: Shape[] = [];
  for (const x of opens) bars.push(rect(x - 0.12, 1.6, 0.24, 20.5), rect(x - 5.75, 13.3, 11.5, 0.24), rect(x - 6.4, 1.1, 12.8, 0.6));
  // shelves with books on the pillars
  const rb = prng(5);
  for (const px of [-11.5, 11.5, -34.5, 34.5]) {
    for (const sy of [4, 8.5]) {
      bars.push(rect(px - 4.2, sy, 8.4, 0.28));
      let bx = px - 4;
      while (bx < px + 3.8) {
        const bw = 0.35 + rb() * 0.4;
        const bh = 1.4 + rb() * 1.6;
        if (rb() > 0.15) bars.push(rb() < 0.12 ? poly([[bx, sy + 0.28], [bx + bw, sy + 0.28], [bx + bw + bh * 0.4, sy + 0.28 + bh * 0.9], [bx + bh * 0.4, sy + 0.28 + bh]]) : rect(bx, sy + 0.28, bw, bh));
        bx += bw + 0.06;
      }
    }
  }
  // the lamp: chain, shade
  bars.push(rect(-9.26, 21.5, 0.12, 30), poly([[-10.9, 19.2], [-7.5, 19.2], [-8.4, 21.6], [-10.0, 21.6]]));
  e.group.add(silMesh(bars, g, e, D - 0.5, 0.0, 0.1, new Color('#0a0605')));
  e.group.add(
    glowMesh(
      [
        { x: -9.2, y: 18.9, z: 0.1, size: 3, color: W('#ffd28a') },
        { x: -9.2, y: 18.6, z: 0.1, size: 14, color: [0.42, 0.25, 0.08] },
      ],
      g,
      e,
      D - 1,
    ),
  );
  e.group.add(shaft(g, e, -9.2, 19, D - 1.5, 2.6, 15, 24, 0, '#ffcf8a', 0.42, 0.4));
  e.group.add(motes(g, e, -9.2, 18, D - 3, 10, 18, 90));
  e.group.add(mist(g, e, 120, 500, 10, -4, 0.5, 0.5));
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
  e.group.add(silMesh(mid, g, e, MID, 0.12, 10));
  const glows = windowsFor(b.tops, 46, 0.3, '#ffc46e');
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
  near.push(...tree(-17, 2.4, 3), ...tree(14, 2.2, 9), ...tree(31, 2.6, 4));
  e.group.add(silMesh(near, g, e, NEAR, 0.03, 3));
  e.group.add(glowMesh(lamps, g, e, NEAR));
  e.group.add(...ground(g, e, 13));
  e.group.add(mist(g, e, 200, 900, 30, -6, 1, 0.3), mist(g, e, 100, 500, 18, -5, 0.9, 0.7), mist(g, e, 55, 300, 8, -2, 0.7, 0.2));
  return e;
}

export interface SceneSet {
  groups: Map<string, Group>;
  opacity: U<number>;
}

/** The gatherings: a stage with a truss and a warm screen, sweeping spotlights, the crowd. */
function gatherings(g: Globals): Era {
  const e = new Era('bulusmalar');
  const D = 115;
  const mid: Shape[] = [rect(-90, 31, 180, 1.4), rect(-90, 34, 180, 0.6)];
  for (let x = -88; x < 90; x += 2.4) mid.push(poly([[x, 31.4], [x + 0.25, 31.4], [x + 1.45, 34], [x + 1.2, 34]]));
  for (const x of [-46, 46]) mid.push(rect(x - 1, -14, 2, 46));
  mid.push(rect(-60, -14, 120, 14.5));
  e.group.add(silMesh(mid, g, e, D, 0.1, 8));
  e.group.add(
    glowMesh(
      [
        { x: 0, y: 16, z: 0.05, size: 32, aspect: 0.45, pane: true, color: [0.17, 0.12, 0.06] },
        { x: 0, y: 16, z: 0.06, size: 60, color: [0.07, 0.045, 0.03] },
        { x: -30, y: 14, z: 0.06, size: 4, aspect: 4, pane: true, color: [0.36, 0.08, 0.06] },
        { x: 30, y: 14, z: 0.06, size: 4, aspect: 4, pane: true, color: [0.36, 0.08, 0.06] },
        ...Array.from({ length: 14 }, (_, i): GlowSpec => ({ x: -78 + i * 12, y: 30.4, z: 0.1, size: 1.3, color: W('#ffe2a8'), flicker: 0 })),
      ],
      g,
      e,
      D,
    ),
  );
  const spots: Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const s = shaft(g, e, -60 + i * 24, 30.5, D - 2, 1.2, 22, 48, 0, i % 2 ? '#f6d9a8' : '#c9b2ff', 0.2, i * 0.3);
    spots.push(s);
    e.group.add(s);
  }
  e.tick.push((t) => spots.forEach((s, i) => (s.rotation.z = Math.sin(t * 0.45 + i * 1.7) * 0.42)));
  e.group.add(silMesh(heads(-90, 90, 17, -0.4, 1.6), g, e, NEAR, 0.06, 1.5));
  e.group.add(silMesh(heads(-70, 70, 19, -1.2, 1.9), g, e, 52, 0.0, 1.0));
  e.group.add(...ground(g, e, 17, 0.2));
  e.group.add(mist(g, e, 90, 500, 16, -4, 0.8, 0.4));
  return e;
}

/** Gathering scenes shown for two seconds when a big drop is caught. */
export function buildScenes(g: Globals): SceneSet {
  const opacity: U<number> = { value: 0 };
  const host = new Era('scene');
  (host as { opacity: U<number> }).opacity = opacity;
  const D = 100;
  const map = new Map<string, Group>();
  const mk = (id: string, shapes: Shape[], glows: GlowSpec[]) => {
    const grp = new Group();
    grp.add(silMesh(shapes, g, host, D, 0.06, 6, new Color('#0d0604')));
    if (glows.length) grp.add(glowMesh(glows, g, host, D, opacity));
    grp.visible = false;
    map.set(id, grp);
  };
  const warm = W('#ffcf8a');
  // hall: chandeliers over rows of seats
  {
    const s: Shape[] = [rect(-80, -14, 160, 9)];
    const gl: GlowSpec[] = [];
    for (let x = -60; x <= 60; x += 20) {
      s.push(rect(x - 0.08, 26, 0.16, 20), ellipse(x, 25, 3, 1.4, Math.PI, Math.PI * 2));
      for (let k = -2; k <= 2; k++) gl.push({ x: x + k * 1.2, y: 24.2, z: 0.1, size: 1.1, color: warm });
      gl.push({ x, y: 24, z: 0.1, size: 11, color: [0.35, 0.22, 0.08] });
    }
    mk('hall', s, gl);
  }
  // fair: booths with peaked roofs and string lights
  {
    const s: Shape[] = [];
    const gl: GlowSpec[] = [];
    for (let x = -72; x <= 72; x += 13) {
      s.push(rect(x - 5.5, -14, 11, 21), poly([[x - 6.5, 7], [x + 6.5, 7], [x, 12.5]]));
      gl.push({ x, y: 3.5, z: 0.1, size: 7, aspect: 0.5, pane: true, color: [0.4, 0.27, 0.12] });
      for (let k = 0; k < 6; k++) gl.push({ x: x - 6 + k * 2.2, y: 13.2 - Math.sin((k / 5) * Math.PI) * 1.2, z: 0.1, size: 0.7, color: warm });
    }
    mk('fair', s, gl);
  }
  // forum: a great arch with flags
  {
    const s: Shape[] = [rect(-80, -14, 160, 8)];
    const arch = new Shape();
    arch.absarc(0, 0, 30, 0, Math.PI, false);
    arch.absarc(0, 0, 27, Math.PI, 0, true);
    s.push(arch);
    for (let x = -40; x <= 40; x += 10) s.push(rect(x - 0.1, -6, 0.2, 18), poly([[x + 0.1, 12], [x + 3, 11], [x + 0.1, 10]]));
    mk('forum', s, [{ x: 0, y: 14, z: 0.1, size: 40, color: [0.3, 0.2, 0.08] }]);
  }
  // table: a long table, glowing screens, people around it
  {
    const s: Shape[] = [rect(-34, 5, 68, 1.1), rect(-33, -14, 1, 19), rect(32, -14, 1, 19), ...heads(-30, 30, 23, 6.5, 1.3)];
    const gl: GlowSpec[] = [];
    for (let x = -27; x <= 27; x += 9) gl.push({ x, y: 7.6, z: 0.12, size: 3.2, aspect: 0.62, pane: true, color: W('#8fc4ff') }, { x, y: 7.6, z: 0.12, size: 9, color: [0.1, 0.2, 0.36] });
    mk('table', s, gl);
  }
  // skyline: Doha's towers
  {
    const s: Shape[] = [];
    const gl: GlowSpec[] = [];
    const towers: [number, number, number][] = [[-52, 20, 6], [-44, 28, 5], [-30, 22, 7], [-8, 30, 5], [24, 26, 6], [36, 34, 5], [50, 18, 7], [62, 24, 5]];
    for (const [x, hh, w] of towers) s.push(rect(x - w / 2, -14, w, hh + 14));
    s.push(rect(-21, -14, 8, 50), ellipse(-17, 36, 4, 9, 0, Math.PI)); // the bullet
    s.push(poly([[6, -14], [14, -14], [12.4, 12], [13.6, 36], [6.4, 36], [7.6, 12]])); // the hourglass
    for (const [x, hh, w] of towers) for (let y = 2; y < hh; y += 2.2) for (let xx = x - w / 2 + 0.8; xx < x + w / 2 - 0.5; xx += 1.2) if ((xx * 13 + y * 7) % 3 < 1.4) gl.push({ x: xx, y, z: 0.1, size: 0.5, aspect: 1.3, pane: true, color: warm });
    gl.push({ x: -17, y: 30, z: 0.1, size: 30, color: [0.3, 0.2, 0.08] });
    mk('skyline', s, gl);
  }
  return { groups: map, opacity };
}

/** The still sky of the last drop: low hills, reeds at the water, nothing else. */
function stillSky(g: Globals): Era {
  const e = new Era('son');
  e.group.add(silMesh([ridge(-420, 420, 8, -40, (x) => 6 + Math.sin(x * 0.015) * 3 + Math.sin(x * 0.06) * 1)], g, e, FAR, 0.5, 15));
  e.group.add(silMesh([ridge(-280, 280, 5, -30, (x) => 3 + Math.sin(x * 0.025 + 1) * 2)], g, e, 200, 0.3, 8));
  e.group.add(silMesh(reeds(-38, 38, 5, 90, 3.2), g, e, NEAR - 10, 0.0, 0.5));
  e.group.add(...ground(g, e, 23, 0.15));
  e.group.add(mist(g, e, 160, 900, 14, -6, 0.6, 0.15), mist(g, e, 70, 400, 6, -3, 0.5, 0.55));
  return e;
}
