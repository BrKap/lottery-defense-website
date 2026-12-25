import React, {useState} from 'react';
import {equippedGems, chosenGems, changeGem, gemFamilies, gemCapacity} from '../../../../core/calculator/gemLoadout';
import icons from '../../../../data/euna/calculator/gemIcons.json';
import './gems.css';

const icon = g => <img width="40" height="40" src={`${import.meta.env.BASE_URL}images/gems/${icons[g.id]}.png`} alt="" />;
// The NA gf_achievedefine4 texture IDs are shared across tiers.
const name = g => g.name.replace(/ (\++)$/, '$1');

export default function GemPicker({buffs,setBuffs,title,level,casual}) {
  const [query,setQuery] = useState('');
  const [choices,setChoices] = useState({});
  const capacity = gemCapacity(title,level);
  const selected = chosenGems(buffs);
  const equipped = equippedGems(selected,capacity);
  const update = (group,id) => setBuffs(current=>changeGem(current,group,id));
  const matches = g => [name(g),g.name,g.description].join(' ').toLowerCase().includes(query.trim().toLowerCase());
  const visible = gemFamilies.filter(group=>group.some(matches));
  const remove = g => update([g],null);
  return <section className="gem-picker" aria-label="Gems / Unique Runes">
    <div className="gem-header"><h3>Equipped gems</h3>
      <span aria-live="polite">{equipped.length} / {capacity} · {title}{title==='The Zero' ? ' '+(level??0) : ''}</span>
    </div>
    <div className="gem-slots">
      {Array.from({length:capacity},(_,i)=>equipped[i]
        ? <button key={equipped[i].id} type="button" onClick={()=>remove(equipped[i])} aria-label={'Remove '+name(equipped[i])}>
            {icon(equipped[i])}<span>{name(equipped[i])}</span><b aria-hidden="true">×</b>
          </button>
        : <span className="gem-empty" key={'empty'+i}>Slot {i+1}</span>)}
    </div>
    {selected.length>equipped.length && <div className="gem-overflow">Inactive · slot or tier unavailable
      {selected.filter(g=>!equipped.includes(g)).map(g=><button key={g.id} type="button" onClick={()=>remove(g)} aria-label={'Remove '+name(g)}>{name(g)} ×</button>)}
    </div>}
    <div className="gem-header"><h3>Gem library</h3>
      <input type="search" aria-label="Find a gem" placeholder="Search gems or effects" value={query} onChange={e=>setQuery(e.target.value)} />
    </div>
    {visible.length===0 && <p>No matching gems. Try a different name or effect.</p>}
    <div className="gem-library">{visible.map(group=>{
      const base = group[0];
      const current = selected.find(g=>group.includes(g));
      const choice = current ?? group.find(g=>g.id===choices[base.id]) ?? group.find(matches);
      const full = !current && equipped.length>=capacity;
      return <article key={base.id} className={current ? 'gem-row chosen' : 'gem-row'}>
        {icon(choice)}
        {group.length===1 ? <strong>{choice.name}</strong> :
          <select aria-label={base.name+' tier'} value={choice.id} onChange={e=>{
            const id=e.target.value;
            setChoices(prev=>({...prev,[base.id]:id}));
            if(current) update(group,id);
          }}>{group.map(g=><option key={g.id} value={g.id}>{name(g)}</option>)}</select>}
        <button type="button" disabled={full} aria-label={(current?'Remove ':'Equip ')+name(choice)+' in library'}
          onClick={()=>update(group,current ? null : choice.id)}>{current?'Remove':full?'Full':'Equip'}</button>
        <div className="gem-effect">{choice.description}
          {!casual && choice.modelNote && <details><summary>Calculation notes</summary>{choice.modelNote}</details>}
          {['pending','partial'].includes(choice.status) && <small>{choice.status==='pending'?'Effect pending':'Partially modeled'}</small>}
        </div>
      </article>;
    })}</div>
  </section>;
}
