import {behavior} from './statStacking';

export const supportsPromotion = unitId => unitId === 'pride-of-augustgrad' || unitId === 'sky-fury';

const milestones = [
  [500, 'DamageDouble2522223'],
  [1000, 'DamageDouble22224323'],
  [2000, 'DamageDouble2222244'],
];

// SC2_FIXED_4096: kill comparisons are integer thresholds. Apply one native
// behavior at each earned milestone and let the fixed resolver stack its fields.
export function promotionStatApplications(unit) {
  const kills = Number(unit.promotionKills ?? 0);
  if (!supportsPromotion(unit.unitId) || !Number.isSafeInteger(kills)) return [];
  return milestones.filter(([threshold]) => kills >= threshold)
    .map(([threshold, behaviorId]) => behavior(behaviorId, 1, `Promotion at ${threshold} kills`));
}
