import test from 'node:test';
import assert from 'node:assert/strict';
import { withCalculatorModules } from '../scripts/calculator/load-calculator-modules.mjs';

const unit = (id = 'amon', changes = {}) => ({ unitId: id, entryId: id, count: 1, rank: 'B', level: 0,
  armor: 0, lb: 0, jewel: 'none', xnkFixedAttacks: true, ...changes });

test('automatic optimizer preserves manual base, prices both currencies, and validates coverage', async () => {
  await withCalculatorModules(async ({ config, state, loadModule, helpers }) => {
    const { optimizeUpgrades } = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved = state.createDefaultCalculatorState(config);
    const baseInvestments = helpers.buildInitialInvestments(config.UPGRADE_GROUPS);
    baseInvestments.rookie['atk-dmg-i'] = 1;
    baseInvestments.divine['sp-bank'] = 1;
    baseInvestments.beginner.life = 1; // unknown-price utility base must block a false affordability claim
    const input = { settings: { ...saved.calculatorSettings, difficulty: 'Normal', round: 180,
      startingSp: 12000, startingEp: 1, xp: 30000 }, units: [unit()], jewels: saved.jewels,
      runeLoadouts: saved.runeLoadouts, buffs: saved.buffState, resourceSettings: saved.resourceSettings,
      sandboxState: saved.sandboxState, additionalRuneState: saved.additionalRuneState,
      baseInvestments, maxEvaluations: 120 };
    const unknown = await optimizeUpgrades(input);
    assert.equal(unknown.status, 'unavailable');
    assert.match(unknown.reason, /unknown price/i);
    baseInvestments.beginner.life = 0;
    const result = await optimizeUpgrades(input);
    assert.equal(result.status, 'supported', result.reason);
    assert(result.finalScore.coverage >= result.baseScore.coverage);
    assert(result.totals.totalSpOverall <= result.budget.availableSp);
    assert(result.totals.totalEpOverall <= result.budget.availableEp);
    assert.equal(result.investments.rookie['atk-dmg-i'] >= 1, true);
    assert.equal(result.investments.divine['sp-bank'], 1);
    assert(result.steps.every(step => step.wave === 180));
    assert.deepEqual(result.schedule.map(row => row.wave), [180]);
    assert(result.schedule[0].availableSp > input.settings.startingSp);
    assert(result.nextUpgrade);
    assert.equal(result.nextUpgrade.wave, result.steps[0].wave);
    assert.equal(result.nextUpgrade.upgradeId, result.steps[0].upgradeId);
    assert.equal(result.steps[0].scoreContext, 'wave-scenario');
    assert.equal(result.steps[0].scoreBefore, result.baseScore.coverage);
    const recomputed = helpers.calculateUpgradeTotals(result.investments, config.UPGRADE_GROUPS);
    assert.deepEqual(recomputed.totalSpOverall, result.totals.totalSpOverall);
    assert.deepEqual(recomputed.totalEpOverall, result.totals.totalEpOverall);
  });
});

test('all strategies provide a bounded feasible result and general reference mode', async () => {
  await withCalculatorModules(async ({ config, state, loadModule }) => {
    const { optimizeUpgrades, OPTIMIZATION_STRATEGIES } = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved = state.createDefaultCalculatorState(config);
    const input = { settings: { ...saved.calculatorSettings, difficulty: 'Normal', round: 180,
      startingSp: 300, startingEp: 1, xp: 0 }, units: [unit()], jewels: saved.jewels,
      runeLoadouts: saved.runeLoadouts, buffs: saved.buffState, resourceSettings: saved.resourceSettings,
      sandboxState: saved.sandboxState, additionalRuneState: saved.additionalRuneState,
      baseInvestments: saved.spInvestments, maxEvaluations: 140 };
    const {readFileSync} = await import('node:fs');
    const wasmModule = await WebAssembly.compile(readFileSync('src/core/calculator/spOptimizer.wasm'));
    for (const strategy of OPTIMIZATION_STRATEGIES) {
      const result = await optimizeUpgrades({ ...input, strategyId: strategy.id, metric:'coverage' },{wasmModule});
      assert.equal(result.status, 'supported', `${strategy.id}: ${result.reason}`);
      assert(result.finalScore.coverage >= result.baseScore.coverage);
      assert(result.totals.totalSpOverall <= result.budget.availableSp);
      assert(result.totals.totalEpOverall <= result.budget.availableEp);
      assert(result.nextUpgrade);
    }
    const missing = await optimizeUpgrades({ ...input, units: [] });
    assert.equal(missing.status, 'unavailable');
    const general = await optimizeUpgrades({ ...input, units: [], objectiveMode: 'general' });
    assert.equal(general.status, 'supported', general.reason);
    assert.equal(general.objectiveMode, 'general');
  });
});

test('shield reduction is an eligible coverage purchase', async () => {
  await withCalculatorModules(async ({ config, state, loadModule }) => {
    const { optimizeUpgrades } = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved = state.createDefaultCalculatorState(config);
    const shield = config.UPGRADE_GROUPS.find(group => group.id === 'infinite').upgrades.find(upgrade => upgrade.id === 'reduce-shield');
    const group = { id: 'infinite', currency: 'SP', upgrades: [shield] };
    const restricted = { ...config, UPGRADE_GROUPS: [group], UPGRADE_GROUP_MAP: { infinite: group } };
    const result = await optimizeUpgrades({ config: restricted,
      settings: { ...saved.calculatorSettings, difficulty: 'Normal', round: 180, startingSp: 400 },
      units: [unit()], jewels: saved.jewels, runeLoadouts: saved.runeLoadouts, buffs: saved.buffState,
      resourceSettings: { ...saved.resourceSettings, includeInfinite: false }, sandboxState: saved.sandboxState,
      additionalRuneState: saved.additionalRuneState, baseInvestments: { infinite: { 'reduce-shield': 0 } } });
    assert.equal(result.status, 'supported', result.reason);
    assert.equal(result.investments.infinite['reduce-shield'], 1);
    assert.equal(result.totals.totalSpOverall, 400);
    assert(result.finalScore.requiredDps < result.baseScore.requiredDps);
    assert(result.finalScore.coverage > result.baseScore.coverage);
  });
});

test('Basic Rank purchases improve new Karax summons and preserve existing Servitor ranks', async () => {
  await withCalculatorModules(async ({ config, state, loadModule }) => {
    const { optimizeUpgrades } = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved = state.createDefaultCalculatorState(config);
    const professional = config.UPGRADE_GROUP_MAP.professional;
    const group = { ...professional, upgrades: professional.upgrades.filter(upgrade => upgrade.id === 'basic-rank') };
    const restricted = { ...config, UPGRADE_GROUPS: [group], UPGRADE_GROUP_MAP: { professional: group } };
    const input = {
      config: restricted, settings: { ...saved.calculatorSettings, round: 180, startingSp: 300, abilitiesEnabled: false },
      jewels: saved.jewels, buffs: saved.buffState, resourceSettings: { ...saved.resourceSettings, includeInfinite: false },
      baseInvestments: { professional: { 'basic-rank': 0 } },
    };
    const fresh = await optimizeUpgrades({ ...input, units: [unit('karax-champion')] });
    assert.equal(fresh.status, 'supported', fresh.reason);
    assert.equal(fresh.investments.professional['basic-rank'], 1);
    assert(fresh.finalScore.primaryDps > fresh.baseScore.primaryDps);

    const units = [unit('karax-champion', { servitorBasicRank: 0 })];
    const existing = await optimizeUpgrades({ ...input, units });
    assert.equal(existing.status, 'supported', existing.reason);
    assert.equal(existing.investments.professional['basic-rank'], 0);

    const cannon = await optimizeUpgrades({ ...input, units, settings: { ...input.settings, abilitiesEnabled: true } });
    assert.equal(cannon.status, 'supported', cannon.reason);
    assert.equal(cannon.investments.professional['basic-rank'], 1);
    assert.equal(cannon.finalScore.primaryDps, cannon.baseScore.primaryDps);
    assert(cannon.finalScore.spellInclusiveDps > cannon.baseScore.spellInclusiveDps);
  });
});

test('speed-capped units do not draw paid attack speed levels; Amon automation never buys a non-improving level', async () => {
  await withCalculatorModules(async ({ config, state, loadModule }) => {
    const { optimizeUpgrades } = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved = state.createDefaultCalculatorState(config);
    const rookie = config.UPGRADE_GROUPS.find(group => group.id === 'rookie');
    const group = { ...rookie, upgrades: rookie.upgrades.filter(upgrade => ['atk-dmg-i', 'atk-spd-i'].includes(upgrade.id)) };
    const restricted = { ...config, UPGRADE_GROUPS: [group], UPGRADE_GROUP_MAP: { rookie: group } };
    const input = { config: restricted,
      settings: { ...saved.calculatorSettings, difficulty: 'Normal', round: 180, startingSp: 50 },
      units: [unit()], jewels: saved.jewels, runeLoadouts: saved.runeLoadouts, buffs: saved.buffState,
      resourceSettings: saved.resourceSettings,
      sandboxState: { enabled: true, stats: { attackSpeed: 100000 } },
      additionalRuneState: saved.additionalRuneState, baseInvestments: { rookie: { 'atk-dmg-i': 0, 'atk-spd-i': 0 } } };
    const result = await optimizeUpgrades(input);
    assert.equal(result.status, 'supported', result.reason);
    assert.equal(result.investments.rookie['atk-dmg-i'], 1);
    assert.equal(result.investments.rookie['atk-spd-i'], 0);
    const amon = await optimizeUpgrades({ ...input, config, baseInvestments: saved.spInvestments,
      strategyId: 'amon-greedy', settings: { ...input.settings, startingSp: 150 }, maxEvaluations: 150 });
    assert.equal(amon.status, 'supported', amon.reason);
    assert(amon.steps.every(step => step.scoreAfter > step.scoreBefore));
    assert(amon.finalScore.coverage >= amon.baseScore.coverage);
  });
});

test('schedule mode scores only explicitly selected checkpoints', async () => {
  await withCalculatorModules(async ({ config, state, loadModule }) => {
    const { optimizeUpgrades } = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved = state.createDefaultCalculatorState(config);
    const result = await optimizeUpgrades({planningMode:'schedule',selectedWaves:[30,90],
      settings: { ...saved.calculatorSettings, difficulty: 'Normal', round: 180, startingSp: 0, startingEp: 0, xp: 0 },
      units: [unit()], jewels: saved.jewels, runeLoadouts: saved.runeLoadouts,
      buffs: saved.buffState, resourceSettings: saved.resourceSettings,
      sandboxState: saved.sandboxState, additionalRuneState: saved.additionalRuneState,
      baseInvestments: saved.baseInvestments, maxEvaluations: 100,
    });
    assert.equal(result.status, 'supported', result.reason);
    assert.deepEqual(result.schedule.map(checkpoint => checkpoint.wave), [30,90,180]);
    assert.notEqual(result.schedule[0].projectedCoverage, result.baseScore.coverage);
    if (!result.schedule.at(-1).notEvaluated) assert.equal(result.schedule.at(-1).projectedCoverage, result.finalScore.coverage);
    else assert(result.bounded);
  });
});

test('full round coverage uses the selected wave and rejects out-of-range targets', async () => {
  await withCalculatorModules(async ({ config, state, loadModule, helpers }) => {
    const { optimizeUpgrades } = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved = state.createDefaultCalculatorState(config);
    const bank = config.UPGRADE_GROUPS.find(group => group.id === 'divine').upgrades.find(upgrade => upgrade.id === 'sp-bank');
    const group = { id: 'divine', currency: 'SP', upgrades: [bank] };
    const restricted = { ...config, UPGRADE_GROUPS: [group], UPGRADE_GROUP_MAP: { divine: group } };
    const baseInvestments = helpers.buildInitialInvestments(restricted.UPGRADE_GROUPS);
    baseInvestments.divine['sp-bank'] = 1;
    const input = { config: restricted, settings: { ...saved.calculatorSettings, difficulty: 'Normal',
      round: 120, startingSp: 12000 }, units: [unit()], jewels: saved.jewels,
      runeLoadouts: saved.runeLoadouts, buffs: saved.buffState, resourceSettings: saved.resourceSettings,
      sandboxState: saved.sandboxState, additionalRuneState: saved.additionalRuneState,
      baseInvestments, maxEvaluations: 100 };
    const result = await optimizeUpgrades(input);
    assert.equal(result.status, 'supported', result.reason);
    assert.equal(result.selectedWave, 120);
    assert.equal(result.scoredThroughWave, 120);
    assert.deepEqual(result.schedule.map(checkpoint => checkpoint.wave), [120]);
    assert.equal(result.schedule[0].availableSp, 23000);
    assert.equal(result.schedule.at(-1).availableSp,23000);
    assert.equal(result.budget.availableSp, 23000);
    assert.equal(result.budget.availableSpAfterWave, 24000);
    if (!result.schedule.at(-1).notEvaluated) assert.equal(result.finalScore.coverage, result.schedule.at(-1).projectedCoverage);
    assert.equal(result.steps.length, 0);

    const beforeFirstWave = await optimizeUpgrades({ ...input, settings: { ...input.settings, round: 0 } });
    assert.equal(beforeFirstWave.status, 'unavailable');
    assert.match(beforeFirstWave.reason, /No enemy data/i);
    const invalidWave = await optimizeUpgrades({ ...input, settings: { ...input.settings, round: '120.5' } });
    assert.equal(invalidWave.status, 'unavailable');
    assert.match(invalidWave.reason, /valid round/i);

    const toc = await optimizeUpgrades({ ...input, settings: { ...input.settings, tocMode: true, tocFloor: 85 } });
    assert.equal(toc.status, 'supported', toc.reason);
    assert.equal(toc.selectedWave, 85);
    assert.equal(toc.scoredThroughWave, 85);
    assert.equal(toc.schedule.at(-1).wave, 85);
    assert.equal(toc.schedule.some(checkpoint => checkpoint.wave === 85), true);
  });
});


test('target shrine casts do not invalidate earlier upgrade checkpoints', async () => {
  await withCalculatorModules(async ({ config, state, loadModule }) => {
    const { optimizeUpgrades } = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved = state.createDefaultCalculatorState(config);
    const input = { planningMode:'schedule',selectedWaves:[30],settings: { ...saved.calculatorSettings, difficulty: 'Practice', round: 270,
      startingSp: 1000, shrineCasts: { corruption: 2, godOfTime: 1 } },
      units: [unit()], jewels: saved.jewels, runeLoadouts: saved.runeLoadouts,
      buffs: saved.buffState, resourceSettings: saved.resourceSettings,
      sandboxState: saved.sandboxState, additionalRuneState: saved.additionalRuneState,
      baseInvestments: saved.spInvestments, maxEvaluations: 120 };
    const result = await optimizeUpgrades(input);
    assert.equal(result.status, 'supported', result.reason);
    assert(result.schedule[0].projectedCoverage > 0);
    assert(result.finalScore.coverage >= result.baseScore.coverage);
    const noCasts = await optimizeUpgrades({ ...input, settings: { ...input.settings, shrineCasts: {} } });
    assert(result.baseScore.coverage > noCasts.baseScore.coverage);
    assert.equal(result.schedule[0].purchases[0]?.scoreBefore, noCasts.schedule[0].purchases[0]?.scoreBefore);
    const invalid = await optimizeUpgrades({ ...input,
      settings: { ...input.settings, shrineCasts: { corruption: 999 } } });
    assert.equal(invalid.status, 'unavailable');
  });
});


test('large target budgets use exact bundled prices and single-upgrade preview stays single-level', async()=>{
 await withCalculatorModules(async({config,state,loadModule,helpers})=>{
  const {optimizeUpgrades}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
  const saved=state.createDefaultCalculatorState(config);
  const input={settings:{...saved.calculatorSettings,difficulty:'The Final',torment:7,round:270,startingSp:10000000},strategyId:'beam',units:[unit()],jewels:saved.jewels,runeLoadouts:saved.runeLoadouts,buffs:saved.buffState,resourceSettings:saved.resourceSettings,sandboxState:saved.sandboxState,additionalRuneState:saved.additionalRuneState,baseInvestments:saved.baseInvestments,maxMilliseconds:30000};
  const r=await optimizeUpgrades(input);
  assert.equal(r.status,'supported',r.reason);
  assert.deepEqual(r.schedule.map(row=>row.wave),[270]);
  assert(r.totals.totalSpOverall>9000000,`Only ${r.totals.totalSpOverall} SP spent`);
  assert(r.totals.totalSpOverall<=10000000);
  assert(r.finalScore.coverage>r.baseScore.coverage);
  assert(r.steps.some(step=>step.toLevel-step.fromLevel>1));
  for(const step of r.steps){
   const upgrade=config.UPGRADE_GROUPS.find(g=>g.id===step.groupId).upgrades.find(u=>u.id===step.upgradeId);
   assert.equal(step.price,helpers.getIncrementalUpgradePrice(upgrade,step.fromLevel,step.toLevel-step.fromLevel));
   assert(step.scoreAfter>step.scoreBefore);
  }
  const preview=await optimizeUpgrades({...input,singleStep:true,maxEvaluations:500});
  assert.equal(preview.steps.length,1);
  assert.equal(preview.steps[0].toLevel-preview.steps[0].fromLevel,1);
 });
});

test('schedule optimizer reserves bank money and includes bank-only changes after search exhaustion',async()=>{
 await withCalculatorModules(async({config,state,loadModule,helpers})=>{
  const {optimizeUpgrades}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
  const {buildOptimizerBankPlan}=await loadModule('/src/core/calculator/optimizerBankSchedule.js');
  const saved=state.createDefaultCalculatorState(config);
  const bank=config.UPGRADE_GROUPS.find(g=>g.id==='divine').upgrades.find(u=>u.id==='sp-bank');
  const startingSp=helpers.getTotalUpgradePrice(bank,2)+1000;
  const input={planningMode:'schedule',selectedWaves:[1,30],bankSchedule:[{wave:20,level:1},{wave:40,level:2}],settings:{...saved.calculatorSettings,difficulty:'Normal',round:60,startingSp,startingEp:0,xp:0},units:[unit()],jewels:saved.jewels,runeLoadouts:saved.runeLoadouts,buffs:saved.buffState,resourceSettings:saved.resourceSettings,sandboxState:saved.sandboxState,additionalRuneState:saved.additionalRuneState,baseInvestments:saved.baseInvestments};
  for(const maxEvaluations of [1,3500]){
   const r=await optimizeUpgrades({...input,maxEvaluations});
   assert.equal(r.status,'supported',r.reason);
   assert.deepEqual(r.schedule.map(row=>row.wave),[1,20,30,40,60]);
   assert.equal(r.investments.divine['sp-bank'],2);
   assert.equal(r.schedule.flatMap(row=>row.bankChanges).length,2);
   assert.equal(r.budget.bankReturn,8000);
   assert.equal(r.budget.bankReturnBeforeWave,6000);
   assert.equal(r.budget.availableSpAfterWave-r.budget.availableSp,2000);
   const plan=buildOptimizerBankPlan(input.settings,input.baseInvestments,config.UPGRADE_GROUPS,60,input.bankSchedule);
   for(const row of r.schedule){assert(row.spentSp<=plan.combatSpCapAt(row.wave));assert(row.spentEp<=row.availableEp);}
   assert.equal(r.totals.totalSpOverall,r.schedule.at(-1).spentSp);
  }
  const invalid=await optimizeUpgrades({...input,selectedWaves:[61]});
  assert.equal(invalid.status,'unavailable');
 });
});

test('automatic optimizer accepts a build whose damage is all Energy Nova',async()=>withCalculatorModules(async({config,state,loadModule})=>{
  const {optimizeUpgrades}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
  const saved=state.createDefaultCalculatorState(config);
  const settings={...saved.calculatorSettings,difficulty:'Normal',round:180,startingSp:250};
  const input={config,settings,units:[unit('artifact')],jewels:[],runeLoadouts:saved.runeLoadouts,
    buffs:saved.buffState,baseInvestments:{},maxEvaluations:60};
  const result=await optimizeUpgrades(input);
  assert.equal(result.status,'supported',result.reason);
  assert.equal(result.baseScore.primaryDps,0);
  assert(result.baseScore.spellInclusiveDps>0);
  const disabled=await optimizeUpgrades({...input,settings:{...settings,abilityToggles:{'artifact:EnergyNova':false}}});
  assert.equal(disabled.status,'unavailable');
}));

test('compiled Rust searches respect manual floors, wave budgets, cancellation and spell DPS', async () => {
  const {readFileSync} = await import('node:fs');
  const wasmModule = await WebAssembly.compile(readFileSync('src/core/calculator/spOptimizer.wasm'));
  await withCalculatorModules(async ({config,state,loadModule,helpers}) => {
    const {optimizeUpgrades} = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved = state.createDefaultCalculatorState(config);
    saved.baseInvestments.rookie['atk-dmg-i']=1;
    const input = {
      settings:{...saved.calculatorSettings,xp:90000,round:60,runeSpPercent:5},
      units:[unit(),unit('hybridlope'),unit('devourer')],baseInvestments:saved.baseInvestments,
      buffs:saved.buffState,runeLoadouts:saved.runeLoadouts,jewels:saved.jewels,
      maxEvaluations:180,maxMilliseconds:60000,
    };
    const outcomes=[];
    for (const strategyId of ['rust-ratio','rust-refine','rust-gain','rust-hybrid']) {
      const r = await optimizeUpgrades({...input,strategyId},{wasmModule});
      assert.equal(r.status,'supported',r.reason);
      assert.equal(r.engine,'Rust/WASM');
      assert.equal(r.metric,'dps');
      assert(r.evaluations<=180);
      assert(r.finalScore.spellInclusiveDps>r.baseScore.spellInclusiveDps);
      assert(r.investments.rookie['atk-dmg-i']>=1);
      const totals=helpers.calculateUpgradeTotals(r.investments,config.UPGRADE_GROUPS);
      assert(totals.totalSpOverall<=r.budget.availableSp && totals.totalEpOverall<=r.budget.availableEp);
      outcomes.push(r.finalScore.spellInclusiveDps);
    }
    assert(outcomes[1]>=outcomes[0]);
    const rust={...input,strategyId:'rust-hybrid'};
    const repeat=await optimizeUpgrades(rust,{wasmModule});
    assert.equal(repeat.finalScore.spellInclusiveDps,outcomes[3]);
    const plan=await optimizeUpgrades({...rust,planningMode:'schedule',selectedWaves:[10],bankSchedule:[{wave:20,level:1}]},{wasmModule});
    assert.equal(plan.status,'supported',plan.reason);
    assert.deepEqual(plan.schedule.map(row=>row.wave),[10,20,60]);
    assert.equal(plan.investments.divine['sp-bank'],1);
    assert(plan.schedule.every(row=>row.spentSp<=row.availableSp && row.spentEp<=row.availableEp));
    const preview=await optimizeUpgrades({...rust,singleStep:true,metric:'coverage'},{wasmModule});
    assert.equal(preview.steps.length,1);
    assert.equal(preview.steps[0].toLevel-preview.steps[0].fromLevel,1);
    const rolling=await optimizeUpgrades({...rust,settings:{...input.settings,gameMode:'Hyper'},maxEvaluations:30},{wasmModule});
    assert.equal(rolling.rolling,true);
    assert(Number.isFinite(rolling.finalScore.coverage));
    const cancelled=await optimizeUpgrades(rust,{wasmModule,shouldCancel:()=>true});
    assert.equal(cancelled.status,'cancelled');
  });
});

test('hybrid enumerates affordable combat levels on the same budget as the reference scorer', async () => {
  const {readFileSync} = await import('node:fs');
  const wasmModule = await WebAssembly.compile(readFileSync('src/core/calculator/spOptimizer.wasm'));
  await withCalculatorModules(async ({config,state,helpers,scenario,loadModule})=>{
    const {optimizeUpgrades,scoreCandidate}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved=state.createDefaultCalculatorState(config);
    const settings={...saved.calculatorSettings,startingSp:100,startingEp:0};
    const input={settings,units:[unit()],strategyId:'rust-hybrid',metric:'dps',maxEvaluations:120,
      buffs:saved.buffState,baseInvestments:saved.baseInvestments,runeLoadouts:saved.runeLoadouts,jewels:saved.jewels};
    const result=await optimizeUpgrades(input,{wasmModule});
    assert.equal(result.status,'supported',result.reason);
    assert.equal(result.schedule[0].availableSp,100);
    assert.equal(result.schedule[0].availableEp,0);
    const investments=structuredClone(saved.baseInvestments);
    const choices=config.UPGRADE_GROUPS.flatMap(group=>group.currency==='SP'
      ? group.upgrades.filter(u=>{const cost=helpers.getTotalUpgradePrice(u,1);return cost>0 && cost<=100;})
        .map(u=>[group.id,u.id]) : []);
    let best=0;
    const resolved=scenario.resolveScenario(settings);
    // Every SP purchase costs at least 50. Include the empty plan, singles and pairs.
    for(const a of [null,...choices]) for(const b of [null,...choices]){
      const pair=[a,b].filter(Boolean);
      for(const [g,u] of pair) investments[g][u]++;
      if(helpers.calculateUpgradeTotals(investments,config.UPGRADE_GROUPS).totalSpOverall<=100){
        best=Math.max(best,scoreCandidate(input,investments,input.units,config,settings,resolved).score.spellInclusiveDps);
      }
      for(const [g,u] of pair) investments[g][u]--;
    }
    assert.equal(result.finalScore.spellInclusiveDps,best);
    assert(!result.bounded);
  });
});

test('two-stage auto keeps the DPS high-water mark, including around rounding boundaries',async()=>{
  await withCalculatorModules(async ({config,state,loadModule})=>{
    const {optimizeAutomatically,improvesAutoScore,optimizeUpgrades} = await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    for(const metric of ['dps','coverage']){
      assert(!improvesAutoScore(99.999999,500,100,20,metric));
      assert(!improvesAutoScore(100,20,100,20,metric));
      assert(!improvesAutoScore(NaN,21,100,20,metric));
      assert(improvesAutoScore(101,21,100,20,metric));
    }
    assert(!improvesAutoScore(101,19,100,20,'coverage'));
    const {readFileSync}=await import('node:fs');
    const wasmModule=await WebAssembly.compile(readFileSync('src/core/calculator/spOptimizer.wasm'));
    const saved=state.createDefaultCalculatorState(config);
    const input={settings:{...saved.calculatorSettings,startingSp:250,startingEp:1},
      units:[unit()],buffs:saved.buffState,baseInvestments:saved.baseInvestments,currentInvestments:saved.spInvestments,
      strategyId:'rust-hybrid',metric:'dps',jewels:saved.jewels,runeLoadouts:saved.runeLoadouts};
    const updates=[],stages=[];
    const result=await optimizeAutomatically(input,{wasmModule,onStage:s=>stages.push(s),onUpdate:r=>updates.push(r)});
    assert.deepEqual(stages,['quick','deep']);
    assert.equal(updates[0].stage,'quick');
    assert(updates.every((r,i)=>r.remainingSp>=0 && r.remainingEp>=0 && (!i || r.armyDps>=updates[i-1].armyDps)));
    assert.equal(result.armyDps,updates.at(-1).armyDps);
    assert(result.reusedScores>0 && result.reusedScores<=320);
    const uncached = await optimizeUpgrades({...input,maxEvaluations:3500,maxMilliseconds:30000},{wasmModule});
    assert.equal(uncached.reusedScores,0);
    assert.equal(result.armyDps,uncached.finalScore.spellInclusiveDps);
    const again=await optimizeAutomatically({...input,currentInvestments:result.investments},
      {wasmModule,onUpdate:()=>assert.fail('A repeated search must keep the optimal starting allocation')});
    assert.equal(again.status,'unchanged');
    const reduced=await optimizeAutomatically({...input,currentInvestments:result.investments,
      settings:{...input.settings,startingSp:0,startingEp:0}},
      {wasmModule,onUpdate:()=>assert.fail('Lower budgets must not silently downgrade the build')});
    assert.match(reduced.reason,/exceed the new budget/);
    let cancelled=false;
    const stopped=await optimizeAutomatically(input,{wasmModule,shouldCancel:()=>cancelled,
      onUpdate:r=>{assert.equal(r.stage,'quick');cancelled=true;},onStage:s=>assert.equal(s,'quick')});
    assert.equal(stopped.status,'cancelled');
  });
});

test('optimizer sessions invalidate queued messages and react only to optimizer inputs',async()=>{
  await withCalculatorModules(async ({config,state,loadModule})=>{
    const {createOptimizerSession,optimizerFingerprintForState:signature}=await loadModule('/src/core/calculator/optimizerSession.js');
    const saved=state.createDefaultCalculatorState(config);
    const initial=signature(saved,false);
    assert.equal(initial,signature({...saved,spInvestments:{},activeTab:'runes'},false));
    assert.notEqual(initial,signature(saved,true));
    for(const field of ['units','jewels','runeLoadouts','baseInvestments','calculatorSettings','optimizerSettings',
      'buffState','additionalRuneState','sandboxState','resourceSettings']) {
      assert.notEqual(initial,signature({...saved,[field]:{changed:true}},false),field);
    }
    const session=createOptimizerSession();
    let terminations=0;
    const worker=()=>({terminate(){terminations++;}});
    const first=session.start(worker());
    const next=session.start(worker());
    assert(!first.current() && next.current());
    session.cancel();
    assert(!next.current());
    assert.equal(terminations,2);
    session.delay(()=>assert.fail('A cancelled timer must never start the search'));
    session.cancel();
  });
});

// Frozen from the independent JavaScript model at 4570c9d. Compare
// every outcome without shipping or maintaining a second combat engine.
async function digest(rows) {
  const {createHash}=await import('node:crypto');
  return createHash('sha256').update(JSON.stringify(rows)).digest('hex');
}

test('shared WASM matches 2,880 pre-migration armor and damage responses',async()=>{
  await withCalculatorModules(async({loadModule})=>{
    const {nativeLifePacket,nativeShieldPacket}=await loadModule('/src/core/calculator/enemyArmor.js');
    const results=[];
    for(const packet of [nativeLifePacket,nativeShieldPacket])
      for(const formula of ['flat','ratio'])
        for(const armor of [-15,0,1/4096,500,30000])
          for(const damage of [0,1/4096,.25,.5,1,500.125,1000000000,0.123])
            for(const factors of [[],[1],[0],[.5,1.25,41/4096],[1.25,1.5],Array(13).fill(1)])
              for(const reduction of [0,.625,1])
                results.push(packet(damage,factors,armor,reduction,formula));
    assert.equal(results.length,2880);
    assert.equal(await digest(results),'bb9f98523ad7b55b412c742a6b89e6cc62d9b619488def4c7c6c07900a21c287');
  });
});

test('shared WASM matches 2,832 pre-migration critical and overflow outcomes',async()=>{
  await withCalculatorModules(async({loadModule})=>{
    const {shieldBreakHit}=await loadModule('/src/core/calculator/enemyArmor.js');
    const {calculateNativeCriticalExpectation,criticalBonusDamage,criticalShieldOutcomes}=
      await loadModule('/src/core/calculator/criticalCalculation.js');
    const checks=[];
    for(const combinedMultiCrit of [true,false])
      for(const critChance of [25,100,255,400])
        for(const multiCrit of [0,4,45]){
          const c=calculateNativeCriticalExpectation({combinedMultiCrit,critChance,multiCrit,critDamage:225},17,'Splash');
          for(const factors of [[0],[1],[41/4096,.5],[1.25,.75]])
            for(const shield of [0,4095/4096,1,1.25,12,150,50000])
              for(const life of [.25,10000]){
                checks.push(criticalBonusDamage(7.125,factors,c,life+shield,shield));
                checks.push(criticalShieldOutcomes(7.125,factors,c,shield,life));
              }
        }
    for(const formula of ['flat','ratio'])
      for(const armor of [-10,0,15,500])
        for(const shield of [0,1,5,9.999755859375,10,20])
          for(const life of [0,1,100])
            checks.push(shieldBreakHit(12,10,shield,life,armor,.625,formula));
    assert.equal(checks.length,2832);
    assert.equal(await digest(checks),'14bc5a90124e4e8298f545585df17166f3a1bd87aa15d642348023aaa398429c');
  });
});

test('sliced Hybrid resumes with identical scores, one evaluation per plan and edit cancellation',async t=>{
  await withCalculatorModules(async ({config,state,loadModule})=>{
    const {optimizeUpgrades}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved=state.createDefaultCalculatorState(config);
    const input={settings:{...saved.calculatorSettings,round:180,xp:900000},
      units:[unit()],buffs:saved.buffState,baseInvestments:saved.baseInvestments,
      strategyId:'rust-hybrid',metric:'dps',jewels:saved.jewels,runeLoadouts:saved.runeLoadouts,
      maxEvaluations:560,maxMilliseconds:100};
    let clock=0;
    const timer=t.mock.method(performance,'now',()=>clock);
    try {
      const whole=await optimizeUpgrades(input);
      assert.equal(whole.status,'supported',whole.reason);
      const progress=[],updates=[];
      let yields=0;
      const options={
        background:{sliceMs:100,yield:async()=>{yields++;}},
        onBest:plan=>updates.push(plan.finalScore.spellInclusiveDps),
        onProgress:p=>{
          if(p.phase==='search') {
            progress.push(p.evaluations);
            clock+=110;
          }
        },
      };
      const sliced=await optimizeUpgrades(input,options);
      assert(yields>=2);
      assert.equal(sliced.evaluations,whole.evaluations);
      assert.deepEqual(sliced.investments,whole.investments);
      assert.deepEqual(sliced.finalScore,whole.finalScore);
      assert.equal(progress.length,new Set(progress).size);
      assert(updates.length && updates.every((v,i)=>!i || v>updates[i-1]));
      let cancelled=false;
      const stop=await optimizeUpgrades(input,{...options,shouldCancel:()=>cancelled,
        background:{yield:async()=>{cancelled=true;}}});
      assert.equal(stop.status,'cancelled');
      const limited=await optimizeUpgrades(input,{...options,background:{
        extraMs:50,yield:async()=>{clock+=100;}}});
      assert.equal(limited.searchLimitReason,'time-limit');
      assert(limited.evaluations<whole.evaluations);
    } finally {timer.mock.restore();}
  });
});

test('trial cache restores the previous battle scope even on an invalid input',async()=>{
  await withCalculatorModules(async ({loadModule})=>{
    const cache=await loadModule('/src/core/calculator/optimizerCombatCache.js');
    const outer={};
    cache.withTrialCache(outer,()=>{
      assert.throws(()=>cache.withTrialCache({},()=>{throw Error('invalid');}),/invalid/);
      assert.equal(cache.trialCache,outer);
    });
    assert.equal(cache.trialCache,undefined);
  });
});

test('colliding weapon packets preserve armor, shields, critical rates and phase weights',async()=>{
  await withCalculatorModules(async ({loadModule})=>{
    const {withTrialCache}=await loadModule('/src/core/calculator/optimizerCombatCache.js');
    const {weaponHits}=await loadModule('/src/core/calculator/damageKernel.js');
    const cache={hits:[]};
    // SC2_FIXED_4096: whole-point changes and fractional probabilities
    // collide in the slot index. The exact inputs must still distinguish them.
    const hit=({damage=80,armor=5,shield=70,life=400,formula='flat',weight=.2,pCrit=.3})=>
      weaponHits(damage,1,.5,life,shield,formula,formula,
        [{weight,factors:[1.5]},{weight:1-weight,factors:[1]}],
        {pCrit,criticalScalar:2},()=>armor);
    for (const options of [{},{damage:81},{armor:9},{shield:0},{life:120},
      {formula:'ratio'},{weight:.7},{pCrit:.8},{}]) {
      const expected=hit(options);
      const cached=()=>withTrialCache(cache,()=>hit(options));
      assert.deepEqual(cached(),expected);
      cached().healthHit=-1;
      assert.deepEqual(cached(),expected);
    }
    assert.equal(cache.hits.filter(Boolean).length,1);
  });
});

test('adaptive pacing pauses all modes when hidden and defers Lightweight refinement until idle',async()=>{
  const {createOptimizerPacing,performanceModes,idleMs}=await import('../src/core/calculator/optimizerPacing.js');
  for(const mode of Object.keys(performanceModes)){
    let time=0;
    const waits=[],delays=[];
    const clock=createOptimizerPacing(mode,{now:()=>time,onWaiting:v=>waits.push(v),
      sleep:async ms=>{delays.push(ms);time+=ms;}});
    clock.activity(true);
    const beginning=clock.begin('quick');
    assert.deepEqual(waits,[true]);
    clock.activity(false);
    await beginning;
    assert.deepEqual(waits,[true,false]);
    assert.equal(clock.due(0),false);
    time+=1100;
    assert(clock.due(1));
    clock.activity();
    await clock.begin('deep');
    assert.equal(clock.idle(),mode==='lightweight');
    if(mode==='lightweight') assert.equal(delays.at(-1),idleMs);
    // One slow evaluation still makes progress even beyond a slice.
    assert(!clock.due(0));
    time+=5000;
    assert(clock.due(1));
    await clock.yield();
    assert.equal(delays.at(-1)===0,mode==='maximum');
  }
});

test('new activity resets idle and old workers stop receiving page activity',async()=>{
  const {createOptimizerPacing,idleMs}=await import('../src/core/calculator/optimizerPacing.js');
  const {createOptimizerSession}=await import('../src/core/calculator/optimizerSession.js');
  let time=0;
  const delays=[];
  const clock=createOptimizerPacing('lightweight',{now:()=>time,sleep:async ms=>{
    delays.push(ms);
    if(delays.length===1){time+=5000;clock.activity();time+=ms-5000;}
    else time+=ms;
  }});
  await clock.begin('deep');
  assert.deepEqual(delays,[idleMs,5000]);
  const session=createOptimizerSession(), page=new EventTarget(), events=[];
  const worker={postMessage:event=>events.push(event),terminate(){}};
  const run=session.start(worker,page);
  page.hidden=true;
  page.dispatchEvent(new Event('visibilitychange'));
  page.hidden=false;
  page.dispatchEvent(new Event('keydown'));
  session.cancel();
  page.dispatchEvent(new Event('scroll'));
  assert.deepEqual(events.map(e=>[e.runId,e.hidden]),[[run.id,true],[run.id,false]]);
});

test('performance survives Casual projection and preset normalization with Balanced as fallback',async()=>{
  await withCalculatorModules(async({state,config,loadModule})=>{
    const {casualBuild}=await loadModule('/src/core/calculator/casualBuild.js');
    const saved=state.createDefaultCalculatorState(config);
    assert.equal(saved.optimizerSettings.performanceMode,'balanced');
    for(const mode of ['lightweight','balanced','maximum','invalid']){
      saved.optimizerSettings.performanceMode=mode;
      const normalized=state.normalizeCalculatorState(saved,config).state;
      assert.equal(casualBuild(normalized,config).optimizerSettings.performanceMode,
        mode==='invalid'?'balanced':mode);
    }
  });
});

test('manual Hybrid proceeds past the former time limit without waiting for idle',async t=>{
  await withCalculatorModules(async({state,config,loadModule})=>{
    const {createOptimizerPacing,usesAdaptivePacing}=await loadModule('/src/core/calculator/optimizerPacing.js');
    const {optimizeUpgrades}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const saved=state.createDefaultCalculatorState(config);
    const input={settings:{...saved.calculatorSettings,xp:900000,round:180},units:[unit()],
      jewels:saved.jewels,runeLoadouts:saved.runeLoadouts,buffs:saved.buffState,
      baseInvestments:saved.baseInvestments,strategyId:'rust-hybrid',metric:'dps',maxEvaluations:96};
    assert(usesAdaptivePacing(input));
    for(const change of [{singleStep:true},{planningMode:'schedule'},{objectiveMode:'general'},{strategyId:'beam'}]){
      assert(!usesAdaptivePacing({...input,...change}));
    }
    const reference=await optimizeUpgrades({...input,maxMilliseconds:300000});
    let time=0;
    const pacing=createOptimizerPacing('lightweight',{now:()=>time,sleep:async ms=>{time+=ms;}});
    await pacing.begin('manual');
    assert.equal(time,0);
    const timer=t.mock.method(performance,'now',()=>time);
    try {
      const result=await optimizeUpgrades({...input,maxMilliseconds:100},{
        background:pacing,onProgress:p=>{if(p.phase==='search') time+=60000;},
      });
      assert(time>150000);
      assert.equal(result.evaluations,reference.evaluations);
      assert.deepEqual(result.investments,reference.investments);
      assert.deepEqual(result.finalScore,reference.finalScore);
    } finally {timer.mock.restore();}
  });
});

test('all performance modes gate cumulative work at 8s and 30s since last activity',async()=>{
  const {createOptimizerPacing,performanceModes}=await import('../src/core/calculator/optimizerPacing.js');
  for(const mode of Object.keys(performanceModes)){
    let time=0;
    const waits=[];
    const clock=createOptimizerPacing(mode,{
      now:()=>time,sleep:async ms=>{time+=ms;},
      onWaiting:(waiting,threshold)=>{if(waiting) waits.push(threshold);},
    });
    clock.activity(false,1500); // elapsed debounce counts as idle
    await clock.begin('manual');
    assert.equal(time,0);
    await clock.begin('manual',3500);
    assert.equal(time,6500);
    time+=1000;
    await clock.begin('manual',6999);
    assert.equal(time,7500);
    await clock.begin('manual',7000);
    assert.equal(time,28500); // 30s total, not another 30s
    clock.activity();
    await clock.begin('deep',7001);
    assert.equal(time,58500);
    assert.deepEqual(waits,[8000,30000,30000]);
    clock.activity();
    await clock.begin('deep',4000);
    assert.equal(time,66500);
  }
});

test('cancellation releases both idle waits, pending yields and hidden waits in every mode',async()=>{
  const {createOptimizerPacing,performanceModes}=await import('../src/core/calculator/optimizerPacing.js');
  for(const mode of Object.keys(performanceModes)){
    for(const n of [3500,7000,'hidden','yield']){
      const waits=[];
      const clock=createOptimizerPacing(mode,{now:()=>0,sleep:()=>new Promise(()=>{}),
        onWaiting:(waiting,threshold)=>waits.push([waiting,threshold])});
      if(n==='hidden') clock.activity(true);
      const pending=n==='yield'?clock.yield(7000):clock.begin('manual',n==='hidden'?0:n);
      clock.cancel();
      await pending;
      assert.deepEqual(waits,n==='yield'?[]:[[true,n==='hidden'?0:n===3500?8000:30000]]);
    }
  }
});

test('real Hybrid cancels at each idle boundary and while scoring after resume',async()=>{
  await withCalculatorModules(async({config,state,loadModule})=>{
    const {optimizeAutomatically}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
    const {createOptimizerPacing}=await loadModule('/src/core/calculator/optimizerPacing.js');
    const saved=state.createDefaultCalculatorState(config);
    const input={settings:{...saved.calculatorSettings,round:180,xp:900000,difficulty:'Hell'},
      units:[unit('amon',{rank:'X',level:11,armor:500})],jewels:saved.jewels,
      buffs:saved.buffState,runeLoadouts:saved.runeLoadouts,baseInvestments:saved.baseInvestments,
      currentInvestments:saved.spInvestments,strategyId:'rust-hybrid',metric:'dps'};
    for(const stop of [3500,7000,7104]){
      let time=0,latest=0,cancelled=false;
      const updates=[],waits=[];
      const cancel=()=>{cancelled=true;clock.cancel();};
      const clock=createOptimizerPacing('balanced',{now:()=>time,
        sleep:async ms=>{time+=ms;},onWaiting:(waiting,ms)=>{
          if(!waiting)return;
          waits.push([latest,ms]);
          if(latest===stop)cancel();
        }});
      const result=await optimizeAutomatically(input,{
        background:clock,shouldCancel:()=>cancelled,
        onUpdate:r=>{assert(!cancelled);updates.push(r.armyDps);},
        onProgress:p=>{
          assert(!cancelled);
          if(p.stage!=='deep')return;
          latest=p.evaluations;
          if(latest===3500 || latest===7000)clock.activity();
          if(stop===7104 && latest===stop)cancel();
        },
      });
      assert.equal(result.status,'cancelled',JSON.stringify({stop,latest,waits}));
      assert.equal(latest,stop);
      assert.deepEqual(waits,stop===3500?[[3500,8000]]:[[3500,8000],[7000,30000]]);
      assert(updates.length && updates.every((d,i)=>!i||d>=updates[i-1]));
    }
  });
});
