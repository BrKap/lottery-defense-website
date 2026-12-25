import supportModels from '../../data/euna/calculator/supportAbilityModels.json';
import coverageReasons from '../../data/euna/calculator/abilityCoverageReasons.json';
import {UNIT_ABILITY_CATALOG as catalog,MODELED_ABILITIES,groupUnitAbilities,isAbilityEnabled} from './abilitySettings';

// SC2_FIXED_4096: categorical coverage only; this adds no damage formula.
// Reuse the same map/manual/control/alias policy as the Abilities menu.
export function enabledIncompleteAbilities(units,settings) {
  const enabled=settings?.abilitiesEnabled!==false;
  const groups=(enabled ? groupUnitAbilities(catalog,units) : []).map(group=>({...group,
    abilities:group.abilities.filter(ability=>isAbilityEnabled(settings,ability.id)).map(ability=>{
      const coverageReason=coverageReasons[ability.id]?.coverageReason;
      return coverageReason ? {...ability,coverageReason} : ability;
    }),
  })).filter(group=>group.abilities.length>0);
  for(const ability of catalog) {
    if(ability.status!=='passive' || !units.some(unit=>unit.unitId===ability.unitId && Number(unit.count)>0))continue;
    let group=groups.find(row=>row.unitId===ability.unitId);
    if(!group){group={unitId:ability.unitId,name:ability.unitName,abilities:[]};groups.push(group);}
    group.abilities.push(ability);
  }
  // Model notes describe the assumptions behind an included estimate.
  // Keep them distinct from commands that lack a calculation entirely.
  for(const model of MODELED_ABILITIES) {
    const reason=model.incompleteReason ?? supportModels[model.id]?.incompleteReason;
    if(!reason)continue;
    const count=units.filter(unit=>unit.unitId===model.unitId&&Number(unit.count)>0).reduce((sum,unit)=>sum+Number(unit.count),0);
    if(!(count>0)||(model.incompleteBelowCount&&count>=model.incompleteBelowCount)||!isAbilityEnabled(settings,model.id))continue;
    const ability=catalog.find(row=>row.id===model.spellId) ?? (model.executionOverride ?
      {id:model.spellId,unitName:model.name,name:model.spellName,unitId:model.unitId} : null);
    if(!ability)continue;
    let group=groups.find(row=>row.unitId===model.unitId);
    if(!group){group={unitId:model.unitId,name:ability.unitName,abilities:[]};groups.push(group);}
    group.abilities.push({...ability,coverageReason:reason,modeled:true});
  }
  return groups;
}
