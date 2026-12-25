import {primaryActivity} from './abilityActivity';
import models from '../../data/euna/calculator/quantumRayModels.json';
import {catalogFixed} from './statStacking';
import {fixedMultiply,toNumber} from './fixedPoint';
const model=models[0];
export const DEFAULT_QUANTUM_CAST_FLOOR=model.defaultCastFloorSeconds;
// SC2_FIXED_4096: each native global phase period/count multiplies and sums
// on the fixed grid. Source clock/regeneration also use fixed helpers. Cast
// intervals and ordinary-attack time shares are wide averages. The editable
// .4375 floor is an observed saturated cadence, not a native timer rule.
export function quantumRayTiming(unit,time,regen) {
 const floor=unit.quantumCastFloorSeconds ?? DEFAULT_QUANTUM_CAST_FLOOR;
 const override=unit.quantumChannelPercent ?? null;
 if(!Number.isFinite(floor)||floor<0||floor>10||override!==null&&(!Number.isFinite(override)||override<0||override>100))return {valid:false};
 const channelSeconds=toNumber(model.channelPhases.reduce((sum,phase)=>sum+fixedMultiply(catalogFixed(phase.periods),catalogFixed(phase.period)),0n));
 const minimumInterval=Math.max(channelSeconds,floor);
 const cooldownSeconds=time>0 ? model.minimumLocalInterval/time : Infinity;
 const interval=time>0&&regen>0 ? Math.max(model.energyCost/regen,cooldownSeconds,minimumInterval) : Infinity;
 const automaticPercent=Number.isFinite(interval) ? Math.min(100,100*channelSeconds/interval) : 0;
 const channelPercent=Number.isFinite(interval) ? override ?? automaticPercent : 0;
 return {valid:true,interval,channelSeconds,cooldownSeconds,castFloorSeconds:floor,minimumInterval,automaticPercent,channelPercent,manual:override!==null};
}
export const quantumPrimaryActivity=primaryActivity(model,quantumRayTiming,'channelPercent');
