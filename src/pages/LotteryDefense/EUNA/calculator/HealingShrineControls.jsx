import React from 'react';
import {healingShrineCapacity} from '../../../../core/calculator/healingShrineCalculation';

export default function HealingShrineControls({assignment, onChange, units, plan}) {
  const eligible = units.filter(unit => Number(unit.count) > 0 && healingShrineCapacity(unit.unitId) > 0);
  const targets = assignment.targets ?? 'all';
  const manual = assignment.uptimeMode === 'manual';

  const setTarget = (entryId, checked) => {
    const selected = targets === 'all' ? eligible.map(unit => unit.entryId) : targets;
    onChange({targets: checked ? [...new Set([...selected, entryId])] : selected.filter(id => id !== entryId)});
  };

  return <details className="buff-recipient-controls">
    <summary>Healing Shrine recipients</summary>
    <p>Each selected unit gets its own refill. Automatic mode assumes recipients are within range and can spend the full amount.</p>
    <label><input type="checkbox" aria-label="Healing Shrine all eligible recipients" checked={targets === 'all'}
      onChange={event => onChange({targets: event.target.checked ? 'all' : []})} /> All eligible build units</label>
    {eligible.map((unit, index) => <label className="stacked-field" key={unit.entryId}>
      <span><input type="checkbox" aria-label={`Healing Shrine target ${unit.name} entry ${index + 1}`}
        checked={targets === 'all' || targets.includes(unit.entryId)}
        onChange={event => setTarget(unit.entryId, event.target.checked)} /> {unit.name} ×{unit.count} · {healingShrineCapacity(unit.unitId)} maximum energy</span>
      {plan && <small>{(plan.refillByEntry[unit.entryId] ?? 0).toFixed(3)} energy per game second per unit</small>}
    </label>)}
    {!eligible.length && <small>No eligible recipients in this build.</small>}
    <label><input type="checkbox" aria-label="Healing Shrine manual refill" checked={manual}
      onChange={event => onChange({uptimeMode: event.target.checked ? 'manual' : 'auto'})} /> Adjust for unused refill</label>
    {manual && <label className="stacked-field">Useful refill (%)
      <input aria-label="Healing Shrine useful refill percent" type="number" min="0" max="100"
        value={assignment.uptimePercent ?? 100}
        onChange={event => onChange({uptimePercent: Math.max(0, Math.min(100, Number(event.target.value) || 0))})} />
    </label>}
    {Number.isFinite(plan?.interval) && <small>One cast every {plan.interval.toFixed(3)} game seconds on average across the round.</small>}
  </details>;
}
