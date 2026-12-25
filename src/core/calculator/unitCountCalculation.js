import rules from '../../data/euna/calculator/unitCountRules.json';
import roster from '../../data/euna/calculator/unitExpansion.json';
import hidden235 from '../../data/euna/calculator/hiddenUnits235.json';
import { behavior, resolveStatApplications } from './statStacking';

const catalogIds=new Map([...roster,...hidden235.units].map(unit=>[unit.id,unit.catalogId]));
const eligible=new Set([...rules.eligibleCatalogIds,...hidden235.units
  .filter(unit=>unit.eligibleForUnitCountEffects).map(unit=>unit.catalogId)]);
// SC2_FIXED_4096: Galaxy unlocks four count tiers and strengthens them
// at the second set of GP thresholds. All tier comparisons are integers.
export function uniqueUnitProgression(gp) {
  return {
    gpCountThreshold:1+[9,21,33,45].filter(threshold=>gp>=threshold).length,
    gpCountBonusStacks:3+[57,69,81,93].filter(threshold=>gp>=threshold).length,
  };
}

export function hasUniqueUnitBonus(unitId,totalCount,maxUniqueCount) {
  return eligible.has(catalogIds.get(unitId)) && Number.isSafeInteger(totalCount) &&
    totalCount>0 && totalCount<=maxUniqueCount;
}

// SC2_FIXED_4096: resolve individual catalog .1 fractions and effects.
// The positive stacks affect physical damage. Penalties also affect Spell
// damage and energy regeneration. Nominal AD is for display.
export function unitCountEffects(unitId,totalCount,{summoned=false,gpCountThreshold=0,gpCountBonusStacks=3}={}) {
  const applies=!summoned && eligible.has(catalogIds.get(unitId));
  const stacks=applies && Number.isSafeInteger(totalCount) ? Math.min(rules.maxPenaltyStacks,Math.max(0,totalCount-rules.threshold)) : 0;
  const unique=applies && !stacks && hasUniqueUnitBonus(unitId,totalCount,gpCountThreshold);
  const applications=stacks ? [behavior(rules.penaltyBehavior,stacks,'Duplicate unit penalty')]
    : unique ? [behavior('dbufff2',gpCountBonusStacks,'Unique unit bonus')] : [];
  const resolved=resolveStatApplications(applications);
  const bonusStacks=resolved.applications.find(row=>row.behaviorId==='dbufff2')?.count ?? 0;
  return {eligible:applies,totalCount,stacks,bonusStacks,attackDamage:10*(bonusStacks-stacks),
    energyRegenDelta:resolved.energyRegenBonus,spellDamageFraction:resolved.damage.Spell.additive-1,applications};
}
