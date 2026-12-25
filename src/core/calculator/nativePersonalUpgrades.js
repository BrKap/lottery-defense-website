import { behavior } from './statStacking';
import hidden235 from '../../data/euna/calculator/hiddenUnits235.json';

// SC2_FIXED_4096: earned AD uses integer stacks of the native 0.1 physical behavior.
export function earnedOvermindApplication(value, behaviorId = hidden235.personalUpgrades.overmindStackBehaviorId) {
  const requested=Number(value ?? 0);
  const count=Number.isFinite(requested) ? Math.max(0,Math.min(5,Math.floor(requested))) : 0;
  return behavior(behaviorId,count,'Native earned Overmind AD stacks');
}

// SC2_FIXED_4096: opt in through an explicit personal-source contract, checked
// against selected-map fields, attachment gates and native shared-source controls.
// Integer behavior counts keep .01 armor and .1 earned AD separately rounded;
// selected LB applies its actual TimeScale and damage fields in catalog order.
export function nativePersonalApplications(model, unit, { overmindEnabled = true, transferred = false } = {}) {
  const sources=model?.personalUpgrades ?? (transferred ? hidden235.personalUpgrades : null);
  if (!sources) return null;
  const armor=Number(unit.armor),lb=Number(unit.lb),requested=Number(unit.overmindStacks ?? 0);
  if (!Number.isSafeInteger(armor) || armor<0) return {valid:false,reason:'Armor enhancement must be a nonnegative whole number.'};
  if (!Number.isInteger(lb) || lb<0 || lb>=sources.limitBreakBehaviorIds.length) return {valid:false,reason:'Invalid limit break level.'};
  if (!Number.isFinite(requested)) return {valid:false,reason:'Invalid earned Overmind AD stacks.'};
  const applications=[behavior(sources.armorBehaviorId,armor,'Native armor enhancement')];
  if (lb) applications.push(behavior(sources.limitBreakBehaviorIds[lb],1,'Native limit break'));
  if (overmindEnabled) applications.push(earnedOvermindApplication(requested,sources.overmindStackBehaviorId));
  return {valid:true,applications};
}
