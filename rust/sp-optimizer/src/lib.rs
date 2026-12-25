//! SC2_FIXED_4096: integer allocations and native damage packets.
//! The host supplies the build and phases. Rust resolves damage and DPS.
mod packet;
mod hybrid;
mod timing;
mod delivery;

#[link(wasm_import_module = "battle")]
extern "C" {
    fn field(i: usize, col: usize) -> u32;
    fn cost(i: usize, from: u32, to: u32) -> f64;
    fn score(levels: *const u32) -> f64;
    fn emit(i: usize, level: u32);
}

struct Item { base: u32, max: u32, currency: usize }

fn price(i: usize, from: u32, to: u32) -> f64 {
    if from == to { return 0.0; }
    let p = unsafe { cost(i, from, to) };
    if p > 0.0 { p } else { f64::INFINITY }
}

fn afford(i: usize, start: u32, mut high: u32, budget: f64) -> u32 {
    let mut low = start;
    while low < high {
        let mid = low + (high - low).div_ceil(2);
        if price(i, start, mid) <= budget { low = mid; } else { high = mid - 1; }
    }
    low
}

// 0: return per currency, 1: largest gain, 2: return plus exchanges, 3: hybrid.
// A NaN from the host ends the search at the best complete affordable plan.
#[no_mangle]
pub extern "C" fn search(n: usize, sp: f64, ep: f64, initial: f64, mode: u32, single: bool, limit: usize) {
    let items: Vec<_> = (0..n).map(|i| unsafe { Item {
        base: field(i, 0), max: field(i, 1), currency: field(i, 2) as usize,
    }}).collect();
    let mut levels: Vec<u32> = items.iter().map(|x| x.base).collect();
    let budget = [sp, ep];
    let hybrid = mode == 3 && !single;
    let quick = limit <= 512;
    if hybrid && hybrid::exact(&items,&mut levels,budget,initial,limit) {
        for (i,item) in items.iter().enumerate() {
            if levels[i] > item.base {unsafe { emit(i, levels[i]); }}
        }
        return;
    }
    let mut left = budget;
    let mut best = initial;
    let mut stop = false;
    // Cache marginal rankings, not scores. Recheck the winning move on
    // the current army and refresh all rankings after sixteen purchases.
    let mut ranks = vec![None; n];
    let mut purchases = 0;
    // SC2_FIXED_4096: order only. Prefer upgrades with proven affordable
    // gains, then promote winners of recent exchanges. Preserve index
    // tie-breaking so a complete sweep still chooses the same plan.
    let mut targets: Vec<_> = (0..n).collect();
    while !stop {
        let mut chosen = None;
        let mut priority = 0.0;
        for (i, item) in items.iter().enumerate() {
            let c = item.currency;
            let from = levels[i];
            if from >= item.max { continue; }
            let first = price(i, from, from + 1);
            if first > left[c] { continue; }
            let chunk = (budget[c] / 12.0).floor().max(first).min(left[c]);
            let to = if single { from + 1 } else { afford(i, from, item.max, chunk) };
            let paid = price(i, from, to);
            if let Some((end, rank)) = ranks[i] {
                if end == to {
                    if rank > priority {
                        chosen = Some((i, to, paid, None));
                        priority = rank;
                    }
                    continue;
                }
            }
            levels[i] = to;
            let value = unsafe { score(levels.as_ptr()) };
            levels[i] = from;
            if value.is_nan() { stop = true; break; }
            let gain = value - best;
            let rank = if mode == 1 { gain } else { gain * budget[c] / paid };
            ranks[i] = Some((to,rank));
            if rank > priority {
                chosen = Some((i, to, paid, Some(value)));
                priority = rank;
            }
        }
        let Some((i, to, paid, value)) = chosen else { break };
        let before = levels[i];
        levels[i] = to;
        let value = value.unwrap_or_else(|| unsafe { score(levels.as_ptr()) });
        if !value.is_finite() || value <= best {
            levels[i] = before;
            if value.is_nan() { break; }
            ranks[i] = Some((to,0.0));
            continue;
        }
        purchases += 1;
        if hybrid && !quick {
            let pos = targets.iter().position(|&j| j == i).unwrap();
            targets[..=pos].rotate_right(1);
        }
        ranks[i] = None;
        if purchases % 16 == 0 { ranks.fill(None); }
        left[items[i].currency] -= paid;
        best = value;
        if single { break; }
    }

    // Reallocate only this checkpoint's additions. Try progressively smaller
    // refunds to cross stat breakpoints without undoing manual or bank levels.
    if (mode == 2 || (hybrid && !quick)) && !single && !stop {
        let mut trial = levels.clone();
        'refine: for divisor in [2, 4, 8, 16, u32::MAX] {
            for (i, source) in items.iter().enumerate() {
                let extra = levels[i] - source.base;
                if extra == 0 { continue; }
                let from = levels[i] - extra.div_ceil(divisor);
                let c = source.currency;
                let available = left[c] + price(i, from, levels[i]);
                let mut change = None;
                trial.copy_from_slice(&levels);
                trial[i] = from;
                for &j in &targets {
                    let target = &items[j];
                    if i == j || c != target.currency { continue; }
                    let to = afford(j, levels[j], target.max, available);
                    if to == levels[j] { continue; }
                    trial[j] = to;
                    let value = unsafe { score(trial.as_ptr()) };
                    trial[j] = levels[j];
                    if value.is_nan() { stop = true; break; }
                    if value > best || (value == best && change.is_some_and(|(k, _)| j < k)) {
                        best = value;
                        change = Some((j, to));
                    }
                }
                if let Some((j, to)) = change {
                    left[c] = available - price(j, levels[j], to);
                    levels[i] = from;
                    levels[j] = to;
                    if hybrid {
                        let pos = targets.iter().position(|&k| k == j).unwrap();
                        targets[..=pos].rotate_right(1);
                    }
                }
                if stop { break 'refine; }
            }
        }
    }
    if hybrid && !stop {
        hybrid::improve(&items,&mut levels,left,best,quick,limit > 3500);
    }
    for (i, item) in items.iter().enumerate() {
        if levels[i] > item.base { unsafe { emit(i, levels[i]); } }
    }
}
