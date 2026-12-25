import UnitMath from '../UnitMath';
import ArmyList from '../ArmyList';
import {DEFAULT_SHADOW_FURY_CAST_FLOOR} from '../../../../../core/calculator/shadowFuryCalculation';
import {DEFAULT_LIGHTNING_DASH_CAST_FLOOR} from '../../../../../core/calculator/lightningDashCalculation';
import {DEFAULT_CONSUME_DNA_LOSS} from '../../../../../core/calculator/consumeDnaCalculation';
import {DEFAULT_VOID_MISSILE_CAST_FLOOR} from '../../../../../core/calculator/voidThrasherCalculation';
import {DEFAULT_QUANTUM_CAST_FLOOR} from '../../../../../core/calculator/quantumRayCalculation';
import {DEFAULT_TERRA_CAST_OVERHEAD} from '../../../../../core/calculator/terraTentacleCalculation';
import {DEFAULT_PUKE_CHANNEL_PERCENT} from '../../../../../core/calculator/pukeCalculation';
import splashSpells from '../../../../../data/euna/calculator/secondarySplashModels';
import { resolveTitlePerks } from '../../../../../core/calculator/titlePerks';
import {supportsPromotion} from '../../../../../core/calculator/promotionCalculation';
import { areaTargetMode, automaticSecondaryPrimaryHits, supportsAutomaticSplash } from '../../../../../core/calculator/areaDamageCalculation';
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useCalculatorConfig } from '../../../../../core/calculator/CalculatorConfigContext';
import {
  formatCombatNumber as formatNumber,
  toNumber,
} from '../../../../../core/calculator/calculatorHelpers';

import { canReceiveJewel, hasTanzaniteTransfer, usesWholeArmor } from '../../../../../core/calculator/unitUpgradeAccess';
import { getEquippableJewels } from '../../../../../core/calculator/jewelHelpers';

export default function BuildUnitsTab({
  casual=false,
  title,
  titlePerks,
  jewels,
  results = [],
  selectedUnitId,
  setSelectedUnitId,
  units,
  addUnit,
  removeUnit,
  updateUnit,
}) {
  const { calculator } = useCalculatorConfig();
  const upgradeMasterEnabled=resolveTitlePerks(title,titlePerks).active.includes(10);
  const { RANK_OPTIONS, UNIT_RECIPES, unitLibrary } = calculator;
  const [unitSearch, setUnitSearch] = useState('');
  const [raceFilter, setRaceFilter] = useState('all');
  // A race includes its Bio/Mech subgroups and either side of mixed-race units.
  const filteredUnits = unitLibrary.filter(unit => (raceFilter === 'all' || unit.race === raceFilter || unit.race.split(/\s*\+\s*/).some(group => group === raceFilter || group.startsWith(raceFilter + ' '))) && `${unit.name} ${unit.race}`.toLowerCase().includes(unitSearch.trim().toLowerCase()));
  const [detailsEntryId, setDetailsEntryId] = useState(null);
  const closeButtonRef = useRef(null);
  const dialogRef = useRef(null);
  const triggerRef = useRef(null);
  const detailsUnit = units.find(unit => unit.entryId === detailsEntryId);
  const detailsResult = results.find(result => result.entryId === detailsEntryId);
  const display = value => value == null ? 'Unavailable' : formatNumber(value);
  const closeDetails = () => { setDetailsEntryId(null); requestAnimationFrame(() => triggerRef.current?.focus()); };

  useEffect(() => {
    if (detailsEntryId) closeButtonRef.current?.focus();
  }, [detailsEntryId]);
  useEffect(() => {
    if (!detailsEntryId) return undefined;
    const onKeyDown = event => {
      if (event.key === 'Escape') closeDetails();
      if (event.key === 'Tab') {
        const controls = [...(dialogRef.current?.querySelectorAll('button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])') ?? [])];
        if (!controls.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [detailsEntryId]);

  return (
    <section className="card tab-panel-card unit-builder">
      <section className="unit-library" aria-label="Add units to build">
        <header><h3>Unit library</h3><span>{filteredUnits.length} units</span></header>
        <div className="placeholder-config-grid">
          <label className="stacked-field">Find a unit<input type="search" aria-label="Find a unit" value={unitSearch} onChange={e => setUnitSearch(e.target.value)} placeholder="Search units" /></label>
          <label className="stacked-field">Race<select value={raceFilter} onChange={e => setRaceFilter(e.target.value)}><option value="all">All races</option>{[...new Set(unitLibrary.map(u => u.race))].sort().map(race => <option key={race}>{race}</option>)}</select></label>
        </div>
        <div className="unit-search-results">{filteredUnits.map(unit => <button className="card unit-search-card" type="button" key={unit.id} onClick={() => addUnit(unit.id)} disabled={unit.id === 'artifact' && units.some(u => u.unitId === 'artifact')} aria-label={`Add ${unit.name}`}>
          <span><strong>{unit.name}</strong><br /><small>{unit.race}</small></span>
          <span className="unit-card-action"><span aria-hidden="true">+</span></span>
        </button>)}</div>
        {filteredUnits.length === 0 && <p>No units match. Try another name or race.</p>}
      </section>

      {casual ? <ArmyList {...{units,results,jewels,updateUnit,removeUnit}} ranks={RANK_OPTIONS}/> :
      <div className="unit-table-scroll">
        <table className="unit-table build-units-table">
          <thead>
            <tr>
              <th className="col-unit">Unit</th>
              <th className="col-count">Count</th>
              <th className="col-rank">Rank</th>
              <th className="col-level">Lvl</th>
              <th className="col-armor" title="Include any GP Armor already received in the Armor total">Armor</th>
              <th className="col-lb">LB</th>
              <th className="col-overmind">Overmind</th>
              <th className="col-jewel">Jewel</th>
              <th className="col-dps">Unit DPS</th>
              <th className="col-full-dps">Total DPS</th>
              <th className="col-actions">Remove</th>
            </tr>
          </thead>

          <tbody>
            {units.map((unit) => {
              const result = results.find(r => r.entryId === unit.entryId);
              const spellOnlyDps = result?.spellOnlyDps;
              const recipeText = UNIT_RECIPES[unit.unitId]?.recipeText;
              const inheritedArmor = unit.upgradeAccess?.inheritedArmor;
              const mourningJet = jewels.some(jewel => jewel.entryId === unit.jewel && jewel.typeId === 'jet');
              const transferred = hasTanzaniteTransfer(unit,jewels);
              const autoArea = areaTargetMode(unit) === 'auto' && supportsAutomaticSplash(unit.nativeWeapon);
              return (
                <tr key={unit.entryId}>
                  <td className="unit-name-cell">
                    <div className="unit-name-and-info">
                      <span>{unit.name}</span>
                      <button className="unit-info-button" type="button" title={`Calculation details for ${unit.name}`} onClick={event => { triggerRef.current = event.currentTarget; setDetailsEntryId(unit.entryId); }} aria-label={`Calculation details for ${unit.name}`}>i</button>
                    </div>
                    {recipeText && <details className="area-target-controls"><summary>Hidden recipe</summary><p>{recipeText}</p></details>}
                    {supportsPromotion(unit.unitId) && <details className="area-target-controls"><summary>Promotion</summary>
                      <label>Kills per unit<input aria-label={`${unit.name} Promotion kills per unit`} type="number" min="0" step="1" value={unit.promotionKills??0} onChange={e=>updateUnit(unit.entryId,'promotionKills',Number(e.target.value))}/></label>
                      <small>500 kills +5 energy/s · 1,000 kills +2 range · 2,000 kills +100% physical damage.</small>
                    </details>}
                    {unit.personalUpgrades!==false && unit.upgradeAccess?.armor!==false && !transferred && (upgradeMasterEnabled || unit.upgradeMasterStacks>0) && <details className="area-target-controls"><summary>Upgrade Master earned bonus</summary>
                      <label>Bonus points already awarded<input aria-label={`${unit.name} Upgrade Master earned bonus`} type="number" min="0" max="1000" step="1" value={unit.upgradeMasterStacks??0} disabled={!upgradeMasterEnabled} onChange={e=>updateUnit(unit.entryId,'upgradeMasterStacks',Number(e.target.value))}/></label>
                      <small>Exclude these points from Armor.</small>
                    </details>}
                    {transferred ? <small>Enter transferred values. Armor and Limit Break purchases are locked after the swap.</small>
                      : inheritedArmor && <small>Include Armor inherited from {inheritedArmor.donorName}.</small>}
                    {!transferred && inheritedArmor?.minimumAtMerge && <small>The merge starts with at least {inheritedArmor.minimumAtMerge} inherited Armor. Enter the current total if it has changed.</small>}

                    {unit.helperModel && <small>Shared buffs and jewels apply. No race upgrades.</small>}
                    {unit.nativeWeapon?.abilityCycle?.kind==='empirical-energy' && <details className="area-target-controls"><summary>Autocast average</summary>
                      <label>Cast estimate<select aria-label={`${unit.name} cast estimate`} value={unit.autocastEfficiencyPercent==null ? 'auto' : 'manual'} onChange={e=>updateUnit(unit.entryId,'autocastEfficiencyPercent',e.target.value==='auto' ? null : 100)}><option value="auto">Automatic average</option><option value="manual">Manual efficiency</option></select></label>
                      {unit.autocastEfficiencyPercent!=null && <label>Energy used for casts (%)<input aria-label={`${unit.name} autocast efficiency percent`} type="number" min="0" max="100" value={unit.autocastEfficiencyPercent} onChange={e=>updateUnit(unit.entryId,'autocastEfficiencyPercent',Number(e.target.value))}/></label>}
                      <small>Auto uses attack speed and energy regeneration.</small>
                    </details>}
                    {unit.unitId==='vorazun-champion' && <details className="area-target-controls"><summary>Shadow Fury averages</summary>
                      <label>Automatic availability (%)<input aria-label="Shadow Fury automatic availability percent" type="number" min="0" max="100" step="0.1" value={unit.shadowFuryAvailabilityPercent??0} onChange={e=>updateUnit(unit.entryId,'shadowFuryAvailabilityPercent',Number(e.target.value))}/></label>
                      <label>Cast cycle floor (local seconds)<input aria-label="Shadow Fury cast cycle floor local seconds" type="number" min="0.0625" max="10" step="0.0625" value={unit.shadowFuryCastFloorLocalSeconds??DEFAULT_SHADOW_FURY_CAST_FLOOR} onChange={e=>updateUnit(unit.entryId,'shadowFuryCastFloorLocalSeconds',Number(e.target.value))}/></label>
                      <label><input aria-label="Shadow Fury automatic ordinary attack loss" type="checkbox" checked={unit.shadowFuryOrdinaryLossPercent==null} onChange={e=>updateUnit(unit.entryId,'shadowFuryOrdinaryLossPercent',e.target.checked ? null : result?.details?.channelActivity?.automaticPercent??0)}/>Automatic ordinary attack loss</label>
                      <label>Ordinary attack time lost (%)<input aria-label="Shadow Fury ordinary attack loss percent" type="number" min="0" max="100" step="0.1" disabled={unit.shadowFuryOrdinaryLossPercent==null} value={unit.shadowFuryOrdinaryLossPercent??result?.details?.channelActivity?.automaticPercent??0} onChange={e=>updateUnit(unit.entryId,'shadowFuryOrdinaryLossPercent',Number(e.target.value))}/></label>
                      <small>Eight total Spell strikes. Hold Position prevents autocast.</small>
                    </details>}
                    {unit.unitId==='alarak-champion' && <details className="area-target-controls"><summary>Deadly Charge averages</summary>
                      <label>Successful automatic charges per round<input aria-label="Alarak successful charges per round" type="number" min="0" max="1000" step="0.1" value={unit.chargeCastsPerRound??0} onChange={e=>updateUnit(unit.entryId,'chargeCastsPerRound',Number(e.target.value))}/></label>
                      <label>Ordinary attack time lost (%)<input aria-label="Alarak charge ordinary attack loss percent" type="number" min="0" max="100" step="0.1" value={unit.chargeOrdinaryLossPercent??0} onChange={e=>updateUnit(unit.entryId,'chargeOrdinaryLossPercent',Number(e.target.value))}/></label>
                      <small>Opening charge · 120 base damage.</small>
                    </details>}
                    {unit.unitId==='artanis' && <details className="area-target-controls"><summary>Lightning Dash averages</summary>
                      <label>Cast cycle floor (game seconds)<input aria-label="Lightning Dash cast cycle floor seconds" type="number" min="0" max="10" step="0.01" value={unit.lightningDashCastFloorSeconds??DEFAULT_LIGHTNING_DASH_CAST_FLOOR} onChange={e=>updateUnit(unit.entryId,'lightningDashCastFloorSeconds',Number(e.target.value))}/></label>
                      <label>Ordinary attack time lost (%)<input aria-label="Lightning Dash ordinary attack loss percent" type="number" min="0" max="100" step="0.1" value={unit.lightningDashOrdinaryLossPercent??0} onChange={e=>updateUnit(unit.entryId,'lightningDashOrdinaryLossPercent',Number(e.target.value))}/></label>
                      <small>140 base damage · 85% of enemy armor.</small>
                    </details>}
                    {unit.unitId==='void-thrasher' && <details className="area-target-controls"><summary>Void Missile averages</summary>
                      <label>Cast cycle floor (game seconds)<input aria-label="Void Missile cast cycle floor seconds" type="number" min="0" max="10" step="0.01" value={unit.voidMissileCastFloorSeconds??DEFAULT_VOID_MISSILE_CAST_FLOOR} onChange={e=>updateUnit(unit.entryId,'voidMissileCastFloorSeconds',Number(e.target.value))}/></label>
                      <label>Ordinary attack time lost (%)<input aria-label="Void Missile ordinary attack loss percent" type="number" min="0" max="100" step="0.1" value={unit.voidMissileOrdinaryLossPercent??0} onChange={e=>updateUnit(unit.entryId,'voidMissileOrdinaryLossPercent',Number(e.target.value))}/></label>
                      <small>4 spell hits · ignores armor. Void Thunder is control-only.</small>
                    </details>}
                    {unit.unitId==='xelnaga-kerrigan' && <details className="area-target-controls"><summary>Quantum Ray channel average</summary>
                      <label>Cast cycle floor (game seconds)<input aria-label="Quantum Ray cast cycle floor seconds" type="number" min="0" max="10" step="0.0001" value={unit.quantumCastFloorSeconds??DEFAULT_QUANTUM_CAST_FLOOR} onChange={e=>updateUnit(unit.entryId,'quantumCastFloorSeconds',Number(e.target.value))}/></label>
                      <label>Ordinary attack loss<select aria-label="Quantum Ray channel loss mode" value={unit.quantumChannelPercent==null ? 'auto' : 'manual'} onChange={e=>updateUnit(unit.entryId,'quantumChannelPercent',e.target.value==='auto' ? null : result?.details?.channelActivity?.channelPercent ?? 6)}><option value="auto">Automatic average</option><option value="manual">Manual average</option></select></label>
                      <label>Ordinary attack time lost (%)<input aria-label="Quantum Ray ordinary attack loss percent" type="number" min="0" max="100" step="0.1" disabled={unit.quantumChannelPercent==null} value={unit.quantumChannelPercent??result?.details?.channelActivity?.automaticPercent??6} onChange={e=>updateUnit(unit.entryId,'quantumChannelPercent',Number(e.target.value))}/></label>
                      <small>2 hits per channel. Acceleration does not shorten the channel.</small>
                    </details>}
                    {unit.unitId==='terra-tron' && <details className="area-target-controls"><summary>Tentacle channel average</summary>
                      <label>Cast acquisition overhead (game seconds)<input aria-label="Terra Tron cast overhead seconds" type="number" min="0" max="10" step="0.001" value={unit.terraCastOverheadSeconds??DEFAULT_TERRA_CAST_OVERHEAD} onChange={e=>updateUnit(unit.entryId,'terraCastOverheadSeconds',Number(e.target.value))}/></label>
                      <label>Ordinary attack loss<select aria-label="Terra Tron channel loss mode" value={unit.terraChannelPercent==null ? 'auto' : 'manual'} onChange={e=>updateUnit(unit.entryId,'terraChannelPercent',e.target.value==='auto' ? null : result?.details?.channelActivity?.channelPercent ?? 10)}><option value="auto">Automatic average</option><option value="manual">Manual average</option></select></label>
                      <label>Ordinary attack time lost (%)<input aria-label="Terra Tron ordinary attack loss percent" type="number" min="0" max="100" step="0.1" disabled={unit.terraChannelPercent==null} value={unit.terraChannelPercent??result?.details?.channelActivity?.automaticPercent??10} onChange={e=>updateUnit(unit.entryId,'terraChannelPercent',Number(e.target.value))}/></label>
                      <small>11 hits on one target.</small>
                    </details>}
                    {unit.unitId==='hybrid' && <details className="area-target-controls"><summary>Consume DNA attack loss</summary><label>Ordinary attack time lost (%)<input aria-label="Consume DNA ordinary attack loss percent" type="number" min="0" max="100" step="0.1" value={unit.consumeDnaOrdinaryLossPercent??DEFAULT_CONSUME_DNA_LOSS} onChange={e=>updateUnit(unit.entryId,'consumeDnaOrdinaryLossPercent',Number(e.target.value))}/></label><small>Four hits on one target. Disabled casts cost no attack time.</small></details>}
                    {unit.unitId==='karax-champion' && <details className="area-target-controls">
                      <summary>Photon Cannon attack uptime</summary>
                      <label>Time actively attacking (%)<input aria-label="Photon Cannon attack uptime percent" type="number" min="0" max="100" step="0.1"
                        value={unit.cannonAttackUptimePercent??100} onChange={e=>updateUnit(unit.entryId,'cannonAttackUptimePercent',Number(e.target.value))}/></label>
                    </details>}
                    {unit.unitId==='queen-classic' && <details className="area-target-controls"><summary>Broodling attack uptime</summary><label>Time actively attacking (%)<input aria-label={`${unit.name} Broodling attack uptime percent`} type="number" min="0" max="100" value={unit.broodlingAttackUptimePercent??100} onChange={e=>updateUnit(unit.entryId,'broodlingAttackUptimePercent',Number(e.target.value))}/></label><small>Lower for travel time. The direct cast hit remains.</small></details>}
                    {unit.unitId==='queen-classic' && <details className="area-target-controls"><summary>Puke channel share</summary><label>Time spent channeling (%)<input aria-label="Queen Puke channel share percent" type="number" min="0" max="100" step="0.1" value={unit.pukeChannelPercent??DEFAULT_PUKE_CHANNEL_PERCENT} onChange={e=>updateUnit(unit.entryId,'pukeChannelPercent',Number(e.target.value))}/></label><small>3 s channel ÷ 10 s cooldown = 30% attack time lost.</small></details>}
                    {unit.summonModel && <details className="area-target-controls"><summary>Locust attack uptime</summary><label>Time actively attacking (%)<input aria-label={`${unit.name} Locust attack uptime percent`} type="number" min="0" max="100" value={unit.locustAttackUptimePercent??100} onChange={e=>updateUnit(unit.entryId,'locustAttackUptimePercent',Number(e.target.value))}/></label><small>Default assumes continuous attacking. Lower this for travel, idle time or lost targets.</small></details>}
                    {unit.nativeWeapon?.magazine && <details className="area-target-controls"><summary>Servitor ranks</summary><p>New Servitors follow your Professional Basic Rank purchases. Set their creation level if they were created before a later purchase.</p><label>Basic Rank when created<select aria-label={`${unit.name} Basic Rank when created`} value={unit.servitorBasicRank??''} onChange={e=>updateUnit(unit.entryId,'servitorBasicRank',e.target.value==='' ? null : Number(e.target.value))}><option value="">Use current SP upgrades</option>{[0,1,2,3,4].map(level=><option key={level} value={level}>{level}</option>)}</select></label><small>Parent rank, level, armor, LB and jewel do not affect this primary attack estimate.</small></details>}
                    {(unit.nativeWeapon?.meleeWeapon || unit.summonModel) && <details className="area-target-controls"><summary>Average attack mix</summary>
                      <p>Choose the share of attack time spent using ranged attacks. The remaining time uses melee attacks.</p>
                      <label className="stacked-field">Ranged time (%)
                        <input aria-label={`${unit.name} ranged attack time percent`} type="number" min="0" max="100" step="1" value={unit.rangedTimePercent??100} onChange={e=>updateUnit(unit.entryId,'rangedTimePercent',Number(e.target.value))} />
                      </label>
                      <small>{100-(unit.rangedTimePercent??100)}% melee · {unit.rangedTimePercent??100}% ranged</small>
                    </details>}
                    {splashSpells.filter(model=>model.unitId===unit.unitId).map(model=>{
                      const choice=unit.secondarySplash?.[model.id] ?? {mode:'auto',targets:[]};
                      const spell=result?.details?.secondarySpells?.find(row=>row.id===model.id);
                      const moving=model.areaShape==='moving-pulses',staged=model.areaShape==='staged-pulses',stationary=Boolean(model.stationarySearch),editablePrimary=moving||staged||stationary||model.allowPrimaryHitOverride;
                      const primaryHits=spell?.primaryPulses ?? automaticSecondaryPrimaryHits(model,0);
                      // SC2_FIXED_4096: editor target counts are analytical averages; a missing native
                      // per-cast cap uses the saved-input bound, while combat caps by available enemies.
                      const updateChoice=patch=>updateUnit(unit.entryId,'secondarySplash',{...unit.secondarySplash,[model.id]:{...choice,...patch}});
                      return <details className="area-target-controls" key={model.id}><summary>{model.name} area targets</summary>
                        {model.stormIntervals && <>
                          <label><input type="checkbox" checked={choice.storm!==false} onChange={e=>updateChoice({storm:e.target.checked})}/> Include Lightning Storm energy use</label>
                          <small>Storm spends 300 energy and deals no damage. It can delay Repel by about 1% at base regeneration. Uncheck this if you disable Storm in game.</small>
                        </>}
                        <label className="stacked-field">Target estimate<select aria-label={`${unit.name} ${model.name} target mode`} value={choice.mode} onChange={e=>updateChoice({mode:e.target.value})}><option value="auto">Automatic average</option><option value="manual">{editablePrimary ? 'Manual averages' : 'Manual extra targets'}</option></select></label>
                        <small>{model.weaponTargetPulsePeriod ? 'All Colossi share up to two burn hits per second per ground target.' : staged ? 'Inner ring · 20 full hits. Middle · 15. Outer · 10.' : moving ? 'Extra targets per pulse. Repeated hits count again.' : 'Extra targets exclude the main target. Auto uses enemy density and attack area.'}</small>
                        {editablePrimary && <label className="stacked-field">Main-target hits per cast (maximum {model.pulses})<input aria-label={`${unit.name} ${model.name} main-target hits`} type="number" min="0" max={model.pulses} step="0.1" disabled={choice.mode!=='manual'} value={Number((choice.mode==='manual' ? choice.primaryHits??primaryHits : primaryHits).toFixed(3))} onChange={e=>updateChoice({primaryHits:Math.max(0,Math.min(model.pulses,Number(e.target.value)||0))})}/></label>}
                        {model.splashRings.length>1 && <small>Enter each extra enemy in one ring only; the outer ring excludes enemies in the inner ring.</small>}
                        {model.initialAreaHit?.splashRings && <small>Irradiate’s initial hit can reach every nearby enemy. Each periodic pulse hits the primary and up to three extra enemies.</small>}
                        {model.splashRings.map((ring,i)=>{
                          const targetLimit = model.initialAreaHit?.splashRings ? undefined : ring.maxExtraTargets;
                          const initialTargets = spell?.initialAreaTargets;
                          const automaticTargets = initialTargets === undefined ? spell?.splash?.rings[i]?.targets ?? 0 : initialTargets - 1;
                          return <label className="stacked-field" key={i}>{moving ? `Extra targets per pulse (radius ${ring.radius})` : model.weaponTargetPulsePeriod ? 'Extra targets in the burn footprint' : model.clockedSweep ? 'Extra targets in the line' : model.areaGeometry?.kind==='rectangle' ? 'Extra targets in the wave' : i>0 ? `Extra targets between radius ${model.splashRings[i-1].radius} and ${ring.radius}` : `Extra targets within ${model.extendByUnitRadius ? 'base ' : ''}radius ${ring.radius}`}{targetLimit!==undefined ? ` (maximum ${targetLimit})` : ' (limited by available enemies)'}<input aria-label={`${unit.name} ${model.name} extra targets${model.splashRings.length>1 ? ` ring ${i+1}` : ''}`} type="number" min="0" max={targetLimit ?? 999} step="0.1" disabled={choice.mode!=='manual'} value={choice.mode==='manual' ? choice.targets?.[i]??0 : Number(automaticTargets.toFixed(3))} onChange={e=>updateChoice({targets:model.splashRings.map((_,j)=>i===j ? Math.max(0,Math.min(targetLimit ?? 999,Number(e.target.value)||0)) : choice.targets?.[j]??0)})}/></label>;
                        })}
                      </details>;
                    })}
                    {unit.nativeWeapon?.splashRings && <details className="area-target-controls"><summary>Average area targets</summary>
                      <p>Extra targets per hit, excluding the main target.</p>
                      {supportsAutomaticSplash(unit.nativeWeapon) && <label className="stacked-field">Target estimate<select aria-label={`${unit.name} area target mode`} value={autoArea ? 'auto' : 'manual'} onChange={e=>updateUnit(unit.entryId,'splashMode',e.target.value)}><option value="auto">Automatic average</option><option value="manual">Manual extra targets</option></select></label>}
                      {autoArea && <small>{unit.nativeWeapon.areaShape==='sweep' ? 'Count each enemy once, even if the attack overlaps.' : 'Based on enemy density and splash radius.'}</small>}
                      {unit.nativeWeapon.splashRings.map((ring,i)=><label className="stacked-field" key={i}>
                        {ring.baseDamage !== undefined ? 'Splash damage' : `${Number(ring.fraction)*100}% damage`}{unit.nativeWeapon.splashRings.length>1 ? ` tier ${i+1}` : ''}
                        <input aria-label={`${unit.name} extra targets ${ring.baseDamage !== undefined ? 'for splash damage' : `at ${Number(ring.fraction)*100}% damage`}`} type="number" min="0" max="999" step="0.1" disabled={autoArea} value={autoArea ? Number((result?.details?.areaDamage?.rings[i]?.targets ?? 0).toFixed(2)) : unit.splashTargets?.[i]??0} onChange={e=>updateUnit(unit.entryId,'splashTargets',unit.nativeWeapon.splashRings.map((_,j)=>j===i ? Number(e.target.value) : unit.splashTargets?.[j]??0))} />
                      </label>)}
                    </details>}
                    {result?.status==='unavailable' && <small role="status">Check unit settings and equipped jewel.</small>}
                  </td>

                  <td>
                    <input
                      className="table-input input-xs"
                      type="number"
                      min="0"
                      max={unit.maxCount ?? 999}
                      value={unit.count ?? 1}
                      onChange={(event) =>
                        updateUnit(unit.entryId, 'count', toNumber(event.target.value))
                      }
                    />
                  </td>

                  <td>
                    <select
                      className="table-input input-sm"
                      disabled={unit.personalUpgrades===false}
                      value={unit.rank ?? ''}
                      onChange={(event) =>
                        updateUnit(unit.entryId, 'rank', event.target.value)
                      }
                    >
                      {(RANK_OPTIONS.includes(unit.rank) ? RANK_OPTIONS : [unit.rank, ...RANK_OPTIONS]).map((rank) => (
                        <option key={rank} value={rank}>
                          {rank}
                        </option>
                      ))}
                    </select>
                  </td>

                  <td>
                    <input
                      className="table-input input-xs"
                      type="number"
                      min="0"
                      max="11"
                      disabled={unit.personalUpgrades===false || unit.upgradeAccess?.level===false}
                      aria-label={`${unit.name} level`}
                      value={unit.level ?? 0}
                      onChange={(event) =>
                        updateUnit(unit.entryId, 'level', toNumber(event.target.value))
                      }
                    />
                  </td>

                  <td>
                    <input
                      className="table-input input-sm"
                      type="number"
                      min="0"
                      max="1000"
                      disabled={!transferred && (unit.personalUpgrades===false || (unit.upgradeAccess?.armor===false && !inheritedArmor))}
                      step={usesWholeArmor(unit,jewels) ? '1' : undefined}
                      aria-label={`${unit.name} ${transferred ? 'transferred armor' : inheritedArmor ? 'inherited armor' : 'armor'}`}
                      value={unit.armor ?? 0}
                      onChange={(event) =>
                        updateUnit(unit.entryId, 'armor', toNumber(event.target.value))
                      }
                    />
                  </td>

                  <td>
                    <input
                      className="table-input input-xs"
                      type="number"
                      min="0"
                      max="6"
                      disabled={!transferred && (unit.personalUpgrades===false || unit.upgradeAccess?.lb===false)}
                      aria-label={`${unit.name} ${transferred ? 'transferred limit break' : 'lb'}`}
                      value={unit.lb ?? 0}
                      onChange={(event) =>
                        updateUnit(unit.entryId, 'lb', toNumber(event.target.value))
                      }
                    />
                  </td>

                  <td className="overmind-cell"><select disabled={unit.personalUpgrades===false} aria-label={`${unit.name} Overmind AD stacks`} value={unit.overmindStacks ?? 0} onChange={e => updateUnit(unit.entryId, 'overmindStacks', Number(e.target.value))}>{[0,1,2,3,4,5].map(n => <option key={n}>{n}</option>)}</select></td>
                  <td>
                    <select
                      className="table-input input-md"
                      disabled={!canReceiveJewel(unit) && (unit.jewel ?? 'none') === 'none'}
                      aria-label={`${unit.name} jewel`}
                      value={unit.jewel ?? 'none'}
                      onChange={(event) =>
                        updateUnit(unit.entryId, 'jewel', event.target.value)
                      }
                    >
                      {getEquippableJewels(jewels, unit.jewel ?? 'none', units, unit).map((jewel) => (
                        <option key={jewel.value} value={jewel.value}>
                          {jewel.label}
                        </option>
                      ))}
                    </select>
                    {mourningJet && <label className="stacked-field">Mourning Jet effect
                      <select aria-label={`${unit.name} Mourning Jet effect`}
                        value={unit.jetReceivesInnate === false ? 'rolls' : 'full'}
                        onChange={event => updateUnit(unit.entryId, 'jetReceivesInnate', event.target.value === 'full')}>
                        <option value="full">Rolls, innate and enhancement</option>
                        <option value="rolls">Base rolls only</option>
                      </select>
                    </label>}
                  </td>

                  <td className="static-cell">
                    {spellOnlyDps !== undefined ? display(spellOnlyDps / Math.max(1, unit.count)) + ' (spell)' : result?.status === 'pending' ? 'Pending' : display(result?.perUnitDps)}
                  </td>

                  <td className="static-cell">
                    {spellOnlyDps !== undefined ? display(spellOnlyDps) + ' (spell)' : result?.status === 'pending' && unit.count > 0 ? 'Pending' : display(result?.fullDps)}
                  </td>

                  <td>
                    <button
                      className="ghost-button danger"
                      type="button"
                      onClick={() => removeUnit(unit.entryId)}
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              );
            })}

            {units.length === 0 && (
              <tr>
                <td colSpan="11">
                  <div className="empty-table-message">
                    No unit entries yet. Add a unit above to start building.
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>}
      {detailsUnit && createPortal(<div className="calculation-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) closeDetails(); }}>
        <section ref={dialogRef} className="calculation-modal card" role="dialog" aria-modal="true" aria-labelledby="calculation-modal-title">
          <div className="calculation-modal-heading">
            <h3 id="calculation-modal-title">{detailsUnit.name} · DPS breakdown</h3>
            <button ref={closeButtonRef} type="button" onClick={closeDetails} aria-label="Close calculation details">×</button>
          </div>
          <UnitMath result={detailsResult} unit={detailsUnit} />
        </section>
      </div>, document.body)}
    </section>
  );
}
