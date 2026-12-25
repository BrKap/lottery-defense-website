import {weightedCoverage} from './damageKernel.js';
import {measuredHallWave} from './weaponRetention';
import {entryEnergyRefill,energyWithRefill,nativeEnergyPerTick,nativeEnergyPerSecond} from './energyRefill';
import {nativePersonalApplications} from './nativePersonalUpgrades';
import overmindAura from '../../data/euna/calculator/overmindAuraModel.json';
import { CORSAIR_WEB_ID, FLOWER_MIST_ID, enemyAmplifierCoverage, liftedCorsairWebCoverage, liftedFlowerMistCoverage } from './enemyAmplifierCalculation';
import { automaticSplashTargets } from './areaDamageCalculation';
import { unitCountEffects } from './unitCountCalculation';
import { add as fixedAdd, div as fixedDiv, mul, toNumber } from './fixedPoint';
import {applyUnitUpgradeAccess,hasTanzaniteTransfer} from './unitUpgradeAccess';
import { calculateExposure, expectedTargetContact } from './enemyExposure';
import { overlappingTargetUptime, targetMissPerProvider } from './enemyCoverage';
export { calculateExposure } from './enemyExposure';
import warp from '../../data/euna/calculator/hologramWarpModel.json';
import supportAbilityModels from '../../data/euna/calculator/supportAbilityModels.json';
import observerOmega from '../../data/euna/calculator/observerOmegaModel.json';
import { isAbilityEnabled } from './abilitySettings';
import { calculateJewelStats } from './damageCalculation';
import { catalogFixed, percentModifier, resolveUnitModifiers, resolveStatApplications, scenarioApplications } from './statStacking';

export const SUPPORT_OPTIONS = [['corruption', 'Corruption'], ['godOfTime', 'God of Time'], ['stukov', 'Stukov'], ['talTempest', 'Tal Tempest'], ['tassadar', 'Tassadar'], ['vessel', 'Vessel']];
const clampUptime = value => Math.max(0, Math.min(1, value));
const countOf = (units, id) => units.filter(u => u.unitId === id).reduce((sum, u) => sum + Number(u.count), 0);

const {tassadar:storm,stukov,vessel:irradiate}=supportAbilityModels;
const irradiateLocalDuration=toNumber(catalogFixed(irradiate.catalogDuration));
const irradiateLocalPeriod=toNumber(catalogFixed(irradiate.coverage.period));
const singleTargetShare=averageAlive=>averageAlive>0 ? Math.min(1,1/averageAlive) : 0;
function psiStormUptime(units,settings,budgets,seconds,duration,averageAlive,groundFraction) {
  const eligiblePopulation=averageAlive*groundFraction;
  if (!(eligiblePopulation>0) || !budgets.length) return {uptime:0,automaticUptime:0};
  const otherEnemies=Math.max(0,averageAlive-1);
  const [stormExtras]=automaticSplashTargets({
    splashRings:[{radius:toNumber(catalogFixed(storm.coverage.radius))}],
  },{fieldSide:39,otherEnemies});
  // SC2_FIXED_4096: use the native search radius. Independent overlaps are
  // averaged within the ground population, then weighted against the full lane.
  const automaticUptime=groundFraction*overlappingTargetUptime(budgets,seconds,duration,budget=>{
    const choice=units.find(unit=>unit.entryId===budget.entryId)?.secondarySplash?.[storm.id];
    const extras=choice?.mode==='manual' ? Math.max(0,Number(choice.targets?.[0]) || 0) : stormExtras*groundFraction;
    return clampUptime((groundFraction+extras)/eligiblePopulation);
  });
  const choice=settings.enemyDebuffs?.[storm.id];
  const uptime=choice?.uptimeMode==='manual'
    ? Math.min(groundFraction,clampUptime((Number(choice.uptimePercent ?? 100) || 0)/100)) : automaticUptime;
  return {uptime,automaticUptime};
}

function devastatingShotCoverage(budgets,settings,seconds,duration,maxDuration,averageAlive,availability=1) {
  const share=singleTargetShare(averageAlive);
  const automaticUptime=overlappingTargetUptime(budgets,seconds,duration,()=>share);
  const choice=settings.enemyDebuffs?.[stukov.id];
  const manual=availability>0 && budgets.length && choice?.uptimeMode==='manual';
  const preImpactUptimes=[];
  if (!manual) for(const budget of budgets) {
    if(budget.virtual || !(budget.casts>0) || !(Math.min(budget.energyRate,budget.cooldownRate)*maxDuration<1)) continue;
    // SC2_FIXED_4096: maxDuration has already been converted from the native
    // target clock. When a cast cannot follow before that response expires,
    // remove only its caster from the otherwise independent coverage mean.
    const ownMiss=targetMissPerProvider(budget,seconds,duration,share);
    preImpactUptimes.push([budget.entryId,clampUptime(1-(1-automaticUptime)/ownMiss)]);
  }
  const uptime=manual ? clampUptime((Number(choice.uptimePercent ?? 100) || 0)/100) : automaticUptime;
  return {uptime,automaticUptime,preImpactUptimes:Object.fromEntries(preImpactUptimes),maxDuration};
}

// SC2_FIXED_4096: use fixed catalog duration and scheduled pulse thresholds.
// Surviving pulses, refresh overlap and acquisition are analytical averages.
function irradiateCoverage(budgets,exposure,seconds,targetDuration,averageAlive,targetTimeScale=1) {
  const casts=budgets.reduce((sum,row)=>sum+row.casts,0);
  if (!(casts>0) || !(averageAlive>0)) return {casts,uptime:0,pulsesPerCast:0};
  const period=fixedDiv(irradiateLocalPeriod,targetTimeScale);
  const targetShare=()=>singleTargetShare(averageAlive);
  let isolatedPulses=0;
  for(let local=irradiateLocalPeriod;local<=irradiateLocalDuration;local=fixedAdd(local,irradiateLocalPeriod)) {
    // Convert each local threshold once so rounding the world period does not
    // move the last possible pulse ahead of the target's expiry.
    const tick=fixedDiv(local,targetTimeScale);
    if (tick>=exposure.averageMobLife) break;
    isolatedPulses+=1-tick/exposure.averageMobLife;
  }
  const uptime=overlappingTargetUptime(budgets,seconds,targetDuration,targetShare);
  const pulseUptime=overlappingTargetUptime(budgets,seconds,isolatedPulses*period,targetShare);
  const pulseCap=irradiateLocalDuration/irradiateLocalPeriod;
  return {casts,uptime,pulsesPerCast:Math.min(pulseCap,pulseUptime*exposure.mobSeconds/casts/period)};
}

// SC2_FIXED_4096: override only the analytical share of other hits that
// see the debuff. Native target ticks and cast costs stay unchanged.
function periodicCoverage(settings,id,casts,automatic) {
  const choice=settings.enemyDebuffs?.[id];
  return casts>0 && choice?.uptimeMode==='manual'
    ? clampUptime((Number(choice.uptimePercent ?? 100)||0)/100) : clampUptime(automatic);
}

// Lift providers resolve their cast budgets on the base wave. Use their
// combined target exposure to update ground-dependent support estimates.
export function applyLiftToSupportCoverage(supports,units,settings,seconds,liftTargeting) {
  const airborne=liftTargeting?.airborneFraction ?? 0;
  if (!(airborne>0)) return supports;
  const {exposure}=supports;
  const averageAlive=Math.max(0,Math.min(exposure.spawned,exposure.mobSeconds/seconds));
  let providerCastBudgets=supports.providerCastBudgets;
  const enemyDebuffs={...supports.enemyDebuffs};
  const coverage={...supports.coverage};
  const update=(key,model,next)=>{
    const previous=enemyDebuffs[model.id];
    const factor=1+next.uptime*(previous.activeFactor-1);
    coverage[key]={uptime:next.uptime,factor};
    enemyDebuffs[model.id]={...previous,...next,factor};
  };
  const stormBudgets=providerCastBudgets.tassadar;
  if (stormBudgets.length) {
    const {duration}=enemyDebuffs[storm.id];
    update('tassadar',storm,psiStormUptime(units,settings,stormBudgets,seconds,duration,averageAlive,1-airborne));
  }
  // Ground is required to acquire a cast. Existing debuffs and periodic
  // damage are pooled across the lane as targets can change planes.
  const availability=1-(liftTargeting.groundUnavailable ?? airborne**Math.max(1,averageAlive));
  if (availability<1) {
    const adjustCasts=key=>providerCastBudgets[key].map(row=>({...row,casts:row.casts*availability}));
    if (stukov.castTargetPlane==='Ground' && providerCastBudgets.stukov.length) {
      const budgets=adjustCasts('stukov');
      providerCastBudgets={...providerCastBudgets,stukov:budgets};
      const {duration,maxDuration}=enemyDebuffs[stukov.id];
      update('stukov',stukov,devastatingShotCoverage(budgets,settings,seconds,duration,maxDuration,averageAlive,availability));
    }
    if (irradiate.castTargetPlane==='Ground' && providerCastBudgets.vessel.length) {
      const budgets=adjustCasts('vessel');
      const {duration,targetTimeScale}=enemyDebuffs[irradiate.id];
      const next=irradiateCoverage(budgets,exposure,seconds,duration,averageAlive,targetTimeScale);
      providerCastBudgets={...providerCastBudgets,vessel:budgets.map(row=>({...row,pulsesPerCast:next.pulsesPerCast}))};
      update('vessel',irradiate,{...next,automaticUptime:next.uptime,
        uptime:periodicCoverage(settings,irradiate.id,next.casts,next.uptime)});
    }
  }
  if (providerCastBudgets.hologramWarp.length) {
    enemyDebuffs[warp.id]=hologramWarpCoverage(providerCastBudgets.hologramWarp,settings,seconds,averageAlive,1-airborne);
  }
  const corsairWeb=liftedCorsairWebCoverage(enemyDebuffs[CORSAIR_WEB_ID],settings,exposure,
    averageAlive,1-airborne,availability);
  if (corsairWeb) enemyDebuffs[CORSAIR_WEB_ID]=corsairWeb;
  const mist=liftedFlowerMistCoverage(enemyDebuffs[FLOWER_MIST_ID],settings,exposure,averageAlive,1-airborne);
  if (mist) update('flower',{id:FLOWER_MIST_ID},mist);
  if (!stormBudgets.length && !providerCastBudgets.hologramWarp.length && !corsairWeb && !mist &&
    providerCastBudgets===supports.providerCastBudgets) return supports;
  const enemyAmplifierFactor=Object.values(enemyDebuffs).reduce((product,item)=>product*item.factor,1);
  const positiveDebuffFactor=Object.values(coverage).reduce((product,item)=>product*item.factor,1);
  return {...supports,coverage,enemyDebuffs,providerCastBudgets,enemyAmplifierFactor,positiveDebuffFactor};
}

// SC2_FIXED_4096: catalog radii and armor loss stay on the fixed grid.
// Area occupancy, overlapping casts and eligible-target contact are wide
// expectations. Each field follows the acquired enemy. Damage coverage
// assumes a ground target. No active NA 23.5 source applies the inherited Slow that blocks Warp.
function hologramWarpCoverage(budgets,settings,seconds,averageAlive,groundFraction) {
  const groundPopulation=averageAlive*groundFraction;
  const duration=budgets[0]?.targetDuration ?? 0;
  const effect={name:'Hologram Warp',uptime:0,automaticUptime:0,duration,casts:0,
    armorLoss:toNumber(catalogFixed(warp.armorLoss)),factor:1};
  if (!(duration>0 && groundPopulation>0)) return effect;
  const area={fieldSide:39,otherEnemies:Math.max(0,averageAlive-1)};
  const [extras]=automaticSplashTargets({splashRings:[{radius:toNumber(catalogFixed(warp.areaRadius))}]},area);
  const [acquisitionChance]=automaticSplashTargets({splashRings:[
    {radius:toNumber(catalogFixed(warp.acquireRadius)),maxExtraTargets:1},
  ]},{...area,otherEnemies:groundPopulation});
  const adjusted=budgets.map(row=>({...row,casts:row.casts*acquisitionChance}));
  const targetShare=clampUptime((1+extras*groundFraction)/groundPopulation);
  const automaticUptime=groundFraction*overlappingTargetUptime(adjusted,seconds,duration,()=>targetShare);
  const choice=settings.enemyDebuffs?.[warp.id];
  const uptime=choice?.uptimeMode==='manual'
    ? Math.min(groundFraction,clampUptime(Number(choice.uptimePercent ?? 100)/100 || 0))
    : automaticUptime;
  return {...effect,uptime,automaticUptime,casts:adjusted.reduce((sum,row)=>sum+row.casts,0)};
}

// NA 23.5 MapScript 17526–17548, 24660–24665, 24869–24900 and 25223–25259.
// These player selectors reach deployed drones. An assigned jewel, carrier
// duplicate penalty or personal energy grant does not enter the drone pool.
const omegaPlayerSources={
  spUpgrades:new Set(['UnknownBehavior11','UnknownBehavior18','UnknownBehavior182',
    'UnknownBehavior162222222233','UnknownBehavior1622222222323']),
  runes:new Set(['UnknownBehavior103','UnknownBehavior162222222232322','UnknownBehavior16222222223232']),
  additionalRune:new Set(['UnknownBehavior162222222232323']),
};
// NA 23.5 MapScript 36792–36795 includes deployed drones in God of Time.
// Resolve it with the other clocks before truncating regeneration per tick.
const omegaClockBehaviors=new Set(['UnknownBehavior10','UnknownBehavior10422','UnknownBehavior104222','DamageDouble22223223222332']);

// SC2_FIXED_4096: Omega's independent drone energy and local clock resolve
// before averaging. Magazine occupancy, acquisition and target life are estimates.
function observerOmegaBudgets(units, profile, scenario, averageAlive, targetDuration) {
  const carriers=units.filter(unit=>unit.unitId===observerOmega.unitId && Number(unit.count)>0);
  if (!carriers.length || !(averageAlive>0)) return [];
  // NA 23.5 MapScript 29221–29276 uses the same lane recipient group for
  // Maginot and GP. The carrier's personal weapon and energy bonuses stay separate.
  const phaseClocks=(profile.combatStats.shrineApplications ?? []).filter(app=>omegaClockBehaviors.has(app.behaviorId));
  const player=(profile.combatStats.statApplications ?? []).filter(app=>
    app.source==='Additional Rune average' || omegaPlayerSources[app.source?.split(':')[0]]?.has?.(app.behaviorId));
  const {timeScale,energyRegenBonus}=resolveStatApplications([...player,...scenarioApplications(scenario),...phaseClocks]);
  if (!(timeScale>0)) return [];
  const baseEnergyRegen=toNumber(catalogFixed(observerOmega.baseEnergyRegen));
  const localCooldown=toNumber(catalogFixed(observerOmega.localCooldown));
  const radius=toNumber(catalogFixed(observerOmega.acquireRadius));
  const [acquisitionChance]=automaticSplashTargets({splashRings:[{radius,maxExtraTargets:1}]},
    {fieldSide:39,otherEnemies:averageAlive});
  // SC2_FIXED_4096: add the local Master Cooldown stacks before applying
  // the drone clock. Acquisition and sustained cast counts are wide means.
  const localEnergyRegen=fixedAdd(baseEnergyRegen,energyRegenBonus);
  // The live two-second samples match truncation at each of 32 ticks.
  const energyPerTick=nativeEnergyPerTick(mul(localEnergyRegen,timeScale));
  const mana=mul(energyPerTick,16);
  // SC2_FIXED_4096: NA 23.5 UnitData 8877–8884 and AbilData 2050–2056.
  // Corruption spends the entire 40-energy pool. The last tick's excess
  // cannot carry into another cast. Parent refills never enter this pool.
  const refillTicks=energyPerTick>0 ? Math.ceil(observerOmega.energyCost/energyPerTick) : Infinity;
  const energyRate=16/refillTicks;
  const cooldownRate=timeScale/localCooldown;
  return carriers.map(unit=>{
    const count=Number(unit.count)*observerOmega.dronesPerUnit;
    const casts=scenario.enemy.seconds*Math.min(energyRate,cooldownRate)*count*acquisitionChance;
    return {entryId:unit.entryId,count,baseEnergyRegen,localEnergyRegen,energyPerTick,refillTicks,localCooldown,timeScale,mana,
      energyRate,cooldownRate,acquisitionChance,casts,targetDuration};
  });
}

function sharedCorruptionCoverage(sources, exposure, life, duration, targetCount, settings, weighted) {
  const fullSlots=Math.floor(life/duration)*targetCount;
  const partialLife=life%duration;
  const targetBudget=fullSlots+(partialLife>0 ? targetCount : 0);
  const uptimeFor=casts=>{
    const full=Math.min(casts,fullSlots);
    const covered=full*duration+(Math.min(casts,targetBudget)-full)*partialLife;
    // SC2_FIXED_4096: weight only automatic exposure. Preserve manual shares.
    const population=exposure.mobSeconds>0 ? clampUptime(covered/exposure.mobSeconds) : 0;
    return weighted ? weightedCoverage(population,3,0) : population;
  };
  const components=sources.map(({id,budgets})=>{
    const choice=settings.enemyDebuffs?.[id];
    const manual=budgets.some(row=>row.count>0) && choice?.uptimeMode==='manual'
      ? clampUptime((Number(choice.uptimePercent ?? 100)||0)/100) : null;
    return {id,budgets,castSupply:budgets.reduce((sum,row)=>sum+row.casts,0),manual};
  });
  const castSupply=components.reduce((sum,row)=>sum+row.castSupply,0);
  const castScale=castSupply>targetBudget ? targetBudget/castSupply : 1;
  const manualUptime=components.reduce((sum,row)=>sum+(row.manual ?? 0),0);
  const autoSupply=components.reduce((sum,row)=>sum+(row.manual===null ? row.castSupply : 0),0);
  const automaticUptime=uptimeFor(castSupply);
  const activeAutoUptime=Math.min(1-clampUptime(manualUptime),uptimeFor(autoSupply));
  const result={uptime:clampUptime(manualUptime)+activeAutoUptime,automaticUptime,
    casts:castSupply*castScale,targetBudget,sources:{}};
  for(const {id,budgets,castSupply:sourceSupply,manual} of components) {
    const automaticShare=autoSupply>0 ? activeAutoUptime*sourceSupply/autoSupply : 0;
    result.sources[id]={
      uptime:manual===null ? automaticShare : manual/Math.max(1,manualUptime),
      automaticUptime:castSupply>0 ? automaticUptime*sourceSupply/castSupply : 0,
      casts:sourceSupply*castScale,
    };
    for(const budget of budgets) budget.casts*=castScale;
  }
  return result;
}

// SC2_FIXED_4096: each phase already resolved native clocks and active
// fractions. Average exposure in world time for display only. The optimizer
// and damage model still consume the original phase-specific inputs.
export function roundEnemyDebuffs(phases) {
  const report={};
  for(const {weight,battle} of phases){
    if(!(weight>0)) continue;
    for(const [id,effect] of Object.entries(battle.supports.enemyDebuffs)){
      const row=report[id]??={...effect,uptime:0,factor:1,
        ...(effect.sources ? {sources:{}} : {}),
        ...(Number.isFinite(effect.casts) ? {casts:0} : {}),
        ...(Number.isFinite(effect.automaticUptime) ? {automaticUptime:0} : {}),
        ...(Number.isFinite(effect.pulsesPerCast) ? {pulsesPerCast:0} : {})};
      row.uptime+=weight*effect.uptime;
      row.factor+=weight*(effect.factor-1);
      for(const [source,part] of Object.entries(effect.sources ?? {})){
        const detail=row.sources[source]??={uptime:0,casts:0,automaticUptime:0};
        for(const field of ['uptime','casts','automaticUptime']) detail[field]+=weight*part[field];
      }
      if(Number.isFinite(effect.casts)) row.casts+=weight*effect.casts;
      if(Number.isFinite(effect.automaticUptime)) row.automaticUptime+=weight*effect.automaticUptime;
      // Accumulate landed pulses before dividing by expected cast count.
      if(Number.isFinite(effect.pulsesPerCast)) row.pulsesPerCast+=weight*effect.casts*effect.pulsesPerCast;
    }
  }
  for(const row of Object.values(report)){
    if(Number.isFinite(row.pulsesPerCast)) row.pulsesPerCast=row.casts>0 ? row.pulsesPerCast/row.casts : 0;
  }
  return report;
}

// Average the displayed Corruption estimate when a battle phase changes
// Omega's clock. Coverage and cast counts remain wide expectations.
export function averageOmegaCorruptionReport(supports, phases, report) {
  const omega=supports.providerCastBudgets.observerOmega[0];
  if (!omega || !phases.some(({battle})=>battle.supports.providerCastBudgets.observerOmega[0]?.timeScale!==omega.timeScale)) return supports;
  const id=supportAbilityModels.hybridlope.id;
  return {...supports,enemyDebuffs:{...supports.enemyDebuffs,[id]:report[id]}};
}

export function calculateSupportCoverage(profile, scenario, buffs, units, { abilitiesEnabled = profile.combatStats.abilitiesEnabled !== false, abilityToggles = profile.combatStats.abilityToggles, settings = {}, jewels = [], config, placedUnits = units } = {}) {
  const enabled = id => isAbilityEnabled({ abilitiesEnabled, abilityToggles,flowerTrio:countOf(units,'flower')>=3 }, id);
  const exposure = calculateExposure(scenario);
  const displaySD = profile.cappedStats.skillDamage;
  const supportUnits = { stukov:'infested-stukov', talTempest:'tempest-purifier', tassadar:'tassadar', vessel:'science-vessel' };
  // SC2_FIXED_4096: count owned units for the native duplicate behavior.
  // A locked unit still occupies a slot. An entered support total only
  // adds virtual units above the number already placed.
  const virtualCounts = Object.fromEntries(SUPPORT_OPTIONS.map(([key]) => {
    const requested=Math.max(0,Math.min(999,Math.floor(Number(buffs.supports?.[key])||0)));
    return [key,Math.max(0,requested-countOf(placedUnits,supportUnits[key]))];
  }));
  const counts = Object.fromEntries(SUPPORT_OPTIONS.map(([key]) => [
    key,enabled(key) ? Math.min(999,countOf(units,supportUnits[key])+virtualCounts[key]) : 0,
  ]));
  // SC2_FIXED_4096: shared source/penalty resolver; cast coverage itself retains
  // its empirical world-time estimate. Energy getter excludes TimeScale.
  const appliedStats = resolveUnitModifiers(profile, scenario);
  // SC2_FIXED_4096: nativeUnitEvidence.units.artifact.energyRegen is 10.
  // The old 11.5 baseline contained an unverified 15% bonus. Fixed add/multiply
  // applies resolved profile regeneration and clock to Artifact's own energy.
  const artifactMana = nativeEnergyPerSecond(mul(Math.max(0, fixedAdd(10, appliedStats.energyRegenBonus)), appliedStats.timeScale));
  const godOfTimeFactor = Math.max(0.5, 1 - 0.5 * counts.godOfTime * (13 + 0.01 * displaySD) / scenario.enemy.seconds);
  const helperSpeed = appliedStats.attackRate * 1.1505;
  const helperIntervalRatio = 1.5 / helperSpeed * (1 + scenario.torment.attackSpeedReduction / 100);
  const coverage = {};
  const add = (key, uptime, percent) => { coverage[key] = { uptime: clampUptime(uptime), factor: 1 + clampUptime(uptime) * percent / 100 }; };
  const providerCastBudgets = {};
  // SC2_FIXED_4096: provider jewel sources, duplicate penalties and clock use
  // the shared resolver and fixed add/multiply before wide expected cast counts.
  // Native per-unit regeneration, assigned world-time refills and local
  // cooldown bound these budgets. Efficiency and target duration are averages.
  // Missing personal contracts keep their explicit compatibility clock path.
  const cast = (id,count,cost,duration,efficiency=1,maxCasts=Infinity) => {
    const source=id==='hologramWarp' ? warp : supportAbilityModels[id];
    const unitId=supportUnits[id] ?? source.unitId;
    const duplicate=unitCountEffects(unitId,countOf(placedUnits,unitId)+(virtualCounts[id] ?? 0)).applications;
    const budgets=[];let remaining=count;
    const budget=(input,amount)=>{
      const unit=applyUnitUpgradeAccess(input,jewels);
      const jewel=jewels.find(row=>row.entryId===unit.jewel);
      const jewelResult=config ? calculateJewelStats(jewel,unit,config) : null;
      const missingJewel=unit.jewel&&unit.jewel!=='none'&&(!jewel||!config);
      if(missingJewel||jewelResult?.status==='unavailable') {
        budgets.push({entryId:unit.entryId,count:amount,casts:0,reason:missingJewel ? 'Assigned provider jewel cannot be resolved.' : jewelResult.reason});return;
      }
      const template=config?.unitLibrary.find(row=>row.id===unitId);
      const model=template?.nativeWeapon ?? template?.personalStatModel;
      const personal=nativePersonalApplications(model,unit,{overmindEnabled:false,transferred:hasTanzaniteTransfer(unit,jewels)});
      if(personal?.valid===false){budgets.push({entryId:unit.entryId,count:amount,casts:0,reason:personal.reason});return;}
      const resolved=resolveUnitModifiers(profile,scenario,[
        ...(jewelResult?.statApplications ?? []),...duplicate,
        ...(personal?.applications ?? [percentModifier('acceleration',[0,0,0,10,20,30,30][Number(unit.lb)||0] ?? 0,'Provider limit break compatibility')]),
      ]);
      resolved.worldEnergyRefill=entryEnergyRefill(profile,unit);
      const baseEnergyRegen=toNumber(catalogFixed(source.baseEnergyRegen));
      const localCooldown=toNumber(catalogFixed(source.localCooldown));
      const localMana=Math.max(0,fixedAdd(baseEnergyRegen,resolved.energyRegenBonus));
      const mana=Math.max(0,energyWithRefill(mul(localMana,resolved.timeScale),resolved));
      // SC2_FIXED_4096: native cooldown and clock are fixed operands. Their
      // ratio is an analytical continuous cast budget, not a quantized engine
      // world timer. Retaining this ratio avoids rounding tiny intervals to zero.
      // Zero cooldown supplies no additional bound; execution can still take time.
      const worldCooldown=resolved.timeScale>0 ? localCooldown/resolved.timeScale : Infinity;
      const energyRate=mana/cost;
      const cooldownRate=resolved.timeScale>0 ? localCooldown>0 ? resolved.timeScale/localCooldown : Infinity : 0;
      const casts=scenario.enemy.seconds*Math.min(energyRate,cooldownRate)*amount*efficiency;
      budgets.push({entryId:unit.entryId,count:amount,baseEnergyRegen,localCooldown,worldCooldown,localMana,timeScale:resolved.timeScale,mana,energyRate,cooldownRate,casts,targetDuration:duration,virtual:input.entryId===null});
    };
    for(const unit of units.filter(unit=>unit.unitId===unitId&&Number(unit.count)>0)) {
      const amount=Math.min(remaining,Number(unit.count));
      if(amount>0)budget(unit,amount);
      remaining-=amount;if(remaining<=0)break;
    }
    // Counts configured in Buffs can exceed the actual build. Only the excess
    // uses a default provider; it must not duplicate real entries or their jewels.
    if(remaining>0)budget({unitId,entryId:null,level:0,armor:0,lb:0,jewel:'none'},remaining);
    providerCastBudgets[id]=budgets;
    const casts=budgets.reduce((sum,row)=>sum+row.casts,0);
    if(casts>maxCasts)for(const row of budgets)row.casts*=maxCasts/casts;
    return exposure.mobSeconds>0 ? Math.min(casts,maxCasts)*duration/exposure.mobSeconds : 0;
  };
  // SC2_FIXED_4096: Corruption's native duration and shared cast supply
  // are resolved separately. The target slots and covered seconds are
  // wide averages. Earlier applications fill the full-duration slots
  // before late reapplications fill fractional slots near a target's death.
  const hybridlope=supportAbilityModels.hybridlope;
  // SC2_FIXED_4096: the shared Corruption behavior expires on the target
  // clock. Convert before budgeting full and partial target slots.
  const hybridlopeDuration=fixedDiv(toNumber(catalogFixed(hybridlope.catalogDuration)),scenario.enemyTimeScale ?? 1);
  const hybridlopeTargets=scenario.enemy.count;
  const hybridlopeLife=hybridlopeTargets>0 ? exposure.mobSeconds/hybridlopeTargets : 0;
  const corruptionTargetDuration=Math.min(hybridlopeDuration,hybridlopeLife);
  const averageAlive = Math.max(0, Math.min(exposure.spawned, exposure.mobSeconds / scenario.enemy.seconds));
  cast('hybridlope',enabled('hybridlope') ? countOf(units,hybridlope.unitId) : 0,
    hybridlope.energyCost,corruptionTargetDuration);
  providerCastBudgets.observerOmega=enabled(observerOmega.id)
    ? observerOmegaBudgets(units,profile,scenario,averageAlive,corruptionTargetDuration) : [];
  const sharedCorruption=sharedCorruptionCoverage([
    {id:hybridlope.id,budgets:providerCastBudgets.hybridlope},
    {id:observerOmega.id,budgets:providerCastBudgets.observerOmega},
  ],exposure,hybridlopeLife,hybridlopeDuration,hybridlopeTargets,settings,
    measuredHallWave(scenario,settings) && !providerCastBudgets.observerOmega.length);
  add('hybridlope',sharedCorruption.uptime,30);
  const averageLife = Math.max(0, exposure.averageMobLife);
  // SC2_FIXED_4096: use the native duration before averaging remaining
  // exposure from a uniformly sampled target age. Coverage remains wide.
  const stukovMaxDuration=fixedDiv(toNumber(catalogFixed(stukov.catalogDuration)),scenario.enemyTimeScale ?? 1);
  const stukovDuration=expectedTargetContact(stukovMaxDuration,averageLife);
  cast('stukov',counts.stukov,stukov.energyCost,stukovDuration);
  const stukovEstimate=devastatingShotCoverage(providerCastBudgets.stukov,settings,scenario.enemy.seconds,stukovDuration,stukovMaxDuration,averageAlive);
  add('stukov',stukovEstimate.uptime,20);
  const lightningBomb=supportAbilityModels.talTempest;
  // SC2_FIXED_4096: life threshold, native duration and observed repeat
  // interval are fixed-grid inputs. Enemy age, work and counts are means.
  // Assume uniform damage service, with shields depleted before life.
  const lifeWork=scenario.reducedHP/scenario.baselineMitigation;
  const shieldWork=scenario.reducedShield/scenario.shieldMitigation;
  const minimumLife=toNumber(catalogFixed(lightningBomb.coverage.minimumLifeFraction));
  const eligibleShare=lifeWork+shieldWork>0 ? (shieldWork+(1-minimumLife)*lifeWork)/(lifeWork+shieldWork) : 1-minimumLife;
  const eligibleSeconds=averageLife*eligibleShare;
  const bombMaxDuration=toNumber(catalogFixed(lightningBomb.catalogDuration));
  const bombPeriod=toNumber(catalogFixed(lightningBomb.coverage.period));
  // SC2_FIXED_4096: take the area under the clipped remaining-life window.
  // Each fixed periodic threshold contributes only the probability the
  // target survives to that tick. The uniform cast age is an analytical mean.
  const bombWindow=Math.min(bombMaxDuration,averageLife);
  const clippedAge=Math.max(0,eligibleSeconds-(averageLife-bombWindow));
  const bombDuration=eligibleSeconds>0 ? bombWindow-clippedAge**2/(2*eligibleSeconds) : bombWindow;
  let bombPulses=0;
  for(let tick=bombPeriod;tick<=bombMaxDuration;tick=fixedAdd(tick,bombPeriod)) {
    bombPulses+=eligibleSeconds>0 ? clampUptime((averageLife-tick)/eligibleSeconds) : Number(averageLife>=tick);
  }
  const repeatInterval=toNumber(catalogFixed(lightningBomb.coverage.sameTargetInterval));
  // Share one pool across all providers. Each arriving enemy can accept an
  // initial bomb, plus repeat opportunities only if it stays eligible.
  const bombTargetBudget=averageLife>0 ? exposure.spawned*Math.max(1,eligibleSeconds/repeatInterval) : 0;
  const bombAuto=cast('talTempest',counts.talTempest,lightningBomb.energyCost,bombDuration,1,bombTargetBudget);
  const bombCasts=providerCastBudgets.talTempest.reduce((sum,row)=>sum+row.casts,0);
  add('talTempest',periodicCoverage(settings,lightningBomb.id,bombCasts,bombAuto),30);
  for(const budget of providerCastBudgets.talTempest)budget.targetPulses=bombPulses;
  // SC2_FIXED_4096: fixed catalog period and tail. Assume a normal persistent
  // and enemy clock. Occupancy, cast phase and exposure are continuous averages.
  const stormDuration = Math.max(0, Math.min(exposure.averageMobLife,
    fixedAdd(mul(storm.coverage.refreshes, toNumber(catalogFixed(storm.coverage.refreshPeriod))),
      toNumber(catalogFixed(storm.catalogDuration)))));
  cast('tassadar', counts.tassadar, storm.energyCost, stormDuration);
  const stormCoverage=psiStormUptime(units,settings,providerCastBudgets.tassadar,scenario.enemy.seconds,stormDuration,averageAlive,1);
  add('tassadar',stormCoverage.uptime,10);
  // Lightning Bomb keeps its inherited global clock. Irradiate's periodic
  // behavior uses the affected target's clock, independently of its caster.
  const irradiateTargetTimeScale=scenario.enemyTimeScale ?? 1;
  const irradiateDuration=expectedTargetContact(fixedDiv(irradiateLocalDuration,irradiateTargetTimeScale),averageLife);
  cast('vessel',counts.vessel,irradiate.energyCost,irradiateDuration);
  const irradiated=irradiateCoverage(providerCastBudgets.vessel,exposure,scenario.enemy.seconds,irradiateDuration,averageAlive,irradiateTargetTimeScale);
  add('vessel',periodicCoverage(settings,irradiate.id,irradiated.casts,irradiated.uptime),30);
  for(const budget of providerCastBudgets.vessel)budget.pulsesPerCast=irradiated.pulsesPerCast;
  const corruptionDuration = 15 + 0.01 * displaySD * profile.combatStats.sdGemMultiplier;
  const legacyCorruptionCount=counts.corruption;
  const legacyCorruptionUptime=legacyCorruptionCount===0 ? 0 : corruptionDuration > exposure.mobSeconds
    ? 1 : corruptionDuration * legacyCorruptionCount / scenario.enemy.seconds;
  add('corruption',legacyCorruptionUptime,70);
  const enemyDebuffs = enemyAmplifierCoverage(profile,scenario,units,exposure,{settings:{...settings,abilitiesEnabled,abilityToggles},jewels,config,placedUnits});
  // SC2_FIXED_4096: the attached Warp controller uses the target clock.
  // Keep the existing coverage estimate without the last refresh tail.
  const warpDuration = expectedTargetContact(
    fixedDiv(toNumber(catalogFixed(warp.fieldDuration)),scenario.enemyTimeScale ?? 1),averageLife);
  cast('hologramWarp',enabled(warp.id) ? countOf(units,warp.unitId) : 0,warp.energyCost,warpDuration);
  enemyDebuffs[warp.id]=hologramWarpCoverage(providerCastBudgets.hologramWarp,settings,scenario.enemy.seconds,averageAlive,1);
  // SC2_FIXED_4096: native active fractions stay separate from expected uptime.
  // Do not quantize an expected overlap into one engine damage response.
  for(const [key,model] of Object.entries(supportAbilityModels)) {
    const effect=coverage[key],activeFactor=toNumber(catalogFixed(model.fraction));
    effect.factor=1+effect.uptime*(activeFactor-1);
    enemyDebuffs[model.id]={name:key,uptime:effect.uptime,factor:effect.factor,activeFactor,model: key === 'stukov' ? 'single-target-overlap-average' : key === 'tassadar' || key === 'vessel' ? 'refreshing-area-average' : key === 'talTempest' || key === 'hybridlope' ? 'target-limited-average' : 'legacy-exposure-native-response'};
  }
  Object.assign(enemyDebuffs[hybridlope.id],sharedCorruption);
  Object.assign(enemyDebuffs[stukov.id],stukovEstimate,{duration:stukovDuration});
  Object.assign(enemyDebuffs[storm.id], { automaticUptime:stormCoverage.automaticUptime, duration:stormDuration });
  Object.assign(enemyDebuffs[irradiate.id], {automaticUptime:irradiated.uptime,casts:irradiated.casts,pulsesPerCast:irradiated.pulsesPerCast,duration:irradiateDuration,targetTimeScale:irradiateTargetTimeScale});
  Object.assign(enemyDebuffs[lightningBomb.id], {
    casts:bombCasts,automaticUptime:clampUptime(bombAuto),
    targetBudget:bombTargetBudget, duration:bombDuration, pulsesPerCast:bombPulses,
  });
  const mist = enemyDebuffs[FLOWER_MIST_ID];
  coverage.flower = {uptime:mist.uptime,factor:mist.factor};
  const enemyAmplifierFactor = Object.values(enemyDebuffs).reduce((product,item)=>product*item.factor,1);
  const legacyDebuffFactor = coverage.corruption.factor;
  // Keep the remaining legacy response separate from phased coverage.
  // The combined value is only a compatibility/display total.
  const positiveDebuffFactor = Object.values(coverage).reduce((product, item) => product * item.factor, 1);
  return { exposure, counts, coverage, enemyDebuffs, enemyAmplifierFactor, legacyDebuffFactor, providerCastBudgets, artifactMana, godOfTimeFactor, helperIntervalRatio, corruptionDuration, positiveDebuffFactor };
}

export function resolveOvermind(profile, scenario, units, jewels, config, { abilitiesEnabled = profile.combatStats.abilitiesEnabled !== false } = {}) {
  const candidates = [];
  for (const unit of units.filter(u => u.unitId === 'overmind' && Number(u.count) > 0)) {
    if (!abilitiesEnabled) { candidates.push({ entryId: unit.entryId, uptime: 0, fd: 0, reason: overmindAura.reason }); continue; }
    const jewel = jewels.find(j => j.entryId === unit.jewel);
    if (unit.jewel !== 'none' && !jewel) return { status: 'unavailable', reason: 'Overmind jewel is unresolved.' };
    const result = calculateJewelStats(jewel, unit, config);
    if (result.status !== 'supported') return result;
    const lb = Number(unit.lb);
    const lbAcceleration = [0, 0, 0, 10, 20, 30, 30][lb];
    const personal=nativePersonalApplications(config.unitLibrary.find(t=>t.id==='overmind')?.nativeWeapon,unit);
    if (personal && !personal.valid) return {status:'unavailable',reason:personal.reason};
    const acceleration = resolveUnitModifiers(profile, scenario, [...result.statApplications, ...(personal?.applications ?? [percentModifier('acceleration', lbAcceleration, 'Overmind LB')])]).timeScale;
    // SC2_FIXED_4096: availability gate only, no inferred cast budget. Native
    // validator requires a weapon Overmind does not have. Retain the legacy
    // primary-provider selection separately using audited LB time; no fitted FD.
    candidates.push({ entryId: unit.entryId, uptime: 0, fd: 0, selectionSpeed: acceleration, reason: overmindAura.reason });
  }
  candidates.sort((a, b) => (b.selectionSpeed ?? 0) - (a.selectionSpeed ?? 0));
  return { status: 'supported', selected: candidates[0] ?? null, candidates };
}

export function applyOvermindProfile(profile, selection) {
  const fd = selection?.fd ?? 0;
  const rawStats = { ...profile.rawStats, finalDamage: profile.rawStats.finalDamage + fd };
  const cappedStats = { ...profile.cappedStats, finalDamage: profile.cappedStats.finalDamage + fd };
  const stats = { ...profile.combatStats.stats, finalDamage: profile.combatStats.stats.finalDamage + fd };
  const statApplications = profile.combatStats.statApplications ? [...profile.combatStats.statApplications, percentModifier('finalDamage', fd, 'Overmind FD uptime estimate')] : null;
  return { ...profile, rawStats, cappedStats,
    sourceBreakdown: [...profile.sourceBreakdown, ...(selection ? [{ source: 'buffs', entryName: 'Overmind', statKey: 'finalDamage', appliedValue: fd }] : [])],
    displayStats: { ...profile.displayStats, attackDamageWithFD: cappedStats.attackDamage * (1 + cappedStats.finalDamage / 100) },
    combatStats: { ...profile.combatStats, stats, ...(statApplications ? { statApplications, appliedStats: resolveStatApplications(statApplications) } : {}), finalDamageFactor: profile.combatStats.finalDamageFactor + fd / 100, pendingEffects: [] } };
}
