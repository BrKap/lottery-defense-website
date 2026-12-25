// Applied levels are outputs. A manual change updates baseInvestments.
// Exclude only navigation and display preferences from the search inputs.
export function optimizerFingerprintForState(value, casual) {
  const {autoOptimize, ...optimizer} = value.optimizerSettings;
  return JSON.stringify({
    casual, preset:value.presetLibrary?.activeId, optimizer,
    settings:value.calculatorSettings, base:value.baseInvestments,
    units:value.units, jewels:value.jewels, runes:value.runeLoadouts,
    buffs:value.buffState, sandbox:value.sandboxState, additionalRune:value.additionalRuneState,
    resources:value.resourceSettings,
  });
}

// Termination interrupts synchronous WASM. The generation also rejects
// queued messages, even if an edit changes back to the original value.
export function createOptimizerSession() {
  let worker = null;
  let generation = 0;
  let timer, activity;
  function watch(page,notify) {
    activity=new AbortController();
    for (const event of ['pointerdown','keydown','input','scroll','visibilitychange']) {
      page.addEventListener(event,notify,{capture:true,passive:true,signal:activity.signal});
    }
  }
  function cancel() {
    generation++;
    clearTimeout(timer);
    activity?.abort();
    activity=undefined;
    worker?.terminate();
    worker = null;
  }
  return {
    cancel,
    delay(start,page) {
      cancel();
      const id = generation;
      let lastInput=performance.now();
      if (page) watch(page,()=>{lastInput=performance.now();});
      timer = setTimeout(()=>{ if (generation===id) start(performance.now()-lastInput); },1500);
    },
    start(next, page) {
      cancel();
      worker = next;
      const id = generation;
      if (page) {
        watch(page,()=>next.postMessage({type:'activity',runId:id,hidden:page.hidden}));
      }
      return {id, current:()=>id===generation && worker===next};
    },
  };
}
