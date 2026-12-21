'use strict';
// Static assets only. No profile service.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const OPEN_BROWSER = argvIncludes('--open');
function argvIncludes(flag) { return process.argv.slice(2).indexOf(flag) >= 0; }
function openBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch (e) { console.log('Khong tu mo duoc trinh duyet — mo thu cong: ' + url); }
}

const ROOT = __dirname; // thư mục app/
const argv = process.argv.slice(2);
const iPort = argv.indexOf('--port');
const customPort = iPort >= 0 && /^\d{1,5}$/.test(argv[iPort + 1] || '');
let port = customPort ? Math.min(65535, Number(argv[iPort + 1])) : 8300;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8' };
/* Đường dẫn tĩnh không bao giờ phục vụ (so KHÔNG phân biệt hoa/thường — Windows không phân biệt). */
const STATIC_DENY = [/^\/_/i, /^\/test\//i, /^\/server\.js$/i];
const { securityHeaders } = require('./security-headers.js');
const HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
function listeningPort() { const a = server.address(); return a && typeof a === 'object' ? a.port : port; }
function rejectReason(req, url) {
  const host = String(req.headers.host || '').toLowerCase(), actual = listeningPort();
  const hostOk = HOSTS.some(function (h) { return host === h + ':' + actual || (actual === 80 && host === h); });
  if (!hostOk) return 'Host không phải máy này';
  if (req.headers.origin !== undefined && req.headers.origin !== 'http://' + host) return 'Origin khác nguồn';
  const writes = req.method !== 'GET' && req.method !== 'HEAD';
  if ((writes || url.pathname.startsWith('/api/')) && req.headers['sec-fetch-site'] === 'cross-site') return 'request cross-site';
  return null;
}

function logLine(tag, req) { console[tag]('[' + tag + '] ' + req.method); }
function json(res, code, obj, extra) {
  const body = JSON.stringify(obj);
  res.writeHead(code, securityHeaders(Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extra || {})));
  res.end(body);
}
function safeResolve(base, name) {
  const p = path.resolve(base, name);
  return p === base || p.startsWith(base + path.sep) ? p : null;
}
function serveStatic(req, res, rel) {
  /* Trang thử /new, /new2 đã bỏ — link cũ về trang chủ */
  rel = rel.replace(/^\/+/, '/'); // nhiều dấu gạch đầu coi như một
  if (['/new', '/new/', '/new.html', '/new2', '/new2/', '/new2.html'].includes(rel)) {
    res.writeHead(302, securityHeaders({ Location: '/' }));
    return res.end();
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { ok: false, error: 'Chỉ nhận GET' });
  if (rel === '/') rel = '/index.html';
  if (!/^\/(?:index\.html|sw(?:-register)?\.js|manifest\.webmanifest|(?:core|state|ui|icons|new2-ui)\/[a-zA-Z0-9_.\/-]+)$/.test(rel) ||
      rel.split('/').some(x => x.startsWith('.') || x.endsWith('.')) || rel.endsWith('.json')) return json(res,404,{error:'Not found'});
  let cursor = ROOT;
  for (const name of rel.slice(1).split('/')) {
    cursor = path.join(cursor,name);
    if (!fs.existsSync(cursor) || fs.lstatSync(cursor).isSymbolicLink()) return json(res,404,{error:'Not found'});
  }
  const p = safeResolve(ROOT, path.normalize(rel).replace(/^([\\/])/, ''));
  if (!p) { res.writeHead(400, securityHeaders()); return res.end('bad path'); }
  const ext = path.extname(p).toLowerCase();
  /* Đợt 111 — chỉ phục vụ đúng loại tài sản của ứng dụng; mã server, file "_" và thư mục test/ không lộ */
  if (!MIME[ext] || STATIC_DENY.some(function (re) { return re.test(rel); })) { res.writeHead(404, securityHeaders()); return res.end('not found'); }
  if (!fs.existsSync(p) || !fs.statSync(p).isFile()) { res.writeHead(404, securityHeaders()); return res.end('not found'); }
  res.writeHead(200, securityHeaders({ 'Content-Type': MIME[ext], 'Cache-Control': 'no-cache' }));
  if (req.method === 'HEAD') return res.end();
  const stream = fs.createReadStream(p);
  stream.on('error', function () { try { res.destroy(); } catch (e) { /* file vừa biến mất sau khi mở */ } });
  stream.pipe(res);
}

const server = http.createServer(async (req, res) => {
  let url;
  // Chỉ nhận đường dẫn dạng /… : dạng //host/x hay URL tuyệt đối sẽ bị new URL đọc thành HOST khác, path "/"
  if (!/^\/(?![\/\\])/.test(String(req.url || ''))) return json(res, 400, { ok: false, error: 'Đường dẫn không hợp lệ' });
  try { url = new URL(req.url, 'http://127.0.0.1'); }
  catch (e) { return json(res, 400, { ok: false, error: 'Đường dẫn không hợp lệ' }); }
  try {
    const why = rejectReason(req, url);
    if (why) {
      logLine('warn', req, why + ' — Host=' + String(req.headers.host || '(trống)') + ' Origin=' + String(req.headers.origin || '-') +
        (req.headers['sec-fetch-site'] ? ' Sec-Fetch-Site=' + req.headers['sec-fetch-site'] : ''));
      return json(res, 403, { ok: false, error: 'Yêu cầu không hợp lệ — dịch vụ hồ sơ chỉ nhận từ chính ứng dụng LifeHorizon trên máy này.' }, { Connection: 'close' });
    }
    if (url.pathname.startsWith('/api/')) return json(res, 404, {error:'Not found'});
    return serveStatic(req, res, url.pathname);
  } catch (e) {
    const status = Number.isInteger(e && e.status) ? e.status : 500;
    if (status >= 500) logLine('error', req, (e && e.stack) || String(e));
    try {
      return json(res, status, { ok: false, error: status >= 500 ? 'Lỗi máy chủ hồ sơ — chi tiết in trong cửa sổ LifeHorizon.' : e.message }, status === 413 ? { Connection: 'close' } : undefined);
    } catch (e2) { try { res.destroy(); } catch (e3) { /* header đã gửi rồi — chỉ còn đóng kết nối */ } }
  }
});
server.on('error', () => {
  if (customPort) { console.error('Khong mo duoc cong ' + port); process.exit(1); } // chỉ định rõ cổng thì không tự đổi sang cổng khác
  port++;
  if (port > 8310) { console.error('Khong mo duoc cong 8300-8310'); process.exit(1); }
  server.listen(port, '127.0.0.1');
});

server.listen(port, '127.0.0.1', () => {
  const url = 'http://127.0.0.1:' + listeningPort() + '/';
  console.log('LifeHorizon - Dong tien cuoc doi — ' + ROOT);

  console.log('Mo ung dung tai ' + url);
  if (OPEN_BROWSER) openBrowser(url);
});
