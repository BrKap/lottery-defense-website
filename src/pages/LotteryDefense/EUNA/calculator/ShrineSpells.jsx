import React from 'react';
import { SHRINE_SPELLS, SHRINE_TIERS, SHRINE_UNLOCK_MILESTONES, MAX_SHRINE_ENERGY_INPUT, MAX_SHRINE_KILLS_INPUT, shrineCastCount, shrineTierUnlocked, shrineRerollAvailable } from '../../../../core/calculator/shrineCalculation';
import { formatCombatNumber as format, isTowerOfChallenge } from '../../../../core/calculator/calculatorHelpers';

export default function ShrineSpells({ simple=false, settings, updateSetting, plan, meteorGem }) {
  const casts = settings.shrineCasts ?? {};
  const energy = plan?.energy;
  const waveLabel=isTowerOfChallenge(settings) ? 'floor' : 'round';
  const unlockText=tier=>`Unlocks after ${waveLabel} ${SHRINE_UNLOCK_MILESTONES[tier]}`;
  const setCount = (id,value) => updateSetting('shrineCasts',{...casts,[id]:shrineCastCount(value)});
  return <section className="card shrine-panel" aria-label="Shrine spells">
    <h3>Shrine Spells</h3>
    {!simple && <p>Choose spells and enter casts per round. Different shrine spells run one at a time.</p>}
    {!shrineRerollAvailable(settings) && <p>Each tier has one rolled spell until rerolls unlock on {waveLabel} 31.</p>}
    {plan?.conflictedTiers?.length>0 && <p role="status">Choose one spell per tier for {plan.conflictedTiers.join(' and ')}. Casts in these tiers are inactive until the conflict is resolved.</p>}
    {settings.abilitiesEnabled === false && <p role="status">All spells are disabled in Abilities. Your shrine choices are saved but inactive.</p>}
    <div className="control-grid">{SHRINE_TIERS.map(tier=>{
      const unlocked=shrineTierUnlocked(tier,settings);
      return <label className="stacked-field" key={tier}>{tier} tier
        <select aria-label={`${tier} tier shrine spell`} disabled={!unlocked} value="" onChange={e=>{
          const id=e.target.value;
          if (id) setCount(id,Math.max(1,shrineCastCount(casts[id])));
        }}><option value="">{unlocked ? 'Add a spell…' : unlockText(tier)}</option>{SHRINE_SPELLS.filter(spell=>spell.tier===tier).map(spell=><option key={spell.id} value={spell.id}>{spell.name}</option>)}</select>
      </label>;
    })}</div>
    <div className="shrine-casts">{SHRINE_SPELLS.filter(spell=>shrineCastCount(casts[spell.id])>0).map(spell=>{
      const row=plan?.rows.find(item=>item.id===spell.id);
      return <article className="shrine-cast" key={spell.id}>
        <div><strong>{spell.name}</strong>{!simple && <p>{spell.description}</p>}
          {row && <small>{row.id==='lightningStorm' ? 'Instant hit' : format(row.activeDuration)+' s effect'} · {format(row.lockDuration)} s casting lock · {row.energySpent} energy{row.energyRequired!==row.energySpent ? ` (${row.energyRequired} required to start)` : ''}{!row.unlocked ? ` · ${unlockText(row.tier)}` : !row.enabled ? ' · Disabled in Abilities' : ''}</small>}
        </div>
        {row?.count>0 && row.value<0 && <p role="status">Can restore up to {format(-row.value)} percentage points of enemy life and shields per hit at this floor.</p>}
        <label className="stacked-field">Casts<input type="number" aria-label={`${spell.name} casts`} min="0" max="999" step="1" value={shrineCastCount(casts[spell.id])} onChange={e=>setCount(spell.id,e.target.value)} /></label>
        <button type="button" className="danger-button" aria-label={`Remove ${spell.name} shrine casts`} onClick={()=>setCount(spell.id,0)}>Remove</button>
      </article>;
    })}</div>
    {!Object.values(casts).some(value=>shrineCastCount(value)>0) && <p>No shrine spells configured.</p>}
    {meteorGem?.ticks>0 && meteorGem.value<0 && <p role="status">Meteor Gem can restore enemy life and shields at this floor.</p>}
    {plan && plan.casts>0 && <p>Sequential spell time: {format(plan.requiredSeconds)} / {format(plan.seconds)} game s · Energy spent: {format(plan.energyRequired)}</p>}
    {!simple && <details open={settings.shrineEnergyWithoutPerk!=null || undefined}>
      <summary>Shrine energy budget</summary>
      <p>Enter energy available for this round before the Energizer bonus. Include normal kill energy and any other energy sources. Leave blank to estimate DPS from your entered casts without an energy check.</p>
      <div className="control-grid">
        <label className="stacked-field">Available energy before Energizer
          <input type="number" min="0" max={MAX_SHRINE_ENERGY_INPUT} step="any" value={settings.shrineEnergyWithoutPerk??''}
            onChange={e=>updateSetting('shrineEnergyWithoutPerk',e.target.value==='' ? null : Math.max(0,Math.min(MAX_SHRINE_ENERGY_INPUT,Number(e.target.value))))} />
        </label>
        {energy?.perKill>0 && <label className="stacked-field">Kills that trigger Energizer
          <input type="number" min="0" max={MAX_SHRINE_KILLS_INPUT} step="1" value={settings.shrineEnergizerKills??0}
            onChange={e=>updateSetting('shrineEnergizerKills',Math.max(0,Math.min(MAX_SHRINE_KILLS_INPUT,Math.floor(Number(e.target.value)||0))))} />
        </label>}
      </div>
      {energy?.perKill>0 && <p>Energizer adds {format(energy.perKill)} energy per qualifying kill, for {format(energy.bonus)} bonus energy.</p>}
      {energy?.available!=null && <p>Available energy {format(energy.available)} · Minimum for selected casts {format(energy.minimum)}</p>}
      <p>The minimum assumes all energy is available before the first cast. It excludes kill timing and energy lost at the cap.</p>
    </details>}
    {plan?.reason && <p role="alert">{plan.reason}</p>}
    {!simple && <details><summary>Shrine and gem effect assumptions</summary>
      <p>The calculator averages buff periods and enemy exposure across your entered casts, without simulating placement or exact cast timing. Time Slip and Vortex Lift provide utility without adding direct DPS.</p>
      <div className="control-grid">
        <label className="stacked-field">Average enemies hit per meteor<input type="number" aria-label="Average enemies hit per meteor" min="1" max="999" step="0.1" value={settings.shrineMeteorTargets??1} onChange={e=>updateSetting('shrineMeteorTargets',Math.max(1,Math.min(999,Number(e.target.value)||1)))} /></label>
        <label className="stacked-field">Average target vitals remaining (%)<input type="number" aria-label="Average target vitals remaining (%)" min="0" max="100" value={settings.shrineTargetVitals??50} onChange={e=>updateSetting('shrineTargetVitals',Math.max(0,Math.min(100,Number(e.target.value)||0)))} /></label>
      </div>
      <p>These settings also apply to Meteor Gem. Remaining vitals limit repeated damage, healing and Death Note’s effect. Ground target availability uses average enemy exposure and modeled lifts. Damage ignores armor and difficulty, then converts to equivalent attack DPS for comparison. Regeneration suppression, movement and meteor misses are excluded.</p>
    </details>}
  </section>;
}
