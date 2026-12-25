import {add, div, mul} from './fixedPoint';

// SC2_FIXED_4096: six additive race tracks and independent skill research.
// Race level 20 is the calculator's baseline. The map updates skill research
// from the player's rune and SP pool, excluding per-unit damage behaviors.
export function artifactNovaGrade(model, profile) {
  const research = model.artifactResearch;
  const stats = profile.combatStats?.stats ?? {};
  const raceLevels = research.raceStats.map(key => Number(stats[key] ?? 0));
  const skillDamage = profile.sources
    ? add(profile.sources.runes?.stats?.skillDamage ?? 0, profile.sources.spUpgrades?.stats?.skillDamage ?? 0)
    : Number(stats.skillDamage ?? 0);
  if (raceLevels.some(level => !Number.isInteger(level) || level < 0) || !Number.isFinite(skillDamage)) return null;
  const grade = raceLevels.reduce((total, level) => total + Math.min(21, 20 + level), 0);
  const skillLevel = Math.min(research.skillLevelCap, Math.max(0, Math.floor(div(skillDamage, research.skillDamagePerLevel))));
  const gradedBase = add(add(model.baseDamage, mul(grade, Number(research.raceDamagePerLevel))), skillLevel);
  return {grade, gradedBase, skillLevel};
}
