import model from '../../data/euna/calculator/healingShrineModel.json';
import {isAbilityEnabled} from './abilitySettings';
import {resolveUnitModifiers} from './statStacking';
import {mul} from './fixedPoint';

export const HEALING_SHRINE_ID = model.id;
export const healingShrineCapacity = unitId => model.recipientCapacity[unitId] ?? 0;

// SC2_FIXED_4096: each pulse uses the verified 819/4096 capacity product.
// Cooldown and useful energy are sustained world-time averages.
export function calculateHealingShrinePlan(profile, units, settings, scenario) {
  const enabled = isAbilityEnabled(settings, model.id) &&
    units.some(unit => unit.unitId === model.sourceUnitId && Number(unit.count) > 0);
  const assignment = settings.buffAssignments?.[model.id] ?? {};
  const selected = units.filter(unit => Number(unit.count) > 0 && healingShrineCapacity(unit.unitId) > 0 &&
    (assignment.targets === undefined || assignment.targets === 'all' || assignment.targets.includes(unit.entryId)));
  const usefulPercent = assignment.uptimeMode === 'manual'
    ? Math.max(0, Math.min(100, Number(assignment.uptimePercent) || 0))
    : 100;
  const timeScale = enabled && selected.length ? resolveUnitModifiers(profile, scenario).timeScale : 0;
  const interval = timeScale > 0 ? Math.max(.0625, model.cooldownLocalSeconds / timeScale) : Infinity;
  const refillByEntry = Object.fromEntries(selected.map(unit => [
    unit.entryId,
    mul(healingShrineCapacity(unit.unitId), model.pulseFractionUnits / 4096) / interval * usefulPercent / 100,
  ]));
  return {refillByEntry, enabled, interval, timeScale, usefulPercent};
}
