'use strict';
/* [core/series.js] Cầu nối model ↔ state + kiểm tra rủi ro.
   QUYỀN GHI state (nơi duy nhất ngoài persist.js): state.series, state.seriesV,
   state.seriesSeeds (regenerateSeries).
   ĐỌC: state.simYears/scenarioSeed/seriesSeeds/seriesMeta/infl/birthYear. riskCheck chạy runSim
   với bộ đoạn lịch sử mới mỗi kịch bản và seed chung trong một lượt — không ép CAGR, không đổi state. */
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
var TREND_BAND=0.015;
// Estimate annual growth of real net worth from all monthly observations.
// With nonpositive balances, a log growth rate is undefined. Use the slope
// in real VND/year relative to mean absolute net worth for the whole window.
function trendFit(path,limit){
  var n=Math.min(path.length,limit),start=path.length-n,xy=0,xx=0,scale=0;
  if(n<2)return {rate:0,method:'linear'};
  var positive=true;
  for(var j=start;j<path.length;j++){
    if(path[j]<=0){positive=false;break;}
  }
  var origin=positive?Math.log(path[start]):0;
  for(var i=0;i<n;i++){
    var x=i-(n-1)/2,y=path[start+i];
    xy+=x*(positive?Math.log(y)-origin:y);
    xx+=x*x;
    if(!positive)scale+=Math.abs(y);
  }
  var annual=12*xy/xx;
  return positive?{rate:Math.expm1(annual),method:'log'}:
    {rate:scale?annual/(scale/n):0,method:'linear'};
}
// Use the full horizon even if the capital evaluator only kept the tail.
function trendMonths(totalMonths){
  return Math.max(2,Math.round(totalMonths/5));
}
function trendWindows(path,totalMonths){
  var span=trendMonths(totalMonths==null?path.length:totalMonths);
  var fit=trendFit(path,span);
  // Keep both boundaries inclusive despite floating point roundoff.
  var band=TREND_BAND+1e-12;
  return {falling:fit.rate < -band,rising:fit.rate > band,rate:fit.rate,method:fit.method};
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
function meanAge(sum,n){return n?Math.round(sum/n*10)/10:null;}
function nextRiskSeed(previous){
  var seed=typeof crypto!=='undefined'&&typeof crypto.getRandomValues==='function'
    ? crypto.getRandomValues(new Uint32Array(1))[0] : Math.floor(Math.random()*0x100000000);
  return seed===previous?(seed+1)>>>0:seed;
}

// Preserve the opening mix at liquidation value. Whole chi only, with change in MMF.
function scaledCapital(base,percent){
  var a=base.assets,bid=base.goldPrice*(1-base.goldSpread/100);
  var total=a.mmf+a.tk+a.tp+a.cp+base.goldChi*bid;
  var chi=base.goldChi+Math.floor(base.goldChi*percent/100);
  var assets={mmf:a.mmf,tk:a.tk,tp:a.tp,cp:a.cp};
  ['mmf','tk','tp','cp'].forEach(function(k){assets[k]+=Math.round(a[k]*percent/100);});
  assets.mmf+=Math.round((base.goldChi*percent/100-(chi-base.goldChi))*bid);
  var value=assets.mmf+assets.tk+assets.tp+assets.cp+chi*bid;
  return {percent:percent,assets:assets,goldChi:chi,total:value,extra:value-total};
}

// A batch evaluator owns its market paths and forecast for one immutable risk run.
// Keep the same indices on each worker, even when we reorder paths after a trial.
function capitalEvaluator(withBhxh,seed){
  var base=state,paths=[],forecast=investmentForecast(withBhxh);
  return function(plan,indices){
    var saved=state;
    state=plan?Object.assign({},base,{assets:plan.assets,goldChi:plan.goldChi}):base;
    try{
      return indices.map(function(idx){
        var sr=paths[idx]||(paths[idx]=riskScenarioSeries(base.seriesMeta,base.simYears,seed,idx));
        if(!plan)return riskOutcome(withBhxh,sr);
        var trace=[],sim=runSim(withBhxh,{compact:true,
          trace:trace,series:sr,capitalForecast:forecast});
        if(sim.firstShort>=0)return 0;
        var trend=trendWindows(trace.map(function(m){return m.net;}),base.simYears*12);
        return trend.falling?1:trend.rising?3:2;
      });
    }finally{state=saved;}
  };
}

// The same search drives synchronous tests and the browser worker pool.
function capitalSearch(report,withBhxh,seed,progress){
  var search=capitalTrials(report,progress),step=search.next();
  if(step.done)return step.value;
  var evaluate=capitalEvaluator(withBhxh,seed);
  while(!step.done)step=search.next(evaluate(step.value.plan,step.value.indices));
  return step.value;
}
var CAPITAL_MAX_EXTRA=(100-1)*100;
function* capitalTrials(report,progress){
  var base=state,d=report.detail,n=report.n,initial=scaledCapital(base,0);
  var levels=[70,80,90].map(function(rate){
    return {rate:rate,goals:[null,null,null]};
  });
  var order=Array.from({length:n},function(_,i){return i;}),tested=new Set();
  var ranks=new Array(n).fill(0);
  function record(plan,counts){
    tested.add(plan.percent);
    levels.forEach(function(level){
      counts.forEach(function(count,k){
        var old=level.goals[k];
        if(count*100>=level.rate*n&&(!old||old.percent>plan.percent))level.goals[k]=plan;
      });
    });
  }
  record(initial,[n-d.affected,n-d.affected-d.declining,d.rising]);
  var phase='Tìm khoảng vốn';
  // Estimate the remaining trials for the progress display only. Each
  // refinement halves the distance to the previous tested capital level.
  var coarseLeft=0;
  function estimatedTrials(){
    var remaining=coarseLeft;
    levels.forEach(function(level){
      level.goals.forEach(function(goal){
        if(!goal){
          // An unreached goal needs refinement only if a later probe succeeds.
          remaining+=Math.min(3,coarseLeft/4);
          return;
        }
        var lower=0;
        tested.forEach(function(x){if(x<goal.percent)lower=Math.max(lower,x);});
        remaining+=Math.ceil(Math.log2(Math.max(1,goal.percent-lower)));
      });
    });
    return Math.max(1,remaining);
  }
  function* trial(p){
    if(tested.has(p))return;
    var plan=scaledCapital(base,p),counts=[0,0,0];
    // A candidate is settled once every cell it could improve is either
    // already reached or impossible even if all remaining paths pass.
    var pending=[];
    levels.forEach(function(l){
      l.goals.forEach(function(g,k){
        if(!g||g.percent>p)pending.push({goal:k,need:Math.ceil(l.rate*n/100)});
      });
    });
    if(!pending.length)return;
    if(progress)progress(p,0,phase,estimatedTrials());
    for(var j=0;j<n;){
      var size=250;
      if(j+size>=n){
        var needed=Math.max(...pending.map(function(t){return t.need-counts[t.goal];}));
        size=Math.min(size,needed);
      }
      var indices=order.slice(j,j+size);
      var batch=yield {plan:plan,indices:indices};
      for(var b=0;b<batch.length;b++){
        var rank=batch[b];
        ranks[indices[b]]=rank;
        for(var k=0;k<rank;k++)counts[k]++;
      }
      j+=indices.length;
      pending=pending.filter(function(t){
        var c=counts[t.goal];
        return c<t.need&&c+n-j>=t.need;
      });
      if(!pending.length)break;
      if(progress&&size>1)progress(p,j,phase);
    }
    record(plan,counts);
    order.sort(function(a,b){return ranks[a]-ranks[b];});
  }
  if(initial.total>0&&!levels[levels.length-1].goals[2]){
    // Share coarse probes and refine each first observed crossing to one percentage point.
    var limit=CAPITAL_MAX_EXTRA;
    while(limit>0){
      var candidate=scaledCapital(base,limit);
      if(candidate.goldChi<=1e9&&Object.values(candidate.assets).every(function(v){return v<=1e16;}))break;
      limit--;
    }
    var grid=[1,2,4,8,16,32,64,128,256,512,1000,2000,4000,4900,7400].filter(function(p){return p<limit;});
    if(limit)grid.push(limit);
    for(var p of grid){
      coarseLeft=grid.length-grid.indexOf(p);
      yield* trial(p);
      if(levels[levels.length-1].goals[2])break;
    }
    coarseLeft=0;
    phase='Thu hẹp khoảng vốn cho các mốc 70–90%';
    for(var level of levels){
      for(var k=0;k<3;k++){
        var g=level.goals[k];
        if(!g||!g.percent)continue;
        var low=Math.max(...Array.from(tested).filter(function(x){return x<g.percent;}));
        while(level.goals[k].percent-low>1){
          var mid=Math.floor((low+level.goals[k].percent)/2);
          yield* trial(mid);
          if(level.goals[k].percent>mid)low=mid;
        }
      }
    }
  }
  var result={initial:initial.total,levels:levels};
  if(limit<CAPITAL_MAX_EXTRA)result.limit=limit;
  return result;
}

// Keep only the data needed for the base report when returning from a worker.
function riskOutcome(withBhxh,series){
  var trace=[],sim=runSim(withBhxh,{series:series,compact:true,trace:trace});
  var path=trace.map(function(m){return m.net;}),failed=sim.firstShort>=0,trend=trendWindows(path);
  return {liquid:sim.years[sim.years.length-1].end.liquid,retireIdx:sim.retireIdx,
    firstShort:sim.firstShort,firstEmergencySale:sim.firstEmergencySale,realRequired:sim.realRequired,
    realShortfall:sim.realShortfall,shortMonths:sim.shortMonths,longestShort:sim.longestShort,
    rising:trend.rising,falling:trend.falling,
    start:failed||trend.falling?declineStart(path,failed?sim.firstShort-NOW+1:path.length):null};
}
function riskCheck(nRuns,withBhxh,seed,progress,outcomes){
  nRuns=nRuns||1000;withBhxh=withBhxh!==false;
  seed=(seed==null?nextRiskSeed():seed)>>>0;
  var liq=[], ages=[], shortTot=0, disc=Math.pow(1+state.infl/100,state.simYears);
  var ratios=0,durations=0,runs=0,retire;
  var declining=0,rising=0;
  var onset=[0,0],observed=[0,0],outAge=0;
  var d={soldToCover:0,soldAndShort:0,soon:0,beforeRetire:0,earlyRetire:0,later:0};
  for(var i=0;i<nRuns;i++){
    var sim=outcomes?outcomes[i]:riskOutcome(withBhxh,riskScenarioSeries(state.seriesMeta,state.simYears,seed,i));
    var failed=sim.firstShort>=0,group=failed?1:0;
    if(!failed&&sim.rising)rising++;
    if(failed||sim.falling){
      if(!failed)declining++;
      else outAge+=ageAt(sim.firstShort);
      var start=sim.start;
      if(start!=null){onset[group]+=ageAt(NOW+start);observed[group]++;}
    }
    if(progress&&(i+1)%100===0)progress(0,i+1);
    liq.push(sim.liquid/disc);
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
  d.riskSale=true;
  d.declining=declining;
  d.rising=rising;
  d.steady=nRuns-ages.length-declining-rising;
  d.declineAge=meanAge(onset[0],observed[0]);
  d.beforeGapAge=meanAge(onset[1],observed[1]);
  d.onsetCounts=observed;
  d.emptyAge=meanAge(outAge,ages.length);
  return {detail:d,n:nRuns,p10:quantile(.1),p50:quantile(.5),p90:quantile(.9),runOutRate:ages.length/nRuns,medianRunOutAge:ages.length?(ages[Math.floor((ages.length-1)/2)]+ages[Math.floor(ages.length/2)])/2:null,avgShortfall:shortTot/Math.max(1,ages.length)};
}
