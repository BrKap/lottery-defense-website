import {fromDecimal,toNumber} from './fixedPoint.js';

// SC2_FIXED_4096: CC is half the integer Galaxy roll threshold. CD adds
// a fixed script literal to the critical scalar. Physical AD and AS use
// catalog behaviors; their Status values use the unmodified merge amounts.
export const MERGE_BUFFS=[
  {unitId:'amon',name:'Amon',statKey:'attackDamage',amounts:[30,40,45],
    behaviorIds:['DamageDouble222224','DamageDouble2222242','DamageDouble22222422']},
  {unitId:'spec-ops-nova',name:'Special Ops Nova',statKey:'attackSpeed',amounts:[15,20,22.5],
    behaviorIds:['VileAcidSlowEffectsLevel1222222','VileAcidSlowEffectsLevel12222222','VileAcidSlowEffectsLevel122222222']},
  {unitId:'xelnaga-kerrigan',name:'Xel’Naga Kerrigan',statKey:'critChance',amounts:[10,13.5,15]},
  {unitId:'terra-tron',name:'Terra-Tron',statKey:'critChance',amounts:[10,13.5,15]},
  {unitId:'spear-of-adun',name:'Spear of Adun',statKey:'critDamage',amounts:[30,40,45]},
  {unitId:'overmind',name:'Overmind',statKey:'critDamage',amounts:[30,40,45]},
];
export const MERGE_BUFF_CHOICES=[['auto','Auto'],['on','On'],['off','Off']];

export function resolveMergeBuffs(units,buffs) {
  const tier=buffs.superBuff ? 1 : buffs.superBuffPlus ? 2 : 0;
  const placed=new Set(units.filter(unit=>Number(unit.count)>0).map(unit=>unit.unitId));
  return MERGE_BUFFS.flatMap(({unitId,statKey,amounts,behaviorIds})=>{
    const choice=buffs.mergeBuffs?.[unitId];
    if (choice!=='on' && (choice==='off' || !placed.has(unitId))) return [];
    const amount=amounts[tier];
    return [{unitId,statKey,amount,statusAmount:behaviorIds ? amounts[0] : amount,
      behaviorId:behaviorIds?.[tier],
      criticalFraction:statKey==='critDamage' ? toNumber(fromDecimal(amount/100,'nearest-half-away')) : 0}];
  });
}
