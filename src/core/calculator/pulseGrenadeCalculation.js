import models from '../../data/euna/calculator/pulseGrenadeModels.json';
import {energyWithRefill} from './energyRefill';
import {isAbilityEnabled} from './abilitySettings';
import {add, div, mul} from './fixedPoint';

const [model] = models;
// The matched windows lost nine ordinary hits across seven grenade casts.
// Oracle sends two hits per measured local cycle.
export const ORACLE_HITS_LOST_PER_GRENADE = 9 / 7;

// SC2_FIXED_4096: resolve the same local clock and regeneration as the
// secondary spell. Cast cadence and attack time lost are analytical averages.
export function pulseGrenadePrimaryLoss(unit, settings, applied, godOfTimeFactor, oracleWorldInterval) {
  if (unit.unitId !== model.unitId || !isAbilityEnabled(settings,model.id)) return 0;
  const clock = div(applied.timeScale,godOfTimeFactor);
  if (!(clock > 0)) return 0;
  const worldRegen = energyWithRefill(Math.max(0,mul(add(model.baseEnergyRegen,applied.energyRegenBonus),clock)),applied);
  const castsPerSecond = Math.min(worldRegen / model.energyCost, clock / model.minimumLocalInterval);
  const worldLossPerCast = ORACLE_HITS_LOST_PER_GRENADE * oracleWorldInterval / 2;
  return Math.min(1, castsPerSecond * worldLossPerCast);
}
