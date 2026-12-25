import {trialCache} from './optimizerCombatCache.js';
import {q} from './fixedPoint.js';

// Vite rewrites this URL for both root and GitHub Pages deployments.
// Node tests use the identical artifact directly from disk.
async function compile() {
  const url=new URL('./spOptimizer.wasm',import.meta.url);
  if(url.protocol==='file:' && typeof process!=='undefined' && process.versions?.node) {
    const fs='node:fs/promises';
    return WebAssembly.compile(await (await import(/* @vite-ignore */ fs)).readFile(url));
  }
  const response=await fetch(url);
  if(!response.ok) throw new Error('Damage engine download failed ('+response.status+').');
  return WebAssembly.compile(await response.arrayBuffer());
}

export const damageModule=await compile().catch(error=>{
  if(typeof document!=='undefined') {
    const root=document.getElementById('root');
    if(root) root.textContent='The damage calculator could not load WebAssembly. Refresh the page to retry.';
  }
  throw error;
});
// Only search instances call back into the host. Scoring has its own
// memory, so growing it cannot invalidate an in-flight allocation.
const noSearch=()=>{throw new Error('Unexpected optimizer callback during damage calculation.');};
const wasm=new WebAssembly.Instance(damageModule,{battle:{
  field:noSearch,cost:noSearch,score:noSearch,emit:noSearch,
}}).exports;

// SC2_FIXED_4096: convert decimal inputs exactly once at the boundary.
// The engine owns the growable buffer. Refresh views after allocation.
let view;

// SC2_FIXED_4096: these Rust exports operate on wide sample averages.
export const {weighted_coverage:weightedCoverage,psi_interval:psiInterval,
  psi_neighbors:psiNeighbors,delivery_rate:deliveryRate,window_rate:windowRate}=wasm;

// SC2_FIXED_4096: the caller supplies fixed attack speed and local clock.
// The Rust result is a fractional expectation in game seconds.
export function meanWeaponInterval(profile,speed,clock,packets) {
  const [,kind,period,min,max,wind,back,half,normal,double,quad]=profile;
  return wasm.weapon_interval(speed,clock,packets,kind,period,min,max,wind,back,half,normal,double,quad);
}
function buffer(size) {
  // IO only grows. A WASM memory growth detaches the old view. The
  // only other IO resizer (roll_weights) invalidates it explicitly.
  if (view && view.length && view.length>=size) return view;
  const ptr=wasm.packet_buffer(size);
  if(view?.buffer!==wasm.memory.buffer || view.byteOffset!==ptr || view.length<size)
    view=new Float64Array(wasm.memory.buffer,ptr,size);
  return view;
}
function inputs(damage,armor,reduction,minimum,factors,output=0) {
  const data=buffer(4+factors.length+output);
  data[0]=q(damage)*4096;
  data[1]=q(armor)*4096;
  data[2]=q(reduction)*4096;
  data[3]=q(minimum)*4096;
  for(let i=0;i<factors.length;i++) data[4+i]=q(factors[i])*4096;
  return data;
}
function check(result) {
  if(!result) throw new RangeError('Fixed-point result exceeds exact numeric display range.');
}

export function armorHit(shield,damage,armor,reduction,formula,minimum) {
  const data=inputs(damage,armor,reduction,minimum,[]);
  check(wasm.armor_hit(shield,formula==='ratio'));
  return data[0]/4096;
}

export function rustPacket(shield,damage,factors,armor,reduction,formula,minimum) {
  const data=inputs(damage,armor,reduction,minimum,factors);
  check(wasm.resolve_packet(factors.length,shield,formula==='ratio'));
  const dealt=data[0]/4096;
  return shield ? {dealt,absorbed:data[1]/4096} : {dealt,credit:data[1]/4096};
}

export function rustBreak(hit,damage,shield,life,armor,reduction,formula) {
  const data=inputs(hit,damage,shield,0,[armor,reduction]);
  data[3]=life;
  check(wasm.resolve_break(formula==='ratio'));
  return {lifeLoss:data[0],absorbed:data[1]/4096};
}

export function applyDamageResponses(hit,factors,{minimumDamage=0,shielded=false}={}) {
  const data=inputs(hit,0,0,minimumDamage,factors);
  check(wasm.response(factors.length,shielded));
  return data[0]/4096;
}

function validateRolls(trials,chance) {
  if(!Number.isSafeInteger(trials)||trials<0||!(chance>=0 && chance<=1))
    throw new RangeError('Invalid multi-critical distribution.');
}
export function bonusHitOutcomes(trials,chance) {
  validateRolls(trials,chance);
  view=undefined;
  const size=wasm.roll_weights(trials,chance);
  const data=buffer(size),out=[];
  for(let i=0;i<size;i+=2) out.push({hits:data[i],weight:data[i+1]});
  return out;
}

export function rustCritical(absorbed,factors,critical,shield,pool,boundary) {
  const {trials=0,pMultiCrit=0,pCrit,averageMC=0,criticalScalar,multiCriticalScalar=0,combinedMultiCrit}=critical;
  validateRolls(trials,pMultiCrit);
  const start=4+factors.length;
  const size=boundary ? 3*(trials+2) : 1;
  inputs(absorbed,criticalScalar,multiCriticalScalar,critical.sourceFraction ?? 1,factors,size);
  const count=wasm.resolve_critical(factors.length,trials,pMultiCrit,averageMC,pCrit,shield,pool,Boolean(combinedMultiCrit),boundary);
  check(count);
  const data=buffer(start+size);
  if(!boundary) return data[start];
  const outcomes=[];
  for(let i=start;i<start+3*count;i+=3)
    outcomes.push({shield:data[i],lifeLoss:data[i+1],weight:data[i+2]});
  return outcomes;
}

// SC2_FIXED_4096: pack all active phases in one call. The header is
// shared with weapon_hits. Armor and modifiers are fixed ticks, while
// weights, probabilities and expected attack counts stay unquantized.
export function weaponHits(damage,reduction,minimum,life,shield,lifeFormula,shieldFormula,phases,critical,armorFor) {
  let size=12;
  for(const phase of phases) if(phase.weight>0) size+=4+phase.factors.length;
  const data=buffer(size);
  const {trials=0,pMultiCrit=0,averageMC=0,criticalScalar=0,multiCriticalScalar=0,pCrit=0,combinedMultiCrit}=critical;
  validateRolls(trials,pMultiCrit);
  data[0]=q(damage)*4096;
  data[1]=q(criticalScalar)*4096;
  data[2]=q(reduction)*4096;
  data[3]=q(minimum)*4096;
  data[4]=q(multiCriticalScalar)*4096;
  data[5]=trials;
  data[6]=pMultiCrit;
  data[7]=averageMC;
  data[8]=combinedMultiCrit ? 1 : 0;
  data[9]=pCrit;
  data[10]=typeof critical==='number' ? critical : NaN;
  data[11]=q(critical.sourceFraction ?? 1)*4096;
  let i=12,count=0;
  for(const phase of phases) {
    if(!(phase.weight>0)) continue;
    count++;
    data[i++]=phase.weight;
    data[i++]=q(armorFor(phase,false))*4096;
    data[i++]=q(armorFor(phase,true))*4096;
    data[i++]=phase.factors.length;
    for(const factor of phase.factors) data[i++]=q(factor)*4096;
  }
  // SC2_FIXED_4096: reuse an unchanged unit hit across upgrades only
  // when the entire packed packet, phase weights and enemy pools match.
  // The hash selects a slot. Even a collision must pass exact comparison.
  let slot,inputs;
  if (trialCache && size<=512) {
    let hash=0;
    for (let j=0;j<size;j++) hash=Math.imul(hash,31)+(data[j]|0);
    slot=hash & 1023;
    const prev=trialCache.hits[slot];
    if (prev && prev.life===life && prev.shield===shield && prev.lifeFormula===lifeFormula &&
        prev.shieldFormula===shieldFormula && prev.inputs.length===size) {
      let j=0;
      while (j<size && Object.is(prev.inputs[j],data[j])) j++;
      if (j===size) return {...prev.result};
    }
    inputs=data.slice(0,size);
  }
  check(wasm.weapon_hits(count,life,shield,lifeFormula==='ratio',shieldFormula==='ratio'));
  const out=buffer(size);
  const result={healthHit:out[0],shieldHit:out[1],healthRate:out[2],shieldRate:out[3],attacks:out[4]};
  if (inputs) trialCache.hits[slot]={inputs,life,shield,lifeFormula,shieldFormula,result:{...result}};
  return result;
}

// SC2_FIXED_4096: only fixed critical operands are scaled. The other
// interfaces pass analytical rates, counts and already resolved hits.
export function criticalProfile(cc,mc,kind,nominal,merge,reduction) {
  const data=buffer(8);
  check(wasm.crit_profile(cc,mc,kind==='Ranged'?1:kind==='Splash'?2:0,
    q(nominal)*4096,q(merge)*4096,reduction*4096));
  const [pCrit,pMultiCrit,extraMC,trials,averageMC,criticalScalar,multiCriticalScalar,multiplier]=data;
  return {pCrit,pMultiCrit,extraMC,trials,averageMC,criticalScalar,multiCriticalScalar,multiplier};
}

export function unitDps(direct,area,penetration,attacks,seconds,adjustment,share,count,opening) {
  const data=buffer(3);
  wasm.unit_dps(direct,area,penetration,attacks,seconds,adjustment,share,count,opening);
  return {perUnitDps:data[0],hitsPerSecond:data[1],fullDps:data[2]};
}

export function spellDps(primary,initial,child,additional,rings=[]) {
  const data=buffer((additional.length+rings.length)*2);
  let i=0;
  for(const hit of additional) {
    data[i++]=hit.equivalentDps;
    data[i++]=hit.count;
  }
  for(const ring of rings) {
    data[i++]=ring.equivalentDps;
    data[i++]=ring.targets;
  }
  return wasm.spell_dps(primary,initial,child,additional.length,rings.length);
}

export function armyDps(ordinary,uptime,mt,spread,secondary,thrashers,spells,shrine) {
  const data=buffer(Math.max(7,thrashers.length+spells.length));
  let i=0;
  for(const row of thrashers) data[i++]=row.fullDps;
  for(const row of spells) data[i++]=row.fullDps;
  wasm.army_dps(ordinary,uptime,mt,spread,secondary,thrashers.length,spells.length,shrine!==undefined,shrine??0);
  const [primaryMultiTargetDps,primaryDps,thrasherDps,secondarySpellDps,secondaryMultiTargetDps,multiTargetDps,spellInclusiveDps]=data;
  return {primaryMultiTargetDps,primaryDps,thrasherDps,secondarySpellDps,secondaryMultiTargetDps,multiTargetDps,spellInclusiveDps};
}
