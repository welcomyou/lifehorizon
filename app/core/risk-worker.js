'use strict';
// One coordinator plus up to seven helpers. Each helper owns a fixed shard
// of the scenario seeds. Keep market paths in that worker across trials.
var evaluateBatch;
function initialize(data){
  importScripts.apply(self,data.sources);
  state=data.plan;
  setNow(state.startMonth);
  evaluateBatch=capitalEvaluator(true,data.seed);
}
function helper(data){
  var worker=new Worker(self.location.href);
  worker.postMessage(Object.assign({},data,{helper:true}));
  return {
    run:function(plan,indices){
      return new Promise(function(resolve,reject){
        worker.onerror=reject;
        worker.onmessage=function(e){
          if(e.data.error)reject(new Error(e.data.error));
          else resolve(e.data.ranks);
        };
        worker.postMessage({plan:plan,indices:indices});
      });
    },
    stop:function(){worker.terminate();}
  };
}
async function searchInPool(data,progress){
  var pool=[];
  function close(){pool.forEach(function(h){h.stop();});pool=[];}
  try{
    var cores=navigator.hardwareConcurrency||2;
    var limit=Math.min(8,Math.max(1,cores-1));
    if(typeof Worker!=='undefined'){
      try{for(var i=1;i<limit;i++)pool.push(helper(data));}catch(err){close();}
    }
    async function batch(plan,indices){
      if(pool.length&&indices.length>1){
        var shards=Array.from({length:pool.length+1},function(){return [];});
        indices.forEach(function(idx){shards[idx%shards.length].push(idx);});
        try{
          var pending=pool.map(function(h,i){return h.run(plan,shards[i+1]);});
          var local=evaluateBatch(plan,shards[0]);
          var results=[local].concat(await Promise.all(pending));
          var byIndex=[];
          shards.forEach(function(ids,i){
            ids.forEach(function(idx,j){byIndex[idx]=results[i][j];});
          });
          return indices.map(function(idx){return byIndex[idx];});
        }catch(err){
          // A browser may disallow nested workers. Retry the same batch locally.
          close();
        }
      }
      return evaluateBatch(plan,indices);
    }
    var outcomes=[];
    for(var start=0;start<1000;start+=100){
      var ids=Array.from({length:100},function(_,i){return start+i;});
      outcomes.push(...await batch(null,ids));
      progress(0,outcomes.length);
    }
    var report=riskCheck(1000,true,data.seed,null,outcomes);
    self.postMessage({base:report,percent:0,count:1000});
    var search=capitalTrials(report,progress),step=search.next();
    while(!step.done){
      var job=step.value;
      step=search.next(await batch(job.plan,job.indices));
    }
    report.detail.capital=step.value;
    return report;
  }finally{close();}
}
self.onmessage=async function(e){
  try{
    var data=e.data;
    if(data.indices){
      self.postMessage({ranks:evaluateBatch(data.plan,data.indices)});
      return;
    }
    initialize(data);
    if(data.helper)return;
    function progress(percent,count,phase,remaining){
      self.postMessage({percent:percent,count:count,phase:phase,remaining:remaining});
    }
    var report=await searchInPool(data,progress);
    self.postMessage({report:report});
  }catch(err){self.postMessage({error:err.message});}
};
