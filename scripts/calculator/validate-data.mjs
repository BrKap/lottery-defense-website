import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { withCalculatorModules } from './load-calculator-modules.mjs';
import { ENEMY_WAVES, ENEMY_WAVE_METADATA } from '../../src/data/euna/calculator/enemyConstants.js';

// SC2_FIXED_4096: the live dataset must have fixed provenance and grid values.
assert.equal(ENEMY_WAVE_METADATA.numericPolicy.model, 'fixed_4096');
assert.equal(ENEMY_WAVE_METADATA.numericPolicy.rounding, 'truncate-toward-zero');
assert.equal(Object.values(ENEMY_WAVES).reduce((count, table) => count + Object.keys(table).length, 0), 990);
for (const table of Object.values(ENEMY_WAVES)) for (const row of Object.values(table))
  for (const value of Object.values(row)) if (typeof value === 'number') assert(Number.isInteger(value * 4096));

await withCalculatorModules(async ({ config }) => {
  const units = config.unitLibrary;
  const recipes = Object.values(config.UNIT_RECIPES);
  const unitIds = new Set(units.map(unit => unit.id));
  const recipeIds = new Set(recipes.map(recipe => recipe.unitId));

  const hidden=JSON.parse(await readFile(new URL('../../src/data/euna/calculator/hiddenUnits235.json',import.meta.url),'utf8'));
  assert.equal(hidden.metadata.mapVersion,'23.5');
  assert.equal(hidden.units.length,17,'Every new 23.5 Hidden must be present');
  assert.equal(units.length,164,'Unexpected selectable roster count');
  assert.deepEqual(units.filter(u=>u.supplementalRoster).map(u=>u.catalogId),['Roachling']);
  assert.equal(unitIds.size, units.length, 'Unit IDs must be unique');
  const access=JSON.parse(await readFile(new URL('../../src/data/euna/calculator/unitUpgradeAccess.json',import.meta.url),'utf8'));
  const accessById={...access.units,...Object.fromEntries(hidden.units.map(unit=>[unit.id,unit.upgradeAccess]))};
  assert.deepEqual(Object.keys(accessById).sort(),[...unitIds].sort(),'Every selectable unit needs native upgrade access');
  assert.deepEqual(access.metadata.counts,{level:45,armor:47,lb:43});
  assert.deepEqual(Object.fromEntries(['level','armor','lb'].map(key=>[key,
    hidden.units.filter(unit=>unit.upgradeAccess[key]).length])),{level:14,armor:11,lb:12});
  const inheritedArmorDonors = Object.fromEntries(hidden.units
    .filter(unit => unit.upgradeAccess.inheritedArmor)
    .map(unit => {
      assert.equal(unit.upgradeAccess.armor, false);
      const {donorCatalogId} = unit.upgradeAccess.inheritedArmor;
      assert(units.some(candidate => candidate.catalogId === donorCatalogId));
      return [unit.id, donorCatalogId];
    }));
  assert.deepEqual(inheritedArmorDonors, {
    alexander: 'HyperionKorhal',
    'xelnaga-construct': 'KaraxChampion',
    'amon-xelnaga-construct': 'XelNagaConstruct',
  });
  for(const unit of units) assert.deepEqual(unit.upgradeAccess,accessById[unit.id]);
  for(const unit of hidden.units) assert(config.UNIT_RECIPES[unit.id]?.immediateIngredients,unit.id+' must have an immediate recipe');
  // Verify identities against the source-backed acquisition scope, not only a
  // count: a missing unit and an unrelated replacement could otherwise pass.
  const scope = JSON.parse(await readFile(new URL('../../tests/fixtures/expected-roster.json', import.meta.url), 'utf8'));
  assert.equal(scope.mapVersion, '23.4');
  const countRules=JSON.parse(await readFile(new URL('../../src/data/euna/calculator/unitCountRules.json',import.meta.url),'utf8'));
  assert.equal(countRules.eligibleCatalogIds.length,76);
  assert.equal(new Set(countRules.eligibleCatalogIds).size,75);
  assert.equal(countRules.sourceSha256,scope.sourceSha256);
  assert.deepEqual(countRules.eligibleCatalogIds,scope.duplicatePenaltyIds,'Duplicate penalty roster changed');
  const expectedCatalogIds = [...scope.catalogIds,...hidden.units.map(unit=>unit.catalogId)].sort();
  const actualCatalogIds = units.filter(u=>!u.supplementalRoster).map(unit => unit.catalogId).sort();
  assert.deepEqual(actualCatalogIds, expectedCatalogIds, 'Calculator must cover every reviewed acquisition-backed unit, with no unrelated replacement');
  assert(config.JEWEL_TYPES.every(jewel => jewel.icon), 'Every selectable jewel must resolve an image');
  assert.equal(recipeIds.size, recipes.length, 'Recipe IDs must be unique');

  for (const unit of units) {
    assert(unit.name, `${unit.id}: missing display name`);
    if (unit.calculationStatus === 'pending-source') { assert(unit.calculationReason); assert.equal(unit.baseDamage,null); continue; }
    assert(Number.isFinite(unit.defensePen), `${unit.id}: invalid defense penetration`);
    if (unit.recipeId) {
      assert(config.UNIT_RECIPES[unit.recipeId], `${unit.id}: missing recipe ${unit.recipeId}`);
    }
  }

  for (const recipe of recipes) {
    const ingredients=recipe.ingredients ?? recipe.immediateIngredients;
    assert(ingredients,recipe.unitId+' must have recipe materials');
    for (const [ingredient, count] of Object.entries(ingredients)) {
      assert(Number.isInteger(count) && count >= 0, `${recipe.unitId}/${ingredient}: invalid count`);
    }
  }

  assert.equal(config.LEGENDARY_JEWELS.length,25,'Unexpected legendary jewel count');
  for(const id of ['tanzanite','rubellite']) assert(config.LEGENDARY_JEWELS.some(jewel=>jewel.id===id));
  assert.deepEqual(config.JEWEL_TYPES.filter(jewel=>jewel.mythic && jewel.mythic.gameTypeId>=57)
    .map(jewel=>jewel.mythic.gameTypeId).sort((a,b)=>a-b),[57,58,59,60,61,62]);
  assert(config.JEWEL_TYPES.filter(jewel => jewel.id !== 'square').every(jewel => jewel.legendary && jewel.canUpgrade));

  const square = config.JEWEL_TYPES.find(jewel => jewel.id === 'square');
  assert(square, 'Square jewel is missing');
  assert(!square.legendary && !square.canUpgrade && square.upgradeFd === 0, 'Square jewel configuration is invalid');

  console.log(`Calculator data is valid: ${units.length} units, ${recipes.length} recipes, and ${config.JEWEL_TYPES.length} jewel types.`);
});
