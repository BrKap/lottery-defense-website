import {fromDecimal,mul,toNumber} from './fixedPoint';

// SC2_FIXED_4096: NA 23.5 MapScript 34490–34526, UnitData LifeRegenRate
// and round 20 LifeRegenRateCreep. Round 1 inherits the measured Zergling rate.
const rates = [
  ...Array(19).fill('0.2734'),'0.5',
  '0.6015','0.6992','0.8007','0.8984','1','1','1','1','1','1.5',
  '1.6015','1.8007','2','2.3007','2.5','2.8984','3.1992','3.5','4','4',
].map(value=>toNumber(fromDecimal(value,'nearest-half-away')));

// SC2_FIXED_4096: convert one actively healing creep to the overview's
// equivalent scale. The scale and elapsed world time are analytical means.
// This sensitivity does not assume every living enemy is wounded.
export function regenerationReference(scenario) {
  if (scenario?.status!=='supported' || scenario.mode==='ToC' || !(scenario.reducedHP>0)) return null;
  const round=scenario.enemy.round;
  const rate=rates[round-1];
  if (!rate || !(scenario.enemyTimeScale>0)) return null;
  const hpPerSecond=mul(rate,scenario.enemyTimeScale);
  return {hpPerSecond,terrainOnly:round===20,
    delaySeconds:round>=20 && round<=30 ? 3/scenario.enemyTimeScale : 0,
    equivalentDps:hpPerSecond/(scenario.baselineMitigation*scenario.scenarioFactor)};
}
