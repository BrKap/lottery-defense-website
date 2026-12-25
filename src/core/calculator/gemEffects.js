import { behavior } from './statStacking';
import { hasShieldMasterGem, PRIMARY_ENEMY_ROLLS, selectedPrimaryEnemyRoll } from './buffOptions';
import { isAbilityEnabled } from './abilitySettings';
import { q, add, mul, div } from './fixedPoint.js';
import {FASTER_MODE_FACTOR,resolveWaveSpeed} from '../../data/euna/calculator/waveTiming.js';
// SC2_FIXED_4096: integer bank counts and @sa counts; native behavior application
// is handled by statSources. Source: MapScript 23.4 lines 22627–22641,
// 22803–22825, 22900–22920. Non-stat gems remain explicit saved selections.
export function resolveGemBuffs(input = {}) {
  const buffs = { ...input }, selected=id=>input.gems?.[String(id)] === true;
  for (const [id,flag] of Object.entries({11:'powerBanker',43:'powerBankerPlus',26:'superBuff',47:'superBuffPlus',51:'critGem'})) if (Object.hasOwn(input.gems??{},id)) buffs[flag]=selected(id);
  if (Object.hasOwn(input.gems??{},'10') || Object.hasOwn(input.gems??{},'45') || Object.hasOwn(input.gems??{},'69')) buffs.sdGem='none';
  if (selected(43)) { buffs.powerBankerPlus=true; buffs.powerBanker=false; }
  else if(selected(11)) buffs.powerBanker=true;
  if(selected(47)) { buffs.superBuffPlus=true; buffs.superBuff=false; }
  else if(selected(26)) buffs.superBuff=true;
  if(selected(45)||selected(69)) buffs.sdGem='SD+';
  else if(selected(10)) buffs.sdGem='SD';
  buffs.shieldMaster=hasShieldMasterGem(input);
  return buffs;
}
export function gemStatBonuses(buffs, settings) {
  const selected=id=>buffs.gems?.[String(id)] === true;
  const starter=selected(8) ? (Number(settings.xp)<20000 ? 10 : 5) : 0;
  const artiforce=(selected(71)?15:selected(48)?10:selected(27)?5:0)*Math.max(0,Math.min(15,Math.floor(Number(buffs.artifactSales)||0)));
  const minerals=Math.max(0,Number(buffs.bankMinerals) || 0);
  const banker= buffs.powerBankerPlus ? Math.min(60,Math.floor(div(minerals,15))) : buffs.powerBanker ? Math.min(50,Math.floor(div(minerals,20))) : 0;
  return {starter,artiforce,banker};
}

const shieldMasterCounter = { id:'shield-master-gem', gemId:'54', name:'Shield Master Gem · Power of Fury',
  behaviorId:'DamageDouble222223', description:'Automatically adds 40% attack damage for a short time when eligible Super Shield rolls with Shield Master equipped.' };
export const COUNTER_GEM_SPELLS = [
  { id:'silence-gem', gemId:'9', choice:'silence', name:'Silence Gem counter', behaviorId:'DamageDouble2222232', description:'Adds 25% attack speed after successfully countering Sealed.' },
  { id:'shield-off-gem', gemId:'23', choice:'shieldOff', name:'Shield Off Gem counter', behaviorId:'DamageDouble222223', description:'Adds 40% attack damage after successfully countering Invulnerability.' },
  shieldMasterCounter,
];
function manualCounterBlockReason(scenario, settings, buffs, spell) {
  // MapScript 32681, 32706–32890. Model the chosen primary roll, without
  // weighting random chances. Cosmos can clear that roll without replacing it.
  const round=scenario.enemy?.round;
  const eligible=scenario.mode==='ToC' ? round>=15 : round>1 && scenario.difficulty?.damageInflicted<=60;
  if (!eligible) return 'This wave cannot roll the selected counter.';
  const primaryRoll = selectedPrimaryEnemyRoll(buffs);
  const hallOfFame = scenario.mode !== 'ToC' && settings.difficulty === 'Hall of Fame';
  if (primaryRoll === 'superShield' || (primaryRoll === 'rampage' && !hallOfFame))
    return `This estimate uses the ${PRIMARY_ENEMY_ROLLS[primaryRoll]} roll.`;
  if (spell.choice==='shieldOff' && hallOfFame)
    return 'Hall of Fame does not roll the primary Invulnerability counter.';
  if (spell.choice==='silence' && scenario.mode!=='ToC' && round>=299 && round<=301)
    return 'This end wave replaces the Sealed roll with Super Shield.';
  return null;
}

// SC2_FIXED_4096: 23.4 MapScript 4264–4315, 31239–31258. Native
// fixed expression order and positive RoundI; no SD scaling. Uptime is an
// analytical average for one explicitly confirmed successful counter spell.
export function calculateCounterGemPlan(scenario, settings, buffs = {}) {
  // NA 23.5 MapScript 32910–32913 uses Shield Off's Fury helper for
  // Shield Master as well. The chosen Super Shield phase is a primary roll.
  const automaticShieldMaster = scenario.superShieldFactor < 1 && hasShieldMasterGem(buffs);
  const spell = automaticShieldMaster ? shieldMasterCounter
    : COUNTER_GEM_SPELLS.find(row=>row.choice && row.choice===buffs.gemCounterProc);
  let iterations=q(50);
  const {doubleTime,fasterMode}=resolveWaveSpeed(settings.tocMode ? 'ToC' : settings.gameMode,settings);
  if (doubleTime) iterations=mul(div(iterations,5),3);
  if (fasterMode) iterations=mul(iterations,FASTER_MODE_FACTOR);
  const duration=mul(Math.floor(add(iterations,0.5)),0.5);
  const blockReason=spell?.choice ? manualCounterBlockReason(scenario,settings,buffs,spell) : null;
  const enabled=Boolean(spell && !blockReason && (automaticShieldMaster || buffs.gems?.[spell.gemId]===true) && isAbilityEnabled(settings,spell.id));
  const seconds=scenario.enemy?.seconds;
  const weight=enabled && seconds>0 ? Math.min(1,duration/seconds) : 0;
  return {id:spell?.id??null,enabled,duration,weight,blockReason,applications:weight>0 ? [behavior(spell.behaviorId,1,spell.name)] : []};
}
