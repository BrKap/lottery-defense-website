import { behavior, percentModifier } from './statStacking';
import { unitUpgradeAccess } from './unitUpgradeAccess';

// SC2_FIXED_4096: UI roll steps encode counts (Galaxy jewel array indices
// 1..6), not literal percentages. Native SD is .2 per displayed 10-point step;
// acceleration is TimeScale 1.018 per displayed 2-point step; CA is +1 energy.
const rolls = {
  attackDamage: ['DamageDouble2426', 10], attackSpeed: ['DamageDouble24232', 5],
  skillDamage: ['DamageDouble24222', 10], finalDamage: ['UnknownBehavior16222222223243', 1],
  acceleration: ['UnknownBehavior183', 2], cooldown: ['UnknownBehavior1122', 10],
};
// Names are verified against gv_D9F4E35A[3][type] and enUS GameStrings.
const innate = {
  garnet: ['DamageDouble24262', 1], amethyst: ['DamageDouble242623', 1],
  emerald: ['DamageDouble2426232', 1], pearl: ['DamageDouble243', 100],
  ruby: ['DamageDouble242624', 1], sapphire: ['UnknownBehavior16222222223233', 1],
  topaz: ['DamageDouble242625', 1], bloodstone: ['DamageDouble242624222', 1],
  jet: ['DamageDouble2426242222', 1],
  agate: ['DamageDouble24262422222', 1], hyacinth: ['DamageDouble2426242222222', 1],
  padparadscha: ['UnknownBehavior16222222223233222', 1],
  rubellite: ['DamageDouble242624222223', 1],
};
const heliodorOpeningStacks = 20;
const heliodorLastDecayRound = 280;

// SC2_FIXED_4096: expiry events remove one integer catalog behavior stack.
// The 0.1 attack-damage fraction per remaining stack is applied in the
// fixed stat resolver. Apply only boundaries that completed after equip.
export function projectHeliodorForRound(jewels, round) {
  if (!Number.isInteger(round)) return jewels;
  return jewels.map(jewel => {
    if (jewel.typeId !== 'heliodor' || (jewel.heliodorStacks ?? 'auto') !== 'auto') return jewel;
    const firstRound = Math.max(1, Math.floor(Number(jewel.heliodorEquipRound)) || 1);
    if (round < firstRound) return {...jewel, heliodorInactive: true};
    const completedBoundaries = Math.floor(Math.min(round - 1, heliodorLastDecayRound) / 20);
    const earlierBoundaries = Math.floor(Math.min(firstRound - 1, heliodorLastDecayRound) / 20);
    return {...jewel, heliodorStacks: String(heliodorOpeningStacks - (completedBoundaries - earlierBoundaries))};
  });
}

// Lapis gains one native stack after each completed tenth round through 290.
export function projectLapisForRound(jewels, round) {
  if (!Number.isInteger(round)) return jewels;
  return jewels.map(jewel => {
    if (jewel.typeId !== 'lapis' || (jewel.innateAd ?? 'auto') !== 'auto') return jewel;
    const firstRound = Math.max(1, Math.floor(Number(jewel.lapisEquipRound)) || 1);
    if (round < firstRound) return { ...jewel, lapisInactive: true };
    const completedBoundaries = Math.floor(Math.min(round - 1, 290) / 10);
    const earlierBoundaries = Math.floor(Math.min(firstRound - 1, 290) / 10);
    return { ...jewel, innateAd: String(10 * Math.min(20, completedBoundaries - earlierBoundaries)) };
  });
}

export function resolveJewelVariant(jewel, type) {
  if (type.id === 'lapis') {
    const innateAd = (jewel.innateAd ?? 'auto') === 'auto' ? 0 : Number(jewel.innateAd);
    return { ...type, innateBehavior: ['UnknownBehavior1622222222323323', innateAd / 10], innateStats: { attackDamage: innateAd } };
  }
  if (type.id === 'heliodor') {
    const requested = Number(jewel.heliodorStacks ?? heliodorOpeningStacks);
    const stacks = Number.isInteger(requested) ? Math.max(0, Math.min(heliodorOpeningStacks, requested)) : heliodorOpeningStacks;
    return {...type, innateBehavior: ['UnknownBehavior16222222223233232', stacks], innateStats: { attackDamage: stacks * 10 }};
  }
  // The timed innate phases start when the jewel is equipped.
  if (type.id === 'spinel') return jewel.initialJewelPhase
    ? { ...type, innateStats: {} }
    : { ...type, innateBehavior: ['UnknownBehavior162222222232332', 1] };
  if (type.id === 'fluorite') return jewel.initialJewelPhase
    ? { ...type, innateBehavior: ['UnknownBehavior202', 1], innateStats: { finalDamage: -80 } }
    : { ...type, innateBehavior: ['UnknownBehavior1622222222323322', 1] };
  if (!type.mythic || jewel.mythicEnabled !== true) return type;
  const variants = {
    garnet: { innateBehavior: ['DamageDouble2426225', 1], innateStats: { attackDamage: 250, attackSpeed: 30 } },
    amethyst: { innateBehavior: ['DamageDouble2426233', 1], innateStats: { acceleration: 40 } },
    aquamarine: { condition: { effectiveRank: jewel.mythicTargets === '2' ? 'SXD' : 'RXD' } },
    emerald: { innateBehavior: ['DamageDouble242623222', 1], innateStats: { finalDamage: 45 }, condition: { minimumLb: 3 } },
    pearl: { innateBehavior: ['DamageDouble243', 225], innateStats: { attackDamage: 225 } },
    ruby: { innateBehavior: ['DamageDouble2426244', 1], innateStats: { attackDamage: 300 } },
    peridot: { innateBehavior: ['DamageDouble24262423', 1], innateStats: { attackDamage: 100 } },
    // SC2_FIXED_4096: the two phases use catalog clock multipliers. The
    // selected round does not establish when the jewel was equipped.
    sapphire: jewel.mythicSapphireExpired
      ? { innateBehavior: ['UnknownBehavior1622222222323332', 1], innateStats: { acceleration: 30 } }
      : { innateBehavior: ['UnknownBehavior162222222232333', 1], innateStats: { acceleration: 90 } },
    opal: { innateBehavior: ['DamageDouble242624232', 1], innateStats: { attackDamage: 125 } },
    topaz: { innateBehavior: ['DamageDouble2426252', 1], innateStats: { finalDamage: 15 } },
    turquoise: { innateBehavior: ['DamageDouble24262522', 1], innateStats: {
      attackDamage: 100, finalDamage: 3 * mythicRaptorStacks(jewel),
    } },
  };
  return { ...type, ...variants[type.id] };
}

// The death trigger adds one behavior per qualifying kill. The catalog caps
// these integer stacks at twelve.
export const mythicRaptorStacks = jewel => Math.max(0, Math.min(12, Math.floor(Number(jewel.mythicRaptorKills) || 0)));

// SC2_FIXED_4096: select the active phase of the fixed 6480 game-second
// catalog behavior. The scenario supplies no elapsed time since equip.
export const isPadparadschaLocked = jewel => jewel?.typeId === 'padparadscha' && jewel.padparadschaLocked === true;
export const hasPadparadschaAttackLock = (unit, jewels) =>
  unit.unitId !== 'artifact' && unit.unitId !== 'helper' && isPadparadschaLocked(jewels.find(jewel => jewel.entryId === unit.jewel));

// Both Jet targets get the rolls, and the map applies the other effects to one.
const receivesJetExtraEffects = (type, unit) => type.id !== 'jet' || unit.jetReceivesInnate !== false;

export const jewelEnhancementApplies = (type, unit) => type.canUpgrade && receivesJetExtraEffects(type, unit);

export function jewelInnateApplies(jewel, type, unit) {
  if (isPadparadschaLocked(jewel) || !receivesJetExtraEffects(type, unit)) return false;
  if (type.id === 'sapphire' && jewel.mythicEnabled !== true && jewel.sapphireExpired === true) return false;
  if (type.id === 'emerald') {
    // The map checks Limit Break once when it adds the persistent behavior.
    if (jewel.emeraldActivation === 'unqualified') return false;
    if (jewel.emeraldActivation === 'qualified') return unitUpgradeAccess(unit)?.lb === true;
  }
  const { minimumLb } = type.condition;
  return minimumLb === undefined || Number(unit.lb) >= minimumLb;
}

export function jewelStatApplications(jewel, type, unit) {
  type = resolveJewelVariant(jewel, type);
  const applications = [];
  for (const [key, [id, step]] of Object.entries(rolls)) {
    const value = type.fixedRolls?.[key] ?? jewel[key];
    applications.push(behavior(id, Number(value) / step, `Jewel ${key} roll`));
  }
  if (jewelInnateApplies(jewel, type, unit)) {
    if (type.innateBehavior) applications.push(behavior(...type.innateBehavior, `${type.name} innate`));
    else if (innate[type.id]) applications.push(behavior(...innate[type.id], `Jewel ${type.name} innate`));
    else for (const [key, value] of Object.entries(type.innateStats)) applications.push(percentModifier(key, value, `Jewel ${type.name} empirical innate`));
  }
  if (type.id === 'turquoise' && jewel.mythicEnabled === true) {
    applications.push(behavior('DamageDouble242625222', mythicRaptorStacks(jewel), 'Myth Turquoise Golden Raptor kills'));
  }
  // SC2_FIXED_4096: Galaxy applies integer stacks of the catalog's .02
  // total-damage modifier, including Spell. Olivine applies the same count three times.
  if (jewelEnhancementApplies(type, unit)) {
    const stacks = Number(jewel.jewelUpgrade) * (type.gameTypeId === 20 ? 3 : 1);
    applications.push(behavior('UnknownBehavior162222222232432', stacks, `Jewel ${type.name} upgrade`));
  }
  return applications;
}
