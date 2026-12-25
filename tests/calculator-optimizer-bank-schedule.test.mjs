import assert from 'node:assert/strict';
import test from 'node:test';
import {withCalculatorModules} from '../scripts/calculator/load-calculator-modules.mjs';
const groups=[{id:'divine',currency:'SP',upgrades:[{id:'sp-bank',maxInvestments:5,costModel:{type:'linear',base:1000,perLevel:1000}}]}];
const settings={gameMode:'Classic',startingSp:1000,startingEp:2,xp:90000};

test('scheduled bank payouts use only levels active at each payout, with integer prices',async()=>withCalculatorModules(async({loadModule})=>{
 const {buildOptimizerBankPlan}=await loadModule('/src/core/calculator/optimizerBankSchedule.js');
 const exact=buildOptimizerBankPlan(settings,{},groups,30,[{wave:10,level:1}]);
 assert.equal(exact.status,'supported',exact.reason);
 assert.equal(exact.budgetAt(9).bankReturn,0);assert.equal(exact.budgetAt(10).bankReturn,1000);
 assert.equal(exact.targetBudget.bankReturn,3000);assert.equal(exact.targetBudget.availableSp,3000);
 assert.equal(exact.budgetAt(10).availableSp,1000);assert.equal(exact.budgetAt(10).availableSpAfterWave,2000);
 assert.equal(exact.budgetAt(11).availableSp,2000);
 assert.equal(exact.targetBudget.availableSpAfterWave,4000);
 assert.equal(exact.targetBudget.availableEp,5);assert.equal(exact.targetBudget.bankCost,1000);
 assert.equal(exact.bankChanges[0].price,1000);
 const late=buildOptimizerBankPlan(settings,{},groups,30,[{wave:11,level:1}]);
 assert.equal(late.status,'supported');assert.equal(late.budgetAt(19).bankReturn,0);
 assert.equal(late.targetBudget.bankReturn,2000);assert.equal(late.targetBudget.availableSp,2000);
 assert.equal(late.targetBudget.availableSpAfterWave,3000);
 const fixed=buildOptimizerBankPlan({...settings,startingSp:2000},{divine:{'sp-bank':1}},groups,30);
 assert.equal(fixed.status,'supported');assert.equal(fixed.targetBudget.bankReturn,3000);
 assert.equal(fixed.bankChanges.length,0);assert.equal(fixed.baseBankLevel,1);
}));

test('bank upgrades cannot borrow their own payout and future costs reserve combat money',async()=>withCalculatorModules(async({loadModule})=>{
 const {buildOptimizerBankPlan}=await loadModule('/src/core/calculator/optimizerBankSchedule.js');
 const impossible=buildOptimizerBankPlan({...settings,startingSp:0},{},groups,30,[{wave:10,level:1}]);
 assert.equal(impossible.status,'unavailable');assert.match(impossible.reason,/before the payout/);
 const plan=buildOptimizerBankPlan({...settings,startingSp:2000},{divine:{'sp-bank':1}},groups,30,[{wave:20,level:2}]);
 assert.equal(plan.status,'supported',plan.reason);
 assert.equal(plan.bankChanges[0].price,2000);assert.equal(plan.bankChanges[0].availableSpBeforePurchase,3000);
 assert.equal(plan.maxCombatSpendAt(0),0);assert.equal(plan.safeSpendingCapAt(0),1000);
 assert.equal(plan.budgetAt(10).availableSp,2000);assert.equal(plan.safeSpendingCapAt(10),1000);
 assert.equal(plan.budgetAt(20).bankCost,3000);assert.equal(plan.budgetAt(20).bankReturn,3000);
 assert.equal(plan.maxCombatSpendAt(20),0);assert.equal(plan.safeSpendingCapAt(20),3000);
 assert.equal(plan.maxCombatSpendAt(21),2000);assert.equal(plan.safeSpendingCapAt(21),5000);
 assert.equal(plan.targetBudget.bankReturn,5000);assert.equal(plan.targetBudget.availableSp,5000);
 assert.equal(plan.targetBudget.availableSpAfterWave,7000);
 const multi=buildOptimizerBankPlan({...settings,startingSp:3000},{divine:{'sp-bank':1}},groups,40,[{wave:30,level:3},{wave:20,level:2}]);
 assert.equal(multi.status,'supported',multi.reason);assert.deepEqual(multi.bankChanges.map(row=>row.wave),[20,30]);
 assert.equal(multi.maxCombatSpendAt(20),0);assert.equal(multi.safeSpendingCapAt(20),3000);
 assert.equal(multi.budgetAt(30).bankReturn,6000);assert.equal(multi.maxCombatSpendAt(30),0);assert.equal(multi.maxCombatSpendAt(31),3000);
}));

test('scheduled bank plans reject invalid and unfundable levels instead of clamping or rewriting dates',async()=>withCalculatorModules(async({loadModule})=>{
 const {buildOptimizerBankPlan}=await loadModule('/src/core/calculator/optimizerBankSchedule.js');
 for (const rows of [[{wave:0,level:1}],[{wave:31,level:1}],[{wave:10.5,level:1}],[{wave:10,level:1.5}],[{wave:10,level:6}],[{wave:10,level:1},{wave:10,level:2}],[{wave:10,level:2},{wave:20,level:1}],[{wave:10,level:''}],[{wave:10,level:' '}],[{wave:true,level:1}],[{wave:10,level:true}]]) {
  assert.equal(buildOptimizerBankPlan({...settings,startingSp:100000},{},groups,30,rows).status,'unavailable');
 }
 assert.equal(buildOptimizerBankPlan({...settings,startingSp:0},{divine:{'sp-bank':1}},groups,30).status,'unavailable');
 assert.equal(buildOptimizerBankPlan(settings,{divine:{'sp-bank':1}},groups,30,[{wave:20,level:1}]).status,'unavailable');
 assert.equal(buildOptimizerBankPlan(settings,{},groups,true).status,'unavailable');
 assert.equal(buildOptimizerBankPlan({...settings,gameMode:'Other'},{},groups,30,[{wave:10,level:1}]).status,'unavailable');
 const toc=buildOptimizerBankPlan({...settings,gameMode:'Other',tocMode:true},{},groups,30,[{wave:10,level:1}]);
 assert.equal(toc.status,'supported');assert.equal(toc.targetBudget.bankReturn,3000);
 assert.throws(()=>toc.budgetAt(31),RangeError);
}));


test('baseline and fixed schedules respect the native mode cutoffs', async () => withCalculatorModules(async ({ loadModule }) => {
 const { buildOptimizerBankPlan } = await loadModule('/src/core/calculator/optimizerBankSchedule.js');
 const cases = [['Classic', 300, 29, 29], ['Eternal', 300, 29, 29], ['Hyper', 115, 11, 11], ['ToC', 90, 8, 9]];
 for (const [gameMode, wave, priorPayouts, completedPayouts] of cases) {
  const modeSettings = { ...settings, gameMode };
  const baseline = buildOptimizerBankPlan(modeSettings, {}, groups, wave);
  const fixed = buildOptimizerBankPlan(modeSettings, { divine: { 'sp-bank': 1 } }, groups, wave);
  const scheduled = buildOptimizerBankPlan(modeSettings, {}, groups, wave, [{ wave: 10, level: 1 }]);
  assert.equal(baseline.status, 'supported', baseline.reason);
  assert.equal(baseline.targetBudget.availableSp, 1000);
  assert.equal(baseline.targetBudget.availableSpAfterWave, 1000);
  for (const plan of [fixed, scheduled]) {
   assert.equal(plan.status, 'supported', plan.reason);
   assert.equal(plan.targetBudget.availableSp, 1000 + 1000 * priorPayouts, gameMode);
   assert.equal(plan.targetBudget.availableSpAfterWave, 1000 + 1000 * completedPayouts, gameMode);
  }
 }
}));
