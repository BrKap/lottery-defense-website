// Independent search, shared SC2_FIXED_4096 scorer. Integer level costs,
// expected spell DPS and ledger totals keep the calculator's native units.
import assert from 'node:assert/strict';
import {builds} from './optimizer-fixtures.mjs';
import {readFileSync} from 'node:fs';
import {withCalculatorModules} from './load-calculator-modules.mjs';

await withCalculatorModules(async ({config,state,entries,helpers,scenario,loadModule})=>{
  const {optimizeUpgrades,scoreCandidate}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
  const wasmModule=await WebAssembly.compile(readFileSync('src/core/calculator/spOptimizer.wasm'));
  const saved=state.createDefaultCalculatorState(config);
  const small = process.argv.includes('--small');
  const build = small ? process.argv[process.argv.indexOf('--small')+1] ?? 'warp' : 'warp';
  const units=builds[build].map((id,i)=>({
    ...entries.createUnitEntry(config.unitLibrary.find(u=>u.id===id||u.name===id)),
    entryId:String(i),count:i===0?3:1,rank:'X',level:11,armor:500,
  }));
  const groups=config.UPGRADE_GROUPS;
  const upgrades=groups.flatMap(g=>g.upgrades.map(u=>({g,u})))
    .filter(({g,u})=>['SP','EP'].includes(g.currency) && u.id!=='sp-bank' &&
      helpers.getTotalUpgradePrice(u,1)!=null);
  for (const exact of (small ? [true] : process.argv.includes('--large') ? [false] : [true,false])) {
    const settings={...saved.calculatorSettings,difficulty:'The Final',torment:7,round:270,
      xp:exact?0:10000000,runeSpPercent:5};
    const input={settings,units,jewels:saved.jewels,runeLoadouts:saved.runeLoadouts,
      buffs:saved.buffState,resourceSettings:saved.resourceSettings,sandboxState:saved.sandboxState,
      additionalRuneState:saved.additionalRuneState,baseInvestments:saved.baseInvestments,
      metric:'dps',strategyId:'rust-refine',maxEvaluations:3500,maxMilliseconds:300000,
      ...(exact?{availableSp:250,availableEp:1,settings:{...settings,startingSp:250,startingEp:1}}:{})};
    const r=await optimizeUpgrades(input,{wasmModule});
    assert.equal(r.status,'supported',r.reason);
    assert(!r.bounded);
    const resolved=scenario.resolveScenario(input.settings);
    const budget={SP:r.budget.availableSp,EP:r.budget.availableEp};
    const current=structuredClone(r.investments);
    const level=({g,u})=>current[g.id][u.id];
    const set=({g,u},n)=>{current[g.id][u.id]=n;};
    const score=()=>scoreCandidate(input,current,units,config,input.settings,resolved).score.spellInclusiveDps;
    const initial=score();
    assert.equal(initial,r.finalScore.spellInclusiveDps);
    let best=initial,plan=structuredClone(current),tested=0;
    // Reuse each independent battle score for all budgets that can buy it.
    const cases = [100,150,200,250].flatMap(sp=>[0,1].map(ep=>({sp,ep,plans:0,optimum:0})));
    function check() {
      const totals=helpers.calculateUpgradeTotals(current,groups);
      if(totals.totalSpOverall>budget.SP || totals.totalEpOverall>budget.EP) return;
      assert(!totals.unknownCostUpgrades.length);
      const dps=score();
      assert(Number.isFinite(dps));
      tested++;
      if(small) for(const row of cases) {
        if(totals.totalSpOverall<=row.sp && totals.totalEpOverall<=row.ep) {
          row.plans++;
          row.optimum=Math.max(row.optimum,dps);
        }
      }
      if(dps>best){best=dps;plan=structuredClone(current);}
    }
    if(exact){
      assert.deepEqual(budget,{SP:250,EP:1});
      const choices=upgrades.map(item=>{
        const costs=[];
        for(let n=0;n<=item.u.maxInvestments;n++){
          const cost=helpers.getTotalUpgradePrice(item.u,n);
          assert(Number.isSafeInteger(cost) && cost>=0);
          if(cost<=budget[item.g.currency]) costs.push([n,cost]);
        }
        return {item,costs};
      }).filter(row=>row.costs.length>1);
      for(const item of upgrades) set(item,0);
      function enumerate(index,remaining) {
        if(index===choices.length) return check();
        const {item,costs}=choices[index],currency=item.g.currency;
        for(const [n,price] of costs) {
          if(price>remaining[currency]) continue;
          set(item,n);
          enumerate(index+1,{...remaining,[currency]:remaining[currency]-price});
        }
      }
      enumerate(0,budget);
      if(small) {
        for(const row of cases) {
          for(const strategyId of ['rust-refine','rust-hybrid']) {
            const run=await optimizeUpgrades({...input,strategyId,availableSp:row.sp,availableEp:row.ep},{wasmModule});
            assert.equal(run.status,'supported',run.reason);
            assert.equal(run.schedule[0].availableSp,row.sp);
            assert.equal(run.schedule[0].availableEp,row.ep);
            assert(!run.bounded && run.remainingSp>=0 && run.remainingEp>=0);
            const dps=run.finalScore.spellInclusiveDps;
            assert(dps<=row.optimum+1e-7);
            row[strategyId]={dps,ms:run.elapsedMs,evaluations:run.evaluations};
          }
          console.log(JSON.stringify({build,...row}));
          assert(Math.abs(row['rust-hybrid'].dps-row.optimum)<1e-7);
        }
        continue;
      }
    } else {
      // All single additions and one-level exchanges within each currency.
      for(const sell of [null,...upgrades.filter(item=>level(item)>0)]) {
        if(sell) set(sell,level(sell)-1);
        for(const buy of upgrades) {
          if(sell && (sell===buy || sell.g.currency!==buy.g.currency)) continue;
          if(level(buy)>=buy.u.maxInvestments) continue;
          set(buy,level(buy)+1);
          check();
          set(buy,level(buy)-1);
        }
        if(sell) set(sell,level(sell)+1);
      }
    }
    if(!exact) {
      console.log(JSON.stringify({singleLevel:true,tested,initial,best}));
      // A larger refund can fund several levels at once. Search from the
      // original plan each time, keeping the bank and the other currency fixed.
      const active=upgrades.filter(item=>level(item)>0);
      for(const sell of active) {
        const start=level(sell);
        const remaining=sell.g.currency==='SP'?r.remainingSp:r.remainingEp;
        for (const amount of new Set([2,3,5,10,Math.ceil(start/3)])) {
          if(amount>start || amount<2) continue;
          set(sell,start-amount);
          const available=remaining+helpers.getIncrementalUpgradePrice(sell.u,start-amount,amount);
          for(const buy of active) {
            if(buy===sell || buy.g.currency!==sell.g.currency) continue;
            const base=level(buy);
            let low=base,high=buy.u.maxInvestments;
            while(low<high) {
              const mid=Math.ceil((low+high)/2);
              if(helpers.getIncrementalUpgradePrice(buy.u,base,mid-base)<=available) low=mid;
              else high=mid-1;
            }
            if(low===base) continue;
            set(buy,low);
            check();
            set(buy,base);
          }
          set(sell,start);
        }
      }
    }
    const changes=upgrades.flatMap(({g,u})=>{
      const from=r.investments[g.id][u.id],to=plan[g.id][u.id];
      return from===to?[]:[{group:g.id,id:u.id,from,to}];
    });
    console.log(JSON.stringify({exact,budget,tested,initial,best,changes}));
  }
});
