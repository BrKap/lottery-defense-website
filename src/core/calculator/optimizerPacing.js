// Scheduling only. The search prefix is identical at each idle threshold.
export const idleMs=8000;
export const finalIdleMs=30000;
export const standardLimit=3500;
export const idleLimit=7000;
export const finalLimit=10500;
export const atIdleBoundary=n=>n===standardLimit || n===idleLimit;
export const performanceModes={
  lightweight:'Lightweight',
  balanced:'Balanced',
  maximum:'Maximum',
};

export function usesAdaptivePacing(settings) {
  return settings.strategyId==='rust-hybrid' && settings.planningMode!=='schedule' &&
    settings.objectiveMode!=='general' && !settings.singleStep;
}

export function createOptimizerPacing(mode, {
  onWaiting=()=>{},
  now=()=>performance.now(),
  sleep,
}={}) {
  let activeAt=now(), hidden=false, wake, stopped=false;
  let stage, start, cost=0, quota, duration;
  const idle=()=>now()-activeAt>=idleMs;
  // Explicit cancellation also releases timers in worker clients that
  // don't terminate the worker. Hidden pages wait for a visibility event.
  async function rest(ms) {
    if (stopped) return;
    let timer;
    const signal=new Promise(resolve=>{wake=resolve;});
    try {
      if (ms===undefined) await signal;
      else if (sleep) await Promise.race([signal,sleep(ms)]);
      else {
        timer=setTimeout(wake,ms);
        await signal;
      }
    } finally {
      clearTimeout(timer);
      wake=undefined;
    }
  }
  function activity(isHidden=false,elapsed=0) {
    const changed=hidden!==isHidden;
    hidden=isHidden;
    activeAt=now()-elapsed;
    if (changed) wake?.();
  }
  function cancel() {
    stopped=true;
    wake?.();
  }
  async function begin(nextStage,evaluations=0) {
    stage=nextStage;
    const threshold=evaluations>=idleLimit ? finalIdleMs :
      evaluations>=standardLimit || (stage==='deep' && mode==='lightweight') ? idleMs : 0;
    const remaining=()=>threshold-(now()-activeAt);
    const wait=()=>!stopped && (hidden || remaining()>0);
    const waiting=wait();
    if (waiting) onWaiting(true,threshold);
    while (wait()) await rest(hidden ? undefined : Math.max(1,remaining()));
    if (stopped) return;
    if (waiting) onWaiting(false);
    // Learn the number of fresh trials that fit a slice. Replaying cached
    // decisions on resume must not consume the entire next slice.
    duration=mode==='maximum' ? 1000 : mode==='lightweight' ? (idle()?400:250) : idle()?800:350;
    quota=cost ? Math.max(1,Math.floor(duration/cost)) : 16;
    start=undefined;
  }
  function due(count) {
    const t=now();
    if (start===undefined) start=t;
    if (!count || (count<quota && t-start<duration)) return false;
    const sample=Math.max(.01,(t-start)/count);
    cost=cost ? .5*(cost+sample) : sample;
    return true;
  }
  async function pause(evaluations) {
    const delay=mode==='maximum' ? 0 : mode==='lightweight' ? (idle()?150:300)
      : idle()?30:Math.min(250,Math.round(50+cost*4));
    await rest(delay);
    await begin(stage,evaluations);
  }
  return {activity,begin,due,yield:pause,idle,cancel};
}
