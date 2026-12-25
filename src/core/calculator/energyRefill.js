import {div,mul} from './fixedPoint';

// SC2_FIXED_4096: NA 23.5 live energy controls on eight casters and Observer
// Omega. Truncate the clock-scaled native rate to a fixed gain per game tick
// before converting to a per-second budget. External pulses are separate.
export const nativeEnergyPerTick=worldRate=>div(Math.max(0,worldRate),16);
export const nativeEnergyPerSecond=worldRate=>mul(nativeEnergyPerTick(worldRate),16);

// SC2_FIXED_4096: refill is a world-time statistical rate after fixed native
// pulse/cost resolution. Do not quantize the mean or scale it by recipient time.
export const entryEnergyRefill=(profile,unit)=>Math.max(0,profile?.combatStats?.energyRefillByEntry?.[unit?.entryId] ?? 0);
export const energyWithRefill=(nativeWorldRegen,modifiers)=>nativeEnergyPerSecond(nativeWorldRegen)+(modifiers?.worldEnergyRefill ?? 0);
