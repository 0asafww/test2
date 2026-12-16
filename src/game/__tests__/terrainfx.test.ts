import { describe, it, expect } from 'vitest';
import { srgbHex, srgbToLinear, mixRgb, valueNoise, fbm, createNoiseTexture } from '../terrainfx';
import { GFX_PRESETS } from '../gfxpresets';

describe('terrainfx', () => {
  it('converts sRGB to linear correctly', () => {
    expect(srgbToLinear(0)).toBe(0);
    expect(srgbToLinear(1)).toBeCloseTo(1, 6);
    expect(srgbToLinear(0.5)).toBeCloseTo(0.214, 3);
    const g = srgbHex(0x3f9a2b);
    expect(g[1]).toBeGreaterThan(g[0] * 2);
    expect(g[1]).toBeLessThan(0.35);
  });

  it('mixes colors and clamps t', () => {
    expect(mixRgb([0, 0, 0], [1, 1, 1], 2)).toEqual([1, 1, 1]);
    expect(mixRgb([0, 0, 0], [1, 1, 1], -1)).toEqual([0, 0, 0]);
    expect(mixRgb([0, 0, 0], [1, 1, 1], 0.5)).toEqual([0.5, 0.5, 0.5]);
  });

  it('value noise is smooth, bounded and deterministic', () => {
    let maxStep = 0;
    for (let i = 0; i < 400; i++) {
      const a = fbm(i * 0.01, 3.3, 5), b = fbm((i + 1) * 0.01, 3.3, 5);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(1);
      maxStep = Math.max(maxStep, Math.abs(a - b));
    }
    expect(maxStep).toBeLessThan(0.05);
    expect(valueNoise(12.3, 4.5, 2)).toBe(valueNoise(12.3, 4.5, 2));
  });

  it('noise texture tiles seamlessly and uses the full range', () => {
    const t = createNoiseTexture(64);
    const d = t.image.data as Uint8Array;
    for (let c = 0; c < 4; c++) {
      let lo = 255, hi = 0;
      for (let i = c; i < d.length; i += 4) { lo = Math.min(lo, d[i]); hi = Math.max(hi, d[i]); }
      expect(lo).toBeLessThan(5);
      expect(hi).toBeGreaterThan(250);
    }
    const edge = (x0: number, y0: number, x1: number, y1: number) => Math.abs(d[(y0 * 64 + x0) * 4] - d[(y1 * 64 + x1) * 4]);
    let worst = 0;
    for (let i = 0; i < 64; i++) worst = Math.max(worst, edge(63, i, 0, i), edge(i, 63, i, 0));
    expect(worst).toBeLessThan(60);
  });

  it('presets keep cost ordered across the four tiers', () => {
    const { lowest, low, medium, high } = GFX_PRESETS;
    expect(lowest.smaa).toBe(false);
    expect(low.smaa && medium.smaa && high.smaa).toBe(true);
    expect(lowest.dpr).toBeLessThanOrEqual(low.dpr);
    expect(low.dpr).toBeLessThanOrEqual(medium.dpr);
    expect(medium.dpr).toBeLessThanOrEqual(high.dpr);
    expect(lowest.scale).toBeGreaterThanOrEqual(0.75);
    expect([lowest.fx, low.fx, medium.fx, high.fx]).toEqual([0, 0, 1, 2]);
    expect(lowest.detail).toBeLessThan(low.detail);
    expect(low.detail).toBeLessThan(medium.detail);
    expect(medium.detail).toBeLessThan(high.detail);
  });
});
