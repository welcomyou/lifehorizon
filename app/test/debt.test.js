'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {fresh,plot}=require('./harness');
function loan(extra={}){return Object.assign({id:'loan-1',label:'Khoản vay',startMonth:null,amount:1200,termMonths:12,rateMode:'fixed',rate:0,introMonths:0,floatingSpread:0,plotId:null},extra);}
function close(a,b){assert.ok(Math.abs(a-b)<1e-5,`${a} != ${b}`);}

test('nợ hiện tại: trả đều 0%, tài sản và dư nợ cùng giảm, tài sản ròng không đổi',()=>{
  const c=fresh(1),s=c.state;s.assets.mmf=1200;s.debts=[loan()];
  const sim=c.runSim(false),m=sim.months;
  close(sim.initialDebt,1200);close(m[0].debtPaid,100);close(m[0].debt,1100);close(m[0].netWorth,0);
  close(m[11].debt,0);close(m[11].total,0);close(sim.shortfall,0);
});
test('vay mới: giải ngân tăng tiền và dư nợ cùng tháng; trả kỳ đầu tháng sau',()=>{
  const c=fresh(2),s=c.state;s.debts=[loan({startMonth:c.NOW+6})];
  const m=c.runSim(false).months;
  close(m[5].debt,0);close(m[6].loanDraw,1200);close(m[6].total,1200);close(m[6].debt,1200);close(m[6].netWorth,0);
  close(m[6].debtPaid,0);close(m[7].debtPaid,100);close(m[7].debt,1100);
});
test('cố định rồi thả nổi: lấy lãi Tab 6 và tính lại kỳ trả',()=>{
  const c=fresh(2),s=c.state;s.assets.mmf=1500;s.debtFloatingRates=[{fromY:0,rate:12}];
  s.debts=[loan({rateMode:'fixed-floating',introMonths:2,rate:0})];
  const m=c.runSim(false).months;
  close(m[0].debtPaid,100);close(m[1].debtPaid,100);
  assert.ok(m[2].debtDue>100);close(m[2].debtInterest,10);close(m[11].debt,0);
});
test('lãi thả nổi đổi ở mốc năm Tab 6, khoản trả đổi theo dư nợ còn lại',()=>{
  const c=fresh(2),s=c.state;s.assets.mmf=2000;
  s.debtFloatingRates=[{fromY:0,rate:0},{fromY:1,rate:12}];
  s.debts=[loan({termMonths:18,rateMode:'fixed-floating',introMonths:0})];
  const m=c.runSim(false).months;
  close(m[0].debtInterest,0);close(m[11].debtInterest,0);
  assert.ok(m[12].debtInterest>0);assert.ok(m[12].debtDue>m[11].debtDue);
});
test('mọi khoản vay đang thả nổi dùng lãi của năm hiện tại dù giải ngân khác thời điểm',()=>{
  const c=fresh(3),s=c.state;
  s.debtFloatingRates=[{fromY:0,rate:6},{fromY:1,rate:12},{fromY:2,rate:4}];
  const old=loan({id:'old',termMonths:36,rateMode:'fixed-floating',introMonths:0,rate:3});
  const newer=loan({id:'new',startMonth:c.NOW+15,termMonths:24,rateMode:'fixed-floating',introMonths:0,rate:9});
  const introductory=loan({id:'intro',startMonth:c.NOW+15,termMonths:24,rateMode:'fixed-floating',introMonths:2,rate:9});
  close(c.debtRateAt(old,11),6);close(c.debtRateAt(old,12),12);
  close(c.debtRateAt(newer,16),12);close(c.debtRateAt(introductory,16),9);
  close(c.debtRateAt(introductory,18),12);
  close(c.debtRateAt(old,24),4);close(c.debtRateAt(newer,24),4);
});
test('migrate khoản vay v10 giữ lịch lãi cũ ở kịch bản Tab 6 mặc định',()=>{
  const c=fresh(2),s=c.state,old=JSON.parse(JSON.stringify(s));
  old.schemaVersion=10;delete old.debtFloatingRates;
  old.debts=[{id:'old',label:'Cũ',kind:'consumer',startMonth:null,amount:1200,termMonths:12,rate:0,introMonths:2,rateAfter:12,plotId:null}];
  const m=c.migrateState(old);
  assert.equal(m.schemaVersion,12);assert.equal(m.debts[0].rateMode,'fixed-floating');
  assert.equal(m.debts[0].floatingSpread,4);assert.equal('kind' in m.debts[0],false);
  close(m.debtFloatingRates[0].rate+m.debts[0].floatingSpread,12);
  s.debts=m.debts;s.debtFloatingRates=m.debtFloatingRates;s.assets.mmf=2000;
  close(c.runSim(false).months[2].debtInterest,10);
});
test('sinh lãi vay theo từng năm trong biên độ, tái lập theo seed và giữ kịch bản cũ khi migrate',()=>{
  const c=fresh(5),s=c.state;
  const a=c.generateDebtFloatingRates(5,9.5,2,123),b=c.generateDebtFloatingRates(5,9.5,2,123);
  assert.equal(JSON.stringify(a),JSON.stringify(b));
  assert.equal(a.length,5);a.forEach((row,y)=>{assert.equal(row.fromY,y);assert.ok(row.rate>=7.5&&row.rate<=11.5);});
  assert.ok(new Set(a.map(row=>row.rate)).size>1);
  s.debtFloatingRates=a;
  a.forEach((row,y)=>close(c.debtFloatingRateAt(y*12),row.rate));
  const old=JSON.parse(JSON.stringify(s));old.schemaVersion=11;delete old.debtRateGenerator;
  const migrated=c.migrateState(old);
  assert.equal(JSON.stringify(migrated.debtFloatingRates),JSON.stringify(a));
  close(migrated.debtRateGenerator.center,a[0].rate);close(migrated.debtRateGenerator.swing,2);
});
test('mốc lãi Tab 6 trùng năm hoặc thiếu năm 0 bị chặn',()=>{
  const c=fresh(2),s=c.state;
  s.debtFloatingRates=[{fromY:1,rate:8},{fromY:1,rate:12}];
  const errors=c.validateState().filter(x=>x.level==='error'&&x.tab==='t6').map(x=>x.msg);
  assert.ok(errors.some(x=>x.includes('trùng')));assert.ok(errors.some(x=>x.includes('năm 0')));
});
test('BĐS mua bằng vay mới: chi đủ giá mua, chỉ giải ngân phần vay; không tạo tài sản ròng ảo',()=>{
  const c=fresh(2),s=c.state,p=plot({id:'house',ownYear:2027,total:1000,sellable:false});
  s.landPlots=[p];s.assets.mmf=400;s.debts=[loan({startMonth:2027*12,amount:600,termMonths:12,plotId:'house'})];
  const m=c.runSim(false).months[12];
  close(m.loanDraw,600);close(m.propertyPurchase,1000);close(m.land,1000);close(m.total,1000);close(m.debt,600);close(m.netWorth,400);close(m.short,0);
});
test('BĐS mua cuối tháng chưa hưởng lợi suất của chính tháng mua',()=>{
  const c=fresh(2),s=c.state;s.landPlots=[plot({id:'house',ownYear:2027,total:1000,sellable:false,rent:true,rentVnd:10})];
  s.assets.mmf=400;s.debts=[loan({startMonth:2027*12,amount:600,termMonths:12,plotId:'house'})];
  s.series.land[12]=.1;s.series.land[13]=.1;
  const m=c.runSim(false).months;
  close(m[12].land,1000);close(m[13].land,1100);close(m[12].rent,0);close(m[13].rent,10);
});
test('bán BĐS gắn vay: dùng tiền bán trả dư nợ trước, phần dư mới thành tiền mặt',()=>{
  const c=fresh(2),s=c.state,p=plot({id:'house',total:1000,saleYear:2026,sellable:false});
  s.landPlots=[p];s.debts=[loan({amount:600,termMonths:24,plotId:'house'})];s.assets.mmf=300;
  const m=c.runSim(false).months[11];
  assert.ok(m.debtPayoff>0);close(m.debt,0);close(m.land,0);close(m.ledger.error,0);
  close(m.strategy.reserveTarget,0);
});
test('bán BĐS khẩn cấp đang gắn nợ không trả trùng kỳ vay và sổ NAV vẫn cân',()=>{
  const c=fresh(1),s=c.state,p=plot({id:'house',total:1000,sellable:true});
  s.landPlots=[p];s.debts=[loan({amount:600,termMonths:12,plotId:'house'})];
  s.milestones=[{y:0,monthly:100}];
  const m=c.runSim(false).months[0];
  assert.ok(m.debtPayoff>0);close(m.debt,0);close(m.land,0);close(m.ledger.error,0);
  assert.ok(m.short<1);
});
test('thiếu tiền trả: phần chưa thanh toán vẫn nằm trong dư nợ',()=>{
  const c=fresh(1),s=c.state;s.debts=[loan({amount:1000,termMonths:10})];
  const m=c.runSim(false).months[0];
  close(m.debtDue,100);close(m.debtPaid,0);close(m.short,100);close(m.debt,1000);
});
test('liên kết BĐS và thời điểm giải ngân không khớp bị chặn',()=>{
  const c=fresh(2),s=c.state;s.landPlots=[plot({id:'house',ownYear:2027,total:1000})];
  s.debts=[loan({startMonth:2027*12+1,plotId:'house'})];
  assert.ok(c.validateState().some(x=>x.level==='error'&&x.tab==='t2'&&x.msg.includes('tháng giải ngân')));
});
test('kiểm tra rủi ro dùng dòng trả nợ của mọi đường lợi suất',()=>{
  const c=fresh(2),s=c.state;s.debts=[loan({amount:1200,termMonths:12})];
  const r=c.riskCheck(5,false,123);
  assert.equal(r.n,5);close(r.runOutRate,1);assert.ok(r.avgShortfall>=1200);
});

test('additional capital covers debt with the ordinary repayment schedule',()=>{
  const c=fresh(2);c.state.debts=[loan({amount:1200,termMonths:12})];
  c.state.assets.mmf=1000;
  const r=c.riskCheck(2,false,42),g=c.capitalSearch(r,false,42).levels[2].goals[0];
  assert.equal(g.percent,20);assert.equal(g.extra,200);
  c.state.assets=g.assets;
  assert.equal(c.riskCheck(2,false,42).detail.affected,0);
});
test('early sale clears loan once, keeps positive proceeds and stops future dues',()=>{
  const c=fresh(2),s=c.state;
  s.assets.mmf=300;s.landPlots=[plot({id:'house',total:2000})];
  s.debts=[loan({amount:1200,termMonths:12,plotId:'house'})];
  const sim=c.runSim(false);
  assert.equal(sim.firstEmergencySale,c.NOW);close(sim.months[0].debtPayoff,1200);
  close(sim.months.at(-1).total,1100);close(sim.shortfall,0);
  for(const m of sim.months){close(m.debt,0);close(m.ledger.error,0);}
});

test('mua tự có: dự báo và sổ tháng trừ đúng một lần, không tăng tài sản ròng',()=>{
  const c=fresh(2),s=c.state;
  s.infl=5;s.assets.mmf=1050;s.series.land[12]=0.1;
  s.landPlots=[plot({acquisition:'cash',ownYear:2027,total:1000,rent:true,rentVnd:10,sellable:false})];
  close(c.investmentForecast(false)[12].eventOut,1050);
  const m=c.runSim(false).months;
  close(m[11].land,0);close(m[12].land,1050);close(m[12].propertyPurchase,1050);
  close(m[12].loanDraw,0);close(m[12].debt,0);close(m[12].netWorth,1050);
  close(m[12].rent,0);close(m[13].rent,10.5);close(m[13].propertyPurchase,0);
  assert.equal(c.migrateState(JSON.parse(JSON.stringify(s))).landPlots[0].acquisition,'cash');
});
test('BĐS được cho và hồ sơ cũ không vay đều không trừ giá mua',()=>{
  const c=fresh(2),s=c.state;
  s.landPlots=[plot({ownYear:2027,total:500}),plot({id:'gift',acquisition:'gift',ownYear:2027,total:800})];
  const m=c.runSim(false).months[12];close(m.land,1300);close(m.propertyPurchase,0);close(m.short,0);
});
test('mua tự có thiếu tiền ghi nhận thiếu hụt, vay mua cần liên kết đúng',()=>{
  const c=fresh(2),s=c.state,p=plot({ownYear:2027,total:1000,acquisition:'cash',sellable:false});
  s.landPlots=[p];s.assets.mmf=400;
  close(c.runSim(false).months[12].short,600);
  const errors=()=>c.validateState().filter(x=>x.tab==='t2'&&x.level==='error').map(x=>x.msg).join(' ');
  p.acquisition='';assert.equal(c.plotAcquisition(p),'cash');
  p.acquisition='loan';assert.match(errors(),/liên kết/);
  s.debts=[loan({plotId:p.id,startMonth:2027*12,amount:600})];assert.equal(errors(),'');
  const m=c.runSim(false).months[12];close(m.propertyPurchase,1000);close(m.netWorth,400);
  p.acquisition='gift';assert.match(errors(),/Mua có vay/);
});

test('bốn ô năm BĐS báo rõ khi nhập số năm thay cho năm dương lịch',()=>{
  const c=fresh(2);
  c.state.landPlots=[plot({ownYear:5,saleYear:8,rent:true,rentFromYear:6,expenses:[{y:7,amount:20}]})];
  assert.equal(c.validateState().filter(x=>x.level==='error'&&x.tab==='t2'&&x.msg.includes('4 chữ số')).length,4);
});

test('trống năm: mọi hình thức đều có sẵn, không tự vay, không chi mua',()=>{
  for(const acquisition of ['cash','loan','gift']){
    const c=fresh(2),s=c.state,p=plot({total:1000,acquisition,sellable:false});
    s.landPlots=[p];
    if(acquisition==='loan')s.debts=[loan({plotId:p.id,startMonth:2027*12,amount:600})];
    const m=c.runSim(false).months;
    close(m[0].land,1000);
    assert.ok(m.every(x=>!x.propertyPurchase&&!x.loanDraw&&!x.debt&&!x.debtPaid));
    assert.ok(c.investmentForecast(false).every(x=>!x.loanDraw&&!x.debtPayment&&!x.eventOut));
    assert.ok(!c.validateState().some(x=>x.tab==='t2'&&x.level==='error'));
    p.ownYear=2027;
    s.assets.mmf=1000;
    const buy=c.runSim(false).months[12];
    close(buy.propertyPurchase,acquisition==='gift'?0:1000);
    close(buy.loanDraw,acquisition==='loan'?600:0);
  }
});

test('mua hụt vốn: không nhận, không tự bán, không thu thuê và không giải ngân khoản vay gắn BĐS',()=>{
  const c=fresh(2),s=c.state;
  s.assets.mmf=10e6;
  s.landPlots=[plot({id:'house',label:'Nhà',total:1e9,acquisition:'loan',ownYear:2027,
    rent:true,rentVnd:5e6,saleYear:2027,expenses:[{y:2027,amount:3e6}]})];
  s.debts=[loan({plotId:'house',startMonth:2027*12,amount:900e6})];
  const sim=c.runSim(false),m=sim.months[12];
  close(m.failedPurchases[0].missing,90e6);
  close(m.netWorth,10e6);
  assert.equal(sim.firstShort,c.NOW+12);
  assert.equal(sim.firstEmergencySale,-1);
  assert.ok(sim.months.every(x=>!x.land&&!x.loanDraw&&!x.debt&&!x.rent&&!x.plotExp&&!x.ledger.propertyProceeds));
  assert.equal(c.riskCheck(5,false,12345).detail.affected,5);
});

test('mua có vay chỉ gửi phần vốn tự có vào tiết kiệm, đáo hạn đúng tháng mua',()=>{
  const c=fresh(2),s=c.state;
  s.assets.mmf=1e9;
  s.rates.tk=12;
  s.landPlots=[plot({id:'house',acquisition:'loan',ownYear:2027,total:1e9})];
  s.debts=[loan({plotId:'house',startMonth:2027*12,amount:900e6})];
  const m=c.runSim(false).months;
  close(m[0].strategy.purchaseSavings,100e6/1.12);
  close(m[0].strategy.futureBills,0);
  close(m[0].strategy.reserveTarget,0);
  close(m[11].tkPrincipal,100e6/1.12);
  close(m[12].tk,0);
  close(m[12].propertyPurchase,1e9);
  close(m[12].loanDraw,900e6);
  close(m[12].ledger.savingsForfeited,0);
  close(m[12].short,0);
  m.forEach(x=>close(x.ledger.error,0));
});

test('dự báo 12 tháng dừng kỳ trả sau khi BĐS bán đúng lịch tất toán dư nợ',()=>{
  const c=fresh(1),s=c.state;
  c.setNow(2026*12+9);
  s.investmentPlan=c.newInvestmentPlan(c.NOW);
  s.assets.mmf=30e6;
  s.landPlots=[plot({id:'A',total:120e6,sellable:false,saleYear:2026}),plot({id:'B',total:20e6})];
  s.debts=[loan({plotId:'A',amount:120e6})];
  const sim=c.runSim(false);
  assert.equal(sim.firstEmergencySale,-1);
  assert.equal(sim.firstShort,-1);
  close(sim.months[2].debtPayoff,100e6);
  close(sim.months[3].debtDue,0);
  close(sim.months.at(-1).land,20e6);
});
test('đã có BĐS vẫn trả dư nợ hiện tại khi bỏ trống năm',()=>{
  const c=fresh(1),s=c.state,p=plot({acquisition:'loan'});
  s.landPlots=[p];s.assets.mmf=1200;s.debts=[loan({plotId:p.id})];
  close(c.runSim(false).months[0].debtPaid,100);
});

test('Tab 2: chọn BĐS mua có vay trước, tự đặt thời điểm vay theo năm sở hữu',()=>{
  const c=fresh(40),s=c.state,d=loan();
  s.debts=[d];
  s.landPlots=[plot({id:'future',label:'BĐS 1',acquisition:'loan',ownYear:2060}),
    plot({id:'cash',label:'BĐS 2',acquisition:'cash'}),
    plot({id:'owned',label:'BĐS 3',acquisition:'loan'}),
    plot({id:'gift',label:'BĐS 4',acquisition:'gift',ownYear:2030})];
  const select={dataset:{f:'plotId',i:'0'}};
  let html;
  c.$=()=>({});
  c.scheduleRefresh=()=>{};
  c.refreshList=(_,markup,wire)=>{
    html=markup;
    wire({querySelectorAll:q=>q==='input,select'?[select]:[]});
  };
  require('node:vm').runInContext(require('node:fs').readFileSync(require.resolve('../ui/debt.js'),'utf8'),c);
  c.renderDebts();
  assert.match(html,/>BĐS 1<\/option>/);
  assert.match(html,/>BĐS 3<\/option>/);
  assert.doesNotMatch(html,/>BĐS [24]<\/option>/);
  select.value='future';select.onchange();c.renderDebts();
  assert.equal(d.startMonth,2060*12);assert.match(html,/01\/2060/);
  assert.equal(d.plotId,'future');
  select.value='owned';select.onchange();
  assert.equal(d.startMonth,null);assert.equal(d.plotId,'owned');
  select.value='';select.onchange();assert.equal(d.plotId,null);
});

test('100% tiết kiệm trả nợ hiện tại và vay mới theo lãi thả nổi',()=>{
  const c=fresh(2),s=c.state;
  s.assets.mmf=5000;s.debtFloatingRates=[{fromY:0,rate:0},{fromY:1,rate:12}];
  s.debts=[loan(),loan({id:'new',startMonth:c.NOW+11,rateMode:'fixed-floating'})];
  const sim=c.runSim(false),r=c.savingsOnlyNav(sim);
  close(r.nav[0],4900);close(r.nav[11],5000);
  close(r.nav[12],5000-c.debtPayment(1200,12,12));
  sim.months.forEach((m,i)=>close(r.nav[i],m.total));
});
test('100% tiết kiệm bỏ đồng thời mua BĐS và vay mua, giữ khoản vay độc lập',()=>{
  const c=fresh(2),s=c.state;
  s.assets.mmf=2000;s.landPlots=[plot({ownYear:2027,total:1800,acquisition:'loan'})];
  s.debts=[loan({startMonth:c.NOW+12,plotId:'test-property'}),loan({id:'other',startMonth:c.NOW+12,amount:600})];
  const sim=c.runSim(false),r=c.savingsOnlyNav(sim);
  close(sim.months[12].propertyPurchase,1800);
  close(r.nav[12],2600);close(r.nav[13],2550);close(r.nav[23],2050);
});
test('100% tiết kiệm trả nợ cũ đúng lịch dù danh mục chính bán BĐS tất toán',()=>{
  const c=fresh(2),s=c.state;
  s.landPlots=[plot({total:3000,saleYear:2026})];s.assets.mmf=2000;
  s.debts=[loan({termMonths:24,plotId:'test-property'})];
  const sim=c.runSim(false),r=c.savingsOnlyNav(sim);
  assert.ok(sim.months[11].debtPayoff>0);
  close(r.nav[11],4400);close(r.nav[23],3800);
});
test('100% tiết kiệm không đếm lặp nợ quá hạn khi cạn tiền',()=>{
  const c=fresh(2);c.state.debts=[loan()];
  const r=c.savingsOnlyNav(c.runSim(false));
  assert.equal(r.firstShort,c.NOW);close(r.shortfall,1200);close(r.nav.at(-1),0);
});
