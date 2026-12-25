import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {withCalculatorModules} from '../scripts/calculator/load-calculator-modules.mjs';

const donors = new Map([
  ['alexander', 'Hyperion'],
  ['xelnaga-construct', 'Karax'],
  ['amon-xelnaga-construct', "Xel'Naga Construct"],
]);

test('inherited armor keeps direct upgrade access separate across edit, save, and Build Units', async () =>
  withCalculatorModules(async ({config, entries, state, loadModule}) => {
    const {applyUnitUpgradeAccess} = await loadModule('/src/core/calculator/unitUpgradeAccess.js');
    const {default: BuildUnitsTab} =
      await loadModule('/src/pages/LotteryDefense/EUNA/calculator/tabs/BuildUnitsTab.jsx');
    const {CalculatorConfigProvider} = await loadModule('/src/core/calculator/CalculatorConfigContext.jsx');
    const saved = state.createDefaultCalculatorState(config);
    const create = id => entries.createUnitEntry(config.unitLibrary.find(unit => unit.id === id));
    const source = [...donors.keys(), 'devourer', 'marine'].map(create);
    assert.deepEqual(source.map(unit => unit.armor), [0, 200, 0, 0, 0]);
    const construct = source.find(unit => unit.unitId === 'xelnaga-construct');
    assert.equal(state.normalizeCalculatorState({...saved,units:[{...construct,armor:0}]},config).state.units[0].armor,0);
    const updated = source.map(unit => state.updateBuildUnit([unit], unit.entryId, 'armor', 200.75)[0]);
    assert.deepEqual(updated.map(unit => unit.armor), [200, 200, 200, 200.75, 200.75]);

    const oldSave = {...saved, units: updated.map(unit => ({...unit, armor: 220.25, upgradeMasterStacks: 50}))};
    const restored = state.normalizeCalculatorState(oldSave, config).state;
    const projected = restored.units.map(applyUnitUpgradeAccess);
    const hydrated = state.hydrateUnits(restored.units, config);
    for (const [id, name] of donors) {
      const index = hydrated.findIndex(unit => unit.unitId === id);
      assert.equal(hydrated[index].upgradeAccess.armor, false);
      assert.equal(hydrated[index].upgradeAccess.inheritedArmor.donorName, name);
      assert.equal(restored.units[index].armor, 220);
      assert.equal(restored.units[index].upgradeMasterStacks, 50);
      assert.equal(projected[index].armor, 220);
      assert.equal(projected[index].upgradeMasterStacks, 0);
    }
    assert.equal(projected.find(unit => unit.unitId === 'devourer').armor, 0);

    const html = renderToStaticMarkup(React.createElement(CalculatorConfigProvider, {value: {calculator: config}},
      React.createElement(BuildUnitsTab, {units: hydrated, jewels: [], results: []})));
    const armorInputs = [...html.matchAll(/<input[^>]+aria-label="[^"]+ inherited armor"[^>]*>/g)];
    assert.equal(armorInputs.length, 3);
    for (const [input] of armorInputs) {
      assert.doesNotMatch(input, /disabled/);
      assert.match(input, /step="1"/);
      assert.match(input, /value="220"/);
    }
    assert.match(html, /inherited from Hyperion/);
    assert.match(html, /inherited from Karax/);
    assert.match(html, /merge starts with at least 200 inherited Armor/);
    assert.match(html, /Devourer armor"[^>]*value="220.25"/);
    assert.match(html, /disabled=""[^>]*aria-label="Devourer armor"/);
  }));

test('a copied stack is the same fixed damage source for all three recipient weapons', async () =>
  withCalculatorModules(async ({config, entries, state, stats, scenario, loadModule}) => {
    const {calculateUnitDamage} = await loadModule('/src/core/calculator/damageCalculation.js');
    const {mul} = await loadModule('/src/core/calculator/fixedPoint.js');
    const saved = state.createDefaultCalculatorState(config);
    const settings = {...saved.calculatorSettings, difficulty: 'Normal', round: 180, torment: 0};
    const wave = scenario.calculateScenario(settings);
    for (const id of donors.keys()) {
      const unit = entries.createUnitEntry(config.unitLibrary.find(row => row.id === id));
      const profile = stats.calculateProfileStats({calculatorSettings: settings, buffState: saved.buffState, units: [unit]});
      const context = {config, scenario: wave, settings, profile, jewels: []};
      const base = calculateUnitDamage({...unit, armor:0}, context);
      const inherited = calculateUnitDamage({...unit, armor: 200}, context);

      assert.equal(base.status, 'supported');
      assert.equal(inherited.status, 'supported');
      assert.equal(inherited.details.appliedStats.damage.Ranged.additive - base.details.appliedStats.damage.Ranged.additive,
        200 * 41 / 4096);
      assert.equal(inherited.details.interval, base.details.interval);
      assert(inherited.perUnitDps > base.perUnitDps);
      if (id === 'xelnaga-construct') {
        assert.equal(calculateUnitDamage(unit, context).perUnitDps, inherited.perUnitDps);
      }
      assert.equal(inherited.details.hitDamage, mul(inherited.details.gradedBase,
        inherited.details.appliedStats.damage.Ranged.additive));

    }
  }));
