import { resolveTitlePerks } from '../../../../core/calculator/titlePerks';
import { resolveGemBuffs } from '../../../../core/calculator/gemEffects';
import React from 'react';
import { SUPPORT_OPTIONS } from '../../../../core/calculator/supportCalculation';
import { useCalculatorConfig } from '../../../../core/calculator/CalculatorConfigContext';
import { InfoRow, MiniStat } from '../../../../components/common/Stats';
import { getSuperBuffGem, getRuneAffixOptions, PRIMARY_ENEMY_ROLLS, selectedPrimaryEnemyRoll } from '../../../../core/calculator/buffOptions';

function SelectValue({
  value,
  options,
  onChange,
  className = '',
}) {
  return (
    <select
      className={`rune-panel-select ${className}`.trim()}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {options.map((option) => {
        const normalized = typeof option === 'string'
          ? { value: option, label: option }
          : option;

        return (
          <option key={normalized.value} value={normalized.value} disabled={normalized.disabled}>
            {normalized.label}
          </option>
        );
      })}
    </select>
  );
}

function DisplayValue({ value, className = '', placeholder = '-' }) {
  const displayValue = value === undefined || value === null || value === ''
    ? placeholder
    : value;

  return (
    <div className={`rune-display-value ${className}`.trim()}>
      {displayValue}
    </div>
  );
}

function getRuneLayout(runeType, runeLayouts) {
  const normalizedType = (runeType || 'cosmos').toLowerCase();
  return runeLayouts[normalizedType] ?? runeLayouts.cosmos;
}

function getRuneIcon(runeType, runeIconByType) {
  const normalizedType = (runeType || 'cosmos').toLowerCase();
  return runeIconByType[normalizedType] ?? '';
}

function normalizeRuneData(runeData, createEmptyRuneData, runeSlots) {
  return {
    ...createEmptyRuneData(runeData?.slot ?? runeSlots[0]?.value),
    ...(runeData ?? {}),
  };
}

function RunePanelFrame({
  runeData,
  editable,
  onFieldChange,
  slotValue,
  onSlotChange,
  showSlotDropdown = true,
  variant = 'editor',
}) {
  const { calculator } = useCalculatorConfig();
  const {
    RUNE_AWAKENING_OPTIONS,
    RUNE_BONUS_FIFTEEN_OPTIONS,
    RUNE_BONUS_TEN_OPTIONS,
    RUNE_TRAN_OPTIONS,
    RUNE_ENCHANT_LEVEL_OPTIONS,
    RUNE_ENCHANT_ROWS,
    RUNE_ICON_BY_TYPE,
    RUNE_LAYOUTS,
    RUNE_LEVEL_OPTIONS,
    RUNE_RACE_UPGRADE_OPTIONS,
    RUNE_SLOTS,
    RUNE_TYPES,
    createEmptyRuneData,
    getRuneBaseOptions,
    getRunePinkOptions,
    getRuneYellowValue,
    getRuneEnchantDisplayValue,
  } = calculator;
  const normalizedRune = normalizeRuneData(runeData, createEmptyRuneData, RUNE_SLOTS);
  const runeType = (normalizedRune.runeType || 'cosmos').toLowerCase();
  const runeLayout = getRuneLayout(runeType, RUNE_LAYOUTS);
  const runeIcon = getRuneIcon(runeType, RUNE_ICON_BY_TYPE);

  const renderCell = (
    field,
    options,
    editableClassName = '',
    displayClassName = '',
    fallback = '-'
  ) => {
    if (editable) {
      return (
        <SelectValue
          value={normalizedRune[field]}
          options={field === 'runeBonusTen' ? getRuneAffixOptions(options, normalizedRune.runeBonusFifteen, normalizedRune[field]) : field === 'runeBonusFifteen' ? getRuneAffixOptions(options, normalizedRune.runeBonusTen, normalizedRune[field]) : options}
          onChange={(value) => onFieldChange(field, value)}
          className={editableClassName}
        />
      );
    }

    const value = normalizedRune[field];
    return (
      <DisplayValue
        value={value}
        className={displayClassName}
        placeholder={fallback}
      />
    );
  };

  return (
    <div className={`rune-panel-frame rune-panel-frame--${variant}`}>
      <div className="rune-panel-top">
        <div className="rune-slot-box">
          <span className="rune-slot-label">Slot</span>

          {showSlotDropdown ? (
            <SelectValue
              value={slotValue ?? normalizedRune.slot}
              options={RUNE_SLOTS}
              onChange={onSlotChange}
              className="rune-slot-select"
            />
          ) : (
            <div className="rune-slot-static">
              {RUNE_SLOTS.find((slot) => slot.value === (slotValue ?? normalizedRune.slot))?.label ?? '-'}
            </div>
          )}
        </div>

        <div className="rune-icon-box">
          <div className="rune-icon-shell">
            {runeIcon ? (
              <img src={runeIcon} alt={runeType} className="rune-icon-image" />
            ) : (
              <div className="rune-icon-fallback">{runeType}</div>
            )}
          </div>
        </div>
      </div>

      <div className="rune-meta-grid">
        <div className="rune-meta-cell">
          <span className="rune-meta-label">Rune Type</span>
          {editable ? (
            <SelectValue
              value={runeType}
              options={RUNE_TYPES}
              onChange={(value) => onFieldChange('runeType', value)}
              className="rune-white-select"
            />
          ) : (
            <DisplayValue value={runeType} className="rune-white-display" />
          )}
        </div>

        <div className="rune-meta-cell">
          <span className="rune-meta-label">Rune Lvl</span>
          {renderCell(
            'runeLevel',
            RUNE_LEVEL_OPTIONS,
            'rune-white-select',
            'rune-white-display'
          )}
        </div>

        <div className="rune-meta-cell">
          <span className="rune-meta-label">Awakening</span>
          {renderCell(
            'runeAwakening',
            RUNE_AWAKENING_OPTIONS,
            'rune-cyan-select',
            'rune-cyan-display'
          )}
        </div>
      </div>

      <div className="rune-primary-grid">
        {runeLayout.primaryRows.map((row) => (
          <div key={row.id} className="rune-stat-row">
            <div className="rune-stat-label">{row.label}</div>

            <div className="rune-stat-col">
              {renderCell(
                row.baseField,
                getRuneBaseOptions(row.statKey),
                'rune-white-select',
                'rune-white-display'
              )}
            </div>

            <div className="rune-stat-col rune-yellow-value">
              {row.hasLevelYellowBonus
                ? getRuneYellowValue(row.statKey, normalizedRune.runeLevel)
                : '-'}
            </div>

            <div className="rune-stat-col">
              {row.pinkEnabled && row.bonusField ? (
                renderCell(
                  row.bonusField,
                  getRunePinkOptions(row.statKey),
                  'rune-pink-select',
                  'rune-pink-display'
                )
              ) : (
                <span className="rune-empty-cell">-</span>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="rune-bonus-grid">
        <div className="rune-bonus-row">
          <div className="rune-bonus-label rune-green-text">Race Upgrade +1</div>
          {renderCell(
            'runeRaceUpgrade',
            RUNE_RACE_UPGRADE_OPTIONS,
            'rune-green-select',
            'rune-green-display'
          )}
        </div>

        <div className="rune-bonus-row">
          <div className="rune-bonus-label rune-yellow-text">+10 bonus</div>
          {renderCell(
            'runeBonusTen',
            RUNE_BONUS_TEN_OPTIONS,
            'rune-yellow-select',
            'rune-yellow-display'
          )}
        </div>

        <div className="rune-bonus-row">
          <div className="rune-bonus-label rune-yellow-text">+15 bonus</div>
          {renderCell(
            'runeBonusFifteen',
            RUNE_BONUS_FIFTEEN_OPTIONS,
            'rune-yellow-select',
            'rune-yellow-display'
          )}
        </div>

        <div className="rune-bonus-row">
          <div className="rune-bonus-label rune-yellow-text">@tran</div>
          {renderCell(
            'runeTran',
            RUNE_TRAN_OPTIONS,
            'rune-yellow-select',
            'rune-yellow-display'
          )}
        </div>
      </div>



      <div className="rune-enchant-section">
        <div className="rune-enchant-title">Enchant</div>

        {RUNE_ENCHANT_ROWS.map((row) => (
          <div key={row.id} className="rune-enchant-row">
            <div className="rune-enchant-label">{row.label}</div>

            <div className="rune-enchant-level">
              {renderCell(
                row.field,
                RUNE_ENCHANT_LEVEL_OPTIONS,
                'rune-pink-select',
                'rune-pink-display'
              )}
            </div>

            <div className="rune-enchant-value">
              {getRuneEnchantDisplayValue(row.valueKey, normalizedRune[row.field])}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function RuneSummaryCard({ settings, updateSetting, runeData }) {
  return (
    <section className="card sidebar-card rune-panel-card rune-panel-card--summary">
      <RunePanelFrame
        runeData={runeData}
        editable={false}
        slotValue={settings.runeSlot}
        onSlotChange={(value) => updateSetting('runeSlot', value)}
        showSlotDropdown={true}
        variant="summary"
      />
    </section>
  );
}

export function RuneEditorCard({ runeData, onFieldChange, slotDisplayValue }) {
  return (
    <article className="card rune-panel-card rune-panel-card--editor">
      <RunePanelFrame
        runeData={runeData}
        editable={true}
        onFieldChange={onFieldChange}
        slotValue={slotDisplayValue ?? runeData.slot}
        onSlotChange={() => {}}
        showSlotDropdown={false}
        variant="editor"
      />
    </article>
  );
}

export function BuffPreviewCard({ buffs = {}, tocMode = false, title, sandbox = {}, additionalRune = {} }) {
  buffs = resolveGemBuffs(buffs);
  const perks=resolveTitlePerks(title,buffs.titlePerks,{tocMode});
  return (
    <section className="card sidebar-card">
      <h3>Buff Preview</h3>
      <div className="sidebar-list-grid">
        <InfoRow label="Full Team Buff" value={tocMode ? 'Inactive in ToC' : buffs.teamBuffCount ?? 0} />
        <InfoRow label="Bless" value={`${perks.blessProviders} provider(s), +${perks.statusBlessAttackDamage} AD${perks.statusBlessAttackDamage!==perks.combatBlessAttackDamage ? ` in Status, +${perks.combatBlessAttackDamage} AD in combat` : ''}`} />
        <InfoRow label="SD Gem" value={buffs.sdGem ?? 'none'} />
        <InfoRow label="Solo Crit Gem" value={buffs.critGem ? 'On' : 'Off'} />
        <InfoRow label="Power Banker Gem" value={buffs.powerBanker ? 'On' : 'Off'} />
        <InfoRow label="Power Banker Gem +" value={buffs.powerBankerPlus ? 'On' : 'Off'} />
        <InfoRow label="Super Buff Gem" value={getSuperBuffGem(buffs) === 'standard' ? 'Super Buff' : getSuperBuffGem(buffs) === 'plus' ? 'Super Buff +' : 'None'} />
        <InfoRow label="Title specialties" value={perks.mode === 'all' ? 'All active' : perks.mode === 'strengthened' ? 'Strengthened choices' : 'Paired choices'} />
        <InfoRow label="Primary enemy roll" value={PRIMARY_ENEMY_ROLLS[selectedPrimaryEnemyRoll(buffs)]} />
        <InfoRow label="Shield Master" value={buffs.shieldMaster ? 'On' : 'Off'} />
        <InfoRow label="Sandbox" value={sandbox.enabled ? 'On' : 'Off'} />
        <InfoRow label="Additional Rune" value={additionalRune.enabled ? (additionalRune.method === 'manual' || !additionalRune.method ? 'Manual' : ({worst:'Worst stats',average:'Average stats',best:'Best stats',automatic:'Average stats'})[additionalRune.method] ?? 'Unsupported method') : 'Off'} />

        {SUPPORT_OPTIONS.filter(([key])=>!['corruption','godOfTime'].includes(key)).map(([key, label]) => <InfoRow key={key} label={label} value={buffs.supports?.[key] ?? 0} />)}
      </div>
    </section>
  );
}

export function BuildMetaCard({ units }) {
  return (
    <section className="card sidebar-card">
      <h3>Build Snapshot</h3>
      <div className="tag-list">
        {units.map((unit) => (
          <span className="tag-pill" key={unit.entryId}>
            {unit.name}
          </span>
        ))}
      </div>
    </section>
  );
}

export function CreepStatsCard({ scenario, rounded = true, basic=false }) {
  // SC2_FIXED_4096: optional display-only nearest-integer rounding. Scenario/data objects
  // retain their exact grid values; no formatted value feeds a calculation.
  const RoundStat = ({ label, value }) => <InfoRow label={label} value={rounded && typeof value === 'number' ? Math.round(value) : value} />;
  return (
    <section className="card sidebar-card">
      <h3>Enemy Creep Stats</h3>
      <div className="sidebar-list-grid creep-stats-grid">
        {scenario?.status === 'supported' ? <>
          <RoundStat label="HP" value={scenario.enemy.hp} />
          <RoundStat label="Shield" value={scenario.enemy.shield} />
          <RoundStat label="Armor" value={scenario.enemy.armor} />
          <RoundStat label="Shield Armor" value={scenario.enemy.shieldArmor} />
          {!basic && <>
          <RoundStat label="Original spawns" value={scenario.enemy.spawnedCount} />
          <RoundStat label="Full-clear kills" value={scenario.enemy.count} />
          <RoundStat label="Spawn batches" value={scenario.enemy.batches} />
          <RoundStat label="Batch spacing (game ms)" value={scenario.enemy.batchIntervalSeconds * 1000} />
          <RoundStat label="Spawn phase (game s)" value={scenario.enemy.spawnSeconds} />
          <RoundStat label="Post-spawn timer (game s)" value={scenario.enemy.postSpawnSeconds} />
          <RoundStat label="Estimated duration (game s)" value={scenario.enemy.seconds} />
          <RoundStat label="DT" value={scenario.enemy.doubleTime ? 'On' : 'Off'} />
          {scenario.enemy.fasterMode&&<RoundStat label="Faster Mode" value="On" />}
          {scenario.rollingMode && <RoundStat label="Creep penalty threshold" value={scenario.enemy.creepCap} />}
          </>}
          <RoundStat label="Reduced HP" value={scenario.reducedHP} />
          <RoundStat label="Reduced Shield" value={scenario.reducedShield} />
        </> : <p>Enemy statistics unavailable for this scenario.</p>}
      </div>
      {!basic && scenario?.status === 'supported' && <p>Ordinary wave waits use game-loop ticks. First-wave startup and full match event ordering remain approximate.</p>}
      {!basic && scenario?.status === 'supported' && <p>{rounded ? 'Stats are rounded for display; calculations retain full precision.' : 'Full precision stats are shown for testing.'}</p>}
    </section>
  );
}

export function UnitRecipeCostCard({ result }) {
  const recipeGroups = [
    {
      id: 'terran-bio',
      rows: [
        { label: 'Marine', value: 0, tone: 'blue' },
        { label: 'Ghost', value: 0, tone: 'blue' },
        { label: 'Marauder', value: 0, tone: 'blue' },
      ],
    },
    {
      id: 'terran-mech',
      rows: [
        { label: 'Goliath', value: 0, tone: 'blue' },
        { label: 'Diamond', value: 0, tone: 'blue' },
        { label: 'Tank', value: 0, tone: 'blue' },
      ],
    },
    {
      id: 'protoss',
      rows: [
        { label: 'Zealot', value: 0, tone: 'yellow' },
        { label: 'Templar', value: 0, tone: 'yellow' },
        { label: 'Archon', value: 0, tone: 'yellow' },
      ],
    },
    {
      id: 'protoss-advanced',
      rows: [
        { label: 'Sentry', value: 0, tone: 'orange' },
        { label: 'Stalker', value: 0, tone: 'orange' },
        { label: 'Immortal', value: 0, tone: 'orange' },
      ],
    },
    {
      id: 'zerg',
      rows: [
        { label: 'Roach', value: 0, tone: 'red' },
        { label: 'Lurker', value: 0, tone: 'red' },
        { label: 'Hydralisk', value: 0, tone: 'red' },
      ],
    },
  ];

  return (
    <section className="card sidebar-card">
      <h3>Unit Recipe Cost</h3>
      {result?.missing?.length > 0 && <p role="status">Recipes unavailable for {result.missing.map(item => item.name).join(', ')}.</p>}
      {result?.directRecipes?.length > 0 && <details>
        <summary>Hidden recipes</summary>
        <p>Counted separately.</p>
        <ul>{result.directRecipes.map(recipe => <li key={recipe.unitId}><strong>{recipe.name} × {recipe.count}</strong> — {recipe.text} per unit.</li>)}</ul>
      </details>}

      <div className="recipe-total-row">
        <span>Total ingredients</span>
        <strong>{result?.total ?? 0}</strong>
      </div>

      <div className="recipe-groups">
        {recipeGroups.map((group) => (
          <div key={group.id} className="recipe-group-box">
            {group.rows.map((row) => (
              <div key={row.label} className="recipe-row">
                <span className={`recipe-label ${row.tone}`}>{row.label}</span>
                <strong>{result?.ingredients[row.label.toLowerCase()] ?? 0}</strong>
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
