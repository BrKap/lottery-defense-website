// SC2_FIXED_4096: these are analytical delivery probabilities, not catalog
// damage multipliers. Apply once to attack starts before the shared DPS kernel.
// NA 23.5 WaveLab RELIABILITY.md: seven controlled speeds, three seeds.
// Median first-creep path speed for tracks lasting at least ten game seconds.
// The Final T7: 5.03, 7.99. Hall of Fame T12: 5.96, 6.25, 7.25, 8.27.
import {deliveryRate} from './damageKernel.js';

export function measuredHallWave(scenario,settings) {
  const e=scenario?.enemy;
  return scenario?.mode==='Classic' && e?.doubleTime && !e.fasterMode &&
    e.wave>=270 && e.wave<=300 && settings?.difficulty==='Hall of Fame' && Number(settings.torment)===12;
}
const measuredKinds=new Map([['spec-ops-nova',1],['spear-of-adun',2],['alexander',3],['devourer',4],['guardian',5]]);
const fits = new Map([
  ['spec-ops-nova', [6.6596, 6.5]],
  ['alexander', [5.3839, 4]],
  ['devourer', [19.2837, 1.5]],
  ['amon', [161.6892, 1.75]],
  ['xelnaga-kerrigan', [31.6717, 3.25]],
  ['hybridlope', [24.7133, 3.25]],
  ['hologram-nemesis', [46.7712, 2.5]],
]);

// Guardian recovered hits at higher speeds. Interpolate the measured points
// instead of forcing its delivery into a decreasing curve.
const guardian = [[0,.986],[1.34,.986],[2.54,.924],[5.36,.695],[6.87,.786],[8.29,.93],[10.69,.951]];
function guardianRetention(speed) {
  for (let i=1;i<guardian.length;i++) {
    const [x,y]=guardian[i], [prev,rate]=guardian[i-1];
    if (speed<=x) return rate+(y-rate)*(speed-prev)/(x-prev);
  }
  return guardian.at(-1)[1];
}

export function weaponRetention(id,scenario,settings,army=0) {
  const enemy=scenario?.enemy;
  if (scenario?.mode!=='Classic' || !enemy?.doubleTime || enemy.fasterMode ||
      !(enemy.wave>=270 && enemy.wave<=300)) return 1;
  const hof=settings?.difficulty==='Hall of Fame' && Number(settings.torment)===12;
  const final=settings?.difficulty==='The Final' && Number(settings.torment)===7;
  if (!hof && !final) return 1;
  // Seeker Missile is Raven's primary. Only the HOF moving control had zero
  // delivered hits despite successful casts. Do not change its cast interval.
  if (id==='raven' && hof && enemy.wave===290 && (scenario.enemyTimeScale ?? 1)===1) return 0;
  const speed=Math.min(10.69,(hof ? 6.75 : 6.51)*(scenario.enemyTimeScale ?? 1));
  const fit=fits.get(id);
  const normal=id==='guardian' ? guardianRetention(speed) : fit ? 1/(1+(speed/fit[0])**fit[1]) : 1;
  const kind=measuredKinds.get(id);
  return hof && kind ? deliveryRate(kind,normal,army,scenario.enemyTimeScale ?? 1) : normal;
}
