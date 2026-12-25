// NA 23.5 Hold Position timestamps from native-mohandar-235-retarget-evidence.
// Game seconds since first acquisition order, grouped by distinct native hit.
const openingPackets = [
  { amount: 125, normal: [0.75], hallOfFame: [1.5625] },
  { amount: 135, normal: [0.8125, 1.25, 1.75, 2.25], hallOfFame: [1.625, 2.5625, 3.5625, 4.5625] },
  { amount: 125, normal: [2.75, 3.25, 3.75], hallOfFame: [5.5625, 6.5625, 7.5625] },
];

export function mohandarOpeningPackets(scenario, interval) {
  const { mode, enemy, rollingMode } = scenario;
  if (rollingMode || (mode !== 'Classic' && mode !== 'ToC') || enemy?.round !== 1 ||
      !(enemy.seconds > 0) || !Number.isFinite(interval) || !(interval > 0)) return null;

  // SC2_FIXED_4096: the interval was resolved on the fixed tick grid. The
  // 0.5 and 1 second startup clocks were measured. Other speeds use the tested
  // caster-clock scaling as an average between observed scheduler boundaries.
  const scale = interval / 0.5;
  const normalClock = interval !== 1;
  const firstCharged = normalClock ? 4.25 * scale : 8.5625;
  const chargedHits = enemy.seconds >= firstCharged ? 1 + Math.floor((enemy.seconds - firstCharged) / interval) : 0;
  const openingHits = openingPackets.map(({ amount, normal, hallOfFame }) => ({
    amount,
    count: (normalClock ? normal.map(time => time * scale) : hallOfFame)
      .filter(time => time <= enemy.seconds).length,
  }));
  return { seconds: enemy.seconds, firstCharged, chargedHits, openingHits };
}
