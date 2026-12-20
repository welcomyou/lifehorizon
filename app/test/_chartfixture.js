'use strict';
/* Dựng HTML của các biểu đồ Tab 6 + Tab 7 trên một bộ dữ liệu MẪU, trong Node, với DOM giả.
   Dùng bởi newui.test.js:
   (1) trang KHÔNG có uiChartWidth (index.html — giao diện cũ) → HTML phải khớp TUYỆT ĐỐI baseline ghi
       từ mã TRƯỚC KHI thêm chartW (audit/2026-12-20-ui-new/chart-baseline.json): chứng minh việc cho
       biểu đồ vẽ theo bề ngang khung không đổi gì ở bản cũ;
   (2) trang CÓ uiChartWidth (index.html) → biểu đồ vẽ đúng bề ngang yêu cầu, mọi tọa độ
       nằm trong khung.
   src = {common, results, investment} (mã nguồn; mặc định đọc bản hiện hành). width = bề ngang giả định
   của khung, hoặc null để giả lập trang cũ. */
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const { files } = require('./harness');
const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

function el() {
  const e = { innerHTML: '', style: {}, dataset: {}, hidden: false, value: '' };
  e.setAttribute = () => {}; e.getAttribute = () => null; e.removeAttribute = () => {};
  e.addEventListener = () => {}; e.removeEventListener = () => {};
  e.appendChild = () => {}; e.removeChild = () => {};
  e.querySelector = () => el(); e.querySelectorAll = () => []; e.closest = () => null;
  e.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1080, bottom: 324, width: 1080, height: 324 });
  e.scrollIntoView = () => {}; e.focus = () => {};
  return e;
}

/* Bộ dữ liệu mẫu — cùng dạng với golden-run.js (toàn bộ là số giả lập, không phải hồ sơ thật). */
function fixture(c) {
  c.setNow(2026 * 12 + 8);
  const s = c.state;
  s.mainName = '';
  s.lifePlan = null; s.schemaVersion = 6;
  s.investmentPlan = { version: 1, stages: [{ id: 'chart-plan', label: 'Kế hoạch mẫu', from: 2026 * 12 + 8,
    method: 'bucket', reserveMonths: 24, emergencyMonths: 3, reviewMonths: 12, minMonths: 6, refillMonths: 12,
    refillRule: 'nonNegative12m', weights: { tk: 10, tp: 30, cp: 50, gold: 10 } }] };
  s.simYears = 12; s.infl = 5; s.birthYear = 1968; s.gender = 'male';
  s.periods = [
    { from: '1990-01', to: '2010-12', type: 'dn', bh: 5000000, growth: 4 },
    { from: '2011-01', to: '2026-09', type: 'nn', bh: 9000000, growth: 3 },
    { from: '2027-01', to: '', type: 'dn', bh: 20000000, growth: 6 }
  ];
  s.pensionSimple = { amount: 10500000, startYear: 2029, startMonth: 6, growth: 8, amountSource: 'manual', amountBasis: 'baseMonth' };
  s.extraPeople = [
    { id: 'p1', name: 'Vợ', birthYear: 1975, gender: 'female',
      periods: [{ from: '1995-01', to: '2024-12', type: 'dn', bh: 8000000, growth: 5 }],
      pension: { amount: 6000000, startYear: 2034, startMonth: 10, growth: 8, amountSource: 'manual', amountBasis: 'baseMonth' } }
  ];
  s.activePerson = 0;
  s.assets = { mmf: 400000000, tk: 250000000, tp: 300000000, cp: 500000000 };
  s.goldChi = 5; s.goldPrice = 14000000; s.goldSpread = 2.5;
  s.landPlots = [
    { id: 'land-a', label: 'Đất vườn', ownYear: null, area: 100, total: 2500000000, sellable: true, saleYear: 2032, salePrice: null, rent: true, rentVnd: 2083333, rentGrowth: 2, expenses: [{ y: 2029, label: 'Làm hàng rào', amount: 80000000 }] },
    { id: 'land-b', label: 'Nhà cho thuê', ownYear: 2030, area: 0, total: 3000000000, sellable: false, saleYear: null, salePrice: null, rent: true, rentVnd: 15000000, rentFromYear: 2033, rentGrowth: 3, expenses: [] }
  ];
  s.debts = [{ id: 'd1', label: 'Vay mẫu', startMonth: null, amount: 1200000000, termMonths: 120, rateMode: 'fixed', rate: 7.5, introMonths: 0, floatingSpread: 0, plotId: null }];
  s.rates = { mmf: 4.5, tk: 6.5, tp: 6 };
  s.incomePeriods = [
    { fromY: 2026, toY: 2035, amount: 30000000, growth: 5 },
    { fromY: 2038, toY: null, amount: 25000000, growth: 0 }
  ];
  s.milestones = [
    { y: 0, label: 'Hiện tại', monthly: 18000000 },
    { y: 6, label: 'Thêm con', monthly: 22000000 },
    { y: 10, label: 'Ít người', monthly: 20000000 }
  ];
  s.events = [
    { y: 3, kind: 'thu', label: 'Thừa kế', amount: 500000000 },
    { y: 8, kind: 'chi', label: 'Sửa nhà', amount: 300000000 },
    { y: 11, kind: 'chi', label: 'Tiền con', amount: 100000000 }
  ];
  s.sellRule = 'nearPeak';
  s.series = JSON.parse(JSON.stringify(require('./golden-saved-series.json')));
  s.seriesMeta = { gold: { cagr: 0.07, sigma: 0.15 }, cp: { cagr: 0.09, sigma: 0.25 }, land: { cagr: 0.06, sigma: 0.12 } };
  s.debtFloatingRates = [{ fromY: 0, rate: 7 }, { fromY: 4, rate: 9 }];
  return c;
}

/* Trả về HTML của từng biểu đồ + số lần chartW hỏi bề ngang. months = độ dài kỳ mô phỏng (tháng);
   mặc định 144 (12 năm, khớp chuỗi đã lưu); dài hơn thì chuỗi mẫu được lặp cho đủ — dùng để thử
   nhãn năm thưa bớt ở kỳ dài. */
function renderCharts(src, width, months) {
  src = src || { common: read('ui/common.js'), results: read('ui/results.js'), investment: read('ui/investment.js') };
  months = months || 144;
  const c = vm.createContext({ console });
  for (const f of files) if (f !== 'ui/common.js') vm.runInContext(read(f), c, { filename: f });
  vm.runInContext(src.common, c, { filename: 'ui/common.js' });
  const boxes = {}, calls = [];
  c.document = {
    getElementById: id => boxes[id] || (boxes[id] = el()),
    createElement: () => el(), querySelectorAll: () => [], addEventListener: () => {}, scripts: []
  };
  if (width) c.uiChartWidth = function (box, def) { calls.push(def); return width; };
  /* Biểu đồ dùng pensionStarts (ui/bhxh.js) — nạp đúng file thật theo thứ tự của trang, sau khi có DOM giả. */
  for (const f of ['ui/debt.js', 'ui/bhxh.js']) vm.runInContext(read(f), c, { filename: f });
  vm.runInContext(src.investment, c, { filename: 'ui/investment.js' });
  vm.runInContext(src.results, c, { filename: 'ui/results.js' });
  fixture(c);
  if (months !== 144) {
    const s = c.state, saved = s.series;
    s.series = Object.keys(saved).reduce((o, k) => Object.assign(o, { [k]: Array.from({ length: months }, (_, i) => saved[k][i % saved[k].length]) }), {});
    s.simYears = months / 12;
  }
  // Freeze the original fee assumptions for the historical SVG fingerprint only.
  c.openFund = (initial, annual, key) => {
    if(key==='tp')return new c.FundBook(initial,annual,2,12);
    // Equity was a single floating-point balance in the original chart fixture.
    const b=new c.FundBook(initial,0,0,12);
    b.deposit=function(x){this.lots=[{principal:this.value()+x,age:12}];};
    return b;
  };
  const sim = c.runSim(true);
  c.drawMainChart(sim);
  c.drawAllocChart(sim);
  [['gold', 'scGold'], ['cp', 'scCP'], ['land', 'scLand']].forEach(function (p) {
    c.renderSeriesChart(p[1], p[0], p[0], c.ASSET_COLORS[p[0]].c);
  });
  c.renderDebtRateChart();
  return {
    main: boxes.chartBox.innerHTML, alloc: boxes.allocChartBox.innerHTML,
    scGold: boxes.scGold.innerHTML, scCP: boxes.scCP.innerHTML, scLand: boxes.scLand.innerHTML,
    scDebtRate: boxes.scDebtRate.innerHTML, calls: calls
  };
}
module.exports = { renderCharts, read };
