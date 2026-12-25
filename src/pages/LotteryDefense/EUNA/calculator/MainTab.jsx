import {abilityName,assumptions} from './abilityCopy';
import {hasPadparadschaAttackLock} from '../../../../core/calculator/jewelStatSources';
import {enabledIncompleteAbilities} from '../../../../core/calculator/abilityCoverage';
import {calculateRollingAverageReference} from '../../../../core/calculator/rollingAverageReference';
import {resolveWaveSpeed} from '../../../../data/euna/calculator/waveTiming';
import {regenerationReference} from '../../../../core/calculator/creepRegeneration';
import RollingDpsPanel from './RollingDpsPanel';
import ShrineSpells from './ShrineSpells';
import React from 'react';
import { useCalculatorConfig } from '../../../../core/calculator/CalculatorConfigContext';
import { DEFAULT_PRIMARY_UPTIME_PERCENT, formatCombatNumber as formatNumber } from '../../../../core/calculator/calculatorHelpers';
import { CheckboxField, InputField, NumberField } from '../../../../components/common/FormFields';
import { StatTile } from '../../../../components/common/Stats';
import { ADDITIONAL_RUNE_METHODS } from '../../../../core/calculator/additionalRune';
import {
  BuffPreviewCard,
  CreepStatsCard,
  RuneSummaryCard,
  UnitRecipeCostCard,
} from './MainSidebarCards';

const effectNames={
  stukov:'Devastating Shot',hybridlope:'Corruption (Hybridlope and Observer Omega)',
  talTempest:'Lightning Bomb',tassadar:'Psi Storm',vessel:'Irradiate',
};

function NetDamageEstimate({army}) {
  if (!Number.isFinite(army.estimatedNetDps) || !(army.spellCoverage < 100)) return null;
  return <div>
    <StatTile label="Estimated HP + shields removed/s" value={formatNumber(army.estimatedNetDps)} accent="teal" />
    <small>Accounts for hits on intact shields. Coverage uses the work to clear the whole wave.</small>
  </div>;
}

function RoundSupportDetails({army}) {
  // SC2_FIXED_4096: show the same wide phase weights used for battle DPS.
  const phases=army.shrine?.phases ?? [];
  const godOfTime=phases.reduce((sum,p)=>sum+(p.id==='godOfTime' ? p.weight : 0),0);
  const effects=army.roundEnemyDebuffs ?? army.supports.enemyDebuffs ?? {};
  return <>
    <p>Average enemy lifetime is {formatNumber(army.supports.exposure.averageMobLife)} game seconds.</p>
    {godOfTime>0 && <p>God of Time doubles eligible unit clocks for {formatNumber(godOfTime*100)}% of the round.</p>}
    {Object.entries(effects).filter(([,effect])=>effect.uptime>0).map(([id,effect])=>
      <p key={id}>{effectNames[effect.name] ?? effect.name} covers {formatNumber(effect.uptime*100)}% of enemy exposure.
        {effect.armorLoss ? ` Active targets lose ${effect.armorLoss} life and shield armor.`
          : ` Average incoming damage ×${effect.factor.toFixed(4)}.`}</p>)}
  </>;
}

export default function MainTab({
  casual=false,
  resources,
  battleInput,
  ingredients,
  calculatorSettings,
  derivedStats,
  debuffComparison,
  units,
  updateSetting,
  activeRune,
  buffs,
  sandbox,
  additionalRune,
  scenario,
  army = { groups: [], ordinaryDps: 0, incomplete: false, uniqueUnits: 0 },
}) {
  const { calculator } = useCalculatorConfig();
  const activeUnits=units.filter(unit=>!hasPadparadschaAttackLock(unit,battleInput?.jewels ?? []));
  const abilityNotes=enabledIncompleteAbilities(activeUnits,calculatorSettings).flatMap(group=>
    group.abilities.map(ability=>({...ability,unitName:group.name})));
  const estimates=abilityNotes.filter(row=>row.modeled);
  const pending=abilityNotes.filter(row=>!row.modeled);
  const {
    DIFFICULTIES,
    GAME_MODES,
    TITLES,
    CLASSIC_ROUNDS,
    HYPER_ROUNDS,
    TOC_FLOORS,
  } = calculator;

  const rollingReference=calculateRollingAverageReference(scenario,army);
  const regen=regenerationReference(scenario);
  const speed=resolveWaveSpeed(calculatorSettings.tocMode ? 'ToC' : calculatorSettings.gameMode,calculatorSettings);
  const summarizedUnits = army.groups;
  const spellOnlyDps = new Map();
  for (const entry of army.entries ?? []) {
    if (entry.spellOnlyDps !== undefined) {
      spellOnlyDps.set(entry.unitId, (spellOnlyDps.get(entry.unitId) ?? 0) + entry.spellOnlyDps);
    }
  }
  // SC2_FIXED_4096: use the same significance threshold as the comparison.
  const split = debuffComparison?.amplificationOnly;
  const ampChanged = split != null && Math.abs(split-debuffComparison.before)>=1/4096;
  const armorChanged = split != null && Math.abs(split-debuffComparison.after)>=1/4096;
  const effectName = ampChanged && armorChanged ? 'damage amplification and armor reduction'
    : ampChanged ? 'damage amplification' : armorChanged ? 'armor reduction' : 'enemy debuffs';
  const rounds = calculatorSettings.gameMode === 'Hyper' ? HYPER_ROUNDS : CLASSIC_ROUNDS;

  const controls = (
        <section className="card control-panel-card">
          <div className="section-heading-row">
            <div>
              <h3>Wave settings</h3>

            </div>
          </div>

          <div className="control-grid wave-fields">
            <InputField label="Title" value={calculatorSettings.title} options={TITLES} onChange={value=>updateSetting('title',value)} />
            <NumberField label="XP" value={calculatorSettings.xp} min={0} onChange={value=>updateSetting('xp',Math.max(0,Math.floor(value)))} />
            <NumberField label="Donation SP Bonus" value={calculatorSettings.donationSp ?? 0} min={0} onChange={value=>updateSetting('donationSp',Math.max(0,Math.floor(value)))} />
            <NumberField label="GP" value={calculatorSettings.gp} min={0} max={400} onChange={value=>updateSetting('gp',value)} />
            <InputField label="Mode" disabled={calculatorSettings.tocMode} value={calculatorSettings.tocMode?'ToC':calculatorSettings.gameMode}
              options={calculatorSettings.tocMode?['ToC']:GAME_MODES} onChange={value=>{
                updateSetting('gameMode',value);
                if(value==='Hyper' && calculatorSettings.round>HYPER_ROUNDS.at(-1)) updateSetting('round',HYPER_ROUNDS.at(-1));
              }} />
            <InputField label="Difficulty" disabled={calculatorSettings.tocMode} value={calculatorSettings.tocMode?'ToC':calculatorSettings.difficulty}
              options={calculatorSettings.tocMode?['ToC']:DIFFICULTIES} onChange={value=>updateSetting('difficulty',value)} />
            {calculatorSettings.tocMode ? <label className="stacked-field"><span>Floor torment</span>
              <input disabled value={scenario?.torment?.label ?? 'Unavailable'} /></label> :
              <NumberField label="Torment" value={calculatorSettings.torment} min={0} max={20} onChange={value=>updateSetting('torment',value)} />}
            {calculatorSettings.tocMode ? <InputField label="ToC Floor" value={calculatorSettings.tocFloor}
              options={TOC_FLOORS.includes(calculatorSettings.tocFloor) ? TOC_FLOORS : [calculatorSettings.tocFloor,...TOC_FLOORS]}
              onChange={value=>updateSetting('tocFloor',Number(value))} /> :
              <InputField label="Round" value={calculatorSettings.round} options={rounds.includes(calculatorSettings.round) ? rounds : [calculatorSettings.round,...rounds]}
                onChange={value=>updateSetting('round',Number(value))} />}
            <CheckboxField label="ToC" checked={calculatorSettings.tocMode} onChange={checked=>updateSetting('tocMode',checked)} />
            <CheckboxField label="Double Time (DT)" checked={speed.doubleTime} disabled={calculatorSettings.tocMode || speed.fasterMode} onChange={checked=>updateSetting('doubleTime',checked)} />
            <CheckboxField label="Faster Mode" checked={speed.fasterMode} disabled={calculatorSettings.tocMode} onChange={checked=>updateSetting('fasterMode',checked)} />
            {!casual && <CheckboxField label="Round stats to integers" checked={calculatorSettings.roundStatsRounded !== false} onChange={checked=>updateSetting('roundStatsRounded',checked)} />}
            {calculatorSettings.title==='The Zero' && <InputField label="The Zero Level" value={calculatorSettings.theZeroLevel ?? 0}
              options={Array.from({length:12},(_,i)=>i)} onChange={value=>updateSetting('theZeroLevel',Number(value))} />}
          </div>
          {!casual && calculatorSettings.gp>=25 && <small>Each GP above 24 adds 5 AD to Status and about 10 AD to Unit DPS.</small>}
          {resources && <div className="opening-budget">
            <span>Opening SP <strong>{resources.startingSp.toLocaleString('en-US')}</strong></span>
            <span>Rune +{resources.runeSpPercent}% <strong>+{resources.runeSp.toLocaleString('en-US')}</strong></span>
            <span>EP <strong>{resources.availableEp.toLocaleString('en-US')}</strong></span>
            <details><summary>How XP and donations count</summary>
              <p>SP starts at 2,000 plus XP and donation SP. The rune applies to each full 100 SP.</p>
              <p>Enter the in-game SP bonus. Each 50 donation units adds 350,000 SP. Each 30,000 XP earns 1 EP, up to 10,000 EP.</p>
            </details>
          </div>}
        </section>
  );
  const summary = (
        <section className="card unit-summary-card">
          <div className="section-heading-row">
            <div>
              <h3>Build Summary</h3>
            </div>
          </div>

          <div className="unit-table-scroll">
            <table className="unit-table summary-table">
              <thead>
                <tr>
                  <th>Unit</th>
                  <th>Count</th>
                  <th>Variants</th>
                  <th>Unit DPS</th>
                </tr>
              </thead>

              <tbody>
                {summarizedUnits.map((unit) => (
                  <tr key={unit.unitId}>
                    <td className="unit-name-cell">{unit.name}</td>
                    <td>{formatNumber(unit.totalCount)}</td>
                    <td>{formatNumber(unit.variants)}</td>
                    <td>{spellOnlyDps.has(unit.unitId) ? formatNumber(spellOnlyDps.get(unit.unitId)) + ' (spell)' : formatNumber(unit.totalDps)}{unit.incomplete ? ' (partial)' : ''}</td>
                  </tr>
                ))}

                {summarizedUnits.length === 0 && (
                  <tr>
                    <td colSpan="4">
                      <div className="empty-table-message">
                        Add units in Build Units.
                      </div>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
  );
  const {difficulty,torment}=scenario;
  const modifiers = difficulty && torment && <section className="card modifier-stats">
    <h3>Difficulty &amp; torment</h3>
    <dl>
      {[
        ['Damage inflicted',difficulty.damageInflicted+'%'],
        ['Attack damage loss',difficulty.attackDamageSubtraction+'%'],
        ['Acceleration loss',difficulty.accelerationReduction+'%'],
        ['Final damage loss',torment.finalDamageSubtraction+'%'],
        ['Critical damage loss',torment.critDamageReduction+'%'],
        ['Attack speed loss',torment.attackSpeedReduction+'%'],
        ['Enemy damage reduction',torment.damageTakenReduction+'%'],
      ].map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
  </section>;
  if (casual) return <div className="casual-settings">
    <div className="main-stack">
      {controls}
      <ShrineSpells simple settings={calculatorSettings} updateSetting={updateSetting} plan={army.shrine} meteorGem={army.meteorGem} />
      {summary}
      <UnitRecipeCostCard result={ingredients} />
    </div>
    <div className="main-stack">
      {modifiers}
      <CreepStatsCard scenario={scenario} basic />
      <details className="casual-rune"><summary>Equipped rune</summary>
        <RuneSummaryCard settings={calculatorSettings} updateSetting={updateSetting} runeData={activeRune} />
      </details>
      <details className="card damage-summary"><summary>Damage breakdown</summary>
        {scenario.rollingMode && <p>Advanced shows carryover and creep limits.</p>}
        <div className="overview-stats-grid">
          <StatTile label="Primary DPS" value={formatNumber(army.primaryDps)} />
          <StatTile label="Multi-target DPS" value={formatNumber(army.multiTargetDps)} />
          <StatTile label="Secondary spells" value={formatNumber(army.secondarySpellDps)} />
          <NetDamageEstimate army={army} />
        </div>
      </details>
    </div>
  </div>;
  return (
    <div className="calculator-main-layout">
      <aside className="calculator-sidebar left-sidebar">
        <RuneSummaryCard
          settings={calculatorSettings}
          updateSetting={updateSetting}
          runeData={activeRune}
        />
        <BuffPreviewCard buffs={buffs} tocMode={calculatorSettings.tocMode || calculatorSettings.gameMode==='ToC'} title={calculatorSettings.title} sandbox={sandbox} additionalRune={additionalRune} />
      </aside>

      <div className="calculator-center-column">
        {controls}



        {scenario.rollingMode && <RollingDpsPanel battleInput={battleInput} settings={calculatorSettings} army={army} buffs={buffs} />}

        <ShrineSpells settings={calculatorSettings} updateSetting={updateSetting} plan={army.shrine} meteorGem={army.meteorGem} />

        <section className="card dps-overview-card">
          <div className="section-heading-row">
            <div>
              <h3>DPS Overview</h3>
              <p>{calculatorSettings.abilitiesEnabled === false ? 'Only attacks and passive bonuses count.' : 'Primary DPS includes multi-target attacks. Total DPS also includes unit spells, shrines and gems.'}</p>
            </div>
          </div>

          <details className="buff-recipient-controls">
            <summary>Primary attack uptime</summary>
            <label className="stacked-field">
              Primary attack uptime (%)
              <input type="number" min="0" max="100" step="0.1"
                value={calculatorSettings.primaryUptimePercent ?? DEFAULT_PRIMARY_UPTIME_PERCENT}
                onChange={event => updateSetting('primaryUptimePercent', Math.max(0, Math.min(100, Number(event.target.value))))} />
            </label>
            <small>Default {DEFAULT_PRIMARY_UPTIME_PERCENT}% from the original calculator. Use 100% for continuous attacks. Lower uptime can leave more enemies in range for automatic splash. Secondary spells use their own cast rates.</small>
          </details>
          <details className="buff-recipient-controls">
            <summary>Multi Crit mode ({calculatorSettings.combinedMultiCrit ? 'v2' : 'v1'})</summary>
            <CheckboxField label="Combine Multi Crit hits (v2)" checked={calculatorSettings.combinedMultiCrit === true}
              onChange={checked => updateSetting('combinedMultiCrit',checked)} />
            <small>Match the v1 or v2 setting in the game. In v1 each successful roll deals a separate hit. In v2 those rolls share one hit, so the minimum damage applies once. This affects Ranged and Splash attacks. Multi-Target uses its own rolls.</small>
          </details>
          {army.incomplete && <p role="status">This subtotal excludes entries with pending or unavailable damage.</p>}
          {pending.length>0 && <details className="card ability-coverage">
            <summary>Abilities without a DPS estimate ({pending.length})</summary>
            <ul>{pending.map(row=><li key={row.id}><strong>{row.unitName} · {abilityName(row.name)}</strong></li>)}</ul>
          </details>}
          {estimates.length>0 && <details className="card ability-coverage">
            <summary>Ability estimate assumptions ({estimates.length})</summary>
            <ul>{estimates.map(row=><li key={row.id}><strong>{row.unitName} · {abilityName(row.name)}</strong><p>{assumptions[row.id] ?? 'Uses average cast timing and target availability.'}</p></li>)}</ul>
          </details>}
          {army.reason && <p role="status">{army.reason}</p>}
          {additionalRune?.enabled && additionalRune.method && additionalRune.method !== 'automatic' && !ADDITIONAL_RUNE_METHODS.some(method => method.id === additionalRune.method) && <p role="status">The selected Additional Rune method is awaiting a formula and contributes no stats.</p>}
          {scenario.status !== 'supported' && <p role="status">{scenario.reason}</p>}
          {scenario.rollingMode && <p role="status">Creeps carry over between waves. Lives are checked every {scenario.enemy.capCheckSeconds} game seconds at {scenario.enemy.creepCap} creeps or more. Use the carryover estimate to test your build across rounds or enter a constant DPS rate. Guaranteed cap-safe DPS and coverage remain unavailable.</p>}
          {scenario.rollingMode && rollingReference.status==='supported' && !rollingReference.finalWindow && <p>Average incoming DPS includes the selected wave’s full-clear workload and {rollingReference.restSeconds} game seconds between waves. A ratio of 100% balances that average; arrival bursts and existing creeps can still cause cap penalties.</p>}
          <details><summary>Wave and damage rules</summary>
          {scenario.enemy?.timingModel === 'native-opening-wave' && <p role="status">Round 1 uses the opening timer and spawn sequence. Double Time does not shorten it.</p>}
          {rollingReference.finalWindow && <p>Hyper round 115 adds {scenario.enemy.spawnedCount} creeps before the deadline over {scenario.enemy.seconds} game seconds.</p>}
          {scenario.status === 'supported' && !scenario.rollingMode && <p>Required DPS estimates ideal clearing before cleanup. Travel and attack timing can increase the actual requirement.</p>}
          {scenario.status === 'supported' && army.ordinaryDps > 0 && <p>A single hit can remove at most one creep’s full life and shields. Finishing damage against partially damaged creeps still uses a fractional average.</p>}
          {scenario.enemy?.lifeArmorFormula === 'flat' && scenario.enemy.armor > 0 && <p>Early-wave armor subtracts damage per hit. The generic DPS requirement is approximate; higher-damage hits lose less DPS to armor.</p>}
          {scenario.mode === 'ToC' && scenario.firstBatchWorkPerKill !== scenario.equivalentWorkPerKill && <p>Required DPS uses Torment {scenario.firstBatchTorment.label} for the first batch and Torment {scenario.torment.label} for later batches.</p>}
          {scenario.superShieldFactor < 1 && <p>With Super Shield, creeps take {formatNumber(scenario.superShieldFactor * 100)}% damage on average before other modifiers.</p>}
          {scenario.mode === 'ToC' && <p>ToC uses floor {scenario.enemy.round}, torment {scenario.torment.label}, and {formatNumber(scenario.difficulty.damageInflicted)}% damage inflicted. Classic difficulty and torment selections are inactive.</p>}
          {scenario.status === 'supported' && scenario.mode !== 'ToC' && scenario.difficulty.damageInflicted !== 100 && <p>{calculatorSettings.difficulty} applies a {formatNumber(scenario.difficulty.damageInflicted)}% incoming damage multiplier to creeps.</p>}
          </details>
          <div className="overview-stats-grid">
            <StatTile
              label="Unit DPS subtotal"
              value={scenario.status === 'supported' ? formatNumber(army.ordinaryDps) : 'Unavailable'}
              accent="blue"
            />
            <StatTile
              label={scenario.rollingMode ? 'Average incoming DPS (estimate)' : 'Required DPS'}
              value={scenario.rollingMode ? formatNumber(rollingReference.incomingAverageDps) : derivedStats.requiredDps === null ? 'Unavailable' : formatNumber(derivedStats.requiredDps)}
              accent="gold"
            />
            {scenario.rollingMode && <StatTile label={rollingReference.finalWindow ? "Final wave duration (game s)" : "Estimated wave cycle (game s)"} value={formatNumber(rollingReference.cycleSeconds)} accent="gold" />}
            <StatTile
              label={scenario.rollingMode ? 'Primary / incoming %' : 'Primary coverage %'}
              value={formatNumber(scenario.rollingMode ? rollingReference.primaryPercent : army.primaryCoverage)}
              accent="purple"
            />
            <StatTile label="Multi-target DPS" value={formatNumber(army.multiTargetDps)} accent="blue" />
            <StatTile label="Primary DPS" value={formatNumber(army.primaryDps)} accent="blue" />
            <StatTile label="Secondary unit spell DPS" value={formatNumber(army.secondarySpellDps ?? 0)} accent="purple" />
            <StatTile label="Thrasher spell DPS" value={formatNumber(army.thrasherDps)} accent="purple" />
            <StatTile label="Shrine net effect (equivalent DPS)" value={army.shrineDps === null ? 'Unavailable' : formatNumber(army.shrineDps ?? 0)} accent="purple" />
            <StatTile label="Gem spell net effect (equivalent DPS)" value={army.gemDps === null ? 'Unavailable' : formatNumber(army.gemDps ?? 0)} accent="purple" />
              <StatTile label="Spell-inclusive DPS" value={formatNumber(army.spellInclusiveDps)} accent="blue" />
            <NetDamageEstimate army={army} />
            <StatTile label={scenario.rollingMode ? 'Spell-inclusive / incoming %' : 'Spell-inclusive coverage %'} value={formatNumber(scenario.rollingMode ? rollingReference.spellPercent : army.spellCoverage)} accent="purple" />
            <StatTile label="Unique unit types" value={army.uniqueUnits} accent="green" />
            <StatTile
              label="Total Units"
              value={formatNumber(derivedStats.totalUnits ?? 0)}
              accent="green"
            />
          </div>
          {regen && <details className="buff-recipient-controls">
            <summary>Life regeneration on round {scenario.enemy.round}</summary>
            <p>Each injured enemy actively healing at the wave’s base speed restores {formatNumber(regen.hpPerSecond)} HP per game second.
              That adds about {formatNumber(regen.equivalentDps)} equivalent DPS per healing enemy while it lasts.</p>
            {regen.delaySeconds>0 && <p>Healing starts after {formatNumber(regen.delaySeconds)} game seconds without damage{regen.terrainOnly ? ' and only on Zerg creep terrain' : ''}. Repeated hits can prevent it.</p>}
            <small>The overview excludes healing. The number of injured enemies and the time they spend healing depend on which targets your army hits.</small>
          </details>}
          {debuffComparison && <section aria-label="Enemy debuff impact">
            <h4>Enemy debuff impact</h4>
            <p>{scenario.rollingMode ? 'Average incoming DPS' : 'Required DPS'} for this attack mix changes from{' '}
              <strong>{formatNumber(debuffComparison.before)}</strong> to <strong>{formatNumber(debuffComparison.after)}</strong>{' '}
              with {effectName} ({formatNumber(Math.abs(debuffComparison.reductionPercent))}%{' '}
              {debuffComparison.reductionPercent >= 0 ? 'reduction' : 'increase'}).</p>
            {ampChanged && armorChanged && <details>
              <summary>How each effect changes the target</summary>
              <ol>
                <li>Before enemy debuffs · <strong>{formatNumber(debuffComparison.before)} DPS</strong></li>
                <li>With damage amplification · <strong>{formatNumber(debuffComparison.amplificationOnly)} DPS</strong></li>
                <li>With armor reduction added · <strong>{formatNumber(debuffComparison.after)} DPS</strong></li>
              </ol>
              <small>Each step keeps the same build and cast costs. The last step includes the interaction between armor reduction and amplification.</small>
            </details>}
            <p>Compare this target with {formatNumber(debuffComparison.referenceDps)} spell-inclusive DPS before those effects.
              {ampChanged && 'This includes spells that amplify their own hits even at zero shared uptime. '}
              The overview already counts their benefit in coverage. This estimate holds the build and its available attacks fixed.</p>
          </section>}
          {(army.shrineDps<0 || army.gemDps<0) && <p role="status">Negative Shrine or Gem DPS means these effects restore enemy vitals and add to the work your army must clear.</p>}
          {army.supports && <details><summary>Support and spell details</summary>
            <RoundSupportDetails army={army}/>
            {army.corrosiveAcid?.activeCoverage > 0 && <p>Corrosive Acid covers {formatNumber(army.corrosiveAcid.activeCoverage*100)}% of estimated enemy exposure, averaging {formatNumber(army.corrosiveAcid.averageStacks)} retained stacks across enemies.</p>}
            {army.prisonTargeting?.airborneFraction > 0 && <p>Graviton Prison lifts enemies for {formatNumber(army.prisonTargeting.airborneFraction*100)}% of estimated enemy exposure. Ordinary attacks use their weapon target filters.</p>}
            {army.beamTargeting?.airborneFraction > 0 && <p>Hybrid Nemesis’s Graviton Beam adds {formatNumber(army.beamTargeting.airborneFraction*100)}% airborne enemy exposure.</p>}
            {army.selendisTargeting?.airborneFraction > 0 && <p>Selendis’s Graviton Beam adds {formatNumber(army.selendisTargeting.airborneFraction*100)}% airborne enemy exposure.</p>}
            {army.titlePerks?.rows.map(row=><p key={row.id}>{row.name}: {formatNumber(row.uptime*100)}% round uptime. </p>)}
            <p>Unit rows include round-average shrine and title buffs when configured. Direct Shrine and Gem effects are shown separately.</p>
          </details>}
        </section>

        {summary}
      </div>

      <aside className="calculator-sidebar right-sidebar">
        {modifiers}
        <CreepStatsCard scenario={scenario} rounded={calculatorSettings.roundStatsRounded !== false} />
        <UnitRecipeCostCard result={ingredients} />
      </aside>
    </div>
  );
}
