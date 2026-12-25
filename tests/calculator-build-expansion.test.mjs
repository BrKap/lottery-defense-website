import test from 'node:test';
import assert from 'node:assert/strict';
import { withCalculatorModules } from '../scripts/calculator/load-calculator-modules.mjs';

test('Mythic jewels use native replacements and survive saved-build normalization', async () => withCalculatorModules(async ({config,state,loadModule}) => {
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const saved=state.createDefaultCalculatorState(config);
  assert(config.JEWEL_TYPES.every(j=>j.icon), 'Every selectable jewel has an imported original image');
  assert.deepEqual(config.JEWEL_TYPES.filter(j=>j.mythic).map(j=>j.id).sort(), ['amethyst','aquamarine','diamond','emerald','garnet','opal','pearl','peridot','ruby','sapphire','topaz','turquoise']);
  const unit={unitId:'amon',lb:0};
  const resolve=(typeId,changes={})=>{
    const jewel={...saved.jewels.find(j=>j.typeId===typeId),mythicEnabled:true,...changes};
    const result=calculateJewelStats(jewel,unit,config);
    return {result,native:resolveStatApplications(result.statApplications)};
  };
  assert.equal(resolve('garnet').native.damage.Ranged.additive,3.5);
  assert.equal(resolve('garnet').native.attackSpeedFactor,5325/4096);
  assert.equal(resolve('amethyst').native.timeScale,5652/4096); // Catalog 1.38, not tooltip 40%.
  assert.equal(resolve('pearl').native.damage.Ranged.additive,13321/4096); // 225 × fixed .01.
  assert.equal(resolve('aquamarine').result.effectiveRank,'RXD');
  assert.equal(resolve('aquamarine',{mythicTargets:'2'}).result.effectiveRank,'SXD');
  assert.equal(resolve('emerald').native.damage.Ranged.total,1);
  unit.lb=3;
  assert.equal(resolve('emerald').native.damage.Ranged.total,5939/4096);
  saved.jewels.find(j=>j.typeId==='garnet').mythicEnabled=true;
  saved.jewels.find(j=>j.typeId==='jet').mythicEnabled=true;
  const restored=state.normalizeCalculatorState(saved,config).state;
  assert.equal(restored.jewels.find(j=>j.typeId==='garnet').mythicEnabled,true);
  assert.equal(restored.jewels.find(j=>j.typeId==='jet').mythicEnabled,false);
}));

test('Emerald keeps its equip-time innate independently of later Limit Break and jewel rolls', async () => withCalculatorModules(async ({config,state,stats,entries,loadModule}) => {
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const saved=state.createDefaultCalculatorState(config);
  const emerald=saved.jewels.find(jewel=>jewel.typeId==='emerald');
  const unit={...entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='amon')),jewel:emerald.entryId};
  const settings={...saved.calculatorSettings,difficulty:'Normal',round:180};
  const run=(unit,jewel)=>calculateBattle({config,units:[unit],jewels:[jewel],settings,buffs:saved.buffState,
    profile:stats.calculateProfileStats({calculatorSettings:settings,units:[unit]})});
  for (const [mythicEnabled,minimumLb,innateFd] of [[false,5,30],[true,3,45]]) {
    const jewel={...emerald,mythicEnabled,attackDamage:'20',jewelUpgrade:'2'};
    const upgraded={...unit,lb:minimumLb};
    const inactive={...jewel,emeraldActivation:'unqualified'};
    const active={...jewel,emeraldActivation:'qualified'};
    const native=(given,holder)=>resolveStatApplications(calculateJewelStats(given,holder,config).statApplications);
    const blocked=native(inactive,upgraded);
    const granted=native(active,upgraded);
    for (const kind of ['Ranged','Spell']) {
      assert.equal(blocked.damage[kind].total,(4096+2*82)/4096);
      assert.equal(granted.damage[kind].total,(4096+2*82+Math.round(innateFd*4096/100))/4096);
    }
    assert.equal(blocked.damage.Ranged.additive,(4096+2*410)/4096);
    assert.equal(calculateJewelStats(inactive,upgraded,config).stats.finalDamage,4);
    assert.equal(calculateJewelStats(active,upgraded,config).stats.finalDamage,4+innateFd);
    assert.equal(run(upgraded,active).ordinaryDps,run(upgraded,jewel).ordinaryDps);
    assert(run(upgraded,inactive).ordinaryDps<run(upgraded,jewel).ordinaryDps);
    assert(run(unit,active).ordinaryDps>run(unit,jewel).ordinaryDps);
    const restored=state.normalizeCalculatorState(JSON.parse(JSON.stringify({...saved,units:[upgraded],jewels:[inactive]})),config).state;
    assert.equal(restored.jewels.find(row=>row.typeId==='emerald').emeraldActivation,'unqualified');
    assert.equal(run(restored.units[0],restored.jewels.find(row=>row.typeId==='emerald')).ordinaryDps,run(upgraded,inactive).ordinaryDps);
  }
}));

test('Heliodor decays after the map boundaries and resolves the selected build across modes', async () => withCalculatorModules(async ({config,state,stats,entries,loadModule}) => {
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {projectHeliodorForRound}=await loadModule('/src/core/calculator/jewelStatSources.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const saved=state.createDefaultCalculatorState(config);
  const jewel={...saved.jewels.find(row=>row.typeId==='heliodor'),finalDamage:'3'};
  const unit={...entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='amon')),jewel:jewel.entryId};
  const project=(round,changes={})=>projectHeliodorForRound([{...jewel,...changes}],round)[0];
  for (const [round,stacks] of [[1,20],[20,20],[21,19],[40,19],[41,18],[280,7],[281,6],[300,6]]) {
    const resolved=calculateJewelStats(project(round),unit,config);
    assert.equal(resolved.stats.attackDamage,stacks*10);
    const native=resolveStatApplications(resolved.statApplications);
    for (const kind of ['Melee','Ranged','Splash']) assert.equal(native.damage[kind].additive,(4096+stacks*410)/4096);
    assert.equal(native.damage.Spell.additive,1);
  }
  assert.equal(project(21,{heliodorEquipRound:'21'}).heliodorStacks,'20');
  assert.equal(project(41,{heliodorEquipRound:'21'}).heliodorStacks,'19');
  assert.equal(project(300,{heliodorEquipRound:'290'}).heliodorStacks,'20');
  assert.deepEqual(calculateJewelStats(project(20,{heliodorEquipRound:'21'}),unit,config).statApplications,[]);
  assert.equal(project(1,{heliodorStacks:'7',heliodorEquipRound:'300'}).heliodorStacks,'7');

  const run=(settings,changes={},target=unit)=>calculateBattle({
    units:[target], config, settings, jewels:[{...jewel,...changes}], buffs:saved.buffState,
    profile:stats.calculateProfileStats({calculatorSettings:settings,units:[target]}),
  });
  for (const mode of ['Classic','Eternal','Hyper','ToC']) {
    const settings={...saved.calculatorSettings,gameMode:mode,round:mode==='ToC' ? 1 : 21,
      tocFloor:21,torment:0,difficulty:'Normal'};
    const auto=run(settings),manual=run(settings,{heliodorStacks:'19'});
    assert.equal(auto.status,'supported',auto.reason);
    assert.equal(auto.primaryDps,manual.primaryDps,mode);
    const additive=battle=>battle.entries[0].details.appliedStats.damage.Ranged.additive;
    assert(additive(auto)<additive(run(settings,{heliodorStacks:'20'})),mode);
    assert.equal(run(settings,{heliodorEquipRound:'22'}).primaryDps,run(settings,{}, {...unit,jewel:'none'}).primaryDps,mode);
  }

  const restored=state.normalizeCalculatorState(JSON.parse(JSON.stringify({
    ...saved,jewels:[{...jewel,heliodorEquipRound:'42',heliodorStacks:'13'}],
  })),config).state.jewels.find(row=>row.typeId==='heliodor');
  assert.equal(restored.heliodorEquipRound,'42');
  assert.equal(restored.heliodorStacks,'13');
}));

test('Spinel and Fluorite resolve their native phases and preserve jewel rolls', async () => withCalculatorModules(async ({config,state,entries,loadModule}) => {
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const saved=state.createDefaultCalculatorState(config);
  const unit=entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='amon'));
  const jewel=(typeId,fields={})=>({...saved.jewels.find(row=>row.typeId===typeId),...fields});
  const calc=given=>resolveStatApplications(calculateJewelStats(given,unit,config).statApplications);
  const initialSpinel=jewel('spinel',{initialJewelPhase:true,acceleration:'2'});
  assert.equal(calc(initialSpinel).timeScale,4170/4096);
  assert.equal(calc({...initialSpinel,initialJewelPhase:false}).timeScale,5421/4096);
  const initialFluorite=jewel('fluorite',{initialJewelPhase:true,jewelUpgrade:'1'});
  const immature=calc(initialFluorite);
  const matured=calc({...initialFluorite,initialJewelPhase:false});
  for (const kind of ['Melee','Ranged','Splash']) {
    assert.equal(immature.damage[kind].total,(4096-3277+82)/4096);
    assert.equal(matured.damage[kind].total,(4096+819+82)/4096);
  }
  for (const phase of [immature,matured]) assert.equal(phase.damage.Spell.total,(4096+82)/4096);
  const restored=state.normalizeCalculatorState(JSON.parse(JSON.stringify({...saved,jewels:[initialSpinel,initialFluorite]})),config).state;
  for (const gem of [initialSpinel,initialFluorite]) {
    const restoredGem=restored.jewels.find(row=>row.typeId===gem.typeId);
    assert.equal(restoredGem.initialJewelPhase,true);
    assert.deepEqual(calc(restoredGem),calc(gem));
  }
}));

test('Lapis adds native physical damage after equipped ten-round boundaries', async () => withCalculatorModules(async ({config,state,entries,stats,loadModule}) => {
  const {projectLapisForRound}=await loadModule('/src/core/calculator/jewelStatSources.js');
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const saved=state.createDefaultCalculatorState(config);
  const jewel={...saved.jewels.find(row=>row.typeId==='lapis'),attackDamage:'10'};
  const unit={...entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='amon')),jewel:jewel.entryId};
  const project=(round,fields={})=>projectLapisForRound([{...jewel,...fields}],round)[0];
  for (const [round,expected] of [[1,'0'],[10,'0'],[11,'10'],[20,'10'],[21,'20'],[200,'190'],[201,'200'],[300,'200']]) {
    assert.equal(project(round).innateAd,expected);
  }
  assert.equal(project(20,{lapisEquipRound:'21'}).lapisInactive,true);
  assert.equal(project(30,{lapisEquipRound:'21'}).innateAd,'0');
  assert.equal(project(31,{lapisEquipRound:'21'}).innateAd,'10');
  assert.equal(project(300,{lapisEquipRound:'291'}).innateAd,'0');

  const resolved=given=>resolveStatApplications(calculateJewelStats(given,unit,config).statApplications);
  assert.equal(resolved(project(11)).damage.Ranged.additive,(4096+2*410)/4096);
  assert.equal(resolved(project(11)).damage.Spell.additive,1);
  assert.equal(resolved(project(11,{lapisEquipRound:'12'})).damage.Ranged.additive,1);
  const run=(round,fields={})=>{
    const settings={...saved.calculatorSettings,difficulty:'Normal',round};
    return calculateBattle({config,units:[unit],jewels:[{...jewel,...fields}],settings,buffs:saved.buffState,
      profile:stats.calculateProfileStats({calculatorSettings:settings,units:[unit]})});
  };
  assert.equal(run(181,{lapisEquipRound:'180'}).ordinaryDps,run(181,{innateAd:'10'}).ordinaryDps);
  assert(run(181,{lapisEquipRound:'180'}).ordinaryDps>run(181,{innateAd:'0'}).ordinaryDps);
  const restore=fields=>state.normalizeCalculatorState({...saved,jewels:[{...jewel,...fields}]},config).state.jewels.find(row=>row.typeId==='lapis');
  assert.equal(restore({lapisEquipRound:'180'}).lapisEquipRound,'180');
  assert.equal(restore({innateAd:'60'}).innateAd,'60');
}));

test('Natural Chrysoberyl always applies five stacks of each fixed combat roll', async () => withCalculatorModules(async ({config,state,entries,stats,loadModule}) => {
  const {updateJewelField}=await loadModule('/src/core/calculator/jewelHelpers.js');
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const saved=state.createDefaultCalculatorState(config);
  const jewel=saved.jewels.find(row=>row.typeId==='chrysoberyl');
  const expected={attackDamage:'50',attackSpeed:'25',skillDamage:'50',finalDamage:'5',acceleration:'10',cooldown:'50'};
  assert.deepEqual(jewel.fixedRolls,expected);
  for (const [key,value] of Object.entries(expected)) assert.equal(jewel[key],value);
  const stale={...jewel,...Object.fromEntries(Object.keys(expected).map(key=>[key,'0'])),jewelUpgrade:'1'};
  const unit={...entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='amon')),jewel:jewel.entryId};
  const result=calculateJewelStats(stale,unit,config);
  const native=resolveStatApplications(result.statApplications);
  assert.deepEqual(result.stats,{finalDamage:7,acceleration:10,attackSpeed:25,attackDamage:50,cooldown:50,skillDamage:50});
  assert.equal(native.damage.Ranged.additive,(4096+5*410)/4096);
  assert.equal(native.damage.Spell.additive,(4096+5*819)/4096);
  assert.equal(native.damage.Spell.total,(4096+5*41+82)/4096);
  assert.equal(native.attackSpeedFactor,(4096+5*205)/4096);
  assert.equal(native.timeScale,4478/4096); // Five compounded 1.018 behavior stacks.
  assert.equal(native.energyRegenBonus,5);
  const restored=state.normalizeCalculatorState({...saved,units:[unit],jewels:[stale]},config).state;
  const restoredJewel=restored.jewels.find(row=>row.typeId==='chrysoberyl');
  assert.equal(restoredJewel.attackDamage,'50');
  assert.equal(restoredJewel.jewelUpgrade,'1');
  assert.equal(updateJewelField([restoredJewel],jewel.entryId,'attackDamage','0')[0].attackDamage,'50');
  assert.equal(updateJewelField([restoredJewel],jewel.entryId,'jewelUpgrade','2')[0].jewelUpgrade,'2');
  const settings={...saved.calculatorSettings,difficulty:'Normal',round:180};
  const run=unit=>calculateBattle({config,units:[unit],jewels:restored.jewels,settings,buffs:saved.buffState,
    profile:stats.calculateProfileStats({calculatorSettings:settings,units:[unit]})});
  assert(run(restored.units[0]).ordinaryDps>run({...unit,jewel:'none'}).ordinaryDps);
}));

test('Mourning Jet shares base rolls and routes innate and enhancement to the observed unit', async () => withCalculatorModules(async ({config,state,entries,stats,loadModule}) => {
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const {jewelAssignmentIssue}=await loadModule('/src/core/calculator/jewelHelpers.js');
  const saved=state.createDefaultCalculatorState(config);
  const jewel={...saved.jewels.find(row=>row.typeId==='jet'),attackDamage:'20',finalDamage:'1',jewelUpgrade:'2'};
  const create=(unitId,fields={})=>({...entries.createUnitEntry(config.unitLibrary.find(row=>row.id===unitId)),jewel:jewel.entryId,...fields});
  const full=create('amon');
  const rolls=create('colossus',{jetReceivesInnate:false});
  const calc=unit=>calculateJewelStats(jewel,unit,config);
  const resolved=unit=>resolveStatApplications(calc(unit).statApplications);
  const types=config.JEWEL_TYPES;
  const issue=units=>jewelAssignmentIssue(units,[jewel],types);
  assert.equal(issue([full]),null);
  assert.equal(issue([rolls]),null);
  assert.equal(issue([rolls,full]),null);
  assert.match(issue([rolls,{...full,jetReceivesInnate:false}]),/Select which/);
  assert.match(issue([{...rolls,jetReceivesInnate:true},full]),/Select which/);
  assert.match(issue([{...full,count:2}]),/one-unit/);
  for (const kind of ['Melee','Ranged','Splash','Spell']) {
    assert.equal(resolved(rolls).damage[kind].total,(4096+41)/4096);
    assert.equal(resolved(full).damage[kind].total,(4096+41+819+2*82)/4096);
  }
  assert.equal(resolved(rolls).damage.Ranged.additive,(4096+2*410)/4096);
  assert.equal(calc(rolls).stats.finalDamage,1);
  assert.equal(calc(full).stats.finalDamage,25);
  const settings={...saved.calculatorSettings,difficulty:'Normal',round:180};
  const run=units=>calculateBattle({config,units,jewels:[jewel],settings,buffs:saved.buffState,
    profile:stats.calculateProfileStats({calculatorSettings:settings,units})});
  const restored=state.normalizeCalculatorState(JSON.parse(JSON.stringify({...saved,units:[full,rolls],jewels:[jewel]})),config).state;
  assert.equal(restored.units[1].jetReceivesInnate,false);
  assert.equal(run(restored.units).ordinaryDps,run([full,rolls]).ordinaryDps);
  assert(run([rolls]).ordinaryDps>run([{...rolls,jewel:'none'}]).ordinaryDps);
  assert(run([{...rolls,jetReceivesInnate:true}]).ordinaryDps>run([rolls]).ordinaryDps);
}));

test('Bold Agate shares its fixed buffs among at most three surviving recipients', async () => withCalculatorModules(async ({config,state,entries,stats,loadModule}) => {
  const {getEquippableJewels,jewelAssignmentIssue}=await loadModule('/src/core/calculator/jewelHelpers.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const saved=state.createDefaultCalculatorState(config);
  const jewel={...saved.jewels.find(row=>row.typeId==='agate'),jewelUpgrade:'2'};
  const create=unitId=>({...entries.createUnitEntry(config.unitLibrary.find(row=>row.id===unitId)),jewel:jewel.entryId});
  const recipients=['amon','colossus','marine'].map(create);
  const fourth=create('zealot');
  assert.equal(jewelAssignmentIssue(recipients,[jewel],config.JEWEL_TYPES),null);
  assert.match(jewelAssignmentIssue([...recipients,fourth],[jewel],config.JEWEL_TYPES),/Bold Agate can equip up to 3 units/);
  assert(getEquippableJewels([jewel],'none',recipients.slice(0,2),fourth).some(option=>option.value===jewel.entryId));
  assert(!getEquippableJewels([jewel],'none',recipients,fourth).some(option=>option.value===jewel.entryId));
  const settings={...saved.calculatorSettings,difficulty:'Normal',round:180};
  const run=(units,jewels)=>calculateBattle({config,units,jewels,settings,buffs:saved.buffState,
    profile:stats.calculateProfileStats({calculatorSettings:settings,units})});
  const unbuffed=run(recipients.map(unit=>({...unit,jewel:'none'})),[jewel]);
  const buffed=run(recipients,[jewel]);
  assert.equal(buffed.status,'supported');
  assert(buffed.ordinaryDps>unbuffed.ordinaryDps);
  for (const result of buffed.entries) {
    assert.equal(result.details.appliedStats.timeScale,4465/4096);
    assert.equal(result.details.appliedStats.damage.Spell.total,(4096+2*82)/4096);
  }
  assert.equal(run([...recipients,fourth],[jewel]).status,'unavailable');
}));

test('Topaz and Aquamarine enforce native recipient counts for each effect', async () => withCalculatorModules(async ({config,state,entries,loadModule}) => {
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {getEquippableJewels,jewelAssignmentIssue}=await loadModule('/src/core/calculator/jewelHelpers.js');
  const saved=state.createDefaultCalculatorState(config);
  const gem=id=>saved.jewels.find(row=>row.typeId===id);
  const create=id=>entries.createUnitEntry(config.unitLibrary.find(row=>row.id===id));
  const first=create('amon');
  const second=create('colossus');
  const third=create('marine');
  const equip=(jewel,units)=>units.map(unit=>({...unit,jewel:jewel.entryId}));
  const issue=(jewel,units)=>jewelAssignmentIssue(equip(jewel,units),[jewel],config.JEWEL_TYPES);
  for (const mythicEnabled of [false,true]) {
    const topaz={...gem('topaz'),mythicEnabled};
    assert.equal(issue(topaz,[first,second]),null);
    assert.match(issue(topaz,[first,second,third]),/up to 2 units/);
    assert(!getEquippableJewels([topaz],'none',equip(topaz,[first,second]),third).some(row=>row.value===topaz.entryId));
  }
  const ordinary=gem('aquamarine');
  const mythOne={...ordinary,mythicEnabled:true,mythicTargets:'1'};
  const mythTwo={...mythOne,mythicTargets:'2'};
  for (const aqua of [ordinary,mythOne]) {
    assert.match(issue(aqua,[first,second]),/up to 1 unit/);
    assert.equal(calculateJewelStats(aqua,first,config).effectiveRank,'RXD');
    assert(!getEquippableJewels([aqua],'none',equip(aqua,[first]),second).some(row=>row.value===aqua.entryId));
  }
  assert.equal(issue(mythTwo,[first]),null);
  assert.equal(issue(mythTwo,[first,second]),null);
  assert.equal(issue(mythTwo,[{...first,count:2}]),null);
  assert.match(issue(mythTwo,[first,second,third]),/up to 2 units/);
  for (const recipient of [first,second]) assert.equal(calculateJewelStats(mythTwo,recipient,config).effectiveRank,'SXD');
}));

test('a Pearl has one recipient and supplies Armor without a purchase command', async () => withCalculatorModules(async ({config,state,entries,stats,loadModule}) => {
  const {getEquippableJewels,jewelAssignmentIssue}=await loadModule('/src/core/calculator/jewelHelpers.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const saved=state.createDefaultCalculatorState(config);
  const marine=entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='marine'));
  const settings={...saved.calculatorSettings,difficulty:'Normal',round:180};
  const run=(units,jewels)=>calculateBattle({config,units,jewels,settings,buffs:saved.buffState,
    profile:stats.calculateProfileStats({calculatorSettings:settings,units})});
  const base=run([marine],[]);
  for(const [mythicEnabled,stacks] of [[false,100],[true,225]]) {
    const jewel={...saved.jewels.find(row=>row.typeId==='pearl'),mythicEnabled};
    const equipped={...marine,jewel:jewel.entryId};
    const second={...equipped,entryId:'second-pearl-recipient'};
    const result=run([equipped],[jewel]);
    const withUnavailableArmor=run([{...equipped,armor:30}],[jewel]);
    assert(result.ordinaryDps>base.ordinaryDps);
    assert.equal(withUnavailableArmor.ordinaryDps,result.ordinaryDps);
    assert.equal(result.entries[0].details.appliedStats.damage.Ranged.additive-
      base.entries[0].details.appliedStats.damage.Ranged.additive,stacks*41/4096);
    assert.match(jewelAssignmentIssue([{...equipped,count:2}],[jewel],config.JEWEL_TYPES),/up to 1 unit/);
    assert(!getEquippableJewels([jewel],'none',[equipped],second).some(option=>option.value===jewel.entryId));
    assert.equal(run([equipped,second],[jewel]).status,'unavailable');
  }
}));

test('Truth Sapphire expiration removes its native clock while keeping its other bonuses', async () => withCalculatorModules(async ({config,state,entries,stats,loadModule}) => {
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const {jewelAssignmentIssue}=await loadModule('/src/core/calculator/jewelHelpers.js');
  const saved=state.createDefaultCalculatorState(config);
  const jewel={...saved.jewels.find(row=>row.typeId==='sapphire'),attackDamage:'10',jewelUpgrade:'1'};
  const unit={...entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='amon')),jewel:jewel.entryId};
  const resolved=given=>resolveStatApplications(calculateJewelStats(given,unit,config).statApplications);
  assert.equal(resolved(jewel).timeScale,7578/4096);
  const expired={...jewel,sapphireExpired:true};
  assert.equal(resolved(expired).timeScale,1);
  assert.equal(resolved({...expired,acceleration:'2'}).timeScale,4170/4096);
  assert.equal(resolved(expired).damage.Ranged.additive,(4096+410)/4096);
  assert.equal(resolved(expired).damage.Spell.total,(4096+82)/4096);
  assert.equal(resolved({...expired,mythicEnabled:true}).timeScale,7782/4096);
  assert.equal(resolved({...expired,mythicEnabled:true,mythicSapphireExpired:true}).timeScale,5325/4096);
  assert.match(jewelAssignmentIssue([{...unit,count:2}],[jewel],config.JEWEL_TYPES),/Truth Sapphire can equip up to 1 unit/);
  const settings={...saved.calculatorSettings,difficulty:'Normal',round:180};
  const run=given=>calculateBattle({config,units:[unit],jewels:[given],settings,buffs:saved.buffState,
    profile:stats.calculateProfileStats({calculatorSettings:settings,units:[unit]})});
  assert(run(jewel).ordinaryDps>run(expired).ordinaryDps);
  const restored=state.normalizeCalculatorState({...saved,jewels:[expired]},config).state.jewels.find(row=>row.typeId==='sapphire');
  assert.equal(restored.sapphireExpired,true);
  assert.equal(run(restored).ordinaryDps,run(expired).ordinaryDps);
}));

test('Garnet, Amethyst, Emerald and Ruby each apply to one unit in either variant', async () => withCalculatorModules(async ({config,state,entries,stats,loadModule}) => {
  const {getEquippableJewels,jewelAssignmentIssue}=await loadModule('/src/core/calculator/jewelHelpers.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const saved=state.createDefaultCalculatorState(config);
  const amon=entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='amon'));
  const settings={...saved.calculatorSettings,difficulty:'Normal',round:180};
  const run=(units,jewels)=>calculateBattle({config,units,jewels,settings,buffs:saved.buffState,
    profile:stats.calculateProfileStats({calculatorSettings:settings,units})});
  for (const typeId of ['garnet','amethyst','emerald','ruby']) {
    for (const mythicEnabled of [false,true]) {
      const jewel={...saved.jewels.find(row=>row.typeId===typeId),mythicEnabled};
      const equipped={...amon,lb:5,jewel:jewel.entryId};
      const duplicate={...equipped,entryId:'second'};
      const issue=units=>jewelAssignmentIssue(units,[jewel],config.JEWEL_TYPES);
      assert.equal(issue([equipped]),null);
      assert.equal(run([equipped],[jewel]).status,'supported');
      assert.match(issue([{...equipped,count:2}]),/up to 1 unit/);
      assert(!getEquippableJewels([jewel],'none',[equipped],duplicate).some(option=>option.value===jewel.entryId));
      assert.equal(run([equipped,duplicate],[jewel]).status,'unavailable');
    }
  }
}));

test('NA 23.5 jewels resolve the catalog behavior for each active variant', async () => withCalculatorModules(async ({config,state,stats,loadModule}) => {
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const {getEquippableJewels}=await loadModule('/src/core/calculator/jewelHelpers.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const saved=state.createDefaultCalculatorState(config);
  const jewel=(typeId,fields={})=>({...saved.jewels.find(row=>row.typeId===typeId),...fields});
  const unit={entryId:'first',unitId:'amon',rank:'B',level:0,armor:0,lb:0,count:1};
  const native=(typeId,fields={})=>resolveStatApplications(
    calculateJewelStats(jewel(typeId,{mythicEnabled:true,...fields}),unit,config).statApplications);

  assert.equal(native('ruby').damage.Ranged.additive,4);
  assert.equal(native('ruby').movementAdditiveFactor,2);
  assert.equal(native('peridot').damage.Ranged.additive,2);
  assert.equal(native('opal').damage.Ranged.additive,2.25);
  assert.equal(native('sapphire').timeScale,7782/4096);
  assert.equal(native('sapphire',{mythicSapphireExpired:true}).timeScale,5325/4096);
  assert.equal(native('rubellite').timeScale,5100/4096);
  for (const kind of ['Melee','Ranged','Splash','Spell']) {
    assert.equal(native('rubellite').damage[kind].total,1.25);
    assert.equal(native('topaz').damage[kind].total,(4096+614)/4096);
    assert.equal(native('turquoise',{mythicRaptorKills:15}).damage[kind].total,(4096+12*123)/4096);
  }
  assert.equal(native('turquoise').damage.Ranged.total,1);
  assert.equal(native('turquoise').damage.Ranged.additive,2);
  assert.equal(native('turquoise',{mythicEnabled:false,mythicRaptorKills:8}).damage.Ranged.additive,1);
  assert.equal(native('turquoise',{mythicEnabled:false,mythicRaptorKills:8}).damage.Ranged.total,1);
  assert.equal(native('tanzanite',{attackDamage:'20'}).damage.Ranged.additive,(4096+2*410)/4096);

  const sapphire=jewel('sapphire',{mythicEnabled:true,mythicSapphireExpired:true});
  const turquoise=jewel('turquoise',{mythicEnabled:true,mythicRaptorKills:'7'});
  const restored=state.normalizeCalculatorState({...saved,jewels:[sapphire,turquoise]},config).state;
  assert(restored.jewels.find(row=>row.typeId==='sapphire').mythicSapphireExpired);
  assert.equal(restored.jewels.find(row=>row.typeId==='turquoise').mythicRaptorKills,'7');
  for (const id of ['opal','tanzanite','rubellite']) assert(restored.jewels.some(row=>row.typeId===id));

  const topaz=jewel('topaz',{mythicEnabled:true});
  const first={...unit,jewel:topaz.entryId};
  const second={...first,entryId:'second'};
  const third={...first,entryId:'third'};
  const assigned=[first,second];
  assert(!getEquippableJewels([topaz],'none',assigned,third).some(row=>row.value===topaz.entryId));
  assert(getEquippableJewels([topaz],topaz.entryId,assigned,second).some(row=>row.label.startsWith('Myth Topaz')));
  const settings={...saved.calculatorSettings,difficulty:'Normal',round:180};
  const run=(units,jewels)=>calculateBattle({config,units,jewels,settings,buffs:saved.buffState,
    profile:stats.calculateProfileStats({calculatorSettings:settings,units})});
  const two=run(assigned,[topaz]);
  assert.equal(two.status,'supported',two.reason);
  assert(two.primaryDps>run(assigned,[{...topaz,mythicEnabled:false}]).primaryDps);
  const tooMany=run([...assigned,third],[topaz]);
  assert.equal(tooMany.status,'unavailable');
  assert.match(tooMany.reason,/Myth Topaz can equip up to 2 units/);
}));

test('Additional Rune rounds before awakening and excludes equipped/Test slots', async () => withCalculatorModules(async ({config,state,stats,loadModule}) => {
  const {additionalStatsForRune,resolveAdditionalRune}=await loadModule('/src/core/calculator/additionalRune.js');
  const saved=state.createDefaultCalculatorState(config);
  const rune={...saved.runeLoadouts[1],runeType:'cosmos',runeLevel:'15',runeAwakening:'E',attackDamageBase:'10',attackSpeedBase:'10',critChanceBase:'10',critDamageBase:'10',accelerationBase:'5',enchantAttackDamage:'9'};
  assert.deepEqual(additionalStatsForRune(rune),{attackDamage:48,attackSpeed:8,skillDamage:0,critDamage:3,critChance:8,acceleration:2,finalDamage:0});
  assert.equal(resolveAdditionalRune({method:'manual',slot:'slot-1'},saved.runeLoadouts,'slot-1').unavailable,true);
  const runes=saved.runeLoadouts.map(r=>r.slot==='slot-2'?rune:r);
  const manual=stats.calculateAdditionalRuneSourceStats({enabled:true,method:'manual',slot:'slot-2'},runes,{},'slot-1');
  assert.equal(manual.finalStats.attackDamage,48);
  const average=resolveAdditionalRune({method:'average'},runes,'slot-1');
  assert.deepEqual(average.slots,['slot-2','slot-3','slot-4','slot-5']);
  assert.equal(average.stats.attackDamage,(48+3+3+3)/4);
  const profile=stats.calculateProfileStats({runeConstants:config,ownedRuneLoadouts:runes,calculatorSettings:{runeSlot:'slot-1'},additionalRuneState:{enabled:true,method:'average'}});
  assert(Number.isFinite(profile.combatStats.appliedStats.timeScale));
  assert(profile.combatStats.appliedStats.timeScale>1);
  assert(profile.combatStats.appliedStats.attackSpeedFactor>1);
  assert.equal(stats.calculateAdditionalRuneSourceStats({enabled:false,method:'average'},runes).finalStats.attackDamage,0);
}));

test('individual spell settings affect only the chosen estimate', async () => withCalculatorModules(async ({config,state,stats,scenario,loadModule}) => {
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const saved=state.createDefaultCalculatorState(config);
  const units=[{unitId:'amon',entryId:'a',count:1,rank:'B',level:0,lb:0,armor:0,jewel:'none'}, {unitId:'void-thrasher',entryId:'v',count:1,rank:'B',level:0,lb:0,armor:0,jewel:'none'}];
  const run=toggles=>{
    const settings={...saved.calculatorSettings,difficulty:'Normal',round:180,abilityToggles:toggles};
    const resolved=scenario.resolveScenario(settings);
    const profile=stats.calculateProfileStats({runeConstants:config,calculatorSettings:settings,difficultyState:resolved.difficulty,units});
    return calculateBattle({units,profile,settings,buffs:saved.buffState,jewels:saved.jewels,config});
  };
  const on=run({}),off=run({'void-thrasher':false});
  assert(on.thrasherDps>0);
  assert.equal(off.thrasherDps,0);
  assert.equal(on.ordinaryDps,off.ordinaryDps);
  assert.equal(on.primaryDps,off.primaryDps);
  assert(on.spellInclusiveDps>off.spellInclusiveDps);
}));

test('automatic optimizer recognizes spell-only upgrade gains and respects the spell switch', async () => withCalculatorModules(async ({config,state,loadModule}) => {
  const {optimizeUpgrades}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
  const saved=state.createDefaultCalculatorState(config);
  const original=config.UPGRADE_GROUPS.find(g=>g.id==='rookie');
  const group={...original,upgrades:original.upgrades.filter(u=>u.id==='skl-dmg')};
  const limited={...config,UPGRADE_GROUPS:[group],UPGRADE_GROUP_MAP:{rookie:group}};
  const snapshot={config:limited,settings:{...saved.calculatorSettings,difficulty:'Normal',round:180,startingSp:1000},units:[{unitId:'void-thrasher',entryId:'v',count:1,rank:'B',level:0,lb:0,armor:0,jewel:'none'}],jewels:[],runeLoadouts:saved.runeLoadouts,buffs:saved.buffState,baseInvestments:{rookie:{'skl-dmg':0}},maxEvaluations:100};
  const on=await optimizeUpgrades(snapshot);
  assert.equal(on.status,'supported',on.reason);
  assert(on.investments.rookie['skl-dmg']>0,'Enabled spell damage must make the skill upgrade eligible');
  assert(on.finalScore.coverage>on.baseScore.coverage);
  const off=await optimizeUpgrades({...snapshot,settings:{...snapshot.settings,abilityToggles:{'void-thrasher':false}}});
  assert.equal(off.status,'supported',off.reason);
  assert.equal(off.investments.rookie['skl-dmg'],0,'Disabled spells must not attract skill spending');
}));

test('gem selections apply bank balances, @sa caps and native behavior identities', async () => withCalculatorModules(async ({config,stats}) => {
  const profile=(gems,changes={})=>stats.calculateProfileStats({runeConstants:config,calculatorSettings:{xp:10000},buffState:{gems,bankMinerals:450,artifactSales:20,...changes}});
  const p=profile({'8':true,'43':true,'71':true});
  assert.equal(p.rawStats.attackDamage,10+30+225);
  assert.equal(p.rawStats.attackSpeed,10);
  const apps=p.combatStats.appliedStats.applications;
  assert.equal(apps.find(a=>a.behaviorId==='UnknownBehavior15').count,30);
  assert.equal(apps.find(a=>a.behaviorId==='UnknownBehavior152').count,45);
  assert.equal(apps.find(a=>a.behaviorId==='DamageDouble223').count,2);
  assert.equal(profile({'43':true},{bankMinerals:10000}).rawStats.attackDamage,60);
  assert.equal(profile({'43':false},{powerBankerPlus:true}).rawStats.attackDamage,0);
}));

test('Jewel upgrades apply the fixed catalog stacks to attacks and spells', async () => withCalculatorModules(async ({config,state,loadModule}) => {
  const {calculateJewelStats}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {resolveStatApplications}=await loadModule('/src/core/calculator/statStacking.js');
  const {jewels}=state.createDefaultCalculatorState(config);
  const unit={unitId:'amon',lb:0};
  for (const [typeId,stacks] of [['diamond',5],['olivine',15]]) {
    const jewel={...jewels.find(j=>j.typeId===typeId),jewelUpgrade:'5'};
    const result=calculateJewelStats(jewel,unit,config);
    const resolved=resolveStatApplications(result.statApplications);
    assert.equal(resolved.applications.find(app=>app.behaviorId==='UnknownBehavior162222222232432').count,stacks);
    for (const kind of ['Melee','Ranged','Splash','Spell']) {
      // SC2_FIXED_4096: each .02 catalog stack contributes 82 fixed units.
      assert.equal(resolved.damage[kind].total,1+stacks*82/4096);
    }
    assert.equal(resolved.damage.NoProc.total,1);
  }
}));
