import {armorHit,rustPacket,rustBreak,weaponHits} from './damageKernel.js';
import corrosiveAcid from '../../data/euna/calculator/corrosiveAcidModel.json';
import {add,div,mul,sub} from './fixedPoint';
import {catalogFixed} from './statStacking';
import {toNumber} from './fixedPoint';
import {incomingResponsePhases} from './damageResponses';
import {enemyDebuffPhases} from './enemyDebuffPhases';

// SC2_FIXED_4096: 23.4 native creep controls match this complement form,
// including its upward reciprocal boundary. Catalog .01 is 41/4096, not 40.
// Validated for positive armor, full/zero effect armor application and 10000
// damage; fractional penetration uses the same formula as an explicit estimate.
export function nativeRatioArmorFraction(armor) {
 if(!Number.isFinite(armor)||armor<0) throw new RangeError('Enemy armor must be finite and nonnegative.');
 return armorHit(true,1,armor,1,'ratio',0);
}
export function equivalentArmorFraction(armor,formula='ratio') {
 // Early flat armor depends on the actual per-hit amount. Preserve its prior
 // pooled-DPS approximation until the generic army conversion models each hit.
 return formula==='flat' ? div(1,add(1,mul(armor,'0.01'))) : nativeRatioArmorFraction(armor);
}
// SC2_FIXED_4096: imports store either a nominal penetration percentage or
// one derived from the native getter. Resolve the remaining armor coefficient
// as a single catalog literal. Both import forms produce the same fixed value.
export function effectArmorMultiplier(penetrationPercent) {
 return toNumber(catalogFixed((100-penetrationPercent)/100));
}

export function nativeArmorHit(incoming,armor,armorReduction=1,formula='flat',minimumDamage=.5) {
 return armorHit(true,incoming,armor,armorReduction,formula,minimumDamage);
}

export function weaponHitResponses({scenario,enemyDebuffs}) {
  const enemy=scenario.enemy;
  if (!Number.isFinite(scenario.equivalentWorkPerKill) || !enemy?.lifeArmorFormula || !enemy?.shieldArmorFormula) return null;
  let debuffs,ordinary;
  const phases=base=>incomingResponsePhases(scenario,debuffs ??= enemyDebuffPhases(enemyDebuffs),base);
  return {
    get ordinary() { return ordinary ??= phases(); },
    firstBatch:scenario.firstBatchHitResponsePhases ? phases(scenario.firstBatchHitResponsePhases) : null,
  };
}

// A build clears the first batch once and the regular cohorts repeatedly.
// Average attack work by kill count, then convert the whole wave's work back
// to equivalent damage. Mixing incoming factors first would move the floor.
export function averageAttacksPerKill(scenario,attacksPerKill,firstBatchAttacks=attacksPerKill) {
  const firstShare=scenario.firstBatchKillShare ?? 0;
  return firstShare>0 ? attacksPerKill*(1-firstShare)+firstBatchAttacks*firstShare : attacksPerKill;
}
export function equivalentDamagePerAttack(scenario,attacksPerKill,firstBatchAttacks,report) {
  const averageAttacks=averageAttacksPerKill(scenario,attacksPerKill,firstBatchAttacks);
  const averageWork=scenario.firstBatchKillShare>0 ? scenario.fullWaveEquivalentWork/scenario.enemy.count : scenario.equivalentWorkPerKill;
  if(report) Object.assign(report,{averageWork,averageAttacks});
  return averageAttacks>0 ? averageWork/averageAttacks : 0;
}

// SC2_FIXED_4096: life loses the incoming amount minus the truncated
// prevented portion. Multiplying by the complementary fraction instead
// loses a tick when the product falls between two fixed values.
export function lifeHitAfterResponse(incoming,armor,armorReduction,formula,minimumDamage=.5) {
  return armorHit(false,incoming,armor,armorReduction,formula,minimumDamage);
}

// SC2_FIXED_4096: Rust resolves response credit and the shield/life
// armor order before converting the results back to grid values.
export function nativeLifePacket(damage,factors,armor,armorReduction,formula,minimumDamage=.5) {
  return rustPacket(false,damage,factors,armor,armorReduction,formula,minimumDamage);
}
export function nativeShieldPacket(damage,factors,armor,armorReduction,formula,minimumDamage=.5) {
  return rustPacket(true,damage,factors,armor,armorReduction,formula,minimumDamage);
}
export function shieldBreakHit(shieldHit,shieldDamage,remainingShield,health,armor,armorReduction,formula) {
  return rustBreak(shieldHit,shieldDamage,remainingShield,health,armor,armorReduction,formula);
}
export function shieldOverflowLifeLoss(overflow,life,armor,armorReduction,formula) {
  return rustBreak(overflow,overflow,0,life,armor,armorReduction,formula).lifeLoss;
}

// SC2_FIXED_4096: Each confirmed application subtracts one life and shield
// armor before that same impact's penetration, armor and fixed hit floor.
// Keep the signed armor. The 23.5 native creep uses ratio mitigation above
// zero and adds the effective armor loss below zero. Required DPS continues
// to use its original, undebuffed enemy workload.
export function armorAfterReduction(armor,loss) {
  return loss ? sub(armor,loss) : armor;
}

const MAX_CORROSIVE_STACKS=corrosiveAcid.maxStacks;

export function corrosiveArmorStages(scenario,stacksByImpact) {
  return stacksByImpact?.map(stacks=>{
    const corrosiveStacksAtImpact=Math.min(MAX_CORROSIVE_STACKS,stacks);
    return {...scenario,corrosiveStacksAtImpact,
      effectiveArmor:armorAfterReduction(scenario.effectiveArmor,corrosiveStacksAtImpact),
      effectiveShieldArmor:armorAfterReduction(scenario.effectiveShieldArmor,corrosiveStacksAtImpact)};
  });
}

// SC2_FIXED_4096: the impact stage has already subtracted its own Corrosion.
// Retained Corrosion shares that cap. Warp reduces the remaining armor independently.
export function armorForIncomingPhase(armor,{corrosiveStacks=0,armorLoss},corrosiveStacksAtImpact=0) {
  const retained=Math.min(corrosiveStacks,MAX_CORROSIVE_STACKS-corrosiveStacksAtImpact);
  return armorAfterReduction(armorAfterReduction(armor,retained),armorLoss);
}

// SC2_FIXED_4096: the engine checks for a full point at the start of
// each damage packet. Even 4095/4096 shields let the next hit reach life.
export function activeShield(shield) {
  return shield>=1 ? shield : 0;
}

// SC2_FIXED_4096: resolve each response, native armor and minimum hit
// before averaging. At the shield break, use native overflow for the base
// hit and a separate expected NoProc remainder for the critical bonus.
// The surrounding attack counts and critical multipliers remain wide.
export function averageWeaponHits(damage,armorReduction,scenario,phases,critical=1,minimumDamage=.5) {
  const {reducedHP:life,reducedShield,effectiveArmor,effectiveShieldArmor,enemy}=scenario;
  const armorFor=(phase,shield)=>armorForIncomingPhase(
    shield ? effectiveShieldArmor : effectiveArmor,phase,scenario.corrosiveStacksAtImpact);
  return weaponHits(damage,armorReduction,minimumDamage,life,activeShield(reducedShield),
    enemy?.lifeArmorFormula,enemy?.shieldArmorFormula,phases,critical,armorFor);
}

export function weaponAttacksPerKill(damage,armorReduction,scenario,phases,critical=1) {
  return averageWeaponHits(damage,armorReduction,scenario,phases,critical).attacks;
}

export function equivalentWeaponHit(damage,armorReduction,scenario,responses,critical=1,report) {
  const hits=phases=>averageWeaponHits(damage,armorReduction,scenario,phases,critical);
  const ordinary=hits(responses.ordinary);
  const first=responses.firstBatch ? hits(responses.firstBatch) : undefined;
  if(report) Object.assign(report,{ordinary,first,firstShare:scenario.firstBatchKillShare ?? 0,
    life:scenario.reducedHP,shield:activeShield(scenario.reducedShield),
    lifeFactor:scenario.baselineMitigation,shieldFactor:scenario.shieldMitigation,
    factors:scenario.responseFactors,coverage:scenario.superShieldFactor*scenario.enemyAmplifierFactor,
    total:scenario.fullWaveEquivalentWork,count:scenario.enemy.count});
  return equivalentDamagePerAttack(scenario,ordinary.attacks,first?.attacks,report);
}
