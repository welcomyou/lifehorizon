'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const html=read('index.html');
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
test('Trang chủ không trùng id',()=>assert.equal(new Set(ids).size,ids.length));
test('Nhãn trỏ tới ô có thật',()=>{
  for(const [,id] of html.matchAll(/<label\b[^>]*\bfor="([^"]+)"/g)) assert.ok(ids.includes(id),id);
});
test('Thứ tự tab và hướng dẫn',()=>{
  const tabs=[...html.matchAll(/<button\b[^>]*data-tab="([^"]+)"/g)].map(m=>m[1]);
  assert.deepEqual(tabs,['t1','t2','t4','t3','t5','t6','t7','t8']);
  for(const id of tabs){
    assert.ok(ids.includes(id));
    assert.match(html,new RegExp('<article id="guide-'+id+'"[^>]*>\\s*<(p|h3)'));
  }
});
test('Thư viện biểu đồ được nạp trước khi ứng dụng khởi động',()=>{
  const scripts=[...html.matchAll(/<script src="([^"?]+)/g)].map(m=>m[1]);
  assert.ok(scripts.includes('new2-ui/trail.js'));
  assert.equal(scripts.at(-1),'ui/app.js');
  for(const file of scripts)assert.ok(fs.existsSync(path.join(root,file)),file);
});
test('Trang chủ có đủ tài nguyên khi build',()=>{
  const build=read('../scripts/build-pages.mjs');
  for(const f of ['index.html','new2-ui','ui','state','core'])assert.ok(build.includes("copy('"+f+"')"));
  assert.doesNotMatch(build,/copy\('(?:new2?\.html|new-ui)'\)/);
});
test('Cache ngoại tuyến dùng một trang chủ',()=>{
  const sw=read('sw.js');
  assert.match(sw,/\.\/index\.html/);
  assert.doesNotMatch(sw,/\.\/new2?\.html/);
});

const { renderCharts } = require('./_chartfixture');
const CHARTS = ['main','alloc','scGold','scCP','scLand','scDebtRate'];
const chartBase = JSON.parse(read('../audit/2026-12-20-ui-new/chart-baseline.json'));
const xs = (h,re) => [...h.matchAll(re)].map(m => +m[1]);
const YEAR_X = /x="([\d.]+)" y="[^"]+" text-anchor="middle" font-size="11"[^>]*>\d{4}</g;   /* nhãn năm Tab 7 */
const NAM_X  = /x="([\d.]+)" y="[^"]+" text-anchor="middle" font-size="10"[^>]*>năm \d+</g; /* nhãn "năm N" Tab 6 */

test('Biểu đồ mặc định (không có uiChartWidth) khớp TUYỆT ĐỐI vân tay ghi từ mã trước khi thêm chartW',()=>{
  for(const [name,months] of [['default',144],['long',600]]){
    const cur = renderCharts(null,null,months), wide = renderCharts(null,1080,months);
    for(const k of CHARTS){
      assert.equal(cur[k],chartBase[name][k],name+'.'+k+': HTML biểu đồ của index.html đã đổi');
      assert.equal(wide[k],chartBase[name][k],name+'.'+k+': khung ≥ 1080 phải vẽ như bản gốc');
    }
    assert.equal(cur.calls.length,0,'trang cũ không hỏi bề ngang');
    assert.deepEqual(wide.calls,[1080,1080,1080,1080,1080,1080],'mỗi biểu đồ hỏi đúng một lần, đúng độ rộng mặc định');
  }
});

test('Khung hẹp → biểu đồ vẽ đúng bề ngang khung, tọa độ trong khung, nhãn năm không chồng nhau',()=>{
  const W = 338;
  for(const months of [144,600]){
    const r = renderCharts(null,W,months), base = renderCharts(null,1080,months);
    for(const k of CHARTS){
      assert.match(r[k],new RegExp('viewBox="0 0 '+W+' \\d+"'),k+': viewBox chưa theo bề ngang khung');
      for(const x of xs(r[k],/\b(?:x|cx|x1|x2)="(-?[\d.]+)"/g)) assert.ok(x>=0 && x<=W,k+': tọa độ x='+x+' nằm ngoài khung '+W);
      assert.equal((r[k].match(/<path /g)||[]).length,(base[k].match(/<path /g)||[]).length,k+': số đường dữ liệu phải giữ nguyên');
    }
    for(const [k,re,gap] of [['main',YEAR_X,40],['alloc',YEAR_X,40],['scGold',NAM_X,44],['scCP',NAM_X,44],['scLand',NAM_X,44],['scDebtRate',NAM_X,44]]){
      const a = xs(r[k],re);
      for(let i=1;i<a.length;i++) assert.ok(a[i]-a[i-1]>=gap,k+' ('+months+' tháng): hai nhãn năm quá gần nhau ('+Math.round(a[i-1])+' → '+Math.round(a[i])+')');
    }
    if(months===600){   /* kỳ dài: nhãn thưa bớt so với bản 1080 */
      for(const [k,re] of [['main',YEAR_X],['alloc',YEAR_X],['scGold',NAM_X],['scDebtRate',NAM_X]])
        assert.ok(xs(r[k],re).length<xs(base[k],re).length,k+': khung hẹp phải vẽ ÍT nhãn năm hơn khung 1080');
    }
  }
});
