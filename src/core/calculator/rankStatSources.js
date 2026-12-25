import { behavior } from './statStacking';

// SC2_FIXED_4096: use the catalog behavior rather than combining a rank's
// displayed percentage with other unit AD before quantization. Native catalog
// fractions round independently; the resolver preserves stack caps and order.
// The display summaries below are percentages, not fixed damage operands.
export const NATIVE_RANK_BONUSES = {
  D: { ad: -10, as: 0, behaviorId: 'DamageDouble222233' },
  C: { ad: -5, as: 0, behaviorId: 'DamageDouble2222332' },
  B: { ad: 0, as: 0, behaviorId: null },
  A: { ad: 5, as: 0, behaviorId: 'DamageDouble222233222' },
  S: { ad: 10, as: 0, behaviorId: 'DamageDouble2222332222' },
  SS: { ad: 20, as: 0, behaviorId: 'DamageDouble22223322222' },
  SSS: { ad: 30, as: 0, behaviorId: 'DamageDouble222233222222' },
  X: { ad: 40, as: 0, behaviorId: 'DamageDouble2222332222222' },
  XD: { ad: 50, as: 0, behaviorId: 'DamageDouble22223322222222' },
  SXD: { ad: 50, as: 20, behaviorId: 'DamageDouble222233222222222' },
  RXD: { ad: 100, as: 50, behaviorId: 'DamageDouble2222332222222222' },
};

export function nativeRankApplications(rankName) {
  const rank = NATIVE_RANK_BONUSES[rankName];
  if (!rank) throw new RangeError(`Unknown native rank: ${rankName}`);
  return rank.behaviorId ? [behavior(rank.behaviorId, 1, `Native ${rankName} rank`)] : [];
}
