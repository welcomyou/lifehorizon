'use strict';
/* [core/model.js] Mô hình lợi suất kịch bản — THUẦN: không đọc/ghi state, không đụng DOM.
   Đầu vào/đầu ra đều qua tham số (seed, meta, years, world). Người gọi: core/series.js, UI Tab 6, test.
   Quy tắc mô hình: xem AGENTS.md mục 5. */
/* Equity and gold use historical blocks. Property uses bounded synthetic regimes.
   CAGR is central log growth; sigma scales monthly volatility before tail compression. */
var MODEL_VERSION = 5;
var SERIES_KEYS = ['gold', 'cp', 'land'];
function mulberry32(a){ return function(){ a|=0; a=(a+0x6D2B79F5)|0; var t=Math.imul(a^(a>>>15),1|a); t=(t+Math.imul(t^(t>>>7),61|t))^t; return ((t^(t>>>14))>>>0)/4294967296; }; }
function gauss(rnd){ return Math.sqrt(-2*Math.log(Math.max(rnd(),1e-12)))*Math.cos(2*Math.PI*rnd()); }
function tStudent(rnd, nu){ var chi=0; for(var i=0;i<nu;i++){ var z=gauss(rnd); chi+=z*z; } return gauss(rnd)/Math.sqrt(Math.max(chi,1e-12)/(nu-2)); }
function seriesCAGR(arr){ if(!arr.length) return 0; var sum=0; arr.forEach(function(r){ sum+=Math.log(1+r); }); return Math.exp(sum/arr.length)-1; }
function annualCAGR(arr){ return Math.pow(1+seriesCAGR(arr),12)-1; }
function annualReturns(arr){ var out=[]; for(var y=0;y<arr.length;y+=12){ var p=1; for(var m=y;m<Math.min(y+12,arr.length);m++) p*=1+arr[m]; out.push(p-1); } return out; }
function annualizedVol(arr){ if(arr.length<2) return 0; var ls=arr.map(function(r){return Math.log(1+r);}), mean=ls.reduce(function(a,b){return a+b;},0)/ls.length; return Math.sqrt(12*ls.reduce(function(a,b){return a+(b-mean)*(b-mean);},0)/(ls.length-1)); }
function makeWorld(seed, years){
  var rnd=mulberry32(seed), p=0.025, q=0.18, pi=p/(p+q), stress=rnd()<pi;
  var regimes=[], common=[], lagStress=0;
  for(var m=0;m<years*12;m++){
    if(m) stress=stress ? rnd()>=q : rnd()<p;
    lagStress=0.9*lagStress+0.1*((stress?1:0)-pi);
    regimes.push({stress:stress, centered:(stress?1:0)-pi, lag:lagStress});
    common.push(tStudent(rnd,7));
  }
  return {regimes:regimes,common:common,pi:pi,seed:seed};
}
/* Solve one monotone constrained shift over ALL years, including saturated years. */
function fitCAGR(months, cagr){
  if(!months.length || months.length%12) throw new Error('Chuỗi cần đủ 12 tháng mỗi năm.');
  if(!isFinite(cagr) || cagr < -0.65 || cagr > 0.80) throw new Error('CAGR kịch bản phải nằm trong −65%…80%.');
  var logs=months.map(function(r){ return Math.log(1+r); }), sums=[], n=months.length/12;
  for(var y=0;y<n;y++){ var s=0; for(var m=0;m<12;m++) s+=logs[y*12+m]; sums.push(s); }
  var lo=Math.log(.35), hi=Math.log(1.8), target=Math.log(1+cagr);
  var left=lo-Math.max.apply(null,sums)-1, right=hi-Math.min.apply(null,sums)+1;
  for(var k=0;k<90;k++){
    var mid=(left+right)/2, avg=0;
    sums.forEach(function(v){ avg+=Math.max(lo,Math.min(hi,v+mid)); });
    if(avg/n<target) left=mid; else right=mid;
  }
  var delta=(left+right)/2;
  return logs.map(function(v,i){ var y=Math.floor(i/12), fixed=Math.max(lo,Math.min(hi,sums[y]+delta)); return Math.exp(v+(fixed-sums[y])/12)-1; });
}
// Bounds for broad indexes and benchmark gold, based on historical monthly and
// rolling 12-month moves. See scripts/market-history.md for the reference samples.
var MARKET_BOUNDS = {
  cp: {month:[Math.log(.70),Math.log(1.40)], year:[Math.log(.35),Math.log(2.20)]},
  gold: {month:[Math.log(.82),Math.log(1.30)], year:[Math.log(.60),Math.log(2.20)]},
  land: {month:[Math.log(.88),Math.log(1.13)], year:[Math.log(.65),Math.log(1.50)]}
};
var GOLD_MAX_SCALE=1.25;
var MIN_BLOCK_MONTHS=24, MAX_BLOCK_MONTHS=48;
function prepareMarketTape(tape){
  var parts=tape.from.split('-');
  var mean=tape.returns.reduce(function(sum,r){return sum+r;},0)/tape.returns.length;
  var deviations=tape.returns.map(function(r){return (r-mean)/100000;});
  return {start:Number(parts[0])*12+Number(parts[1])-1, deviations:deviations};
}
var EQUITY_TAPES=Object.values(MARKET_HISTORY.equity).map(prepareMarketTape);
var GOLD_VND_TAPE=prepareMarketTape(MARKET_HISTORY.gold.vnd);
var GOLD_TAPES=[GOLD_VND_TAPE,prepareMarketTape(MARKET_HISTORY.gold.usd)];

function marketLimits(key, cagr){
  var bounds=MARKET_BOUNDS[key], center=Math.log1p(cagr);
  // An explicit CAGR outside a historical range still permits a flat path at
  // that CAGR, including at the limits accepted by older profiles.
  return {
    month:[Math.min(bounds.month[0],center/12),Math.max(bounds.month[1],center/12)],
    year:[Math.min(bounds.year[0],center),Math.max(bounds.year[1],center)]
  };
}
function limitMarketMonth(value, low, high){
  // Use equal log-return shoulders around asymmetric bounds.
  var width=Math.min(.06,(high-low)*.25);
  if(width<=0)return (low+high)/2;
  var innerLow=low+width, innerHigh=high-width;
  if(value<innerLow)return innerLow-width*Math.tanh((innerLow-value)/width);
  if(value>innerHigh)return innerHigh+width*Math.tanh((value-innerHigh)/width);
  return value;
}
function matchingGoldBlock(period, length){
  for(var i=0;i<GOLD_TAPES.length;i++){
    var tape=GOLD_TAPES[i], offset=period-tape.start;
    if(offset>=0&&offset+length<=tape.deviations.length)return {tape:tape,offset:offset};
  }
  return null;
}
function marketBlock(random, length){
  var equity=EQUITY_TAPES[Math.floor(random()*EQUITY_TAPES.length)];
  var offset=Math.floor(random()*(equity.deviations.length-length+1));
  var gold=matchingGoldBlock(equity.start+offset,length);
  if(!gold){
    // The oldest equity blocks predate freely traded gold.
    var fallback=GOLD_VND_TAPE;
    gold={tape:fallback,offset:Math.floor(random()*(fallback.deviations.length-length+1))};
  }
  return {cp:{tape:equity,offset:offset},gold:gold};
}
function makeMarketBlocks(count, seed){
  var random=mulberry32(seed), blocks=[], remaining=count;
  while(remaining>0){
    var length=MIN_BLOCK_MONTHS+Math.floor(random()*(MAX_BLOCK_MONTHS-MIN_BLOCK_MONTHS+1));
    var block=marketBlock(random,length);
    block.length=Math.min(length,remaining);
    blocks.push(block);
    remaining-=block.length;
  }
  return blocks;
}
var MARKET_STATS=(function(){
  // Calculate the moments of the sampling scheme, including edge months that
  // are less likely to occur in a block. Do this once for the bundled data.
  var stats={cp:{mean:0,square:0},gold:{mean:0,square:0}};
  var monthWeight=(MAX_BLOCK_MONTHS-MIN_BLOCK_MONTHS+1)*(MIN_BLOCK_MONTHS+MAX_BLOCK_MONTHS)/2;
  function accumulate(key,tape,offset,length,weight){
    var deviations=tape.deviations;
    for(var j=offset;j<offset+length;j++){
      stats[key].mean+=deviations[j]*weight;
      stats[key].square+=deviations[j]*deviations[j]*weight;
    }
  }
  EQUITY_TAPES.forEach(function(equity){
    for(var length=MIN_BLOCK_MONTHS;length<=MAX_BLOCK_MONTHS;length++){
      var starts=equity.deviations.length-length+1;
      var weight=1/(monthWeight*EQUITY_TAPES.length*starts);
      var unmatched=0;
      for(var offset=0;offset<starts;offset++){
        accumulate('cp',equity,offset,length,weight);
        var gold=matchingGoldBlock(equity.start+offset,length);
        if(gold)accumulate('gold',gold.tape,gold.offset,length,weight);
        else unmatched++;
      }
      var fallback=GOLD_VND_TAPE, choices=fallback.deviations.length-length+1;
      if(unmatched)for(var i=0;i<choices;i++)accumulate('gold',fallback,i,length,weight*unmatched/choices);
    }
  });
  Object.keys(stats).forEach(function(key){
    var s=stats[key];
    s.vol=Math.sqrt(12*(s.square-s.mean*s.mean));
  });
  return stats;
})();
function boundMarketMonths(key, cagr, logs){
  var limits=marketLimits(key,cagr), drift=Math.log1p(cagr)/12, monthly=[], rolling=0;
  logs.forEach(function(raw,i){
    if(i>=12)rolling-=monthly[i-12];
    var padded=rolling+Math.max(0,11-i)*drift;
    var low=Math.max(limits.month[0],limits.year[0]-padded);
    var high=Math.min(limits.month[1],limits.year[1]-padded);
    var value=limitMarketMonth(raw,low,high);
    monthly.push(value);
    rolling+=value;
  });
  return monthly.map(Math.expm1);
}
function marketSigmaLimit(key){
  return key==='gold'?MARKET_STATS.gold.vol*GOLD_MAX_SCALE:Infinity;
}
// Giữ các cụm biến động lịch sử. Bù phần bị nén trên mẫu chung, không ép từng đường rủi ro.
var equityCalibration=null;
function equityShocks(count,seed){
  var shocks=[],stats=MARKET_STATS.cp;
  makeMarketBlocks(count,seed).forEach(function(entry){
    var block=entry.cp;
    for(var j=0;j<entry.length;j++)shocks.push((block.tape.deviations[block.offset+j]-stats.mean)/stats.vol);
  });
  return shocks;
}
function equityPath(shocks,cagr,offset,scale){
  return boundMarketMonths('cp',cagr,shocks.map(function(z){return offset+scale*z;}));
}
function equityParameters(meta){
  var cagr=meta.cagr,sigma=meta.sigma,last=equityCalibration;
  if(last&&last.cagr===cagr&&last.sigma===sigma)return last;
  var shocks=equityShocks(12000,20261219);
  var mean=shocks.reduce(function(s,z){return s+z;},0)/shocks.length;
  var norm=Math.sqrt(12*shocks.reduce(function(s,z){return s+(z-mean)*(z-mean);},0)/shocks.length);
  shocks=shocks.map(function(z){return (z-mean)/norm;});
  var drift=Math.log1p(cagr)/12,offset=drift,scale=sigma;
  for(var i=0;i<10;i++){
    var path=equityPath(shocks,cagr,offset,scale);
    var delta=drift-Math.log1p(seriesCAGR(path)),vol=annualizedVol(path);
    if(Math.abs(delta)<.00001&&Math.abs(vol-sigma)<.0005)break;
    if(!vol)break;
    offset+=delta;
    scale*=sigma/vol;
  }
  return equityCalibration={cagr:cagr,sigma:sigma,offset:offset,scale:scale};
}
function generateEquity(meta,years,seed,fitted){
  if(!meta.sigma)return Array(years*12).fill(Math.expm1(Math.log1p(meta.cagr)/12));
  var p=equityParameters(meta),shocks=equityShocks(years*12,seed);
  var scale=p.scale,best,error=Infinity;
  for(var i=0;i<12;i++){
    var path=equityPath(shocks,meta.cagr,p.offset,scale);
    if(!fitted)return path;
    path=boundFittedMarketPath('cp',fitCAGR(path,meta.cagr),meta.cagr);
    var vol=annualizedVol(path),gap=Math.abs(vol-meta.sigma);
    if(gap<error){error=gap;best=path;}
    if(gap<.001||vol<1e-10)break;
    scale*=Math.min(2,meta.sigma/vol);
  }
  return best;
}
function sampleMarketReturns(key, meta, years, seed){
  var count=years*12, logs=[], drift=Math.log1p(meta.cagr)/12;
  var stats=MARKET_STATS[key], scale=Math.min(meta.sigma,marketSigmaLimit(key))/stats.vol;
  if(!scale)return Array(count).fill(Math.expm1(drift));
  makeMarketBlocks(count,seed).forEach(function(entry){
    var block=entry[key];
    for(var j=0;j<entry.length;j++)logs.push(drift+scale*(block.tape.deviations[block.offset+j]-stats.mean));
  });
  return boundMarketMonths(key,meta.cagr,logs);
}
function boundFittedMarketPath(key, months, cagr){
  // Shrink deviations uniformly around the fitted log mean, preserving the
  // requested CAGR while also bounding windows crossing chart-year boundaries.
  var limits=marketLimits(key,cagr), center=Math.log1p(cagr), drift=center/12;
  var deviations=months.map(function(r){return Math.log1p(r)-drift;});
  var factor=1, rolling=0;
  function constrain(value, midpoint, bounds){
    if(value>0)factor=Math.min(factor,(bounds[1]-midpoint)/value);
    if(value<0)factor=Math.min(factor,(bounds[0]-midpoint)/value);
  }
  deviations.forEach(function(value,i){
    constrain(value,drift,limits.month);
    rolling+=value;
    if(i>=12)rolling-=deviations[i-12];
    if(i>=11)constrain(rolling,center,limits.year);
  });
  return deviations.map(function(value){return Math.expm1(drift+value*factor);});
}
function generateMonthly(key, meta, years, seed, world, forceCAGR){
  if(!isFinite(meta.cagr)||meta.cagr<=-1||!isFinite(meta.sigma)||meta.sigma<0) throw new Error('Tham số lợi suất không hợp lệ.');
  if(key==='cp')return generateEquity(meta,years,seed,forceCAGR!==false);
  if(key==='gold'){
    var history=sampleMarketReturns(key,meta,years,seed);
    if(forceCAGR===false)return history;
    return boundFittedMarketPath(key,fitCAGR(history,meta.cagr),meta.cagr);
  }
  world=world||makeWorld(seed^0x5f5e,years);
  var rnd=mulberry32(seed), out=[], h=1, lastShock=0, smooth=0, pi=world.pi;
  var mu=Math.log(1+meta.cagr)/12, vol=meta.sigma/Math.sqrt(12);
  var volNorm=Math.sqrt((1-pi)*.8*.8+pi*1.8*1.8);
  // Smooth property innovations without forcing a fixed crash year.
  var phi=.65;
  for(var m=0;m<years*12;m++){
    var regime=world.regimes[m], rho=.35;
    var common=world.common[Math.max(0,m-3)];
    var z=rho*common+Math.sqrt(1-rho*rho)*tStudent(rnd,7);
    h=.04+.06*lastShock*lastShock+.90*h;
    // Numerical ceiling prevents a single extreme t draw from destabilizing a century.
    h=Math.min(h,25);
    lastShock=Math.sqrt(h)*z;
    smooth=phi*smooth+Math.sqrt(1-phi*phi)*lastShock;
    var mult=(regime.stress?1.8:.8)/volNorm;
    var shift=vol*(-.30*regime.lag);
    var lr=mu+vol*mult*smooth+shift;
    out.push(lr);
  }
  var bounded=meta.sigma===0?out.map(Math.expm1):boundMarketMonths('land',meta.cagr,out);
  return forceCAGR===false?bounded:boundFittedMarketPath('land',fitCAGR(bounded,meta.cagr),meta.cagr);
}
// Legacy helper retained for diagnostics; production generates monthly paths directly.
function genSeries(cagr,sigma,n,seed,forceCAGR,profile,world){ return annualReturns(generateMonthly((profile&&profile.role)||'cp',{cagr:cagr,sigma:sigma},n,seed,world,forceCAGR)); }
function yearlyToMonthly(years,sigma,seed){
  var rnd=mulberry32(seed||20260908), out=[];
  years.forEach(function(r){
    if(!isFinite(r)||r<=-1) throw new Error('Lợi suất năm phải lớn hơn −100%.');
    var shape=[], mean=0; for(var m=0;m<12;m++){ var z=gauss(rnd); shape.push(z); mean+=z/12; }
    for(var j=0;j<12;j++) out.push(Math.exp(Math.log(1+r)/12+(shape[j]-mean)*(sigma||0)/Math.sqrt(12))-1);
  });
  return out;
}
