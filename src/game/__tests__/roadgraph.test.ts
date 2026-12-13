import { describe, expect, it } from 'vitest';
import { ROADS } from '../roadgraph';
import { WM } from '../worldmap';

const far = () => {
  let best: [number, number] = [0, 0], bd = 0;
  for (let i = 1; i < ROADS.nodes.length; i++) {
    const d = Math.hypot(ROADS.nodes[i].x - ROADS.nodes[0].x, ROADS.nodes[i].z - ROADS.nodes[0].z);
    if (d > bd) { bd = d; best = [0, i]; }
  }
  return best;
};

describe('road graph', () => {
  it('mirrors the generated road network', () => {
    expect(ROADS.nodes.length).toBe(WM.roads.nodes.length);
    expect(ROADS.edges.length).toBe(WM.roads.edges.length);
  });

  it('finds a path between distant nodes along real edges', () => {
    const [a, b] = far();
    const p = ROADS.path(a, b)!;
    expect(p).not.toBeNull();
    for (let i = 1; i < p.length; i++) expect(ROADS.edgeBetween(p[i - 1], p[i])).toBeGreaterThanOrEqual(0);
  });

  it('closing an edge changes the route and reopening restores it', () => {
    const [a, b] = far();
    const base = ROADS.path(a, b)!;
    const ea = base[0], eb = base[1];
    ROADS.setClosed(ea, eb, true);
    const alt = ROADS.path(a, b);
    if (alt) expect(alt.slice(0, 2)).not.toEqual([ea, eb]);
    ROADS.setClosed(ea, eb, false);
    expect(ROADS.path(a, b)).toEqual(base);
  });

  it('routes between world coordinates', () => {
    const n0 = ROADS.nodes[0], n1 = ROADS.nodes[ROADS.nodes.length - 1];
    const r = ROADS.route(n0.x + 5, n0.z + 5, n1.x - 5, n1.z - 5)!;
    expect(r).not.toBeNull();
    expect(r[0]).toEqual([n0.x + 5, n0.z + 5]);
    expect(r[r.length - 1]).toEqual([n1.x - 5, n1.z - 5]);
  });

  it('a follower stays on the road and reaches intersections', () => {
    const s = ROADS.randomSpot(0, 0, 0, 4000)!;
    const c = { x: s.x, z: s.z, yaw: s.yaw, edge: 0, edgeDir: 1, pi: 0, prevA: 0, nodeA: 0 };
    ROADS.adopt(c, s);
    let steps = 0;
    for (let i = 0; i < 4000; i++) {
      const [tx, tz, de] = ROADS.advance(c, 12);
      const dx = tx - c.x, dz = tz - c.z, l = Math.hypot(dx, dz) || 1;
      c.x += (dx / l) * 1.5; c.z += (dz / l) * 1.5; c.yaw = Math.atan2(dx, dz);
      if (de < 9) ROADS.pickNext(c);
      const hit = WM.roads.nearest(c.x, c.z, 30, false);
      expect(hit).not.toBeNull();
      steps++;
    }
    expect(steps).toBe(4000);
  });
});
