import React,{useEffect,useRef,useState} from 'react';
import {formatCombatNumber as formatNumber} from '../../../../core/calculator/calculatorHelpers';
import {StatTile} from '../../../../components/common/Stats';
import {getEnemyStats} from '../../../../data/euna/calculator/enemyConstants';
import {ETERNAL_SHARED_BATCH_START} from '../../../../data/euna/calculator/waveTiming';

function DebuffEffect({comparison,targetRound}) {
 if(!comparison)return null;
 if(comparison.status==='unavailable')return <p role="status">Debuff comparison unavailable. {comparison.reason}</p>;
 return <section aria-label="Carryover debuff impact">
  <h4>Required DPS with and without shared enemy debuffs</h4>
  <p>Compare each target with your round {targetRound} build’s {formatNumber(comparison.referenceDps)} DPS before enemy debuffs. Each column uses the same waves, cap checks and life budget. Amplification includes spells that boost their own hits. A difference between the last two DPS columns shows the additional effect of armor reduction.</p>
  <div style={{overflowX:'auto'}}><table>
   <thead><tr><th>Cap checks</th><th>Without debuffs</th><th>Amplification only</th><th>All active debuffs</th><th>Total change</th></tr></thead>
   <tbody>{[['All offsets',comparison.allOffsets],['At least half',comparison.halfOffsets],['Selected offset',comparison.selected]].map(([label,row])=>
    <tr key={label}><th scope="row">{label}</th>
     {row.status==='unavailable' ? <td colSpan={4}>{row.reason}</td> : <>
      <td>{formatNumber(row.before)}</td>
      <td>{row.amplificationOnly==null ? row.amplificationReason || 'Unavailable' : formatNumber(row.amplificationOnly)}</td>
      <td>{formatNumber(row.after)}</td>
      <td>{row.before===row.after ? 'No change' : row.reductionPercent===null ? 'From zero' :
       <>{formatNumber(Math.abs(row.reductionPercent))}% {row.reductionPercent>0 ? 'less' : 'more'}</>}</td>
     </>}
    </tr>)}</tbody>
  </table></div>
 </section>;
}

export default function RollingDpsPanel({settings,army,buffs,battleInput}) {
 const [manualDps,setManualDps]=useState(''),[checkPhase,setCheckPhase]=useState('0'),[result,setResult]=useState(null),[running,setRunning]=useState(false);
 const [startRound,setStartRound]=useState('1'),[backlog,setBacklog]=useState('0');
 const [life,setLife]=useState('100'),[shields,setShields]=useState('100'),[revived,setRevived]=useState('0');
 const [startingLives,setStartingLives]=useState('1');
 const [suddenDeath,setSuddenDeath]=useState(false);
 const [includeStartingCapPoll,setIncludeStartingCapPoll]=useState(false);
 const [activeLanes,setActiveLanes]=useState(1),[laneOrder,setLaneOrder]=useState(1);
 const canChooseLane=settings.gameMode==='Eternal'&&settings.round>=ETERNAL_SHARED_BATCH_START;
 const worker=useRef(null);
 const buildDps=Number.isFinite(army.spellInclusiveDps) ? army.spellInclusiveDps : 0;
 const [compare,setCompare]=useState(false);
 const [byWave,setByWave]=useState(true);
 const eligible=battleInput&&army.status==='supported'&&!army.incomplete&&buildDps>0;
 const build=eligible&&byWave ? {units:battleInput.units,jewels:battleInput.jewels} : null;
 const dps=manualDps==='' ? buildDps : Number(manualDps);
 const phase=Number(checkPhase),firstRound=Number(startRound);
 const pollPeriod=army.scenario?.enemy?.capCheckSeconds ?? 10;
 const initialBacklog=firstRound>1 ? Number(backlog) : 0;
 const backlogRevived=firstRound>200 && initialBacklog>0 ? Number(revived) : 0;
 const backlogHealthPercent=initialBacklog>0 ? Number(life) : 100;
 const priorEnemy=initialBacklog>0 ? getEnemyStats(settings.gameMode,firstRound-1,settings) : null;
 const hasStartingShields=priorEnemy?.shield>0;
 const backlogShieldPercent=hasStartingShields ? Number.parseFloat(shields) : 100;
 const input={settings,build,compareDebuffs:Boolean(build&&compare),profile:build ? battleInput.profile : army.profile??{},buffs,debuffFactor:army.supports?.legacyDebuffFactor??army.supports?.positiveDebuffFactor??1,enemyAmplifierFactor:army.scenario?.enemyAmplifierFactor??1,
  firstRound,initialBacklog,backlogHealthPercent,backlogShieldPercent,backlogRevived,includeStartingCapPoll:initialBacklog>0&&includeStartingCapPoll,suddenDeath,startingLives:suddenDeath ? 1 : Number(startingLives),...(canChooseLane&&{activeLanes,laneOrder})};
 const key=JSON.stringify(input);
 useEffect(()=>{
  worker.current?.terminate();worker.current=null;setRunning(false);setResult(null);
  return ()=>{worker.current?.terminate();worker.current=null;};
 },[key,manualDps,checkPhase,dps]);
 const run=()=>{
  worker.current?.terminate();setResult(null);setRunning(true);
  try {
   const active=new Worker(new URL('../../../../core/calculator/rollingDpsWorker.js',import.meta.url),{type:'module'});worker.current=active;
   active.onmessage=event=>{if(worker.current!==active)return;setResult(event.data);setRunning(false);active.terminate();worker.current=null;};
   active.onerror=()=>{if(worker.current!==active)return;setResult({status:'unavailable',reason:'The carryover estimate could not be calculated.'});setRunning(false);active.terminate();worker.current=null;};
   active.postMessage({...input,dps,checkPhase:phase});
  } catch(error) {worker.current?.terminate();worker.current=null;setRunning(false);setResult({status:'unavailable',reason:'Could not start the carryover estimate. Please try again.'});}
 };
 const validWindow=Number.isInteger(firstRound)&&firstRound>=1&&firstRound<=settings.round
  &&Number.isSafeInteger(initialBacklog)&&initialBacklog>=0
  &&Number.isSafeInteger(backlogRevived)&&backlogRevived>=0&&backlogRevived<=initialBacklog
  &&backlogHealthPercent>0&&backlogHealthPercent<=100
  &&backlogShieldPercent>=0&&backlogShieldPercent<=100;
 const valid=validWindow&&Number.isSafeInteger(input.startingLives)&&input.startingLives>=1&&Number.isFinite(dps)&&dps>=0&&checkPhase.trim()!==''&&Number.isFinite(phase)&&phase>=0&&phase<pollPeriod;
 return <section className="card dps-overview-card">
  <h3>Carryover DPS estimate</h3>
  <p>Test your build through round {settings.round}. Surviving creeps gain armor upgrades, and a first death from round 200 revives one creep with the current round’s stats.</p>
  {eligible&&<label><input type="checkbox" checked={byWave} onChange={event=>setByWave(event.target.checked)}/> Recalculate build DPS each wave</label>}
  {build ? <p>Units and upgrades stay fixed. Each wave gets its own splash, ability and debuff averages. Tested and required DPS use round {settings.round} as the reference. Editing DPS scales all waves proportionally.</p>
   : <p>Constant DPS uses the selected wave’s damage and debuff coverage throughout. The default includes spells.</p>}
  {settings.gameMode==='Hyper'&&settings.round===115&&<p>For Hyper 115, damage service is estimated through the defeat call. A scheduled cap check can still count one game tick later.</p>}
  {army.incomplete&&<p role="status">The build subtotal excludes units whose damage is still unavailable.</p>}
  <div className="control-grid">
   <label className="stacked-field"><span>DPS to test</span><input type="number" min="0" step="any" value={manualDps===''?buildDps:manualDps} onChange={event=>setManualDps(event.target.value)}/></label>
   <button type="button" onClick={()=>setManualDps('')}>Use build DPS</button>
   <label className="stacked-field"><span>Starting lives for Required DPS</span><input type="number" min="1" step="1" value={suddenDeath ? '1' : startingLives} disabled={suddenDeath} onChange={event=>setStartingLives(event.target.value)}/></label>
   <label><input type="checkbox" checked={suddenDeath} onChange={event=>setSuddenDeath(event.target.checked)}/> Sudden Death</label>
   {build&&<label><input type="checkbox" checked={compare} onChange={event=>setCompare(event.target.checked)}/> Compare required DPS without shared enemy debuffs</label>}
   <button type="button" onClick={run} disabled={running||!valid}>{running?'Estimating…':'Estimate carryover'}</button>
  </div>
  {suddenDeath&&<p>Sudden Death starts with one life and the first cap penalty ends the lane.</p>}
  {canChooseLane&&<details open={activeLanes>1 || undefined}><summary>Eternal co-op lanes</summary>
   <div className="control-grid">
    <label className="stacked-field">Active lanes<select value={activeLanes} onChange={event=>{
     const count=Number(event.target.value);setActiveLanes(count);setLaneOrder(Math.min(laneOrder,count));
    }}>{[1,2,3].map(count=><option key={count} value={count}>{count}</option>)}</select></label>
    <label className="stacked-field">Your lane order<select value={laneOrder} onChange={event=>setLaneOrder(Number(event.target.value))}>
     {Array.from({length:activeLanes},(_,index)=>index+1).map(order=><option key={order} value={order}>{order}</option>)}
    </select></label>
   </div>
   <p>Count only active lanes in player-slot order. For example, if slots 1 and 3 are active, slot 3 is lane 2. The estimate assumes the same lanes stay active.</p>
  </details>}
  <details open={firstRound>1 || undefined}><summary>Starting round and backlog</summary>
   <div className="control-grid">
    <label className="stacked-field">Starting round<input type="number" min="1" max={settings.round} step="1" value={startRound} onChange={event=>setStartRound(event.target.value)}/></label>
    {firstRound>1 && <label className="stacked-field">Starting creeps<input type="number" min="0" step="1" value={backlog} onChange={event=>setBacklog(event.target.value)}/></label>}
    {initialBacklog>0 && <label className="stacked-field">Starting creep life remaining (%)<input type="number" min="0.1" max="100" step="0.1" value={life} onChange={event=>setLife(event.target.value)}/></label>}
    {hasStartingShields && <label className="stacked-field">Starting creep shields remaining (%)<input type="number" min="0" max="100" step="0.1" value={shields} onChange={event=>setShields(event.target.value)}/></label>}
    {initialBacklog>0 && firstRound>200 && <label className="stacked-field">Starting creeps already revived<input type="number" min="0" max={initialBacklog} step="1" value={revived} onChange={event=>setRevived(event.target.value)}/></label>}
   </div>
   <p>Starting creeps use the previous wave’s stats and are cleared before new arrivals.</p>
  </details>
  <details><summary>Timing assumption</summary>
   <label className="stacked-field"><span>Cap-check offset (game seconds)</span><input type="number" min="0" step="any" value={checkPhase} onChange={event=>setCheckPhase(event.target.value)}/></label>
   <p>Enter an offset from zero up to {pollPeriod} seconds. The estimate uses the nearest 1/16-second game tick. By default, offset zero first checks {pollPeriod} game seconds into the window. Cap checks run before new creeps arrive on the same tick. At a rollover, the check uses the previous wave. Same-tick deaths are estimated.</p>
   {initialBacklog>0&&<label><input type="checkbox" checked={includeStartingCapPoll} onChange={event=>setIncludeStartingCapPoll(event.target.checked)}/> Include the cap check at the start for offset zero</label>}
   {initialBacklog>0&&includeStartingCapPoll&&<p>That check uses the previous wave cap and counts the starting creeps before new arrivals.</p>}
  </details>
  {running&&<p role="status">Estimating wave carryover…</p>}
  {result?.status==='unavailable'&&<p role="status">{result.reason}</p>}
  {result?.status==='supported'&&<>
   <p>Rounds {result.firstRound}–{result.targetRound} with {result.initialBacklog} starting creeps. Required DPS assumes {result.startingLives} starting {result.startingLives===1 ? 'life' : 'lives'}.</p>
   {result.waveBuild&&<details><summary>Build DPS by round</summary>
    <p>These are the original build averages before scaling the test value. Damage amplification is included in the enemy response.</p>
    <div style={{maxHeight:'18rem',overflow:'auto'}}><table><thead><tr><th>Round</th><th>Build DPS</th><th>Damage taken multiplier</th></tr></thead>
     <tbody>{result.waveBuild.map(row=><tr key={row.round}><th scope="row">{row.round}</th><td>{formatNumber(row.spellInclusiveDps)}</td><td>{row.enemyAmplifierFactor.toFixed(4)}×</td></tr>)}</tbody>
    </table></div>
   </details>}
   {result.formation&&<p>From round {ETERNAL_SHARED_BATCH_START}, this estimate uses lane {result.formation.laneOrder} of {result.formation.activeLanes}.</p>}
   <p>Selected cap-check offset used is {result.checkPhase} game seconds.</p>
   <div className="overview-stats-grid">
    <StatTile label="Estimated required DPS across all offsets" value={result.allOffsetsEstimate.status==='supported' ? formatNumber(result.allOffsetsEstimate.estimatedRequiredDps) : 'Unavailable'} accent="gold"/>
    <StatTile label="Required DPS for at least half the offsets" value={result.halfOffsetsEstimate.status==='supported' ? formatNumber(result.halfOffsetsEstimate.estimatedRequiredDps) : 'Unavailable'} accent="gold"/>
    <StatTile label="Estimated required DPS at selected offset" value={result.estimate.status==='unavailable' ? 'Unavailable' : formatNumber(result.estimate.estimatedRequiredDps)} accent="gold"/>
    <StatTile label="Tested DPS" value={formatNumber(result.projection.dps)} accent="blue"/>
    {!result.suddenDeath&&<StatTile label="Starting lives needed at selected offset" value={result.projection.startingLivesNeeded} accent="purple"/>}
    <StatTile label="Selected offset outcome" value={result.firstElimination ? "Projected elimination" : (result.remainingLives + (result.remainingLives===1 ? " life remaining" : " lives remaining"))} accent={result.firstElimination?'gold':'blue'}/>
    <StatTile label={result.firstElimination ? "Creeps at horizon if play continued" : "Creeps remaining at horizon"} value={formatNumber(result.projection.finalBacklog)} accent="purple"/>
    <StatTile label="Peak creep count" value={formatNumber(result.projection.peakCreeps)} accent="purple"/>
   </div>
   <DebuffEffect comparison={result.debuffComparison} targetRound={result.targetRound}/>
   {result.allOffsetsEstimate.status==='supported'
    ? <p>The all-offset estimate finishes the window with at least one life at all {result.allOffsetsEstimate.offsetCount} game-tick offsets.</p>
    : <p>{result.allOffsetsEstimate.reason}</p>}
   {result.halfOffsetsEstimate.status==='supported'
    ? <p>The half-offset target leaves at least one life at {result.halfOffsetsEstimate.passingOffsets} of {result.halfOffsetsEstimate.offsetCount} check timings. Each timing counts equally. Your actual timing may favor or penalize this build.</p>
    : <p>{result.halfOffsetsEstimate.reason}</p>}
   {result.estimate.status==='unavailable' && <p>{result.estimate.reason}</p>}
   {result.offsetRange&&<p>At the tested DPS, {result.offsetRange.passingOffsets} of {result.offsetRange.offsetCount} game-tick offsets finish within the starting life budget. Cap penalties average {formatNumber(result.offsetRange.meanLifeLoss)} lives and range from {result.offsetRange.minimumLifeLoss} to {result.offsetRange.maximumLifeLoss} lives across those offsets if the projection continues through the target round.</p>}
   {result.firstElimination&&<p>Projected elimination at round {result.firstElimination.round}, {formatNumber(result.firstElimination.time)} game seconds into the selected window. That cap check deducts {result.firstElimination.lifeLoss} {result.firstElimination.lifeLoss===1 ? "life" : "lives"}.</p>}
   {result.projection.firstFailure&&result.projection.firstFailure.time!==result.firstElimination?.time&&<p>First projected penalty: round {result.projection.firstFailure.round}, {formatNumber(result.projection.firstFailure.time)} game seconds into the selected window, with {result.projection.firstFailure.count} creeps against a cap of {result.projection.firstFailure.cap}.</p>}
   <p>{!result.suddenDeath&&'Starting lives needed assumes every projected penalty is paid and no lives are gained. '}These DPS estimates use a bounded search. Revival timing can create lower passing ranges. Passing through the target round gives a finite-run projection.</p>
  </>}
  <p>Older creeps take damage first. Ability energy and cooldowns use independent averages for each modeled wave. Targeting, travel, overkill and regeneration are excluded. Early-wave flat armor remains approximate.</p>
 </section>;
}
