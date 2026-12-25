import {automaticSplashTargets} from './areaDamageCalculation';
import {calculateNativeCriticalExpectation,criticalBonusDamage} from './criticalCalculation';
import {incomingResponsePhases} from './damageResponses';
import {activeShield,armorForIncomingPhase,equivalentDamagePerAttack,nativeShieldPacket,nativeLifePacket,shieldBreakHit} from './enemyArmor';
import {enemyDebuffPhases} from './enemyDebuffPhases';
import {GRAVITON_PRISON_INCOMING_FRACTION} from './gravitonPrisonCalculation';
import {add,mul,sub,toNumber} from './fixedPoint';
import {catalogFixed,resolveStatApplications,scenarioApplications} from './statStacking';

const clampProbability=(threshold,sides)=>Math.max(0,Math.min(1,threshold/sides));
const prisonResponse=toNumber(catalogFixed(GRAVITON_PRISON_INCOMING_FRACTION));

// SC2_FIXED_4096: the closest second target can be lifted. Apply the
// catalog response to its hit; its lift and other exposure are wide means.
export function secondTargetPhases(phases,prisonFraction) {
  if (!prisonFraction) return phases;
  return phases.flatMap(phase=>[
    {...phase,weight:phase.weight*(1-prisonFraction)},
    {...phase,weight:phase.weight*prisonFraction,factors:[...phase.factors,prisonResponse]},
  ]).filter(phase=>phase.weight>0);
}

// SC2_FIXED_4096: MapScript adds the fixed .01 operand once per damage
// point. The rolls are integer thresholds and their probabilities stay wide.
export function createMultiTargetModel(stats,scenario,enemyDebuffs,prisonFraction=0,sourceFraction) {
  const damagePoints=Math.max(0,Math.floor(Number(stats.multiTargetDamage) || 0));
  if(!damagePoints || !(scenario.reducedHP+scenario.reducedShield>0))return null;
  // SC2_FIXED_4096: callers without a profile still inherit the catalog
  // NoProc source fraction, including standalone upgrade comparisons.
  sourceFraction ??= scenario.difficulty && scenario.torment
    ? resolveStatApplications(scenarioApplications(scenario)).damage.NoProc.additive : 1;
  const mtChance=clampProbability(200+2*Math.floor(Number(stats.multiTargetChance) || 0),1000);
  const mtCritChance=clampProbability(5*Math.floor(Number(stats.multiTargetMultiCrit) || 0),1000);
  const {criticalScalar,multiCriticalScalar}=calculateNativeCriticalExpectation(stats,scenario.torment.critDamageReduction);
  // CriticalP2 always enters its own nonfatal critical handler. Its trial
  // count has no additional trials derived from excess critical chance.
  const trials=Math.min(Number.MAX_SAFE_INTEGER,Math.max(0,Math.floor(Number(stats.multiTargetCriticalTrials ?? stats.multiCrit) || 0)));
  const bonusHitChance=clampProbability(2*(Number(stats.critChance) || 0),600);
  // SC2_FIXED_4096: CriticalP2 uses the same capped damage chain with
  // its own roll thresholds and separate packets, even in combined mode.
  const secondCritical={sourceFraction,criticalScalar,multiCriticalScalar,trials,pCrit:mtCritChance,
    pMultiCrit:bonusHitChance,averageMC:trials*bonusHitChance};
  const damageFraction=mul(damagePoints,toNumber(catalogFixed('0.01')));
  const debuffs=enemyDebuffPhases(enemyDebuffs);
  const primaryPhases=incomingResponsePhases(scenario,debuffs);
  const firstBatchPrimary=scenario.firstBatchHitResponsePhases
    ? incomingResponsePhases(scenario,debuffs,scenario.firstBatchHitResponsePhases) : null;
  const slots=new Map();
  const destinations=phases=>secondTargetPhases(phases,prisonFraction).map(({weight,factors})=>{
    const key=factors.join(',');
    if (!slots.has(key)) slots.set(key,slots.size);
    return {weight,factors,slot:slots.get(key)};
  });
  const responses=destinations(primaryPhases);
  const firstBatchResponses=firstBatchPrimary ? destinations(firstBatchPrimary) : null;
  const firstShare=scenario.firstBatchKillShare ?? 0;
  const mixSourceCohorts=(regular,firstBatch)=>firstShare>0 && firstBatch
    ? [...regular.map(phase=>({...phase,weight:phase.weight*(1-firstShare)})),
      ...firstBatch.map(phase=>({...phase,weight:phase.weight*firstShare}))]
    : regular;
  const primaryResponses=mixSourceCohorts(primaryPhases,firstBatchPrimary);
  // SC2_FIXED_4096: a ticking effect can be guaranteed on the source creep
  // without affecting the destination creep. Retain the fixed phase order and
  // cache only the guaranteed source phase sets, never their absorbed damage.
  const sourceResponseCache=new Map();
  const sourceResponses=guaranteedDebuff=>{
    if (!guaranteedDebuff) return primaryResponses;
    if (!sourceResponseCache.has(guaranteedDebuff)) {
      const active=enemyDebuffPhases(enemyDebuffs,guaranteedDebuff);
      sourceResponseCache.set(guaranteedDebuff,mixSourceCohorts(incomingResponsePhases(scenario,active),
        firstBatchPrimary ? incomingResponsePhases(scenario,active,scenario.firstBatchHitResponsePhases) : null));
    }
    return sourceResponseCache.get(guaranteedDebuff);
  };
  const targetTotal=scenario.reducedHP+scenario.reducedShield;
  const equivalentFactor=scenario.equivalentWorkPerKill/targetTotal;
  const cache=new Map();
  const damageOnSecondTarget=absorbed=>{
    if(!cache.has(absorbed)){
      // SC2_FIXED_4096: CriticalP2 and each subsequent CriticalP have their own source stage.
      const proc=mul(mul(absorbed,damageFraction),sourceFraction);
      // SC2_FIXED_4096: NoProc bypasses armor and each packet applies the
      // second target's fixed response independently. Only a nonfatal
      // CriticalP2 proc adds bonuses, all to the same target. Bound both
      // branches before mixing critical chance and incoming response phases.
      const hit=factors=>{
        // CriticalP2 bypasses armor. Its own absorbed value includes
        // mitigation credit and can exceed the original proc on an
        // amplified target or when minimum damage applies.
        const shields=activeShield(scenario.reducedShield);
        const target=shields>0 ? nativeShieldPacket(proc,factors,0,1,'flat') : nativeLifePacket(proc,factors,0,1,'flat');
        const amount=target.dealt;
        if(amount>=targetTotal)return targetTotal;
        if (!mtCritChance) return amount;
        const operand=target.absorbed ?? add(amount,target.credit);
        const bonus=criticalBonusDamage(operand,factors,secondCritical,targetTotal-amount,shields-amount);
        return (amount+bonus);
      };
      // Armor-only variants share the same NoProc hit. Preserve every
      // response weight and the original order of floating-point additions.
      const values=[];
      const average=phases=>proc>0 ? phases.reduce((sum,{weight,factors,slot})=>
        sum+weight*(values[slot] ??= hit(factors)),0) : 0;
      const damage=average(responses);
      const equivalent=firstBatchResponses
        ? equivalentDamagePerAttack(scenario,targetTotal/damage,targetTotal/average(firstBatchResponses))
        : damage*equivalentFactor;
      cache.set(absorbed,equivalent*mtChance);
    }
    return cache.get(absorbed);
  };
  return {scenario,damageFraction,mtChance,mtCritChance,damageOnSecondTarget,sourceResponses};
}

export {shieldBreakHit as multiTargetShieldBreak} from './enemyArmor';

export function multiTargetHits(model,damageKind,damage,armorReduction,hitsPerSecond,sourcePrisonFraction=0,guaranteedSourceDebuff=null) {
  if(!model || damageKind!=='Ranged' || !(damage>0) || !(hitsPerSecond>0))return 0;
  const {scenario,damageOnSecondTarget}=model;
  const {reducedHP:life,effectiveArmor,effectiveShieldArmor}=scenario;
  const shield=activeShield(scenario.reducedShield);
  const {lifeArmorFormula,shieldArmorFormula}=scenario.enemy ?? {};
  if (shield<=0 && life<=0) return 0;

  // SC2_FIXED_4096: compute one native shield break for each incoming phase.
  // Count the surrounding hits as per-weapon expected work. Phase weights
  // remain wide and assume a full-health creep under that phase. Critical
  // spill, mixed weapon sequences and exact target lifetimes remain averaged.
  const procFromSource=phase=>{
    const {factors}=phase;
    const lifeArmor=armorForIncomingPhase(effectiveArmor,phase,scenario.corrosiveStacksAtImpact);
    const health=nativeLifePacket(damage,factors,lifeArmor,armorReduction,lifeArmorFormula);
    const lifeAbsorbed=remaining=>add(Math.min(remaining,health.dealt),health.credit);
    if (shield<=0) return damageOnSecondTarget(lifeAbsorbed(life));
    const shieldArmor=armorForIncomingPhase(effectiveShieldArmor,phase,scenario.corrosiveStacksAtImpact);
    const {absorbed:shieldHit,dealt:shieldDamage}=nativeShieldPacket(damage,factors,shieldArmor,armorReduction,shieldArmorFormula);
    if (life<=0) return damageOnSecondTarget(shieldBreakHit(
      shieldHit,shieldDamage,shield,0,lifeArmor,armorReduction,lifeArmorFormula).absorbed);
    const hitsBeforeBreak=Math.floor((shield-1)/shieldDamage);
    const lastShield=sub(shield,mul(shieldDamage,hitsBeforeBreak));
    const boundary=shieldBreakHit(shieldHit,shieldDamage,lastShield,life,lifeArmor,armorReduction,lifeArmorFormula);
    const remainingLife=sub(life,boundary.lifeLoss);
    if (remainingLife>0 && !health.dealt) return damageOnSecondTarget(lifeAbsorbed(remainingLife));
    const lifeHits=remainingLife>0 ? remainingLife/health.dealt : 0;
    const procDamage=hitsBeforeBreak*damageOnSecondTarget(shieldHit)+damageOnSecondTarget(boundary.absorbed)
      +lifeHits*damageOnSecondTarget(lifeAbsorbed(remainingLife));
    return procDamage/(hitsBeforeBreak+1+lifeHits);
  };
  // SC2_FIXED_4096: source Prison changes the absorbed operand before the
  // separate destination response. Their contact shares are analytical.
  const average=model.sourceResponses(guaranteedSourceDebuff).reduce((sum,phase)=>{
    const ordinary=sourcePrisonFraction<1 ? procFromSource(phase) : 0;
    const imprisoned=sourcePrisonFraction>0 ? procFromSource({...phase,factors:[...phase.factors,prisonResponse]}) : 0;
    return sum+phase.weight*(ordinary*(1-sourcePrisonFraction)+imprisoned*sourcePrisonFraction);
  },0);
  return average*hitsPerSecond;
}

const nearestTargetSearch={splashRings:[{radius:6,maxExtraTargets:1}]};
export function multiTargetCoverage(areaEstimate) {
  return automaticSplashTargets(nearestTargetSearch,areaEstimate)?.[0] ?? 0;
}
