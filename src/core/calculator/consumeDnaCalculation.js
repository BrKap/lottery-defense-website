import models from '../../data/euna/calculator/consumeDnaModels.json';
import {isAbilityEnabled} from './abilitySettings';
const model=models[0];
export const DEFAULT_CONSUME_DNA_LOSS=model.defaultOrdinaryLossPercent;
// SC2_FIXED_4096: no engine hit arithmetic here. This editable wide attack-time
// mean approximates paired native hit loss; it is not a fixed channel timer.
export function consumeDnaPrimaryActivity(unit,settings,groundUnavailable=0) {
 if(unit.unitId!==model.unitId)return null;
 const percent=unit.consumeDnaOrdinaryLossPercent ?? DEFAULT_CONSUME_DNA_LOSS;
 if(!Number.isFinite(percent)||percent<0||percent>100)return {valid:false};
 const enabled=isAbilityEnabled(settings,model.id),loss=enabled ? percent/100*(1-groundUnavailable) : 0;
 return {valid:true,abilityId:model.id,name:model.name,enabled,channelPercent:percent,activeFraction:1-loss,lossFraction:loss,defaultChannelPercent:DEFAULT_CONSUME_DNA_LOSS};
}
