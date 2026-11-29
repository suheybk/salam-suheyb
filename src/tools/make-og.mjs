// Generates public/og.png (1200×630) procedurally with no dependencies: night sky, drops, dial ring, lake.
// Run: npm run og
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const W = 1200, H = 630;
const px = new Float32Array(W * H * 3);
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mix = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
const blend = (x, y, c, a) => {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const o = (y * W + x) * 3;
  for (let i = 0; i < 3; i++) px[o + i] = px[o + i] * (1 - a) + c[i] * a;
};
const smooth = (d) => Math.max(0, Math.min(1, 0.5 - d)); // d = signed distance in px

// sky
const top = hex('#070d1f'), mid = hex('#182a4d'), low = hex('#3a3050');
const LAKE = 520;
for (let y = 0; y < H; y++) {
  const c = y < LAKE ? (y < 300 ? mix(top, mid, y / 300) : mix(mid, low, (y - 300) / 220)) : mix(hex('#1d3b5c'), hex('#0a1a2c'), (y - LAKE) / (H - LAKE));
  for (let x = 0; x < W; x++) px.set(c, (y * W + x) * 3);
}
// stars
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
for (let i = 0; i < 160; i++) {
  const x = Math.floor(rnd() * W), y = Math.floor(rnd() * 380), a = 0.3 + rnd() * 0.6;
  blend(x, y, [241, 232, 212], a);
}
// gold horizon line
for (let x = 0; x < W; x++) for (let t = -1; t <= 1; t++) blend(x, LAKE + t, hex('#b08332'), t === 0 ? 0.9 : 0.4);

function drop(cx, cy, r, c1, c2, glow) {
  const x0 = Math.floor(cx - r * 4), x1 = Math.ceil(cx + r * 4), y0 = Math.floor(cy - r * 4), y1 = Math.ceil(cy + r * 4);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy;
      // teardrop: circle below, cone above
      let d;
      if (dy >= 0) d = Math.hypot(dx, dy) - r;
      else {
        const k = -dy / (r * 2.1);
        d = k > 1 ? Math.hypot(dx, dy + r * 2.1) : Math.abs(dx) - r * Math.sqrt(1 - k) * (1 - k * 0.2);
      }
      if (glow) blend(x, y, glow, Math.max(0, 0.35 - Math.max(0, d) / (r * 3)) );
      const a = smooth(d);
      if (a > 0) blend(x, y, mix(c1, c2, Math.min(1, (dy + r * 2) / (r * 3))), a);
    }
}
const blueA = hex('#bfe6ff'), blueB = hex('#2f74c0');
const drops = [[180, 140, 14], [300, 330, 12], [420, 210, 16], [820, 120, 13], [930, 300, 15], [1060, 190, 12], [690, 420, 11], [520, 450, 10], [1010, 430, 12], [110, 380, 11]];
for (const [x, y, r] of drops) drop(x, y, r, blueA, blueB, [140, 200, 255]);
drop(620, 250, 34, hex('#f6d78f'), hex('#a8741f'), [240, 196, 96]); // big golden drop
// dial ring
const RX = 620, RY = 270, RR = 150;
for (let y = RY - RR - 6; y <= RY + RR + 6; y++)
  for (let x = RX - RR - 6; x <= RX + RR + 6; x++) {
    const d = Math.abs(Math.hypot(x - RX, y - RY) - RR) - 3;
    const ang = Math.atan2(x - RX, -(y - RY));
    if (ang > -0.4 && ang < 2.2) continue; // gap: the ring is "running out"
    blend(x, y, hex('#b08332'), smooth(d));
  }
// ripples on the lake
for (const [cx, cy, rx] of [[620, 570, 120], [620, 570, 70], [300, 590, 50], [930, 585, 60]])
  for (let y = cy - 40; y <= cy + 40; y++)
    for (let x = cx - rx - 4; x <= cx + rx + 4; x++) {
      const d = Math.abs(Math.hypot((x - cx) / rx, (y - cy) / (rx * 0.3)) - 1) * rx * 0.3 - 0.8;
      blend(x, y, [241, 232, 212], smooth(d) * 0.55);
    }

// encode PNG
const raw = Buffer.alloc((W * 3 + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W * 3 + 1)] = 0;
  for (let x = 0; x < W * 3; x++) raw[y * (W * 3 + 1) + 1 + x] = Math.max(0, Math.min(255, Math.round(px[y * W * 3 + x])));
}
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4);
  c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
const out = resolve(dirname(fileURLToPath(import.meta.url)), '../../public/og.png');
writeFileSync(out, png);
console.log(`og.png ${png.length} bytes`);
