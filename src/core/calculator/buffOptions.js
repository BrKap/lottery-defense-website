export const ADDITIONAL_RUNE_STAT_KEYS = ['attackDamage', 'attackSpeed', 'critChance', 'critDamage', 'finalDamage', 'acceleration', 'skillDamage'];
export { ADDITIONAL_RUNE_METHODS } from './additionalRune.js';
export const canUseBless = title => ['Divine', 'The One', 'The One II', 'The Zero'].includes(title);
export const getSuperBuffGem = buffs => buffs.superBuff ? 'standard' : buffs.superBuffPlus ? 'plus' : 'none';

export const PRIMARY_ENEMY_ROLLS = { none: 'None', superShield: 'Super Shield', rampage: 'Rampage' };

export function selectedPrimaryEnemyRoll(buffs) {
  if (Object.hasOwn(PRIMARY_ENEMY_ROLLS, buffs.primaryEnemyRoll)) return buffs.primaryEnemyRoll;
  return buffs.superShield === true ? 'superShield' : 'none';
}

export function hasShieldMasterGem(buffs) {
  return Object.hasOwn(buffs.gems ?? {},54) ? buffs.gems[54] === true : Boolean(buffs.shieldMaster);
}

export function getRuneAffixOptions(options, oppositeValue, currentValue) {
  // Keep a conflicting legacy selection visible until the user changes it.
  return options.filter(option => option.value === 'None' || option.value !== oppositeValue || option.value === currentValue)
    .map(option => option.value !== 'None' && option.value === oppositeValue && option.value === currentValue
      ? { ...option, label: `${option.label} (saved duplicate — reselect)`, disabled: true } : option);
}
