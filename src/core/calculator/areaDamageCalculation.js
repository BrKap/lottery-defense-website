import {movingPulsePrimaryHits,movingPulseProbabilities,movingPulseRadius} from './movingPulseSpread';
import lineSweeps from '../../data/euna/calculator/lineSweepModels.json';
import {lineSweepProbability} from './lineSweepSpread';
import { calculateExposure } from './enemyExposure';
import { catalogFixed, fixedHitDamage } from './statStacking';
import { fixedMultiply, fixedAdd, toNumber } from './fixedPoint';

// SC2_FIXED_4096: native radius samples verify fraction * additive factor,
// then base * that factor, then FD. Quantize each multiplication. Target
// averages and proportional target-count caps are analytical expected values.
export function fixedAreaHitDamage(base, factors, fraction) {
  const additive=toNumber(fixedMultiply(catalogFixed(factors.additive),catalogFixed(fraction)));
  return fixedHitDamage(base,{...factors,additive});
}
export function calculateAreaDamage(model, base, factors, targets = [], enemyCount = Infinity) {
  if (!model?.splashRings) return null;
  if (!Array.isArray(targets)) return {valid:false};
  const counts=model.splashRings.map((_,i)=>Number(targets[i]??0));
  if (counts.some(n=>!Number.isFinite(n)||n<0||n>999)) return {valid:false};
  const requested=counts.reduce((n,v)=>n+v,0);
  const available=Math.max(0,enemyCount-1);
  const scale=requested>available ? available/requested : 1;
  const rings=model.splashRings.map((ring,i)=>({...ring,targets:Math.min(counts[i]*scale,ring.maxExtraTargets ?? Infinity),requestedTargets:counts[i],hitDamage:Math.max(model.minimumHitDamage ?? -Infinity,fixedAreaHitDamage(ring.gradedBase ?? base,factors,ring.fraction))}));
  // SC2_FIXED_4096: native proc probability is quantized. Expected damage
  // averages are wide and use the same per-hit fixed damage as the primary.
  const probability = model.areaProcChance === undefined ? 1 : toNumber(catalogFixed(model.areaProcChance));
  const extraDamage=rings.reduce((n,ring)=>n+ring.hitDamage*ring.targets,0)*probability;
  return {valid:true,rings,extraDamage,...(model.areaProcChance === undefined ? {} : {probability}),extraTargets:rings.reduce((n,ring)=>n+ring.targets,0),requestedTargets:requested,capped:scale<1 || rings.some((ring,i)=>ring.targets<counts[i]*scale)};
}

// SC2_FIXED_4096: these are spatial/occupancy expectations, not engine fixed
// operations. Native radii and hit damage remain fixed at their existing boundaries.
// The sheet's MIN(1, workload/army) is a crowding heuristic, not a distance model.
// Rolling modes use selected-wave mean workload, never the cap-safety estimate.
// Regions 14/15/16 in cache6 are 39 x 39 combat bounds; uniform occupancy is an
// explicit conservative assumption. No placement, collision or bunching simulation.
export function calculateSplashSpread(scenario, primaryOnlyDps, explain=false) {
  const exposureDps=scenario.exposureDps ?? scenario.requiredDps;
  if (scenario.status !== 'supported' || !(scenario.enemy?.seconds > 0) ||
      !Number.isFinite(exposureDps) || !Number.isFinite(primaryOnlyDps) || primaryOnlyDps < 0) return null;
  const exposure = calculateExposure(scenario);
  if (!Number.isFinite(exposure.mobSeconds) || exposure.mobSeconds < 0) return null;
  const crowding = primaryOnlyDps > 0 ? Math.min(1, exposureDps / primaryOnlyDps) : 1;
  const averageAlive = Math.max(0, Math.min(exposure.spawned, exposure.mobSeconds / scenario.enemy.seconds) * crowding);
  const {seconds,batches,batchIntervalSeconds,timingModel}=scenario.enemy;
  return { ...(explain && {exposure:{...exposure,seconds,exposureDps,tail:scenario.enemy.postSpawnSeconds ?? 27,
    meanRelease:timingModel==='hyper-final-cutoff' ? (batches-1)*batchIntervalSeconds/2 : null}}), crowding, averageAlive, otherEnemies: Math.max(0, averageAlive - 1), fieldSide: 39,
    bodyRadius: scenario.enemy.bodyRadius ?? 0, baselineDps: primaryOnlyDps, model: 'spreadsheet-crowding-uniform-area' };
}
// SC2_FIXED_4096: capability lookup is categorical; cached probabilities are
// analytical means. Unreviewed sweep geometries retain manual-only coverage.
export const supportsAutomaticSplash=model=>Boolean(model?.splashRings && (model.areaShape!=='sweep'||model.areaGeometry||model.clockedSweep||lineSweeps[model.catalogId]) && (model.areaShape!=='moving-pulses'||model.areaGeometry?.kind==='pulse-disks' && model.areaGeometry.centers?.length===model.pulses));
// SC2_FIXED_4096: occupancy is an analytical distribution, not an engine
// fixed scalar. Each ring has a binomial marginal under the existing uniform
// spread assumption. Interpolate adjacent whole populations for averageAlive.
// E[min(hits, cap)] avoids treating min(E[hits], cap) as a cast average.
export function expectedCappedTargets(population, probability, cap = Infinity) {
  if (!Number.isFinite(population) || population < 0 || !Number.isFinite(probability) || probability < 0 || probability > 1 ||
      !(cap === Infinity || Number.isSafeInteger(cap) && cap >= 0)) return null;
  if (cap === Infinity || cap >= Math.ceil(population)) return population * probability;
  if (population === 0 || probability === 0 || cap === 0) return 0;
  const whole = n => {
    if (n === 0) return 0;
    if (probability === 1) return Math.min(n, cap);
    const limit = Math.min(n, cap);
    const logZero = n * Math.log1p(-probability);
    let mass = Math.exp(logZero), tail = -Math.expm1(logZero), expected = tail;
    for (let hits = 1; hits < limit; hits++) {
      mass *= (n - hits + 1) / hits * probability / (1 - probability);
      tail = Math.max(0, tail - mass);
      expected += tail;
    }
    return Math.max(0, Math.min(n * probability, cap, expected));
  };
  const lower = Math.floor(population), fraction = population - lower;
  return whole(lower) * (1 - fraction) + (fraction > 0 ? whole(lower + 1) * fraction : 0);
}
const expandingSearchMeans=new Map();

// Each enemy enters exactly one of the nested searches. Conditional on how
// many previous contacts were seen, new contacts are binomial. Track the
// number seen and the number already hit, then average the final hit count.
export function expectedExpandingSearchTargets(population,cumulativeChances,perSearch,firstSearchReserved=0) {
  const maxHits=cumulativeChances.length*perSearch-firstSearchReserved;
  if (!Number.isFinite(population) || population<0 || !Number.isSafeInteger(perSearch) || perSearch<=0 ||
      !Number.isSafeInteger(firstSearchReserved) || firstSearchReserved<0 || firstSearchReserved>perSearch ||
      !cumulativeChances.length || cumulativeChances.some((p,index)=>!Number.isFinite(p) || p>1 || p<(cumulativeChances[index-1] ?? 0))) return null;
  const outer=cumulativeChances.at(-1);
  if (!(maxHits>0) || outer===0) return 0;
  if (Math.ceil(population)<=perSearch-firstSearchReserved) return population*outer;

  // Optimizer candidates often change fractional crowding within the same
  // whole counts. Reuse each integer mean for the same search probabilities.
  const searchKey=JSON.stringify([cumulativeChances,perSearch,firstSearchReserved]);
  const whole=total=>{
    const key=searchKey+':'+total;
    if(expandingSearchMeans.has(key))return expandingSearchMeans.get(key);
    let states=new Map([[0,[1]]]);
    let previous=0, expected=0;
    for(let index=0;index<cumulativeChances.length && states.size;index++){
      const cumulative=cumulativeChances[index];
      const chance=previous===1 ? 0 : Math.min(1,(cumulative-previous)/(1-previous));
      const cap=perSearch-(index===0 ? firstSearchReserved : 0);
      const future=(cumulativeChances.length-index-1)*perSearch;
      const next=new Map();
      for(const [seen,byHits] of states) {
        const remaining=total-seen;
        const newLimit=Math.min(remaining,maxHits-seen);
        const firstNew=chance===1 ? newLimit : 0;
        let mass=chance===1 ? 1 : Math.exp(remaining*Math.log1p(-chance));
        let left=1;
        for(let fresh=firstNew;fresh<=newLimit;fresh++){
          // More contacts are interchangeable once all remaining searches
          // can fill. Sum their mass in the final transition.
          const nowSeen=seen+fresh;
          const weight=fresh===newLimit ? left : Math.min(left,mass);
          if(weight>0) {
            for(let hits=0;hits<byHits.length;hits++){
              if(!byHits[hits])continue;
              const nowHit=Math.min(nowSeen,hits+cap);
              const joint=weight*byHits[hits];
              if(future===0 || nowSeen>=nowHit+future) expected+=joint*(nowHit+future);
              else {
                if(!next.has(nowSeen))next.set(nowSeen,new Float64Array(maxHits+1));
                next.get(nowSeen)[nowHit]+=joint;
              }
            }
          }
          left=Math.max(0,left-weight);
          if(left===0)break;
          mass*=(remaining-fresh)*chance/((fresh+1)*(1-chance));
        }
      }
      states=next;
      previous=cumulative;
    }
    const mean=Math.min(maxHits,total*outer,expected);
    if(expandingSearchMeans.size>=512)expandingSearchMeans.delete(expandingSearchMeans.keys().next().value);
    expandingSearchMeans.set(key,mean);
    return mean;
  };

  const lower=Math.floor(population), share=population-lower;
  return (1-share)*whole(lower)+(share>0 ? share*whole(lower+1) : 0);
}

// SC2_FIXED_4096: the search radius and acquisition inputs are catalog fixed
// values. The resulting coverage and interpolation are expected values.
function clockedSweepAverage(model,time,estimate) {
  const {samples}=model.clockedSweep;
  const next=samples.findIndex(sample=>sample.clock>=time);
  if (next<=0) return estimate((next===0 ? samples[0] : samples.at(-1)).centers);
  const lower=samples[next-1],upper=samples[next];
  const share=(time-lower.clock)/(upper.clock-lower.clock);
  if (share===1) return estimate(upper.centers);
  return estimate(lower.centers)*(1-share)+estimate(upper.centers)*share;
}

// SC2_FIXED_4096: add acquisition and body radii on the fixed grid. The
// conditional disk-area ratio is an expectation over acquired targets.
export function automaticSecondaryPrimaryHits(model, bodyRadius=0, time=1, targetLife=Infinity) {
  if (model.clockedSweep) {
    const {acquisitionRange,casterRadius}=model.clockedSweep;
    const range=toNumber(fixedAdd(catalogFixed(acquisitionRange),fixedAdd(catalogFixed(casterRadius),catalogFixed(bodyRadius))));
    const radius=movingPulseRadius(model,bodyRadius);
    return clockedSweepAverage(model,time,centers=>{
      // The acquired enemy is aligned to the ray. Count overlapping distance
      // intervals only once, using a uniform acquired-target disk.
      let edge=0;
      return centers.reduce((chance,center)=>{
        const low=Math.max(edge,center-radius),high=Math.min(range,center+radius);
        if(high<=low)return chance;
        edge=high;
        return chance+(high*high-low*low)/(range*range);
      },0);
    });
  }
  if (model.areaShape==='moving-pulses') return movingPulsePrimaryHits(model,bodyRadius,time,targetLife);
  if (!model.stationarySearch) return model.pulses ?? 1;
  const {acquisitionRange,casterRadius}=model.stationarySearch;
  const hitRadius=toNumber(fixedAdd(catalogFixed(model.splashRings[0].radius),catalogFixed(bodyRadius)));
  const acquireRadius=toNumber(fixedAdd(catalogFixed(acquisitionRange),fixedAdd(catalogFixed(casterRadius),catalogFixed(bodyRadius))));
  return Math.min(1,(hitRadius/acquireRadius)**2);
}

const sweepProbabilities=new Map();
export function automaticSplashTargets(model, spread, time=1, report) {
  if (!spread || !supportsAutomaticSplash(model)) return null;
  const groundProc=model.areaProcTargetPlane==='Ground';
  const groundOnly=groundProc || model.areaTargetPlane==='Ground';
  const airborne=spread.airborneFraction ?? 0;
  const groundShare=groundOnly ? 1-airborne : 1;
  if(report) Object.assign(report,{shape:model.areaShape,groundShare,rings:[]});
  if(model.areaShape==='moving-pulses') {
    const probabilities=movingPulseProbabilities(model,spread);
    if(!probabilities)return null;
    const counts=probabilities.map(p=>expectedCappedTargets(spread.otherEnemies,p*groundShare,model.splashRings[0].maxExtraTargets));
    return counts.some(n=>n===null) ? null : [counts.reduce((a,b)=>a+b,0)/probabilities.length];
  }
  if(model.clockedSweep) {
    const radius=movingPulseRadius(model,spread.bodyRadius??0);
    const targets=clockedSweepAverage(model,time,centers=>{
      const key=JSON.stringify([centers,radius,spread.fieldSide]);
      if(!sweepProbabilities.has(key)){
        let covered=0;
        const probabilities=centers.map((_,i)=>{
          const union=lineSweepProbability({kind:'collinear-disks',centers:centers.slice(0,i+1),radius},spread.fieldSide);
          const additional=Math.max(0,union-covered);
          covered=union;
          return additional;
        });
        sweepProbabilities.set(key,probabilities);
      }
      // Each search caps independently. Assign overlapping coverage to the
      // first search as an average so an enemy is never added twice.
      return sweepProbabilities.get(key).reduce((sum,p)=>sum+expectedCappedTargets(spread.otherEnemies,p*groundShare,model.clockedSweep.searchCap),0);
    });
    return [targets];
  }
  if(model.areaShape==='sweep') {
    const geometry=model.areaGeometry ?? lineSweeps[model.catalogId],key=JSON.stringify([geometry,spread.fieldSide]);
    if(!sweepProbabilities.has(key))sweepProbabilities.set(key,lineSweepProbability(geometry,spread.fieldSide));
    const probability=sweepProbabilities.get(key);
    if (probability===null) return null;
    // Ground-only sweeps can reach only the ground share of nearby enemies.
    // Keep the geometry and target cap conditional on each search.
    const cap=model.splashRings[0].maxExtraTargets;
    const targets=expectedCappedTargets(spread.otherEnemies,probability*groundShare,cap);
    if(targets===null)return null;
    // Stone Zealot's two beams use the same footprint but only the reverse
    // search requires ground. Average their hit counts after applying caps.
    const restrictedFraction=model.groundOnlyAreaFraction ?? 0;
    if(!restrictedFraction || !airborne)return [targets];
    const groundTargets=expectedCappedTargets(spread.otherEnemies,probability*(1-airborne),cap);
    return groundTargets===null ? null : [targets*(1-restrictedFraction)+groundTargets*restrictedFraction];
  }
  let previous = 0;
  const cumulative = radius => {
    const r = Math.max(0, Number(radius));
    const side = spread.fieldSide;
    // Pair-distance probability for two uniform points in a square.
    // A circle wider than the square side leaves only corner regions outside.
    if (r >= Math.SQRT2 * side) return 1;
    if (r > side) {
      const d = r / side;
      const cornerStart = Math.sqrt(d*d - 1);
      // Antiderivative of (1-x) * (1-sqrt(d*d-x*x))^2 in one quadrant.
      const integral = x => {
        const height = Math.sqrt(d*d - x*x);
        return (1+d*d)*(x-x*x/2)-x**3/3+x**4/4-x*height-d*d*Math.asin(x/d)-2*height**3/3;
      };
      return Math.max(0, Math.min(1, 1-2*(integral(1)-integral(cornerStart))));
    }
    return Math.max(0, Math.min(1, (Math.PI*r*r - 8*r*r*r/(3*side) + r**4/(2*side*side))/(side*side)));
  };
  if (model.expandingSearches) {
    const {count,firstRadius,radiusStep,maxTargetsPerSearch}=model.expandingSearches;
    const start=catalogFixed(firstRadius),step=catalogFixed(radiusStep);
    // SC2_FIXED_4096: radii are fixed operands. The search count is an
    // analytical occupancy mean over the same uniform spread as other areas.
    const chances=Array.from({length:count},(_,index)=>
      cumulative(toNumber(fixedAdd(start,step*BigInt(index))))*groundShare);
    const groundMain=expectedExpandingSearchTargets(spread.otherEnemies,chances,maxTargetsPerSearch,1);
    const airMain=groundProc && airborne>0
      ? expectedExpandingSearchTargets(spread.otherEnemies,chances,maxTargetsPerSearch) : groundMain;
    return groundMain===null || airMain===null ? null : [groundMain*(1-airborne)+airMain*airborne];
  }
  if (model.areaShape === 'bounce') {
    const ring = model.splashRings[0];
    const probability = cumulative(ring.radius);
    if (!Number.isFinite(probability)) return null;
    // Successive searches recenter on the preceding hit. Approximate their
    // neighborhoods independently with decreasing unvisited enemy counts.
    if(report) Object.assign(report,{radius:ring.radius,probability,hops:[]});
    let reach = 1;
    let expected = 0;
    for (let hop = 0; hop < ring.maxExtraTargets; hop += 1) {
      const available = Math.max(0, spread.otherEnemies - hop);
      const findsTarget = expectedCappedTargets(available, probability*groundShare, 1);
      if (findsTarget === null) return null;
      reach *= findsTarget;
      if(report) report.hops.push({available,findsTarget,reach});
      expected += reach;
    }
    return [expected];
  }
  const targets=[];
  for (const ring of model.splashRings ?? []) {
    if (!Number.isFinite(Number(ring.radius))) return null;
    // SC2_FIXED_4096: qualified EnumArea searches add the origin and recipient
    // native body radii on the fixed grid. Probability integration stays wide.
    // Other splash models retain their independently reviewed geometry.
    const body=Number.isFinite(spread.bodyRadius)&&spread.bodyRadius>=0 ? spread.bodyRadius : 0;
    const radius=model.extendByUnitRadius ? toNumber(fixedAdd(catalogFixed(ring.radius),fixedAdd(catalogFixed(model.searchOriginRadius ?? 0),catalogFixed(body)))) : ring.radius;
    const probability=cumulative(radius);
    if (probability === null || probability < previous) return null;
    const eligibleProbability=(probability-previous)*groundShare;
    const count=expectedCappedTargets(spread.otherEnemies,eligibleProbability,ring.maxExtraTargets);
    if (count===null) return null;
    // A ground-only search that includes the primary keeps its full target
    // cap for nearby enemies when that primary is airborne.
    const airborneCount=groundProc && airborne>0 && ring.maxExtraTargets!==undefined
      ? expectedCappedTargets(spread.otherEnemies,eligibleProbability,ring.maxExtraTargets+1) : count;
    if (airborneCount===null) return null;
    if(report) report.rings.push({radius,probability,previous,eligibleProbability,cap:ring.maxExtraTargets});
    targets.push(count+(airborneCount-count)*airborne);
    previous=probability;
  }
  return targets;
}
export const areaTargetMode = unit => unit.splashMode ?? (unit.splashTargets?.length ? 'manual' : 'auto');
