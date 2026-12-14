export const DAY_RATE_DEFAULT = 4;
export const DAY_RATE_MIN = 0.25;
export const DAY_RATE_MAX = 4;
export const NEW_GAME_START_HOUR = 9;

export function normalizeDayRate(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return DAY_RATE_DEFAULT;
  return Math.max(DAY_RATE_MIN, Math.min(DAY_RATE_MAX, value));
}

/** One game hour takes 90 real seconds at 1×; keep the clock continuous for calendar-based systems. */
export function advanceDayHour(hour: number, dt: number, rate: unknown): number {
  const current = Number.isFinite(hour) ? hour : NEW_GAME_START_HOUR;
  const elapsed = Number.isFinite(dt) ? Math.max(0, dt) : 0;
  return current + (elapsed / 90) * normalizeDayRate(rate);
}


export function migrateDayRate(value: unknown, legacy: boolean): number {
  return legacy && value === 1 ? DAY_RATE_DEFAULT : normalizeDayRate(value);
}
