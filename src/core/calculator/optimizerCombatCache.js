// A search can yield between candidates. Only expose its private cache
// during a synchronous trial battle, never during final validation or UI work.
export let trialCache;
export function withTrialCache(cache, battle) {
  const prior=trialCache;
  trialCache=cache;
  try { return battle(); }
  finally { trialCache=prior; }
}
