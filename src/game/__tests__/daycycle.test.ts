import { describe, expect, it } from 'vitest';
import { advanceDayHour, DAY_RATE_DEFAULT, migrateDayRate, normalizeDayRate } from '../daycycle';

describe('day and night cycle', () => {
  it('recovers a stopped or invalid saved day rate', () => {
    expect(normalizeDayRate(0)).toBe(DAY_RATE_DEFAULT);
    expect(normalizeDayRate(Number.NaN)).toBe(DAY_RATE_DEFAULT);
    expect(normalizeDayRate(-1)).toBe(DAY_RATE_DEFAULT);
  });

  it('migrates the old default speed once but preserves newer preferences', () => {
    expect(migrateDayRate(1, true)).toBe(DAY_RATE_DEFAULT);
    expect(migrateDayRate(1, false)).toBe(1);
  });

  it('keeps the day rate within the supported range', () => {
    expect(normalizeDayRate(0.1)).toBe(0.25);
    expect(normalizeDayRate(2)).toBe(2);
    expect(normalizeDayRate(99)).toBe(4);
  });

  it('advances at the selected rate without freezing at midnight', () => {
    expect(advanceDayHour(9, 22.5, 4)).toBe(10);
    expect(advanceDayHour(23.75, 22.5, 4)).toBe(24.75);
  });
});
