// Generates a 1024x1024 source PNG for `npx tauri icon` using only Node built-ins.
// Blue rounded-square background with a white folded-note glyph.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SIZE = 1024;
const buf = Buffer.alloc(SIZE * SIZE * 4);

const BLUE = [10, 122, 255];
const WHITE = [255, 255, 255];

function setPx(x, y, [r, g, b], a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  // simple source-over so anti-aliased edges blend onto the transparent background
  const alpha = a / 255;
  buf[i] = Math.round(r * alpha + buf[i] * (1 - alpha));
  buf[i + 1] = Math.round(g * alpha + buf[i + 1] * (1 - alpha));
  buf[i + 2] = Math.round(b * alpha + buf[i + 2] * (1 - alpha));
  buf[i + 3] = Math.max(buf[i + 3], a);
}

function roundedRect(x0, y0, x1, y1, radius, color) {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const cx = Math.max(x0 + radius, Math.min(x, x1 - radius));
      const cy = Math.max(y0 + radius, Math.min(y, y1 - radius));
      const d = Math.hypot(x - cx + 0.5, y - cy + 0.5);
      if (d <= radius) setPx(x, y, color);
    }
  }
}

function polygon(points, color) {
  const ys = points.map((p) => p[1]);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  for (let y = minY; y <= maxY; y++) {
    const xs = [];
    for (let i = 0; i < points.length; i++) {
      const [ax, ay] = points[i];
      const [bx, by] = points[(i + 1) % points.length];
      if ((ay <= y && by > y) || (by <= y && ay > y)) {
        xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      for (let x = Math.ceil(xs[i]); x < xs[i + 1]; x++) setPx(x, y, color);
    }
  }
}

// background
roundedRect(0, 0, SIZE, SIZE, 184, BLUE);

// note glyph body
const nx0 = 300;
const nx1 = 724;
const ny0 = 236;
const ny1 = 788;
const fold = 112;
roundedRect(nx0, ny0, nx1 - fold, ny1, 36, WHITE);
roundedRect(nx0, ny0, nx1, ny1 - fold, 36, WHITE);
roundedRect(nx0, ny0 + 40, nx1, ny1, 36, WHITE);
// folded corner
polygon(
  [
    [nx1 - fold, ny0],
    [nx1, ny0 + fold],
    [nx1 - fold, ny0 + fold],
  ],
  [200, 220, 250],
);

// text lines (blue bars)
roundedRect(372, 430, 652, 464, 17, BLUE);
roundedRect(372, 516, 652, 550, 17, BLUE);
roundedRect(372, 602, 560, 636, 17, BLUE);

/* ---------------- PNG encoding ---------------- */

function crc32(data) {
  let c = ~0;
  for (const byte of data) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (~c) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0; // filter: none
  buf.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);

const outDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'src-tauri', 'icons');
mkdirSync(outDir, { recursive: true });
const out = join(outDir, 'source.png');
writeFileSync(out, png);
console.log(`wrote ${out} (${png.length} bytes)`);
