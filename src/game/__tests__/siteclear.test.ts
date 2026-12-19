import { describe, expect, it } from 'vitest';
import { WM } from '../worldmap';
import { SITES } from '../sitemap';

const gapAt = (x: number, z: number) => {
  const p = WM.roads.profileAt(x, z, 60);
  return p ? p.d - p.edge : 99;
};

describe('site placement', () => {
  it('keeps every civic building off the road corridors', () => {
    for (const s of SITES) {
      const c = Math.cos(s.ang), sn = Math.sin(s.ang);
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) {
        const lx = u * s.w / 2, lz = v * s.d / 2;
        expect(gapAt(s.cx + lx * c + lz * sn, s.cz - lx * sn + lz * c), `${s.id}@${s.hub}`).toBeGreaterThan(0.5);
      }
    }
  });

  it('keeps parked bays dry and off the lawn', () => {
    let off = 0, n = 0;
    for (const s of SITES) for (const b of s.bays) {
      n++;
      expect(WM.map.isWater(b.x, b.z)).toBe(false);
      if (gapAt(b.x, b.z) > 0.6) off++;
    }
    expect(off).toBeLessThanOrEqual(Math.ceil(n * 0.03));
  });

  it('keeps parcel buildings clear of civic sites', () => {
    for (const b of WM.buildings) for (const s of SITES) {
      expect(Math.hypot(b.x - s.cx, b.z - s.cz)).toBeGreaterThanOrEqual(Math.hypot(b.w, b.d) / 2 + Math.hypot(s.w, s.d) / 2 - 0.5);
    }
  });

  it('keeps parcel buildings off the road corridors', () => {
    for (const b of WM.buildings) {
      const pa = b.parcel;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) {
        const x = b.x + pa.tangent.x * u * b.w / 2 + pa.inward.x * v * b.d / 2;
        const z = b.z + pa.tangent.z * u * b.w / 2 + pa.inward.z * v * b.d / 2;
        expect(gapAt(x, z)).toBeGreaterThan(-0.2);
      }
    }
  });
});
