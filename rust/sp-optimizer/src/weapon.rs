//! SC2_FIXED_4096: raw packets and shield overflow use integer ticks.
//! Attack counts, phase weights and expected spill remain wide.
use super::*;
use std::collections::BTreeMap;

#[derive(Default)]
struct Work {
    health_hit: f64,
    shield_hit: f64,
    health_rate: f64,
    shield_rate: f64,
    correction: f64,
    spill: f64,
}

struct Phase<'a> {
    critical: Critical<'a>,
    chance: f64,
    multiplier: Option<f64>,
    life: f64,
    armor: f64,
    reduction: f64,
    ratio: bool,
    damage: f64,
    rate: f64,
}

fn ticks(amount: f64) -> i64 {
    (amount * ONE as f64).trunc() as i64
}
fn units(value: i64) -> f64 {
    value as f64 / ONE as f64
}

impl Phase<'_> {
    fn bonus(&self, operand: i64, base: f64, pool: f64, left: f64) -> Option<f64> {
        if let Some(multiplier) = self.multiplier {
            return Some((multiplier - 1.0).max(0.0) * base);
        }
        if self.chance <= 0.0 || operand <= 0 || pool <= 0.0 {
            return Some(0.0);
        }
        let critical = Critical {
            absorbed: operand,
            ..self.critical
        };
        let mut out = [0.0];
        critical.resolve(&mut out, self.chance, left, pool, false)?;
        Some(out[0])
    }

    fn boundary(&self, pool: f64) -> Option<(f64, i64)> {
        shield_break(
            self.critical.absorbed,
            ticks(self.damage),
            ticks(pool),
            self.life,
            self.armor,
            self.reduction,
            self.ratio,
        )
    }

    // Evaluate a bounded tail of contested hits exactly. Memoization shares
    // equal remaining pools reached by different critical sequences.
    fn tail(
        &self,
        pool: f64,
        limit: f64,
        memo: &mut BTreeMap<u64, (f64, f64)>,
    ) -> Option<(f64, f64)> {
        if let Some(result) = memo.get(&pool.to_bits()) {
            return Some(*result);
        }
        let mut attacks = 1.0;
        let mut loss = 0.0;
        if pool - self.damage < 1.0 {
            let (spill, operand) = self.boundary(pool)?;
            loss = spill + self.bonus(operand, self.damage, self.life - spill, 0.0)?;
        } else {
            let mut outcomes = vec![0.0; 3 * (self.critical.trials as usize + 2)];
            let left = units(ticks(pool) - ticks(self.damage));
            let n = self
                .critical
                .resolve(&mut outcomes, self.chance, left, self.life, true)?;
            for row in outcomes[..3 * n].chunks_exact(3) {
                let (shield, weight) = (row[0], row[2]);
                if shield > 0.0 {
                    let bulk = (((shield - 1.0) / self.damage).floor() + 1.0 - limit).max(0.0)
                        * self.damage;
                    let (next, spill) = self.tail(shield - bulk, limit, memo)?;
                    attacks += weight * (bulk / self.rate + next);
                    loss += weight * spill;
                } else {
                    loss += weight * row[1];
                }
            }
        }
        memo.insert(pool.to_bits(), (attacks, loss));
        Some((attacks, loss))
    }

    fn finish(&self, shield: f64, weight: f64, work: &mut Work) -> Option<()> {
        if self.life <= 0.0 || shield <= 0.0 {
            return Some(());
        }
        let contested = self.chance > 0.0 && (self.chance < 1.0 || self.critical.mean > 0.0);
        if !contested || self.damage <= 0.0 || shield - self.damage < 1.0 {
            let before = ((shield - 1.0) / self.rate).floor();
            let pool = shield - before * self.rate;
            let (loss, absorbed) = self.boundary(pool)?;
            let left = if pool - self.damage >= 1.0 {
                pool - self.damage
            } else {
                0.0
            };
            let remaining = self.life - loss + left;
            let bonus = if remaining > 0.0 {
                self.bonus(absorbed, self.damage, remaining, left)?
            } else {
                0.0
            };
            work.correction += weight * (before + 1.0 - shield / self.rate);
            work.spill += weight * self.life.min(loss + (bonus - left).max(0.0));
            return Some(());
        }
        let limit = if self.critical.mean > 0.0 { 3.0 } else { 8.0 };
        let prefix = (((shield - 1.0) / self.damage).floor() + 1.0 - limit).max(0.0) * self.damage;
        let mut memo = BTreeMap::new();
        let mut include = |pool, share| -> Option<()> {
            if share != 0.0 {
                let (attacks, loss) = self.tail(pool, limit, &mut memo)?;
                work.correction += weight * share * (attacks - pool / self.rate);
                work.spill += weight * share * loss;
            }
            Some(())
        };
        // Perfect openings use actual guaranteed packets. Mixed prefixes
        // use mean work until the last three MC or eight ordinary hits.
        let mut uninterrupted = 0.0;
        if prefix > 0.0 {
            let trials = if self.critical.mean > 0.0 {
                self.critical.trials
            } else {
                0.0
            };
            let perfect = Critical {
                probability: 1.0,
                mean: trials,
                ..self.critical
            };
            let mut out = [0.0];
            perfect.resolve(
                &mut out,
                1.0,
                shield - self.damage,
                self.life + shield - self.damage,
                false,
            )?;
            let guaranteed = self.damage + out[0];
            let count = ((shield - 1.0 - limit * self.damage) / guaranteed).floor();
            uninterrupted = (self.chance * self.critical.probability.powf(trials)).powf(count);
            include(shield - count * guaranteed, uninterrupted)?;
        }
        include(shield - prefix, 1.0 - uninterrupted)
    }
}

// Header is written by weaponHits in damageKernel.js. Phase records
// contain weight, both armor values, factor count, then the fixed factors.
#[no_mangle]
pub extern "C" fn weapon_hits(
    count: usize,
    life: f64,
    shield: f64,
    life_ratio: bool,
    shield_ratio: bool,
) -> usize {
    calculate(|data| {
        let mut work = Work::default();
        let mut pos = 12;
        let reduction = data[2];
        for _ in 0..count {
            let weight = data[pos];
            let armor = data[pos + 1];
            let shield_armor = data[pos + 2];
            let n = data[pos + 3] as usize;
            pos += 4;
            let factors = &data[pos..pos + n];
            pos += n;
            let (health, credit) = resolve_hit(
                data[0] as i64,
                armor as i64,
                reduction as i64,
                data[3] as i64,
                factors,
                false,
                life_ratio,
            )?;
            let (hit, absorbed) = resolve_hit(
                data[0] as i64,
                shield_armor as i64,
                reduction as i64,
                data[3] as i64,
                factors,
                true,
                shield_ratio,
            )?;
            let mut phase = Phase {
                critical: Critical {
                    absorbed,
                    source: data[11] as i64,
                    scalar: data[1] as i64,
                    extra: data[4] as i64,
                    trials: data[5],
                    probability: data[6],
                    mean: data[7],
                    combined: data[8] != 0.0,
                    factors,
                },
                chance: data[9],
                multiplier: (!data[10].is_nan()).then_some(data[10]),
                life,
                armor,
                reduction,
                ratio: life_ratio,
                damage: units(hit),
                rate: 0.0,
            };
            let health_hit = units(health);
            let rate = if health_hit >= life {
                health_hit
            } else {
                health_hit
                    + phase.bonus(
                        checked(health + credit)?,
                        health_hit,
                        life - health_hit,
                        0.0,
                    )?
            };
            phase.rate = phase.damage
                + phase.bonus(
                    absorbed,
                    phase.damage,
                    life + shield - phase.damage,
                    shield - phase.damage,
                )?;
            work.health_hit += weight * health_hit;
            work.shield_hit += weight * phase.damage;
            work.health_rate += weight
                * if shield <= 0.0 && life > 0.0 {
                    life.min(rate)
                } else {
                    rate
                };
            work.shield_rate += weight * phase.rate;
            phase.finish(shield, weight, &mut work)?;
        }
        let attacks = (if life > work.spill {
            (life - work.spill) / work.health_rate
        } else {
            0.0
        }) + (if shield > 0.0 {
            shield / work.shield_rate
        } else {
            0.0
        }) + work.correction;
        let floor = if life > 0.0 || shield > 0.0 { 1.0 } else { 0.0 };
        data[..5].copy_from_slice(&[
            work.health_hit,
            work.shield_hit,
            work.health_rate,
            work.shield_rate,
            if attacks.is_nan() {
                attacks
            } else {
                attacks.max(floor)
            },
        ]);
        Some(1)
    })
}
