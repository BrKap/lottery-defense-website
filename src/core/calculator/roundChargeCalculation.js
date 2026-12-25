import models from '../../data/euna/calculator/alarakChargeModels.json';
import {div,toNumber} from './fixedPoint';
import {catalogFixed} from './statStacking';
import {isAbilityEnabled} from './abilitySettings';
// SC2_FIXED_4096: native cooldown and resolved clock retain fixed operands.
// Selected successful casts, round-duration ratios and attack loss are wide
// averages. A cooldown is only an upper bound, not automatic movement access.
export function roundChargeTiming(unit,model,time,seconds,groundTargetAvailable=true) {
 const requestedCasts=unit.chargeCastsPerRound ?? 0,lossPercent=unit.chargeOrdinaryLossPercent ?? 0;
 if(!Number.isFinite(requestedCasts)||requestedCasts<0||requestedCasts>1000||!Number.isFinite(lossPercent)||lossPercent<0||lossPercent>100)return {valid:false};
 if(requestedCasts>0&&(!Number.isFinite(seconds)||seconds<=0))return {valid:false};
 const cooldown=toNumber(catalogFixed(model.minimumLocalInterval));
 // The input already estimates successful automatic charges. Ground
 // availability only removes that estimate when the lane is fully Air.
 const interval=groundTargetAvailable&&requestedCasts>0&&time>0 ? Math.max(seconds/requestedCasts,cooldown/time) : Infinity;
 const expectedCasts=Number.isFinite(interval) ? seconds/interval : 0;
 return {valid:true,interval,requestedCasts,expectedCasts,roundSeconds:seconds,groundTargetAvailable,cooldownCapped:groundTargetAvailable&&expectedCasts<requestedCasts,ordinaryLossPercent:expectedCasts>0 ? lossPercent : 0};
}
export function roundChargePrimaryActivity(unit,settings,applied,godOfTimeFactor=1,seconds,groundTargetAvailable=true) {
 const model=models.find(m=>m.unitId===unit.unitId);if(!model)return null;
 const timing=roundChargeTiming(unit,model,div(applied.timeScale,godOfTimeFactor),seconds,groundTargetAvailable);
 if(!timing.valid)return timing;
 const enabled=isAbilityEnabled(settings,model.id),loss=enabled ? timing.ordinaryLossPercent/100 : 0;
 return {...timing,abilityId:model.id,name:model.name,enabled,activeFraction:1-loss,lossFraction:loss};
}
