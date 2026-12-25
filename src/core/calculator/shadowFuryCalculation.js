import {energyWithRefill} from './energyRefill';
import models from '../../data/euna/calculator/shadowFuryModels.json';
import {add,mul,div,toNumber} from './fixedPoint';
import {catalogFixed} from './statStacking';
import {isAbilityEnabled} from './abilitySettings';
const model=models[0];
export const DEFAULT_SHADOW_FURY_CAST_FLOOR=model.defaultCastFloorLocalSeconds;
export const SHADOW_FURY_ASSUMPTION=model.description;
// SC2_FIXED_4096: native channel durations are catalog-fixed and summed with the
// fixed helper. Resolved clock/regen use fixed arithmetic before averaging.
// Availability, the editable observed 2.125-local-second floor, seven-strike
// saturated rate, pulse interpolation and time shares are wide averages. Native
// fixtures show eight isolated strikes but seven between rapid recasts; neither
// eight per energy spend nor eight per nearby target is a valid saturated model.
export function shadowFuryTiming(unit,time,regen) {
 const availabilityPercent=unit.shadowFuryAvailabilityPercent ?? 0;
 const castFloorLocalSeconds=unit.shadowFuryCastFloorLocalSeconds ?? DEFAULT_SHADOW_FURY_CAST_FLOOR;
 const override=unit.shadowFuryOrdinaryLossPercent ?? null;
 if(!Number.isFinite(availabilityPercent)||availabilityPercent<0||availabilityPercent>100||!Number.isFinite(castFloorLocalSeconds)||castFloorLocalSeconds<.0625||castFloorLocalSeconds>10||override!==null&&(!Number.isFinite(override)||override<0||override>100))return {valid:false};
 const castFloorSeconds=time>0 ? castFloorLocalSeconds/time : Infinity;
 const channelSeconds=time>0 ? toNumber(catalogFixed(model.durationLocal)+catalogFixed(model.finalDelayLocal))/time : Infinity;
 const castInterval=time>0&&regen>0 ? Math.max(model.energyCost/regen,castFloorSeconds) : Infinity;
 const available=availabilityPercent>0&&Number.isFinite(castInterval);
 const interval=available ? castInterval/(availabilityPercent/100) : Infinity;
 const strikeRateCap=time>0 ? model.saturatedStrikes/model.defaultCastFloorLocalSeconds*time : 0;
 const effectivePulses=available ? Math.min(model.pulses,strikeRateCap*castInterval) : 0;
 const automaticPercent=available ? Math.min(100,100*channelSeconds/castInterval)*availabilityPercent/100 : 0;
 const ordinaryLossPercent=available ? override ?? automaticPercent : 0;
 return {valid:true,interval,castInterval,castFloorSeconds,castFloorLocalSeconds,channelSeconds,availabilityPercent,effectivePulses,strikeRateCap,automaticPercent,ordinaryLossPercent,manual:override!==null};
}
export function shadowFuryPrimaryActivity(unit,settings,applied,godOfTimeFactor=1,groundAvailability=1) {
 if(unit.unitId!==model.unitId)return null;
 const time=div(applied.timeScale,godOfTimeFactor),regen=energyWithRefill(Math.max(0,mul(add(model.baseEnergyRegen,applied.energyRegenBonus),time)),applied);
 const timing=shadowFuryTiming(unit,time,regen);if(!timing.valid)return timing;
 const enabled=isAbilityEnabled(settings,model.id);
 const ordinaryLossPercent=timing.ordinaryLossPercent*groundAvailability;
 const loss=enabled ? ordinaryLossPercent/100 : 0;
 return {...timing,ordinaryLossPercent,abilityId:model.id,name:model.name,enabled,activeFraction:1-loss,lossFraction:loss};
}
