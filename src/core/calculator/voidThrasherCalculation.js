import {primaryActivity,energyCast} from './abilityActivity';
import models from '../../data/euna/calculator/voidThrasherModels.json';
const model=models[0];
export const DEFAULT_VOID_MISSILE_CAST_FLOOR=model.defaultCastFloorSeconds;
// SC2_FIXED_4096: clock and regeneration resolve with fixed helpers before the
// continuous energy interval. The saved .5-second native-observed floor and
// ordinary loss percentage are statistical averages, not native timer laws.
export const voidMissileTiming=energyCast(model,'voidMissile');
export const voidMissilePrimaryActivity=primaryActivity(model,voidMissileTiming,'ordinaryLossPercent');
