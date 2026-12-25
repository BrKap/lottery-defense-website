import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { withCalculatorModules } from '../scripts/calculator/load-calculator-modules.mjs';
const near = (a,b) => assert(Math.abs(a-b) < Math.max(1e-9,Math.abs(b)*1e-10), `${a} != ${b}`);

test('Amon estimate and concrete upgrade recommendations', async t => withCalculatorModules(async ({ config, stats, state, scenario, loadModule }) => {
  const optimizer = await loadModule('/src/core/calculator/upgradeOptimizer.js');
  const { calculateBattle } = await loadModule('/src/core/calculator/battleCalculation.js');
  const saved = state.createDefaultCalculatorState(config);
  const settings = {...saved.calculatorSettings, round:180, difficulty:'Normal'};
  const unit = (id,changes={}) => ({unitId:id,entryId:id,count:1,rank:'B',level:0,armor:0,lb:0,jewel:'none',xnkFixedAttacks:true,...changes});
  const run = ({ investments={}, units=[unit('amon')], extra={}, round=settings.round }={}) => {
    const currentSettings={...settings,round};
    const resolved = scenario.resolveScenario(currentSettings);
    const profile = stats.calculateProfileStats({calculatorSettings:currentSettings,units,spInvestments:investments,upgradeGroupMap:config.UPGRADE_GROUP_MAP,sandboxState:{enabled:true,stats:extra},difficultyState:resolved.difficulty,tormentState:resolved.torment});
    const army = calculateBattle({units,profile,settings:currentSettings,buffs:saved.buffState,jewels:saved.jewels,config});
    return optimizer.calculateUpgradeRecommendations({army,units,investments,config});
  };
  await t.test('all 82 catalog records resolve; EP and utility candidates cannot win', () => {
    const r=run(); assert.equal(r.candidates.length,82);
    assert(r.candidates.every(c=>c.reason!=='Missing upgrade definition'));
    assert.equal(new Set(r.candidates.map(c=>`${c.groupId}:${c.upgradeId}`)).size,82);
    assert(r.candidates.filter(c=>c.currency==='EP').every(c=>c.reason==='EP is not comparable to SP'));
    assert(r.candidates.filter(c=>['Util','Combat'].includes(c.category)).every(c=>c.reason));
    assert(r.recommendations.length>0);
  });
  await t.test('paid stat blocks match direct native Amon combat replays', async () => {
    const {calculateUnitDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
    const representative=unit('amon',{rank:'X',armor:500,level:11});
    const sourceSettings={...settings,difficulty:'Hall of Fame',torment:20};
    const investment={'the-one':{accel:150},infinite:{'accel-inf-':14},professional:{'atk-dmg-iii':9}};
    const makeProfile=spInvestments=>stats.calculateProfileStats({calculatorSettings:sourceSettings,
      units:[representative],spInvestments,upgradeGroupMap:config.UPGRADE_GROUP_MAP,
      sandboxState:{enabled:true,stats:{attackDamage:81,attackSpeed:61,critChance:33}}});
    const profile=makeProfile(investment);
    const sc=scenario.calculateScenario(sourceSettings,profile);
    const measure=selectedProfile=>calculateUnitDamage(representative,{
      profile:selectedProfile,scenario:sc,jewels:[],config,penetrationEnabled:false,
    });
    const original=measure(profile), army={status:'supported',ordinaryDps:original.perUnitDps,referenceOrdinary:original.perUnitDps,
      primaryDps:original.perUnitDps,multiTargetDps:0,entries:[original],profile,scenario:sc,mtDetails:{spread:0}};
    const result=optimizer.calculateUpgradeRecommendations({army,units:[representative],investments:investment,config});
    near(result.baseline.dps,original.perUnitDps);
    for(const id of ['AD','AS','CC','CD','MC','FD','Accel']) {
      const category=result.categories.find(c=>c.id===id);
      const {groupId,upgradeId,step}=category.purchase;
      const next={...investment,[groupId]:{...investment[groupId],[upgradeId]:(investment[groupId]?.[upgradeId] ?? 0)+step}};
      near(category.gain,measure(makeProfile(next)).perUnitDps/original.perUnitDps-1);
    }
    assert(result.categories.find(c=>c.id==='MT D').gain>0);
  });
  await t.test('quick critical gains preserve shared amplification, Acid stacks and Prison exposure', async () => {
    const {calculateUnitDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
    const {createMultiTargetModel}=await loadModule('/src/core/calculator/multiTargetCalculation.js');
    const representative=unit('amon',{rank:'X',armor:500,level:11});
    const units=[representative,unit('hybridlope'),unit('devourer'),unit('the-last-dominator'),unit('selendis')];
    const selected={...settings,difficulty:'Hall of Fame',penetrationEnabled:false,
      abilityToggles:{'the-last-dominator:HybridDominatorVoidGravitonPrison':true,'selendis:PhoenixDoubleGravitonBeam':true}};
    const makeProfile=spInvestments=>stats.calculateProfileStats({calculatorSettings:selected,units,spInvestments,
      upgradeGroupMap:config.UPGRADE_GROUP_MAP,sandboxState:{enabled:true,stats:{critChance:33,multiTargetDamage:37,multiTargetChance:400}}});
    const profile=makeProfile({});
    const army=calculateBattle({units,profile,settings:selected,buffs:saved.buffState,jewels:[],config});
    assert(army.supports.enemyDebuffs['hybridlope:Corruption'].uptime>0);
    assert(army.corrosiveAcid.activeCoverage>0);
    assert(army.liftTargeting.prisonFraction>0);
    assert(army.liftTargeting.airborneFraction>army.liftTargeting.prisonFraction);
    const enemyDebuffs={...army.supports.enemyDebuffs,corrosiveAcid:army.corrosiveAcid.phases};
    const measure=profile=>{
      const multiTarget=createMultiTargetModel(profile.combatStats.stats,army.scenario,enemyDebuffs,army.prisonTargeting.airborneFraction);
      const attack=calculateUnitDamage(representative,{profile,scenario:army.scenario,config,jewels:[],
        penetrationEnabled:false,enemyDebuffs,liftTargeting:army.liftTargeting,multiTarget});
      assert(attack.multiTargetRaw*army.mtDetails.spread>0);
      return attack.perUnitDps+attack.multiTargetRaw*army.mtDetails.spread;
    };
    const result=optimizer.calculateUpgradeRecommendations({army,units,investments:{},config});
    const baseline=measure(profile);
    near(result.baseline.dps,baseline);
    for (const id of ['CC','CD','MC']) {
      const category=result.categories.find(row=>row.id===id);
      const {groupId,upgradeId,step}=category.purchase;
      near(category.gain,measure(makeProfile({[groupId]:{[upgradeId]:step}}))/baseline-1);
    }
  });
  await t.test('representative Amon gains include active Phoenix and Maginot phases', async () => {
    const {calculateUnitDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
    const {calculateMaginotUptime}=await loadModule('/src/core/calculator/titlePerkCombat.js');
    const {behavior}=await loadModule('/src/core/calculator/statStacking.js');
    const representative=unit('amon',{rank:'X',armor:500});
    const evaluate=(title,titlePerks,investments={},options={})=>{
      const selected={...settings,title,primaryUptimePercent:100,penetrationEnabled:false,...options};
      const buffs={...saved.buffState,titlePerks};
      const profile=stats.calculateProfileStats({
        calculatorSettings:selected,buffState:buffs,units:[representative],spInvestments:investments,
        upgradeGroupMap:config.UPGRADE_GROUP_MAP,
      });
      const army=calculateBattle({units:[representative],profile,settings:selected,buffs,jewels:[],config});
      const result=optimizer.calculateUpgradeRecommendations({army,units:[representative],investments,config});
      const measure=(target,enemyDebuffs=army.supports.enemyDebuffs)=>{
        const hit=(applications,targetScenario=target)=>calculateUnitDamage(representative,{
          profile:{...army.profile,combatStats:{...army.profile.combatStats,shrineApplications:applications}},
          scenario:targetScenario,config,jewels:[],penetrationEnabled:false,enemyDebuffs,
        });
        const inactive=hit([]);
        const titleRow=army.titlePerks.rows[0];
        if (!titleRow) return {dps:inactive.perUnitDps,uptime:0};
        const applications=[behavior(titleRow.behaviorId,1,titleRow.name)];
        const active=hit(applications);
        const automatic=titleRow.uptimeMode==='auto';
        const uptime=automatic ? calculateMaginotUptime(target.enemy,active.details.appliedStats.timeScale).uptime
          : titleRow.uptime;
        const floor=target.mode==='ToC' ? target.enemy.round : 0;
        const settled=inactive.perUnitDps*(1-uptime)+active.perUnitDps*uptime;
        if (floor!==89 && floor!==90) return {dps:settled,uptime};
        const opening={...target,outgoingTorment:{...target.torment,attackSpeedReduction:floor===89 ? 0 : 33}};
        const openingShare=295/32/target.enemy.seconds;
        const openingInactive=hit([],opening).perUnitDps;
        const dps=automatic
          ? (1-openingShare)*inactive.perUnitDps+openingShare*openingInactive+uptime*(active.perUnitDps-inactive.perUnitDps)
          : (1-openingShare)*settled+openingShare*((1-uptime)*openingInactive+uptime*hit(applications,opening).perUnitDps);
        return {dps,uptime};
      };
      near(result.baseline.dps,measure(army.scenario).dps);
      return {...result,measure,target:army.scenario,enemyDebuffs:army.supports.enemyDebuffs,investments,clockedShare:Math.min(1,army.entries[0].fullDps/army.referenceOrdinary)};
    };
    const gain=(result,id)=>result.categories.find(category=>category.id===id);
    const compareDirect=(result,id,title,perks,options)=>{
      const {groupId,upgradeId,step}=gain(result,id).purchase;
      const group=result.investments[groupId] ?? {};
      const next=evaluate(title,perks,{...result.investments,[groupId]:{...group,[upgradeId]:(group[upgradeId] ?? 0)+step}},options);
      const share=id==='Accel' ? result.clockedShare : 1;
      // Quick recommendations reuse the selected wave's incoming workload.
      const paid=next.measure(result.target,result.enemyDebuffs);
      near(gain(result,id).gain,(paid.dps/result.baseline.dps-1)*share);
      return paid.uptime;
    };

    const phoenix={mode:'strengthened',choices:{expert:7},phoenixUptimePercent:50};
    const activePhoenix=evaluate('The One',phoenix);
    const noPhoenix=evaluate('The One',{...phoenix,phoenixUptimePercent:0});
    assert(activePhoenix.baseline.dps>noPhoenix.baseline.dps);
    assert(gain(activePhoenix,'AD').gain<gain(noPhoenix,'AD').gain);
    assert(gain(activePhoenix,'AD').spPerPercent>gain(noPhoenix,'AD').spPerPercent);
    compareDirect(activePhoenix,'AD','The One',phoenix);
    assert.deepEqual(evaluate('Expert',phoenix).categories,evaluate('Expert',{}).categories);

    for (const mode of ['auto','manual']) {
      const maginot={choices:{expert:8},maginotUptimeMode:mode,maginotUptimePercent:40};
      const investment={'the-one':{accel:12}};
      const activeMaginot=evaluate('Expert',maginot,investment);
      assert(activeMaginot.baseline.dps>evaluate('Expert',{},investment).baseline.dps);
      const paidUptime=compareDirect(activeMaginot,'Accel','Expert',maginot);
      const initialUptime=activeMaginot.measure(activeMaginot.target).uptime;
      if (mode==='auto') assert(paidUptime<initialUptime);
      else assert.equal(paidUptime,initialUptime);
      for (const tocFloor of [89,90]) {
        const options={gameMode:'ToC',tocFloor};
        const late=evaluate('Expert',maginot,investment,options);
        assert.equal(late.target.torment.key,tocFloor-70);
        compareDirect(late,'Accel','Expert',maginot,options);
      }
    }
  });
  await t.test('specific AD upgrades change with investment and ties are deterministic', () => {
    const category=[{id:'AD',gain:0.1,spPerPercent:100,reason:null}];
    const select=investments=>optimizer.selectUpgradeRecommendations(category,investments,config.UPGRADE_GROUPS);
    assert.equal(select({}).recommendations[0].upgradeId,'atk-dmg-i');
    assert.equal(select({rookie:{'atk-dmg-i':5}}).recommendations[0].upgradeId,'atk-dmg-ii');
    const r=select({rookie:{'atk-dmg-i':2},amateur:{'atk-dmg-ii':1}});
    // Equal-price synthetic inputs isolate tie selection from sensitivity calculations.
    const groups=[{id:'g',label:'G',currency:'SP',upgrades:[{id:'a',name:'A',maxInvestments:2,costModel:{type:'linear',base:50,perLevel:0}},{id:'b',name:'B',maxInvestments:2,costModel:{type:'linear',base:100,perLevel:0}}]}];
    const records=[{order:2,groupId:'g',upgradeId:'b',category:'AD',weight:2},{order:1,groupId:'g',upgradeId:'a',category:'AD',weight:1}];
    assert.deepEqual(optimizer.selectUpgradeRecommendations(category,{},groups,records).recommendations.map(c=>c.upgradeId),['a','b']);
    assert(r.recommendations.every(c=>c.category==='AD'));
  });
  await t.test('winning category and weighted price are both required', () => {
    const r=optimizer.selectUpgradeRecommendations([{id:'AD',spPerPercent:100,reason:null},{id:'AS',spPerPercent:50,reason:null}],{},config.UPGRADE_GROUPS);
    assert(r.recommendations.every(c=>c.category==='AS'));
    assert(!r.candidates.find(c=>c.upgradeId==='atk-dmg-i').recommended);
  });
  await t.test('speed correction includes later unit types and suppresses capped speed gains', () => {
    const drill=run({units:[unit('laser-drill')]});
    assert.equal(drill.speedFraction,0);
    for(const id of ['AS','Accel'])assert.equal(drill.categories.find(c=>c.id===id).gain,0);
    const normal=run({units:[unit('spore-cannon')]});
    assert(normal.speedFraction>0.99);
    const capped=run({units:[unit('spore-cannon')],extra:{attackSpeed:100000}});
    assert(capped.speedFraction<0.001);
    assert(capped.categories.find(c=>c.id==='AS').gain<normal.categories.find(c=>c.id==='AS').gain);
  });
  await t.test('caps, zero and negative gains, unknown prices and unsupported inputs', async () => {
    const full=Object.fromEntries(config.UPGRADE_GROUPS.map(g=>[g.id,Object.fromEntries(g.upgrades.map(u=>[u.id,u.maxInvestments]))]));
    assert.equal(run({investments:full}).recommendations.length,0);
    assert.equal(run({units:[]}).status,'unavailable');
    for (const gain of [0,-0.5]) {
      const r=optimizer.selectUpgradeRecommendations([{id:'AD',gain,spPerPercent:null,reason:'No positive modeled gain'}],{},config.UPGRADE_GROUPS);
      assert.equal(r.recommendations.length,0);
    }
    const max=run({extra:{multiCrit:45}}); assert.equal(max.categories.find(c=>c.id==='MC').reason,'Multi Crit cap reached');
    assert.equal(optimizer.calculateUpgradeRecommendations({algorithmId:'future'}).status,'unavailable');
    const nearCap=run({investments:{'the-one':{'final-dmg':99}}}); assert(nearCap.categories.find(c=>c.id==='FD').reason);
    const ccBetweenTrials=run({round:250,extra:{critChance:310,shieldReduction:100}});
    assert.equal(ccBetweenTrials.categories.find(c=>c.id==='CC').gain,0);
    const ccAtBreakpoint=run({round:250,extra:{critChance:315,multiCrit:45,shieldReduction:100}});
    assert(ccAtBreakpoint.categories.find(c=>c.id==='CC').gain>0);
    const ccAtShieldlessOneHitCap=run({extra:{critChance:315,multiCrit:45,shieldReduction:100}});
    assert.equal(ccAtShieldlessOneHitCap.categories.find(c=>c.id==='CC').gain,0);
    const {bonusHitOutcomes}=await loadModule('/src/core/calculator/criticalCalculation.js');
    assert.deepEqual(bonusHitOutcomes(45,1),[{hits:45,weight:1}]);
    assert.deepEqual(bonusHitOutcomes(45,0),[{hits:0,weight:1}]);
    const ccAtShieldedOneHitCap=run({extra:{critChance:315,multiCrit:45}});
    assert.equal(ccAtShieldedOneHitCap.categories.find(c=>c.id==='CC').gain,0);
    assert.equal(ccAtBreakpoint.categories.find(c=>c.id==='MC').reason,'Multi Crit cap reached');
    const unknownGroup=[{id:'unknown',currency:'SP',upgrades:[{id:'ad',name:'AD',maxInvestments:10,costModel:{type:'unavailable'}}]}];
    const selection=optimizer.selectUpgradeRecommendations([{id:'AD',gain:0.1,spPerPercent:1}],{},unknownGroup,[{order:1,groupId:'unknown',upgradeId:'ad',category:'AD',weight:3}]);
    assert.equal(selection.recommendations.length,0); assert.equal(selection.candidates[0].reason,'Unknown or invalid price');
  });
  await t.test('paid MC can improve Multi-Target when ordinary MC is capped', () => {
    const result=run({extra:{multiCrit:45,critChance:300,multiTargetDamage:37,multiTargetMultiCrit:200}});
    const mc=result.categories.find(category=>category.id==='MC');
    assert(mc.gain>0);
    assert.equal(mc.reason,null);
    assert(mc.spPerPercent>0);
  });
  await t.test('Reduce Shield replays paid ticks, rune, critical spill and wave coverage', async () => {
    const {calculateUnitDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
    const {mul}=await loadModule('/src/core/calculator/fixedPoint.js');
    const runes=await loadModule('/src/data/euna/calculator/runeConstants.js');
    const representative=unit('amon',{rank:'X',armor:500,level:0});
    const units=[representative];
    const investments=n=>({infinite:{'reduce-shield':n}});
    for(const [gameMode,round,n,difficulty] of [['Classic',180,0,'Normal'],['Classic',270,103,'The Final'],
      ['Eternal',200,103,'Hall of Fame'],['Hyper',115,103,'Hall of Fame'],['ToC',90,103,'Normal']]){
      const selected={...settings,gameMode,round,tocFloor:round,difficulty,torment:7};
      const buffs={...saved.buffState,superShield:true};
      const makeProfile=level=>stats.calculateProfileStats({calculatorSettings:selected,units,
        runeLoadouts:n?[{runeType:'cosmos',runeLevel:15,runeAwakening:'E',enchantShieldReduction:9}]:[],
        runeConstants:runes,spInvestments:investments(level),upgradeGroupMap:config.UPGRADE_GROUP_MAP,
        sandboxState:{enabled:true,stats:{critChance:50,attackDamage:300}}});
      const profile=makeProfile(n),changed=makeProfile(n+5);
      const army=calculateBattle({units,profile,settings:selected,buffs,jewels:[],config});
      const before=army.scenario,after=scenario.calculateScenario(selected,changed,buffs,
        army.supports.legacyDebuffFactor,army.supports.enemyAmplifierFactor);
      // SC2_FIXED_4096: .01 and .0005 are independent Galaxy literals.
      assert.equal(after.reducedShield,mul(after.enemy.shield,(4096-(n?15*41:0)-2*(n+5))/4096));
      assert.deepEqual(scenario.repriceShieldUpgrade(before,changed),after);
      const result=optimizer.calculateUpgradeRecommendations({army,units,investments:investments(n),config});
      const estimate=result.categories.find(category=>category.id==='ETC');
      assert.equal(estimate.purchase.step,5);
      if(!after.enemy.shield){
        assert.equal(estimate.gain,0);
        assert(estimate.reason);
      } else if(gameMode!=='ToC'){
        const coverage=(profile,wave)=>calculateUnitDamage(representative,{profile,scenario:wave,
          jewels:[],config,penetrationEnabled:false,enemyDebuffs:army.supports.enemyDebuffs}).perUnitDps/wave.exposureDps;
        near(estimate.gain,coverage(changed,after)/coverage(profile,before)-1);
      }
    }
  });
  await t.test('algorithm choice persists and the panel labels its approximation without provenance', async () => {
    saved.optimizerSettings={algorithmId:'future'};
    assert.equal(state.normalizeCalculatorState(saved,config).state.optimizerSettings.algorithmId,'future');
    const {default:Panel}=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/UpgradeRecommendations.jsx');
    const r=run();
    const html=renderToStaticMarkup(React.createElement(Panel,{result:r,settings:{algorithmId:'amon-estimate'},setSettings:()=>{},onShowGroup:()=>{}}));
    assert.match(html,/Optimization algorithm/); assert.match(html,/does not spend SP/); assert.match(html,/Modeled step/);
    assert.doesNotMatch(html,/sheet|Calculate!|OldSpecialty!/i);
  });
}));
