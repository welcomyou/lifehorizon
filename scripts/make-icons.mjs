// Sinh icon PWA từ biểu trưng trên header LifeHorizon, không cần thư viện ngoài.
import { deflateSync } from 'node:zlib';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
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

// peaks.svg dùng các tam giác với lệnh M và Z, các cặp còn lại là đỉnh.
const svg = readFileSync(resolve(root, 'app/new2-ui/peaks.svg'), 'utf8');
const [, , viewWidth, viewHeight] = svg.match(/viewBox="([^"]+)"/)[1].split(/\s+/).map(Number);
const peaks = Array.from(svg.matchAll(/<path fill="#([\da-f]{6})" d="M([\d ]+)Z"\s*\/>/gi), ([, fill, path]) => {
  const [ax, ay, bx, by, cx, cy] = path.trim().split(/\s+/).map(Number);
  return { color: Buffer.from(fill, 'hex'), ax, ay, bx, by, cx, cy };
});
if (!peaks.length || peaks.length !== (svg.match(/<path\b/g) || []).length) {
  throw new Error('Không đọc được biểu trưng tam giác trong peaks.svg');
}

function side(ax, ay, bx, by, x, y) {
  return (bx - ax) * (y - ay) - (by - ay) * (x - ax);
}

function contains(peak, x, y) {
  const { ax, ay, bx, by, cx, cy } = peak;
  const ab = side(ax, ay, bx, by, x, y);
  const bc = side(bx, by, cx, cy, x, y);
  const ca = side(cx, cy, ax, ay, x, y);
  return (ab >= 0 && bc >= 0 && ca >= 0) || (ab <= 0 && bc <= 0 && ca <= 0);
}

function makeIcon(size, { maskable = false } = {}) {
  const rgba = Buffer.alloc(size * size * 4);
  const background = [8, 63, 65]; // #083f41, nền header
  const scale = size * (maskable ? 0.6 : 0.76) / viewWidth;
  const left = (size - scale * viewWidth) / 2;
  const top = (size - scale * viewHeight) / 2;
  const samples = [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const index = (y * size + x) * 4;
      const rgb = [0, 0, 0];
      for (const [dx, dy] of samples) {
        const sx = (x + dx - left) / scale;
        const sy = (y + dy - top) / scale;
        const color = peaks.findLast(peak => contains(peak, sx, sy))?.color || background;
        for (let c = 0; c < 3; c++) rgb[c] += color[c];
      }
      for (let c = 0; c < 3; c++) rgba[index + c] = Math.round(rgb[c] / samples.length);
      rgba[index + 3] = 255;
    }
  }
  return encodePNG(size, size, rgba);
}

mkdirSync(resolve(root, 'app/icons'), { recursive: true });
writeFileSync(resolve(root, 'app/icons/icon-192.png'), makeIcon(192));
writeFileSync(resolve(root, 'app/icons/icon-512.png'), makeIcon(512));
writeFileSync(resolve(root, 'app/icons/maskable-512.png'), makeIcon(512, { maskable: true }));
writeFileSync(resolve(root, 'app/icons/apple-touch-icon.png'), makeIcon(180));
console.log('OK — icons LifeHorizon đã tạo trong app/icons/');
