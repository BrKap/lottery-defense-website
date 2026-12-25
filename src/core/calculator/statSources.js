import { behavior, percentModifier, resolveStatApplications, catalogFixed } from './statStacking';
import { FIXED_SCALE, fixedMultiply, toNumber } from './fixedPoint';

// SC2_FIXED_4096: preserve each behavior identity, integer stack count and cap.
// Unmigrated inputs stay explicit compatibility modifiers, rather than being
// mistaken for verified catalog behaviors. Critical/MT/race expectations remain
// in their existing analytical paths and are not converted to damage behaviors.
const engineStats = new Set(['attackDamage', 'attackSpeed', 'skillDamage', 'finalDamage', 'acceleration', 'cooldown']);
const spRules = {
  'rookie/atk-dmg-i': ['DamageDouble22224', 'DamageDouble222246', 5],
  'rookie/atk-spd-i': ['DamageDouble2222422', 'DamageDouble22224224', 5],
  'rookie/skl-dmg': ['DamageDouble222242', 'DamageDouble2222425', 5],
  'amateur/atk-dmg-ii': ['DamageDouble222245', 'DamageDouble2222452', 15],
  'amateur/atk-spd-ii': ['DamageDouble22224223', 'DamageDouble222242232', 15],
  'amateur/skl-dmg-ii': ['DamageDouble2222424', 'DamageDouble22224242', 15],
  'professional/atk-dmg-iii': ['DamageDouble222244', 'DamageDouble2222442', 10, 'blocks'],
  'professional/atk-spd-iii': ['DamageDouble22224222', 'DamageDouble222242222', 10, 'blocks'],
  'professional/skl-dmg-iii': ['DamageDouble2222423', 'DamageDouble22224232', 10, 'blocks'],
  'the-one/atk-dmg-iv': ['DamageDouble2222444', 'DamageDouble22224422', 10, 'blocks'],
  'the-one/atk-spd-iv': ['DamageDouble222242223', 'DamageDouble2222422222', 10, 'blocks'],
  'the-one/final-dmg': ['UnknownBehavior16222222223', 'UnknownBehavior162222222232', 10, 'blocks'],
  'the-one/accel': ['UnknownBehavior18', 'UnknownBehavior182', 20, 'blocks'],
  'infinite/atk-dmg-inf-': ['DamageDouble22224442', 'DamageDouble222244222', 10, 'blocks'],
  'infinite/atk-spd-inf-': ['DamageDouble2222422232', 'DamageDouble22224222222', 10, 'blocks'],
  'infinite/accel-inf-': ['UnknownBehavior162222222233', 'UnknownBehavior1622222222323', 20, 'blocks'],
  'ep/atk-dmg-e-': ['DamageDouble2222462'],
  'ep/atk-spd-e-': ['DamageDouble222242224'],
  'divine/team-atk-dmg': ['DamageDouble2222443'],
  'divine/team-atk-spd': ['DamageDouble22224432'],
  'master/cooldown': ['UnknownBehavior11'],
};
const runeBase = { attackDamage: 'DamageDouble242', attackSpeed: 'DamageDouble2423', skillDamage: 'DamageDouble2422', acceleration: 'UnknownBehavior162222222232322', finalDamage: 'UnknownBehavior162222222232423' };
const runeEnchant = { attackDamage: 'DamageDouble2425', acceleration: 'UnknownBehavior16222222223232', finalDamage: 'UnknownBehavior16222222223242' };
const additional = { skillDamage: 'DamageDouble24223', attackDamage: 'DamageDouble2427', attackSpeed: 'DamageDouble24233', acceleration: 'UnknownBehavior162222222232323', finalDamage: 'UnknownBehavior1622222222324222' };

export function buildProfileStatApplications(sources, { flower = false, flowerPower = flower, flowerWind = flower, upgradeGroupMap = {} } = {}) {
  const applications = [];
  const add = (id, count, source) => applications.push(behavior(id, count, source));
  const rookieFull = ['atk-dmg-i', 'atk-spd-i', 'skl-dmg'].every(id => sources.spUpgrades.breakdown.some(row => row.groupId === 'rookie' && row.entryId === id && row.investedCount >= 5));
  const extraActive = (sources.additionalRune?.finalStats.attackDamage ?? 0) >= 1;
  for (const [source, result] of Object.entries(sources)) {
    if (source === 'additionalRune' && result.alternatives) {
      // SC2_FIXED_4096: each possible rune resolves integer behavior stacks first.
      // Expected independent source factors retain fractions until their fixed
      // modifier conversion; this is average stats, not a per-slot DPS mixture.
      const alternatives = result.alternatives.map(stats => resolveStatApplications(Object.entries(additional).map(([key,id]) => behavior(id, stats.attackDamage >= 1 ? stats[key] ?? 0 : 0, 'Additional Rune outcome'))));
      const average = fn => alternatives.reduce((sum,row) => sum + fn(row),0)/alternatives.length;
      applications.push({ source:'Additional Rune average', count:1, fields:{
        'DamageDealtFraction/Ranged': String(average(row=>row.damage.Ranged.additive)-1),
        'DamageDealtFraction/Melee': String(average(row=>row.damage.Melee.additive)-1),
        'DamageDealtFraction/Splash': String(average(row=>row.damage.Splash.additive)-1),
        'DamageDealtFraction/Spell': String(average(row=>row.damage.Spell.additive)-1),
        AdditiveAttackSpeedFactor: String(average(row=>row.attackSpeedFactor)-1),
        TimeScale: String(average(row=>row.timeScale)),
        'DamageTotalMultiplier/Ranged': String(average(row=>row.damage.Ranged.total)-1),
        'DamageTotalMultiplier/Melee': String(average(row=>row.damage.Melee.total)-1),
        'DamageTotalMultiplier/Splash': String(average(row=>row.damage.Splash.total)-1),
        'DamageTotalMultiplier/Spell': String(average(row=>row.damage.Spell.total)-1),
      } });
    }
    for (const row of result.breakdown ?? []) {
      if (source === 'additionalRune' && result.alternatives && engineStats.has(row.statKey)) continue;
      const key = row.statKey, value = Number(row.appliedValue);
      if (!engineStats.has(key)) continue;
      if (!Number.isFinite(value)) continue;
      const label = `${source}: ${row.entryName ?? key}`;
      if (source === 'progression' || (source === 'buffs' && ['Bless providers','Bless low-title bonus'].includes(row.entryName))) {
        add(row.rawValue.behaviorId,row.rawValue.count,label);
        continue;
      }
      if (source === 'buffs') {
        if (row.entryName === 'Starter Gem') {
          if (key === 'attackDamage') add('DamageDouble223',value/5,label);
          continue;
        }
        if (row.entryName === 'Power Banker' && key === 'attackDamage') { add('UnknownBehavior15',value,label); continue; }
        if (row.entryName === 'Arti-Force Gem' && key === 'attackDamage') { add('UnknownBehavior152',value/5,label); continue; }
        if (row.entryName === 'Full Team Buff' && ['attackDamage', 'attackSpeed'].includes(key)) {
          add(key === 'attackDamage' ? 'DamageDouble2222443' : 'DamageDouble22224432', Math.max(0, Math.floor(value)), label);
          continue;
        }
        if (row.rawValue?.mergeBehaviorId) {
          add(row.rawValue.mergeBehaviorId,1,label);
          continue;
        }
      }
      if (source === 'spUpgrades') {
        const rule = spRules[`${row.groupId}/${row.entryId}`];
        if (rule) {
          const max = upgradeGroupMap[row.groupId]?.upgrades.find(upgrade => upgrade.id === row.entryId)?.maxInvestments ?? Number.MAX_SAFE_INTEGER;
          const count = Math.max(0, Math.min(max, Math.floor(row.investedCount)));
          const [single, block, size, mode] = rule;
          if (!block) add(single, count, label);
          else if (mode === 'blocks') { add(single, count % size, label); add(block, Math.floor(count / size), label); }
          else if (count >= size && (row.groupId !== 'rookie' || rookieFull)) add(block, 1, label);
          else add(single, count, label);
          continue;
        }
      }
      if (source === 'runes' && Number.isInteger(value) && !row.entryName.includes('Manual')) {
        const id = row.entryName.endsWith('enchant') ? runeEnchant[key]
          : row.rawValue === '15% Accel' ? 'UnknownBehavior103'
          : row.rawValue === '15 AD on equip' ? 'DamageDouble222225'
          : ((row.rawValue && typeof row.rawValue === 'object' && 'base' in row.rawValue) || row.entryName.includes('awakening')) ? runeBase[key] : null;
        if (id) { add(id, ['UnknownBehavior103', 'DamageDouble222225'].includes(id) ? 1 : Math.max(0, value), label); continue; }
      }
      // The unique acceleration coefficient was formerly fitted as 14.99.
      if (source === 'runes' && row.rawValue === '15% Accel') { add('UnknownBehavior103', 1, label); continue; }
      if (source === 'additionalRune' && additional[key]) {
        if (extraActive && Number.isInteger(value)) add(additional[key], Math.max(0, value), label);
        continue;
      }
      // SP's legacy acceleration row stores its cumulative factor, not percent.
      const percent = key === 'acceleration' && source === 'spUpgrades' ? (value - 1) * 100 : value;
      applications.push(percentModifier(key, percent, label));
    }
  }
  if (flowerPower) add('OracleRevelation', 1, 'Flower Pollen of Power');
  if (flowerWind) add('OracleRevelation2', 1, 'Flower Pollen of Wind');
  return applications;
}

export function calculateStatusEverySpeed(sources) {
  // SC2_FIXED_4096: the Status script multiplies once per point in this exact
  // sequence; it does not use the behavior power or include base rune/difficulty.
  let value = FIXED_SCALE;
  const repeat = (literal, count) => {
    for (let i = 0; i < Math.max(0, Math.floor(count)); i++) value = fixedMultiply(value, catalogFixed(literal));
  };
  const sp = sources.spUpgrades.breakdown;
  repeat('1.0024', Math.min(150, sp.find(row => row.groupId === 'the-one' && row.statKey === 'acceleration')?.investedCount ?? 0));
  repeat('1.0008', Math.min(1000, sp.find(row => row.groupId === 'infinite' && row.statKey === 'acceleration')?.investedCount ?? 0));
  repeat('1.01', sources.runes.breakdown.filter(row => row.statKey === 'acceleration' && row.entryName.endsWith('enchant')).reduce((sum, row) => sum + Number(row.appliedValue), 0));
  repeat('1.01', sources.additionalRune.finalStats.acceleration > 0 ? Math.round((sources.additionalRune.finalStats.acceleration - 1) * 100) : 0);
  if (sources.runes.breakdown.some(row => row.rawValue === '15% Accel')) repeat('1.15', 1);
  return toNumber(value);
}
