import {ETERNAL_SHARED_BATCH_START,ROLLING_REST_SECONDS,waveBatchArrival} from '../../data/euna/calculator/waveTiming';
import {calculateRollingAverageReference} from './rollingAverageReference';
import states from '../../data/euna/calculator/rollingEnemyStates.json';
import {ENEMY_WAVE_METADATA,getEnemyStats} from '../../data/euna/calculator/enemyConstants';
import warp from '../../data/euna/calculator/hologramWarpModel.json';
import {hasCorrosiveAcidProviders} from './corrosiveAcidCalculation';
import {equivalentDebuffTarget} from './debuffRequirement';
import {calculateBattle} from './battleCalculation';
import {calculateScenario} from './scenarioCalculator';
import {activeShield,equivalentArmorFraction} from './enemyArmor';
import {compileRollingTimeline,simulateRollingDps,estimateRollingDps,estimateAllRollingOffsets,estimateHalfRollingOffsets,calculateRollingOffsetRange,ROLLING_TICKS_PER_SECOND} from './rollingDpsCalculation';
import {mul,div,add} from './fixedPoint';

if(states.sourceSha256!==ENEMY_WAVE_METADATA.sourceSha256)throw new Error('Rolling enemy state source does not match the wave tables.');

// SC2_FIXED_4096: use native fixed wave operands and native survivor armor
// getters. Pool reductions and armor operands use shared fixed helpers. Products
// of independently resolved response fractions are analytical mean rates, not
// a new composite engine modifier. Opening, ordinary arrivals and rollover
// rest use observed native game ticks.
const eternalBatchCycle=[1,1,2,2,2];
const creepType=round=>round<=40 ? states.earlyTypes[round-1] : states.cycle[(round-1)%5];

export function buildEunaRollingTimeline({settings,build,profile={},buffs={},debuffFactor=1,enemyAmplifierFactor=1,
 firstRound=1,initialBacklog=0,backlogVitalsPercent=100,backlogHealthPercent=backlogVitalsPercent,
 backlogShieldPercent=backlogVitalsPercent,backlogRevived=0,checkPhase=0,includeStartingCapPoll=false,activeLanes=1,laneOrder=1}) {
 if(settings.tocMode||!['Eternal','Hyper'].includes(settings.gameMode))return {status:'unavailable',reason:'Choose Eternal or Hyper for a carryover estimate.'};
 const battleAt=round=>calculateBattle({...build,settings:{...settings,round},profile,buffs});
 const failure=(army,round)=>army&&(army.status!=='supported'||army.incomplete||
  !Number.isFinite(army.spellInclusiveDps)||army.spellInclusiveDps<0)
  ? {status:'unavailable',reason:`Round ${round}: ${army.reason||'Build DPS is unavailable.'}`} : null;
 const target=build ? battleAt(settings.round) : null;
 const issue=failure(target,settings.round);
 if(issue)return issue;
 if(target&&target.spellInclusiveDps===0)return {status:'unavailable',reason:'Choose a positive target-round build DPS or use constant DPS.'};
 const selected=target?.scenario??calculateScenario(settings,profile,buffs,debuffFactor,enemyAmplifierFactor);
 if(selected.status!=='supported')return {status:'unavailable',reason:selected.reason};
 const usesSharedBatches=settings.gameMode==='Eternal'&&selected.enemy.round>=ETERNAL_SHARED_BATCH_START;
 const formation=usesSharedBatches ? {activeLanes,laneOrder} : null;
 if(usesSharedBatches&&(!Number.isInteger(activeLanes)||activeLanes<1||activeLanes>3||
  !Number.isInteger(laneOrder)||laneOrder<1||laneOrder>activeLanes))
  return {status:'unavailable',reason:'Choose 1 to 3 active lanes and your order among them.'};
 const checkPeriod=selected.enemy.capCheckSeconds;
 if(!Number.isFinite(checkPhase)||checkPhase<0||checkPhase>=checkPeriod)
  return {status:'unavailable',reason:'Enter a cap-check offset within one check period.'};
 // SC2_FIXED_4096: choose the closest observable native game-loop tick.
 // Wrap the end of the period to phase zero.
 const phaseTicks=Math.round(checkPhase*ROLLING_TICKS_PER_SECOND)%(checkPeriod*ROLLING_TICKS_PER_SECOND);
 const resolvedCheckPhase=phaseTicks/ROLLING_TICKS_PER_SECOND;
 if(!Number.isInteger(firstRound)||firstRound<1||firstRound>selected.enemy.round)
  return {status:'unavailable',reason:'Choose a starting round from 1 through the target round.'};
 if(!Number.isSafeInteger(initialBacklog)||initialBacklog<0||!Number.isSafeInteger(backlogRevived)||backlogRevived<0||backlogRevived>initialBacklog)
  return {status:'unavailable',reason:'Enter a whole number of starting creeps and already revived creeps.'};
 if(backlogRevived>0&&firstRound<=200)
  return {status:'unavailable',reason:'Already revived starting creeps require a starting round after 200.'};
 const initialCohorts=[];
 let priorCap=null;
 if(initialBacklog>0) {
  let priorSpawns=0;
  for(let round=1;round<firstRound;round++) {
   priorSpawns+=getEnemyStats(settings.gameMode,round,settings).spawnedCount;
  }
  if(initialBacklog>priorSpawns)
   return {status:'unavailable',reason:'The starting backlog exceeds the total number of creeps spawned before this round.'};
  if(!Number.isFinite(backlogHealthPercent)||backlogHealthPercent<=0||backlogHealthPercent>100)
   return {status:'unavailable',reason:'Enter more than 0% and at most 100% starting creep life.'};
  if(!Number.isFinite(backlogShieldPercent)||backlogShieldPercent<0||backlogShieldPercent>100)
   return {status:'unavailable',reason:'Enter 0% to 100% starting creep shields.'};
  const prior=calculateScenario({...settings,round:firstRound-1},profile,buffs,debuffFactor,enemyAmplifierFactor);
  if(prior.status!=='supported')return {status:'unavailable',reason:prior.reason};
  if(includeStartingCapPoll===true)priorCap=prior.enemy.creepCap;
  // SC2_FIXED_4096: enter each remaining pool independently. Service uses
  // the current round's armor and preserves each pool on surviving creeps.
  const creep={type:creepType(firstRound-1),
   hp:mul(prior.reducedHP,div(backlogHealthPercent,100)),
   shield:activeShield(mul(prior.reducedShield,div(backlogShieldPercent,100)))};
  if(creep.hp===0&&creep.shield===0)return {status:'unavailable',reason:'The starting creeps have no remaining HP or shields after reductions.'};
  if(initialBacklog>backlogRevived)initialCohorts.push({count:initialBacklog-backlogRevived,creep,revived:false});
  if(backlogRevived>0)initialCohorts.push({count:backlogRevived,creep,revived:true});
 }
 const waves=[],waveBuild=[];let start=0;
 for(let round=firstRound;round<=selected.enemy.round;round++) {
  const army=target&&(round===selected.enemy.round ? target : battleAt(round));
  const problem=failure(army,round);
  if(problem)return problem;
  const scenario=army?.scenario??calculateScenario({...settings,round},profile,buffs,debuffFactor,enemyAmplifierFactor);
  // SC2_FIXED_4096: retain the wide ratio of two equivalent DPS averages.
  // The solver quantizes each wave rate. Its damage states apply response once.
  const dpsScale=army ? army.spellInclusiveDps/target.spellInclusiveDps : 1;
  if(army)waveBuild.push({round,spellInclusiveDps:army.spellInclusiveDps,dpsScale,
   enemyAmplifierFactor:scenario.enemyAmplifierFactor,armorFactor:scenario.armorFactor});
  if(scenario.status!=='supported')return {status:'unavailable',reason:scenario.reason};
  const enemy=scenario.enemy;
  const response=scenario.scenarioFactor;
  const {armorFactor}=scenario;
  const damageStates=Object.fromEntries(Object.entries(states.units).map(([type,base])=>{
   const index=states.cycle.indexOf(type);
   const [armor,shieldArmor]=index<0 ? [base.LifeArmor,base.ShieldArmor] : states.armorByRound[round-1][index];
   return [type,{healthFraction:equivalentArmorFraction(mul(armor,armorFactor),base.LifeFormula)*response,
    shieldFraction:equivalentArmorFraction(mul(shieldArmor,armorFactor),base.ShieldFormula)*response}];
  }));
  const type=creepType(round);
  const end=add(start,enemy.seconds),creep={type,hp:scenario.reducedHP,shield:scenario.reducedShield};
  // SC2_FIXED_4096: keep native arrival ticks and advance the integer counter
  // once per active lane in slot order. Every full late wave returns to phase zero.
  const sharesBatchCounter=usesSharedBatches&&round>=ETERNAL_SHARED_BATCH_START;
  const batches=Array.from({length:enemy.batches},(_,batch)=>({at:add(start,waveBatchArrival(enemy,batch)),
   count:sharesBatchCounter ? eternalBatchCycle[(batch*activeLanes+laneOrder-1)%eternalBatchCycle.length] : enemy.creepsPerBatch}));
  if(batches.reduce((sum,batch)=>sum+batch.count,0)!==enemy.spawnedCount)throw new Error('Rolling batch count disagrees with the source wave total.');
  waves.push({round,start,end,cap:enemy.creepCap,creep,batches,damageStates,dpsScale});
  start=add(end,ROLLING_REST_SECONDS);
 }
 return {status:'supported',timeline:compileRollingTimeline(waves,{checkPeriod,checkPhase:resolvedCheckPhase,initialCohorts,priorCap,capPollGrace:selected.enemy.capPollGraceSeconds}),selected,firstRound,initialBacklog,formation,
  waveBuild:target ? waveBuild : null,
  assumptions:(target ? 'Recalculates the same build each wave using independent ability averages. ' : 'Uses the current DPS and stat profile throughout the selected rounds. ')+'Starting creeps use the entered portions of the previous wave’s life and shields and are served before new arrivals. Hyper 115 estimates damage through the defeat call and allows a cap poll one tick later. Polls precede same-tick arrivals and rollovers. The polling offset and exact order of simultaneous deaths are estimated.'};
}

// SC2_FIXED_4096: replay the same cap checks and life budget on each
// fixed-rate timeline. Only the final comparison uses a wide DPS ratio.
// Using the target wave's amplifier alone would miss earlier limiting waves
// and armor reductions that change the build's equivalent DPS directly.
function compareCarryover(input,built,maximumLifeLoss,estimate,allOffsetsEstimate,halfOffsetsEstimate) {
 if(!input.compareDebuffs||!input.build)return null;
 const baseline=buildEunaRollingTimeline({...input,build:{...input.build,ignoreSharedDebuffs:true}});
 if(baseline.status!=='supported')return {status:'unavailable',reason:baseline.reason};
 // Check the roster across the full window. A Warp caster may have no
 // eligible targets on the last wave and still affect earlier cap checks.
 const armor=hasCorrosiveAcidProviders(input.build.units) ||
  input.build.units.some(unit=>unit.unitId===warp.unitId && Number(unit.count)>0);
 const amplified=armor
  ? buildEunaRollingTimeline({...input,build:{...input.build,ignoreArmorDebuffs:true}})
  : built;
 const solveTimeline=(solve,run)=>solve(run.timeline,{
  initialUpper:Math.max(1,run.selected.waveAverageDps),maximumLifeLoss});
 const referenceDps=baseline.waveBuild.at(-1).spellInclusiveDps;
 const buildDps=built.waveBuild.at(-1).spellInclusiveDps;
 const compare=(current,solve)=>{
  if(current.status==='unavailable')return {status:'unavailable',reason:current.reason};
  const plain=solveTimeline(solve,baseline);
  if(plain.status==='unavailable')return {status:'unavailable',reason:plain.reason};
  const row={status:'supported',...equivalentDebuffTarget(plain.estimatedRequiredDps,
   current.estimatedRequiredDps,referenceDps,buildDps)};
  if(amplified===built)return {...row,amplificationOnly:row.after};
  if(amplified.status!=='supported')return {...row,amplificationReason:amplified.reason};
  const middle=solveTimeline(solve,amplified);
  if(middle.status==='unavailable')return {...row,amplificationReason:middle.reason};
  return {...row,amplificationOnly:equivalentDebuffTarget(row.before,middle.estimatedRequiredDps,
   referenceDps,amplified.waveBuild.at(-1).spellInclusiveDps).after};
 };
 return {status:'supported',referenceDps,selected:compare(estimate,estimateRollingDps),
  halfOffsets:compare(halfOffsetsEstimate,estimateHalfRollingOffsets),
  allOffsets:compare(allOffsetsEstimate,estimateAllRollingOffsets)};
}

export function calculateEunaRollingEstimate(input) {
 const built=buildEunaRollingTimeline(input);
 if(built.status!=='supported')return built;
 // SC2_FIXED_4096: native Sudden Death overrides the integer life budget.
 const suddenDeath=input.suddenDeath===true;
 const startingLives=suddenDeath ? 1 : input.startingLives ?? 1;
 if(!Number.isSafeInteger(startingLives)||startingLives<1)
  return {status:'unavailable',reason:'Enter a positive whole number of starting lives.'};
 const initialUpper=Math.max(1,built.selected.waveAverageDps),maximumLifeLoss=startingLives-1;
 const estimate=estimateRollingDps(built.timeline,{initialUpper,maximumLifeLoss});
 const allOffsetsEstimate=estimateAllRollingOffsets(built.timeline,{initialUpper,maximumLifeLoss});
 const halfOffsetsEstimate=estimateHalfRollingOffsets(built.timeline,{initialUpper,maximumLifeLoss});
 const tested=input.dps??built.waveBuild?.at(-1)?.spellInclusiveDps;
 const projection=simulateRollingDps(built.timeline,tested??0,{maximumLifeLoss});
 // SC2_FIXED_4096: the native cap callback deducts whole lives and
 // eliminates the lane immediately at zero. Keep the full trace for
 // comparing offsets and computing the lives needed to reach the target.
 let remainingLives=startingLives;
 let firstElimination=null;
 for(const check of projection.checks) {
  remainingLives-=check.lifeLoss;
  if(remainingLives<=0) {
   firstElimination=check;
   break;
  }
 }
 return {status:'supported',mode:input.settings.gameMode,targetRound:built.selected.enemy.round,
  firstRound:built.firstRound,initialBacklog:built.initialBacklog,horizon:built.timeline.horizon,checkPhase:built.timeline.checkPhase,
  estimate,allOffsetsEstimate,halfOffsetsEstimate,projection,startingLives,remainingLives:Math.max(0,remainingLives),firstElimination,suddenDeath,formation:built.formation,offsetRange:calculateRollingOffsetRange(built.timeline,projection.dps,{maximumLifeLoss}),assumptions:built.assumptions,
  debuffComparison:compareCarryover(input,built,maximumLifeLoss,estimate,allOffsetsEstimate,halfOffsetsEstimate),
  waveBuild:built.waveBuild,waveAverageReferenceDps:built.selected.waveAverageDps,
  averageReference:calculateRollingAverageReference(built.selected,{spellInclusiveDps:tested}),
  limitations:'An average estimate with approximate early flat armor. Excludes targeting, travel, overkill and regeneration.'};
}
