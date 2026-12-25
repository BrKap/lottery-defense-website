import test from 'node:test';
import assert from 'node:assert/strict';
import { withCalculatorModules } from '../scripts/calculator/load-calculator-modules.mjs';
const near = (a, b) => assert(Math.abs(a - b) < Math.max(1e-9, Math.abs(b) * 1e-11), `${a} != ${b}`);

test('All 164 individual builds resolve native weapon armor with and without shields',async()=>withCalculatorModules(async({config,state,stats,entries,loadModule})=>{
 const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
 const saved=state.createDefaultCalculatorState(config);
 const settings={...saved.calculatorSettings,gameMode:'Classic',round:180,difficulty:'Hall of Fame',torment:0};
 const buffs=saved.buffState;
 assert.equal(config.unitLibrary.length,164);
 for(const unit of config.unitLibrary){
  const units=[entries.createUnitEntry(unit)];
  for(const shieldReduction of [0,100]){
   const profile=stats.calculateProfileStats({calculatorSettings:settings,buffState:buffs,units,
    sandboxState:{enabled:true,stats:{attackDamage:500,critChance:100,shieldReduction}}});
   const army=calculateBattle({config,units,profile,settings,buffs,jewels:[]});
   const label=unit.id+' at '+shieldReduction+'% shield reduction';
   assert.equal(army.status,'supported',label);
   assert(!army.incomplete,label);
   assert.equal(army.scenario.reducedShield===0,shieldReduction===100,label);
   assert(Number.isFinite(army.spellInclusiveDps),label);
   if(unit.id==='drone')assert.equal(army.spellInclusiveDps,0,label);
   else assert(army.spellInclusiveDps>0,label);
   if(unit.nativeWeapon)assert.equal(army.entries[0].details.perHitArmor,'ratio',label);
  }
 }
}));

test('All 164 individual builds have finite DPS and wave targets in Classic, Eternal, Hyper and ToC',async()=>withCalculatorModules(async({config,state,stats,entries,loadModule})=>{
 const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
 const {calculateRollingAverageReference}=await loadModule('/src/core/calculator/rollingAverageReference.js');
 const saved=state.createDefaultCalculatorState(config), buffs=saved.buffState;
 // SC2_FIXED_4096: scenario inputs are selections. Check wide DPS outputs without rounding them.
 assert.equal(config.unitLibrary.length,164);
 for(const [gameMode,round,difficulty,torment,tocMode] of [
  ['Classic',180,'Normal',0,false],
  ['Eternal',270,'Hall of Fame',7,false],
  ['Hyper',115,'The Final',7,false],
  ['Classic',90,'Normal',0,true],
 ]){
  const settings={...saved.calculatorSettings,gameMode,round,difficulty,torment,tocMode,tocFloor:90,title:'The Zero'};
  const mode=tocMode?'ToC':gameMode;
  for(const unit of config.unitLibrary){
   const label=mode+' '+unit.id;
   const units=[entries.createUnitEntry(unit)];
   const profile=stats.calculateProfileStats({calculatorSettings:settings,buffState:buffs,units});
   const army=calculateBattle({units,settings,buffs,profile,config,jewels:[]});
   assert.equal(army.status,'supported',label);
   assert(!army.incomplete,label);
   assert(Number.isFinite(army.primaryDps) && Number.isFinite(army.spellInclusiveDps),label);
   if(unit.id==='drone')assert.equal(army.spellInclusiveDps,0,label);
   else assert(army.spellInclusiveDps>0,label);
   const {scenario}=army;
   assert.equal(scenario.mode,mode,label);
   const rolling=mode==='Eternal'||mode==='Hyper';
   assert.equal(Boolean(scenario.rollingMode),rolling,label);
   if(rolling)assert.equal(scenario.requiredDps,null,label);
   const target=rolling?calculateRollingAverageReference(scenario,army).incomingAverageDps:scenario.requiredDps;
   assert(Number.isFinite(target) && target>0,label);
  }
 }
}));
