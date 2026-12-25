import {fromDecimal,mul,toNumber} from '../../../core/calculator/fixedPoint.js';

export function resolveWaveSpeed(mode,{doubleTime=true,fasterMode=false}={}) {
 const faster=mode!=='ToC'&&fasterMode===true;
 return {doubleTime:mode==='ToC'||faster||doubleTime!==false,fasterMode:faster};
}

// SC2_FIXED_4096: Galaxy rounds the .769 literal to the nearest grid value.
export const FASTER_MODE_FACTOR=toNumber(fromDecimal('0.769','nearest-half-away'));
// SC2_FIXED_4096: input operands are already native fixed-grid exports.
// Scheduler ticks are a separate 1/16-second boundary: ceil each Wait before
// multiplying by integer counts, then ceil the tail and add one delivery tick.
export function ordinaryWaveTiming(interval,tail,batches,waitsPerBatch) {
 const batchIntervalSeconds=Math.ceil(interval*16)/16*waitsPerBatch;
 const spawnSeconds=batchIntervalSeconds*batches;
 const postSpawnSeconds=(Math.ceil(tail*16)+1)/16;
 return {batchIntervalSeconds,spawnSeconds,postSpawnSeconds,seconds:spawnSeconds+postSpawnSeconds};
}
export function scheduledWaveTiming(row,doubleTime,rolling,{fasterMode=false}={}) {
 const prefix=doubleTime ? 'dt' : 'base';
 // SC2_FIXED_4096: each imported operand already includes the native DT and
 // Hyper modifiers.
 const baseInterval=row[`${prefix}_interval_game_seconds`];
 const baseTail=row[`${prefix}_post_spawn_game_seconds`];
 const interval=fasterMode ? mul(baseInterval,FASTER_MODE_FACTOR) : baseInterval;
 const nominalPostSpawnSeconds=fasterMode ? mul(baseTail,FASTER_MODE_FACTOR) : baseTail;
 const nominalSpawnSeconds=interval*row.spawn_batches*row.waits_per_batch;
 const nominalSeconds=nominalSpawnSeconds+nominalPostSpawnSeconds;
 const nominal={interval,nominalSpawnSeconds,nominalPostSpawnSeconds,nominalSeconds};
 if(row.wave===1)return {...nominal,...openingWaveTiming(row.spawn_batches,rolling)};
 return {...nominal,...ordinaryWaveTiming(interval,nominalPostSpawnSeconds,row.spawn_batches,row.waits_per_batch),
  timingModel:'native-spawn-loop-ticks',
  timingAssumption:'Ordinary spawn-loop waits round upward to game-loop ticks; tail delivery adds one tick. Full match event ordering remains approximate.'};
}

// SC2_FIXED_4096: opening values come from native callback timestamps.
// The first gap is one tick shorter. The normal interval follows after it.
function openingWaveTiming(batches,rolling) {
 const batchIntervalSeconds=rolling ? 1 : 5;
 const seconds=rolling ? 45 : 100;
 const spawnSeconds=29.9375;
 const batchArrivalSeconds=Object.freeze(Array.from({length:batches},(_,index)=>
  index===0 ? 0 : index*batchIntervalSeconds-0.0625));
 return {seconds,batchIntervalSeconds,batchArrivalSeconds,spawnSeconds,postSpawnSeconds:seconds-spawnSeconds,
  timingModel:'native-opening-wave',
  timingAssumption:'Measured opening trigger arrivals and timer. Double Time and Faster Mode leave this sequence unchanged.'};
}

export function waveBatchArrival(enemy,batch) {
 return enemy.batchArrivalSeconds?.[batch] ?? enemy.batchIntervalSeconds*batch;
}


export const ETERNAL_SHARED_BATCH_START = 251;

// SC2_FIXED_4096: both timestamps are native fixed-grid observations from
// the same timer expiry. The one-lane probe records spawns only before defeat.
// SC2_FIXED_4096: the ordinary rollover probe also measures 15 ticks
// from timer expiry to the next spawn in both rolling modes.
export const ROLLING_REST_SECONDS = 0.9375;
export const HYPER_END_DELAY_SECONDS = 29.9375;
// SC2_FIXED_4096: the native result accepted a final poll one tick after
// the GameOver call. The average damage-service model keeps that earlier cutoff.
const HYPER_TERMINAL_CAP_GRACE_SECONDS = 0.0625;

export function hyperFinalWaveTiming(ordinaryTiming, batches) {
 const seconds=HYPER_END_DELAY_SECONDS-ROLLING_REST_SECONDS;
 const playableBatches=Math.min(batches,Math.ceil(seconds/ordinaryTiming.batchIntervalSeconds));
 return {...ordinaryTiming,seconds,spawnSeconds:seconds,postSpawnSeconds:0,
  batches:playableBatches,capPollGraceSeconds:HYPER_TERMINAL_CAP_GRACE_SECONDS,timingModel:'hyper-final-cutoff',
  timingAssumption:'The final spawn reference ends at the defeat call. The cap estimate can count a poll one tick later.'};
}
