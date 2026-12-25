import { calculateWaveBudget, spBankPayoutsThrough } from './resourceCalculation';
import { getTotalUpgradePrice, sanitizeInvestmentValue } from './spUpgradeHelpers';

const unavailable = reason => ({ status:'unavailable', reason });
const wholeInput = value => (typeof value === 'number' || typeof value === 'string')
  && String(value).trim() !== '' && Number.isSafeInteger(Number(value));

// SC2_FIXED_4096: this ledger uses integer waves, paid bank levels, SP prices
// and 1,000-SP payouts, not engine fixed modifiers. Keep whole resource totals
// exact within the safe-integer range; do not quantize wide SP balances to fixed.
// User-scheduled upgrades are bought BEFORE the payout at their wave. Future
// combat purchases reserve enough money to honor every later bank purchase.
export function buildOptimizerBankPlan(settings = {}, baseInvestments = {}, groups = [], targetRound, bankSchedule = []) {
  if (!wholeInput(targetRound) || Number(targetRound)<0) return unavailable('Choose a valid target wave for the SP Bank plan.');
  const target=Number(targetRound);
  if (!Array.isArray(bankSchedule)) return unavailable('SP Bank upgrades must be a list of wave and level entries.');
  const bankUpgrade=groups.find(group=>group.id==='divine')?.upgrades.find(upgrade=>upgrade.id==='sp-bank');
  if (!bankUpgrade && bankSchedule.length) return unavailable('This calculator has no SP Bank upgrade to schedule.');
  const start=calculateWaveBudget(settings,baseInvestments,groups,0);
  const baseBankLevel=bankUpgrade ? sanitizeInvestmentValue(bankUpgrade,baseInvestments.divine?.['sp-bank']??0) : 0;
  const baseBankCost=bankUpgrade ? getTotalUpgradePrice(bankUpgrade,baseBankLevel) : 0;
  if (!Number.isSafeInteger(baseBankCost) || baseBankCost<0) return unavailable('The starting SP Bank level has an unavailable or invalid price.');
  if (baseBankCost>start.availableSp) return unavailable('The starting SP Bank level must be affordable from opening SP.');
  const paysBank=start.bankPayouts!==null;
  if (!paysBank && bankSchedule.length) return unavailable('Choose a supported mode for scheduled SP Bank payouts.');
  const rows=[];
  for (const row of bankSchedule) {
    if (!row || !wholeInput(row.wave) || !wholeInput(row.level)) return unavailable('Each SP Bank upgrade needs a whole wave and bank level.');
    const wave=Number(row.wave),level=Number(row.level);
    if (wave<1 || wave>target) return unavailable(`SP Bank upgrade waves must be between 1 and ${target}.`);
    if (level<1 || level>bankUpgrade.maxInvestments) return unavailable(`SP Bank levels must be between 1 and ${bankUpgrade.maxInvestments}.`);
    rows.push({wave,level});
  }
  rows.sort((a,b)=>a.wave-b.wave);
  let previousWave=0,previousLevel=baseBankLevel,previousCost=baseBankCost;
  const bankChanges=[];
  for (const row of rows) {
    if (row.wave===previousWave) return unavailable('Choose only one SP Bank level for each upgrade wave.');
    if (row.level<=previousLevel) return unavailable('Scheduled SP Bank levels must increase from the starting bank level.');
    const bankCost=getTotalUpgradePrice(bankUpgrade,row.level);
    if (!Number.isSafeInteger(bankCost) || bankCost<previousCost) return unavailable('A scheduled SP Bank level has an unavailable or invalid price.');
    bankChanges.push({...row,fromLevel:previousLevel,price:bankCost-previousCost,bankCost});
    previousWave=row.wave;previousLevel=row.level;previousCost=bankCost;
  }
  const validateWave = wave => {
    if (!wholeInput(wave) || Number(wave)<0 || Number(wave)>target) throw new RangeError(`Bank budget wave must be between 0 and ${target}.`);
    return Number(wave);
  };
  const bankReturnAt = wave => {
    if (!paysBank) return null;
    const completedPayouts=spBankPayoutsThrough(settings,wave);
    let result=baseBankLevel*completedPayouts*1000;
    for (const change of bankChanges) {
      if (change.wave>wave) break;
      const payouts=completedPayouts-spBankPayoutsThrough(settings,change.wave-1);
      result+=(change.level-change.fromLevel)*payouts*1000;
    }
    return result;
  };
  for (const change of bankChanges) {
    change.bankReturnBeforePurchase=bankReturnAt(change.wave-1);
    change.availableSpBeforePurchase=start.startingSp+change.bankReturnBeforePurchase;
    if (!Number.isSafeInteger(change.availableSpBeforePurchase)) return unavailable('The scheduled SP balance exceeds the supported integer range.');
    if (change.bankCost>change.availableSpBeforePurchase) return unavailable(`SP Bank level ${change.level} cannot be funded before the payout at wave ${change.wave}. Choose a later wave or a lower level.`);
  }
  const budgetAt = value => {
    const wave=validateWave(value);
    const active=bankChanges.filter(change=>change.wave<=wave).at(-1);
    const bankReturnBeforeWave=bankReturnAt(wave-1),bankReturn=bankReturnAt(wave);
    return {...calculateWaveBudget(settings,baseInvestments,groups,wave),
      availableSp:start.startingSp+(bankReturnBeforeWave??0),
      availableSpAfterWave:start.startingSp+(bankReturn??0),bankReturn,bankReturnBeforeWave,
      bankLevel:active?.level??baseBankLevel,bankCost:active?.bankCost??baseBankCost};
  };
  const targetBudget=budgetAt(target);
  if (!Number.isSafeInteger(targetBudget.availableSp) || !Number.isSafeInteger(targetBudget.availableSpAfterWave))
    return unavailable('The target SP balance exceeds the supported integer range.');
  const maxCombatSpendAt = value => {
    const wave=validateWave(value),current=budgetAt(wave);
    const futureLimits=bankChanges.filter(change=>change.wave>wave)
      .map(change=>change.availableSpBeforePurchase-change.bankCost);
    return Math.min(current.availableSp-current.bankCost,...futureLimits);
  };
  const safeSpendingCapAt = wave => budgetAt(wave).bankCost+maxCombatSpendAt(wave);
  return {status:'supported',baseBankLevel,baseBankCost,bankChanges,targetBudget,
    budgetAt,maxCombatSpendAt,safeSpendingCapAt,combatSpCapAt:safeSpendingCapAt};
}
