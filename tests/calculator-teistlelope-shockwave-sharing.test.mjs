import assert from 'node:assert/strict';
import test from 'node:test';
import {withCalculatorModules} from '../scripts/calculator/load-calculator-modules.mjs';

test('Teistlelope Shockwaves share the ground target controller across entries', async()=>withCalculatorModules(async({config,entries,loadModule})=>{
 const id='anteplott:UnknownEffect52';
 const {calculateSecondarySpells,needsSecondarySplashEstimate}=await loadModule('/src/core/calculator/secondarySpellCalculation.js');
 const template=config.unitLibrary.find(unit=>unit.id==='anteplott');
 const caster=(count,level=0)=>({...entries.createUnitEntry(template),count,level,rank:'B',
  secondarySplash:{[id]:{mode:'manual',targets:[0]}}});
 const run=(units,{alive=1,airborne=0,enemyTimeScale=1}={})=>{
  const scenario={enemy:{count:20,seconds:60},enemyTimeScale,responseFactors:[1],
   reducedHP:100000,reducedShield:0,equivalentWorkPerKill:100000,effectiveArmor:0,effectiveShieldArmor:0,
   difficulty:{accelerationReduction:0},torment:{attackSpeedReduction:0}};
  const result=calculateSecondarySpells(units,{
   config,scenario,settings:{abilitiesEnabled:false},jewels:[],profile:{combatStats:{stats:{},statApplications:[]}},
   areaEstimate:{averageAlive:alive},liftTargeting:{airborneFraction:airborne,prisonFraction:0},
  });
  assert.equal(result.status,'supported');
  return result.entries.filter(row=>row.id===id);
 };
 const unit=caster(1);
 assert(needsSecondarySplashEstimate([unit]));
 const [solo]=run([unit]);
 const [packed]=run([{...unit,count:30}]);
 assert.equal(solo.shockwaveSharing.share,1);
 assert.equal(packed.phases[0].interval,solo.phases[0].interval);
 assert.equal(packed.shockwaveSharing.capacity,2/3);
 assert(packed.shockwaveSharing.share<1);
 assert(Math.abs(packed.fullDps-packed.hitDamage*2/3)<1e-12);

 const summed=rows=>rows.reduce((sum,row)=>sum+row.fullDps,0);
 assert.equal(packed.fullDps,summed(run([caster(15),caster(15)])));
 const [ordinary,boosted]=run([caster(15),caster(15,5)]);
 assert.equal(ordinary.shockwaveSharing.share,boosted.shockwaveSharing.share);
 assert(Math.abs(boosted.fullDps/ordinary.fullDps-boosted.hitDamage/ordinary.hitDamage)<1e-12);

 const nearby={...unit,count:30,secondarySplash:{[id]:{mode:'manual',targets:[1]}}};
 const [splash]=run([nearby],{alive:2});
 assert.equal(splash.splash.extraTargets,1);
 assert.equal(splash.shockwaveSharing.capacity,4/3);
 assert(Math.abs(splash.fullDps-splash.hitDamage*4/3)<1e-12);

 const [ample]=run([{...unit,count:30}],{alive:20});
 const [fasterEnemy]=run([{...unit,count:30}],{enemyTimeScale:1.5});
 const [mixed]=run([{...unit,count:30}],{alive:2,airborne:0.5});
 const [allAir]=run([{...unit,count:30}],{airborne:1});
 assert.equal(ample.shockwaveSharing.share,1);
 assert.equal(fasterEnemy.shockwaveSharing.capacity,1);
 assert(Math.abs(fasterEnemy.fullDps-fasterEnemy.hitDamage)<1e-12);
 assert.equal(mixed.shockwaveSharing.groundTargets,1);
 assert(Math.abs(mixed.fullDps-mixed.hitDamage*2/3)<1e-12);
 assert.equal(allAir.fullDps,0);
}));
