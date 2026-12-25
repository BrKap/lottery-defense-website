import {rustCritical,criticalProfile} from './damageKernel.js';
export {bonusHitOutcomes} from './damageKernel.js';
import { q, add, sub, mul, div, fromDecimal, toNumber } from './fixedPoint.js';

export function calculateCriticalExpectation(stats = {}, tormentReduction = 0, multiCritWeight = 1) {
  const cc = Math.max(0, Number(stats.critChance ?? 0));
  const mc = Math.max(0, Math.min(45, Number(stats.multiCrit ?? 0)));
  const pCrit = Math.min(cc, 100) / 100;
  const pMultiCrit = mc > 0 ? Math.min(cc / 3, 100) / 100 : 0;
  const extraMC = cc >= 300 ? Math.floor((cc - 300) / 20) : 0;
  const averageMC = mc * pMultiCrit + extraMC;
  // SC2_FIXED_4096: modeled crit-damage scalar/reduction uses the fixed helper.
  // Probabilities, average MC and the final expected multiplier below remain
  // analytical expectations; empirical 0.667 is preserved, not double-corrected.
  const reducedCD = mul(add(100, q(Number(stats.critDamage ?? 0))), sub(1, div(tormentReduction, 100)));
  const multiplier = (1 - pCrit) + pCrit * (1 + reducedCD / 100 + reducedCD * 0.667 * averageMC * multiCritWeight / 100);
  return { pCrit, pMultiCrit, extraMC, averageMC, reducedCD, multiplier };
}

// SC2_FIXED_4096: cache6 MapScript displays half the integer roll threshold.
// Native handlers use 200/600 (Ranged), 400/1200 (Splash); other kinds do
// not enter these handlers. CD scalar, torment literal and /1.5 are fixed.
// Roll probabilities, binomial MC mean and final DPS multiplier are analytical
// averages. The hit resolver applies these scalars to the absorbed operand.
export function calculateNativeCriticalExpectation(stats = {}, tormentReduction = 0, damageKind = 'Ranged', sourceFraction = 1) {
  const cc = Math.max(0, Number(stats.critChance ?? 0));
  const reduction = toNumber(fromDecimal((100 - tormentReduction) / 100, 'nearest-half-away'));
  // SC2_FIXED_4096: add merge CD as the actual script increments before
  // Torment. The remaining profile CD retains the existing conversion.
  const nominalCD=Number(stats.critDamage ?? 0)-(stats.mergeCriticalDamage ?? 0);
  const profile=criticalProfile(cc,Number(stats.multiCrit ?? 0),damageKind,nominalCD,stats.mergeCriticalFraction ?? 0,reduction);
  // SC2_FIXED_4096: the profile multiplier is a wide preview only.
  // Rust applies the fixed source fraction after the script creates each packet.
  return {...profile,...(sourceFraction===1 ? {} : {sourceFraction,multiplier:1+(profile.multiplier-1)*sourceFraction}),reducedCD:profile.criticalScalar*100,
    ...(stats.combinedMultiCrit===true ? {combinedMultiCrit:true} : {}),
    damageKind,model:'native-handler-average'};
}

// SC2_FIXED_4096: the same Rust implementation resolves damage and
// shield transitions in the calculator, optimizer and rolling worker.
export function criticalShieldOutcomes(absorbed,factors,critical,shield,life) {
  return rustCritical(absorbed,factors,critical,shield,life,true);
}
export function criticalBonusDamage(absorbed,factors,critical,remainingPool=Infinity,shieldLeft=0) {
  if (!(critical?.pCrit>0 && absorbed>0 && remainingPool>0)) return 0;
  return rustCritical(absorbed,factors,critical,shieldLeft,remainingPool,false);
}
