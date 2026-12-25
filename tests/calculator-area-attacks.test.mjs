import test from 'node:test';
import assert from 'node:assert/strict';
import {withCalculatorModules} from '../scripts/calculator/load-calculator-modules.mjs';
const near=(a,b)=>assert(Math.abs(a-b)<Math.max(1e-8,Math.abs(b)*1e-10),`${a} != ${b}`);

test('automatic splash defaults respond to crowding without circular feedback or replacing manual counts',async()=>withCalculatorModules(async({config,state,scenario,loadModule})=>{
  const {calculateSplashSpread,automaticSplashTargets}=await loadModule('/src/core/calculator/areaDamageCalculation.js');
  const {calculateArmyDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
  const normal=scenario.calculateScenario({gameMode:'Classic',round:180,difficulty:'Normal',torment:0},{shieldReduction:100});
  const model=config.unitLibrary.find(u=>u.id==='archon').nativeWeapon;
  const crowded=calculateSplashSpread(normal,normal.requiredDps,true);
  const bounce=config.unitLibrary.find(u=>u.id==='xelnaga-kerrigan').nativeWeapon;
  const report={};
  const [hits]=automaticSplashTargets(bounce,crowded,1,report);
  assert.deepEqual([hits],automaticSplashTargets(bounce,crowded));
  assert.equal(report.hops.length,4);
  assert.equal(report.radius,6);
  assert.equal(report.hops.reduce((n,h)=>n+h.reach,0),hits);
  assert.equal(crowded.exposure.seconds,normal.enemy.seconds);
  for(const [i,h] of report.hops.entries()){
    assert.equal(h.available,Math.max(0,crowded.otherEnemies-i));
    assert.equal(h.reach,(report.hops[i-1]?.reach??1)*h.findsTarget);
  }
  const sparse=calculateSplashSpread(normal,normal.requiredDps*10);
  assert.equal(crowded.crowding,1);assert.equal(sparse.crowding,.1);
  const targets=automaticSplashTargets(model,crowded), fewer=automaticSplashTargets(model,sparse);
  assert(targets.every((n,i)=>n>=0 && n>fewer[i]));
  assert(targets.reduce((n,v)=>n+v,0)<=crowded.otherEnemies);
  assert.deepEqual(automaticSplashTargets(model,{...crowded,otherEnemies:0}),[0,0,0]);
  assert.equal(automaticSplashTargets({...model,areaShape:'sweep'},crowded),null);
  const profile={combatStats:{stats:{acceleration:1,critChance:0},statApplications:[],gpCountThreshold:0}};
  const unit={unitId:'archon',entryId:'auto',count:3,rank:'B',level:0,lb:0,armor:0,jewel:'none',splashMode:'auto',splashTargets:[]};
  const context={config,profile,scenario:normal,jewels:[],penetrationEnabled:false};
  const auto=calculateArmyDamage([unit],context);
  const primary=calculateArmyDamage([{...unit,splashMode:'manual'}],context);
  assert.equal(auto.incomplete,false);assert(auto.ordinaryDps>primary.ordinaryDps);
  assert.equal(auto.areaEstimate.baselineDps,primary.ordinaryDps);
  assert.equal(auto.entries[0].details.areaDamage.mode,'auto');
  const pressure={...normal,exposureDps:primary.ordinaryDps*.4};
  const atUptime=(primaryUptimePercent,splashUnit=unit)=>calculateArmyDamage([splashUnit],
    {...context,scenario:pressure,settings:{primaryUptimePercent}});
  const full=atUptime(100),half=atUptime(50),idle=atUptime(0);
  assert.equal(full.areaEstimate.crowding,.4);
  assert.equal(half.areaEstimate.crowding,.8);
  assert.equal(idle.areaEstimate.crowding,1);
  assert.equal(half.areaEstimate.baselineDps,primary.ordinaryDps*.5);
  assert(half.entries[0].details.areaDamage.extraTargets>full.entries[0].details.areaDamage.extraTargets);
  const fixedTargets={...unit,splashMode:'manual',splashTargets:[1,2,3]};
  assert.equal(atUptime(50,fixedTargets).ordinaryDps,atUptime(100,fixedTargets).ordinaryDps);
  const manual=calculateArmyDamage([{...unit,splashMode:'manual',splashTargets:[1,2,3]}],context);
  assert.deepEqual(manual.entries[0].details.areaDamage.rings.map(r=>r.targets),[1,2,3]);
  const saved=state.createDefaultCalculatorState(config);
  saved.units=[{...unit,splashMode:undefined,splashTargets:[1]}];
  assert.equal(state.normalizeCalculatorState(saved,config).state.units[0].splashMode,'manual');
  saved.units=[{...unit,splashMode:undefined}];
  assert.equal(state.normalizeCalculatorState(saved,config).state.units[0].splashMode,'auto');
}));


test('automatic capped searches average individual casts instead of capping a mean',async()=>withCalculatorModules(async({config,loadModule})=>{
 const {expectedCappedTargets,automaticSplashTargets,calculateAreaDamage}=await loadModule('/src/core/calculator/areaDamageCalculation.js');
 // Four independent possible extras, each with 50% occupancy: exact 16 outcomes.
 for (const cap of [0,1,2,3,4,Infinity]) {
   const exact=Array.from({length:16},(_,mask)=>Math.min(cap,mask.toString(2).replaceAll('0','').length)).reduce((a,b)=>a+b,0)/16;
   near(expectedCappedTargets(4,.5,cap),exact);
 }
 near(expectedCappedTargets(4,.5,1),15/16);
 assert(expectedCappedTargets(4,.5,1)<Math.min(4*.5,1));
 near(expectedCappedTargets(4.25,.5,2),.75*expectedCappedTargets(4,.5,2)+.25*expectedCappedTargets(5,.5,2));
 assert.equal(expectedCappedTargets(1e9,.3,3),3);
 near(expectedCappedTargets(1e9,1e-12,1),-Math.expm1(1e9*Math.log1p(-1e-12)));
 assert.equal(expectedCappedTargets(4,1,2),2);assert.equal(expectedCappedTargets(4,0,2),0);
 assert.equal(expectedCappedTargets(0,.5,2),0);assert.equal(expectedCappedTargets(4,.5),2);
 for(const args of [[-1,.5,2],[4,NaN,2],[4,1.1,2],[4,.5,-1],[4,.5,1.5]])assert.equal(expectedCappedTargets(...args),null);
 const spread={otherEnemies:100,fieldSide:39};
 for(const id of ['raven','fusion-reactor','hercules']) {
   const model=config.unitLibrary.find(u=>u.id===id).nativeWeapon;
   const capped=automaticSplashTargets(model,spread);
   const uncapped=automaticSplashTargets({...model,splashRings:model.splashRings.map(({maxExtraTargets,...r})=>r)},spread);
   capped.forEach((count,i)=>{const cap=model.splashRings[i].maxExtraTargets;
     if(cap===undefined)near(count,uncapped[i]);else {assert(count<=Math.min(uncapped[i],cap));assert(count>=0);}
   });
 }
 const model={splashRings:[{radius:20,fraction:'1',maxExtraTargets:1}]};
 const capped=automaticSplashTargets(model,{otherEnemies:4,fieldSide:39})[0];
 const raw=automaticSplashTargets({...model,splashRings:[{radius:20,fraction:'1'}]},{otherEnemies:4,fieldSide:39})[0];
 near(capped,1-(1-raw/4)**4);
 const manual=calculateAreaDamage(model,10,{additive:1,total:1},[1],5);
 assert.equal(manual.extraTargets,1);assert.equal(manual.extraDamage,10);
}));

test('Expanding searches average the joint count and carry unused targets forward',async()=>withCalculatorModules(async({loadModule})=>{
 const {expectedExpandingSearchTargets}=await loadModule('/src/core/calculator/areaDamageCalculation.js');
 const near=(a,b)=>assert(Math.abs(a-b)<1e-12,`${a} != ${b}`);
 // Two enemies independently enter the first disk, the added ring, or
 // neither. A first-search contact left over can be hit on the second.
 near(expectedExpandingSearchTargets(2,[.5,.75],1),1.4375);
 near(expectedExpandingSearchTargets(2,[.5,.75],1,1),.9375);
 near(expectedExpandingSearchTargets(2.5,[.5,.75],1),.5*(1.4375+1.765625));
 assert.equal(expectedExpandingSearchTargets(200,[1,1],5),10);
 assert.equal(expectedExpandingSearchTargets(200,[0,1],5,1),5);
 assert.equal(expectedExpandingSearchTargets(1e9,[0,.25],5),5);
 assert.equal(expectedExpandingSearchTargets(10,[.7,.2],5),null);
}));
