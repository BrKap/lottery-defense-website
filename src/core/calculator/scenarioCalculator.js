import {isTowerOfChallenge} from './calculatorHelpers';
import {waveBatchArrival} from '../../data/euna/calculator/waveTiming';
import {activeShield,effectArmorMultiplier,equivalentArmorFraction} from './enemyArmor';
import {averageSuperShieldResponse,superShieldCoverage,superShieldHitPhases,scenarioDamageResponses,equivalentResponseWork} from './damageResponses';
import {hasShieldMasterGem,selectedPrimaryEnemyRoll} from './buffOptions';
import { getEnemyStats, DIFFICULTY_DATA, TORMENT_DATA, ENEMY_WAVE_METADATA } from '../../data/euna/calculator/enemyConstants';
import { q, add, sub, mul, div, ceilDiv, toNumber, FIXED_POLICY } from './fixedPoint';
import { catalogFixed } from './statStacking';

// SC2_FIXED_4096: the lane and revival triggers apply one catalog armor
// multiplier for the stacked reduction. Sandbox-only percentages can fall
// between the map's selectable totals and retain their percentage estimate.
const creepArmorMultipliers = new Map([
  [10,'0.9'], [15,'0.85'], [20,'0.8'], [25,'0.75'], [35,'0.65'],
  [40,'0.6'], [45,'0.55'], [50,'0.5'], [60,'0.4'],
].map(([percent,literal])=>[percent,toNumber(catalogFixed(literal))]));
const runeVitalStep = toNumber(catalogFixed('0.01'));
const spShieldStep = toNumber(catalogFixed('0.0005'));

// SC2_FIXED_4096: Galaxy subtracts each fixed literal separately. Nominal
// source totals are integer rune steps and 0.05%-per-level SP steps. Any
// manually entered remainder still uses the legacy percentage conversion.
function remainingVitalFraction(profile, stat, totalReduction) {
  const runeSteps = profile.sources?.runes?.finalStats?.[stat] ?? 0;
  const spPercent = stat === 'shieldReduction' ? profile.sources?.spUpgrades?.finalStats?.[stat] ?? 0 : 0;
  const spSteps = Math.round(spPercent / 0.05);
  const remainingReduction = totalReduction - (runeSteps + spPercent);
  const factor = sub(sub(sub(1,mul(runeSteps,runeVitalStep)),mul(spSteps,spShieldStep)),div(remainingReduction,100));
  return Math.max(0,Math.min(1,factor));
}

const unavailable = (status, reason) => ({ status, reason, requiredDps: null });
const numeric = value => typeof value === 'number' || typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
export function resolveScenario(settings = {}) {
  const toc = isTowerOfChallenge(settings), mode = toc ? 'ToC' : settings.gameMode;
  if (!['Classic', 'Eternal', 'Hyper', 'ToC'].includes(mode)) return unavailable('unsupported', 'Choose a supported game mode.');
  const round = numeric(toc ? settings.tocFloor ?? settings.round : settings.round);
  if (!Number.isInteger(round)) return unavailable('invalid', 'Choose a valid round or floor.');
  const enemy = getEnemyStats(mode, round, settings);
  if (!enemy) return unavailable('unsupported', 'No enemy data is available for this round or floor.');
  const difficulty = toc ? { damageInflicted:2, attackDamageSubtraction:0, accelerationReduction:0 }
    : Object.hasOwn(DIFFICULTY_DATA, settings.difficulty) ? DIFFICULTY_DATA[settings.difficulty] : null;
  if (!difficulty) return unavailable('unsupported', 'No data is available for this difficulty.');
  const tormentKey = toc ? enemy.torment : numeric(settings.torment);
  const torment = Number.isInteger(tormentKey) && Object.hasOwn(TORMENT_DATA, tormentKey) ? TORMENT_DATA[tormentKey] : null;
  if (!torment) return unavailable('invalid', 'Choose a torment level from 0 to 20.');
  return { status:'supported', mode, enemy, difficulty:{...difficulty}, torment:{...torment},
    numericPolicy: FIXED_POLICY, dataVersion: ENEMY_WAVE_METADATA.sourceSha256,
    rollingMode: enemy.lossRule === 'periodic-creep-cap' };
}

// SC2_FIXED_4096: scalar reduction/modifier arithmetic uses the provisional
// fixed helper. ToC and high-torment incoming responses use verified native
// catalog fractions; their combined rate is an analytical conversion.
export function calculateScenario(settings = {}, profile = {}, buffs = {}, debuffFactor = 1, enemyAmplifierFactor = 1,
  { enemyTimeMultiplier = 1 } = {}) {
  const scenario = resolveScenario(settings);
  if (scenario.status !== 'supported') return scenario;
  const stats = profile.combatStats?.stats ?? profile.cappedStats ?? profile;
  const armorReductionInput = Math.min(60, numeric(stats.armorReduction ?? 0));
  const shieldReduction = numeric(stats.shieldReduction ?? 0), healthReduction = numeric(stats.healthReduction ?? 0);
  if (![armorReductionInput,shieldReduction,healthReduction,debuffFactor,enemyAmplifierFactor].every(Number.isFinite) || shieldReduction > 100 || healthReduction > 100 || shieldReduction < 0 || healthReduction < 0 || armorReductionInput < 0 || debuffFactor <= 0 || enemyAmplifierFactor < 1) return unavailable('invalid', 'Reduction or debuff inputs are outside the supported calculation range.');
  try {
    const { enemy, difficulty, torment } = scenario;
    const armorReduction = q(armorReductionInput);
    const reducedHP = mul(enemy.hp, remainingVitalFraction(profile,'healthReduction',healthReduction));
    const reducedShield = shieldAfterSources(enemy,profile,shieldReduction);
    const armorFactor = creepArmorMultipliers.get(armorReduction) ?? sub(1,div(armorReduction,100));
    const effectiveArmor = mul(enemy.armor,armorFactor);
    const effectiveShieldArmor = mul(enemy.shieldArmor,armorFactor);
    // SC2_FIXED_4096: native ratio armor uses nearest .01 and complement
    // division. Early flat armor retains the declared pooled-DPS approximation.
    const baselineMitigation = equivalentArmorFraction(effectiveArmor,enemy.lifeArmorFormula);
    const shieldMitigation = equivalentArmorFraction(effectiveShieldArmor,enemy.shieldArmorFormula);
    const bypass = profile.combatStats?.bypassSuperShield === true;
    // NA 23.5 round advance runs the roulette after the opening wave.
    const eligible = enemy.round > 1 && (scenario.mode === 'ToC' ? enemy.round >= 15 : difficulty.damageInflicted <= 60);
    const hallOfFame = scenario.mode !== 'ToC' && settings.difficulty === 'Hall of Fame';
    const primaryRoll = selectedPrimaryEnemyRoll(buffs);
    const superShieldActive = eligible && primaryRoll === 'superShield' && !bypass;
    const rampageActive = eligible && primaryRoll === 'rampage' && !hallOfFame;
    // SC2_FIXED_4096: spawn and revival add UnknownBehavior7 (1.5 target
    // clock) for Rampage or an active Hall of Fame primary roll.
    const baseEnemyTimeScale = rampageActive || (superShieldActive && hallOfFame) ? 1.5 : 1;
    const enemyTimeScale=mul(baseEnemyTimeScale,enemyTimeMultiplier);
    const superShieldUptime = superShieldActive
      ? superShieldCoverage(enemy.doubleTime,hasShieldMasterGem(buffs),enemyTimeScale) : 0;
    const superShieldFactor = averageSuperShieldResponse(superShieldUptime);
    const legacyDebuffFactor = q(debuffFactor);
    const combinedDebuffFactor = legacyDebuffFactor * superShieldFactor * enemyAmplifierFactor;
    const responseFactors=scenarioDamageResponses(scenario,legacyDebuffFactor);
    const averageResponseFactor=superShieldFactor*enemyAmplifierFactor;
    const hitResponsePhases=superShieldUptime>0 ? superShieldHitPhases(responseFactors,superShieldUptime) : undefined;
    const scenarioFactor=responseFactors.reduce((product,factor)=>product*factor,1)*averageResponseFactor;
    if (scenarioFactor <= 0) return unavailable('invalid', 'Damage factors round to zero under the selected precision policy.');
    // SC2_FIXED_4096: lane one spawns the opening batch before the floor's
    // Torment update. Only target-side responses are attached at spawn.
    const firstBatchTorment = TORMENT_DATA[enemy.firstBatchTorment] ?? torment;
    const firstBatchFactors = firstBatchTorment.damageTakenReduction === torment.damageTakenReduction
      ? null : scenarioDamageResponses({...scenario,torment:firstBatchTorment},legacyDebuffFactor);
    const firstBatchHitResponsePhases = firstBatchFactors
      ? superShieldUptime>0 ? superShieldHitPhases(firstBatchFactors,superShieldUptime)
        : [{weight:1,factors:firstBatchFactors}]
      : undefined;
    return priceScenarioWork({ ...scenario, reducedHP, reducedShield, effectiveArmor, effectiveShieldArmor, armorReduction, armorFactor, baselineMitigation, shieldMitigation, enemyTimeScale, superShieldFactor, combinedDebuffFactor, enemyAmplifierFactor, scenarioFactor, responseFactors, hitResponsePhases, firstBatchTorment, firstBatchHitResponsePhases },reducedShield);
  } catch (error) {
    if (!(error instanceof RangeError || error instanceof TypeError)) throw error;
    return unavailable('invalid', error.message);
  }
}

// SC2_FIXED_4096: an initial shield below one point cannot absorb a hit.
// Keep the same threshold for the wave workload and weapon packets.
function shieldAfterSources(enemy,profile,reduction) {
  return activeShield(mul(enemy.shield,remainingVitalFraction(profile,'shieldReduction',reduction)));
}

// SP recommendations hold provider exposure fixed while changing shield
// upgrades. Preserve the actual incoming responses, including the opening
// ToC cohort and Super Shield, and reprice both deadline and per-hit work.
export function repriceShieldUpgrade(scenario,profile) {
  const shield=shieldAfterSources(scenario.enemy,profile,profile.combatStats.stats.shieldReduction);
  return shield===scenario.reducedShield ? scenario : priceScenarioWork(scenario,shield);
}

function priceScenarioWork(scenario,reducedShield) {
  const {enemy,reducedHP,baselineMitigation,shieldMitigation,responseFactors,
    superShieldFactor,enemyAmplifierFactor,firstBatchHitResponsePhases}=scenario;
  const averageResponseFactor=superShieldFactor*enemyAmplifierFactor;
  const firstBatchFactors=firstBatchHitResponsePhases?.[0].factors;
  const workPerKill = add(div(reducedHP, baselineMitigation), div(reducedShield, shieldMitigation));
  const effectiveEnemyPool = mul(workPerKill, enemy.count);
  // SC2_FIXED_4096: enemy coverage is an analytical expectation of native
  // factors, not a composite engine operand. Preserve its precision until the
  // final equivalent-work conversion, rounded upward to the grid.
  const equivalentWork = factors => equivalentResponseWork(workPerKill,factors,averageResponseFactor);
  const equivalentWorkPerKill = equivalentWork(responseFactors);
  const firstBatchWorkPerKill = firstBatchFactors
    ? equivalentWork(firstBatchFactors)
    : equivalentWorkPerKill;
  // SC2_FIXED_4096: wide analytical totals stay on the grid without Galaxy
  // overflow; threshold rates round UP. Idle time before arrivals is not banked.
  const killsPerBatch = enemy.creepsPerBatch * enemy.revivalMultiplier;
  const firstBatchKillShare=firstBatchFactors ? killsPerBatch/enemy.count : 0;
  const firstBatchWorkAdjustment = mul(sub(firstBatchWorkPerKill,equivalentWorkPerKill),killsPerBatch);
  const fullWaveEquivalentWork = add(mul(equivalentWorkPerKill, enemy.count),firstBatchWorkAdjustment);
  const waveAverageDps = div(fullWaveEquivalentWork, enemy.seconds);
  let deadlineRequiredDps = null;
  if (!scenario.rollingMode) {
    const batchWork = mul(equivalentWorkPerKill, killsPerBatch);
    deadlineRequiredDps = 0;
    for (let batch = 0; batch < enemy.batches; batch++) {
      const arrival = waveBatchArrival(enemy,batch);
      const available = sub(enemy.seconds, arrival);
      const remainingWork = batch === 0 ? fullWaveEquivalentWork : mul(batchWork, enemy.batches - batch);
      deadlineRequiredDps = Math.max(deadlineRequiredDps, ceilDiv(remainingWork, available));
    }
  }
  const requiredDps = deadlineRequiredDps;
  return { ...scenario, reducedShield, effectiveEnemyPool, equivalentWorkPerKill, firstBatchWorkPerKill, firstBatchKillShare, fullWaveEquivalentWork, waveAverageDps, exposureDps:scenario.rollingMode ? waveAverageDps : deadlineRequiredDps, deadlineRequiredDps, requiredDps,
    requirementStatus: scenario.rollingMode ? 'pending-carryover' : 'ideal-deadline',
    reason: scenario.rollingMode ? 'Enemy stats are available. Cap-safe DPS requires a multi-wave carryover simulation.' : null,
    requirementAssumptions: 'Ideal constant damage service; no travel, overkill or regeneration. Opening and ordinary waves use the native tick schedule. Full match event ordering remains approximate.'+(enemy.lifeArmorFormula==='flat' ? ' Early flat armor uses a pooled-DPS approximation; actual loss depends on damage per hit.' : '') };
}

export function calculateRelativePenetration(scenario, penetrationPercent, enabled = true) {
  if (scenario.status !== 'supported' || !Number.isFinite(scenario.baselineMitigation)) return null;
  if (!enabled) return 1;
  const p = numeric(penetrationPercent);
  if (!Number.isFinite(p) || p < 0 || p > 100) return null;
  // SC2_FIXED_4096: penetration uses the same target armor model as above.
  // Fractional effect-armor application remains an analytical conversion.
  const unitMitigation = equivalentArmorFraction(mul(scenario.effectiveArmor,effectArmorMultiplier(p)),scenario.enemy.lifeArmorFormula);
  return div(unitMitigation, scenario.baselineMitigation);
}
