import {DEFAULT_SHADOW_FURY_CAST_FLOOR} from './shadowFuryCalculation';
import {DEFAULT_LIGHTNING_DASH_CAST_FLOOR} from './lightningDashCalculation';
import {DEFAULT_CONSUME_DNA_LOSS} from './consumeDnaCalculation';
import {DEFAULT_VOID_MISSILE_CAST_FLOOR} from './voidThrasherCalculation';
import {DEFAULT_QUANTUM_CAST_FLOOR} from './quantumRayCalculation';
import {DEFAULT_TERRA_CAST_OVERHEAD} from './terraTentacleCalculation';
import {DEFAULT_PUKE_CHANNEL_PERCENT} from './pukeCalculation';
import {supportsPromotion} from './promotionCalculation';
export function createUnitEntry(unit) {
  return {
    entryId: crypto.randomUUID(), // MUST be unique

    unitId: unit.id,
    name: unit.name,
    race: unit.race,
    weapon: unit.weapon,

    count: 1,
    rank: unit.personalUpgrades===false ? 'D' : 'B',
    level: 0,
    armor: unit.upgradeAccess?.inheritedArmor?.minimumAtMerge ?? 0,
    lb: 0,
    jewel: 'none',
    abilityMode: 'default',
    autocastEfficiencyPercent: null,
    secondarySplash: {},
    splashTargets: [],
    splashMode: 'auto',
    rangedTimePercent: 100,
    locustAttackUptimePercent: 100,
    broodlingAttackUptimePercent: 100,
    cannonAttackUptimePercent: 100,
    shadowFuryAvailabilityPercent: 0,
    shadowFuryCastFloorLocalSeconds: DEFAULT_SHADOW_FURY_CAST_FLOOR,
    shadowFuryOrdinaryLossPercent: null,
    chargeCastsPerRound: 0,
    chargeOrdinaryLossPercent: 0,
    lightningDashCastFloorSeconds: DEFAULT_LIGHTNING_DASH_CAST_FLOOR,
    lightningDashOrdinaryLossPercent: 0,
    voidMissileCastFloorSeconds: DEFAULT_VOID_MISSILE_CAST_FLOOR,
    voidMissileOrdinaryLossPercent: 0,
    consumeDnaOrdinaryLossPercent: DEFAULT_CONSUME_DNA_LOSS,
    quantumCastFloorSeconds: DEFAULT_QUANTUM_CAST_FLOOR,
    quantumChannelPercent: null,
    terraCastOverheadSeconds: DEFAULT_TERRA_CAST_OVERHEAD,
    terraChannelPercent: null,
    pukeChannelPercent: DEFAULT_PUKE_CHANNEL_PERCENT,
    overmindStacks: 0,
    upgradeMasterStacks: 0,
    ...(supportsPromotion(unit.id) ? {promotionKills:0} : {}),
    servitorBasicRank: null,

    baseDamage: unit.baseDamage ?? 0,
    attackSpeed: unit.attackSpeed ?? 0,
    attacks: unit.attacks ?? 0,
    defensePen: unit.defensePen ?? 0,
  };
}
