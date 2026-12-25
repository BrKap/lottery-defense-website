import psiBladeModels from '../../data/euna/calculator/psiBladeModels.json';
import psionicLiftModels from '../../data/euna/calculator/psionicLiftModels.json';
import supportModels from '../../data/euna/calculator/supportAbilityModels.json';
import energizeModel from '../../data/euna/calculator/energizeModel.json';
import {energyWithRefill} from './energyRefill';
import {add, div, mul} from './fixedPoint';
import {isAbilityEnabled} from './abilitySettings';

const models = [...psiBladeModels, ...psionicLiftModels];
const supportLossModels = Object.entries(supportModels)
  .filter(([,model]) => model.ordinaryLossSecondsPerCast)
  .map(([key,model]) => ({key,...model}));

export function supportAttackLossActivity(unit, settings, scenario, castBudgets) {
  const model = supportLossModels.find(candidate => candidate.unitId === unit.unitId);
  if (!model || !castBudgets?.[model.key]) return null;
  const enabled = isAbilityEnabled(settings, model.id);
  const budget = castBudgets[model.key].find(row => !row.virtual && row.entryId === unit.entryId);
  const expectedCasts = enabled && budget ? budget.casts / budget.count : 0;
  // SC2_FIXED_4096: the shared cast budget already resolves fixed energy and
  // clocks. Lost seconds are paired observational averages. Interpolate
  // between difficulty endpoints and apply once per expected cast.
  const {normal, hallOfFame} = model.ordinaryLossSecondsPerCast;
  const difficultyShare = Math.max(0, Math.min(1, scenario.difficulty.accelerationReduction / 50));
  const secondsPerCast = normal + difficultyShare * (hallOfFame - normal);
  const lossFraction = Math.min(1, expectedCasts * secondsPerCast / scenario.enemy.seconds);
  return {valid:true, abilityId:model.id, name:model.ordinaryLossAbilityName, enabled,
    expectedCasts, secondsPerCast, activeFraction:1-lossFraction, lossFraction, ordinaryLossPercent:lossFraction*100};
}

export function energizeAttackLossActivity(unit,settings,provider) {
  if (unit.unitId!=='artosilope' || !provider?.rate || !(provider.nativeMinimumCastInterval>0)) return null;
  const abilityId='artosilope:MothershipCoreEnergize';
  if (!isAbilityEnabled(settings,abilityId)) return null;
  // SC2_FIXED_4096: the shared cast budget already supplies native fixed
  // energy and clock operands. Cast rates as a share of native saturation
  // and paired hit fractions are interpolated as wide averages.
  const rate=provider.rate*provider.nativeMinimumCastInterval;
  const curve=energizeModel.ordinaryAttackCurve;
  const upper=curve.findIndex(point=>point.fractionOfSaturatedRate>=rate);
  let activeFraction=(curve[upper] ?? curve.at(-1)).ordinaryAttackShare;
  if (upper>0) {
    const low=curve[upper-1],high=curve[upper];
    const share=(rate-low.fractionOfSaturatedRate)/(high.fractionOfSaturatedRate-low.fractionOfSaturatedRate);
    activeFraction=low.ordinaryAttackShare+share*(high.ordinaryAttackShare-low.ordinaryAttackShare);
  }
  const lossFraction=1-activeFraction;
  return {valid:true,abilityId,name:'Energize',enabled:true,activeFraction,lossFraction,
    ordinaryLossPercent:lossFraction*100,castRate:provider.rate};
}

export function autocastAttackLossActivity(unit, settings, appliedStats, godOfTimeFactor) {
  const model = models.find(candidate => candidate.unitId === unit.unitId);
  if (!model) return null;
  const [baseline, fast] = model.ordinaryHitBenchmarks;
  const baselineLoss = 1 - baseline.enabled / baseline.disabled;
  const fastLoss = 1 - fast.enabled / fast.disabled;
  const enabled = isAbilityEnabled(settings, model.id);
  // SC2_FIXED_4096: resolve native clock and regeneration first. Refill in
  // world time and the measured hit-loss fractions are continuous averages.
  const time = div(appliedStats.timeScale, godOfTimeFactor);
  const regen = energyWithRefill(mul(add(model.baseEnergyRegen, appliedStats.energyRegenBonus), time), appliedStats);
  const localRegen = time > 0 ? regen / time : 0;
  const share = Math.max(0, Math.min(1, (localRegen - baseline.regen) / (fast.regen - baseline.regen)));
  const lossFraction = enabled
    ? baselineLoss * Math.min(1, localRegen / baseline.regen) + share * (fastLoss - baselineLoss)
    : 0;

  return {
    valid: true,
    abilityId: model.id,
    name: model.name,
    enabled,
    activeFraction: 1 - lossFraction,
    lossFraction,
    ordinaryLossPercent: lossFraction * 100,
  };
}
