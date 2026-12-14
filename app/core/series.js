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
// Thang tham khảo của LifeHorizon. Hàng theo tần suất, cột theo hậu quả.
var RISK_LEVELS=[
  [0,0,1,2],
  [0,1,2,3],
  [1,2,3,3],
  [2,3,3,4],
  [2,3,4,4]
];
function riskGrade(rate,share,months){
  var frequency=rate<.1?0:rate<.3?1:rate<.5?2:rate<.8?3:4;
  var magnitude=share<.05?0:share<.15?1:share<=.30?2:3;
  var duration=months<12?0:months<36?1:months<=120?2:3;
  return RISK_LEVELS[frequency][Math.max(magnitude,duration)];
}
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
  var d={soldToCover:0,soldAndShort:0,soon:0,beforeRetire:0,earlyRetire:0,later:0};
  for(var i=0;i<nRuns;i++){
    var sr=riskScenarioSeries(state.seriesMeta,state.simYears,seed,i);
    var sim=runSim(withBhxh,{series:sr,compact:true}), last=sim.years[sim.years.length-1];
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
  d.level=riskGrade(ages.length/nRuns,d.avgShare,d.avgMonths);
  return {detail:d,n:nRuns,p10:quantile(.1),p50:quantile(.5),p90:quantile(.9),runOutRate:ages.length/nRuns,medianRunOutAge:ages.length?(ages[Math.floor((ages.length-1)/2)]+ages[Math.floor(ages.length/2)])/2:null,avgShortfall:shortTot/Math.max(1,ages.length)};
}
