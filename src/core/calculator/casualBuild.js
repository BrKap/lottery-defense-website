import { createDefaultCalculatorState, unitInputs } from './calculatorState';
import { createUnitEntry } from './createUnitEntry';

export function mainOptimizerSettings(saved, defaults) {
  return { ...defaults.optimizerSettings, autoOptimize: true, performanceMode:saved.optimizerSettings.performanceMode };
}

// A read-only projection. Presets, recovery, exports and edits use the original build.
// SC2_FIXED_4096: input selection only. Battle and profile calculations stay shared.
export function casualBuild(saved, config, defaults = createDefaultCalculatorState(config)) {
  const calculatorSettings = { ...saved.calculatorSettings };
  for (const key of ['primaryUptimePercent','penetrationEnabled','combinedMultiCrit',
    'energize','buffAssignments','enemyDebuffs',
    'shrineEnergyWithoutPerk','shrineEnergizerKills','shrineMeteorTargets','shrineTargetVitals']) {
    calculatorSettings[key] = defaults.calculatorSettings[key];
  }
  const units = saved.units.map(row => {
    const template = config.unitLibrary.find(unit => unit.id === row.unitId);
    if (!template) return row;
    const clean = unitInputs(createUnitEntry(template));
    for (const key of ['entryId','count','rank','level','armor','lb','jewel','overmindStacks']) {
      if (row[key] !== undefined) clean[key] = row[key];
    }
    return clean;
  });
  const runeLoadouts = saved.runeLoadouts.map(rune => ({ ...rune, manualModifiers: {} }));
  return { ...saved, units, runeLoadouts, calculatorSettings, sandboxState: defaults.sandboxState,
    optimizerSettings: mainOptimizerSettings(saved, defaults), resourceSettings: defaults.resourceSettings,
    buffState: { ...saved.buffState, mergeBuffs: {}, supports: defaults.buffState.supports },
    additionalRuneState: { ...saved.additionalRuneState, method: 'average' },
  };
}
