'use strict';
/* Đợt 111 — rà soát bảo mật OWASP (docs/security-review-2026-12-21.md). Khóa hành vi sau khi sửa:
   (1) chuỗi "độc" trong BẤT KỲ trường nào của một file hồ sơ JSON không được lọt THẲNG vào innerHTML /
       appDialog — kể cả hộp thoại "Xóa …?", tooltip, kế hoạch năm, kết quả rủi ro lưu kèm hồ sơ;
   (2) hồ sơ sai cấu trúc bị TỪ CHỐI ở cửa vào (parseProfileText / profileStructuralErrors) — không nạp
       nửa chừng nữa;
   (3) nạp thất bại giữa chừng → hoàn tác: "hồ sơ đang mở" và thay đổi chưa lưu giữ nguyên (trước đây một
       lần Lưu ghi đè dữ liệu hồ sơ này lên file hồ sơ kia);
   (4) viewState lạ không làm selector ném lỗi;
   (5) giả định của CSP còn đúng: index.html không có script/handler inline.
   Phần server local (Host/Origin, header, lỗi 500…) ở server.test.js. */
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const { context } = require('./harness');
const { boot, renderAll, tick } = require('./_uidom');

const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const P = '"><img src=x onerror=alert(1)>-01" onfocus="alert(1)';   // vỡ thuộc tính + chèn tag + payload ở phần NĂM của chuỗi tháng + tự sự kiện
/* "Lọt thẳng" = tag <img xuất hiện NGUYÊN TỐ (chưa escape) hoặc thuộc tính sự kiện không được escape.
   Bản đã escape đúng (&quot;&gt;&lt;img … onerror=alert(1)) vẫn chứa chữ onerror= nhưng VÔ HẠI — không tính. */
const BAD = /<img|"\s+onfocus="/i;

/* ---------- Hàm thuần ---------- */
test('ymToVN chỉ trả chuỗi số đã chuẩn hóa; chuỗi lạ → rỗng (trước đây trả nguyên tố → ghép tag vào ô nhập)', () => {
  const c = context();
  assert.equal(c.ymToVN('2027-01'), '01/2027');
  assert.equal(c.ymToVN('2027-7'), '07/2027');
  assert.equal(c.ymToVN('3/2027'), '03/2027');
  assert.equal(c.ymToVN(''), '');
  assert.equal(c.ymToVN(null), '');
  for (const bad of [P, '<img src=x onerror=alert(1)>', '2027-01"><img src=x onerror=alert(1)>', '2027-01-02', 'a-b-c', {}, 202701, ' 2027-01'])
    assert.equal(c.ymToVN(bad), '', 'phải trả rỗng với ' + JSON.stringify(bad));
});
test('numText: số hiển thị như String(), kiểu khác → rỗng', () => {
  const c = context();
  assert.equal(c.numText(0), '0');
  assert.equal(c.numText(-3.5), '-3.5');
  assert.equal(c.numText(NaN), 'NaN');
  for (const bad of [P, '12', null, undefined, {}, [], true]) assert.equal(c.numText(bad), '', 'rỗng với ' + JSON.stringify(bad));
});
test('stateStructureErrors: state hợp lệ qua; danh sách/đối tượng sai kiểu bị bắt nêu tên trường', () => {
  const c = context();
  assert.deepEqual(Array.from(c.stateStructureErrors(c.state)), []);
  assert.deepEqual(Array.from(c.stateStructureErrors({})), [], 'state tối thiểu (bản lưu cũ thiếu trường) vẫn nhận');
  assert.deepEqual(Array.from(c.stateStructureErrors(null)), [], 'thiếu state do profileStructuralErrors báo riêng');
  const one = mutate => { const s = JSON.parse(JSON.stringify(c.state)); mutate(s); return Array.from(c.stateStructureErrors(s)); };
  for (const key of ['periods', 'milestones', 'fixedMilestones', 'events', 'incomePeriods', 'landPlots', 'debts', 'extraPeople', 'debtFloatingRates'])
    for (const bad of [null, 'x', 5, {}, [null], [1]]) {
      const errs = one(s => { s[key] = bad; });
      assert.equal(errs.length, 1, key + ' = ' + JSON.stringify(bad) + ' phải bị bắt đúng một lỗi: ' + errs.join(' | '));
      assert.match(errs[0], new RegExp('"' + key + '"|dòng 1'), 'lỗi phải nêu tên trường/dòng');
    }
  assert.match(one(s => { s.periods[0].type = 'xn'; })[0], /loại giai đoạn không hợp lệ/);
  assert.match(one(s => { s.periods[0].from = 202701; })[0], /"Từ tháng" phải là chuỗi/);
  assert.deepEqual(one(s => { s.periods[0].from = null; }), [], 'from rỗng do validateState báo ở tab — không phải lỗi cấu trúc');
  assert.match(one(s => { s.extraPeople.push({ name: 'Vợ', periods: [{ from: '2020-01', to: '', type: 'x' }] }); })[0], /người thêm thứ 1 .*loại giai đoạn/);
  assert.match(one(s => { s.extraPeople.push({ name: 'Vợ', pension: 5 }); })[0], /Lương hưu của thành viên thứ 1/);
  assert.match(one(s => { s.lifePlan = {}; })[0], /"rows" là mảng/);
  assert.match(one(s => { s.lifePlan = 'abc'; })[0], /phải là đối tượng/);
  assert.match(one(s => { s.lifePlan.rows.push(null); })[0], /Mốc kế hoạch dòng \d+ không phải đối tượng/);
  assert.deepEqual(one(s => { s.lifePlan = null; }), [], 'lifePlan null (bản cũ) vẫn nhận');
});
test('parseProfileText / profileStructuralErrors: hồ sơ sai cấu trúc bị từ chối, bản lưu trần cũ cũng vậy', () => {
  const c = context();
  const p = c.buildProfile(null, 'Hồ sơ thử', '', c.state, { tab: 't7', cfYear: '2031' }, null, 1);
  const ok = c.parseProfileText(JSON.stringify(p));
  assert.ok(ok.ok, 'hồ sơ hợp lệ phải qua: ' + (ok.errors || []).join(' | '));
  p.state.milestones = null;
  const bad = c.parseProfileText(JSON.stringify(p));
  assert.equal(bad.ok, false);
  assert.match(bad.errors[0], /"milestones"/);
  const legacy = JSON.parse(JSON.stringify(c.state));
  legacy.periods = 'không phải mảng';
  assert.equal(c.parseProfileText(JSON.stringify(legacy)).ok, false, 'bản lưu trần cũ sai cấu trúc cũng từ chối');
  assert.equal(c.profileStructuralErrors({}).length, 4, 'đối tượng rỗng vẫn báo đúng 4 lỗi như trước');
});

/* ---------- Qua DOM giả: nạp toàn bộ lớp giao diện ---------- */
function baseSaved(c) {
  const s = JSON.parse(JSON.stringify(c.state));
  s.simYears = 12;   // kỳ ngắn cho test chạy nhanh; các chốn ghép HTML không phụ thuộc độ dài kỳ
  s.extraPeople = [{ id: 'p1', name: 'Vợ', birthYear: 1985, gender: 'female',
    periods: [{ from: '2010-01', to: '2024-12', type: 'dn', bh: 8000000, growth: 5 }],
    pension: { amount: 6000000, startYear: 2034, startMonth: 10, growth: 8, amountSource: 'manual', amountBasis: 'baseMonth' } }];
  s.landPlots[0].expenses = [{ y: 2030, label: 'Sửa hàng rào', amount: 50000000 }];
  s.fixedMilestones = [{ y: 2, label: 'Trả góp', monthly: 5000000 }];
  s.lifePlan.rows[0].incomeLabel = 'Lương';
  s.lifePlan.rows[0].allocationLabel = 'Phân bổ 1';
  return s;
}
function get(obj, pathArr) { let o = obj; for (const k of pathArr) o = o[k]; return o; }
function set(obj, pathArr, v) {
  let o = obj;
  for (let i = 0; i < pathArr.length - 1; i++) { const k = pathArr[i]; if (o[k] == null || typeof o[k] !== 'object') o[k] = typeof pathArr[i + 1] === 'number' ? [] : {}; o = o[k]; }
  o[pathArr[pathArr.length - 1]] = v;
}
/* Mọi trường lá của state (mảng chỉ lấy phần tử đầu; chuỗi lợi suất chỉ lấy một điểm) — trường mới sau này tự được phủ. */
function leafPaths(obj, pathArr, out) {
  if (obj === null || typeof obj !== 'object') { out.push(pathArr.slice()); return; }
  if (Array.isArray(obj)) { if (obj.length) leafPaths(obj[0], pathArr.concat(0), out); else out.push(pathArr.concat(0)); return; }
  if (pathArr[pathArr.length - 1] === 'series') { out.push(pathArr.concat('gold', 0)); return; }
  for (const k of Object.keys(obj)) leafPaths(obj[k], pathArr.concat(k), out);
}
function profileOf(c, saved, extra) {
  return Object.assign({ format: c.PROFILE_FORMAT, profileVersion: c.PROFILE_VERSION, id: 'p-thu-nghiem-doc-20261221-0000-beef', name: 'Hồ sơ thử <b>', description: '',
    createdAt: '2026-12-21T00:00:00.000Z', updatedAt: '2026-12-21T00:00:00.000Z', revision: 1, appVersion: '1.1',
    modelVersion: c.MODEL_VERSION, state: saved, viewState: null, lastRiskRun: null }, extra || {});
}
/* Nạp một state "độc" qua ĐÚNG đường của app: kiểm cấu trúc → prTryApply → vẽ lại mọi tab/tooltip/hộp thoại.
   Trả về {refused, errors, leaks, crashed}. */
function attack(c, rec, mutate, extra) {
  const saved = baseSaved(c);
  mutate(saved);
  const parsed = c.parseProfileText(JSON.stringify(profileOf(c, saved, extra)));
  rec.sinks.length = 0; rec.errors = [];
  if (!parsed.ok) return { refused: true, errors: parsed.errors, leaks: [], crashed: [] };
  c.prRiskRun = parsed.profile.lastRiskRun || null;            // như prOpenByFile: kết quả rủi ro lưu kèm hồ sơ
  const applied = c.prTryApply(parsed.profile, 'Không mở được hồ sơ');
  const applyErrors = rec.errors.slice();
  c.prRenderRiskOut();
  renderAll(rec, true);
  return { refused: false, applied, errors: applyErrors, crashed: rec.errors.slice(), leaks: rec.sinks.filter(s => BAD.test(s.html)).map(s => (s.id || s.tag) + ' :: ' + s.html.slice(Math.max(0, s.html.search(BAD) - 80), s.html.search(BAD) + 60)) };
}
async function ready() { const rec = boot(); for (let i = 0; i < 4; i++) await tick(); return rec; }

test('Chuỗi độc trong MỌI trường của hồ sơ không lọt thẳng vào HTML; không vẽ nào văng lỗi', async () => {
  const rec = await ready(); const c = rec.c;
  const leaves = []; leafPaths(baseSaved(c), [], leaves);
  assert.ok(leaves.length > 120, 'phải phủ được toàn bộ trường của state (có ' + leaves.length + ')');
  const leaks = [], crashed = [], refused = [];
  for (const p of leaves) {
    const before = get(baseSaved(c), p);
    const r = attack(c, rec, s => set(s, p, P));
    const name = p.join('.');
    if (r.refused) refused.push(name + ' → ' + r.errors.join(' | '));
    else if (r.leaks.length) leaks.push(name + ' :: ' + r.leaks[0]);
    else if (r.crashed.length || !r.applied) crashed.push(name + ' :: ' + (r.crashed.join(' | ') || 'không nạp được'));
    if (typeof before !== 'object') {   // trường vô hướng: thay bằng null / đối tượng / mảng cũng phải an toàn
      for (const bad of [null, {}, []]) {
        const r2 = attack(c, rec, s => set(s, p, bad));
        if (r2.refused) continue;
        if (r2.leaks.length) leaks.push(name + ' = ' + JSON.stringify(bad) + ' :: ' + r2.leaks[0]);
        else if (r2.crashed.length) crashed.push(name + ' = ' + JSON.stringify(bad) + ' :: ' + r2.crashed.join(' | '));
      }
    }
  }
  assert.deepEqual(leaks, [], 'chuỗi độc lọt thẳng vào innerHTML/appDialog');
  assert.deepEqual(crashed, [], 'state kiểu lạ làm giao diện văng lỗi ngoài lớp hoàn tác');
  // Trường "đáng lẽ là số/ngày" nhận chuỗi lạ vẫn là hồ sơ hợp lệ về cấu trúc → phải NẠP ĐƯỢC và hiển thị an toàn
  for (const name of ['milestones.0.y', 'fixedMilestones.0.y', 'events.0.y', 'periods.0.from', 'periods.0.to', 'extraPeople.0.periods.0.from'])
    assert.ok(!refused.some(r => r.startsWith(name + ' ')), 'không được từ chối (chỉ cần làm sạch khi hiển thị): ' + name + ' — ' + refused.filter(r => r.startsWith(name + ' ')).join(' | '));
});

test('Kết quả Kiểm tra rủi ro lưu kèm hồ sơ (lastRiskRun) ghép vào HTML phải qua numText/fmtMoney', async () => {
  const rec = await ready(); const c = rec.c;
  const capital = { initial: 100, limit: P, levels: [{ rate: P, goals: [null, { percent: P, extra: 1, total: 2, assets: { mmf: P, tk: 1, tp: 1, cp: 1, goldChi: 1 } }, 5] }] };
  // rising/steady phải là SỐ NGUYÊN thì riskSummaryHtml mới đi tiếp tới phần vốn (capital) — chỗ nguy hiểm
  const detail = { rising: 1, steady: 2, declining: P, affected: P, soldToCover: 0, declineAge: P, beforeGapAge: 70, emptyAge: 75, capital };
  const report = { at: P, modelVersion: c.MODEL_VERSION, strategyVersion: c.STRATEGY_ENGINE_VERSION, sig: 'chưa-khớp', n: 10, p10: 0, p50: 0, p90: 0, runOutRate: 0, medianRunOutAge: null, avgShortfall: 0, seed: 1, detail };
  const html = c.riskSummaryHtml(report);
  assert.doesNotMatch(html, BAD, 'riskSummaryHtml không được ghép thẳng chuỗi từ report');
  assert.match(html, /Vốn cần thêm theo tỷ lệ kịch bản đạt mục tiêu/, 'phải thử tới đúng phần vốn có chứa chuỗi độc');
  assert.match(html, /Giới hạn dữ liệu cho phép thử thêm tối đa % vốn/);
  // sig đúng → prRiskRunUsable chấp nhận → trình duyệt vẽ y hệt trình thật khi mở hồ sơ
  const first = attack(c, rec, () => {});
  assert.ok(!first.refused && first.applied);
  report.sig = c.prSigHash(c.stateSignature);
  const r = attack(c, rec, () => {}, { lastRiskRun: report });
  assert.ok(!r.refused && r.applied && !r.crashed.length, 'hồ sơ kèm kết quả rủi ro phải nạp được: ' + r.crashed.join(' | '));
  assert.deepEqual(r.leaks, [], 'lastRiskRun độc lọt vào HTML: ' + r.leaks.join(' || '));
  assert.ok(rec.sinks.some(s => s.id === 'riskOut' && /Vốn cần thêm theo tỷ lệ kịch bản/.test(s.html)), 'kết quả rủi ro có sig khớp phải được hiển thị tới phần vốn (nếu không thì test chưa thử tới chỗ nguy hiểm)');
  assert.equal(c.prRiskRunUsable(), c.prRiskRun, 'sig khớp → kết quả được coi là còn hiệu lực');
});

test('Hồ sơ sai cấu trúc bị từ chối ở cửa vào — "hồ sơ đang mở" và dữ liệu trên màn hình không đổi', async () => {
  const rec = await ready(); const c = rec.c;
  const dialogs = [];
  c.appDialog = opt => { dialogs.push(opt); return Promise.resolve(opt.cancelText === 'Không chuyển' ? 'mid' : true); };
  c.prService = { dir: 'Trình duyệt này', browser: true };
  const key = f => 'lifehorizon.profiles.v1.file/' + f;
  const A = profileOf(c, baseSaved(c), { id: 'ho-so-a', name: 'Hồ sơ A' });
  A.state.mainName = 'Người A';
  c.localStorage.setItem(key('ho-so-a.json'), JSON.stringify(A));
  c.prOpenByFile('ho-so-a.json');
  for (let i = 0; i < 4; i++) await tick();
  assert.equal(c.prOpen && c.prOpen.id, 'ho-so-a', 'hồ sơ A phải mở được');
  assert.equal(c.state.mainName, 'Người A');
  // người dùng sửa dữ liệu thật (qua ô nhập như trình thật) → có thay đổi chưa lưu
  rec.doc.getElementById('aMMF').value = '777.000.000';
  c.refresh();
  assert.equal(c.state.assets.mmf, 777000000);
  assert.equal(c.prDirty(), true, 'phải đang có thay đổi chưa lưu');
  // hồ sơ B sai cấu trúc trên đĩa
  const B = profileOf(c, baseSaved(c), { id: 'ho-so-b', name: 'Hồ sơ B' }); B.state.milestones = null;
  c.localStorage.setItem(key('ho-so-b.json'), JSON.stringify(B));
  c.prOpenByFile('ho-so-b.json');
  for (let i = 0; i < 4; i++) await tick();
  const refusedDialog = dialogs.find(d => d.title === 'File hồ sơ có lỗi');
  assert.ok(refusedDialog, 'phải báo "File hồ sơ có lỗi"');
  assert.match(refusedDialog.html, /&quot;milestones&quot;|milestones/);
  assert.equal(c.prOpen.id, 'ho-so-a', 'vẫn đang mở hồ sơ A');
  assert.equal(c.state.mainName, 'Người A');
  assert.equal(c.state.assets.mmf, 777000000, 'thay đổi chưa lưu của A còn nguyên');
  assert.equal(c.prDirty(), true);
  assert.equal(JSON.parse(c.localStorage.getItem('lifesim_vn_state_v1')).openId, 'ho-so-a', 'bản lưu trình duyệt vẫn gắn state với hồ sơ A');
});

test('Nạp hồ sơ thất bại GIỮA CHỪNG → hoàn tác: vẫn là hồ sơ cũ, thay đổi chưa lưu còn, không thể Lưu nhầm', async () => {
  const rec = await ready(); const c = rec.c;
  const dialogs = [];
  c.appDialog = opt => { dialogs.push(opt); return Promise.resolve(opt.cancelText === 'Không chuyển' ? 'mid' : true); };
  c.prService = { dir: 'Trình duyệt này', browser: true };
  const key = f => 'lifehorizon.profiles.v1.file/' + f;
  const A = profileOf(c, baseSaved(c), { id: 'ho-so-a', name: 'Hồ sơ A' }); A.state.mainName = 'Người A';
  c.localStorage.setItem(key('ho-so-a.json'), JSON.stringify(A));
  c.prOpenByFile('ho-so-a.json');
  for (let i = 0; i < 4; i++) await tick();
  rec.doc.getElementById('aMMF').value = '777.000.000';
  c.refresh();
  assert.equal(c.prDirty(), true);
  const B = profileOf(c, baseSaved(c), { id: 'ho-so-b', name: 'Hồ sơ B' }); B.state.mainName = 'Người B';
  c.localStorage.setItem(key('ho-so-b.json'), JSON.stringify(B));
  // Ép lỗi nửa chừng đúng lúc vẽ hồ sơ B (mô phỏng nội dung mà migrate/render không xử lý được)
  const realRefresh = c.refresh; let boom = true;
  c.refresh = function () { if (boom) { boom = false; throw new Error('lỗi giả " + P + " khi vẽ'); } return realRefresh.call(c); };
  c.prOpenByFile('ho-so-b.json');
  for (let i = 0; i < 4; i++) await tick();
  c.refresh = realRefresh;
  const fail = dialogs.find(d => d.title === 'Không mở được hồ sơ');
  assert.ok(fail, 'phải báo không mở được');
  assert.doesNotMatch(fail.html, BAD, 'thông điệp lỗi được esc');
  assert.equal(c.prOpen.id, 'ho-so-a', 'con trỏ "đang mở" phải về hồ sơ A');
  assert.equal(c.state.mainName, 'Người A', 'dữ liệu trên màn hình là của A');
  assert.equal(c.state.assets.mmf, 777000000, 'thay đổi chưa lưu của A còn nguyên');
  assert.equal(c.prDirty(), true, 'vẫn báo có thay đổi chưa lưu của A');
  assert.equal(JSON.parse(c.localStorage.getItem('lifesim_vn_state_v1')).openId, 'ho-so-a', 'bản lưu trình duyệt gắn state với A');
  assert.equal(JSON.parse(c.localStorage.getItem('lifesim_vn_open_profile_v1')).id, 'ho-so-a');
});

test('viewState lạ (tab/năm) từ file hồ sơ không làm selector ném lỗi; dạng đúng vẫn được nhận', async () => {
  const rec = await ready(); const c = rec.c;
  c.navSetTab('t5');
  for (const bad of [P, { a: 1 }, 5, '', 't999', 't1"><img src=x onerror=alert(1)>']) {
    const saved = baseSaved(c);
    rec.sinks.length = 0; rec.errors = [];
    assert.ok(c.prTryApply({ state: saved, viewState: { tab: bad, cfYear: bad } }, 'Không nạp được'), 'không được ném lỗi với viewState ' + JSON.stringify(bad));
    assert.equal(c.prPendingCfYear, null);
    assert.ok(rec.sections.some(s => s.classList.contains('active')), 'luôn có một tab đang mở');
    assert.deepEqual(rec.sinks.filter(s => BAD.test(s.html)), []);
  }
  const saved = baseSaved(c);
  assert.ok(c.prTryApply({ state: saved, viewState: { tab: 't7', cfYear: '2031' } }, 'Không nạp được'));
  assert.equal(c.openYearActionYear, '2031', 'năm 2031 trong viewState mở đúng dòng kế hoạch năm đó (prPendingCfYear đã được tiêu dùng trong refresh)');
  assert.ok(rec.sections.find(s => s.id === 't7').classList.contains('active'), 'tab hợp lệ trong viewState vẫn mở đúng');
});

/* ---------- Giả định của CSP ---------- */
test('CSP: index.html không còn script inline / handler inline; sw-register.js nạp trước app.js; build ghi _headers và copy sw-register.js', () => {
  const html = read('index.html');
  const blocks = [...html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  assert.equal(blocks.length,24);
  assert.match(html,/connect-src 'none'/);
  assert.match(html,/state\/vault\.js/);
  for (const [, attrs, body] of blocks) assert.match(attrs, /\bsrc="/, 'mọi thẻ script phải có src (script inline bị CSP chặn): ' + body.slice(0, 40));
  const HANDLER = /\son(click|load|error|input|change|submit|key(down|up|press)|mouse(over|out|down|up)|focus|blur|pointer\w+|touch\w+|drag\w*|drop|scroll|wheel|toggle)=/i;
  assert.doesNotMatch(html, HANDLER, 'không được có handler inline (onclick=… bị CSP chặn)');
  assert.doesNotMatch(html, /javascript:/i);
  const srcs = blocks.map(m => m[1].match(/src="([^"?]+)/)[1]);
  assert.equal(srcs.at(-1), 'ui/app.js');
  assert.ok(srcs.indexOf('sw-register.js') >= 0 && srcs.indexOf('sw-register.js') < srcs.indexOf('ui/app.js'));
  assert.match(read('sw-register.js'), /serviceWorker\.register\('sw\.js'\)/);
  const sec = require('../security-headers.js');
  const csp = sec.CONTENT_SECURITY_POLICY;
  const directive = name => (csp.split('; ').find(d => d.startsWith(name + ' ')) || '');
  assert.equal(directive('script-src'), "script-src 'self'", "script-src không được có 'unsafe-inline' hay nguồn ngoài");
  assert.equal(directive('object-src'), "object-src 'none'");
  assert.equal(directive('frame-ancestors'), "frame-ancestors 'none'");
  assert.equal(directive('default-src'), "default-src 'self'");
  assert.doesNotMatch(csp, /\*/);
  const h = sec.securityHeaders();
  for (const k of ['Content-Security-Policy', 'X-Content-Type-Options', 'X-Frame-Options', 'Referrer-Policy', 'Permissions-Policy', 'Cross-Origin-Opener-Policy', 'Cross-Origin-Resource-Policy']) assert.ok(h[k], k);
  const pages = sec.pagesHeaders();
  assert.match(pages, /^\/\*\n {2}Content-Security-Policy: /);
  assert.match(pages, /\n {2}Strict-Transport-Security: max-age=\d+/);
  assert.equal((pages.match(/\n {2}[A-Z][A-Za-z-]+: /g) || []).length, 8, '_headers có 8 dòng header');
  const build = read('../scripts/build-pages.mjs');
  assert.match(build, /security-headers\.js/);
  assert.match(build, /'_headers'/);
  assert.match(build, /copy\('sw-register\.js'\)/);
});
