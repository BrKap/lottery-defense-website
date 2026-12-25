import React from 'react';
import { Link } from 'react-router-dom';
import { calculateRollingAverageReference } from '../../../../core/calculator/rollingAverageReference';

// SC2_FIXED_4096: format the existing wide results only. Never feed display values back.
export const compact = value => Number.isFinite(value)
  ? value.toLocaleString('en-US', { notation:'compact', maximumSignificantDigits:4 }) : '—';

export default function LiveSummary({ army, scenario, settings, version }) {
  const rolling = scenario.rollingMode;
  const reference = rolling && calculateRollingAverageReference(scenario,army);
  const target = rolling ? reference.incomingAverageDps : scenario.requiredDps;
  const coverage = rolling ? reference.spellPercent : army.spellCoverage;
  const valid = army.status === 'supported' && scenario.status === 'supported';
  const progress = valid && Number.isFinite(coverage);
  return <section className="live-summary" aria-label="Live DPS">
    <Link to={'/'+version+'/calculator/main'} className="wave-link">
      <span>{settings.tocMode ? 'ToC' : settings.gameMode+' · '+settings.difficulty+' · T'+settings.torment}</span>
      <strong>{settings.tocMode ? 'Floor '+settings.tocFloor : 'Round '+settings.round}<span className="wave-icon" aria-hidden="true"> ↗</span></strong>
    </Link>
    <div aria-live="polite"><span>Army DPS{army.incomplete ? ' (partial)' : ''}</span>
      <strong className="army-rate" title={String(army.spellInclusiveDps)}>{valid ? compact(army.spellInclusiveDps) : '—'}</strong></div>
    <div><span>{rolling ? 'Incoming DPS' : 'Required DPS'}</span>
      <strong title={String(target)}>{compact(target)}</strong></div>
    <div className="coverage-meter">
      <div><span>{rolling ? 'Incoming coverage' : 'Coverage'}</span>
        <b>{progress ? (coverage>9999 ? compact(coverage) : coverage.toLocaleString('en-US',{maximumFractionDigits:2}))+'%' : 'Unavailable'}</b></div>
      <div className="coverage-track"><i style={{width:progress ? Math.max(0,Math.min(100,coverage))+'%' : 0}} /></div>
    </div>
  </section>;
}
