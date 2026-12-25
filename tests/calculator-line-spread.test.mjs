import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {withCalculatorModules} from '../scripts/calculator/load-calculator-modules.mjs';
const near=(a,b,tolerance=1e-10)=>assert(Math.abs(a-b)<tolerance,`${a} != ${b}`);

test('line footprint counts disk unions with square-edge correction rather than repeated hits',async()=>withCalculatorModules(async({loadModule})=>{
 const {lineSweepProbability:probability}=await loadModule('/src/core/calculator/lineSweepSpread.js');
 const disk={kind:'collinear-disks',centers:[0],radius:1},side=39;
 near(probability(disk,side),(Math.PI-8/(3*side)+1/(2*side*side))/(side*side));
 near(probability({...disk,centers:[0,0,0]},side),probability(disk,side));
 // Independent closed-form union: adjacent unit-distance disks overlap; next
 // neighbors do not. Large arena suppresses the separately tested edge term.
 const radius=.625,count=7,distance=1;
 const overlap=2*radius*radius*Math.acos(distance/(2*radius))-.5*distance*Math.sqrt(4*radius*radius-distance*distance);
 const union=count*Math.PI*radius*radius-(count-1)*overlap;
 near(probability({kind:'collinear-disks',centers:[1,2,3,4,5,6,7],radius},1e8)*1e16,union,3e-6);
 assert(probability({kind:'collinear-disks',centers:[1,2,3],radius},39)<3*Math.PI*radius*radius/(39*39));
 for(const invalid of [{}, {...disk,centers:[]},{...disk,centers:[Infinity]},{...disk,radius:0},{...disk,centers:[40]}])assert.equal(probability(invalid,39),null);
 assert.equal(probability(disk,0),null);
}));

test('line-footprint probability agrees with independently sampled uniform anchors, targets and headings',async()=>withCalculatorModules(async({loadModule})=>{
 const {lineSweepProbability}=await loadModule('/src/core/calculator/lineSweepSpread.js');
 const geometry={kind:'collinear-disks',centers:[1,2,3,4,5,6,7],radius:.625};
 let seed=918721,hits=0;const count=400000,side=39;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 for(let i=0;i<count;i++) {
  const dx=(random()-random())*side,dy=(random()-random())*side,heading=random()*2*Math.PI;
  const x=dx*Math.cos(heading)+dy*Math.sin(heading),y=-dx*Math.sin(heading)+dy*Math.cos(heading);
  if(geometry.centers.some(center=>(x-center)**2+y*y<=geometry.radius**2))hits++;
 }
 const expected=lineSweepProbability(geometry,side);
 near(hits/count,expected,5*Math.sqrt(expected*(1-expected)/count));
}));

test('all seven modeled sweep attacks default to automatic coverage and preserve manual choices',async()=>withCalculatorModules(async({config,state,scenario,entries,loadModule})=>{
 const {calculateArmyDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
 const {supportsAutomaticSplash,automaticSplashTargets}=await loadModule('/src/core/calculator/areaDamageCalculation.js');
 const {default:Tab}=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/tabs/BuildUnitsTab.jsx');
 const {CalculatorConfigProvider}=await loadModule('/src/core/calculator/CalculatorConfigContext.jsx');
 const normal=scenario.calculateScenario({gameMode:'Classic',round:180,difficulty:'Normal',torment:0});
 const profile={combatStats:{stats:{acceleration:1,critChance:0},statApplications:[],gpCountThreshold:0}};
 const context={config,profile,scenario:normal,jewels:[],penetrationEnabled:false};
 const saved=state.createDefaultCalculatorState(config);
 for(const id of ['lurker','lurkermp','redstone-lava-critter-injured','warbot','colossus','stone-zealot','colossus-purifier']) {
  const template=config.unitLibrary.find(u=>u.id===id),unit=entries.createUnitEntry(template);
  assert(supportsAutomaticSplash(template.nativeWeapon));
  const primary=calculateArmyDamage([{...unit,splashMode:'manual',splashTargets:[0]}],context);
  const auto=calculateArmyDamage([unit],context);
  assert(!auto.incomplete);assert(auto.ordinaryDps>primary.ordinaryDps);
  near(auto.areaEstimate.baselineDps,primary.ordinaryDps);
  assert.equal(auto.entries[0].details.areaDamage.mode,'auto');
  assert(auto.entries[0].details.areaDamage.extraTargets>0);
  assert.deepEqual(automaticSplashTargets(template.nativeWeapon,{fieldSide:39,otherEnemies:0}),[0]);
  const manual={...unit,splashMode:'manual',splashTargets:[.5]};
  const result=calculateArmyDamage([manual],context);
  near(result.ordinaryDps,primary.ordinaryDps*1.5);
  assert.deepEqual(state.normalizeCalculatorState({...saved,units:[manual]},config).state.units[0].splashTargets,[.5]);
  const render=input=>renderToStaticMarkup(React.createElement(CalculatorConfigProvider,{value:{calculator:config}},React.createElement(Tab,{units:[{...template,...input}],jewels:[],results:auto.entries,updateUnit:()=>{},title:saved.calculatorSettings.title})));
  const html=render(unit);assert(html.includes(`${template.name} area target mode`));assert(html.includes('Count each enemy once, even if the attack overlaps.'));
  assert(html.includes('<option value="auto" selected="">Automatic average</option>'));
  assert(render(manual).includes('<option value="manual" selected="">Manual extra targets</option>'));
 }
 const sweeps=config.unitLibrary.filter(u=>u.nativeWeapon?.areaShape==='sweep');
 assert.equal(sweeps.length,7);assert(sweeps.every(u=>supportsAutomaticSplash(u.nativeWeapon)));
 assert.equal(supportsAutomaticSplash({areaShape:'sweep',catalogId:'unreviewed',splashRings:[{fraction:1}]}),false);
}));


test('Crab F default uses a fixed native radius and once-per-enemy union rather than 25 repeated hits',async()=>withCalculatorModules(async({config,loadModule})=>{
 const {lineSweepProbability}=await loadModule('/src/core/calculator/lineSweepSpread.js');
 const {automaticSplashTargets}=await loadModule('/src/core/calculator/areaDamageCalculation.js');
 const {default:geometries}=await loadModule('/src/data/euna/calculator/lineSweepModels.json');
 const geometry=geometries.RedstoneLavaCritterInjured;
 assert.equal(geometry.radius,614/4096);assert.equal(geometry.centers.length,25);
 assert.deepEqual(geometry.centers,[...Array.from({length:24},(_,i)=>(i+1)/4),6.5]);
 // Independent planar union: 23 overlapping adjacent pairs, with no triple
 // overlaps; the 25th disk is separate. The large arena removes edge terms.
 const r=614/4096,d=.25;
 const overlap=2*r*r*Math.acos(d/(2*r))-.5*d*Math.sqrt(4*r*r-d*d);
 const area=25*Math.PI*r*r-23*overlap;
 near(lineSweepProbability(geometry,1e8)*1e16,area,1e-6);
 const probability=lineSweepProbability(geometry,39);
 assert(probability>0 && probability<area/(39*39));
 const model=config.unitLibrary.find(u=>u.id==='redstone-lava-critter-injured').nativeWeapon;
 near(automaticSplashTargets(model,{fieldSide:39,otherEnemies:29})[0],29*probability);
 // Independent 2-D anchor/target/heading sampling with finite arena edges.
 let seed=1729,hits=0;const count=800000;
 const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 for(let i=0;i<count;i++) {
  const dx=(random()-random())*39,dy=(random()-random())*39,h=random()*2*Math.PI;
  const x=dx*Math.cos(h)+dy*Math.sin(h),y=-dx*Math.sin(h)+dy*Math.cos(h);
  if(geometry.centers.some(c=>(x-c)**2+y*y<=r*r))hits++;
 }
 near(hits/count,probability,5*Math.sqrt(probability*(1-probability)/count));
}));


test('signed line footprints union opposite arcs without dropping negative centers or double counting',async()=>withCalculatorModules(async({loadModule})=>{
 const {lineSweepProbability:p}=await loadModule('/src/core/calculator/lineSweepSpread.js');
 const r=1,d=.5,geometry={kind:'collinear-disks',centers:[-d/2,d/2],radius:r};
 const overlap=2*r*r*Math.acos(d/(2*r))-.5*d*Math.sqrt(4*r*r-d*d);
 near(p(geometry,1e8)*1e16,2*Math.PI*r*r-overlap,1e-6);
 const side=39,centers=[-.5,.25,1];
 near(p({...geometry,centers},side),p({...geometry,centers:centers.map(x=>-x)},side));
 near(p({...geometry,centers:[-.5,0,.5]},side),p({...geometry,centers:[-.5,0,.5,-.5,.5]},side));
 assert(p({...geometry,centers:[-2,2],radius:.1},side)>p({...geometry,centers:[2],radius:.1},side));
}));

test('new beam footprints agree with closed-form areas and independent spatial samples',async()=>withCalculatorModules(async({config,loadModule})=>{
 const {lineSweepProbability}=await loadModule('/src/core/calculator/lineSweepSpread.js');
 const {default:geometries}=await loadModule('/src/data/euna/calculator/lineSweepModels.json');
 for(const [catalog,count,d,radius] of [['Warbot',6,1,3277/4096],['Colossus',11,.25,614/4096],['StoneZealot',5,.5,1229/4096],['ColossusPurifier',11,.25,614/4096]]) {
  const g=geometries[catalog],r=g.radius;
  assert.equal(r,radius);assert.equal(g.centers.length,count);
  // Only immediate neighbors overlap; each footprint has no triple overlap.
  const overlap=2*r*r*Math.acos(d/(2*r))-.5*d*Math.sqrt(4*r*r-d*d);
  near(lineSweepProbability(g,1e8)*1e16,count*Math.PI*r*r-(count-1)*overlap,4e-6);
  let seed=1997,hits=0;const samples=600000;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
  for(let i=0;i<samples;i++) {
   const dx=(random()-random())*39,dy=(random()-random())*39,h=random()*2*Math.PI;
   const x=dx*Math.cos(h)+dy*Math.sin(h),y=-dx*Math.sin(h)+dy*Math.cos(h);
   if(g.centers.some(c=>(x-c)**2+y*y<=r*r))hits++;
  }
  const probability=lineSweepProbability(g,39);
  near(hits/samples,probability,5*Math.sqrt(probability*(1-probability)/samples));
 }
 const purifier=config.unitLibrary.find(u=>u.id==='colossus-purifier').nativeWeapon;
 assert.equal(purifier.attacks,2);assert.equal(purifier.pendingEffects,undefined);
 assert.match(purifier.description,/separate lingering fire estimate/);
}));

test('verified ground sweeps respect lifted enemies while Primal Lurker can still hit them',async()=>withCalculatorModules(async({config,scenario,entries,loadModule})=>{
 const {calculateArmyDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
 const {calculateSecondarySpells}=await loadModule('/src/core/calculator/secondarySpellCalculation.js');
 const enemy=scenario.calculateScenario({gameMode:'Classic',round:180,difficulty:'Normal',torment:0});
 const profile={combatStats:{stats:{critChance:0},statApplications:[],gpCountThreshold:0}};
 const context={config,profile,scenario:enemy,jewels:[],penetrationEnabled:false};
 const mixed={airborneFraction:.5,prisonFraction:0,groundUnavailable:.25};
 const onlyAir={airborneFraction:1,prisonFraction:0,groundUnavailable:1};
 const entry=id=>entries.createUnitEntry(config.unitLibrary.find(row=>row.id===id));
 for (const id of ['colossus','lurkermp','colossus-purifier','lurker']) {
  const unit=entry(id);
  const run=(liftTargeting,options={})=>calculateArmyDamage([{...unit,...options}],{...context,liftTargeting}).entries[0];
  const ground=run(null),lifted=run(mixed),excluded=run(onlyAir);
  const automatic=ground.details.areaDamage.extraTargets;
  assert(automatic>0);
  near(lifted.details.areaDamage.extraTargets,automatic*(id==='lurker' ? 1 : .5));
  if (id==='lurker') { near(excluded.perUnitDps,ground.perUnitDps); continue; }
  assert.equal(excluded.perUnitDps,0);
  const manual=run(mixed,{splashMode:'manual',splashTargets:[2]});
  assert.equal(manual.details.areaDamage.extraTargets,2);
  if (id==='colossus-purifier'){
   assert.equal(lifted.details.prisonRates.availability,.75);
   assert.equal(lifted.details.directHitChance,1);
  } else {
   assert.equal(lifted.details.directHitChance,.5);
   assert.equal(excluded.details.areaDamage.extraTargets,0);
  }
 }
 // The Primal Lurker's native sweep hits airborne neighbors. Changing
 // the manual target count isolates splash from the primary hit's bonus.
 assert.equal(config.unitLibrary.find(row=>row.id==='lurker').nativeWeapon.areaTargetPlane,'Both');
 const lurker=entry('lurker');
 const extraDps=(liftTargeting,targets)=>calculateArmyDamage(
   [{...lurker,splashMode:'manual',splashTargets:[targets]}],{...context,liftTargeting}).entries[0];
 const dpsFromOneExtra=lift=>extraDps(lift,1).perUnitDps-extraDps(lift,0).perUnitDps;
 const cleanExtra=dpsFromOneExtra(null);
 near(dpsFromOneExtra(onlyAir),cleanExtra);
 const prisonOnly={airborneFraction:1,prisonFraction:1,groundUnavailable:1};
 const liftedExtra=dpsFromOneExtra(prisonOnly);
 assert(liftedExtra>cleanExtra);
 const splitLift={...prisonOnly,prisonFraction:.25};
 near(dpsFromOneExtra(splitLift),cleanExtra+.25*(liftedExtra-cleanExtra),1e-8);

 const stone=entry('stone-zealot');
 const stoneRun=(liftTargeting,choice={})=>calculateArmyDamage([{...stone,...choice}],{...context,liftTargeting}).entries[0];
 const stoneGround=stoneRun(null),stoneMixed=stoneRun(mixed),stoneAir=stoneRun(onlyAir);
 assert(stoneGround.details.areaDamage.extraTargets>0);
 near(stoneMixed.details.areaDamage.extraTargets,.75*stoneGround.details.areaDamage.extraTargets);
 near(stoneAir.details.areaDamage.extraTargets,.5*stoneGround.details.areaDamage.extraTargets);
 assert.equal(stoneAir.details.attacks,2);
 assert.equal(stoneAir.details.directHitChance,1);
 assert(stoneAir.perUnitDps>0 && stoneAir.perUnitDps<stoneMixed.perUnitDps);
 assert.equal(stoneRun(onlyAir,{splashMode:'manual',splashTargets:[2]}).details.areaDamage.extraTargets,2);
 const stoneExtraDps=(lift,choice={})=>stoneRun(lift,choice).perUnitDps-
   stoneRun(lift,{splashMode:'manual',splashTargets:[0]}).perUnitDps;
 const mixedPrison={...mixed,prisonFraction:.5};
 const mixedBonus=stoneExtraDps(mixedPrison)-stoneExtraDps(mixed);
 const allAirBonus=stoneExtraDps(prisonOnly)-stoneExtraDps(onlyAir);
 assert(allAirBonus>0);
 near(mixedBonus,.5*allAirBonus,1e-8);
 const manualStone={splashMode:'manual',splashTargets:[2]};
 const manualMixedBonus=stoneExtraDps(mixedPrison,manualStone)-stoneExtraDps(mixed,manualStone);
 const manualAirBonus=stoneExtraDps(prisonOnly,manualStone)-stoneExtraDps(onlyAir,manualStone);
 // Half of enemies are imprisoned, but the unrestricted beam supplies
 // two-thirds of all successful splash hits under the manual total.
 near(manualMixedBonus,manualAirBonus/3,1e-8);


 const fireInputs=liftTargeting=>calculateSecondarySpells([entry('colossus-purifier')],{
  ...context,settings:{},areaEstimate:{fieldSide:39,otherEnemies:8},liftTargeting,
 }).entries.find(row=>row.id==='colossus-purifier:ThermalLancesFireBeam');
 const groundFire=fireInputs(null),mixedFire=fireInputs(mixed);
 near(mixedFire.splash.extraTargets,groundFire.splash.extraTargets*.5);
 assert.equal(mixedFire.phases[0].mainTargeting.availability,.75);
 assert(mixedFire.fullDps>0 && mixedFire.fullDps<groundFire.fullDps);
 assert.equal(fireInputs(onlyAir).fullDps,0);
}));

test('dual-plane radial and sweep primaries amplify imprisoned neighbors per splash tier',async()=>withCalculatorModules(async({config,scenario,entries,loadModule})=>{
 const {calculateUnitDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
 const enemy=scenario.calculateScenario({gameMode:'Classic',round:180,difficulty:'Normal',torment:0});
 const profile={combatStats:{stats:{critChance:0},statApplications:[],gpCountThreshold:0}};
 const base={config,profile,scenario:enemy,jewels:[],penetrationEnabled:false,
  areaEstimate:{fieldSide:39,otherEnemies:8,bodyRadius:enemy.enemy.bodyRadius}};
 const lift={airborneFraction:1,groundUnavailable:1};
 for(const unitId of ['archon','archon2','dark-archon','destroyer','ravasaur','titan-mech-fighter','ursadak-female','xelnaga-kerrigan','warbot','redstone-lava-critter-injured']){
  const template=config.unitLibrary.find(row=>row.id===unitId);
  const unit=entries.createUnitEntry(template);
  const tiers=template.nativeWeapon.splashRings.length;
  const zero=Array(tiers).fill(0);
  const run=(liftTargeting,targets)=>calculateUnitDamage(targets ? {...unit,splashMode:'manual',splashTargets:targets} : unit,
   {...base,liftTargeting});
  const extra=(liftTargeting,targets)=>run(liftTargeting,targets).perUnitDps-run(liftTargeting,zero).perUnitDps;
  near(run({...lift,prisonFraction:0}).perUnitDps,run(null).perUnitDps);
  if(unitId==='destroyer') assert(run({...lift,prisonFraction:1},zero).perUnitDps>run(null,zero).perUnitDps);
  for(const targets of [undefined,...zero.map((_,tier)=>zero.map((__,i)=>Number(i===tier)))]){
   const clean=extra(null,targets);
   const imprisoned=extra({...lift,prisonFraction:1},targets);
   assert(imprisoned>clean,unitId);
   near(extra({...lift,prisonFraction:.25},targets),clean+.25*(imprisoned-clean),1e-8);
  }
 }
}));

test('ground-only radial ability searches exclude lifted neighbors and gate Whirlwind attack loss',async()=>withCalculatorModules(async({config,scenario,entries,loadModule})=>{
 const {calculateUnitDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
 const {calculateSecondarySpells}=await loadModule('/src/core/calculator/secondarySpellCalculation.js');
 const enemy=scenario.calculateScenario({gameMode:'Classic',round:180,difficulty:'Normal',torment:0});
 const profile={combatStats:{stats:{critChance:0},statApplications:[],gpCountThreshold:0}};
 const base={config,profile,scenario:enemy,settings:{},jewels:[],penetrationEnabled:false,
  areaEstimate:{fieldSide:39,averageAlive:4,otherEnemies:3,bodyRadius:enemy.enemy.bodyRadius}};
 const mixed={airborneFraction:.5,prisonFraction:.25,groundUnavailable:.25};
 const allLifted={airborneFraction:1,prisonFraction:1,groundUnavailable:1};
 for(const [unitId,ability,mainAvailability] of [
  ['broodlord','CorruptionBomb',.5],
  ['artanis','ArtanisLightningDash',.5],
  ['talandar','FenixWhirlwind',11/16],
  ['commando-raynor','RaynorC4',1],
  ['tychus','BonesTossGrenade',.5],
 ]){
  const id=[unitId,ability].join(':');
  const unit=entries.createUnitEntry(config.unitLibrary.find(row=>row.id===unitId));
  const project=(liftTargeting,targets)=>{
   const input=targets ? {...unit,secondarySplash:{[id]:{mode:'manual',targets}}} : unit;
   return calculateSecondarySpells([input],{...base,liftTargeting}).entries.find(row=>row.id===id);
  };
  const ground=project(null),partial=project(mixed),air=project(allLifted,[2]);
  assert(ground.splash.extraTargets>0,id);
  near(partial.splash.extraTargets,ground.splash.extraTargets*.5);
  assert.equal(partial.phases[0].mainTargeting?.availability ?? 1,mainAvailability,id);
  assert.equal(air.splash.extraTargets,0,id);
  assert(project(mixed,[2]).splash.extraTargets===2,id);
  if(mainAvailability<1) assert.equal(air.fullDps,0,id);
  else assert(air.fullDps>0,id);
  if(unitId==='commando-raynor'){
   const lifted=project(allLifted,[0]);
   assert(lifted.fullDps>project(null,[0]).fullDps);
   assert.equal(lifted.phases[0].mainTargeting.prisonFraction,1);
  }
  if(unitId==='tychus'){
   assert(project(mixed,[2]).fullDps>project(mixed,[0]).fullDps);
   assert.equal(project(mixed,[0]).phases[0].mainTargeting.prisonFraction,0);
  }
  if(unitId==='talandar'){
   const active=liftTargeting=>calculateUnitDamage(unit,{...base,liftTargeting}).details.channelActivity;
   assert(active(null).lossFraction>0);
   near(active(mixed).lossFraction,active(null).lossFraction*mainAvailability);
   assert.equal(active(allLifted).lossFraction,0);
  }
 }
}));
