import {lineSweepProbability} from './lineSweepSpread';
import {catalogFixed} from './statStacking';
import {fixedAdd,fixedMultiply,fixedDivide,toNumber} from './fixedPoint';

// SC2_FIXED_4096: radius + recipient body size uses native fixed operands.
// Target distances, heading integrals and expected pulse counts remain wide
// statistical means. Pulse centers are a disclosed average path approximation,
// not exact engine positions or a simulation time step.
export function movingPulseRadius(model,bodyRadius=0) {
 const radius=Number(model?.splashRings?.[0]?.radius);
 if(!Number.isFinite(radius)||radius<=0||!Number.isFinite(bodyRadius)||bodyRadius<0)return null;
 return model.extendByUnitRadius ? toNumber(fixedAdd(catalogFixed(radius),catalogFixed(bodyRadius))) : radius;
}
export function movingPulsePrimaryHits(model,bodyRadius=0,clock=1,targetLife=Infinity) {
 const radius=movingPulseRadius(model,bodyRadius),range=Number(model?.primaryTargetRange),centers=model?.areaGeometry?.centers;
 if(radius===null||!(range>0)||!Number.isFinite(range)||!Array.isArray(centers)||!centers.length||centers.some(c=>!Number.isFinite(c)||c<0))return null;
 // Selected main target: uniform centers within the base acquisition disk,
 // aligned with the launched orb. P(r in [a,b])=(b²-a²)/range². This is an
 // explicit targeting assumption, independent of other-enemy arena density.
 const timing=model.primaryImpactTiming;
 const usesLifetime=Boolean(timing) && Number.isFinite(targetLife);
 if(usesLifetime && (!(targetLife>0) || !(clock>0)))return 0;
 const delay=usesLifetime ? catalogFixed(timing.delayLocalSeconds) : 0;
 const period=usesLifetime ? catalogFixed(timing.periodLocalSeconds) : 0;
 const castClock=usesLifetime ? catalogFixed(clock) : 0;
 return centers.reduce((sum,center,index)=>{
  const low=Math.max(0,center-radius),high=Math.min(range,center+radius);
  if(high<=low)return sum;
  // SC2_FIXED_4096: the first blast follows the first local period.
  // Add its delay in the caster clock, then convert to game seconds.
  // Survival uses uniformly sampled target age and wide probabilities.
  const impact=usesLifetime ? toNumber(fixedDivide(fixedAdd(delay,fixedMultiply(period,catalogFixed(index+1))),castClock)) : 0;
  const survives=usesLifetime ? Math.max(0,1-impact/targetLife) : 1;
  return sum+(high*high-low*low)/(range*range)*survives;
 },0);
}
const probabilities=new Map();
export function movingPulseProbabilities(model,spread) {
 const centers=model?.areaGeometry?.centers,radius=movingPulseRadius(model,spread?.bodyRadius??0),side=spread?.fieldSide;
 if(radius===null||model?.areaGeometry?.kind!=='pulse-disks'||!Array.isArray(centers)||centers.length!==model.pulses)return null;
 const key=JSON.stringify([centers,radius,side]);
 if(!probabilities.has(key)) {
  const result=centers.map(center=>lineSweepProbability({kind:'collinear-disks',centers:[center],radius},side));
  probabilities.set(key,result.some(p=>p===null) ? null : result);
 }
 // Each pulse can hit the same enemy again: sum probabilities, never use the
 // union footprint used for once-per-enemy line attacks.
 return probabilities.get(key);
}
