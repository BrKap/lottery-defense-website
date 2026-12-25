// SC2_FIXED_4096: cast weights and independent target assignments are wide
// expectations. A regular provider has either whole or whole + 1 casts
// active at a random time; overlapping casts still cover a target once.
export function targetMissPerProvider(budget,seconds,duration,share) {
  const activeCasts=budget.casts*duration/(budget.count*seconds);
  const whole=Math.floor(activeCasts);
  return (1-share)**whole*(1-(activeCasts-whole)*share);
}

export function overlappingTargetUptime(budgets, seconds, duration, targetShare) {
  return 1-budgets.reduce((uncovered,budget)=>budget.casts>0
    ? uncovered*targetMissPerProvider(budget,seconds,duration,targetShare(budget))**budget.count
    : uncovered,1);
}
