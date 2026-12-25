import {armyDps,windowRate} from './damageKernel.js';
import {averageWeaponHits,effectArmorMultiplier,weaponHitResponses} from './enemyArmor';
import {isTowerOfChallenge,primaryUptimeFraction} from './calculatorHelpers';
import warp from '../../data/euna/calculator/hologramWarpModel.json';
import observerAlpha from '../../data/euna/calculator/observerAlphaModel.json';
import {calculateEnergizePlan} from './energizeCalculation';
import {calculateHealingShrinePlan} from './healingShrineCalculation';
import {calculateGravitonPrisonSpells,calculateSecondarySpells,needsSecondarySplashEstimate} from './secondarySpellCalculation';
import {calculateGravitonBeamExposure} from './gravitonBeamCalculation';
import {GRAVITON_PRISON_ID,combineAirborneExposure,gravitonPrisonExposure} from './gravitonPrisonCalculation';
import {applyUnitUpgradeAccess} from './unitUpgradeAccess';
import {buildTitlePerkPhases,calculateTitlePerkCombatPlan,calculateMaginotUptime,mergeEndingCombatPhases,scheduledEndingRows,usesJointEndingClock} from './titlePerkCombat';
import {gpEndingRows} from './gpEndingCombat';
import {behavior,hasOutgoingTormentTransition,outgoingTormentPhases,resolveUnitModifiers,withOutgoingTorment} from './statStacking';
import { createFriendlyBuffPlan, resolveRecipientClock } from './recipientBuffCalculation';
import { calculateShrinePlan, shrineDirectDamage, calculateMeteorGemPlan, calculateShrineCorruptionCoverage } from './shrineCalculation';
import {SHRINE_CORRUPTION_RESPONSE} from './enemyDebuffPhases';
import { resolveGemBuffs, calculateCounterGemPlan } from './gemEffects';
import { hasPadparadschaAttackLock, projectHeliodorForRound, projectLapisForRound } from './jewelStatSources';
import { jewelAssignmentIssue } from './jewelHelpers';
import { isAbilityEnabled } from './abilitySettings';
import { calculateArmyDamage, summarizeArmyEntries } from './damageCalculation';
import { calculateScenario } from './scenarioCalculator';
import {createMultiTargetModel,multiTargetCoverage} from './multiTargetCalculation';
import { calculateSupportCoverage, applyLiftToSupportCoverage, averageOmegaCorruptionReport, roundEnemyDebuffs, resolveOvermind, applyOvermindProfile } from './supportCalculation';

const unavailable = (profile, scenario, reason, units) => ({ ...summarizeArmyEntries(units.map(unit => ({ entryId: unit.entryId, unitId: unit.unitId, name: unit.name, count: Number(unit.count), status: 'unavailable', reason, perUnitDps: null, fullDps: null }))), status: 'unavailable', reason, profile, scenario, ordinaryDps: null, primaryDps: null, spellInclusiveDps: null, primaryCoverage: null, spellCoverage: null, incomplete: true });

function calculateBattleCore({ units, explain = false, ignoreSharedDebuffs = false, ignoreArmorDebuffs = false, profile: baseProfile, settings, buffs, jewels, config, shrineCorruption = null, outgoingTorment = null, enemyTimeMultiplier = 1 }) {
  buffs = resolveGemBuffs(buffs ?? {});
  const abilitiesEnabled = settings.abilitiesEnabled !== false;
  const enabled = id => isAbilityEnabled(settings, id);
  const combatScenario=(profile,legacyDebuffFactor,enemyAmplifierFactor)=>withOutgoingTorment(
    calculateScenario(settings,profile,buffs,legacyDebuffFactor,enemyAmplifierFactor,{enemyTimeMultiplier}),outgoingTorment);
  let scenario = combatScenario(baseProfile);
  if (scenario.status !== 'supported') return unavailable(baseProfile, scenario, scenario.reason, units);
  const assignmentIssue = jewelAssignmentIssue(units, jewels, config.JEWEL_TYPES);
  if (assignmentIssue) return unavailable(baseProfile, scenario, assignmentIssue, units);
  // SC2_FIXED_4096: rolling army DPS uses an explicit selected-wave mean
  // workload for enemy crowding, separate from carryover safety.
  // requiredDps stays null; no clearance or cap-safety percentage is inferred.
  const healingShrine=calculateHealingShrinePlan(baseProfile,units,settings,scenario);
  const energyRefillByEntry={...healingShrine.refillByEntry};
  baseProfile={...baseProfile,combatStats:{...baseProfile.combatStats,energyRefillByEntry,
    abilityToggles:settings.abilityToggles ?? baseProfile.combatStats.abilityToggles}};
  // The lock suppresses automatic combat actions. Keep all placed entries in
  // ordinary damage so unit counts and the locked rows are still represented.
  const activeUnits=units.filter(unit=>!hasPadparadschaAttackLock(unit,jewels));
  const energize=calculateEnergizePlan(baseProfile,activeUnits,settings,scenario,{config,jewels,placedUnits:units});
  for (const [entryId, rate] of Object.entries(energize.refillByEntry)) {
    energyRefillByEntry[entryId]=(energyRefillByEntry[entryId] ?? 0)+rate;
  }
  const overmind = resolveOvermind(baseProfile, scenario, activeUnits, jewels, config, { abilitiesEnabled: enabled('overmind') });
  if (overmind.status !== 'supported') return unavailable(baseProfile, scenario, overmind.reason, units);
  const profile = applyOvermindProfile(baseProfile, overmind.selected);
  let supports = calculateSupportCoverage(profile, scenario, buffs, activeUnits, { abilitiesEnabled, abilityToggles: settings.abilityToggles, settings, jewels, config, placedUnits:units });
  if (![supports.artifactMana, supports.godOfTimeFactor, supports.positiveDebuffFactor].every(Number.isFinite) || supports.artifactMana < 0) return unavailable(profile, scenario, 'Support inputs are outside the supported range.', units);
  // The comparison keeps cast budgets and targeting, including damage from
  // the casters themselves. Only shared target modifiers are removed.
  const targetScenario = supports => ignoreSharedDebuffs ? combatScenario(profile)
    : combatScenario(profile,supports.legacyDebuffFactor,supports.enemyAmplifierFactor);
  const targetDebuffs = supports => {
    if (ignoreSharedDebuffs) return null;
    // Keep the caster and the ability budget while suppressing Warp's armor effect.
    if (ignoreArmorDebuffs) return {...supports.enemyDebuffs,[warp.id]:undefined};
    return supports.enemyDebuffs;
  };
  scenario = targetScenario(supports);
  if (scenario.status !== 'supported') return unavailable(profile, scenario, scenario.reason, units);
  // SC2_FIXED_4096: recipient phases reuse fixed hit/modifier resolution;
  // uptime and existing special-unit reference formulas are analytical means.
  const friendlyPlan=createFriendlyBuffPlan(profile,activeUnits,settings,scenario,{config,jewels,placedUnits:units});
  if(overmind.selected) overmind.selected.uptime=friendlyPlan.uptimes['overmind:VoidSentryCombatChronoAura2'];
  const recipientBuffContext={settings,units,overmindFd:overmind.selected?.fd ?? 0,uptimes:friendlyPlan.uptimes,plan:friendlyPlan};
  const liftContext={settings,profile,scenario,waveExposure:supports.exposure,placedUnits:units,
    supportCastBudgets:supports.providerCastBudgets,jewels,config,enemyDebuffs:targetDebuffs(supports),
    recipientBuffContext,godOfTimeFactor:supports.godOfTimeFactor};
  let prison=enabled(GRAVITON_PRISON_ID) && activeUnits.some(unit=>unit.unitId==='the-last-dominator' && Number(unit.count)>0)
    ? calculateGravitonPrisonSpells(activeUnits,liftContext) : null;
  if (prison && prison.status!=='supported') return unavailable(profile,scenario,prison.reason,units);
  const prisonTargeting=prison ? gravitonPrisonExposure(prison.entries,scenario,supports.exposure) : null;
  const prisonFraction=prisonTargeting?.airborneFraction ?? 0;
  const beamTargeting=calculateGravitonBeamExposure(activeUnits,liftContext,prisonFraction);
  const occupiedFraction=Math.min(1,prisonFraction + (beamTargeting?.airborneFraction ?? 0));
  const selendisTargeting=calculateGravitonBeamExposure(activeUnits,liftContext,occupiedFraction,'selendis');
  const exposure=combineAirborneExposure(prisonTargeting,[beamTargeting,selendisTargeting],scenario.enemy,supports.exposure);
  // Lifting still affects which attacks can connect in the comparison.
  const liftTargeting=ignoreSharedDebuffs && exposure ? {...exposure,prisonFraction:0} : exposure;
  const prisonResponseShare=ignoreSharedDebuffs ? 0 : prisonFraction;
  let adjustedSupports=applyLiftToSupportCoverage(supports,activeUnits,settings,scenario.enemy.seconds,liftTargeting);
  if (shrineCorruption) {
    const corruption=calculateShrineCorruptionCoverage([prisonTargeting,beamTargeting,selendisTargeting],shrineCorruption.corruptionTailSeconds);
    adjustedSupports={...adjustedSupports,
      enemyDebuffs:{...adjustedSupports.enemyDebuffs,[SHRINE_CORRUPTION_RESPONSE.id]:corruption},
      enemyAmplifierFactor:adjustedSupports.enemyAmplifierFactor*corruption.factor};
  }
  if (adjustedSupports!==supports) {
    supports=adjustedSupports;
    scenario=targetScenario(supports);
    if (scenario.status!=='supported') return unavailable(profile,scenario,scenario.reason,units);
    // Lift exposure uses cast timing. Refresh Prison damage with the corrected
    // incoming work without feeding those damage totals back into lift timing.
    if (prison) {
      prison=calculateGravitonPrisonSpells(activeUnits,{...liftContext,scenario,enemyDebuffs:targetDebuffs(supports)});
      if (prison.status!=='supported') return unavailable(profile,scenario,prison.reason,units);
    }
  }
  const enemyDebuffs=targetDebuffs(supports);
  const multiTarget=createMultiTargetModel(profile.combatStats.stats,scenario,enemyDebuffs,prisonResponseShare,
    profile.combatStats.stats.multiTargetDamage>0 ? resolveUnitModifiers(profile,scenario).damage.NoProc.additive : 1);
  const spellContext={...liftContext,scenario,multiTarget,enemyDebuffs,supportCastBudgets:supports.providerCastBudgets};
  const activeOvermind=overmind.selected?.entryId ?? null;
  const energizeProviders=new Map(energize.providers.map(provider=>[provider.entryId,provider]));
  const ordinary = calculateArmyDamage(units, { explain, settings, prisonFraction:prisonResponseShare, energizeProviders, liftTargeting, beamTargeting, multiTarget, requireAreaEstimate:Boolean(multiTarget)||needsSecondarySplashEstimate(activeUnits), enemyDebuffs, ignoreSharedDebuffs, ignoreArmorDebuffs, supportCastBudgets:supports.providerCastBudgets, recipientBuffContext, profile, scenario, jewels, config, penetrationEnabled: settings.penetrationEnabled, godOfTimeFactor: supports.godOfTimeFactor, abilitiesEnabled, overmindEnabled: enabled('overmind'), selectedOvermindId:activeOvermind });
  const {areaEstimate,corrosiveAcid,corrosionHitContext,...army}=ordinary;
  const {entries}=army;
  for (const entry of entries) {
    if (entry.unitId!=='overmind' || !entry.details || entry.details.nonAttacking) continue;
    const candidate=overmind.candidates.find(row=>row.entryId===entry.entryId);
    entry.details={...entry.details,overmindUptime:candidate?.uptime ?? 0,overmindAuraReason:candidate?.reason};
  }
  if (army.incomplete) return { ...unavailable(profile, scenario, 'Resolve unavailable unit entries before using final totals.', units), ...army, profile, scenario, supports, overmind };
  const referenceOrdinary = army.ordinaryDps;
  const spread=multiTarget && army.totalUnits>0 ? multiTargetCoverage(areaEstimate) : 0;
  const eligible=entries.reduce((sum,row)=>sum+(row.multiTargetRaw ?? 0)
    *(row.unitId==='overmind' ? Number(row.entryId===activeOvermind) : row.count),0);
  // SC2_FIXED_4096: primary uptime is a user-selected wide average.
  // Native hit damage and attack timing have already been resolved.
  const primaryUptime=primaryUptimeFraction(settings);
  if (prison && corrosionHitContext) {
    prison=calculateGravitonPrisonSpells(activeUnits,{...liftContext,scenario,enemyDebuffs:corrosionHitContext.enemyDebuffs});
    if (prison.status!=='supported') return unavailable(profile,scenario,prison.reason,units);
  }
  const secondary=calculateSecondarySpells(activeUnits,{...spellContext,...corrosionHitContext,
    areaEstimate,gravitonPrisonEntries:prison?.entries,liftTargeting});
  if(secondary.status!=='supported') return unavailable(profile,scenario,secondary.reason,units);
  // SC2_FIXED_4096: reuse the per-hit native secondary path once, keeping the
  // dedicated Thrasher overview field for saved consumers. Wide phase means
  // retain precision; display formatting, not this aggregate, rounds the total.
  const thrasherEntries=secondary.entries.filter(row=>row.id==='void-thrasher:KaiserWormScourgeMissile').map(row=>{
    const phases=row.phases.map(p=>({...p,mana:p.worldEnergyRegen,damagePerCast:p.hitDamage*p.pulses}));
    const mean=key=>phases.reduce((sum,p)=>sum+p.weight*p[key],0);
    return {...row,phases,mana:mean('mana'),damagePerCast:mean('damagePerCast')};
  });
  const secondarySpellEntries=secondary.entries.filter(row=>row.id!=='void-thrasher:KaiserWormScourgeMissile');
  for (const entry of entries) {
    if (!entry.details) continue;
    const spells = secondary.entries.filter(row => row.entryId === entry.entryId);
    entry.details.secondarySpells = spells;
    if (entry.details.nonAttacking && spells.length) {
      entry.spellOnlyDps = spells.reduce((sum, spell) => sum + spell.fullDps, 0);
    }
  }
  const secondaryRaw=secondary.entries.reduce((sum,row)=>sum+(row.multiTargetRaw ?? 0)*row.count,0);
  const {primaryMultiTargetDps,primaryDps,thrasherDps,secondarySpellDps,secondaryMultiTargetDps,multiTargetDps,spellInclusiveDps}=
    armyDps(referenceOrdinary,primaryUptime,eligible,spread,secondaryRaw,thrasherEntries,secondarySpellEntries);
  if (![multiTargetDps, primaryDps, thrasherDps, spellInclusiveDps].every(v => Number.isFinite(v) && v >= 0)) return unavailable(profile, scenario, 'These stats do not produce finite nonnegative totals.', units);
  const coverage = value => scenario.requiredDps > 0 ? value / scenario.requiredDps * 100 : null;
  return { ...army, status: 'supported', profile, scenario, areaEstimate, primaryUptime, supports, corrosiveAcid, overmind, prisonTargeting, beamTargeting, selendisTargeting, liftTargeting, energize, healingShrine, friendlyBuffUptimes:recipientBuffContext.uptimes, referenceOrdinary, multiTargetDps, primaryMultiTargetDps, secondaryMultiTargetDps, primaryDps, thrasherDps, thrasherEntries, secondarySpellDps, secondarySpellEntries, spellInclusiveDps,
    primaryCoverage: coverage(primaryDps), spellCoverage: coverage(spellInclusiveDps), mtDetails: { eligible, spread, mtChance:multiTarget?.mtChance ?? 0, mtCritChance:multiTarget?.mtCritChance ?? 0 }, purifier: { status: 'unavailable', reason: 'Replacement formula pending.' } };
}

// SC2_FIXED_4096: native behavior scenarios are each resolved using the fixed
// stat stack. Round-duration weights and equivalent-work normalization are
// analytical averages. Mutually exclusive shrine scenarios are added, never
// multiplied together. Existing empirical unit/spell formulas remain unchanged.
// SC2_FIXED_4096: average resolved pulse rates in world time. The recipient's
// clock and equivalent damage conversion do not change energy delivered.
function roundEnergyReport(phases) {
  const active=phases.filter(phase=>phase.weight>0);
  const mean=get=>active.reduce((sum,{battle,weight})=>sum+weight*get(battle),0);
  const refill=key=>{
    const rates={};
    for(const {battle,weight} of active) {
      for(const [id,rate] of Object.entries(battle[key].refillByEntry)) {
        rates[id]=(rates[id]??0)+weight*rate;
      }
    }
    return rates;
  };
  const always=key=>(active[0]?.battle.energize[key]??[]).filter(id=>
    active.every(({battle})=>battle.energize[key]?.includes(id)));
  return {
    healingShrine:{
      interval:1/mean(b=>1/b.healingShrine.interval),
      refillByEntry:refill('healingShrine'),
    },
    energize:{
      totalCastsPerSecond:mean(b=>b.energize.totalCastsPerSecond),
      feedbackCastsPerSecond:mean(b=>b.energize.feedbackCastsPerSecond),
      refillByEntry:refill('energize'),
      saturatedRecipientIds:always('saturatedRecipientIds'),
      idleRecipientIds:always('idleRecipientIds'),
    },
  };
}

// SC2_FIXED_4096: separate net HP/s for an unfinished wave from the
// full-clear equivalent used for SP ranking. Reuse fixed Rust packet work.
// Blend ordinary and first-batch packet work by kill share. A row's
// direct hit and each splash ring can have different armor/crit responses.
// Buff phases use representative hits. Spell work stays at full-pool rates.
function shieldRatio(t,responses,armor,damage,critical) {
  const ratio=phases=>{
    const hit=averageWeaponHits(damage,armor,t,phases,critical);
    return hit.shieldRate*hit.attacks/(t.reducedHP+t.reducedShield);
  };
  const ordinary=ratio(responses.ordinary);
  const share=t.firstBatchKillShare ?? 0;
  return share>0 && responses.firstBatch ? ordinary*(1-share)+ratio(responses.firstBatch)*share : ordinary;
}

export function calculateBattle(input) {
  const army=resolveBattle(input);
  const t=army.scenario;
  if(army.status!=='supported' || t.rollingMode || !(t.waveAverageDps>0) ||
    !(t.enemy?.seconds>0)) return army;
  const pool=t.reducedHP+t.reducedShield;
  const net=pool*t.enemy.count/t.enemy.seconds/t.waveAverageDps;
  const full=army.spellInclusiveDps*net;
  let shield=full;
  if(t.reducedShield>=1 && pool>0 && army.spellCoverage<100){
    const debuffs={...army.supports.enemyDebuffs};
    if(input.ignoreArmorDebuffs) delete debuffs[warp.id];
    else if(army.corrosiveAcid?.activeCoverage>0) debuffs.corrosiveAcid=army.corrosiveAcid.phases;
    const responses=weaponHitResponses({scenario:t,enemyDebuffs:input.ignoreSharedDebuffs ? null : debuffs});
    for(const {unitId,count,details:detail,fullDps} of army.entries){
      if(!responses || !fullDps || !detail?.nativeWeapon || !detail.critical || !(detail.hitDamage>0)) continue;
      const template=input.config.unitLibrary.find(u=>u.id===unitId);
      const armor=input.settings.penetrationEnabled!==false ? effectArmorMultiplier(template.defensePen) : 1;
      const direct=shieldRatio(t,responses,armor,detail.hitDamage,detail.critical);
      const area=detail.areaDamage;
      // SC2_FIXED_4096: expected contact and row weights stay wide.
      // A focused weapon can open a shield even with very low army
      // coverage. Splash is dispersed and only gets the wave-wide blend.
      const directShare=area?.extraDamage>0 && detail.expectedHitDamage>0
        ? Math.max(0,1-area.extraDamage/detail.expectedHitDamage) : 1;
      const lifetime=Math.max(0,army.supports.exposure?.averageMobLife ?? 0);
      const focused=fullDps*army.primaryUptime*net*directShare*direct*lifetime/(count*t.reducedShield);
      let ratio=directShare*windowRate(1,direct,focused);
      for(const ring of area?.rings ?? []){
        const share=ring.targets*ring.hitDamage*(area.probability ?? 1)/detail.expectedHitDamage;
        if(share>0) ratio+=share*shieldRatio(t,responses,armor,ring.hitDamage,area.critical);
      }
      if(Number.isFinite(ratio)) shield+=fullDps*army.primaryUptime*net*(ratio-1);
    }
  }
  return {...army,fullPoolNetDps:full,estimatedNetDps:windowRate(full,Math.max(0,shield),army.spellCoverage/100)};
}

function resolveBattle(input) {
  const { settings } = input;
  const selectedRound = Number(isTowerOfChallenge(settings) ? settings.tocFloor ?? settings.round : settings.round);
  input = {...input, jewels: projectLapisForRound(projectHeliodorForRound(input.jewels, selectedRound), selectedRound),
    units: input.units.map(unit => applyUnitUpgradeAccess(unit, input.jewels))};
  // Historical direct research calls can still compare the old support model.
  // Normalized website saves always supply shrineCasts and use the native model.
  const legacyShrine=settings.shrineCasts === undefined;
  const endingGp=gpEndingRows(settings.gp ?? input.profile.combatStats.gp);
  const floor=Number(settings.tocFloor ?? settings.round);
  const outgoingTormentTransition=hasOutgoingTormentTransition(isTowerOfChallenge(settings) ? 'ToC' : settings.gameMode,floor);
  if (legacyShrine && !outgoingTormentTransition && !endingGp.length) return calculateBattleCore(input);
  const buffs = legacyShrine ? input.buffs : { ...input.buffs, supports: { ...input.buffs?.supports, corruption:0, godOfTime:0 }, purifierEnabled:false };
  const baseInput = { ...input, buffs };
  const base = calculateBattleCore(baseInput);
  if (!legacyShrine) delete base.purifier;
  const shrine = calculateShrinePlan(base.profile,base.scenario,settings,buffs);
  if (base.status !== 'supported') return {...base,shrine,shrineDps:null,gemDps:null};
  if (!shrine.valid) return {...base,shrine,status:'unavailable',reason:shrine.reason,shrineDps:null,gemDps:null,
    primaryDps:null,spellInclusiveDps:null,primaryCoverage:null,spellCoverage:null,multiTargetDps:null,thrasherDps:null};
  const meteorGem = calculateMeteorGemPlan(base.profile,base.scenario,settings,legacyShrine ? {} : buffs);
  const counterGem = calculateCounterGemPlan(base.scenario,settings,legacyShrine ? {} : buffs);
  const titlePerks=legacyShrine ? {rows:[],phases:buildTitlePerkPhases([]),hasEffects:false}
    : calculateTitlePerkCombatPlan(settings,buffs,base.profile,base.scenario);
  const jointEnding=usesJointEndingClock(base.scenario.enemy,endingGp,titlePerks.rows);
  if (!outgoingTormentTransition && !shrine.casts && !meteorGem.ticks && !counterGem.weight && !titlePerks.hasEffects && !jointEnding)
    return {...base,shrine,meteorGem,counterGem,titlePerks,endingGp,shrineDps:0,gemDps:0};
  const shrineStates = shrine.rows.filter(row=>row.count>0 && (row.kind==='buff'||row.kind==='debuff'||row.enemyTimeMultiplier))
    .map(row=>({row,weight:row.activeDuration*row.count/shrine.seconds}));
  shrineStates.push({row:{id:null,applications:[]},weight:Math.max(0,1-shrineStates.reduce((n,p)=>n+p.weight,0))});
  // SC2_FIXED_4096: recompute native fixed stats per active state, then average
  // DPS using analytical time weights. Counter timing is unspecified, so its
  // overlap with shrine states is independent. Catalog maxStacks handles shared
  // Fury behaviors. Native cleanup/timer races are intentionally not simulated.
  const phoenixActiveSeconds=(base.scenario.enemy?.seconds ?? 0)*(titlePerks.rows.find(row=>row.id==='phoenix')?.uptime ?? 0);
  const withApplications=(profile,applications,phoenixRevivalSeconds=0)=>({
    ...profile,combatStats:{...profile.combatStats,shrineApplications:applications,phoenixRevivalSeconds},
  });
  const clockStates=outgoingTormentPhases(base.scenario);
  const phases = shrineStates.flatMap(state=>clockStates.map(clock=>({row:state.row,weight:state.weight*clock.weight,clock}))).flatMap(state=>{
    if (!(state.weight>0)) return [];
    // SC2_FIXED_4096: God of Time shortens each native Maginot application.
    // Compute uptime on the fixed clock in this shrine state before pooling
    // averages. The shrine cast's location in the round is still unspecified.
    let plan=state.row.id==='godOfTime' && titlePerks.rows.some(row=>row.id==='maginot')
      ? calculateTitlePerkCombatPlan(settings,buffs,withApplications(base.profile,state.row.applications),base.scenario)
      : titlePerks;
    // Automatic Maginot only applies during the ending timer. Preserve its
    // full-floor uptime inside the settled clock phase.
    const automaticMaginotMode=buffs?.titlePerks?.maginotUptimeMode!=='manual';
    if (state.clock.maginotScale!==1 && automaticMaginotMode && plan.rows.some(row=>row.id==='maginot')) {
      const rows=plan.rows.map(row=>row.id==='maginot' ? {...row,uptime:row.uptime*state.clock.maginotScale} : row);
      plan={...plan,rows,phases:buildTitlePerkPhases(rows)};
    }
    const maginot=plan.rows.find(row=>row.id==='maginot');
    const automaticMaginot=!jointEnding && maginot && automaticMaginotMode && maginot.uptime>0 && maginot.uptime<1;
    const scheduledMaginot=jointEnding && maginot && automaticMaginotMode;
    const endingRows=scheduledEndingRows(endingGp,scheduledMaginot ? maginot : null);
    const endingRowsById=new Map(endingRows.map(row=>[row.id,row]));
    const independentPhases=scheduledMaginot ? buildTitlePerkPhases(plan.rows.filter(row=>row.id!=='maginot')) : plan.phases;
    return [false,true].flatMap(counterActive=>{
      const stateWeight=state.weight*(counterActive ? counterGem.weight : 1-counterGem.weight);
      if (!stateWeight) return [];
      // SC2_FIXED_4096: age since the last recipient search, conditional
      // on the buff being active. Both Furies repeat every half second
      // (NA 23.5 lines 4844-4876 and 36952-36995). God of Time casts once.
      const globalApplications=[
        ...state.row.applications.map(app=>({...app,selectionDuration:state.row.step ?? state.row.activeDuration})),
        ...(counterActive ? counterGem.applications.map(app=>({...app,selectionDuration:.5})) : []),
      ];
      let entryUptimes;
      if (automaticMaginot) {
        const activeProfile=withApplications(base.profile,[...globalApplications,behavior(maginot.behaviorId,1,maginot.name)]);
        entryUptimes=new Map(input.units.filter(unit=>unit.count>0).map(unit=>{
          const template=input.config.unitLibrary.find(row=>row.id===unit.unitId);
          // Independent magazine children keep the profile clock.
          const clock=template?.nativeWeapon?.magazine
            ? null : resolveRecipientClock(unit,activeProfile,base.scenario,input.units,input);
          const uptime=clock===null ? maginot.uptime : calculateMaginotUptime(base.scenario.enemy,clock).uptime*state.clock.maginotScale;
          return [unit.entryId,uptime];
        }));
      }
      return independentPhases.flatMap(titlePhase=>{
        const titleWeight=stateWeight*titlePhase.weight;
        if (!titleWeight) return [];
        const applications=[...globalApplications,...titlePhase.applications];
        const outgoingTorment=state.clock.torment;
        const phoenixSeconds=titlePhase.active.includes('phoenix') ? phoenixActiveSeconds : 0;
        let endings=[{active:[],weight:1,weightFor:()=>1}];
        if (jointEnding && state.clock.maginotScale>0) {
          const phaseScenario=withOutgoingTorment(base.scenario,outgoingTorment);
          const phaseProfile=withApplications(base.profile,applications,phoenixSeconds);
          const defaultClock=resolveUnitModifiers(phaseProfile,phaseScenario).timeScale;
          const clocks=input.units.filter(unit=>unit.count>0).map(unit=>{
            const template=input.config.unitLibrary.find(row=>row.id===unit.unitId);
            const clock=template?.nativeWeapon?.magazine
              ? null : resolveRecipientClock(unit,phaseProfile,phaseScenario,input.units,input);
            return [unit.entryId,clock];
          });
          endings=mergeEndingCombatPhases(base.scenario.enemy,endingRows,defaultClock,clocks,state.clock.maginotScale);
        }
        return endings.map(ending=>{
          const active=[...titlePhase.active,...ending.active];
          const combined=[...applications,...ending.active.map(id=>{
            const row=endingRowsById.get(id);
            return behavior(row.behaviorId,1,row.name);
          })];
          const profile=outgoingTorment!==null && !combined.length ? input.profile
            : withApplications(input.profile,combined,phoenixSeconds);
          const shrineCorruption=state.row.id==='corruption' ? state.row : null;
          const enemyTimeMultiplier=state.row.enemyTimeMultiplier;
          const battle=!combined.length && !shrineCorruption && !enemyTimeMultiplier && outgoingTorment===null ? base
            : calculateBattleCore({...baseInput,profile,shrineCorruption,outgoingTorment,enemyTimeMultiplier});
          const weight=titleWeight*ending.weight;
          const weightFor=entryId=>{
            const uptime=entryUptimes?.get(entryId);
            if (uptime===undefined) return titleWeight*ending.weightFor(entryId);
            const active=titlePhase.active.includes('maginot');
            const phaseUptime=active ? maginot.uptime : 1-maginot.uptime;
            return weight*(active ? uptime : 1-uptime)/phaseUptime;
          };
          return {row:state.row,counterActive,titleActive:active,battle,weight,weightFor};
        });
      });
    });
  });
  const bad = phases.find(phase=>phase.battle.status!=='supported');
  if (bad) return {...base,shrine,status:'unavailable',reason:bad.battle.reason,shrineDps:null,gemDps:null,
    primaryDps:null,spellInclusiveDps:null,primaryCoverage:null,spellCoverage:null,multiTargetDps:null,thrasherDps:null};
  const factor = battle => base.scenario.rollingMode
    ? battle.scenario.equivalentWorkPerKill>0 ? base.scenario.equivalentWorkPerKill/battle.scenario.equivalentWorkPerKill : 1
    : battle.scenario.requiredDps>0 ? base.scenario.requiredDps/battle.scenario.requiredDps : 1;
  // SC2_FIXED_4096: evaluate both native endpoint clocks. Each unit's
  // own duration weights its resolved DPS. Other providers are averaged in
  // these shared scenarios because their exact recasts are not modeled.
  // SC2_FIXED_4096: average the resolved equivalent DPS contributions with
  // the same wide weights as the battle totals. Hit and timing detail stays
  // on the base phase so it still has a consistent native stat context.
  const phaseEntries = phases.map(phase => ({
    phase,
    conversion:factor(phase.battle),
    entries:new Map(phase.battle.entries.map(entry=>[entry.entryId,entry])),
  }));
  const entryAverage=(entryId,getter,useProfileClock=false)=>phaseEntries.reduce((sum,{phase,conversion,entries})=>{
    const entry=entries.get(entryId);
    const weight=useProfileClock ? phase.weight : phase.weightFor(entryId);
    return entry ? sum+getter(entry,phase.battle)*conversion*weight : sum;
  },0);
  let secondaryMultiTargetDps=0;
  const secondarySpellEntries = [];
  const thrasherEntries = [];
  const entries = base.entries.map(entry=>{
    // Average the build contribution separately. Unique Overmind rows can
    // contribute one or zero attackers regardless of the entered count.
    const fullDps=entryAverage(entry.entryId,row=>row.fullDps??0);
    const spellOnly = entry.spellOnlyDps === undefined ? {}
      : {spellOnlyDps:entryAverage(entry.entryId,row=>row.spellOnlyDps??0)};
    const secondarySpells = entry.details?.secondarySpells?.map(spell => {
      // Observer Alpha is an independent magazine weapon. Its Maginot
      // duration follows the profile clock used by the drone's attacks.
      const spellAverage=getter=>entryAverage(entry.entryId,(row,battle)=>{
        const active=row.details?.secondarySpells?.find(item=>item.id===spell.id);
        return active ? getter(active,battle) : 0;
      },spell.id===observerAlpha.id);
      const perUnitDps=spellAverage(active=>active.perUnitDps??0);
      const childDps=spell.summon ? spellAverage(active=>active.childDps??0) : spell.childDps;
      secondaryMultiTargetDps+=spellAverage((active,battle)=>(active.multiTargetRaw??0)*active.count*battle.mtDetails.spread);
      const averaged = {...spell, perUnitDps, fullDps:perUnitDps * spell.count, childDps};
      if (spell.id === 'void-thrasher:KaiserWormScourgeMissile') {
        const thrasher = base.thrasherEntries.find(row => row.entryId === entry.entryId);
        thrasherEntries.push({...thrasher, perUnitDps, fullDps:averaged.fullDps});
      } else {
        secondarySpellEntries.push(averaged);
      }
      return averaged;
    });
    const maginotUptime=titlePerks.rows.some(row=>row.id==='maginot') && entry.count>0
      ? phases.reduce((sum,phase)=>sum+(phase.titleActive.includes('maginot') ? phase.weightFor(entry.entryId) : 0),0) : undefined;
    // SC2_FIXED_4096: retain unrounded wave weights and equivalent
    // DPS only for the Advanced inspector. The optimizer skips this report.
    const roundWeights=input.explain && phaseEntries.length>1 && entry.spellOnlyDps===undefined
      ? phaseEntries.map(({phase,conversion,entries},i)=>({
          label:'Phase '+(i+1),weight:phase.weightFor(entry.entryId),
          dps:(entries.get(entry.entryId)?.perUnitDps??0)*conversion,
        })).filter(row=>row.weight>0) : null;
    return {...entry,...spellOnly,fullDps,perUnitDps:entry.count>0 ? entryAverage(entry.entryId,row=>row.perUnitDps??0) : entry.perUnitDps,
      details:{...entry.details,...(roundWeights ? {roundWeights} : {}),secondarySpells,maginotUptime,shrineAverage:shrineStates.some(s=>s.row.id),counterGemAverage:counterGem.weight>0,titlePerkAverage:titlePerks.hasEffects,baselinePerUnitDps:entry.perUnitDps}};
  });
  const army = summarizeArmyEntries(entries);
  const directTargeting = phases.reduce((mean, {battle,weight}) => ({
    airborneFraction:mean.airborneFraction+weight*(battle.liftTargeting?.airborneFraction ?? 0),
    groundUnavailable:mean.groundUnavailable+weight*(battle.liftTargeting?.groundUnavailable ?? 0),
  }),{airborneFraction:0,groundUnavailable:0});
  const direct = shrineDirectDamage(shrine,base.scenario,settings,[meteorGem],directTargeting);
  const primaryUptime=primaryUptimeFraction(settings);
  const primaryRaw=entries.reduce((sum,entry)=>sum+entryAverage(entry.entryId,(row,battle)=>{
    const amount=row.unitId==='overmind' ? Number(row.details?.uniqueContribution===true) : row.count;
    return (row.multiTargetRaw??0)*amount*battle.mtDetails.spread;
  }),0);
  // SC2_FIXED_4096: the signed Shrine contribution is applied once after phase weighting.
  const {primaryMultiTargetDps,primaryDps,thrasherDps,secondarySpellDps,multiTargetDps,spellInclusiveDps}=
    armyDps(army.ordinaryDps,primaryUptime,primaryRaw,1,secondaryMultiTargetDps,
      thrasherEntries,secondarySpellEntries,direct.equivalentDps);
  const titleRows=titlePerks.rows.map(row=>({...row,
    uptime:phases.reduce((sum,phase)=>sum+(phase.titleActive.includes(row.id) ? phase.weight : 0),0),
  }));
  const report=roundEnemyDebuffs(phases);
  const supports=averageOmegaCorruptionReport(base.supports,phases,report);
  return {...base,...army,supports,roundEnergy:roundEnergyReport(phases),roundEnemyDebuffs:report,meteorGem,counterGem,endingGp,titlePerks:{...titlePerks,rows:titleRows},gemDps:direct.gemEquivalentDps,shrine:{...shrine,direct,phases:phases.filter(p=>p.row.id || p.counterActive).map(p=>({
      id:p.row.id,counterGem:p.counterActive ? counterGem.id : null,weight:p.weight,
      ...(p.row.id==='corruption' ? {affectedTargetFraction:p.battle.supports.enemyDebuffs[SHRINE_CORRUPTION_RESPONSE.id].uptime} : {}),
    }))},
    primaryDps,thrasherDps,thrasherEntries,secondarySpellDps,secondarySpellEntries,primaryMultiTargetDps,secondaryMultiTargetDps,multiTargetDps,spellInclusiveDps,shrineDps:direct.shrineEquivalentDps,
    primaryCoverage:base.scenario.requiredDps>0 ? primaryDps/base.scenario.requiredDps*100 : null,spellCoverage:base.scenario.requiredDps>0 ? spellInclusiveDps/base.scenario.requiredDps*100 : null};
}
