// Sinh icon PWA (PNG) thuần Node cho LifeHorizon — không cần thư viện ngoài.
// Thiết kế: nền gradient xanh dương (thương hiệu header app) + đường biểu đồ
// đi lên màu trắng/xanh lá + cột quý phía dưới.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

// ---- PNG encoder ----
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return Buffer.concat([
    sig, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- vẽ ----
const lerp = (a, b, k) => a + (b - a) * k;

function makeIcon(size, { maskable = false } = {}) {
  const px = Buffer.alloc(size * size * 4);
  const put = (x, y, r, g, b, a = 255) => {
    const i = (y * size + x) * 4;
    const pa = px[i + 3] / 255, na = a / 255;
    const oa = na + pa * (1 - na);
    if (oa === 0) return;
    px[i] = (r * na + px[i] * pa * (1 - na)) / oa;
    px[i + 1] = (g * na + px[i + 1] * pa * (1 - na)) / oa;
    px[i + 2] = (b * na + px[i + 2] * pa * (1 - na)) / oa;
    px[i + 3] = oa * 255;
  };
  const disc = (cx, cy, rad, col, AA = 1.5) => {
    for (let y = Math.max(0, cy - rad - 2) | 0; y < Math.min(size, cy + rad + 2); y++)
      for (let x = Math.max(0, cx - rad - 2) | 0; x < Math.min(size, cx + rad + 2); x++) {
        const d = Math.hypot(x - cx, y - cy);
        if (d <= rad - AA) put(x, y, ...col);
        else if (d <= rad + AA) put(x, y, ...col);
      }
  };
  const line = (x0, y0, x1, y1, w, col) => {
    const steps = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) * 2));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      disc(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, w / 2, col);
    }
  };

  const S = size;
  const pad = maskable ? 0.16 : 0.075; // vùng an toàn maskable
  const x0 = S * pad, x1 = S * (1 - pad);
  const y0 = S * pad, y1 = S * (1 - pad);
  const rad = Math.round(S * (maskable ? 0 : 0.19));

  // nền gradient dọc #1e3a8a → #2563eb (như header app), bo góc nếu không maskable
  const c0 = [30, 58, 138], c1 = [37, 99, 235];
  const inside = (x, y) => {
    if (maskable) return true;
    const dx = Math.min(x, S - 1 - x), dy = Math.min(y, S - 1 - y);
    const cd = Math.hypot(Math.max(rad - dx, 0), Math.max(rad - dy, 0));
    return cd <= rad + 1;
  };
  for (let y = 0; y < S; y++) {
    const k = y / S;
    const r = Math.round(lerp(c0[0], c1[0], k));
    const g = Math.round(lerp(c0[1], c1[1], k));
    const b = Math.round(lerp(c0[2], c1[2], k));
    for (let x = 0; x < S; x++) if (inside(x, y)) put(x, y, r, g, b);
  }

  // các cột quý mờ phía dưới
  const bars = [0.22, 0.38, 0.54, 0.7, 0.88];
  const bw = S * 0.075;
  const byBase = y1;
  bars.forEach((bh, i) => {
    const bx = x0 + (x1 - x0) * (0.06 + i * 0.2);
    const top = byBase - (y1 - y0) * bh * 0.5;
    for (let y = top; y < byBase; y++)
      for (let x = bx; x < bx + bw; x++) {
        if (x >= 0 && y >= 0 && x < S && y < S) put(x | 0, y | 0, 255, 255, 255, 42);
      }
  });

  // đường biểu đồ đi lên (trắng) + điểm đích (xanh lá)
  const pts = [
    [x0 + (x1 - x0) * 0.08, y1 - (y1 - y0) * 0.18],
    [x0 + (x1 - x0) * 0.33, y1 - (y1 - y0) * 0.42],
    [x0 + (x1 - x0) * 0.55, y1 - (y1 - y0) * 0.33],
    [x0 + (x1 - x0) * 0.92, y0 + (y1 - y0) * 0.12],
  ];
  const lw = S * 0.055;
  for (let i = 0; i < pts.length - 1; i++) line(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], lw, [255, 255, 255]);
  // rìu mũi tên ở cuối
  const [ex, ey] = pts[pts.length - 1];
  disc(ex, ey, lw * 1.05, [110, 231, 183]);
  disc(pts[0][0], pts[0][1], lw * 0.75, [255, 255, 255]);

  return encodePNG(S, S, px);
}

mkdirSync(resolve(root, 'app/icons'), { recursive: true });
writeFileSync(resolve(root, 'app/icons/icon-192.png'), makeIcon(192));
writeFileSync(resolve(root, 'app/icons/icon-512.png'), makeIcon(512));
writeFileSync(resolve(root, 'app/icons/maskable-512.png'), makeIcon(512, { maskable: true }));
writeFileSync(resolve(root, 'app/icons/apple-touch-icon.png'), makeIcon(180));
console.log('OK — icons LifeHorizon đã tạo trong app/icons/');
