'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fresh,plot}=require('./harness');
const M=1e6;
function debt(extra={}){return {id:'d',label:'D',startMonth:null,amount:120*M,termMonths:12,rateMode:'fixed',rate:0,introMonths:0,floatingSpread:0,plotId:null,...extra};}

test('Phí thập phân ba chữ số giữ nguyên khi đọc lại',()=>{
 const c=fresh(1);
 for(const v of [.005,.125,6.125,-.025,33.333]){
  assert.equal(c.numVal({value:c.vnNumStr(v),inputMode:'decimal'}),v);
  assert.equal(c.numParseVN(String(v)),v);
 }
 assert.equal(c.numVal({value:'10.000',inputMode:'numeric'}),10000);
});
test('Nợ chưa trả chỉ cộng một lần vào thiếu mới, vẫn đếm đủ tháng',()=>{
 const c=fresh(2),s=c.state;
 for(const termMonths of [1,6,12]){
  s.debts=[debt({termMonths})];
  const r=c.runSim(true);
  assert.equal(r.shortMonths,24);assert.equal(r.longestShort,24);
  assert.ok(Math.abs(r.realShortfall-120*M)<.01);assert.equal(r.years[1].short,0);
  assert.equal(r.months.at(-1).debt,120*M);
 }
 s.debts=[debt({termMonths:1,rate:12})];s.assets.mmf=20*M;
 const r=c.runSim(true);assert.ok(Math.abs(r.shortfall-r.months.at(-1).debt)<.01);
});
test('MMF giữ đúng các kỳ trả kế tiếp kể cả khoản vay tương lai',()=>{
 const c=fresh(2),s=c.state;
 s.debts=[debt({startMonth:c.NOW+2})];
 const f=c.investmentForecast(true);
 assert.equal(c.investmentReserve(f,0,6),40*M);
 assert.equal(c.investmentReserve(f,13,6),10*M);
 assert.equal(c.investmentReserve(f,14,6),0);
});
test('Mua cùng tháng tính chung vốn, thứ tự nhập không đổi kết quả',()=>{
 const c=fresh(2),s=c.state;s.assets.mmf=600*M;
 for(const prices of [[1000,500],[500,1000],[1000,1000]]){
  s.landPlots=prices.map((v,i)=>plot({id:'p'+i,total:v*M,ownYear:2027,acquisition:'cash'}));
  const m=c.runSim(true).months[12];
  assert.equal(m.short,(prices[0]+prices[1]-600)*M);
  assert.equal(m.propertyPurchase,prices.includes(500)?500*M:0);
  assert.equal(m.ledger.error,0);
 }
});
test('Bán sớm để mua BĐS theo quyền đã chọn',()=>{
 const c=fresh(2),s=c.state;
 s.landPlots=[plot({id:'old',total:1200*M}),plot({id:'new',ownYear:2027,acquisition:'cash'})];
 const r=c.runSim(true);assert.equal(r.firstEmergencySale,c.NOW);assert.equal(r.shortfall,0);
 s.landPlots[0].sellable=false;assert.equal(c.runSim(true).shortfall,1e9);
});
test('Vốn giả định lớn dừng ở giới hạn hợp lệ',()=>{
 const c=fresh(1),s=c.state;s.assets.tk=2e14;s.milestones[0].monthly=1e12;
 const cap=c.capitalSearch(c.riskCheck(2,true,123),true,123);
 assert.equal(cap.limit,4900);
});
test('Hồ sơ cũ bỏ biên độ rủi ro, giữ lạm phát và lịch lãi vay',()=>{
 const c=fresh(3),s=c.state;
 s.debts=[debt({rateMode:'fixed-floating'})];s.assets.cp=550*M;s.milestones[0].monthly=12*M;
 s.infl=5;s.debtFloatingRates=[{fromY:0,rate:8},{fromY:1,rate:11}];
 const expected=c.riskCheck(20,true,44);
 s.riskInflBand=2;s.riskDebtBand=3;
 const next=c.migrateState(JSON.parse(JSON.stringify(s)));
 assert.ok(!('riskInflBand' in next)&&!('riskDebtBand' in next));
 assert.equal(next.infl,5);assert.equal(JSON.stringify(next.debtFloatingRates),JSON.stringify(s.debtFloatingRates));
 assert.deepEqual(c.riskCheck(20,true,44),expected);
 const before=JSON.stringify(s);
 const ids=Array.from({length:20},(_,i)=>i),ev=c.capitalEvaluator(true,44),out=ev(null,ids);
 assert.deepEqual(c.riskCheck(20,true,44),c.riskCheck(20,true,44,null,out));
 assert.deepEqual(Array.from(ev(c.scaledCapital(s,0),ids)),Array.from(out,r=>r.firstShort>=0?0:r.falling?1:r.rising?3:2));
 assert.equal(JSON.stringify(s),before);
});
function charts(c){
 const handlers={},btn={},box={querySelectorAll:()=>[],querySelector:k=>k==='svg'?svg:k==='[data-rg]'?btn:host};
 const host={appendChild(){},style:{},offsetWidth:10,offsetHeight:10,getBoundingClientRect:()=>({top:0,left:0,width:1080,height:210})};
 const svg={...host,addEventListener:(k,v)=>handlers[k]=v,querySelector:()=>({setAttribute(){}})};
 Object.assign(c,{$:()=>box,document:{createElement:()=>host},setTimeout:fn=>fn()});
 require('node:vm').runInContext(require('node:fs').readFileSync(require.resolve('../ui/investment.js'),'utf8'),c);
 function drag(x,y){const e={clientX:x,clientY:y,preventDefault(){}};
 for(const name of ['pointerdown','pointermove','pointerup'])handlers[name](e)}
 return {btn,drag};
}
test('Kéo lãi vay chỉ chỉnh một năm, giữ cả mốc sau',()=>{
 const c=fresh(5),{drag}=charts(c);c.refresh=c.renderDebtRateChart;
 c.state.debtFloatingRates=[{fromY:0,rate:8},{fromY:4,rate:9}];c.refresh();drag(553,18+163*.4);
 assert.deepEqual(Array.from({length:5},(_,i)=>c.debtFloatingRateAt(i*12)),[8,8,12,8,9]);
});
test('Sinh lại chuỗi phẳng rồi kéo đúng mảng đang chạy',()=>{
 const c=fresh(3),s=c.state,{drag,btn}=charts(c);
 s.seriesMeta.cp={cagr:.09,sigma:0};c.regenerateSeries('cp',true);
 c.refresh=()=>c.renderSeriesChart('box','cp','CP','red');c.refresh();btn.onclick();
 drag(46+23/35*984,16+168*(.80-.3)/1.45);
 assert.deepEqual(Array.from(c.annualReturns(s.series.cp),v=>Math.round(v*100)),[9,30,9]);
});
test('Tổng phân bổ lệch nhỏ vẫn hiển thị đúng',()=>{
 const c=fresh(1);c.$=()=>({});
 require('node:vm').runInContext(require('node:fs').readFileSync(require.resolve('../ui/strategy.js'),'utf8'),c);
 assert.equal(c.allocationTotalText(99.9),'99,9%');
 assert.equal(c.allocationTotalText(100.000000001),'100%');
});
test('Tab 6: reset từng nhóm độc lập, giữ hồ sơ, hủy không đổi và sinh lại đúng chuỗi',async()=>{
 const c=fresh(3),s=c.state,fs=require('node:fs'),vm=require('node:vm');
 const controls={};
 c.$=k=>controls[k]||(controls[k]={});
 const read=file=>fs.readFileSync(require.resolve('../ui/'+file+'.js'),'utf8');
 vm.runInContext(read('investment'),c);
 const app=read('app');
 vm.runInContext(app.slice(app.indexOf('function writeRateInputs()'),app.indexOf('function writeInputs()')),c);
 c.refresh=()=>c.ensureSeries();
 s.debts=[debt()];s.assets.mmf=75*M;s.goldSpread=6;s.rates.mmf=9;
 s.seriesMeta.cp.sigma=.51;s.series.cp[4]=-.3;s.series.tail={cp:[.1]};
 s.debtFloatingRates=[{fromY:0,rate:15}];s.debtRateGenerator.center=15;
 const before=JSON.stringify(s),defaults=JSON.stringify(c.defaultState);
 c.appDialog=async()=>false;
 await c.resetInvestmentDefaults('scenarios');await c.resetInvestmentDefaults('rates');
 assert.equal(JSON.stringify(s),before);
 c.appDialog=async()=>true;await c.resetInvestmentDefaults('rates');
 assert.equal(s.goldSpread,2);assert.equal(controls.rTKShort.value,'4,5');assert.equal(controls.rTKMedium.value,'6,5');
 assert.equal(controls.rTK.value,'7,5');assert.equal(controls.rTP.value,'7');assert.equal(controls.rMMF.value,'5');assert.equal(controls.cpBuyFee.value,'0,15');
 assert.equal(s.series.cp[4],-.3);assert.equal(s.debtFloatingRates[0].rate,15);
 s.rates.mmf=7;await c.resetInvestmentDefaults('scenarios');
 assert.equal(s.seriesMeta.cp.sigma,.24);assert.equal(s.debtFloatingRates[0].rate,12);
 assert.equal(s.series.tail,undefined);assert.equal(s.series.cp.length,36);assert.equal(s.rates.mmf,7);
 const path=JSON.stringify(s.series);s.series.cp[1]=.7;s.seriesSeeds.cp=15;
 await c.resetInvestmentDefaults('scenarios');assert.equal(JSON.stringify(s.series),path);
 assert.equal(s.assets.mmf,75*M);assert.equal(s.debts[0].amount,120*M);
 assert.equal(JSON.stringify(c.defaultState),defaults);
});
