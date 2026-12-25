import { div } from './fixedPoint.js';

export const ADDITIONAL_RUNE_METHODS = [
  { id: 'manual', label: 'Choose rune slot' },
  { id: 'worst', label: 'Assume worst stats' },
  { id: 'average', label: 'Assume average stats' },
  { id: 'best', label: 'Assume best stats' },
];
const keys = ['attackDamage','attackSpeed','skillDamage','critDamage','critChance','acceleration','finalDamage'];
// SC2_FIXED_4096: MapScript 23.4 gf_64A91309 (lines 3063–3077):
// RoundI(fixed / 3.0), followed by awakening AD 2/5/9/14/40.
// Integer rolls cannot reach a half tie when divided by three. Enchants, rune
// affixes and awakening's equipped-rune base duplication are not copied.
const third = value => Math.floor(div(Math.max(0,Number(value)||0),3) + 0.5);
export function additionalStatsForRune(rune) {
  const stats = Object.fromEntries(keys.map(key => [key,0]));
  if (!rune || !(Number(rune.attackDamageBase)>0)) return stats;
  const level = Math.max(0,Math.min(15,Number(rune.runeLevel)||0));
  const type = String(rune.runeType).toLowerCase();
  stats.attackDamage = third(Number(rune.attackDamageBase)+level);
  stats.attackSpeed = third(Number(rune.attackSpeedBase)+level);
  // gv_F47F01E0 stores twice displayed CC; Status multiplies it by .5
  // (MapScript:26328). Keep this calculator's displayed-percent contract.
  stats.critChance = third(Number(rune.critChanceBase)+level);
  if (['master','ultimate','final','winner'].includes(type)) stats.skillDamage = third(rune.skillDamageBase);
  if (['chaos','cosmos'].includes(type)) stats.critDamage = third(rune.critDamageBase);
  if (type === 'cosmos') stats.acceleration = third(rune.accelerationBase);
  if (type === 'chaos') stats.finalDamage = third(rune.finalDamageBase);
  stats.attackDamage += ({ A:2, B:5, C:9, D:14, E:40 })[level===15 ? rune.runeAwakening : 'None'] ?? 0;
  return stats;
}
export function resolveAdditionalRune(input, runes, activeSlot) {
  const method = input.method === 'automatic' ? 'average' : input.method;
  const eligible = runes.filter(r => /^slot-[1-5]$/.test(r.slot) && r.slot !== activeSlot);
  if (method === 'manual') {
    const rune = eligible.find(r => r.slot === input.slot);
    return rune ? { stats:additionalStatsForRune(rune), slots:[rune.slot] } : { unavailable:true, reason:'Choose an additional rune slot other than the equipped slot.' };
  }
  if (!['worst','average','best'].includes(method) || !eligible.length) return { unavailable:true, reason:'No eligible rune slots.' };
  const rows=eligible.map(additionalStatsForRune);
  // Average is an expected stat profile; extrema are per-stat envelopes and may
  // combine different slots. Engine modifiers are resolved separately below.
  const stats=Object.fromEntries(keys.map(key => [key,method==='average' ? rows.reduce((sum,row)=>sum+row[key],0)/rows.length : Math[method==='worst'?'min':'max'](...rows.map(row=>row[key]))]));
  return { stats, slots:eligible.map(r=>r.slot), ...(method==='average' ? { alternatives:rows } : {}) };
}
