import {scheduledWaveTiming,hyperFinalWaveTiming,resolveWaveSpeed,ROLLING_REST_SECONDS} from './waveTiming.js';
import creepBodies from './creepBodyModels.js';
import waveData from './enemyWaves.js';
// SC2_FIXED_4096: fail closed if generated precision provenance is replaced.
if (waveData.metadata.numericPolicy.model !== 'fixed_4096'
    || waveData.metadata.numericPolicy.rounding !== 'truncate-toward-zero')
  throw new Error('Enemy waves must come from the 1/4096 fixed-point extraction.');
const difficultyNames = ['Practice','Very Easy','Easy','Normal','Hard','Very Hard','Hell','Inferno','Lunatic','Holic','Epic','Ultimate','Impossible','The Final','Hall of Fame'];
// Nominal incoming-damage percentages from the 23.4 lane-spawn catalog.
// The combat response resolver applies the measured SC2_FIXED_4096 conversion.
const inflicted = [190,150,120,100,85,70,60,50,40,35,30,25,20,15,10];
const ad = [0,0,0,0,0,0,0,0,5,10,15,20,30,50,100];
const acceleration = [0,0,0,0,0,0,0,0,0,0,5,10,20,30,50];
export const DIFFICULTY_DATA = Object.fromEntries(difficultyNames.map((name,i) => [name,{ damageInflicted: inflicted[i], attackDamageSubtraction: ad[i], accelerationReduction: acceleration[i] }]));
const fd = [0,10,20,30,40,50,60,70,80,90,92,94,96,97,97,97,97,97,97,97,97];
const cd = [0,10,20,30,40,50,60,65,70,75,80,83,86,89,92,95,98,99,99,99,99];
export const TORMENT_DATA = Object.fromEntries(fd.map((value,i) => [i,{ key:i, label:i < 17 ? String(i) : ['M','LeS','LeSS','LeSSS'][i-17], finalDamageSubtraction:value, critDamageReduction:cd[i], damageTakenReduction:i === 18 ? 50 : i === 19 ? 75 : i === 20 ? 90 : 0, attackSpeedReduction:i === 19 ? 33 : i === 20 ? 66 : 0 }]));
// SC2_FIXED_4096: imported grid values; no interpolation or display rounding.
export const ENEMY_WAVE_METADATA = waveData.metadata;
export const ENEMY_WAVES = Object.fromEntries(Object.entries(waveData.tables).map(([mode, rows]) => [mode,
  Object.fromEntries(rows.map(values => {
    const row = Object.fromEntries(waveData.fields.map((field, i) => [field, values[i]]));
    if (values.some(value => typeof value === 'number' && (!Number.isFinite(value) || !Number.isInteger(value * 4096))))
      throw new Error(`Enemy wave ${mode}/${row.wave} contains a value outside the 1/4096 grid.`);
    return [row.wave, Object.freeze(row)];
  }))]));
export function getEnemyStats(mode, round, speedOptions) {
  const row = Number.isInteger(round) && Object.hasOwn(ENEMY_WAVES, mode)
    && Object.hasOwn(ENEMY_WAVES[mode], round) ? ENEMY_WAVES[mode][round] : null;
  if (!row || mode === 'Hyper' && round > 115) return null;
  const {doubleTime,fasterMode}=resolveWaveSpeed(mode,speedOptions);
  const rolling = mode === 'Eternal' || mode === 'Hyper';
  // SC2_FIXED_4096: source-backed identity selection and native grid radii;
  // no interpolation between waves or body sizes.
  const catalogId=mode==='ToC'||round>40 ? creepBodies.lateCycle[(round-1)%5] : creepBodies.earlyWaves[round-1];
  const bodyRadius=creepBodies.radii[catalogId];
  const timingFor=wave=>scheduledWaveTiming(ENEMY_WAVES[mode][wave],doubleTime,rolling,{
    fasterMode:wave>1&&fasterMode,
  });
  const ordinaryTiming=timingFor(round);
  const finalHyper=mode==='Hyper'&&round===115;
  const timing=finalHyper ? hyperFinalWaveTiming(ordinaryTiming,row.spawn_batches) : ordinaryTiming;
  // SC2_FIXED_4096: the measured rolling rest separates the prior timer
  // expiry from this wave's first spawn. Preserve the prior tail's own
  // scheduled and nominal operands for buffs that survive the handoff.
  const priorEndingTimer=rolling && round>1 ? {
    ...timingFor(round-1),
    expiry:-ROLLING_REST_SECONDS,
  } : null;
  const spawnedCount=finalHyper ? timing.batches*row.base_creeps_per_batch : row.spawned_creeps_per_lane;
  return { ...row, round, catalogId, bodyRadius, hp: row.hp, shield: row.shield, armor: row.armor,
    shieldArmor: row.shield_armor, lifeArmorFormula:row.armor_formula, shieldArmorFormula:row.shield_armor_formula, count: finalHyper ? spawnedCount*row.revival_multiplier : row.full_clear_kills_per_lane,
    spawnedCount, batches: row.spawn_batches,
    creepsPerBatch: row.base_creeps_per_batch, revivalMultiplier: row.revival_multiplier,
    ...timing,priorEndingTimer,
    torment: row.toc_torment_after_round_start_update ?? 0,
    firstBatchTorment: mode === 'ToC' ? ENEMY_WAVES.ToC[round-1]?.toc_torment_after_round_start_update ?? 0 : null,
    doubleTime,fasterMode,
    creepCap: row.creep_penalty_threshold_per_lane, capCheckSeconds: row.creep_penalty_check_interval_game_seconds,
    lossRule: rolling ? 'periodic-creep-cap' : 'deadline-cleanup',
    dataConfidence: finalHyper ? 'isolated-ending-control' : 'source-model',
  };
}
const tableFor = mode => Object.fromEntries(Object.keys(ENEMY_WAVES[mode])
  .filter(round => mode !== 'Hyper' || Number(round) <= 115).map(round => [round, getEnemyStats(mode, Number(round))]));
export const CLASSIC_ENEMIES = tableFor('Classic');
export const ETERNAL_ENEMIES = tableFor('Eternal');
export const HYPER_ENEMIES = tableFor('Hyper');
export const TOC_ENEMIES = tableFor('ToC');
