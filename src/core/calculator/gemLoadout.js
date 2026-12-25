import catalog from '../../data/euna/calculator/gemCatalog.json';

// NA Param/Value/5DF41F55. SC2_FIXED_4096: discrete title unlocks only.
export function gemCapacity(title, level = 0) {
  if (title === 'The Zero') return level >= 11 ? 7 : level >= 8 ? 6 : level >= 1 ? 5 : 4;
  if (['The One','The One II'].includes(title)) return 4;
  if (['Master','Divine'].includes(title)) return 3;
  return ['Professional','Expert'].includes(title) ? 2 : 1;
}

const family = g => g.name.replace(/\s*\++$/, '');
const groups = new Map();
for (const g of catalog) {
  if (!groups.has(family(g))) groups.set(family(g), []);
  groups.get(family(g)).push(g);
}
export const gemFamilies = [...groups.values()].sort(([a],[b]) => a.name.localeCompare(b.name));
const byId = new Map(catalog.map(g => [g.id,g]));

export function chosenGems(buffs) {
  const legacy = {11:buffs.powerBanker,43:buffs.powerBankerPlus,26:buffs.superBuff,47:buffs.superBuffPlus,
    51:buffs.critGem,54:buffs.shieldMaster,10:buffs.sdGem==='SD',45:buffs.sdGem==='SD+'};
  const order = Array.isArray(buffs.gemOrder) ? buffs.gemOrder : [];
  const flags = {...legacy,...buffs.gems};
  return [...new Set([...order,...Object.keys(flags)])].filter(id=>byId.has(id) && flags[id]===true).map(id=>byId.get(id));
}

export function changeGem(buffs, variants, next) {
  const chosen = chosenGems(buffs);
  const first = chosen.findIndex(g=>variants.includes(g));
  const order = chosen.filter(g=>!variants.includes(g)).map(g=>g.id);
  if (next) order.splice(first<0 ? order.length : first,0,next);
  const gems = {...buffs.gems};
  for (const g of variants) gems[g.id] = g.id===next;
  return {...buffs, gems, gemOrder:order};
}

// Preserve saved choices when a lower title temporarily closes slots.
export function equippedGems(chosen,capacity) {
  const active = new Map();
  for (const g of chosen) {
    if (active.size < capacity && !active.has(family(g))) active.set(family(g),g);
  }
  return [...active.values()];
}

export function activeGemBuild(build) {
  const {title,theZeroLevel} = build.calculatorSettings;
  const chosen = chosenGems(build.buffState);
  const active = equippedGems(chosen,gemCapacity(title,theZeroLevel));
  if (active.length===chosen.length) return build;
  const gems = {...build.buffState.gems};
  for (const g of chosen) if (!active.includes(g)) gems[g.id] = false;
  return {...build,buffState:{...build.buffState,gems}};
}
