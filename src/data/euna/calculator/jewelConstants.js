import metadata from './jewelMetadata.json';
import { getJewelImage } from '../images/imageImporter';
const options = values => values.map(value => ({ value: String(value), label: String(value) }));
export const JEWEL_STAT_OPTIONS = {
  finalDamage: options([0,1,2,3,4,5]), acceleration: options([0,2,4,6,8,10]),
  attackSpeed: options([0,5,10,15,20,25]), attackDamage: options([0,10,20,30,40,50]),
  cooldown: options([0,10,20,30,40,50]), skillDamage: options([0,10,20,30,40,50]),
};
export const JEWEL_UPGRADE_OPTIONS = options([0,1,2,3,4,5]);
export const LAPIS_AD_OPTIONS = [
  { value: 'auto', label: 'Calculate from equipped round' },
  ...options(Array.from({ length: 21 }, (_, stacks) => stacks * 10)),
];
export const JEWEL_EDITABLE_ROWS = [
  { key: 'finalDamage', label: 'Final Damage' }, { key: 'acceleration', label: 'Accel' },
  { key: 'attackSpeed', label: 'Atk Spd' }, { key: 'attackDamage', label: 'Atk Dmg' },
  { key: 'cooldown', label: 'Cooldown' }, { key: 'skillDamage', label: 'Skill Dmg' },
];
// Data contracts only. Combat code applies conditional innate effects.
const definitions = [
  ['Emerald', { finalDamage: 30 }, '+30% total damage if equipped at Limit Break 5+', { minimumLb: 5 }],
  ['Topaz', { attackSpeed: 15 }, '+15 AS'],
  ['Garnet', { attackDamage: 200, attackSpeed: -30 }, '+200 AD, -30 AS'],
  ['Jet', { finalDamage: 20 }, 'Both units receive base rolls. One also receives +20% total damage and jewel enhancement.'], ['Ruby', { attackDamage: 150 }, '+150 AD'],
  ['Sapphire', { acceleration: 85 }, 'Temporary ×1.85 unit acceleration'],
  ['Aquamarine', {}, 'Effective rank RXD', { effectiveRank: 'RXD' }],
  ['Fluorite', { finalDamage: 20 }, '−80% melee, ranged and splash damage for 30 minutes, then +20%'], ['Bloodstone', { finalDamage: 20 }, '+20 FD'],
  ['Amethyst', { acceleration: 25 }, '+25 acceleration'], ['Pearl', { attackDamage: 100 }, '+100 AD'],
  ['Chrysoberyl', {}, 'All base rolls are fixed at their maximum'], ['Hyacinth', { attackDamage: 150 }, '+150 AD'],
  ['Diamond', {}, 'Standard rolls'], ['Agate', { acceleration: 9 }, '×1.09 acceleration for up to three surviving units. The equip risk per unit is 0% with one selection, 5% with two, or 15% with three.'],
  ['Lapis', {}, '+10% physical attack damage per stack, up to 20 stacks'],
  ['Spinel', { acceleration: 30 }, '×1.3 unit acceleration after 20 minutes'], ['Olivine', {}, '+6 FD per upgrade'],
  ['Heliodor', { attackDamage: 200 }, '+200% physical attack damage at 20 stacks'], ['Padparadscha', { finalDamage: 33 }, '+33% melee, ranged and splash damage after the lock ends'],
  ['Peridot', {}, 'Cloak detection'], ['Opal', {}, 'Jewel use allowance +3'],
  ['Turquoise', {}, 'Golden Raptor kills triple the EXP Jackpot chance'],
  ['Tanzanite', {}, 'Swaps enhancement and Limit Break values between two units'],
  ['Rubellite', { finalDamage: 25, acceleration: 24.5 }, '+25% total damage and x1.245 acceleration'],
  ['Square', {}, 'Standard rolls'],
];
export const JEWEL_TYPES = definitions.map(([name, innateStats, innateLabel, condition = {}]) => ({
  id: name.toLowerCase(), typeId: name.toLowerCase(), name, innateStats, innateLabel, condition,
  ...metadata[name.toLowerCase()], icon: getJewelImage(name), legendary: name !== 'Square', upgradeFd: name === 'Square' ? 0 : name === 'Olivine' ? 6 : 2,
  canUpgrade: name !== 'Square',
  ...(name === 'Chrysoberyl' && {
    fixedRolls: Object.fromEntries(Object.entries(JEWEL_STAT_OPTIONS).map(([key, values]) => [key, values.at(-1).value])),
  }),
}));
export const LEGENDARY_JEWELS = JEWEL_TYPES.filter(j => j.legendary);
export const NORMAL_JEWEL_DEFAULT = {
  typeId: 'square', name: 'Square', icon: '', legendary: false, available: true,
  mythicEnabled: false, mythicTargets: '1', emeraldActivation: 'auto', mythicSapphireExpired: false, mythicRaptorKills: '0', jewelUpgrade: '0', finalDamage: '0', acceleration: '0', attackSpeed: '0',
  attackDamage: '0', cooldown: '0', skillDamage: '0', innateAd: 'auto', lapisEquipRound: '1',
  heliodorEquipRound: '1', heliodorStacks: 'auto',
};
