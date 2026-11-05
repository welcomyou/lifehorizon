// Build cho Cloudflare Pages: gom mọi file cần thiết từ app/ vào dist/
// (bao gồm cả PWA: manifest, sw.js, icons). Chạy: node scripts/build-pages.mjs
// Trên Cloudflare Pages đặt Build command = `node scripts/build-pages.mjs`,
// Build output directory = `dist`.
import { rmSync, mkdirSync, cpSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = resolve(root, 'app');
const dist = resolve(root, 'dist');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const copy = (p) => cpSync(resolve(app, p), resolve(dist, p), { recursive: true });

copy('index.html');
copy('core');
copy('state');
copy('ui');
// PWA
copy('manifest.webmanifest');
copy('sw.js');
if (existsSync(resolve(app, 'icons'))) copy('icons');

console.log('Build xong → dist/ (' +
  ['index.html', 'core/', 'state/', 'ui/', 'manifest.webmanifest', 'sw.js', 'icons/'].join(', ') + ')');
