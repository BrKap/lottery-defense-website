import {energyWithRefill} from './energyRefill';
import { add, mul, div } from './fixedPoint';
import { isAbilityEnabled } from './abilitySettings';
import hiddenAbilityModels from '../../data/euna/calculator/hiddenAbilityModels235.json';

const frenzy = {
  name: 'Frenzy',
  fields: {AttackSpeedMultiplier: '1.5'},
  duration: 1,
  energyCost: 0,
  cooldown: 30,
};

export const SELF_BUFFS = {
  ...Object.fromEntries(hiddenAbilityModels.selfBuffs.map(({unitId,command,name,duration,energyCost,baseEnergyRegen,cooldown,attackSpeedMultiplier})=>[
    unitId,{id:`${unitId}:${command}`,name,duration,energyCost,baseEnergyRegen,cooldown,
      fields:{AttackSpeedMultiplier:attackSpeedMultiplier}},
  ])),
  hydralisk: { ...frenzy, id:'hydralisk:HydraliskFrenzy', baseEnergyRegen:0 },
  tyrannozor: { ...frenzy, id:'tyrannozor:HydraliskFrenzy', baseEnergyRegen:10 },
  'super-space-starship': { id:'super-space-starship:SuperStimpackNova', behaviorId:'SuperStimNova', name:'Super Stimpack', duration:15, energyCost:0, baseEnergyRegen:0, cooldown:25 },
  'void-ray': { id:'void-ray:VoidRaySwarmDamageBoost', behaviorId:'VoidRaySwarmDamageBoost', name:'Prismatic Alignment', duration:10, energyCost:400, baseEnergyRegen:10, cooldown:0 },
};
// SC2_FIXED_4096: energy regeneration and world-time conversion use fixed
// helpers. This sustained average assumes automatic recasts whenever energy
// and cooldown allow. Initial energy, scan delays and interruptions are
// excluded. A self-buff's uptime is independent of the number of its owners.
export function selfBuffPlan(unitId, modifiers, settings = {}, godOfTimeFactor = 1) {
  const model=SELF_BUFFS[unitId];
  if (!model) return null;
  const localEnergyRegen=Math.max(0,add(model.baseEnergyRegen,modifiers.energyRegenBonus));
  const timeScale=div(modifiers.timeScale,godOfTimeFactor);
  const worldEnergyRegen=energyWithRefill(mul(localEnergyRegen,timeScale),modifiers);
  const duration=timeScale>0 ? div(model.duration,timeScale) : 0;
  const energyInterval=model.energyCost>0 ? worldEnergyRegen>0 ? model.energyCost/worldEnergyRegen : Infinity : 0;
  const interval=timeScale>0 ? Math.max(energyInterval,div(model.cooldown,timeScale)) : Infinity;
  const enabled=isAbilityEnabled(settings,model.id);
  return {...model,enabled,localEnergyRegen,worldEnergyRegen,duration,interval,
    uptime:enabled && Number.isFinite(interval) && interval>0 ? Math.max(0,Math.min(1,duration/interval)) : 0};
}
