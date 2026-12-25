import {resolveTitlePerks} from './titlePerks';
import {behavior,resolveUnitModifiers,resolveStatApplications} from './statStacking';
import {div} from './fixedPoint';
import {endingCombatPhases} from './gpEndingCombat';
import maginotTiming from '../../data/euna/calculator/maginotTiming.json';

// SC2_FIXED_4096: the scheduler uses native game ticks. Average over each
// possible offset of the global periodic trigger. At a sample tick, each
// eligible activation tick represents a phase that covers the sample.
export function periodicWindowUptime(seconds,start,end,duration,period) {
  const ticksPerSecond = maginotTiming.ticksPerSecond;
  const totalTicks = Math.round(seconds*ticksPerSecond);
  const periodTicks = Math.round(period*ticksPerSecond);
  const durationTicks = Math.ceil(duration*ticksPerSecond);
  if (!(totalTicks>0&&periodTicks>0&&durationTicks>0)) return 0;
  const first = Math.max(0,Math.ceil(start*ticksPerSecond));
  const last = Math.min(totalTicks-1,Math.floor(end*ticksPerSecond));
  if (last<first) return 0;
  let activePhases = 0;
  for (let tick=first; tick<Math.min(totalTicks,last+durationTicks); tick++) {
    const earliest = Math.max(first,tick-durationTicks+1);
    const latest = Math.min(last,tick);
    activePhases += Math.min(periodTicks,latest-earliest+1);
  }
  return activePhases/(periodTicks*totalTicks);
}
const percent=value=>Math.max(0,Math.min(100,Number(value)||0))/100;
const maginotApplication=behavior('UnknownBehavior10',1,'Maginot');
const phoenixBehaviorId='UnknownBehavior105';

// SC2_FIXED_4096: callers compute the native hit separately for each stack
// state. Survivor weights are wide statistics. Assume a steady population
// with uniformly distributed remaining life at revival. Only the children
// already present receive the one-time award.
export function phoenixSummonPhases(stats,worldLifetime) {
  const seconds=stats.phoenixRevivalSeconds ?? 0;
  const application=stats.shrineApplications?.find(app=>app.behaviorId===phoenixBehaviorId);
  if (!(seconds>0 && worldLifetime>0 && application?.count>0)) return [{weight:1}];
  const overlap=Math.min(seconds,worldLifetime);
  const buffedShare=(overlap/seconds)*(1-overlap/(2*worldLifetime));
  return [{weight:1-buffedShare},{weight:buffedShare,application}];
}
export function calculateMaginotUptime(enemy,clock) {
  const seconds=enemy?.seconds ?? 0;
  const duration=clock>0 ? div(maginotTiming.localDurationSeconds,clock) : 0;
  const period=maginotTiming.periodTicks/maginotTiming.ticksPerSecond;
  if (!seconds || enemy.postSpawnSeconds===0) return {duration,period,uptime:0};
  const ordinaryTail=enemy.timingModel==='native-spawn-loop-ticks';
  const timerStart=ordinaryTail ? enemy.spawnSeconds : 0;
  const timerZero=ordinaryTail ? timerStart+enemy.nominalPostSpawnSeconds : seconds;
  const start=Math.max(timerStart,timerZero-maginotTiming.firstRemainingSeconds);
  const end=timerZero-maginotTiming.lastRemainingSeconds;
  return {duration,period,uptime:periodicWindowUptime(seconds,start,end,duration,period)};
}
export function calculateTitlePerkCombatPlan(settings,buffs,profile,scenario) {
  const input=buffs?.titlePerks??{},perks=resolveTitlePerks(settings.title,input,settings);
  const seconds=scenario.enemy?.seconds??0;
  const rows=[];
  if(perks.active.includes(8)&&seconds>0) {
    const clock=resolveUnitModifiers(profile,scenario,[maginotApplication]).timeScale;
    // At exactly ten seconds strengthened Maginot can reapply the same
    // behavior. Native controls observe one stack in both title modes.
    const {duration,period,uptime:automatic}=calculateMaginotUptime(scenario.enemy,clock);
    const uptimeMode=input.maginotUptimeMode==='manual' ? 'manual' : 'auto';
    const uptime=uptimeMode==='manual' ? percent(input.maginotUptimePercent) : automatic;
    rows.push({id:'maginot',name:'Maginot',behaviorId:'UnknownBehavior10',uptimeMode,uptime,automaticUptime:automatic,duration,period,
      windowSeconds:maginotTiming.firstRemainingSeconds,
      assumption:'Averages the native 38-tick trigger and ending-timer guard while enemies remain. This preview uses the profile clock. Build entries use their own jewel and limit-break clocks, with God of Time averaged across its active and inactive states.'});
  }
  if(perks.hasPhoenixRevivalBonus) rows.push({id:'phoenix',name:'Strengthened Phoenix',behaviorId:phoenixBehaviorId,duration:300,uptime:percent(input.phoenixUptimePercent),
    assumption:'User-selected share of this round with the revival bonus already active. No automatic revival or life-loss prediction.'});
  return {rows,phases:buildTitlePerkPhases(rows),hasEffects:rows.some(row=>row.uptime>0),assumption:'Averages shrine and counter coverage and resolves active native stat stacks before averaging DPS.'};
}

export function usesJointEndingClock(enemy,endingGp,titleRows) {
  if (enemy.priorEndingTimer) return endingGp.length>0 ||
    titleRows.some(row=>row.id==='maginot' && row.uptimeMode==='auto');
  return endingGp.length>0 && enemy.postSpawnSeconds>0;
}

export function scheduledEndingRows(endingGp,automaticMaginot) {
  return automaticMaginot
    ? [{...automaticMaginot,duration:maginotTiming.localDurationSeconds},...endingGp] : endingGp;
}

// SC2_FIXED_4096: the scheduler already resolves fixed local durations. Only
// the wide probability weights are conditioned on the settled ToC phase.
export function settledEndingCombatPhases(enemy,rows,clock,settledScale=1) {
  if (!settledScale || !rows.length) return [{weight:1,active:[]}];
  return endingCombatPhases(enemy,rows,clock).map(phase=>({
    ...phase,weight:phase.active.length ? phase.weight*settledScale : 1+(phase.weight-1)*settledScale,
  })).filter(phase=>phase.weight>0);
}

// Distinct recipient clocks can expose active combinations absent from the
// reference clock. Replay each combination once and keep its per-entry weight.
export function mergeEndingCombatPhases(enemy,rows,defaultClock,recipientClocks,settledScale) {
  const merged=new Map();
  const add=(clock,entryId)=>settledEndingCombatPhases(enemy,rows,clock,settledScale).forEach(({weight,active})=>{
    const key=active.join(',');
    if (!merged.has(key)) merged.set(key,{weight:0,active,entries:new Map()});
    const phase=merged.get(key);
    if (entryId===null) phase.weight=weight;
    else phase.entries.set(entryId,weight);
  });
  add(defaultClock,null);
  const known=new Set();
  for (const [id,clock] of recipientClocks) {
    if (clock===defaultClock || clock===null) continue;
    known.add(id);
    add(clock,id);
  }
  return [...merged.values()].map(phase=>({...phase,
    weightFor:id=>known.has(id) ? phase.entries.get(id) ?? 0 : phase.weight,
  }));
}

export function buildTitlePerkPhases(rows) {
  let phases=[{weight:1,applications:[],active:[]}];
  for(const row of rows) {
    if (!(row.uptime>0)) continue;
    phases=phases.flatMap(phase=>[
      ...(row.uptime<1 ? [{...phase,weight:phase.weight*(1-row.uptime)}] : []),
      {weight:phase.weight*row.uptime,applications:[...phase.applications,behavior(row.behaviorId,1,row.name)],active:[...phase.active,row.id]},
    ]);
  }
  return phases;
}

// SC2_FIXED_4096: awarded upgrade points are integer behavior stacks. Resolve
// alongside jewel stacks to retain the shared 1000-stack cap; nominal points
// are not converted through a rounded percent. No failed-roll history is inferred.
export function upgradeMasterBonus(unit,profile,jewelApplications=[],excluded=false) {
  const requested=Number(unit.upgradeMasterStacks ?? 0);
  if (!Number.isInteger(requested)||requested<0||requested>1000) return {valid:false};
  // NA 23.5 locks the title dialog at the opening timer (29185–29204).
  // Unit upgrade commands only open on a later timer (32533–32557).
  const enabled=profile.combatStats.titlePerks?.active.includes(10)===true;
  const baseline=resolveStatApplications(jewelApplications);
  // Reserve the entered Armor points before crediting earned stacks. Native
  // Armor shares this behavior; older fitted entries can still use nominal AD.
  // Fractional legacy Armor leaves only whole-stack headroom.
  const jewelStacks=baseline.applications.find(app=>app.behaviorId==='DamageDouble243')?.count ?? 0;
  const armorPoints=Math.max(0,Number(unit.armor)||0);
  const awarded=Math.min(requested,Math.max(0,Math.floor(1000-jewelStacks-armorPoints)));
  const applications=enabled&&!excluded&&awarded>0 ? [behavior('DamageDouble243',awarded,'Upgrade Master earned bonus')] : [];
  const resolved=resolveStatApplications([...jewelApplications,...applications]);
  return {valid:true,requested,awarded:applications.length ? awarded : 0,enabled,excluded,applications,
    spellFractionDelta:resolved.damage.Spell.additive-baseline.damage.Spell.additive,
    physicalFractionDelta:resolved.damage.Ranged.additive-baseline.damage.Ranged.additive};
}
