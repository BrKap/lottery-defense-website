//! SC2_FIXED_4096. JS supplies exact grid integers. Keep wide products
//! until truncation toward zero. Reject results outside the exact display range.
#[path = "dps.rs"]
mod dps;
#[path = "weapon.rs"]
mod weapon;
const ONE: i64 = 4096;
const LIMIT: i64 = (1 << 53) - 1;

fn checked(x: i64) -> Option<i64> {
    (x.abs() <= LIMIT).then_some(x)
}

fn mul(x: i64, y: i64) -> Option<i64> {
    let product = (x as i128 * y as i128) / ONE as i128;
    (product.abs() <= LIMIT as i128).then_some(product as i64)
}

// Shield armor precedes incoming responses. Life loses the truncated
// prevented amount after responses, which can differ by one grid unit.
fn packet(input: &[f64], shield: bool, ratio: bool) -> Option<(i64, i64)> {
    resolve_hit(
        input[0] as i64,
        input[1] as i64,
        input[2] as i64,
        input[3] as i64,
        &input[4..],
        shield,
        ratio,
    )
}
// SC2_FIXED_4096: standalone armor queries and actual packets use
// the same prevention rounding. The caller supplies the applicable floor.
fn mitigate_hit(
    hit: i64,
    armor: i64,
    reduction: i64,
    floor: i64,
    shield: bool,
    ratio: bool,
) -> Option<i64> {
    let effective = mul(armor, reduction)?;
    let dealt = if ratio && effective >= 0 {
        let term = mul(effective, 41)?; // Catalog 0.01 rounds to 41 ticks.
        let prevented = term * ONE / (ONE + term);
        if shield {
            mul(hit, ONE - prevented)?
        } else {
            hit - mul(hit, prevented)?
        }
    } else {
        checked(hit - effective)?
    };
    Some(dealt.max(floor))
}

#[no_mangle]
pub extern "C" fn armor_hit(shield: bool, ratio: bool) -> usize {
    calculate(|data| {
        let result = mitigate_hit(
            data[0] as i64,
            data[1] as i64,
            data[2] as i64,
            data[3] as i64,
            shield,
            ratio,
        )?;
        data[0] = checked(result)? as f64;
        Some(1)
    })
}

fn resolve_hit(
    damage: i64,
    armor: i64,
    reduction: i64,
    minimum: i64,
    factors: &[f64],
    shield: bool,
    ratio: bool,
) -> Option<(i64, i64)> {
    let floor = damage.min(minimum);
    let mitigate = |hit| mitigate_hit(hit, armor, reduction, floor, shield, ratio);
    let base = if shield { mitigate(damage)? } else { damage };
    let hit = respond(base, factors)?;
    let credit = checked(base - hit)?.max(0);
    if shield {
        let dealt = floor.max(hit);
        Some((dealt, checked(dealt + credit)?))
    } else {
        Some((if hit > 0 { mitigate(hit)? } else { 0 }, credit))
    }
}

fn respond(mut hit: i64, factors: &[f64]) -> Option<i64> {
    for &factor in factors {
        if factor != ONE as f64 {
            hit = mul(hit, factor as i64)?;
        }
    }
    Some(hit.max(0))
}

// Each browser realm owns one instance. The host refreshes its view
// after calls that can grow linear memory. Never retain a JS pointer
// across another reservation.
use std::cell::RefCell;
thread_local! {
    static IO: RefCell<Vec<f64>> = const { RefCell::new(Vec::new()) };
    static ROLLS: RefCell<Distribution> = RefCell::new(Distribution::default());
}

#[no_mangle]
pub extern "C" fn packet_buffer(len: usize) -> *mut f64 {
    IO.with_borrow_mut(|v| {
        if v.len() < len {
            v.resize(len, 0.0);
        }
        v.as_mut_ptr()
    })
}

fn calculate(run: impl FnOnce(&mut [f64]) -> Option<usize>) -> usize {
    IO.with_borrow_mut(|data| run(data).unwrap_or(0))
}

#[no_mangle]
pub extern "C" fn resolve_packet(count: usize, shield: bool, ratio: bool) -> usize {
    calculate(|data| {
        let (dealt, operand) = packet(data.get(..4 + count)?, shield, ratio)?;
        data[0] = dealt as f64;
        data[1] = operand as f64;
        Some(1)
    })
}

#[no_mangle]
pub extern "C" fn response(count: usize, shielded: bool) -> usize {
    calculate(|data| {
        let amount = data[0] as i64;
        let hit = respond(amount, data.get(4..4 + count)?)?;
        let floor = if shielded || hit > 0 {
            amount.min(data[3] as i64)
        } else {
            0
        };
        data[0] = hit.max(floor) as f64;
        Some(1)
    })
}

// SC2_FIXED_4096: overflow alone reaches life armor without a second floor.
fn shield_break(
    operand: i64,
    damage: i64,
    shield: i64,
    life: f64,
    armor: f64,
    reduction: f64,
    ratio: bool,
) -> Option<(f64, i64)> {
    let overflow = checked(damage - shield)?.max(0);
    let loss = if overflow > 0 {
        let (hit, _) = packet(&[overflow as f64, armor, reduction, 0.0], false, ratio)?;
        life.min(hit as f64 / ONE as f64)
    } else {
        0.0
    };
    let rejected = checked(overflow - (loss * ONE as f64).trunc() as i64)?;
    Some((loss, checked(operand - rejected)?.max(0)))
}

#[no_mangle]
pub extern "C" fn resolve_break(ratio: bool) -> usize {
    calculate(|d| {
        let (loss, absorbed) = shield_break(
            d[0] as i64,
            d[1] as i64,
            d[2] as i64,
            d[3],
            d[4],
            d[5],
            ratio,
        )?;
        d[0] = loss;
        d[1] = absorbed as f64;
        Some(1)
    })
}

// SC2_FIXED_4096: binomial probabilities are analytical. Start at the
// mode, then sum the lower and upper tails in the original order.
#[derive(Default)]
struct Distribution {
    trials: f64,
    chance: f64,
    pairs: Vec<f64>,
}
impl Distribution {
    fn get(&mut self, n: f64, p: f64) -> &[f64] {
        if !self.pairs.is_empty() && n == self.trials && p == self.chance {
            return &self.pairs;
        }
        self.trials = n;
        self.chance = p;
        let pairs = &mut self.pairs;
        pairs.clear();
        if p == 0.0 || p == 1.0 {
            pairs.extend([if p == 1.0 { n } else { 0.0 }, 1.0]);
            return pairs;
        }
        let mode = ((n + 1.0) * p).floor();
        pairs.extend([mode, 1.0]);
        let mut total = 1.0;
        for step in [-1.0, 1.0] {
            let mut k = mode;
            let mut w = 1.0;
            while k + step >= 0.0 && k + step <= n {
                w *= if step < 0.0 {
                    k * (1.0 - p) / ((n - k + 1.0) * p)
                } else {
                    (n - k) * p / ((k + 1.0) * (1.0 - p))
                };
                if w < f64::EPSILON {
                    break;
                }
                k += step;
                pairs.extend([k, w]);
                total += w;
            }
        }
        for pair in pairs.chunks_exact_mut(2) {
            pair[1] /= total;
        }
        pairs
    }
}

#[no_mangle]
pub extern "C" fn roll_weights(n: f64, p: f64) -> usize {
    ROLLS.with_borrow_mut(|cache| {
        let weights = cache.get(n, p);
        IO.with_borrow_mut(|data| {
            if data.len() < weights.len() {
                data.resize(weights.len(), 0.0);
            }
            data[..weights.len()].copy_from_slice(weights);
        });
        weights.len()
    })
}
// SC2_FIXED_4096: NoProc ignores armor. Apply the floor only after
// the full ordered response chain. Outcomes and probabilities stay wide.
struct Critical<'a> {
    absorbed: i64,
    source: i64,
    scalar: i64,
    extra: i64,
    factors: &'a [f64],
    probability: f64,
    combined: bool,
    trials: f64,
    mean: f64,
}

impl Critical<'_> {
    fn hit(&self, scalar: i64, shielded: bool) -> Option<f64> {
        // SC2_FIXED_4096: Galaxy passes absorbed * scalar to UnitDamage.
        // CriticalP then gets the attacker's NoProc fraction exactly once.
        let amount = mul(mul(self.absorbed, scalar)?, self.source)?;
        if amount <= 0 {
            return Some(0.0);
        }
        let damage = respond(amount, self.factors)?;
        let floor = if shielded || damage > 0 {
            amount.min(ONE / 2)
        } else {
            0
        };
        Some(damage.max(floor) as f64 / ONE as f64)
    }

    fn combined_hit(&self, count: usize, shielded: bool) -> Option<f64> {
        self.hit(checked(self.extra.checked_mul(count as i64)?)?, shielded)
    }

    fn bonus(&self, remaining: f64, shielded: bool) -> Option<f64> {
        if self.mean == 0.0 || remaining <= 0.0 {
            return Some(0.0);
        }
        let single = if self.combined {
            0.0
        } else {
            let hit = self.hit(self.extra, shielded)?;
            if remaining >= self.trials * hit {
                return Some(self.mean * hit);
            }
            hit
        };
        if self.trials > 50.0
            && single > 0.0
            && remaining / single <= self.mean - (-2.0 * self.mean * f64::EPSILON.ln()).sqrt()
        {
            return Some(remaining);
        }
        ROLLS.with_borrow_mut(|cache| {
            let mut total = 0.0;
            for pair in cache.get(self.trials, self.probability).chunks_exact(2) {
                let damage = if self.combined {
                    self.combined_hit(pair[0] as usize, shielded)?
                } else {
                    single * pair[0]
                };
                total += pair[1] * remaining.min(damage);
            }
            Some(total)
        })
    }

    fn resolve(
        &self,
        out: &mut [f64],
        chance: f64,
        shield: f64,
        pool: f64,
        boundary: bool,
    ) -> Option<usize> {
        let damage = self.hit(self.scalar, shield >= 1.0)?;
        if !boundary {
            let main = pool.min(damage);
            out[0] = chance * (main + self.bonus(pool - main, shield - main >= 1.0)?);
            return Some(1);
        }

        // Near a break each separate hit skips a sub-point shield remnant.
        // Once shields are gone, a capped conditional mean suffices.
        let advance = |(left, loss): (f64, f64), hit: f64| {
            let next = left - hit;
            (
                if next >= 1.0 { next } else { 0.0 },
                pool.min(loss + (-next).max(0.0)),
            )
        };
        let mut n = 0;
        let mut emit = |(left, loss), weight| {
            out[n..n + 3].copy_from_slice(&[left, loss, weight]);
            n += 3;
        };
        if chance < 1.0 {
            emit((shield, 0.0), 1.0 - chance);
        }
        let main = advance((shield, 0.0), damage);
        if self.mean == 0.0 || main.1 >= pool {
            emit(main, chance);
        } else if main.0 == 0.0 {
            emit((0.0, main.1 + self.bonus(pool - main.1, false)?), chance);
        } else {
            ROLLS.with_borrow_mut(|cache| {
                let mut states = vec![(0.0, 0.0); self.trials as usize + 1];
                states[0] = main;
                let mut last = 0;
                let mut cached = [None; 2];
                for pair in cache.get(self.trials, self.probability).chunks_exact(2) {
                    let hits = pair[0] as usize;
                    if hits > self.trials as usize {
                        return None;
                    }
                    let state = if self.combined {
                        advance(main, self.combined_hit(hits, true)?)
                    } else {
                        while last < hits {
                            let shielded = states[last].0 >= 1.0;
                            let slot = &mut cached[shielded as usize];
                            if slot.is_none() {
                                *slot = Some(self.hit(self.extra, shielded)?);
                            }
                            states[last + 1] = advance(states[last], (*slot)?);
                            last += 1;
                        }
                        states[hits]
                    };
                    emit(state, chance * pair[1]);
                }
                Some(())
            })?;
        }
        Some(n / 3)
    }
}

#[no_mangle]
pub extern "C" fn resolve_critical(
    count: usize,
    trials: f64,
    probability: f64,
    mean: f64,
    chance: f64,
    shield: f64,
    pool: f64,
    combined: bool,
    boundary: bool,
) -> usize {
    calculate(|data| {
        let (input, out) = data.split_at_mut(4 + count);
        let critical = Critical {
            absorbed: input[0] as i64,
            source: input[3] as i64,
            scalar: input[1] as i64,
            extra: input[2] as i64,
            factors: &input[4..],
            trials,
            probability,
            mean,
            combined,
        };
        critical.resolve(out, chance, shield, pool, boundary)
    })
}
