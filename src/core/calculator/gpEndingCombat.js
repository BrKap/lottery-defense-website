import timing from '../../data/euna/calculator/maginotTiming.json';
import {fixedMultiply,fromDecimal} from './fixedPoint';
import {behavior,catalogFixed,resolveStatApplications} from './statStacking';

const rewards = [
  {id:'gp11a',name:'[R]11A',behaviorId:'UnknownBehavior104',threshold:11,upgradedThreshold:59,effect:'Physical attack damage +111%'},
  {id:'gp11b',name:'[R]11B',behaviorId:'UnknownBehavior1042',threshold:23,upgradedThreshold:71,effect:'Attack speed +50%'},
  {id:'gp11c',name:'[R]11C',behaviorId:'UnknownBehavior10422',threshold:35,upgradedThreshold:83,effect:'Every Speed +15%'},
  {id:'gp11d',name:'[R]11D',behaviorId:'UnknownBehavior104222',threshold:47,upgradedThreshold:95,effect:'Every Speed +15%'},
];

// SC2_FIXED_4096: GP and reward thresholds are integer operands in the
// profile initializer. Durations and activation guards are exact literals.
export function gpEndingRows(gp) {
  const points=Math.floor(Number(gp));
  return rewards.filter(row=>points>=row.threshold).map(row=>{
    const upgraded=points>=row.upgradedThreshold;
    return {...row,rank:upgraded ? 2 : 1,windowSeconds:upgraded ? 8 : 6,duration:3};
  });
}

const {ticksPerSecond,periodTicks,lastRemainingSeconds}=timing;
const inactive=Object.freeze([Object.freeze({weight:1,active:Object.freeze([])})]);
const phaseCache=new Map();
const maxCachedWindows=256;

// SC2_FIXED_4096: the nominal fixed timer value determines which game
// ticks can apply effects. Aging continues after the observed timer expiry.
function timerBounds(timing,expiry) {
  const start=expiry-timing.seconds;
  const tailOnly=timing.timingModel==='native-spawn-loop-ticks';
  const timerStart=tailOnly ? start+timing.spawnSeconds : start;
  const timerZero=tailOnly ? timerStart+(timing.nominalPostSpawnSeconds ?? timing.postSpawnSeconds) : expiry;
  return {timerStart,timerZero,lastTick:Math.min(Math.round(expiry*ticksPerSecond)-1,
    Math.floor((timerZero-lastRemainingSeconds)*ticksPerSecond))};
}

export function endingCombatPhases(enemy,rows,baseTimeScale=1) {
  if (!rows.length || !(enemy?.seconds>0)) return inactive;
  const waveTicks=Math.round(enemy.seconds*ticksPerSecond);
  const timers=[];
  if (enemy.priorEndingTimer) timers.push(timerBounds(enemy.priorEndingTimer,enemy.priorEndingTimer.expiry));
  if (enemy.postSpawnSeconds>0) timers.push(timerBounds(enemy,enemy.seconds));
  const windows=rows.map(row=>({
    id:row.id,behaviorId:row.behaviorId,
    guards:timers.map(({timerStart,timerZero,lastTick})=>({
      firstTick:Math.ceil(Math.max(timerStart,timerZero-row.windowSeconds)*ticksPerSecond),lastTick,
    })).filter(guard=>guard.firstTick<=guard.lastTick),
    localDuration:Number(fromDecimal(row.duration)*BigInt(ticksPerSecond)),
  })).filter(row=>row.guards.length && row.localDuration>0);
  if (!windows.length || !waveTicks) return inactive;
  const baseClock=fromDecimal(Math.max(0,baseTimeScale));
  const key=JSON.stringify([waveTicks,Number(baseClock),windows]);
  const cached=phaseCache.get(key);
  if (cached) return cached;
  const phases=averageEndingWindows(waveTicks,windows,baseClock);
  if (phaseCache.size>=maxCachedWindows) phaseCache.delete(phaseCache.keys().next().value);
  phaseCache.set(key,phases);
  return phases;
}

// SC2_FIXED_4096: accumulate local duration as integer fixed clock units per
// world tick. Between pulse and expiry boundaries the clock is constant.
// Retain each duration across clock changes and apply refreshed durations
// on one shared offset. Occupied game ticks and phase probabilities are
// analytical averages. The settled clock already contains ambient modifiers;
// multiply active ending effects in catalog order after that fixed boundary.
function averageEndingWindows(waveTicks,windows,baseClock) {
  const guards=windows.flatMap(row=>row.guards);
  const firstTick=Math.min(...guards.map(guard=>guard.firstTick));
  const lastTick=Math.max(...guards.map(guard=>guard.lastTick));
  const occupiedTicks=new Map([[0,Math.max(0,firstTick)*periodTicks]]);
  const clocks=new Map([[0,Number(baseClock)]]);
  const clockFor=mask=>{
    if (!clocks.has(mask)) {
      const active=windows.filter((_,index)=>mask & (1<<index));
      const {applications}=resolveStatApplications(active.map(row=>behavior(row.behaviorId,1,row.id)));
      const clock=applications.reduce((current,application)=>application.fields.TimeScale
        ? fixedMultiply(current,catalogFixed(application.fields.TimeScale)) : current,baseClock);
      clocks.set(mask,Number(clock));
    }
    return clocks.get(mask);
  };

  for(let offset=0;offset<periodTicks;offset++) {
    const remaining=windows.map(()=>0);
    let pulse=firstTick+offset;
    let tick=firstTick;
    while(tick<waveTicks) {
      if (tick===pulse && pulse<=lastTick) {
        windows.forEach((row,index)=>{
          if (row.guards.some(guard=>tick>=guard.firstTick && tick<=guard.lastTick)) {
            remaining[index]=row.localDuration;
          }
        });
        pulse+=periodTicks;
      }

      const mask=remaining.reduce((active,left,index)=>left>0 ? active | (1<<index) : active,0);
      const clock=clockFor(mask);
      const nextPulse=pulse<=lastTick ? pulse : waveTicks;
      let step=nextPulse-tick;
      if (mask && clock>0) {
        for(const left of remaining) {
          if (left>0) step=Math.min(step,Math.ceil(left/clock));
        }
      }
      // Only time on or after this wave's first spawn contributes to DPS.
      const selectedTicks=Math.max(0,tick+step)-Math.max(0,tick);
      occupiedTicks.set(mask,(occupiedTicks.get(mask) ?? 0)+selectedTicks);
      for(let index=0;index<remaining.length;index++) {
        remaining[index]=Math.max(0,remaining[index]-step*clock);
      }
      tick+=step;
    }
  }

  return Object.freeze([...occupiedTicks].filter(([,ticks])=>ticks>0).map(([mask,ticks])=>Object.freeze({
    weight:ticks/(periodTicks*waveTicks),
    active:Object.freeze(windows.filter((_,index)=>mask & (1<<index)).map(row=>row.id)),
  })));
}
