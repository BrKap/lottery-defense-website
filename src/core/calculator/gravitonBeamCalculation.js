import nemesisBeam from '../../data/euna/calculator/gravitonBeamModel.json';
import selendisBeam from '../../data/euna/calculator/selendisBeamModel.json';
import {isAbilityEnabled} from './abilitySettings';
import {calculateJewelStats} from './damageCalculation';
import {div} from './fixedPoint';
import {applyUnitUpgradeAccess,hasTanzaniteTransfer} from './unitUpgradeAccess';
import {nativePersonalApplications} from './nativePersonalUpgrades';
import {nativeRankApplications} from './rankStatSources';
import {resolveUnitModifiers} from './statStacking';
import {unitCountEffects} from './unitCountCalculation';

const models = {[nemesisBeam.unitId]:nemesisBeam, [selendisBeam.unitId]:selendisBeam};

// SC2_FIXED_4096: native caster clocks are resolved before computing
// continuous cast budgets. Life depletion, sampled target availability,
// repeat opportunities and lift overlap are round averages.
export function estimateGravitonBeamExposure(maximumRate, enemy, exposure, occupiedFraction, healthWorkShare = 1, unitId = nemesisBeam.unitId) {
  const model = models[unitId];
  const {seconds} = enemy;
  const life = Math.max(0, exposure.averageMobLife);
  const averageTargets = Math.max(1, exposure.mobSeconds / seconds);
  if (!(maximumRate > 0 && exposure.mobSeconds > 0 && life > 0)) {
    return {unitId:model.unitId, airborneFraction:0, castShare:0};
  }

  const healthyFraction = 1 - model.minimumLifeFraction * healthWorkShare;
  const groundFraction = 1 - occupiedFraction;
  const healthyTargetChance = 1 - (1 - healthyFraction * groundFraction) ** averageTargets;
  const healthySeconds = life * healthyFraction;
  const availableCasts = exposure.spawned * (1 + healthySeconds / model.targetDurationSeconds);
  const remainingLifeAtCast = life * (1 - healthyFraction / 2);
  const liftSeconds = Math.min(model.targetDurationSeconds, remainingLifeAtCast);
  const occupancyRate = groundFraction * exposure.mobSeconds / (seconds * liftSeconds);
  const castRate = Math.min(maximumRate * healthyTargetChance, availableCasts / seconds, occupancyRate);
  return {
    unitId:model.unitId,
    airborneFraction:Math.min(groundFraction, castRate * seconds * liftSeconds / exposure.mobSeconds),
    castShare:castRate / maximumRate,
    contactSeconds:liftSeconds,
  };
}

export function calculateGravitonBeamExposure(units, context, occupiedFraction, unitId = nemesisBeam.unitId) {
  const model = models[unitId];
  if (!isAbilityEnabled(context.settings,model.id)) return null;
  const providers = units.filter(unit => unit.unitId === model.unitId && Number(unit.count) > 0);
  if (!providers.length) return null;
  const {config,jewels,profile,scenario,godOfTimeFactor,waveExposure} = context;
  const weapon = config.unitLibrary.find(template => template.id === model.unitId)?.nativeWeapon;
  const count = providers.reduce((sum, unit) => sum + Number(unit.count), 0);
  const duplicates = unitCountEffects(model.unitId,count).applications;
  const secondsPerCast = model.localCooldownSeconds ?? model.localRechargeSeconds;
  const maximumRate = providers.reduce((sum, input) => {
    const unit = applyUnitUpgradeAccess(input,jewels);
    const jewel = jewels.find(row => row.entryId === unit.jewel);
    const result = calculateJewelStats(jewel,unit,config);
    const personal = nativePersonalApplications(weapon,unit,{overmindEnabled:false,transferred:hasTanzaniteTransfer(unit,jewels)});
    if (result.status !== 'supported' || personal?.valid === false) return sum;
    const {timeScale} = resolveUnitModifiers(profile,scenario,[
      ...result.statApplications,...duplicates,...(personal?.applications ?? []),
      ...nativeRankApplications(result.effectiveRank ?? unit.rank),
    ]);
    return sum + Number(unit.count) * Math.max(0,div(timeScale,godOfTimeFactor)) / secondsPerCast;
  },0);
  const healthWork = scenario.reducedHP / scenario.baselineMitigation;
  const shieldWork = scenario.reducedShield / scenario.shieldMitigation;
  const healthWorkShare = healthWork + shieldWork > 0 ? healthWork / (healthWork + shieldWork) : 1;
  return estimateGravitonBeamExposure(maximumRate,scenario.enemy,waveExposure,occupiedFraction,healthWorkShare,unitId);
}
