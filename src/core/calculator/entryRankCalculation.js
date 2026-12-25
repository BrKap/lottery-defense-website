// SC2_FIXED_4096: source RandomInt bounds and outcome counts are integers.
// Probabilities are analytical weights; each recipient's fixed hit and interval
// must be calculated separately before averaging, never from averaged bonuses.
// cache6 gt_F57FC191UO7Vc00 first checks the GP XD roll. Only failed
// XD outcomes proceed to the independent Basic Rank roll.
export function entryRankDistribution(basicRankLevel = 0, gp = 0) {
  if (!Number.isInteger(basicRankLevel) || basicRankLevel < 0 || basicRankLevel > 4) return null;
  if (!Number.isInteger(gp) || gp < 0) return null;
  const [low, high] = [[1,100],[1,40],[-4,40],[-2,20],[-6,20]][basicRankLevel];
  const outcomes = new Map();
  for (let roll = low; roll <= high; roll++) {
    const rank = roll >= 81 ? 'D' : roll >= 61 ? 'C' : roll >= 41 ? 'B'
      : roll >= 21 ? 'A' : roll >= 1 ? 'S' : roll >= -3 ? 'SS' : 'SSS';
    outcomes.set(rank, (outcomes.get(rank) ?? 0) + 1);
  }
  const xdWins = 2 * [2,14,26,38].filter(threshold=>gp>=threshold).length;
  const xdRollSize = xdWins ? 20 - 2 * [50,62,74,86].filter(threshold=>gp>=threshold).length : 1;
  const basicRollSize = high-low+1;
  if (xdWins) {
    for (const [rank,count] of outcomes) outcomes.set(rank,count*(xdRollSize-xdWins));
    outcomes.set('XD',xdWins*basicRollSize);
  }
  const totalOutcomes = basicRollSize*xdRollSize;
  return [...outcomes].map(([rank,count]) => ({rank,outcomes:count,totalOutcomes,probability:count/totalOutcomes}));
}
