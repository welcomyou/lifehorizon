// Build cho Cloudflare Pages: gom mọi file cần thiết từ app/ vào dist/
// (bao gồm cả PWA: manifest, sw.js, icons). Chạy: node scripts/build-pages.mjs
// Trên Cloudflare Pages đặt Build command = `node scripts/build-pages.mjs`,
// Build output directory = `dist`.
import { rmSync, mkdirSync, cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const app = resolve(root, 'app');
const dist = resolve(root, 'dist');

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const copy = (p) => cpSync(resolve(app, p), resolve(dist, p), { recursive: true });

copy('index.html');
writeFileSync(resolve(dist, '_redirects'), '/new / 302\n/new/ / 302\n/new.html / 302\n/new2 / 302\n/new2/ / 302\n/new2.html / 302\n');
copy('new2-ui');
copy('core');
copy('state');
copy('ui');
// PWA
copy('manifest.webmanifest');
copy('sw.js');
if (existsSync(resolve(app, 'icons'))) copy('icons');

const sha = process.env.CF_PAGES_COMMIT_SHA || '';
if (/^[0-9a-f]{6,64}$/i.test(sha)) {
  const file = resolve(dist, "index.html");
  const html = readFileSync(file, "utf8").replace(/\.(js|css)(\?v=[^"]*)?"/g, ".$1?v=" + sha + '"');
  writeFileSync(file, html);
}

console.log('Build xong → dist/ (' +
  ['index.html', '_redirects', 'new2-ui/', 'core/', 'state/', 'ui/', 'manifest.webmanifest', 'sw.js', 'icons/'].join(', ') + ')');
