import test from 'node:test';
import assert from 'node:assert/strict';
import { withCalculatorModules } from '../scripts/calculator/load-calculator-modules.mjs';
const near=(a,b)=>assert(Math.abs(a-b)<Math.max(1e-8,Math.abs(b)*1e-10),`${a} != ${b}`);

test('Meteor gems use native periodic helper damage and shared round damage caps',async t=>withCalculatorModules(async({state,config,stats,scenario,loadModule})=>{
  const {calculateMeteorGemPlan,resolveShrineSpell,SHRINE_SPELLS}=await loadModule('/src/core/calculator/shrineCalculation.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const saved=state.createDefaultCalculatorState(config);
  const settings={...saved.calculatorSettings,round:100,difficulty:'Normal',doubleTime:false};
  const profile=stats.calculateProfileStats({});
  const sc=scenario.calculateScenario(settings,profile);
  const plan=(gems,extra={},p=profile,b={})=>calculateMeteorGemPlan(p,sc,{...settings,...extra},{...b,gems});
  const unit={unitId:'amon',entryId:'a',count:1,rank:'B',level:0,lb:0,armor:0,jewel:'none'};
  const run=(gems,extra={},buffs={})=>calculateBattle({units:[unit],profile,settings:{...settings,...extra},buffs:{...buffs,gems},jewels:saved.jewels,config});

  await t.test('two or three meteors per fixed 10.4 seconds with averaged timer phase',()=>{
    const base=plan({'17':true}),plus=plan({'41':true}),both=plan({'17':true,'41':true});
    near(base.period,42598/4096);
    near(base.ticks,2*sc.enemy.seconds/(42598/4096));
    near(plus.ticks/base.ticks,1.5);
    near(both.ticks,plus.ticks);
    assert.equal(plan({}).ticks,0);
    assert.equal(base.value,25);
    assert.equal(plan({'17':true},{doubleTime:true,fasterMode:true}).value,25);
  });
  await t.test('SD caps at 500, ignores SD gem divisors, applies late-round factor and effect-display branch',()=>{
    const boosted={...profile,cappedStats:{...profile.cappedStats,skillDamage:500}};
    assert.equal(plan({'17':true},{},boosted).value,37.5);
    assert.equal(plan({'17':true,'69':true},{},boosted).value,37.5);
    assert.equal(plan({'17':true},{round:180},boosted).value,22.8515625);
    assert.equal(plan({'17':true},{round:180},boosted,{effectDisplayDisabled:true}).value,25);
    const massive=SHRINE_SPELLS.find(row=>row.id==='massiveDisaster');
    assert.equal(resolveShrineSpell(massive,boosted,{...settings,round:180},{effectDisplayDisabled:true}).value,25);
    assert.equal(plan({'17':true},{},{...boosted,cappedStats:{skillDamage:1000}}).value,37.5);
    assert(plan({'17':true},{tocMode:true,tocFloor:21},boosted).value<37.5);
  });
  await t.test('gems contribute without shrine casts or locks and follow master and individual choices',()=>{
    const base=run({}),on=run({'17':true}),plus=run({'41':true});
    assert.equal(on.status,'supported',on.reason);
    assert(on.gemDps>0);
    assert.equal(on.shrine.casts,0);
    assert.equal(on.shrine.requiredSeconds,0);
    assert.equal(on.shrine.energyRequired,0);
    near(on.primaryDps,base.primaryDps);
    near(on.spellInclusiveDps,base.spellInclusiveDps+on.gemDps);
    near(plus.gemDps/on.gemDps,1.5);
    // Compare with Amon's curse disabled on both sides of the master toggle.
    const off=run({'17':true},{abilitiesEnabled:false});
    assert.equal(off.gemDps,0);
    near(off.spellInclusiveDps,run({},{abilityToggles:{'amon:ArtanisStasisField':false}}).spellInclusiveDps);
    near(run({'17':true},{abilityToggles:{'meteor-gem':false}}).spellInclusiveDps,base.spellInclusiveDps);
  });
  await t.test('gem and shrine attribution remains additive when both exhaust the same vitals',()=>{
    const result=run({'41':true},{shrineCasts:{lightningStorm:1},shrineMeteorTargets:999,shrineTargetVitals:50});
    assert.equal(result.status,'supported',result.reason);
    const direct=result.shrine.direct;
    assert(direct.removedHP<=Math.max(0,result.scenario.reducedHP*.5-1)*result.scenario.enemy.count);
    assert(direct.removedShield<=result.scenario.reducedShield*.5*result.scenario.enemy.count);
    near(result.gemDps+result.shrineDps,direct.equivalentDps);
    near(direct.details.reduce((n,row)=>n+row.removedHP,0),direct.removedHP);
    near(result.spellInclusiveDps,result.primaryDps+result.thrasherDps+result.gemDps+result.shrineDps);
    assert.equal(run({'41':true},{shrineTargetVitals:0}).gemDps,0);
    assert.equal(run({'41':true},{shrineCasts:{godOfTime:999}}).gemDps,null);
  });
  await t.test('effect-display and gem choices survive saved-build normalization',()=>{
    const value=structuredClone(saved);
    value.buffState.effectDisplayDisabled=true;
    value.buffState.gems={'17':true};
    value.calculatorSettings.abilityToggles={'meteor-gem':false};
    const normalized=state.normalizeCalculatorState(value,config).state;
    assert.equal(normalized.buffState.effectDisplayDisabled,true);
    assert.equal(normalized.buffState.gems['17'],true);
    assert.equal(normalized.calculatorSettings.abilityToggles['meteor-gem'],false);
    value.buffState.effectDisplayDisabled='false';
    assert.equal(state.normalizeCalculatorState(value,config).state.buffState.effectDisplayDisabled,false);
  });
}));
