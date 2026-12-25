import assert from 'node:assert/strict';
import test from 'node:test';
import {withCalculatorModules} from '../scripts/calculator/load-calculator-modules.mjs';

const close = (actual, expected) => assert(Math.abs(actual - expected) < 1e-10, `${actual} differs from ${expected}`);
const area = {averageAlive: 10, otherEnemies: 9, fieldSide: 39, crowding: 1};
const unit = (unitId, count = 1) => ({entryId: unitId, unitId, count});
const entry = (unitId, interval, attacks, details = {}) => ({
  ...unit(unitId), status: 'supported', details: {interval, attacks, ...details},
});

test('retained Alexander volleys preserve the exact idle phase and cap any active phase at forty', async () =>
  withCalculatorModules(async ({state, config, scenario, loadModule}) => {
    const {calculateCorrosiveAcidExposure} = await loadModule('/src/core/calculator/corrosiveAcidCalculation.js');
    const saved = state.createDefaultCalculatorState(config);
    const settings = {...saved.calculatorSettings, difficulty: 'Normal', round: 180, primaryUptimePercent: 100};
    const wave = scenario.calculateScenario(settings);
    const units = [unit('alexander')];
    const baseline = [entry('alexander', 2, 4)];
    const run = (settingsOverride = {}) =>
      calculateCorrosiveAcidExposure(units, baseline, wave, {...settings, ...settingsOverride}, area);
    const estimate = run();
    const lifetime = estimate.averageTargetLife;
    const duration = Math.min(18, lifetime);
    const rate = 1 / 20;
    const integratedIdle = (-Math.expm1(-rate * duration) / rate +
      (lifetime - duration) * Math.exp(-rate * duration)) / lifetime;

    assert.equal(estimate.providerRates[0].stacks, 40);
    assert.equal(estimate.providerRates[0].rate, rate);
    assert.deepEqual(estimate.phases.map(phase => phase.corrosiveStacks), [0, 40]);
    close(estimate.phases[0].weight, integratedIdle);
    close(estimate.activeCoverage, 1 - integratedIdle);
    close(estimate.averageStacks, 40 * estimate.activeCoverage);
    assert.deepEqual(run({primaryUptimePercent: 0}).phases, [{weight: 1, corrosiveStacks: 0}]);
  }));

test('Hall of Fame primary Super Shield shortens retained Corrosive Acid without changing proc supply', async () =>
  withCalculatorModules(async ({state, config, scenario, loadModule}) => {
    const {calculateCorrosiveAcidExposure} = await loadModule('/src/core/calculator/corrosiveAcidCalculation.js');
    const saved = state.createDefaultCalculatorState(config);
    const settings = {...saved.calculatorSettings, gameMode: 'Classic', difficulty: 'Hall of Fame', round: 180, primaryUptimePercent: 100};
    const wave = ({superShield, bypassSuperShield = false}) =>
      scenario.calculateScenario(settings, {combatStats:{bypassSuperShield}}, {superShield});
    const units = [unit('alexander')];
    const baseline = [entry('alexander', 2, 4)];
    const run = target => calculateCorrosiveAcidExposure(units, baseline, target, settings, area);
    const normalWave = wave({superShield:false}), fastWave = wave({superShield:true});
    assert.equal(normalWave.enemyTimeScale, 1);
    assert.equal(fastWave.enemyTimeScale, 1.5);
    const normal = run(normalWave), accelerated = run(fastWave);
    assert.deepEqual(accelerated.providerRates, normal.providerRates);
    assert.deepEqual(accelerated.phases.map(phase => phase.corrosiveStacks), [0,40]);
    const lifetime = accelerated.averageTargetLife;
    assert(lifetime>18);
    const rate = accelerated.providerRates[0].rate;
    const retained = 12;
    const idle = (-Math.expm1(-rate * retained) / rate +
      (lifetime - retained) * Math.exp(-rate * retained)) / lifetime;
    close(accelerated.activeCoverage, 1-idle);
    close(accelerated.averageStacks, 40*(1-idle));
    assert(accelerated.activeCoverage<normal.activeCoverage);
    assert.deepEqual(run({...normalWave,enemyTimeScale:undefined}),normal);
    assert.deepEqual(run(wave({superShield:true,bypassSuperShield:true})),normal);
  }));

test('Devourer applies coverage to both planes while other providers retain one recipient and share one cap', async () =>
  withCalculatorModules(async ({state, config, scenario, loadModule}) => {
    const {calculateCorrosiveAcidExposure, hasCorrosiveAcidProviders} =
      await loadModule('/src/core/calculator/corrosiveAcidCalculation.js');
    const saved = state.createDefaultCalculatorState(config);
    const settings = {...saved.calculatorSettings, difficulty: 'Normal', round: 180, primaryUptimePercent: 50};
    const wave = scenario.calculateScenario(settings);
    const units = [unit('devourer', 200), unit('guardian'), unit('alexander')];
    const baseline = [
      entry('devourer', 4, 1, {recipientBuffs: {phases: [{weight: .5, attackInterval: 4}, {weight: .5, attackInterval: 2}]}}),
      entry('guardian', 2, 1),
      entry('alexander', 2, 4),
    ];
    const run = (spread, entries = baseline) => calculateCorrosiveAcidExposure(units, entries, wave, settings, spread);
    const compact = {averageAlive: 10, otherEnemies: 9, fieldSide: .1, crowding: 1};
    const estimate = run(compact);

    assert(hasCorrosiveAcidProviders(units));
    assert(!hasCorrosiveAcidProviders([unit('marine'), unit('devourer', 0)]));
    assert.equal(estimate.devourerRecipients, 5);
    assert.equal(estimate.providerRates[0].volleys, 37.5);
    assert.equal(estimate.providerRates[0].rate, 18.75);
    assert.deepEqual(estimate.providerRates.map(provider => provider.recipients), [5, 1, 1]);
    assert.deepEqual(run({...compact, airborneFraction: 1}), estimate);
    assert(run(area).devourerRecipients < estimate.devourerRecipients);
    close(estimate.phases.reduce((sum, phase) => sum + phase.weight, 0), 1);
    assert(estimate.phases.length <= 6);
    assert(estimate.phases.every(phase => Number.isInteger(phase.corrosiveStacks) && phase.corrosiveStacks <= 40));
    assert(estimate.averageStacks > 30 && estimate.averageStacks < 40);
    assert(run(compact, baseline.slice(1)).averageStacks < estimate.averageStacks);
    assert.deepEqual(run(compact, [{...baseline[0], details: {nonAttacking: true}}]).phases,
      [{weight: 1, corrosiveStacks: 0}]);
  }));


test('battle carries passive stacks to allied weapons and spells without altering the wave workload', async () =>
  withCalculatorModules(async ({state, config, stats, entries, loadModule}) => {
    const {calculateBattle} = await loadModule('/src/core/calculator/battleCalculation.js');
    const saved = state.createDefaultCalculatorState(config);
    const makeUnit = unitId => entries.createUnitEntry(config.unitLibrary.find(row => row.id === unitId));
    const marine = makeUnit('marine');
    const malash = makeUnit('malash');
    malash.secondarySplash = {'malash:PitMalashSuperMove': {mode: 'manual', targets: [0]}};
    const attackers = [marine, malash];
    const providers = ['devourer','guardian','alexander'].map(makeUnit);
    const run = (units, options = {}) => {
      const settings = {...saved.calculatorSettings, round: 180, difficulty: 'Normal', torment: 0, ...options};
      const profile = stats.calculateProfileStats({calculatorSettings: settings, buffState: saved.buffState, units});
      return calculateBattle({config, units, settings, profile, buffs: saved.buffState, jewels: []});
    };
    const clean = run(attackers);
    const corroded = run([...attackers, ...providers]);
    const armyHit = battle => battle.entries.find(row => row.entryId === marine.entryId).perUnitDps;
    const glaive = battle => battle.secondarySpellEntries.find(row => row.id === 'malash:PitMalashSuperMove').perUnitDps;

    assert.equal(corroded.status, 'supported');
    assert.equal(corroded.corrosiveAcid.providerRates.length, 3);
    assert(corroded.corrosiveAcid.activeCoverage > 0);
    assert(corroded.corrosiveAcid.averageStacks > 0 && corroded.corrosiveAcid.averageStacks <= 40);
    assert(armyHit(corroded) > armyHit(clean));
    assert(glaive(corroded) > glaive(clean));
    assert.equal(corroded.scenario.requiredDps, clean.scenario.requiredDps);
    const autoOff = run([...attackers, ...providers], {abilitiesEnabled: false});
    assert(autoOff.corrosiveAcid.activeCoverage > 0);
    const noAttacks = run([...attackers, ...providers], {primaryUptimePercent: 0});
    assert.equal(noAttacks.corrosiveAcid.activeCoverage, 0);
    assert.equal(glaive(noAttacks), glaive(clean));
  }));
