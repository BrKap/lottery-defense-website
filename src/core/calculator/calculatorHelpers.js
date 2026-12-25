export const DEFAULT_PRIMARY_UPTIME_PERCENT = 85;

export function primaryUptimeFraction(settings) {
  const requested=Number(settings.primaryUptimePercent ?? DEFAULT_PRIMARY_UPTIME_PERCENT);
  return Math.max(0,Math.min(100,Number.isFinite(requested) ? requested : DEFAULT_PRIMARY_UPTIME_PERCENT))/100;
}

export function isTowerOfChallenge(settings = {}) {
  return settings.tocMode === true || settings.gameMode === 'ToC';
}

export function formatNumber(num) {
  return num;
}

const combatNumberFormatter = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
export function formatCombatNumber(value) {
  return Number.isFinite(value) ? combatNumberFormatter.format(value) : 'Unavailable';
}

export function toNumber(value) {
  const num = Number(value);
  return isNaN(num) ? 0 : num;
}
