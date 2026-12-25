import upgradeAccess from './unitUpgradeAccess.json';
import personalModels from './nativePersonalModels.json';
import supplementalUnits from './supplementalUnits.json';
import catalog from './unitCatalog.json';
import expansion from './unitExpansion.json';
import recipes from './unitRecipes.json';
import basicWeapons from './basicWeaponModels.json';
import primaryAreaDamageKinds from './primaryAreaDamageKinds.json';
import sweepTargetPlanes from './sweepTargetPlanes.json';
import primaryRadialTargetPlanes from './primaryRadialTargetPlanes.json';
import nonAttackingUnits from './nonAttackingUnits.json';
import sourceWeapons from './sourceWeaponModels.json';
import abilityAttacks from './abilityAttackModels.json';
import summonModels from './summonModels.json';
import hidden235 from './hiddenUnits235.json';

export const DATA_REVISION = 'euna-23.5-hidden-2026-12-03';
// Native catalog links support research and race filtering. Rounded API weapon
// summaries never supply DPS operands; empirical models retain their values.
const attachNativeEvidence = unit => ({
  ...unit,
  upgradeAccess: upgradeAccess.units[unit.id] ?? unit.upgradeAccess,
  ...((personalModels.legacyUnits?.[unit.id] ?? personalModels.exceptionalLegacyUnits?.[unit.id]) ? {personalStatModel:personalModels.legacyUnits?.[unit.id] ?? personalModels.exceptionalLegacyUnits[unit.id]} : {}),
  ...(unit.calculationStatus === 'pending-source' ? {
    calculationReason: 'Base weapon data recovered; effect execution and grade scaling need verification.',
  } : {}),
});
const attachBasicWeapon = unit => {
  const summonModel=summonModels[unit.id];
  if(summonModel) return {...unit,summonModel,baseDamage:0,baseInterval:17.5,defensePen:0,attacks:0,calculationStatus:'estimated-spells',calculationReason:summonModel.description};
  const hiddenModel = hidden235.weaponModels[unit.id];
  let model = basicWeapons.units[unit.id] ?? sourceWeapons.units[unit.id] ?? abilityAttacks.units[unit.id];
  if (hiddenModel) {
    model = { ...hiddenModel, personalUpgrades: hidden235.personalUpgrades,
      ...(unit.upgradeAccess.level ? {veterancy: hidden235.veterancy} : {}) };
  }
  // SC2_FIXED_4096: explicitly audited direct-primary contracts select shared
  // native personal behaviors; legacy fitted and magazine models remain separate.
  if(model && personalModels.units[unit.id])model={...model,...personalModels.units[unit.id]};
  if(model?.splashRings && primaryAreaDamageKinds[unit.id])model={
    ...model,areaDamageKind:primaryAreaDamageKinds[unit.id],
    ...sweepTargetPlanes.primary[unit.id],...primaryRadialTargetPlanes[unit.id],
  };
  if (!model) {
    const nonAttacking = nonAttackingUnits[unit.id];
    // SC2_FIXED_4096: audited absence of a direct attack is exactly zero;
    // no interval, stat multiplier or critical expectation is evaluated.
    return nonAttacking ? { ...unit, calculationStatus: 'non-attacking',
      calculationReason: nonAttacking.reason, baseDamage: 0, attacks: 0,
      defensePen: 0 } : unit;
  }
  return { ...unit, baseDamage: model.baseDamage, baseInterval: model.baseInterval,
    attackSpeed: model.baseInterval, attacks: model.attacks, defensePen: model.defensePen,
    weapon: model.weapon, raceFlags: model.raceFlags ?? [model.raceFlag], gradeModel: 'native',
    damageAdjustment: 1, speedAdjustment: 1, nativeWeapon: model,
    calculationStatus: model.abilityCycle ? 'estimated-spells' : model.sourceOnly ? 'estimated-attacks' : 'basic-attacks',
    calculationReason: model.abilityCycle ? model.description ?? 'Sustained autocast average against an in-range target. Physical splash modifiers apply; attack speed does not shorten the cast cycle. Initial energy, travel and interrupted casts are excluded.' : model.sourceOnly ? 'Source-based phasing beam average. Runtime timing and enabled state remain unverified; assumes an active in-range phasing attack. Setup, initial hits and interruptions are excluded.' : model.description ?? `${model.channel ? `${model.channel.state} channel estimate` : 'Basic attack estimate'}${model.eligibility?.plane === 'Ground' ? ' against an eligible in-range ground target' : ''}; unmodeled abilities contribute no damage.${model.combatMode ? ' '+model.combatMode+'.' : ''}${model.pendingEffects?.length ? ' Pending: '+model.pendingEffects.join(', ')+'.' : ''}`,
  };
};
export const UNIT_LIBRARY = [
  ...catalog.map(unit => ({ ...expansion.find(row => row.id === unit.id), ...unit, attackSpeed: unit.baseInterval })),
  ...expansion.filter(unit => !catalog.some(existing => existing.id === unit.id)).map(unit => ({ ...unit, name:unit.id==='ursadak-male-exotic' ? 'Exotic Ursadak' : unit.name, attackSpeed: unit.baseInterval })),
  ...hidden235.units,
  ...supplementalUnits,
].map(attachNativeEvidence).map(attachBasicWeapon);
export const UNIT_RECIPES = Object.fromEntries(recipes.map(recipe => [recipe.unitId, recipe]));
export const INGREDIENT_ALIASES = { Spart: 'goliath', Goliath: 'goliath' };
// Preserved empirical rank inputs. Native weapon models use the separately
// verified catalog behaviors in core/calculator/rankStatSources.js.
export const RANK_BONUSES = {
  D: { ad: 0, as: 0, provisional: true }, C: { ad: 0, as: 0, provisional: true },
  B: { ad: 0, as: 0 }, A: { ad: 0, as: 0, provisional: true },
  S: { ad: 10, as: 0 }, SS: { ad: 20, as: 0 }, SSS: { ad: 30, as: 0 },
  X: { ad: 40, as: 0 }, XD: { ad: 50, as: 0 }, SXD: { ad: 50, as: 25 }, RXD: { ad: 100, as: 50 },
};
