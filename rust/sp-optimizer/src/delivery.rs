//! SC2_FIXED_4096: empirical NA 23.5 Hall of Fame DT estimates (WaveLab
//! HOF_DELIVERY.md). Frequencies and expected counts stay wide. Never
//! multiply a fixed damage operand by an expected target count here.

#[no_mangle]
pub extern "C" fn weighted_coverage(population: f64, kind: u32, army: f64) -> f64 {
    // Amon focuses stunned enemies. Dilute that correlation in larger armies.
    let odds = match kind {
        1 => 1.0 + 200.0 / army.clamp(5.0, 39.0),
        2 => 3.0, // Flash Bang
        3 => 1.6, // Corruption
        _ => 1.0,
    };
    population * odds / (1.0 + population * (odds - 1.0))
}

#[no_mangle]
pub extern "C" fn psi_neighbors(others: f64, ground: f64) -> f64 {
    // Approximately 10 events at 119 average enemies. Do not extrapolate
    // linearly beyond the observed crowd or treat an event as a unique kill.
    (0.08 * others).clamp(0.0, 10.0) * ground
}

#[no_mangle]
pub extern "C" fn psi_interval(sustained: f64, seconds: f64, floor: f64) -> f64 {
    // One to two extra casts per Nova over the finite window. No free
    // casts for disabled or energy-starved providers.
    if !sustained.is_finite() || sustained <= 0.0 || seconds <= 0.0 {
        return sustained;
    }
    (seconds / (seconds / sustained + 1.5)).max(floor)
}

#[no_mangle]
pub extern "C" fn delivery_rate(kind: u32, normal: f64, army: f64, clock: f64) -> f64 {
    // Interpolate between the two measured contexts at the native clock.
    // Fade the correction when a slow changes the underlying movement.
    let dense = ((army - 6.0) / 33.0).clamp(0.0, 1.0);
    let observed = match kind {
        1 => 0.22 + dense * 0.63, // Nova
        2 => 0.87, // Spear
        3 => 0.24, // Alexander
        4 => 0.68, // Devourer
        5 => 0.90, // Guardian
        _ => return normal,
    };
    let weight = (1.0 - (clock - 1.0).abs() * 2.0).max(0.0);
    normal + weight * (observed - normal)
}

#[no_mangle]
pub extern "C" fn window_rate(full: f64, shield: f64, coverage: f64) -> f64 {
    // Approximate the fraction of combat time with full-pool throughput
    // by projected clear progress. The remainder hits intact shields.
    // This diagnostic never changes the SP objective or clear threshold.
    shield + coverage.clamp(0.0, 1.0) * (full - shield)
}
