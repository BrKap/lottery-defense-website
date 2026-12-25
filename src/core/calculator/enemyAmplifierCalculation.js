import {weightedCoverage} from './damageKernel.js';
import {measuredHallWave} from './weaponRetention';
import {entryEnergyRefill,energyWithRefill} from './energyRefill';
import personalModels from '../../data/euna/calculator/nativePersonalModels.json';
import {nativePersonalApplications} from './nativePersonalUpgrades';
import {applyUnitUpgradeAccess,hasTanzaniteTransfer} from './unitUpgradeAccess';
import models from '../../data/euna/calculator/enemyAmplifierModels.json';
import flowerMist from '../../data/euna/calculator/flowerMistModel.json';
import { isAbilityEnabled } from './abilitySettings';
import { calculateJewelStats } from './damageCalculation';
import { unitCountEffects } from './unitCountCalculation';
import { automaticSplashTargets } from './areaDamageCalculation';
import { overlappingTargetUptime } from './enemyCoverage';
import { catalogFixed, resolveUnitModifiers } from './statStacking';
import { add, div, mul, toNumber } from './fixedPoint';

export const ENEMY_AMPLIFIERS = [...models, flowerMist];
const clamp = n => Math.max(0, Math.min(1, n));
export const CORSAIR_WEB_ID = 'corsairmp:CorsairMPDisruptionWeb';
export const FLOWER_MIST_ID = flowerMist.id;
const corsairWeb = models.find(model=>model.id===CORSAIR_WEB_ID);
const nonStackingDirectApplications=new Set(['ArtanisStasisField','FlashBangGrenade']);
const targetLocalBehaviors=new Set([...nonStackingDirectApplications,'OracleRevelation22']);

function amplifierTargets(model, averageAlive, choice, groundFraction = 1) {
  const population = model.areaTargetPlane==='Ground' ? averageAlive*groundFraction : averageAlive;
  const spread = {fieldSide:39, otherEnemies:Math.max(0,population-1)};
  // The targeted enemy takes one of the search slots. Average capped outcomes.
  const extra = automaticSplashTargets({splashRings:[{radius:model.radius,maxExtraTargets:model.maxTargets-1}]},spread)?.[0] ?? 0;
  const limit = Math.min(model.maxTargets,Math.max(0,population));
  const automaticTargets = Math.min(limit,1+extra);
  const targets = choice.targetsMode==='manual'
    ? Math.min(limit,Math.max(0,Number(choice.targetsPerCast ?? 1)||0)) : automaticTargets;
  return {targets,automaticTargets};
}

export function liftedCorsairWebCoverage(previous, settings, exposure, averageAlive, groundFraction, availability) {
  if (!previous?.count) return null;
  const castAvailability = corsairWeb.castTargetPlane==='Ground' ? availability : 1;
  const choice = settings.enemyDebuffs?.[corsairWeb.id] ?? {};
  const {targets,automaticTargets} = amplifierTargets(corsairWeb,averageAlive,choice,groundFraction);
  const providerCastBudgets = previous.providerCastBudgets.map(row=>({...row,casts:row.casts*castAvailability}));
  const casts = providerCastBudgets.reduce((sum,row)=>sum+row.casts,0);
  // The inherited recurring search only refreshes ground targets. Use their
  // share as the exposure cap and omit the short surviving tail after lift.
  const automaticUptime = exposure.mobSeconds>0 ? Math.min(groundFraction,
    clamp(casts*previous.duration*targets/exposure.mobSeconds)) : 0;
  const requested = choice.uptimeMode==='manual'
    ? clamp((Number(choice.uptimePercent ?? 100)||0)/100) : automaticUptime;
  const uptime = castAvailability>0 && previous.enabled ? Math.min(groundFraction,requested) : 0;
  return {...previous,uptime,automaticUptime,casts,providerCastBudgets,targetsPerCast:targets,automaticTargets,
    factor:1+uptime*(previous.activeFactor-1)};
}
export function liftedFlowerMistCoverage(previous, settings, exposure, averageAlive, groundFraction) {
  if (!previous?.enabled || previous.count>=3) return null;
  const choice=settings.enemyDebuffs?.[FLOWER_MIST_ID] ?? {};
  // The cast may aim at an airborne enemy; the search only attaches new
  // controllers to Ground. An attached controller refreshes its own target
  // after lift, so thin applications without capping retained exposure.
  const automaticTargets=previous.automaticTargets*groundFraction;
  const targetsPerCast=choice.targetsMode==='manual'
    ? Math.min(previous.targetsPerCast,averageAlive*groundFraction) : automaticTargets;
  const automaticUptime=exposure.mobSeconds>0
    ? clamp(previous.casts*previous.duration*targetsPerCast/exposure.mobSeconds) : 0;
  const uptime=choice.uptimeMode==='manual' ? previous.uptime : automaticUptime;
  return {targetsPerCast,automaticTargets,automaticUptime,uptime};
}

// SC2_FIXED_4096: the field's initial application and global refreshes
// share a target-local buff. Resolve its world duration before taking the
// union of active intervals within the estimated target lifetime.
function amplifierActiveDuration(model,targetClock,lifetime) {
  if (model.targetRefresh) {
    const {period,count,targetDuration}=model.targetRefresh;
    const activePerApplication=div(targetDuration,targetClock);
    const completeIntervals=Math.min(count,Math.floor(lifetime/period));
    const finalTime=lifetime-completeIntervals*period;
    return completeIntervals*Math.min(period,activePerApplication)+Math.min(finalTime,activePerApplication);
  }
  const duration=targetLocalBehaviors.has(model.behaviorId)
    ? div(model.duration,targetClock) : model.duration;
  return Math.min(duration,lifetime);
}

// SC2_FIXED_4096: catalog amplification, local regeneration and clock/cooldown
// arithmetic use fixed helpers. Cast budgets, enemy exposure, uniform spatial
// probabilities and independent debuff overlaps are analytical expectations.
// Assumptions: continuous eligible targets, no initial energy or cast
// competition. Amon and Nova share coverage across repeated applications.
// Persistent Web and Mist retain their own exposure estimates.
export function enemyAmplifierCoverage(profile, scenario, units, exposure, {settings = {}, jewels = [], config, placedUnits = units} = {}) {
  const seconds = scenario.enemy.seconds;
  const averageAlive = Math.max(0, Math.min(exposure.spawned, exposure.mobSeconds / seconds));
  const result = {};
  for (const model of ENEMY_AMPLIFIERS) {
    const providers = units.filter(u => u.unitId === model.unitId && Number(u.count) > 0);
    const count = providers.reduce((sum,u) => sum + Number(u.count),0);
    const ownedCount=placedUnits.filter(unit=>unit.unitId===model.unitId)
      .reduce((sum,unit)=>sum+Number(unit.count),0);
    const choice = settings.enemyDebuffs?.[model.id] ?? {};
    const pollen = model.id === flowerMist.id;
    const abilitySettings = pollen ? {...settings,flowerTrio:count>=3} : settings;
    const pollenShare = pollen ? Math.max(1,['flower-power','flower-wind',flowerMist.id]
      .filter(id=>isAbilityEnabled(abilitySettings,id)).length) : 1;
    const {targets,automaticTargets} = amplifierTargets(model,averageAlive,choice);
    const providerCastBudgets=[];
    // SC2_FIXED_4096: each provider uses the same native personal clock and
    // access projection as its primary. Catalog base regen/cooldown operands
    // convert independently; local regen and world regen use fixed arithmetic.
    // Cooldown/energy rates are continuous means, so tiny world intervals are
    // not rounded to zero and never mistaken for an infinite cast budget.
    for (const input of providers) {
      const unit=applyUnitUpgradeAccess({armor:0,lb:0,...input},jewels);
      const jewel=jewels.find(j=>j.entryId===unit.jewel);
      const assigned=unit.jewel && unit.jewel!=='none';
      const missingJewel=assigned && (!jewel || !config);
      const jewelResult=config ? calculateJewelStats(jewel,unit,config) : null;
      const personal=nativePersonalApplications(personalModels.units[model.unitId] ?? personalModels.legacyUnits[model.unitId],unit,{overmindEnabled:false,transferred:hasTanzaniteTransfer(unit,jewels)});
      if(missingJewel || jewelResult?.status==='unavailable' || personal?.valid===false) {
        providerCastBudgets.push({entryId:unit.entryId,count:Number(unit.count),casts:0,reason:missingJewel ? 'Assigned provider jewel cannot be resolved.' : jewelResult?.reason ?? personal.reason});continue;
      }
      const applied=resolveUnitModifiers(profile,scenario,[...(jewelResult?.statApplications ?? []),
        ...unitCountEffects(model.unitId,ownedCount).applications,...(personal?.applications ?? [])]);
      applied.worldEnergyRefill=entryEnergyRefill(profile,unit);
      const timeScale=applied.timeScale;
      const baseEnergyRegen=toNumber(catalogFixed(model.baseEnergyRegen)),localCooldown=toNumber(catalogFixed(model.cooldown));
      const localMana=Math.max(0,add(baseEnergyRegen,applied.energyRegenBonus));
      const mana=energyWithRefill(mul(localMana,timeScale),applied);
      const cooldownRate=timeScale>0 ? localCooldown>0 ? timeScale/localCooldown : Infinity : 0;
      const energyRate=model.energyCost ? mana/model.energyCost : Infinity;
      const casts=Number(unit.count)*seconds*Math.min(cooldownRate,energyRate)/pollenShare;
      providerCastBudgets.push({entryId:unit.entryId,count:Number(unit.count),baseEnergyRegen,localMana,timeScale,mana,localCooldown,cooldownRate,energyRate,casts});
    }
    const casts=providerCastBudgets.reduce((sum,row)=>sum+row.casts,0);
    const duration=amplifierActiveDuration(model,scenario.enemyTimeScale ?? 1,Math.max(0,exposure.averageMobLife));
    const targetShare=exposure.mobSeconds>0 ? clamp(targets*seconds/exposure.mobSeconds) : 0;
    const population = pollen && count>=3 ? 1 : nonStackingDirectApplications.has(model.behaviorId)
      ? overlappingTargetUptime(providerCastBudgets,seconds,duration,()=>targetShare)
      : exposure.mobSeconds>0 ? clamp(casts*duration*targets/exposure.mobSeconds) : 0;
    // SC2_FIXED_4096: population and primary hit exposure are wide probabilities.
    const kind=model.id==='amon:ArtanisStasisField' ? 1 : model.id==='spec-ops-nova:NovaGadgetFlashBangGrenades' ? 2 : 0;
    const automatic=kind && measuredHallWave(scenario,settings) && choice.targetsMode!=='manual'
      ? weightedCoverage(population,kind,units.reduce((sum,u)=>sum+Number(u.count),0)) : population;
    const enabled = count>0 && isAbilityEnabled(abilitySettings,model.id);
    const uptime = enabled ? clamp(choice.uptimeMode==='manual' ? (Number(choice.uptimePercent ?? 100)||0)/100 : automatic) : 0;
    const activeFactor = toNumber(catalogFixed(model.fraction));
    result[model.id] = {name:model.name,enabled,uptime,factor:1 + uptime * (activeFactor - 1),activeFactor,automaticUptime:automatic,targetsPerCast:targets,automaticTargets,casts,providerCastBudgets,duration,count,populationUptime:population,model:automatic===population ? 'uniform-exposure-average' : 'hit-weighted-average'};
  }
  return result;
}
