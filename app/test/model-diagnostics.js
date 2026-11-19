// Reproducible comparison of the risk generator with its source series.
const {context}=require('./harness');
const c=context(), runs=1000, years=40, seed=12345;

function quantiles(values) {
  values.sort((a,b)=>a-b);
  return Object.fromEntries([0,1,5,10,50,90,95,99,100].map(p=>
    ['p'+p,values[Math.floor((values.length-1)*p/100)]]));
}

function rollingYears(months) {
  const logs=months.map(Math.log1p), windows=[];
  let sum=0;
  logs.forEach((value,i)=>{
    sum+=value-(i>=12?logs[i-12]:0);
    if(i>=11)windows.push(Math.expm1(sum));
  });
  return windows;
}

const history={};
for(const [name,tape] of Object.entries({...c.MARKET_HISTORY.equity,...c.MARKET_HISTORY.gold})){
  const months=tape.returns.map(value=>Math.expm1(value/100000));
  history[name]={months:months.length,rollingYear:quantiles(rollingYears(months))};
}
const samples=Object.fromEntries(c.SERIES_KEYS.map(key=>[key,{annual:[],rolling:[],cagr:[],vol:[],drawdown:[]}]));
for(let i=0;i<runs;i++){
  const series=c.riskScenarioSeries(c.state.seriesMeta,years,seed,i);
  for(const key of c.SERIES_KEYS){
    const months=series[key], s=samples[key];
    s.annual.push(...c.annualReturns(months));
    s.rolling.push(...rollingYears(months));
    s.cagr.push(c.annualCAGR(months));
    s.vol.push(c.annualizedVol(months));
    let nav=1,peak=1,drawdown=0;
    for(const r of months){
      nav*=1+r;
      peak=Math.max(peak,nav);
      drawdown=Math.max(drawdown,1-nav/peak);
    }
    s.drawdown.push(drawdown);
  }
}
const stats={};
for(const [key,s] of Object.entries(samples)){
  stats[key]={
    assumptions:c.state.seriesMeta[key],
    annual:quantiles(s.annual),rollingYear:quantiles(s.rolling),cagr:quantiles(s.cagr),
    medianAnnualizedMonthlyLogVol:quantiles(s.vol).p50,
    medianMaxDrawdown:quantiles(s.drawdown).p50,
    annualShareBelowMinus50:s.annual.filter(r=>r<-.5).length/s.annual.length,
    annualShareAbove80:s.annual.filter(r=>r>.8).length/s.annual.length
  };
}
console.log(JSON.stringify({runs,years,seed,history,stats},null,2));
