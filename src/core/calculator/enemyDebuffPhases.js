import amplifiers from '../../data/euna/calculator/enemyAmplifierModels.json';
import flowerMist from '../../data/euna/calculator/flowerMistModel.json';
import warp from '../../data/euna/calculator/hologramWarpModel.json';
import supports from '../../data/euna/calculator/supportAbilityModels.json';
import {catalogFixed} from './statStacking';
import {toNumber} from './fixedPoint';

export const SHRINE_CORRUPTION_RESPONSE={id:'shrine-corruption',fraction:'1.7'};
export const ENEMY_DEBUFF_MODELS=[...amplifiers,...Object.values(supports),flowerMist,warp,SHRINE_CORRUPTION_RESPONSE];
// SC2_FIXED_4096: each active fraction enters separately on the fixed
// grid. Uptime and overlap weights are analytical independent probabilities.
// Native responses multiply in observed application order. The calculator
// uses this stable order for the average because exact application order
// changes as debuffs land. Equal-source duplicates share one capped behavior.
export function enemyDebuffPhases(debuffs={}, alwaysActiveId=null) {
 // The no-debuff comparison also excludes guaranteed self-applied responses.
 if (debuffs === null) return [{weight:1,factors:[]}];
 const retained=debuffs.corrosiveAcid;
 let phases=retained?.length
   ? retained.map(({weight,corrosiveStacks})=>({weight,factors:[],corrosiveStacks}))
   : [{weight:1,factors:[]}];
 for(const model of ENEMY_DEBUFF_MODELS) {
  const uptime=model.id===alwaysActiveId ? 1 : Math.max(0,Math.min(1,Number(debuffs[model.id]?.uptime)||0));
  if(!(uptime>0))continue;
  const armorLoss=model.armorLoss ? toNumber(catalogFixed(model.armorLoss)) : 0;
  const factor=armorLoss ? 1 : toNumber(catalogFixed(model.fraction));
  const activeEffect=armorLoss
   ? phase=>({...phase,armorLoss})
   : phase=>({...phase,factors:[...phase.factors,factor]});
  phases=phases.flatMap(phase=>[
   ...(uptime<1 ? [{...phase,weight:phase.weight*(1-uptime)}] : []),
   activeEffect({...phase,weight:phase.weight*uptime}),
  ]);
 }
 return phases;
}
