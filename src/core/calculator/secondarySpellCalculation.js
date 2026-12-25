import {measuredHallWave} from './weaponRetention';
import {spellDps,psiNeighbors,psiInterval} from './damageKernel.js';
import {calculateExposure} from './enemyExposure';
import {multiTargetHits} from './multiTargetCalculation';
import {GRAVITON_PRISON_ID,GRAVITON_PRISON_INCOMING_FRACTION,gravitonPrisonTiming,limitGravitonPrisonCasts,liftedSpellTargeting} from './gravitonPrisonCalculation';
import prisonModels from '../../data/euna/calculator/gravitonPrisonModels.json';
import {bombardmentTiming} from './bombardmentCalculation';
import {artifactNovaGrade} from './artifactNovaCalculation';
import {entryEnergyRefill,energyWithRefill} from './energyRefill';
import shadowFuryModels from '../../data/euna/calculator/shadowFuryModels.json';
import {shadowFuryTiming,SHADOW_FURY_ASSUMPTION} from './shadowFuryCalculation';
import chargeModels from '../../data/euna/calculator/alarakChargeModels.json';
import {roundChargeTiming} from './roundChargeCalculation';
import {lightningDashTiming} from './lightningDashCalculation';
import {whirlwindTiming,whirlwindTargetAvailability} from './whirlwindCalculation';
import consumeDnaModels from '../../data/euna/calculator/consumeDnaModels.json';
import thrasherModels from '../../data/euna/calculator/voidThrasherModels.json';
import {voidMissileTiming} from './voidThrasherCalculation';
import quantumModels from '../../data/euna/calculator/quantumRayModels.json';
import {quantumRayTiming} from './quantumRayCalculation';
import terraModels from '../../data/euna/calculator/terraTentacleModels.json';
import {terraTentacleTiming} from './terraTentacleCalculation';
import shadowCannon from '../../data/euna/calculator/shadowCannonModel.json';
import observerAlpha from '../../data/euna/calculator/observerAlphaModel.json';
import summonModels from '../../data/euna/calculator/secondarySummonModels.json';
import phaseCannonModels from '../../data/euna/calculator/phaseCannonModels.json';
import {secondarySummonHits} from './secondarySummonCalculation';
import {averageAttacksPerKill,equivalentDamagePerAttack,averageWeaponHits} from './enemyArmor';
import prideYamato from '../../data/euna/calculator/prideYamatoModel.json';
import yamatoModels from '../../data/euna/calculator/secondarySpellModels.json';
import energyBoltModels from '../../data/euna/calculator/energyBoltModels.json';
import splashModels from '../../data/euna/calculator/secondarySplashModels';
import {nativeWeaponGrade,averageWeaponInterval} from './nativeWeaponCalculation';
import {automaticSecondaryPrimaryHits,automaticSplashTargets,calculateAreaDamage} from './areaDamageCalculation';
import mixedModels from '../../data/euna/calculator/mixedAbilityModels.json';
import lightningBomb from '../../data/euna/calculator/lightningBombModels.json';
import devastatingShot from '../../data/euna/calculator/devastatingShotModels.json';
import {calculateNativeCriticalExpectation} from './criticalCalculation';
import {fixedAreaHitDamage} from './areaDamageCalculation';
// Match catalog timing budgets independently of unit names. Special
// channels retain their own local clocks and target availability rules.
const channelTimers=new Map([
 ['shadow-fury',shadowFuryTiming],
 ['whirlwind',(_unit,time,regen)=>whirlwindTiming(time,regen)],
 ['quantum-ray',quantumRayTiming],
 ['terra-tentacle',terraTentacleTiming],
]);
const castTimers=new Map([
 ['lightning-dash',lightningDashTiming],
 ['void-missile',voidMissileTiming],
 ['bombardment',(_unit,time,regen)=>bombardmentTiming(time,regen)],
 ['graviton-prison',(_unit,time,regen,model,ctx)=>gravitonPrisonTiming(model,time,regen,ctx.scenario,ctx.waveExposure)],
 ['round-charge',(unit,time,_regen,model,ctx)=>roundChargeTiming(unit,model,time,ctx.scenario.enemy?.seconds,ctx.liftTargeting?.airborneFraction!==1)],
]);

const models=[observerAlpha,shadowCannon,...prisonModels,...consumeDnaModels,...thrasherModels,...quantumModels,...terraModels,prideYamato,...yamatoModels,...energyBoltModels,...splashModels,...lightningBomb,...devastatingShot,...mixedModels,...summonModels,...phaseCannonModels,...chargeModels,...shadowFuryModels];
const psiStormId='tassadar:PsiStorm';
export const needsSecondarySplashEstimate=units=>units.some(unit=>Number(unit.count)>0 && (
 mixedModels.some(model=>model.unitId===unit.unitId && model.additionalHits?.some(hit=>hit.primaryFallback && hit.targetPlane==='ground-and-air')) ||
 splashModels.some(model=>{
  if(model.unitId!==unit.unitId)return false;
  const choice=unit.secondarySplash?.[model.id];
  return model.id===psiStormId || Boolean(model.targetRefreshPeriodSeconds || model.groundTargetLockSeconds) || model.channelBudget==='whirlwind' || Boolean(model.weaponTargetPulsePeriod) || choice?.mode!=='manual' || ((model.freshTargetField || model.mainTargetPulseTicks || model.primaryImpactTiming) && choice.primaryHits===undefined);
 })
));
import {enemyDebuffPhases} from './enemyDebuffPhases';
import {isAbilityEnabled} from './abilitySettings';
import {calculateJewelStats,calculateSecondaryMagazineDamage} from './damageCalculation';
import {applyUnitUpgradeAccess} from './unitUpgradeAccess';
import {nativeRankApplications} from './rankStatSources';
import {earnedOvermindApplication} from './nativePersonalUpgrades';
import {upgradeMasterBonus} from './titlePerkCombat';
import {unitCountEffects} from './unitCountCalculation';
import {promotionStatApplications} from './promotionCalculation';
import {recipientBuffPhases} from './recipientBuffCalculation';
import {behavior,resolveUnitModifiers,fixedHitDamage,catalogFixed} from './statStacking';
import {appendIncomingResponse,incomingResponsePhases} from './damageResponses';
import {add,mul,div,sub,toNumber} from './fixedPoint';

// SC2_FIXED_4096: regeneration and clock use the shared fixed resolver.
// Between native controls, clock and repeat-hit rates are analytical averages.
function stationaryHitInterval(model,time,regen) {
 const localRegen=time>0 ? regen/time : 0;
 if(!(localRegen>0)) return Infinity;
 const points=model.stationarySearch.hitRateBenchmarks;
 if(localRegen<=points[0].regen) return model.energyCost/regen;
 const i=points.findIndex(point=>localRegen<=point.regen);
 const a=points[i===-1 ? points.length-1 : i-1],b=points[i] ?? a;
 const mix=(from,to,share)=>from+(to-from)*share;
 const regenShare=a===b ? 0 : (localRegen-a.regen)/(b.regen-a.regen);
 const clockShare=Math.max(0,Math.min(1,(time-0.5)/0.5));
 const slowRate=mix(a.halfClockLocalRate,b.halfClockLocalRate,regenShare);
 const normalRate=mix(a.normalRate,b.normalRate,regenShare);
 const rate=mix(slowRate,normalRate,clockShare)*time;
 return rate>0 ? 1/rate : Infinity;
}

// SC2_FIXED_4096: use resolved fixed cooldown and clock, plus the wide
// external supply. Interpolate local mean gaps from stationary NA trials.
// A short sample can undershoot the cooldown by a fraction of one tick.
function repelWithStorm(samples,time,regen,interval) {
 if(!(time>0 && regen>0))return interval;
 const local=regen/time;
 if(local<=samples[0].regen)return interval;
 const index=samples.findIndex(row=>row.regen>=local);
 const high=index<0 ? samples.at(-1) : samples[index];
 const low=index<0 ? high : samples[index-1];
 const share=low===high ? 0 : (local-low.regen)/(high.regen-low.regen);
 const ticks=low.ticks/low.gaps*(1-share)+high.ticks/high.gaps*share;
 return Math.max(interval,ticks/(16*time));
}

function additionalHitTargeting(hit,castTargeting,{areaEstimate,liftTargeting}) {
 const nearbyTargeting=liftedSpellTargeting(hit.targetPlane,liftTargeting);
 if(!hit.primaryFallback || !castTargeting?.availability || !nearbyTargeting?.prisonFraction) return castTargeting;
 // A successful cast starts on a ground target. The one search packet either
 // stays on it or moves to a nearby enemy. Use the local search radius for the
 // chance of substitution and the average Prison share among those neighbors.
 const radius=toNumber(catalogFixed(hit.radius));
 const [neighborChance=0]=automaticSplashTargets({splashRings:[{radius,maxExtraTargets:1}]},areaEstimate) ?? [];
 return {...castTargeting,prisonFraction:neighborChance*nearbyTargeting.prisonFraction};
}

function meanLiveTargets({scenario,areaEstimate}) {
 const enemies=scenario.enemy?.count;
 if(!Number.isFinite(enemies))return null;
 return Math.min(enemies,Math.max(1,areaEstimate?.averageAlive ?? enemies));
}

// SC2_FIXED_4096: all damage and catalog clocks have already been
// resolved. Per-caster demand and target capacity are analytical rates.
function pulseDemand(row,field) {
 return row.phases.reduce((mean,phase)=>mean+phase.weight*phase[field],0);
}

function shareTargetCapacity(entries,field,report,limits) {
 const demand=entries.reduce((sum,{row})=>sum+row.count*pulseDemand(row,field),0);
 const share=demand>0 ? Math.min(1,limits.capacity/demand) : 1;
 for(const {row} of entries) {
  row[report]={...limits,share};
  scaleSharedPulseDamage(row,share,field);
 }
 return share;
}

function scaleSharedPulseDamage(row,share,pulseField) {
 row.primaryPulses*=share;
 row.perUnitDps*=share;
 row.fullDps*=share;
 row.multiTargetRaw*=share;
 for(const phase of row.phases) {
  phase.primaryPulses*=share;
  phase[pulseField]*=share;
  phase.perUnitDps*=share;
  phase.multiTargetRaw*=share;
  for(const ring of phase.splash?.rings ?? []) ring.equivalentDps*=share;
 }
}

// SC2_FIXED_4096: the exact 74/16-second native solo exposure groups nine
// packets on a stationary target. Fixed damage and hit responses were already
// resolved. Overlap is a wide average across independent caster assignments.
function applyPsiStormSharing(rows,groundTargets) {
 if(groundTargets===null || !rows.length)return;
 const targetRate=rows[0].pulses/(74/16);
 const capacity=groundTargets*targetRate;
 let demand=0, logUncovered=0, activeCasters=0;
 for(const row of rows) {
  const perCaster=pulseDemand(row,'stormPulsesPerSecond');
  if(!(perCaster>0))continue;
  activeCasters+=row.count;
  demand+=perCaster*row.count;
  if(capacity>0)logUncovered+=row.count*Math.log1p(-Math.min(1,perCaster/capacity));
 }
 // The lane has capacity * (1 - P(no active storm on a given target)).
 // This converges to independent damage when many more targets are available.
 const sharedCapacity=-Math.expm1(logUncovered)*capacity;
 const share=activeCasters>1 && demand>0 ? Math.min(1,sharedCapacity/demand) : 1;
 for(const row of rows) {
  row.stormSharing={groundTargets,share};
  scaleSharedPulseDamage(row,share,'stormPulsesPerSecond');
 }
}

const limitBreaks=['','UnknownBehavior1622222222322','UnknownBehavior16222222223222','UnknownBehavior162222222232222','UnknownBehavior1622222222322222','UnknownBehavior16222222223222222','UnknownBehavior162222222232222222'];
// SC2_FIXED_4096: native spell hits, source behavior stacks, sequential incoming
// responses, target armor, regeneration and clock use fixed helpers. Cast budgets,
// independent debuff/buff exposure and pooled no-overkill work are means. Exact
// autocast acquisition and initial energy are not simulated. Each component
// uses the shared shield break model independently of other pulse types.
export function calculateGravitonPrisonSpells(units,context) {
 return calculateSecondarySpells(units,context,prisonModels);
}

export function calculateSecondarySpells(units,context,spellModels=models) {
 const precomputedPrison=context.gravitonPrisonEntries;
 const result=[...(precomputedPrison ?? [])];
 const selectedModels=precomputedPrison ? spellModels.filter(model=>model.castBudget!=='graviton-prison') : spellModels;
 const purifierBeams=[];
 const lingeringFires=[], psiStorms=[], refreshingLifts=[], shockwaveProcs=[];
 const {scenario}=context;
 const life=Math.max(0,context.waveExposure?.averageMobLife)*(context.areaEstimate?.crowding ?? 1);
 const overmindEnabled=isAbilityEnabled(context.settings ?? context.profile.combatStats,'overmind');
 // Reuse fixed response outcomes before estimating life/shield work. The
 // opening ToC batch has separate cached outcomes when its Torment differs.
 const responseSamples=(basePhases,debuffs=context.enemyDebuffs)=>{
  const phases=incomingResponsePhases(scenario,enemyDebuffPhases(debuffs),basePhases);
  const guaranteedPhases=new Map();
  return (activeDebuff,ownFraction)=>{
   if(activeDebuff && !guaranteedPhases.has(activeDebuff)) {
    guaranteedPhases.set(activeDebuff,incomingResponsePhases(scenario,enemyDebuffPhases(debuffs,activeDebuff),basePhases));
   }
   const samples=guaranteedPhases.get(activeDebuff) ?? phases;
   // A null debuff set marks the comparison without shared effects.
   // Keep Prison casts and lifts, but remove its response on its own pulses.
   return debuffs===null || ownFraction===null ? samples : appendIncomingResponse(samples,ownFraction);
  };
 };
 const incomingSamples=responseSamples();
 const firstBatchSamples=scenario.firstBatchHitResponsePhases ? responseSamples(scenario.firstBatchHitResponsePhases) : null;
 for(const input of units) for(const model of selectedModels.filter(m=>m.unitId===input.unitId)) {
  const unit=applyUnitUpgradeAccess(input,context.jewels),count=Number(unit.count);
  if(!(count>0)) continue;
  const weaponProc=model.weaponProcChance!==undefined;
  const pulsePeriod=model.weaponTargetPulsePeriod ? toNumber(catalogFixed(model.weaponTargetPulsePeriod)) : null;
  const sharesStorm=model.id===psiStormId;
  const groundTargetLock=model.groundTargetLockSeconds ? toNumber(catalogFixed(model.groundTargetLockSeconds)) : null;
  const targetRefreshPeriod=model.targetRefreshPeriodSeconds ? toNumber(catalogFixed(model.targetRefreshPeriodSeconds)) : null;
  const weapon=weaponProc ? context.config.unitLibrary.find(row=>row.id===unit.unitId)?.nativeWeapon : null;
  if(weaponProc && !weapon)return {status:'unavailable',reason:'The native weapon for this passive effect is missing.'};
  const enabled=weaponProc || isAbilityEnabled(context.settings,model.id);
  if(!enabled) {result.push({entryId:unit.entryId,unitId:unit.unitId,id:model.id,name:model.name,count,enabled:false,pulses:model.pulses??1,primaryPulses:automaticSecondaryPrimaryHits(model,context.scenario.enemy?.bodyRadius??0),perUnitDps:0,fullDps:0,hitDamage:0,phases:[],assumption:'Disabled in Abilities; contributes no secondary spell damage.'});continue;}
  if(model.magazine) {
   const magazine=calculateSecondaryMagazineDamage(unit,context,model);
   if(magazine.status!=='supported')return {status:'unavailable',reason:magazine.reason};
   const {details,perUnitDps,fullDps,multiTargetRaw}=magazine;
   result.push({entryId:unit.entryId,unitId:unit.unitId,id:model.id,name:model.name,count,enabled,
    damageKind:model.damageKind,armorReduction:model.armorReduction,pulses:details.attacks,primaryPulses:details.attacks,
    perUnitDps,fullDps,multiTargetRaw,hitDamage:details.hitDamage,critical:details.critical,
    phases:[{weight:1,interval:details.interval,grade:details.grade}],magazine:details.magazine,assumption:model.assumption});
   continue;
  }
  const jewel=context.jewels.find(j=>j.entryId===unit.jewel);
  const jewelResult=calculateJewelStats(jewel,unit,context.config);
  if(jewelResult.status!=='supported') return {status:'unavailable',reason:jewelResult.reason};
  if(!Number.isSafeInteger(Number(unit.armor)) || !Number.isSafeInteger(Number(unit.level))) return {status:'unavailable',reason:'Native secondary spells require whole Armor points and unit levels.'};
  const countTotal=(context.placedUnits ?? units).filter(u=>u.unitId===unit.unitId).reduce((sum,u)=>sum+Number(u.count),0);
  const earned=upgradeMasterBonus(unit,context.profile,jewelResult.statApplications);
  if(!earned.valid) return {status:'unavailable',reason:'Invalid earned upgrade bonus.'};
  const mainTargeting=model.channelBudget==='whirlwind'
   ? {availability:whirlwindTargetAvailability(context),prisonFraction:0}
   : liftedSpellTargeting(model.directTargetPlane,context.liftTargeting);
  const castTargeting=model.directTargetPlane==='ground-only' ? mainTargeting : null;
  // The acquisition filter gates both branches of a successful cast.
  // A separate dual-plane search can still reach nearby Prison targets.
  const nearbyTargeting=model.areaTargetPlane==='Both'
    ? liftedSpellTargeting('ground-and-air',context.liftTargeting) : null;
  const areaTargeting=nearbyTargeting && castTargeting
    ? {...nearbyTargeting,availability:castTargeting.availability}
    : nearbyTargeting ?? castTargeting;
  const childHits=model.child ? secondarySummonHits(unit,context,model.child) : null;
  if(model.child && !childHits)return {status:'unavailable',reason:'Invalid spawned attacker average.'};
  const coverage=context.enemyDebuffs?.[model.id];
  const preImpactUptime=coverage?.preImpactUptimes?.[unit.entryId];
  const preImpactDebuffs=typeof preImpactUptime!=='number' ? null
   : {...context.enemyDebuffs,[model.id]:{...coverage,uptime:preImpactUptime}};
  const hitResponses=preImpactDebuffs ? responseSamples(undefined,preImpactDebuffs) : incomingSamples;
  const firstBatchHitResponses=preImpactDebuffs && firstBatchSamples
   ? responseSamples(scenario.firstBatchHitResponsePhases,preImpactDebuffs) : firstBatchSamples;
  const overmind=overmindEnabled ? earnedOvermindApplication(unit.overmindStacks) : null;
  const phases=recipientBuffPhases(unit,context) ?? [{weight:1,profile:context.profile}];
  const samples=phases.map(phase=>{
   const applications=[...jewelResult.statApplications,...earned.applications,...nativeRankApplications(jewelResult.effectiveRank ?? unit.rank),
    ...unitCountEffects(unit.unitId,countTotal,phase.profile.combatStats).applications,
    ...promotionStatApplications(unit),
    ...(overmind?.count ? [overmind] : []),
    behavior('DamageDouble243',Math.min(1000,Math.max(0,Number(unit.armor))),'Native enhancement'),
    ...(unit.level ? [{fields:Object.fromEntries(['Melee','Ranged','Splash','Spell'].map(kind=>[`DamageDealtFraction/${kind}`,'0.05'])),count:Math.min(11,Number(unit.level)),source:'Native veterancy',evidence:'native-level-probe'}] : []),
    ...(unit.lb ? [behavior(limitBreaks[Number(unit.lb)],1,'Native limit break')] : [])];
   const applied=resolveUnitModifiers(phase.profile,context.scenario,applications);
   applied.worldEnergyRefill=entryEnergyRefill(phase.profile,unit);
   const hasResearch=Boolean(model.artifactResearch || model.upgradeFactor || model.upgradeTracks?.length);
   const grade=model.artifactResearch ? artifactNovaGrade(model,phase.profile)
     : hasResearch ? nativeWeaponGrade(model,phase.profile?.combatStats?.stats ?? {}) : null;
   if(hasResearch && !grade) return {weight:phase.weight,perUnitDps:NaN};
   const baseDamage=grade?.gradedBase ?? model.baseDamage;
   const damageKind=model.damageKind ?? 'Spell';
   // SC2_FIXED_4096: the child's original periodic context retains its native
   // initial one-damage source. Parent and later child damage bonuses are not
   // modifiers of these scheduled hits; native direct/search controls differ.
   const damageFactors=model.damageSource==='initial-child-periodic-context' ? {additive:1,total:1} : applied.damage[damageKind];
   const hitDamage=fixedHitDamage(baseDamage,damageFactors);
   const critical=calculateNativeCriticalExpectation(phase.profile?.combatStats?.stats ?? {},context.scenario.torment?.critDamageReduction ?? 0,damageKind, applied.damage.NoProc.additive);
   const pulses=model.pulses ?? 1;
   const time=div(applied.timeScale,context.godOfTimeFactor ?? 1);
   const choice=unit.secondarySplash?.[model.id];
   const primaryPulses=choice?.mode==='manual' && (model.allowPrimaryHitOverride || model.stationarySearch || ['moving-pulses','staged-pulses'].includes(model.areaShape)) && choice.primaryHits!==undefined ? Number(choice.primaryHits) : automaticSecondaryPrimaryHits(model,context.scenario.enemy?.bodyRadius??0,time,life);
   if(!Number.isFinite(primaryPulses)||primaryPulses<0||primaryPulses>pulses)return {weight:phase.weight,perUnitDps:NaN};
   const airborne=model.areaTargetPlane==='Ground' ? context.liftTargeting?.airborneFraction ?? 0 : 0;
   const areaSpread=airborne>0 && context.areaEstimate ? {...context.areaEstimate,airborneFraction:airborne} : context.areaEstimate;
   // SC2_FIXED_4096: estimate events per cast only after the native clock.
   const psi=model.id==='spec-ops-nova:NovaPsiStrike' && measuredHallWave(scenario,context.settings);
   const targets=airborne===1 ? [] : choice?.mode==='manual' ? choice.targets ?? []
     : psi && areaSpread ? [psiNeighbors(areaSpread.otherEnemies,1-airborne)] : automaticSplashTargets(model,areaSpread,time) ?? [];
   // SC2_FIXED_4096: native event kinds choose fixed per-hit source stacks.
   // Physical area criticals use the same analytical handler mean as the primary.
   const areaKind=model.areaDamageKind ?? 'Spell';
   const areaCritical=calculateNativeCriticalExpectation(phase.profile?.combatStats?.stats ?? {},context.scenario.torment?.critDamageReduction ?? 0,areaKind, applied.damage.NoProc.additive);
   const area=calculateAreaDamage(model,baseDamage,model.damageSource==='initial-child-periodic-context' ? damageFactors : applied.damage[areaKind],targets,context.scenario.enemy?.count);
   if(area && !area.valid) return {weight:phase.weight,perUnitDps:NaN};
   const regen=energyWithRefill(Math.max(0,mul(add(model.baseEnergyRegen,applied.energyRegenBonus),time)),applied);
   // SC2_FIXED_4096: catalog cooldown and resolved clock stay fixed operands.
   // Their world-time ratio is a continuous sustained-average bound, as for
   // friendly and enemy support casts. Quantizing the ratio invents a timer
   // rule and can erase a positive cooldown at fast clocks.
   const field=model.freshTargetField;
   const localCooldown=toNumber(catalogFixed(model.minimumLocalInterval));
   const acquisitionFloor=toNumber(catalogFixed(model.localAcquisitionFloor ?? field?.localAcquisitionFloor ?? 0));
   const energyRate=model.energyCost===0 ? Infinity : regen>0 ? regen/model.energyCost : 0;
   const cooldownRate=time>0 ? localCooldown>0 ? time/localCooldown : Infinity : 0;
   const channelTiming=channelTimers.get(model.channelBudget)?.(unit,time,regen) ?? null;
   if(channelTiming && !channelTiming.valid)return {weight:phase.weight,perUnitDps:NaN};
   const castTiming=castTimers.get(model.castBudget)?.(unit,time,regen,model,context) ?? null;
   if(castTiming && !castTiming.valid)return {weight:phase.weight,perUnitDps:NaN};
   // SC2_FIXED_4096: weapon cadence uses the native period and resolved
   // attack rate. Divide by the catalog probability in the wide DPS mean.
   const procInterval=weaponProc ? Math.max(0.0625,averageWeaponInterval(unit.unitId,weapon,applied,context.godOfTimeFactor))/toNumber(catalogFixed(model.weaponProcChance)) : null;
   const nativeInterval=procInterval ?? (model.stationarySearch ? stationaryHitInterval(model,time,regen) : castTiming?.interval ?? channelTiming?.interval ?? ((model.energyCost===0 || regen>0) && time>0 ? Math.max(model.energyCost===0 ? 0 : model.energyCost/regen,Math.max(localCooldown,acquisitionFloor)/time) : Infinity));
   // Damaging enemy debuffs share their successful cast budget with support.
   // Irradiate also uses the attempted interval to cap same-target pulses.
   const budget=model.supportCastBudget ? context.supportCastBudgets?.[model.supportCastBudget]?.find(row=>row.entryId===unit.entryId&&!row.virtual) : null;
   const ownDebuff=model.guaranteedDebuff ? model.id : null;
   const interval=budget ? context.scenario.enemy.seconds*budget.count/budget.casts
     : model.stormIntervals && choice?.storm!==false ? repelWithStorm(model.stormIntervals,time,regen,nativeInterval)
     : psi && time>0 ? psiInterval(nativeInterval,scenario.enemy.seconds,Math.max(localCooldown,acquisitionFloor)/time)
     : nativeInterval;
   const refreshInterval=budget ? Math.max(1/budget.energyRate,1/budget.cooldownRate) : nativeInterval;
   // SC2_FIXED_4096: the provider budget resolves fixed tick thresholds
   // before averaging surviving hits. The fractional pulse mean stays wide.
   const availablePulses=budget?.targetPulses ?? pulses;
   const refreshPeriod=model.refreshingDebuff ? div(model.refreshingDebuff.periodSeconds,scenario.enemyTimeScale ?? 1) : null;
   // SC2_FIXED_4096: the burn's global hit period is a fixed catalog
   // operand. The saturation bound is a wide sustained average per target.
   const pulseLimit=pulsePeriod
    ? Math.min(availablePulses,interval/pulsePeriod)
    : model.refreshingDebuff ? Math.min(pulses,budget?.pulsesPerCast ?? refreshInterval/refreshPeriod) : availablePulses;
   // SC2_FIXED_4096: apply incoming responses and target armor to EACH pulse and
   // each area hit before wide expected target/pulse totals. Grade uses native
   // per-upgrade truncation. Spread and pooled target work remain averages.
   const component=(damage,criticalRoll=1,pulseCount=pulses,armorReduction=model.armorReduction,activeDebuff=null,ownFraction=null,targeting=null)=>{
    // SC2_FIXED_4096: Prison amplifies eligible direct hits before armor.
    // Blend finished hit samples only after fixed damage and the armor floor.
    const prisonFraction=targeting?.prisonFraction ?? 0;
    const hitWork=samples=>{
     const normal=samples(activeDebuff,ownFraction);
     const phases=prisonFraction>0 ? [
      ...normal.map(phase=>({...phase,weight:phase.weight*(1-prisonFraction)})),
      ...samples(activeDebuff,GRAVITON_PRISON_INCOMING_FRACTION)
        .map(phase=>({...phase,weight:phase.weight*prisonFraction})),
     ] : normal;
     return averageWeaponHits(damage,toNumber(catalogFixed(armorReduction)),scenario,phases,criticalRoll);
    };
    const {healthHit,shieldHit,attacks}=hitWork(hitResponses);
    const firstBatchAttacks=firstBatchHitResponses ? hitWork(firstBatchHitResponses).attacks : undefined;
    const targetAvailability=targeting?.availability ?? 1;
    if(model.singleTargetSalvo && pulseCount>0) {
     // SC2_FIXED_4096: reuse fixed per-hit responses and shield/life work.
     // The cast stays with one enemy. The wide average caps each cohort at one
     // full enemy's work per cast, without guessing the acquired target's age.
     const castsToKill=hits=>Math.max(1,hits/pulseCount);
     const usefulDamagePerCast=equivalentDamagePerAttack(scenario,castsToKill(attacks),
       firstBatchAttacks===undefined ? undefined : castsToKill(firstBatchAttacks));
     // A lethal Ranged packet can still proc Multi-Target. Round existing
     // average hits-to-kill up to count that packet, then blend the cohorts.
     const hitsPerCast=hits=>Math.min(pulseCount,Math.ceil(hits));
     const multiTargetPulses=damageKind==='Ranged' && context.multiTarget
      ? averageAttacksPerKill(scenario,hitsPerCast(attacks),hitsPerCast(firstBatchAttacks ?? attacks))
      : pulseCount;
     return {healthHit,shieldHit,usefulDamagePerCast,multiTargetPulses,
      equivalentDps:usefulDamagePerCast/interval*targetAvailability};
    }
    return {healthHit,shieldHit,equivalentDps:equivalentDamagePerAttack(scenario,attacks,firstBatchAttacks)
     *pulseCount/interval*targetAvailability};
   };
   // Critical probability/MC means reuse the map-handler expectation. Remaining
   // life on later hits and mixed weapon sequences remain approximate.
   // SC2_FIXED_4096: wind-up and period use catalog fixed values, and
   // periodic offsets are catalog or measured game-loop ticks. Remaining-life estimates
   // and pulse survival weights are analytical averages. A field can outlast
   // its original target, so nearby targets keep their per-pulse spread.
   const freshTime=field ? toNumber(catalogFixed(field.firstHitDelay)) : 0;
   let mainPulseLimit = castTiming?.expectedPulses ?? pulseLimit;
   if (Number.isFinite(life) && !(choice?.mode === 'manual' && choice.primaryHits !== undefined)) {
    if (field) mainPulseLimit=Math.max(0,(life-toNumber(catalogFixed(field.windup)))/toNumber(catalogFixed(field.period)));
    // Stationary fields can acquire an enemy already in combat. Sum its
    // probability of surviving each scheduled pulse. The initial hit of
    // a zero-delay field can connect as soon as it acquires the target.
    if (model.mainTargetPulseTicks) mainPulseLimit=model.mainTargetPulseTicks.reduce(
     (hits,tick)=>hits+(tick===0 ? 1 : life>0 ? Math.max(0,1-tick/16/life) : 0),0);
   }
   // SC2_FIXED_4096: first-hit delay uses measured game ticks. Count the first
   // cast plus repeats strictly before that pulse, bounded by expected target life.
   // The recast interval remains a sustained average rather than an event schedule.
   const castsPerFreshTarget=field
    ? Math.max(1,Math.ceil((Number.isFinite(life) ? Math.min(life,freshTime) : freshTime)/interval))
    : undefined;
   const effectivePrimaryPulses=channelTiming?.effectivePulses ?? Math.min(primaryPulses,pulseLimit,mainPulseLimit);
   const primary=model.childOnly ? {equivalentDps:0,healthHit:0,shieldHit:0}
    : component(hitDamage,critical,effectivePrimaryPulses,model.armorReduction,ownDebuff,model.ownIncomingFraction ?? null,mainTargeting);
   // SC2_FIXED_4096: native event logs identify Plasma's search hit as Spell,
   // distinct from its Splash direct event. Fraction * Spell fraction is fixed
   // before base damage, incoming responses and its own armor application.
   const additionalHits=(model.additionalHits ?? []).map(row=>{
    const damage=fixedAreaHitDamage(baseDamage,applied.damage[row.damageKind],row.fraction);
    const targeting=additionalHitTargeting(row,castTargeting,context);
    return {...row,hitDamage:damage,...component(damage,1,pulses,model.armorReduction,null,null,targeting)};
   });
   // Ground-only acquisitions need an eligible target before the effect can
   // start. Ground-impact searches can begin at an airborne target and still
   // reach nearby ground enemies through the spread estimate.
   const splash=area ? {...area,mode:choice?.mode==='manual' ? 'manual' : 'auto',rings:area.rings.map(ring=>({...ring,...component(ring.hitDamage,areaCritical,ring.pulses ?? pulseLimit,model.armorReduction,model.guaranteedDebuff==='all' ? ownDebuff : null,
    null,areaTargeting)}))} : null;
   // SC2_FIXED_4096: child fixed hits take incoming responses and armor one
   // attack at a time before expected hit counts and independent uptime weights.
   // Use the child weapon damage kind for player critical rolls and the
   // child's own armor coefficient. The existing Melee summon cannot crit.
   const childCritical=childHits ? calculateNativeCriticalExpectation(
    phase.profile?.combatStats?.stats ?? {},context.scenario.torment?.critDamageReduction ?? 0,childHits.damageKind, applied.damage.NoProc.additive) : null;
   const summon=childHits ? {...childHits,phases:childHits.phases.map(child=>({
    ...child,...component(child.hitDamage,childCritical,child.attacksPerCast,model.child.armorReduction,null,null,childHits.prisonTargeting),
   }))} : null;
   const childDps=summon?.phases.reduce((sum,child)=>sum+child.weight*child.equivalentDps,0) ?? 0;
   const initial=model.initialAreaHit;
   const initialTargeting=liftedSpellTargeting(initial?.targetPlane,context.liftTargeting);
   const initialHit=initial ? fixedHitDamage(initial.baseDamage,applied.damage[initial.damageKind]) : 0;
   const initialCritical=initial
     ? calculateNativeCriticalExpectation(phase.profile?.combatStats?.stats ?? {},context.scenario.torment?.critDamageReduction ?? 0,initial.damageKind, applied.damage.NoProc.additive)
     : null;
   // SC2_FIXED_4096: the initial and repeated searches use their own native
   // geometry and radius. Expected target counts stay wide after fixed hits.
   const initialArea=initial?.splashRings ? calculateAreaDamage(initial,initial.baseDamage,applied.damage[initial.damageKind],
    choice?.mode==='manual' ? targets : automaticSplashTargets(initial,context.areaEstimate,time) ?? [],context.scenario.enemy?.count) : null;
   if(initialArea && !initialArea.valid)return {weight:phase.weight,perUnitDps:NaN};
   const initialTargetCount=1+(initialArea?.extraTargets ?? splash?.extraTargets ?? 0);
   // SC2_FIXED_4096: resolve the ground acquisition hit and the all-plane
   // splash separately. An explicitly dual-plane initial hit uses Prison's
   // response on the center, too. Ground-acquired Irradiate retains its
   // separate cast budget and only the nearby targets use this lift share.
   const initialDps=initial ? (
    areaTargeting?.prisonFraction && initialTargetCount>1
     ? component(initialHit,initialCritical,1,initial.armorReduction,null,null,initialTargeting).equivalentDps
       +component(initialHit,initialCritical,initialTargetCount-1,initial.armorReduction,null,null,areaTargeting).equivalentDps
     : component(initialHit,initialCritical,initialTargetCount,initial.armorReduction,null,null,initialTargeting).equivalentDps
   ) : 0;
   const mt=(kind,damage,armor,pulses,targeting,activeDebuff)=>multiTargetHits(context.multiTarget,kind,damage,toNumber(catalogFixed(armor)),
    pulses/interval*(targeting?.availability ?? 1),targeting?.prisonFraction,activeDebuff);
   const multiTargetRaw=(model.childOnly ? 0 : mt(damageKind,hitDamage,model.armorReduction,
    primary.multiTargetPulses ?? effectivePrimaryPulses,mainTargeting,ownDebuff))
    +(initial ? mt(initial.damageKind,initialHit,initial.armorReduction,initialTargetCount,initialTargeting) : 0)
    +additionalHits.reduce((sum,row)=>sum+mt(row.damageKind,row.hitDamage,model.armorReduction,row.count,
      additionalHitTargeting(row,castTargeting,context)),0)
    +(splash?.rings.reduce((sum,ring)=>sum+mt(areaKind,ring.hitDamage,model.armorReduction,
      (ring.pulses ?? pulseLimit)*ring.targets,areaTargeting,model.guaranteedDebuff==='all' ? ownDebuff : null),0) ?? 0)
    +(childHits?.phases.reduce((sum,child)=>sum+child.weight*mt(childHits.damageKind,child.hitDamage,model.child.armorReduction,
      child.attacksPerCast,childHits.prisonTargeting),0) ?? 0);
   const perUnitDps=spellDps(primary.equivalentDps,initialDps,childDps,additionalHits,splash?.rings);
   const targetPulseRate=pulsePeriod || sharesStorm || targetRefreshPeriod || groundTargetLock ? (effectivePrimaryPulses*(mainTargeting?.availability ?? 1)
    +(splash?.rings.reduce((sum,ring)=>sum+(ring.pulses ?? pulseLimit)*ring.targets,0) ?? 0)
      *(areaTargeting?.availability ?? 1))/interval : 0;
   return {weight:phase.weight,castTiming,channelTiming,mainTargeting,firePulsesPerSecond:pulsePeriod ? targetPulseRate : 0,
    ...(sharesStorm ? {stormPulsesPerSecond:targetPulseRate} : {}),
    ...(groundTargetLock ? {shockwaveHitsPerSecond:targetPulseRate} : {}),
    ...(targetRefreshPeriod ? {liftPulsesPerSecond:targetPulseRate} : {}),spellDamageFraction:applied.damage.Spell.additive,spellTotalMultiplier:applied.damage.Spell.total,hitDamage,
    ...(model.singleTargetSalvo ? {usefulDamagePerCast:primary.usefulDamagePerCast ?? 0} : {}),
    healthHit:primary.healthHit,shieldHit:primary.shieldHit,interval,localCooldown,timeScale:time,worldEnergyRegen:regen,energyRate,cooldownRate,pulses,primaryPulses:effectivePrimaryPulses,grade,splash,damageKind,critical,castsPerFreshTarget,initialHit,initialDps,initialAreaTargets:initialArea ? initialTargetCount : undefined,additionalHits,summon,childDps,perUnitDps,multiTargetRaw};
  });
  const mean=key=>samples.reduce((sum,p)=>sum+p.weight*p[key],0);
  const row={entryId:unit.entryId,unitId:unit.unitId,id:model.id,name:model.name,count,enabled,childOnly:model.childOnly,pulses:model.pulses ?? 1,primaryPulses:mean('primaryPulses'),splash:samples[0]?.splash,armorReduction:model.armorReduction,damageKind:model.damageKind ?? 'Spell',critical:samples[0]?.critical,additionalHits:samples[0]?.additionalHits,
   summon:childHits ? {...childHits,meanHitDamage:childHits.phases.reduce((n,p)=>n+p.weight*p.hitDamage,0),meanAttacksPerCast:childHits.phases.reduce((n,p)=>n+p.weight*p.attacksPerCast,0)} : null,childDps:mean('childDps'),
   initialAreaTargets:model.initialAreaHit?.splashRings ? mean('initialAreaTargets') : undefined,
   perUnitDps:mean('perUnitDps'),fullDps:mean('perUnitDps')*count,multiTargetRaw:mean('multiTargetRaw'),hitDamage:mean('hitDamage'),phases:samples,
   ...(model.singleTargetSalvo ? {usefulDamagePerCast:mean('usefulDamagePerCast')} : {}),
   assumption:(model.assumption ? model.assumption+' ' : '')+(model.directTargetPlane==='ground-only' ? 'Requires a ground target to start casting. Lifts can reduce the number of successful casts. ' : '')+(model.castBudget==='graviton-prison' ? 'Up to eleven hits on one eligible ground target, using its estimated remaining life. Prison applies its own 30% incoming amplification to those hits. Cast rate uses energy, an observed retarget delay, and shared availability across all Prison casters. The target clock governs pulse spacing and lift duration. The same lifetime and lift duration set airborne exposure. Exact retargeting remains approximate. ' : '')+(model.refreshingDebuff ? 'The main target receives its own amplification once. Periodic damage uses Terran Mech research, physical critical averages and per-hit armor. New casts require a ground target. The initial Spell hit and periodic search can still hit nearby airborne enemies. Repeated casts share one pulse train per irradiated enemy. The target clock controls pulse spacing. Average target lifetime and overlap determine how many scheduled periodic hits land. Ordinary attack loss uses the shared cast budget and paired native tests. Exact target choice remains approximate. ' : '')+(model.channelBudget==='shadow-fury' ? SHADOW_FURY_ASSUMPTION+' ' : '')+(model.castBudget==='round-charge' ? 'A successful opening charge deals one independently graded 120-base Ranged hit using Protoss Bio research, physical AD, final damage and critical averages, without armor subtraction or splash. Enter expected successful automatic charges per round in Build Units. Default zero assumes stationary Hold Position, which blocks this autocast. A fully airborne lane prevents automatic charges. The two-second cooldown only caps the selected rate; it does not imply repeated charges against the same nearby target. Ordinary attack loss is separately editable, default zero. Movement, exact reacquisition, cast timing and overkill are not simulated. ' : '')+(model.castBudget==='lightning-dash' ? 'One independently graded 140-base physical Splash hit uses Protoss Bio research, AD, total damage, physical critical averages and 85% armor. Hits the main ground target plus up to four extras using editable average spread. Assumes Hold Position autocast; explicit attack orders suppressed casting in native controls. Energy-bound interval has an editable global floor, default 0.5 game seconds from steady saturated idle observations. While attacking under HoF, saturated casting was slower. Ordinary attack loss is editable, default zero: normal paired windows lost two of 62 hits, while saturated controls lost none. This average excludes exact acquisition, movement, interruptions and initial energy. ' : '')+(model.channelBudget==='whirlwind' ? 'Six physical Splash pulses over three local seconds replace normal attacks. Uses Protoss Bio research, AD and critical averages, full armor per pulse, and a five-target search cap. Autocast needs two nearby ground enemies. Damage and ordinary attack loss use the estimated chance that two eligible ground enemies are in the lane. This bounds nearby availability without modeling movement or placement. At high regeneration, refreshed Whirlwind remains one continuous pulse train. The displayed interval is an effective six-pulse cycle, not the actual energy-spend cadence. Extra targets use the editable spread average. ' : '')+(model.castBudget==='void-missile' ? 'Up to four Spell hits stay on the selected ground or airborne target. Graviton Prison and other incoming responses apply per hit. The equivalent damage per cast is capped at one full enemy\'s life-and-shield workload. The global persistent can overlap other casts. Casts use the existing energy budget and editable acquisition floor; ordinary attack loss is also editable. ' : '')+(model.channelBudget==='quantum-ray' ? 'Two scheduled 10000 NoProc hits stay on the selected ground or airborne target. Useful damage is capped at one full enemy workload per cast. Uses its own outgoing damage family, with no physical AD, Spell skill damage or physical criticals. Graviton Prison and other incoming responses apply to each hit without armor subtraction. Parent clock scales energy and cooldown; it does not stretch the channel. Cast rate also respects an editable world-time floor, default .4375 seconds from saturated native observations, not a universal timer law. Ordinary attack loss uses global channel time per cast interval and has a manual override in Build Units. The cast rate and ordinary attack loss use the full-channel average. Exact acquisition, interruptions and finite-wave tails are excluded. ' : '')+(model.channelBudget==='terra-tentacle' ? 'A completed Tentacle channel can land one initial and ten periodic NoProc hits on one ground or airborne target. Graviton Prison and other incoming responses apply per hit without armor subtraction. Useful damage cannot exceed one full enemy workload per cast. Early kills can end the order sooner. The cast rate and editable ordinary attack loss retain a full-channel average. ' : '')+(model.areaShape==='staged-pulses' && model.damageSource==='initial-child-periodic-context' ? 'One independently created puddle; its original scheduled hits stay at one Spell damage, without Queen or later child damage bonuses. Automatic main-target hits use average remaining enemy life and the observed puddle pulse times. Manual mode can override the main-target estimate. Widening annuli receive 20/15/10 full hits, with enemy responses applied per hit and no armor subtraction. Ordinary Queen attack loss uses the editable Puke channel share in Build Units. Child clocks change pulse timing and lifetime; exact survivors, movement and round boundaries are not simulated. ' : '')+(model.child && !model.childOnly ? 'Direct Melee hit plus one independently sourced Broodling. Child attacks use Zerg research, full armor, separate eligible buffs and no physical criticals. Mean lifetime and weapon delay assume uniform randomness and continuous target access; edit Broodling attack uptime in Build Units. Buff assignments to Queen also select its Broodlings, but only Photon Accelerator qualifies among modeled friendly buffs; the child uses the parent’s share of the eight available slots. Parent stats do not transfer to the child. ' : '')+(model.castBudget==='bombardment' ? 'Hold Position autocast averages seven delayed blasts across nearby enemies, including their body size. Edit main-target hits and extra targets per pulse in Build Units. Casts reduce ordinary attacks in proportion to estimated time spent casting. Automatic main-target hits account for the caster-clock delay and estimated target lifetime. Nearby enemies can still be hit after the originally selected target dies. Exact movement and wave boundaries remain approximate. ' : model.areaShape==='moving-pulses' ? 'Main-target hits average uniform target centers within the base autocast range. Each moving pulse uses independent arena coverage; repeated hits count again. Edit main-target hits and extra targets per pulse in Build Units. Approximate pulse centers omit exact scheduling and movement. Native Hold Position controls support autocasting alongside ordinary attacks at base regeneration. ' : '')+(model.additionalHits ? 'The direct Splash hit uses the map critical average. One Spell area hit can move from the ground target to a nearby ground or airborne enemy. The estimate uses average neighbor coverage and Prison exposure. The Spell hit assumes a surviving eligible target and does not crit. ' : '')+'Secondary spell DPS is included in Spell-inclusive DPS. '+(model.weaponProcChance!==undefined ? 'Expected activations per ordinary weapon launch. ' : model.castBudget==='round-charge' ? 'Selected successful-cast average, bounded by native cooldown. ' : model.castBudget ? 'Energy/acquisition-bound sustained average. ' : model.channelBudget ? 'Energy/cooldown/channel-bound sustained average. ' : model.energyCost===0 ? 'Cooldown-bound, energy-free sustained average. ' : 'Energy-bound sustained average. ')+(model.singleTargetSalvo ? 'The cap assumes full target health and shields at acquisition. Exact survivors, travel, shield spill and acquisition timing remain approximate. ' : 'Initial energy, travel, exact shield spill and cast acquisition are outside the estimate. ')+(model.damageKind==='Splash' && !model.areaShape ? 'Physical Splash pulses use AD and native critical averages; skill damage does not increase them. A Splash damage kind does not imply area damage. Ordinary attack displacement is editable in Build Units. ' : ['Ranged','Splash'].includes(model.areaDamageKind) ? (['whirlwind'].includes(model.channelBudget) || model.castBudget==='lightning-dash' ? (model.castBudget==='lightning-dash' ? 'Physical area hits use critical averages on every target; selected ordinary attack loss is included.' : 'Physical area hits use critical averages on every target; primary attack replacement is included.') : 'Physical wave hits use critical averages on every target. Enemy movement, body-edge interception and primary attack displacement are not simulated.') : (model.damageKind==='Ranged' ? 'Ranged hits use the native physical critical expectation.' : 'Spell, Melee and NoProc damage do not trigger the native physical critical handlers.'))};
  if (model.freshTargetField) purifierBeams.push(row);
  if (pulsePeriod) lingeringFires.push({row,pulsePeriod});
  if (sharesStorm) psiStorms.push(row);
  if (groundTargetLock) shockwaveProcs.push({row,groundTargetLock});
  if (targetRefreshPeriod) refreshingLifts.push({row,targetRefreshPeriod});
  result.push(row);
 }
 // Share fresh-target openings across the build. Weight casts per opening
 // by each phase's demand so splitting an identical group preserves the budget.
 // Simultaneous acquisitions by different carriers remain an average.
 if (purifierBeams.length && context.waveExposure) {
  const seconds=context.scenario.enemy.seconds;
  let demand=0,weightedCastsPerOpening=0;
  for(const row of purifierBeams) {
   for(const phase of row.phases) {
    const attempted=row.count*phase.weight*seconds/phase.interval;
    demand+=attempted;
    weightedCastsPerOpening+=attempted*phase.castsPerFreshTarget;
   }
  }
  const openings=Math.max(0,context.waveExposure.spawned);
  const capacity=demand>0 ? openings*weightedCastsPerOpening/demand : 0;
  const share=demand>0 ? Math.min(1,capacity/demand) : 1;
  for(const row of purifierBeams) {
   row.perUnitDps*=share;
   row.fullDps*=share;
   row.multiTargetRaw*=share;
   row.castsPerWave=0;
   for(const phase of row.phases) {
    phase.interval=share>0 ? phase.interval/share : Infinity;
    phase.perUnitDps*=share;
    for(const ring of phase.splash?.rings ?? []) ring.equivalentDps*=share;
    row.castsPerWave+=phase.weight*seconds*row.count/phase.interval;
   }
  }
 }
 const liveTargets=lingeringFires.length || psiStorms.length || refreshingLifts.length || shockwaveProcs.length ? meanLiveTargets(context) : null;
 const airborneFraction=context.liftTargeting?.airborneFraction ?? 0;
 const groundTargets=liveTargets===null ? null : liveTargets*(1-airborneFraction);
 if (lingeringFires.length && groundTargets!==null) {
  // SC2_FIXED_4096: the catalog period above caps each exposed target on the
  // fixed world clock. Expected live targets, pulse demand and the proportional
  // share are analytical. Resolve damage per hit before applying that share.
  const capacity=groundTargets/lingeringFires[0].pulsePeriod;
  shareTargetCapacity(lingeringFires,'firePulsesPerSecond','fireSharing',{groundTargets,capacity});
 }
 applyPsiStormSharing(psiStorms,groundTargets);
 if (shockwaveProcs.length && groundTargets!==null) {
  // SC2_FIXED_4096: the target-local controller duration uses fixed division.
  // Average Ground occupancy and post-damage shares use wide arithmetic.
  const targetLock=div(shockwaveProcs[0].groundTargetLock,scenario.enemyTimeScale ?? 1);
  const capacity=groundTargets/targetLock;
  shareTargetCapacity(shockwaveProcs,'shockwaveHitsPerSecond','shockwaveSharing',{groundTargets,capacity});
 }
 if (refreshingLifts.length && liveTargets!==null) {
  // SC2_FIXED_4096: Ground Psionic Lift uses its catalog world period.
  // The Air branch uses the same period on the target's resolved clock.
  // Target occupancy, unduplicated capacity and ownership are wide averages.
  const groundPeriod=refreshingLifts[0].targetRefreshPeriod;
  const airPeriod=div(groundPeriod,scenario.enemyTimeScale ?? 1);
  const airTargets=liveTargets*airborneFraction;
  const capacity=groundTargets/groundPeriod+airTargets/airPeriod;
  const share=shareTargetCapacity(refreshingLifts,'liftPulsesPerSecond','liftSharing',{groundTargets,airTargets,capacity});
  for(const {row} of refreshingLifts) {
   row.usefulDamagePerCast*=share;
   for(const phase of row.phases) phase.usefulDamagePerCast*=share;
  }
 }
 const prisonEntries=precomputedPrison ? [] : result.filter(row=>row.id===GRAVITON_PRISON_ID && row.enabled);
 if(prisonEntries.length){
  limitGravitonPrisonCasts(prisonEntries,context.scenario,context.waveExposure ?? calculateExposure(context.scenario));
 }
 const fullDps=result.reduce((sum,row)=>sum+row.fullDps,0);
 return Number.isFinite(fullDps) && fullDps>=0 ? {status:'supported',entries:result,fullDps} : {status:'unavailable',reason:'Secondary spell inputs do not produce finite damage.'};
}
