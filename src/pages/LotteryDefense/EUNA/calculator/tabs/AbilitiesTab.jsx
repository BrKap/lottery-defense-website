import EnergizeControls from '../EnergizeControls';
import HealingShrineControls from '../HealingShrineControls';
import {HEALING_SHRINE_ID} from '../../../../../core/calculator/healingShrineCalculation';
import { ENEMY_AMPLIFIERS } from '../../../../../core/calculator/enemyAmplifierCalculation';
import { FRIENDLY_BUFFS, isFriendlyBuffRecipient, assignedRecipientCount } from '../../../../../core/calculator/recipientBuffCalculation';
import { COUNTER_GEM_SPELLS } from '../../../../../core/calculator/gemEffects';
import { SHRINE_SPELLS } from '../../../../../core/calculator/shrineCalculation';
import {abilityName,effects} from '../abilityCopy';
import commandIssues from '../../../../../data/euna/calculator/abilityCommandIssues.json';
import React, { useState } from 'react';
import { UNIT_ABILITY_CATALOG as catalog, isControlOnlyAbility, selectableModeledAbilities, isAutocastBlockedAbility, abilityExecution, groupUnitAbilities, isAbilitySelected, setAbilityChoice } from '../../../../../core/calculator/abilitySettings';

export default function AbilitiesTab({ simple=false, settings, updateSetting, buffs, setBuffs, units, buffUptimes = {}, enemyDebuffs = {}, energize, healingShrine }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('units');
  const query = search.trim().toLowerCase();
  const matches = text => text.toLowerCase().includes(query);
  const modeled = selectableModeledAbilities().filter(a => matches(`${a.name} ${a.spellName ?? ''} ${a.spellId ?? ''} ${effects[a.id] ?? a.description}`));
  const counters = COUNTER_GEM_SPELLS.filter(spell => matches(spell.name + ' ' + spell.description));
  const shrines = SHRINE_SPELLS.filter(spell => matches(spell.name + ' ' + spell.description));
  const meteorMatches = matches('Meteor Gem Mini meteors');
  const [showAll, setShowAll] = useState(false);
  const flowerTrio=units.filter(u=>u.unitId==='flower').reduce((n,u)=>n+Number(u.count),0)>=3;
  const enabled = settings.abilitiesEnabled !== false;
  const groups = groupUnitAbilities(catalog, units, { showAll, search });
  const controls=catalog.filter(a=>isControlOnlyAbility(a.id) && (showAll || units.some(u=>u.unitId===a.unitId && Number(u.count)>0)) && matches(`${a.unitName} ${a.name} ${a.catalogAbilityId}`));
  const blocked=catalog.filter(a=>isAutocastBlockedAbility(a.id) && (showAll || units.some(u=>u.unitId===a.unitId && Number(u.count)>0)) && matches(`${a.unitName} ${a.name} ${a.catalogAbilityId}`));
  const pendingPassives=catalog.filter(a=>a.status==='passive' && (showAll || units.some(u=>u.unitId===a.unitId && Number(u.count)>0)) && matches(`${a.unitName} ${a.name} ${a.catalogAbilityId}`));
  const unresolved = commandIssues.filter(issue => (showAll || units.some(u => u.unitId === issue.unitId && Number(u.count) > 0)) && `${issue.unitName} ${issue.catalogAbilityId}`.toLowerCase().includes(search.trim().toLowerCase()));
  const executionLabel = id => { if(flowerTrio && id.startsWith('flower-')) return 'Three Flowers · all three pollens assumed active'; const info=abilityExecution(id); return !info ? 'Automatic estimate' : info.defaultOn ? 'Autocast on by default' : info.supportsAutocast ? 'Autocast available · off by default' : 'Manual cast · off by default'; };
  const assignBuff=(id,changes)=>updateSetting('buffAssignments',{...settings.buffAssignments,[id]:{...settings.buffAssignments?.[id],...changes}});
  const setEnemy=(id,changes)=>updateSetting('enemyDebuffs',{...settings.enemyDebuffs,[id]:{...settings.enemyDebuffs?.[id],...changes}});
  const toggle = (id, checked) => updateSetting('abilityToggles', setAbilityChoice(settings.abilityToggles, id, checked));
  if (simple) {
    const options = [
      ...modeled.filter(a=>!a.unitId || units.some(u=>u.unitId===a.unitId)),
      ...groups.flatMap(group=>group.abilities.map(a=>({...a,unitName:group.name}))),
    ];
    return <section className="card tab-panel-card">
      <h3>Abilities</h3>
      <label className="ability-master"><input type="checkbox" checked={enabled} onChange={e=>updateSetting('abilitiesEnabled',e.target.checked)} /> Enable spells</label>
      <p>Automatic targets and uptime. Choose shrine casts on Main.</p>
      <div className="simple-spells">{options.map(ability=><label key={ability.id}>
        <input type="checkbox" disabled={!enabled} checked={isAbilitySelected(settings.abilityToggles,ability.id,flowerTrio)}
          onChange={e=>toggle(ability.id,e.target.checked)} /> {ability.unitName ?? ability.name} · {abilityName(ability.spellName ?? ability.name)}
      </label>)}</div>
      <details><summary>Gem and shrine spells</summary>
        <div className="simple-spells">{[{id:'meteor-gem',name:'Meteor Gem'},...counters,...shrines.map(a=>({...a,id:'shrine-'+a.id}))].map(a=>
          <label key={a.id}><input type="checkbox" disabled={!enabled} checked={settings.abilityToggles?.[a.id]!==false} onChange={e=>toggle(a.id,e.target.checked)} /> {a.name}</label>)}</div>
      </details>
    </section>;
  }
  return <section className="card tab-panel-card">
    <div className="section-heading-row"><div><h3>Abilities</h3><p>Choose the spells included in this build’s average DPS. Passive bonuses remain active.</p></div></div>
    <label className="ability-master"><input type="checkbox" checked={enabled} onChange={e => updateSetting('abilitiesEnabled', e.target.checked)} /> Enable all spells</label>
    <p className="muted-text">Switching spells off keeps your selections. Autocast defaults follow the map. Manual-only spells are excluded.</p>
    <div className="ability-categories" role="group" aria-label="Ability category">
      {[['units', 'Unit spells'], ['gems', 'Gem spells'], ['shrines', 'Shrine spells']].map(([id, label]) => <button type="button" key={id} aria-pressed={category === id} onClick={() => setCategory(id)}>{label}</button>)}
    </div>
    <label className="stacked-field">Find an ability<input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search this category" /></label>
    {category === 'units' && <><h4>Spell estimates</h4>
    <div className="ability-grid">{modeled.map(ability => {
      const enemy=ENEMY_AMPLIFIERS.find(b=>b.id===ability.id);
      const storm = ability.id === 'tassadar';
      const stukov = ability.id === 'stukov';
      const sharedDebuffId=ability.sharedEnemyDebuffId;
      const coverageName = ability.spellName ?? ability.name;
      const periodic = ability.id==='vessel' || ability.id==='talTempest';
      const enemyId = storm || stukov || periodic || sharedDebuffId ? ability.spellId : ability.id;
      const enemyChoice=settings.enemyDebuffs?.[enemyId] ?? {};
      const enemyEstimate=enemyDebuffs[sharedDebuffId ?? enemyId];
      const sourceUptime=sharedDebuffId ? enemyEstimate?.sources?.[enemyId]?.uptime : enemyEstimate?.uptime;
      const armorLoss=enemyEstimate?.armorLoss;
      const bomb=ability.id==='talTempest' ? enemyDebuffs[ability.spellId] : null;
      const irradiate=ability.id==='vessel' ? enemyDebuffs[ability.spellId] : null;
      const friendly=FRIENDLY_BUFFS.find(b=>b.id===ability.id);
      const assignment=settings.buffAssignments?.[ability.id] ?? {};
      const friendlyTargets=friendly ? units.map((unit,index)=>({unit,index}))
        .filter(({unit})=>Number(unit.count)>0 && isFriendlyBuffRecipient(friendly.id,unit.unitId)) : [];
      const count = units.filter(u => u.unitId === ability.unitId).reduce((sum,u) => sum + Number(u.count),0);
      return <article className="card ability-card" key={ability.id}>
        <label><input type="checkbox" disabled={!enabled} checked={isAbilitySelected(settings.abilityToggles, ability.id, flowerTrio)} onChange={e => toggle(ability.id,e.target.checked)} /> {ability.name}{ability.spellName ? ` · ${abilityName(ability.spellName)}` : ''}</label>
        <small style={{display: 'block', marginTop: '0.35rem'}}>{ability.executionLabel ?? executionLabel(ability.id)}</small>
        <details><summary>How it works</summary><p>{effects[ability.id] ?? ability.description}</p></details>
        {bomb && bomb.casts>0 && <small>{bomb.casts.toFixed(1)} estimated casts per wave · {bomb.pulsesPerCast.toFixed(1)} expected hits per cast</small>}
        {irradiate && irradiate.casts>0 && <small>{irradiate.casts.toFixed(1)} estimated casts per wave · {irradiate.pulsesPerCast.toFixed(1)} periodic hits per cast after overlap and target turnover</small>}
        {ability.id==='artosilope:MothershipCoreEnergize' && <EnergizeControls settings={settings} updateSetting={updateSetting} units={units} plan={energize}/>}
        {ability.spellId===HEALING_SHRINE_ID && <HealingShrineControls
          assignment={settings.buffAssignments?.[HEALING_SHRINE_ID] ?? {}}
          onChange={changes=>assignBuff(HEALING_SHRINE_ID,changes)} units={units} plan={healingShrine}/> }
        {(enemy || storm || stukov || periodic || sharedDebuffId || armorLoss) && <details className="buff-recipient-controls"><summary>{enemy ? 'Enemy coverage and targets' : 'Enemy coverage'}</summary>
          <p>{armorLoss ? 'Coverage is the share of enemy exposure with reduced life and shield armor. Unit DPS includes the benefit. Main also shows how much less DPS this build needs before shared debuffs.' : 'Coverage is the share of enemy exposure receiving this debuff. It lowers equivalent Required DPS and changes the damage covered enemies take.'}</p>
          <label className="stacked-field">Coverage<select aria-label={`${coverageName} coverage mode`} value={enemyChoice.uptimeMode ?? 'auto'} onChange={e=>setEnemy(enemyId,{uptimeMode:e.target.value})}><option value="auto">Automatic estimate</option><option value="manual">Manual coverage</option></select></label>
          <label className="stacked-field">Enemy coverage (%)<input aria-label={`${coverageName} coverage percent`} type="number" min="0" max="100" disabled={enemyChoice.uptimeMode!=='manual'} value={enemyChoice.uptimeMode==='manual' ? enemyChoice.uptimePercent ?? 100 : Number(((sourceUptime ?? 0)*100).toFixed(1))} onChange={e=>setEnemy(enemyId,{uptimePercent:Math.max(0,Math.min(100,Number(e.target.value)||0))})} /></label>
          {armorLoss ? <small>Automatic coverage uses the cast rate, average ground enemy spread and field duration. Overlapping fields do not stack.</small> : stukov ? <small>Automatic coverage uses one enemy per shot, averages remaining target lifetime and discounts casts that overlap on the same enemy.</small> : sharedDebuffId ? <small>Hybridlope and Observer Omega share one pool of eligible targets. Corruption applies once per enemy. Manual coverage reserves that share before automatic casts fill the rest.</small> : periodic ? <small>Automatic coverage uses eligible casts and average time on the target. Manual coverage changes the share of other attacks that benefit. The spell still amplifies its own periodic hits on the main target. It needs an active caster.</small> : storm ? <small>Automatic coverage uses the wave’s average enemy population, the storm radius and the provider’s cast rate. Storms can overlap without stacking their debuff. Lifted enemies are excluded from splash and amplification coverage. Manual coverage is capped at the ground share. A manual extra-target average in Build Units also applies here.</small> : <>
          <label className="stacked-field">Targets per cast<select aria-label={`${abilityName(ability.spellName)} targets mode`} value={enemyChoice.targetsMode ?? 'auto'} onChange={e=>setEnemy(ability.id,{targetsMode:e.target.value})}><option value="auto">Automatic spread estimate</option><option value="manual">Manual average</option></select></label>
          <label className="stacked-field">Average enemies hit<input aria-label={`${abilityName(ability.spellName)} targets per cast`} type="number" min="0" max={Math.min(999,enemy.maxTargets)} step="0.1" disabled={enemyChoice.targetsMode!=='manual'} value={enemyChoice.targetsMode==='manual' ? enemyChoice.targetsPerCast ?? 1 : Number((enemyEstimate?.targetsPerCast ?? 0).toFixed(2))} onChange={e=>setEnemy(ability.id,{targetsPerCast:Math.max(0,Math.min(999,enemy.maxTargets,Number(e.target.value)||0))})} /></label>
          <small>Automatic coverage assumes uniform enemy spread, continuous casting, full eligible-target access and no wasted overlap. It uses provider clock, energy regeneration, jewels and limit breaks. Initial energy, positioning, cast competition and timed energy auras are not simulated. Enemies use their normal clock. Repeated casts of one debuff increase coverage, up to 100%; different debuffs use independent average overlap.</small>
          </>}
          {armorLoss ? <p>{armorLoss} less life and shield armor while active</p> : enemyEstimate && <p>{sharedDebuffId ? 'Combined' : 'Average'} incoming damage ×{enemyEstimate.factor.toFixed(4)}{enemyEstimate.count !== undefined && ` · ${enemyEstimate.count} providers`}</p>}
        </details>}
        {friendly && <details className="buff-recipient-controls"><summary>Buff targets and uptime</summary>
          <p>Choose build entries receiving this buff. Counts within an entry share its uptime. Split an entry to give its units different assignments.</p>
          {friendly.unitId==='stetmann' && <p>{assignedRecipientCount(friendly,units,assignment.targets)} assigned units. Automatic uptime shares {friendly.maxRecipients} slots per pulse equally. Summons use their parent’s share. Manual uptime overrides this estimate.</p>}
          <label className="stacked-field">Uptime<select aria-label={`${abilityName(ability.spellName ?? ability.name)} uptime mode`} value={assignment.uptimeMode ?? 'auto'} onChange={e=>assignBuff(ability.id,{uptimeMode:e.target.value})}><option value="auto">Automatic estimate</option><option value="manual">Manual uptime</option></select></label>
          <label className="stacked-field">Active time (%)<input aria-label={`${abilityName(ability.spellName ?? ability.name)} uptime percent`} type="number" min="0" max="100" disabled={assignment.uptimeMode!=='manual'} value={assignment.uptimeMode==='manual' ? assignment.uptimePercent ?? 100 : Number(((buffUptimes[ability.id] ?? 0)*100).toFixed(1))} onChange={e=>assignBuff(ability.id,{uptimePercent:Math.max(0,Math.min(100,Number(e.target.value)||0))})} /></label>
          <small>Automatic uptime uses each provider’s energy, jewel and permitted limit-break clock. Timed buffs use each recipient’s clock; this preview assumes the shared profile clock. Target access and continuous casting are assumed; initial energy and cast competition are excluded. Flower spells share the estimated cast budget.</small>
          <label><input type="checkbox" checked={assignment.targets===undefined || assignment.targets==='all'} onChange={e=>assignBuff(ability.id,{targets:e.target.checked ? 'all' : []})} /> All eligible build units</label>
          <div>{friendlyTargets.map(({unit:u,index:i})=><label className="stacked-field" key={u.entryId}><span><input type="checkbox" aria-label={`${abilityName(ability.spellName ?? ability.name)} target ${u.name} entry ${i+1}`} checked={assignment.targets===undefined || assignment.targets==='all' || assignment.targets.includes(u.entryId)} onChange={e=>{const current=assignment.targets===undefined || assignment.targets==='all' ? friendlyTargets.map(({unit})=>unit.entryId) : assignment.targets;assignBuff(ability.id,{targets:e.target.checked ? [...new Set([...current,u.entryId])] : current.filter(id=>id!==u.entryId)});}} /> {u.name} ×{u.count} · entry {i+1}</span></label>)}</div>
        </details>}
        {ability.support ? <label className="stacked-field">Support units<input aria-label={`${ability.name} support units`} type="number" min="0" max="999" value={buffs.supports?.[ability.id] ?? 0} onChange={e => setBuffs(current => ({ ...current, supports: { ...current.supports, [ability.id]: Math.max(0, Math.min(999, Math.floor(Number(e.target.value) || 0))) } }))} /></label> : <small>{count} in build</small>}
      </article>;
    })}</div>
    </>}
    {category === 'gems' && <>
    <h4>Gem spells</h4><p>Equip the matching gem in Buffs/Gems. These switches control its spell contribution.</p>
    {(meteorMatches) && <section className="card ability-card">
      <label><input type="checkbox" disabled={!enabled} checked={settings.abilityToggles?.['meteor-gem']!==false} onChange={e=>toggle('meteor-gem',e.target.checked)} /> Meteor Gem · Mini meteors</label>
      <p>Two meteors per 10.4 game seconds, or three with Meteor Gem +. Requires the gem in Buffs/Gems. Timer phase and enemies hit are averaged.</p>
    </section>}
    <div className="ability-grid">{counters.map(spell=><article className="card ability-card" key={spell.id}>
      <label><input type="checkbox" disabled={!enabled} checked={settings.abilityToggles?.[spell.id]!==false} onChange={e=>toggle(spell.id,e.target.checked)} /> {spell.name}</label>
      <p>{spell.description}</p>{spell.choice&&<small>Configure a successful counter in Buffs/Gems.</small>}
    </article>)}</div>
    {!meteorMatches && counters.length === 0 && <p role="status">No gem spells match your search.</p>}
    </>}
    {category === 'shrines' && <><h4>Shrine spells</h4>
    <p>Set cast counts in Main. These switches also follow Enable all spells.</p>
    <div className="ability-grid">{shrines.map(spell=><article className="card ability-card" key={spell.id}>
      <label><input type="checkbox" disabled={!enabled} checked={settings.abilityToggles?.['shrine-'+spell.id] !== false} onChange={e=>toggle('shrine-'+spell.id,e.target.checked)} /> Shrine · {spell.name}</label>
      <p>{spell.description}</p><small>{settings.shrineCasts?.[spell.id]??0} casts configured</small>
    </article>)}</div>
    {shrines.length === 0 && <p role="status">No shrine spells match your search.</p>}
    </>}
    {category === 'units' && <><h4>Additional unit spells</h4>
    <label><input type="checkbox" checked={showAll} onChange={e=>setShowAll(e.target.checked)} /> Show spells from the entire roster</label>
    <p>These spells are saved but currently add no DPS.</p>
    <div className="unit-ability-groups">{groups.map(group=><details className="unit-ability-group" key={group.unitId} open={!showAll || Boolean(search.trim())}>
      <summary>{group.name}<span>{group.abilities.length} {group.abilities.length===1 ? 'ability' : 'abilities'}</span></summary>
      <div className="ability-grid">{group.abilities.map(ability=><article className="card ability-card" key={ability.id}>
        <label><input type="checkbox" disabled={!enabled} checked={isAbilitySelected(settings.abilityToggles, ability.id, flowerTrio)} onChange={e=>toggle(ability.id,e.target.checked)} /> {abilityName(ability.name)}</label>
        <small>{executionLabel(ability.id)} · DPS pending</small>
        <details><summary>Spell details</summary>
          {(ability.energyCost || ability.cooldown) && <p>{ability.energyCost ? `${ability.energyCost} energy` : ''}{ability.energyCost && ability.cooldown ? ' · ' : ''}{ability.cooldown ? `${ability.cooldown} s cooldown` : ''}</p>}
        </details>
      </article>)}</div>
    </details>)}</div>
    {unresolved.length>0 && <p>Some abilities are unavailable for {[...new Set(unresolved.map(issue=>issue.unitName))].join(', ')}.</p>}
    {groups.length === 0 && <p>No additional spells match the current build and search.</p>}
    {pendingPassives.length>0 && <details className="unit-ability-group"><summary>Passive effects without a DPS estimate ({pendingPassives.length})</summary>{pendingPassives.map(a=><p key={a.id}>{a.unitName} · {abilityName(a.name)}</p>)}</details>}
    {blocked.length>0 && <details className="unit-ability-group"><summary>Unavailable automatic abilities ({blocked.length})</summary>{blocked.map(a=><p key={a.id}>{a.unitName} / {abilityName(a.name)} — {a.unitId==='torrasque' ? 'Requires an unavailable upgrade.' : 'No automatic casts.'}</p>)}</details>}
    {controls.length>0 && <details className="unit-ability-group"><summary>Reviewed control and vision effects ({controls.length})</summary><p>Excluded from DPS.</p>{controls.map(a=><p key={a.id}>{a.unitName} · {abilityName(a.name)}
      {a.name==='Vorazun Blink' && ' — Blink resets Shadow Fury cooldown.'}
      {a.name==='Time Warp' && ' — Enemy time slow only.'}
      {a.name==='Charge' && ' — Movement only.'}
      {a.name==='Blackhole' && ' — Pulls and stuns enemies.'}
      {a.unitId==='hybrid-behemoth' && ' — Stuns without damage.'}
    </p>)}</details>}
    </>}
  </section>;
}
