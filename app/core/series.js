'use strict';
/* [core/series.js] Cầu nối model ↔ state + kiểm tra rủi ro.
   QUYỀN GHI state (nơi duy nhất ngoài persist.js): state.series, state.seriesV,
   state.seriesSeeds (regenerateSeries).
   ĐỌC: state.simYears/scenarioSeed/seriesSeeds/seriesMeta/infl/birthYear. riskCheck chạy runSim
   với bộ đoạn lịch sử mới mỗi kịch bản và seed mới mỗi lượt — không ép CAGR, không đổi state. */
function ensureSeries(){
  if(!Number.isInteger(state.simYears)||state.simYears<1||state.simYears>100) return;
  var count=state.simYears*12, world=makeWorld(state.scenarioSeed,state.simYears);
  SERIES_KEYS.forEach(function(key){
    var arr=state.series[key]||[], meta=state.seriesMeta[key];
    if(!isFinite(meta.cagr)||meta.cagr<-.65||meta.cagr>.8||!isFinite(meta.sigma)||meta.sigma<0||meta.sigma>.8) return;
    if(!arr.length) state.series[key]=generateMonthly(key,meta,state.simYears,state.seriesSeeds[key],world,true);
    else if(arr.length!==count){
      // Preserve hidden months, including hand edits, across resizing and profile reloads.
      var full=arr.concat((state.series.tail||{})[key]||[]);
      if(full.length<count){
        var added=generateMonthly(key,meta,state.simYears,state.seriesSeeds[key],world,false);
        full=full.concat(added.slice(full.length));
      }
      state.series[key]=full.slice(0,count);
      saveSeriesTail(key,full.slice(count));
    }
  });
  state.seriesV=MODEL_VERSION;
}
function saveSeriesTail(key,tail){
  var series=state.series;
  if(tail.length){
    if(!series.tail)series.tail={};
    series.tail[key]=tail;
  }else if(series.tail){
    delete series.tail[key];
    if(!Object.keys(series.tail).length)delete series.tail;
  }
}
function regenerateSeries(key, newSeed){
  if(newSeed) state.seriesSeeds[key]=Math.floor(Math.random()*0x7fffffff);
  state.series[key]=generateMonthly(key,state.seriesMeta[key],state.simYears,state.seriesSeeds[key],makeWorld(state.scenarioSeed,state.simYears),true);
  saveSeriesTail(key,[]);
}
function riskScenarioSeries(metas, years, seed, index){
  var marketSeed=(770900+seed+index*7)>>>0;
  var landSeed=(777003+seed+index*3)>>>0;
  // Equity and gold share block dates when their histories overlap.
  return {
    cp:generateMonthly('cp',metas.cp,years,marketSeed,null,false),
    gold:generateMonthly('gold',metas.gold,years,marketSeed,null,false),
    land:generateMonthly('land',metas.land,years,landSeed,makeWorld(marketSeed,years),false)
  };
}
// OLS slope in real VND/year. Mean absolute net worth keeps the scale positive
// even when a path crosses zero. Center time to eliminate the intercept.
function trendFit(path,limit){
  var n=Math.min(path.length,limit),xy=0,xx=0,scale=0;
  for(var i=0;i<n;i++){
    var x=i-(n-1)/2,y=path[path.length-n+i];
    xy+=x*y;
    xx+=x*x;
    scale+=Math.abs(y);
  }
  return {annual:xx?12*xy/xx:0,scale:n?scale/n:0};
}
function trendWindows(path,tolerance){
  var long=trendFit(path,60),recent=trendFit(path,12);
  var band=tolerance||{long:long.scale*.01,recent:recent.scale*.01};
  // A material reversal in the last year means the direction is uncertain.
  function direction(slope,threshold){
    return Math.abs(slope)<=threshold*(1+1e-10)?0:Math.sign(slope);
  }
  var a=direction(long.annual,band.long),b=direction(recent.annual,band.recent);
  return {falling:a<0&&b<=0,rising:a>0&&b>=0,change:long.annual,tolerance:band};
}
// Locate the last peak of the smoothed path leading into the decline or first gap.
function declineStart(path,end){
  if(end<2)return null;
  end=Math.min(end,path.length);
  var w=Math.min(12,Math.max(1,Math.floor(end/3))),sum=0;
  var peak=-Infinity,idx=0,last;
  // Walk back only to the most recent peak, ignoring rebounds smaller than 5%.
  for(var i=end-1;i>=0;i--){
    sum+=path[i];
    if(i+w<end)sum-=path[i+w];
    if(i+w>end)continue;
    var mean=sum/w;
    if(last==null)last=mean;
    if(mean>peak){peak=mean;idx=i+w-1;}
    else if(peak-mean>Math.max(1,Math.abs(peak)*.05))break;
  }
  return peak-last>Math.max(1,Math.abs(peak)*.02)?idx:null;
}
function reserveFactors(count){
  var real=[],nominal=[];
  for(var i=1;i<=count;i++){
    var value=Math.pow(1+state.rates.tk/100,i/12);
    nominal.push(value);
    real.push(value/Math.pow(1+state.infl/100,i/12));
  }
  return {real:real,nominal:nominal,change:trendWindows(real).change};
}
// The reserve is isolated from rebalancing. Each missing dong is drawn at month end.
// With starting capital K, real net worth at t = base[t] + (K - drawsPV[t])*real[t].
function reservePlan(trace,factors){
  var cash=0,base=trace.map(function(m,i){
    cash+=m.gap/factors.nominal[i];
    return m.net-cash*factors.real[i];
  });
  // Keep the original materiality threshold: simply adding idle cash must not hide a fall.
  var original=trendWindows(trace.map(function(m){return m.net;})),tolerance=original.tolerance;
  function check(k){return trendWindows(base.map(function(x,i){return x+k*factors.real[i];}),tolerance);}
  var amount=Math.ceil(cash),t=check(amount);
  if(t.falling){
    if(factors.change<=1e-12)amount=null;
    else{
      // A positive real yield improves every comparison. Bracket at a flat regression line,
      // then find the smallest whole-dong reserve that clears the trend test.
      var lo=amount,hi=amount+Math.ceil(-t.change/factors.change);
      if(!Number.isSafeInteger(hi)||check(hi).falling)amount=null;
      else{
        while(hi-lo>1){
          var mid=lo+Math.floor((hi-lo)/2);
          if(check(mid).falling)lo=mid;
          else hi=mid;
        }
        amount=hi;
      }
    }
  }
  return {cash:Math.ceil(cash),amount:amount,check:check,original:original};
}
function meanAge(sum,n){return n?Math.round(sum/n*10)/10:null;}
function riskCheck(nRuns,withBhxh,seed){
  nRuns=nRuns||1000; withBhxh=withBhxh!==false;
  // Mỗi lượt người dùng chạy lấy seed mới. Seed tường minh chỉ phục vụ kiểm thử tái lập;
  // seed 0 dùng để đối chiếu phiên bản mô hình hiện hành trong golden.
  if(seed===undefined||seed===null){
    seed=typeof crypto!=='undefined'&&typeof crypto.getRandomValues==='function'
      ? crypto.getRandomValues(new Uint32Array(1))[0]
      : Math.floor(Math.random()*0x100000000);
  }
  seed=seed>>>0;
  var liq=[], ages=[], shortTot=0, disc=Math.pow(1+state.infl/100,state.simYears);
  var ratios=0,durations=0,runs=0,retire;
  var factors=reserveFactors(state.simYears*12),plans=[],declining=0,rising=0;
  var onset=[0,0],observed=[0,0],outAge=0;
  var riskSale=state.riskSellEarly!==false;
  var d={soldToCover:0,soldAndShort:0,soon:0,beforeRetire:0,earlyRetire:0,later:0};
  for(var i=0;i<nRuns;i++){
    var sr=riskScenarioSeries(state.seriesMeta,state.simYears,seed,i);
    var trace=[],options={series:sr,compact:true,riskSale:riskSale,trace:trace};
    var sim=runSim(withBhxh,options), last=sim.years[sim.years.length-1];
    var path=trace.map(function(m){return m.net;});
    var failed=sim.firstShort>=0,group=failed?1:0;
    var trend=trendWindows(path);
    if(!failed&&trend.rising)rising++;
    if(failed||trend.falling){
      if(!failed)declining++;
      else outAge+=ageAt(sim.firstShort);
      var start=declineStart(path,failed?sim.firstShort-NOW+1:path.length);
      if(start!=null){onset[group]+=ageAt(NOW+start);observed[group]++;}
    }
    if(failed&&state.debts.length){
      // Paying a missed instalment changes the balance and later instalments.
      options.coverGaps=true;options.trace=[];
      runSim(withBhxh,options);
    }
    plans.push(reservePlan(options.trace,factors));
    liq.push(last.end.liquid/disc);
    retire=sim.retireIdx;
    if(sim.firstShort<0){
      if(sim.firstEmergencySale>=0)d.soldToCover++;
      continue;
    }
    if(sim.firstEmergencySale>=0)d.soldAndShort++;
    if(sim.firstShort<NOW+60)d.soon++;
    if(sim.firstShort<retire)d.beforeRetire++;
    else if(sim.firstShort<retire+120)d.earlyRetire++;
    else d.later++;
    ages.push(Math.floor(sim.firstShort/12)-state.birthYear);
    shortTot+=sim.realShortfall;
    ratios+=sim.realRequired>0?sim.realShortfall/sim.realRequired:0;
    durations+=sim.shortMonths;
    runs+=sim.longestShort;
  }
  liq.sort(function(a,b){return a-b;}); ages.sort(function(a,b){return a-b;});
  function quantile(p){var x=p*(liq.length-1), i=Math.floor(x);return liq[i]+(liq[Math.min(i+1,liq.length-1)]-liq[i])*(x-i);}
  var affected=Math.max(1,ages.length);
  d.affected=ages.length;
  d.avgShare=ratios/affected;
  d.avgMonths=durations/affected;
  d.avgLongest=runs/affected;
  d.retire=retire;
  d.riskSale=riskSale;
  d.declining=declining;
  d.rising=rising;
  d.steady=nRuns-ages.length-declining-rising;
  d.declineAge=meanAge(onset[0],observed[0]);
  d.beforeGapAge=meanAge(onset[1],observed[1]);
  d.onsetCounts=observed;
  d.emptyAge=meanAge(outAge,ages.length);
  d.cashMax=0;d.reserveMax=0;d.reserveMean=0;
  plans.forEach(function(p){
    d.cashMax=Math.max(d.cashMax,p.cash);
    if(p.amount==null){d.reserveMax=null;d.reserveMean=null;}
    else if(d.reserveMax!=null){
      if(p.amount>d.reserveMax){
        d.reserveMax=p.amount;
        d.limitingLoss=p.original.falling?-p.original.change:null;
      }
      d.reserveMean+=p.amount/nRuns;
    }
  });
  // Check the same amount on every path, including those that originally had no gap.
  if(d.reserveMax!=null&&plans.some(function(p){return p.check(d.reserveMax).falling;}))d.reserveMax=null;
  return {detail:d,n:nRuns,p10:quantile(.1),p50:quantile(.5),p90:quantile(.9),runOutRate:ages.length/nRuns,medianRunOutAge:ages.length?(ages[Math.floor((ages.length-1)/2)]+ages[Math.floor(ages.length/2)])/2:null,avgShortfall:shortTot/Math.max(1,ages.length)};
}
