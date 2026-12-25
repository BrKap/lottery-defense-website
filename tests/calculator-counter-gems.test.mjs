import test from 'node:test';
import assert from 'node:assert/strict';
import { withCalculatorModules } from '../scripts/calculator/load-calculator-modules.mjs';
const near=(a,b)=>assert(Math.abs(a-b)<Math.max(1e-8,Math.abs(b)*1e-10),`${a} != ${b}`);

test('Conditional gem counter buffs use native helpers and average active states',async t=>withCalculatorModules(async({state,config,stats,scenario,loadModule})=>{
  const {calculateCounterGemPlan}=await loadModule('/src/core/calculator/gemEffects.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const {behavior}=await loadModule('/src/core/calculator/statStacking.js');
  const saved=state.createDefaultCalculatorState(config);
  const settings={...saved.calculatorSettings,round:100,difficulty:'Hell',doubleTime:false};
  const profile=stats.calculateProfileStats({});
  const sc=scenario.calculateScenario(settings,profile);
  const buffs={gems:{'9':true,'23':true},gemCounterProc:'silence'};
  const plan=(extra={},b=buffs,s=sc)=>calculateCounterGemPlan(s,{...settings,...extra},b);
  const unit={unitId:'amon',entryId:'a',count:1,rank:'B',level:0,lb:0,armor:0,jewel:'none'};
  const run=(b={},extra={},p=profile)=>calculateBattle({units:[unit],profile:p,settings:{...settings,...extra},buffs:b,jewels:saved.jewels,config});
  await t.test('fixed native duration order, positive rounding, SD independence and round clipping',()=>{
    assert.equal(plan().duration,25);
    assert.equal(plan({doubleTime:true}).duration,15);
    assert.equal(plan({doubleTime:true,fasterMode:true}).duration,11.5);
    assert.equal(plan({doubleTime:false,fasterMode:true}).duration,11.5);
    assert.equal(plan({tocMode:true,fasterMode:true}).duration,15);
    assert.equal(plan({}, {...buffs,gems:{...buffs.gems,'69':true}}).duration,25);
    assert.equal(plan({},buffs,{...sc,enemy:{...sc.enemy,seconds:5}}).weight,1);
    assert.equal(plan({},buffs,{}).weight,0);
  });
  await t.test('successful explicit matching counter and both ability switches are required',()=>{
    assert.equal(plan({}, {gems:buffs.gems}).weight,0);
    assert.equal(plan({}, {...buffs,gems:{}}).weight,0);
    assert.equal(plan({abilitiesEnabled:false}).weight,0);
    assert.equal(plan({abilityToggles:{'silence-gem':false}}).weight,0);
    assert.equal(plan().applications[0].behaviorId,'DamageDouble2222232');
    assert.equal(plan({}, {...buffs,gemCounterProc:'shieldOff'}).applications[0].behaviorId,'DamageDouble222223');
    // The master switch also disables Amon's incoming-damage curse.
    const off=run(buffs,{abilitiesEnabled:false});
    assert.equal(off.counterGem.weight,0);
    near(off.ordinaryDps,run({},{abilitiesEnabled:false}).ordinaryDps);
  });
  await t.test('round average recomputes damage and speed, shared shrine behavior cannot double stack',()=>{
    const base=run();
    for (const [choice,id,shrine] of [['silence','DamageDouble2222232','agilityOfFury'],['shieldOff','DamageDouble222223','powerOfFury']]) {
      const b={...buffs,gemCounterProc:choice};
      const activeProfile={...profile,combatStats:{...profile.combatStats,shrineApplications:[behavior(id,1,'Test full uptime')]}};
      const active=run({}, {},activeProfile),counter=run(b);
      assert.equal(counter.status,'supported',counter.reason);
      assert(active.ordinaryDps>base.ordinaryDps);
      near(counter.ordinaryDps,base.ordinaryDps+(active.ordinaryDps-base.ordinaryDps)*counter.counterGem.weight);
      const combined=run(b,{shrineCasts:{[shrine]:1}});
      assert.equal(combined.status,'supported',combined.reason);
      const s=combined.shrine.rows[0].activeDuration/combined.shrine.seconds,c=counter.counterGem.weight;
      near(combined.ordinaryDps,base.ordinaryDps+(active.ordinaryDps-base.ordinaryDps)*(c+s-c*s));
      assert(combined.ordinaryDps<=active.ordinaryDps);
      assert.equal(combined.gemDps,0); // Buff damage already belongs to unit DPS.
    }
  });
  await t.test('Shield Master automatically grants one Fury phase on eligible Super Shield rolls',()=>{
    const equipped={superShield:true,gems:{54:true,23:true}};
    const hell={difficulty:'Hell'};
    const battle=run(equipped,hell);
    assert.equal(battle.status,'supported');
    assert(battle.scenario.superShieldFactor<1);
    assert.equal(battle.counterGem.id,'shield-master-gem');
    assert.equal(battle.counterGem.duration,25);
    assert.equal(battle.counterGem.applications[0].behaviorId,'DamageDouble222223');
    const fallback=run({superShield:true,shieldMaster:true},hell);
    near(fallback.ordinaryDps,battle.ordinaryDps);
    for (const [extra,duration] of [
      [{difficulty:'Hall of Fame',doubleTime:true},15],
      [{gameMode:'Hyper',round:115,difficulty:'Hell',fasterMode:true},11.5],
      [{gameMode:'ToC',tocFloor:90,difficulty:'Normal'},15],
    ]) {
      const other=run(equipped,extra);
      assert.equal(other.counterGem.id,'shield-master-gem');
      assert.equal(other.counterGem.duration,duration);
    }
    const without=run(equipped,{...hell,abilityToggles:{'shield-master-gem':false}});
    assert.equal(without.counterGem.weight,0);
    assert.equal(without.scenario.superShieldFactor,battle.scenario.superShieldFactor);
    assert(battle.ordinaryDps>without.ordinaryDps);
    const off=run(equipped,{...hell,abilitiesEnabled:false});
    assert.equal(off.counterGem.weight,0);
    near(off.ordinaryDps,run(equipped,{...hell,abilityToggles:{'shield-master-gem':false,'amon:ArtanisStasisField':false}}).ordinaryDps);
    assert.equal(run(equipped,{difficulty:'Normal'}).counterGem.weight,0);
    assert.equal(run(equipped,{...hell,round:1}).counterGem.weight,0);
    assert.equal(run({...equipped,superShield:false},hell).counterGem.weight,0);
    assert.equal(run({superShield:true},hell).counterGem.weight,0);
    const cosmos={...profile,combatStats:{...profile.combatStats,bypassSuperShield:true}};
    const bypassed=run(equipped,hell,cosmos);
    assert.equal(bypassed.scenario.superShieldFactor,1);
    assert.equal(bypassed.counterGem.weight,0);
    near(run({...equipped,gemCounterProc:'shieldOff'},hell).ordinaryDps,battle.ordinaryDps);
    const activeProfile={...profile,combatStats:{...profile.combatStats,shrineApplications:[behavior('DamageDouble222223',1,'Test full uptime')]}};
    const active=run(equipped,hell,activeProfile);
    const combined=run(equipped,{...hell,shrineCasts:{powerOfFury:1}});
    const s=combined.shrine.rows[0].activeDuration/combined.shrine.seconds,c=battle.counterGem.weight;
    near(combined.ordinaryDps,without.ordinaryDps+(active.ordinaryDps-without.ordinaryDps)*(s+c-s*c));
  });
  await t.test('manual counters follow the selected native primary roll and wave rules',()=>{
    const shieldOff={...buffs,gemCounterProc:'shieldOff'};
    const check=(extra,b=buffs,p=profile)=>{
      const current={...settings,...extra};
      return calculateCounterGemPlan(scenario.calculateScenario(current,p,b),current,b);
    };
    for (const b of [buffs,shieldOff]) {
      assert(check({},{...b}).weight>0);
      assert.equal(check({round:1},b).weight,0);
      assert.equal(check({difficulty:'Very Hard'},b).weight,0);
      assert.equal(check({gameMode:'ToC',tocFloor:14},b).weight,0);
      assert(check({gameMode:'ToC',tocFloor:15},b).weight>0);
      assert.equal(check({gameMode:'Hyper',round:115},{...b,superShield:true}).weight,0);
      const rampage=check({difficulty:'Hell'},{...b,primaryEnemyRoll:'rampage',gems:{...b.gems,54:true}});
      assert.equal(rampage.weight,0);
      assert.match(rampage.blockReason,/Rampage roll/);
      const cosmos={...profile,combatStats:{...profile.combatStats,bypassSuperShield:true}};
      const bypassed=check({gameMode:'Eternal',round:270},{...b,superShield:true},cosmos);
      assert.equal(bypassed.weight,0);
      assert.match(bypassed.blockReason,/Super Shield roll/);
    }
    assert(check({difficulty:'Hall of Fame',round:298}).weight>0);
    assert(check({difficulty:'Hall of Fame',round:298},{...buffs,primaryEnemyRoll:'rampage'}).weight>0);
    assert.equal(check({difficulty:'Hall of Fame'},shieldOff).weight,0);
    for (const difficulty of ['Hell','Inferno','Lunatic','Holic','Epic','Ultimate','Impossible','The Final','Hall of Fame']) {
      assert(check({difficulty,round:298}).weight>0);
      assert.equal(check({difficulty,round:299}).weight,0);
      assert.equal(check({difficulty,round:300}).weight,0);
    }
    assert(check({round:300},shieldOff).weight>0);
    assert(check({gameMode:'ToC',tocFloor:90,difficulty:'Hall of Fame'},shieldOff).weight>0);
  });
  await t.test('counter choices and individual switches round trip; invalid choices recover',()=>{
    const value=structuredClone(saved);
    value.buffState={...value.buffState,...buffs};
    value.calculatorSettings.abilityToggles={'silence-gem':false};
    const normalized=state.normalizeCalculatorState(value,config).state;
    assert.equal(normalized.buffState.gemCounterProc,'silence');
    assert.equal(normalized.calculatorSettings.abilityToggles['silence-gem'],false);
    value.buffState.gemCounterProc='all';
    const invalid=state.normalizeCalculatorState(value,config).state;
    assert.equal(invalid.buffState.gemCounterProc,'none');
    assert(invalid.recovered.some(r=>r.path==='buffState.gemCounterProc'));
  });
}));
