import { describe, expect, it } from 'vitest';
import { generateMap } from '../mapgen';
import { generateRoads } from '../roadnet';

const map = generateMap(1337);
const net = generateRoads(map, 1);

describe('zebra crossings', () => {
  it('exist at junctions and are cached', () => {
    expect(net.zebras.length).toBeGreaterThan(20);
    expect(net.zebras).toBe(net.zebras);
  });

  it('sit on the asphalt of a non-highway road near a junction', () => {
    let onRoad = 0;
    for (const z of net.zebras) {
      const p = net.profileAt(z.x, z.z, 30);
      if (p && p.d <= p.lane) onRoad++;
      const nd = net.nearestNode(z.x, z.z);
      expect(nd).not.toBeNull();
    }
    expect(onRoad / net.zebras.length).toBeGreaterThan(0.9);
  });

  it('have unit-length crossing normals', () => {
    for (const z of net.zebras) expect(Math.hypot(z.nx, z.nz)).toBeCloseTo(1, 3);
  });
});
