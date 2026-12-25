import {performanceModes} from '../../../../../core/calculator/optimizerPacing.js';
import React, { useMemo } from 'react';
import { formatCombatNumber } from '../../../../../core/calculator/calculatorHelpers';
import { useCalculatorConfig } from '../../../../../core/calculator/CalculatorConfigContext';
import {
  calculateUpgradeTotals,
  getNextUpgradePrice,
  getTotalUpgradePrice,
} from '../../../../../core/calculator/spUpgradeHelpers';

const showNumber = value => Number.isFinite(value) ? formatCombatNumber(value) : 'Unavailable';


export default function SpUpgradesTab({
  casual=false,
  activeGroupId,
  setActiveGroupId,
  investments,
  baseInvestments,
  onManualInvestment,
  resources,
  resourceSettings,
  setResourceSettings,
  optimizerSettings,
  setOptimizerSettings,
  optimization,
  onOptimize,
  onCancelOptimization,
  onUndoOptimization,
  blocked,
}) {
  const { calculator } = useCalculatorConfig();
  const { UPGRADE_GROUPS } = calculator;
  const mode=optimizerSettings.performanceMode ?? 'balanced';
  const activeGroup =
    UPGRADE_GROUPS.find((group) => group.id === activeGroupId) ?? UPGRADE_GROUPS[0];

  const totals = useMemo(() => {
    return calculateUpgradeTotals(investments, UPGRADE_GROUPS);
  }, [investments, UPGRADE_GROUPS]);

  function updateInvestment(groupId, upgradeId, nextValue) {
    onManualInvestment(groupId, upgradeId, nextValue);
  }

  if (!activeGroup) {
    return (
      <section className="card tab-panel-card">
        <h3>SP Upgrade Pages</h3>
        <p>No upgrade groups found.</p>
      </section>
    );
  }

  const activeGroupTotal = totals.groupTotals[activeGroup.id] ?? 0;
  const isEpGroup = activeGroup.currency === 'EP';

  return (
    <section className="card tab-panel-card sp-upgrades-layout">
      <aside className="sp-upgrade-sidebar">
        {UPGRADE_GROUPS.map((group) => (
          <button
            key={group.id}
            type="button"
            className={`sp-upgrade-side-tab ${
              group.id === activeGroup.id ? 'is-active' : ''
            }`}
            onClick={() => setActiveGroupId(group.id)}
          >
            {group.label}
          </button>
        ))}
      </aside>

      <div className="sp-upgrade-content">
        <div className="section-heading-row sp-upgrade-header">
          <div>
            <h3>{activeGroup.label} Upgrades</h3>
            <p>Track invested levels, costs and remaining resources.</p>
          </div>

          <div className="sp-upgrade-totals">
            <div className="stat-chip">
              <span className="stat-chip-label">
                Total {activeGroup.currency} invested in this tab
              </span>
              <strong>{activeGroupTotal}</strong>
            </div>

            <div className="stat-chip">
              <span className="stat-chip-label">Total SP invested overall</span>
              <strong>{totals.totalSpOverall}</strong>
            </div>

            <div className="stat-chip">
              <span className="stat-chip-label">Total EP invested overall</span>
              <strong>{totals.totalEpOverall}</strong>
            </div>
          </div>
        </div>

        <div className="optimizer-preference">
          <strong>Automatic SP optimization</strong>
          <label>Performance
            <select value={mode} disabled={blocked} onChange={event=>{
              const performanceMode=event.target.value;
              setOptimizerSettings(current=>({...current,performanceMode}));
            }}>
              {Object.entries(performanceModes).map(([value,label])=><option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          {optimization.status==='running' && optimization.idleWait && optimization.waitSeconds>0 &&
            <span role="status">Resumes after {optimization.waitSeconds} seconds of inactivity.</span>}
          {optimization.status==='waiting' && <span role="status">Waiting for edits... <button type="button" onClick={onCancelOptimization}>Cancel</button></span>}
        </div>
        <section className="casual-sp">
          <button type="button" disabled={blocked || optimization.status==='running'} onClick={onOptimize}>
            {optimization.status==='running' ? (optimization.idleWait ? 'Paused' : optimization.stage==='deep' ? 'Refining upgrades...' : 'Optimizing...') : 'Optimize upgrades'}
          </button>
          {optimization.status==='running' && <button type="button" onClick={onCancelOptimization}>Cancel</button>}
          {optimization.previousInvestments && optimization.status==='complete' && <button type="button" onClick={onUndoOptimization}>Undo optimization</button>}
          <p role="status">{optimization.reason || (optimization.status==='running' && optimization.result
            ? 'Best so far · '+showNumber(optimization.result.armyDps)+' DPS. Cancel keeps these upgrades.'
            : optimization.status==='complete' ? 'Upgrades applied.' : 'Uses your current build and selected wave.')}</p>
          {resources && <p>Remaining SP before payout: {formatCombatNumber(resources.remainingSp)}</p>}
        </section>
        {!casual && resources && <section aria-label="Resource budget">
          <h4>Resource budget</h4>
          {Object.entries({ gpEstimatesEnabled: 'Apply GP stat estimates' }).map(([key, label]) => <label key={key} style={{ display: 'block' }}>
            <input type="checkbox" checked={resourceSettings[key]} onChange={event => setResourceSettings(current => ({ ...current, [key]: event.target.checked }))} /> {label}
          </label>)}
          <p>GP estimates add a separate approximate contribution with a 25% margin. Paid Infinite levels always count against SP.</p>
          <p>SP Bank pays 1,000 SP per level after each eligible tenth wave.{resources.bankPayouts !== null && " Payouts through this wave: "+resources.bankPayouts}</p>
          <dl>
            {Object.entries({ 'Opening SP': resources.startingSp,
              'EP from XP': resources.availableEp,
              'Paid SP expense (all groups)': resources.spentSp, 'Available SP before target payout': resources.availableSp,
              'Remaining SP before target payout': resources.remainingSp,
              'Remaining SP after target payout': resources.remainingSpAfterWave,
              'EP expense': resources.spentEp, 'Remaining EP': resources.remainingEp,
              'SP Bank return after target': resources.bankReturn, 'Bank return minus purchase cost': resources.bankNet,
              'XP equivalent of EP expense': resources.epXpEstimate,
            }).map(([label, value]) => <React.Fragment key={label}><dt>{label}</dt><dd>{value === null ? 'Unavailable' : formatCombatNumber(value)}</dd></React.Fragment>)}
          </dl>
          {resources.unknownCostUpgrades.length > 0 && <p role="status">Affordability is unavailable because selected investments have unknown prices: {resources.unknownCostUpgrades.map(u => u.name).join(', ')}.</p>}
          <p>XP grants SP and EP. Spending EP keeps your XP intact.</p>
          {resourceSettings.gpEstimatesEnabled && (resources.gp.supported ? <p>Estimated levels per AD/AS/CD category: {formatCombatNumber(resources.gp.levels)}. Applied AD: {formatCombatNumber(resources.gp.stats.attackDamage)}; AS: {formatCombatNumber(resources.gp.stats.attackSpeed)}; CD: {formatCombatNumber(resources.gp.stats.critDamage)}.</p> : <p role="status">GP estimates are unavailable for this mode.</p>)}
        </section>}
        <div className="sp-upgrade-table-wrapper">
          {totals.unknownCostUpgrades.length > 0 && <p role="status">Totals include known costs only. Prices are unavailable for: {totals.unknownCostUpgrades.map(u => u.name).join(', ')}.</p>}
          <table className="sp-upgrade-table">
            <thead>
              <tr>
                <th>Count Invested</th>
                <th>Max Investments</th>
                <th>Upgrade</th>
                <th>Next {activeGroup.currency} Price</th>
                <th>Total {activeGroup.currency} Price</th>
              </tr>
            </thead>

            <tbody>
              {activeGroup.upgrades.map((upgrade) => {
                const investedCount = investments[activeGroup.id]?.[upgrade.id] ?? 0;
                const baseCount = baseInvestments?.[activeGroup.id]?.[upgrade.id] ?? investedCount;
                const nextPrice = getNextUpgradePrice(upgrade, investedCount);
                const totalPrice = getTotalUpgradePrice(upgrade, investedCount);

                return (
                  <tr key={upgrade.id}>
                    <td>
                      <input
                        type="number"
                        aria-label={`${activeGroup.label} ${upgrade.name} invested levels`}
                        min="0"
                        max={upgrade.maxInvestments}
                        value={investedCount}
                        onChange={(event) =>
                          updateInvestment(
                            activeGroup.id,
                            upgrade.id,
                            event.target.value
                          )
                        }
                        className="sp-upgrade-input"
                      />
                    </td>
                    <td>{upgrade.maxInvestments}</td>
                    <td>{upgrade.name}{investedCount > baseCount && <strong className="optimized-upgrade-label">+{investedCount - baseCount} optimized</strong>}</td>
                    <td>{investedCount >= upgrade.maxInvestments ? 'Maxed' : nextPrice ?? 'Unknown'}</td>
                    <td>{totalPrice ?? 'Unknown'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {isEpGroup && (
          <p className="sp-upgrade-footnote">
            This page uses EP investments, so the current tab totals are displayed in EP.
          </p>
        )}
      </div>
    </section>
  );
}
