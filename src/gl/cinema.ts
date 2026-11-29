/**
 * The three.js painter ("the cinema"). One continuous shot: a camera that drifts slowly through
 * the eras while their skies, silhouettes, mist and light dissolve into each other, a lake that
 * mirrors it all, and glassy drops that refract the world behind them.
 *
 * Passes per frame:
 *  1. world → bgRT       sky dome, stars, clouds, era silhouettes, glows, shafts, mist
 *  2. bgRT → mainRT      lake composite (ray-cast water, reflections, ripples), then rain streaks
 *                        in depth, then drops/gems/rings sampling bgRT for refraction
 *  3. mainRT → bloom     bright pass + separable blur at quarter resolution (skipped when slow)
 *  4. → screen           bloom, grade, vignette, grain
 * Everything is positioned from the engine's FrameState in CSS pixels, so hit-testing is the
 * engine's and identical to the 2D painter. Reduced motion: no camera drift, frozen ambience,
 * no lightning, no streaks: a still frame per era.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  ColorManagement,
  CustomBlending,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearSRGBColorSpace,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  PerspectiveCamera,
  PlaneGeometry,
  Points,
  RepeatWrapping,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  BackSide,
  Vector3,
  Vector4,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import { ERAS, RAIN_SECONDS } from '../config';
import { prng } from '../data';
import { eraAt } from '../sky';
import { ROOTS_SCENES, eraVeil } from '../layout';
import type { FrameState, SceneRenderer } from '../render';
import * as S from './shaders';
import { buildEras, buildScenes, type Era, type Globals, type SceneSet } from './world';

// ---------- looks: what each era's light is made of ----------
interface Look {
  zen: string;
  mid: string;
  hor: string;
  sunDir: [number, number, number];
  sunCol: string;
  sunGlow: number;
  sunDisk: number;
  haze: number;
  moon: number;
  stars: number;
  cloud: number;
  cloudCol: string;
  cloudLit: string;
  mistCol: string;
  mist: number;
  sil: string;
  fog: string;
  rim: string;
  streak: string;
  rain: number;
  deep: string;
  lightDir: [number, number, number];
  lightCol: string;
  spec: number;
  gold: number;
  wave: number;
}

const LOOKS: Record<string, Look> = {
  kokler: {
    zen: '#0b1430', mid: '#2e2546', hor: '#b8714c', sunDir: [-0.25, -0.03, -1], sunCol: '#ff9e55', sunGlow: 0.8, sunDisk: 0, haze: 0.7,
    moon: 0, stars: 0.45, cloud: 0.42, cloudCol: '#241b33', cloudLit: '#d98a58', mistCol: '#6a4a5a', mist: 0.5,
    sil: '#070814', fog: '#3e2c46', rim: '#ffb070', streak: '#f0dcc4', rain: 0.22, deep: '#0c1828',
    lightDir: [-0.07, 0.04, -1], lightCol: '#ffc888', spec: 0.8, gold: 0.75, wave: 0.55,
  },
  kokler_pk: {
    zen: '#1d3a66', mid: '#5f7fa6', hor: '#e2c29a', sunDir: [0.2, 0.18, -1], sunCol: '#ffe2b0', sunGlow: 0.4, sunDisk: 0, haze: 0.45,
    moon: 0, stars: 0, cloud: 0.35, cloudCol: '#7a8aa6', cloudLit: '#f6e2c4', mistCol: '#a99a8a', mist: 0.45,
    sil: '#1a1820', fog: '#8a8a98', rim: '#ffe2b0', streak: '#efe6d8', rain: 0.24, deep: '#14283e',
    lightDir: [0.08, 0.12, -1], lightCol: '#ffe8c4', spec: 0.7, gold: 0.6, wave: 0.6,
  },
  kokler_ca: {
    zen: '#0c1a34', mid: '#2c4670', hor: '#9db2cc', sunDir: [0, -1, 0], sunCol: '#000000', sunGlow: 0, sunDisk: 0, haze: 0,
    moon: 0, stars: 0.25, cloud: 0.55, cloudCol: '#33486a', cloudLit: '#c6d2e2', mistCol: '#8496b0', mist: 0.55,
    sil: '#0a1020', fog: '#4c6284', rim: '#dfe8f4', streak: '#eef2f8', rain: 0.26, deep: '#0a1626',
    lightDir: [0.05, 0.1, -1], lightCol: '#ffd9a0', spec: 0.7, gold: 0.5, wave: 0.5,
  },
  atolye: {
    zen: '#14305a', mid: '#41659a', hor: '#a7bacb', sunDir: [0.5, 0.26, -1], sunCol: '#ffeccc', sunGlow: 0.34, sunDisk: 0, haze: 0.18,
    moon: 0, stars: 0, cloud: 0.52, cloudCol: '#647d9e', cloudLit: '#f6f1e8', mistCol: '#8ea2b8', mist: 0.4,
    sil: '#121c33', fog: '#6f88a6', rim: '#fff2d8', streak: '#e2ebf4', rain: 0.3, deep: '#12304e',
    lightDir: [0.5, 0.26, -1], lightCol: '#fff4dc', spec: 0.8, gold: 0.5, wave: 0.7,
  },
  urunler: {
    zen: '#191430', mid: '#4a2e46', hor: '#a8643a', sunDir: [-0.12, 0.025, -1], sunCol: '#ff9a52', sunGlow: 0.6, sunDisk: 0.5, haze: 0.85,
    moon: 0, stars: 0.18, cloud: 0.32, cloudCol: '#3a2238', cloudLit: '#e88a50', mistCol: '#6a4038', mist: 0.35,
    sil: '#100a0e', fog: '#5e3c3c', rim: '#ff9a52', streak: '#f6cf98', rain: 0.4, deep: '#1a1218',
    lightDir: [-0.05, 0.05, -1], lightCol: '#ffb070', spec: 0.85, gold: 0.85, wave: 0.5,
  },
  saganak: {
    zen: '#03060f', mid: '#091327', hor: '#1f2b4a', sunDir: [0, -1, 0], sunCol: '#000000', sunGlow: 0, sunDisk: 0, haze: 0,
    moon: 0, stars: 0.05, cloud: 0.78, cloudCol: '#0b1325', cloudLit: '#2a3a5e', mistCol: '#25324e', mist: 0.8,
    sil: '#03050c', fog: '#16223e', rim: '#5a6a9a', streak: '#bccbe2', rain: 1, deep: '#050b16',
    lightDir: [0.12, 0.05, -1], lightCol: '#ffbf6a', spec: 0.7, gold: 0.35, wave: 1.0,
  },
  bulusmalar: {
    zen: '#08061a', mid: '#1a1230', hor: '#3e2634', sunDir: [0, 0.08, -1], sunCol: '#ffbf78', sunGlow: 0.12, sunDisk: 0, haze: 0.3,
    moon: 0, stars: 0.22, cloud: 0.15, cloudCol: '#160d24', cloudLit: '#5a3a40', mistCol: '#3a2630', mist: 0.45,
    sil: '#06040a', fog: '#2a1c28', rim: '#ffcf8a', streak: '#f2d6a8', rain: 0.38, deep: '#0e0a18',
    lightDir: [0, 0.1, -1], lightCol: '#ffd690', spec: 0.9, gold: 0.95, wave: 0.5,
  },
  son: {
    zen: '#040b1c', mid: '#0d1c38', hor: '#2b3d63', sunDir: [0, -1, 0], sunCol: '#000000', sunGlow: 0, sunDisk: 0, haze: 0,
    moon: 1, stars: 1, cloud: 0.12, cloudCol: '#0e1a30', cloudLit: '#4a5a80', mistCol: '#2a3a5a', mist: 0.38,
    sil: '#03060e', fog: '#1a2846', rim: '#9fb0dd', streak: '#d8e2f4', rain: 0, deep: '#040a16',
    lightDir: [-0.3, 0.3, -1], lightCol: '#d8e0f6', spec: 0.42, gold: 0.6, wave: 0.14,
  },
};

/** chapters: one look and one scene each (the roots era travels through three) */
const CHAPTERS: { start: number; era: number; sub: number; look: string }[] = [
  { start: 0, era: 0, sub: 0, look: 'kokler' },
  { start: ROOTS_SCENES[0], era: 0, sub: 1, look: 'kokler_pk' },
  { start: ROOTS_SCENES[1], era: 0, sub: 2, look: 'kokler_ca' },
  ...ERAS.slice(1).map((e, k) => ({ start: e.start, era: k + 1, sub: 0, look: e.id })),
];
const chapterAt = (t: number) => {
  let k = 0;
  while (k + 1 < CHAPTERS.length && t >= CHAPTERS[k + 1].start) k++;
  return k;
};

const CAM_H = 2.2;
const SHORE = 40;
const FOV = 50;

// ---------- noise texture: RG = gradient, B = fbm, tileable ----------
function noiseTexture(): DataTexture {
  const N = 128;
  const r = prng(632);
  const lat = (n: number) => Array.from({ length: n * n }, () => r());
  const octs = [4, 8, 16, 32].map((n) => ({ n, v: lat(n) }));
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const val = (o: { n: number; v: number[] }, x: number, y: number) => {
    const fx = x * o.n;
    const fy = y * o.n;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = smooth(fx - ix);
    const ty = smooth(fy - iy);
    const at = (a: number, b: number) => o.v[((b % o.n) + o.n) % o.n * o.n + (((a % o.n) + o.n) % o.n)];
    const a = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx;
    const b = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
    return a + (b - a) * ty;
  };
  const f = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let s = 0;
      let amp = 0.5;
      for (const o of octs) {
        s += val(o, x / N, y / N) * amp;
        amp *= 0.5;
      }
      f[y * N + x] = s / 0.9375;
    }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const dx = f[y * N + ((x + 1) % N)] - f[y * N + ((x + N - 1) % N)];
      const dy = f[((y + 1) % N) * N + x] - f[((y + N - 1) % N) * N + x];
      data[i * 4] = Math.max(0, Math.min(255, 128 + dx * 900));
      data[i * 4 + 1] = Math.max(0, Math.min(255, 128 + dy * 900));
      data[i * 4 + 2] = Math.round(f[i] * 255);
      data[i * 4 + 3] = 255;
    }
  const tex = new DataTexture(data, N, N, RGBAFormat);
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

const MAX_ITEMS = 200;
const QUALITY = [
  { scale: 1, bloom: true, streaks: 1 },
  { scale: 0.82, bloom: true, streaks: 0.8 },
  { scale: 0.68, bloom: false, streaks: 0.6 },
  { scale: 0.55, bloom: false, streaks: 0.4 },
];

const ease = (k: number) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
const mixN = (a: number, b: number, k: number) => a + (b - a) * k;

class Cinema implements SceneRenderer {
  readonly kind = 'gl' as const;
  private w = 1;
  private h = 1;
  private dpr = 1;
  private q = 0;
  private slowFor = 0;
  private fastFor = 0;
  private lastNow = 0;
  private lost = false;

  private camera = new PerspectiveCamera(FOV, 1, 0.5, 2500);
  private ortho = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private bgScene = new Scene();
  private world = new Group();
  private streakScene = new Scene();
  private compScene = new Scene();
  private dropScene = new Scene();
  private postScene = new Scene();
  private postQuad: Mesh;

  private bgRT: WebGLRenderTarget;
  private mainRT: WebGLRenderTarget;
  private bloomA: WebGLRenderTarget;
  private bloomB: WebGLRenderTarget;

  private g: Globals;
  private eras: Era[];
  private scenes: SceneSet;
  private sky: ShaderMaterial;
  private stars: ShaderMaterial;
  private clouds: ShaderMaterial;
  private veil: ShaderMaterial;
  private comp: ShaderMaterial;
  private streak: ShaderMaterial;
  private streakGeo: InstancedBufferGeometry;
  private drops: ShaderMaterial;
  private dropGeo: InstancedBufferGeometry;
  private aA: InstancedBufferAttribute;
  private aB: InstancedBufferAttribute;
  private bright: ShaderMaterial;
  private blur: ShaderMaterial;
  private final: ShaderMaterial;
  private rip: Vector4[] = Array.from({ length: 12 }, () => new Vector4());
  private flash = 0;
  private nextFlash = 6;
  private moonDir = new Vector3(0.15, 0.55, -1).normalize();
  private moonLight = new Vector3();
  /** the current era-blended rain amount (0..1), for the spray on the lake */
  private rainNow = 0;
  /** 0..1: how much the player has gathered, eased (the lake's own glow) */
  private lakeFill = 0;
  private lastEraIdx = -1;

  constructor(
    private renderer: WebGLRenderer,
    readonly canvas: HTMLCanvasElement,
    onLost: () => void,
  ) {
    renderer.outputColorSpace = LinearSRGBColorSpace;
    renderer.autoClear = true;
    renderer.setClearColor(0x050a16, 1);
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      if (this.lost) return;
      this.lost = true;
      onLost();
    });

    const tNoise = noiseTexture();
    this.g = {
      uTime: { value: 0 },
      uSil: { value: new Color() },
      uFogCol: { value: new Color() },
      uMist: { value: 0.5 },
      uMistCol: { value: new Color() },
      uRim: { value: new Color() },
      uFlash: { value: 0 },
      uPR: { value: 1 },
      tNoise: { value: tNoise },
      uEraT: { value: 0 },
    };
    const g = this.g;

    // sky dome, stars, clouds
    this.sky = new ShaderMaterial({
      uniforms: {
        uZen: { value: new Color() }, uMid: { value: new Color() }, uHor: { value: new Color() },
        uSunDir: { value: new Vector3() }, uSunCol: { value: new Color() }, uSunGlow: { value: 0 }, uSunDisk: { value: 0 }, uHaze: { value: 0 },
        uMoonDir: { value: this.moonDir }, uMoon: { value: 0 }, uFlash: g.uFlash, uTint: { value: new Color(1, 1, 1) },
      },
      vertexShader: S.skyVert,
      fragmentShader: S.skyFrag,
      side: BackSide,
      depthWrite: false,
      depthTest: false,
    });
    const dome = new Mesh(new SphereGeometry(900, 48, 24), this.sky);
    dome.position.set(0, CAM_H, 0);
    dome.renderOrder = -100;
    dome.frustumCulled = false;
    this.bgScene.add(dome);

    const rs = prng(7);
    const NS = 1500;
    const sp = new Float32Array(NS * 3);
    const ss = new Float32Array(NS);
    const sph = new Float32Array(NS);
    for (let i = 0; i < NS; i++) {
      const az = (rs() - 0.5) * Math.PI * 1.6;
      const el = Math.asin(Math.pow(rs(), 1.4)) * 0.98 + 0.02;
      sp.set([Math.sin(az) * Math.cos(el) * 800, Math.sin(el) * 800 + CAM_H, -Math.cos(az) * Math.cos(el) * 800], i * 3);
      ss[i] = rs() < 0.06 ? 2.6 + rs() * 1.6 : 1.1 + rs() * 1.3;
      sph[i] = rs();
    }
    const sg = new BufferGeometry();
    sg.setAttribute('position', new Float32BufferAttribute(sp, 3));
    sg.setAttribute('aSize', new Float32BufferAttribute(ss, 1));
    sg.setAttribute('aPhase', new Float32BufferAttribute(sph, 1));
    this.stars = new ShaderMaterial({
      uniforms: { uTime: g.uTime, uStars: { value: 0 }, uPR: g.uPR },
      vertexShader: S.starVert,
      fragmentShader: S.starFrag,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
    });
    const starPts = new Points(sg, this.stars);
    starPts.renderOrder = -90;
    starPts.frustumCulled = false;
    this.bgScene.add(starPts);

    this.clouds = new ShaderMaterial({
      uniforms: {
        tNoise: g.tNoise, uTime: g.uTime, uAmt: { value: 0 }, uOpacity: { value: 1 },
        uCol: { value: new Color() }, uLit: { value: new Color() }, uFlash: g.uFlash,
      },
      vertexShader: S.uvVert,
      fragmentShader: S.cloudFrag,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    });
    const cloud = new Mesh(new PlaneGeometry(2600, 520), this.clouds);
    cloud.position.set(0, 300, -760);
    cloud.renderOrder = -80;
    cloud.frustumCulled = false;
    this.bgScene.add(cloud);

    // the eras and the gathering scenes
    this.eras = buildEras(g);
    const mids = ERAS.map((e) => (e.start + e.end) / 2);
    this.eras.forEach((e, i) => {
      e.group.position.x = this.drift(mids[i]);
      e.group.visible = false;
      this.world.add(e.group);
    });
    this.scenes = buildScenes(g);
    for (const grp of this.scenes.groups.values()) {
      grp.position.x = this.drift(mids[4]);
      this.world.add(grp);
    }
    this.bgScene.add(this.world);

    // the mist bank that covers an era change (screen space, drawn last into the world pass)
    this.veil = new ShaderMaterial({
      uniforms: {
        tNoise: g.tNoise, uV: { value: 0 }, uTime: { value: 0 }, uSide: { value: 1 }, uAspect: { value: 1 },
        uCol: { value: new Color() }, uLit: { value: new Color() },
      },
      vertexShader: S.screenVert,
      fragmentShader: S.veilFrag,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const veil = new Mesh(new PlaneGeometry(2, 2), this.veil);
    veil.frustumCulled = false;
    veil.renderOrder = 100000;
    this.bgScene.add(veil);

    // rain streaks in depth
    const NSTREAK = 3000;
    this.streakGeo = new InstancedBufferGeometry();
    const quad = new PlaneGeometry(1, 1);
    this.streakGeo.index = quad.index;
    this.streakGeo.setAttribute('position', quad.getAttribute('position'));
    const seeds = new Float32Array(NSTREAK * 4);
    const rr = prng(99);
    for (let i = 0; i < NSTREAK; i++) seeds.set([rr() * 2 - 1, rr(), rr(), rr()], i * 4);
    this.streakGeo.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    this.streakGeo.instanceCount = 0;
    this.streak = new ShaderMaterial({
      uniforms: {
        uT: { value: 0 }, uTanH: { value: Math.tan((FOV * Math.PI) / 360) }, uAspect: { value: 1 }, uSpeed: { value: 20 },
        uLen: { value: 1.1 }, uWind: { value: 0 }, uCol: { value: new Color() }, uAlpha: { value: 0 },
      },
      vertexShader: S.streakVert,
      fragmentShader: S.streakFrag,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
    });
    const streaks = new Mesh(this.streakGeo, this.streak);
    streaks.frustumCulled = false;
    this.streakScene.add(streaks);

    // composite (lake)
    const scrGeo = new PlaneGeometry(2, 2);
    this.comp = new ShaderMaterial({
      uniforms: {
        tBg: { value: null }, tNoise: g.tNoise, uRes: { value: [1, 1] }, uShore: { value: 0.8 },
        uTanH: { value: Math.tan((FOV * Math.PI) / 360) }, uAspect: { value: 1 }, uPitch: { value: 0 }, uCamH: { value: CAM_H },
        uTime: { value: 0 }, uWave: { value: 0.5 }, uRainAmt: { value: 0 }, uRip: { value: this.rip },
        uLightDir: { value: new Vector3() }, uLightCol: { value: new Color() }, uSpec: { value: 1 },
        uDeep: { value: new Color() }, uShoreCol: { value: new Color('#d6aa5a') }, uGold: { value: 0.6 }, uHazeCol: { value: new Color() }, uFlash: g.uFlash, uFill: { value: 0 },
      },
      vertexShader: S.screenVert,
      fragmentShader: S.compFrag,
      depthTest: false,
      depthWrite: false,
    });
    const compQuad = new Mesh(scrGeo, this.comp);
    compQuad.frustumCulled = false;
    this.compScene.add(compQuad);

    // drops, gems, rings
    this.dropGeo = new InstancedBufferGeometry();
    this.dropGeo.index = quad.index;
    this.dropGeo.setAttribute('position', quad.getAttribute('position'));
    this.aA = new InstancedBufferAttribute(new Float32Array(MAX_ITEMS * 4), 4);
    this.aB = new InstancedBufferAttribute(new Float32Array(MAX_ITEMS * 4), 4);
    this.aA.setUsage(DynamicDrawUsage);
    this.aB.setUsage(DynamicDrawUsage);
    this.dropGeo.setAttribute('aA', this.aA);
    this.dropGeo.setAttribute('aB', this.aB);
    this.dropGeo.instanceCount = 0;
    this.drops = new ShaderMaterial({
      uniforms: { tBg: { value: null }, uView: { value: [1, 1] }, uTime: { value: 0 }, uSky: { value: new Color() }, uMoveSec: { value: 0 }, uTop: { value: -100 } },
      vertexShader: S.dropVert,
      fragmentShader: S.dropFrag,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      side: DoubleSide,
    });
    const dropMesh = new Mesh(this.dropGeo, this.drops);
    dropMesh.frustumCulled = false;
    this.dropScene.add(dropMesh);

    // post
    const rtOpts = { depthBuffer: false, stencilBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter };
    this.bgRT = new WebGLRenderTarget(1, 1, rtOpts);
    this.mainRT = new WebGLRenderTarget(1, 1, rtOpts);
    this.bloomA = new WebGLRenderTarget(1, 1, rtOpts);
    this.bloomB = new WebGLRenderTarget(1, 1, rtOpts);
    this.bright = new ShaderMaterial({
      uniforms: { tSrc: { value: null }, uTexel: { value: [0, 0] }, uThresh: { value: 0.7 } },
      vertexShader: S.screenVert,
      fragmentShader: S.brightFrag,
      depthTest: false,
      depthWrite: false,
    });
    this.blur = new ShaderMaterial({
      uniforms: { tSrc: { value: null }, uDir: { value: [0, 0] } },
      vertexShader: S.screenVert,
      fragmentShader: S.blurFrag,
      depthTest: false,
      depthWrite: false,
    });
    this.final = new ShaderMaterial({
      uniforms: {
        tMain: { value: null }, tBloom: { value: null }, tNoise: g.tNoise, uBloom: { value: 0.9 }, uTime: { value: 0 }, uVignette: { value: 0.55 },
        uGrain: { value: 0.035 }, uFade: { value: 0 }, uRes: { value: [1, 1] }, uLift: { value: 1 }, uPaper: { value: 1 },
      },
      vertexShader: S.screenVert,
      fragmentShader: S.finalFrag,
      depthTest: false,
      depthWrite: false,
    });
    this.postQuad = new Mesh(scrGeo, this.final);
    this.postQuad.frustumCulled = false;
    this.postScene.add(this.postQuad);

    // a phone at dpr 2 starts one step down; the adaptive loop adjusts from there
    this.q = Math.min(window.innerWidth, window.innerHeight) < 600 && (window.devicePixelRatio || 1) >= 2 ? 1 : 0;
    this.compileAll();
  }

  /** compile every program up front, so nothing stutters when an era first appears */
  private compileAll(): void {
    for (const e of this.eras) e.group.visible = true;
    for (const grp of this.scenes.groups.values()) grp.visible = true;
    try {
      this.renderer.compile(this.bgScene, this.camera);
      this.renderer.compile(this.streakScene, this.camera);
      this.renderer.compile(this.compScene, this.ortho);
      this.renderer.compile(this.dropScene, this.ortho);
      this.renderer.compile(this.postScene, this.ortho);
    } catch {
      /* compile errors surface on first render */
    }
    for (const e of this.eras) e.group.visible = false;
    for (const grp of this.scenes.groups.values()) grp.visible = false;
  }

  /** the slow lateral truck of the camera, in world units, by game second */
  private drift(t: number): number {
    return t * 0.12 + Math.sin(t * 0.06) * 1.6;
  }

  resize(w: number, h: number, dpr: number): void {
    this.w = w;
    this.h = h;
    this.dpr = dpr;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.sizeTargets();
  }

  private sizeTargets(): void {
    const s = QUALITY[this.q].scale;
    const W = Math.max(1, Math.round(this.w * this.dpr * s));
    const H = Math.max(1, Math.round(this.h * this.dpr * s));
    this.bgRT.setSize(W, H);
    this.mainRT.setSize(W, H);
    const bw = Math.max(1, Math.round(W / 4));
    const bh = Math.max(1, Math.round(H / 4));
    this.bloomA.setSize(bw, bh);
    this.bloomB.setSize(bw, bh);
    this.g.uPR.value = this.dpr * s;
  }

  dispose(): void {
    this.lost = true;
    this.canvas.hidden = true;
    try {
      this.renderer.dispose();
    } catch {
      /* already gone */
    }
  }

  /** adaptive quality: step down when frames run long, back up when they are short for a while */
  private adapt(dt: number, hiddenish: boolean): void {
    if (hiddenish || dt <= 0 || dt > 0.1) return;
    if (dt > 0.021) {
      this.slowFor += dt;
      this.fastFor = 0;
    } else if (dt < 0.0135) {
      this.fastFor += dt;
      this.slowFor = Math.max(0, this.slowFor - dt);
    } else this.slowFor = Math.max(0, this.slowFor - dt * 0.5);
    if (this.slowFor > 1.2 && this.q < QUALITY.length - 1) {
      this.q++;
      this.slowFor = 0;
      this.sizeTargets();
    } else if (this.fastFor > 6 && this.q > 0) {
      this.q--;
      this.fastFor = 0;
      this.sizeTargets();
    }
  }

  get quality(): number {
    return this.q;
  }

  render(f: FrameState): void {
    if (this.lost) return;
    const r = this.renderer;
    const dt = this.lastNow ? f.now - this.lastNow : 0;
    this.lastNow = f.now;
    this.adapt(dt, document.hidden);

    const reduced = f.reduced;
    const t = f.mode === 'rain' ? f.t : RAIN_SECONDS;
    const ambient = reduced ? 0 : f.now;
    this.g.uTime.value = ambient;

    // ---- which era is on screen: exactly one. A change happens under a bank of mist ----
    const tt = Math.min(t, RAIN_SECONDS - 0.001);
    const i = f.mode === 'rain' ? eraAt(tt) : ERAS.length - 1;
    const half = reduced ? 0.45 : 1.25;
    // the light (sky colours, water, rain) moves across the whole veil window; scenery swaps at once
    const ch = f.mode === 'rain' ? chapterAt(tt) : CHAPTERS.length - 1;
    let la = 1;
    let lp = '';
    let lc = CHAPTERS[ch].look;
    if (f.mode === 'rain') {
      for (let k = 1; k < CHAPTERS.length; k++) {
        const b = CHAPTERS[k].start;
        if (Math.abs(tt - b) < half) {
          lp = CHAPTERS[k - 1].look;
          lc = CHAPTERS[k].look;
          la = ease((tt - (b - half)) / (2 * half));
        }
      }
    }
    // time passes inside every chapter: lamps come on, the sky deepens, the camera creeps closer
    const chT = f.mode === 'rain' ? tt - CHAPTERS[ch].start : 60;
    const chEnd = ch + 1 < CHAPTERS.length ? CHAPTERS[ch + 1].start : RAIN_SECONDS;
    const chK = f.mode === 'rain' ? Math.min(1, chT / Math.max(1, chEnd - CHAPTERS[ch].start)) : 1;
    this.g.uEraT.value = reduced ? 60 : chT;
    // gathering scene (two seconds after a big catch): it replaces the era's scenery, under a puff of mist
    const sa = f.scene ? f.sceneAlpha : 0;
    const sceneOn = sa > 0.5;
    this.eras.forEach((e, k) => {
      const on = k === i && !sceneOn;
      e.opacity.value = on ? 1 : 0;
      e.group.visible = on;
      if (e.subs) e.subs.forEach((s, n) => (s.visible = n === (k === 0 && f.mode === 'rain' ? CHAPTERS[ch].sub : 0)));
      if (on) for (const fn of e.tick) fn(ambient);
    });
    if (i !== this.lastEraIdx) {
      this.lastEraIdx = i;
      this.nextFlash = f.now + 4;
    }
    const L = this.blend(lp ? LOOKS[lp] : null, LOOKS[lc], la);
    if (!reduced && f.mode === 'rain') {
      // the sky deepens through the chapter (any jump at a boundary happens under the full mist)
      const dk = 1 - 0.22 * chK;
      L.zen.multiplyScalar(dk);
      L.mid.multiplyScalar(1 - 0.18 * chK);
      L.hor.multiplyScalar(1 - 0.12 * chK);
    }
    const eraV = f.mode === 'rain' ? eraVeil(tt, reduced, ROOTS_SCENES) : 0;
    const sceneV = sa > 0 && sa < 1 ? Math.min(1, Math.max(0, 1.6 - Math.abs(sa * 2 - 1) * 2.2)) : 0;
    const vu = this.veil.uniforms;
    vu.uV.value = Math.max(eraV, sceneV);
    vu.uTime.value = f.now;
    vu.uAspect.value = this.w / this.h;
    vu.uSide.value = ch % 2 ? 1 : -1;
    (vu.uCol.value as Color).copy(L.fog).lerp(L.mistCol, 0.5).lerp(L.hor, 0.25);
    (vu.uLit.value as Color).copy(L.hor).lerp(L.cloudLit, 0.35);

    // ---- the end: rain gone, the camera settles on the lake, stars come out ----
    // (the horizon settles below the grown dial: dial centre at 36% of the height)
    const endK = f.mode === 'after' && f.endAt ? ease((f.now - f.endAt) / (reduced ? 0.01 : 4.5)) : 0;
    const groundD = f.ground + (Math.max(this.h * 0.64, this.h * 0.36 + 150) - f.ground) * endK;

    // ---- camera: pitch so the shoreline sits on the engine's ground line; world drifts ----
    const tanH = Math.tan((FOV * Math.PI) / 360);
    const gf = groundD / this.h;
    const ndcY = 1 - 2 * gf;
    const below = Math.atan(-ndcY * tanH);
    const pitch = below - Math.atan(CAM_H / SHORE);
    this.camera.position.set(0, CAM_H, 0);
    this.camera.rotation.set(pitch, 0, 0);
    this.camera.updateMatrixWorld();
    // the moon is composed on screen, not in the world: upper left, clear of the dial, the year,
    // the closing line and the letterbox, on every aspect ratio
    {
      const mx = this.w * (this.w < 700 ? 0.19 : 0.25);
      const my = Math.max(this.h * 0.09 + 46, this.h * 0.165);
      const nx = (mx / this.w) * 2 - 1;
      const ny = 1 - (my / this.h) * 2;
      this.moonDir.set(nx * tanH * (this.w / this.h), ny * tanH, -1).normalize().applyQuaternion(this.camera.quaternion);
    }
    if (reduced) {
      this.world.position.set(-this.drift((ERAS[i].start + ERAS[i].end) / 2), 0, 0);
      void chK;
    } else if (f.mode === 'rain') {
      this.world.position.set(-this.drift(t) + f.pointerX * 0.6, Math.sin(t * 0.09) * 0.3, t * 0.03 + chK * 2.2);
    } else {
      const base = f.mode === 'after' ? -this.drift(RAIN_SECONDS) : -this.drift((ERAS[5].start + ERAS[5].end) / 2);
      this.world.position.set(base + Math.sin(f.now * 0.03) * 1.5 + f.pointerX * 0.6, 0, f.mode === 'after' ? RAIN_SECONDS * 0.03 : 0);
    }

    // ---- gathering scene: shown whole while it is on, never blended over the era ----
    this.scenes.opacity.value = sceneOn ? 1 : 0;
    for (const [id, grp] of this.scenes.groups) grp.visible = sceneOn && id === f.scene;

    // ---- lightning in the downpour: soft, never more than one flash every few seconds ----
    const stormW = this.eras[3].opacity.value;
    if (!reduced && stormW > 0.5 && f.mode === 'rain' && !f.held && f.now > this.nextFlash) {
      this.flash = 1;
      this.nextFlash = f.now + 5 + ((f.now * 7.31) % 1) * 5;
    }
    this.flash = Math.max(0, this.flash - Math.max(0, dt) * 2.2);
    const fl = this.flash > 0 ? this.flash * this.flash * (0.75 + 0.25 * Math.sin(this.flash * 30)) : 0;
    this.g.uFlash.value = fl * 0.55 * stormW;

    // ---- uniforms from the look ----
    const su = this.sky.uniforms;
    (su.uZen.value as Color).copy(L.zen);
    (su.uMid.value as Color).copy(L.mid);
    (su.uHor.value as Color).copy(L.hor);
    (su.uSunDir.value as Vector3).copy(L.sunDir);
    (su.uSunCol.value as Color).copy(L.sunCol);
    su.uSunGlow.value = L.sunGlow;
    su.uSunDisk.value = L.sunDisk;
    su.uHaze.value = L.haze;
    // the moon belongs to the still sky only: it appears with that scenery, under the mist
    const moonOn = ERAS[i].id === 'son' ? 1 : 0;
    su.uMoon.value = moonOn;
    (su.uTint.value as Color).setRGB(1 + sa * 0.25, 1 + sa * 0.06, 1 - sa * 0.15);
    this.stars.uniforms.uStars.value = Math.min(1.3, L.stars + endK * 0.3);
    this.clouds.uniforms.uAmt.value = L.cloud;
    (this.clouds.uniforms.uCol.value as Color).copy(L.cloudCol);
    (this.clouds.uniforms.uLit.value as Color).copy(L.cloudLit);
    this.g.uSil.value.copy(L.sil);
    this.g.uFogCol.value.copy(L.fog);
    this.g.uMistCol.value.copy(L.mistCol);
    this.g.uMist.value = L.mist;
    this.g.uRim.value.copy(L.rim);

    // ---- pass 1: world ----
    r.setRenderTarget(this.bgRT);
    r.render(this.bgScene, this.camera);

    // ---- pass 2: lake composite + streaks + drops ----
    const cu = this.comp.uniforms;
    cu.tBg.value = this.bgRT.texture;
    cu.uRes.value = [this.bgRT.width, this.bgRT.height];
    cu.uShore.value = gf;
    cu.uAspect.value = this.w / this.h;
    cu.uPitch.value = pitch;
    cu.uTime.value = ambient;
    cu.uWave.value = L.wave * (1 - endK * 0.7) * (reduced ? 0.6 : 1);
    cu.uRainAmt.value = reduced ? 0 : L.rain * (f.held ? 0 : 1) * (1 - endK);
    // under the moon, the water's glitter path leads to the moon itself
    (cu.uLightDir.value as Vector3).copy(this.moonLight.copy(L.lightDir).lerp(this.moonDir, Math.min(1, L.moon) * moonOn).normalize());
    (cu.uLightCol.value as Color).copy(L.lightCol);
    cu.uSpec.value = L.spec;
    (cu.uDeep.value as Color).copy(L.deep);
    (cu.uHazeCol.value as Color).copy(L.fog).lerp(L.hor, 0.4);
    cu.uGold.value = L.gold;
    this.lakeFill += (Math.min(1, f.lake.length / 24) - this.lakeFill) * Math.min(1, Math.max(0, dt) * 2);
    cu.uFill.value = this.lakeFill;
    this.fillRipples(f, pitch, tanH, groundD);
    r.setRenderTarget(this.mainRT);
    r.render(this.compScene, this.ortho);

    const qs = QUALITY[this.q];
    const rainAmt = reduced ? 0 : L.rain;
    // sparse early years, a real downpour in 2026 (unnamed rain: the named drops stay few by design)
    const count = Math.round(3000 * qs.streaks * Math.pow(Math.min(1, rainAmt), 1.5) * (f.held ? 0.6 : 1));
    this.streakGeo.instanceCount = count;
    if (count > 0) {
      const st = this.streak.uniforms;
      st.uT.value = f.mode === 'rain' ? t : f.now;
      st.uAspect.value = this.w / this.h;
      st.uWind.value = 1.5 + Math.sin(t * 0.05) * 1.2;
      (st.uCol.value as Color).copy(L.streak);
      st.uAlpha.value = 0.07 + 0.08 * rainAmt + fl * 0.2;
      r.autoClear = false;
      r.render(this.streakScene, this.camera);
      r.autoClear = true;
    }

    this.rainNow = L.rain;
    this.fillItems(f, groundD, endK);
    const du = this.drops.uniforms;
    du.tBg.value = this.bgRT.texture;
    du.uView.value = [this.w, this.h];
    du.uTime.value = ambient;
    du.uTop.value = f.top;
    (du.uSky.value as Color).copy(L.mid).lerp(L.hor, 0.5);
    if (this.dropGeo.instanceCount > 0) {
      r.autoClear = false;
      r.render(this.dropScene, this.ortho);
      r.autoClear = true;
    }

    // ---- pass 3: bloom ----
    const fu = this.final.uniforms;
    if (qs.bloom) {
      this.postQuad.material = this.bright;
      this.bright.uniforms.tSrc.value = this.mainRT.texture;
      this.bright.uniforms.uTexel.value = [1 / this.mainRT.width, 1 / this.mainRT.height];
      r.setRenderTarget(this.bloomA);
      r.render(this.postScene, this.ortho);
      this.postQuad.material = this.blur;
      this.blur.uniforms.tSrc.value = this.bloomA.texture;
      this.blur.uniforms.uDir.value = [1.6 / this.bloomA.width, 0];
      r.setRenderTarget(this.bloomB);
      r.render(this.postScene, this.ortho);
      this.blur.uniforms.tSrc.value = this.bloomB.texture;
      this.blur.uniforms.uDir.value = [0, 1.6 / this.bloomB.height];
      r.setRenderTarget(this.bloomA);
      r.render(this.postScene, this.ortho);
      fu.uBloom.value = 0.6 - endK * 0.1;
    } else fu.uBloom.value = 0;

    // ---- pass 4: to the screen ----
    this.postQuad.material = this.final;
    fu.tMain.value = this.mainRT.texture;
    fu.tBloom.value = this.bloomA.texture;
    fu.uTime.value = reduced ? 0 : f.now;
    fu.uVignette.value = 0.5 + endK * 0.25;
    fu.uGrain.value = f.lowFx ? 0 : 0.022;
    fu.uFade.value = 1;
    fu.uRes.value = [this.w, this.h];
    r.setRenderTarget(null);
    r.render(this.postScene, this.ortho);
  }

  private tmpLook: Record<string, Color | Vector3 | number> = {};
  private blend(p: Look | null, c: Look, a: number) {
    const o = this.tmpLook;
    const col = (k: keyof Look) => {
      const v = (o[k] as Color) ?? (o[k] = new Color());
      v.set(c[k] as string);
      if (p) v.lerp(new Color(p[k] as string), 1 - a);
      return v;
    };
    const vec = (k: keyof Look) => {
      const v = (o[k] as Vector3) ?? (o[k] = new Vector3());
      const cv = c[k] as number[];
      v.set(cv[0], cv[1], cv[2]).normalize();
      if (p) {
        const pv = p[k] as number[];
        v.lerp(new Vector3(pv[0], pv[1], pv[2]).normalize(), 1 - a).normalize();
      }
      return v;
    };
    const num = (k: keyof Look) => (p ? mixN(p[k] as number, c[k] as number, a) : (c[k] as number));
    return {
      zen: col('zen'), mid: col('mid'), hor: col('hor'), sunDir: vec('sunDir'), sunCol: col('sunCol'),
      sunGlow: num('sunGlow'), sunDisk: num('sunDisk'), haze: num('haze'), moon: num('moon'), stars: num('stars'),
      cloud: num('cloud'), cloudCol: col('cloudCol'), cloudLit: col('cloudLit'), mistCol: col('mistCol'), mist: num('mist'),
      sil: col('sil'), fog: col('fog'), rim: col('rim'), streak: col('streak'), rain: num('rain'), deep: col('deep'),
      lightDir: vec('lightDir'), lightCol: col('lightCol'), spec: num('spec'), gold: num('gold'), wave: num('wave'),
    };
  }

  /** screen point on the water → world xz relative to the camera (same maths as the shader) */
  private toWater(x: number, y: number, pitch: number, tanH: number): [number, number] | null {
    const nx = (x / this.w) * 2 - 1;
    const ny = 1 - (y / this.h) * 2;
    const d = new Vector3(nx * tanH * (this.w / this.h), ny * tanH, -1).normalize();
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const dy = d.y * cp - d.z * sp;
    const dz = d.y * sp + d.z * cp;
    if (dy > -1e-3) return null;
    const dist = CAM_H / -dy;
    return [d.x * dist, dz * dist];
  }

  /**
   * The quiet screens (the opening, and after the game) are not still: now and then a single
   * luminous drop falls into the lake and rings it. Purely decorative, never interactive.
   */
  private ambient: { x: number; land: number; t0: number; fall: number; r: number; seed: number }[] = [];
  private ambientRings: { x: number; z: number; t0: number }[] = [];
  private ambientLands: { x: number; y: number; t0: number }[] = [];
  private nextAmbient = 0;

  private fillRipples(f: FrameState, pitch: number, tanH: number, groundD: number): void {
    let n = 0;
    // only the opening screen has them: once the rain has ended, nothing falls any more
    if (f.mode === 'idle' && !f.reduced) {
      if (f.now > this.nextAmbient && this.ambient.length < 2) {
        const k = (f.now * 0.6180339) % 1;
        this.ambient.push({
          x: this.w * (k < 0.5 ? 0.05 + k * 0.3 : 0.8 + (k - 0.5) * 0.3),
          land: groundD + (this.h - groundD) * (0.18 + 0.4 * ((k * 7.31) % 1)),
          t0: f.now,
          fall: 3.2 + ((k * 3.3) % 1) * 1.4,
          r: 7 + ((k * 5.1) % 1) * 3,
          seed: k,
        });
        this.nextAmbient = f.now + 2.2 + 2.6 * ((k * 3.7) % 1);
      }
      this.ambient = this.ambient.filter((a) => {
        if (f.now - a.t0 < a.fall) return true;
        const p = this.toWater(a.x, a.land, pitch, tanH);
        if (p) this.ambientRings.push({ x: p[0], z: p[1], t0: f.now });
        this.ambientLands.push({ x: a.x, y: a.land, t0: f.now });
        return false;
      });
      this.ambientRings = this.ambientRings.filter((a) => f.now - a.t0 < 2.6);
      this.ambientLands = this.ambientLands.filter((a) => f.now - a.t0 < 1.6);
      for (const a of this.ambientRings) if (n < 4) this.rip[n++].set(a.x, a.z, f.now - a.t0, 1);
    } else {
      this.ambient.length = 0;
      this.ambientRings.length = 0;
      this.ambientLands.length = 0;
    }
    for (let k = f.ripples.length - 1; k >= 0 && n < 12; k--) {
      const rp = f.ripples[k];
      if (rp.kind === 'air') continue;
      const age = f.now - rp.t0;
      if (age > 2.6) continue;
      const y = rp.kind === 'miss' ? groundD + 3 : rp.y + (groundD - f.ground) * (1 - (rp.y - f.ground) / Math.max(1, this.h - f.ground));
      const p = this.toWater(rp.x, Math.max(y, groundD + 2), pitch, tanH);
      if (!p) continue;
      this.rip[n++].set(p[0], p[1], age, rp.kind === 'miss' ? 0.6 : rp.r >= 40 ? 2 : 1.6);
    }
    for (; n < 12; n++) this.rip[n].set(0, 0, 0, 0);
  }

  private fillItems(f: FrameState, groundD: number, endK: number): void {
    const A = this.aA.array as Float32Array;
    const B = this.aB.array as Float32Array;
    let n = 0;
    const push = (x: number, y: number, r: number, kind: number, b0: number, alpha: number, seed: number, w: number) => {
      if (n >= MAX_ITEMS) return;
      A.set([x, y, r, kind], n * 4);
      B.set([b0, alpha, seed, w], n * 4);
      n++;
    };
    const seedOf = (id: string) => {
      let s = 0;
      for (let i = 0; i < id.length; i++) s = (s * 31 + id.charCodeAt(i)) % 1000;
      return s / 1000;
    };
    const colourIndex = (t: string) => (t === 'big' ? 1 : t === 'last' ? 2 : t === 'grey' ? 3 : 0);
    const lakeH = this.h - groundD;
    const slotY = (ly: number) => groundD + ly * lakeH;

    // a catch, as a moment: glow on the water where it lands, then the thread of light down to it
    for (const c of f.catches) {
      const tx = c.lx * this.w;
      const ty = slotY(c.ly);
      const gold = c.d.type === 'big' || c.d.type === 'last' ? 1 : 0;
      if (c.landed) {
        const k = (f.now - c.landed) / 1.8;
        if (k < 1) push(tx, ty, 46 + 34 * ease(k), 40, k, 1, 0, colourIndex(c.d.type));
      }
      const age = f.now - c.at;
      const tail = c.landed ? 1 - Math.min(1, (f.now - c.landed) / 1.4) : 1;
      if (age < 3 && tail > 0 && !f.reduced) {
        // the trail runs from the touch to where the drop is now (or to the lake once it landed)
        const fk = c.landed ? 1 : Math.min(1, age / 0.55);
        const e = 1 - (1 - fk) * (1 - fk);
        const hx = c.fx + (tx - c.fx) * e;
        const hy = c.fy + (ty - c.fy) * e - Math.sin(fk * Math.PI) * 30;
        A.set([c.fx, c.fy, gold ? 2.2 : 1.6, 31], n * 4);
        B.set([hx, hy, 0.75 * tail, gold], n * 4);
        if (n < MAX_ITEMS) n++;
      }
    }
    // decorative drops landing on the quiet screens
    for (const a of this.ambientLands) {
      const k = (f.now - a.t0) / 1.6;
      push(a.x, a.y, 40 + 30 * ease(k), 40, k, 0.8, 0, 0);
    }
    // gems resting on the lake (perspective: nearer = larger), flaring as they land
    for (const l of f.lake) {
      const x = l.lx * this.w;
      const y = slotY(l.ly);
      const depthK = 0.65 + 0.7 * l.ly + endK * 0.4;
      const t = l.d.type;
      const kind = t === 'grey' ? 11 : t === 'big' ? 12 : t === 'last' ? 13 : 10;
      const base = t === 'big' || t === 'last' ? 10 : t === 'grey' ? 6.5 : 8;
      const bob = f.reduced ? 0 : Math.sin(f.now * 1.1 + l.lx * 20) * 0.8;
      const age = f.now - l.born;
      const grow = ease(age / 0.5);
      push(x, y + bob, base * depthK * (0.6 + 0.4 * grow), kind, f.reduced ? 9 : age, 1, seedOf(l.d.id), 0);
    }
    // falling drops mirrored faintly in the lake when they come close to it
    for (const v of f.drops) {
      if (v.fly) continue;
      const above = groundD - v.y;
      if (above < 0 || above > lakeH * 0.9) continue;
      const my = groundD + above * 0.92 + 4;
      const a = (1 - above / (lakeH * 0.9)) * 0.9;
      push(v.x, my, v.r * 0.9, 5, 0, a, seedOf(v.d.id), colourIndex(v.d.type));
    }
    for (const a of this.ambient) {
      const k = (f.now - a.t0) / a.fall;
      const y = -30 + (a.land + 30) * k;
      const above = groundD - y;
      if (above > 0 && above < lakeH * 0.9) push(a.x, groundD + above * 0.92 + 4, a.r * 0.9, 5, 0, (1 - above / (lakeH * 0.9)) * 0.7, a.seed, 0);
    }
    // the downpour on the water: little crowns of spray all over the lake (decorative, never touchable)
    const pour = f.mode === 'rain' && !f.reduced && !f.held ? Math.max(0, (this.rainNow - 0.5) / 0.5) : 0;
    if (pour > 0) {
      const N = Math.round(26 * pour * (f.lowFx ? 0.5 : 1));
      for (let i = 0; i < N; i++) {
        const rate = 1.3 + ((i * 0.618) % 1) * 1.1;
        const cyc = f.now * rate + i * 0.377;
        const k = cyc % 1;
        const n = Math.floor(cyc);
        const hx = Math.sin(n * 12.9898 + i * 78.233) * 43758.5453;
        const hy = Math.sin(n * 39.3468 + i * 11.135) * 24634.6345;
        const fx = hx - Math.floor(hx);
        const fy = hy - Math.floor(hy);
        const y = groundD + 3 + Math.pow(fy, 1.6) * (this.h - groundD - 6);
        const depthK = 0.5 + (y - groundD) / Math.max(1, this.h - groundD);
        push(fx * this.w, y, 5 * depthK, 21, k, 0.75 * pour, fy, 0);
      }
    }
    // catch splashes in the air
    for (const rp of f.ripples) {
      if (rp.kind !== 'air') continue;
      const k = (f.now - rp.t0) / (f.reduced ? 0.6 : 1.4);
      if (k < 0 || k >= 1) continue;
      push(rp.x, rp.y, rp.r * 1.25, 20, k, 1, (rp.x * 0.013) % 1, rp.r >= 40 ? 1 : 0);
    }
    // the beam over the last drop
    for (const v of f.drops) if (v.d.type === 'last' && !v.fly) push(v.x, v.y, 38, 30, Math.max(0, f.top), 0.9 * v.alpha, 0, 0);
    // ambient drops, then falling and flying drops; the magnified one last so it sits on top
    for (const a of this.ambient) {
      const k = (f.now - a.t0) / a.fall;
      push(a.x, -30 + (a.land + 30) * k, a.r, 0, 0, Math.min(1, (1 - k) * 6) * 0.9, a.seed, 0);
    }
    const list = [...f.drops].sort((p, q) => p.mag - q.mag);
    for (const v of list) {
      const t = v.d.type;
      const kind = t === 'grey' ? 1 : t === 'big' ? 2 : t === 'last' ? 3 : v.d.isFeatured ? 4 : 0;
      const shrink = v.fly ? 1 - 0.55 * ease(v.fly) : 1;
      push(v.x, v.y, v.r * shrink, kind, v.mag, v.alpha, seedOf(v.d.id), v.fly);
    }
    this.aA.needsUpdate = true;
    this.aB.needsUpdate = true;
    this.dropGeo.instanceCount = n;
  }
}
/** Build the cinema, or return null when WebGL2 is unavailable (the 2D painter stays). */
export function createCinema(place: HTMLCanvasElement, onLost: () => void): SceneRenderer | null {
  const canvas = document.createElement('canvas');
  canvas.id = 'gl';
  canvas.setAttribute('aria-hidden', 'true');
  canvas.hidden = true;
  place.after(canvas);
  ColorManagement.enabled = false;
  const force = import.meta.env.DEV && new URLSearchParams(location.search).get('gl') === 'force';
  try {
    const renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: !force,
    });
    if (!renderer.capabilities.isWebGL2) throw new Error('webgl2');
    return new Cinema(renderer, canvas, onLost);
  } catch {
    canvas.remove();
    return null;
  }
}

