import { buildProfileStatApplications } from './statSources';
import { calculateSpUpgradeSourceStats } from './statCalculator';
import { createMultiTargetModel, multiTargetCoverage } from './multiTargetCalculation';
import { calculateSplashSpread } from './areaDamageCalculation';
import { repriceShieldUpgrade } from './scenarioCalculator';
import catalog from '../../data/euna/calculator/optimizerCatalog.json';
import { getNextUpgradePrice, getIncrementalUpgradePrice, sanitizeInvestmentValue } from './spUpgradeHelpers';
import { calculateUnitDamage } from './damageCalculation';
import { resolveRecipientClock } from './recipientBuffCalculation';
import { behavior, outgoingTormentPhases, resolveUnitModifiers, withOutgoingTorment } from './statStacking';
import { buildTitlePerkPhases, calculateMaginotUptime, scheduledEndingRows, settledEndingCombatPhases, usesJointEndingClock } from './titlePerkCombat';

export const OPTIMIZER_ALGORITHMS = [{ id: 'amon-estimate', label: 'Amon estimate' }];
const same = (a, b) => Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(a), Math.abs(b));
const labels = { AD: 'Attack Damage', AS: 'Attack Speed', CC: 'Critical Chance', CD: 'Critical Damage', MC: 'Multi Crit', FD: 'Final Damage', Accel: 'Acceleration', 'MT D': 'Multi-target Damage', 'MT C': 'Multi-target Chance', 'MT MC': 'Multi-target Crit', ETC: 'Shield Reduction' };

// Stage two is intentionally distinct from the approximate category sensitivities.
export function selectUpgradeRecommendations(categories, investments, groups, records = catalog) {
  const candidates = records.map(record => {
    const group = groups.find(g => g.id === record.groupId);
    const upgrade = group?.upgrades.find(u => u.id === record.upgradeId);
    const level = upgrade ? sanitizeInvestmentValue(upgrade, investments[record.groupId]?.[record.upgradeId] ?? 0) : 0;
    const nextPrice = upgrade ? getNextUpgradePrice(upgrade, level) : null;
    const category = categories.find(c => c.id === record.category);
    const reason = !upgrade ? 'Missing upgrade definition' : group.currency !== 'SP' ? 'EP is not comparable to SP'
      : level >= upgrade.maxInvestments ? 'Maxed' : nextPrice === null || !Number.isFinite(nextPrice) || nextPrice <= 0 ? 'Unknown or invalid price'
      : !category ? 'Effect not modeled' : category.reason ?? (!(record.weight > 0) ? 'No stat weight' : null);
    return { ...record, name: upgrade?.name ?? record.upgradeId, groupLabel: group?.label, level, currency: group?.currency,
      nextPrice, weightedPrice: !reason ? nextPrice / record.weight : null, reason, recommended: false };
  });
  const eligible = categories.filter(c => !c.reason && Number.isFinite(c.spPerPercent) && c.spPerPercent > 0 && candidates.some(u => u.category === c.id && !u.reason));
  const best = Math.min(...eligible.map(c => c.spPerPercent));
  const winningCategories = eligible.filter(c => same(c.spPerPercent, best)).map(c => c.id);
  const finalists = candidates.filter(c => !c.reason && winningCategories.includes(c.category));
  const cheapest = Math.min(...finalists.map(c => c.weightedPrice));
  for (const candidate of finalists) candidate.recommended = same(candidate.weightedPrice, cheapest);
  return { candidates, winningCategories, recommendations: candidates.filter(c => c.recommended).sort((a,b) => a.order-b.order) };
}

export function calculateUpgradeRecommendations({ algorithmId = 'amon-estimate', army, units, investments, config }) {
  const unavailable = reason => ({ status: 'unavailable', reason, algorithmId, categories: [], candidates: [], recommendations: [] });
  if (algorithmId !== 'amon-estimate') return unavailable('This optimization algorithm is not available.');
  if (army.status !== 'supported' || army.incomplete || !(army.ordinaryDps > 0)) return unavailable('Add a supported, damaging army before estimating upgrades.');
  const { profile, scenario } = army;
  const stats = profile.combatStats.stats;
  const groups = config.UPGRADE_GROUPS;
  const upgrade = (g, id) => groups.find(x => x.id === g)?.upgrades.find(x => x.id === id);
  const level = (g,id) => sanitizeInvestmentValue(upgrade(g,id), investments[g]?.[id] ?? 0);
  const route = (g,id,step) => {
    const u = upgrade(g,id), n = level(g,id);
    return { groupId:g, upgradeId:id, step, price: n + step <= u.maxInvestments ? getIncrementalUpgradePrice(u,n,step) : null,
      description: `${groups.find(x => x.id === g).label}: ${u.name} +${step} levels` };
  };
  const amonLevel = Number(units.find(u => u.unitId === 'amon' && u.count > 0)?.level ?? 0);
  const unit = { entryId:'optimizer-amon', unitId:'amon', count:1, rank:'X', level:amonLevel, armor:500, lb:0, jewel:'none' };
  const accelerationRoute = level('the-one','accel') === 150 ? route('infinite','accel-inf-',14) : route('the-one','accel',4);
  const ccStep = stats.critChance >= 300 ? 40 : Math.min(10,Math.ceil((300-stats.critChance)*2));
  const mcRoutes = [route('expert','multi-crit-i',1),route('the-one-ii','multi-crit-ii',1)].filter(r => r.price !== null).sort((a,b)=>a.price-b.price);
  const routes = {
    AD:level('professional','atk-dmg-iii') <= 140 ? route('professional','atk-dmg-iii',10) : level('the-one','atk-dmg-iv') < 200 ? route('the-one','atk-dmg-iv',10) : route('infinite','atk-dmg-inf-',25),
    AS:level('professional','atk-spd-iii') <= 140 ? route('professional','atk-spd-iii',10) : level('the-one','atk-spd-iv') < 200 ? route('the-one','atk-spd-iv',10) : route('infinite','atk-spd-inf-',25),
    CC:level('expert','crit-chance-ii') <= 140 ? route('expert','crit-chance-ii',10) : route('the-one','crit-chance-iii',ccStep),
    CD:level('expert','crit-dmg-i') <= 119 ? route('expert','crit-dmg-i',6) : level('the-one-ii','crit-dmg-ii') < 200 ? route('the-one-ii','crit-dmg-ii',10) : route('infinite','crit-dmg-inf-',30),
    MC:mcRoutes[0], FD:route('the-one','final-dmg',4), Accel:accelerationRoute,
    'MT D':route('the-one-ii','mt-dmg',10),'MT C':route('the-one-ii','mt-chance',10),'MT MC':route('the-one-ii','mt-multi-crit',10),ETC:route('infinite','reduce-shield',5),
  };
  // SC2_FIXED_4096: replay the paid SP source through the combat engine.
  // Keeping the representative and army participation estimates makes this
  // a quick comparison. The full optimizer still scores the complete build.
  const groupMap = Object.fromEntries(groups.map(group=>[group.id,group]));
  const originalSp = calculateSpUpgradeSourceStats(investments,groupMap);
  const otherApplications = profile.combatStats.statApplications.filter(app=>!app.source.startsWith('spUpgrades:'));
  const spread = stats.multiTargetDamage>0
    ? army.mtDetails?.spread ?? 0
    : multiTargetCoverage(army.areaEstimate ?? calculateSplashSpread(scenario,army.referenceOrdinary*(army.primaryUptime ?? 1)));
  // Keep the selected wave's exposure fixed across candidates. Acid stacks
  // are calculated separately and affect the source hit for Multi-Target.
  const enemyDebuffs = army.corrosiveAcid?.activeCoverage>0
    ? {...army.supports?.enemyDebuffs,corrosiveAcid:army.corrosiveAcid.phases}
    : army.supports?.enemyDebuffs;
  const liftTargeting = army.liftTargeting ?? army.prisonTargeting;
  const prisonFraction = liftTargeting?.prisonFraction ?? army.prisonTargeting?.airborneFraction ?? 0;
  const titleRows = army.titlePerks?.rows ?? [];
  const endingGp=army.endingGp ?? [];
  const jointEnding=usesJointEndingClock(scenario.enemy,endingGp,titleRows);
  const scheduledMaginot=jointEnding && titleRows.find(row=>row.id==='maginot' && row.uptimeMode==='auto');
  const endingRows=scheduledEndingRows(endingGp,scheduledMaginot);
  const endingRowsById=new Map(endingRows.map(row=>[row.id,row]));
  const independentTitleRows=scheduledMaginot ? titleRows.filter(row=>row!==scheduledMaginot) : titleRows;
  const clockPhases=outgoingTormentPhases(scenario);
  const score = (candidate, wave=scenario) => {
    const baseApplications = candidate.combatStats.shrineApplications ?? [];
    const withApplications = applications => applications.length ? {
      ...candidate,combatStats:{...candidate.combatStats,shrineApplications:[...baseApplications,...applications]},
    } : candidate;
    // SC2_FIXED_4096: use the candidate clock and fixed native hits. The
    // title-phase weights remain analytical and retain the Amon calibration.
    return clockPhases.reduce((total,clockPhase)=>{
      const phaseScenario=withOutgoingTorment(wave,clockPhase.torment);
      const multiTarget=createMultiTargetModel(candidate.combatStats.stats,phaseScenario,enemyDebuffs,prisonFraction,
        resolveUnitModifiers(candidate,phaseScenario).damage.NoProc.additive);
      const titlePhases=buildTitlePerkPhases(independentTitleRows.map(row=>{
        if (row.id!=='maginot' || row.uptimeMode!=='auto') return row;
        if (clockPhase.maginotScale===0) return {...row,uptime:0};
        const active=withApplications([behavior(row.behaviorId,1,row.name)]);
        const clock=resolveRecipientClock(unit,active,phaseScenario,[unit],{config});
        const fullFloorUptime=clock===null ? row.uptime : calculateMaginotUptime(scenario.enemy,clock).uptime;
        return {...row,uptime:fullFloorUptime*clockPhase.maginotScale};
      }));
      const phaseDps=titlePhases.reduce((subtotal,{weight,applications})=>{
        const phaseProfile=withApplications(applications);
        const endings=jointEnding && clockPhase.maginotScale>0
          ? settledEndingCombatPhases(scenario.enemy,endingRows,
              resolveRecipientClock(unit,phaseProfile,phaseScenario,[unit],{config}) ??
              resolveUnitModifiers(phaseProfile,phaseScenario).timeScale,clockPhase.maginotScale)
          : [{weight:1,active:[]}];
        return subtotal+weight*endings.reduce((sum,ending)=>{
          const endingApplications=ending.active.map(id=>{
            const row=endingRowsById.get(id);
            return behavior(row.behaviorId,1,row.name);
          });
          const result=calculateUnitDamage(unit,{
            profile:withApplications([...applications,...endingApplications]),scenario:phaseScenario,
            jewels:[],config,penetrationEnabled:false,multiTarget,enemyDebuffs,liftTargeting,
          });
          return result.perUnitDps===null ? NaN : sum+ending.weight*(result.perUnitDps+(result.multiTargetRaw ?? 0)*spread);
        },0);
      },0);
      return total+clockPhase.weight*phaseDps;
    },0);
  };
  const baseline = {dps:score(profile)};
  if (!(baseline.dps > 0) || !Number.isFinite(baseline.dps)) return unavailable('Representative Amon calculation is unavailable.');
  const clockedEntries=army.entries.filter(entry=>entry.count>0 && entry.details?.interval!==0.0625 && !entry.details?.channel?.worldTimed);
  const fraction=entries=>Math.max(0,Math.min(1,entries.reduce((sum,entry)=>sum+entry.fullDps,0)/army.referenceOrdinary));
  // SC2_FIXED_4096: this quick Amon proxy excludes nominally saturated
  // weapons. Delays can keep their measured mean above one loop even when
  // their base period is below it. Full search scores the real build.
  const speedFraction=fraction(clockedEntries.filter(({details:d})=>
    !d?.channel?.ignoreAttackSpeed && !d?.abilityTiming && !(d?.baseInterval*16<=d?.speedMultiplier)));
  const accelerationFraction=fraction(clockedEntries);
  const rangedFraction=fraction(army.entries.filter(entry=>entry.details?.damageKind==='Ranged' ||
    entry.details?.areaDamage?.rings.some(ring=>ring.damageKind==='Ranged')));
  const weight = {AS:speedFraction, Accel:accelerationFraction, 'MT D':rangedFraction, 'MT C':rangedFraction, 'MT MC':rangedFraction};
  const categories = Object.keys(labels).map(id => {
    const purchase = routes[id];
    const modeledStep = purchase ? '+'+purchase.step+' paid levels' : 'Unavailable';
    if (!purchase || purchase.price===null) return {id,label:labels[id],gain:null,modeledStep,purchase,spPerPercent:null,reason:'Modeled purchase step exceeds cap or has no known price'};
    const { groupId, upgradeId, step } = purchase;
    const nextSp = calculateSpUpgradeSourceStats({
      ...investments,[groupId]:{...investments[groupId],[upgradeId]:level(groupId,upgradeId)+step},
    },groupMap);
    const stat = upgrade(groupId,upgradeId).statKey;
    const upgradeGain = nextSp.finalStats[stat]-originalSp.finalStats[stat];
    const nextValue = stats[stat] + upgradeGain;
    let gain;
    if (id==='ETC') {
      // SC2_FIXED_4096: replay actual SP ticks alongside rune and sandbox
      // sources. Compare wide coverage ratios so the smaller workload and
      // changed shield spill are credited together exactly once.
      const candidate={...profile,sources:{...profile.sources,spUpgrades:nextSp},
        combatStats:{...profile.combatStats,stats:{...stats,shieldReduction:nextValue}}};
      const wave=repriceShieldUpgrade(scenario,candidate);
      gain=wave===scenario ? 0 : wave.exposureDps>0
        ? (score(candidate,wave)/baseline.dps)*(scenario.exposureDps/wave.exposureDps)-1 : null;
    } else {
      const applications = buildProfileStatApplications({spUpgrades:nextSp},{upgradeGroupMap:groupMap});
      const nextStats = {...stats,[stat]:nextValue};
      if (stat==='multiCrit' && nextStats.multiTargetCriticalTrials != null) {
        nextStats.multiTargetCriticalTrials += upgradeGain;
      }
      const candidate = { ...profile,combatStats:{ ...profile.combatStats,
        statApplications:[...otherApplications,...applications],stats:nextStats } };
      gain = weight[id]===0 ? 0 : (score(candidate)/baseline.dps-1)*(weight[id] ?? 1);
    }
    const reason = Number.isFinite(gain) && gain>0 ? null
      : id==='MC' && stats.multiCrit>=45 ? 'Multi Crit cap reached' : 'No positive modeled gain';
    return {id,label:labels[id],gain,modeledStep,purchase,spPerPercent:reason ? null : purchase.price/gain/100,reason};
  });
  const selection = selectUpgradeRecommendations(categories,investments,groups);
  return { status:'supported', algorithmId, categories, ...selection, baseline, speedFraction, amonLevel,
    reason:selection.recommendations.length ? null : 'No eligible SP recommendation for this model.' };
}
