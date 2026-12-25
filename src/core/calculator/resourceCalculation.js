import { calculateUpgradeTotals, getTotalUpgradePrice, sanitizeInvestmentValue } from './spUpgradeHelpers';
import { isTowerOfChallenge } from './calculatorHelpers';

export function calculateGpEstimate(settings = {}, options = {}) {
  const round = Number(settings.tocMode ? settings.tocFloor : settings.round);
  const supported = settings.tocMode || settings.gameMode === 'Classic';
  const gp = Math.max(0, Number(settings.gp) || 0);
  const levels = supported && gp >= 1 ? (Math.floor((gp - 1) / 12) + 1) * Math.floor(round / 5) * 0.75 / 4 : 0;
  const enabled = Boolean(options.gpEstimatesEnabled && supported);
  return { supported, enabled, round, levels, stats: {
    attackDamage: enabled ? levels * 0.4 : 0,
    attackSpeed: enabled ? levels * 0.2 : 0,
    critDamage: enabled ? levels * 0.488 : 0,
  } };
}

// SC2_FIXED_4096: the timer-expiry reward uses integer rounds and SP.
// MapScript 33427–33434 lists tenth-round payouts through 290. ToC
// stops after floor 90 and Hyper never reaches the round-120 payout.
const lastBankPayout = { Classic: 290, Eternal: 290, Hyper: 110, ToC: 90 };
export function spBankPayoutsThrough(settings, round) {
  const mode = isTowerOfChallenge(settings) ? 'ToC' : settings.gameMode;
  if (!Object.hasOwn(lastBankPayout,mode) || !Number.isFinite(round)) return null;
  return Math.floor(Math.max(0, Math.min(round, lastBankPayout[mode])) / 10);
}

// SC2_FIXED_4096: NA 23.5 MapScript 6397-6404, 6805, 7822-27,
// 17288-92, 20713-18 and 39086 use integer balances. Divide before
// multiplying, so a partial 100 SP block earns no rune bonus.
const whole = value => Number.isFinite(Number(value)) ? Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, Math.floor(Number(value)))) : 0;

export function startingResources(settings) {
  const xp = whole(settings.xp);
  const donationSp = whole(settings.donationSp);
  const runeSpPercent = whole(settings.runeSpPercent);
  const beforeRune = 2000 + xp + donationSp;
  const runeSp = Math.floor(beforeRune / 100) * runeSpPercent;
  const earnedEp = Math.min(10000, Math.floor(xp / 30000));
  return { xp, donationSp, runeSpPercent, runeSp, earnedEp,
    startingSp: beforeRune + runeSp, startingEp: earnedEp, availableEp: earnedEp };
}

// Purchases use the balance before the selected wave's timer expires.
export function calculateWaveBudget(settings = {}, investments = {}, groups = [], targetRound) {
  const round = Number(targetRound ?? (isTowerOfChallenge(settings) ? settings.tocFloor ?? settings.round : settings.round));
  const bankUpgrade = groups.find(g => g.id === 'divine')?.upgrades.find(u => u.id === 'sp-bank');
  const bankLevel = bankUpgrade ? sanitizeInvestmentValue(bankUpgrade, investments.divine?.['sp-bank'] ?? 0) : 0;
  const bankCost = bankUpgrade ? getTotalUpgradePrice(bankUpgrade, bankLevel) : 0;
  const bankPayouts = spBankPayoutsThrough(settings, round);
  const bankReturn = bankPayouts === null ? null : bankLevel * 1000 * bankPayouts;
  const bankReturnBeforeWave = bankPayouts === null ? null : bankLevel * 1000 * spBankPayoutsThrough(settings, round - 1);
  const income = startingResources(settings);
  // Explicit budget fixtures can still model an arbitrary balance. The website
  // always supplies donationSp and never restores manual starting balances.
  if (settings.startingSp != null || settings.startingEp != null) {
    income.startingSp = whole(settings.startingSp);
    income.startingEp = whole(settings.startingEp);
    income.availableEp = income.startingEp + income.earnedEp;
  }
  const {startingSp} = income;
  return {
    round, ...income,
    availableSp: startingSp + (bankReturnBeforeWave ?? 0),
    availableSpAfterWave: startingSp + (bankReturn ?? 0),
    bankLevel, bankCost, bankPayouts, bankReturn, bankReturnBeforeWave,
  };
}

export function calculateResources(settings = {}, options = {}, investments = {}, groups = []) {
  const totals = calculateUpgradeTotals(investments, groups);
  const selectedGroups = groups.filter(g => g.currency !== 'EP' && (options.includeInfinite || g.id !== 'infinite'));
  const knownBudgetSp = selectedGroups.reduce((sum, g) => sum + totals.groupTotals[g.id], 0);
  const unknown = totals.unknownCostUpgrades.filter(u => selectedGroups.some(g => g.id === u.groupId));
  const budgetSp = unknown.length ? null : knownBudgetSp;
  const budget = options.budgetOverride ?? calculateWaveBudget(settings, investments, groups, options?.targetRound);
  const { startingSp, bankReturn, bankCost } = budget;
  const unknownSp = totals.unknownCostUpgrades.filter(u => groups.find(g => g.id === u.groupId)?.currency !== 'EP');
  const unknownEp = totals.unknownCostUpgrades.filter(u => groups.find(g => g.id === u.groupId)?.currency === 'EP');
  const spentSp = unknownSp.length ? null : totals.totalSpOverall;
  const spentEp = unknownEp.length ? null : totals.totalEpOverall;
  const remainingSp = spentSp === null ? null : budget.availableSp - spentSp;
  const remainingEp = spentEp === null ? null : budget.availableEp - spentEp;
  return { ...totals, ...budget, knownBudgetSp, budgetSp, unknown, unknownSp, unknownEp,
    spentSp, spentEp, remainingSp, remainingEp,
    affordable: remainingSp !== null && remainingEp !== null && remainingSp >= 0 && remainingEp >= 0,
    bankNet: bankReturn === null ? null : bankReturn - bankCost,
    remainingSpAfterWave: spentSp === null || bankReturn === null ? null : budget.availableSpAfterWave - spentSp,
    remainingStart: budgetSp === null ? null : startingSp - budgetSp,
    remainingTarget: budgetSp === null || bankReturn === null ? null : startingSp + bankReturn - budgetSp,
    epXpEstimate: totals.totalEpOverall * 30000,
    gp: calculateGpEstimate(settings, options),
  };
}

export function calculateIngredients(units, recipes, supports = {}) {
  const ingredients = {}, missing = [], counted = new Set(), directRecipes = new Map();
  const supportUnits = [['stukov', 'stukov'], ['talTempest', 'tal-tempest'], ['tassadar', 'tassadar'], ['vessel', 'vessel']].map(([key, unitId]) => ({ unitId, count: supports[key] ?? 0 }));
  for (const unit of [...units, ...supportUnits]) {
    const count = Math.max(0, Math.floor(Number(unit.count) || 0));
    if (!count) continue;
    // Helper is granted rather than assembled from tower ingredients.
    if (unit.unitId==='helper-roachling') continue;
    const recipe = recipes[unit.unitId];
    if (!recipe) { missing.push({ entryId: unit.entryId, name: unit.name ?? unit.unitId, count }); continue; }
    if (recipe.countPolicy === 'once-when-present' && counted.has(unit.unitId)) continue;
    counted.add(unit.unitId);
    const quantity = recipe.countPolicy === 'once-when-present' ? 1 : count;
    if (recipe.immediateIngredients) {
      const row = directRecipes.get(unit.unitId) ?? { unitId: unit.unitId, name: unit.name ?? unit.unitId, count: 0, text: recipe.recipeText };
      row.count += quantity;
      directRecipes.set(unit.unitId, row);
      continue;
    }
    for (const [ingredient, amount] of Object.entries(recipe.ingredients)) ingredients[ingredient] = (ingredients[ingredient] ?? 0) + amount * quantity;
  }
  return { ingredients, missing, directRecipes: [...directRecipes.values()], incomplete: missing.length > 0 || directRecipes.size > 0,
    total: Object.values(ingredients).reduce((sum, n) => sum + n, 0) };
}
