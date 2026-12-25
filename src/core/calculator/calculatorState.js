import {performanceModes} from './optimizerPacing.js';
import {DEFAULT_SHADOW_FURY_CAST_FLOOR} from './shadowFuryCalculation';
import {DEFAULT_LIGHTNING_DASH_CAST_FLOOR} from './lightningDashCalculation';
import {DEFAULT_CONSUME_DNA_LOSS} from './consumeDnaCalculation';
import {DEFAULT_VOID_MISSILE_CAST_FLOOR} from './voidThrasherCalculation';
import {DEFAULT_QUANTUM_CAST_FLOOR} from './quantumRayCalculation';
import {DEFAULT_TERRA_CAST_OVERHEAD} from './terraTentacleCalculation';
import {DEFAULT_PUKE_CHANNEL_PERCENT} from './pukeCalculation';
import secondarySplashModels from '../../data/euna/calculator/secondarySplashModels';
import { createTitlePerks, resolveTitlePerks, TITLE_PERK_PAIRS } from './titlePerks';
import { MERGE_BUFFS, MERGE_BUFF_CHOICES } from './mergeBuffs';
import { SHRINE_SPELLS, MAX_SHRINE_ENERGY_INPUT, MAX_SHRINE_KILLS_INPUT } from './shrineCalculation';
import { buildInitialInvestments, sanitizeInvestmentValue } from './spUpgradeHelpers';
import { DEFAULT_PRIMARY_UPTIME_PERCENT } from './calculatorHelpers';
import { createUnitEntry } from './createUnitEntry';
import { canReceiveJewel, usesWholeArmor } from './unitUpgradeAccess';
import {supportsPromotion} from './promotionCalculation';
import { PRIMARY_ENEMY_ROLLS, selectedPrimaryEnemyRoll } from './buffOptions';
import { createLegendaryJewelsState } from './jewelHelpers';

export const STORAGE_KEY = 'ld-euna-calculator-state';
export const SCHEMA_VERSION = 1;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const id = () => crypto.randomUUID();
const derivedUnitFields = ['id','name','race','weapon','baseDamage','attackSpeed','attacks','defensePen','mockDpsPerUnit','baseInterval','raceFlags','gradeModel','abilityId','maxCount','buffPolicy','damageAdjustment','speedAdjustment','recipeId','calculationStatus','catalogId','acquisitionLabel','acquisitionEvidence','calculationReason','nativeEvidence','nativeWeapon','personalStatModel','helperModel','supplementalRoster','personalUpgrades','upgradeAccess'];
export function unitInputs(unit) {
  const result = { ...unit };
  derivedUnitFields.forEach(key => delete result[key]);
  return result;
}
export function hydrateUnits(units, config) {
  return units.map(unit => ({ ...config.unitLibrary.find(template => template.id === unit.unitId), ...unit }));
}
export function createDefaultCalculatorState(config) {
  const zeroStats = { attackDamage: 0, attackSpeed: 0, critDamage: 0, critChance: 0, finalDamage: 0, acceleration: 0, skillDamage: 0, armorReduction: 0, multiCrit: 0 };
  return {
    schemaVersion: SCHEMA_VERSION, versionId: 'euna', dataRevision: config.DATA_REVISION,
    activeTab: 'main', selectedUnitId: config.unitLibrary[0]?.id ?? '', spActiveGroupId: config.UPGRADE_GROUPS[0]?.id,
    calculatorSettings: { title: 'Rookie', difficulty: 'Practice', torment: 0, round: 270, xp: 0, donationSp: 0,
      gameMode: 'Classic', tocMode: false, tocFloor: 70, doubleTime: true, fasterMode: false, primaryUptimePercent: DEFAULT_PRIMARY_UPTIME_PERCENT, roundStatsRounded: true, gp: 0, theZeroLevel: 0,
      runeSlot: config.RUNE_SLOTS[0]?.value, presetName: 'Default EUNA Preset', penetrationEnabled: true, combinedMultiCrit: false, abilitiesEnabled: true, abilityToggles: {}, energize: {targets:[],usefulPercent:100,castsPerMinute:null,minimumCastInterval:null}, buffAssignments: {}, enemyDebuffs: {}, shrineCasts: {}, shrineEnergyWithoutPerk: null, shrineEnergizerKills: 0, shrineMeteorTargets: 1, shrineTargetVitals: 50 },
    units: config.unitLibrary.filter((_, i) => [0,1,3].includes(i)).map(u => unitInputs(createUnitEntry(u))),
    jewels: createLegendaryJewelsState({ legendaryJewels: config.JEWEL_TYPES.filter(j => j.id !== 'square'), normalJewelDefault: config.NORMAL_JEWEL_DEFAULT }),
    runeLoadouts: config.createInitialRuneLoadouts().map(r => ({ ...r, manualModifiers: { attackDamage: 0, attackSpeed: 0, critDamage: 0, critChance: 0 } })),
    spInvestments: buildInitialInvestments(config.UPGRADE_GROUPS),
    baseInvestments: buildInitialInvestments(config.UPGRADE_GROUPS),
    buffState: { titlePerks: createTitlePerks(), mergeBuffs: {}, gems: {}, gemCounterProc: 'none', effectDisplayDisabled: false, bankMinerals: 1000, artifactSales: 0, teamBuffCount: 0, bless: 1, selectUpgradeEnabled: false, sdGem: 'none', critGem: false, shieldMaster: false, primaryEnemyRoll: 'none',
      powerBanker: false, powerBankerPlus: false, superBuff: false, superBuffPlus: false, purifierEnabled: false,
      supports: { corruption: 0, godOfTime: 0, stukov: 0, talTempest: 0, tassadar: 0, vessel: 0 } },
    sandboxState: { enabled: false, stats: { ...zeroStats } }, additionalRuneState: { enabled: false, method: 'manual', slot: 'slot-2', stats: { ...zeroStats } },
    resourceSettings: { includeInfinite: true, gpEstimatesEnabled: false },
    optimizerSettings: { algorithmId: 'amon-estimate', strategyId: 'rust-hybrid', autoOptimize: false, performanceMode:'balanced', metric: 'dps', objectiveMode: 'build', planningMode:'target', selectedWaves:[], bankSchedule:[] },
    presetLibrary: { activeId: null, items: [], deleted: null },
    uiSettings: { panelDocked: true, panelMinimized: false, panelExtras: false },
    recovered: [], migrationNotes: [],
  };
}

export function normalizeCalculatorState(saved, config) {
  const defaults = createDefaultCalculatorState(config);
  if (!object(saved)) return { state: defaults, notes: ['Saved build has an invalid format.'], blocked: true };
  if (!Number.isInteger(saved.schemaVersion ?? 0) || (saved.schemaVersion ?? 0) < 0 || (saved.schemaVersion ?? 0) > SCHEMA_VERSION || (saved.versionId && saved.versionId !== 'euna')) {
    return { state: defaults, notes: ['This build uses a different version. It has not been overwritten.'], blocked: true };
  }
  const notes = [], recovered = Array.isArray(saved.recovered) ? saved.recovered.filter(object) : [];
  const recover = (path, value, message) => {
    if (!recovered.some(r => r.path === path && JSON.stringify(r.value) === JSON.stringify(value))) recovered.push({ path, value });
    notes.push(message);
  };
  const finite = (value, fallback, path, min = 0, max = Number.MAX_SAFE_INTEGER, integer = false, adjustmentNote) => {
    if (value === undefined) return fallback;
    const n = typeof value === 'number' || typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
    if (!Number.isFinite(n)) { recover(path, value, `${path}: invalid number restored to default.`); return fallback; }
    const result = Math.max(min, Math.min(max, integer ? Math.floor(n) : n));
    if (n !== result) recover(path, value, adjustmentNote?.(n,result) ?? `${path}: out-of-range value retained in recovery.`);
    return result;
  };
  const merge = (base, incoming, path) => {
    if (incoming === undefined) return base;
    if (!object(incoming)) { recover(path, incoming, `${path}: invalid section retained in recovery.`); return base; }
    const result = { ...incoming };
    for (const [key, fallback] of Object.entries(base)) {
      const value = incoming[key], location = `${path}.${key}`;
      if (object(fallback)) result[key] = merge(fallback, value, location);
      else if (typeof fallback === 'number') result[key] = finite(value, fallback, location, /stats|manualModifiers/.test(path) ? -Number.MAX_SAFE_INTEGER : 0);
      else if (typeof fallback === 'boolean') {
        result[key] = typeof value === 'boolean' ? value : fallback;
        if (value !== undefined && typeof value !== 'boolean') recover(location, value, `${location}: invalid switch retained in recovery.`);
      } else result[key] = typeof value === 'string' ? value : fallback;
    }
    return result;
  };
  const state = { ...saved, ...defaults, recovered };
  if (saved.presetLibrary !== undefined) {
    const library = saved.presetLibrary;
    const validEntry = p => object(p) && typeof p.id === 'string' && typeof p.name === 'string' && object(p.build);
    if (object(library) && Array.isArray(library.items) && library.items.every(validEntry) && new Set(library.items.map(p=>p.id)).size === library.items.length && (library.activeId === null || library.items.some(p=>p.id===library.activeId)) && (!library.deleted || validEntry(library.deleted))) state.presetLibrary = library;
    else recover('presetLibrary', library, 'Invalid preset library retained in recovery; current build preserved.');
  }
  // Unknown top-level fields survive round-trip without being interpreted.
  for (const key of Object.keys(saved)) if (!(key in defaults)) state[key] = saved[key];
  state.calculatorSettings = merge(defaults.calculatorSettings, saved.calculatorSettings, 'settings');
  delete state.calculatorSettings.rushMode;
  const settings = state.calculatorSettings, old = object(saved.calculatorSettings) ? saved.calculatorSettings : {};
  settings.donationSp = finite(old.donationSp ?? old.sp, 0, 'settings.donationSp', 0, Number.MAX_SAFE_INTEGER, true);
  for (const key of ['startingSp','startingEp']) {
    if (old[key]) recover('settings.'+key, old[key], 'Old '+(key==='startingSp'?'SP':'EP')+' balance saved for recovery. Check XP and donation SP.');
    delete settings[key];
  }
  delete settings.sp;
  delete settings.runeSpPercent;
  if (old.penetrationEnabled === false) notes.push('Unit penetration is now always applied in the calculator.');
  settings.penetrationEnabled = true;
  settings.combinedMultiCrit = old.combinedMultiCrit === true;
  settings.primaryUptimePercent = finite(old.primaryUptimePercent, DEFAULT_PRIMARY_UPTIME_PERCENT, 'settings.primaryUptimePercent', 0, 100);
  if (settings.gameMode === 'Standard') { settings.gameMode = 'Classic'; notes.push('Standard mode was renamed Classic.'); }
  if (typeof settings.doubleTime !== 'boolean') {
    recover('settings.doubleTime', settings.doubleTime, 'Invalid DT setting retained in recovery.');
    settings.doubleTime = true;
  }
  settings.torment = finite(settings.torment, 0, 'settings.torment', 0, 20, true);
  settings.theZeroLevel = finite(settings.theZeroLevel, 0, 'settings.theZeroLevel', 0, 11, true);
  settings.gp = finite(settings.gp, 0, 'settings.gp', 0, 400, true);
  for (const [key, allowed] of Object.entries({ title: config.TITLES, difficulty: config.DIFFICULTIES, gameMode: config.GAME_MODES, round: config.CLASSIC_ROUNDS, tocFloor: config.TOC_FLOORS })) {
    if (!allowed.includes(settings[key])) notes.push(`Saved ${key} (${settings[key]}) has no supported option. Choose a supported value.`);
  }
  for (const key of ['buffState','sandboxState','additionalRuneState','resourceSettings','optimizerSettings','uiSettings']) state[key] = merge(defaults[key], saved[key], key);
  if (!Object.hasOwn(performanceModes,state.optimizerSettings.performanceMode)) state.optimizerSettings.performanceMode='balanced';
  state.optimizerSettings.autoOptimize = saved.optimizerSettings?.autoOptimize === true;
  // The previous default was greedy with no objective selector. Migrate
  // that default once. Retain explicit legacy alternatives and new choices.
  if (saved.optimizerSettings?.strategyId && !saved.optimizerSettings.metric) {
    if (saved.optimizerSettings.strategyId === 'full-greedy') state.optimizerSettings.strategyId = 'rust-hybrid';
    else state.optimizerSettings.metric = 'coverage';
  }
  if (!['coverage','dps'].includes(state.optimizerSettings.metric)) state.optimizerSettings.metric = 'dps';
  if (!['target','schedule'].includes(state.optimizerSettings.planningMode)) {
    recover('optimizerSettings.planningMode',state.optimizerSettings.planningMode,'Invalid planning mode retained in recovery.');
    state.optimizerSettings.planningMode='target';
  }
  for (const key of ['selectedWaves','bankSchedule']) {
    const savedValue=saved.optimizerSettings?.[key];
    if (savedValue===undefined) state.optimizerSettings[key]=[];
    else if (Array.isArray(savedValue)) state.optimizerSettings[key]=savedValue;
    else {
      recover('optimizerSettings.'+key,savedValue,'Invalid schedule retained in recovery.');
      state.optimizerSettings[key]=[];
    }
  }
  state.optimizerSettings.bankSchedule=state.optimizerSettings.bankSchedule.filter((row,index)=>{
    if (object(row)) return true;
    recover('optimizerSettings.bankSchedule.'+index,row,'Invalid bank row retained in recovery.');
    return false;
  });
  const savedBuffs = saved.buffState ?? {};
  const savedEnemyRoll = savedBuffs.primaryEnemyRoll;
  if (savedEnemyRoll !== undefined && !Object.hasOwn(PRIMARY_ENEMY_ROLLS, savedEnemyRoll))
    recover('buffState.primaryEnemyRoll', savedEnemyRoll, 'Invalid primary enemy roll retained in recovery.');
  if (savedBuffs.superShield !== undefined && typeof savedBuffs.superShield !== 'boolean')
    recover('buffState.superShield', savedBuffs.superShield, 'Invalid Super Shield switch retained in recovery.');
  state.buffState.primaryEnemyRoll = selectedPrimaryEnemyRoll(savedBuffs);
  delete state.buffState.superShield;
  if (!['none','silence','shieldOff'].includes(state.buffState.gemCounterProc)) {
    recover('buffState.gemCounterProc',state.buffState.gemCounterProc,'Invalid gem counter choice retained in recovery.');
    state.buffState.gemCounterProc='none';
  }
  if (saved.additionalRuneState?.enabled && (saved.additionalRuneState.method ?? 'manual') === 'manual' && saved.additionalRuneState.slot === undefined) {
    state.additionalRuneState.slot = '';
    recover('additionalRuneState.stats', saved.additionalRuneState.stats, 'Additional Rune now uses a rune slot. Choose its slot in Buffs/Gems; previous manual values remain in recovery.');
  }
  delete state.resourceSettings.bankEnabled; // Purchased bank levels always generate their returns.
  state.buffState.teamBuffCount = finite(state.buffState.teamBuffCount, 0, 'buffState.teamBuffCount', 0, 2, true);
  state.buffState.bless = finite(state.buffState.bless, 1, 'buffState.bless', 1, 3, true);
  if (!saved.buffState?.titlePerks && saved.buffState?.bless !== undefined && resolveTitlePerks(settings.title).level>=7) {
    state.buffState.titlePerks.choices.divine=12;
    state.buffState.titlePerks.otherBlessProviders=state.buffState.bless-1;
    notes.push('Legacy Bless count migrated to your Bless selection and other Bless providers. Review teammate titles in Buffs.');
  }
  for (const {unitId} of MERGE_BUFFS) {
    const value=state.buffState.mergeBuffs[unitId];
    if (value!==undefined && !MERGE_BUFF_CHOICES.some(([id])=>id===value)) {
      recover('buffState.mergeBuffs.'+unitId,value,'Invalid merge buff setting restored to Auto.');
      state.buffState.mergeBuffs[unitId]='auto';
    }
  }
  const perks=state.buffState.titlePerks;
  if (!['default','all','strengthened'].includes(perks.mode)) {
    recover('buffState.titlePerks.mode',perks.mode,'Invalid title specialty mode retained in recovery.');
    perks.mode='default';
  }
  for (const pair of TITLE_PERK_PAIRS) {
    if (!pair.options.some(([id])=>id===perks.choices[pair.key])) {
      recover('buffState.titlePerks.choices.'+pair.key,perks.choices[pair.key],'Invalid title perk retained in recovery.');
      perks.choices[pair.key]=pair.options[0][0];
    }
  }
  for(const key of ['maginotUptimePercent','phoenixUptimePercent']) perks[key]=finite(perks[key],0,'buffState.titlePerks.'+key,0,100);
  if(!['auto','manual'].includes(perks.maginotUptimeMode)) {
    recover('buffState.titlePerks.maginotUptimeMode',perks.maginotUptimeMode,'Invalid Maginot uptime mode retained in recovery.');
    perks.maginotUptimeMode='auto';
  }
  const resolvedPerks=resolveTitlePerks(settings.title,perks);
  for (const key of ['otherBlessProviders','otherLowTitlePlayers']) {
    if (perks[key]!==resolvedPerks[key]) recover('buffState.titlePerks.'+key,perks[key],'Teammate counts adjusted to a maximum of two other players.');
    perks[key]=resolvedPerks[key];
  }
  const oldEnergize=object(old.energize)?old.energize:{};
  settings.energize={targets:oldEnergize.targets==='all'?'all':Array.isArray(oldEnergize.targets)?[...new Set(oldEnergize.targets.filter(id=>typeof id==='string'))]:[],
    usefulPercent:finite(oldEnergize.usefulPercent,100,'energize.usefulPercent',0,100),
    castsPerMinute:oldEnergize.castsPerMinute==null?null:finite(oldEnergize.castsPerMinute,0,'energize.castsPerMinute',0,960),
    minimumCastInterval:oldEnergize.minimumCastInterval==null?null:finite(oldEnergize.minimumCastInterval,1.125,'energize.minimumCastInterval',.0625,60)};
  settings.buffAssignments={};
  if (object(old.buffAssignments)) for (const [key,assignment] of Object.entries(old.buffAssignments)) {
    if (!object(assignment)) {recover('buffAssignments.'+key,assignment,'Invalid buff assignment retained in recovery.');continue;}
    settings.buffAssignments[key]={targets:assignment.targets==='all' || assignment.targets===undefined ? 'all' : Array.isArray(assignment.targets) ? assignment.targets.filter(id=>typeof id==='string') : [],
      uptimeMode:assignment.uptimeMode==='manual' ? 'manual' : 'auto',
      uptimePercent:finite(assignment.uptimePercent,100,'buffAssignments.'+key+'.uptimePercent',0,100)};
  }
  settings.enemyDebuffs={};
  if (object(old.enemyDebuffs)) for (const [key,choice] of Object.entries(old.enemyDebuffs)) {
    if (key==='warfield') continue;
    if (!object(choice)) {recover('enemyDebuffs.'+key,choice,'Invalid enemy coverage retained in recovery.');continue;}
    settings.enemyDebuffs[key]={uptimeMode:choice.uptimeMode==='manual' ? 'manual' : 'auto',
      uptimePercent:finite(choice.uptimePercent,100,'enemyDebuffs.'+key+'.uptimePercent',0,100),
      targetsMode:choice.targetsMode==='manual' ? 'manual' : 'auto',
      targetsPerCast:finite(choice.targetsPerCast,1,'enemyDebuffs.'+key+'.targetsPerCast',0,999)};
  }
  const oldCasts = object(old.shrineCasts) ? old.shrineCasts : {};
  settings.shrineCasts = {};
  for (const spell of SHRINE_SPELLS) {
    let value = oldCasts[spell.id];
    if (value === undefined) {
      if (['corruption','godOfTime'].includes(spell.id)) value = saved.buffState?.supports?.[spell.id];
      if (spell.id === 'purifier' && saved.buffState?.purifierEnabled) value = 1;
    }
    if (value !== undefined) settings.shrineCasts[spell.id] = finite(value,0,'settings.shrineCasts.'+spell.id,0,999,true);
  }
  for (const key of Object.keys(oldCasts)) if (!SHRINE_SPELLS.some(spell=>spell.id===key)) recover('settings.shrineCasts.'+key,oldCasts[key],'Unknown shrine spell retained in recovery.');
  if (old.shrineCasts === undefined && Object.values(settings.shrineCasts).some(Boolean)) notes.push('Shrine casts moved to Main and now use sequential, source-backed spell averages.');
  delete state.buffState.supports.warfield;
  if (settings.abilityToggles) delete settings.abilityToggles.warfield;
  state.buffState.supports.corruption=0; state.buffState.supports.godOfTime=0; state.buffState.purifierEnabled=false;
  settings.shrineEnergyWithoutPerk=old.shrineEnergyWithoutPerk==null ? null
    : finite(old.shrineEnergyWithoutPerk,null,'settings.shrineEnergyWithoutPerk',0,MAX_SHRINE_ENERGY_INPUT);
  settings.shrineEnergizerKills=finite(old.shrineEnergizerKills,0,'settings.shrineEnergizerKills',0,MAX_SHRINE_KILLS_INPUT,true);
  settings.shrineMeteorTargets=finite(old.shrineMeteorTargets,1,'settings.shrineMeteorTargets',1,999);
  settings.shrineTargetVitals=finite(old.shrineTargetVitals,50,'settings.shrineTargetVitals',0,100);
  for (const key of Object.keys(defaults.buffState.supports)) state.buffState.supports[key] = finite(state.buffState.supports[key], 0, `buffState.supports.${key}`, 0, 999, true);
  const list = (key, fallback) => {
    if (saved[key] === undefined) return fallback;
    if (Array.isArray(saved[key])) return saved[key];
    recover(key, saved[key], `${key}: invalid list retained in recovery.`); return fallback;
  };
  const jewelIds = new Set();
  state.jewels = list('jewels', defaults.jewels).flatMap((jewel, i) => {
    if (!object(jewel)) { recover(`jewels.${i}`, jewel, 'Invalid jewel retained in recovery.'); return []; }
    const typeId = jewel.typeId ?? jewel.id ?? (typeof jewel.name === 'string' ? jewel.name.toLowerCase() : 'square');
    const type = config.JEWEL_TYPES.find(t => t.id === typeId);
    if (!type) { recover(`jewels.${i}`, jewel, 'Unknown jewel type retained in recovery.'); return []; }
    let entryId = typeof jewel.entryId === 'string' && jewel.entryId ? jewel.entryId : id();
    if (jewelIds.has(entryId)) { recover(`jewels.${i}.entryId`, entryId, 'Duplicate jewel ID replaced; verify assignments.'); entryId = id(); }
    jewelIds.add(entryId);
    const result = { ...config.NORMAL_JEWEL_DEFAULT, ...jewel, ...type, entryId, available: jewel.available !== false, mythicEnabled: Boolean(type.mythic && jewel.mythicEnabled === true), mythicTargets: jewel.mythicTargets === '2' ? '2' : '1', padparadschaLocked: type.id === 'padparadscha' && jewel.padparadschaLocked === true };
    if (type.id === 'emerald') {
      result.emeraldActivation = ['qualified', 'unqualified'].includes(jewel.emeraldActivation) ? jewel.emeraldActivation : 'auto';
    }
    if (type.id === 'spinel' || type.id === 'fluorite') result.initialJewelPhase = jewel.initialJewelPhase === true;
    if (type.id === 'lapis') {
      result.lapisEquipRound = String(finite(jewel.lapisEquipRound, 1, `jewels.${i}.lapisEquipRound`, 1, 300, true));
    }
    if (type.id === 'heliodor') {
      result.heliodorEquipRound = String(finite(jewel.heliodorEquipRound, 1, `jewels.${i}.heliodorEquipRound`, 1, 300, true));
      result.heliodorStacks = jewel.heliodorStacks == null || jewel.heliodorStacks === 'auto' ? 'auto'
        : String(finite(jewel.heliodorStacks, 20, `jewels.${i}.heliodorStacks`, 0, 20, true));
    }
    if (type.id === 'sapphire') {
      result.sapphireExpired = jewel.sapphireExpired === true;
      result.mythicSapphireExpired = jewel.mythicSapphireExpired === true;
    }
    if (type.id === 'turquoise') result.mythicRaptorKills = String(finite(jewel.mythicRaptorKills, 0, `jewels.${i}.mythicRaptorKills`, 0, 12, true));
    for (const key of [...config.JEWEL_EDITABLE_ROWS.map(r => r.key), 'jewelUpgrade','innateAd']) {
      const value = type.fixedRolls?.[key] ?? jewel[key] ?? result[key];
      result[key] = typeof value === 'string' || typeof value === 'number' ? String(value) : '0';
      const allowed = key === 'jewelUpgrade' ? config.JEWEL_UPGRADE_OPTIONS : key === 'innateAd' ? config.LAPIS_AD_OPTIONS : config.JEWEL_STAT_OPTIONS[key];
      if (!allowed.some(o => o.value === result[key])) notes.push(`${type.name}: saved ${key} ${result[key]} needs reselection.`);
    }
    if (type.id === 'square' && result.jewelUpgrade !== '0') {
      recover(`jewels.${i}.jewelUpgrade`, result.jewelUpgrade, 'Square jewels cannot be upgraded. The old upgrade value is retained in recovery.');
      result.jewelUpgrade = '0';
    }
    return [result];
  });
  for (const jewel of defaults.jewels) if (!state.jewels.some(j => j.typeId === jewel.typeId) &&
    (jewel.legendary || saved.dataRevision !== config.DATA_REVISION)) state.jewels.push(jewel);
  const entryIds = new Set(); let hasArtifact = false;
  state.units = list('units', defaults.units).flatMap((unit, i) => {
    const template = object(unit) && config.unitLibrary.find(t => t.id === unit.unitId);
    if (!template || (unit.unitId === 'artifact' && hasArtifact)) { recover(`units.${i}`, unit, 'Unknown unit or duplicate Artifact retained in recovery.'); return []; }
    if (unit.unitId === 'artifact') hasArtifact = true;
    const result = { ...unitInputs(createUnitEntry(template)), ...unitInputs(unit) };
    if (typeof result.entryId !== 'string' || !result.entryId || entryIds.has(result.entryId)) result.entryId = id();
    entryIds.add(result.entryId);
    if (result.jetReceivesInnate !== undefined) result.jetReceivesInnate = result.jetReceivesInnate !== false;
    const wholeArmor = usesWholeArmor(result,state.jewels);
    result.armor = finite(result.armor, 0, `units.${i}.armor`, 0, 1000, wholeArmor, wholeArmor
      ? (savedArmor,armor) => `${template.name}: saved Armor ${savedArmor} adjusted to ${armor} whole stacks. The original value is retained in Recovery.`
      : undefined);
    for (const [key,label,max] of [['level','level',11],['lb','Limit Break',6]]) {
      result[key] = finite(result[key],0,`units.${i}.${key}`,0,max,true,
        (savedLevel,level) => `${template.name}: saved ${label} ${savedLevel} adjusted to ${level}. The original value is retained in Recovery.`);
    }
    for (const [key, max] of Object.entries({ count: template.maxCount ?? 999, overmindStacks: 5, upgradeMasterStacks: 1000 })) result[key] = finite(result[key], 0, `units.${i}.${key}`, 0, max, true);
    if (supportsPromotion(template.id)) result.promotionKills = finite(result.promotionKills, 0, `units.${i}.promotionKills`, 0, Number.MAX_SAFE_INTEGER, true);
    result.servitorBasicRank = result.servitorBasicRank == null ? null : finite(result.servitorBasicRank, 0, `units.${i}.servitorBasicRank`, 0, 4, true);
    result.autocastEfficiencyPercent=result.autocastEfficiencyPercent==null ? null : finite(result.autocastEfficiencyPercent,100,`units.${i}.autocastEfficiencyPercent`,0,100);
    result.shadowFuryAvailabilityPercent=finite(result.shadowFuryAvailabilityPercent,0,`units.${i}.shadowFuryAvailabilityPercent`,0,100);
    result.shadowFuryCastFloorLocalSeconds=finite(result.shadowFuryCastFloorLocalSeconds,DEFAULT_SHADOW_FURY_CAST_FLOOR,`units.${i}.shadowFuryCastFloorLocalSeconds`,.0625,10);
    result.shadowFuryOrdinaryLossPercent=result.shadowFuryOrdinaryLossPercent==null ? null : finite(result.shadowFuryOrdinaryLossPercent,0,`units.${i}.shadowFuryOrdinaryLossPercent`,0,100);
    result.chargeCastsPerRound=finite(result.chargeCastsPerRound,0,`units.${i}.chargeCastsPerRound`,0,1000);
    result.chargeOrdinaryLossPercent=finite(result.chargeOrdinaryLossPercent,0,`units.${i}.chargeOrdinaryLossPercent`,0,100);
    result.lightningDashCastFloorSeconds=finite(result.lightningDashCastFloorSeconds,DEFAULT_LIGHTNING_DASH_CAST_FLOOR,`units.${i}.lightningDashCastFloorSeconds`,0,10);
    result.lightningDashOrdinaryLossPercent=finite(result.lightningDashOrdinaryLossPercent,0,`units.${i}.lightningDashOrdinaryLossPercent`,0,100);
    result.voidMissileCastFloorSeconds=finite(result.voidMissileCastFloorSeconds,DEFAULT_VOID_MISSILE_CAST_FLOOR,`units.${i}.voidMissileCastFloorSeconds`,0,10);
    result.voidMissileOrdinaryLossPercent=finite(result.voidMissileOrdinaryLossPercent,0,`units.${i}.voidMissileOrdinaryLossPercent`,0,100);
    result.quantumCastFloorSeconds=finite(result.quantumCastFloorSeconds,DEFAULT_QUANTUM_CAST_FLOOR,`units.${i}.quantumCastFloorSeconds`,0,10);
    result.quantumChannelPercent=result.quantumChannelPercent==null ? null : finite(result.quantumChannelPercent,6,`units.${i}.quantumChannelPercent`,0,100);
    result.terraCastOverheadSeconds=finite(result.terraCastOverheadSeconds,DEFAULT_TERRA_CAST_OVERHEAD,`units.${i}.terraCastOverheadSeconds`,0,10);
    result.terraChannelPercent=result.terraChannelPercent==null ? null : finite(result.terraChannelPercent,10,`units.${i}.terraChannelPercent`,0,100);
    result.consumeDnaOrdinaryLossPercent=finite(result.consumeDnaOrdinaryLossPercent,DEFAULT_CONSUME_DNA_LOSS,`units.${i}.consumeDnaOrdinaryLossPercent`,0,100);
    result.pukeChannelPercent=finite(result.pukeChannelPercent,DEFAULT_PUKE_CHANNEL_PERCENT,`units.${i}.pukeChannelPercent`,0,100);
    result.cannonAttackUptimePercent=finite(result.cannonAttackUptimePercent,100,`units.${i}.cannonAttackUptimePercent`,0,100);
    result.broodlingAttackUptimePercent=finite(result.broodlingAttackUptimePercent,100,`units.${i}.broodlingAttackUptimePercent`,0,100);
    result.locustAttackUptimePercent=finite(result.locustAttackUptimePercent,100,`units.${i}.locustAttackUptimePercent`,0,100);
    result.rangedTimePercent=finite(result.rangedTimePercent,100,`units.${i}.rangedTimePercent`,0,100);
    if (!object(result.secondarySplash)) {recover(`units.${i}.secondarySplash`,result.secondarySplash,'Invalid secondary area choices retained in recovery.');result.secondarySplash={};}
    result.secondarySplash=Object.fromEntries(Object.entries(result.secondarySplash).map(([spell,choice])=>{
      if(!object(choice)){recover(`units.${i}.secondarySplash.${spell}`,choice,'Invalid secondary area choice retained in recovery.');return [spell,{mode:'auto',targets:[]}];}
      const targets=Array.isArray(choice.targets) ? choice.targets.map((n,ring)=>finite(n,0,`units.${i}.secondarySplash.${spell}.targets.${ring}`,0,999)) : [];
      // SC2_FIXED_4096: manual hit counts are wide expected values, bounded by the modeled pulse count at evaluation.
      const primaryHits=choice.primaryHits===undefined ? {} : {primaryHits:finite(choice.primaryHits,0,`units.${i}.secondarySplash.${spell}.primaryHits`,0,secondarySplashModels.find(model=>model.id===spell)?.pulses??999)};
      const storm=spell==='zeus-bomber:TitanMechRepelKR' && typeof choice.storm==='boolean' ? {storm:choice.storm} : {};
      return [spell,{mode:choice.mode==='manual' ? 'manual' : 'auto',targets,...primaryHits,...storm}];
    }));
    if (!Array.isArray(result.splashTargets)) {
      recover(`units.${i}.splashTargets`,result.splashTargets,'Invalid area-target averages retained in recovery.');
      result.splashTargets=[];
    }
    result.splashMode=['auto','manual'].includes(unit.splashMode) ? unit.splashMode : unit.splashTargets?.length ? 'manual' : 'auto';
    result.splashTargets=result.splashTargets.map((n,ring)=>finite(n,0,`units.${i}.splashTargets.${ring}`,0,999));
    if (!config.RANK_OPTIONS.includes(result.rank)) notes.push(`${template.name}: saved rank needs reselection.`);
    result.rank = typeof result.rank === 'string' ? result.rank : 'B';
    result.jewel = typeof result.jewel === 'string' ? result.jewel : 'none';
    if (result.jewel !== 'none' && !state.jewels.some(j => j.entryId === result.jewel)) notes.push(`${template.name}: unresolved jewel (${result.jewel}); reassign it in Build Units.`);
    return [result];
  });
  const incomingRunes = list('runeLoadouts', defaults.runeLoadouts);
  state.runeLoadouts = defaults.runeLoadouts.map(base => {
    const incoming = incomingRunes.find(r => object(r) && r.slot === base.slot);
    const result = { ...base, ...incoming, slot: base.slot };
    if (!config.RUNE_TYPES.some(t => t.value === String(result.runeType).toLowerCase())) {
      recover(`runes.${base.slot}`, incoming, 'Unknown rune type retained in recovery.'); return base;
    }
    for (const [key, fallback] of Object.entries(base)) if (typeof fallback === 'string' && typeof result[key] !== 'string' && typeof result[key] !== 'number') result[key] = fallback;
    result.manualModifiers = merge({ attackDamage: 0, attackSpeed: 0, critDamage: 0, critChance: 0 }, incoming?.manualModifiers, 'rune.manualModifiers');
    result.runeLevel = String(finite(result.runeLevel, 0, 'rune.level', 0, 15, true));
    for (const key of Object.keys(base)) if (key.endsWith('Base') || key.endsWith('Bonus') || key.startsWith('enchant')) result[key] = String(finite(result[key], Number(base[key]), `rune.${key}`, key.endsWith('Bonus') ? -Number.MAX_SAFE_INTEGER : 0, key.startsWith('enchant') ? 9 : Number.MAX_SAFE_INTEGER));
    return result;
  });
  incomingRunes.forEach((r, i) => { if (!object(r) || !defaults.runeLoadouts.some(d => d.slot === r.slot) || incomingRunes.findIndex(other => other?.slot === r.slot) !== i) recover(`runeLoadouts.${i}`, r, 'Extra rune record retained in recovery.'); });
  const runeIds = new Set();
  state.runeLoadouts.forEach(r => { if (typeof r.id !== 'string' || !r.id || runeIds.has(r.id)) r.id = id(); runeIds.add(r.id); });
  if (!config.RUNE_SLOTS.some(s => s.value === settings.runeSlot)) settings.runeSlot = defaults.calculatorSettings.runeSlot;
  const investments = object(saved.spInvestments) ? saved.spInvestments : {};
  const bases = object(saved.baseInvestments) ? saved.baseInvestments : saved.baseInvestments === undefined ? investments : {};
  if (saved.spInvestments !== undefined && !object(saved.spInvestments)) recover('spInvestments', saved.spInvestments, 'Invalid investments retained in recovery.');
  if (saved.baseInvestments !== undefined && !object(saved.baseInvestments)) recover('baseInvestments', saved.baseInvestments, 'Invalid base investments retained in recovery.');
  if (saved.baseInvestments === undefined && saved.spInvestments !== undefined) notes.push('Existing upgrade levels were copied to mandatory base levels.');
  for (const group of config.UPGRADE_GROUPS) for (const upgrade of group.upgrades) {
    const value = investments[group.id]?.[upgrade.id];
    const baseValue = bases[group.id]?.[upgrade.id];
    const safe = finite(value, 0, `investments.${group.id}.${upgrade.id}`, 0, upgrade.maxInvestments, true);
    const safeBase = finite(baseValue, 0, `baseInvestments.${group.id}.${upgrade.id}`, 0, upgrade.maxInvestments, true);
    state.baseInvestments[group.id][upgrade.id] = sanitizeInvestmentValue(upgrade, safeBase);
    state.spInvestments[group.id][upgrade.id] = Math.max(state.baseInvestments[group.id][upgrade.id], sanitizeInvestmentValue(upgrade, safe));
    if (state.spInvestments[group.id][upgrade.id] > safe) notes.push(`Applied ${upgrade.name} level was raised to its mandatory base level.`);
  }
  for (const [groupId, values] of Object.entries(investments)) {
    const group = config.UPGRADE_GROUPS.find(g => g.id === groupId);
    if (!group || !object(values)) recover(`investments.${groupId}`, values, 'Unknown investment group retained in recovery.');
    else for (const [key, value] of Object.entries(values)) if (!group.upgrades.some(u => u.id === key)) recover(`investments.${groupId}.${key}`, value, 'Unknown upgrade retained in recovery.');
  }
  for (const [groupId, values] of Object.entries(bases)) {
    const group = config.UPGRADE_GROUPS.find(g => g.id === groupId);
    if (!group || !object(values)) recover(`baseInvestments.${groupId}`, values, 'Unknown base investment group retained in recovery.');
    else for (const [key, value] of Object.entries(values)) if (!group.upgrades.some(u => u.id === key)) recover(`baseInvestments.${groupId}.${key}`, value, 'Unknown base upgrade retained in recovery.');
  }
  for (const [key, allowed] of Object.entries({ activeTab: config.TAB_OPTIONS.map(t => t.id), selectedUnitId: config.unitLibrary.map(u => u.id), spActiveGroupId: config.UPGRADE_GROUPS.map(g => g.id) })) state[key] = allowed.includes(saved[key]) ? saved[key] : defaults[key];
  state.migrationNotes = [...new Set([...(Array.isArray(saved.migrationNotes) ? saved.migrationNotes.filter(n => typeof n === 'string') : []), ...notes])];
  return { state, notes: state.migrationNotes, blocked: false,
    needsRecovery: saved.schemaVersion !== SCHEMA_VERSION || saved.dataRevision !== config.DATA_REVISION || notes.length > 0 };
}

export function loadCalculatorState(storage, config) {
  let raw = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return { state: createDefaultCalculatorState(config), notes: [], blocked: false };
    const result = normalizeCalculatorState(JSON.parse(raw), config);
    let hash = 2166136261;
    for (let i = 0; i < raw.length; i++) hash = Math.imul(hash ^ raw.charCodeAt(i), 16777619);
    return { ...result, originalRaw: raw, recoveryKey: result.needsRecovery ? `${STORAGE_KEY}-recovery-${raw.length}-${hash >>> 0}` : null };
  } catch {
    return { state: createDefaultCalculatorState(config), notes: ['Saved data could not be loaded. Automatic saving is disabled to protect it.'], blocked: true, originalRaw: raw };
  }
}
export function saveCalculatorState(storage, state, loaded) {
  if (loaded.blocked) return;
  if (loaded.originalRaw && loaded.recoveryKey) {
    const existing = storage.getItem(loaded.recoveryKey);
    if (existing !== null && existing !== loaded.originalRaw) throw new Error('Recovery key collision; original retained.');
    if (existing === null) storage.setItem(loaded.recoveryKey, loaded.originalRaw);
  }
  storage.setItem(STORAGE_KEY, JSON.stringify({ ...state, schemaVersion: SCHEMA_VERSION, units: state.units.map(unitInputs) }));
}
export function updateRuneField(runes, slot, field, value) {
  return runes.map(r => r.slot !== slot ? r : { ...r, [field]: value,
    ...(field === 'runeAwakening' && ['A','B','C','D','E'].includes(value) ? { runeLevel: '15' } : {}) });
}

export function updateBuildUnit(units, entryId, field, value, jewels) {
  return units.map(unit => {
    if (unit.entryId !== entryId) return unit;
    if (field === 'autocastEfficiencyPercent') return {...unit,[field]:value==null || value==='' ? null : Number.isFinite(Number(value)) ? Math.max(0,Math.min(100,Number(value))) : null};
    if (field === 'splashTargets') return {...unit,splashMode:'manual',splashTargets:Array.isArray(value) ? value.map(n=>Math.max(0,Math.min(999,Number(n)||0))) : []};
    if (field === 'rangedTimePercent' || field === 'locustAttackUptimePercent' || field === 'broodlingAttackUptimePercent' || field === 'cannonAttackUptimePercent') return {...unit,[field]:Number.isFinite(Number(value)) ? Math.max(0,Math.min(100,Number(value))) : 100};
    if (field === 'servitorBasicRank' && value == null) return { ...unit, servitorBasicRank: null };
    if (field === 'promotionKills' && !supportsPromotion(unit.unitId)) return unit;
    if (field === 'jewel') {
      if (value !== 'none' && !canReceiveJewel(unit)) return unit;
      const equipped = {...unit,jewel:value};
      // A previously unused legacy value can become a stack count on equip.
      return usesWholeArmor(equipped,jewels)
        ? {...equipped,armor:Math.max(0,Math.min(1000,Math.floor(Number(unit.armor)||0)))} : equipped;
    }
    const max = { count: unit.unitId === 'artifact' ? 1 : 999, level: 11, lb: 6, armor: 1000, overmindStacks: 5, upgradeMasterStacks: 1000, promotionKills: Number.MAX_SAFE_INTEGER, servitorBasicRank: 4 }[field];
    const fractionalArmor = field === 'armor' && !usesWholeArmor(unit,jewels);
    const next = max === undefined ? value : Math.max(0, Math.min(max, fractionalArmor ? Number(value) || 0 : Math.floor(Number(value) || 0)));
    return { ...unit, [field]: next };
  });
}
export function appendBuildUnit(units, template) {
  if (template.id === 'artifact' && units.some(u => u.unitId === 'artifact')) return units;
  return [...units, unitInputs(createUnitEntry(template))];
}
