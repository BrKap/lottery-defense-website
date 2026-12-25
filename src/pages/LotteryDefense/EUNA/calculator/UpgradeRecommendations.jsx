import React from 'react';
import { OPTIMIZER_ALGORITHMS } from '../../../../core/calculator/upgradeOptimizer';
import { formatCombatNumber as number } from '../../../../core/calculator/calculatorHelpers';
const gainPercent = gain => !Number.isFinite(gain) ? 'Unavailable' : gain > 0 && gain*100 < 0.01 ? '<0.01' : number(gain*100);

export default function UpgradeRecommendations({ result, settings, setSettings, onShowGroup }) {
  if (!result) return null;
  return <section className="upgrade-recommendations" aria-label="Upgrade recommendations">
    <h4>Upgrade recommendations</h4>
    <label>Optimization algorithm <select value={settings.algorithmId} onChange={event => setSettings(current => ({ ...current, algorithmId:event.target.value }))}>
      {!OPTIMIZER_ALGORITHMS.some(a => a.id === settings.algorithmId) && <option value={settings.algorithmId}>Unavailable algorithm</option>}
      {OPTIMIZER_ALGORITHMS.map(a => <option key={a.id} value={a.id}>{a.label}</option>)}
    </select></label>
    <p>Estimates a stat category, then chooses its cheapest next SP upgrade per stat point. This does not spend SP or optimize a complete build or budget. EP and unknown prices are excluded.</p>
    {result.reason && <p role="status">{result.reason}</p>}
    {result.recommendations.map(candidate => <p key={`${candidate.groupId}:${candidate.upgradeId}`}>
      <strong>{candidate.groupLabel}: {candidate.name}</strong> — next level {candidate.level+1}, {number(candidate.nextPrice)} SP. <button type="button" onClick={() => onShowGroup(candidate.groupId)}>Show {candidate.name}</button>
    </p>)}
    {result.status === 'supported' && <details><summary>Estimate details and exclusions</summary>
      <p>Amon · Rank X · Level {result.amonLevel} · 500 Armor · No limit break or jewel. Speed affects {number(result.speedFraction*100)}% of DPS.</p>
      <p>Gains use the listed purchase blocks. Attack speed, acceleration and multi-target gains are weighted by the share of your build that can benefit. Shield reduction uses the paid SP levels and rune enchantments to recalculate enemy shields, armor spill and the wave’s required damage. The suggested next level still uses the category cost estimate.</p>
      <div className="sp-upgrade-table-wrapper"><table className="sp-upgrade-table"><thead><tr><th>Category</th><th>Modeled step</th><th>Gain %</th><th>Purchase route</th><th>SP per 1% gain</th></tr></thead><tbody>
        {result.categories.map(c => <tr key={c.id}><td>{c.label}</td><td>{c.modeledStep}</td><td>{gainPercent(c.gain)}</td><td>{c.purchase?.description ?? 'Unavailable'}{c.purchase?.price != null && ` (${number(c.purchase.price)} SP)`}</td><td>{c.reason ?? number(c.spPerPercent)}</td></tr>)}
      </tbody></table></div>
      <ul>{result.candidates.filter(c=>c.reason).map(c=><li key={`${c.groupId}:${c.upgradeId}`}>{c.groupLabel}: {c.name} — {c.reason}</li>)}</ul>
    </details>}
  </section>;
}
