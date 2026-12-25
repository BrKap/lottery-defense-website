import models from '../../data/euna/calculator/gravitonPrisonModels.json';
import weaponEligibility from '../../data/euna/calculator/weaponTargetEligibility.json';
import {appendIncomingResponse,incomingResponsePhases} from './damageResponses';
import {averageAttacksPerKill,weaponAttacksPerKill} from './enemyArmor';
import {fixedDivide,toNumber} from './fixedPoint';
import {catalogFixed} from './statStacking';
import { calculateExposure, expectedTargetContact } from './enemyExposure';

const [prison] = models;
const localDuration=catalogFixed(prison.targetDurationSeconds);
const period=catalogFixed(prison.pulsePeriod);

// SC2_FIXED_4096: pulses start immediately and use fixed catalog offsets on
// the target clock. Arrival, survival and occupied target-seconds stay wide.
function prisonContact(scenario,exposure) {
  const {enemy}=scenario;
  const targetClock=catalogFixed(scenario.enemyTimeScale ?? 1);
  const duration=toNumber(fixedDivide(localDuration,targetClock));
  const lifetime=Math.max(0,exposure.averageMobLife);
  const occupiedSeconds=expectedTargetContact(duration,lifetime);
  const averageTargets=Math.min(exposure.spawned,exposure.mobSeconds/enemy.seconds);
  const targetCapacity=Number.isFinite(averageTargets) ? Math.max(0,averageTargets) : 0;
  // On a wave shorter than the full lock, each creep has at most one cast
  // available before death. The separate occupancy bound covers longer waves.
  const arrivalRate=lifetime<=duration ? exposure.spawned/enemy.seconds : Infinity;
  const castCapacity=occupiedSeconds>0 ? Math.min(targetCapacity/occupiedSeconds,arrivalRate) : 0;
  return {lifetime,occupiedSeconds,targetCapacity,castCapacity,targetClock};
}

export function gravitonPrisonTiming(model,time,worldRegen,scenario,exposure=calculateExposure(scenario)) {
  const {lifetime,occupiedSeconds,targetCapacity,targetClock}=prisonContact(scenario,exposure);
  const interval=worldRegen>0 && time>0 && occupiedSeconds>0 && targetCapacity>0
    ? Math.max(model.energyCost/worldRegen,model.acquisitionFloorSeconds,occupiedSeconds/Math.max(1,targetCapacity))
    : Infinity;
  let expectedPulses=0;
  if (lifetime>0 && targetCapacity>0) {
    for (let i=0;i<model.pulses;i++) {
      const worldOffset=toNumber(fixedDivide(period*BigInt(i),targetClock));
      expectedPulses+=Math.max(0,1-worldOffset/lifetime);
    }
  }
  return {valid:true,interval,targetCapacity,expectedPulses,occupiedSeconds};
}
export const GRAVITON_PRISON_INCOMING_FRACTION = prison.ownIncomingFraction;
export const GRAVITON_PRISON_ID = prison.id;

export function liftedSpellTargeting(targetPlane,exposure) {
  if (!targetPlane || !exposure?.airborneFraction) return null;
  // A ground search centered on a weapon's impact has already picked its
  // main target. Its main hit is unavailable whenever that target is lifted.
  if (targetPlane==='ground-impact') return {availability:1-exposure.airborneFraction,prisonFraction:0};
  const prisonFraction = exposure.prisonFraction ?? exposure.airborneFraction;
  return targetPlane==='ground-only' ? {availability:1-exposure.groundUnavailable,prisonFraction:0}
    : {availability:1,prisonFraction};
}

// SC2_FIXED_4096: cast intervals are reused from the spell damage model.
// Coverage divides expected occupied target-seconds by wave mob-seconds.
// Ground weapons can switch targets across the lane. Their interruption
// estimate uses the probability that every available target is lifted.
function combinedCastRate(entries) {
  return entries.reduce((sum, entry) => sum + entry.count * entry.phases.reduce(
    (rate, phase) => rate + phase.weight / phase.interval, 0), 0);
}

export function limitGravitonPrisonCasts(entries, scenario, exposure) {
  const castRate = combinedCastRate(entries);
  if (!(castRate>0)) return;
  const {castCapacity}=prisonContact(scenario,exposure);
  const share=Math.min(1,castCapacity/castRate);
  if (share === 1) return;
  for (const entry of entries) {
    entry.perUnitDps *= share;
    entry.fullDps *= share;
    entry.multiTargetRaw *= share;
    for (const phase of entry.phases) {
      phase.interval = share > 0 ? phase.interval / share : Infinity;
      phase.perUnitDps *= share;
      phase.multiTargetRaw *= share;
    }
  }
}

export function gravitonPrisonExposure(entries, scenario, exposure) {
  const {enemy}=scenario;
  const castRate = combinedCastRate(entries);
  const {occupiedSeconds}=prisonContact(scenario,exposure);
  const activeTargetSeconds=castRate*enemy.seconds*occupiedSeconds;
  const airborneFraction = exposure.mobSeconds > 0 ? Math.min(1, activeTargetSeconds / exposure.mobSeconds) : 0;
  const averageTargets = Math.max(1, exposure.mobSeconds / enemy.seconds);
  return { airborneFraction, groundUnavailable: airborneFraction ** averageTargets, contactSeconds:occupiedSeconds };
}

export function combineAirborneExposure(prison, beams, enemy, exposure) {
  const beamFraction = beams.reduce((sum, beam) => sum + (beam?.airborneFraction ?? 0), 0);
  if (!beamFraction) return prison;
  const prisonFraction = prison?.airborneFraction ?? 0;
  const airborneFraction = Math.min(1,prisonFraction + beamFraction);
  const averageTargets = Math.max(1,exposure.mobSeconds / enemy.seconds);
  return {airborneFraction, prisonFraction, groundUnavailable:airborneFraction ** averageTargets};
}

// SC2_FIXED_4096: Prison's response is applied to each native hit before
// armor. Shield/life work, exposure and retargeting are average conversions.
// Area hits retain their separate search eligibility. Only source-verified
// ordinary weapon planes enter this adjustment.
export function gravitonPrisonWeaponRates(weapon, exposure, scenario, damage, armorReduction, responses, criticalMultiplier) {
  if (!exposure?.airborneFraction || !weapon || (weapon.magazine && !weapon.targetEligibility)) return null;
  // Sustained channels use an explicitly audited target filter. An inherited
  // fallback alone cannot establish eligibility for the executing effect.
  if (weapon.channel && !weapon.targetEligibility && weapon.effect !== 'OracleWeaponDamage') return null;
  // An autocast must qualify through its own target filters. Its dummy
  // weapon, if present, does not govern ability acquisition.
  const eligibility = weapon.abilityCycle ? weapon.abilityCycle.targetEligibility
    : weapon.targetEligibility ?? weaponEligibility[weapon.weapon];
  if (eligibility?.ground !== true) return null;
  if (eligibility.air === false) {
    return { availability: 1 - exposure.groundUnavailable, directDamageFactor: 1 };
  }
  const prisonFraction = exposure.prisonFraction ?? exposure.airborneFraction;
  if (eligibility.air !== true || !(damage > 0) || !prisonFraction) return null;

  const directDamageFactor=prisonHitDamageFactor(prisonFraction,scenario,damage,armorReduction,responses,criticalMultiplier);
  return { availability: 1, directDamageFactor, prisonFraction };
}

// SC2_FIXED_4096: apply the catalog response before armor on each direct
// or verified airborne area hit. Lift exposure and wave work are averages.
export function prisonHitDamageFactor(prisonFraction,scenario,damage,armorReduction,responses,criticalMultiplier) {
  if (!prisonFraction || !(damage>0)) return 1;
  const ordinary=responses?.ordinary ?? incomingResponsePhases(scenario);
  const firstBatch=responses?.firstBatch ?? scenario.firstBatchHitResponsePhases;
  const attacks=phases=>weaponAttacksPerKill(damage,armorReduction,scenario,phases,criticalMultiplier);
  const lifted=phases=>attacks(appendIncomingResponse(phases,GRAVITON_PRISON_INCOMING_FRACTION));
  const normalWork=averageAttacksPerKill(scenario,attacks(ordinary),firstBatch ? attacks(firstBatch) : undefined);
  const liftedWork=averageAttacksPerKill(scenario,lifted(ordinary),firstBatch ? lifted(firstBatch) : undefined);
  const ratio=liftedWork>0 ? normalWork/liftedWork : 1;
  return 1+prisonFraction*(ratio-1);
}
