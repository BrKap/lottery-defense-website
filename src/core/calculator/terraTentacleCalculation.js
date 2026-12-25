import {primaryActivity} from './abilityActivity';
import models from '../../data/euna/calculator/terraTentacleModels.json';
import {catalogFixed} from './statStacking';
import {fixedMultiply,toNumber} from './fixedPoint';
const model=models[0];
export const DEFAULT_TERRA_CAST_OVERHEAD=model.defaultCastOverheadSeconds;
// SC2_FIXED_4096: catalog periods/count multiply on the fixed grid, and source
// clock/regeneration resolve through fixed helpers. World-time acquisition,
// expected cast interval and attack-time shares are statistical means. The
// editable .125 overhead approximates native saturated traces, not a timer law.
export function terraTentacleTiming(unit,time,regen) {
 const overhead=unit.terraCastOverheadSeconds ?? DEFAULT_TERRA_CAST_OVERHEAD;
 const override=unit.terraChannelPercent ?? null;
 if(!Number.isFinite(overhead)||overhead<0||overhead>10||override!==null&&(!Number.isFinite(override)||override<0||override>100))return {valid:false};
 const channelLocalSeconds=toNumber(fixedMultiply(catalogFixed(model.channelPeriods),catalogFixed(model.channelPeriod)));
 const channelSeconds=time>0 ? channelLocalSeconds/time : Infinity;
 const minimumInterval=channelSeconds+overhead;
 const interval=time>0&&regen>0 ? Math.max(model.energyCost/regen,minimumInterval) : Infinity;
 const automaticPercent=Number.isFinite(interval) ? Math.min(100,100*channelSeconds/interval) : 0;
 const channelPercent=Number.isFinite(interval) ? override ?? automaticPercent : 0;
 return {valid:true,interval,channelLocalSeconds,channelSeconds,overheadSeconds:overhead,minimumInterval,automaticPercent,channelPercent,manual:override!==null};
}
export const terraPrimaryActivity=primaryActivity(model,terraTentacleTiming,'channelPercent');
