import React from 'react';
import {abilityName} from './abilityCopy';

// SC2_FIXED_4096: display only. Keep the combat engine's fixed hits and
// intervals, and its unrounded expected rates, until formatting each term.
const fmt = new Intl.NumberFormat('en-US',{maximumFractionDigits:4});
const n = value => Number.isFinite(value) ? fmt.format(value) : '—';
const pct = value => Number.isFinite(value) ? n(value*100)+'%' : '—';
const line = (label,value) => <div className="math-line"><dt>{label}</dt><dd>{value}</dd></div>;

const precise=new Intl.NumberFormat('en-US',{maximumFractionDigits:7});
const f=value=>Number.isFinite(value)?precise.format(value):'—';
const times=value=>value===1?'':' × '+f(value);
const delta=value=>Math.abs(value)<1e-7?'':(value<0?' − ':' + ')+f(Math.abs(value));
const equation=(label,expression)=><><small>{label}</small><div className="math-formula">{expression}</div></>;

function HitRates({row:r,hits:h,label}) {
  const life=r.life>0 && h.healthRate>0 ? r.life/h.healthRate : 0;
  const shields=r.shield>0 && h.shieldRate>0 ? r.shield/h.shieldRate : 0;
  const correction=delta(h.attacks-life-shields);
  return <>
    {equation(label+' · life and shields ÷ average damage per hit',
      [life>0 && f(r.life)+' ÷ '+f(h.healthRate),shields>0 && f(r.shield)+' ÷ '+f(h.shieldRate)]
        .filter(Boolean).join(' + ')+correction+' ≈ '+f(h.attacks)+' hits')}
    {correction && <small>Last term · shield spillover and finishing hits combined.</small>}
  </>;
}

function Impact({row:r}) {
  if(!r.ordinary) return equation('Hit × average crit multiplier',f(r.damage)+' × '+f(r.multiplier)+' ≈ '+f(r.equivalent));
  return <>
    <details><summary>Damage to life and shields</summary>
      {r.life>0 && equation('Life · hit after defenses + average bonus',f(r.ordinary.healthHit)+delta(r.ordinary.healthRate-r.ordinary.healthHit)+' ≈ '+f(r.ordinary.healthRate))}
      {r.shield>0 && equation('Shields · hit after defenses + average bonus',f(r.ordinary.shieldHit)+delta(r.ordinary.shieldRate-r.ordinary.shieldHit)+' ≈ '+f(r.ordinary.shieldRate))}
      <small>Includes critical damage and any cap from remaining life.</small>
    </details>
    <HitRates row={r} hits={r.ordinary} label="Hits to kill"/>
    {r.first && r.firstShare>0 && <>
      <HitRates row={r} hits={r.first} label="First batch"/>
      {equation('Average hits per kill',f(r.ordinary.attacks)+' × '+pct(1-r.firstShare)+' + '+f(r.first.attacks)+' × '+pct(r.firstShare)+' ≈ '+f(r.averageAttacks))}
    </>}
    {r.lifeFactor>0 && r.shieldFactor>0 && r.factors && r.coverage>0 && <details>
      <summary>Damage required per creep · {n(r.averageWork)}</summary>
      {r.firstShare>0 ? equation('Wave total ÷ creeps',f(r.total)+' ÷ '+f(r.count)+' ≈ '+f(r.averageWork)) :
        <>
          <small>Divide life and shields by their damage taken after armor, then divide by the wave multipliers.</small>
          <div className="math-formula">({f(r.life)} ÷ {f(r.lifeFactor)}{r.shield>0 && ' + '+f(r.shield)+' ÷ '+f(r.shieldFactor)}) ÷ ({[...r.factors,r.coverage].map(f).join(' × ')}) ≈ {f(r.averageWork)}</div>
          <small>Difficulty × torment × debuffs × creep modifier × average shield and damage effects</small>
        </>}
    </details>}
    {equation('Damage required per creep ÷ average hits to kill',f(r.averageWork)+' ÷ '+f(r.averageAttacks)+' ≈ '+f(r.equivalent))}
  </>;
}

// SC2_FIXED_4096: show the same analytical occupancy and search probabilities used by combat.
function SpreadSteps({trace:t}) {
  const area=t.areaDamage;
  const s=area.spread;
  const e=s?.exposure;
  const report=t.spreadReport;
  if(area.mode==='manual') return <small>Manual extra targets · {area.rings.map(r=>n(r.targets)).join(' + ')}</small>;
  if(!report || !e) return null;
  const {hops,groundShare}=report;
  const radius=hops ? report.radius : report.rings[0]?.radius;
  const probability=hops ? report.probability : report.rings[0]?.probability;
  const ratio=radius/s.fieldSide;
  const product=hops?.map(h=>f(h.reach)).join(' + ');
  return <details>
    <summary>Average extra targets · {n(area.extraTargets)}</summary>
    <small>Assumes enemies spread uniformly across a {s.fieldSide} × {s.fieldSide} field. Faster kills leave fewer nearby targets.</small>
    <details><summary>Average enemies alive · {n(s.averageAlive)}</summary>
      {e.meanRelease==null ? <>
        {equation('Net growth · spawns per second − kills per second',
          n(e.spawned)+' ÷ '+n(e.spawnSeconds)+' − '+n(e.spawned)+' ÷ '+n(e.seconds)+' ≈ '+f(e.netAliveGrowth))}
        {equation('Enemy-seconds during spawning + cleanup',
          f(e.netAliveGrowth)+' × (1 + '+n(e.spawnSeconds)+') ÷ 2 × '+n(e.spawnSeconds)+' + '+n(e.tail)+' × '+n(e.spawned)+' ≈ '+n(e.mobSeconds))}
      </> : equation('Enemy-seconds · spawns × half the average remaining time',
        n(e.spawned)+' × ('+n(e.seconds)+' − '+n(e.meanRelease)+') ÷ 2 ≈ '+n(e.mobSeconds))}
      {s.baselineDps>0 ? equation('Crowding · wave DPS needed ÷ primary DPS without splash, capped at 100%',
        n(e.exposureDps)+' ÷ '+n(s.baselineDps)+' → '+pct(s.crowding)) : <small>Full crowding with zero primary DPS.</small>}
      {equation('Average alive · enemy-seconds ÷ wave duration, capped at spawns, then scaled by crowding',
        'min('+n(e.spawned)+', '+n(e.mobSeconds)+' ÷ '+n(e.seconds)+') × '+pct(s.crowding)+' ≈ '+f(s.averageAlive))}
    </details>
    {equation('Nearby candidates · exclude the original target','max(0, '+f(s.averageAlive)+' − 1) ≈ '+f(s.otherEnemies))}
    {radius>0 && <details><summary>Chance within {n(radius)} units · {pct(probability)}</summary>
      {ratio<=1 && <>
        {equation('Radius as a fraction of field width',n(radius)+' ÷ '+n(s.fieldSide)+' ≈ '+f(ratio))}
        {equation('Circle coverage adjusted for field edges','π × '+f(ratio)+'² − 8/3 × '+f(ratio)+'³ + '+f(ratio)+'⁴ ÷ 2 ≈ '+pct(probability))}
      </>}
      {groundShare!==1 && <small>Eligible ground targets · {pct(groundShare)}</small>}
    </details>}
    {hops ? <>
      <small>Each bounce needs the previous hit and a new target. Chance to find one among N enemies ≈ 1 − (1 − {pct(probability*groundShare)})ᴺ. Fractional counts blend the two nearest whole counts.</small>
      <dl>{hops.map((h,i)=><React.Fragment key={i}>
        {line('Bounce '+(i+1)+' · '+n(h.available)+' left',pct(hops[i-1]?.reach??1)+' × '+pct(h.findsTarget)+' ≈ '+pct(h.reach))}
      </React.Fragment>)}</dl>
      {equation('Sum of bounce probabilities',product+' ≈ '+f(area.requestedTargets))}
    </> : report.rings.length ? report.rings.map((ring,i)=><React.Fragment key={i}>
      {equation('Ring '+(i+1)+' · candidates × chance inside the ring',
        f(s.otherEnemies)+' × '+pct(ring.eligibleProbability)+' ≈ '+n(s.otherEnemies*ring.eligibleProbability))}
      {ring.cap!=null && <small>Average with a limit of {ring.cap} per search · {n(area.rings[i].requestedTargets)}</small>}
    </React.Fragment>) : <small>Average across the attack’s searches, including overlap and target limits.</small>}
    {area.capped && <small>After wave and attack limits · {n(area.extraTargets)}</small>}
  </details>;
}


function DamageSteps({w}) {
  const t=w.trace;
  const area=t.areaDamage;
  const direct=t.direct.map(r=>r.equivalent*r.scale);
  const chance=area?.probability??1;
  return <>
    <details><summary>Direct hit · {n(w.direct)}</summary>
      {equation('Upgraded base × damage multiplier × final damage',f(t.base)+' × '+f(t.adFactor)+' × '+f(t.fdFactor)+' ≈ '+f(w.rawHit))}
      <small>Average hits include armor, critical hits and debuffs. Damage is expressed on the same scale as required DPS.</small>
      {t.direct.map((r,i)=><React.Fragment key={i}>
        {direct.length>1 && <strong>Impact {i+1}</strong>}
        <Impact row={r}/>
        {r.scale!==1 && equation('Damage × targeting factor',f(r.equivalent)+times(r.scale)+' ≈ '+f(direct[i]))}
      </React.Fragment>)}
      {(direct.length>1 || t.penetration!==1) && equation('Average impact with penetration',
        '('+direct.map(f).join(' + ')+') ÷ '+direct.length+times(t.penetration)+' ≈ '+n(w.direct))}
    </details>
    {!w.opening && w.splash>0 && <details><summary>Splash per hit · {n(w.splash)}</summary>
      <SpreadSteps trace={t}/>
      {t.rings.length ? <>
        {t.rings.map((r,i)=><React.Fragment key={i}>
          {r.equivalent!==t.direct[0].equivalent && <details><summary>Ring {i+1} · {n(r.damage)} before defenses</summary><Impact row={r}/></details>}
          {equation('Ring '+(i+1)+' · damage × extra targets'+(r.scale!==1?' × targeting factor':''),
            f(r.equivalent)+' × '+f(r.targets)+times(r.scale)+' ≈ '+f(r.equivalent*r.targets*r.scale))}
        </React.Fragment>)}
        {(t.rings.length>1 || chance!==1 || t.penetration!==1) && equation('Ring total × trigger chance × penetration',
          '('+t.rings.map(r=>f(r.equivalent*r.targets*r.scale)).join(' + ')+') × '+f(chance)+' × '+f(t.penetration)+' ≈ '+n(w.splash))}
      </> : equation('Splash × average crit multiplier × penetration',f(area.extraDamage)+' × '+f(t.areaMultiplier)+' × '+f(t.penetration)+' ≈ '+n(w.splash))}
    </details>}
  </>;
}

function IntervalSteps({w,d}) {
  const t=w.trace;
  const {kind,period,min,max,speed,clock,packets}=t.timing;
  const delay=(min+max)/2;
  const nominal=(period/16/speed+delay)/clock;
  const adjustment=delta(t.uncappedInterval-nominal);
  return <details><summary>Attack interval · {n(w.seconds)} s</summary>
    {kind===2 || kind===3 ? equation('Hits per cycle ÷ hit rate'+(kind===2?' ÷ acceleration':''),
      f(packets)+' ÷ '+f(period)+(kind===2?' ÷ '+f(clock):'')+' ≈ '+f(t.uncappedInterval)+' s')
      : period ? <>
        {equation('Average delay · (minimum + maximum) ÷ 2','('+f(min)+' + '+f(max)+') ÷ 2 ≈ '+f(delay)+' s')}
        {equation('(Base interval ÷ attack speed + delay) ÷ effective acceleration'+(adjustment?' + timing adjustment':''),
          '('+f(period/16)+' ÷ '+f(speed)+' + '+f(delay)+') ÷ '+f(clock)+adjustment+' ≈ '+f(t.uncappedInterval)+' s')}
        {adjustment && <small>Timing adjustment includes animation limits and game ticks.</small>}
      </> : d.abilityTiming ? <dl>
        {Number.isFinite(d.abilityTiming.energyRegen) && line('Energy per second',n(d.abilityTiming.energyRegen))}
        {line('Average cast interval',f(t.uncappedInterval)+' s')}
      </dl> : d.nativeWeapon ? <dl>{line('Base interval',f(d.baseInterval)+' s')}{line('Adjusted interval',f(t.uncappedInterval)+' s')}</dl>
        : equation('Base interval × time factor ÷ attack rate',f(d.baseInterval)+' × '+f(t.godOfTimeFactor)+' ÷ '+f(t.speedMultiplier)+' ≈ '+f(t.uncappedInterval)+' s')}
    {w.seconds>t.uncappedInterval && <small>Minimum interval · 0.0625 s</small>}
  </details>;
}

function ActiveSteps({w}) {
  const t=w.trace;
  const a=t.channelActivity;
  const factors=[['Hits retained',t.retention],['Time outside casts',a?.activeFraction??1],
    ['After grenades',1-t.pulseGrenadeLoss],['Available targets',t.availability]].filter(([,v])=>v!==1);
  return <details><summary>Active time · {pct(w.share)}</summary>
    {a?.lossFraction>0 && <>
      <strong>{abilityName(a.name)}</strong>
      {a.manual ? <small>Manual cast time · {pct(a.lossFraction)}</small> :
        a.channelSeconds>0 && Number.isFinite(a.interval) && Math.abs(a.channelSeconds/a.interval-a.lossFraction)<1e-8 ? <>
          {a.regen>0 && Number.isFinite(a.minimumInterval) && Number.isFinite(a.cooldownSeconds) &&
            equation('Longest of energy refill, cooldown and minimum cast interval',
              'max('+f(a.energyCost)+' ÷ '+f(a.regen)+', '+f(a.cooldownSeconds)+', '+f(a.minimumInterval)+') ≈ '+f(a.interval)+' s')}
          {equation('1 − channel time ÷ cast interval','1 − '+f(a.channelSeconds)+' ÷ '+f(a.interval)+' ≈ '+pct(a.activeFraction))}
        </> : equation('1 − time spent casting','1 − '+pct(a.lossFraction)+' ≈ '+pct(a.activeFraction))}
    </>}
    {!factors.length ? <small>No attack time lost.</small> : (factors.length>1 || !a?.lossFraction || a.manual) &&
      equation(factors.map(([label])=>label).join(' × '),factors.map(([,v])=>pct(v)).join(' × ')+' ≈ '+pct(w.share))}
  </details>;
}


function Weapon({d}) {
  const {critical:c,areaDamage:area,appliedStats:stats,weaponWork:w}=d;
  const damage=d.damageKind==='Spell' ? 'Skill damage' : 'Attack damage';
  return <>
    {w && <section>
      <h4>Weapon DPS · {n(w.dps)}</h4>
      <small>{w.opening ? 'Charged and opening damage ÷ duration' : (w.splash ? '(Direct + splash)' : 'Direct hit')+(w.hits!==1?' × hits':'')+' ÷ interval'}{w.adjustment!==1?' × adjustment':''}{w.share!==1?' × active time':''}</small>
      <div className="math-formula">{w.opening
        ? <>({n(w.direct)} × {n(w.hits)} + {n(w.openingDamage)}) ÷ {n(w.seconds)} × {n(w.adjustment)} × {n(w.share)}</>
        : <>{w.splash ? '('+n(w.direct)+' + '+n(w.splash)+')' : n(w.direct)}
          {w.hits!==1 && ' × '+n(w.hits)} ÷ {n(w.seconds)}
          {w.adjustment!==1 && ' × '+n(w.adjustment)}{w.share!==1 && ' × '+n(w.share)}</>}</div>
      {w.trace && <div className="math-steps">
        <DamageSteps w={w}/>
        {!w.opening && <IntervalSteps w={w} d={d}/>}
        <ActiveSteps w={w}/>
      </div>}
      <dl>
        {!w.trace && line('Direct hit',n(w.direct))}
        {w.opening ? line('Opening hits combined',n(w.openingDamage)) : !w.trace && w.splash>0 && line('Splash per hit',n(w.splash))}
        {(w.opening || w.hits!==1) && line(w.opening?'Charged hits':'Hits per attack',n(w.hits))}
        {(w.opening || !w.trace) && line(w.opening?'Wave duration':'Attack interval',n(w.seconds)+' s')}
        {(w.opening || w.adjustment!==1) && line('Damage adjustment','× '+n(w.adjustment))}
        {!w.trace && (w.opening || w.share!==1) && line('Effective attack time',pct(w.share))}
      </dl>
      <small>Adjusted for crits and defenses. Displayed values are rounded.</small>
    </section>}
    {!w?.trace && Number.isFinite(d.gradedBase) && !d.magazine && !d.summon && <details>
      <summary>Before enemy defenses</summary>
      <small>Base × {damage.toLowerCase()} × final damage</small>
      <div className="math-formula">{n(d.gradedBase)} × {n(d.adFactor)} × {n(d.fdFactor)} ≈ {n(w?.rawHit ?? d.hitDamage)}</div>
      <dl>
        {line('Base after upgrades',n(d.gradedBase))}
        {line(damage,'× '+n(d.adFactor))}
        {line('Final damage','× '+n(d.fdFactor))}
        {stats && line('Attack speed','× '+n(stats.attackSpeedFactor))}
        {stats && line('Acceleration','× '+n(stats.timeScale))}
        {Number.isFinite(d.baseInterval) && line('Base interval',n(d.baseInterval)+' s')}
      </dl>
    </details>}
    {!w?.trace && area?.rings?.length>0 && <section>
      <h4>Splash before defenses · {n(area.extraDamage)}</h4>
      <dl>{area.rings.map((r,i)=><React.Fragment key={i}>
        {line('Hit × extra targets',n(r.hitDamage)+' × '+n(r.targets))}
      </React.Fragment>)}
      {area.probability!=null && line('Trigger chance',pct(area.probability))}</dl>
    </section>}
    {w && Number.isFinite(w.lifeArmor) && <details><summary>Enemy armor · {pct(w.armorReduction)} applied</summary>
      <dl>{line('Life armor',n(w.lifeArmor))}{line('Shield armor',n(w.shieldArmor))}</dl>
      <small>Before temporary armor reductions. Each hit uses the armor of the layer it hits.</small>
    </details>}
    {c && <details><summary>Critical hits · {pct(c.pCrit)} chance</summary>
      <dl>{line('Critical damage bonus',n(c.reducedCD)+'%')}
        {line('Multi-crit chance',pct(c.pMultiCrit))}
        {line('Extra crits per critical hit',n(c.averageMC))}
        {c.sourceFraction!=null && line('Difficulty multiplier','× '+n(c.sourceFraction))}
        {line('Average before defenses','× '+n(c.multiplier))}
      </dl><small>Killing hits cannot add critical damage.</small>
    </details>}
    {w && !w.trace && w.share<1 && <details><summary>Attack time · {pct(w.share)}</summary>
      <dl>{line('Hits retained',pct(d.retention??1))}
        {line('Time outside casts',pct(d.channelActivity?.activeFraction??1))}
        {line('After grenade casts',pct(1-(d.pulseGrenadeLoss??0)))}
        {line('Available targets',pct(d.prisonRates?.availability??1))}
      </dl></details>}
  </>;
}

function Weighted({title,rows}) {
  return <details><summary>{title}</summary><dl>{rows.map(({label,weight,dps},i)=>
    <React.Fragment key={i}>{line(label,n(dps)+' × '+pct(weight)+' = '+n(dps*weight))}</React.Fragment>
  )}</dl></details>;
}

export default function UnitMath({result,unit}) {
  const d=result?.details;
  if (!d || result.status==='pending') return <p role="status">DPS unavailable for this setup.</p>;
  const count=d.uniqueContribution===undefined ? Number(unit.count) : Number(d.uniqueContribution);
  const spellOnly=result.spellOnlyDps!==undefined;
  const total=spellOnly ? result.spellOnlyDps : result.fullDps;
  const per=spellOnly ? total/Math.max(1,count) : result.perUnitDps;
  const spells=d.secondarySpells?.filter(s=>s.enabled);
  const buffs=d.recipientBuffs?.phases.filter(p=>p.weight>0);
  const variable=buffs?.length>1 || d.selfBuff || d.magazine || d.roundWeights;
  return <div className="unit-math">
    <section className="math-total">
      <h4>{spellOnly?'Spell':'Primary'} DPS · {n(total)}</h4>
      {count!==1 && <div className="math-formula">{n(per)} per unit × {n(count)} units</div>}
      {d.uniqueContribution!==undefined && <small>Only one Overmind contributes to the army.</small>}
      {d.countEffects?.stacks>0 && <small>Duplicate penalty · {n(d.countEffects.attackDamage)} AD · {n(d.countEffects.energyRegenDelta)} energy/s</small>}
      {d.abilityTiming?.energyStarved && <small>Insufficient energy for repeated casts.</small>}
      {d.spellEnabled===false && <small>Disabled in Abilities.</small>}
      {variable && <small>Round average · one phase shown below.</small>}
    </section>
    {d.roundWeights && <Weighted title="Round average · DPS × time share" rows={d.roundWeights}/>}
    {buffs?.length>1 && <Weighted title="Ally buffs · DPS × time share" rows={buffs.map((p,i)=>({label:'Phase '+(i+1),weight:p.weight,dps:p.perUnitDps}))}/>}
    {d.selfBuff && <Weighted title="Self buff · DPS × time share" rows={[
      {label:'Active',weight:d.selfBuff.uptime,dps:d.selfBuff.activeDps},
      {label:'Inactive',weight:1-d.selfBuff.uptime,dps:d.selfBuff.inactiveDps}]}/>}
    {d.magazine && <Weighted title="Servitors · DPS × rank chance" rows={d.magazine.ranks.map(r=>({label:r.rank,weight:r.probability,dps:r.perUnitDps}))}/>}
    {d.attackMix ? d.attackMix.modes.map(m=><details key={m.label}><summary>{m.label} · {n(m.perUnitDps)} DPS × {n(m.timePercent)}%</summary><Weapon d={m.details}/></details>)
      : !d.nonAttacking && <Weapon d={d}/>}
    {d.helper && <dl>{line('Life damage per hit',n(d.helper.healthHit))}{line('Shield damage per hit',n(d.helper.shieldHit))}</dl>}
    {d.summon && <dl>{line('Locust attack interval',n(d.summon.childInterval)+' s')}{line('Average active Locusts',n(d.summon.averageChildren))}{line('Lifetime',n(d.summon.worldLifetime)+' s')}{line('Cast interval',n(d.interval)+' s')}</dl>}
    {spells?.length>0 && <section><h4>{spellOnly?'Spell details':'Additional spells · separate from primary DPS'}</h4>
      {spells.map(s=><details key={s.id}><summary>{abilityName(s.name)} · {n(s.perUnitDps)} DPS per unit</summary><dl>
        {Number.isFinite(s.hitDamage) && line('Damage per hit',n(s.hitDamage))}
        {Number.isFinite(s.phases?.[0]?.interval) && line('Base cast interval',n(s.phases[0].interval)+' s')}
        {Number.isFinite(s.castsPerWave) && line('Casts per wave',n(s.castsPerWave))}
        {s.splash && line('Extra targets',n(s.splash.extraTargets))}
        {s.summon && line('Attacks per cast',n(s.summon.meanAttacksPerCast))}
        {line('Total spell DPS',n(s.fullDps))}
      </dl></details>)}
    </section>}
  </div>;
}
