import {createOptimizerPacing,usesAdaptivePacing,standardLimit,finalLimit} from './optimizerPacing.js';
// Register before the asynchronous WASM load so the first request is never lost.
const cancelled = new Set();
const pacing = new Map();

self.onmessage = async ({ data }) => {
  const { type, runId, payload } = data ?? {};
  if (type === 'activity') { pacing.get(runId)?.activity(data.hidden); return; }
  if (type === 'cancel') { cancelled.add(runId); pacing.get(runId)?.cancel(); return; }
  if (type !== 'optimize') return;
  cancelled.delete(runId);
  if (usesAdaptivePacing(payload)) {
    const clock=createOptimizerPacing(payload.performanceMode,{
      onWaiting:(waiting,threshold)=>self.postMessage({type:'idleWait',runId,waiting,threshold}),
    });
    clock.activity(data.hidden,data.idleElapsed);
    pacing.set(runId,clock);
  }
  try {
    const {optimizeAutomatically,optimizeUpgrades}=await import('./automaticUpgradeOptimizer');
    const search = data.automatic ? optimizeAutomatically : optimizeUpgrades;
    const manual=!data.automatic && pacing.has(runId);
    if (manual) await pacing.get(runId).begin('manual');
    if (cancelled.has(runId)) return;
    // A direct click runs the standard search immediately. Make that
    // result available before waiting for either extension.
    let pending,applied;
    const result = await search(manual ? {...payload,maxEvaluations:finalLimit} : payload, {
      background:pacing.get(runId),
      onStage: stage => self.postMessage({type:'stage',runId,stage}),
      onUpdate: result => self.postMessage({type:'upgrade',runId,result}),
      shouldCancel: () => cancelled.has(runId),
      onBest:manual ? plan=>{pending=plan;} : undefined,
      onProgress: progress => {
        if (pending && progress.evaluations>=standardLimit && !cancelled.has(runId)) {
          const armyDps=pending.finalScore.spellInclusiveDps;
          if (!applied || armyDps>=applied.armyDps) {
            applied={...pending,armyDps};
            self.postMessage({type:'upgrade',runId,result:applied});
          }
          pending=undefined;
        }
        self.postMessage({ type: 'progress', runId, progress });
      },
    });
    if (!cancelled.has(runId)) self.postMessage({ type: 'result', runId,
      result:applied && result.finalScore?.spellInclusiveDps<applied.armyDps ? applied : result });
  } catch (error) {
    self.postMessage({ type: 'error', runId, error: error instanceof Error ? error.message : String(error) });
  } finally {
    pacing.delete(runId);
    cancelled.delete(runId);
  }
};
