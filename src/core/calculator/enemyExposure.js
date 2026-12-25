export function calculateExposure(scenario) {
  const { enemy, mode } = scenario;
  const lateClassic = mode === 'Classic' && enemy.round >= 200;
  // SC2_FIXED_4096: imported fixed timing and integer original spawn counts.
  // Lifetime/coverage formulas below remain analytical legacy estimates.
  const spawned = enemy.spawnedCount ?? enemy.count / (lateClassic ? 2 : 1);
  const tail = enemy.postSpawnSeconds ?? 27;
  const spawnSeconds = enemy.spawnSeconds ?? enemy.seconds - tail;
  const spawnRate = spawned / spawnSeconds;
  const killRate = spawned / enemy.seconds;
  const netAliveGrowth = spawnRate - killRate;
  // A truncated spawn window has no cleanup tail. Estimate each creep's
  // lifetime as half of its available window, averaged over actual releases.
  const finalWindow=enemy.timingModel==='hyper-final-cutoff';
  const meanRelease=(enemy.batches-1)*enemy.batchIntervalSeconds/2;
  const mobSeconds = finalWindow ? spawned*(enemy.seconds-meanRelease)/2 : ((netAliveGrowth + netAliveGrowth * spawnSeconds) / 2) * spawnSeconds + tail * spawned;
  const artifactLife = mobSeconds / spawned;
  const averageMobLife = artifactLife / (enemy.round >= 200 ? 2 : 1) - 1;
  return { spawned, spawnSeconds, spawnRate, killRate, netAliveGrowth, mobSeconds, artifactLife, averageMobLife, lateClassic };
}

// SC2_FIXED_4096: callers resolve the native duration first. The integral
// averages uniform remaining life and stays wide, like wave exposure.
export function expectedTargetContact(duration,lifetime) {
  const window=Math.min(duration,lifetime);
  return lifetime>0 ? window*(1-window/(2*lifetime)) : 0;
}
