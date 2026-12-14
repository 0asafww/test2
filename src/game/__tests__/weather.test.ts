import { describe, expect, it } from 'vitest';
import { weatherFogAmount, weatherFogFar } from '../weather';

describe('weather fog recovery', () => {
  it('returns to the configured visibility when precipitation clears', () => {
    expect(weatherFogFar(1100, 800, false, 0)).toBe(800);
  });

  it('dims visibility in rain and snow, less strongly near water', () => {
    const clear = weatherFogFar(1100, 1100, false, 0);
    const rain = weatherFogFar(1100, 1100, false, weatherFogAmount(1, false));
    const coastalRain = weatherFogFar(1100, 1100, false, weatherFogAmount(1, true));
    const snow = weatherFogFar(1100, 1100, true, weatherFogAmount(1, false));
    expect(rain).toBeLessThan(clear);
    expect(coastalRain).toBeGreaterThan(rain);
    expect(snow).toBeGreaterThan(rain);
    expect(weatherFogAmount(0, false)).toBe(0);
  });
});
