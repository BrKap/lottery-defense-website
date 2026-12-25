// Register before the asynchronous WASM load, including on a cold cache.
self.onmessage=async event=>{
  try {
    const [{calculateEunaRollingEstimate},{eunaVersionConfig}]=await Promise.all([
      import('./eunaRollingDps'),import('../../data/euna/index'),
    ]);
    if(event.data.build) event.data.build.config=eunaVersionConfig.calculator;
    self.postMessage(calculateEunaRollingEstimate(event.data));
  } catch(error) {
    self.postMessage({status:'unavailable',reason:'The carryover estimate could not be calculated.'});
  }
};
