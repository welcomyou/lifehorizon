'use strict';
/* DOM giả đủ để nạp TOÀN BỘ lớp giao diện của index.html (ui/*.js + new2-ui/trail.js) vào Node VM và
   chạy refresh() như trang thật. Mọi lệnh ghi innerHTML/textContent và mọi appDialog đều được ghi lại
   (sink) để test soi một chuỗi "độc" trong state / hồ sơ có lọt THẲNG vào markup hay không.
   Dùng bởi security.test.js. Không phục vụ kiểm tra hình ảnh — chỉ bắt chuỗi ra DOM. */
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const { html, files } = require('./harness');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

const TAGS = 'button|input|select|textarea|option|output|a|span|div|p|label|strong|b|img|svg|circle|path|line|rect|text|title|details|summary|table|tr|td|th|thead|tbody|ul|li|h[1-6]|article|section|nav|main|dialog|small|i';
const TAG_RE = new RegExp('<(' + TAGS + ')\\b([^>]*?)>', 'gi');
const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*"([^"]*)"|\s*=\s*'([^']*)')?/g;

function matches(el, part) {
  part = part.trim().replace(/:not\(:disabled\)/g, '').replace(/:disabled/g, '');
  if (!part) return true;
  const compounds = part.split(/\s+/).filter(Boolean);          /* chỉ xét compound cuối: ".period input" → input */
  let rest = compounds[compounds.length - 1], m;
  if ((m = rest.match(/^[a-z][a-z0-9]*/i))) {
    if (el.tagName !== m[0].toUpperCase()) return false;
    rest = rest.slice(m[0].length);
  }
  while (rest.length) {
    if ((m = rest.match(/^#([\w-]+)/))) { if (el.id !== m[1]) return false; rest = rest.slice(m[0].length); }
    else if ((m = rest.match(/^\.([\w-]+)/))) { if (!el.classList.contains(m[1])) return false; rest = rest.slice(m[0].length); }
    else if ((m = rest.match(/^\[([\w-]+)(?:="([^"]*)")?\]/))) {
      if (!Object.prototype.hasOwnProperty.call(el.dataset, m[1])) return false;
      if (m[2] !== undefined && String(el.dataset[m[1]]) !== m[2]) return false;
      rest = rest.slice(m[0].length);
    } else return false;
  }
  return true;
}

function makeEl(rec, tagName, id) {
  const classes = new Set();
  const el = {
    tagName: (tagName || 'DIV').toUpperCase(), id: id || '', dataset: {}, style: {}, attrs: {},
    value: '', defaultValue: '', checked: false, selected: false, hidden: false, disabled: false,
    className: '', title: '', tabIndex: 0, isConnected: true, offsetWidth: 1200, offsetHeight: 300,
    offsetLeft: 0, clientWidth: 1200, clientHeight: 300, scrollTop: 0, scrollLeft: 0,
    selectionStart: null, selectionEnd: null, nextElementSibling: null, parentNode: null,
    children: [], childNodes: [], __html: '',
    classList: {
      add(...a) { a.forEach(x => classes.add(x)); el.className = [...classes].join(' '); },
      remove(...a) { a.forEach(x => classes.delete(x)); el.className = [...classes].join(' '); },
      contains(c) { return classes.has(c); },
      toggle(c, f) { if (f === undefined) f = !classes.has(c); if (f) classes.add(c); else classes.delete(c); el.className = [...classes].join(' '); }
    },
    setAttribute(n, v) { el.attrs[n] = String(v); if (n === 'id') el.id = String(v); },
    getAttribute(n) { return Object.prototype.hasOwnProperty.call(el.attrs, n) ? el.attrs[n] : null; },
    removeAttribute(n) { delete el.attrs[n]; },
    hasAttribute(n) { return Object.prototype.hasOwnProperty.call(el.attrs, n); },
    get options() { return el.children.filter(x => x.tagName === 'OPTION'); },
    add(o) { el.appendChild(o); },
    appendChild(c) { el.children.push(c); el.childNodes.push(c); c.parentNode = el; return c; },
    append(...a) { a.forEach(c => el.appendChild(c)); },
    removeChild(c) { el.children = el.children.filter(x => x !== c); el.childNodes = el.childNodes.filter(x => x !== c); },
    remove() { el.isConnected = false; },
    after(n) { el.nextElementSibling = n; },
    contains() { return false; },
    get firstElementChild() { return el.children[0] || (el._first || (el._first = makeEl(rec))); },
    get lastElementChild() { return el.children[el.children.length - 1] || el.firstElementChild; },
    matches(sel) { return sel.split(',').some(p => matches(el, p)); },
    querySelectorAll(sel) { return el._kids.filter(k => sel.split(',').some(p => matches(k, p))); },
    querySelector(sel) {
      const hit = el.querySelectorAll(sel)[0];
      if (hit) return hit;
      el._q = el._q || {};
      return el._q[sel] || (el._q[sel] = makeEl(rec));
    },
    closest(sel) { el._q = el._q || {}; return el._q['closest ' + sel] || (el._q['closest ' + sel] = makeEl(rec)); },
    addEventListener(t, f) { (el._l = el._l || {})[t] = f; },
    removeEventListener(t) { if (el._l) delete el._l[t]; },
    fire(t, ev) { return el._l && el._l[t] ? el._l[t](ev || {}) : undefined; },
    getBoundingClientRect() { return { left: 0, top: 0, right: 1080, bottom: 324, width: 1080, height: 324, x: 0, y: 0 }; },
    scrollIntoView() {}, focus() { rec.doc.activeElement = el; }, blur() { if (rec.doc.activeElement === el) rec.doc.activeElement = null; },
    select() {}, setSelectionRange() {}, animate() {}, showModal() {}, close() {}
  };
  el._kids = [];
  Object.defineProperty(el, 'innerHTML', {
    get() { return el.__html; },
    set(v) {
      el.__html = String(v);
      if (!el.__reg) { el.__reg = true; rec.htmlEls.push(el); }   // phần tử từng được ghi innerHTML — prInvalidateRenderCaches quét đúng như DOM thật
      rec.sinks.push({ id: el.id, tag: el.tagName, html: el.__html });
      /* Chỉ dựng phần tử con PHẦN NGOÀI <svg>…</svg>: code chỉ querySelector('svg') rồi lấy stub theo selector,
         còn mỗi biểu đồ có hàng nghìn thẻ line/circle/text — dựng hết thì mỗi phép thử mất cả giây. */
      const markup = el.__html.replace(/(<svg\b[^>]*>)[\s\S]*?<\/svg>/gi, '$1</svg>');
      const kids = []; let m;
      TAG_RE.lastIndex = 0;
      while ((m = TAG_RE.exec(markup))) {
        const k = makeEl(rec, m[1].toUpperCase());
        const attrs = m[2]; let a; ATTR_RE.lastIndex = 0;
        while ((a = ATTR_RE.exec(attrs))) {
          const n = a[1].toLowerCase(), v = a[2] !== undefined ? a[2] : (a[3] !== undefined ? a[3] : '');
          if (n.startsWith('data-')) k.dataset[n.slice(5)] = v;
          else if (n === 'class') k.classList.add(...v.split(/\s+/).filter(Boolean));
          else if (n === 'value') k.value = k.defaultValue = v;
          else if (n === 'disabled') k.disabled = true;
          else if (n === 'id') k.id = v;
          else if (n === 'selected') k.selected = true;
          else if (n === 'checked') k.checked = true;
          else k.setAttribute(n, v);
        }
        kids.push(k);
      }
      el._kids = kids; el.children = kids.slice(); el.childNodes = kids.slice();
    }
  });
  let text = '';
  Object.defineProperty(el, 'textContent', { get() { return text; }, set(v) { text = String(v); el._kids = []; el.children = []; el.childNodes = []; } });
  return el;
}

function boot() {
  const rec = { sinks: [], htmlEls: [], errors: [] };
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  const byId = {};
  const navButtons = [...html.matchAll(/<button\b([^>]*)data-tab="([^"]+)"([^>]*)>/g)].map(m => {
    const b = makeEl(rec, 'BUTTON'); b.dataset.tab = m[2];
    b.childNodes = [{ nodeType: 3, textContent: 'x' }];
    return b;
  });
  const sections = navButtons.map(b => { const s = makeEl(rec, 'SECTION', b.dataset.tab); s.classList.add('tab'); return s; });
  const doc = {
    activeElement: null, scripts: [], fonts: { ready: Promise.resolve() }, hasFocus: () => true,
    body: makeEl(rec, 'BODY', 'body'), title: '',
    createElement: t => makeEl(rec, t), createTextNode: t => ({ nodeType: 3, textContent: String(t) }),
    getElementById(id) {
      if (!Object.prototype.hasOwnProperty.call(byId, id)) {
        if (id.startsWith('t') && /^t\d$/.test(id) && sections.some(s => s.id === id)) byId[id] = sections.find(s => s.id === id);
        else byId[id] = makeEl(rec, /Select|Person|Grow|Rule|Gender/.test(id) ? 'SELECT' : 'DIV', id);
      }
      return byId[id];
    },
    querySelectorAll(sel) {
      if (/^nav\s/.test(sel) && /button/.test(sel)) return navButtons.slice();
      if (/^\.tab$/.test(sel)) return sections.slice();
      if (sel === 'main *') return rec.htmlEls.slice();   // prInvalidateRenderCaches gỡ cache "__html" như DOM thật
      return [];
    },
    querySelector(sel) {
      if (/^nav button\[data-tab="([^"]+)"\]$/.test(sel)) return navButtons.find(b => b.dataset.tab === RegExp.$1) || null;
      if (sel === 'nav button.active') return navButtons.find(b => b.classList.contains('active')) || null;
      if (sel === '.tab.active') return sections.find(s => s.classList.contains('active')) || null;
      if (sel === 'nav button' || sel === 'nav [data-tab]') return navButtons[0];
      return makeEl(rec);
    },
    addEventListener(t, f) { (doc._l = doc._l || {})[t] = f; },
    removeEventListener(t) { if (doc._l) delete doc._l[t]; },
    fire(t, ev) { return doc._l && doc._l[t] ? doc._l[t](ev || {}) : undefined; },
    scrollTo() {}
  };
  rec.doc = doc;
  doc.win = { addEventListener(t, f) { (doc._wl = doc._wl || {})[t] = f; }, removeEventListener() {}, scrollTo() {} };
  navButtons[0].classList.add('active'); sections[0].classList.add('active');
  const store = new Map();
  const localStorage = {
    get length() { return store.size; }, key: i => [...store.keys()][i] || null,
    getItem: k => store.has(k) ? store.get(k) : null, setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); }
  };
  class Observe { observe() {} disconnect() {} unobserve() {} }
  class FakeURL extends URL { static createObjectURL() { return 'blob:test'; } static revokeObjectURL() {} }
  const c = vm.createContext({
    console, document: doc, localStorage,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    performance: { now: () => Date.now() },
    fetch: () => Promise.reject(new Error('offline (test)')),
    location: { protocol: 'https:', hostname: 'lifehorizon.pages.dev', href: 'https://lifehorizon.pages.dev/' },
    navigator: { hardwareConcurrency: 4, serviceWorker: {} },
    MutationObserver: Observe, ResizeObserver: Observe, matchMedia: () => ({ matches: false, addEventListener() {} }),
    URLSearchParams, URL: FakeURL, Blob: class { constructor() {} }, FileReader: class { readAsText() {} },
    Option: function Option(text, value) { this.text = text; this.value = value; this.textContent = text; },
    innerWidth: 1280, innerHeight: 800, addEventListener() {}, removeEventListener() {}   // sw-register.js
  });
  c.window = doc.win; c.self = doc.win;
  for (const f of files) vm.runInContext(read(f), c, { filename: f });
  for (const f of ['ui/setup.js', 'ui/debt.js', 'ui/bhxh.js', 'ui/investment.js', 'ui/strategy.js', 'ui/results.js', 'ui/compare.js',
    'ui/profiles.js', 'new2-ui/trail.js', 'ui/app.js']) vm.runInContext(read(f), c, { filename: f });
  for (const f of ['sw-register.js']) if (fs.existsSync(path.join(root, f))) vm.runInContext(read(f), c, { filename: f });
  doc.fire('DOMContentLoaded');
  rec.c = c; rec.doc = doc; rec.navButtons = navButtons; rec.sections = sections;
  return rec;
}

const tick = () => new Promise(r => setImmediate(r));

/* Vẽ lại MỌI tab + mọi tooltip + mọi hộp thoại "xóa?" để hớt toàn bộ HTML ứng dụng có thể sinh ra từ
   state hiện tại. keep=true: KHÔNG xóa các sink đã ghi trước đó (HTML sinh ra trong lần refresh() lúc áp
   hồ sơ) — caller tự xóa trước khi áp. Lỗi ném ra ở mỗi bước được gom vào rec.errors. */
function renderAll(rec, keep) {
  if (!keep) rec.sinks.length = 0;
  rec.errors = [];
  const c = rec.c, $ = id => rec.doc.getElementById(id);
  /* Mỗi bước một lớp bảo vệ: state gây crash chỉ được ghi lại (rec.errors) chứ không làm hỏng cả test. */
  const step = (what, fn) => { try { fn(); } catch (e) { rec.errors.push(what + ': ' + (e && e.message)); } };
  /* Mọi danh sách/thẻ nhập đều vẽ lại trong MỌI lần refresh (không phụ thuộc tab đang mở) → refresh đầy đủ
     ở t1 là đủ; t3 vẽ thêm người thứ hai, t7/t8 có phần riêng. Các tab còn lại chỉ khác BANNER LỖI theo tab
     → vẽ riêng banner đó (rẻ) thay vì refresh cả ứng dụng. Làm vậy phép thử nhanh gấp đôi mà vẫn hớt đủ sink. */
  step('refresh t1', () => { c.navSetTab('t1'); c.refresh(); });
  step('người thứ hai (t3)', () => { c.navSetTab('t3'); if (c.state.extraPeople.length) { c.switchPerson(1); c.switchPerson(0); } else c.refresh(); });
  step('refresh t7', () => { c.navSetTab('t7'); c.refresh(); });
  step('kế hoạch năm', () => {
    /* Mở vài dòng kế hoạch năm đầu + dòng cuối (cùng một hàm vẽ cho mọi năm — không cần đủ 40 năm) */
    if (c.yearActionSim && c.yearActionSim.years.length) {
      const ys = c.yearActionSim.years.slice(0, 3).concat(c.yearActionSim.years.slice(-1));
      for (const y of ys) c.setYearActionOpen(String(y.year));
    }
  });
  step('refresh t8', () => { c.navSetTab('t8'); c.refresh(); });
  step('banner lỗi các tab', () => { const vs = c.validateState(); for (const tab of ['t2', 't4', 't5', 't6']) { c.navSetTab(tab); c.renderTabBanner(vs); } });
  /* Tooltip: Tab 7 (lớp bắt hover) và Tab 6 (biểu đồ chuỗi/lãi vay) */
  step('tooltip', () => {
    for (const [box, ov] of [['chartBox', '#navOV'], ['allocChartBox', '#acOV']]) {
      const el = $(box).querySelector('svg').querySelector(ov);
      for (const x of [0, 300, 600, 1079]) el.fire('pointermove', { clientX: x, clientY: 100, pointerType: 'mouse' });
    }
    for (const id of ['scGold', 'scCP', 'scLand', 'scDebtRate'])
      for (const x of [0, 500, 1079]) $(id).querySelector('svg').fire('pointermove', { clientX: x, clientY: 50, pointerType: 'mouse' });
  });
  /* Hộp thoại "Xóa …?" của mọi nút ✕ trong mọi danh sách */
  step('hộp thoại xóa', () => {
    for (const list of ['plotList', 'msList', 'fmsList', 'evChiList', 'evThuList', 'debtList', 'periodList', 'investmentList', 'allocationList', 'personMeta', 'profileList'])
      for (const b of $(list).querySelectorAll('.del')) b.fire('click', {});
  });
  step('rút BHXH một lần', () => $('psLumpSum').fire('click', {}));
  return rec.sinks.map(s => s.html);
}

module.exports = { boot, renderAll, tick, read };
