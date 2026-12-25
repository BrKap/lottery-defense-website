import React from 'react';
import { compact } from './LiveSummary';
import { canReceiveJewel, hasTanzaniteTransfer } from '../../../../core/calculator/unitUpgradeAccess';
import { getEquippableJewels } from '../../../../core/calculator/jewelHelpers';

export default function ArmyList({units, results, jewels, ranks, updateUnit, removeUnit}) {
  return <section className="army-list">
    <header><h3>Your army</h3><span>{units.reduce((sum,row)=>sum+row.count,0)} units</span></header>
    {!units.length && <p className="army-empty">Choose a unit from the library to start your army.</p>}
    {units.map(unit => {
      const {entryId, name, count, rank, upgradeAccess: access} = unit;
      const result = results.find(row => row.entryId===entryId);
      const update = field => event => updateUnit(entryId,field,event.target.value);
      const personal = unit.personalUpgrades!==false;
      const armor = hasTanzaniteTransfer(unit,jewels) || (personal && (access?.armor!==false || access?.inheritedArmor));
      const fields = [['level','Level',11,personal && access?.level!==false],
        ['armor','Armor',1000,armor],['lb','Limit break',6,hasTanzaniteTransfer(unit,jewels) || (personal && access?.lb!==false)]];
      return <article key={entryId} className="army-entry">
        <div className="army-line">
          <div className="unit-identity"><h4>{name}</h4><small>{unit.race}</small></div>
          <div className="quantity">
            <button type="button" disabled={count<=1} aria-label={'Decrease '+name} onClick={()=>updateUnit(entryId,'count',count-1)}>−</button>
            <input type="number" min="0" max={unit.unitId==='artifact'?1:999} value={count} aria-label={name+' count'} onChange={update('count')}/>
            <button type="button" disabled={count>=(unit.unitId==='artifact'?1:999)} aria-label={'Increase '+name} onClick={()=>updateUnit(entryId,'count',count+1)}>+</button>
          </div>
          <strong className="entry-rate">{compact(result?.spellOnlyDps ?? result?.fullDps)} <small>DPS</small></strong>
          <button type="button" className="remove-entry" aria-label={'Remove '+name} onClick={()=>removeUnit(entryId)}>×</button>
        </div>
        <div className="army-fields">
          {personal && <label>Rank<select aria-label={name+' rank'} value={rank} onChange={update('rank')}>
            {[...new Set([rank,...ranks])].sort((a,b)=>ranks.indexOf(a)-ranks.indexOf(b)).map(r=><option key={r}>{r}</option>)}
          </select></label>}
          {(canReceiveJewel(unit)||unit.jewel!=='none') && <label className="army-jewel">Jewel<select aria-label={name+' jewel'} value={unit.jewel} onChange={update('jewel')}>
            {getEquippableJewels(jewels,unit.jewel,units,unit).map(j=><option key={j.value} value={j.value}>{j.label}</option>)}
          </select></label>}
          {personal && (unit.overmindStacks>0 || units.some(row=>row.unitId==='overmind' && row.count>0)) &&
            <label>Overmind AD<select aria-label={name+' Overmind AD stacks'} value={unit.overmindStacks??0}
              onChange={e=>updateUnit(entryId,'overmindStacks',Number(e.target.value))}>
              {[0,1,2,3,4,5].map(n=><option key={n}>{n}</option>)}
            </select></label>}
          {fields.filter(field=>field[3]).map(([key,label,max])=><label key={key}>{label}
            <input type="number" min="0" max={max} aria-label={name+' '+label} value={unit[key]??0} onChange={update(key)} />
          </label>)}
        </div>
      </article>;
    })}
  </section>;
}
