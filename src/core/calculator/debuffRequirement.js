import {calculateBattle} from './battleCalculation';
import {calculateRollingAverageReference} from './rollingAverageReference';
import {hasCorrosiveAcidProviders} from './corrosiveAcidCalculation';

function waveRate(scenario) {
  return scenario.rollingMode
    ? calculateRollingAverageReference(scenario).incomingAverageDps
    : scenario.requiredDps;
}

// SC2_FIXED_4096: each battle resolves native hits and deadlines on the
// fixed grid. The conversion between two build averages is a wide ratio.
// Keeping it out of the optimizer avoids a second pass for every purchase.
export function equivalentDebuffTarget(before,current,referenceDps,buildDps) {
  const after=current*(referenceDps/buildDps);
  return {before,after,referenceDps,reductionPercent:before>0 ? 100*(1-after/before) : null};
}

export function compareDebuffRequirements(input, army) {
  if (army.status !== 'supported' || army.incomplete || !(army.spellInclusiveDps > 0)) return null;
  const active = Object.values(army.supports.enemyDebuffs).some(effect => effect.uptime > 0);
  // A spell can amplify its own impact even when the selected shared
  // uptime is zero. Match the actual damaging casts to their response IDs
  // and let the second battle decide whether the target changed.
  const ownImpact=army.secondarySpellEntries?.some(row=>row.fullDps>0 &&
    Object.hasOwn(army.supports.enemyDebuffs,row.id));
  if (!active && !ownImpact && !army.prisonTargeting?.airborneFraction && !hasCorrosiveAcidProviders(input.units) &&
      !army.shrine?.phases?.some(phase => phase.id === 'corruption') &&
      !(army.supports.legacyDebuffFactor > 1)) return null;

  const baseline = calculateBattle({...input, ignoreSharedDebuffs:true});
  if (baseline.status !== 'supported' || !(baseline.spellInclusiveDps > 0)) return null;
  const before = waveRate(baseline.scenario);
  const current = waveRate(army.scenario);
  if (!(before > 0 && current > 0)) return null;
  const target=equivalentDebuffTarget(before,current,baseline.spellInclusiveDps,army.spellInclusiveDps);
  // SC2_FIXED_4096: resolve the same build with amplification first, then
  // armor loss. The wide differences telescope even for non-linear hit floors.
  // Reuse the actual battle when there is no possible armor contribution.
  const armor=hasCorrosiveAcidProviders(input.units) ||
    Object.values(army.supports.enemyDebuffs).some(effect=>effect.armorLoss>0 && effect.uptime>0);
  const amplified=armor ? calculateBattle({...input,ignoreArmorDebuffs:true}) : army;
  if (amplified.status==='supported' && !amplified.incomplete && amplified.spellInclusiveDps>0) {
    const rate=waveRate(amplified.scenario);
    if (rate>0) target.amplificationOnly=equivalentDebuffTarget(before,rate,baseline.spellInclusiveDps,amplified.spellInclusiveDps).after;
  }
  if (Math.abs(before-target.after)<1/4096 &&
      Math.abs(before-(target.amplificationOnly ?? before))<1/4096) return null;
  return target;
}
