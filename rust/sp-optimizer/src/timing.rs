//! SC2_FIXED_4096: speed and clock are fixed operands from statStacking.
//! NA 23.5 WaveLab roster timing. Fractional loops, fit coefficients and
//! sustained packet means are expectations, never integer cooldown timers.
#[no_mangle]
pub extern "C" fn weapon_interval(
    speed: f64,
    clock: f64,
    packets: f64,
    kind: u32,
    period: f64,
    min_delay: f64,
    max_delay: f64,
    windup: f64,
    backswing: f64,
    half: f64,
    normal: f64,
    double: f64,
    quad: f64,
) -> f64 {
    // Beam profiles store measured packets/s. The DPS kernel multiplies by
    // packets per volley, so convert the packet rate to equivalent seconds per volley.
    if kind == 3 {
        return packets / period;
    }
    if clock <= 0.0 {
        return f64::INFINITY;
    }
    if kind == 2 {
        return packets / (period * clock);
    }
    if speed <= 0.0 {
        return f64::INFINITY;
    }

    let local = period / speed;
    let delay = 8.0 * (min_delay + max_delay);
    let spread = 8.0 * (max_delay - min_delay);
    let wind = 16.0 * windup;
    let ticks = (clock * 4096.0).round() as u64;
    let denominator = 4096 >> ticks.trailing_zeros().min(12);
    let phase = if spread > 0.0 || wind > 0.0 {
        (1.0 - 1.0 / denominator as f64) / 2.0
    } else {
        0.0
    };
    let center = (local + delay + phase) / clock;
    // Interpolate in reciprocal time. Hold just the measured residual lock
    // at its nearest endpoint outside the 0.5–4x study range.
    let x = clock.recip().clamp(0.25, 2.0);
    let lock = if x >= 1.0 {
        normal + (half - normal) * (x - 1.0)
    } else if x >= 0.5 {
        double + (normal - double) * (2.0 * x - 1.0)
    } else {
        quad + (double - quad) * (4.0 * x - 1.0)
    };
    if lock > 1.0 {
        let release = if kind == 1 {
            (local.ceil().min(3.0) / clock).ceil()
        } else {
            wind.min(local) / clock
        };
        return center.max(lock + release) / 16.0;
    }
    let lower = if wind > 0.0 && spread > 0.0 {
        (1.25 / clock).max(1.0)
    } else {
        1.0
    };
    let width = spread * clock.recip().max(1.0);
    let soft = if width > 0.0 {
        (width - (center - lower).abs()).max(0.0).powi(2) / (4.0 * width)
    } else {
        0.0
    };
    let extra = if wind > 0.0 && clock > 1.0 && denominator > 1 {
        phase * (if backswing > 0.0 { 0.5 } else { 1.0 }) * (3.0 - local / clock).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (center.max(lower) + soft + extra) / 16.0
}
