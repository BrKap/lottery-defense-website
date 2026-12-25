import {nativeRankApplications} from './rankStatSources';
import {nativePersonalApplications} from './nativePersonalUpgrades';
import {hasTanzaniteTransfer} from './unitUpgradeAccess';
import {multiTargetHits} from './multiTargetCalculation';
import {averageWeaponHits,equivalentDamagePerAttack} from './enemyArmor';
import {resolveUnitModifiers,fixedHitDamage} from './statStacking';
import {calculateNativeCriticalExpectation} from './criticalCalculation';
import {incomingResponsePhases} from './damageResponses';
import {averageWeaponInterval} from './nativeWeaponCalculation';
import {enemyDebuffPhases} from './enemyDebuffPhases';

// SC2_FIXED_4096: native hit, sequential incoming responses, target armor,
// minimum damage and attack interval use fixed helpers. Critical expectation,
// exposure overlaps, fractional attack counts and equivalent-DPS conversion are
// analytical averages. No automatic title grant or individual upgrades inferred.
export function calculateHelperUnitDamage(unit,context,template,jewel) {
 const {profile,scenario}=context,count=Number(unit.count),model=template.helperModel;
 const fail=reason=>({entryId:unit.entryId,unitId:unit.unitId,name:template.name,count,status:'unavailable',reason,perUnitDps:null,fullDps:null});
 if(scenario.status!=='supported') return fail(scenario.reason);
 if(!Number.isInteger(count)||count<0) return fail('Invalid Helper count.');
 if(jewel.status!=='supported')return fail(jewel.reason);
 // SC2_FIXED_4096: the equip trigger accepts a selectable Roachling.
 // Only transferred Armor/LB and an explicit jewel rank enter this path.
 const transfer=hasTanzaniteTransfer(unit,context.jewels)
   ? nativePersonalApplications(null,unit,{transferred:true,overmindEnabled:false}) : null;
 if(transfer && !transfer.valid)return fail(transfer.reason);
 const appliedStats=resolveUnitModifiers(profile,scenario,[
   ...jewel.statApplications,...(transfer?.applications ?? []),
   ...(jewel.effectiveRank ? nativeRankApplications(jewel.effectiveRank) : []),
 ]);
 const factors=appliedStats.damage.Ranged;
 const hitDamage=fixedHitDamage(model.baseDamage,factors);
 const interval=averageWeaponInterval(unit.unitId,model,appliedStats,context.godOfTimeFactor);
 if(!Number.isFinite(interval)||interval<=0) return fail('Helper attack interval is outside the supported range.');
 const critical=calculateNativeCriticalExpectation(profile.combatStats.stats,scenario.torment.critDamageReduction,'Ranged', appliedStats.damage.NoProc.additive);
 const debuffs=enemyDebuffPhases(context.enemyDebuffs);
 const hitWork=basePhases=>averageWeaponHits(hitDamage,model.armorReduction,scenario,
  incomingResponsePhases(scenario,debuffs,basePhases),critical,model.minimumDamage);
 const {healthRate:healthHit,shieldRate:shieldHit,attacks:attacksPerKill}=hitWork();
 const firstBatchAttacks=scenario.firstBatchHitResponsePhases ? hitWork(scenario.firstBatchHitResponsePhases).attacks : undefined;
 const direct=equivalentDamagePerAttack(scenario,attacksPerKill,firstBatchAttacks);
 const perUnitDps=direct/interval;
 if(!Number.isFinite(perUnitDps)||perUnitDps<0) return fail('Helper damage exceeds the supported range.');
 const multiTargetRaw=multiTargetHits(context.multiTarget,'Ranged',hitDamage,model.armorReduction,1/interval);
 return {entryId:unit.entryId,unitId:unit.unitId,name:template.name,count,status:'supported',reason:template.calculationReason,perUnitDps,fullDps:perUnitDps*count,multiTargetRaw,
  details:{nativeWeapon:true,weaponWork:{rawHit:hitDamage,direct,splash:0,hits:1,seconds:interval,adjustment:1,share:1,dps:perUnitDps,
   lifeArmor:scenario.effectiveArmor,shieldArmor:scenario.effectiveShieldArmor,armorReduction:model.armorReduction},damageKind:'Ranged',grade:'No race scaling',gradedBase:model.baseDamage,effectiveRank:jewel.effectiveRank ?? 'Unranked',provisionalRank:false,
   effectiveAD:(factors.additive-1)*100,adFactor:factors.additive,fdFactor:factors.total,hitDamage,expectedHitDamage:hitDamage,
   baseInterval:model.basePeriodTicks/16,interval,attacks:1,critical,penetrationFactor:1,damageAdjustment:1,countBonus:0,
   appliedStats,jewelStats:jewel.stats,speedMultiplier:appliedStats.attackRate,helper:{healthHit,shieldHit,attacksPerKill,description:template.calculationReason}}};
}
