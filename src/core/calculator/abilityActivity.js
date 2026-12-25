import {energyWithRefill} from './energyRefill';
import {add,mul,div} from './fixedPoint';
import {isAbilityEnabled} from './abilitySettings';

// SC2_FIXED_4096: resolve the unit clock and energy income before
// estimating the share of ordinary attacks displaced by an ability.
export function primaryActivity(model, timing, lossField) {
  return (unit,settings,applied,godOfTimeFactor=1)=>{
    if(unit.unitId!==model.unitId) return null;
    const time=div(applied.timeScale,godOfTimeFactor);
    const regen=energyWithRefill(Math.max(0,mul(add(model.baseEnergyRegen,applied.energyRegenBonus),time)),applied);
    const result=timing(unit,time,regen);
    if(!result.valid) return result;
    const enabled=isAbilityEnabled(settings,model.id);
    const loss=enabled ? result[lossField]/100 : 0;
    return {...result,energyCost:model.energyCost,regen,abilityId:model.id,name:model.name,enabled,activeFraction:1-loss,lossFraction:loss};
  };
}

// SC2_FIXED_4096: these casts use measured world-time floors and
// editable attack losses. Both are continuous estimates.
export function energyCast(model, prefix) {
  const floorField=prefix+'CastFloorSeconds';
  const lossField=prefix+'OrdinaryLossPercent';
  return (unit,time,regen)=>{
    const castFloorSeconds=unit[floorField] ?? model.defaultCastFloorSeconds;
    const loss=unit[lossField] ?? 0;
    if(!Number.isFinite(castFloorSeconds)||castFloorSeconds<0||castFloorSeconds>10||
       !Number.isFinite(loss)||loss<0||loss>100) return {valid:false};
    const interval=time>0&&regen>0 ? Math.max(model.energyCost/regen,castFloorSeconds) : Infinity;
    return {valid:true,interval,castFloorSeconds,ordinaryLossPercent:Number.isFinite(interval) ? loss : 0};
  };
}
