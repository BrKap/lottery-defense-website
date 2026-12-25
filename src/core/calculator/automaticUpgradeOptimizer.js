import {usesAdaptivePacing,atIdleBoundary,finalLimit,standardLimit} from './optimizerPacing.js';
import {withTrialCache} from './optimizerCombatCache.js';
import {damageModule} from './damageKernel.js';
import { calculateRollingAverageReference } from './rollingAverageReference';
import { buildOptimizerBankPlan } from './optimizerBankSchedule';
import * as jewelConstants from '../../data/euna/calculator/jewelConstants';
import * as mainConstants from '../../data/euna/calculator/mainConstants';
import * as runeConstants from '../../data/euna/calculator/runeConstants';
import * as upgradeConstants from '../../data/euna/calculator/spUpgradeConstants';
import * as unitConstants from '../../data/euna/calculator/unitConstants';
import { calculateBattle } from './battleCalculation';
import { calculateWaveBudget } from './resourceCalculation';
import { resolveScenario } from './scenarioCalculator';
import { calculateProfileStats } from './statCalculator';
import { calculateUpgradeRecommendations } from './upgradeOptimizer';
import { buildInitialInvestments, calculateUpgradeTotals, getIncrementalUpgradePrice, getNextUpgradePrice, getTotalUpgradePrice, sanitizeInvestmentValue } from './spUpgradeHelpers';

// Private to one immutable automatic run. Never share scores across edits.
const quickScores = Symbol('quickScores');
const defaultConfig = {
  ...mainConstants, ...jewelConstants, ...runeConstants, ...upgradeConstants, ...unitConstants,
  unitLibrary: unitConstants.UNIT_LIBRARY,
};

const rustModes = new Map([['rust-ratio',0],['rust-gain',1],['rust-refine',2],['rust-hybrid',3]]);
export const OPTIMIZATION_STRATEGIES = [
  { id: 'rust-hybrid', label: 'Hybrid (Rust)' },
  { id: 'rust-refine', label: 'Efficiency + swaps (Rust)' },
  { id: 'rust-ratio', label: 'Efficiency (Rust)' },
  { id: 'rust-gain', label: 'Largest gain (Rust)' },
  { id: 'full-greedy', label: 'Build-aware greedy' },
  { id: 'amon-greedy', label: 'Amon estimate (automatic)' },
  { id: 'beam', label: 'Bounded lookahead' },
];

// A stat needs a verified route into the existing battle or requirement model.
// Economy and unimplemented OTHER effects remain manual; bank levels use the user schedule.
const combatStats = new Set([
  'attackDamage', 'attackSpeed', 'critChance', 'critDamage', 'multiCrit',
  'acceleration', 'finalDamage', 'armorPen', 'skillDamage', 'multiTargetDamage',
  'multiTargetChance', 'multiTargetMultiCrit', 'armorReduction',
  'shieldReduction', 'healthReduction', 'cooldown',
  'raceUpgradeTBio', 'raceUpgradeTMech', 'raceUpgradePBio',
  'raceUpgradePMech', 'raceUpgradeZerg', 'raceUpgradeNeutral',
  'raceUpgradeCapBonus',
]);
const finiteNonnegative = value => Number.isFinite(value) && value >= 0;
const progressEvery = 24;
const TOLERANCE = 1e-10;
// SC2_FIXED_4096: coverage and search priorities are analytical ratios, not
// engine fixed values. Use relative precision so tiny late-wave coverage gains
// are not discarded by a fixed absolute cutoff.
const improves = (after, before) => after > before + Math.max(Number.MIN_VALUE, Math.abs(before) * Number.EPSILON * 8);
const cancelledResult = () => ({ status: 'cancelled', reason: 'Optimization was cancelled.' });

function cleanInvestments(investments, groups) {
  const result = buildInitialInvestments(groups);
  for (const group of groups) for (const upgrade of group.upgrades) {
    result[group.id][upgrade.id] = sanitizeInvestmentValue(upgrade, investments?.[group.id]?.[upgrade.id] ?? 0);
  }
  return result;
}

function withLevel(investments, candidate, level) {
  return { ...investments, [candidate.groupId]: { ...investments[candidate.groupId], [candidate.upgradeId]: level } };
}

function levelOf(investments, candidate) {
  return investments[candidate.groupId]?.[candidate.upgradeId] ?? 0;
}

function scoreFromArmy(army) {
  if (army.scenario?.rollingMode) {
    const average = calculateRollingAverageReference(army.scenario,army);
    if (average.status === 'supported') army = {...army,spellCoverage:average.spellPercent,
      scenario:{...army.scenario,requiredDps:average.incomingAverageDps}};
  }
  if (army.status !== 'supported' || army.incomplete || !finiteNonnegative(army.spellCoverage) || !finiteNonnegative(army.spellInclusiveDps)) return null;
  return {
    coverage: army.spellCoverage,
    primaryDps: army.primaryDps,
    requiredDps: army.scenario.requiredDps,
    spellInclusiveDps: army.spellInclusiveDps,
    spellCoverage: army.spellCoverage,
  };
}

function makeReferenceUnit() {
  return { entryId: 'optimizer-reference-amon', unitId: 'amon', count: 1, rank: 'X', level: 11,
    armor: 500, lb: 0, jewel: 'none' };
}

export function scoreCandidate(snapshot, investments, units, config, settings, resolved) {
  const runeLoadouts = snapshot.runeLoadouts ?? [];
  const activeRune = runeLoadouts.find(rune => rune.slot === settings.runeSlot) ?? runeLoadouts[0];
  const profile = calculateProfileStats({
    runeLoadouts: activeRune ? [activeRune] : [],
    spInvestments: investments,
    difficultyState: { difficulty: settings.difficulty, title: settings.title, ...resolved.difficulty },
    tormentState: { level: settings.torment, ...resolved.torment },
    buffState: snapshot.buffs,
    calculatorSettings: settings,
    resourceSettings: snapshot.resourceSettings,
    units,
    sandboxState: snapshot.sandboxState,
    additionalRuneState: snapshot.additionalRuneState,
    ownedRuneLoadouts: runeLoadouts,
    runeConstants: config,
    upgradeGroupMap: config.UPGRADE_GROUP_MAP,
  });
  const army = calculateBattle({ units, profile, settings, buffs: snapshot.buffs, jewels: snapshot.jewels ?? [], config });
  return { army, score: scoreFromArmy(army) };
}

function candidateDefinitions(groups, usesBasicRank) {
  return groups.flatMap((group, groupIndex) => group.upgrades.flatMap((upgrade, upgradeIndex) => {
    const affectsDps = combatStats.has(upgrade.statKey) || (usesBasicRank && upgrade.statKey === mainConstants.STAT_KEYS.BASIC_RANK);
    if (!affectsDps || !['SP', 'EP'].includes(group.currency)) return [];
    return [{ groupId: group.id, upgradeId: upgrade.id, name: upgrade.name,
      currency: group.currency, groupIndex, upgradeIndex, upgrade }];
  }));
}

function compareMoves(a, b) {
  if (Math.abs(a.priority - b.priority) > TOLERANCE) return b.priority - a.priority;
  if (Math.abs(a.gain - b.gain) > TOLERANCE) return b.gain - a.gain;
  if (a.price !== b.price) return a.price - b.price;
  return a.definition.groupIndex - b.definition.groupIndex || a.definition.upgradeIndex - b.definition.upgradeIndex;
}

function makeStep(move, wave, scoreBefore, scoreAfter) {
  return { wave, groupId: move.definition.groupId, upgradeId: move.definition.upgradeId,
    name: move.definition.name, currency: move.definition.currency, fromLevel: move.fromLevel,
    toLevel: move.toLevel ?? move.fromLevel + 1, price: move.price, scoreBefore, scoreAfter,
    scoreContext: 'wave-scenario' };
}

/**
 * Optimize paid levels while preserving every manual base level. The search is
 * bounded and asynchronous so a Worker can publish progress and receive cancel.
 * Final scores always come from calculateProfileStats -> calculateBattle.
 */
export async function optimizeUpgrades(snapshot, { wasmModule=damageModule, background, onBest, onProgress = () => {}, shouldCancel = () => false } = {}) {
  const startedAt = performance.now();
  const config = snapshot.config ?? defaultConfig;
  const groups = config.UPGRADE_GROUPS ?? [];
  const strategyId = snapshot.strategyId ?? 'full-greedy';
  if (!OPTIMIZATION_STRATEGIES.some(strategy => strategy.id === strategyId)) return { status: 'unavailable', reason: 'Choose a supported optimization strategy.' };
  const rustMode = rustModes.get(strategyId);
  const useRust = rustMode !== undefined;
  if (useRust && !wasmModule) throw new Error('The Rust optimizer needs the WebAssembly module.');
  const maximizeDps = useRust ? snapshot.metric !== 'coverage' : snapshot.metric === 'dps' && strategyId !== 'amon-greedy';
  const metric = score => maximizeDps ? score.spellInclusiveDps : score.coverage;
  const settings = snapshot.settings ?? {};
  const planningMode = snapshot.planningMode ?? 'target';
  if (!['target','schedule'].includes(planningMode)) return {status:'unavailable',reason:'Choose selected-round or purchase-schedule optimization.'};
  const baseInvestments = cleanInvestments(snapshot.baseInvestments, groups);
  const baseTotals = calculateUpgradeTotals(baseInvestments, groups);
  if (baseTotals.unknownCostUpgrades.length) return { status: 'unavailable', reason: 'A mandatory base upgrade has an unknown price.', unknownCostUpgrades: baseTotals.unknownCostUpgrades };
  const rawTargetRound = snapshot.targetRound ?? (settings.tocMode ? settings.tocFloor : settings.round);
  const targetRound = Number(rawTargetRound);
  if (rawTargetRound == null || typeof rawTargetRound === 'string' && rawTargetRound.trim() === '' || !Number.isInteger(targetRound)) {
    return { status: 'unavailable', reason: 'Choose a valid round or floor.' };
  }
  // SC2_FIXED_4096: discrete wave selection must resolve an actual fixed-data
  // scenario. Never score an earlier wave as the selected unsupported target.
  const selected = resolveScenario(settings.tocMode ? { ...settings, tocFloor: targetRound } : { ...settings, round: targetRound });
  if (selected.status !== 'supported') return { status: 'unavailable', reason: selected.reason };
  if (selected.rollingMode && !maximizeDps) return { status: 'unavailable', reason: 'Choose Army DPS for Eternal or Hyper. Carryover makes wave coverage uncertain.' };
  const bankPlan=buildOptimizerBankPlan(settings,baseInvestments,groups,targetRound,planningMode==='schedule' ? snapshot.bankSchedule ?? [] : []);
  if (bankPlan.status!=='supported') return bankPlan;
  const requestedWaves=planningMode==='schedule' ? snapshot.selectedWaves ?? [] : [];
  if (!Array.isArray(requestedWaves) || requestedWaves.some(wave=>!Number.isInteger(wave) || wave<1 || wave>targetRound)) return {status:'unavailable',reason:'Selected schedule waves must be whole numbers between 1 and the target round.'};
  const checkpoints=[...new Set([...requestedWaves,...(planningMode==='schedule' ? bankPlan.bankChanges.map(change=>change.wave) : []),targetRound])].sort((a,b)=>a-b);
  for (const wave of checkpoints) {
    const checkpoint=resolveScenario(settings.tocMode ? {...settings,tocFloor:wave} : {...settings,round:wave});
    if (checkpoint.status!=='supported' || (checkpoint.rollingMode && !maximizeDps)) return {status:'unavailable',reason:`Schedule wave ${wave} has no supported enemy scenario.`};
  }
  const scoringRound=targetRound;
  const targetBudget=bankPlan.budgetAt(targetRound);
  const startBudget = calculateWaveBudget(settings, baseInvestments, groups, 0);
  const availableSp = Number.isFinite(snapshot.availableSp) ? Math.max(0, snapshot.availableSp) : targetBudget.availableSp;
  const availableEp = Number.isFinite(snapshot.availableEp) ? Math.max(0, snapshot.availableEp) : targetBudget.availableEp;
  if (baseTotals.totalSpOverall > availableSp || baseTotals.totalEpOverall > availableEp) {
    return { status: 'unavailable', reason: 'Mandatory base upgrades exceed the target SP or EP budget.', baseTotals, budget: targetBudget };
  }
  if (planningMode==='schedule' && baseTotals.totalSpOverall > startBudget.availableSp) {
    return { status: 'unavailable', reason: 'Mandatory base SP upgrades must fit opening SP before the first wave.', baseTotals, startingSp: startBudget.availableSp };
  }
  const bankUpgrade = groups.find(group => group.id === 'divine')?.upgrades.find(upgrade => upgrade.id === 'sp-bank');
  const bankLevel = baseInvestments.divine?.['sp-bank'] ?? 0;
  const bankPrice = bankUpgrade ? getTotalUpgradePrice(bankUpgrade, bankLevel) : 0;
  if (bankPrice === null || bankPrice > startBudget.availableSp) {
    return { status: 'unavailable', reason: 'The mandatory SP Bank level cannot be purchased from opening SP.', bankPrice, startingSp: startBudget.availableSp };
  }
  if (planningMode==='schedule' && baseTotals.totalSpOverall-bankPrice > bankPlan.maxCombatSpendAt(0)) {
    return {status:'unavailable',reason:'Mandatory base combat upgrades leave insufficient SP for a scheduled bank purchase.'};
  }
  if (planningMode==='schedule' && baseTotals.totalSpOverall-bankPrice+targetBudget.bankCost > availableSp) {
    return {status:'unavailable',reason:'Mandatory upgrades and scheduled bank levels exceed the target SP budget.'};
  }
  const inputUnits = snapshot.units ?? [];
  const hasEnteredDamagingUnit = inputUnits.some(unit => Number(unit.count) > 0);
  const general = snapshot.objectiveMode === 'general';
  if (!general && !hasEnteredDamagingUnit) return { status: 'unavailable', reason: 'Add a damaging build or select General estimate.' };
  const units = general ? [makeReferenceUnit()] : inputUnits;
  let state = baseInvestments;
  const targetSettings = settings.tocMode ? { ...settings, tocFloor: scoringRound } : { ...settings, round: scoringRound };
  const targetResolved = resolveScenario(targetSettings);
  if (targetResolved.status !== 'supported') return { status: 'unavailable', reason: targetResolved.reason };
  let last = scoreCandidate(snapshot, state, units, config, targetSettings, targetResolved);
  if (!last.score || (!general && !finiteNonnegative(last.army.ordinaryDps))) {
    return { status: 'unavailable', reason: general ? 'The reference Amon calculation is unavailable.' : 'Resolve incomplete build units or select General estimate.' };
  }
  if (!general && !(last.army.spellInclusiveDps > 0)) return { status: 'unavailable', reason: 'Add a damaging build or select General estimate.' };
  const baseScore = last.score;
  const cannonEnabled = settings.abilitiesEnabled !== false && settings.abilityToggles?.['karax-champion:PhaseCannon'] !== false;
  const usesBasicRank = units.some(unit => unit.unitId === 'karax-champion' && Number(unit.count) > 0
    && (unit.servitorBasicRank == null || (cannonEnabled && unit.cannonAttackUptimePercent !== 0)));
  const definitions = candidateDefinitions(groups, usesBasicRank);
  const maxEvaluations = Math.max(1, Math.floor(Number(snapshot.maxEvaluations) || 3500));
  const maxMilliseconds = Math.max(100, Math.floor(Number(snapshot.maxMilliseconds) || 8000));
  let evaluations = 1;
  let reusedScores = 0;
  let bounded = false;
  let globalLimitReached = false;
  let searchLimitReason = null;
  let gpHeuristicApplied = false;
  const skippedRecommendations = [];
  const skippedKeys = new Set();
  let spentSp = baseTotals.totalSpOverall;
  let spentEp = baseTotals.totalEpOverall;
  const steps = [];
  const schedule = [];
  const memo = new Map();
  const key = investments => `${currentWave}:${investments.divine?.['sp-bank'] ?? 0}:${definitions.map(def => levelOf(investments, def)).join(',')}`;
  let currentWave = scoringRound;
  let currentSettings = targetSettings;
  let currentResolved = targetResolved;
  memo.set(key(state), last);
  // Only a target allocation can be applied mid-search. A bank schedule
  // needs the full sequence of validated checkpoint purchases first.
  let pending = null;
  let record = metric(baseScore);
  const observe = (investments,score) => {
    if (!onBest || planningMode!=='target' || !score || metric(score)<=record) return;
    record = metric(score);
    pending = {investments,score};
  };
  let lastPublication = startedAt;
  function publish(force=false) {
    if (!pending || shouldCancel() || (!force && performance.now()-lastPublication<350)) return;
    const {investments,score} = pending;
    pending = null;
    const totals = calculateUpgradeTotals(investments,groups);
    if (totals.unknownCostUpgrades.length || totals.totalSpOverall>availableSp || totals.totalEpOverall>availableEp) return;
    const purchases = [];
    for (const def of definitions) {
      const fromLevel=levelOf(baseInvestments,def),toLevel=levelOf(investments,def);
      if (toLevel===fromLevel) continue;
      if (toLevel<fromLevel || toLevel>def.upgrade.maxInvestments) return;
      purchases.push({wave:targetRound,groupId:def.groupId,upgradeId:def.upgradeId,name:def.name,
        currency:def.currency,fromLevel,toLevel,price:getIncrementalUpgradePrice(def.upgrade,fromLevel,toLevel-fromLevel)});
    }
    lastPublication = performance.now();
    onBest({status:'supported',engine:useRust?'Rust/WASM':'JavaScript',strategyId,planningMode,
      metric:maximizeDps?'dps':'coverage',objectiveMode:'build',rolling:selected.rollingMode,
      investments,baseScore,finalScore:score,totals,baseTotals,steps:purchases,selectedWave:targetRound,scoredThroughWave:targetRound,
      budget:{...targetBudget,availableSp,availableEp},remainingSp:availableSp-totals.totalSpOverall,
      remainingEp:availableEp-totals.totalEpOverall,evaluations,elapsedMs:lastPublication-startedAt,
      schedule:[{wave:targetRound,availableSp,availableEp,purchases,spentSp:totals.totalSpOverall,
        spentEp:totals.totalEpOverall,projectedCoverage:score.coverage}]});
  }
  const report = (phase, wave) => {
    publish(phase==='complete');
    onProgress({ phase, wave, evaluations, maxEvaluations,
    bestCoverage: last?.score?.coverage ?? baseScore.coverage, spentSp, spentEp, elapsedMs: performance.now() - startedAt });
  };
  const evaluate = async investments => {
    const cacheKey = key(investments);
    if (memo.has(cacheKey)) return memo.get(cacheKey);
    if (evaluations >= maxEvaluations || performance.now() - startedAt >= maxMilliseconds) {
      searchLimitReason=evaluations>=maxEvaluations ? 'evaluation-limit' : 'time-limit';
      bounded = true; globalLimitReached = true; return null;
    }
    const result = scoreCandidate(snapshot, investments, units, config, currentSettings, currentResolved);
    evaluations += 1;
    observe(investments,result.score);
    // Bound large reference searches. Short comparisons keep every score.
    if (maxEvaluations > 320 && memo.size >= 96) memo.delete(memo.keys().next().value);
    memo.set(cacheKey, result);
    if (evaluations % progressEvery === 0) {
      report('search', currentWave);
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    return result;
  };
  const currencyBundleBudget=(definition,budget)=>Math.max(1,Math.floor((definition.currency==='EP' ? budget.availableEp : budget.availableSp)/16));
  const candidateMoves = async (investments, currentScore, waveBudget, remainingSp, remainingEp) => {
    const result = [];
    for (const definition of definitions) {
      if (shouldCancel()) return null;
      const fromLevel = levelOf(investments, definition);
      if (fromLevel >= definition.upgrade.maxInvestments) continue;
      const price = getNextUpgradePrice(definition.upgrade, fromLevel);
      const remaining = definition.currency === 'EP' ? remainingEp : remainingSp;
      if (!Number.isFinite(price) || price <= 0 || price > remaining + TOLERANCE) continue;
      // SC2_FIXED_4096: levels and prices are integer decisions. Larger budgets
      // use bundles priced by exact paid-level totals, then refine the remainder.
      // Every bundle is scored through the existing fixed-point battle pipeline.
      let toLevel=fromLevel+1;
      const bundleBudget=Math.min(remaining, currencyBundleBudget(definition,waveBudget));
      if (!snapshot.singleStep && price < bundleBudget) {
        let low=toLevel, high=definition.upgrade.maxInvestments;
        while (low<high) {
          const mid=Math.ceil((low+high)/2);
          const cost=getIncrementalUpgradePrice(definition.upgrade,fromLevel,mid-fromLevel);
          if (Number.isFinite(cost) && cost<=bundleBudget) low=mid;
          else high=mid-1;
        }
        toLevel=low;
      }
      const bundlePrice=getIncrementalUpgradePrice(definition.upgrade,fromLevel,toLevel-fromLevel);
      const nextState = withLevel(investments, definition, toLevel);
      const tested = await evaluate(nextState);
      if (!tested) break;
      if (!tested.score) continue;
      const gain = metric(tested.score) - metric(currentScore);
      if (!improves(metric(tested.score),metric(currentScore))) continue;
      const currencyBudget = definition.currency === 'EP' ? Math.max(1, waveBudget.availableEp) : Math.max(1, waveBudget.availableSp);
      let priority = gain / Math.max(Number.MIN_VALUE,metric(currentScore)) * currencyBudget / bundlePrice;
      // GP grants stat equivalents, not paid price tiers. This small scheduling
      // preference is a declared heuristic, never counted as an exact DPS gain.
      if (snapshot.resourceSettings?.gpEstimatesEnabled && definition.groupId === 'infinite' && waveBudget.round < targetRound) {
        priority *= 1.02;
        gpHeuristicApplied = true;
      }
      result.push({ definition, fromLevel, toLevel, price:bundlePrice, gain, priority, investments: nextState, tested });
    }
    result.sort(compareMoves);
    return result;
  };
  const selectMove = async (moves, investments, currentResult, waveBudget, remainingSp, remainingEp) => {
    if (strategyId === 'amon-greedy') {
      // The representative Amon estimate ranks SP choices. The full battle model
      // guards against spending on a non-improving recommended level.
      // EP has no Amon formula and uses exact marginal coverage.
      const amon = calculateUpgradeRecommendations({ army: currentResult.army, units, investments, config });
      for (const recommendation of amon.recommendations) {
        const definition = definitions.find(candidate => candidate.groupId === recommendation.groupId && candidate.upgradeId === recommendation.upgradeId);
        if (!definition || definition.currency !== 'SP') continue;
        const bundled=moves.find(move=>move.definition===definition);
        if (bundled) return {...bundled,approximate:true};
        const fromLevel = levelOf(investments, definition);
        const price = getNextUpgradePrice(definition.upgrade, fromLevel);
        if (!Number.isFinite(price) || price <= 0 || price > remainingSp + TOLERANCE) continue;
        const nextState = withLevel(investments, definition, fromLevel + 1);
        const tested = await evaluate(nextState);
        if (!tested?.score) continue;
        if (!improves(tested.score.coverage,currentResult.score.coverage)) {
          const key = `${currentWave}/${definition.groupId}/${definition.upgradeId}`;
          if (!skippedKeys.has(key)) {
            skippedKeys.add(key);
            skippedRecommendations.push({ wave: currentWave, groupId: definition.groupId,
              upgradeId: definition.upgradeId, reason: 'Amon recommended this level, but the full battle model found no positive coverage gain.' });
          }
          continue;
        }
        return { definition, fromLevel, price, gain: tested.score.coverage - currentResult.score.coverage,
          priority: 0, investments: nextState, tested, approximate: true };
      }
      return moves.find(move => move.definition.currency === 'EP') ?? null;
    }
    let selected = moves[0] ?? null;
    if (strategyId === 'beam' && moves.length > 1 && !globalLimitReached) {
      // Two-ply bounded lookahead over the strongest first moves. This can
      // choose a weaker first purchase that forms a stronger affordable pair.
      let bestPair = -Infinity;
      for (const first of moves.slice(0, 3)) {
        const secondMoves = await candidateMoves(first.investments, first.tested.score, waveBudget,
          remainingSp - (first.definition.currency === 'SP' ? first.price : 0),
          remainingEp - (first.definition.currency === 'EP' ? first.price : 0));
        if (secondMoves === null) return null;
        const pairGain = first.gain + (secondMoves[0]?.gain ?? 0);
        if (pairGain > bestPair) { bestPair = pairGain; selected = first; }
        if (globalLimitReached) break;
      }
    }
    return selected;
  };
  const stageEvaluationLimit = Math.max(40, Math.floor(maxEvaluations / Math.max(1, checkpoints.length)));
  report('start', checkpoints[0]);
  for (const wave of checkpoints) {
    if (shouldCancel()) return cancelledResult();
    currentWave = wave;
    const rawBudget = bankPlan.budgetAt(wave);
    const bankChanges=planningMode==='schedule' ? bankPlan.bankChanges.filter(change=>change.wave===wave) : [];
    for (const change of bankChanges) {
      const bankDefinition={groupId:'divine',upgradeId:'sp-bank'};
      state=withLevel(state,bankDefinition,change.level);
      spentSp+=change.price;
    }
    // SP amounts and bank levels are discrete counts. Reserve future bank
    // purchases against pre-payout resources; combat stats still use SC2_FIXED_4096.
    const waveBudget = { ...rawBudget, availableSp: Math.min(availableSp, rawBudget.availableSp), availableEp: Math.min(availableEp, rawBudget.availableEp) };
    const combatSpCap=planningMode==='schedule' ? Math.min(availableSp,bankPlan.combatSpCapAt(wave),availableSp-(targetBudget.bankCost-rawBudget.bankCost)) : waveBudget.availableSp;

    if (globalLimitReached) {
      schedule.push({ wave, availableSp: waveBudget.availableSp, availableEp: waveBudget.availableEp, bankChanges,
        spentSp, spentEp, purchases: [], scoreContext: 'wave-scenario', projectedCoverage: null, notEvaluated: true });
      continue;
    }
    // Cast counts describe the selected target. Explicit earlier schedule
    // checkpoints use no target shrine casts.
    const checkpointSettings = wave === scoringRound || settings.shrineCasts === undefined
      ? settings : { ...settings, shrineCasts: {} };
    currentSettings = settings.tocMode ? { ...checkpointSettings, tocFloor: wave } : { ...checkpointSettings, round: wave };
    currentResolved = resolveScenario(currentSettings);
    last = await evaluate(state);
    if (!last?.score) {
      if (globalLimitReached) {
        schedule.push({ wave, availableSp: waveBudget.availableSp, availableEp: waveBudget.availableEp, bankChanges,
          spentSp, spentEp, purchases: [], scoreContext: 'wave-scenario', projectedCoverage: null, notEvaluated: true });
        continue;
      }
      return { status: 'error', reason: `Wave ${wave} could not be scored by the battle calculator.` };
    }
    const purchases = [];
    const stageStartEvaluations = evaluations;
    if (useRust) {
      // SC2_FIXED_4096: Rust owns integer allocation and exchanges. Only
      // scalar expected scores cross back. Do not cache entire army graphs.
      // Only target mode has identical manual floors and wave context in
      // both passes. Store at most the quick pass's compact score objects.
      const reuse = planningMode==='target' ? snapshot[quickScores] : null;
      const baseLevels = definitions.map(def => levelOf(state,def));
      const cache = new Map();
      const combat = { modifiers:new Map(), hits:[] };
      const additions = [];
      const resume = background && rustMode===3 && planningMode==='target' && !general && !snapshot.singleStep;
      const adaptive=resume && background.due;
      let deadline=adaptive ? Infinity : startedAt+maxMilliseconds;
      const hardStop=deadline+(background?.extraMs ?? 120000);
      let paused=false;
      let sliceStart=evaluations;
      const instance = new WebAssembly.Instance(wasmModule, { battle: {
        field(i,col) {
          const def = definitions[i];
          return col === 0 ? baseLevels[i] : col === 1 ? def.upgrade.maxInvestments : Number(def.currency === 'EP');
        },
        cost(i,from,to) {
          return getIncrementalUpgradePrice(definitions[i].upgrade,from,to-from) ?? Infinity;
        },
        score(pointer) {
          if (shouldCancel() || evaluations-stageStartEvaluations >= stageEvaluationLimit) return NaN;
          const now=performance.now();
          if (resume && evaluations<maxEvaluations && now>=deadline && now<hardStop && evaluations>sliceStart) {
            paused=true;
            return NaN;
          }
          if (evaluations >= maxEvaluations || now >= deadline) {
            searchLimitReason = evaluations >= maxEvaluations ? 'evaluation-limit' : 'time-limit';
            bounded = globalLimitReached = true;
            return NaN;
          }
          // Reconstruct Rust's deterministic search from the scalar cache.
          // Only previously unseen allocations consume an evaluation.
          const levels = new Uint32Array(instance.exports.memory.buffer,pointer,definitions.length);
          const id = levels.join(',');
          if (cache.has(id)) return cache.get(id);
          if (adaptive && ((evaluations>sliceStart && atIdleBoundary(evaluations)) ||
              background.due(evaluations-sliceStart))) {
            paused=true;
            return NaN;
          }
          let candidate = state;
          for (let i=0;i<levels.length;i++) {
            if (levels[i] !== baseLevels[i]) candidate = withLevel(candidate,definitions[i],levels[i]);
          }
          let score = reuse?.scores.get(id);
          if (score) {
            reusedScores++;
          } else {
            score = withTrialCache(combat,()=>
              scoreCandidate(snapshot,candidate,units,config,currentSettings,currentResolved).score);
            if (score && reuse?.collect) reuse.scores.set(id,score);
          }
          // Cached candidates still occupy their original search slot. This
          // preserves the quick/deep algorithm choice and evaluation limit.
          observe(candidate,score);
          evaluations++;
          if (evaluations % progressEvery === 0) report('search',wave);
          const value = score ? metric(score) : -Infinity;
          cache.set(id,value);
          return value;
        },
        emit(i,toLevel) { additions.push({definition:definitions[i],fromLevel:baseLevels[i],toLevel}); },
      }});
      // The original limit selects the algorithm and must stay fixed across slices.
      const limit=Math.min(stageEvaluationLimit,maxEvaluations-evaluations);
      for (;;) {
        instance.exports.search(definitions.length,combatSpCap-spentSp,waveBudget.availableEp-spentEp,
          metric(last.score),rustMode,Boolean(snapshot.singleStep),limit);
        if (!paused || shouldCancel()) break;
        publish(!adaptive || lastPublication===startedAt || atIdleBoundary(evaluations));
        report(adaptive && background.idle() ? 'idle' : 'background',wave);
        if (shouldCancel()) return cancelledResult();
        await background.yield(evaluations);
        if (shouldCancel()) return cancelledResult();
        const now=performance.now();
        if (now>=hardStop) {
          searchLimitReason='time-limit';
          bounded=globalLimitReached=true;
          break;
        }
        if (!adaptive) deadline=Math.min(hardStop,now+(background.sliceMs ?? 3000));
        sliceStart=evaluations;
        paused=false;
        additions.length=0;
      }
      if (shouldCancel()) return cancelledResult();
      // Reconstruct the final allocation only. Tentative swaps are never
      // actual purchases, and cannot sell levels from earlier checkpoints.
      for (const move of additions) {
        const {definition,fromLevel,toLevel} = move;
        move.price = getIncrementalUpgradePrice(definition.upgrade,fromLevel,toLevel-fromLevel);
        state = withLevel(state,definition,toLevel);
        const next = scoreCandidate(snapshot,state,units,config,currentSettings,currentResolved);
        if (!next.score || !finiteNonnegative(move.price)) return {status:'error',reason:'Invalid allocation.'};
        const step = makeStep(move,wave,last.score.coverage,next.score.coverage);
        purchases.push(step);
        steps.push(step);
        if (definition.currency === 'EP') spentEp += move.price;
        else spentSp += move.price;
        last = next;
      }
      if (spentSp > combatSpCap || spentEp > waveBudget.availableEp) return {status:'error',reason:'Checkpoint budget exceeded.'};
    }
    while (!useRust && !globalLimitReached && evaluations - stageStartEvaluations < stageEvaluationLimit) {
      if (shouldCancel()) return cancelledResult();
      const remainingSp = combatSpCap - spentSp;
      const remainingEp = waveBudget.availableEp - spentEp;
      if (remainingSp < 0 && remainingEp < 0) break;
      const moves = await candidateMoves(state, last.score, waveBudget, remainingSp, remainingEp);
      if (moves === null) return cancelledResult();
      if (!moves.length && strategyId !== 'amon-greedy') break;
      const selected = await selectMove(moves, state, last, waveBudget, remainingSp, remainingEp);
      if (shouldCancel()) return cancelledResult();
      if (!selected) break;
      const step = makeStep(selected, wave, last.score.coverage, selected.tested.score.coverage);
      purchases.push(step); steps.push(step);
      state = selected.investments;
      last = selected.tested;
      if (selected.definition.currency === 'EP') spentEp += selected.price;
      else spentSp += selected.price;
      report('purchase', wave);
      if (snapshot.singleStep) break;
    }
    const stageBounded = !globalLimitReached && evaluations - stageStartEvaluations >= stageEvaluationLimit;
    if (stageBounded) bounded = true;
    if (!snapshot.singleStep && strategyId === 'beam' && purchases.length && !globalLimitReached && !stageBounded && !shouldCancel()) {
      // A one-for-one local swap of the final purchase is safe for the wave's
      // chronological ledger: earlier step scores and prices remain intact.
      const previousStep = purchases.at(-1);
      const previousDefinition = definitions.find(candidate => candidate.groupId === previousStep.groupId && candidate.upgradeId === previousStep.upgradeId);
      const reducedState = withLevel(state, previousDefinition, previousStep.fromLevel);
      const reduced = await evaluate(reducedState);
      if (reduced?.score) {
        const refundSp = previousStep.currency === 'SP' ? previousStep.price : 0;
        const refundEp = previousStep.currency === 'EP' ? previousStep.price : 0;
        const alternatives = await candidateMoves(reducedState, reduced.score, waveBudget,
          combatSpCap - spentSp + refundSp,
          waveBudget.availableEp - spentEp + refundEp);
        if (alternatives?.length) {
          const better = alternatives.reduce((best, move) => improves(metric(move.tested.score),metric(best.tested.score)) ? move : best);
          if (improves(metric(better.tested.score),metric(last.score))) {
            purchases.pop(); steps.pop();
            spentSp -= refundSp; spentEp -= refundEp;
            const replacement = makeStep(better, wave, reduced.score.coverage, better.tested.score.coverage);
            purchases.push(replacement); steps.push(replacement);
            state = better.investments; last = better.tested;
            if (better.definition.currency === 'SP') spentSp += better.price;
            else spentEp += better.price;
            report('local-improvement', wave);
          }
        }
      }
    }
    schedule.push({ wave, availableSp: waveBudget.availableSp, availableEp: waveBudget.availableEp, bankChanges,
      spentSp, spentEp, purchases, scoreContext: 'wave-scenario',
      projectedCoverage: last.score.coverage, searchLimited: stageBounded || globalLimitReached });
  }
  if (shouldCancel()) return cancelledResult();
  const totals = calculateUpgradeTotals(state, groups);
  const finalBudget = { ...targetBudget, availableSp, availableEp };
  if (totals.unknownCostUpgrades.length || totals.totalSpOverall > availableSp + TOLERANCE || totals.totalEpOverall > availableEp + TOLERANCE) {
    return { status: 'error', reason: 'The final plan failed its SP or EP affordability check.' };
  }
  const validated = scoreCandidate(snapshot, state, units, config, targetSettings, targetResolved);
  if (!validated.score) return { status: 'error', reason: 'The final plan could not be validated by the battle calculator.' };
  // SC2_FIXED_4096: coverage remains an analytical ratio; reuse the verified
  // final target score for reporting when the search evaluation limit is hit.
  last = validated;
  const firstStep = steps[0];
  const nextUpgrade = firstStep ? { groupId: firstStep.groupId, upgradeId: firstStep.upgradeId,
    groupLabel: groups.find(group => group.id === firstStep.groupId)?.label, name: firstStep.name,
    currency: firstStep.currency, price: firstStep.price, wave: firstStep.wave,
    gain: firstStep.scoreAfter - firstStep.scoreBefore, projectedCoverage: firstStep.scoreAfter,
    approximate: strategyId === 'amon-greedy' && firstStep.currency === 'SP' } : null;
  const result = { status: 'supported', engine:useRust ? 'Rust/WASM' : 'JavaScript', metric:maximizeDps ? 'dps' : 'coverage', rolling:selected.rollingMode, strategyId, planningMode, searchLimitReason, objectiveMode: general ? 'general' : 'build',
    selectedWave: targetRound, scoredThroughWave: scoringRound,
    investments: state, baseScore, finalScore: validated.score, nextUpgrade, steps, schedule,
    totals, baseTotals, budget: finalBudget, evaluations, reusedScores, bounded,
    remainingSp:availableSp-totals.totalSpOverall,remainingEp:availableEp-totals.totalEpOverall,
    elapsedMs: performance.now() - startedAt,
    skippedRecommendations,
    gpEarlyInfiniteHeuristic: gpHeuristicApplied,
    scoreContext: 'wave-scenario' };
  report('complete', currentWave);
  return result;
}

export function improvesAutoScore(dps, coverage, high, priorCoverage, metric) {
  if (!Number.isFinite(dps) || !Number.isFinite(coverage) || dps < high) return false;
  if (metric === 'coverage' && coverage < priorCoverage) return false;
  return dps > high || coverage > priorCoverage;
}

// SC2_FIXED_4096: compare full-precision battle expectations, never rounded
// display values. Auto runs start from the manual floor in BOTH stages.
export async function optimizeAutomatically(snapshot, {
  wasmModule, background, shouldCancel = () => false, onProgress = () => {},
  onUpdate = () => {}, onStage = () => {},
} = {}) {
  const settings = snapshot.settings;
  const config = snapshot.config ?? defaultConfig;
  const units = snapshot.units ?? [];
  const general = snapshot.objectiveMode === 'general';
  const resolved = resolveScenario(settings);
  if (resolved.status !== 'supported') return {status:'unavailable',reason:resolved.reason};
  const actual = investments => scoreCandidate(snapshot,investments,units,config,settings,resolved).score;
  const current = snapshot.currentInvestments ?? snapshot.baseInvestments;
  const starting = units.length && current ? actual(current) : null;
  if (units.length && !starting) return {status:'unavailable',reason:'Resolve incomplete units before optimizing.'};
  let high = starting?.spellInclusiveDps ?? 0;
  let coverage = starting?.coverage ?? 0;
  const currentTotals = current && calculateUpgradeTotals(current,config.UPGRADE_GROUPS);
  let overBudget = false;
  let winner = null;
  const accept = (result,stage) => {
    if (shouldCancel() || result?.status !== 'supported' || !result.investments ||
        !(result.remainingSp >= 0 && result.remainingEp >= 0)) return;
    const measured = general && units.length ? actual(result.investments) : result.finalScore;
    if (!measured || !improvesAutoScore(measured.spellInclusiveDps,measured.coverage,high,coverage,result.metric)) return;
    high = measured.spellInclusiveDps;
    coverage = measured.coverage;
    winner = {...result, stage, armyDps:high};
    onUpdate(winner);
  };
  const scores = new Map();
  const adaptive=background?.due && usesAdaptivePacing(snapshot);
  for (const [stage,maxEvaluations,maxMilliseconds] of [['quick',320,8000],['deep',adaptive ? finalLimit : standardLimit,30000]]) {
    if (shouldCancel()) return cancelledResult();
    onStage(stage);
    if (adaptive) {
      await background.begin(stage);
      if (shouldCancel()) return cancelledResult();
    }
    const result = await optimizeUpgrades({...snapshot,maxEvaluations,maxMilliseconds,[quickScores]:{scores,collect:stage==='quick'}},{
      wasmModule, background:(adaptive || stage==='deep') ? background : undefined,
      shouldCancel, onProgress:progress=>onProgress({...progress,stage}),
      onBest:(adaptive || stage==='deep') && !general ? candidate=>accept(candidate,stage) : undefined,
    });
    if (shouldCancel() || result.status==='cancelled') return cancelledResult();
    if (result.status!=='supported') return winner ? {...winner,notice:result.reason} : result;
    overBudget = currentTotals && (currentTotals.totalSpOverall > result.budget.availableSp ||
      currentTotals.totalEpOverall > result.budget.availableEp);
    accept(result,stage);
    if (winner && stage==='deep') winner = {...winner,reusedScores:result.reusedScores};
  }
  if (!winner && overBudget) return {status:'unavailable',
    reason:'Your current upgrades exceed the new budget. Use Optimize upgrades to allow a lower-DPS plan.'};
  return winner ?? {status:'unchanged',reason:'Kept your current upgrades. No better affordable plan was found.'};
}
