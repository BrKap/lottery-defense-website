import {energyWithRefill} from './energyRefill';
import models from '../../data/euna/calculator/talandarWhirlwindModels.json';
import {add,mul,div,toNumber} from './fixedPoint';
import {catalogFixed} from './statStacking';
import {isAbilityEnabled} from './abilitySettings';
import {expectedCappedTargets} from './areaDamageCalculation';
const model=models[0];
// SC2_FIXED_4096: native duration and source clock/regen use fixed helpers.
// Continuous pulse-cycle and attack-time shares are wide sustained means.
// Saturated native controls retain one pulse train when repeated casts refresh
// the buff; six new overlapping pulses per energy spend would overcount damage.
export function whirlwindTiming(time,regen) {
 const duration=time>0 ? toNumber(catalogFixed(model.durationLocal))/time : Infinity;
 const interval=time>0&&regen>0 ? Math.max(duration,model.energyCost/regen) : Infinity;
 const loss=Number.isFinite(interval) ? Math.min(1,duration/interval) : 0;
 return {valid:true,interval,channelSeconds:duration,channelPercent:100*loss,lossFraction:loss,activeFraction:1-loss};
}
// A nearby pair requires at least two eligible ground enemies in the lane.
// Use the lane's concurrent population as an upper bound without simulating
// distance to Talandar. The difference of capped means is the probability
// of reaching the last slot in the cap, with fractional populations mixed.
export function whirlwindTargetAvailability({scenario,areaEstimate,liftTargeting}={}) {
 const enemies=scenario?.enemy?.count;
 if (!Number.isFinite(enemies)) return 1-(liftTargeting?.groundUnavailable ?? 0);
 const population=Math.max(0,Math.min(enemies,areaEstimate?.averageAlive ?? enemies));
 const groundShare=1-(liftTargeting?.airborneFraction ?? 0);
 const minimum=model.minimumGroundTargets;
 return Math.max(0,expectedCappedTargets(population,groundShare,minimum)-
  expectedCappedTargets(population,groundShare,minimum-1));
}

export function whirlwindPrimaryActivity(unit,settings,applied,godOfTimeFactor=1,targetContext) {
 if(unit.unitId!==model.unitId)return null;
 const time=div(applied.timeScale,godOfTimeFactor);
 const regen=energyWithRefill(Math.max(0,mul(add(model.baseEnergyRegen,applied.energyRegenBonus),time)),applied);
 const timing=whirlwindTiming(time,regen),enabled=isAbilityEnabled(settings,model.id);
 const targetAvailability=whirlwindTargetAvailability(targetContext);
 const lossFraction=enabled ? timing.lossFraction*targetAvailability : 0;
 return {...timing,abilityId:model.id,name:model.name,enabled,targetAvailability,channelPercent:100*lossFraction,activeFraction:1-lossFraction,lossFraction};
}
