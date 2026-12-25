import {weaponRetention} from './weaponRetention';
import {unitDps} from './damageKernel.js';
import {createMultiTargetModel,multiTargetHits} from './multiTargetCalculation';
import {calculateCorrosiveAcidExposure,hasCorrosiveAcidProviders} from './corrosiveAcidCalculation';
import {corrosiveArmorStages,effectArmorMultiplier,equivalentWeaponHit,weaponHitResponses} from './enemyArmor';
import {bombardmentPrimaryActivity} from './bombardmentCalculation';
import {entryEnergyRefill} from './energyRefill';
import {primaryUptimeFraction} from './calculatorHelpers';
import {mohandarOpeningPackets} from './mohandarChannelCalculation';
import {shadowFuryPrimaryActivity} from './shadowFuryCalculation';
import {roundChargePrimaryActivity} from './roundChargeCalculation';
import {whirlwindPrimaryActivity} from './whirlwindCalculation';
import {consumeDnaPrimaryActivity} from './consumeDnaCalculation';
import {lightningDashPrimaryActivity} from './lightningDashCalculation';
import {voidMissilePrimaryActivity} from './voidThrasherCalculation';
import {quantumPrimaryActivity} from './quantumRayCalculation';
import {terraPrimaryActivity} from './terraTentacleCalculation';
import {gravitonPrisonWeaponRates,prisonHitDamageFactor} from './gravitonPrisonCalculation';
import {autocastAttackLossActivity,supportAttackLossActivity,energizeAttackLossActivity} from './autocastAttackLoss';
import {pukePrimaryActivity} from './pukeCalculation';
import {pulseGrenadePrimaryLoss} from './pulseGrenadeCalculation';
import {nativePersonalApplications} from './nativePersonalUpgrades';
import {applyUnitUpgradeAccess, canReceiveTanzanite, hasTanzaniteTransfer} from './unitUpgradeAccess';
import {calculateHelperUnitDamage} from './helperUnitCalculation';
import { upgradeMasterBonus } from './titlePerkCombat';
import { selfBuffPlan } from './selfBuffCalculation';
import { calculateSwarmHostAverage } from './swarmHostCalculation';
import { unitCountEffects } from './unitCountCalculation';
import {promotionStatApplications} from './promotionCalculation';
import { isAbilityEnabled } from './abilitySettings';
import { recipientBuffPhases } from './recipientBuffCalculation';
import { entryRankDistribution } from './entryRankCalculation';
import { calculateSplashSpread, automaticSplashTargets, areaTargetMode, calculateAreaDamage, supportsAutomaticSplash } from './areaDamageCalculation';
import { nativeWeaponGrade, averageWeaponInterval, nativeAbilityInterval, nativeAreaModel, nativeVeterancy } from './nativeWeaponCalculation';
import { NATIVE_RANK_BONUSES, nativeRankApplications } from './rankStatSources';
import { RANK_BONUSES } from '../../data/euna/calculator/unitConstants';
import { calculateCriticalExpectation, calculateNativeCriticalExpectation } from './criticalCalculation';
import { calculateRelativePenetration } from './scenarioCalculator';
import { behavior, percentModifier, resolveUnitModifiers, fixedHitDamage } from './statStacking';
import { hasPadparadschaAttackLock, jewelEnhancementApplies, jewelInnateApplies, jewelStatApplications, resolveJewelVariant } from './jewelStatSources';

const raceStats = { tBio: 'raceUpgradeTBio', tMech: 'raceUpgradeTMech', pBio: 'raceUpgradePBio', pMech: 'raceUpgradePMech', zerg: 'raceUpgradeZerg' };
const singleGrades = [6.739428272, 7.414050869];
const hybridGrades = [7.052873316, 7.406086858, 7.776752618];
const lbAD = [0, 50, 100, 175, 300, 500, 500];
const lbAccel = [0, 0, 0, 10, 20, 30, 30];
const unavailable = (unit, reason) => ({ entryId: unit.entryId, unitId: unit.unitId, name: unit.name, count: Number(unit.count), status: 'unavailable', reason, perUnitDps: null, fullDps: null });

export function calculateJewelStats(jewel, unit, config) {
  unit=applyUnitUpgradeAccess(unit,[jewel]);
  if (jewel?.typeId==='tanzanite' && !canReceiveTanzanite(unit)) return {status:'unavailable',reason:'This unit cannot equip Tanzanite of Judge.'};
  const stats = { finalDamage: 0, acceleration: 0, attackSpeed: 0, attackDamage: 0, cooldown: 0, skillDamage: 0 };
  if (!jewel || unit.unitId === 'artifact' || jewel.typeId === 'heliodor' && jewel.heliodorInactive === true
    || jewel.typeId === 'lapis' && jewel.lapisInactive === true) {
    return { status: 'supported', stats, statApplications: [] };
  }
  const baseType = config.JEWEL_TYPES.find(t => t.id === jewel.typeId);
  const type = baseType && resolveJewelVariant(jewel, baseType);
  if (!type) return { status: 'unavailable', reason: 'Unknown jewel type. Reassign the jewel.' };
  for (const key of Object.keys(stats)) {
    const value = type.fixedRolls?.[key] ?? jewel[key];
    if (!config.JEWEL_STAT_OPTIONS[key].some(o => o.value === String(value))) return { status: 'unavailable', reason: 'Saved jewel rolls need reselection.' };
    stats[key] = Number(value);
  }
  if (jewelEnhancementApplies(type, unit)) {
    if (!config.JEWEL_UPGRADE_OPTIONS.some(o => o.value === String(jewel.jewelUpgrade))) return { status: 'unavailable', reason: 'Saved jewel upgrade needs reselection.' };
    stats.finalDamage += Number(jewel.jewelUpgrade) * type.upgradeFd;
  }
  if (type.id === 'lapis' && !config.LAPIS_AD_OPTIONS.some(option => option.value === String(jewel.innateAd ?? 'auto'))) {
    return { status: 'unavailable', reason: 'Saved innate AD needs reselection.' };
  }
  if (jewelInnateApplies(jewel, type, unit)) {
    for (const [key, value] of Object.entries(type.innateStats)) stats[key] += value;
  }
  return { status: 'supported', stats, statApplications: jewelStatApplications(jewel, type, unit), effectiveRank: type.condition.effectiveRank };
}

export function calculateUnitDamage(unit, context) {
  unit=applyUnitUpgradeAccess(unit,context.jewels);
  const template=context.config.unitLibrary.find(t=>t.id===unit.unitId);
  if (!template) return unavailable(unit,'Unknown unit.');
  if (hasPadparadschaAttackLock(unit,context.jewels)) {
    if (context.scenario.status !== 'supported') return unavailable(unit,context.scenario.reason);
    const count=Number(unit.count);
    if (!Number.isInteger(count) || count<0) return unavailable(unit,'Invalid unit count.');
    const reason='Padparadscha attack lock is active.';
    return {entryId:unit.entryId,unitId:unit.unitId,name:template.name,count,status:'supported',reason,
      perUnitDps:0,fullDps:0,details:{nonAttacking:true,description:reason}};
  }
  // SC2_FIXED_4096: resolve engine modifiers separately in each buff phase;
  // phase probabilities and mean DPS are analytical.
  if (!context.recipientBuffPass && !template.summonModel) {
    const phases=recipientBuffPhases(unit,context);
    if (phases) {
      const results=phases.map(phase=>({...phase,result:calculateUnitDamage(unit,{...context,profile:phase.profile,recipientBuffPass:true})}));
      const bad=results.find(row=>row.result.fullDps===null);
      if (bad) return bad.result;
      const mean=fn=>results.reduce((n,row)=>n+row.weight*fn(row.result),0);
      const first=results[0].result,perUnitDps=mean(r=>r.perUnitDps);
      const area=first.details?.areaDamage;
      return {...first,perUnitDps,fullDps:perUnitDps*Number(unit.count),multiTargetRaw:mean(r=>r.multiTargetRaw ?? 0),details:{...first.details,
        hitDamage:mean(r=>r.details?.hitDamage ?? 0),expectedHitDamage:mean(r=>r.details?.expectedHitDamage ?? 0),
        ...(area ? {areaDamage:{...area,extraDamage:mean(r=>r.details.areaDamage.extraDamage),rings:area.rings.map((ring,i)=>({...ring,hitDamage:mean(r=>r.details.areaDamage.rings[i].hitDamage)}))}} : {}),
        ...(first.details?.attackMix ? {attackMix:{...first.details.attackMix,modes:first.details.attackMix.modes.map((mode,i)=>({...mode,
          perUnitDps:mean(r=>r.details.attackMix.modes[i].perUnitDps),details:{...mode.details,
            hitDamage:mean(r=>r.details.attackMix.modes[i].details.hitDamage),interval:mean(r=>r.details.attackMix.modes[i].details.interval)}}))}} : {}),
        recipientBuffs:{uptimes:results[0].uptimes ?? context.recipientBuffContext.uptimes,singleAttackDps:mean(r=>(r.details?.hitDamage ?? 0)/(r.details?.interval ?? 1)*(r.details?.critical?.multiplier ?? 1)*(r.details?.penetrationFactor ?? 1)*(r.details?.channelActivity?.activeFraction ?? 1)),phases:results.map(row=>({weight:row.weight,active:row.active,skillDamage:row.stats.skillDamage,attackInterval:row.result.details?.interval,spellModifiers:row.result.details?.appliedStats ? {additive:row.result.details.appliedStats.damage.Spell.additive,energyRegenBonus:row.result.details.appliedStats.energyRegenBonus,timeScale:row.result.details.appliedStats.timeScale} : null,perUnitDps:row.result.perUnitDps}))}}};
    }
  }
  if (template.helperModel) {
    const jewel=context.jewels.find(row=>row.entryId===unit.jewel);
    return calculateHelperUnitDamage(unit,context,template,calculateJewelStats(jewel,unit,context.config));
  }
  // SC2_FIXED_4096: only explicitly audited non-attacking forms return exact
  // zero. Weaponless summons and combat morphs retain their pending status.
  if (template.calculationStatus === 'non-attacking') {
    if (context.scenario.status !== 'supported') return unavailable(unit, context.scenario.reason);
    const count = Number(unit.count);
    if (!Number.isInteger(count) || count < 0) return unavailable(unit, 'Invalid unit count.');
    return {entryId: unit.entryId, unitId: unit.unitId, name: template.name, count,
      status: 'supported', reason: template.calculationReason, perUnitDps: 0, fullDps: 0,
      details: {nonAttacking: true, description: template.calculationReason}};
  }
  if (template.summonModel) {
    if (!Object.hasOwn(NATIVE_RANK_BONUSES,unit.rank)) return unavailable(unit,'Unknown rank. Reselect a supported rank.');
    const assigned=context.jewels.find(j=>j.entryId===unit.jewel);
    if (unit.jewel && unit.jewel!=='none' && !assigned) return unavailable(unit,'Assigned jewel is missing. Reassign it.');
    const jewel=calculateJewelStats(assigned,unit,context.config);
    if(jewel.status!=='supported') return unavailable(unit,jewel.reason);
    const result=calculateSwarmHostAverage(unit,context,jewel,template.summonModel);
    if(result.error) return unavailable(unit,result.error);
    return {entryId:unit.entryId,unitId:unit.unitId,name:template.name,count:Number(unit.count),status:'supported',reason:template.calculationReason,...result};
  }
  if (template.nativeWeapon?.magazine) return calculateMagazineDamage(unit,context,template);
  if (!template.nativeWeapon?.meleeWeapon) return calculateWeaponDamage(unit,context,template);
  const rangedTimePercent=unit.rangedTimePercent ?? 100;
  if (typeof rangedTimePercent !== 'number' || !Number.isFinite(rangedTimePercent) || rangedTimePercent<0 || rangedTimePercent>100) return unavailable(unit,'Ranged attack time must be between 0 and 100%.');
  const melee=template.nativeWeapon.meleeWeapon;
  const rangedResult=calculateWeaponDamage(unit,context,template);
  const meleeResult=calculateWeaponDamage(unit,context,{...template,nativeWeapon:melee,baseDamage:melee.baseDamage,baseInterval:melee.baseInterval,attacks:melee.attacks,defensePen:melee.defensePen});
  if (rangedResult.status !== 'supported') return rangedResult;
  if (meleeResult.status !== 'supported') return meleeResult;
  // SC2_FIXED_4096: each weapon resolves its own fixed damage/period first.
  // Time shares and expected DPS are analytical averages, not fixed operands
  // or simultaneous attacks. Linked weapons must never be summed at full rate.
  const rangedShare=rangedTimePercent/100;
  const perUnitDps=rangedResult.perUnitDps*rangedShare+meleeResult.perUnitDps*(1-rangedShare);
  return {...rangedResult,perUnitDps,fullDps:perUnitDps*Number(unit.count),
    multiTargetRaw:rangedShare*(rangedResult.multiTargetRaw ?? 0)+(1-rangedShare)*(meleeResult.multiTargetRaw ?? 0),
    details:{...rangedResult.details,attackMix:{rangedTimePercent,modes:[
      {label:'Ranged',timePercent:rangedTimePercent,perUnitDps:rangedResult.perUnitDps,details:rangedResult.details},
      {label:'Melee',timePercent:100-rangedTimePercent,perUnitDps:meleeResult.perUnitDps,details:meleeResult.details},
    ]}}};
}


function calculateMagazineDamage(unit, context, template) {
  const basicRankLevel=unit.servitorBasicRank ?? context.profile.combatStats.basicRankLevel ?? 0;
  const distribution=entryRankDistribution(basicRankLevel,context.profile.combatStats.gp ?? 0);
  if (!distribution) return unavailable(unit,'Invalid Basic Rank upgrade level.');
  if (!Object.hasOwn(NATIVE_RANK_BONUSES,unit.rank)) return unavailable(unit,'Unknown rank. Reselect a supported rank.');
  const results=distribution.map(row=>({...row,result:calculateWeaponDamage(unit,context,{...template,recipientRank:row.rank})}));
  const failed=results.find(row=>row.result.status!=='supported');
  if (failed) return failed.result;
  // SC2_FIXED_4096: rank variants resolve native fixed hits independently.
  // Their probabilities, averaged AD/hits and final DPS are wide expectations.
  const mean=fn=>results.reduce((sum,row)=>sum+row.probability*fn(row.result),0);
  const first=results[0].result;
  const hitDamage=mean(r=>r.details.hitDamage),adFactor=mean(r=>r.details.adFactor);
  const perUnitDps=mean(r=>r.perUnitDps);
  return {...first,perUnitDps,fullDps:perUnitDps*Number(unit.count),multiTargetRaw:mean(r=>r.multiTargetRaw ?? 0),details:{...first.details,
    effectiveRank:'Independent entry ranks',provisionalRank:false,hitDamage,expectedHitDamage:hitDamage,
    adFactor,effectiveAD:(adFactor-1)*100,unitAD:mean(r=>r.details.unitAD),
    magazine:{childCount:template.nativeWeapon.magazine.childCount,basicRankLevel,
      ranks:results.map(({rank,probability,result})=>({rank,probability,hitDamage:result.details.hitDamage,perUnitDps:result.perUnitDps})),
      description:template.assumption ?? 'Two servitors use independent entry-rank averages. Parent rank, veterancy, armor, limit breaks, jewel and count bonuses do not transfer. Shared profile buffs apply directly. The XD entry chance comes from your GP in Main.'},
  }};
}

export function calculateSecondaryMagazineDamage(unit, context, model) {
  const childEntry={entryId:unit.entryId,unitId:model.catalogId,count:unit.count,rank:'B',level:0,armor:0,lb:0,jewel:'none'};
  return calculateMagazineDamage(childEntry,context,{...model,damageAdjustment:1,raceFlags:[],nativeWeapon:model});
}

function calculateWeaponDamage(unit, context, template) {
  const { profile, scenario, jewels, config, totalCount = Number(unit.count), penetrationEnabled = true, godOfTimeFactor = 1, abilitiesEnabled = profile.combatStats.abilitiesEnabled !== false, overmindEnabled = abilitiesEnabled && profile.combatStats.abilityToggles?.overmind !== false, areaEstimate = null, primaryOnly = false, recipientBuffPass = false } = context;
  if (scenario.status !== 'supported') return unavailable(unit, scenario.reason);
  const stats = profile.combatStats.stats;
  const count = Number(unit.count), lb = Number(unit.lb), level = Number(unit.level), armor = Number(unit.armor);
  if (![count, lb, level, armor, godOfTimeFactor].every(Number.isFinite) || count < 0 || !Number.isInteger(count) || !Number.isInteger(lb) || lb < 0 || lb > 6 || level < 0 || armor < 0 || godOfTimeFactor <= 0) return unavailable(unit, 'Invalid unit inputs.');
  if (template.calculationStatus === 'pending-source') return unavailable(unit, template.calculationReason);
  const jewel = jewels.find(j => j.entryId === unit.jewel);
  if (unit.jewel && unit.jewel !== 'none' && !jewel && unit.unitId !== 'artifact') return unavailable(unit, 'Assigned jewel is missing. Reassign it.');
  const jewelResult = calculateJewelStats(jewel, unit, config);
  if (jewelResult.status !== 'supported') return unavailable(unit, jewelResult.reason);
  const j = jewelResult.stats;
  const magazine = Boolean(template.nativeWeapon?.magazine);
  const upgradeMaster=upgradeMasterBonus(unit,profile,magazine ? [] : jewelResult.statApplications,magazine);
  if (!upgradeMaster.valid) return unavailable(unit,'Earned Upgrade Master bonus must be an integer from 0 to 1000.');
  const rankName = template.recipientRank ?? jewelResult.effectiveRank ?? unit.rank;
  // SC2_FIXED_4096: audited ranks are independent behavior sources even when
  // the weapon grade/critical model remains empirical. Keep B baseline intact.
  const usesNativeRank=Boolean(template.nativeWeapon || template.personalStatModel?.nativeRank);
  const rankTable = usesNativeRank ? NATIVE_RANK_BONUSES : RANK_BONUSES;
  const rank = Object.hasOwn(rankTable, rankName) ? rankTable[rankName] : null;
  if (!rank) return unavailable(unit, 'Unknown rank. Reselect a supported rank.');
  const nativeGrade = template.nativeWeapon ? nativeWeaponGrade(template.nativeWeapon, stats) : null;
  if (template.nativeWeapon && !nativeGrade) return unavailable(unit, 'Invalid native race upgrade count.');
  const raceBonus = template.raceFlags.reduce((sum, flag) => sum + Number(stats[raceStats[flag]] ?? 0), 0);
  if (!Number.isFinite(raceBonus) || raceBonus < 0) return unavailable(unit, 'Invalid race upgrade.');
  const grade = nativeGrade?.grade ?? (20 + raceBonus);
  const table = template.gradeModel === 'hybrid' ? hybridGrades : singleGrades;
  // Approximate grade lookup uses the final supplied row above its upper bound.
  const gradeMultiplier = nativeGrade?.gradeMultiplier ?? table[Math.min(table.length - 1, Math.floor(raceBonus))];
  const gradedBase = nativeGrade?.gradedBase ?? template.baseDamage * gradeMultiplier;
  const countEffects=unitCountEffects(unit.unitId,totalCount,{
    summoned:magazine,gpCountThreshold:profile.combatStats.gpCountThreshold ?? 1,
    gpCountBonusStacks:profile.combatStats.gpCountBonusStacks,
  });
  const countBonus=countEffects.attackDamage;
  const overmindAD = overmindEnabled && !magazine ? Math.max(0, Math.min(5, Math.floor(Number(unit.overmindStacks ?? 0)))) * 10 : 0;
  // SC2_FIXED_4096: reviewed fitted primaries opt into personal sources only.
  // Their empirical grade, baseline, attack timing and critical mean remain
  // separate; this does not promote the legacy weapon to native verification.
  const personalModel=template.nativeWeapon ?? template.personalStatModel;
  const veterancy = nativeVeterancy(personalModel,level);
  if (veterancy?.valid === false) return unavailable(unit, 'Native veterancy requires a nonnegative integer level.');
  const levelAD = magazine ? 0 : veterancy ? veterancy.damageBonusPercent : level * 5;
  const transferred=!magazine && hasTanzaniteTransfer(unit,jewels);
  const personal=nativePersonalApplications(personalModel,unit,{overmindEnabled,transferred});
  if (personal && !personal.valid) return unavailable(unit,personal.reason);
  const unitAD = rank.ad + (magazine ? 0 : levelAD + armor + lbAD[lb] + countBonus + j.attackDamage + overmindAD);
  const fittedBaselineAD = template.nativeWeapon ? 0 : 15.5;
  const legacyEffectiveAD = unitAD + stats.attackDamage + fittedBaselineAD - scenario.difficulty.attackDamageSubtraction;
  // SC2_FIXED_4096: resolve source families before applying the fixed damage
  // stages. Grade and fitted baseline/speed remain compatibility inputs;
  // critical expectation, DPS totals and exposure remain analytical estimates.
  const sustainedSpeed=template.nativeWeapon?.sustainedAttackSpeed;
  const appliedStats = resolveUnitModifiers(profile, scenario, [
    // SC2_FIXED_4096: model the verified fully warmed attack-speed stage as
    // its native multiplier. Startup and losses of contact are averaged out.
    ...(sustainedSpeed ? [{fields:{AttackSpeedMultiplier:sustainedSpeed.multiplier},count:1,source:sustainedSpeed.source}] : []),
    // SC2_FIXED_4096: permanent native behaviors share the same ordered,
    // capped resolver as external sources; do not retain a fitted speed factor.
    ...(template.nativeWeapon?.inherentBehaviorIds ?? []).map(id => behavior(id,1,'Permanent unit behavior')),
    ...(context.selfBuffApplications ?? []),
    ...upgradeMaster.applications,
    ...promotionStatApplications(unit),
    ...countEffects.applications,
    ...(magazine ? [] : jewelResult.statApplications),
    ...(usesNativeRank ? nativeRankApplications(rankName) : []),
    ...(veterancy ? [veterancy.application] : []),
    ...(personal?.applications ?? []),
    percentModifier('attackDamage', unitAD - (personal ? armor + lbAD[lb] + overmindAD : 0) - countEffects.attackDamage - (magazine ? 0 : j.attackDamage) - (veterancy?.damageBonusPercent ?? 0) - (usesNativeRank ? rank.ad : 0) + fittedBaselineAD, template.nativeWeapon ? 'Unit AD' : 'Unit AD and fitted baseline'),
    ...(usesNativeRank ? [] : [percentModifier('attackSpeed', rank.as, 'Rank AS')]),
    percentModifier('finalDamage', !personal && !magazine && lb === 6 ? 30 : 0, 'LB6 FD'),
    percentModifier('acceleration', personal || magazine ? 0 : lbAccel[lb], 'Limit break acceleration'),
  ]);
  appliedStats.worldEnergyRefill=entryEnergyRefill(profile,unit);
  // SC2_FIXED_4096: resolve full native hit stages in each self-buff phase,
  // then average DPS with analytical uptime. This preserves additive stacking;
  // +50% AD is not a blanket 1.5 multiplier on an already-buffed weapon.
  const selfBuff=!context.selfBuffPass && selfBuffPlan(unit.unitId,appliedStats,
    {abilitiesEnabled,abilityToggles:profile.combatStats.abilityToggles},godOfTimeFactor);
  if (selfBuff) {
    const inactive=calculateWeaponDamage(unit,{...context,selfBuffPass:true},template);
    if (inactive.fullDps===null) return inactive;
    const active=selfBuff.uptime>0 ? calculateWeaponDamage(unit,{...context,selfBuffPass:true,
      selfBuffApplications:[selfBuff.behaviorId ? behavior(selfBuff.behaviorId,1,selfBuff.name) : {fields:selfBuff.fields,count:1,source:selfBuff.name,evidence:selfBuff.evidence ?? 'native-self-buff-probe'}]},template) : inactive;
    if (active.fullDps===null) return active;
    const mean=key=>inactive.details[key]*(1-selfBuff.uptime)+active.details[key]*selfBuff.uptime;
    const perUnitDps=inactive.perUnitDps*(1-selfBuff.uptime)+active.perUnitDps*selfBuff.uptime;
    return {...inactive,perUnitDps,fullDps:perUnitDps*count,
      multiTargetRaw:inactive.multiTargetRaw*(1-selfBuff.uptime)+active.multiTargetRaw*selfBuff.uptime,details:{...inactive.details,
      hitDamage:mean('hitDamage'),expectedHitDamage:mean('expectedHitDamage'),
      selfBuff:{...selfBuff,inactiveDps:inactive.perUnitDps,activeDps:active.perUnitDps,
        inactiveInterval:inactive.details.interval,activeInterval:active.details.interval}}};
  }
  const damageKind=template.nativeWeapon?.damageKind ?? 'Ranged';
  const weaponModifiers=appliedStats.damage[damageKind];
  const adFactor = weaponModifiers.additive;
  const effectiveAD = (adFactor - 1) * 100;
  const fdFactor = weaponModifiers.total;
  // SC2_FIXED_4096: world-time channels retain a fixed pulse cadence. Local
  // channels use acceleration and ordinary attacks use the combined rate.
  const cycle=template.nativeWeapon?.abilityCycle;
  const channel=template.nativeWeapon?.channel;
  const pulseRate = channel?.worldTimed ? 1 : cycle || channel?.ignoreAttackSpeed ? appliedStats.timeScale : appliedStats.attackRate;
  const spellEnabled=!cycle || isAbilityEnabled({abilitiesEnabled,abilityToggles:profile.combatStats.abilityToggles},cycle.id);
  const abilityTiming=cycle ? nativeAbilityInterval(template.nativeWeapon,appliedStats,godOfTimeFactor,unit.autocastEfficiencyPercent ?? null) ?? (!spellEnabled ? {interval:template.baseInterval,disabled:true} : null) : null;
  if (cycle && !abilityTiming) return unavailable(unit,'Energy regeneration must be positive for a sustained cast estimate.');
  const speedMultiplier = pulseRate * (template.nativeWeapon ? 1 : 1.1505 * template.speedAdjustment);
  // SC2_FIXED_4096: record actual operands for Advanced without rounding or rerunning combat.
  const trace=context.explain && !primaryOnly ? {direct:[],rings:[],timing:{}} : null;
  const uncappedInterval = cycle ? abilityTiming.interval : template.nativeWeapon ? averageWeaponInterval(unit.unitId,template.nativeWeapon,appliedStats,godOfTimeFactor,trace?.timing) : template.baseInterval * godOfTimeFactor / speedMultiplier;
  const interval = count > 0 ? Math.max(0.0625, uncappedInterval) : uncappedInterval;
  const critical = template.nativeWeapon
    ? calculateNativeCriticalExpectation(stats, scenario.torment.critDamageReduction, damageKind, appliedStats.damage.NoProc.additive)
    : calculateCriticalExpectation(stats, scenario.torment.critDamageReduction, unit.unitId === 'destroyer' ? 0.45 : 1);
  const penetrationFactor = calculateRelativePenetration(scenario, template.defensePen, penetrationEnabled);
  // SC2_FIXED_4096: native ten-stack controls retain a .5 minimum per hit
  // when duplicate penalties exhaust the additive damage fraction.
  const minimumHitDamage=countEffects.stacks>0 ? 0.5 : -Infinity;
  const hitDamage = Math.max(minimumHitDamage,fixedHitDamage(gradedBase, weaponModifiers));
  if (![speedMultiplier, ...(abilityTiming?.energyStarved || abilityTiming?.inactive ? [] : [interval]), hitDamage, critical.multiplier, penetrationFactor].every(Number.isFinite) || speedMultiplier <= 0 || (adFactor < 0 && !template.nativeWeapon && !countEffects.stacks) || fdFactor < 0 || critical.multiplier < 0) return unavailable(unit, 'These stats are outside the supported damage range.');
  const markedGroundProc=template.nativeWeapon?.areaProcTargetPlane==='Ground';
  const groundArea=markedGroundProc || template.nativeWeapon?.areaTargetPlane==='Ground';
  const restrictsArea=groundArea || template.nativeWeapon?.groundOnlyAreaFraction>0;
  const airborneFraction=restrictsArea && !primaryOnly ? context.liftTargeting?.airborneFraction ?? 0 : 0;
  const splashSpread=airborneFraction>0 && areaEstimate ? {...areaEstimate,airborneFraction} : areaEstimate;
  const spreadReport=trace && splashSpread?.exposure ? {} : null;
  const autoTargets = areaTargetMode(unit) === 'auto' ? automaticSplashTargets(template.nativeWeapon ?? {}, splashSpread,1,spreadReport) : null;
  if(autoTargets && spreadReport) trace.spreadReport=spreadReport;
  const targets = primaryOnly || groundArea && airborneFraction === 1 ? [] : autoTargets ?? unit.splashTargets;
  // SC2_FIXED_4096: resolved attack and area kinds select their native
  // additive/total stacks before each fixed tier hit. Crits and target means
  // are analytical and are applied separately for the two event families.
  const areaDamageKind = template.nativeWeapon?.areaDamageKind;
  const areaModifiers = areaDamageKind ? appliedStats.damage[areaDamageKind] : weaponModifiers;
  const areaCritical = areaDamageKind && areaDamageKind !== damageKind
    ? calculateNativeCriticalExpectation(stats, scenario.torment.critDamageReduction, areaDamageKind, appliedStats.damage.NoProc.additive) : critical;
  const areaModel={...nativeAreaModel(template.nativeWeapon,stats),minimumHitDamage};
  if (markedGroundProc && airborneFraction>0) {
    areaModel.splashRings=areaModel.splashRings.map(ring=>ring.maxExtraTargets===undefined
      ? ring : {...ring,maxExtraTargets:ring.maxExtraTargets+airborneFraction});
  }
  const areaDamage = calculateAreaDamage(areaModel,gradedBase,areaModifiers,targets,scenario.enemy?.count);
  if (areaDamage) Object.assign(areaDamage, {damageKind: areaDamageKind, critical: areaCritical, mode: autoTargets ? 'auto' : 'manual', spread: autoTargets ? splashSpread : null});
  if (areaDamage?.valid === false) return unavailable(unit,'Invalid average area-target inputs.');
  // SC2_FIXED_4096: the catalog proc chance has already been quantized.
  // A marked ground search can replace the shot or supply every hit.
  // It skips an airborne primary and can still hit ground neighbors.
  const groundProcChance=markedGroundProc ? areaDamage?.probability ?? 1 : 0;
  const directHitChance=1-groundProcChance*airborneFraction;
  const expectedHitDamage = hitDamage*directHitChance + (areaDamage?.extraDamage ?? 0);
  const pending = unit.unitId === 'overmind' && !template.nativeWeapon ? 'Overmind damage and uptime are pending.' : null;
  const channelSettings={abilitiesEnabled,abilityToggles:profile.combatStats.abilityToggles};
  // SC2_FIXED_4096: pooled hit loss is a statistical mean from paired
  // native windows, after fixed hit damage and persistent attack timing.
  const interruption=template.nativeWeapon?.attackInterruption;
  const interruptionEnabled=Boolean(interruption && isAbilityEnabled(channelSettings,interruption.id));
  const castShare=context.beamTargeting?.unitId===unit.unitId ? context.beamTargeting.castShare : 1;
  const interruptionLoss=interruptionEnabled ? interruption.ordinaryLossPercent/100*castShare : 0;
  const channelActivity=bombardmentPrimaryActivity(unit,channelSettings,appliedStats,godOfTimeFactor) ?? shadowFuryPrimaryActivity(unit,channelSettings,appliedStats,godOfTimeFactor,primaryOnly ? 1 : 1-(context.liftTargeting?.groundUnavailable ?? 0)) ?? roundChargePrimaryActivity(unit,channelSettings,appliedStats,godOfTimeFactor,scenario.enemy?.seconds,primaryOnly || context.liftTargeting?.airborneFraction!==1) ?? lightningDashPrimaryActivity(unit,channelSettings,appliedStats,godOfTimeFactor) ?? whirlwindPrimaryActivity(unit,channelSettings,appliedStats,godOfTimeFactor,primaryOnly ? undefined : context) ?? consumeDnaPrimaryActivity(unit,channelSettings,primaryOnly ? 0 : context.liftTargeting?.groundUnavailable ?? 0) ?? pukePrimaryActivity(unit,channelSettings) ?? terraPrimaryActivity(unit,channelSettings,appliedStats,godOfTimeFactor) ?? quantumPrimaryActivity(unit,channelSettings,appliedStats,godOfTimeFactor) ?? voidMissilePrimaryActivity(unit,channelSettings,appliedStats,godOfTimeFactor) ?? autocastAttackLossActivity(unit,channelSettings,appliedStats,godOfTimeFactor) ?? supportAttackLossActivity(unit,channelSettings,scenario,context.supportCastBudgets) ?? energizeAttackLossActivity(unit,channelSettings,context.energizeProviders?.get(unit.entryId)) ?? (interruption ? {
    valid:true,abilityId:interruption.id,name:interruption.name,enabled:interruptionEnabled,
    activeFraction:1-interruptionLoss,lossFraction:interruptionLoss,ordinaryLossPercent:interruptionLoss*100,
  } : null);
  if(channelActivity && !channelActivity.valid)return unavailable(unit,'Ordinary attack loss must be between 0 and 100%; cast overhead or floor must be between 0 and 10 seconds.');
  const pulseGrenadeLoss = pulseGrenadePrimaryLoss(unit,channelSettings,appliedStats,godOfTimeFactor,interval);
  const armorReduction=penetrationEnabled ? effectArmorMultiplier(template.defensePen) : 1;
  const responses=template.nativeWeapon
    ? context.weaponResponses===undefined ? weaponHitResponses(context) : context.weaponResponses
    : null;
  const corrosion=responses && !context.ignoreSharedDebuffs && !context.ignoreArmorDebuffs && corrosiveArmorStages(scenario,template.nativeWeapon.corrosiveStacksByImpact);
  const prisonRates=primaryOnly ? null : gravitonPrisonWeaponRates(template.nativeWeapon,context.liftTargeting,scenario,hitDamage,armorReduction,responses,responses ? critical : 1);
  const retention = weaponRetention(unit.unitId,scenario,context.settings,context.armySize);
  const ordinaryAttackShare = retention * (channelActivity?.activeFraction ?? 1) * (1 - pulseGrenadeLoss) * (prisonRates?.availability ?? 1);
  const prisonDamageGain=(prisonRates?.directDamageFactor ?? 1)-1;
  const directScale=directHitChance+prisonDamageGain*(1-groundProcChance);
  // SC2_FIXED_4096: use the same native packets at zero and positive
  // debuff uptime. Retain the multiplier only for non-native inputs.
  const damageWithCritical=(damage,expectation,target=scenario,rows,scale=1,targets=1)=>{
    const row=rows ? {damage,scale,targets,multiplier:expectation.multiplier} : null;
    const equivalent=responses ? equivalentWeaponHit(damage,armorReduction,target,responses,expectation,row)
      : damage*expectation.multiplier;
    if(row) rows.push({...row,equivalent});
    return equivalent*scale;
  };
  // SC2_FIXED_4096: resolve each volley impact before averaging equivalent hits.
  // The hit path caps retained and same-impact Corrosive Acid stacks together.
  const directDamage=corrosion ? corrosion.reduce((total,target)=>{
    const lifted=primaryOnly ? null : gravitonPrisonWeaponRates(template.nativeWeapon,context.liftTargeting,
      target,hitDamage,armorReduction,responses,critical);
    const scale=directHitChance+((lifted?.directDamageFactor ?? 1)-1)*(1-groundProcChance);
    return total+damageWithCritical(hitDamage,critical,target,trace?.direct,scale);
  },0)/corrosion.length : damageWithCritical(hitDamage,critical,scenario,trace?.direct,directScale);
  const areaLift=context.liftTargeting;
  const prisonFraction=areaLift?.prisonFraction ?? areaLift?.airborneFraction ?? 0;
  const groundOnlyAreaFraction=areaModel.groundOnlyAreaFraction ?? 0;
  let areaPrisonFraction=0;
  if (areaDamage?.extraTargets>0 && prisonFraction>0) {
    if (areaModel.areaTargetPlane==='Both') areaPrisonFraction=prisonFraction;
    else if (groundOnlyAreaFraction>0) {
      // Only the unrestricted sweep can hit imprisoned neighbors. Its share
      // of successful hits is larger when the ground-only sweep skips them.
      const unrestrictedWeight=1-groundOnlyAreaFraction;
      const unrestrictedShare=autoTargets
        ? unrestrictedWeight*automaticSplashTargets({...areaModel,groundOnlyAreaFraction:0},splashSpread)[0]/autoTargets[0]
        : unrestrictedWeight/(1-groundOnlyAreaFraction*airborneFraction);
      areaPrisonFraction=prisonFraction*unrestrictedShare;
    }
  }
  const areaHit=(damage,targets)=>{
    const prisonFactor=prisonHitDamageFactor(areaPrisonFraction,scenario,damage,armorReduction,responses,
      responses ? areaCritical : 1);
    return damageWithCritical(damage,areaCritical,scenario,trace?.rings,prisonFactor,targets);
  };
  const extraDamage=areaDamage && (responses || areaPrisonFraction)
    ? areaDamage.rings.reduce((sum,ring)=>sum+(ring.targets>0 ? ring.targets*areaHit(ring.hitDamage,ring.targets) : 0),0)*(areaDamage.probability ?? 1)
    : (areaDamage?.extraDamage ?? 0)*areaCritical.multiplier;
  const penetration=responses ? 1 : penetrationFactor;
  const channelOpening=unit.unitId==='mohandar' ? mohandarOpeningPackets(scenario,interval) : null;
  // SC2_FIXED_4096: opening and fully charged packets use independently
  // graded base amounts. Resolve each packet's AD, FD, armor and critical
  // response before summing the finite window in wide arithmetic.
  const openingDamage=channelOpening?.openingHits.map(({amount,count:packets})=>{
    const base=nativeWeaponGrade({...template.nativeWeapon,baseDamage:amount},stats).gradedBase;
    const damage=Math.max(minimumHitDamage,fixedHitDamage(base,weaponModifiers));
    const lift=primaryOnly ? null : gravitonPrisonWeaponRates(template.nativeWeapon,context.liftTargeting,
      scenario,damage,armorReduction,responses,responses ? critical : 1);
    const scale=directHitChance+((lift?.directDamageFactor ?? 1)-1)*(1-groundProcChance);
    const equivalentHit=damageWithCritical(damage,critical)*penetration*scale;
    return { damage, equivalentHit, packets };
  });
  const inactive=!spellEnabled || abilityTiming?.energyStarved || abilityTiming?.inactive;
  // SC2_FIXED_4096: expose the same engine-resolved hit values and
  // wide averages used for DPS. No reverse calculation from displayed DPS.
  const openingTotal=channelOpening ? openingDamage.reduce((sum,phase)=>sum+phase.equivalentHit*phase.packets,0) : 0;
  const hits=channelOpening?.chargedHits ?? template.attacks;
  const seconds=channelOpening?.seconds ?? interval;
  const rates=unitDps(directDamage,channelOpening ? openingTotal : extraDamage,
    penetration,hits,seconds,template.damageAdjustment,ordinaryAttackShare,count,Boolean(channelOpening));
  const perUnitDps=inactive ? 0 : pending && !recipientBuffPass ? null : rates.perUnitDps;
  const hitsPerSecond=perUnitDps>0 ? rates.hitsPerSecond : 0;
  const directPrisonFraction=directHitChance>0
    ? (prisonRates?.prisonFraction ?? 0)*(1-groundProcChance)/directHitChance : 0;
  const openingMultiTarget=perUnitDps>0 && channelOpening && context.multiTarget
    ? openingDamage.reduce((sum,phase)=>sum+multiTargetHits(context.multiTarget,damageKind,phase.damage,armorReduction,
      phase.packets/channelOpening.seconds*template.damageAdjustment*ordinaryAttackShare*directHitChance,directPrisonFraction),0) : 0;
  const directMultiTarget=corrosion && context.multiTarget ? corrosion.reduce((total,target)=>
    total+multiTargetHits({...context.multiTarget,scenario:target},damageKind,hitDamage,armorReduction,
      hitsPerSecond*directHitChance/corrosion.length,directPrisonFraction),0)
    : multiTargetHits(context.multiTarget,damageKind,hitDamage,armorReduction,hitsPerSecond*directHitChance,directPrisonFraction);
  const multiTargetRaw=openingMultiTarget+directMultiTarget+(areaDamage?.rings.reduce((sum,ring)=>sum+multiTargetHits(context.multiTarget,ring.damageKind ?? areaDamageKind,
      ring.hitDamage,armorReduction,hitsPerSecond*ring.targets*(areaDamage.probability ?? 1),areaPrisonFraction),0) ?? 0);
  const fullDps = count === 0 || inactive ? 0 : perUnitDps === null ? null : rates.fullDps;
  if (perUnitDps !== null && (!Number.isFinite(perUnitDps) || !Number.isFinite(fullDps))) return unavailable(unit, 'Damage exceeds the supported calculation range.');
  const reason=channelOpening ? 'Opening wave average includes one cold start.'
    : unit.unitId==='mohandar' ? 'Fully charged channel estimate. Later waves use sustained contact.'
    : template.nativeWeapon ? template.calculationReason : null;
  return { entryId: unit.entryId, unitId: unit.unitId, name: template.name, count, status: pending ? 'pending' : 'supported', reason: pending ?? reason,
    perUnitDps, fullDps, multiTargetRaw, details: {
      weaponWork: inactive || pending ? null : {
        ...(trace && {trace:{...trace,penetration,areaMultiplier:areaCritical.multiplier,areaDamage,
          base:gradedBase,adFactor,fdFactor,uncappedInterval,speedMultiplier,godOfTimeFactor,
          channelActivity,retention,pulseGrenadeLoss,availability:prisonRates?.availability ?? 1}}),
        rawHit:hitDamage, armorReduction, lifeArmor:scenario.effectiveArmor, shieldArmor:scenario.effectiveShieldArmor,
        direct:directDamage*penetration, splash:extraDamage*penetration,
        opening:Boolean(channelOpening), openingDamage:openingTotal, hits, seconds,
        adjustment:template.damageAdjustment, share:ordinaryAttackShare, dps:rates.perUnitDps,
      },
      upgradeMaster, channelActivity, prisonRates, perHitArmor:responses ? scenario.enemy.lifeArmorFormula : null, directHitChance, retention, pulseGrenadeLoss, damageKind, abilityTiming, spellEnabled, combatMode: template.nativeWeapon?.combatMode ?? null, channel: template.nativeWeapon?.channel ?? null, channelOpening, veterancy, nativeWeapon: Boolean(template.nativeWeapon), statusEverySpeed: profile.displayStats?.everySpeed, appliedStats, grade, gradeMultiplier, gradedBase, effectiveRank: rankName, provisionalRank: !!rank.provisional, jewelStats: j, unitAD, effectiveAD, legacyEffectiveAD, countBonus, countEffects, adFactor, fdFactor, hitDamage, expectedHitDamage, areaDamage, speedMultiplier, baseInterval: template.baseInterval, interval, attacks: template.attacks, critical, penetrationFactor, damageAdjustment: template.damageAdjustment } };
}

export function calculateArmyDamage(units, context) {
  context={...context,weaponResponses:weaponHitResponses(context),
    armySize:units.reduce((n,u)=>n+Number(u.count),0)};
  const counts = new Map();
  units.forEach(unit => counts.set(unit.unitId, (counts.get(unit.unitId) ?? 0) + Number(unit.count)));
  const hasAutomaticArea = context.requireAreaEstimate || units.some(unit => areaTargetMode(unit) === 'auto' &&
    supportsAutomaticSplash(configModel(unit)));
  function configModel(unit) { return context.config.unitLibrary.find(t=>t.id===unit.unitId)?.nativeWeapon; }
  // Two passes avoid circular DPS -> crowding -> splash -> DPS feedback. Manual
  // extras are also excluded from the shared primary-only crowding reference.
  const resolveEntry=(unit,options)=>{
    const entry=calculateUnitDamage(unit,{...context,...options,totalCount:counts.get(unit.unitId)});
    if (unit.unitId!=='overmind' || context.selectedOvermindId===undefined || !entry.details) return entry;
    const selected=unit.entryId===context.selectedOvermindId && entry.count>0 && !entry.details.nonAttacking;
    return {...entry,fullDps:selected ? entry.perUnitDps : 0,
      details:{...entry.details,uniqueContribution:selected}};
  };
  const trackCorrosion=!context.ignoreSharedDebuffs && !context.ignoreArmorDebuffs && context.settings && hasCorrosiveAcidProviders(units);
  const baseline = hasAutomaticArea || trackCorrosion ? summarizeArmyEntries(units.map(unit=>resolveEntry(unit,
    {primaryOnly:true,multiTarget:null}))) : null;
  // SC2_FIXED_4096: the primary-only hits are already resolved. Uptime and
  // the crowding reference are wide averages, with no splash feedback.
  const averageUptime=context.settings ? primaryUptimeFraction(context.settings) : 1;
  const areaEstimate = baseline && !baseline.incomplete
    ? calculateSplashSpread(context.scenario,baseline.ordinaryDps*averageUptime,context.explain) : null;
  const corrosiveAcid=trackCorrosion && areaEstimate
    ? calculateCorrosiveAcidExposure(units,baseline.entries,context.scenario,context.settings,areaEstimate)
    : null;
  let corrosionHitContext;
  if (corrosiveAcid?.activeCoverage>0) {
    const enemyDebuffs={...context.enemyDebuffs,corrosiveAcid:corrosiveAcid.phases};
    const multiTarget=context.multiTarget
      ? createMultiTargetModel(context.profile.combatStats.stats,context.scenario,enemyDebuffs,context.prisonFraction,
          resolveUnitModifiers(context.profile,context.scenario).damage.NoProc.additive)
      : null;
    corrosionHitContext={enemyDebuffs,multiTarget};
    context={...context,...corrosionHitContext,weaponResponses:weaponHitResponses({...context,enemyDebuffs})};
  }
  const entries=units.map(unit=>resolveEntry(unit,{areaEstimate}));
  return {...summarizeArmyEntries(entries),areaEstimate,corrosiveAcid,corrosionHitContext};
}

export function summarizeArmyEntries(entries) {
  const groups = new Map();
  for (const entry of entries) {
    const group = groups.get(entry.unitId) ?? { unitId: entry.unitId, name: entry.name, totalCount: 0, variants: 0, totalDps: 0, incomplete: false };
    group.totalCount += entry.count;
    group.variants++;
    group.totalDps += entry.fullDps ?? 0;
    group.incomplete ||= entry.count > 0 && entry.fullDps === null;
    groups.set(entry.unitId, group);
  }
  return { entries, groups: [...groups.values()].sort((a, b) => b.totalDps - a.totalDps), ordinaryDps: entries.reduce((sum, entry) => sum + (entry.fullDps ?? 0), 0),
    incomplete: entries.some(entry => entry.count > 0 && entry.fullDps === null), totalUnits: entries.reduce((sum, entry) => sum + entry.count, 0), uniqueUnits: [...groups.values()].filter(group => group.totalCount > 0).length };
}
