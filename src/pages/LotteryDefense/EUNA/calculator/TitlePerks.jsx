import React from 'react';
import {toNumber} from '../../../../core/calculator/calculatorHelpers';
import {TITLE_PERK_PAIRS,resolveTitlePerks,changeTitlePerkMode} from '../../../../core/calculator/titlePerks';
export default function TitlePerks({title,tocMode=false,gameMode,value={},onChange}) {
  const perks=resolveTitlePerks(title,value,{tocMode,gameMode});
  const update=(key,next)=>onChange({...value,[key]:next});
  const updatePercent=(key,next)=>update(key,Math.max(0,Math.min(100,toNumber(next))));
  return <section className="card"><h4>Title perks</h4>
    <p>Choose the specialties unlocked by your title. The One can activate every specialty or strengthen one choice from each pair.</p>
    {perks.level>=8 && <label className="stacked-field">Specialty mode<select aria-label="Title specialty mode" value={perks.mode} onChange={e=>onChange(changeTitlePerkMode(value,e.target.value))}>
      <option value="all">Activate all specialties</option><option value="strengthened">Strengthen selected specialties</option>
    </select></label>}
    <div className="placeholder-config-grid">{TITLE_PERK_PAIRS.map(pair=><label className="stacked-field" key={pair.key}>{pair.title} perk
      <select aria-label={`${pair.title} title perk`} disabled={perks.level<pair.level||perks.mode==='all'} value={perks.mode==='all'?'all':perks.active.find(id=>pair.options.some(([candidate])=>candidate===id))??pair.options[0][0]} onChange={e=>update('choices',{...value.choices,[pair.key]:Number(e.target.value)})}>
        {perks.mode==='all'&&<option value="all">Both specialties active</option>}
        {pair.options.map(([id,name])=><option value={id} key={id}>{name}</option>)}
      </select>{perks.level<pair.level&&<small>Requires {pair.title}</small>}
    </label>)}</div>
    {perks.level>=10 && <section>
      <label><input type="checkbox" checked={perks.godSelected} onChange={e=>update('godSelected',e.target.checked)}/> GOD (The Zero)</label>
      <p>Record your in-game selection. The Zero improves lottery and upgrade odds and unlocks a fifth gem slot. Choose your gems below. This selection adds no direct DPS bonus.</p>
    </section>}
    {perks.active.includes(8)&&<section><h4>Maginot uptime</h4>
      <label className="stacked-field">Uptime estimate<select aria-label="Maginot uptime mode" value={value.maginotUptimeMode??'auto'} onChange={e=>update('maginotUptimeMode',e.target.value)}><option value="auto">Automatic ending-timer average</option><option value="manual">Set average uptime</option></select></label>
      {value.maginotUptimeMode==='manual'&&<label className="stacked-field">Round time active (%)<input aria-label="Maginot uptime percent" type="number" min="0" max="100" step="any" value={value.maginotUptimePercent??0} onChange={e=>updatePercent('maginotUptimePercent',e.target.value)}/></label>}
      <p>Checks every 2.375 game seconds while the timer has 1–10 seconds left and enemies remain. For eligible units, duration uses their jewel and limit-break clock and averages God of Time’s active and inactive periods. Set uptime manually for early clears or different timing.</p>
    </section>}
    {perks.hasPhoenixRevivalBonus&&<section><h4>Phoenix revival bonus</h4><label className="stacked-field">Round time with revival bonus active (%)<input aria-label="Phoenix uptime percent" type="number" min="0" max="100" step="any" value={value.phoenixUptimePercent??0} onChange={e=>updatePercent('phoenixUptimePercent',e.target.value)}/></label><p>Leave at 0 unless the strengthened revival bonus is active. Adds 200 AD while active; this stacks with other damage bonuses. Lasts 300 local seconds. For timed summons, the estimate starts at revival and counts only the summons already alive at that moment.</p></section>}
    {perks.active.includes(9)&&<p>Rank Master reduces the gas cost of rank commands. Enter your units’ resulting ranks in Build Units.</p>}
    {perks.energizerBonusPerKill>0 && <p>Energizer adds {perks.energizerBonusPerKill} shrine energy per qualifying kill. Enter qualifying kills in Main under Shrine Spells to check which casts your round budget can support.</p>}
    <h4>Bless team</h4><p>{tocMode ? 'ToC is solo. Saved teammate counts apply in other modes.' : 'You can receive Bless from teammates at any title. Count only the other players still alive.'}</p>
    <div className="placeholder-config-grid">
      <label className="stacked-field">Other Bless providers<select aria-label="Other Bless providers" disabled={tocMode} value={perks.otherBlessProviders} onChange={e=>onChange({...value,otherBlessProviders:Number(e.target.value),otherLowTitlePlayers:Math.min(perks.otherLowTitlePlayers,2-Number(e.target.value))})}>{[0,1,2].map(n=><option key={n}>{n}</option>)}</select></label>
      <label className="stacked-field">Other players with Master title or below<select aria-label="Other low-title players" disabled={tocMode} value={perks.otherLowTitlePlayers} onChange={e=>update('otherLowTitlePlayers',Number(e.target.value))}>{Array.from({length:3-perks.otherBlessProviders},(_,n)=><option key={n}>{n}</option>)}</select></label>
    </div>
    <p>{perks.blessProviders} active Bless provider(s). Your army receives {perks.strengthened&&perks.hasBless?30:20} AD per provider{perks.hasBless?`, plus 10 AD for each of ${perks.lowTitlePlayers} low-title player(s)`:''}.</p>
    <p>The game locks these choices when the opening timer ends. DPS includes Bless, Maginot, the Classic and ToC Phoenix revival bonus, and Upgrade Master points you enter per unit. Add Helper manually in Build Units. Economy and acquisition perks leave the entered build units as selected.</p>
  </section>;
}
