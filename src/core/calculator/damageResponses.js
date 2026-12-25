import {FIXED_SCALE,fromDecimal,toNumber,div,sub,q} from './fixedPoint';
import {catalogFixed} from './statStacking';

// SC2_FIXED_4096: verified native catalog fractions. Incoming responses apply
// to each hit in sequence. Their aggregate is an analytical rate conversion,
// NOT a new fixed engine operand: rounding .02 * .1 first loses ~2.5% here.
export const TOC_RESPONSE='0.02';
export const TORMENT_RESPONSES={18:'0.5',19:'0.25',20:'0.1'};
export const SUPER_SHIELD_RESPONSE='0.333';

// SC2_FIXED_4096: observed game ticks and the native active response are exact
// operands. The independent shield exposure is a wide analytical mean.
const superShieldActiveFraction=toNumber(catalogFixed(SUPER_SHIELD_RESPONSE));
export function superShieldCoverage(doubleTime,shieldMaster,targetTimeScale=1) {
  // The native 3.36/4.8 periodic registrations deliver once every 54/77 ticks
  // after the initial callback. Shield Master skips alternate applications.
  const periodTicks=doubleTime ? 54 : 77;
  // SC2_FIXED_4096: 1.75 target-local seconds is exactly 28 local ticks.
  // Round only when scheduling expiry. This matches observed ticks 28 and
  // 19. Slowed clocks and continuous refresh are source-based estimates.
  const durationTicks=Math.ceil(28/targetTimeScale);
  return Math.min(1,durationTicks/(periodTicks*(shieldMaster ? 2 : 1)));
}
export function averageSuperShieldResponse(uptime) {
  return 1-(1-superShieldActiveFraction)*uptime;
}

// SC2_FIXED_4096: keep the active catalog fraction separate until each
// hit has passed through the fixed response chain, armor and damage floor.
export function superShieldHitPhases(baseFactors,uptime) {
  return [
    {weight:1-uptime,factors:baseFactors},
    {weight:uptime,factors:[...baseFactors,superShieldActiveFraction]},
  ];
}
export function incomingResponsePhases(scenario,debuffPhases=[{weight:1,factors:[]}],hitPhases=scenario.hitResponsePhases) {
  const base=hitPhases ?? [{weight:1,factors:scenario.responseFactors ?? [scenario.scenarioFactor ?? 1]}];
  return base.flatMap(hit=>debuffPhases.map(debuff=>({
    weight:hit.weight*debuff.weight,
    factors:[...hit.factors,...debuff.factors],
    ...(debuff.armorLoss ? {armorLoss:debuff.armorLoss} : {}),
    ...(debuff.corrosiveStacks ? {corrosiveStacks:debuff.corrosiveStacks} : {}),
  })));
}

// SC2_FIXED_4096: keep the existing response chain, then add the active
// impact response on the same grid. The NA 23.5 forward mixed receipt
// applied Prison after the preexisting support responses.
export function appendIncomingResponse(phases,literal) {
  const factor=toNumber(catalogFixed(literal));
  return phases.map(phase=>({...phase,factors:[...phase.factors,factor]}));
}

export function scenarioDamageResponses(scenario,combinedDebuffFactor) {
  const difficultyLiteral=scenario.mode==='ToC' ? TOC_RESPONSE : scenario.difficulty.damageInflicted/100;
  const difficulty=toNumber(catalogFixed(difficultyLiteral));
  const literal=TORMENT_RESPONSES[scenario.torment.key];
  const torment=literal ? toNumber(catalogFixed(literal)) : sub(1,div(scenario.torment.damageTakenReduction,100));
  return [difficulty,torment,q(combinedDebuffFactor),q(scenario.enemy.intrinsic_damage_taken_fraction)];
}
export {applyDamageResponses} from './incomingHit.js';
// SC2_FIXED_4096: ideal equivalent workload is an analytical inverse, not a
// simulated attack. Keep the exact rational product of quantized fractions,
// then round the required workload UP once to the 1/4096 grid. This preserves
// small ToC/torment factors without inventing a rounded composite modifier.
export function equivalentResponseWork(work,factors,averageFactor=1) {
  let numerator=fromDecimal(work),denominator=1n;
  if(numerator<0n) throw new RangeError('Equivalent damage workload cannot be negative.');
  for(const factor of factors) {
    const fixed=fromDecimal(factor);
    if(fixed<=0n) throw new RangeError('Damage response factors must be positive.');
    numerator*=FIXED_SCALE;denominator*=fixed;
  }
  if (!Number.isFinite(averageFactor) || averageFactor<=0) throw new RangeError('Average damage response must be finite and positive.');
  // Coverage factors are analytical expectations. Convert only after taking
  // the fixed operands' exact product, then round the combined work upward.
  if (averageFactor!==1) return Math.ceil(Number(numerator)/Number(denominator)/averageFactor)/Number(FIXED_SCALE);
  return toNumber((numerator+denominator-1n)/denominator);
}
