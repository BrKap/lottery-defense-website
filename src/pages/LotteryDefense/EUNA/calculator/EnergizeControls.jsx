import React from 'react';
import {energizeCapacity} from '../../../../core/calculator/energizeCalculation';
export default function EnergizeControls({settings,updateSetting,units,plan}) {
 const choice=settings.energize ?? {},targets=choice.targets ?? [];
 const set=patch=>updateSetting('energize',{...choice,...patch});
 const eligible=units.filter(u=>Number(u.count)>0&&energizeCapacity(u.unitId)>0);
 return <details className="buff-recipient-controls"><summary>Energize recipients and energy budget</summary>
  <p>Automatic casts share one budget among selected units that can spend the energy. Shares are weighted by count and exclude the caster. A manual cast rate uses all selected recipients.</p>
  <label><input type="checkbox" aria-label="Energize all eligible recipients" checked={targets==='all'} onChange={e=>set({targets:e.target.checked?'all':[]})}/> All eligible build units</label>
  {eligible.map((u,i)=><label className="stacked-field" key={u.entryId}><span><input type="checkbox" aria-label={`Energize target ${u.name} entry ${i+1}`} checked={targets==='all'||targets.includes(u.entryId)} onChange={e=>{const current=targets==='all'?eligible.map(v=>v.entryId):targets;set({targets:e.target.checked?[...new Set([...current,u.entryId])]:current.filter(id=>id!==u.entryId)});}}/> {u.name} ×{u.count} · {energizeCapacity(u.unitId)} maximum energy</span>{plan&&<small>{plan.saturatedRecipientIds?.includes(u.entryId) ? 'Already at the estimated autocast rate limit' : plan.idleRecipientIds?.includes(u.entryId) ? 'No automatic refill allocated. Use a manual cast rate to include this unit.' : `${(plan.refillByEntry[u.entryId]??0).toFixed(3)} useful energy / game second per unit`}</small>}</label>)}
  <label className="stacked-field">Useful refill (%)<input aria-label="Energize useful refill percent" type="number" min="0" max="100" value={choice.usefulPercent??100} onChange={e=>set({usefulPercent:Math.max(0,Math.min(100,Number(e.target.value)||0))})}/></label>
  <small>100% assumes every refill pulse can be spent. Reduce this average when active recipients waste pulses through partial caps or overlapping refills.</small>
  <label><input type="checkbox" aria-label="Override Energize cast rate" checked={choice.castsPerMinute!=null} onChange={e=>set({castsPerMinute:e.target.checked?3:null})}/> Override the automatic cast rate</label>
  {choice.castsPerMinute!=null&&<label className="stacked-field">Casts per minute per provider<input aria-label="Energize casts per minute" type="number" min="0" max="960" step="0.1" value={choice.castsPerMinute} onChange={e=>set({castsPerMinute:Math.max(0,Math.min(960,Number(e.target.value)||0))})}/></label>}
  <label><input type="checkbox" aria-label="Override Energize minimum interval" checked={choice.minimumCastInterval!=null} onChange={e=>set({minimumCastInterval:e.target.checked?1.125:null})}/> Override minimum cast interval</label>
  {choice.minimumCastInterval!=null&&<label className="stacked-field">Minimum interval (game seconds)<input aria-label="Energize minimum cast interval" type="number" min="0.0625" max="60" step="0.0625" value={choice.minimumCastInterval} onChange={e=>set({minimumCastInterval:Math.max(.0625,Math.min(60,Number(e.target.value)||.0625))})}/></label>}
  <p>Automatic casting accounts for energy regeneration, jewels, duplicate penalties and Healing Shrine refills. An equal-energy pair stayed idle in testing.</p>
  <small>Minimum interval · 1.125 s normally, 2.125 s in Hall of Fame.</small>
  {plan&&<p>{(plan.totalCastsPerSecond*60).toFixed(3)} shared casts per minute averaged across the round{plan.feedbackCastsPerSecond>0
    ? `, including ${(plan.feedbackCastsPerSecond*60).toFixed(3)} from provider exchange`
    : ''}.</p>}
 </details>;
}
