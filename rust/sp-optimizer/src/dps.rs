//! SC2_FIXED_4096: critical scalars use integer ticks. Rates, exposures,
//! and aggregate DPS are wide expectations. Preserve summation order.
use super::*;

#[no_mangle]
pub extern "C" fn crit_profile(
    cc: f64,
    mc: f64,
    kind: u32,
    nominal: f64,
    merge: f64,
    reduction: f64,
) -> usize {
    calculate(|d| {
        let divisor = match kind {
            1 => 100.0,
            2 => 200.0,
            _ => f64::INFINITY,
        };
        let chance = (cc / divisor).min(1.0);
        let extra = ((cc - 300.0) / 20.0).floor().clamp(0.0, 5.0);
        let trials = mc.clamp(0.0, 45.0).floor() + extra;
        let p = if trials > 0.0 {
            (cc / (divisor * 3.0)).min(1.0)
        } else {
            0.0
        };
        let mean = trials * p;
        let cd = checked(100 * ONE + nominal as i64)? / 100;
        let main = mul(checked(cd + merge as i64)?, reduction as i64)?;
        let multi = main * 2 / 3;
        let scalar = main as f64 / ONE as f64;
        let bonus = multi as f64 / ONE as f64;
        d[..8].copy_from_slice(&[
            chance,
            p,
            extra,
            trials,
            mean,
            scalar,
            bonus,
            1.0 + chance * (scalar + bonus * mean),
        ]);
        Some(1)
    })
}

#[no_mangle]
pub extern "C" fn unit_dps(
    direct: f64,
    area: f64,
    penetration: f64,
    attacks: f64,
    seconds: f64,
    adjustment: f64,
    share: f64,
    count: f64,
    opening: bool,
) -> usize {
    calculate(|out| {
        let rate = if opening {
            (direct * penetration * attacks + area) / seconds
        } else {
            (direct + area) * attacks / seconds
        };
        let damage = rate * adjustment * (if opening { 1.0 } else { penetration }) * share;
        let hits = if damage > 0.0 {
            attacks / seconds * adjustment * share
        } else {
            0.0
        };
        out[..3].copy_from_slice(&[damage, hits, damage * count]);
        Some(1)
    })
}

// The opener already incorporates the number of additional hits. Rings
// use expected target counts, including fractional exposure.
#[no_mangle]
pub extern "C" fn spell_dps(
    primary: f64,
    initial: f64,
    child: f64,
    extra: usize,
    rings: usize,
) -> f64 {
    IO.with_borrow(|data| {
        let sum = |slice: &[f64]| {
            slice
                .chunks_exact(2)
                .fold(0.0, |n, row| n + row[0] * row[1])
        };
        primary
            + initial
            + child
            + sum(&data[..extra * 2])
            + sum(&data[extra * 2..(extra + rings) * 2])
    })
}

// Round phases already include per-entry uptime in Multi-Target DPS.
// Signed Shrine work is applied once at the end of the round.
#[no_mangle]
pub extern "C" fn army_dps(
    ordinary: f64,
    uptime: f64,
    mt: f64,
    spread: f64,
    secondary_mt: f64,
    thrasher_count: usize,
    spell_count: usize,
    phased: bool,
    shrine: f64,
) -> usize {
    calculate(|data| {
        let thrasher = data[..thrasher_count].iter().fold(0.0, |s, x| s + x);
        let spells = data[thrasher_count..thrasher_count + spell_count]
            .iter()
            .fold(0.0, |s, x| s + x);
        let primary_mt = if phased { mt * uptime } else { mt * spread };
        let primary = if phased {
            ordinary * uptime + primary_mt
        } else {
            (ordinary + primary_mt) * uptime
        };
        let secondary = if phased {
            secondary_mt
        } else {
            spread * secondary_mt
        };
        let all_mt = if phased {
            primary_mt + secondary
        } else {
            primary_mt * uptime + secondary
        };
        let sum = primary + thrasher + spells + secondary;
        let total = if phased && sum + shrine < 0.0 {
            0.0
        } else {
            sum + shrine
        };
        data[..7].copy_from_slice(&[
            primary_mt, primary, thrasher, spells, secondary, all_mt, total,
        ]);
        Some(1)
    })
}
