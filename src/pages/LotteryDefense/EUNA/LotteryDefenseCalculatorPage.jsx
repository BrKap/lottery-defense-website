import {activeGemBuild} from '../../../core/calculator/gemLoadout';
import AbilitiesTab from './calculator/tabs/AbilitiesTab';
import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import './styles/ld-euna-index.css';
import {
  addNormalJewel,
  removeJewelAndAssignments,
  updateJewelField,
} from '../../../core/calculator/jewelHelpers';
import { resolveScenario } from '../../../core/calculator/scenarioCalculator';
import { compareDebuffRequirements } from '../../../core/calculator/debuffRequirement';
import { calculateBattle } from '../../../core/calculator/battleCalculation';
import { changePreset, exportPreset } from '../../../core/calculator/presetHelpers';
import { calculateResources, calculateIngredients } from '../../../core/calculator/resourceCalculation';
import { createDefaultCalculatorState, loadCalculatorState, saveCalculatorState, hydrateUnits, appendBuildUnit, updateBuildUnit, updateRuneField } from '../../../core/calculator/calculatorState';
import { calculateProfileStats, calculateRuneSourceStats } from '../../../core/calculator/statCalculator';
import { sanitizeInvestmentValue } from '../../../core/calculator/spUpgradeHelpers';
import FloatingStatsPanel from './calculator/FloatingStatsPanel';
import LiveSummary from './calculator/LiveSummary';
import { casualBuild, mainOptimizerSettings } from '../../../core/calculator/casualBuild';
import CalculatorTabs from './calculator/CalculatorTabs';
import MainTab from './calculator/MainTab';
import SpUpgradesTab from './calculator/tabs/SpUpgradesTab';
import RunesTab from './calculator/tabs/RunesTab';
import JewelsTab from './calculator/tabs/JewelsTab';
import BuffsTab from './calculator/tabs/BuffsTab';
import PresetToolbar from './calculator/PresetToolbar';
import BuildUnitsTab from './calculator/tabs/BuildUnitsTab';

import {createOptimizerSession,optimizerFingerprintForState} from '../../../core/calculator/optimizerSession';

export default function LotteryDefenseCalculatorPage({ versionConfig, activeTab }) {
  const calculatorConfig = versionConfig.calculator;
  const safeUnitLibrary = calculatorConfig.unitLibrary ?? [];
  const upgradeGroupMap = calculatorConfig.UPGRADE_GROUP_MAP ?? {};
  const jewelConfig = { legendaryJewels: calculatorConfig.LEGENDARY_JEWELS,
    normalJewelDefault: calculatorConfig.NORMAL_JEWEL_DEFAULT, jewelTypes: calculatorConfig.JEWEL_TYPES };
  const [loaded] = useState(() => loadCalculatorState(window.localStorage, calculatorConfig));
  const [saved, setState] = useState(loaded.state);
  const [casual, setCasual] = useState(() => {
    try { return window.localStorage.getItem('ld-view') !== 'theory'; }
    catch { return true; }
  });
  const [showStats,setShowStats] = useState(false);
  const defaults = useMemo(() => createDefaultCalculatorState(calculatorConfig),[calculatorConfig]);
  const state = useMemo(() => activeGemBuild(casual ? casualBuild(saved,calculatorConfig,defaults) : { ...saved, optimizerSettings:mainOptimizerSettings(saved,defaults) }),
    [casual,saved,calculatorConfig,defaults]);
  const view = casual ? 'casual' : 'theory';
  useEffect(() => {
    try { window.localStorage.setItem('ld-view',view); } catch { /* Session only. */ }
  }, [view]);
  useEffect(() => {
    document.title = calculatorConfig.TAB_OPTIONS.find(tab=>tab.id===activeTab)?.label + ' | Lottery Defense';
    window.scrollTo(0,0);
    return () => { document.title = 'Lottery Defense'; };
  },[activeTab,calculatorConfig]);
  const [notice, setNotice] = useState('');
  const [saveError, setSaveError] = useState('');
  const [optimization, setOptimization] = useState({ status: 'idle' });
  const [session] = useState(createOptimizerSession);
  const [manualRevision, setManualRevision] = useState(0);
  const setField = (field) => (value) => {
    if (loaded.blocked) return;
    setState(current => ({ ...current, [field]: typeof value === 'function' ? value(current[field]) : value }));
  };
  const { jewels, selectedUnitId, calculatorSettings: inputs, spActiveGroupId, spInvestments, runeLoadouts } = state;
  const activeRune = runeLoadouts.find(rune => rune.slot === inputs.runeSlot) ?? runeLoadouts[0];
  const calculatorSettings = useMemo(() => {
    // SC2_FIXED_4096: the equipped rune's whole SP roll and level bonus
    // are read once. No additional rune or sandbox SP goes into the bank.
    const runeSpPercent = Number(activeRune?.spPercentBase) > 0
      ? calculateRuneSourceStats([activeRune], calculatorConfig).finalStats.spPercent : 0;
    return {...inputs, runeSpPercent: runeSpPercent ?? 0};
  }, [inputs,activeRune,calculatorConfig]);
  const units = useMemo(() => hydrateUnits(state.units, calculatorConfig), [state.units, calculatorConfig]);
  const setJewels = setField('jewels'), setSelectedUnitId = setField('selectedUnitId');
  const setCalculatorSettings = setField('calculatorSettings'), setUnits = setField('units');
  const setSpActiveGroupId = setField('spActiveGroupId'), setSpInvestments = setField('spInvestments'), setRuneLoadouts = setField('runeLoadouts');
  const optimizerInputFingerprint = useMemo(()=>optimizerFingerprintForState(saved,casual),[saved,casual]);
  const autoOptimize = state.optimizerSettings.autoOptimize === true;
  useLayoutEffect(() => {
    setOptimization(current => current.status === 'idle' ? current : {status:'idle'});
    return session.cancel;
  }, [session,optimizerInputFingerprint,manualRevision]);

  const updateManualInvestment = (groupId, upgradeId, nextValue) => {
    if (loaded.blocked) return;
    const group = calculatorConfig.UPGRADE_GROUP_MAP[groupId];
    const upgrade = group?.upgrades.find(entry => entry.id === upgradeId);
    if (!upgrade) return;
    const level = sanitizeInvestmentValue(upgrade, nextValue);
    setManualRevision(value=>value+1);
    setState(current => {
      const withLevel = source => ({ ...source, [groupId]: { ...source?.[groupId], [upgradeId]: level } });
      return { ...current, baseInvestments: withLevel(current.baseInvestments ?? current.spInvestments),
        spInvestments: withLevel(current.spInvestments) };
    });
  };
  const cancelOptimization = () => {
    session.cancel();
    setOptimization(current => current.result && current.status==='running'
      ? {...current,status:'complete',reason:'Stopped. Kept the best upgrades found.'}
      : {status:'cancelled'});
  };
  const runOptimization = (apply = true, automatic = false, idleElapsed = 0) => {
    if (loaded.blocked) return;
    session.cancel();
    const fingerprint = optimizerInputFingerprint;
    const previousInvestments = structuredClone(state.spInvestments);
    let worker;
    try {
      worker = new Worker(new URL('../../../core/calculator/automaticUpgradeWorker.js', import.meta.url), { type: 'module' });
    } catch (error) {
      setOptimization({ status: 'error', reason: 'Could not start SP optimization. Reload the page and try again.' });
      return;
    }
    const run = session.start(worker,apply ? document : null);
    const runId = run.id;
    let best = null;
    let bestDps = army.spellInclusiveDps ?? 0;
    setOptimization({status:'running',stage:automatic?'quick':'manual',apply});
    const fail = (reason,status='error') => {
      session.cancel();
      setOptimization(best ? {status:'complete',result:best,previousInvestments,reason} : {status,reason});
    };
    const publish = result => {
      if (!result?.investments || result.status!=='supported') return;
      if (automatic && (!Number.isFinite(result.armyDps) || result.armyDps<bestDps)) return;
      bestDps = result.armyDps;
      best = result;
      if (apply) setState(current => optimizerFingerprintForState(current,casual) === fingerprint
        ? {...current,spInvestments:result.investments} : current);
    };
    worker.onmessage = ({data:message}) => {
      if (!run.current() || message?.runId!==runId) return;
      if (message.type==='idleWait') {
        setOptimization(current=>({...current,idleWait:message.waiting,waitSeconds:(message.threshold ?? 0)/1000}));
      } else if (message.type==='stage') {
        setOptimization(current=>({...current,stage:message.stage,progress:null}));
      } else if (message.type==='progress') {
        setOptimization(current=>({...current,progress:message.progress}));
      } else if (message.type==='upgrade') {
        publish(message.result);
        const accepted = best;
        if (accepted) setOptimization(current=>({...current,result:accepted,previousInvestments}));
      } else if (message.type==='error') {
        fail('SP optimization stopped. Check your build and try again.');
      } else if (message.type==='result') {
        const result=message.result;
        // Automatic winners have already been published, including the last
        // improvement. Never apply the raw deep result a second time.
        if (!automatic) publish(result);
        if (!best) {
          fail(result?.reason || 'No feasible optimization was found.',result?.status==='unchanged'?'unchanged':'unavailable');
          return;
        }
        session.cancel();
        setOptimization({status:apply?'complete':'preview',result:best,previousInvestments,reason:result?.notice});
      }
    };
    worker.onerror = () => {
      if (run.current()) fail('SP optimization stopped. Please try again.');
    };
    try {
      worker.postMessage({ type:'optimize',runId,automatic,hidden:document.hidden,idleElapsed,payload:{
        performanceMode:state.optimizerSettings.performanceMode,
        currentInvestments:automatic ? previousInvestments : undefined,
        settings: calculatorSettings, units, jewels: state.jewels,
        runeLoadouts: state.runeLoadouts, buffs: state.buffState,
        sandboxState: state.sandboxState, additionalRuneState: state.additionalRuneState,
        resourceSettings: state.resourceSettings,
        baseInvestments: state.baseInvestments ?? state.spInvestments,
        strategyId: state.optimizerSettings.strategyId ?? 'rust-hybrid',
        metric: state.optimizerSettings.metric,
        objectiveMode: state.optimizerSettings.objectiveMode ?? 'build',
        planningMode:state.optimizerSettings.planningMode ?? 'target',selectedWaves:state.optimizerSettings.selectedWaves,bankSchedule:state.optimizerSettings.bankSchedule,
        ...(apply ? {maxEvaluations:3500,maxMilliseconds:30000} : {maxEvaluations:500,singleStep:true}),
      } });
    } catch (error) {
      fail('Could not start SP optimization. Please try again.');
    }
  };
  useLayoutEffect(() => {
    if (!autoOptimize || loaded.blocked || (!units.length && state.optimizerSettings.objectiveMode !== 'general')) return;
    setOptimization({status:'waiting'});
    session.delay(elapsed=>runOptimization(true,true,elapsed),document);
    return () => {
      session.cancel();
      setOptimization(current => current.status==='running' && current.result
        ? {...current,status:'complete'} : ['waiting','running'].includes(current.status) ? {status:'idle'} : current);
    };
  },[autoOptimize,optimizerInputFingerprint,manualRevision,loaded.blocked,session]);
  const undoOptimization = () => {
    if (!optimization.previousInvestments || optimization.stale || loaded.blocked) return;
    session.cancel();
    setSpInvestments(optimization.previousInvestments);
    setOptimization({ status: 'idle' });
  };
  useEffect(() => {
    try { saveCalculatorState(window.localStorage, saved, loaded); setSaveError(''); }
    catch { setSaveError('Changes could not be saved. Keep this page open and export your recovery data before closing.'); }
  }, [saved, loaded]);
  const originalRecovery = state.presetLibrary.activeId === loaded.state.presetLibrary.activeId ? loaded.originalRaw : null;
  const reviewNotes = loaded.blocked ? loaded.notes : state.migrationNotes ?? [];
  const exportRecovery = () => {
    const blob = new Blob([originalRecovery ?? exportPreset(saved)], { type: 'application/json' });
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url; link.download = 'calculator-recovery.json'; link.click(); URL.revokeObjectURL(url);
  };

  const resolvedScenario = useMemo(() => resolveScenario(calculatorSettings), [calculatorSettings]);

  const addUnit = (unitId = selectedUnitId) => {
    if (!safeUnitLibrary.length) return;

    const template =
      safeUnitLibrary.find((unit) => unit.id === (typeof unitId === 'string' ? unitId : selectedUnitId)) ?? safeUnitLibrary[0];

    if (template.id === 'artifact' && state.units.some(u => u.unitId === 'artifact')) {
      setNotice('Only one Artifact can be added.'); return;
    }
    setUnits((currentUnits) => appendBuildUnit(currentUnits, template));
  };

  const removeUnit = (entryId) => {
    setUnits((currentUnits) => currentUnits.filter((unit) => unit.entryId !== entryId));
  };

  const updateUnit = (entryId, field, value) => {
    setUnits(current => updateBuildUnit(current, entryId, field, value, jewels));
  };

  const updateSetting = (field, value) => {
    setCalculatorSettings((currentSettings) => ({
      ...currentSettings,
      [field]: value,
    }));
  };

  const updateRuneLoadout = (slot, field, value) => {
    setRuneLoadouts(current => updateRuneField(current, slot, field, value));
  };

  const swapRuneLoadouts = (sourceSlot, targetSlot) => {
    if (sourceSlot === targetSlot) return;

    setRuneLoadouts((currentLoadouts) => {
      return currentLoadouts.map((rune) => {
        if (rune.slot === sourceSlot) {
          return {
            ...rune,
            slot: targetSlot,
          };
        }

        if (rune.slot === targetSlot) {
          return {
            ...rune,
            slot: sourceSlot,
          };
        }

        return rune;
      });
    });
  };

  const updateJewel = (entryId, field, value) => {
    setJewels((currentJewels) => updateJewelField(currentJewels, entryId, field, value));
  };

  const handleAddNormalJewel = (typeId = 'square') => {
    setJewels((currentJewels) => addNormalJewel(currentJewels, jewelConfig, typeId));
  };

  const handleRemoveNormalJewel = (entryId) => {
    if (loaded.blocked) return;
    const count = state.units.filter(u => u.jewel === entryId).length;
    setState(current => removeJewelAndAssignments(current, entryId));
    setNotice(count ? 'Jewel removed. Affected units now have no jewel equipped.' : 'Jewel removed.');
  };

  const baseProfileSummary = useMemo(() => {
    return calculateProfileStats({
      runeLoadouts: activeRune ? [activeRune] : [],
      spInvestments,
      difficultyState: {
        difficulty: calculatorSettings.difficulty,
        title: calculatorSettings.title,
        ...resolvedScenario.difficulty,
      },
      tormentState: {
        level: calculatorSettings.torment,
        ...resolvedScenario.torment,
      },
      buffState: state.buffState,
      calculatorSettings,
      resourceSettings: state.resourceSettings,
      units,
      sandboxState: state.sandboxState,
      additionalRuneState: state.additionalRuneState,
      ownedRuneLoadouts: runeLoadouts,
      runeConstants: calculatorConfig,
      upgradeGroupMap,
    });
  }, [
    activeRune,
    spInvestments,
    calculatorSettings.difficulty,
    calculatorSettings.title,
    calculatorSettings.torment,
    state.buffState, state.sandboxState, state.additionalRuneState, state.resourceSettings, calculatorSettings, units, runeLoadouts, resolvedScenario,
  ]);

  const battleInput = useMemo(() => ({ units, profile: baseProfileSummary, settings: calculatorSettings,
    buffs: state.buffState, jewels, config: calculatorConfig }),
    [units, baseProfileSummary, calculatorSettings, state.buffState, jewels, calculatorConfig]);
  const army = useMemo(() => calculateBattle({...battleInput,explain:!casual && activeTab==='build-units'}), [battleInput,casual,activeTab]);
  const debuffComparison = useMemo(() => activeTab === 'main' ? compareDebuffRequirements(battleInput,army) : null,
    [activeTab,battleInput,army]);
  const { scenario, profile: profileSummary } = army;
  const resources = calculateResources(calculatorSettings, state.resourceSettings, spInvestments, calculatorConfig.UPGRADE_GROUPS);
  const ingredients = calculateIngredients(units, calculatorConfig.UNIT_RECIPES, state.buffState.supports);
  const derivedStats = { requiredDps: scenario.requiredDps, overallDps: null, completionPercent: null,
    totalUnits: units.reduce((sum, unit) => sum + unit.count, 0), uniqueUnits: new Set(units.map(u => u.unitId)).size };
  const profileStats = {
    ...profileSummary.cappedStats,
    ...profileSummary.displayStats,
    uncappedAttackDamage: profileSummary.rawStats.attackDamage,
    uncappedCritDamage: profileSummary.rawStats.critDamage,
  };

  return (
    <section className={'calculator-page '+view}>
      <div className="workspace-head">
        <div className="mode-switch" role="group" aria-label="Calculator view">
          <button type="button" aria-pressed={casual} onClick={()=>setCasual(true)}>Simple</button>
          <button type="button" aria-pressed={!casual} onClick={()=>setCasual(false)}>Advanced</button>
        </div>
        <div className="workspace-tools">
          <button type="button" aria-pressed={showStats} onClick={()=>setShowStats(v=>!v)}>Profile stats</button>
          <details className="presets">
            <summary>Saved builds</summary>
            <PresetToolbar state={saved} config={calculatorConfig} blocked={loaded.blocked}
              onAction={action => {
                if (loaded.blocked) return;
                setManualRevision(value=>value+1);
                setState(current => changePreset(current,action,calculatorConfig));
              }} />
          </details>
        </div>
      </div>
      <CalculatorTabs tabs={calculatorConfig.TAB_OPTIONS} version={versionConfig.id}/>
      <LiveSummary version={versionConfig.id} settings={calculatorSettings} army={army} scenario={scenario}/>
      {activeTab !== 'sp-upgrades' && autoOptimize && units.length>0 && <div className="auto-progress">{['waiting','running','error','unavailable','unchanged'].includes(optimization.status) &&
        <div className="optimizer-notice" role="status">
          {optimization.reason || (optimization.status==='waiting' ? 'Waiting for edits...' : optimization.idleWait ? (optimization.waitSeconds ? `Resumes after ${optimization.waitSeconds}s idle` : 'Paused') : optimization.stage==='deep' ? 'Refining upgrades...' : 'Optimizing upgrades...')}
          {['waiting','running'].includes(optimization.status) && <button type="button" onClick={cancelOptimization}>Cancel</button>}
        </div>}</div>}
      {showStats && <FloatingStatsPanel profileStats={profileStats} preferences={state.uiSettings} onPreferences={setField('uiSettings')}/>}
      {army.status==='unavailable' && <p role="status">{army.reason}</p>}
      {(reviewNotes.length > 0 || loaded.blocked || saveError || notice) && <section className="card" aria-label="Saved build notices">
        {loaded.blocked && <p role="alert">Preview only. Your saved build will not be overwritten.</p>}
        {saveError && <p role="alert">{saveError}</p>}
        {notice && <p role="status">{notice}</p>}
        {reviewNotes.length > 0 && <details><summary>Saved build review ({reviewNotes.length})</summary><ul>{reviewNotes.map((n, i) => <li key={i}>{n}</li>)}</ul></details>}
        <button type="button" onClick={exportRecovery}>{originalRecovery ? 'Download original saved data' : 'Download active build with recovery values'}</button>
      </section>}
      {activeTab === 'main' && (
        <MainTab casual={casual}
          resources={resources}
          battleInput={battleInput}
          debuffComparison={debuffComparison}
          ingredients={ingredients}
          army={army}
          scenario={scenario}
          buffs={state.buffState}
          sandbox={state.sandboxState}
          additionalRune={state.additionalRuneState}
          calculatorSettings={calculatorSettings}
          derivedStats={derivedStats}
          selectedUnitId={selectedUnitId}
          setSelectedUnitId={setSelectedUnitId}
          units={units}
          addUnit={addUnit}
          removeUnit={removeUnit}
          updateUnit={updateUnit}
          updateSetting={updateSetting}
          runeLoadouts={runeLoadouts}
          activeRune={activeRune}
        />
      )}

      {activeTab === 'sp-upgrades' && (
        <SpUpgradesTab casual={casual}
          optimizerSettings={state.optimizerSettings}
          setOptimizerSettings={setField('optimizerSettings')}
          resources={resources}
          resourceSettings={state.resourceSettings}
          setResourceSettings={setField('resourceSettings')}
          activeGroupId={spActiveGroupId}
          setActiveGroupId={setSpActiveGroupId}
          investments={spInvestments}
          baseInvestments={state.baseInvestments ?? spInvestments}
          onManualInvestment={updateManualInvestment}
          optimization={optimization}
          onOptimize={() => runOptimization(true)}
          onCancelOptimization={cancelOptimization}
          onUndoOptimization={undoOptimization}
          blocked={loaded.blocked}
        />
      )}

      {activeTab === 'runes' && (
        <RunesTab casual={casual} equipped={calculatorSettings.runeSlot}
          equip={value=>updateSetting('runeSlot',value)}
          runeLoadouts={runeLoadouts}
          updateRuneLoadout={updateRuneLoadout}
          swapRuneLoadouts={swapRuneLoadouts}
        />
      )}

      {activeTab === 'jewels' && (
        <JewelsTab units={units}
          jewels={jewels}
          updateJewel={updateJewel}
          addNormalJewel={handleAddNormalJewel}
          removeNormalJewel={handleRemoveNormalJewel}
        />
      )}
      {activeTab === 'abilities' && <AbilitiesTab simple={casual} energize={army.roundEnergy?.energize ?? army.energize} healingShrine={army.roundEnergy?.healingShrine ?? army.healingShrine} enemyDebuffs={army.roundEnemyDebuffs ?? army.supports?.enemyDebuffs} buffUptimes={army.friendlyBuffUptimes} settings={calculatorSettings} updateSetting={updateSetting} buffs={state.buffState} setBuffs={setField('buffState')} units={units} />}
      {activeTab === 'buffs' && <BuffsTab casual={casual} level={calculatorSettings.theZeroLevel} runeLoadouts={runeLoadouts} activeRuneSlot={calculatorSettings.runeSlot} title={calculatorSettings.title} gameMode={calculatorSettings.gameMode} tocMode={calculatorSettings.tocMode || calculatorSettings.gameMode==='ToC'} gp={calculatorSettings.gp} enemy={scenario.enemy} buffs={saved.buffState} setBuffs={next=>setField('buffState')(current=>{
        const changed=typeof next==='function'?next(current):next;
        return casual ? {...changed,mergeBuffs:current.mergeBuffs,supports:current.supports} : changed;
      })} sandbox={state.sandboxState} setSandbox={setField('sandboxState')} additionalRune={state.additionalRuneState} setAdditionalRune={next=>setField('additionalRuneState')(current=>casual ? {...current,enabled:next.enabled} : next)} />}
      {activeTab === 'build-units' && (
        <BuildUnitsTab casual={casual}
          title={calculatorSettings.title}
          titlePerks={state.buffState.titlePerks}
          results={army.entries}
          jewels={jewels}
          selectedUnitId={selectedUnitId}
          setSelectedUnitId={setSelectedUnitId}
          units={units}
          addUnit={addUnit}
          removeUnit={removeUnit}
          updateUnit={updateUnit}
        />
      )}

    </section>
  );
}
