'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { securityHeaders, CONTENT_SECURITY_POLICY } = require('../security-headers.js');

const SERVER = path.resolve(__dirname, '..', 'server.js');
let app = null;                      // {port, profiles, dir, logs, child}

function waitLine(child, re, timeoutMs) {
  return new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('server không in dòng kỳ vọng trong ' + timeoutMs + 'ms; đã nhận: ' + buf)), timeoutMs);
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', d => { buf += d; const m = buf.match(re); if (m) { clearTimeout(timer); resolve(m); } });
    child.on('exit', code => { clearTimeout(timer); reject(new Error('server thoát ngay (mã ' + code + '): ' + buf)); });
  });
}
async function startServer(args, legacy = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifehorizon-server-test-'));
  const profiles = path.join(dir, 'profiles');
  const child = spawn(process.execPath, [SERVER, ...(legacy ? ['--legacy-profile-api'] : []), '--profiles', profiles, '--port', '0'].concat(args || []), { stdio: ['ignore', 'pipe', 'pipe'] });
  const logs = [];
  child.stdout.on('data', d => logs.push(String(d)));
  child.stderr.setEncoding('utf8'); child.stderr.on('data', d => logs.push(String(d)));
  const m = await waitLine(child, /Mo ung dung tai http:\/\/127\.0\.0\.1:(\d+)\//, 15000);
  return { child, dir, profiles, port: Number(m[1]), logs };
}
async function stopServer(s) {
  if (!s) return;
  // Chờ tiến trình con THOÁT THẬT rồi mới xóa thư mục tạm — trên Windows file còn khóa ngay sau kill()
  const exited = new Promise(res => { if (s.child.exitCode !== null) return res(); s.child.once('exit', res); setTimeout(res, 3000).unref(); });
  try { s.child.kill(); } catch (e) { /* đã thoát */ }
  await exited;
  for (let i = 0; i < 8; i++) {
    try { fs.rmSync(s.dir, { recursive: true, force: true }); return; } catch (e) { await new Promise(r => setTimeout(r, 150)); }
  }
  throw new Error('không dọn được thư mục tạm của server thử: ' + s.dir);
}
function request(port, method, p, opt) {
  opt = opt || {};
  return new Promise(resolve => {
    const headers = Object.assign({ Host: '127.0.0.1:' + port }, opt.headers || {});
    const req = http.request({ host: '127.0.0.1', port, method, path: p, headers, agent: false }, res => {
      let b = ''; res.setEncoding('utf8');
      res.on('data', d => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b }));
      res.on('aborted', () => resolve({ status: res.statusCode, headers: res.headers, body: b, aborted: true }));
    });
    // Server trả lời rồi đóng kết nối trong khi ta còn đang gửi (413) → lỗi socket là điều đang thử, không phải lỗi test
    req.on('error', e => resolve({ error: e.code || String(e) }));
    if (opt.body !== undefined) req.write(opt.body);
    req.end();
  });
}
function assertSecurityHeaders(h, where) {
  assert.equal(h['content-security-policy'], CONTENT_SECURITY_POLICY, where + ': CSP phải đúng bộ dùng chung');
  assert.equal(h['x-content-type-options'], 'nosniff', where);
  assert.equal(h['x-frame-options'], 'DENY', where);
  assert.equal(h['referrer-policy'], 'no-referrer', where);
  assert.equal(h['permissions-policy'], 'camera=(), microphone=(), geolocation=()', where);
  assert.equal(h['cross-origin-opener-policy'], 'same-origin', where);
  assert.equal(h['cross-origin-resource-policy'], 'same-origin', where);
  assert.equal(h['access-control-allow-origin'], undefined, where + ': không được mở CORS');
  assert.equal(h['strict-transport-security'], undefined, where + ': bản local chạy http — không gửi HSTS');
}


test('Static server rejects other origins, non-assets and writes even with obsolete flags', async () => {
  const app=await startServer();
  try {
    for(const route of ['/','/sw.js','/ui/app.js','/state/persist.js','/manifest.webmanifest']){
      const r=await request(app.port,'GET',route);
      assert.equal(r.status,200,route);
      assertSecurityHeaders(r.headers,route);
    }
    for(const route of ['/server.js','/test/app.test.js','/_serve.ps1','/api/health','/api/profiles','/api/draft/a','/state/a.json']){
      assert.equal((await request(app.port,'GET',route)).status,404,route);
    }
    for(const headers of [{Host:'example.invalid'},{Origin:'null'},{Origin:'https://example.invalid'}])
      assert.equal((await request(app.port,'GET','/',{headers})).status,403);
    assert.equal((await request(app.port,'POST','/')).status,405);
    assert.equal((await request(app.port,'GET','/',{headers:{'Sec-Fetch-Site':'cross-site'}})).status,200);
    assert.equal(fs.existsSync(app.profiles),false);
  } finally {await stopServer(app)}
});
test('server local: --port chỉ định rõ mà cổng bận thì THOÁT (không tự tăng sang cổng khác như mặc định)', async () => {
  const blocker = net.createServer();
  const port = await new Promise((resolve, reject) => { blocker.once('error', reject); blocker.listen(0, '127.0.0.1', () => resolve(blocker.address().port)); });
  let s = null;
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lifehorizon-server-test-'));
    const child = spawn(process.execPath, [SERVER, '--profiles', path.join(dir, 'profiles'), '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = await new Promise(resolve => { let b = ''; child.stdout.on('data', d => { b += d; }); child.stderr.on('data', d => { b += d; }); child.once('exit', code => resolve({ code, b })); });
    assert.equal(out.code, 1);
    assert.match(out.b, /Khong mo duoc cong/);
    s = { child, dir };
  } finally { stopServer(s); await new Promise(res => blocker.close(res)); }
});

test('Default server serves static assets only and leaves profile storage untouched', async () => {
  const app = await startServer([], false);
  try {
    assert.equal((await request(app.port, 'GET', '/index.html')).status, 200);
    for (const route of ['/api/health', '/api/profiles', '/api/draft/a']) {
      assert.equal((await request(app.port, 'GET', route)).status, 404);
      assert.equal((await request(app.port, 'PUT', route)).status, 404);
    }
    assert.equal(fs.existsSync(app.profiles), false);
  } finally { await stopServer(app); }
});
