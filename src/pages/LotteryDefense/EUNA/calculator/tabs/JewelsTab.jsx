import React, { useMemo } from 'react';
import { useCalculatorConfig } from '../../../../../core/calculator/CalculatorConfigContext';
import { splitJewelsByType } from '../../../../../core/calculator/jewelHelpers';

function JewelSelect({ value, options, onChange, label }) {
  const supported = options.some(option => option.value === String(value));
  return <select className="jewel-select" aria-label={label} value={value} onChange={event => onChange(event.target.value)}>
    {!supported && <option value={value}>Saved value {value} — reselect</option>}
    {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
  </select>;
}
function JewelCard({ jewel, config, onFieldChange, onRemove }) {
  const sapphireExpiryField = jewel.mythicEnabled ? 'mythicSapphireExpired' : 'sapphireExpired';
  const select = (field, label, options) => <div className="jewel-row" key={field}>
    <div className="jewel-row-label">{label}</div><div className="jewel-row-value">
      <JewelSelect label={`${jewel.name} ${label}`} value={jewel[field]} options={options} onChange={value => onFieldChange(jewel.entryId, field, value)} />
    </div></div>;
  return <article className="jewel-card">
    <div className="jewel-card-header"><div className="jewel-card-title-wrap">
      <h4 className="jewel-card-title">{jewel.mythicEnabled && jewel.mythic ? jewel.mythic.name : jewel.recipientLimit ? jewel.gameName : jewel.name}</h4>
      {!jewel.legendary && <button type="button" className="jewel-remove-button" onClick={() => onRemove(jewel.entryId)}>Remove</button>}
    </div><div className="jewel-card-icon-shell">{jewel.icon ? <img src={jewel.icon} alt={jewel.name} className="jewel-card-icon" /> : <div className="jewel-card-icon-fallback">?</div>}</div></div>
    <div className="jewel-card-body">
      <label><input type="checkbox" checked={jewel.available !== false} onChange={event => onFieldChange(jewel.entryId, 'available', event.target.checked)} /> Available to equip</label>
      {config.JEWEL_EDITABLE_ROWS.map(row => {
        const fixed = jewel.fixedRolls?.[row.key];
        return fixed === undefined ? select(row.key, row.label, config.JEWEL_STAT_OPTIONS[row.key]) :
          <div className="jewel-row" key={row.key}>
            <span className="jewel-row-label">{row.label}</span><span className="jewel-row-value">{fixed}</span>
          </div>;
      })}
      {jewel.mythic && <label><input type="checkbox" aria-label={`${jewel.name} Mythic`} checked={jewel.mythicEnabled === true} onChange={event => onFieldChange(jewel.entryId, 'mythicEnabled', event.target.checked)} /> Mythic Jewel</label>}
      <p>{jewel.mythicEnabled && jewel.mythic ? jewel.mythic.description : jewel.innateLabel}</p>
      {jewel.typeId === 'aquamarine' && jewel.mythicEnabled && select('mythicTargets', 'Units affected', [{ value: '1', label: 'One (RXD)' }, { value: '2', label: 'Two (SXD)' }])}
      {jewel.typeId === 'emerald' && select('emeraldActivation', 'Limit Break when equipped', [
        { value: 'auto', label: 'Use current Limit Break' },
        { value: 'qualified', label: 'Met the requirement' },
        { value: 'unqualified', label: 'Below the requirement' },
      ])}
      {jewel.typeId === 'diamond' && jewel.mythicEnabled && <small>Merge protection and gas have no direct DPS effect.</small>}
      {(jewel.typeId === 'spinel' || jewel.typeId === 'fluorite') && <label>
        <input type="checkbox" checked={jewel.initialJewelPhase === true}
          onChange={event => onFieldChange(jewel.entryId, 'initialJewelPhase', event.target.checked)} />
        Within {jewel.typeId === 'spinel' ? '20' : '30'} game minutes of equipping
      </label>}
      {jewel.typeId === 'padparadscha' && <label><input type="checkbox" checked={jewel.padparadschaLocked === true}
        onChange={event => onFieldChange(jewel.entryId, 'padparadschaLocked', event.target.checked)} /> Within 108 game minutes of equipping</label>}
      {jewel.typeId === 'sapphire' && <label>
        <input type="checkbox" checked={jewel[sapphireExpiryField] === true}
          onChange={event => onFieldChange(jewel.entryId, sapphireExpiryField, event.target.checked)} /> Initial acceleration expired
      </label>}
      {jewel.typeId === 'turquoise' && jewel.mythicEnabled && select('mythicRaptorKills', 'Golden Raptor kills',
        Array.from({length:13}, (_, kills) => ({value:String(kills), label:String(kills)})))}
      {jewel.typeId === 'topaz' && <small>Equip the same jewel on both entries, or equip one entry with a count of two.</small>}
      {jewel.typeId === 'tanzanite' && <small>Enter each unit’s enhancement and Limit Break after the swap. Both are locked in game.</small>}
      {jewel.typeId === 'rubellite' && <small>Surviving-unit DPS. The map rolls a 1% destruction chance each round.</small>}
      {jewel.typeId === 'heliodor' && <>
        {select('heliodorStacks', 'Remaining stacks', [{value:'auto', label:'Calculate from equipped round'},
          ...Array.from({length:21}, (_, stacks) => ({value:String(stacks), label:String(stacks)})).reverse()])}
        {jewel.heliodorStacks === 'auto' && <label>
          First equipped round or floor
          <input type="number" min="1" max="300" step="1" value={jewel.heliodorEquipRound}
            onChange={event => onFieldChange(jewel.entryId, 'heliodorEquipRound', event.target.value)} />
        </label>}
        <small>Heliodor loses one stack at the end of every twentieth round through round 280.</small>
      </>}
      {jewel.typeId === 'lapis' && <>
        {select('innateAd', 'Innate AD', config.LAPIS_AD_OPTIONS)}
        {jewel.innateAd === 'auto' && <label>
          First equipped round or floor
          <input type="number" min="1" max="300" step="1" value={jewel.lapisEquipRound}
            onChange={event => onFieldChange(jewel.entryId, 'lapisEquipRound', event.target.value)} />
        </label>}
        <small>Lapis gains one stack at the end of every tenth round through round 290.</small>
      </>}
      {jewel.canUpgrade && select('jewelUpgrade', 'Jewel Upgrade', config.JEWEL_UPGRADE_OPTIONS)}
    </div>
  </article>;
}
export default function JewelsTab({ units=[], jewels, updateJewel, addNormalJewel, removeNormalJewel }) {
  const { calculator } = useCalculatorConfig();
  const { legendaryJewels, normalJewels } = useMemo(() => splitJewelsByType(jewels), [jewels]);
  const [query,setQuery]=React.useState('');
  const [equipped,setEquipped]=React.useState(false);
  const visible = jewel => (!equipped || units.some(u=>u.jewel===jewel.entryId)) &&
    [jewel.name,jewel.gameName,jewel.mythic?.name,jewel.typeId].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  return <section className="tab-panel-card jewels-tab-layout">
    <header className="editor-heading">
      <div><h3>Jewels</h3><p>Edit jewel stats here. Equip them in Build Units.</p></div>
      <label>Find a jewel<input type="search" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search jewels"/></label>
      <label><span><input type="checkbox" checked={equipped} onChange={e=>setEquipped(e.target.checked)}/> Equipped only</span></label>
    </header>
    {![...legendaryJewels,...normalJewels].some(visible) && <p role="status">No matching jewels. Clear the search or turn off Equipped only.</p>}
    {[["Legendary Jewels", legendaryJewels], ["Square Jewels", normalJewels]].map(([label, entries]) => <div className="jewels-section" key={label}>
      <div className="jewels-section-header"><h4>{label}</h4></div>
      <div className="jewels-grid-layout">{entries.filter(visible).map(jewel => <JewelCard key={jewel.entryId} jewel={jewel} config={calculator} onFieldChange={updateJewel} onRemove={removeNormalJewel} />)}
        {label === 'Square Jewels' && !query && !equipped && <button type="button" className="jewel-add-card" aria-label="Add Square Jewel" onClick={() => addNormalJewel('square')}><span className="jewel-add-symbol" aria-hidden="true">+</span><span className="jewel-add-label">Add Square Jewel</span></button>}
      </div>
    </div>)}
  </section>;
}
