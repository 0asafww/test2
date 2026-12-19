import { describe, expect, it } from 'vitest';
import { WM } from '../worldmap';
import { buildTrails } from '../trails';

const CHUNK = 200;
const env = (x0: number, z0: number, seed: number) => ({
  x0, z0, size: CHUNK, seed, roads: WM.roads,
  isWater: (x: number, z: number) => WM.map.isWater(x, z),
  slopeAt: (x: number, z: number) => WM.map.slopeAt(x, z),
  blocked: () => false,
});

describe('trails', () => {
  const all: { x: number; z: number }[][] = [];
  const half = WM.map.half;
  for (let cj = 0; cj < 12; cj++) for (let ci = 0; ci < 12; ci++) {
    const x0 = -half + ci * CHUNK, z0 = -half + cj * CHUNK;
    if (Math.abs(x0 + CHUNK / 2) > 900 || Math.abs(z0 + CHUNK / 2) > 900) continue;
    all.push(...buildTrails(env(x0, z0, ci * 7331 + cj * 197 + 5)));
  }

  it('produces paths in open country', () => {
    expect(all.length).toBeGreaterThan(8);
  });

  it('never enters a road corridor, water or a deck', () => {
    for (const t of all) for (const p of t) {
      const pr = WM.roads.profileAt(p.x, p.z, 24);
      if (pr) expect(pr.d).toBeGreaterThan(pr.edge + 1.5);
      expect(WM.map.isWater(p.x, p.z)).toBe(false);
      expect(WM.roads.deckAt(p.x, p.z)).toBeNull();
    }
  });

  it('is deterministic per chunk', () => {
    const a = buildTrails(env(-half + 3 * CHUNK, -half + 4 * CHUNK, 99));
    const b = buildTrails(env(-half + 3 * CHUNK, -half + 4 * CHUNK, 99));
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('keeps paths long and starting next to a road', () => {
    for (const t of all) {
      expect(t.length).toBeGreaterThan(14);
      const s = WM.roads.profileAt(t[0].x, t[0].z, 24);
      expect(s).not.toBeNull();
      expect(s!.d - s!.edge).toBeLessThan(12);
    }
  });
});
