import {entryEnergyRefill,energyWithRefill,nativeEnergyPerSecond} from './energyRefill';
import castModels from '../../data/euna/calculator/friendlyCastModels.json';
import personalModels from '../../data/euna/calculator/nativePersonalModels.json';
import {applyUnitUpgradeAccess} from './unitUpgradeAccess';
import {calculateJewelStats} from './damageCalculation';
import viperBuff from '../../data/euna/calculator/viperBuffModel.json';
import { unitCountEffects } from './unitCountCalculation';
import { add, mul, div, toNumber } from './fixedPoint';
import { behavior, catalogFixed, resolveUnitModifiers, resolveStatApplications } from './statStacking';
import { isAbilityEnabled } from './abilitySettings';

// SC2_FIXED_4096: convert retained native cost strings through catalogFixed.
const WILD_MUTATION = 'tyrannozor:WildMutationKR';
// SC2_FIXED_4096: measured occupancy is a probability. Apply catalog fields in the active phase only.
const aura='overmind:VoidSentryCombatChronoAura2';
const measuredAura=118/287;
export const FRIENDLY_BUFFS = [
  {id:aura,unitId:'overmind',name:'Overmind final damage',duration:16,
    fields:Object.fromEntries(['Spell','Melee','Ranged','Splash'].map(kind=>['DamageTotalMultiplier/'+kind,'0.05']))},
  {id:WILD_MUTATION,unitId:'tyrannozor',name:'Wild Mutation',duration:15,maxRecipients:5,excludesSelf:true,
    fields:{AttackSpeedMultiplier:'1.2'}},
  {id:'viper:BlindingCloud',unitId:'viper',behaviorId:'BlindingCloud',name:'Viper damage cloud',duration:viperBuff.cloudSeconds+viperBuff.tailSeconds},
  {id:'flower-power',unitId:'flower',behaviorId:'OracleRevelation',name:'Pollen of Power',duration:28},
  {id:'flower-wind',unitId:'flower',behaviorId:'OracleRevelation2',name:'Pollen of Wind',duration:28},
  {id:'stetmann:GuardianShield',unitId:'stetmann',behaviorId:'GuardianShield',name:'Photon Accelerator',duration:10,maxRecipients:castModels['stetmann:GuardianShield'].maxRecipients},
].map(buff=>({...buff,energyCost:toNumber(catalogFixed(castModels[buff.id].energyCost))}));
// SC2_FIXED_4096: behavior literals/hits use the normal fixed resolver. Uptime,
// target membership and independent phase weights are analytical expectations.
// Energy/duration uptime is an estimate: assumes continuous access to assigned
// targets. Integrated battle plans use individual provider/recipient clocks.
// Initial energy, competition, range and exact recasts are not simulated.
// Calls without config retain the older shared-clock compatibility path.
// SC2_FIXED_4096: provider/recipient clocks resolve their own native jewel,
// eligible LB and duplicate sources. Only clock/regen sources are selected;
// rank, Armor and physical damage do not change an energy cast budget.
function entryBudget(input,profile,scenario,units,{config,jewels=[]}) {
  const unit=applyUnitUpgradeAccess(input,jewels);
  const jewel=jewels.find(row=>row.entryId===unit.jewel);
  if(unit.jewel && unit.jewel!=='none' && !jewel)return {valid:false,reason:'Assigned jewel is missing.'};
  const result=calculateJewelStats(jewel,unit,config);
  if(result.status!=='supported')return {valid:false,reason:result.reason};
  const total=units.filter(row=>row.unitId===unit.unitId).reduce((sum,row)=>sum+Number(row.count),0);
  const lb=Number(unit.lb ?? 0),links=personalModels.units.overmind.personalUpgrades.limitBreakBehaviorIds;
  if(!Number.isInteger(lb)||lb<0||lb>=links.length)return {valid:false,reason:'Invalid limit break.'};
  const permanentBehaviors=config?.unitLibrary.find(row=>row.id===unit.unitId)?.nativeWeapon?.inherentBehaviorIds ?? [];
  const resolved=resolveUnitModifiers(profile,scenario,[
    ...permanentBehaviors.map(id=>behavior(id,1,'Permanent unit behavior')),
    ...result.statApplications,...unitCountEffects(unit.unitId,total).applications,
    ...(lb?[behavior(links[lb],1,'Buff clock limit break')]:[]),
  ]);
  resolved.worldEnergyRefill=entryEnergyRefill(profile,unit);
  return {valid:true,timeScale:resolved.timeScale,worldEnergyRefill:resolved.worldEnergyRefill,localRegen:Math.max(0,add(10,resolved.energyRegenBonus))};
}

const isAssigned=(targets,unit)=>targets===undefined || targets==='all' ||
  Array.isArray(targets) && targets.includes(unit.entryId);

export function isFriendlyBuffRecipient(buffId,unitId) {
  return !castModels[buffId]?.excludedRecipientIds?.includes(unitId);
}

// Wild Mutation needs another owned non-structure ground attacker as its cast
// target. Use the full placed build, even for a unit omitted from assignments.
// Only established exclusions enter this composition check: position, weapon
// suppression, unresolved forms and potential summons may still permit casts.
function hasWildMutationAnchor(units) {
  const excluded=castModels[WILD_MUTATION].excludedAnchorIds;
  const possible=units.reduce((count,unit)=>count+
    (excluded.includes(unit.unitId) ? 0 : Math.max(0,Number(unit.count)||0)),0);
  // Every Tyrannozor can target another Tyrannozor, including in its own row.
  return possible>1;
}

// SC2_FIXED_4096: native searches have integer limits. Equal slot shares
// across assigned units are wide averages. Each summon uses its parent's share.
export function assignedRecipientCount(buff,units,targets) {
  return units.reduce((count,unit)=>count+(isAssigned(targets,unit) &&
    isFriendlyBuffRecipient(buff.id,unit.unitId) ? Number(unit.count) : 0),0);
}

function limitedBuffRate(buff,providers,units,targets,recipient) {
  const recipientCount=assignedRecipientCount(buff,units,targets);
  return providers.reduce((rate,provider)=>{
    const eligible=recipientCount-Number(Boolean(buff.excludesSelf) && isAssigned(targets,provider));
    const peers=recipient ? provider.count-Number(Boolean(buff.excludesSelf) && recipient.entryId===provider.entryId)
      : recipientCount>0 ? provider.count*eligible/recipientCount : 0;
    return eligible>0 ? rate+peers*provider.rate*Math.min(1,buff.maxRecipients/eligible) : rate;
  },0);
}

export function resolveRecipientClock(unit,profile,scenario,units,options) {
  const budget=entryBudget(unit,profile,scenario,units,options);
  return budget.valid ? budget.timeScale : null;
}

// SC2_FIXED_4096: rates and phase coverage are analytical expectations of fixed
// regeneration, clock and duration operands; no timer alignment is simulated.
function planUptimes(plan,recipientClock,recipient = null) {
  return Object.fromEntries(FRIENDLY_BUFFS.map(buff=>{
    const choice=plan.settings.buffAssignments?.[buff.id];
    const duration=recipientClock>0 ? buff.unitId==='viper'
      ? add(viperBuff.cloudSeconds,div(viperBuff.tailSeconds,recipientClock))
      : div(buff.duration,recipientClock) : 0;
    // SC2_FIXED_4096: rates are analytical cast means. Native pollen searches
    // exclude Self. A grouped Flower entry still has only one excluded caster
    // per recipient, not the entire entry. Keep the explicit trio assumption.
    const selfProvider=buff.unitId==='flower' && recipient?.unitId==='flower'
      ? plan.providers[buff.id].find(row=>row.entryId===recipient.entryId) : null;
    const eligibleRate=buff.maxRecipients
      ? limitedBuffRate(buff,plan.providers[buff.id],plan.units,choice?.targets,recipient)
      : Math.max(0,plan.rates[buff.id]-(selfProvider?.rate ?? 0));
    const automatic=buff.id===aura ? Math.min(measuredAura,duration*Math.max(0,...plan.providers[buff.id].map(p=>p.rate)))
      : buff.unitId==='flower' && plan.flowerTrio ? 1 : eligibleRate*duration;
    const uptime=choice?.uptimeMode==='manual' ? Number(choice.uptimePercent)/100 : automatic;
    return [buff.id,isAbilityEnabled(plan.settings,buff.id) && plan.counts[buff.unitId]>0 ? Math.max(0,Math.min(1,uptime)) : 0];
  }));
}

export function createFriendlyBuffPlan(profile,units,settings,scenario,options) {
  const counts=Object.fromEntries(FRIENDLY_BUFFS.map(buff=>[buff.unitId,units.filter(u=>u.unitId===buff.unitId).reduce((sum,u)=>sum+Number(u.count),0)]));
  const flowerTrio=counts.flower>=3;
  settings={...settings,flowerTrio};
  const pollenSpells=['flower-power','flower-wind','flower-mist'].filter(id=>isAbilityEnabled(settings,id)).length;
  const providers={},rates={};
  const wildAnchor=hasWildMutationAnchor(options.placedUnits ?? units);
  for(const buff of FRIENDLY_BUFFS){
    providers[buff.id]=units.filter(u=>u.unitId===buff.unitId&&Number(u.count)>0).map(unit=>{
      const budget=entryBudget(unit,profile,scenario,options.placedUnits ?? units,options);
      if(!budget.valid)return {entryId:unit.entryId,count:Number(unit.count),rate:0,reason:budget.reason};
      const worldRegen=energyWithRefill(mul(budget.localRegen,budget.timeScale),budget);
      // SC2_FIXED_4096: native energy/cooldown operands use catalogFixed;
      // ratios remain continuous expected cast rates, not rounded world timers.
      // Equal energy/time shares preserve the existing pollen allocation model.
      const source=castModels[buff.id],energyCost=buff.energyCost;
      const localCooldown=toNumber(catalogFixed(source.localCooldown));
      const energyRate=energyCost ? worldRegen/energyCost : Infinity;
      const cooldownRate=budget.timeScale>0 ? localCooldown>0 ? budget.timeScale/localCooldown : Infinity : 0;
      const missingAnchor=buff.id===WILD_MUTATION && !wildAnchor;
      const rate=missingAnchor ? 0 : Math.min(energyRate,cooldownRate)/(buff.unitId==='flower'?Math.max(1,pollenSpells):1);
      return {entryId:unit.entryId,count:Number(unit.count),...budget,worldRegen,energyCost,localCooldown,energyRate,cooldownRate,rate,
        ...(missingAnchor ? {reason:'No other eligible Wild Mutation cast target in the build.'} : {})};
    });
    rates[buff.id]=providers[buff.id].reduce((sum,row)=>sum+row.rate*row.count,0);
  }
  const referenceClock=resolveUnitModifiers(profile,scenario).timeScale;
  const plan={settings,units,counts,flowerTrio,providers,rates,referenceClock};
  return {...plan,uptimes:planUptimes(plan,referenceClock)};
}

export function friendlyBuffUptimes(profile, units, settings, overmind, scenario, options) {
  if(options?.config)return createFriendlyBuffPlan(profile,units,settings,scenario,options).uptimes;
  const count=id=>units.filter(u=>u.unitId===id).reduce((n,u)=>n+Number(u.count),0);
  settings={...settings,flowerTrio:count('flower')>=3};
  const baseRegen=add(10,profile.combatStats.appliedStats?.energyRegenBonus ?? 0);
  const pollenSpells=['flower-power','flower-wind','flower-mist'].filter(id=>isAbilityEnabled(settings,id)).length;
  // SC2_FIXED_4096: cloud lifetime is world time; only the .625-local-second
  // tail and provider regeneration use the shared clock. Coverage is an
  // analytical average, assuming assigned targets remain inside each cloud.
  const time=scenario ? resolveUnitModifiers(profile,scenario).timeScale : profile.combatStats.appliedStats?.timeScale ?? 1;
  const cloudDuration=time>0 ? add(viperBuff.cloudSeconds,div(viperBuff.tailSeconds,time)) : 0;
  const wildAnchor=hasWildMutationAnchor(units);
  return Object.fromEntries(FRIENDLY_BUFFS.map(buff=>{
    const assigned=settings.buffAssignments?.[buff.id];
    const regen=Math.max(0,add(baseRegen,unitCountEffects(buff.unitId,count(buff.unitId)).energyRegenDelta));
    const automatic=buff.id===aura ? measuredAura : buff.maxRecipients ? limitedBuffRate(buff,units.filter(unit=>unit.unitId===buff.unitId)
      .map(unit=>({...unit,count:Number(unit.count),rate:buff.id===WILD_MUTATION&&!wildAnchor ? 0 : regen/buff.energyCost})),units,assigned?.targets)*buff.duration
      : buff.unitId==='viper' ? count('viper')*cloudDuration*nativeEnergyPerSecond(mul(regen,time))/buff.energyCost : buff.unitId==='flower' && count('flower')>=3 ? 1
      : count(buff.unitId)*buff.duration*regen/buff.energyCost/(buff.unitId==='flower' ? Math.max(1,pollenSpells) : 1);
    const uptime=assigned?.uptimeMode==='manual' ? Number(assigned.uptimePercent)/100 : automatic;
    return [buff.id,isAbilityEnabled(settings,buff.id) && count(buff.unitId)>0 ? Math.max(0,Math.min(1,uptime)) : 0];
  }));
}
// SC2_FIXED_4096: independently created attackers can supply their own resolved
// recipient clock and native-qualified buff whitelist. Parent assignments still
// select their entry; neither parent upgrade clocks nor eligibility transfer.
// SC2_FIXED_4096: resolve each short-lived summon clock separately. Its age
// and the time since the most recent recipient search are wide averages.
// A full-phase control without a duration remains active throughout.
export function summonedRecipientPhases(unit,context,profile,eligibleBuffIds,meanLifetime) {
  const {statApplications,shrineApplications}=profile.combatStats;
  const selected=shrineApplications.filter(app=>app.selectionDuration>0);
  const fixed=shrineApplications.filter(app=>!(app.selectionDuration>0));
  const phasesFor=(apps,weight)=>{
    const recipientClock=resolveStatApplications([...statApplications,...apps]).timeScale;
    const child={...profile,combatStats:{...profile.combatStats,shrineApplications:apps}};
    const rows=recipientBuffPhases(unit,{...context,profile:child},{recipientClock,eligibleBuffIds})
      ?? [{weight:1,profile:child}];
    return rows.map(row=>({...row,recipientClock,weight:row.weight*weight}));
  };
  if(!selected.length)return phasesFor(fixed,1);
  const clock=resolveStatApplications([...statApplications,...fixed]).timeScale;
  if(!(clock>0 && meanLifetime>0))return phasesFor(fixed,1);
  const span=meanLifetime/clock;
  // God of Time advances an already living child at twice its normal rate.
  // Split by age before mixing the shrine and counter. Both can award
  // the same behavior, which the downstream fixed resolver caps at one.
  const durations=selected.map(app=>app.selectionDuration*(app.lateClock ? 2 : 1));
  const cuts=[0,...durations.filter(d=>d<span),span].sort((a,b)=>a-b);
  const weights=new Float64Array(2**selected.length);
  for(let i=1;i<cuts.length;i++){
    const left=cuts[i-1],right=cuts[i];
    if(left===right)continue;
    // Simpson's rule integrates the product of at most two linear chances.
    for(const [age,w] of [[left,1],[(left+right)/2,4],[right,1]]){
      const chances=durations.map(d=>Math.min(1,age/d));
      for(let mask=0;mask<weights.length;mask++){
        let mass=w*(right-left)/(6*span);
        for(let j=0;j<chances.length;j++)mass*=(mask & (1<<j)) ? chances[j] : 1-chances[j];
        weights[mask]+=mass;
      }
    }
  }
  return Array.from(weights).flatMap((weight,mask)=>weight>0
    ? phasesFor([...fixed,...selected.filter((_,i)=>mask & (1<<i))],weight) : []);
}

export function recipientBuffPhases(unit, context, options = {}) {
  if (!context.recipientBuffContext) return null;
  const {settings,overmindFd,units,plan}=context.recipientBuffContext;
  let uptimes=context.recipientBuffContext.uptimes;
  if(plan){
    const recipient=options.recipientClock===undefined ? entryBudget(unit,context.profile,context.scenario,units,context) : {valid:true,timeScale:options.recipientClock};
    if(recipient.valid)uptimes=planUptimes(plan,recipient.timeScale,unit);
  }
  const original=context.profile.combatStats;
  if (!original.statApplications) return null; // Compatibility-only profiles retain their existing route.
  const stats={...original.stats};
  const hadPower=original.statApplications.some(a=>a.behaviorId==='OracleRevelation');
  const hadWind=original.statApplications.some(a=>a.behaviorId==='OracleRevelation2');
  stats.attackDamage-=hadPower ? 20 : 0;stats.skillDamage-=hadPower ? 40 : 0;stats.attackSpeed-=hadWind ? 15 : 0;
  stats.finalDamage-=overmindFd;
  const applications=original.statApplications.filter(a=>!['OracleRevelation','OracleRevelation2'].includes(a.behaviorId) && a.source!=='Overmind FD uptime estimate');
  const appliedUptimes={...uptimes};
  let phases=[{weight:1,stats,applications,active:[]}];
  for (const buff of FRIENDLY_BUFFS) {
    const targets=settings.buffAssignments?.[buff.id]?.targets;
    const assigned=isAssigned(targets,unit);
    // Pollen search excludes the caster. A single Flower cannot pollen itself.
    const selfOnly=(buff.unitId==='flower' || buff.excludesSelf) && unit.unitId===buff.unitId &&
      units.filter(u=>u.unitId===buff.unitId).reduce((n,u)=>n+Number(u.count),0)<=1;
    // Complete native cloud control covers these acquisition forms. Magazine
    // children were not tested and must not inherit their parent's cloud bonus.
    const cloudEligible=buff.unitId!=='viper' || viperBuff.eligibleUnitIds.includes(unit.unitId) && !context.config.unitLibrary.find(row=>row.id===unit.unitId)?.nativeWeapon?.magazine;
    const eligible=isFriendlyBuffRecipient(buff.id,unit.unitId) &&
      (options.eligibleBuffIds ? options.eligibleBuffIds.includes(buff.id) : cloudEligible);
    const uptime=assigned && !selfOnly && eligible ? uptimes[buff.id] : 0;
    appliedUptimes[buff.id]=uptime;
    if (!(uptime>0)) continue;
    const apply=phase=>{
      const adjusted={...phase.stats};
      if (buff.id===aura) adjusted.finalDamage+=5;
      if (buff.id==='viper:BlindingCloud') adjusted.attackDamage+=viperBuff.physicalPercent;
      if (buff.id==='flower-power') {adjusted.attackDamage+=20;adjusted.skillDamage+=40;}
      if (buff.id==='flower-wind' || buff.id==='stetmann:GuardianShield') adjusted.attackSpeed+=15;
      const application=buff.fields ? {fields:buff.fields,count:1,source:buff.name,evidence:'catalog-23.5'}
        : behavior(buff.behaviorId,1,buff.name);
      return {weight:phase.weight*uptime,stats:adjusted,applications:[...phase.applications,application],
        active:[...phase.active,buff.id]};
    };
    phases=phases.flatMap(phase=>uptime>=1 ? [apply(phase)] : [{...phase,weight:phase.weight*(1-uptime)},apply(phase)]);
  }
  return phases.map(phase=>({...phase,uptimes:appliedUptimes,profile:{...context.profile,combatStats:{...original,stats:phase.stats,statApplications:phase.applications}}}));
}
