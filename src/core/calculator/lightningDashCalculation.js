import {primaryActivity,energyCast} from './abilityActivity';
import models from '../../data/euna/calculator/lightningDashModels.json';
const model=models[0];
export const DEFAULT_LIGHTNING_DASH_CAST_FLOOR=model.defaultCastFloorSeconds;
// SC2_FIXED_4096: clock and regeneration resolve with fixed helpers before the
// continuous energy interval. The saved .5-second native-observed floor and
// ordinary loss percentage are statistical averages, not native timer laws.
// Hold Position permits casting. Paired windows showed 0 to 3.3% hit loss;
// default zero avoids inventing a channel lock absent in saturated controls.
export const lightningDashTiming=energyCast(model,'lightningDash');
export const lightningDashPrimaryActivity=primaryActivity(model,lightningDashTiming,'ordinaryLossPercent');
