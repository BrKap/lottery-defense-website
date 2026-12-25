import bombardment from './bombardmentModels.json';
import artifactNova from './artifactNovaModels.json';
import irradiate from './irradiateModels.json';
import psiStorm from './psiStormModels.json';
import purifierColossusFire from './purifierColossusFireModels.json';
import sweepTargetPlanes from './sweepTargetPlanes.json';
import lightningDash from './lightningDashModels.json';
import whirlwind from './talandarWhirlwindModels.json';
import puke from './pukeModels.json';
import ascendantOrb from './ascendantOrbModels.json';
import rangedAutocasts from './rangedAutocastModels.json';
import alarakWave from './alarakWaveModels.json';
import malashGlaive from './malashGlaiveModel.json';
import poisonNova from './poisonNovaModels.json';
import psionicLift from './psionicLiftModels.json';
import psiBlade from './psiBladeModels.json';
import purifierBeam from './purifierBeamModels.json';
import talLine from './talLineModels.json';
import teistlelopeShockwave from './teistlelopeShockwaveModels.json';
import phaseMine from './splashSpellModels.json';
import pulseGrenade from './pulseGrenadeModels.json';
import corruptionBomb from './corruptionBombModels.json';
import zeusRepel from './zeusRepelModels.json';
// Catalog models only; fixed arithmetic is applied by the secondary spell engine.
export default [
 malashGlaive,...bombardment,...artifactNova,...irradiate,...psiStorm,...purifierColossusFire.map(model=>({...model,...sweepTargetPlanes.secondary[model.id]})),...lightningDash,...whirlwind,...puke,...ascendantOrb,...rangedAutocasts,...alarakWave,...poisonNova,...psionicLift,...psiBlade,...purifierBeam,...talLine,...teistlelopeShockwave,...phaseMine,...corruptionBomb,...pulseGrenade,...zeusRepel];
