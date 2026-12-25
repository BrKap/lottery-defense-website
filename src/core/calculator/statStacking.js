import {trialCache} from './optimizerCombatCache.js';
import catalog from '../../data/euna/calculator/statBehaviors.json';
import catalog235 from '../../data/euna/calculator/statBehaviors235.json';
import {ENEMY_WAVES,TORMENT_DATA} from '../../data/euna/calculator/enemyConstants';
import { FIXED_SCALE as Q, fromDecimal, toNumber, fixedMultiply as mul, fixedDivide as div } from './fixedPoint';

// SC2_FIXED_4096: catalog literals round nearest, ties away from zero; fixed
// arithmetic truncates. These boundaries were checked against native SC2
// 5.0.17.98310 getters and damage, unlike the older empirical DPS coefficients.
export const catalogFixed = value => fromDecimal(value, 'nearest-half-away');
export function fixedPower(value, count) {
  let result = Q;
  while (count > 0) {
    if (count % 2) result = mul(result, value);
    count = Math.floor(count / 2);
    if (count) value = mul(value, value);
  }
  return result;
}
export const behavior = (behaviorId, count, source) => ({
  behaviorId, count, source, evidence: Object.hasOwn(catalog235.behaviors, behaviorId) ? 'catalog-23.5' : 'catalog-23.4',
});
export function percentModifier(stat, value, source) {
  const fraction = Number(value) / 100;
  const fields = stat === 'acceleration' ? { TimeScale: 1 + fraction }
    : stat === 'attackSpeed' ? { AdditiveAttackSpeedFactor: fraction }
    : stat === 'cooldown' ? { 'VitalRegenArray/Energy': Number(value) * 0.05 }
    : Object.fromEntries((stat === 'skillDamage' ? ['Spell'] : ['Melee', 'Ranged', 'Splash'])
      .map(kind => [`${stat === 'finalDamage' ? 'DamageTotalMultiplier' : 'DamageDealtFraction'}/${kind}`, fraction]));
  return { fields, count: 1, source, evidence: 'compatibility-input' };
}

// SC2_FIXED_4096: compile immutable catalog operands once. Virtual
// applications are player inputs and must be converted on each call.
const compiledFields=new WeakMap();
function statFields(entry) {
  const fields=entry.fields;
  if (compiledFields.has(fields)) return compiledFields.get(fields);
  const values=Object.entries(fields)
    .filter(([field])=>/^(TimeScale|AttackSpeedMultiplier|AdditiveAttackSpeedFactor|MoveSpeedMultiplier|AdditiveMoveSpeedFactor|WeaponRange|VitalRegenArray\/Energy|DamageDealtFraction\/|DamageTotalMultiplier\/)/.test(field))
    .map(([field,literal])=>[field,catalogFixed(literal),field.split('/')[1]]);
  if (entry.behaviorId) compiledFields.set(fields,values);
  return values;
}

// SC2_FIXED_4096: catalog order remains the fallback for persistent sources.
// NA 23.5 Artifact cooldown measurements distinguish a late God of Time cast
// from one present before the build. Double the already truncated unit clock.
export function resolveStatApplications(applications = []) {
  const grouped = new Map(), virtual = [];
  for (const app of applications) {
    if (!Number.isSafeInteger(app.count) || app.count < 0) throw new RangeError('Behavior counts must be nonnegative integers.');
    if (!app.count) continue;
    if (!app.behaviorId) { virtual.push(app); continue; }
    const record = catalog235.behaviors[app.behaviorId] ?? catalog.behaviors[app.behaviorId];
    if (!record) throw new RangeError(`Unknown behavior: ${app.behaviorId}`);
    const entry = grouped.get(app.behaviorId) ?? { ...record, behaviorId: app.behaviorId, requestedCount: 0, sources: [], evidence: app.evidence };
    if (app.lateClock && !entry.requestedCount) entry.lateClock=true;
    entry.requestedCount += app.count;
    entry.sources.push({ source: app.source, count: app.count });
    grouped.set(app.behaviorId, entry);
  }
  const entries = [...grouped.values()].sort((a, b) => a.order - b.order)
    .map(entry => ({ ...entry, count: Math.min(entry.requestedCount, entry.maxStacks) }));
  entries.push(...virtual.map(entry => ({ ...entry, requestedCount: entry.count })));
  let lateClock = Q;
  let time = Q, attackMultiplier = Q, attackAdd = 0n, energy = 0n, movementMultiplier = Q, movementAdd = 0n, range = 0n;
  const fractions = {}, totals = {};
  for (const kind of ['Melee', 'Ranged', 'Splash', 'Spell', 'NoProc']) { fractions[kind] = Q; totals[kind] = Q; }
  for (const entry of entries) {
    const n = BigInt(entry.count);
    for (const [field,value,kind] of statFields(entry)) {
      if (field === 'TimeScale') {
        const scale=fixedPower(value,entry.count);
        if (entry.lateClock) lateClock=mul(lateClock,scale);
        else time=mul(time,scale);
      }
      if (field === 'AttackSpeedMultiplier') attackMultiplier = mul(attackMultiplier, fixedPower(value, entry.count));
      if (field === 'AdditiveAttackSpeedFactor') attackAdd += n * value;
      if (field === 'VitalRegenArray/Energy') energy += n * value;
      if (field === 'MoveSpeedMultiplier') movementMultiplier = mul(movementMultiplier, fixedPower(value, entry.count));
      if (field === 'AdditiveMoveSpeedFactor') movementAdd += n * value;
      if (field === 'WeaponRange') range += n * value;
      if (Object.hasOwn(fractions,kind)) {
        if (field === `DamageDealtFraction/${kind}`) fractions[kind] += n * value;
        if (field === `DamageTotalMultiplier/${kind}`) totals[kind] += n * value;
      }
    }
  }
  if (lateClock !== Q) time=mul(time,lateClock);
  const attackRate = mul(mul(Q + attackAdd, attackMultiplier), time);
  return { timeScale: toNumber(time), attackSpeedFactor: toNumber(Q + attackAdd), attackMultiplier: toNumber(attackMultiplier),
    attackRate: toNumber(attackRate), periodFactor: attackRate > 0n ? toNumber(div(Q, attackRate)) : null,
    energyRegenBonus: toNumber(energy),
    movementAdditiveFactor: toNumber(Q + movementAdd), movementMultiplier: toNumber(movementMultiplier), rangeBonus: toNumber(range),
    damage: Object.fromEntries(Object.keys(fractions).map(kind => [kind, { additive: toNumber(fractions[kind]), total: toNumber(totals[kind]) }])),
    applications: entries, assumptions: entries.filter(entry => entry.evidence === 'compatibility-input').map(entry => entry.source) };
}

export function fixedHitDamage(base, factors) {
  const hit = toNumber(mul(mul(catalogFixed(base), catalogFixed(factors.additive)), catalogFixed(factors.total)));
  // SC2_FIXED_4096: real damage effects retain the native half-point floor.
  return base > 0 ? Math.max(0.5, hit) : hit;
}

// MapScript applies the difficulty fraction before the Torment total-damage stage.
const difficultyDamage = {
  5: 'DamageDouble222222', 10: 'DamageDouble2222223', 15: 'DamageDouble22222232',
  20: 'DamageDouble222222322', 30: 'DamageDouble2222223222',
  50: 'DamageDouble22222232222', 100: 'DamageDouble222222322222',
};
const tormentDamage = {
  10: 'UnknownBehavior16', 20: 'UnknownBehavior162', 30: 'UnknownBehavior1622',
  40: 'UnknownBehavior16222', 50: 'UnknownBehavior162222', 60: 'UnknownBehavior1622222',
  70: 'UnknownBehavior16222222', 80: 'UnknownBehavior162222222', 90: 'UnknownBehavior1622222222',
  92: 'UnknownBehavior16222222224', 94: 'UnknownBehavior162222222242',
  96: 'UnknownBehavior1622222222422', 97: 'UnknownBehavior16222222224222',
};

// SC2_FIXED_4096: the native 18.4 timer dispatches every 295 game ticks.
// Both the measured period and its mean residual are exact on the grid.
const outgoingBehaviorPeriod=295/16;
const meanOutgoingBehaviorDelay=outgoingBehaviorPeriod/2;
const criticalScalarPeriod=toNumber(catalogFixed('5'));
const floorTorment=round=>TORMENT_DATA[ENEMY_WAVES.ToC[round]?.toc_torment_after_round_start_update ?? 0];
const changesOutgoingBehavior=(previous,current)=>previous.finalDamageSubtraction!==current.finalDamageSubtraction ||
  previous.attackSpeedReduction!==current.attackSpeedReduction;
export function hasOutgoingTormentTransition(mode,round) {
  if (mode!=='ToC') return false;
  const previous=floorTorment(round-1), current=floorTorment(round);
  return changesOutgoingBehavior(previous,current) || previous.critDamageReduction!==current.critDamageReduction;
}
export const withOutgoingTorment=(scenario,torment)=>torment===null ? scenario
  : {...scenario,outgoingTorment:torment,
    torment:{...scenario.torment,critDamageReduction:torment.critDamageReduction}};

export function outgoingTormentPhases(scenario) {
  if (!hasOutgoingTormentTransition(scenario.mode,scenario.enemy?.round))
    return [{weight:1,torment:null,maginotScale:1}];
  const {round,seconds}=scenario.enemy;
  const previous=floorTorment(round-1),current=floorTorment(round);
  const behaviorDelay=changesOutgoingBehavior(previous,current) ? meanOutgoingBehaviorDelay : 0;
  const criticalDelay=previous.critDamageReduction!==current.critDamageReduction ? criticalScalarPeriod/2 : 0;
  // Independent unknown initial offsets, with both effects measured at
  // the same elapsed time. Integrate both remaining-active probabilities
  // from zero to the shorter period instead of multiplying wave averages.
  const overlap=behaviorDelay && criticalDelay
    ? criticalDelay-criticalScalarPeriod**2/(6*outgoingBehaviorPeriod) : 0;
  const settledWeight=1-(behaviorDelay+criticalDelay-overlap)/seconds;
  return [
    {weight:overlap/seconds,torment:previous,maginotScale:0},
    {weight:(behaviorDelay-overlap)/seconds,torment:{...previous,critDamageReduction:current.critDamageReduction},maginotScale:0},
    {weight:(criticalDelay-overlap)/seconds,torment:{...current,critDamageReduction:previous.critDamageReduction},maginotScale:0},
    {weight:settledWeight,torment:null,maginotScale:1/settledWeight},
  ].filter(phase=>phase.weight>0);
}

export function scenarioApplications(scenario) {
  const applications = [];
  const diffTime = { 5: 'UnknownBehavior102', 10: 'UnknownBehavior1022', 20: 'UnknownBehavior10222', 30: 'UnknownBehavior102222', 50: 'UnknownBehavior1022223' };
  const reduction = Number(scenario.difficulty.accelerationReduction);
  if (diffTime[reduction]) applications.push(behavior(diffTime[reduction], 1, 'difficulty'));
  else if (reduction) applications.push(percentModifier('acceleration', -reduction, 'difficulty'));
  const outgoingTorment=scenario.outgoingTorment ?? scenario.torment;
  const torment=Number(outgoingTorment.attackSpeedReduction);
  if (torment === 33 || torment === 34) applications.push(behavior('UnknownBehavior1822', 1, 'torment'));
  else if (torment === 66 || torment === 67) applications.push(behavior('UnknownBehavior18222', 1, 'torment'));
  else if (torment) applications.push(percentModifier('acceleration', -torment, 'torment'));
  const difficultyLoss = scenario.difficulty.attackDamageSubtraction;
  const tormentLoss = outgoingTorment.finalDamageSubtraction;
  if (difficultyDamage[difficultyLoss]) applications.push(behavior(difficultyDamage[difficultyLoss], 1, 'difficulty damage'));
  else if (difficultyLoss) applications.push(percentModifier('attackDamage', -difficultyLoss, 'difficulty damage'));
  if (tormentDamage[tormentLoss]) applications.push(behavior(tormentDamage[tormentLoss], 1, 'torment damage'));
  else if (tormentLoss) applications.push(percentModifier('finalDamage', -tormentLoss, 'torment damage'));
  return applications;
}

export function resolveUnitModifiers(profile, scenario, unitApplications = []) {
  const applications=[...(profile.combatStats.statApplications ?? legacyProfileApplications(profile.combatStats.stats)), ...scenarioApplications(scenario), ...(profile.combatStats.shrineApplications ?? []), ...unitApplications];
  if (!trialCache) return resolveStatApplications(applications);
  // SC2_FIXED_4096: include ordered sources, counts and virtual fields.
  // The caller attaches per-unit energy refill to the top-level object.
  const cache=trialCache.modifiers;
  const key=JSON.stringify(applications);
  let result=cache.get(key);
  if (!result) {
    result=resolveStatApplications(applications);
    if (cache.size>=256) cache.clear();
    cache.set(key,result);
  }
  return {...result};
}
function legacyProfileApplications(stats) {
  return ['attackDamage', 'attackSpeed', 'finalDamage', 'skillDamage', 'cooldown'].map(key => percentModifier(key, stats[key] ?? 0, `legacy profile ${key}`))
    .concat(percentModifier('acceleration', ((stats.acceleration ?? 1) - 1) * 100, 'legacy profile acceleration'));
}
