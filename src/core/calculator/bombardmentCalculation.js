import models from '../../data/euna/calculator/bombardmentModels.json';
import {add, div, mul, ceilDiv} from './fixedPoint';
import {energyWithRefill} from './energyRefill';
import {isAbilityEnabled} from './abilitySettings';

const model = models[0];

// SC2_FIXED_4096: use fixed source clock and regeneration. The observed
// saturated intervals fit ceil(local occupied time in ticks) + one tick at
// normal and HoF clocks. This timing rule remains an estimate at other clocks.
// Time share is a wide mean, with .875 local seconds lost per cast calibrated
// against matched firing windows.
export function bombardmentTiming(time, worldRegen) {
  const floor = time > 0
    ? add(Math.ceil(ceilDiv(mul(model.localOccupiedSeconds, 16), time)) / 16, model.globalReacquisitionTicks / 16)
    : Infinity;
  const interval = worldRegen > 0 ? Math.max(model.energyCost / worldRegen, floor) : Infinity;
  const lossFraction = Number.isFinite(interval) ? Math.min(1, (model.localOccupiedSeconds / time) / interval) : 0;
  return {valid:true, interval, floor, lossFraction};
}

export function bombardmentPrimaryActivity(unit, settings, applied, godOfTimeFactor=1) {
  if (unit.unitId !== model.unitId) return null;
  const time = div(applied.timeScale, godOfTimeFactor);
  const localRegen = Math.max(0, add(model.baseEnergyRegen, applied.energyRegenBonus));
  const timing = bombardmentTiming(time, energyWithRefill(mul(localRegen,time),applied));
  const enabled = isAbilityEnabled(settings, model.id);
  const lossFraction = enabled ? timing.lossFraction : 0;
  return {...timing, abilityId:model.id, name:model.name, enabled, lossFraction, activeFraction:1-lossFraction};
}
