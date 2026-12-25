import { STAT_KEYS, CURRENCY } from "./mainConstants";

const slugifyUpgradeId = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const createLinearValueModel = ({ base = 0, perLevel = 0 } = {}) => ({
  type: 'linear',
  base,
  perLevel,
});

const createLinearCostModel = ({ base = 100, perLevel = 10 } = {}) => ({
  type: 'linear',
  base,
  perLevel,
});

const createTableCostModel = (values = []) => ({
  type: 'table',
  values,
});

const createTieredLinearModel = (tiers = []) => ({
  type: 'tiered-linear',
  tiers,
});

const createUpgrade = ({
  id,
  name,
  maxInvestments = 10,
  currency = CURRENCY.SP,
  statKey = null,
  valueModel = createLinearValueModel(),
  costModel = createLinearCostModel(),
} = {}) => ({
  id: id ?? slugifyUpgradeId(name),
  name,
  maxInvestments,
  currency,
  statKey,
  valueModel,
  costModel,
});

const createGroup = ({ id, label, currency = CURRENCY.SP, upgrades = [] }) => ({
  id,
  label,
  currency,
  upgrades: upgrades.map((upgrade) => ({
    ...upgrade,
    currency: upgrade.currency ?? currency,
  })),
});

/*
  Notes:
  - Use valueModel for the stat gain itself.
  - Use costModel for the upgrade price.
  - Most upgrades can stay linear.
  - Special upgrades can use table or tiered-linear models.
  - Known prices are per-purchase prices. Unverified prices are explicitly unavailable.
*/

// SC2_FIXED_4096: declarative inputs only. Costs are integer currency
// and the existing stat resolver quantizes gains when applying them.
const price = (base, perLevel) => createLinearCostModel({ base, perLevel });
const linear = currency => (name, maxInvestments, statKey, perLevel, costModel) =>
  createUpgrade({ name, maxInvestments, currency, statKey, costModel,
    valueModel: createLinearValueModel({ perLevel }) });
const sp = linear(CURRENCY.SP);
const ep = linear(CURRENCY.EP);

// Purchasable utility upgrades with no modeled stat gain.
const utility = (name, maxInvestments, costModel, currency = CURRENCY.SP) =>
  createUpgrade({ name, maxInvestments, currency, statKey: STAT_KEYS.OTHER, costModel });

export const UPGRADE_GROUPS = [
  createGroup({
    id: 'rookie',
    label: 'Rookie',
    currency: CURRENCY.SP,
    upgrades: [
      createUpgrade({ id: 'exchange', name: 'Exchange +', maxInvestments: 20,
        statKey: STAT_KEYS.OTHER, valueModel: createLinearValueModel(), costModel: { type: 'unavailable' } }),
      sp('Atk Dmg I', 5, STAT_KEYS.ATTACK_DAMAGE, 3, price(50, 40)),
      sp('Atk Spd I', 5, STAT_KEYS.ATTACK_SPEED, 3, price(50, 40)),
      sp('Skl Dmg', 5, STAT_KEYS.SKILL_DAMAGE, 5, price(50, 40)),
    ],
  }),

  createGroup({
    id: 'beginner',
    label: 'Beginner',
    currency: CURRENCY.SP,
    upgrades: [
      createUpgrade({ id: 'life', name: 'Life +', maxInvestments: 10,
        statKey: STAT_KEYS.OTHER, valueModel: createLinearValueModel(), costModel: { type: 'unavailable' } }),
      sp('Crit Chance I', 10, STAT_KEYS.CRIT_CHANCE, 1, price(100, 75)),
      utility('Mvmt Spd', 3, price(150, 75)),
      utility('Atk Range', 5, price(100, 75)),
      utility('Mineral +', 4, price(150, 75)),
      utility('Gas +', 8, price(75, 75)),
    ],
  }),

  createGroup({
    id: 'amateur',
    label: 'Amateur',
    currency: CURRENCY.SP,
    upgrades: [
      sp('Atk Dmg II', 15, STAT_KEYS.ATTACK_DAMAGE, 2, price(100, 70)),
      createUpgrade({
        name: 'Atk Spd II',
        statKey: STAT_KEYS.ATTACK_SPEED,
        maxInvestments: 15,
        valueModel: createLinearValueModel({ base: 0, perLevel:1.5 }),
        costModel: createLinearCostModel({ base: 100, perLevel: 70 }),
      }),
      sp('Skl Dmg II', 15, STAT_KEYS.SKILL_DAMAGE, 4, price(100, 70)),
      utility('Gas Rev', 4, price(350, 175)),
      createUpgrade({
        name: 'Unit XP+',
        statKey: STAT_KEYS.OTHER,
        maxInvestments: 10,
        valueModel: createLinearValueModel({ base: 0, perLevel: 0}), /* Not implemented */
        costModel: createLinearCostModel({ base: 200, perLevel: 100 }),
      }),
      utility('Interest Rate', 10, price(200, 100)),
      createUpgrade({
        name: 'Max Upg',
        statKey: STAT_KEYS.OTHER,
        maxInvestments: 10,
        valueModel: createLinearValueModel({ base: 0, perLevel: 0} ), /* Not implemented */
        costModel: createLinearCostModel({ base: 350, perLevel: 300 }),
      }),
      utility('Sell Lotto', 15, price(150, 75)),
    ],
  }),

  createGroup({
    id: 'professional',
    label: 'Professional',
    currency: CURRENCY.SP,
    upgrades: [
      sp('Atk Dmg III', 150, STAT_KEYS.ATTACK_DAMAGE, 1, price(150, 75)),
      sp('Atk Spd III', 150, STAT_KEYS.ATTACK_SPEED, 0.5, price(150, 75)),
      sp('Skl Dmg III', 150, STAT_KEYS.SKILL_DAMAGE, 3, price(150, 75)),
      createUpgrade({
        name: 'Basic Rank',
        statKey: STAT_KEYS.BASIC_RANK,
        maxInvestments: 4,
        valueModel: createLinearValueModel({ perLevel: 1 }),
        costModel: createLinearCostModel({ base: 300, perLevel: 300 }),
      }),
      utility('Upg Rev I+', 5, price(300, 350)),
      utility('Upg Rev II+', 3, price(700, 550)),
      utility('Rank Rev', 5, price(350, 350)),
      utility('Card Rev', 5, price(350, 350)),
    ],
  }),

  createGroup({
    id: 'expert',
    label: 'Expert',
    currency: CURRENCY.SP,
    upgrades: [
      sp('Crit Chance II', 150, STAT_KEYS.CRIT_CHANCE, 0.5, price(200, 75)),
      utility('Mvmt Spd II', 3, price(400, 150)),
      sp('Crit Dmg I', 125, STAT_KEYS.CRIT_DAMAGE, 2.49, price(200, 90)),
      createUpgrade({
        name: 'Multi Crit I',
        statKey: STAT_KEYS.MULTI_CRIT,
        maxInvestments: 25,
        valueModel: createLinearValueModel({ base: 0, perLevel: 1 }),
        costModel: createTableCostModel([350, 700, 1400, 2800, 5600, 11200, 22400, 44800, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 50000, 100000, 100000, 100000, 100000, 100000]),
      }),
      utility('Unit Lottery Lotto', 70, price(100, 40)),
      utility('Gas Lottery Lotto', 70, price(100, 40)),
      utility('Bank Lotto', 70, price(100, 75)),
      utility('Horse XP', 20, price(200, 100)),
    ],
  }),

  createGroup({
    id: 'master',
    label: 'Master',
    currency: CURRENCY.SP,
    upgrades: [
      utility('Atk Range II', 1, price(2000, 100)),
      sp('Armor Reduct', 1, STAT_KEYS.ARMOR_REDUCTION, 15, price(400, 0)),
      utility('Lottery Rev', 15, price(750, 350)),
      sp('Cooldown', 20, STAT_KEYS.COOLDOWN, 5, price(400, 200)),
      utility('Mineral Lotto', 120, price(200, 75)),
      utility('Gas Lotto', 120, price(200, 75)),
      utility('XP Limit', 30, price(350, 350)),
      utility('XP Lotto', 50, price(200, 100)),
    ],
  }),

  createGroup({
    id: 'divine',
    label: 'Divine',
    currency: CURRENCY.SP,
    upgrades: [
      sp('Team Atk Dmg', 27, STAT_KEYS.ATTACK_DAMAGE, 1, price(700, 150)),
      sp('Team Atk Spd', 27, STAT_KEYS.ATTACK_SPEED, 1, price(700, 150)),
      sp('Team Crit Chance', 27, STAT_KEYS.CRIT_CHANCE, 0.5, price(700, 150)),
      utility('Team Exchange', 20, price(700, 150)),
      utility('Max Energy', 50, price(150, 75)),
      sp('SP Bank', 250, STAT_KEYS.SP_BANK, 1, price(10000, 50)),
      utility('Kill Energy', 50, price(200, 100)),
      utility('Kill Exp', 100, price(200, 100)),
    ],
  }),

  createGroup({
    id: 'the-one',
    label: 'The One',
    currency: CURRENCY.SP,
    upgrades: [
      sp('Final Dmg', 100, STAT_KEYS.FINAL_DAMAGE, 0.2485, price(1500, 750)),
      createUpgrade({
        name: 'Atk Dmg IV',
        statKey: STAT_KEYS.ATTACK_DAMAGE,
        maxInvestments: 200,
        valueModel: createLinearValueModel({ base: 0, perLevel: 1 }),
        costModel: createTieredLinearModel([
          { start: 0, end: 149, base: 750, perLevel: 350 },
          { start: 150, end: 200, base: 53250, perLevel: 0 },
        ]),
      }),
      createUpgrade({
        name: 'Atk Spd IV',
        statKey: STAT_KEYS.ATTACK_SPEED,
        maxInvestments: 200,
        valueModel: createLinearValueModel({ base: 0, perLevel: 0.5 }),
        costModel: createTieredLinearModel([
          { start: 0, end: 149, base: 750, perLevel: 350 },
          { start: 150, end: 200, base: 53250, perLevel: 0 },
        ]),
      }),
      createUpgrade({
        name: 'Crit Chance III',
        statKey: STAT_KEYS.CRIT_CHANCE,
        maxInvestments: 250,
        valueModel: createLinearValueModel({ base: 0, perLevel: 0.5 }),
        costModel: createTieredLinearModel([
          { start: 0, end: 149, base: 750, perLevel: 500 },
          { start: 150, end: 250, base: 75750, perLevel: 0 },
        ]),
      }),
      utility('Dbl Upg', 50, price(400, 400)),
      utility('Rank Rev II', 5, price(4000, 4000)),
      utility('SXD Rev', 10, price(2000, 2000)),
      sp('Accel', 150, STAT_KEYS.ACCELERATION, 0, price(1300, 750)),
    ],
  }),

  createGroup({
    id: 'the-one-ii',
    label: 'The One II',
    currency: CURRENCY.SP,
    upgrades: [
      sp('MT Dmg', 150, STAT_KEYS.MULTI_TARGET_DAMAGE, 1, price(600, 300)),
      sp('MT Chance', 150, STAT_KEYS.MULTI_TARGET_CHANCE, 1, price(800, 400)),
      sp('MT Multi Crit', 200, STAT_KEYS.MULTI_TARGET_MULTI_CRIT, 1, price(1200, 600)),
      sp('Crit Dmg II', 200, STAT_KEYS.CRIT_DAMAGE, 1.4891, price(1200, 600)),
      createUpgrade({
        name: 'Multi Crit II',
        statKey: STAT_KEYS.MULTI_CRIT,
        maxInvestments: 15,
        valueModel: createLinearValueModel({ base: 0, perLevel: 1 }),
        costModel: createTableCostModel([75000, 75000, 75000, 75000, 75000, 225000, 225000, 225000, 225000, 225000, 675000, 675000, 675000, 675000, 675000]),
      }),
      utility('Rune Upg', 20, price(2500, 2500)),
      utility('XP Limit II', 5, price(25000, 25000)),
      utility('Kill XP II', 100, price(900, 450)),
    ],
  }),

  createGroup({
    id: 'ep',
    label: 'EP',
    currency: CURRENCY.EP,
    upgrades: [
      createUpgrade({
        name: 'Atk Dmg (E)',
        currency: CURRENCY.EP,
        statKey: STAT_KEYS.ATTACK_DAMAGE,
        maxInvestments: 99,
        valueModel: createLinearValueModel({ base: 0, perLevel: 4 }),
        costModel: createTieredLinearModel([
          { start: 0, end: 13, base: 1, perLevel: 1 },
          { start: 14, end: 99, base: 100, perLevel: 0 },
        ]),
      }),
      ep('Atk Spd (E)', 14, STAT_KEYS.ATTACK_SPEED, 2, price(1, 1)),
      ep('Crit Chance (E)', 12, STAT_KEYS.CRIT_CHANCE, 1, price(1, 1)),
      ep('Crit Dmg (E)', 12, STAT_KEYS.CRIT_DAMAGE, 4, price(1, 1)),
      ep('Multi Crit (E)', 2, STAT_KEYS.MULTI_CRIT, 1, price(25, 0)),
      ep('Reduce Armor', 1, STAT_KEYS.ARMOR_REDUCTION, 10, price(25, 0)),
      ep('Mineral+', 10, STAT_KEYS.OTHER, 5, price(1, 1)),
      utility('Break Safety', 1, price(10, 0), CURRENCY.EP),
    ],
  }),

  createGroup({
    id: 'infinite',
    label: 'Infinite',
    currency: CURRENCY.SP,
    upgrades: [
      sp('Atk Dmg (Inf)', 500, STAT_KEYS.ATTACK_DAMAGE, 0.4, price(200, 600)),
      sp('Atk Spd (Inf)', 500, STAT_KEYS.ATTACK_SPEED, 0.2, price(200, 600)),
      sp('Crit Dmg (Inf)', 500, STAT_KEYS.CRIT_DAMAGE, 0.5, price(200, 600)),
      sp('Accel (Inf)', 500, STAT_KEYS.ACCELERATION, 0.000732, price(200, 600)),
      utility('XP Lotto', 250, price(400, 800)),
      utility('R.Stone Lotto', 250, price(400, 800)),
      utility('R.Stone Rev', 250, price(400, 800)),
      sp('Reduce Shield', 250, STAT_KEYS.SHIELD_REDUCTION, 0.05, price(400, 800)),
    ],
  }),
];

export const UPGRADE_GROUP_MAP = Object.fromEntries(
  UPGRADE_GROUPS.map((group) => [group.id, group])
);

export const UPGRADE_MAP = Object.fromEntries(
  UPGRADE_GROUPS.flatMap((group) =>
    group.upgrades.map((upgrade) => [upgrade.id, upgrade])
  )
);
