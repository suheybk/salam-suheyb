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
uniform float uMist; uniform float uMistH; uniform vec3 uRim; uniform float uRimAmt; uniform float uFlash;
varying float vY; varying float vX;
void main(){
  vec3 c = mix(uCol, uFogCol, uFog);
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

// ---------- glowing points: windows, lamps, clock face, screens ----------
export const glowVert = /* glsl */ `
attribute vec4 aP; attribute vec4 aC; attribute vec2 aS;
uniform float uTime;
varying vec2 vQ; varying vec4 vC; varying float vK;
void main(){
  vQ = position.xy * 2.0;
  float fl = aC.a > 0.0 ? 0.82 + 0.18 * sin(uTime * (1.3 + aC.a * 3.0) + aC.a * 50.0) * sin(uTime * 0.7 + aC.a * 9.0) : 1.0;
  vC = vec4(aC.rgb * fl, 1.0);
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
uniform vec3 uDeep; uniform vec3 uShoreCol; uniform float uGold; uniform vec3 uHazeCol; uniform float uFlash;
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

  float cosI = clamp(dot(-dir, n), 0.0, 1.0);
  float fres = 0.18 + 0.82 * pow(1.0 - cosI, 5.0);
  fres = clamp(fres + (1.0 - near) * 0.35, 0.0, 1.0);
  vec3 deep = uDeep * (0.75 + 0.25 * near);
  vec3 col = mix(deep, refl * 0.92, fres);

  vec3 R = reflect(dir, n);
  float sdot = max(dot(R, uLightDir), 0.0);
  col += uLightCol * (pow(sdot, 900.0) * 2.4 + pow(sdot, 120.0) * 0.35) * uSpec;
  col += uLightCol * crest * 0.25;
  col += vec3(0.5, 0.56, 0.78) * uFlash * 0.25 * fres;

  float px = (yt - uShore) * uRes.y;
  col = mix(col, uHazeCol, exp(-px * 0.09) * 0.55);
  col += uShoreCol * exp(-px * px * 0.18) * uGold;
  col += (hash12(gl_FragCoord.xy) - 0.5) / 160.0;
  gl_FragColor = vec4(col, 1.0);
}`;

/**
 * Drops, lake gems and catch rings: one instanced quad per item, positioned in CSS pixels.
 * kind: 0 blue, 1 grey streak, 2 gathering (gold), 3 last (white), 4 featured blue,
 *       10 lake gem blue, 11 lake stone, 12 lake gem gold, 13 lake gem white,
 *       20 catch ring, 30 light beam of the last drop.
 * aB: x mag (or ring age), y alpha, z seed, w fly (0 falling, >0 flying into the lake).
 */
export const dropVert = /* glsl */ `
attribute vec4 aA; attribute vec4 aB;
uniform vec2 uView;
varying vec2 vP; varying vec2 vPix; varying vec4 vA; varying vec4 vB; varying vec2 vHalf;
void main(){
  float r = aA.z; float kind = aA.w;
  vec2 c = aA.xy; vec2 half_ = vec2(r * 3.4);
  if (kind > 2.5 && kind < 3.5) { c.y -= r * 0.55; half_ = vec2(r * 5.5); }
  else if (kind < 0.5 || (kind > 1.5 && kind < 4.5)) { c.y -= r * 0.55; half_ = vec2(r * 3.6, r * 3.8); }
  else if (kind < 1.5) { float m = aB.x; c.y -= mix(17.0, r * 0.55, m); half_ = mix(vec2(10.0, 26.0), vec2(r * 3.6, r * 3.8), m); }
  else if (kind > 9.5 && kind < 14.0) { half_ = vec2(r * 4.0, r * 4.6); }
  else if (kind > 29.0) { c = vec2(aA.x, aA.y * 0.5); half_ = vec2(r, aA.y * 0.5 + 40.0); }
  vec2 pix = c + position.xy * 2.0 * half_;
  vPix = pix; vA = aA; vB = aB; vHalf = half_;
  vP = (pix - aA.xy) / max(r, 0.001) * vec2(1.0, -1.0);
  gl_Position = vec4(pix.x / uView.x * 2.0 - 1.0, 1.0 - pix.y / uView.y * 2.0, 0.0, 1.0);
}`;

export const dropFrag = /* glsl */ `
uniform sampler2D tBg; uniform vec2 uView; uniform float uTime; uniform vec3 uSky; uniform float uMoveSec;
varying vec2 vP; varying vec2 vPix; varying vec4 vA; varying vec4 vB; varying vec2 vHalf;

float sdUneven(vec2 p, float r1, float r2, float h){
  p.x = abs(p.x);
  float b = (r1 - r2) / h; float a = sqrt(1.0 - b * b); float k = dot(p, vec2(-b, a));
  if (k < 0.0) return length(p) - r1;
  if (k > a * h) return length(p - vec2(0.0, h)) - r2;
  return dot(p, vec2(a, b)) - r1;
}
float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); return length(pa - ba * h); }

float shape(vec2 p, float kind, float mag, float r){
  float dd = sdUneven(p, 1.0, 0.07, 2.05);
  if (kind > 0.5 && kind < 1.5) {
    float L = 34.0 / r; float w = 1.1 / r;
    float ds = sdSeg(p, vec2(0.0, 0.0), vec2(0.0, L)) - w;
    return mix(ds, dd, smoothstep(0.0, 0.7, mag));
  }
  return dd;
}

vec4 bg(vec2 pix){ return texture2D(tBg, vec2(pix.x / uView.x, 1.0 - pix.y / uView.y)); }

void main(){
  float kind = vA.w; float r = vA.z; float mag = vB.x; float alpha = vB.y; float seed = vB.z; float fly = vB.w;
  vec2 p = vP;

  // ---- catch ring: a thin expanding ring with a few sparks ----
  if (kind > 19.5 && kind < 29.0) {
    float k = mag;
    float d = length(vPix - vA.xy);
    float rad = r * (0.25 + k);
    float ring = exp(-pow((d - rad) / 1.4, 2.0)) * (1.0 - k);
    float ang = atan(vPix.y - vA.y, vPix.x - vA.x);
    float sp = pow(max(cos(ang * 6.0 + seed * 6.28), 0.0), 40.0) * exp(-pow((d - rad * 1.25) / 2.0, 2.0)) * (1.0 - k);
    vec3 c = mix(vec3(1.0, 0.96, 0.86), vec3(1.0, 0.82, 0.48), step(0.5, fly));
    gl_FragColor = vec4(c * (ring * 0.9 + sp * 1.2) * alpha, 0.0);
    return;
  }

  // ---- the last drop's beam of light ----
  if (kind > 29.0) {
    float x = (vPix.x - vA.x) / vA.z;
    float yk = clamp(vPix.y / max(vA.y, 1.0), 0.0, 1.2);
    float a = exp(-x * x * 5.0) * smoothstep(0.0, 0.6, yk) * smoothstep(1.15, 0.95, yk) * alpha;
    gl_FragColor = vec4(vec3(1.0, 0.97, 0.9) * a * 0.32, 0.0);
    return;
  }

  // ---- lake gems: a glowing bead on the water with its reflection ----
  if (kind > 9.5 && kind < 14.0) {
    vec2 q = p * vec2(1.0, 2.0);
    float d = length(q) - 1.0;
    float aa = fwidth(d) * 1.2;
    float body = 1.0 - smoothstep(-aa, aa, d);
    vec3 col; vec3 glowC; float glow;
    float breathe = 0.8 + 0.2 * sin(uTime * 1.3 + seed * 20.0);
    if (kind < 10.5) { col = vec3(0.62, 0.86, 1.0); glowC = vec3(0.35, 0.65, 1.0); glow = 0.55; }
    else if (kind < 11.5) { col = vec3(0.42, 0.42, 0.47); glowC = vec3(0.0); glow = 0.0; }
    else if (kind < 12.5) { col = vec3(1.0, 0.8, 0.42); glowC = vec3(1.0, 0.7, 0.3); glow = 0.9; }
    else { col = vec3(1.0); glowC = vec3(0.9, 0.95, 1.0); glow = 1.1; }
    float hl = exp(-dot(q - vec2(-0.3, 0.35), q - vec2(-0.3, 0.35)) * 6.0);
    col = col * (0.75 + 0.45 * (1.0 - length(q) * 0.6)) + hl * 0.5;
    float halo = exp(-max(d, 0.0) * 1.4) * (1.0 - body) * glow * breathe * 0.55;
    float refl = exp(-p.x * p.x * 3.0) * smoothstep(0.0, -1.0, p.y) * exp(p.y * 0.55) * glow * 0.35 * (1.0 - body);
    vec3 outc = col * body + glowC * (halo + refl);
    gl_FragColor = vec4(outc * alpha, body * alpha);
    return;
  }

  // ---- falling drops: refractive glass ----
  float d = shape(p, kind, mag, r);
  float e = 0.012;
  vec2 grad = vec2(shape(p + vec2(e, 0.0), kind, mag, r) - shape(p - vec2(e, 0.0), kind, mag, r),
                   shape(p + vec2(0.0, e), kind, mag, r) - shape(p - vec2(0.0, e), kind, mag, r));
  grad = normalize(grad + 1e-6);
  float aa = fwidth(d) * 1.0;
  float inside = 1.0 - smoothstep(-aa, aa, d);
  float depth = clamp(-d / 0.85, 0.0, 1.0);
  vec3 n = normalize(vec3(grad * (1.0 - depth) * 1.2, 0.35 + depth));

  bool grey = kind > 0.5 && kind < 1.5;
  bool gold = kind > 1.5 && kind < 2.5;
  bool last = kind > 2.5 && kind < 3.5;
  bool feat = kind > 3.5 && kind < 4.5;

  // a real drop is a tiny lens: it shows the world behind it upside down and wider
  vec2 local = (vPix - vA.xy);
  vec2 sampleAt = vA.xy - local * mix(2.3, 0.65, mag) - n.xy * vec2(1.0, -1.0) * r * 0.9;
  vec3 refr = bg(sampleAt).rgb;

  vec3 tint = vec3(0.72, 0.9, 1.06);
  if (gold) tint = vec3(1.2, 0.94, 0.56);
  if (last) tint = vec3(1.25, 1.22, 1.16);
  if (grey) tint = vec3(0.86, 0.87, 0.93);
  vec3 col = refr * tint * 1.05 + (gold ? vec3(0.16, 0.09, 0.0) : last ? vec3(0.3) : vec3(0.02, 0.05, 0.1));

  if (gold) col = col * 0.55 + vec3(0.5, 0.31, 0.08) + vec3(1.0, 0.74, 0.34) * (0.18 + 0.42 * depth) * smoothstep(0.6, -0.8, p.y);
  if (last) col = mix(col, vec3(0.97, 0.97, 1.0), 0.6) + 0.12;
  float fres = pow(1.0 - n.z, 2.2);
  col += mix(uSky * 0.8 + 0.15, vec3(1.0), 0.35) * fres * 0.55;
  col *= mix(0.45, 1.0, smoothstep(0.0, 0.16, -d)); // dark meniscus outline: legible on a bright sky
  // inner caustic at the bottom and two speculars
  float caus = smoothstep(0.16, 0.0, abs(length(p - vec2(0.0, 0.12)) - 0.7)) * smoothstep(-0.1, -0.6, p.y);
  col += (gold ? vec3(1.0, 0.8, 0.4) : vec3(0.85, 0.95, 1.0)) * caus * 0.45 * (1.0 - mag);
  vec2 h1 = p - vec2(-0.36, 0.34); h1 = mat2(0.85, 0.52, -0.52, 0.85) * h1;
  float spec = exp(-(h1.x * h1.x / 0.012 + h1.y * h1.y / 0.05));
  spec += exp(-dot(p - vec2(0.3, -0.42), p - vec2(0.3, -0.42)) / 0.006) * 0.5;
  spec += exp(-dot(p - vec2(-0.05, 1.45), p - vec2(-0.05, 1.45)) / 0.004) * 0.35;

  // magnified: deep glass behind the name, with a gilded inner border
  if (mag > 0.0) {
    vec3 deep = refr * 0.22 + (gold ? vec3(0.17, 0.11, 0.03) : grey ? vec3(0.07, 0.075, 0.09) : vec3(0.025, 0.06, 0.13));
    col = mix(col, deep, 0.78 * mag);
    float border = exp(-pow((d + 0.07) / 0.022, 2.0));
    col += vec3(0.95, 0.75, 0.38) * border * mag * 0.9;
    spec *= mix(1.0, 0.55, mag);
  }
  col += vec3(1.0) * spec * (grey ? 0.6 : 0.95);

  // halo
  float pulse = 0.5 + 0.5 * sin(uTime * 3.2 + seed * 10.0);
  vec3 haloC = vec3(0.6, 0.8, 1.0); float haloA = 0.16;
  if (feat) { haloC = vec3(1.0, 0.78, 0.38); haloA = 0.45 + 0.25 * pulse; }
  if (gold) { haloC = vec3(1.0, 0.74, 0.32); haloA = 0.75 + 0.15 * pulse; }
  if (last) { haloC = vec3(1.0, 0.98, 0.92); haloA = 1.25; }
  if (grey) { haloC = vec3(0.8, 0.8, 0.88); haloA = 0.05 + 0.2 * mag; }
  haloA = mix(haloA, max(haloA, 0.5), mag);
  haloA *= (1.0 - smoothstep(0.0, 0.6, fly));
  float halo = exp(-max(d, 0.0) * (last ? 1.35 : 1.8)) * (1.0 - inside) * haloA * 0.55;
  if (grey && mag < 0.3) {
    // the grey streak: thin, pale, fading upward
    float tail = smoothstep(0.0, 34.0 / r, p.y);
    col = vec3(0.82, 0.83, 0.9);
    inside *= (1.0 - tail * 0.85) * 0.55;
    halo = 0.0;
  }
  gl_FragColor = vec4((col * inside + haloC * halo) * alpha, inside * alpha);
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
uniform sampler2D tMain; uniform sampler2D tBloom; uniform float uBloom; uniform float uTime;
uniform float uVignette; uniform float uGrain; uniform float uFade; uniform vec2 uRes; uniform float uLift;
varying vec2 vUv;
void main(){
  vec3 c = texture2D(tMain, vUv).rgb;
  c += texture2D(tBloom, vUv).rgb * uBloom;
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
