import {q,fromDecimal,FIXED_SCALE,toNumber} from './fixedPoint';

const finite=(value,label)=>{
 if(!Number.isFinite(value)||value<0)throw new RangeError(`${label} must be finite and nonnegative.`);
 return value;
};
const integer=(value,label)=>{
 if(!Number.isSafeInteger(value)||value<0)throw new RangeError(`${label} must be a nonnegative integer.`);
 return value;
};
const gridTime=value=>q(finite(value,'Event time'));
// Extremely high trial rates can exceed display precision when a later
// zero-rate wave makes the life budget unreachable. Keep service wide.
const maxExactService=BigInt(Number.MAX_SAFE_INTEGER);
const serviceBudget=value=>value<=maxExactService ? toNumber(value) : Number(value)/Number(FIXED_SCALE);
const alive=queue=>queue.items.length-queue.head;
export const ROLLING_TICKS_PER_SECOND=16;
const capPenalty=(count,cap)=>count<cap ? 0 : Math.min(4,1+Math.floor((count-cap)/20));

// SC2_FIXED_4096: combat event times and the period are fixed-grid times.
// The native periodic poll runs before same-tick spawn and rollover work.
function withCapChecks(events,period,phase,pollHorizon,startingCapPoll) {
 const schedule=phase===0&&startingCapPoll ? [startingCapPoll] : [];
 let checkAt=phase||period;
 for(const event of events) {
  while(checkAt<=event.at) {
   schedule.push({at:checkAt,order:-1,kind:'check'});
   checkAt+=period;
  }
  schedule.push(event);
 }
 while(checkAt<=pollHorizon) {
  schedule.push({at:checkAt,order:-1,kind:'check'});
  checkAt+=period;
 }
 return schedule;
}

function creep(input,revived=false) {
 if(!input||typeof input.type!=='string')throw new TypeError('A creep needs a catalog type.');
 return {type:input.type,hp:q(finite(input.hp,'Creep HP')),shield:q(finite(input.shield,'Creep shields')),revived};
}
function damageState(wave,type) {
 const state=wave.damageStates[type];
 if(!state||!Number.isFinite(state.healthFraction)||state.healthFraction<=0||!Number.isFinite(state.shieldFraction)||state.shieldFraction<=0)
  throw new RangeError(`Missing positive damage fractions for ${type} in round ${wave.round}.`);
 return state;
}

// SC2_FIXED_4096: incoming pools, DPS, schedule times and interval service
// budgets enter on the fixed grid. Damage fractions derive from separately
// quantized engine operands. Fractional remaining pools, attacks/completion
// times and the pooled FIFO service allocation are analytical expectations,
// deliberately wide: this is not a per-hit native combat simulation.
export function compileRollingTimeline(waves,{checkPeriod=10,checkPhase=0,initialCohorts=[],capPollGrace=0,priorCap=null}={}) {
 if(!Array.isArray(waves)||!waves.length)throw new TypeError('At least one rolling wave is required.');
 checkPeriod=gridTime(checkPeriod);checkPhase=gridTime(checkPhase);
 if(checkPeriod<=0||checkPhase>=checkPeriod)throw new RangeError('Cap-check phase must be within one positive check period.');
 const events=[];
 let previousEnd=0;
 const normalized=waves.map((input,index)=>{
  const round=integer(input.round,'Round'),start=gridTime(input.start),end=gridTime(input.end),cap=integer(input.cap,'Creep cap');
  if(round<1||cap<1||end<=start||index===0&&start!==0||index>0&&(start<previousEnd||round<=waves[index-1].round))throw new RangeError('Rolling waves need increasing rounds and nonoverlapping positive intervals starting at zero.');
  const template=creep(input.creep),damageStates=Object.fromEntries(Object.entries(input.damageStates??{}).map(([type,state])=>[type,Object.freeze({...state})]));
  const dpsScale=input.dpsScale===undefined ? 1 : finite(input.dpsScale,'Wave DPS scale');
  const wave=Object.freeze({round,start,end,cap,dpsScale,creep:Object.freeze(template),damageStates:Object.freeze(damageStates)});
  damageState(wave,template.type);
  events.push({at:start,order:0,kind:'wave',wave});
  if(!Array.isArray(input.batches))throw new TypeError('Each wave needs explicit batches.');
  for(const batch of input.batches) {
   const at=gridTime(batch.at),count=integer(batch.count,'Batch count');
   if(at<start||at>=end)throw new RangeError('Each spawn must be inside its wave interval.');
   const unit=creep(batch.creep??template);damageState(wave,unit.type);
   if(count)events.push({at,order:1,kind:'arrival',count,creep:Object.freeze(unit)});
  }
  previousEnd=end;return wave;
 });
 const backlog=initialCohorts.map(cohort=>{
  const count=integer(cohort.count,'Starting creep count');
  const unit=creep(cohort.creep,cohort.revived===true);
  damageState(normalized[0],unit.type);
  if(unit.hp===0&&unit.shield===0)throw new RangeError('Starting creeps need remaining HP or shields.');
  return Object.freeze({count,unit:Object.freeze(unit)});
 }).filter(cohort=>cohort.count>0);
 const horizon=normalized.at(-1).end;
 // SC2_FIXED_4096: the Hyper terminal poll can observe the next native tick.
 const pollHorizon=horizon+gridTime(capPollGrace);
 // Opt-in phase zero includes the tied prior-round poll before the first spawn.
 const startingCapPoll=priorCap===null ? null : Object.freeze({at:0,order:-1,kind:'check',
  round:normalized[0].round-1,cap:integer(priorCap,'Previous creep cap'),
  startingLifeLoss:capPenalty(backlog.reduce((sum,cohort)=>sum+cohort.count,0),priorCap)});
 events.push({at:horizon,order:3,kind:'end'});
 events.sort((a,b)=>a.at-b.at||a.order-b.order);
 const schedule=withCapChecks(events,checkPeriod,checkPhase,pollHorizon,startingCapPoll);
 return Object.freeze({waves:Object.freeze(normalized),events:Object.freeze(schedule.map(Object.freeze)),horizon,pollHorizon,checkPeriod,checkPhase,startingCapPoll,
  initialCohorts:Object.freeze(backlog),
  assumptions:(normalized.some(wave=>wave.dpsScale!==1)
   ? 'Each wave scales reference DPS until the next wave starts. '
   : 'Constant reference DPS from the first modeled spawn. ')+'Initial backlog is served first. Continuous FIFO service. Cap polls precede same-tick spawns and wave changes. Death ties are approximated.'});
}

// SC2_FIXED_4096: a wave scale is a wide ratio of two build averages.
// Quantize the resulting rate once, never the ratio. Use a continuous
// cumulative service curve, retaining sub-grid work across rate changes.
// Rate and time are fixed integers, so the intercept has scale 4096 squared.
function serviceSegments(waves,dps) {
 const reference=fromDecimal(dps);
 let rate=reference,intercept=0n;
 return waves.map(({start,dpsScale})=>{
  const scaled=dps*dpsScale;
  const next=dpsScale===1 ? reference : Number.isFinite(scaled)
   ? fromDecimal(scaled) : reference*fromDecimal(dpsScale)/FIXED_SCALE;
  if(next!==rate) {
   intercept+=(rate-next)*fromDecimal(start);
   rate=next;
  }
  return {rate,intercept};
 });
}

function cumulativeService({rate,intercept},time) {
 const tick=time*ROLLING_TICKS_PER_SECOND;
 if(intercept===0n && Number.isSafeInteger(tick))return rate*BigInt(tick)/16n;
 return (intercept+rate*fromDecimal(time))/FIXED_SCALE;
}

export function simulateRollingDps(timeline,inputDps,options={}) {
 const dps=q(finite(inputDps,'DPS'));
 return projectRollingDps(timeline,dps,options);
}

function projectRollingDps(timeline,dps,{stopOnFailure=false,trace=true,checkOnly=false,
 maximumLifeLoss=0,offsetCount=0,allowedFailures=0,fixedCombatCapacity,segments}={}) {
 if(!timeline?.events?.length)throw new TypeError('Compile a rolling timeline first.');
 // Segment zero also covers a cap poll tied to the first wave.
 segments ??= serviceSegments(timeline.waves,dps);
 let waveIndex=-1;
 // Initial creeps are present before the first scheduled batch. Clone each
 // unit's mutable remaining vitals for every search or replay.
 const initial=timeline.initialCohorts.flatMap(({count,unit})=>Array.from({length:count},()=>({...unit})));
 const queue={items:initial,head:0};
 let current=timeline.waves[0],time=0,deaths=0,revivals=0,peakCreeps=initial.length,lifeLoss=0,firstFailure=null,minimumCapMargin=Infinity;
 const checks=[];
 const offsetLosses=offsetCount ? new Uint32Array(offsetCount) : null;
 let capacityAtCombatEvent=0n,completedWork=0,exceededLifeBudget=false,failedOffsets=0;
 const serve=(capacity,commitPartial)=>{
  while(alive(queue)>0) {
   const unit=queue.items[queue.head],state=damageState(current,unit.type);
   const shieldWork=unit.shield/state.shieldFraction;
   const work=shieldWork+unit.hp/state.healthFraction;
   const budget=Math.max(0,capacity-completedWork);
   if(work>budget) {
    // Cap checks count completed creeps. Settle partial vitals only at the
    // next combat event, so observer offsets cannot change the arithmetic.
    if(commitPartial) {
     if(budget<shieldWork)unit.shield=Math.max(0,unit.shield-budget*state.shieldFraction);
     else {unit.shield=0;unit.hp=Math.max(0,unit.hp-(budget-shieldWork)*state.healthFraction);}
    }
    break;
   }
   completedWork+=work;queue.head++;deaths++;
   // Native gf_771D6AF8 uses the current GLOBAL round/type/pools and marks the
   // replacement. An old original killed >=200 can revive; a replacement cannot.
   if(current.round>=200&&!unit.revived) {queue.items.push(creep(current.creep,true));revivals++;}
  }
  if(queue.head>1024&&queue.head*2>queue.items.length) {queue.items=queue.items.slice(queue.head);queue.head=0;}
 };
 for(const event of timeline.events) {
  // SC2_FIXED_4096: take differences of cumulative fixed service from
  // the previous combat event. Completed creep work stays wide. Polling
  // reads the same service budget without resettling partial vitals.
  // With no new arrivals between polls, a death can only maintain or
  // lower occupancy. Defer service to the next combat event when safe.
  if(checkOnly && event.kind==='check' && alive(queue)<(event.cap ?? current.cap))continue;
  const tick=event.at*ROLLING_TICKS_PER_SECOND;
  const combatTime=Math.min(event.at,timeline.horizon);
  const capacity=dps===0 ? 0n : fixedCombatCapacity?.get(event)
   ?? cumulativeService(segments[Math.max(0,waveIndex)],combatTime);
  const commitPartial=event.kind!=='check';
  const available=capacity-capacityAtCombatEvent;
  const front=queue.items[queue.head];
  if(front && (available>0n || front.hp===0&&front.shield===0))serve(serviceBudget(available),commitPartial);
  if(commitPartial) {
   capacityAtCombatEvent=capacity;
   completedWork=0;
  }
  time=combatTime;
  if(event.kind==='wave') {
   waveIndex++;
   current=event.wave;
  }
  else if(event.kind==='arrival')for(let i=0;i<event.count;i++)queue.items.push(creep(event.creep));
  const count=alive(queue);peakCreeps=Math.max(peakCreeps,count);
  if(event.kind==='check') {
   const cap=event.cap ?? current.cap;
   const penalty=capPenalty(count,cap);
   const margin=cap-count-1;
   minimumCapMargin=Math.min(minimumCapMargin,margin);lifeLoss+=penalty;
   if(trace || penalty && !firstFailure) {
    const check={time:event.at,round:event.round ?? current.round,count,cap,margin,lifeLoss:penalty};
    if(trace)checks.push(check);
    if(penalty)firstFailure ??= check;
   }
   if(penalty) {
    if(offsetLosses) {
     const offset=tick%offsetCount;
     const before=offsetLosses[offset];
     offsetLosses[offset]+=penalty;
     if(before<=maximumLifeLoss && offsetLosses[offset]>maximumLifeLoss)failedOffsets++;
     exceededLifeBudget=failedOffsets>allowedFailures;
    } else exceededLifeBudget=lifeLoss>maximumLifeLoss;
    if(exceededLifeBudget&&stopOnFailure)break;
   }
  }
 }
 if(checkOnly)return {passes:!exceededLifeBudget,projectedLifeLoss:lifeLoss};
 const backlog=alive(queue);
 const remainingWork=queue.items.slice(queue.head).reduce((sum,unit)=>{const state=damageState(current,unit.type);return sum+unit.shield/state.shieldFraction+unit.hp/state.healthFraction;},0);
 return {dps,passes:!exceededLifeBudget,penaltyFree:firstFailure===null,projectedLifeLoss:lifeLoss,startingLivesNeeded:lifeLoss+1,firstFailure,peakCreeps,minimumCapMargin:Number.isFinite(minimumCapMargin)?minimumCapMargin:null,
  finalBacklog:backlog,remainingWork,deaths,revivals,checks,simulatedSeconds:time,horizon:timeline.horizon,assumptions:timeline.assumptions};
}

// SC2_FIXED_4096: native cap checks use a 16 Hz game-loop grid with a
// fixed period. Keep the actual combat events and move only the observer.
export function calculateRollingOffsetRange(timeline,dps,{maximumLifeLoss:maximumAllowedLoss=0}={}) {
 integer(maximumAllowedLoss,'Allowed life loss');
 const offsetCount=timeline.checkPeriod*ROLLING_TICKS_PER_SECOND;
 if(!Number.isSafeInteger(offsetCount)||offsetCount<1)throw new RangeError('Cap-check period must align to the native game-loop grid.');
 const combatEvents=timeline.events.filter(event=>event.kind!=='check');
 const rate=q(finite(dps,'DPS')),segments=serviceSegments(timeline.waves,rate);
 // SC2_FIXED_4096: the wave and arrival capacities are identical at every
 // offset. Reuse those exact values and compute only the shifted checks.
 const fixedCombatCapacity=new Map();
 let waveIndex=-1;
 for(const event of combatEvents) {
  if(event.kind==='wave')waveIndex++;
  fixedCombatCapacity.set(event,cumulativeService(segments[waveIndex],event.at));
 }
 let passingOffsets=0,minimumLifeLoss=Infinity,maximumLifeLoss=0,totalLifeLoss=0;
 for(let tick=0;tick<offsetCount;tick++) {
  const phase=tick/ROLLING_TICKS_PER_SECOND;
  const events=withCapChecks(combatEvents,timeline.checkPeriod,phase,timeline.pollHorizon,timeline.startingCapPoll);
  const projection=projectRollingDps({...timeline,events},rate,{trace:false,checkOnly:true,maximumLifeLoss:maximumAllowedLoss,fixedCombatCapacity,segments});
  if(projection.passes)passingOffsets++;
  totalLifeLoss+=projection.projectedLifeLoss;
  minimumLifeLoss=Math.min(minimumLifeLoss,projection.projectedLifeLoss);
  maximumLifeLoss=Math.max(maximumLifeLoss,projection.projectedLifeLoss);
 }
 // SC2_FIXED_4096: each penalty is integral. Equal-offset means stay wide.
 return {offsetCount,passingOffsets,minimumLifeLoss,maximumLifeLoss,meanLifeLoss:totalLifeLoss/offsetCount};
}

// SC2_FIXED_4096: the union of native offsets checks every game tick
// after the first spawn. Between arrivals and cap changes, occupancy can't
// increase: a revival replaces one living creep with one replacement. Search
// the first observable tick after each arrival or cap change.
export function estimateAllRollingOffsets(timeline,options) {
 return estimateOffsetCoverage(timeline,options,false);
}

// SC2_FIXED_4096: count distinct tick offsets, never average their budgets.
// For an odd number of offsets require a majority. Phase zero alone may
// include the optional opening check, even if it immediately loses the lane.
export function estimateHalfRollingOffsets(timeline,options) {
 return estimateOffsetCoverage(timeline,options,true);
}

function estimateOffsetCoverage(timeline,{initialUpper=1,maximumLifeLoss=0}={},half) {
 integer(maximumLifeLoss,'Allowed life loss');
 const offsetCount=timeline.checkPeriod*ROLLING_TICKS_PER_SECOND;
 if(!Number.isSafeInteger(offsetCount)||offsetCount<1)
  throw new RangeError('Cap-check period must align to the native game-loop grid.');
 const allowedFailures=half ? Math.floor(offsetCount/2) : 0;
 const openingFailure=startingPollFailure(timeline,maximumLifeLoss);
 if(openingFailure && !allowedFailures)return openingFailure;
 const events=timeline.events.filter(event=>event.kind!=='check');
 const tick=1/ROLLING_TICKS_PER_SECOND;
 if(events.some(event=>!Number.isSafeInteger(event.at*ROLLING_TICKS_PER_SECOND)))
  throw new RangeError('All-offset estimates require combat events on the native game-loop grid.');

 if(maximumLifeLoss>0 || allowedFailures) {
  // Evaluate each observable tick once. Penalties charged at ticks with the
  // same remainder belong to the same ten-second phase, not the same lane run.
  const combined={...timeline,events:withCapChecks(events,tick,0,timeline.pollHorizon,timeline.startingCapPoll)};
  const evaluate=rate=>projectRollingDps(combined,rate,{
   stopOnFailure:true,trace:false,checkOnly:true,maximumLifeLoss,offsetCount,allowedFailures,
  });
  const estimate=searchRollingDps(evaluate,{initialUpper});
  return verifyOffsetCoverage(timeline,estimate,maximumLifeLoss,allowedFailures);
 }

 const checkTimes=new Set(events.filter(event=>event.kind!=='end').map(event=>event.at+tick));
 const checks=[...checkTimes].map(at=>({at,order:-1,kind:'check'}));
 if(timeline.startingCapPoll)checks.push(timeline.startingCapPoll);
 const candidateTimeline={...timeline,events:[...events,...checks].sort((a,b)=>a.at-b.at||a.order-b.order)};
 const estimate=estimateRollingDps(candidateTimeline,{initialUpper});
 return verifyOffsetCoverage(timeline,estimate,maximumLifeLoss,0);
}

function verifyOffsetCoverage(timeline,estimate,maximumLifeLoss,allowedFailures) {
 if(estimate.status==='unavailable') return estimate;
 // Independently replay every cadence at the selected DPS before reporting
 // the passing estimate and its verified offset count.
 const confirmed=calculateRollingOffsetRange(timeline,estimate.estimatedRequiredDps,{maximumLifeLoss});
 if(confirmed.passingOffsets<confirmed.offsetCount-allowedFailures)
  return {status:'unavailable',reason:'The candidate did not pass enough cap-check offsets on replay.'};
 return {status:'supported',estimatedRequiredDps:estimate.estimatedRequiredDps,
  minimumGuaranteed:false,passingOffsets:confirmed.passingOffsets,offsetCount:confirmed.offsetCount};
}

// SC2_FIXED_4096: returned candidates are DPS grid values. Search comparisons
// are analytical. Current-wave revival can make pass/fail NONMONOTONE, so this
// is a bounded sampled estimate, never a certified binary-search minimum.
export function estimateRollingDps(timeline,{initialUpper=1,samples=32,refinements=16,maximumLifeLoss=0}={}) {
 integer(maximumLifeLoss,'Allowed life loss');
 const openingFailure=timeline.checkPhase===0 ? startingPollFailure(timeline,maximumLifeLoss) : null;
 if(openingFailure)return openingFailure;
 const evaluate=dps=>projectRollingDps(timeline,dps,{stopOnFailure:true,trace:false,checkOnly:true,maximumLifeLoss});
 const estimate=searchRollingDps(evaluate,{initialUpper,samples,refinements});
 if(estimate.status==='unavailable')return estimate;
 const projection=simulateRollingDps(timeline,estimate.estimatedRequiredDps,{maximumLifeLoss});
 if(projection.projectedLifeLoss>maximumLifeLoss)throw new Error('Rolling estimate failed its final full projection.');
 return {...estimate,evaluations:estimate.evaluations+1,projection};
}

function startingPollFailure(timeline,maximumLifeLoss) {
 if(timeline.startingCapPoll?.startingLifeLoss>maximumLifeLoss)
  return {status:'unavailable',reason:'The cap check before the first modeled spawn exhausts the starting life budget.'};
 return null;
}

function searchRollingDps(evaluate,{initialUpper=1,samples=32,refinements=16}={}) {
 integer(samples,'Search samples');integer(refinements,'Search refinements');
 if(samples<2||samples>256||refinements>32)throw new RangeError('Unsupported rolling search effort.');
 const zero=evaluate(0);if(zero.passes)return {estimatedRequiredDps:0,minimumGuaranteed:false,searchResolution:0,evaluations:1};
 let upper=q(Math.max(1,finite(initialUpper,'Initial upper DPS'))),evaluations=1;
 while(!evaluate(upper).passes) {
  evaluations++;
  upper*=2;
  if(!Number.isSafeInteger(upper*4096)||evaluations>64)
   return {status:'unavailable',reason:'The search found no passing DPS within the supported range.'};
 }
 evaluations++;
 let low=0,high=upper;
 for(let i=1;i<=samples;i++) {
  const candidate=Math.ceil(upper*i/samples*4096)/4096;evaluations++;
  if(evaluate(candidate).passes) {high=candidate;low=Math.floor(upper*(i-1)/samples*4096)/4096;break;}
 }
 for(let i=0;i<refinements&&high-low>1/4096;i++) {
  const middle=Math.floor((low+high)/2*4096)/4096;evaluations++;
  if(evaluate(middle).passes)high=middle;else low=middle;
 }
 return {estimatedRequiredDps:high,minimumGuaranteed:false,searchResolution:high-low,evaluations,
  searchAssumption:'Lowest sampled passing interval, refined locally; disconnected lower passing intervals may be missed.'};
}
