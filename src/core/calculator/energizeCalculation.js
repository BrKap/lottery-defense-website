import model from '../../data/euna/calculator/energizeModel.json';
import personalModels from '../../data/euna/calculator/nativePersonalModels.json';
import shadowCannon from '../../data/euna/calculator/shadowCannonModel.json';
import prideYamato from '../../data/euna/calculator/prideYamatoModel.json';
import yamatoSpells from '../../data/euna/calculator/secondarySpellModels.json';
import energyBolts from '../../data/euna/calculator/energyBoltModels.json';
import zeusRepel from '../../data/euna/calculator/zeusRepelModels.json';
import warp from '../../data/euna/calculator/hologramWarpModel.json';
import enemyAmplifiers from '../../data/euna/calculator/enemyAmplifierModels.json';
import pulseGrenades from '../../data/euna/calculator/pulseGrenadeModels.json';
import corruptionBombs from '../../data/euna/calculator/corruptionBombModels.json';
import splashSpells from '../../data/euna/calculator/splashSpellModels.json';
import supportSpells from '../../data/euna/calculator/supportAbilityModels.json';
import friendlyCasts from '../../data/euna/calculator/friendlyCastModels.json';
import flowerMist from '../../data/euna/calculator/flowerMistModel.json';
import voidThrasherSpells from '../../data/euna/calculator/voidThrasherModels.json';
import {calculateJewelStats,calculateUnitDamage} from './damageCalculation';
import {applyUnitUpgradeAccess,hasTanzaniteTransfer} from './unitUpgradeAccess';
import {nativePersonalApplications} from './nativePersonalUpgrades';
import {unitCountEffects} from './unitCountCalculation';
import {catalogFixed,resolveUnitModifiers} from './statStacking';
import {add,mul,toNumber} from './fixedPoint';
import {isAbilityEnabled} from './abilitySettings';
import {energyWithRefill,entryEnergyRefill,nativeEnergyPerSecond} from './energyRefill';
export const ENERGIZE_ID='artosilope:MothershipCoreEnergize';
export const energizeCapacity=id=>model.recipientCapacity[id] ?? 0;
const voidMissile=voidThrasherSpells[0];
const cooldownLimitedSpells=new Map([
  shadowCannon,voidMissile,prideYamato,...yamatoSpells,...energyBolts,...zeusRepel,warp,...enemyAmplifiers,
  ...pulseGrenades,...corruptionBombs,...splashSpells,supportSpells.hybridlope,
].map(spell=>[spell.id,spell]));
for(const spell of [friendlyCasts['flower-power'],friendlyCasts['flower-wind'],flowerMist]) {
 cooldownLimitedSpells.set('flower:'+(spell.catalogAbilityId ?? spell.behaviorId),spell);
}

// SC2_FIXED_4096: resolve local gates from fixed catalog operands. The
// sustained energy rate is a wide average, including acquisition limits.
function localSpendLimit(spell) {
 if(!spell?.energyCost)return Infinity;
 const interval=Math.max(
   toNumber(catalogFixed(spell.minimumLocalInterval ?? spell.localCooldown ?? spell.cooldown ?? 0)),
   toNumber(catalogFixed(spell.localAcquisitionFloor ?? 0)));
 return interval>0 ? toNumber(catalogFixed(spell.energyCost))/interval : Infinity;
}

// Each cast chooses one eligible recipient. The shared mean cast rate per
// selected unit is S = sum(groupCount * rate / eligibleRecipients). A
// selected caster receives S minus its own contribution, rate / eligibleRecipients.
// Rearranging gives each rate as a clipped affine function of S. Starting
// from native/assigned supply excludes a self-starting loop with no energy.
// SC2_FIXED_4096: gain uses a fixed per-pulse transfer. The solve is a wide
// expected rate, with no native tick scheduling or quantization.
function applyProviderFeedback(routes,gain) {
 if (!(gain>0) || routes.reduce((sum,route)=>sum+route.provider.count,0)<2 || !routes.some(route=>route.gain>0 && route.exchangeCap>route.provider.rate)
     || !routes.some(route=>route.provider.rate>0)) return;
 const rateAt=(route,shared)=>route.gain>0
   ? Math.max(route.provider.rate,Math.min(route.exchangeCap,
       (route.requested+route.gain*shared)/(1+route.gain/route.provider.eligibleRecipients)))
   : route.provider.rate;
 let lower=0;
 let upper=routes.reduce((sum,route)=>sum+route.exchangeCap*route.share,0);
 // F(S)-S is concave with a positive value at zero when the exchange has a
 // supply, and nonpositive at the sum of the per-provider caps.
 for(let step=0;step<48;step++) {
  const shared=(lower+upper)/2;
  const supplied=routes.reduce((sum,route)=>sum+rateAt(route,shared)*route.share,0);
  if(supplied>shared) lower=shared;
  else upper=shared;
 }
 const shared=(lower+upper)/2;
 const rates=routes.map(route=>rateAt(route,shared));
 routes.forEach((route,i)=>{route.provider.rate=rates[i];});
}
// SC2_FIXED_4096: native local regen, world clock and per-pulse capacity product
// use fixed helpers. Counts, shares, useful transfer and cast rates are wide
// averages. A single shared cast budget is divided among eligible recipients;
// this is not a unit regeneration modifier or a native casting simulation.
export function calculateEnergizePlan(profile,units,settings,scenario,{config,jewels=[],placedUnits=units}) {
 const choice=settings.energize ?? {},targets=choice.targets ?? [];
 const requestedRecipients=units.filter(u=>Number(u.count)>0&&energizeCapacity(u.unitId)>0&&(targets==='all'||targets.includes(u.entryId)));
 const manual=choice.castsPerMinute!=null;
 const flowerTrio=units.filter(unit=>unit.unitId==='flower').reduce((n,unit)=>n+Number(unit.count),0)>=3;
 const refillByEntry={},providers=[],routes=[];
 if(!isAbilityEnabled(settings,ENERGIZE_ID))return {refillByEntry,providers,totalCastsPerSecond:0,feedbackCastsPerSecond:0,disabled:true};
 const headroom=new Map();
 const spenders=manual ? requestedRecipients : requestedRecipients.filter(unit=>{
  const enabled=model.energySpenders[unit.unitId].filter(id=>isAbilityEnabled({...settings,flowerTrio},id));
  if(!enabled.length)return false;
  const template=config.unitLibrary.find(row=>row.id===unit.unitId);
  const cycle=template?.nativeWeapon?.abilityCycle;
  const summon=template?.summonModel;
  const scanSpender=enabled.length===1 && (
    cycle?.kind==='energy-autocast' && enabled[0]===cycle.id ? cycle :
    summon?.acquisitionTicks && enabled[0]===summon.abilityId ? summon : null);
  const repel=enabled.length===1 && cycle?.kind==='empirical-energy' && enabled[0]===cycle.id;
  if(repel && unit.autocastEfficiencyPercent===0)return false;
  const stagedSpender=enabled.length===1 && cycle?.scaledFinish!=null && enabled[0]===cycle.id;
  const spell=cooldownLimitedSpells.get(enabled[0]);
  // Both pollen planners divide each enabled cast rate by the spell count.
  // Power and Wind spend 300/15, Mist spends 100/5, sharing one pool.
  const localLimit=unit.unitId==='flower'
    ? enabled.reduce((sum,id)=>sum+localSpendLimit(cooldownLimitedSpells.get(id)),0)/enabled.length
    : enabled.length===1 ? localSpendLimit(spell) : Infinity;
  if(scanSpender || stagedSpender || repel || Number.isFinite(localLimit) || spell===voidMissile) {
   const totalCount=placedUnits.filter(row=>row.unitId===unit.unitId).reduce((sum,row)=>sum+Number(row.count),0);
   const {details}=calculateUnitDamage(unit,{config,jewels,scenario,profile,totalCount,primaryOnly:true});
   const applied=details?.appliedStats;
   // SC2_FIXED_4096: resolve the recipient's native regen and clock first.
   // Measured refill stays in world time, and sustained spending is a wide rate.
   const regen=spell && applied
     ? energyWithRefill(mul(Math.max(0,add(spell.baseEnergyRegen,applied.energyRegenBonus)),applied.timeScale),applied)
     : details?.abilityTiming?.energyRegen;
   if(Number.isFinite(regen)) {
    // Void Missile, Seeker and Spawn Locusts have observed world-time
    // floors. Local cooldowns use the recipient's personal clock.
    const worldLimit=spell===voidMissile ? spell.energyCost/details.channelActivity?.castFloorSeconds
     : repel ? cycle.energyCost*16 // Repel empties its entire pool at most once per game tick.
     : stagedSpender ? cycle.energyCost/details.abilityTiming.minimumInterval
     : scanSpender ? scanSpender.energyCost/(scanSpender.acquisitionTicks/16) : localLimit*applied.timeScale;
    if(Number.isFinite(worldLimit)) headroom.set(unit.entryId,Math.max(0,worldLimit-regen));
   }
  }
  return headroom.get(unit.entryId)!==0;
 });
 const spenderCount=spenders.reduce((sum,unit)=>sum+Number(unit.count),0);
 // A single selected Artosilope with no other recipient cannot spend the
 // incoming refill on Energize, since the ability cannot target itself.
 const selected=manual || spenderCount>1 ? spenders : spenders.filter(unit=>unit.unitId!=='artosilope');
 const useful=Math.max(0,Math.min(100,Number(choice.usefulPercent ?? 100)))/100;
 const recipientIds=new Set(selected.map(unit=>unit.entryId));
 const recipientCount=selected.reduce((sum,unit)=>sum+Number(unit.count),0);
 const saturatedRecipientIds=requestedRecipients.filter(unit=>headroom.get(unit.entryId)===0).map(unit=>unit.entryId);
 const idleRecipientIds=requestedRecipients.filter(unit=>!recipientIds.has(unit.entryId)&&headroom.get(unit.entryId)!==0).map(unit=>unit.entryId);
 const peerRefill=mul(energizeCapacity('artosilope'),model.pulseFractionUnits/4096)*model.pulses*useful;
 const gain=peerRefill/model.energyCost;
 const sourceCount=placedUnits.filter(u=>u.unitId==='artosilope').reduce((n,u)=>n+Number(u.count),0);
 for(const input of units.filter(u=>u.unitId==='artosilope'&&Number(u.count)>0)){
  const unit=applyUnitUpgradeAccess(input,jewels),jewel=jewels.find(j=>j.entryId===unit.jewel);
  const j=calculateJewelStats(jewel,unit,config);
  if(j.status!=='supported'||unit.jewel&&unit.jewel!=='none'&&!jewel){providers.push({entryId:unit.entryId,count:Number(unit.count),rate:0,reason:'Assigned provider jewel cannot be resolved.'});continue;}
  const personal=nativePersonalApplications(personalModels.units[unit.unitId]??personalModels.legacyUnits[unit.unitId],unit,{overmindEnabled:false,transferred:hasTanzaniteTransfer(unit,jewels)});
  if(personal?.valid===false){providers.push({entryId:unit.entryId,count:Number(unit.count),rate:0,reason:personal.reason});continue;}
  const applied=resolveUnitModifiers(profile,scenario,[...j.statApplications,...unitCountEffects(unit.unitId,sourceCount).applications,...(personal?.applications ?? [])]);
  const nativeWorldRegen=nativeEnergyPerSecond(mul(Math.max(0,add(model.baseEnergyRegen,applied.energyRegenBonus)),applied.timeScale));
  const automaticFloor=applied.timeScale>0 ? Math.ceil(16*model.castFloorLocalSeconds/applied.timeScale)/16+model.castFloorGlobalSeconds : Infinity;
  const floor=choice.minimumCastInterval==null ? automaticFloor : Math.max(.0625,Number(choice.minimumCastInterval));
  const requested=manual ? Math.max(0,Number(choice.castsPerMinute))/60 : (nativeWorldRegen+entryEnergyRefill(profile,unit))/model.energyCost;
  const receivesFeedback=recipientIds.has(unit.entryId);
  const eligibleRecipients=recipientCount-Number(receivesFeedback);
  const cap=eligibleRecipients>0&&applied.timeScale>0 ? 1/floor : 0;
  const baseRate=Math.min(requested,cap);
  const provider={entryId:unit.entryId,count:Number(unit.count),rate:baseRate,baseRate,nativeWorldRegen,
    timeScale:applied.timeScale,nativeMinimumCastInterval:automaticFloor,minimumCastInterval:floor,mode:manual?'manual-cast-average':'native-energy-budget',eligibleRecipients};
  providers.push(provider);
  if(!(cap>0))continue;
  // SC2_FIXED_4096: the native 2-second exchange gap is a fixed operand.
  // Its ratio to provider clock is an analytical cap for feedback. Native
  // regeneration and Healing Shrine supply can already support a higher rate.
  const exchangeCap=receivesFeedback ? Math.max(baseRate,Math.min(cap,applied.timeScale/model.exchangeLocalSeconds)) : baseRate;
  routes.push({provider,requested,exchangeCap,gain:receivesFeedback ? gain : 0,share:provider.count/eligibleRecipients});
 }
 if(!manual)applyProviderFeedback(routes,gain);
 for(const {provider,share} of routes) {
  if(!provider.rate)continue;
  for(const target of selected) {
   const count=Number(target.count);
   const recipientShare=(count-Number(target.entryId===provider.entryId))/count;
   if(!(recipientShare>0))continue;
   const pulse=mul(energizeCapacity(target.unitId),model.pulseFractionUnits/4096);
   const refill=provider.rate*share*recipientShare*pulse*model.pulses*useful;
   refillByEntry[target.entryId]=(refillByEntry[target.entryId]??0)+refill;
  }
 }
 for(const [id,capacity] of headroom) {
  if(refillByEntry[id]>capacity)refillByEntry[id]=capacity;
 }
 const totalCastsPerSecond=providers.reduce((n,p)=>n+p.rate*p.count,0);
 const feedbackCastsPerSecond=routes.reduce((n,{provider:p})=>n+(p.rate-p.baseRate)*p.count,0);
 return {refillByEntry,providers,totalCastsPerSecond,feedbackCastsPerSecond,idleRecipientIds,saturatedRecipientIds,usefulPercent:useful*100,
  assumption:'Automatic casts share refill among selected units with spending opportunities. The energy-autocast cast limit caps useful refill where modeled. Manual cast rates use the selected recipients. Automatic rates include assigned Healing Shrine transfers and seeded provider exchange. Actual target choice and initial energy remain approximate. Ordinary attack loss uses paired native casts and weapon-hit counts.'};
}
