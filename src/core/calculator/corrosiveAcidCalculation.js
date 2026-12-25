import model from '../../data/euna/calculator/corrosiveAcidModel.json';
import {automaticSplashTargets, calculateSplashSpread} from './areaDamageCalculation';
import {DEFAULT_PRIMARY_UPTIME_PERCENT} from './calculatorHelpers';
import {calculateExposure} from './enemyExposure';
import {div,toNumber} from './fixedPoint';
import {catalogFixed} from './statStacking';

const cap = model.maxStacks;
const localDuration = toNumber(catalogFixed(model.duration));
const emptyExposure = {
  phases: [{weight: 1, corrosiveStacks: 0}],
  activeCoverage: 0, averageStacks: 0, averageAlive: 0, averageTargetLife: 0,
  devourerRecipients: 0, providerRates: [],
};

export const hasCorrosiveAcidProviders = units =>
  units.some(unit => Object.hasOwn(model.providers, unit.unitId) && Number(unit.count) > 0);

// A target sampled uniformly over its life has an application window of
// min(age, duration). Below the maximum age, integrate each Poisson mass:
// its integral is the complementary Poisson CDF divided by the event rate.
// Stack events and their probabilities are analytical, not SC2 fixed scalars.
function retainedStackWeights(rates, lifetime, duration) {
  const ratesByBatch = new Map();
  for (const {stacks, rate} of rates) {
    ratesByBatch.set(stacks, (ratesByBatch.get(stacks) ?? 0) + rate);
  }
  const totalRate = [...ratesByBatch.values()].reduce((sum, rate) => sum + rate, 0);
  const maxAge = Math.min(lifetime, duration);
  const meanEvents = totalRate * maxAge;
  if (!(meanEvents > 0)) return [1];

  const eventBatches = [...ratesByBatch].filter(([stacks]) => stacks < cap)
    .map(([stacks, rate]) => ({stacks, probability: rate / totalRate}));
  const weights = Array(cap + 1).fill(0);
  let byEventCount = Array(cap).fill(0);
  byEventCount[0] = 1;
  let endpointMass = Math.exp(-meanEvents);
  let tailMass = -Math.expm1(-meanEvents);
  const rampWeight = maxAge / lifetime;
  const steadyWeight = 1 - rampWeight;

  for (let events = 0; events < cap; events++) {
    const windowWeight = rampWeight * tailMass / meanEvents + steadyWeight * endpointMass;
    const next = Array(cap).fill(0);
    for (let stacks = events; stacks < cap; stacks++) {
      const weight = byEventCount[stacks];
      if (!(weight > 0)) continue;
      weights[stacks] += windowWeight * weight;
      for (const batch of eventBatches) {
        if (stacks + batch.stacks < cap) next[stacks + batch.stacks] += weight * batch.probability;
      }
    }
    byEventCount = next;
    endpointMass *= meanEvents / (events + 1);
    tailMass = Math.max(0, tailMass - endpointMass);
  }
  // Fold all probability beyond the material 40-stack bound into one phase.
  // Surplus applications add no armor loss. The model has no per-target
  // accepted application history or reapplication/refresh simulation.
  weights[cap] = Math.max(0, 1 - weights.reduce((sum, value) => sum + value, 0));
  return weights;
}

function compressedStackPhases(weights) {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  // Keep the exact idle and capped fractions. A rounded conditional stack
  // count represents each positive band to keep per-hit phase work bounded.
  const ranges = [[0, 0], [1, 4], [5, 14], [15, 29], [30, 39], [cap, cap]];
  return ranges.flatMap(([first, last]) => {
    let probability = 0;
    let stackMean = 0;
    for (let stacks = first; stacks <= last; stacks++) {
      const weight = weights[stacks] ?? 0;
      probability += weight;
      stackMean += stacks * weight;
    }
    return probability > 0
      ? [{weight: probability / total, corrosiveStacks: Math.round(stackMean / probability)}]
      : [];
  });
}

function volleysPerSecond(details) {
  if (!(details?.attacks > 0) || details.nonAttacking || details.spellEnabled === false) return 0;
  const phases = details.recipientBuffs?.phases ?? [{weight: 1, attackInterval: details.interval}];
  const rate = phases.reduce((sum, {weight, attackInterval}) =>
    attackInterval > 0 ? sum + weight / attackInterval : sum, 0);
  return rate * (details.channelActivity?.activeFraction ?? 1) *
    (1 - (details.pulseGrenadeLoss ?? 0)) * (details.prisonRates?.availability ?? 1) *
    (details.directHitChance ?? 1);
}

export function calculateCorrosiveAcidExposure(units, ordinaryEntries, scenario, settings = {}, areaEstimate = null) {
  if (!hasCorrosiveAcidProviders(units)) return emptyExposure;
  const spread = areaEstimate ?? calculateSplashSpread(scenario, 0);
  if (!(spread?.averageAlive > 0 && scenario.enemy.count > 0)) return emptyExposure;
  const {averageAlive, crowding = 1} = spread;
  const averageTargetLife = calculateExposure(scenario).mobSeconds / scenario.enemy.count * crowding;
  if (!(averageTargetLife > 0) || !Number.isFinite(averageTargetLife)) return emptyExposure;

  const extraTargets = automaticSplashTargets({splashRings: [model.providers.devourer.spread]}, spread);
  const devourerRecipients = 1 + (extraTargets?.[0] ?? 0);
  const uptimePercent = Number(settings.primaryUptimePercent ?? DEFAULT_PRIMARY_UPTIME_PERCENT);
  const primaryUptime = Math.max(0, Math.min(100,
    Number.isFinite(uptimePercent) ? uptimePercent : DEFAULT_PRIMARY_UPTIME_PERCENT)) / 100;
  const entries = new Map(ordinaryEntries.map(entry => [entry.entryId, entry]));
  const providerRates = [];
  for (const unit of units) {
    if (!Object.hasOwn(model.providers, unit.unitId) || !(Number(unit.count) > 0)) continue;
    const entry = entries.get(unit.entryId);
    if (entry?.status !== 'supported') continue;
    const {stacksPerVolley, spread: neighborSearch} = model.providers[unit.unitId];
    const volleys = volleysPerSecond(entry.details) * Number(unit.count) * primaryUptime;
    const recipients = neighborSearch ? devourerRecipients : 1;
    const rate = volleys * recipients / Math.max(1, averageAlive);
    if (Number.isFinite(rate) && rate > 0) {
      providerRates.push({entryId: unit.entryId, unitId: unit.unitId, stacks: stacksPerVolley, volleys, recipients, rate});
    }
  }

  // SC2_FIXED_4096: native Corrosive Acid expires on the recipient clock.
  // Scale its retention window before the analytical stack probabilities.
  const duration = div(localDuration, scenario.enemyTimeScale ?? 1);
  const weights = retainedStackWeights(providerRates, averageTargetLife, duration);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return {
    phases: compressedStackPhases(weights),
    activeCoverage: Math.max(0, 1 - weights[0] / total),
    averageStacks: weights.reduce((sum, weight, stacks) => sum + weight * stacks, 0) / total,
    averageAlive, averageTargetLife, devourerRecipients, providerRates,
  };
}
