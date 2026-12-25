import {hasTanzaniteTransfer} from './unitUpgradeAccess';
import {nativePersonalApplications} from './nativePersonalUpgrades';
import {multiTargetHits} from './multiTargetCalculation';
import {entryEnergyRefill,energyWithRefill} from './energyRefill';
import {FRIENDLY_BUFFS,summonedRecipientPhases} from './recipientBuffCalculation';
import { add, div, mul } from './fixedPoint';
import { resolveUnitModifiers, resolveStatApplications, fixedHitDamage } from './statStacking';
import { unitCountEffects } from './unitCountCalculation';
import { nativeWeaponGrade } from './nativeWeaponCalculation';
import { calculateNativeCriticalExpectation } from './criticalCalculation';
import { calculateRelativePenetration } from './scenarioCalculator';
import { effectArmorMultiplier, equivalentWeaponHit, weaponHitResponses } from './enemyArmor';
import { isAbilityEnabled } from './abilitySettings';
import {phoenixSummonPhases} from './titlePerkCombat';

// SC2_FIXED_4096: parent energy/time and child hits use fixed helpers independently.
// Uniform random means, active population, time shares, uptime and DPS are analytical
// expectations. NA 23.5 isolated controls confirm eight-tick acquisition.
// No initial-energy burst or placement is simulated.
export function calculateSwarmHostAverage(unit, context, jewel, model) {
  const {profile,scenario,totalCount=Number(unit.count),godOfTimeFactor=1,penetrationEnabled=true}=context;
  const count=Number(unit.count),share=unit.rangedTimePercent ?? 100;
  const uptime=unit.locustAttackUptimePercent ?? 100;
  if (scenario.status!=='supported') return {error:scenario.reason};
  if (!Number.isSafeInteger(count) || count<0 ||
      !Number.isFinite(share) || share<0 || share>100 || !Number.isFinite(uptime) || uptime<0 || uptime>100 ||
      !Number.isFinite(godOfTimeFactor) || godOfTimeFactor<=0) return {error:'Invalid summon average inputs.'};
  const stats=profile.combatStats.stats;
  const weaponResponses=context.weaponResponses===undefined ? weaponHitResponses(context) : context.weaponResponses;
  const armorReduction=penetrationEnabled ? effectArmorMultiplier(model.defensePen) : 1;
  const penetrationFactor=calculateRelativePenetration(scenario,model.defensePen,penetrationEnabled);
  // Both Locust weapon slots require a visible Ground target. Reuse the
  // lane's ground availability for child attacks, independent of spawning.
  const attackAvailability=context.primaryOnly ? 1 : 1-(context.liftTargeting?.groundUnavailable ?? 0);
  const spellEnabled=isAbilityEnabled({abilitiesEnabled:context.abilitiesEnabled ?? profile.combatStats.abilitiesEnabled,
    abilityToggles:profile.combatStats.abilityToggles},model.abilityId);
  const grade=nativeWeaponGrade(model,stats);
  if (!grade) return {error:'Invalid native race upgrade count.'};
  const countEffects=unitCountEffects(unit.unitId,totalCount);
  const transferred=hasTanzaniteTransfer(unit,context.jewels);
  const personal=nativePersonalApplications(null,unit,{overmindEnabled:false,transferred});
  if (personal?.valid===false) return {error:personal.reason};
  const parent=resolveUnitModifiers(profile,scenario,[...jewel.statApplications,...countEffects.applications,...(personal?.applications ?? [])]);
  parent.worldEnergyRefill=entryEnergyRefill(profile,unit);
  const parentTime=div(parent.timeScale,godOfTimeFactor);
  const energyRegen=energyWithRefill(mul(Math.max(0,add(model.baseEnergyRegen,parent.energyRegenBonus)),parentTime),parent);
  if (!(parentTime>0)) return {error:'Parent time rate must be positive.'};
  // SC2_FIXED_4096: native regen already reflects the truncated tick gain.
  // Count whole scans until the pool reaches its cost. Truncating time first
  // can erase a one-quantum energy shortfall just before the scan boundary.
  // External refill remains a wide world-time average.
  const scanSeconds=model.acquisitionTicks/16;
  const interval=energyRegen>0 ? Math.ceil(model.energyCost/(energyRegen*scanSeconds))*scanSeconds : Infinity;
  // Only individually audited child recipients enter this resolver. Critical/race
  // upgrades follow their separate global/effect routes. Parent rank, jewel, LB,
  // duplicate damage stacks and parent-only stat behaviors never transfer to Locusts.
  // Recurring Maginot affects both the Locust's attacks and its local timed life.
  const allowed=new Set(model.childBehaviors);
  // SC2_FIXED_4096: evaluate native child hit/interval operands in separate
  // child recipient phases. Provider cast rates retain their own parent budgets;
  // child buff durations use its clock. Phase/DPS means remain wide statistics.
  // Do not use the Host's HoF, jewel, LB or duplicate clock as a Locust clock.
  const childProfile={...profile,combatStats:{...profile.combatStats,
    statApplications:(profile.combatStats.statApplications ?? []).filter(app=>allowed.has(app.behaviorId)),
    shrineApplications:(profile.combatStats.shrineApplications ?? []).filter(app=>allowed.has(app.behaviorId))}};
  const meanLifetime=add(model.lifetime,div(model.lifetimeRandomMax,2));
  const eligibleBuffIds=FRIENDLY_BUFFS.filter(buff=>allowed.has(buff.behaviorId)).map(buff=>buff.id);
  const phases=summonedRecipientPhases(unit,context,childProfile,eligibleBuffIds,meanLifetime);
  const samples=phases.flatMap(phase=>{
    const applications=[...(phase.profile.combatStats.statApplications ?? []),
      ...(phase.profile.combatStats.shrineApplications ?? [])].filter(app=>allowed.has(app.behaviorId));
    const child=resolveStatApplications(applications);
    const childTime=div(child.timeScale,godOfTimeFactor);
    const childRate=div(child.attackRate,godOfTimeFactor);
    if (!(childRate>0) || !(childTime>0)) return {error:'Child attack/time rate must be positive.'};
    const meanDelay=div(add(model.randomDelayMin,model.randomDelayMax),2);
    const childInterval=Math.max(1/16,div(add(div(model.basePeriodTicks,16),meanDelay),childRate));
    const worldLifetime=div(meanLifetime,childTime);
    const averageChildren=energyRegen>0 ? model.childrenPerCast*worldLifetime/interval : 0;
    const critical=calculateNativeCriticalExpectation(stats,scenario.torment.critDamageReduction,'Ranged', child.damage.NoProc.additive);
    const attackShare=uptime/100*attackAvailability;
    return phoenixSummonPhases(profile.combatStats,worldLifetime).map(({weight,application})=>{
      const modifiers=application ? resolveStatApplications([...applications,application]) : child;
      const factors=modifiers.damage.Ranged;
      const mode=(label,timePercent,base,level)=>{
        const hitDamage=fixedHitDamage(base,factors);
        // SC2_FIXED_4096: resolve each Locust hit before mixing modes, even
        // against unshielded targets. Only partial scenarios lack hit data.
        const equivalentHit=weaponResponses ? equivalentWeaponHit(hitDamage,armorReduction,scenario,weaponResponses,critical)
          : hitDamage*penetrationFactor*critical.multiplier;
        const perUnitDps=spellEnabled ? equivalentHit/childInterval*averageChildren*attackShare : 0;
        return {label,timePercent,perUnitDps,details:{hitDamage,perHitArmor:weaponResponses ? scenario.enemy.lifeArmorFormula : null,interval:childInterval,grade:level,gradedBase:base,damageKind:'Ranged',adFactor:factors.additive,fdFactor:factors.total}};
      };
      const modes=[mode('Ranged',share,grade.gradedBase,grade.grade),mode('Melee',100-share,model.baseDamage,0)];
      const mean=fn=>modes.reduce((n,row)=>n+row.timePercent/100*fn(row),0);
      const perUnitDps=mean(row=>row.perUnitDps),hitDamage=mean(row=>row.details.hitDamage);
      // SC2_FIXED_4096: the close-contact effect inherits the Ranged event
      // kind. Resolve the proc for each native hit, then average weapon shares.
      const multiTargetRaw=spellEnabled ? mean(row=>multiTargetHits(context.multiTarget,row.details.damageKind,row.details.hitDamage,
        armorReduction,averageChildren*attackShare/childInterval)) : 0;
      return {weight:phase.weight*weight,recipientClock:phase.recipientClock,active:phase.active ?? [],uptimes:phase.uptimes,stats:phase.stats,perUnitDps,fullDps:perUnitDps*count,multiTargetRaw,details:{nativeWeapon:true,damageKind:'Ranged',hitDamage,expectedHitDamage:hitDamage,
        critical,penetrationFactor,perHitArmor:modes.find(row=>row.timePercent>0&&row.details.perHitArmor)?.details.perHitArmor ?? null,damageAdjustment:1,jewelStats:jewel.stats,countEffects,appliedStats:parent,
        interval,baseInterval:model.energyCost/model.baseEnergyRegen,speedMultiplier:childRate,attacks:averageChildren,
        spellEnabled,abilityTiming:{interval,energyRegen,energyStarved:energyRegen<=0,description:model.description},
        attackMix:{rangedTimePercent:share,modes},summon:{averageChildren,meanLifetime,worldLifetime,childInterval,
          attackUptimePercent:uptime,groundTargetAvailability:attackAvailability,childModifiers:modifiers,parentTime,description:model.description}}};
    });
  });
  const failed=samples.find(row=>row.error);
  if(failed)return failed;
  const mean=fn=>samples.reduce((sum,row)=>sum+row.weight*fn(row),0);
  const first=samples[0],details=first.details,perUnitDps=mean(row=>row.perUnitDps);
  const hitDamage=mean(row=>row.details.hitDamage);
  const result={perUnitDps,fullDps:perUnitDps*count,multiTargetRaw:mean(row=>row.multiTargetRaw),details:{...details,hitDamage,expectedHitDamage:hitDamage,
    attackMix:{...details.attackMix,modes:details.attackMix.modes.map((mode,i)=>({...mode,
      perUnitDps:mean(row=>row.details.attackMix.modes[i].perUnitDps),details:{...mode.details,
        hitDamage:mean(row=>row.details.attackMix.modes[i].details.hitDamage),interval:mean(row=>row.details.attackMix.modes[i].details.interval)}}))},
    summon:{...details.summon,childInterval:mean(row=>row.details.summon.childInterval),
      recipientClock:mean(row=>row.recipientClock),phases:samples.map(row=>({weight:row.weight,recipientClock:row.recipientClock,active:row.active,uptimes:row.uptimes,
        hitDamage:row.details.hitDamage,childInterval:row.details.summon.childInterval,perUnitDps:row.perUnitDps}))}}};
  if(context.recipientBuffContext)result.details.recipientBuffs={
    uptimes:first.uptimes ? Object.fromEntries(Object.keys(first.uptimes).map(id=>
      [id,mean(row=>row.uptimes[id])])) : context.recipientBuffContext.uptimes,
    singleAttackDps:mean(row=>row.details.hitDamage/row.details.interval*row.details.critical.multiplier*row.details.penetrationFactor),
    phases:samples.map(row=>({weight:row.weight,active:row.active,skillDamage:row.stats?.skillDamage,
      attackInterval:row.details.interval,perUnitDps:row.perUnitDps}))};
  return result;
}
