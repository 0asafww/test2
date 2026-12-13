import { describe, it, expect } from 'vitest';
import { WM } from '../worldmap';
import { ROADS } from '../roadgraph';

describe('lane following', () => {
  it('spots face the travel direction and sit on the right-hand lane', () => {
    let checked = 0;
    for (const e of WM.roads.edges) {
      if (e.xs.length < 4) continue;
      for (const dir of [1, -1]) {
        const i = Math.floor(e.xs.length / 2);
        const s = ROADS.spotAt(e.id, i, dir);
        const i1 = i + dir;
        const tx = e.xs[i1] - e.xs[i], tz = e.zs[i1] - e.zs[i], l = Math.hypot(tx, tz) || 1;
        expect((Math.sin(s.yaw) * tx + Math.cos(s.yaw) * tz) / l).toBeGreaterThan(0.99);
        const rx = -tz / l, rz = tx / l;
        const side = (s.x - e.xs[i]) * rx + (s.z - e.zs[i]) * rz;
        expect(side).toBeGreaterThan(e.width * 0.2);
        expect(side).toBeLessThan(e.width * 0.3);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('the look-ahead target is in front of a car on every edge and direction', () => {
    let checked = 0;
    for (const e of WM.roads.edges) {
      if (e.xs.length < 6 || e.len < 40) continue;
      for (const dir of [1, -1]) {
        const i = Math.floor(e.xs.length / 2);
        const s = ROADS.spotAt(e.id, i, dir);
        const c = { x: s.x, z: s.z, yaw: s.yaw, edge: e.id, edgeDir: dir, pi: i, prevA: 0, nodeA: dir > 0 ? e.b : e.a };
        const [ax, az] = ROADS.advance(c, 12);
        const ahead = (ax - s.x) * Math.sin(s.yaw) + (az - s.z) * Math.cos(s.yaw);
        expect(ahead).toBeGreaterThan(4);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('opposite directions use opposite sides of the road', () => {
    const e = WM.roads.edges.find((q) => q.xs.length > 6)!;
    const i = Math.floor(e.xs.length / 2);
    const a = ROADS.spotAt(e.id, i, 1), b = ROADS.spotAt(e.id, i, -1);
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(e.width * 0.4);
  });
});
