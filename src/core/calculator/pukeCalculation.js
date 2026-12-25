import models from '../../data/euna/calculator/pukeModels.json';
import {catalogFixed} from './statStacking';
import {fixedMultiply,toNumber} from './fixedPoint';
import {isAbilityEnabled} from './abilitySettings';
const model=models[0];
// SC2_FIXED_4096: channel period/count multiply on the native fixed grid.
// Fraction of available attack time is a wide sustained-average assumption,
// not a native attack-count fit. The parent clock scales channel and cooldown
// together; its cancellation does not transfer a clock to the damage child.
export const DEFAULT_PUKE_CHANNEL_PERCENT=100*toNumber(fixedMultiply(catalogFixed(model.channelPeriods),catalogFixed(model.channelPeriod)))/model.minimumLocalInterval;
export function pukePrimaryActivity(unit,settings) {
 if(unit.unitId!==model.unitId)return null;
 const percent=unit.pukeChannelPercent ?? DEFAULT_PUKE_CHANNEL_PERCENT;
 if(!Number.isFinite(percent)||percent<0||percent>100)return {valid:false};
 const enabled=isAbilityEnabled(settings,model.id),loss=enabled ? percent/100 : 0;
 return {valid:true,abilityId:model.id,name:model.name,enabled,channelPercent:percent,
  activeFraction:1-loss,lossFraction:loss,defaultChannelPercent:DEFAULT_PUKE_CHANNEL_PERCENT};
}
