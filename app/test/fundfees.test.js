const test=require('node:test'),assert=require('node:assert/strict');
const {fresh}=require('./harness');
function near(x,y){assert.ok(Math.abs(x-y)<1e-6,x+' vs '+y);}
test('Fund redemption rates including PIT across month boundaries',()=>{
  const c=fresh(3);
  for(const [plan,rates] of Object.entries({
    tp:[1.1,1.1,1.1,.1,.1,0],cp:[1.6,1.6,1.6,.6,.6,0]
  })){
    const b=c.openFund(0,0,plan);
    b.tick();near(b.rateAt(24),.001);
    for(let i=0;i<6;i++)b.tick();
    [5,6,11,12,23,24].forEach((age,i)=>near(b.rateAt(age)*100,rates[i]));
  }
});
test('FIFO quote and partial redemption after NAV loss',()=>{
  const c=fresh(3),b=c.openFund(0,0,'cp');
  b.tick();b.deposit(100e6);
  for(let i=0;i<24;i++)b.tick();
  b.deposit(100e6);b.tick(.8);
  near(b.net(100e6),99.68e6);
  const sale=b.withdraw(99.68e6);
  near(sale.fee,320000);near(sale.got,99.68e6);near(b.value(),60e6);
  near(b.net(Infinity),59.04e6);
});
test('Opening fund age affects the first sale and advances one month at a time',()=>{
  const c=fresh(1),s=c.state;
  s.assets.tp=100e6;s.fundAge={tp:5};
  const months=c.runSim(false).months;
  near(months[0].liquid,98.9e6);near(months[1].liquid,98.9e6);
  near(months[7].liquid,99.9e6);
  s.milestones[0].monthly=98.9e6;
  const m=c.runSim(false).months[0];
  near(m.ledger.tpFee,1.1e6);near(m.tp,0);near(m.ledger.error,0);
});
test('Old profile settings cannot override the common fund schedule',()=>{
  const c=fresh(1),s=c.state;
  s.assets.cp=100e6;s.fundAge={cp:15};s.rates.cpSellFee=4;
  const restored=c.migrateState(JSON.parse(JSON.stringify(s)));
  assert.equal(restored.fundAge.cp,15);assert.equal(restored.rates.cpSellFee,undefined);
  near(c.runSim(false).months[0].liquid,99.4e6);
});
