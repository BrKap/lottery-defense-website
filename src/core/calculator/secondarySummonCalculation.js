import {liftedSpellTargeting} from './gravitonPrisonCalculation';
import {summonedRecipientPhases} from './recipientBuffCalculation';
import {nativeWeaponGrade} from './nativeWeaponCalculation';
import {catalogFixed,resolveStatApplications,scenarioApplications,fixedHitDamage} from './statStacking';
import {div,toNumber} from './fixedPoint';
import {nativeRankApplications} from './rankStatSources';
import {entryRankDistribution} from './entryRankCalculation';
import {phoenixSummonPhases} from './titlePerkCombat';

// SC2_FIXED_4096: the measured 18.4 timer dispatches at tick 295.
const refreshPeriod=seconds=>Math.ceil(toNumber(catalogFixed(seconds))*16)/16;

// SC2_FIXED_4096: setup, lifespan and clocks use native fixed operands.
// The initial offsets are unknown. Integrate the profile and rune waits
// across active local time for each possible difficulty tick bin.
function cannonWindows(model,before,after,lifetime,difficulty,periodic,runes,bless,snapshots) {
 const setup=toNumber(catalogFixed(model.periodicSp.setup)),end=setup+lifetime;
 const period=refreshPeriod(model.periodicSp.period),runePeriod=refreshPeriod(model.baseRune.period);
 const ticks=difficulty ? refreshPeriod(model.difficultyPeriod)*16 : 1;
 // A shrine and a counter can overlap. A cannon must predate each cast
 // independently. Integrate over its age, preserving shared stack caps.
 // God of Time advances an existing cannon twice as far during the cast.
 const durations=snapshots.map(app=>app.selectionDuration*(app.lateClock ? 2 : 1));
 const variants=Array.from({length:2**snapshots.length},(_,mask)=>snapshots.filter((_,i)=>mask & (1<<i)));
 const weights=new Float64Array(12*variants.length);
 for(let i=0;i<ticks;i++){
  const at=difficulty ? (i+.5)/16 : Infinity;
  const change=at*before;
  const age=t=>t<=at ? t*before : change+(t-at)*after;
  const world=x=>x<=change ? x/before : at+(x-change)/after;
  const blessShare=bless ? Math.min(1,world(model.startupBless.eligibleTicks/16)/period) : 0;
  const cuts=[setup,end,change,age(period),age(runePeriod),...durations.map(age)]
   .filter(x=>x>=setup && x<=end).sort((a,b)=>a-b);
  for(let j=1;j<cuts.length;j++){
   const left=cuts[j-1],right=cuts[j];
   if(right===left)continue;
   const start=world(left),stop=world(right);
   const share=(right-left)/(lifetime*ticks);
   // Group three profile states (waiting, refreshed, blessed) by rune
   // and difficulty state. With two timed selections the product reaches
   // degree four. Three-point Gauss quadrature integrates it exactly
   // between the cuts. Keep the simpler rule for ordinary refreshes.
   const offset=left>=change ? 6 : 0;
   const mid=(start+stop)/2,delta=(stop-start)*Math.sqrt(.6)/2;
   const nodes=durations.length ? [[mid-delta,5/18],[mid,8/18],[mid+delta,5/18]]
    : [[start,1/6],[mid,4/6],[stop,1/6]];
   for(const [time,w] of nodes){
    const received=periodic ? Math.min(1,time/period) : blessShare;
    const rune=runes ? Math.min(1,time/runePeriod) : 0;
    for(let mask=0;mask<variants.length;mask++){
     let mass=share*w;
     for(let k=0;k<durations.length;k++){
      const present=Math.min(1,time/durations[k]);
      mass*=mask & (1<<k) ? present : 1-present;
     }
     if(!mass)continue;
     const base=12*mask+offset;
     for(const [index,p] of [[0,1-received],[1,received-blessShare],[2,blessShare]]){
      weights[base+index]+=mass*p*(1-rune);
      weights[base+index+3]+=mass*p*rune;
     }
    }
   }
  }
 }
 return Array.from(weights,(share,i)=>({share,selected:variants[Math.floor(i/12)],difficultyActive:i%12>=6,baseRuneActive:i%6>=3,
  periodicSpActive:periodic && i%3!==0,startupBlessActive:i%3===2})).filter(row=>row.share>0);
}

// SC2_FIXED_4096: native literals, research multiplications, source behaviors and
// each attack hit use the fixed helpers. Uniform random means, lifetime/interval
// ratios, independent buff weights and active-attack shares remain wide averages.
// No first-hit, pursuit, cohort scheduling or timer rounding law is invented.
export function secondarySummonHits(unit,context,model) {
 const uptime=unit[model.uptimeField ?? 'broodlingAttackUptimePercent'] ?? 100;
 if(!Number.isFinite(uptime)||uptime<0||uptime>100)return null;
 const targeting=liftedSpellTargeting(model.targetPlane,context.liftTargeting);
 const targetAvailability=targeting?.availability ?? 1;
 const allowed=new Set(model.childBehaviors);
 const original=context.profile.combatStats;
 // Apply only individually verified child recipients. Periodic SP uses its
 // own player-wide application route and does not copy the parent's stats.
 // Recurring Maginot uses the child's clock for both attacks and timed life.
 const spBehaviors = new Set(model.periodicSp?.behaviors);
 const profileApps=(original.statApplications ?? []).filter(app=>app.count>0);
 const scenarioApps=model.difficultyPeriod ? scenarioApplications(context.scenario) : [];
 const difficulty=scenarioApps.filter(app=>app.source.startsWith('difficulty'));
 const spApplications=profileApps.filter(app=>{
  const source=app.source?.split(':')[0];
  return (source==='spUpgrades' && spBehaviors.has(app.behaviorId)) ||
   model.periodicProfile?.[source]?.includes(app.behaviorId) ||
   (model.periodicProfile && app.source==='Additional Rune average');
 });
 spApplications.push(...scenarioApps.filter(app=>app.source.startsWith('torment')));
 const runeApplications=profileApps.filter(app=>app.source?.startsWith('runes:') &&
   model.baseRune?.behaviors.includes(app.behaviorId));
 const windowsByClock=new Map();
 const blessBehaviors=new Set(model.startupBless?.behaviors);
 const blessApplications=(original.statApplications ?? []).filter(app=>app.count>0 &&
   blessBehaviors.has(app.behaviorId) && app.source?.startsWith('buffs: Bless'));
 const applications=(original.statApplications ?? []).filter(app=>allowed.has(app.behaviorId));
 const shrineApplications=(original.shrineApplications ?? []).filter(app=>allowed.has(app.behaviorId));
 const snapshots=(original.shrineApplications ?? []).filter(app=>
  app.selectionDuration>0 && model.snapshotBehaviors?.includes(app.behaviorId));
 const profile={...context.profile,combatStats:{...original,statApplications:applications,shrineApplications}};
 const grade=nativeWeaponGrade(model,original.stats ?? {});
 if(!grade)return null;
 const literal=(value=0)=>toNumber(catalogFixed(value));
 const meanLifetime=literal(model.lifetime)+literal(model.lifetimeRandomMax)/2;
 const phases=summonedRecipientPhases(unit,context,profile,model.friendlyBuffIds,meanLifetime);
 const meanLocalInterval=model.basePeriodTicks/16+(literal(model.randomDelayMin)+literal(model.randomDelayMax))/2;
 // A cannon rolls its own entry rank. Keep each outcome through fixed hit
 // arithmetic and enemy armor. Broodlings are excluded from the rank roll.
 const basicRankLevel=model.usesEntryRank ? original.basicRankLevel ?? 0 : null;
 const ranks=model.usesEntryRank
  ? entryRankDistribution(basicRankLevel,original.gp ?? 0)?.reverse()
  : [{rank:null,probability:1}];
 if(!ranks)return null;
 const samples=phases.flatMap(phase=>ranks.flatMap(({rank,probability})=>{
  const stats=phase.profile.combatStats;
  const shared=[
   ...[...(stats.statApplications ?? []),...stats.shrineApplications].filter(app=>allowed.has(app.behaviorId)),
   ...(rank ? nativeRankApplications(rank) : []),
  ];
  const initial=resolveStatApplications(shared);
  const godOfTime=context.godOfTimeFactor ?? 1;
  const beforeClock=div(initial.timeScale,godOfTime);
  if(!(beforeClock>0)||!(meanLocalInterval>0))return [null];
  // SC2_FIXED_4096: apply native stacks separately in each child phase.
  // The difficulty transition changes both setup and attack clocks.
  let windows=windowsByClock.get(beforeClock);
  if(!windows){
   const afterClock=difficulty.length ? div(resolveStatApplications([...shared,...difficulty]).timeScale,godOfTime) : beforeClock;
   if(!(afterClock>0))return [null];
   windows=difficulty.length || spApplications.length || runeApplications.length || blessApplications.length || snapshots.length
    ? cannonWindows(model,beforeClock,afterClock,meanLifetime,difficulty.length>0,
       spApplications.length>0,runeApplications.length>0,blessApplications.length>0,snapshots)
    : [{share:1,periodicSpActive:false,startupBlessActive:false,difficultyActive:false,baseRuneActive:false}];
   windowsByClock.set(beforeClock,windows);
  }
  return windows.flatMap(({share,selected=[],periodicSpActive,startupBlessActive,difficultyActive,baseRuneActive})=>{
   const childApplications=[...shared,...selected,...(difficultyActive ? difficulty : []),
    ...(periodicSpActive ? spApplications : []),...(baseRuneActive ? runeApplications : []),
    ...(startupBlessActive ? blessApplications : [])];
   const child=childApplications.length===shared.length ? initial : resolveStatApplications(childApplications);
   const time=div(child.timeScale,godOfTime),rate=div(child.attackRate,godOfTime);
   if(!(time>0)||!(rate>0))return null;
   const lifetime=meanLifetime/time,interval=meanLocalInterval/rate;
   const attacksPerCast=model.childrenPerCast*lifetime/interval*uptime/100*targetAvailability;
   return phoenixSummonPhases(original,lifetime).map(({weight,application})=>{
    const damage=application ? resolveStatApplications([...childApplications,application]).damage : child.damage;
    return {rank,...(snapshots.length ? {selectedBehaviors:selected.map(app=>app.behaviorId)} : {}),
     weight:phase.weight*probability*share*weight,hitDamage:fixedHitDamage(grade.gradedBase,damage[model.damageKind]),
     attacksPerCast,interval,lifetime,timeScale:time,attackRate:rate,active:phase.active ?? [],uptimes:phase.uptimes,periodicSpActive,startupBlessActive,difficultyActive,baseRuneActive};
   });
  });
 }));
 return samples.some(row=>!row) ? null : {name:model.name ?? 'Broodling',damageKind:model.damageKind,grade,meanLifetime,meanLocalInterval,basicRankLevel,attackUptimePercent:uptime,targetAvailability,prisonTargeting:targeting?.prisonFraction>0 ? {prisonFraction:targeting.prisonFraction} : null,phases:samples};
}
