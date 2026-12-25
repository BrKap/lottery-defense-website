import {add,ceilDiv,mul} from './fixedPoint';

import {ROLLING_REST_SECONDS} from '../../data/euna/calculator/waveTiming';

// SC2_FIXED_4096: selected-wave work and scheduled cycle duration use fixed
// helpers, and the incoming rate rounds upward to the grid. DPS comparisons
// are analytical percentages, not engine stats, clearance or cap-safety scores.
export function calculateRollingAverageReference(scenario,{primaryDps,spellInclusiveDps}={}) {
 if(scenario?.status!=='supported' || !scenario.rollingMode)return {status:'unavailable',incomingAverageDps:null,primaryPercent:null,spellPercent:null,reason:'Choose a supported Eternal or Hyper wave.'};
 const finalWindow=scenario.enemy.timingModel==='hyper-final-cutoff';
 const restSeconds=finalWindow ? 0 : ROLLING_REST_SECONDS;
 const cycleSeconds=add(scenario.enemy.seconds,restSeconds);
 const waveWork=mul(scenario.equivalentWorkPerKill,scenario.enemy.count);
 const incomingAverageDps=ceilDiv(waveWork,cycleSeconds);
 const compare=dps=>Number.isFinite(dps)&&dps>=0&&incomingAverageDps>0 ? dps/incomingAverageDps*100 : null;
 return {status:'supported',incomingAverageDps,cycleSeconds,restSeconds,finalWindow,waveWork,
  primaryPercent:compare(primaryDps),spellPercent:compare(spellInclusiveDps),
  assumption:finalWindow ? 'Incoming work before scheduled defeat divided by the final combat window. Existing creeps and cap checks are handled by the carryover estimate.' : 'Selected-wave full-clear work divided by scheduled combat and measured rollover time. Assumes this wave repeats with unchanged stats; no starting backlog, arrival bursts or creep-cap guarantee.'};
}
