// SC2_FIXED_4096: Only whole levels move. The host scores the resulting
// allocation using the same fixed-point combat pipeline as the baseline.
use super::{afford, price, score, Item};

type Money = [f64; 2];

#[derive(Clone)]
struct Plan {
    levels: Vec<u32>,
    left: Money,
    value: f64,
}

// Count first, short-circuiting before large spaces are materialized.
// Enumerate each vector once by adding upgrades in ascending index order.
fn walk(
    items: &[Item],
    plan: &mut Plan,
    start: usize,
    visit: &mut impl FnMut(&Plan) -> bool,
) -> bool {
    if !visit(plan) {
        return false;
    }
    for i in start..items.len() {
        let item = &items[i];
        let base = item.base;
        let c = item.currency;
        let funds = plan.left[c];
        for to in base + 1..=item.max {
            let paid = price(i, base, to);
            if paid > funds {
                break;
            }
            plan.levels[i] = to;
            plan.left[c] = funds - paid;
            if !walk(items, plan, i + 1, visit) {
                return false;
            }
        }
        plan.left[c] = funds;
        plan.levels[i] = base;
    }
    true
}

pub fn exact(
    items: &[Item],
    levels: &mut Vec<u32>,
    left: Money,
    initial: f64,
    limit: usize,
) -> bool {
    if left[0] > 500.0 || left[1] > 8.0 {
        return false;
    }
    let empty = Plan {
        levels: levels.clone(),
        left,
        value: initial,
    };
    let mut count = 0;
    if !walk(items, &mut empty.clone(), 0, &mut |_| {
        count += 1;
        count <= limit
    }) {
        return false;
    }
    let mut best = initial;
    walk(items, &mut empty.clone(), 0, &mut |p| {
        let value = unsafe { score(p.levels.as_ptr()) };
        if value > best {
            levels.clone_from(&p.levels);
            best = value;
        }
        !value.is_nan()
    });
    true // Handled here even when the host stopped on its time limit.
}

impl Plan {
    fn refund(&mut self, items: &[Item], i: usize, amount: u32) {
        let from = self.levels[i];
        let to = from.saturating_sub(amount).max(items[i].base);
        self.left[items[i].currency] += price(i, to, from);
        self.levels[i] = to;
    }

    fn buy(&mut self, items: &[Item], i: usize, cap: u32) -> bool {
        let c = items[i].currency;
        let from = self.levels[i];
        let to = afford(i, from, cap, self.left[c]);
        self.left[c] -= price(i, from, to);
        self.levels[i] = to;
        to > from
    }

    fn evaluate(&mut self) -> bool {
        self.value = unsafe { score(self.levels.as_ptr()) };
        self.value.is_finite()
    }
}

// Reproducible mutations and annealing for identical evaluation budgets.
fn draw(seed: &mut u32, n: usize) -> usize {
    *seed ^= *seed << 13;
    *seed ^= *seed >> 17;
    *seed ^= *seed << 5;
    *seed as usize % n
}

pub fn improve(items: &[Item], levels: &mut Vec<u32>, left: Money, initial: f64, quick: bool, extended: bool) {
    let mut best = Plan {
        levels: levels.clone(),
        left,
        value: initial,
    };
    let mut elite = vec![best.clone()];
    let active: Vec<_> = (0..items.len())
        .filter(|&i| levels[i] > items[i].base)
        .collect();
    if active.is_empty() {
        return;
    }
    // Rank donors by actual lost DPS per fraction of currency recovered.
    // Spend the short search on weak purchases before refining the rest.
    let mut donors = Vec::new();
    for &i in &active {
        let mut p = best.clone();
        p.refund(items, i, (levels[i] - items[i].base).div_ceil(3));
        if !p.evaluate() {
            return;
        }
        let c = items[i].currency;
        let total: f64 = active
            .iter()
            .filter(|&&k| items[k].currency == c)
            .map(|&k| price(k, items[k].base, levels[k]))
            .sum();
        donors.push(((initial - p.value) * total / (p.left[c] - left[c]), i));
    }
    donors.sort_by(|a, b| a.0.total_cmp(&b.0));
    let sizes: &[u32] = if quick { &[0, 3] } else { &[3, 2, 5, 10, 0] };
    for &size in sizes {
        for &(_, i) in &donors {
            let extra = best.levels[i] - items[i].base;
            let amount = if size == 0 { extra.div_ceil(2) } else { size };
            if extra < amount || extra == 0 {
                continue;
            }
            let mut reduced = best.clone();
            reduced.refund(items, i, amount);
            for &(_, j) in donors.iter().rev() {
                if i == j || items[i].currency != items[j].currency {
                    continue;
                }
                let mut trial = reduced.clone();
                if !trial.buy(items, j, items[j].max) {
                    continue;
                }
                trial.buy(items, i, best.levels[i]);
                if !trial.evaluate() {
                    return;
                }
                if trial.value > best.value {
                    best = trial;
                    levels.clone_from(&best.levels);
                    elite.push(best.clone());
                }
            }
        }
        if quick {
            break;
        }
    }

    // Keep a separate exploratory chain. Crossover inherits affordable
    // levels from an elite parent. Cooling reduces acceptance of losses.
    let mut seed = 0x7eab2913;
    let mut chain = best.clone();
    let rounds = if quick { 128 } else { 1600 };
    // Keep the original deterministic prefix, including its cooling rate.
    // Idle continuation resets the temperature, retaining the RNG, elite
    // plans and best allocation. The host counts unique scores and can stop
    // at either idle boundary. Bound repeated draws in small search spaces.
    let cycles = if extended { 64 } else { 1 };
    for step in 0..rounds * cycles {
        let iter = step % rounds;
        if iter % 64 == 0 {
            chain = best.clone();
        }
        let mut trial = chain.clone();
        let i = active[draw(&mut seed, active.len())];
        let extra = trial.levels[i] - items[i].base;
        if extra == 0 {
            continue;
        }
        let amount = 1 + draw(&mut seed, extra.min(12) as usize) as u32;
        trial.refund(items, i, amount);
        if iter % 4 == 0 {
            let parent = &elite[draw(&mut seed, elite.len())];
            for &k in &active {
                if k != i && parent.levels[k] > trial.levels[k] && draw(&mut seed, 2) == 1 {
                    trial.buy(items, k, parent.levels[k]);
                }
            }
        }
        let j = if iter % 5 == 0 {
            draw(&mut seed, items.len())
        } else {
            active[draw(&mut seed, active.len())]
        };
        if i == j || items[i].currency != items[j].currency {
            continue;
        }
        trial.buy(items, j, items[j].max);
        trial.buy(items, i, chain.levels[i]);
        if trial.levels == chain.levels {
            continue;
        }
        if !trial.evaluate() {
            return;
        }
        if trial.value > best.value {
            best = trial.clone();
            levels.clone_from(&best.levels);
            elite.push(best.clone());
        }
        let temperature =
            best.value.abs().max(f64::EPSILON) * 0.004 * (1.0 - iter as f64 / rounds as f64);
        if trial.value >= chain.value
            || ((trial.value - chain.value) / temperature).exp()
                > draw(&mut seed, 1000000) as f64 / 1000000.0
        {
            chain = trial;
        }
    }
}
