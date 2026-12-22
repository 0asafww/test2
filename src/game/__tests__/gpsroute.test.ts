import { describe, expect, it } from 'vitest';
import { WM } from '../worldmap';
import { ROADS } from '../roadgraph';

describe('gps route', () => {
  const net = WM.roads;
  const hubs = net.hubs;
  const key = (x: number, z: number) => x.toFixed(2) + ',' + z.toFixed(2);
  const onRoad = new Set(net.edges.flatMap((e) => Array.from(e.xs, (x, i) => key(x, e.zs[i]))));

  it('follows road polylines between towns without jumping', () => {
    for (let k = 1; k < hubs.length; k++) {
      const r = ROADS.route(hubs[0].x, hubs[0].z, hubs[k].x, hubs[k].z);
      expect(r).not.toBeNull();
      for (let i = 1; i < r!.length - 1; i++) {
        expect(onRoad.has(key(r![i][0], r![i][1]))).toBe(true);
        if (i > 1) expect(Math.hypot(r![i][0] - r![i - 1][0], r![i][1] - r![i - 1][1])).toBeLessThan(20);
      }
    }
  });
});
