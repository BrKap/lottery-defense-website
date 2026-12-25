import { q, add, sub, mul, div, ceilDiv, toNumber } from './fixedPoint';
import { isTowerOfChallenge } from './calculatorHelpers';
import { catalogFixed, behavior } from './statStacking';
import { resolveGemBuffs } from './gemEffects';
import { isAbilityEnabled } from './abilitySettings';
import { calculateExposure } from './supportCalculation';
import { resolveTitlePerks } from './titlePerks';
import {FASTER_MODE_FACTOR,resolveWaveSpeed} from '../../data/euna/calculator/waveTiming.js';
import { SHRINE_CORRUPTION_RESPONSE } from './enemyDebuffPhases';

// SC2_FIXED_4096: 23.4 cache6 MapScript 35540–36130 and helper
// auto_gf_7B4CBF78_TriggerFunc (2999–3053). Script expressions preserve their
// order with truncating fixed helpers; catalog coefficients use catalogFixed.
// RoundI is modeled nearest, positive half up. Wait scheduling/Wait(0) animation
// yields are not emulated. Exposure and round-average weights are analytical.
// SC2_FIXED_4096: NA 23.5 MapScript 36660–36691 rolls each tier at its
// integer milestone's timer expiry. The next combat wave can use the roll.
export const SHRINE_UNLOCK_MILESTONES = {Low:10,Normal:20,High:30};
export const SHRINE_TIERS = Object.keys(SHRINE_UNLOCK_MILESTONES);
const shrineWave=settings=>Number(isTowerOfChallenge(settings) ? settings.tocFloor ?? settings.round : settings.round);
export function shrineTierUnlocked(tier, settings) {
  const wave=shrineWave(settings);
  return Number.isInteger(wave) && wave>SHRINE_UNLOCK_MILESTONES[tier];
}
// NA 23.5 MapScript 37716–37755 permits paid rerolls beginning at wave 31.
export const shrineRerollAvailable=settings=>shrineWave(settings)>=31;
export const SHRINE_SPELLS = [
  { id:'earthquake', name:'Earthquake', tier:'Low', trigger:'gt_94D66402', line:35880, kind:'percent', base:2, divisors:[150,100,90], ticks:10, duration:11, description:'Ten ground-wide hits. Percent of maximum HP and shields; leaves enemies alive.' },
  { id:'powerOfFury', name:'Power of Fury', tier:'Low', trigger:'gt_B6961DD7', line:35780, kind:'buff', base:20, divisors:[50,33.3,30], step:0.5, behaviorId:'DamageDouble222223', description:'Adds 40% attack damage to the existing additive damage sources.' },
  { id:'agilityOfFury', name:'Agility of Fury', tier:'Low', trigger:'gt_5B918CC4', line:35815, kind:'buff', base:20, divisors:[50,33.3,30], step:0.5, behaviorId:'DamageDouble2222232', description:'Adds 25% attack speed to the existing additive speed sources.' },
  { id:'timeSlip', name:'Time Slip', tier:'Low', trigger:'gt_AE43090E', line:35746, kind:'utility', base:30, divisors:[25,16.7,15], step:0.5, enemyTimeMultiplier:0.5, description:'Halves enemy time scale. The DPS average uses the slower clock for target-local effects, including Super Shield. Movement and regeneration are excluded.' },
  { id:'corruption', name:'Corruption', tier:'Normal', trigger:'gt_006F8EFB', line:35850, kind:'debuff', base:40, divisors:[25,16.7,15], step:0.5, description:'Ground enemies take 70% more damage. Lifting stops new applications, but an existing debuff can linger.' },
  { id:'lightningStorm', name:'Lightning Storm', tier:'Normal', trigger:'gt_B2E03B6D', line:35700, kind:'percent', base:50, divisors:[20,15,13.5], ticks:1, duration:0, description:'One ground-wide hit to HP and shields. Casting lock lasts 23 game seconds.' },
  { id:'poisonMist', name:'Poison Mist', tier:'Normal', trigger:'gt_75EE0325', line:35941, kind:'percent', base:3.75, divisors:[57,38,35], ticks:15, duration:15, description:'Fifteen ground-wide percent hits, one per game second.' },
  { id:'vortexLift', name:'Vortex Lift', tier:'Normal', trigger:'gt_C149C1F2', line:35670, kind:'utility', base:130, divisors:[12.5,8.3,7.5], step:0.3, description:'Pulls ground enemies to the center. No direct damage in this placement-independent model.' },
  { id:'godOfTime', name:'God of Time', tier:'High', trigger:'gt_23DF71BC', line:35628, kind:'buff', base:20, divisors:[50,33.3,30], behaviorId:'DamageDouble22223223222332', description:'Doubles unit time scale, including attack rate and modeled energy regeneration.' },
  { id:'purifier', name:'Purifier', tier:'High', trigger:'gt_089941EE', line:35540, kind:'percent', base:1.5, divisors:[70,50,45], ticks:30, duration:12.2, description:'Thirty ground-wide percent hits after a 2.3-second windup. Regeneration suppression is not modeled.' },
  { id:'massiveDisaster', name:'Massive Disaster', tier:'High', trigger:'gt_A08950E6', line:35610, kind:'meteor', base:25, divisors:[40,40,40], ticks:50, duration:15, description:'Fifty small-area meteors. Uses the configurable average targets hit; ignores slowing.' },
  { id:'deathNote', name:'Death Note', tier:'High', trigger:'gt_F8CE4255', line:35984, kind:'execute', base:20, divisors:[50,33,30], step:1, description:'Reduces one high-health ground target per iteration to 1 HP and zero shields. Uses average remaining target vitals.' },
];
export const MAX_SHRINE_ENERGY_INPUT = 524287.999755859375;
export const MAX_SHRINE_KILLS_INPUT = 524287;
export const shrineCastCount = value => Math.max(0, Math.min(999, Math.floor(Number(value) || 0)));
const roundI = value => Math.floor(add(value, 0.5));
const corruptionTail=toNumber(catalogFixed('3'));
const corruptionRefreshStep=toNumber(catalogFixed('0.5'));
const corruptionActiveFactor=toNumber(catalogFixed(SHRINE_CORRUPTION_RESPONSE.fraction));

// SC2_FIXED_4096: NA 23.5 Shrine triggers compare life in percentage points.
// Their smaller life-only fallback still subtracts the original shield amount.
const lowLifePulse=new Map([
  ['earthquake',[2,2]], ['poisonMist',[5.1,5]],
  ['purifier',[4.1,4]], ['lightningStorm',[50.1,50]],
].map(([id,[threshold,points]])=>[id,{threshold:toNumber(catalogFixed(threshold)),fraction:ceilDiv(points,100)}]));

// SC2_FIXED_4096: the Galaxy refresh search excludes Air and Missile.
// Retain the fixed Corruption3 tail from the last ground refresh. Lift
// contact lengths and elapsed time since the .5s pulse are round averages.
export function calculateShrineCorruptionCoverage(lifts,tailSeconds=corruptionTail) {
  const averageTail=Math.max(0,sub(tailSeconds,div(corruptionRefreshStep,2)));
  const uncovered=lifts.reduce((sum,lift)=>{
    if (!(lift?.contactSeconds>0)) return sum;
    const retained=Math.min(1,averageTail/lift.contactSeconds);
    return sum+lift.airborneFraction*(1-retained);
  },0);
  const uptime=Math.max(0,1-uncovered);
  return {name:'Shrine Corruption',uptime,factor:1+uptime*(corruptionActiveFactor-1),activeFactor:corruptionActiveFactor,
    model:'ground-refresh-with-lingering-tail'};
}
const durationScale = (value, settings) => {
  const {doubleTime,fasterMode}=resolveWaveSpeed(isTowerOfChallenge(settings) ? 'ToC' : settings.gameMode,settings);
  if (doubleTime) value = mul(div(value,5),3);
  if (fasterMode) value = mul(value,FASTER_MODE_FACTOR);
  return value;
};
const tocLateDecay = toNumber(catalogFixed('0.0166'));
const ordinaryLateDecay = toNumber(catalogFixed('0.005'));
function lateFactor(settings, offset = 22) {
  // gv_0BC9008E is ToC. Massive Disaster's helper uses floor 20, others 22.
  const toc = isTowerOfChallenge(settings);
  const round = Number(toc ? settings.tocFloor ?? settings.round : settings.round);
  const excess = Math.max(0,round - (toc ? offset : 100));
  return sub(1,mul(excess,toc ? tocLateDecay : ordinaryLateDecay));
}
export function resolveShrineSpell(spell, profile, settings, inputBuffs = {}, enemyTimeScale = 1) {
  const buffs = resolveGemBuffs(inputBuffs);
  const gem = buffs.sdGem === 'SD+' ? 2 : buffs.sdGem === 'SD' ? 1 : 0;
  const inputSD = Number(profile.cappedStats?.skillDamage ?? 0);
  const sd = q(Number.isFinite(inputSD) ? Math.max(0,Math.min(500,inputSD)) : 0);
  // SC2_FIXED_4096: the Corruption3 tail uses the modeled target clock;
  // its half-second map refresh stays in world time.
  const corruptionTailSeconds=div(corruptionTail,enemyTimeScale);
  let value = add(spell.base,div(sd,spell.divisors[gem]));
  let ticks = spell.ticks ?? 0, duration = q(spell.duration ?? 0), activeDuration = duration;
  if (spell.kind === 'percent' || spell.kind === 'meteor') value = mul(value,lateFactor(settings,spell.kind === 'meteor' ? 20 : 22));
  else {
    // Death Note has no DT/Faster duration scaling in its trigger.
    if (spell.kind !== 'execute') value = durationScale(value,settings);
    if (spell.step) {
      ticks = roundI(value);
      duration = mul(ticks,spell.step);
    } else duration = value;
    activeDuration = duration;
    if (spell.id === 'timeSlip') activeDuration = Math.max(0,sub(duration,0.5));
    if (spell.id === 'corruption') activeDuration = add(Math.max(0,sub(duration,corruptionRefreshStep)),corruptionTailSeconds);
  }
  // Earthquake waits five .1 steps plus .5 per hit, followed by 1 second.
  if (spell.id === 'earthquake') duration = add(mul(add(mul(q(0.1),5),0.5),10),1);
  if (spell.id === 'purifier') duration = add(add(2,0.3),mul(q(0.33),30));
  if (spell.kind === 'percent' || spell.kind === 'meteor') activeDuration = duration;
  // The display-disabled helper branch skips SD and late-round scaling.
  if (spell.kind === 'meteor' && buffs.effectDisplayDisabled === true) value = q(25);
  const cost = {Low:400,Normal:800,High:1200}[spell.tier];
  const discounted = spell.tier === 'High' && spell.id !== 'deathNote' && buffs.gems?.['69'] === true;
  return { ...spell, value, ticks, duration, activeDuration, lockDuration:spell.id==='lightningStorm' ? 23 : add(duration,3), energyRequired:cost, energySpent:discounted ? 900 : cost,
    applications:spell.behaviorId ? [{...behavior(spell.behaviorId,1,`Shrine: ${spell.name}`),lateClock:spell.id==='godOfTime'}] : [],
    ...(spell.id === 'corruption' ? {corruptionTailSeconds} : {}) };
}

// SC2_FIXED_4096: spend and start thresholds are integer energy values. Place
// casts with the largest start-minus-spend gap first to find the minimum
// possible budget when all the entered energy is available upfront.
function shrineEnergyBudget(active, settings, buffs) {
  const {energizerBonusPerKill:perKill}=resolveTitlePerks(settings.title,buffs.titlePerks);
  const rawEnergy=Number(settings.shrineEnergyWithoutPerk);
  const checked=settings.shrineEnergyWithoutPerk!=null && settings.shrineEnergyWithoutPerk!==''
    && Number.isFinite(rawEnergy);
  const baseline=checked ? q(Math.max(0,Math.min(MAX_SHRINE_ENERGY_INPUT,rawEnergy))) : null;
  const kills=Math.max(0,Math.min(MAX_SHRINE_KILLS_INPUT,Math.floor(Number(settings.shrineEnergizerKills)||0)));
  const bonus=mul(perKill,kills);
  const available=checked ? add(baseline,bonus) : null;
  let spent=0, minimum=0;
  for (const row of [...active].sort((a,b)=>(b.energyRequired-b.energySpent)-(a.energyRequired-a.energySpent))) {
    // The identical group's final cast needs the most total energy.
    minimum=Math.max(minimum,spent+row.energySpent*(row.count-1)+row.energyRequired);
    spent+=row.energySpent*row.count;
  }
  return {perKill,kills,bonus,available,spent,minimum,sufficient:!checked || available>=minimum};
}

export function calculateShrinePlan(profile, scenario, settings, buffs = {}) {
  const requestedRows = SHRINE_SPELLS.map(spell => {
    const requested = shrineCastCount(settings.shrineCasts?.[spell.id]);
    const enabled = isAbilityEnabled(settings,`shrine-${spell.id}`);
    const unlocked = shrineTierUnlocked(spell.tier,settings);
    return {...resolveShrineSpell(spell,profile,settings,buffs,scenario.enemyTimeScale), requested, count:enabled && unlocked ? requested : 0, enabled, unlocked};
  }).filter(row => row.requested > 0);
  // SC2_FIXED_4096: the initial roll grants one spell per tier. Whole
  // cast counts in unrelated tiers still apply if a saved tier conflicts.
  const conflictedTiers=shrineRerollAvailable(settings) ? [] : SHRINE_TIERS.filter(tier=>
    requestedRows.filter(row=>row.tier===tier && row.count>0).length>1);
  const rows=requestedRows.map(row=>row.count>0 && conflictedTiers.includes(row.tier)
    ? {...row,count:0} : row);
  const active = rows.filter(row=>row.count>0);
  const casts = active.reduce((n,row)=>n+row.count,0);
  // Omit unused cooldown after the final spell, retaining lingering Corruption.
  // Choose a feasible last spell without simulating cast order.
  const lockSeconds = active.reduce((n,row)=>add(n,mul(row.lockDuration,row.count)),0);
  const unusedLastLock = casts ? Math.max(...active.map(row=>sub(row.lockDuration,Math.max(row.duration,row.activeDuration)))) : 0;
  const requiredSeconds = casts ? Math.max(0,sub(lockSeconds,unusedLastLock)) : 0;
  const seconds = scenario.enemy?.seconds ?? null;
  const energy=shrineEnergyBudget(active,settings,buffs);
  let reason=null;
  if (seconds===null) reason='Choose a supported round to calculate shrine effects.';
  else if (requiredSeconds>seconds) reason=`Requested shrine spells need ${requiredSeconds.toFixed(2)} game seconds; this round has ${seconds.toFixed(2)}. Reduce the cast counts.`;
  else if (!energy.sufficient) reason='The entered shrine energy is below the minimum for these casts. Adjust the energy estimate or reduce the cast counts.';
  return {rows,casts,seconds,conflictedTiers,requiredSeconds,energyRequired:energy.spent,energy,valid:reason===null,reason,
    assumptions:'Casts fit sequentially with a shared three-second lock. The optional energy budget sums available energy and checks an optimistic cast order. It excludes when energy arrives, how much is lost at the cap, and when enemies are available.'};
}

export function calculateMeteorGemPlan(profile, scenario, settings, buffs = {}) {
  // SC2_FIXED_4096: MapScript 23403-23423 launches 2/3 helper calls per
  // fixed 10.4 game seconds. Timer phase is unknown; bursts are an analytical
  // expectation, not rounded cast counts. The helper has no DT/Faster scaling.
  const meteorsPerBurst = buffs.gems?.['41'] === true ? 3 : buffs.gems?.['17'] === true ? 2 : 0;
  const enabled = isAbilityEnabled(settings, 'meteor-gem');
  const seconds = scenario.enemy?.seconds;
  const bursts = seconds > 0 && enabled ? seconds / q(10.4) : 0;
  const spell = resolveShrineSpell(SHRINE_SPELLS.find(row=>row.id==='massiveDisaster'),profile,settings,buffs);
  return {id:'meteor-gem',name:'Meteor Gem',kind:'meteor',source:'gem',count:1,
    value:spell.value,ticks:meteorsPerBurst*bursts,meteorsPerBurst,bursts,enabled,
    period:q(10.4),
    assumptions:'Average timer phase; shares Main meteor target and remaining-vitals assumptions. Does not consume shrine energy or casting time.'};
}

export function shrineDirectDamage(plan, scenario, settings, additionalRows = [], targeting = {}) {
  // SC2_FIXED_4096: per-target script percentages remain fixed. Enemy occupancy,
  // repeated-hit saturation, equivalent work and damage/s are round averages.
  // These vital setters bypass armor, difficulty and torment. Convert net vitals
  // back to equivalent baseline attack work.
  if (!plan.valid || (!plan.casts && !additionalRows.some(row=>row.ticks>0))) {
    return {equivalentDps:0,shrineEquivalentDps:0,gemEquivalentDps:0,removedHP:0,removedShield:0,healedHP:0,healedShield:0};
  }
  const exposure = calculateExposure(scenario);
  const population = scenario.enemy.count;
  const alive = Math.min(population,Math.max(0,exposure.mobSeconds / scenario.enemy.seconds));
  // NA 23.5 percentages and executes exclude airborne enemies. A lane-wide
  // pulse loses airborne contacts. A targeted execute can pick another creep.
  const groundAlive=alive*Math.max(0,1-(targeting.airborneFraction ?? 0));
  const hasGround=Math.max(0,1-(targeting.groundUnavailable ?? 0));
  const targets = Math.max(1,Math.min(999,Number(settings.shrineMeteorTargets) || 1));
  const remaining = Math.max(0,Math.min(100,Number(settings.shrineTargetVitals ?? 50))) / 100;
  const missing = 1-remaining;
  const hp = scenario.reducedHP, shield = scenario.reducedShield;
  const removableHP = Math.max(0,hp*remaining-1);
  const removableShield = shield*remaining;
  const details=[];
  const requested={removedHP:0,removedShield:0,healedHP:0,healedShield:0};
  for (const row of [...plan.rows,...additionalRows].filter(row=>row.count>0)) {
    let removedHP=0, removedShield=0, healedHP=0, healedShield=0;
    if (row.kind === 'percent' || row.kind === 'meteor') {
      const hits = row.ticks * row.count * (row.kind === 'meteor' ? Math.min(groundAlive,targets) : groundAlive);
      // The native setter subtracts the signed points before truncating the
      // resulting vitality. A positive sub-tick hit removes one grid unit;
      // a sub-tick heal restores none on a grid-aligned target.
      const perHit = ceilDiv(row.value,100);
      if (row.value < 0) {
        healedHP = Math.min(hp*missing,mul(hp,-perHit)) * hits;
        healedShield = Math.min(shield*missing,mul(shield,-perHit)) * hits;
      } else {
        const lifePercent=mul(q(remaining),100);
        const lowLife=lowLifePulse.get(row.id);
        const regular=lifePercent>row.value;
        const reduced=lowLife && lifePercent>lowLife.threshold;
        if (regular || reduced) {
          removedHP = Math.min(mul(hp,regular ? perHit : lowLife.fraction),removableHP) * hits;
          removedShield = Math.min(mul(shield,perHit),removableShield) * hits;
        } else {
          removedHP = removableHP * hits;
          // The single-pool fallbacks leave shields alone. The Lightning
          // Storm and meteor fallbacks can also set current shields to one.
          if (row.kind==='meteor' || row.id==='lightningStorm') {
            removedShield = Math.max(0,removableShield-1) * hits;
          }
        }
      }
    } else if (row.kind === 'execute') {
      // Death Note chooses the healthiest available target. Its remaining
      // vitals are represented by the same user-controlled average.
      const hits = Math.min(population,row.ticks*row.count)*hasGround;
      removedHP = removableHP*hits;
      removedShield = removableShield*hits;
    }
    requested.removedHP+=removedHP;
    requested.removedShield+=removedShield;
    requested.healedHP+=healedHP;
    requested.healedShield+=healedShield;
    if (removedHP || removedShield || healedHP || healedShield) {
      details.push({id:row.id,source:row.source??'shrine',removedHP,removedShield,healedHP,healedShield});
    }
  }
  // Repeated hits may reach the same enemy. Apply independent damage and
  // healing limits at the chosen average vitals without assuming cast order.
  const caps = {removedHP:removableHP*population,removedShield:removableShield*population,
    healedHP:hp*missing*population,healedShield:shield*missing*population};
  const applied = {};
  for (const key of Object.keys(caps)) {
    applied[key] = Math.min(caps[key],requested[key]);
    const share = requested[key]>0 ? applied[key]/requested[key] : 0;
    for (const row of details) row[key] *= share;
  }
  const equivalent = ({removedHP,removedShield,healedHP,healedShield}) =>
    ((removedHP-healedHP)/scenario.baselineMitigation + (removedShield-healedShield)/scenario.shieldMitigation)/
    scenario.scenarioFactor/scenario.enemy.seconds;
  for (const row of details) row.equivalentDps = equivalent(row);
  const gemEquivalentDps = details.filter(row=>row.source==='gem').reduce((n,row)=>n+row.equivalentDps,0);
  const equivalentDps = equivalent(applied);
  return {...applied,equivalentDps,gemEquivalentDps,shrineEquivalentDps:equivalentDps-gemEquivalentDps,averageAlive:alive,details,
    assumptions:'Uniform enemy exposure with average ground target availability. Average remaining and missing vitals cap repeated damage and healing separately. Ignores regeneration suppression, movement, meteor misses and overkill timing. Net vital change is expressed as equivalent baseline attack DPS.'};
}
