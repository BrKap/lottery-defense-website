import React from 'react';
import GemPicker from '../GemPicker';
import TitlePerks from '../TitlePerks';
import { MERGE_BUFFS, MERGE_BUFF_CHOICES } from '../../../../../core/calculator/mergeBuffs';
import { ADDITIONAL_RUNE_STAT_KEYS, ADDITIONAL_RUNE_METHODS, getSuperBuffGem, PRIMARY_ENEMY_ROLLS, selectedPrimaryEnemyRoll } from '../../../../../core/calculator/buffOptions';
import { gpEndingRows } from '../../../../../core/calculator/gpEndingCombat';
const statLabels = { attackDamage: 'Attack Damage', attackSpeed: 'Attack Speed', critDamage: 'Critical Damage', critChance: 'Critical Chance', finalDamage: 'Final Damage', acceleration: 'Acceleration %', skillDamage: 'Skill Damage', armorReduction: 'Armor Reduction', multiCrit: 'Multi Crit' };
function ManualStats({ label, value, onChange, additional = false }) {
  const method = value.method ?? 'manual';
  const fields = additional ? ADDITIONAL_RUNE_STAT_KEYS : Object.keys(statLabels);
  return <section className="card"><h4>{label}</h4>
    <label><input type="checkbox" checked={value.enabled} onChange={e => onChange({ ...value, enabled: e.target.checked })} /> Enable {label}</label>
    {additional && <label className="stacked-field">Calculation method<select aria-label="Additional Rune calculation method" value={method} onChange={e => onChange({ ...value, method: e.target.value })}>
      {!ADDITIONAL_RUNE_METHODS.some(m => m.id === method) && <option value={method}>Saved method (unavailable)</option>}
      {ADDITIONAL_RUNE_METHODS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}
    </select></label>}
    {additional && method !== 'manual' ? <p role="status">Automatic calculation from runes 1–5 is awaiting formulas. Test is excluded. No additional stats are applied; your manual inputs remain saved.</p> :
      <div className="placeholder-config-grid">{fields.map(key => <label className="stacked-field" key={key}>{statLabels[key]}
        <input aria-label={`${label} ${statLabels[key]}`} type="number" value={value.stats[key] ?? 0} disabled={!value.enabled} onChange={e => onChange({ ...value, stats: { ...value.stats, [key]: Number(e.target.value) || 0 } })} />
      </label>)}</div>}
  </section>;
}
function GpEndingBonuses({ gp = 0, enemy }) {
  const rewards = gpEndingRows(gp);
  return <section className="card">
    <h4>GP ending bonuses</h4>
    <p>Uses GP from Main. DPS averages bonus uptime while enemies remain, including bonuses that carry into a rolling wave.</p>
    {rewards.length > 0 ? <ul>{rewards.map(({ id, name, effect, rank, threshold, upgradedThreshold }) =>
      <li key={id}>{name} · Rank {rank} ({rank === 2 ? upgradedThreshold : threshold} GP) · {effect}</li>
    )}</ul> : <p>No ending bonuses unlocked.</p>}
    {rewards.length > 0 && enemy?.timingModel === 'hyper-final-cutoff' &&
      <p role="status">Hyper 115 can inherit bonuses from round 114. Defeat occurs before round 115’s ending timer starts.</p>}
  </section>;
}

export default function BuffsTab({ casual=false, level, title, gameMode, tocMode, gp, enemy, buffs, setBuffs, sandbox, setSandbox, additionalRune, setAdditionalRune, runeLoadouts = [], activeRuneSlot }) {
  const update = (key, value) => setBuffs(current => ({ ...current, [key]: value }));
  return <section className="card tab-panel-card buff-workspace">
    <GemPicker {...{buffs,setBuffs,title,level,casual}} />
    <aside className="buff-tools">
    <section className="card"><h3>Wave buffs</h3>
    {tocMode && <p>Full Team Buff is inactive in ToC.</p>}
    <div className="placeholder-config-grid">
      <label className="stacked-field">Full Team Buff<select disabled={tocMode} value={buffs.teamBuffCount} onChange={e => update('teamBuffCount', Number(e.target.value))}>{[0,1,2].map(n => <option key={n}>{n}</option>)}</select></label>
      <label className="stacked-field">Primary enemy roll<select value={selectedPrimaryEnemyRoll(buffs)} onChange={e=>update('primaryEnemyRoll', e.target.value)}>
        {Object.entries(PRIMARY_ENEMY_ROLLS).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
    </div>
    {selectedPrimaryEnemyRoll(buffs)==='rampage' && <p>Rampage speeds up enemy effects by 50%.</p>}
    </section>
    <details className="card"><summary>Gem settings</summary>
      <label className="stacked-field">Minerals in bank<input type="number" min="0" value={buffs.bankMinerals??1000} onChange={e=>update('bankMinerals',Math.max(0,Number(e.target.value)||0))} /></label>
      <label className="stacked-field">Artifact sales (@sa)<input type="number" min="0" max="15" value={buffs.artifactSales??0} onChange={e=>update('artifactSales',Math.max(0,Math.min(15,Math.floor(Number(e.target.value)||0))))} /></label>
      <label className="stacked-field">Successful counter<select value={buffs.gemCounterProc??'none'} onChange={e=>update('gemCounterProc',e.target.value)}>
        <option value="none">None</option><option value="silence">Silence Gem · Sealed</option><option value="shieldOff">Shield Off Gem · Invulnerability</option>
      </select></label>
      <label><input type="checkbox" checked={buffs.effectDisplayDisabled===true} onChange={e=>update('effectDisplayDisabled',e.target.checked)} /> In-game effect display disabled</label>
      {!casual && <p>Choose a counter only if the equipped gem triggered without an active shrine spell. Economy effects require manual build updates.</p>}
    </details>
    <details className="card"><summary>Title perks</summary>
    <TitlePerks title={title} gameMode={gameMode} tocMode={tocMode} value={buffs.titlePerks} onChange={value=>update('titlePerks',value)} />
    </details>
    <details className="card"><summary>GP ending bonuses</summary><GpEndingBonuses gp={gp} enemy={enemy} /></details>
    {!casual && <details className="card">
      <summary>Merge bonuses</summary>
      <p>Merge bonuses last for the match. Auto uses your current build. Choose On for a bonus earned earlier and Off when the unit was acquired another way.</p>
      <div className="placeholder-config-grid">
        {MERGE_BUFFS.map(({unitId,name})=><label key={unitId} className="stacked-field">{name}
          <select aria-label={name+' merge bonus'} value={buffs.mergeBuffs?.[unitId] ?? 'auto'}
            onChange={event=>update('mergeBuffs',{...buffs.mergeBuffs,[unitId]:event.target.value})}>
            {MERGE_BUFF_CHOICES.map(([value,label])=><option key={value} value={value}>{label}</option>)}
          </select>
        </label>)}
      </div>
    </details>}
    {!casual && <details className="card"><summary>Sandbox</summary><ManualStats label="Sandbox" value={sandbox} onChange={setSandbox} /></details>}
    <section className="card"><h4>Additional Rune</h4>
      <label><input type="checkbox" checked={additionalRune.enabled} onChange={e => setAdditionalRune({ ...additionalRune, enabled:e.target.checked })} /> Enable Additional Rune</label>
      {casual ? <p>Uses the average of eligible rune slots.</p> : <>
      <div className="placeholder-config-grid"><label className="stacked-field">Calculation method<select aria-label="Additional Rune calculation method" value={additionalRune.method === 'automatic' ? 'average' : additionalRune.method} onChange={e => setAdditionalRune({ ...additionalRune, method:e.target.value })}>{ADDITIONAL_RUNE_METHODS.map(m => <option key={m.id} value={m.id}>{m.label}</option>)}</select></label>
      {additionalRune.method === 'manual' && <label className="stacked-field">Rune slot<select aria-label="Additional Rune slot" value={additionalRune.slot ?? ''} onChange={e => setAdditionalRune({ ...additionalRune, slot:e.target.value })}><option value="">Choose a slot</option>{runeLoadouts.filter(r => /^slot-[1-5]$/.test(r.slot) && r.slot !== activeRuneSlot).map(r => <option key={r.slot} value={r.slot}>{r.slot.replace('slot-','Slot ')} · {r.runeType}</option>)}</select></label>}</div>
      <p>Applies rounded one-third stats plus the awakening AD bonus. Equipped and Test slots are excluded. Worst/best use each stat’s minimum/maximum; average uses the eligible slots equally. Assumes the Additional Rune has activated.</p>
      {additionalRune.enabled && additionalRune.method === 'manual' && (!additionalRune.slot || additionalRune.slot === activeRuneSlot) && <p role="alert">Choose an Additional Rune slot other than the equipped slot. No Additional Rune stats are applied until then.</p>}
      </>}
    </section>

    </aside>
  </section>;
}
