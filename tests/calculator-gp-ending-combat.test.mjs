import test from 'node:test';
import assert from 'node:assert/strict';
import {withCalculatorModules} from '../scripts/calculator/load-calculator-modules.mjs';

const maginot={id:'maginot',behaviorId:'UnknownBehavior10',windowSeconds:10,duration:3};
const compare=(actual,expected)=>assert(Math.abs(actual-expected)<1e-12,`${actual} != ${expected}`);

test('GP ending rewards unlock and upgrade independently at the native thresholds',()=>withCalculatorModules(async({loadModule})=>{
  const {gpEndingRows}=await loadModule('/src/core/calculator/gpEndingCombat.js');
  const thresholds=[[11,59],[23,71],[35,83],[47,95]];
  assert.deepEqual(gpEndingRows(0),[]);
  assert.deepEqual(gpEndingRows(10.99),[]);
  for (const [index,[unlock,upgrade]] of thresholds.entries()) {
    assert.equal(gpEndingRows(unlock-1).length,index);
    const ordinary=gpEndingRows(unlock)[index];
    assert.equal(ordinary.duration,3);
    assert.equal(ordinary.windowSeconds,6);
    assert.equal(ordinary.rank,1);
    assert.equal(gpEndingRows(upgrade-1)[index].rank,1);
    const upgraded=gpEndingRows(upgrade)[index];
    assert.equal(upgraded.behaviorId,ordinary.behaviorId);
    assert.equal(upgraded.windowSeconds,8);
    assert.equal(upgraded.rank,2);
  }
  assert.deepEqual(gpEndingRows(59).map(row=>row.windowSeconds),[8,6,6,6]);
  assert.deepEqual(gpEndingRows(95).map(row=>row.windowSeconds),[8,8,8,8]);
}));

test('ending phases preserve current-wave Maginot-only coverage',()=>withCalculatorModules(async({loadModule})=>{
  const {endingCombatPhases,gpEndingRows}=await loadModule('/src/core/calculator/gpEndingCombat.js');
  const {getEnemyStats}=await loadModule('/src/data/euna/calculator/enemyConstants.js');
  const {calculateMaginotUptime}=await loadModule('/src/core/calculator/titlePerkCombat.js');
  for (const [mode,round] of [['Classic',1],['Classic',180],['ToC',90],['Eternal',270],['Hyper',114]]) {
    const enemy={...getEnemyStats(mode,round,{doubleTime:true}),priorEndingTimer:null};
    assert.deepEqual(endingCombatPhases(enemy,[]),[{weight:1,active:[]}]);
    for (const scale of [.5,1,1.5]) {
      const phases=endingCombatPhases(enemy,[maginot],scale);
      const uptime=phases.find(phase=>phase.active.includes('maginot')).weight;
      compare(uptime,calculateMaginotUptime(enemy,1.5*scale).uptime);
      compare(phases.reduce((sum,phase)=>sum+phase.weight,0),1);
    }
  }
  const final={...getEnemyStats('Hyper',115,{doubleTime:true}),priorEndingTimer:null};
  assert.deepEqual(endingCombatPhases(final,[maginot,...gpEndingRows(95)]),[{weight:1,active:[]}]);
}));

test('ordinary rolling waves and Hyper 115 inherit only the unexpired prior buff time',()=>withCalculatorModules(async({loadModule})=>{
  const {endingCombatPhases,gpEndingRows}=await loadModule('/src/core/calculator/gpEndingCombat.js');
  const {getEnemyStats}=await loadModule('/src/data/euna/calculator/enemyConstants.js');
  const rows=gpEndingRows(11);
  const activeWeight=phases=>phases.find(phase=>phase.active.includes('gp11a'))?.weight ?? 0;
  for(const [mode,round] of [['Eternal',2],['Eternal',270],['Hyper',114],['Hyper',115]]) {
    const enemy=getEnemyStats(mode,round,{doubleTime:true});
    const prior=enemy.priorEndingTimer;
    assert.equal(prior.expiry,-15/16);
    const timerStart=prior.expiry-prior.seconds+(prior.timingModel==='native-spawn-loop-ticks' ? prior.spawnSeconds : 0);
    const timerZero=prior.timingModel==='native-spawn-loop-ticks'
      ? timerStart+prior.nominalPostSpawnSeconds : prior.expiry;
    const first=Math.ceil(Math.max(timerStart,timerZero-6)*16),last=Math.floor((timerZero-1)*16);
    // SC2_FIXED_4096: [R]11A has no clock modifier and lives 48 ticks at 1x.
    // Select the last eligible pulse at each offset independently of the phase engine.
    let inheritedTicks=0;
    for(let offset=0;offset<38;offset++) {
      for(let tick=last;tick>=first;tick--) {
        if ((tick-offset)%38!==0) continue;
        inheritedTicks+=Math.max(0,tick+48);
        break;
      }
    }
    const currentOnly=activeWeight(endingCombatPhases({...enemy,priorEndingTimer:null},rows));
    const combined=activeWeight(endingCombatPhases(enemy,rows));
    compare(combined,currentOnly+inheritedTicks/(38*enemy.seconds*16));
    assert(combined>currentOnly);
    if(round===115) assert.equal(currentOnly,0);
  }
  for(const [mode,round] of [['Classic',2],['ToC',2],['Eternal',1],['Hyper',1]]) {
    assert.equal(getEnemyStats(mode,round).priorEndingTimer,null);
  }
}));

test('mixed GP ranks share each Maginot pulse and age at the current stacked local clock',()=>withCalculatorModules(async({loadModule})=>{
  const {endingCombatPhases,gpEndingRows}=await loadModule('/src/core/calculator/gpEndingCombat.js');
  const enemy={seconds:13,spawnSeconds:4,nominalPostSpawnSeconds:8.875,postSpawnSeconds:9,timingModel:'native-spawn-loop-ticks'};
  const rows=[maginot,...gpEndingRows(59)];
  const waveTicks=208, timerStart=4, timerZero=12.875, period=38;
  // SC2_FIXED_4096: independent tick-by-tick oracle uses the exact catalog
  // integers for C and D (1.15) and Maginot (1.5), in catalog order.
  const clocks={gp11c:4710,gp11d:4710,maginot:6144};
  const expected=new Map();
  for(let offset=0;offset<period;offset++) {
    const remaining=rows.map(()=>0);
    for(let tick=0;tick<waveTicks;tick++) {
      if (tick%period===offset) {
        const time=tick/16;
        const remainingTimer=timerZero-time;
        rows.forEach((row,index)=>{
          if (time>=timerStart && remainingTimer>=1 && remainingTimer<=row.windowSeconds) {
            remaining[index]=48*4096;
          }
        });
      }
      const active=rows.filter((_,index)=>remaining[index]>0).map(row=>row.id);
      const key=active.join(',');
      expected.set(key,(expected.get(key) ?? 0)+1);
      let clock=4096;
      for(const id of Object.keys(clocks)) if (active.includes(id)) clock=Math.floor(clock*clocks[id]/4096);
      rows.forEach((_,index)=>{remaining[index]=Math.max(0,remaining[index]-clock);});
    }
  }

  const phases=endingCombatPhases(enemy,rows);
  assert.equal(phases.length,expected.size);
  for(const {weight,active} of phases) {
    assert.equal(weight,expected.get(active.join(','))/(period*waveTicks));
  }
  assert(phases.some(phase=>phase.active.join(',')==='maginot,gp11a'));
  assert(phases.some(phase=>phase.active.length===rows.length));
  assert(phases.every(phase=>!phase.active.includes('gp11b') || phase.active.includes('gp11c')));
  assert(phases.every(phase=>!phase.active.includes('gp11a') || phase.active.includes('maginot')));
  assert.equal(endingCombatPhases(enemy,rows),phases);
}));

test('battle and quick optimizer replay GP ending phases at the selected mode and recipient clock',()=>withCalculatorModules(async({config,entries,state,stats,loadModule})=>{
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const {calculateUnitDamage}=await loadModule('/src/core/calculator/damageCalculation.js');
  const {calculateUpgradeRecommendations}=await loadModule('/src/core/calculator/upgradeOptimizer.js');
  const {resolveRecipientClock}=await loadModule('/src/core/calculator/recipientBuffCalculation.js');
  const {behavior,outgoingTormentPhases,withOutgoingTorment}=await loadModule('/src/core/calculator/statStacking.js');
  const {endingCombatPhases,gpEndingRows}=await loadModule('/src/core/calculator/gpEndingCombat.js');
  const saved=state.createDefaultCalculatorState(config);
  const create=id=>entries.createUnitEntry(config.unitLibrary.find(row=>row.id===id));
  const unit={...create('amon'),rank:'X',armor:500};
  const sapphire={...saved.jewels.find(row=>row.typeId==='sapphire'),accel:'10'};
  const quickUnit={...unit,jewel:'none'};
  const checks=[
    {gameMode:'Classic',round:180,gp:59,difficulty:'Hall of Fame',withMaginot:true,jewel:sapphire.entryId},
    {gameMode:'ToC',tocFloor:82,gp:95,difficulty:'Normal',withMaginot:false},
    {gameMode:'ToC',tocFloor:89,gp:95,difficulty:'Normal',withMaginot:false},
    {gameMode:'Hyper',round:115,gp:95,difficulty:'Normal',withMaginot:false},
    {gameMode:'Hyper',round:115,gp:0,difficulty:'Hall of Fame',withMaginot:true},
  ];
  for (const fixture of checks) {
    const settings={...saved.calculatorSettings,shrineCasts:{},abilitiesEnabled:false,penetrationEnabled:false,
      title:fixture.withMaginot ? 'The Zero' : 'Rookie',...fixture};
    const titlePerks={...saved.buffState.titlePerks,choices:{...saved.buffState.titlePerks.choices,expert:8}};
    const buffs={...saved.buffState,titlePerks};
    const buildUnit={...unit,jewel:fixture.jewel ?? 'none'};
    const profile=stats.calculateProfileStats({calculatorSettings:settings,buffState:buffs,units:[buildUnit]});
    const context={config,jewels:[sapphire]};
    const result=calculateBattle({...context,settings,buffs,profile,units:[buildUnit]});
    assert.equal(result.status,'supported',result.reason);
    const rows=fixture.withMaginot ? [maginot,...gpEndingRows(fixture.gp)] : gpEndingRows(fixture.gp);
    const replay=representative=>outgoingTormentPhases(result.scenario).reduce((sum,clockPhase)=>{
      const scenario=withOutgoingTorment(result.scenario,clockPhase.torment);
      const clock=resolveRecipientClock(representative,profile,scenario,[representative],context);
      const phases=clockPhase.maginotScale ? endingCombatPhases(scenario.enemy,rows,clock) : [{weight:1,active:[]}];
      const mean=phases.reduce((value,phase)=>{
        const applications=phase.active.map(id=>behavior(rows.find(row=>row.id===id).behaviorId,1,id));
        const active={...profile,combatStats:{...profile.combatStats,shrineApplications:applications}};
        const damage=calculateUnitDamage(representative,{...context,scenario,profile:active,penetrationEnabled:false});
        const weight=clockPhase.maginotScale===0 ? phase.weight : phase.active.length
          ? phase.weight*clockPhase.maginotScale : 1+(phase.weight-1)*clockPhase.maginotScale;
        return value+weight*damage.perUnitDps;
      },0);
      return sum+mean*clockPhase.weight;
    },0);
    const equalDps=(actual,expected)=>assert(Math.abs(actual-expected)<1e-8,fixture.gameMode+': '+actual+' != '+expected);
    equalDps(result.ordinaryDps,replay(buildUnit));
    const quick=calculateUpgradeRecommendations({army:result,units:[buildUnit],investments:{},config});
    assert.equal(quick.status,'supported',quick.reason);
    equalDps(quick.baseline.dps,replay(quickUnit));
    if (fixture.gameMode==='Hyper') assert.equal(result.scenario.enemy.postSpawnSeconds,0);
    if (fixture.withMaginot) assert(result.entries[0].details.maginotUptime>0);
  }
}));

test('GP acceleration contributes to spell DPS and the full optimizer baseline',async()=>withCalculatorModules(async({config,entries,state,stats,scenario,loadModule})=>{
  const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
  const {optimizeUpgrades}=await loadModule('/src/core/calculator/automaticUpgradeOptimizer.js');
  const saved=state.createDefaultCalculatorState(config);
  const unit=entries.createUnitEntry(config.unitLibrary.find(row=>row.id==='void-thrasher'));
  const units=[unit],buffs=saved.buffState;
  const settings={...saved.calculatorSettings,gameMode:'Classic',difficulty:'Normal',round:180,
    startingSp:0,startingEp:0,xp:0,gp:95,shrineCasts:{}};
  const resolved=scenario.resolveScenario(settings);
  const profile=stats.calculateProfileStats({units,buffState:buffs,calculatorSettings:settings,
    difficultyState:{difficulty:settings.difficulty,title:settings.title,...resolved.difficulty},
    tormentState:{level:settings.torment,...resolved.torment},
    spInvestments:saved.spInvestments,upgradeGroupMap:config.UPGRADE_GROUP_MAP,
    resourceSettings:saved.resourceSettings});
  const common={config,units,profile,jewels:[],buffs};
  const on=calculateBattle({...common,settings});
  const noEnteringRewards=calculateBattle({...common,settings:{...settings,gp:0}});
  assert.equal(on.status,'supported',on.reason);
  assert(on.thrasherDps>noEnteringRewards.thrasherDps);
  assert.equal(on.scenario.requiredDps,noEnteringRewards.scenario.requiredDps);
  const optimized=await optimizeUpgrades({config,units,buffs,settings,jewels:[],runeLoadouts:[],
    baseInvestments:saved.spInvestments,resourceSettings:saved.resourceSettings,maxEvaluations:1});
  assert.equal(optimized.status,'supported',optimized.reason);
  assert(Math.abs(optimized.baseScore.spellInclusiveDps-on.spellInclusiveDps)<1e-9);
}));
