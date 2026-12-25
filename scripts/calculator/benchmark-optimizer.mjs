import {readFileSync,writeFileSync} from 'node:fs';
import {Worker,isMainThread,workerData,parentPort} from 'node:worker_threads';
import {withCalculatorModules} from './load-calculator-modules.mjs';
import assert from 'node:assert/strict';

import {builds,waves} from './optimizer-fixtures.mjs';
const strategies = ['rust-ratio','rust-gain','rust-refine','full-greedy','beam'];
const limit = Number(process.env.SP_LIMIT || 320);
const staged = process.env.SP_STAGED === '1';
const paired = process.env.SP_HYBRID === '1';
const deep = !staged && process.env.SP_DEEP === '1';
const timed = process.env.SP_TIMED === '1';
const maxMilliseconds = timed ? (deep ? 30000 : 8000) : 300000;
const output = process.env.SP_OUTPUT || 'optimizer-results.json';
if (isMainThread) {
  const results = [];
  const queue = deep ? [0,1,2,3] : waves.map((_,i)=>i);
  const run = index=>new Promise((resolve,reject)=>{
    const worker = new Worker(new URL(import.meta.url),{workerData:index});
    worker.on('message',row=>{
      console.log(row.build,row.mode,row.round,row.strategy,Math.round(row.dps),row.evaluations ?? row.updates.length,Math.round(row.ms));
      results.push(row);
      writeFileSync(output,JSON.stringify(results,null,2)+'\n');
    });
    worker.on('error',reject);
    worker.on('exit',code=>code ? reject(Error(String(code))) : resolve());
  });
  await Promise.all(Array.from({length:staged ? 4 : timed ? 2 : queue.length},async()=>{
    while(queue.length) await run(queue.shift());
  }));
} else {
  await withCalculatorModules(async ({config,state,entries,loadModule,scenario,helpers})=>{
    const {optimizeUpgrades,optimizeAutomatically,scoreCandidate} = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const wasmModule = await WebAssembly.compile(readFileSync('src/core/calculator/spOptimizer.wasm'));
    const saved = state.createDefaultCalculatorState(config);
    for (const build of (deep ? [workerData===1?'acid':'warp'] : Object.keys(builds))) {
    const units = builds[build].map((key,i)=>{
      const template=config.unitLibrary.find(u=>u.id===key||u.name===key);
      assert(template,key);
      return {...entries.createUnitEntry(template),entryId:String(i),count:i===0?3:1,rank:'X',level:11,armor:500};
    });
    for(const [mode,difficulty,torment,round,xp] of [waves[workerData]]){
      const input = {settings:{...saved.calculatorSettings,gameMode:mode==='ToC'?'Classic':mode,
        tocMode:mode==='ToC',tocFloor:round,round,difficulty,torment,xp,runeSpPercent:5},
        units,jewels:saved.jewels,runeLoadouts:saved.runeLoadouts,buffs:saved.buffState,
        resourceSettings:saved.resourceSettings,sandboxState:saved.sandboxState,
        additionalRuneState:saved.additionalRuneState,baseInvestments:saved.baseInvestments,
        metric:'dps',maxEvaluations:limit,maxMilliseconds};
      if(staged) {
        const started=performance.now();
        const updates=[];
        const resolved=scenario.resolveScenario(input.settings);
        const baseline=scoreCandidate(input,saved.spInvestments,units,config,input.settings,resolved).score.spellInclusiveDps;
        let quickMs,quickDps,high=baseline;
        const result=await optimizeAutomatically({...input,currentInvestments:saved.spInvestments,strategyId:'rust-hybrid'},{
          wasmModule,
          onStage(stage) {
            if(stage==='deep') { quickMs=performance.now()-started; quickDps=high; }
          },
          onUpdate(plan) {
            const totals=helpers.calculateUpgradeTotals(plan.investments,config.UPGRADE_GROUPS);
            assert(totals.totalSpOverall<=plan.budget.availableSp && totals.totalEpOverall<=plan.budget.availableEp);
            const score=scoreCandidate(input,plan.investments,units,config,input.settings,resolved).score;
            assert.equal(plan.armyDps,score.spellInclusiveDps);
            assert(plan.armyDps>=high);
            high=plan.armyDps;
            updates.push({stage:plan.stage,dps:high,ms:performance.now()-started});
          }
        });
        assert.equal(result.status,'supported',result.reason);
        assert.equal(result.armyDps,high);
        assert(high>=quickDps && quickDps>=baseline);
        parentPort.postMessage({build,mode,difficulty,torment,round,xp,strategy:'two-stage',baseline,quickMs,quickDps,
          dps:high,ms:performance.now()-started,reusedScores:result.reusedScores,updates});
        continue;
      }
      const pair = ['rust-refine','rust-hybrid'];
      if ((workerData+Object.keys(builds).indexOf(build))%2) pair.reverse();
      if(paired) await optimizeUpgrades({...input,strategyId:'rust-ratio',maxEvaluations:10},{wasmModule});
      for(const strategyId of (paired ? pair : deep ? ['rust-refine','full-greedy','beam'] : strategies)) {
        const r=await optimizeUpgrades({...input,strategyId},{wasmModule});
        assert.equal(r.status,'supported',JSON.stringify([mode,workerData,r.reason]));
        assert(r.remainingSp>=0 && r.remainingEp>=0 && r.finalScore.spellInclusiveDps>=r.baseScore.spellInclusiveDps);
        parentPort.postMessage({build,units:units.map(u=>u.unitId),mode,difficulty,torment,round,xp,
          strategy:strategyId,base:r.baseScore.spellInclusiveDps,dps:r.finalScore.spellInclusiveDps,
          coverage:r.finalScore.coverage,remainingSp:r.remainingSp,remainingEp:r.remainingEp,
          evaluations:r.evaluations,limit,maxMilliseconds,reason:r.searchLimitReason,bounded:r.bounded,ms:r.elapsedMs});
      }
    }
    }
  });
}
