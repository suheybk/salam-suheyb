/**
 * GLSL for the cinema. Written GLSL1-style; three.js (WebGL2) adds the version header and maps
 * texture2D / gl_FragColor. No runtime code generation beyond what WebGL itself compiles.
 * Colours are authored as display values (colour management is off), like the 2D canvas.
 */

const HASH = /* glsl */ `
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
`;

// ---------- sky dome ----------
export const skyVert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const skyFrag = /* glsl */ `
${HASH}
uniform vec3 uZen; uniform vec3 uMid; uniform vec3 uHor;
uniform vec3 uSunDir; uniform vec3 uSunCol; uniform float uSunGlow; uniform float uSunDisk; uniform float uHaze;
uniform vec3 uMoonDir; uniform float uMoon; uniform float uFlash; uniform vec3 uTint;
varying vec3 vDir;
void main(){
  vec3 d = normalize(vDir);
  float e = d.y;
  vec3 col = mix(uHor, uMid, smoothstep(-0.03, 0.30, e));
  col = mix(col, uZen, smoothstep(0.24, 0.92, e));
  float s = max(dot(d, uSunDir), 0.0);
  col += uSunCol * (pow(s, 7.0) * 0.16 + pow(s, 48.0) * 0.45 + pow(s, 700.0) * 0.8) * uSunGlow;
  vec2 hz = normalize(d.xz + 1e-5); vec2 sz = normalize(uSunDir.xz + 1e-5);
  col += uSunCol * exp(-abs(e - 0.01) * 16.0) * pow(max(dot(hz, sz), 0.0), 2.0) * uHaze;
  col += uSunCol * smoothstep(0.99955, 0.9998, s) * uSunDisk;
  // crescent moon with a soft halo
  float m = dot(d, uMoonDir);
  float disk = smoothstep(0.99962, 0.99976, m);
  vec3 off = normalize(uMoonDir + vec3(0.0105, 0.0052, 0.0));
  float cut = smoothstep(0.99962, 0.99976, dot(d, off));
  col += vec3(1.0, 0.95, 0.82) * max(disk - cut, 0.0) * uMoon * 1.25;
  col += vec3(0.55, 0.62, 0.82) * (pow(max(m, 0.0), 900.0) * 0.35 + pow(max(m, 0.0), 60.0) * 0.06) * uMoon;
  col = col * uTint + vec3(0.55, 0.62, 0.85) * uFlash * smoothstep(-0.1, 0.5, e);
  col += (hash12(gl_FragCoord.xy) - 0.5) / 160.0;
  gl_FragColor = vec4(col, 1.0);
}`;

// ---------- stars ----------
export const starVert = /* glsl */ `
attribute float aSize; attribute float aPhase;
uniform float uTime; uniform float uStars; uniform float uPR;
varying float vA;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  float tw = 0.62 + 0.38 * sin(uTime * (0.5 + aPhase * 1.9) + aPhase * 40.0);
  vA = uStars * tw * smoothstep(0.02, 0.2, normalize(position).y);
  gl_PointSize = aSize * uPR;
}`;

export const starFrag = /* glsl */ `
varying float vA;
void main(){
  float r = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, r);
  a = a * a;
  gl_FragColor = vec4(vec3(1.0, 0.95, 0.86), a * vA);
}`;

// ---------- generic world quad with uv ----------
export const uvVert = /* glsl */ `
varying vec2 vUv; varying vec3 vPos;
void main(){
  vUv = uv; vPos = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const cloudFrag = /* glsl */ `
uniform sampler2D tNoise; uniform float uTime; uniform float uAmt; uniform float uOpacity;
uniform vec3 uCol; uniform vec3 uLit; uniform float uFlash;
varying vec2 vUv;
void main(){
  float n = texture2D(tNoise, vUv * vec2(2.6, 0.9) + vec2(uTime * 0.0035, 0.13)).b * 0.62
          + texture2D(tNoise, vUv * vec2(6.3, 2.1) - vec2(uTime * 0.006, 0.0)).b * 0.38;
  float a = smoothstep(1.0 - uAmt, 1.0 - uAmt + 0.32, n);
  a *= smoothstep(0.0, 0.22, vUv.y) * smoothstep(1.0, 0.55, vUv.y);
  vec3 c = mix(uCol, uLit, smoothstep(0.45, 0.95, n) * (1.0 - vUv.y * 0.5));
  c += vec3(0.6, 0.66, 0.9) * uFlash * 0.8;
  gl_FragColor = vec4(c, a * uOpacity);
}`;

// ---------- silhouettes (flat shapes at depth with atmospheric perspective) ----------
export const silVert = /* glsl */ `
varying float vY; varying float vX;
void main(){
  vY = position.y; vX = position.x;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

export const silFrag = /* glsl */ `
uniform vec3 uCol; uniform vec3 uFogCol; uniform float uFog; uniform float uOpacity;
uniform float uMist; uniform float uMistH; uniform vec3 uRim; uniform float uRimAmt; uniform float uFlash; uniform sampler2D tNoise;
varying float vY; varying float vX;
void main(){
  vec3 c = mix(uCol, uFogCol, uFog);
  // the silhouettes are printed on paper: a mottled ground and a fine vertical fibre
  float n = texture2D(tNoise, vec2(vX, vY) * 0.035).b * 0.6 + texture2D(tNoise, vec2(vX * 0.6, vY * 0.12)).b * 0.4;
  c *= 0.86 + 0.28 * n;
  c += uFogCol * 0.06 * smoothstep(0.55, 0.9, n);
  c = mix(c, uFogCol, (1.0 - smoothstep(0.0, uMistH, vY)) * uMist);
  c += uRim * uRimAmt * smoothstep(0.0, 40.0, vY) * 0.25;
  c += vec3(0.45, 0.5, 0.7) * uFlash * 0.22;
  gl_FragColor = vec4(c, uOpacity);
}`;

// workshop wall: a dark warm wall lit by the hanging lamp
export const wallFrag = /* glsl */ `
uniform vec3 uCol; uniform vec3 uLampCol; uniform vec2 uLamp; uniform float uOpacity; uniform float uFlicker;
varying float vY; varying float vX;
void main(){
  float d = length(vec2(vX, vY) - uLamp);
  vec3 c = uCol + uLampCol * (exp(-d * 0.085) * 0.55 + exp(-d * 0.3) * 0.25) * uFlicker;
  gl_FragColor = vec4(c, uOpacity);
}`;

// ---------- gold hairlines on the nearest silhouettes ----------
export const lineVert = /* glsl */ `
varying float vY;
void main(){ vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export const lineFrag = /* glsl */ `
uniform vec3 uCol; uniform float uA; uniform float uOpacity; uniform float uFlash;
varying float vY;
void main(){
  float a = uA * uOpacity * smoothstep(-0.4, 0.6, vY) * (1.0 + uFlash * 1.5);
  gl_FragColor = vec4(uCol, a);
}`;

// ---------- glowing points: windows, lamps, clock face, screens ----------
export const glowVert = /* glsl */ `
attribute vec4 aP; attribute vec4 aC; attribute vec3 aS;
uniform float uTime; uniform float uEraT;
varying vec2 vQ; varying vec4 vC; varying float vK;
void main(){
  vQ = position.xy * 2.0;
  float fl = aC.a > 0.0 ? 0.82 + 0.18 * sin(uTime * (1.3 + aC.a * 3.0) + aC.a * 50.0) * sin(uTime * 0.7 + aC.a * 9.0) : 1.0;
  float on = aS.z > 0.0 ? smoothstep(aS.z, aS.z + 0.7, uEraT) : 1.0;
  vC = vec4(aC.rgb * fl * on, 1.0);
  vK = aS.y;
  vec4 mv = modelViewMatrix * vec4(aP.xyz, 1.0);
  mv.xy += position.xy * vec2(aP.w, aP.w * aS.x);
  gl_Position = projectionMatrix * mv;
}`;

export const glowFrag = /* glsl */ `
uniform float uOpacity;
varying vec2 vQ; varying vec4 vC; varying float vK;
void main(){
  float a;
  if (vK < 0.5) { float r = length(vQ); a = exp(-r * r * 3.2); }              // soft glow
  else { vec2 q = abs(vQ); a = (1.0 - smoothstep(0.55, 0.95, q.x)) * (1.0 - smoothstep(0.55, 0.95, q.y)); } // lit pane
  gl_FragColor = vec4(vC.rgb, a * uOpacity);
}`;

// a lit room seen through openings in a facade: plaster warmed by a lamp, darker toward the edges
export const roomFrag = /* glsl */ `
uniform float uOpacity; uniform vec2 uLamp; uniform vec3 uDark; uniform vec3 uWarm; uniform float uFlicker; uniform sampler2D tNoise;
varying vec2 vUv;
void main(){
  vec2 q = (vUv - uLamp) * vec2(1.4, 1.0);
  float glow = exp(-dot(q, q) * 5.0);
  float n = texture2D(tNoise, vUv * vec2(2.2, 1.3)).b;
  vec3 c = mix(uDark, uWarm, clamp(glow * uFlicker * 1.1 + 0.18, 0.0, 1.0));
  c *= 0.86 + 0.28 * n;
  gl_FragColor = vec4(c, uOpacity);
}`;

// the backdrop inside the proscenium: warm, brightest behind the lectern, a faint lattice
export const stageFrag = /* glsl */ `
uniform float uOpacity; uniform float uTime;
varying vec2 vUv;
void main(){
  vec2 q = vUv - vec2(0.5, 0.28);
  float glow = exp(-dot(q * vec2(1.6, 2.2), q * vec2(1.6, 2.2)) * 5.0);
  vec2 l = abs(fract(vUv * vec2(18.0, 15.0)) - 0.5);
  float lattice = smoothstep(0.47, 0.5, max(l.x, l.y)) * 0.25;
  vec3 c = mix(vec3(0.09, 0.04, 0.05), vec3(0.42, 0.24, 0.09), glow) + vec3(0.2, 0.13, 0.05) * lattice * glow;
  gl_FragColor = vec4(c, uOpacity);
}`;

// ---------- light shafts (volumetric-feeling, additive) ----------
export const shaftFrag = /* glsl */ `
uniform sampler2D tNoise; uniform vec3 uCol; uniform float uInt; uniform float uOpacity; uniform float uTime; uniform float uSeed;
varying vec2 vUv;
void main(){
  float x = abs(vUv.x - 0.5) * 2.0;
  float core = pow(max(1.0 - x, 0.0), 1.6);
  float along = pow(vUv.y, 1.3) * smoothstep(1.0, 0.93, vUv.y);
  float n = texture2D(tNoise, vec2(vUv.x * 0.6 + uSeed, vUv.y * 0.3 - uTime * 0.02)).b;
  float a = core * along * (0.55 + 0.6 * n) * uInt * uOpacity;
  gl_FragColor = vec4(uCol, a);
}`;

// ---------- low mist banks ----------
export const mistFrag = /* glsl */ `
uniform sampler2D tNoise; uniform vec3 uCol; uniform float uAmt; uniform float uOpacity; uniform float uTime; uniform float uSeed;
varying vec2 vUv;
void main(){
  float n = texture2D(tNoise, vec2(vUv.x * 5.0 + uTime * 0.008 + uSeed, vUv.y * 0.8)).b * 0.6
          + texture2D(tNoise, vec2(vUv.x * 11.0 - uTime * 0.013, vUv.y * 1.7 + uSeed)).b * 0.4;
  float prof = smoothstep(0.0, 0.18, vUv.y) * pow(1.0 - vUv.y, 1.6);
  float a = prof * smoothstep(0.25, 0.8, n) * uAmt * uOpacity;
  gl_FragColor = vec4(uCol, a);
}`;

// ---------- dust motes in a lamp beam ----------
export const moteVert = /* glsl */ `
attribute float aPhase;
uniform float uTime; uniform float uPR; uniform float uOpacity;
varying float vA;
void main(){
  vec3 p = position;
  p.x += sin(uTime * 0.21 + aPhase * 17.0) * 0.6;
  p.y += sin(uTime * 0.13 + aPhase * 11.0) * 0.8 - mod(uTime * 0.12 + aPhase * 5.0, 3.0) * 0.0;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  vA = uOpacity * (0.4 + 0.6 * sin(uTime * 0.8 + aPhase * 30.0) * 0.5 + 0.3);
  gl_PointSize = (2.0 + fract(aPhase * 7.3) * 2.5) * uPR;
}`;

export const moteFrag = /* glsl */ `
uniform vec3 uCol;
varying float vA;
void main(){
  float r = length(gl_PointCoord - 0.5);
  gl_FragColor = vec4(uCol, smoothstep(0.5, 0.0, r) * vA);
}`;

// ---------- rain streaks in depth (instanced, additive) ----------
export const streakVert = /* glsl */ `
attribute vec4 aSeed;
uniform float uT; uniform float uTanH; uniform float uAspect; uniform float uSpeed; uniform float uLen; uniform float uWind;
varying float vA; varying float vV;
void main(){
  float dist = 3.0 + aSeed.y * aSeed.y * 46.0;
  float span = dist * 0.95 + 4.0;
  float spd = uSpeed * (0.85 + aSeed.w * 0.3);
  float y = mod(aSeed.z * span - uT * spd, span) - 1.0;
  float halfW = dist * uTanH * uAspect * 1.08 + 1.0;
  vec3 c = vec3(aSeed.x * halfW + uWind * y * 0.06, y, -dist);
  float len = uLen * (0.6 + 0.4 * aSeed.w) * (spd / 20.0);
  float w = 0.0011 * dist + 0.003;
  vec3 p = c + vec3(position.x * w - uWind * position.y * len * 0.06, position.y * len, 0.0);
  vV = position.y + 0.5;
  vA = (1.0 - smoothstep(10.0, 50.0, dist)) * (0.35 + 0.65 * smoothstep(0.0, 6.0, dist)) * smoothstep(-1.0, 1.0, y);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

export const streakFrag = /* glsl */ `
uniform vec3 uCol; uniform float uAlpha;
varying float vA; varying float vV;
void main(){
  float a = vA * uAlpha * smoothstep(0.0, 0.5, vV) * (0.4 + 0.6 * vV);
  gl_FragColor = vec4(uCol, a);
}`;

// ---------- full-screen helpers ----------
export const screenVert = /* glsl */ `
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * The era change: a bank of mist rolls in from one side and covers the whole world (the lake
 * mirrors it), the scenery is swapped while nothing of it shows, and the bank rolls on. At
 * uV = 1 the cover is complete everywhere (its lowest value is 0.7 > 0.35), so the two eras are
 * never seen together.
 */
export const veilFrag = /* glsl */ `
uniform sampler2D tNoise; uniform float uV; uniform float uTime; uniform float uSide; uniform float uAspect;
uniform vec3 uCol; uniform vec3 uLit;
varying vec2 vUv;
void main(){
  if (uV <= 0.0) discard;
  vec2 p = vec2(vUv.x * uAspect, vUv.y);
  float drift = uTime * 0.045 * uSide;
  float n = texture2D(tNoise, p * vec2(0.42, 0.9) + vec2(drift, 0.31)).b * 0.6
          + texture2D(tNoise, p * vec2(1.1, 2.3) - vec2(drift * 1.7, 0.0)).b * 0.4;
  float sweep = ((uSide > 0.0 ? vUv.x : 1.0 - vUv.x) - 0.5) * 0.55 * (1.0 - uV);
  float cover = smoothstep(0.0, 0.35, uV * 1.35 - 0.35 + (n - 0.5) * 0.6 - sweep);
  // lit from within: brighter where the mist is thin and toward the horizon
  vec3 c = mix(uCol, uLit, smoothstep(0.35, 0.9, n) * 0.55 + (1.0 - vUv.y) * 0.25);
  gl_FragColor = vec4(c, cover);
}`;

/**
 * The lake, composited in screen space: below the shoreline every pixel is ray-cast onto the
 * water plane (real perspective), its normal comes from scrolling wave noise, rain rings and the
 * ripples of caught drops (true circles on the water, so they read as ellipses), and it mirrors
 * the scene above the shoreline with a Fresnel blend, a glitter path toward the light and a
 * thin gilded shoreline (the manuscript touch).
 */
export const compFrag = /* glsl */ `
${HASH}
uniform sampler2D tBg; uniform sampler2D tNoise;
uniform vec2 uRes; uniform float uShore; uniform float uTanH; uniform float uAspect; uniform float uPitch; uniform float uCamH;
uniform float uTime; uniform float uWave; uniform float uRainAmt;
uniform vec4 uRip[12];
uniform vec3 uLightDir; uniform vec3 uLightCol; uniform float uSpec;
uniform vec3 uDeep; uniform vec3 uShoreCol; uniform float uGold; uniform vec3 uHazeCol; uniform float uFlash; uniform float uFill;
varying vec2 vUv;

vec2 rainRings(vec2 p, float t){
  vec2 g = floor(p); vec2 f = fract(p) - 0.5;
  float h = hash12(g);
  float ph = fract(t * (0.6 + h * 0.8) + h * 7.0);
  vec2 o = vec2(hash12(g + 3.1), hash12(g + 7.7)) * 0.5 - 0.25;
  vec2 v = f - o;
  float d = length(v);
  float r = ph * 0.45;
  float w = sin((d - r) * 40.0) * smoothstep(0.1, 0.0, abs(d - r)) * (1.0 - ph) * step(h, 0.85);
  return v / max(d, 1e-3) * w;
}

void main(){
  vec2 uv = vUv;
  float yt = 1.0 - uv.y;
  if (yt < uShore) { gl_FragColor = texture2D(tBg, uv); return; }
  vec2 ndc = uv * 2.0 - 1.0;
  vec3 dir = normalize(vec3(ndc.x * uTanH * uAspect, ndc.y * uTanH, -1.0));
  float cp = cos(uPitch), sp = sin(uPitch);
  dir = vec3(dir.x, dir.y * cp - dir.z * sp, dir.y * sp + dir.z * cp);
  float dy = min(dir.y, -1e-3);
  float dist = uCamH / -dy;
  vec2 P = dir.xz * dist;
  float near = 1.0 - smoothstep(6.0, 42.0, dist);

  vec2 q = P * vec2(0.09, 0.22);
  vec3 n1 = texture2D(tNoise, q + vec2(uTime * 0.013, uTime * 0.021)).rgb;
  vec3 n2 = texture2D(tNoise, q * 2.7 - vec2(uTime * 0.019, uTime * 0.008)).rgb;
  vec2 g = (n1.rg - 0.5) * 0.65 + (n2.rg - 0.5) * 0.35;
  vec2 slope = g * uWave * (0.25 + 0.75 * near);

  if (uRainAmt > 0.0) slope += rainRings(P * 1.4, uTime) * 0.5 * uRainAmt * near;
  float crest = 0.0;
  for (int i = 0; i < 12; i++) {
    vec4 r = uRip[i];
    if (r.w <= 0.0) continue;
    vec2 v = P - r.xy;
    float d = length(v);
    float rad = r.z * 1.3;
    float k = (d - rad);
    float env = exp(-k * k * 7.0) * r.w * (1.0 - smoothstep(0.0, 2.6, r.z));
    float wv = sin(k * 14.0) * env;
    slope += v / max(d, 1e-3) * wv * 0.55;
    crest += max(wv, 0.0);
  }
  vec3 n = normalize(vec3(slope.x, 1.0, slope.y));

  float m = uShore - (yt - uShore);
  vec2 ruv = vec2(uv.x + n.x * 0.035, 1.0 - m + n.z * 0.05 * (0.4 + near));
  ruv.y = clamp(ruv.y, 1.0 - uShore + 0.001, 0.999);
  vec3 refl = texture2D(tBg, ruv).rgb;
  // where the mirror would run past the top of the picture, it fades into deep water (no hard edge)
  refl = mix(uDeep * 1.4 + uHazeCol * 0.15, refl, smoothstep(-0.02, 0.14, m));

  float cosI = clamp(dot(-dir, n), 0.0, 1.0);
  float fres = 0.18 + 0.82 * pow(1.0 - cosI, 5.0);
  fres = clamp(fres + (1.0 - near) * 0.35, 0.0, 1.0);
  vec3 deep = uDeep * (0.75 + 0.25 * near);
  vec3 col = mix(deep, refl * 0.92, fres);

  vec3 R = reflect(dir, n);
  float sdot = max(dot(R, uLightDir), 0.0);
  col += uLightCol * min(pow(sdot, 900.0) * 1.5 + pow(sdot, 120.0) * 0.3, 1.2) * uSpec;
  // drop by drop, a lake forms: the gathered light warms and lifts the water
  col += mix(vec3(0.05, 0.1, 0.18), vec3(0.16, 0.12, 0.05), 0.4) * uFill * (0.55 + 0.45 * near);
  col += mix(uLightCol, vec3(0.9, 0.95, 1.0), 0.5) * crest * 0.6;
  col += vec3(0.5, 0.56, 0.78) * uFlash * 0.25 * fres;

  float px = (yt - uShore) * uRes.y;
  col = mix(col, uHazeCol, exp(-px * 0.09) * 0.55);
  col += uShoreCol * exp(-px * px * 0.18) * uGold * (1.0 + 0.8 * uFill);
  col += (hash12(gl_FragCoord.xy) - 0.5) / 160.0;
  gl_FragColor = vec4(col, 1.0);
}`;

/**
 * Drops, lake gems, catch effects: one instanced quad per item, positioned in CSS pixels.
 * kind: 0 blue, 1 grey streak, 2 gathering (gold), 3 last (white), 4 featured blue,
 *       5 a falling drop's reflection in the lake (aB.w: 0 blue, 1 gold, 2 white, 3 grey),
 *       10 lake gem blue, 11 lake stone, 12 lake gem gold, 13 lake gem white (aB.x: age in s),
 *       20 catch splash (aB.x: 0..1, aB.w: gold), 30 the last drop's beam,
 *       31 catch trail (aA.xy start, aA.z width, aB.xy end, aB.z alpha, aB.w gold),
 *       40 glow on the water where a catch lands (aB.x: 0..1, aB.w: colour index).
 * aB otherwise: x mag, y alpha, z seed, w fly (0 falling, >0 flying into the lake).
 */
export const dropVert = /* glsl */ `
attribute vec4 aA; attribute vec4 aB;
uniform vec2 uView;
varying vec2 vP; varying vec2 vPix; varying vec4 vA; varying vec4 vB; varying vec2 vQ;
void main(){
  float r = aA.z; float kind = aA.w;
  vec2 c = aA.xy; vec2 half_ = vec2(r * 3.4);
  vec2 flip = vec2(1.0, -1.0);
  if (kind > 2.5 && kind < 3.5) { c.y -= r * 0.55; half_ = vec2(r * 6.0); }
  else if (kind < 0.5 || (kind > 1.5 && kind < 4.5)) { c.y -= r * 0.55; half_ = vec2(r * 3.6, r * 3.8); }
  else if (kind < 1.5) { float m = aB.x; c.y -= mix(17.0, r * 0.55, m); half_ = mix(vec2(10.0, 26.0), vec2(r * 3.6, r * 3.8), m); }
  else if (kind < 5.5) { c.y += r * 0.55; half_ = vec2(r * 2.2, r * 2.8); flip = vec2(1.0, 1.0); }
  else if (kind > 9.5 && kind < 14.0) { half_ = vec2(r * 4.0, r * 4.6); }
  else if (kind > 19.5 && kind < 20.5) { half_ = vec2(r * 2.0 + 8.0, r * 2.0 + 26.0); c.y += 10.0; }
  else if (kind > 20.5 && kind < 21.5) { half_ = vec2(r * 2.6, r * 3.4); c.y -= r * 1.1; }
  else if (kind > 29.5 && kind < 30.5) { float top = aB.x; c = vec2(aA.x, (top + aA.y) * 0.5); half_ = vec2(r * 1.8, max(10.0, (aA.y - top) * 0.5 + 24.0)); }
  else if (kind > 30.5 && kind < 31.5) { c = (aA.xy + aB.xy) * 0.5; half_ = abs(aB.xy - aA.xy) * 0.5 + vec2(aA.z * 4.0 + 6.0); }
  else if (kind > 39.5) { half_ = vec2(r * 1.6, r * 0.8); }
  vQ = position.xy * 2.0;
  vec2 pix = c + position.xy * 2.0 * half_;
  vPix = pix; vA = aA; vB = aB;
  vP = (pix - aA.xy) / max(r, 0.001) * flip;
  gl_Position = vec4(pix.x / uView.x * 2.0 - 1.0, 1.0 - pix.y / uView.y * 2.0, 0.0, 1.0);
}`;

export const dropFrag = /* glsl */ `
uniform sampler2D tBg; uniform vec2 uView; uniform float uTime; uniform vec3 uSky; uniform float uTop;
varying vec2 vP; varying vec2 vPix; varying vec4 vA; varying vec4 vB; varying vec2 vQ;

float sdUneven(vec2 p, float r1, float r2, float h){
  p.x = abs(p.x);
  float b = (r1 - r2) / h; float a = sqrt(1.0 - b * b); float k = dot(p, vec2(-b, a));
  if (k < 0.0) return length(p) - r1;
  if (k > a * h) return length(p - vec2(0.0, h)) - r2;
  return dot(p, vec2(a, b)) - r1;
}
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-4), 0.0, 1.0); return length(pa - ba * h); }
float sq(float x){ return x * x; }

float shape(vec2 p, float kind, float mag, float r){
  float dd = sdUneven(p, 1.0, 0.15, 2.0);
  if (kind > 0.5 && kind < 1.5) {
    float L = 34.0 / r; float w = 1.1 / r;
    float ds = sdSeg(p, vec2(0.0, 0.0), vec2(0.0, L)) - w;
    return mix(ds, dd, smoothstep(0.0, 0.7, mag));
  }
  return dd;
}

vec3 bg(vec2 pix){ return texture2D(tBg, vec2(pix.x / uView.x, 1.0 - pix.y / uView.y)).rgb; }

void shadeAll(){
  float kind = vA.w; float r = vA.z; float mag = vB.x; float alpha = vB.y; float seed = vB.z; float fly = vB.w;
  vec2 p = vP;

  // ---- spray of the downpour on the lake: a ring flattening on the water, three beads thrown up ----
  if (kind > 20.5 && kind < 21.5) {
    float k = mag;
    vec2 v = (vPix - vA.xy) / r;
    float d = length(v * vec2(1.0, 2.6));
    float ring = exp(-sq((d - (0.4 + 1.6 * k)) / 0.22)) * (1.0 - k);
    float beads = 0.0;
    for (int i = 0; i < 3; i++) {
      float a = (float(i) - 1.0) * 0.55;
      vec2 q = vec2(sin(a) * 1.1 * k, -(2.4 * k - 2.4 * k * k));
      beads += exp(-dot(v - q, v - q) / 0.05) * (1.0 - k * k);
    }
    gl_FragColor = vec4(vec3(0.85, 0.92, 1.0) * (ring * 0.45 + beads * 0.6) * alpha, 0.0);
    return;
  }

  // ---- catch splash: water, not a gear — two thin rings opening, a soft flash, a few beads falling ----
  if (kind > 19.5 && kind < 20.5) {
    float k = mag;
    vec2 v = vPix - vA.xy;
    v.y *= 1.0 + 0.25 * k; // the rings flatten a little as they open
    float d = length(v);
    float w = 0.9 + 1.4 * k;
    float r1 = r * (0.35 + 1.25 * (1.0 - sq(1.0 - k)));
    float r2 = r * (0.2 + 0.8 * (1.0 - sq(1.0 - k)));
    float ring = exp(-sq((d - r1) / w)) * sq(1.0 - k) + 0.55 * exp(-sq((d - r2) / (w * 0.8))) * pow(1.0 - k, 3.0);
    float flash = exp(-sq(d / (r * 0.45))) * pow(1.0 - k, 5.0) * 1.2;
    float beads = 0.0;
    vec2 u = vPix - vA.xy;
    for (int i = 0; i < 6; i++) {
      float a = (float(i) + 0.5) / 6.0 * 3.1416 + 3.1416 + (seed - 0.5) * 0.6;
      vec2 q = vec2(cos(a), sin(a)) * r * 1.15 * k + vec2(0.0, 52.0 * k * k);
      beads += exp(-dot(u - q, u - q) / 2.6) * (1.0 - k) * 0.7;
    }
    vec3 c = mix(vec3(0.86, 0.95, 1.0), vec3(1.0, 0.84, 0.5), step(0.5, fly));
    gl_FragColor = vec4(c * (ring * 0.85 + flash + beads) * alpha, 0.0);
    return;
  }

  // ---- the last drop's light: a soft column from above, feathered on every side ----
  if (kind > 29.5 && kind < 30.5) {
    float x = (vPix.x - vA.x) / vA.z;
    float top = vB.x;
    float yk = (vPix.y - top) / max(vA.y - top, 1.0);
    float a = exp(-x * x * 3.2) * smoothstep(-0.02, 0.55, yk) * (1.0 - smoothstep(0.7, 0.98, yk)) * alpha;
    gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * a * 0.26, 0.0);
    return;
  }

  // ---- catch trail: a thread of light from the touch down to the lake ----
  if (kind > 30.5 && kind < 31.5) {
    vec2 a0 = vA.xy; vec2 b0 = vB.xy; float w = vA.z;
    vec2 ba = b0 - a0; float L = max(length(ba), 1.0);
    float t = clamp(dot(vPix - a0, ba) / (L * L), 0.0, 1.0);
    float d = sdSeg(vPix, a0, b0);
    float core = exp(-sq(d / w)) + 0.35 * exp(-sq(d / (w * 4.0)));
    float shimmer = 0.75 + 0.25 * sin(t * L * 0.25 - uTime * 18.0);
    vec3 c = mix(vec3(0.7, 0.88, 1.0), vec3(1.0, 0.8, 0.42), vB.w);
    gl_FragColor = vec4(c * core * (0.25 + 0.75 * t) * shimmer * vB.z, 0.0);
    return;
  }

  // ---- glow on the water where a catch lands ----
  if (kind > 39.5) {
    vec2 q = (vPix - vA.xy) / vec2(r, r * 0.38);
    float k = mag;
    float g = exp(-dot(q, q) * 2.2) * pow(1.0 - k, 1.5);
    vec3 c = vB.w < 0.5 ? vec3(0.45, 0.75, 1.0) : vB.w < 1.5 ? vec3(1.0, 0.75, 0.35) : vB.w < 2.5 ? vec3(1.0) : vec3(0.6, 0.6, 0.66);
    gl_FragColor = vec4(c * g * 0.55 * alpha, 0.0);
    return;
  }

  // ---- lake gems: a glowing bead on the water with its reflection, flaring as it lands ----
  if (kind > 9.5 && kind < 14.0) {
    vec2 q = p * vec2(1.0, 2.0);
    float d = length(q) - 1.0;
    float aa = fwidth(d) * 1.2;
    float body = 1.0 - smoothstep(-aa, aa, d);
    vec3 col; vec3 glowC; float glow;
    float breathe = 0.8 + 0.2 * sin(uTime * 1.3 + seed * 20.0);
    if (kind < 10.5) { col = vec3(0.66, 0.88, 1.0); glowC = vec3(0.35, 0.65, 1.0); glow = 0.7; }
    else if (kind < 11.5) { col = vec3(0.45, 0.45, 0.5); glowC = vec3(0.5, 0.5, 0.56); glow = 0.12; }
    else if (kind < 12.5) { col = vec3(1.0, 0.82, 0.45); glowC = vec3(1.0, 0.7, 0.3); glow = 1.0; }
    else { col = vec3(1.0); glowC = vec3(0.9, 0.95, 1.0); glow = 1.2; }
    float birth = 1.0 + 2.6 * exp(-mag * 2.0);
    float hl = exp(-dot(q - vec2(-0.3, 0.35), q - vec2(-0.3, 0.35)) * 6.0);
    col = col * (0.75 + 0.45 * (1.0 - length(q) * 0.6)) + hl * 0.5;
    float halo = exp(-max(d, 0.0) * 1.3 / min(birth, 2.0)) * (1.0 - body) * glow * breathe * 0.55 * birth;
    float refl = exp(-p.x * p.x * 3.0) * smoothstep(0.0, -1.0, p.y) * exp(p.y * 0.55) * glow * 0.4 * (1.0 - body);
    vec3 outc = col * body + glowC * (halo + refl);
    gl_FragColor = vec4(outc * alpha, body * alpha);
    return;
  }

  bool refl = kind > 4.5 && kind < 5.5;
  if (refl) p.x += sin(p.y * 2.4 + uTime * 3.0 + seed * 9.0) * 0.14;
  float shapeKind = refl ? 0.0 : kind;

  float d = shape(p, shapeKind, mag, r);
  float aa = fwidth(d);
  float inside = 1.0 - smoothstep(-aa, aa, d);

  // ---- a falling drop mirrored faintly in the lake ----
  if (refl) {
    vec3 c = fly < 0.5 ? vec3(0.45, 0.72, 1.0) : fly < 1.5 ? vec3(1.0, 0.78, 0.4) : fly < 2.5 ? vec3(1.0) : vec3(0.75, 0.76, 0.82);
    float halo = exp(-max(d, 0.0) * 1.6) * (1.0 - inside) * 0.35;
    float body = inside * (0.5 + 0.5 * smoothstep(-1.0, 0.0, -p.y));
    gl_FragColor = vec4(c * (body * 0.8 + halo * 1.3) * alpha, body * alpha * 0.25);
    return;
  }

  float e = 0.012;
  vec2 grad = vec2(shape(p + vec2(e, 0.0), kind, mag, r) - shape(p - vec2(e, 0.0), kind, mag, r),
                   shape(p + vec2(0.0, e), kind, mag, r) - shape(p - vec2(0.0, e), kind, mag, r));
  grad = normalize(grad + 1e-6);
  float depth = clamp(-d / 0.85, 0.0, 1.0);
  vec3 n = normalize(vec3(grad * (1.0 - depth) * 1.2, 0.35 + depth));

  bool grey = kind > 0.5 && kind < 1.5;
  bool gold = kind > 1.5 && kind < 2.5;
  bool last = kind > 2.5 && kind < 3.5;
  bool feat = kind > 3.5 && kind < 4.5;

  // ONE water material for every drop (blue, gold, the last one, magnified): a luminous tinted
  // body, the world behind only as a soft low-frequency glow, a bright rim, an inner highlight,
  // a caustic at the base, and a constant edge so it can never vanish on any background
  vec3 tint = vec3(0.40, 0.66, 1.0);
  if (gold) tint = vec3(1.0, 0.71, 0.28);
  if (last) tint = vec3(1.0, 0.93, 0.78);
  if (grey) tint = vec3(0.78, 0.80, 0.88);

  vec2 local = vPix - vA.xy;
  vec2 S = vA.xy - local * mix(1.5, 0.8, smoothstep(0.1, 0.9, mag)) - n.xy * vec2(1.0, -1.0) * r * 0.45;
  float br = max(5.0, r * mix(0.6, 0.5, mag));
  vec3 refr = bg(S) * 0.12;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.7854;
    refr += bg(S + vec2(cos(a), sin(a)) * br) * 0.07 + bg(S + vec2(cos(a + 0.39), sin(a + 0.39)) * br * 2.0) * 0.04;
  }
  float lum = dot(refr, vec3(0.299, 0.587, 0.114));
  // an emissive floor: the water carries its own light even against a night sky (gold most of all)
  vec3 col = mix(refr * 0.8, tint * ((gold || last) ? 0.62 + 0.4 * lum : 0.38 + 0.5 * lum), last ? 0.8 : gold ? 0.78 : 0.62) * 0.85;
  float belly = smoothstep(0.9, -0.8, p.y);
  col += tint * (0.12 + 0.36 * depth) * belly * (last ? 1.5 : gold ? 1.1 : 1.0);
  if (last) col += vec3(1.0, 0.9, 0.66) * exp(-dot(p - vec2(0.0, -0.12), p - vec2(0.0, -0.12)) * 2.4) * 0.85 + vec3(0.12);
  float fres = pow(1.0 - n.z, 2.6);
  col += mix(tint, vec3(1.0), 0.6) * fres * (0.6 + 0.3 * mag);
  float caus = smoothstep(0.2, 0.0, abs(length(p - vec2(0.0, 0.15)) - 0.72)) * smoothstep(-0.2, -0.7, p.y);
  col += mix(tint, vec3(1.0), 0.5) * caus * 0.6;
  vec2 h1 = p - vec2(-0.36, 0.3); h1 = mat2(0.85, 0.52, -0.52, 0.85) * h1;
  float spec = exp(-(h1.x * h1.x / 0.014 + h1.y * h1.y / 0.06)) * 0.85;
  spec += exp(-dot(p - vec2(0.28, -0.45), p - vec2(0.28, -0.45)) / 0.008) * 0.3;
  if (mag > 0.0) {
    // the lens: a soft core of deeper tinted water behind the name keeps its contrast constant
    float core = exp(-dot(p - vec2(0.0, 0.02), p - vec2(0.0, 0.02)) * 1.25);
    vec3 deep = tint * 0.2 + vec3(0.02, 0.03, 0.07);
    col = mix(col, deep, core * 0.66 * smoothstep(0.15, 0.7, mag));
    spec *= 1.0 - core * min(1.0, mag * 1.2);
  }
  col += vec3(1.0) * spec;

  float pulse = 0.5 + 0.5 * sin(uTime * 3.2 + seed * 10.0);
  vec3 haloC = mix(tint, vec3(1.0), 0.25); float haloA = 0.32;
  if (feat) { haloC = vec3(1.0, 0.8, 0.42); haloA = 0.5 + 0.2 * pulse; }
  if (gold) { haloA = 0.6 + 0.12 * pulse; }
  if (last) { haloC = vec3(1.0, 0.95, 0.84); haloA = 1.3; }
  if (grey) { haloA = 0.06 + 0.2 * mag; }
  haloA = mix(haloA, max(haloA, 0.42), mag);
  float noFly = 1.0 - smoothstep(0.0, 0.6, fly);
  haloA *= noFly;
  float outD = max(d, 0.0);
  float halo = exp(-outD * (last ? 1.25 : 2.0)) * (1.0 - inside) * haloA * 0.5;
  // the constant edge: an ink hairline hugging the glass and a light line just outside it
  float px = outD * r;
  float edgeOn = (grey && mag < 0.3 ? 0.0 : 1.0) * noFly;
  float ink = exp(-sq(px / 1.5)) * (1.0 - inside) * 0.72 * edgeOn;
  float lit = exp(-sq((px - 2.8) / 1.2)) * (1.0 - inside) * 0.4 * edgeOn;
  vec3 litC = mix(haloC, vec3(1.0), 0.5);
  if (grey && mag < 0.3) {
    float tail = smoothstep(0.0, 34.0 / r, p.y);
    col = vec3(0.82, 0.83, 0.9);
    inside *= (1.0 - tail * 0.85) * 0.55;
    halo = 0.0;
  }
  gl_FragColor = vec4((col * inside + haloC * halo + litC * lit) * alpha, min(1.0, inside + ink) * alpha);
}

void main(){
  shadeAll();
  // nothing of the rain above the reserved band (drops themselves fade in whole, see rain.ts);
  // and no item ever shows the edge of its quad
  float edge = (1.0 - smoothstep(0.82, 1.0, abs(vQ.x))) * (1.0 - smoothstep(0.82, 1.0, abs(vQ.y)));
  if (vA.w > 30.5 && vA.w < 31.5) edge = 1.0;
  gl_FragColor *= smoothstep(uTop - 2.0, uTop + 3.0, vPix.y) * edge;
}`;

// ---------- bloom + final grade ----------
export const brightFrag = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThresh;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb
         + texture2D(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  float k = smoothstep(uThresh, uThresh + 0.35, l);
  gl_FragColor = vec4(c * k, 1.0);
}`;

export const blurFrag = /* glsl */ `
uniform sampler2D tSrc; uniform vec2 uDir;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb * 0.227;
  c += texture2D(tSrc, vUv + uDir * 1.385).rgb * 0.316 + texture2D(tSrc, vUv - uDir * 1.385).rgb * 0.316;
  c += texture2D(tSrc, vUv + uDir * 3.231).rgb * 0.07 + texture2D(tSrc, vUv - uDir * 3.231).rgb * 0.07;
  gl_FragColor = vec4(c, 1.0);
}`;

export const finalFrag = /* glsl */ `
${HASH}
uniform sampler2D tMain; uniform sampler2D tBloom; uniform sampler2D tNoise; uniform float uBloom; uniform float uTime;
uniform float uVignette; uniform float uGrain; uniform float uFade; uniform vec2 uRes; uniform float uLift; uniform float uPaper;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tMain, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * uBloom;
  // the page: a still paper fibre over the whole frame (it does not crawl like film grain),
  // warmer and a touch darker toward the margins, as on an old leaf
  vec2 pu = vUv * vec2(uRes.x / uRes.y, 1.0) * (uRes.y / 900.0);
  float fib = texture2D(tNoise, pu * vec2(5.0, 1.6)).b * 0.55 + texture2D(tNoise, pu * vec2(19.0, 7.0)).b * 0.45;
  c *= 1.0 + (fib - 0.5) * 0.09 * uPaper;
  vec2 m = abs(vUv - 0.5) * 2.0;
  float margin = smoothstep(0.72, 1.0, max(m.x, m.y));
  c = mix(c, c * vec3(1.02, 0.93, 0.78), margin * 0.5 * uPaper);
  // gentle grade: shadows toward manuscript navy, highlights toward paper
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(c, c * vec3(0.92, 0.97, 1.08) + vec3(0.0, 0.004, 0.018) * uLift, 1.0 - smoothstep(0.0, 0.35, l));
  c = mix(c, c * vec3(1.03, 1.0, 0.95), smoothstep(0.5, 1.0, l));
  vec2 q = vUv - 0.5; q.x *= uRes.x / uRes.y;
  float v = smoothstep(0.95, 0.25, length(q * vec2(0.9, 0.75)));
  c *= mix(1.0, v, uVignette);
  c += (hash12(gl_FragCoord.xy + fract(uTime) * 97.0) - 0.5) * uGrain;
  gl_FragColor = vec4(c * uFade, 1.0);
}`;
