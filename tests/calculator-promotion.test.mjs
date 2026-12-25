import assert from 'node:assert/strict';
import test from 'node:test';
import {renderToStaticMarkup} from 'react-dom/server';
import React from 'react';
import {withCalculatorModules} from '../scripts/calculator/load-calculator-modules.mjs';

test('NA Promotion applies each earned milestone to the selected unit with abilities disabled',async()=>withCalculatorModules(async({config,entries,scenario,loadModule})=>{
 const {calculateUnitDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
 const {calculateSecondarySpells}=await loadModule('/src/core/calculator/secondarySpellCalculation.js');
 const {percentModifier}=await loadModule('/src/core/calculator/statStacking.js');
 const wave=scenario.calculateScenario({gameMode:'Classic',difficulty:'Normal',round:180,torment:0});
 const stats={attackDamage:50,attackSpeed:0,critChance:0,critDamage:0,finalDamage:0};
 const profile={combatStats:{stats,statApplications:[percentModifier('attackDamage',50,'Test AD')],gpCountThreshold:0,abilitiesEnabled:false}};
 const context={config,scenario:wave,profile,jewels:[]};
 for(const unitId of ['pride-of-augustgrad','sky-fury']){
  const unit=entries.createUnitEntry(config.unitLibrary.find(row=>row.id===unitId));
  const run=(promotionKills)=>calculateUnitDamage({...unit,promotionKills},context);
  const base=run(499),energy=run(500),range=run(1000),full=run(2000);
  assert.equal(base.details.appliedStats.energyRegenBonus,0);
  assert.equal(energy.details.appliedStats.energyRegenBonus,5);
  assert.equal(energy.details.appliedStats.rangeBonus,0);
  assert.equal(range.details.appliedStats.rangeBonus,2);
  assert.equal(run(1999).details.hitDamage,base.details.hitDamage);
  assert.equal(full.details.appliedStats.damage.Ranged.additive,2.5);
  assert.equal(full.details.appliedStats.damage.Spell.additive,1);
  assert.equal(full.details.appliedStats.energyRegenBonus,5);
  assert.equal(full.details.appliedStats.rangeBonus,2);
  assert(full.perUnitDps>base.perUnitDps);
  assert.equal(run(10000).perUnitDps,full.perUnitDps);
  if(unitId==='sky-fury'){
   const boost=calculateUnitDamage({...unit,promotionKills:500},{...context,abilitiesEnabled:true});
   assert.equal(boost.details.selfBuff.uptime,8*15/250);
  }
  // The secondary resolver shares the same stat applications. Probe its
  // damage families independently without asserting any pending cast behavior.
  const secondary=(damageKind,promotionKills)=>calculateSecondarySpells([{...unit,promotionKills}],{
    ...context,settings:{abilitiesEnabled:true},
   },[{id:`${unitId}:test`,unitId,name:'Stat fixture',baseDamage:100,damageKind,
    armorReduction:'1',baseEnergyRegen:10,energyCost:50,minimumLocalInterval:1}]).entries[0];
  assert.equal(secondary('Ranged',499).hitDamage,150);
  assert.equal(secondary('Ranged',2000).hitDamage,250);
  assert.equal(secondary('Spell',2000).hitDamage,100);
  assert.equal(secondary('Ranged',500).phases[0].worldEnergyRegen,15);
 }
 const marine=entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='marine'));
 const normal=calculateUnitDamage(marine,context);
 const copied=calculateUnitDamage({...marine,promotionKills:2000},context);
 assert.equal(copied.details.hitDamage,normal.details.hitDamage);
 assert.equal(copied.details.appliedStats.energyRegenBonus,0);
}));

test('Promotion input stays per entry across save normalization and appears only on eligible units',async()=>withCalculatorModules(async({config,entries,state,loadModule})=>{
 const {default:BuildUnitsTab}=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/tabs/BuildUnitsTab.jsx');
 const {CalculatorConfigProvider}=await loadModule('/src/core/calculator/CalculatorConfigContext.jsx');
 const saved=state.createDefaultCalculatorState(config);
 const unit=(id)=>entries.createUnitEntry(config.unitLibrary.find(row=>row.id===id));
 const sky=unit('sky-fury'),second=unit('sky-fury'),pride=unit('pride-of-augustgrad'),marine=unit('marine');
 const updated=state.updateBuildUnit([sky,second,pride,marine],sky.entryId,'promotionKills',2000.9);
 assert.deepEqual(updated.map(row=>row.promotionKills),[2000,0,0,undefined]);
 assert.equal(state.updateBuildUnit(updated,marine.entryId,'promotionKills',2000)[3],marine);
 const restored=state.normalizeCalculatorState({...saved,units:updated},config).state;
 assert.deepEqual(restored.units.map(row=>row.promotionKills),[2000,0,0,undefined]);
 const html=renderToStaticMarkup(React.createElement(CalculatorConfigProvider,{value:{calculator:config}},React.createElement(BuildUnitsTab,{
  units:state.hydrateUnits(restored.units,config),jewels:[],results:[],
 })));
 assert.equal((html.match(/aria-label="Sky Fury Promotion kills per unit"/g)??[]).length,2);
 assert.match(html,/aria-label="Pride of Augustgrad Promotion kills per unit"/);
 assert.doesNotMatch(html,/aria-label="Marine Promotion/);
 assert.match(html,/aria-label="Sky Fury Promotion kills per unit"[^>]*value="2000"/);
}));
