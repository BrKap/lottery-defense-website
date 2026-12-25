import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { withCalculatorModules } from '../scripts/calculator/load-calculator-modules.mjs';

test('Calculator controls and shared result rendering', async t => withCalculatorModules(async ({ config, state, stats, scenario, loadModule }) => {
  const [{ default: BuffsTab }, { default: MainTab }, { CalculatorConfigProvider }] = await Promise.all([
    loadModule('/src/pages/LotteryDefense/EUNA/calculator/tabs/BuffsTab.jsx'),
    loadModule('/src/pages/LotteryDefense/EUNA/calculator/MainTab.jsx'),
    loadModule('/src/core/calculator/CalculatorConfigContext.jsx'),
  ]);
  const saved = state.createDefaultCalculatorState(config);
  const noop = () => {};
  const render = (component, props) => renderToStaticMarkup(React.createElement(CalculatorConfigProvider, { value: { calculator: config } }, React.createElement(component, props)));
  await t.test('Title slots preserve gem order, tier swaps and inactive choices',async()=>{
    const {gemCapacity,chosenGems,gemFamilies,activeGemBuild,changeGem}=await loadModule('/src/core/calculator/gemLoadout.js');
    assert.deepEqual(['Rookie','Beginner','Amateur','Professional','Expert','Master','Divine','The One','The One II'].map(t=>gemCapacity(t,11)),[1,1,1,2,2,3,3,4,4]);
    assert.deepEqual([0,1,7,8,10,11].map(l=>gemCapacity('The Zero',l)),[4,5,5,6,6,7]);
    const helper=gemFamilies.find(group=>group[0].name==='Helper Gem');
    const banker=gemFamilies.find(group=>group[0].name==='Power Banker Gem');
    let buffs=changeGem(saved.buffState,banker,'43');
    buffs=changeGem(buffs,helper,'3');
    buffs=changeGem(buffs,helper,'63');
    assert.deepEqual(chosenGems(buffs).map(g=>g.id),['43','63']);
    const build={...saved,buffState:buffs,calculatorSettings:{title:'Rookie'}};
    assert.deepEqual(chosenGems(activeGemBuild(build).buffState).map(g=>g.id),['43']);
    assert.equal(buffs.gems['63'],true);
    assert.equal(activeGemBuild({...build,calculatorSettings:{title:'Master'}}).buffState,buffs);
    assert.equal(chosenGems(changeGem({powerBanker:true},banker,'43'))[0].id,'43');
  });
  await t.test('Simple keeps cast selection and omits manual shrine scaling',async()=>{
    const {default:Shrine}=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/ShrineSpells.jsx');
    const html=render(Shrine,{simple:true,settings:{...saved.calculatorSettings,round:270,shrineCasts:{lightningStorm:1}},updateSetting:noop});
    assert.match(html,/Normal tier shrine spell/);
    assert.match(html,/Lightning Storm casts/);
    assert.doesNotMatch(html,/Average enemies hit per meteor|Shrine energy budget/);
  });
  await t.test('Full roster displays player names and numerical formulas without implementation notes',async()=>{
    const load=name=>loadModule('/src/pages/LotteryDefense/EUNA/calculator/'+name+'.jsx').then(m=>m.default);
    const [MathPanel,Abilities,Builder,damage]=await Promise.all([load('UnitMath'),load('tabs/AbilitiesTab'),load('tabs/BuildUnitsTab'),loadModule('/src/core/calculator/damageCalculation.js')]);
    const units=state.hydrateUnits(config.unitLibrary.map((unit,i)=>({...saved.units[0],entryId:String(i),unitId:unit.id,count:1})),config);
    const wave=scenario.calculateScenario(saved.calculatorSettings);
    const props={units,settings:saved.calculatorSettings,calculatorSettings:saved.calculatorSettings,buffs:saved.buffState,setBuffs:noop,updateSetting:noop,scenario:wave,jewels:saved.jewels,derivedStats:{requiredDps:wave.requiredDps},activeRune:saved.runeLoadouts[0],sandbox:saved.sandboxState,additionalRune:saved.additionalRuneState};
    const check=html=>assert.doesNotMatch(html.replace(/<[^>]+>/g,' '),/\b(?:g[fvt]_\w+|MapScript|native helper|UnknownAbil\w*|NoProc|\w+\.(?:galaxy|xml)|HotSUltraliskBurrowCharge|NaN|Infinity)\b/i);
    for(const component of [Abilities,Builder,MainTab,BuffsTab]) check(render(component,props));
    const profile=stats.calculateProfileStats({});
    const army=damage.calculateArmyDamage(units,{explain:true,config,profile,scenario:wave,jewels:saved.jewels});
    let checked=0;
    for(const result of army.entries){
      const unit=units.find(x=>x.entryId===result.entryId);
      const html=render(MathPanel,{unit,result});
      check(html);
      const w=result.details?.weaponWork;
      if(!w) continue;
      const work=w.opening ? w.direct*w.hits+w.openingDamage : (w.direct+w.splash)*w.hits;
      assert(Math.abs(work/w.seconds*w.adjustment*w.share-w.dps)<1e-8*Math.max(w.dps,1),unit.name);
      assert.match(html,/Weapon DPS/);
      if(w.trace){
        const {direct,rings,penetration,areaDamage}=w.trace;
        const close=(a,b)=>assert(Math.abs(a-b)<1e-8*Math.max(1,b),unit.name);
        close(direct.reduce((sum,r)=>sum+r.equivalent*r.scale,0)/direct.length*penetration,w.direct);
        if(rings.length) close(rings.reduce((sum,r)=>sum+r.equivalent*r.scale*r.targets,0)*(areaDamage.probability??1)*penetration,w.splash);
        assert.match(html,/Active time/);
        if(!w.opening) assert.match(html,/Attack interval/);
        if(w.splash && !w.opening) assert.match(html,/Splash per hit/);
      }
      checked++;
    }
    assert(checked>100);
  });
  await t.test('Simple isolates overrides without altering the saved army', async () => {
    const {casualBuild}=await loadModule('/src/core/calculator/casualBuild.js');
    const original=structuredClone(saved);
    Object.assign(original.units[0],{splashMode:'manual',splashTargets:[9],count:3,rank:'S',
      secondarySplash:{attack:{mode:'manual'}},autocastEfficiencyPercent:2});
    original.sandboxState.enabled=true;
    original.buffState.mergeBuffs={amon:'on'};
    original.runeLoadouts[0].manualModifiers.attackDamage=123;
    Object.assign(original.calculatorSettings,{abilitiesEnabled:false,enemyDebuffs:{stukov:{uptimeMode:'manual'}},
      primaryUptimePercent:2,abilityToggles:{stukov:false},shrineCasts:{lightningStorm:1},buffAssignments:{test:{targets:[]}}});
    const before=structuredClone(original);
    const casual=casualBuild(original,config);
    assert.deepEqual(original,before);
    assert.deepEqual(casual,casualBuild(original,config));
    assert.equal(casual.units[0].entryId,original.units[0].entryId);
    assert.equal(casual.units[0].count,3);
    assert.equal(casual.units[0].rank,'S');
    assert.equal(casual.units[0].splashMode,'auto');
    assert.deepEqual(casual.units[0].secondarySplash,{});
    assert.equal(casual.units[0].autocastEfficiencyPercent,null);
    assert.equal(casual.sandboxState.enabled,false);
    assert.deepEqual(casual.buffState.mergeBuffs,{});
    assert.deepEqual(casual.runeLoadouts[0].manualModifiers,{});
    assert.equal(casual.calculatorSettings.abilitiesEnabled,false);
    assert.equal(casual.optimizerSettings.autoOptimize,true);
    assert.equal(casual.calculatorSettings.shrineCasts.lightningStorm,1);
    assert.equal(casual.calculatorSettings.abilityToggles.stukov,false);
    for(const key of ['enemyDebuffs','buffAssignments','primaryUptimePercent'])
      assert.deepEqual(casual.calculatorSettings[key],saved.calculatorSettings[key]);
    const {default:Builder}=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/tabs/BuildUnitsTab.jsx');
    const html=render(Builder,{casual:true,units:state.hydrateUnits(casual.units,config),jewels:casual.jewels});
    assert.match(html,/Your army/);
    assert.doesNotMatch(html,/Calculation details for|Overmind AD stacks/);
    assert.match(render(Builder,{casual:true,units:[],jewels:[]}),/Choose a unit/);
  });
  await t.test('Abilities tab exposes master and individual choices', async () => {
    const { default: Abilities } = await loadModule('/src/pages/LotteryDefense/EUNA/calculator/tabs/AbilitiesTab.jsx');
    const props = { buffs:saved.buffState, setBuffs:noop, units:[], updateSetting:noop };
    const on = render(Abilities, { ...props, settings: saved.calculatorSettings });
    const off = render(Abilities, { ...props, settings: { ...saved.calculatorSettings, abilitiesEnabled: false } });
    assert.match(on, /<h3>Abilities<\/h3>/);
    assert.match(on, /Enable all spells/);
    assert.match(on, /type="checkbox" checked=""/);
    assert.match(off, /disabled="" checked=""/);
    assert.match(off, /Void Thrasher · Void Missile/);
    assert.match(off, /Passive bonuses remain active/);
  });
  await t.test('Main has three shrine tier selectors and saved per-spell cast fields', async () => {
    const {default:ShrineSpells}=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/ShrineSpells.jsx');
    const html=render(ShrineSpells,{settings:{...saved.calculatorSettings,shrineCasts:{corruption:2,godOfTime:1}},updateSetting:noop});
    assert.equal((html.match(/<select /g)??[]).length,3);
    for (const tier of ['Low','Normal','High']) assert(html.includes(tier+' tier shrine spell'));
    assert.match(html,/aria-label="Corruption casts"/);
    assert.match(html,/aria-label="God of Time casts"/);
    assert.match(html,/different shrine spells run one at a time/i);
    assert.match(html,/value="deathNote"/);
    const {calculateShrinePlan}=await loadModule('/src/core/calculator/shrineCalculation.js');
    const settings={...saved.calculatorSettings,tocMode:true,tocFloor:90,shrineCasts:{lightningStorm:1}};
    const renderAtFloor=tocFloor=>{
      const current={...settings,tocFloor};
      return render(ShrineSpells,{settings:current,updateSetting:noop,
        plan:calculateShrinePlan({},scenario.calculateScenario(current),current),
        meteorGem:tocFloor===90 ? {value:-4.052734375,ticks:3} : null});
    };
    const early=renderAtFloor(20);
    assert.match(early,/aria-label="Normal tier shrine spell" disabled=""/);
    assert.match(early,/Unlocks after floor 20/);
    assert.match(early,/aria-label="Lightning Storm casts"/);
    assert.doesNotMatch(early,/Sequential spell time/);
    const late=renderAtFloor(90);
    assert.match(late,/Can restore up to 6\.45 percentage points of enemy life and shields per hit/);
    assert.match(late,/Meteor Gem can restore enemy life and shields at this floor/);
    assert.doesNotMatch(html,/restore enemy life and shields/);
  });
  await t.test('Main only flags unsupported Additional Rune methods', () => {
    const result = scenario.calculateScenario(saved.calculatorSettings);
    const props = { calculatorSettings:saved.calculatorSettings, derivedStats:{requiredDps:result.requiredDps}, units:[], updateSetting:noop, activeRune:saved.runeLoadouts[0], buffs:saved.buffState, sandbox:saved.sandboxState, scenario:result };
    for (const method of ['manual','worst','average','best','automatic']) {
      const html = render(MainTab,{...props, additionalRune:{enabled:true,method}});
      assert.doesNotMatch(html,/awaiting a formula and contributes no stats/);
    }
    assert.match(render(MainTab,{...props,additionalRune:{enabled:true,method:'future'}}),/awaiting a formula and contributes no stats/);
  });
  await t.test('round stats display integers without changing calculation inputs', async () => {
    const { CreepStatsCard }=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/MainSidebarCards.jsx');
    const result=scenario.calculateScenario({...saved.calculatorSettings,round:269,difficulty:'Normal'});
    const before=JSON.stringify(result);
    const html=render(CreepStatsCard,{scenario:result});
    assert.match(html,/<span>Armor<\/span><strong>1694<\/strong>/);
    assert.match(html,/<span>Estimated duration \(game s\)<\/span><strong>82<\/strong>/);
    assert.match(html,/<span>Batch spacing \(game ms\)<\/span><strong>2000<\/strong>/);
    assert.doesNotMatch(html,/1694\.150390625|82\.0625/);
    assert.equal(JSON.stringify(result),before);
    assert.equal(result.enemy.armor,1694.150390625);
    assert.equal(result.enemy.seconds,82.0625);
    const precise=render(CreepStatsCard,{scenario:result,rounded:false});
    assert.match(precise,/<span>Armor<\/span><strong>1694\.150390625<\/strong>/);
    assert.match(precise,/<span>Estimated duration \(game s\)<\/span><strong>82\.0625<\/strong>/);
    assert.equal(JSON.stringify(result),before);
  });
  await t.test('full mode stats, cap semantics and forced DT render without stale requirements', () => {
    for (const [gameMode,round] of [['Eternal',219],['Hyper',115]]) {
      const settings={...saved.calculatorSettings,gameMode,round};
      const result=scenario.calculateScenario(settings);
      const html=render(MainTab,{calculatorSettings:settings,derivedStats:{requiredDps:result.requiredDps},units:[],updateSetting:noop,activeRune:saved.runeLoadouts[0],buffs:saved.buffState,sandbox:saved.sandboxState,additionalRune:saved.additionalRuneState,scenario:result});
      assert.match(html,/Original spawns/); assert.match(html,/Full-clear kills/); assert.match(html,/Estimated duration \(game s\)/);
      assert.match(html,/Creep penalty threshold/); assert.match(html,/Average incoming DPS \(estimate\)/); assert.match(html,/Guaranteed cap-safe DPS/); assert.match(html,/Carryover DPS estimate/); assert.match(html,/Estimate carryover/); assert.match(html,/DPS to test/);
      if(gameMode==='Hyper') {assert.match(html,/Final wave duration \(game s\)/);assert.match(html,/round 115 adds 52 creeps before the deadline over 29 game seconds/);assert.match(html,/cap check can still count one game tick later/);}
      else assert.match(html,/Estimated wave cycle \(game s\)/);
    }
    const settings={...saved.calculatorSettings,tocMode:true,tocFloor:85,doubleTime:false};
    const result=scenario.calculateScenario(settings);
    const html=render(MainTab,{calculatorSettings:settings,derivedStats:{requiredDps:result.requiredDps},units:[],updateSetting:noop,activeRune:saved.runeLoadouts[0],buffs:saved.buffState,sandbox:saved.sandboxState,additionalRune:saved.additionalRuneState,scenario:result});
    assert.equal(result.status,'supported'); assert.equal(result.enemy.count,870);
    assert.match(html,/disabled="" checked=""/);
    assert.doesNotMatch(html,/Enemy statistics unavailable/);
  });
  await t.test('Main reports actual Shrine uptime and enemy exposure across active and idle phases',async()=>{
    const {calculateBattle}=await loadModule('/src/core/calculator/battleCalculation.js');
    const {roundEnemyDebuffs}=await loadModule('/src/core/calculator/supportCalculation.js');
    const {formatCombatNumber}=await loadModule('/src/core/calculator/calculatorHelpers.js');
    const {compareDebuffRequirements}=await loadModule('/src/core/calculator/debuffRequirement.js');
    const units=['science-vessel','hologram-nemesis'].map(unitId=>({entryId:unitId,unitId,count:1,
      rank:'B',armor:0,level:0,lb:0,jewel:'none'}));
    const profile=stats.calculateProfileStats({});
    const run=(shrineCasts,unitsForComparison=units)=>{
      const calculatorSettings={...saved.calculatorSettings,round:180,gameMode:'Classic',difficulty:'Normal',
        doubleTime:false,fasterMode:false,shrineCasts};
      const input={units:unitsForComparison,profile,settings:calculatorSettings,config,buffs:saved.buffState,jewels:[]};
      const army=calculateBattle(input);
      assert.equal(army.status,'supported',army.reason);
      const debuffComparison=compareDebuffRequirements(input,army);
      const html=render(MainTab,{calculatorSettings,army,units:unitsForComparison,debuffComparison,derivedStats:{requiredDps:army.scenario.requiredDps},
        updateSetting:noop,activeRune:saved.runeLoadouts[0],buffs:saved.buffState,
        sandbox:saved.sandboxState,additionalRune:saved.additionalRuneState,scenario:army.scenario});
      return {html,army};
    };
    const idle=run({}),active=run({godOfTime:1,corruption:1});
    assert.match(active.html,/Before enemy debuffs.*With damage amplification.*With armor reduction added/s);
    const single=unitId=>run({},[{...units[0],unitId,entryId:unitId}]).html;
    const psi=single('tassadar');
    assert.match(psi,/with damage amplification \(/);
    assert.doesNotMatch(psi,/With armor reduction added/);
    const acid=single('guardian');
    assert.match(acid,/with armor reduction \(/);
    assert.doesNotMatch(acid,/With damage amplification/);
    assert.doesNotMatch(idle.html,/God of Time doubles eligible|Shrine Corruption covers|God of Time interval factor/);
    const {army,html}=active;
    const seconds=army.scenario.enemy.seconds;
    const percent=time=>formatCombatNumber(time/seconds*100);
    assert(html.includes('God of Time doubles eligible unit clocks for '+percent(20)+'%'));
    assert(html.includes('Shrine Corruption covers '+percent(22.5)+'%'));
    assert.match(html,/Hologram Warp covers/);
    assert.match(html,/Active targets lose 25 life and shield armor/);
    assert.doesNotMatch(html,/God of Time interval factor|Artifact energy per game second/);
    const id='science-vessel:Irradiate',report=army.roundEnemyDebuffs[id];
    assert(report.uptime>idle.army.supports.enemyDebuffs[id].uptime);
    assert(html.includes('Irradiate covers '+formatCombatNumber(report.uptime*100)+'%'));
    // SC2_FIXED_4096: the native phases use fixed hits. Cast and uptime
    // weights are wide. Each pulse is weighted by its caster's frequency.
    const phase=(weight,casts,pulsesPerCast)=>({weight,battle:{supports:{enemyDebuffs:{
      test:{uptime:.25,factor:1.1,casts,pulsesPerCast}}}}});
    const sample=roundEnemyDebuffs([phase(.25,6,3),phase(.75,2,5)]).test;
    assert.equal(sample.casts,3);
    assert.equal(sample.pulsesPerCast,4);
  });
  await t.test('Main keeps crit mode visible and scopes regeneration to early waves',()=>{
    const view=(round,combinedMultiCrit=false)=>{
      const calculatorSettings={...saved.calculatorSettings,round,combinedMultiCrit};
      return render(MainTab,{calculatorSettings,derivedStats:{},units:[],updateSetting:noop,
        activeRune:saved.runeLoadouts[0],buffs:saved.buffState,sandbox:saved.sandboxState,scenario:scenario.calculateScenario(calculatorSettings)});
    };
    assert.match(view(20),/Multi Crit mode \(v1\)/);
    assert.match(view(20),/only on Zerg creep terrain/);
    assert.match(view(21),/3 game seconds without damage/);
    assert.match(view(40,true),/Multi Crit mode \(v2\)/);
    assert.match(view(40),/4 HP per game second/);
    assert.doesNotMatch(view(41),/Life regeneration on round/);
  });
  await t.test('Main display toggle exposes full precision without changing scenario', () => {
    const settings={...saved.calculatorSettings,round:269,roundStatsRounded:false};
    const result=scenario.calculateScenario(settings);
    const html=render(MainTab,{calculatorSettings:settings,derivedStats:{requiredDps:result.requiredDps},units:[],updateSetting:noop,activeRune:saved.runeLoadouts[0],buffs:saved.buffState,sandbox:saved.sandboxState,additionalRune:saved.additionalRuneState,scenario:result});
    assert.match(html,/Round stats to integers/);
    assert.match(html,/<span>Armor<\/span><strong>1694\.150390625<\/strong>/);
    assert.match(html,/Full precision stats are shown for testing/);
    assert.equal(result.enemy.armor,1694.150390625);
    assert.deepEqual(result,scenario.calculateScenario({...settings,roundStatsRounded:true}));
  });
  await t.test('rolling overview compares final build DPS against incoming work without reporting clearance coverage', async () => {
    const {calculateRollingAverageReference}=await loadModule('/src/core/calculator/rollingAverageReference.js');
    const settings={...saved.calculatorSettings,gameMode:'Eternal',round:219,difficulty:'Normal'},result=scenario.calculateScenario(settings);
    const reference=calculateRollingAverageReference(result);
    const army={groups:[],ordinaryDps:1,primaryDps:2*reference.incomingAverageDps,spellInclusiveDps:3*reference.incomingAverageDps,primaryCoverage:null,spellCoverage:null};
    const html=render(MainTab,{calculatorSettings:settings,derivedStats:{requiredDps:null},units:[],updateSetting:noop,activeRune:saved.runeLoadouts[0],buffs:saved.buffState,sandbox:saved.sandboxState,additionalRune:saved.additionalRuneState,scenario:result,army});
    assert(html.includes('<span>Primary / incoming %</span><strong>200</strong>'));
    assert(html.includes('<span>Spell-inclusive / incoming %</span><strong>300</strong>'));
    assert(html.includes('Average incoming DPS (estimate)'));assert(html.includes('0.9375 game seconds between waves'));
    assert(!html.includes('<span>Primary coverage %</span>'));assert(!html.includes('<span>Cap-safe Required DPS</span>'));
    assert.equal(result.requiredDps,null);assert.equal(army.spellCoverage,null);
  });
  await t.test('Carryover offers lane controls from Eternal 251 and defaults to solo', async () => {
    const {default:RollingDpsPanel}=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/RollingDpsPanel.jsx');
    const props={army:{},buffs:saved.buffState};
    const panel=(gameMode,round)=>render(RollingDpsPanel,{...props,settings:{...saved.calculatorSettings,gameMode,round}});
    const html=panel('Eternal',251);
    assert.match(html,/<summary>Eternal co-op lanes<\/summary>/);
    assert.match(html,/Active lanes<select><option value="1" selected="">1<\/option><option value="2">2<\/option><option value="3">3<\/option>/);
    assert.match(html,/Your lane order<select><option value="1" selected="">1<\/option><\/select>/);
    assert.doesNotMatch(panel('Eternal',250),/Eternal co-op lanes/);
    assert.doesNotMatch(panel('Hyper',115),/Eternal co-op lanes/);
  });
  await t.test('Carryover offers Sudden Death without changing ordinary starting lives by default', async () => {
    const {default:RollingDpsPanel}=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/RollingDpsPanel.jsx');
    for (const [gameMode,round] of [['Eternal',270],['Hyper',115]]) {
      const settings={...saved.calculatorSettings,gameMode,round};
      const html=render(RollingDpsPanel,{settings,army:{},buffs:saved.buffState});
      assert.match(html,/<label><input type="checkbox"\/> Sudden Death<\/label>/);
      assert.match(html,/Starting lives for Required DPS<\/span><input type="number" min="1" step="1" value="1"/);
    }
  });
  await t.test('Faster Mode forces Double Time and stays in place disabled in ToC', () => {
    const settings={...saved.calculatorSettings,doubleTime:false,gameMode:'Eternal',round:270};
    const page=calculatorSettings=>render(MainTab,{calculatorSettings,derivedStats:{},units:[],updateSetting:noop,
      activeRune:saved.runeLoadouts[0],buffs:saved.buffState,sandbox:saved.sandboxState,scenario:scenario.calculateScenario(calculatorSettings)});
    assert.match(page(settings),/<span>Faster Mode<\/span><input type="checkbox"\/>/);
    assert.match(page(settings),/<span>Double Time \(DT\)<\/span><input type="checkbox"\/>/);
    const faster=page({...settings,fasterMode:true});
    assert.match(faster,/<span>Faster Mode<\/span><input type="checkbox" checked=""\/>/);
    assert.match(faster,/<span>Double Time \(DT\)<\/span><input type="checkbox" disabled="" checked=""\/>/);
    assert.match(page({...settings,fasterMode:true,tocMode:true}),/<span>Faster Mode<\/span><input type="checkbox" disabled=""/);
  });
  await t.test('EUNA ignores legacy Rush settings in every mode',()=>{
    const base={...saved.calculatorSettings,gameMode:'Hyper',round:115,doubleTime:false,fasterMode:true,rushMode:true};
    const page=calculatorSettings=>render(MainTab,{calculatorSettings,derivedStats:{},units:[],updateSetting:noop,
      activeRune:saved.runeLoadouts[0],buffs:saved.buffState,sandbox:saved.sandboxState,scenario:scenario.calculateScenario(calculatorSettings)});
    for(const settings of [base,{...base,gameMode:'Eternal'},{...base,tocMode:true},{...base,gameMode:'Classic'}]){
      assert.doesNotMatch(page(settings),/Rush lobby/i);
      for(const fasterMode of [true,false]){
        const input={...settings,fasterMode};
        assert.deepEqual(scenario.calculateScenario(input).enemy,scenario.calculateScenario({...input,rushMode:false}).enemy);
      }
    }
    assert.match(page(base),/<span>Faster Mode<\/span><input type="checkbox" checked=""\/>/);
    assert.match(page({...base,fasterMode:false}),/<span>Double Time \(DT\)<\/span><input type="checkbox"\/>/);
  });
  await t.test('Main separates modeled assumptions from missing damage, disabled choices and attack locks',()=>{
    const result=scenario.calculateScenario(saved.calculatorSettings);
    const units=[{unitId:'spec-ops-nova',count:1}];
    const props={calculatorSettings:saved.calculatorSettings,derivedStats:{requiredDps:result.requiredDps},units,updateSetting:noop,activeRune:saved.runeLoadouts[0],buffs:saved.buffState,sandbox:saved.sandboxState,additionalRune:saved.additionalRuneState,scenario:result};
    const on=render(MainTab,props);
    assert(!on.includes('Abilities without a DPS estimate'));
    const lock={...saved.jewels.find(row=>row.typeId==='padparadscha'),padparadschaLocked:true};
    const locked={...units[0],jewel:lock.entryId};
    const withLock=units=>render(MainTab,{...props,units,battleInput:{jewels:[lock]}});
    assert(!withLock([locked]).includes('Ability estimate assumptions'));
    assert(withLock([locked,...units]).includes('Ability estimate assumptions (1)'));
    assert(on.includes('Ability estimate assumptions (1)'));
    assert(on.includes('Psi Blade</strong><p>Movement and target changes can reduce hits.'));
    for(const changes of [{abilitiesEnabled:false},{abilityToggles:{'spec-ops-nova:NovaPsiStrike':false}}]) {
      const off=render(MainTab,{...props,calculatorSettings:{...saved.calculatorSettings,...changes}});
      assert(!off.includes('Ability estimate assumptions'));
    }
    const torrasque=render(MainTab,{...props,units:[{unitId:'torrasque',count:1}]});
    assert(!torrasque.includes('Ability estimate assumptions'));
    const controls=render(MainTab,{...props,units:[{unitId:'science-vessel',count:1},{unitId:'immortal',count:1}]});
    assert(controls.includes('Ability estimate assumptions (1)'));
    assert(controls.includes('Irradiate</strong><p>The latest cast owns the effect. Pulses are shared by cast rate.'));
    assert(!controls.includes('Barrier'));assert(!controls.includes('Nano Repair'));
    const disabledVessel=render(MainTab,{...props,units:[{unitId:'science-vessel',count:1}],calculatorSettings:{...saved.calculatorSettings,abilityToggles:{vessel:false}}});
    assert(!disabledVessel.includes('Ability estimate assumptions'));
    const mistProps={...props,units:[{unitId:'flower',count:2}],calculatorSettings:{...saved.calculatorSettings,abilityToggles:{'flower-mist':true}}};
    const mist=render(MainTab,mistProps);
    assert(!mist.includes('Ability estimate assumptions'));
    assert(!render(MainTab,{...mistProps,units:[{unitId:'flower',count:3}]}).includes('Ability estimate assumptions'));

  });
  await t.test('Main and Build Units render the same calculated entry sums with aligned columns', async () => {
    const [{ default: BuildUnitsTab }, damage, { formatCombatNumber: formatNumber }] = await Promise.all([
      loadModule('/src/pages/LotteryDefense/EUNA/calculator/tabs/BuildUnitsTab.jsx'),
      loadModule('/src/core/calculator/damageCalculation.js'),
      loadModule('/src/core/calculator/calculatorHelpers.js'),
    ]);
    const units = [{ ...saved.units[0], entryId: 'one', unitId: 'amon', name: 'Amon' }];
    const result = scenario.calculateScenario(saved.calculatorSettings);
    const army = damage.calculateArmyDamage(units, { config, profile: stats.calculateProfileStats({}), scenario: result, jewels: saved.jewels });
    const mainProps = { calculatorSettings: saved.calculatorSettings, derivedStats: { requiredDps: result.requiredDps }, units, updateSetting: noop, activeRune: saved.runeLoadouts[0], buffs: saved.buffState, sandbox: saved.sandboxState, additionalRune: saved.additionalRuneState, scenario: result, army };
    const main = render(MainTab, mainProps);
    assert.doesNotMatch(main, /Starting SP|Starting EP|The Zero Level/);
    assert.match(main, /Donation SP Bonus/);
    const casual = render(MainTab, {...mainProps, casual:true, calculatorSettings:{...saved.calculatorSettings,title:'The Zero'}});
    for (const label of ['The Zero Level','Build Summary','Unit Recipe Cost','Enemy Creep Stats','Difficulty &amp; torment','Amon']) assert(casual.includes(label), label);
    assert.doesNotMatch(main, /Apply unit penetration/);
    const build = render(BuildUnitsTab, { jewels: saved.jewels, results: army.entries, units, selectedUnitId: 'amon', setSelectedUnitId: noop, addUnit: noop, removeUnit: noop, updateUnit: noop });
    const formatted = formatNumber(army.entries[0].fullDps);
    assert(main.includes(formatted)); assert(build.includes(formatted));
    assert.equal((build.match(/<th(?: |>|\n)/g) ?? []).length, 11);
    assert.equal((build.match(/<td(?: |>|\n)/g) ?? []).length, 11);
    assert.match(build, /Unit DPS/);
    assert.match(build, /Total DPS/);
    assert.match(build, /Calculation details for Amon/);
    assert.match(build, /<th class="col-actions">Remove<\/th>/);
    assert.doesNotMatch(build, /<th class="col-actions">Details<\/th>|>View<\/button>/);
    assert.match(build, /unit-name-and-info/);
    assert.doesNotMatch(build, /<summary>Calculation details<\/summary>/);
    assert.doesNotMatch(main + build, /mock|spreadsheet|Calculate!/i);
  });
  await t.test('buff controls render the corrected choices and restricted stats', () => {
    const html = render(BuffsTab, { title: 'Rookie', buffs: saved.buffState, setBuffs: noop, sandbox: saved.sandboxState, setSandbox: noop, additionalRune: saved.additionalRuneState, setAdditionalRune: noop });
    assert.match(html, /aria-label="Divine title perk" disabled=""/);
    assert.match(html, /Full Team Buff<select[^>]*><option[^>]*>0<\/option><option[^>]*>1<\/option><option[^>]*>2<\/option>/);
    assert.match(html, /Gems \/ Unique Runes/);
    assert.match(html, /Super-Buff Gem/);
    assert.match(html, /Title perks/);
    assert.doesNotMatch(html, /Select Upgrade\+/);
    assert.equal((html.match(/aria-label="Additional Rune slot"/g) ?? []).length, 1);
    assert.match(html, /Assume worst stats/);
    assert.match(html, /Assume average stats/);
    assert.match(html, /Assume best stats/);
    assert.doesNotMatch(html, /aria-label="Additional Rune (Skill Damage|Armor Reduction|Multi Crit)"/);
  });
  await t.test('Buffs displays unlocked GP ending rewards and the Hyper 115 cutoff', () => {
    const props = { title:'Rookie', buffs:saved.buffState, setBuffs:noop, sandbox:saved.sandboxState,
      setSandbox:noop, additionalRune:saved.additionalRuneState, setAdditionalRune:noop };
    const locked = render(BuffsTab, { ...props, gp:10 });
    assert.match(locked, /No ending bonuses unlocked/);
    const ordinary = render(BuffsTab, { ...props, gp:59 });
    assert.match(ordinary, /\[R\]11A · Rank 2 \(59 GP\)/);
    assert.match(ordinary, /\[R\]11D · Rank 1 \(47 GP\)/);
    assert.doesNotMatch(ordinary, /Hyper 115 ends/);
    const { enemy } = scenario.calculateScenario({ ...saved.calculatorSettings, gameMode:'Hyper', round:115 });
    const finale = render(BuffsTab, { ...props, gp:59, enemy });
    assert.match(finale, /<p role="status">Hyper 115 can inherit bonuses from round 114/);
  });
  await t.test('Simple and Advanced share one automatic optimizer even for older schedules',async()=>{
    const {mainOptimizerSettings,casualBuild}=await loadModule('/src/core/calculator/casualBuild.js');
    const {default:Tab}=await loadModule('/src/pages/LotteryDefense/EUNA/calculator/tabs/SpUpgradesTab.jsx');
    const old={...saved,optimizerSettings:{...saved.optimizerSettings,autoOptimize:false,performanceMode:'lightweight',planningMode:'schedule',selectedWaves:[20],strategyId:'legacy'}};
    const investments=structuredClone(saved.spInvestments);
    investments.rookie['atk-dmg-i']=2;
    for(const casual of [true,false]){
      const optimizerSettings=casual?casualBuild(old,config,saved).optimizerSettings:mainOptimizerSettings(old,saved);
      assert.equal(optimizerSettings.autoOptimize,true);
      assert.equal(optimizerSettings.strategyId,'rust-hybrid');
      assert.equal(optimizerSettings.performanceMode,'lightweight');
      assert.equal(optimizerSettings.planningMode,'target');
      const html=render(Tab,{casual,activeGroupId:'rookie',investments,baseInvestments:saved.baseInvestments,optimizerSettings,optimization:{status:'complete',previousInvestments:saved.spInvestments}});
      assert.match(html,/Automatic SP optimization/);
      assert.match(html,/Optimize upgrades/);
      assert.match(html,/Undo optimization/);
      assert.match(html,/\+2 optimized/);
      assert.doesNotMatch(html,/Auto-optimize after edits|Rust|Find next upgrade|purchase schedule|Strategy/i);
    }
  });
  await t.test('ToC display follows the supported floor damage-inflicted formula', () => {
    const settings = { ...saved.calculatorSettings, tocMode: true, tocFloor: 70 };
    const result = scenario.calculateScenario(settings);
    assert.equal(result.status, 'supported');
    assert.equal(result.difficulty.damageInflicted, 2);
    const html = render(MainTab, { calculatorSettings: settings, derivedStats: { requiredDps: result.requiredDps }, units: [], updateSetting: noop, activeRune: saved.runeLoadouts[0], buffs: saved.buffState, sandbox: saved.sandboxState, additionalRune: saved.additionalRuneState, scenario: result });
    assert.match(html, /and 2% damage inflicted/);
    assert(html.includes('<span>Difficulty</span><select disabled=""'));
    assert(html.includes('<span>Floor torment</span><input disabled="" value="'+result.torment.label+'"'));
    assert(html.includes('<span>Mode</span><select disabled=""'));
    assert.doesNotMatch(html, /2\.5% damage inflicted/);
  });
  await t.test('ToC replaces Round; unsupported floors cannot show a stale requirement', () => {
    const settings = { ...saved.calculatorSettings, tocMode: true, tocFloor: 91 };
    const result = scenario.calculateScenario(settings);
    const html = render(MainTab, { calculatorSettings: settings, derivedStats: { requiredDps: result.requiredDps }, units: [], updateSetting: noop, activeRune: saved.runeLoadouts[0], buffs: saved.buffState, sandbox: saved.sandboxState, additionalRune: saved.additionalRuneState, scenario: result });
    assert.match(html, /ToC Floor/);
    assert.doesNotMatch(html, />Round</);
    assert.match(html, /Unavailable/);
    assert.match(html, /No enemy data is available/);
    assert.doesNotMatch(html, /sheet|Calculate!|Enemies!/i);
  });
  await t.test('older buff choices recover without losing manual inputs or inactive scenarios', () => {
    saved.buffState.bless = 0;
    saved.buffState.teamBuffCount = 3;
    saved.additionalRuneState.method = 'future';
    saved.additionalRuneState.stats.attackDamage = 17;
    saved.calculatorSettings.round = 180;
    saved.calculatorSettings.tocFloor = 84;
    const normalized = state.normalizeCalculatorState(saved, config).state;
    assert.equal(normalized.buffState.bless, 1);
    assert.equal(normalized.buffState.teamBuffCount, 2);
    assert(normalized.recovered.some(r => r.path === 'buffState.bless' && r.value === 0));
    assert.equal(normalized.additionalRuneState.method, 'future');
    assert.equal(normalized.additionalRuneState.stats.attackDamage, 17);
    assert.equal(normalized.calculatorSettings.round, 180);
    assert.equal(normalized.calculatorSettings.tocFloor, 84);
  });
}));
