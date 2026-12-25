import { canReceiveJewel, canReceiveTanzanite } from './unitUpgradeAccess';

function createEntryId(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

export function createLegendaryJewelsState(jewelConfig) {
  return (jewelConfig?.legendaryJewels ?? []).map((jewel) => ({
    ...(jewelConfig?.normalJewelDefault ?? {}),
    ...jewel,
    ...jewel.fixedRolls,
    entryId: createEntryId(jewel.id),
  }));
}

export function createNormalJewel(jewelConfig, typeId = 'square') {
  const type = jewelConfig?.jewelTypes?.find(jewel => jewel.id === typeId);
  return {
    ...(jewelConfig?.normalJewelDefault ?? {}),
    ...type,
    ...type?.fixedRolls,
    entryId: createEntryId('normal-jewel'),
  };
}

export function createInitialJewelsState(savedJewels = null, jewelConfig = null) {
  if (Array.isArray(savedJewels) && savedJewels.length > 0) {
    return savedJewels;
  }

  return createLegendaryJewelsState(jewelConfig);
}

export function updateJewelField(jewels, entryId, field, value) {
  return jewels.map((jewel) =>
    jewel.entryId !== entryId || Object.hasOwn(jewel.fixedRolls ?? {}, field)
      ? jewel
      : {
          ...jewel,
          [field]: value,
        }
  );
}

export function addNormalJewel(jewels, jewelConfig = null, typeId = 'square') {
  return [...jewels, createNormalJewel(jewelConfig, typeId)];
}

export function removeNormalJewel(jewels, entryId) {
  return jewels.filter((jewel) => jewel.entryId !== entryId || jewel.legendary);
}

export function splitJewelsByType(jewels) {
  const legendaryJewels = [];
  const normalJewels = [];

  jewels.forEach((jewel) => {
    if (jewel.legendary) {
      legendaryJewels.push(jewel);
      return;
    }

    normalJewels.push(jewel);
  });

  return {
    legendaryJewels,
    normalJewels,
  };
}

const jewelName = (jewel, type = jewel) => jewel.mythicEnabled && type.mythic ? type.mythic.name : (type.recipientLimit ? type.gameName : type.name);
const recipientLimit = (jewel, type = jewel) => {
  if (type.typeId === 'aquamarine' && jewel.mythicEnabled) return jewel.mythicTargets === '2' ? 2 : 1;
  return (jewel.mythicEnabled ? type.mythic?.recipientLimit : undefined) ?? type.recipientLimit ?? Infinity;
};

function recipientsByJewel(units, exceptEntryId) {
  const counts = new Map();
  for (const unit of units) {
    if ((exceptEntryId !== undefined && unit.entryId === exceptEntryId) || !unit.jewel || unit.jewel === 'none') continue;
    const count = Math.max(0, Number(unit.count) || 0);
    counts.set(unit.jewel, (counts.get(unit.jewel) ?? 0) + count);
  }
  return counts;
}

export function jewelAssignmentIssue(units, jewels, types = []) {
  const counts = recipientsByJewel(units);
  if (!counts.size) return null;
  for (const jewel of jewels) {
    if (!counts.has(jewel.entryId)) continue;
    const type = types.find(row => row.id === jewel.typeId);
    if (jewel.typeId==='tanzanite' && units.some(unit=>unit.jewel===jewel.entryId && Number(unit.count)>0 && !canReceiveTanzanite(unit))) {
      return 'Tanzanite of Judge requires non-Robotic, non-Structure recipients that can equip jewels.';
    }
    const excluded = units.find(unit => unit.jewel === jewel.entryId && Number(unit.count) > 0 && !canReceiveJewel(unit));
    if (excluded) return `${excluded.name ?? excluded.unitId} cannot equip jewels. Clear the assignment in Build Units.`;
    if (jewel.typeId === 'jet') {
      const recipients = units.filter(unit => unit.jewel === jewel.entryId && Number(unit.count) > 0);
      if (recipients.some(unit => Number(unit.count) !== 1)) {
        return 'Put each Mourning Jet recipient in its own one-unit Build Units entry.';
      }
      if (recipients.length === 2 && recipients.filter(unit => unit.jetReceivesInnate !== false).length !== 1) {
        return 'Select which Mourning Jet unit received the innate damage and jewel enhancement.';
      }
    }
    const limit = recipientLimit(jewel, type);
    if ((counts.get(jewel.entryId) ?? 0) > limit) {
      return `${jewelName(jewel, type)} can equip up to ${limit} ${limit === 1 ? 'unit' : 'units'}. Split stacked units into separate Build Units entries if only some receive the jewel.`;
    }
  }
  return null;
}

export function getEquippableJewels(jewels, selectedId = 'none', units = [], entry) {
  const otherRecipients = recipientsByJewel(units, entry?.entryId);
  const count = Number(entry?.count ?? 0);
  const eligible = !entry || canReceiveJewel(entry);
  const options = [{ value: 'none', label: 'None' }, ...jewels
    .filter(jewel => jewel.entryId === selectedId || (eligible && jewel.available !== false
      && (jewel.typeId!=='tanzanite' || !entry || canReceiveTanzanite(entry))
      && (otherRecipients.get(jewel.entryId) ?? 0) + count <= recipientLimit(jewel)))
    .map((jewel, i) => ({ value: jewel.entryId,
      label: `${jewelName(jewel)} (${i + 1})${!eligible ? ' — cannot equip' : jewel.available === false ? ' — equipped, hidden' : ''}` }))];
  if (!options.some(o => o.value === selectedId)) options.push({ value: selectedId, label: `Unresolved jewel: ${selectedId} — reassign` });
  return options;
}

export function removeJewelAndAssignments(state, entryId) {
  if (state.jewels.find(j => j.entryId === entryId)?.legendary) return state;
  return { ...state, jewels: removeNormalJewel(state.jewels, entryId),
    units: state.units.map(unit => unit.jewel === entryId ? { ...unit, jewel: 'none' } : unit) };
}
