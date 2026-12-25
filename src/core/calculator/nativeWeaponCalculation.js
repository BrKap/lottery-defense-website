import profiles from '../../data/euna/calculator/weaponTiming.json';
import {meanWeaponInterval} from './damageKernel.js';
import {energyWithRefill} from './energyRefill';
import { fromDecimal, fixedMultiply, toNumber, mul, div, ceilDiv } from './fixedPoint';

// SC2_FIXED_4096: native sampled upgrade series verify nearest catalog factor
// conversion and per-level truncation. Baseline 20 is the calculator's assumed
// purchased upgrade level; 21 is the recorded catalog maximum.
export function nativeWeaponGrade(model, stats) {
  // SC2_FIXED_4096: ordered research tracks apply to the same native Amount.
  // Each track has its own 21-level cap; truncate after EVERY multiplication.
  const tracks=model.upgradeTracks ?? [{id:model.upgradeTrack,stat:model.upgradeStat,factor:model.upgradeFactor}];
  const grades=[];
  let damage=fromDecimal(model.baseDamage);
  for(const track of tracks) {
    const extra=Number(stats[track.stat] ?? 0);
    if(!Number.isInteger(extra) || extra<0) return null;
    const grade=Math.min(21,20+extra);
    const factor=fromDecimal(track.factor,'nearest-half-away');
    for(let level=0;level<grade;level++) damage=fixedMultiply(damage,factor,'truncate-toward-zero');
    grades.push({id:track.id,stat:track.stat,grade});
  }
  const gradedBase=toNumber(damage);
  return {grade:grades.reduce((sum,track)=>sum+track.grade,0),gradedBase,gradeMultiplier:gradedBase/model.baseDamage,
    ...(model.upgradeTracks ? {tracks:grades} : {})};
}

// SC2_FIXED_4096: native period getters use simulation ticks (16/second).
// Divide on that fixed grid before converting to seconds. God of Time's
// averaged factor remains a compatibility input, quantized at this boundary.
export function nativeWeaponInterval(model, attackRate, godOfTimeFactor = 1) {
  if (model.channel?.worldTimed) return model.baseInterval;
  if (!(attackRate > 0)) return Infinity;
  return div(mul(model.basePeriodTicks, godOfTimeFactor), attackRate) / 16;
}

// SC2_FIXED_4096: match statStacking's pre-clock fixed product. Apply
// God of Time to the clock once. Alternate weapons and unmeasured child
// attacks retain their native period. Ability cycles are resolved separately.
export function averageWeaponInterval(id,model,stats,godOfTimeFactor=1,report) {
  const profile=profiles[id];
  if(!profile || (profile[0]!==model.weapon && id!=='helper-roachling')) {
    const rate=model.channel?.ignoreAttackSpeed ? stats.timeScale : stats.attackRate;
    return nativeWeaponInterval(model,rate,godOfTimeFactor);
  }
  const speed=mul(stats.attackSpeedFactor,stats.attackMultiplier);
  const clock=godOfTimeFactor===1 ? stats.timeScale : div(stats.timeScale,godOfTimeFactor);
  // Raynor and the Monolith already receive their permanent behaviors
  // from statStacking. Their WaveLab effective periods include those buffs.
  const timing=model.inherentBehaviorIds?.length
    ? [profile[0],profile[1],model.basePeriodTicks,...profile.slice(3)] : profile;
  if(report) {
    const [,kind,period,min,max]=timing;
    Object.assign(report,{kind,period,min,max,speed,clock,packets:model.attacks ?? 1});
  }
  return meanWeaponInterval(timing,speed,clock,model.attacks ?? 1);
}

// SC2_FIXED_4096: native levels 1/5/11 verify summing a separately quantized
// catalog .05 for each level, rather than quantizing the combined percentage.
// Level counts are integers, capped at the audited catalog maximum.
export function nativeVeterancy(model, requestedLevel) {
  if (!model?.veterancy) return null;
  if (!Number.isSafeInteger(requestedLevel) || requestedLevel < 0) return { valid: false };
  const level=Math.min(requestedLevel,model.veterancy.maxLevel);
  const fraction=toNumber(fromDecimal(model.veterancy.damageFractionPerLevel,'nearest-half-away'));
  return {valid:true,requestedLevel,level,maxLevel:model.veterancy.maxLevel,damageBonusPercent:fraction*level*100,
    application:{fields:Object.fromEntries(['Melee','Ranged','Splash','Spell'].map(kind=>[`DamageDealtFraction/${kind}`,model.veterancy.damageFractionPerLevel])),count:level,source:'Native veterancy',evidence:'native-level-probe'}};
}


// SC2_FIXED_4096: sample coordinates are fixed inputs. Interpolation of
// measured cast shares is analytical and clamps outside tested coordinates.
function interpolateSamples(rows,key,x,project) {
  if(x<=rows[0][key])return project(rows[0]);
  for(let i=1;i<rows.length;i++){
    const high=rows[i],low=rows[i-1];
    if(x===high[key])return project(high);
    if(x<high[key]){
      const weight=(x-low[key])/(high[key]-low[key]);
      return project(low)*(1-weight)+project(high)*weight;
    }
  }
  return project(rows.at(-1));
}

// SC2_FIXED_4096: native 0.5/1/1.3/2 time-rate controls verify scaled finish,
// unscaled channel, and one polling tick. Engine operands use fixed helpers;
// finish timers round up to 16-Hz ticks. NA 23.5 energy-limited controls
// use average spending. Initial energy, interruptions and travel are excluded.
export function nativeAbilityInterval(model, modifiers, godOfTimeFactor = 1, efficiencyPercent = null) {
  const cycle=model.abilityCycle;
  const time=div(modifiers.timeScale,godOfTimeFactor);
  if (!(time>0)) return null;
  // SC2_FIXED_4096: Raven's local/world regeneration uses fixed operands.
  // The energy-bound mean is analytical: a 100-energy pool buffers fractional
  // acquisition scans. NA 23.5 saturated controls measured an eight-tick
  // minimum at half, normal and double time. Initial energy and travel are excluded.
  if(cycle.kind==='energy-autocast') {
    const localRegen=Math.max(0,cycle.baseEnergyRegen+modifiers.energyRegenBonus);
    const regen=energyWithRefill(mul(localRegen,time),modifiers);
    return {interval:regen>0 ? Math.max(cycle.acquisitionTicks/16,cycle.energyCost/regen) : Infinity,
      timeScale:time,localEnergyRegen:localRegen,energyRegen:regen,energyStarved:regen<=0,
      model:'energy-bound-autocast-average',description:model.description};
  }
  // SC2_FIXED_4096: Repel empties a ten-energy pool. Measure how often
  // the autocast uses the earliest possible whole-tick refill. Interpolate
  // that share over the NA 23.5 group trials, independently of initial energy.
  if (cycle.kind==='empirical-energy') {
    if(efficiencyPercent!==null && (!Number.isFinite(efficiencyPercent) || efficiencyPercent<0 || efficiencyPercent>100)) return null;
    const localRegen=Math.max(0,cycle.baseEnergyRegen+modifiers.energyRegenBonus);
    const native=energyWithRefill(mul(localRegen,time));
    const regen=native+(modifiers.worldEnergyRefill ?? 0);
    const capacity=cycle.energyCost*16;
    const refillTicks=supply=>Math.max(1,Math.ceil(capacity/supply));
    const readyShare=row=>interpolateSamples(row.samples,'worldRegen',native,
      point=>point.gaps*refillTicks(point.worldRegen)/point.ticks);
    const automatic=efficiencyPercent===null;
    const share=automatic ? interpolateSamples(cycle.clockSamples,'timeScale',time,readyShare) : 1;
    // External pulses are a wide average. Apply the same observed fraction
    // of ready casts to extra supply without treating it as a native clock.
    const nativeRate=native>0 ? 16/refillTicks(native) : 0;
    const available=Math.min(capacity,regen);
    const rate=automatic ? share*Math.min(16,nativeRate+(regen-native)/cycle.energyCost)
      : available/cycle.energyCost*efficiencyPercent/100;
    return {interval:rate>0 ? 1/rate : Infinity,timeScale:time,energyRegen:regen,localEnergyRegen:localRegen,
      efficiencyPercent:efficiencyPercent ?? (regen>0 ? rate*cycle.energyCost/regen*100 : 0),
      efficiencyMode:automatic ? 'native-benchmark-average' : 'manual',
      energyStarved:regen<=0,inactive:rate<=0,model:'empirical-autocast-average',description:model.description};
  }

  // SC2_FIXED_4096: fixed local durations and clock, integer preparation
  // ticks. Keep the fractional cooldown as an analytical weight. Snap
  // each possible total separately to the next eight-tick acquisition.
  if (cycle.kind==='cooldown-preparation') {
    const cooldownTicks=mul(cycle.cooldown,16)/time;
    const preparationTicks=Math.ceil(ceilDiv(mul(cycle.preparation,16),time));
    const lower=Math.floor(cooldownTicks),fraction=cooldownTicks-lower;
    const scan=cycle.acquisitionTicks;
    const snap=ticks=>Math.ceil((ticks+preparationTicks)/scan)*scan;
    const ticks=snap(lower)+(snap(lower+1)-snap(lower))*fraction;
    return {interval:ticks/16,timeScale:time,cooldownTicks,preparationTicks,acquisitionTicks:scan,model:'average-autocast-scans',description:model.description};
  }
  const regen=energyWithRefill(mul(Math.max(0,cycle.baseEnergyRegen+modifiers.energyRegenBonus),time),modifiers);
  // SC2_FIXED_4096: round the scaled finish upward at the tick boundary.
  // The poll belongs to casting. The 100-energy pool retains surplus across
  // casts, so use the wide energy mean after resolving fixed per-tick gains.
  const finishTicks=Math.ceil(ceilDiv(mul(cycle.scaledFinish,16),time));
  const castingTicks=finishTicks+mul(cycle.unscaledChannel,16);
  const minimumInterval=(castingTicks+cycle.pollTicks)/16;
  const energyTicks=regen>0 ? mul(cycle.energyCost,16)/regen : Infinity;
  return {interval:Math.max(minimumInterval,energyTicks/16),minimumInterval,
    timeScale:time,energyRegen:regen,castingTicks,energyTicks,energyStarved:regen<=0,
    model:'sustained-cast-average'};
}

// SC2_FIXED_4096: separate native damage effects receive their own per-level
// upgrade rounding. A splash effect is not a ratio of the upgraded direct hit.
export function nativeAreaModel(model, stats) {
  if (!model?.splashRings?.some(ring=>ring.baseDamage!==undefined)) return model;
  return {...model,splashRings:model.splashRings.map(ring=>ring.baseDamage===undefined ? ring :
    {...ring,gradedBase:nativeWeaponGrade({...model,baseDamage:ring.baseDamage},stats).gradedBase})};
}
