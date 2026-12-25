import access from '../../data/euna/calculator/unitUpgradeAccess.json';
import hidden235 from '../../data/euna/calculator/hiddenUnits235.json';

const hiddenAccess=Object.fromEntries(hidden235.units.map(unit=>[unit.id,unit.upgradeAccess]));

export function unitUpgradeAccess(unit) {
 const id=unit.unitId ?? unit.id;
 return access.units[id] ?? hiddenAccess[id] ?? null;
}
// The NA 23.5 equip trigger rejects Structure and Robotic targets for every jewel.
const jewelExcludedUnits=new Set(['artifact','auto-turret']);

export function canReceiveJewel(unit) {
 return !jewelExcludedUnits.has(unit.unitId ?? unit.id);
}

export function canReceiveTanzanite(unit) {
 return Boolean(unitUpgradeAccess(unit)) && canReceiveJewel(unit);
}

export function hasTanzaniteTransfer(unit,jewels=[]) {
 return Boolean(unit.jewel && unit.jewel!=='none' && canReceiveTanzanite(unit) &&
  Array.isArray(jewels) && jewels.some(jewel=>jewel?.entryId===unit.jewel && jewel.typeId==='tanzanite'));
}

// SC2_FIXED_4096: native Armor uses an integer DamageDouble243 stack count.
export function usesWholeArmor(unit,jewels) {
 const access=unitUpgradeAccess(unit);
 return Boolean(access?.armor || access?.inheritedArmor || hasTanzaniteTransfer(unit,jewels));
}

// SC2_FIXED_4096: this gate selects integer zero for unavailable engine sources.
// It does not quantize or change the existing eligible-upgrade formulas. Keep
// saved inputs intact so users can review them; calculators use this projection.
export function applyUnitUpgradeAccess(unit,jewels) {
 const allowed=unitUpgradeAccess(unit);
 if(!allowed) return unit;
 const transferred=hasTanzaniteTransfer(unit,jewels);
 return {...unit,level:allowed.level ? unit.level : 0,
  armor:allowed.armor || allowed.inheritedArmor || transferred ? unit.armor : 0,
  lb:allowed.lb || transferred ? unit.lb : 0,
  upgradeMasterStacks:allowed.armor && !transferred ? unit.upgradeMasterStacks : 0};
}
