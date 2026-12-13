import { describe, expect, it } from 'vitest';
import { WM } from '../worldmap';
import { ROADS } from '../roadgraph';
import { NEIGHBOURS } from '../npcdata';

const land = (p: [number, number]) => !WM.map.isWater(p[0], p[1]) && WM.map.inBounds(p[0], p[1]);
const roadDist = (p: [number, number]) => WM.roads.nearest(p[0], p[1], 200, false)?.d ?? 999;

describe('world locations', () => {
  const road: (keyof typeof WM.locs)[] = ['start', 'lale', 'car', 'yard', 'caseP', 'bank', 'safe', 'hospital', 'police', 'gunshop', 'clothes', 'garage', 'club', 'motelSave', 'gas'];

  it('keeps mission locations on dry land near a road', () => {
    for (const k of road) {
      const p = WM.locs[k] as [number, number];
      expect(land(p), k).toBe(true);
      expect(roadDist(p), k).toBeLessThan(40);
    }
  });

  it('keeps coastal locations at the shore and the sea goal in deep water', () => {
    expect(land(WM.locs.pier)).toBe(true);
    expect(land(WM.locs.dock)).toBe(true);
    expect(WM.map.isWater(WM.locs.seaGoal[0], WM.locs.seaGoal[1])).toBe(true);
  });

  it('puts the boats in navigable water near the pier', () => {
    expect(WM.locs.boats.length).toBe(3);
    for (const b of WM.locs.boats) {
      expect(WM.map.isWater(b[0], b[1])).toBe(true);
      expect(WM.map.waterDepthAt(b[0], b[1])).toBeGreaterThan(1.5);
      expect(Math.hypot(b[0] - WM.locs.pier[0], b[1] - WM.locs.pier[1])).toBeLessThan(300);
    }
  });

  it('separates the city venues', () => {
    const v = [WM.locs.hospital, WM.locs.police, WM.locs.gunshop, WM.locs.clothes, WM.locs.garage, WM.locs.club, WM.locs.bank];
    for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) expect(Math.hypot(v[i][0] - v[j][0], v[i][1] - v[j][1])).toBeGreaterThan(40);
  });

  it('places the gas station on flat ground away from other venues', () => {
    const g = WM.locs.gas;
    const hs = [[-9, -7], [9, -7], [-9, 7], [9, 7]].map(([x, z]) => WM.roads.groundAt(g[0] + x, g[1] + z));
    expect(Math.max(...hs) - Math.min(...hs)).toBeLessThan(2);
    expect(Math.hypot(g[0] - WM.locs.bank[0], g[1] - WM.locs.bank[1])).toBeGreaterThan(30);
  });

  it('builds a drivable race loop', () => {
    const pts = WM.race.points;
    expect(pts.length).toBe(6);
    expect(pts[5]).toBe(WM.race.start);
    for (let i = 1; i < pts.length; i++) expect(ROADS.path(pts[i - 1], pts[i])).not.toBeNull();
    expect(ROADS.path(WM.race.start, WM.race.chase)).not.toBeNull();
    expect(ROADS.path(WM.race.start, WM.race.convoy)).not.toBeNull();
  });

  it('connects the story locations by road', () => {
    const a = ROADS.nearest(WM.locs.start[0], WM.locs.start[1]);
    for (const k of ['hospital', 'bank', 'garage', 'police', 'safe', 'yard'] as const) {
      const b = ROADS.nearest(WM.locs[k][0], WM.locs[k][1]);
      expect(ROADS.path(a, b), k).not.toBeNull();
    }
  });

  it('puts every neighbour home and work on land', () => {
    for (const n of NEIGHBOURS) {
      expect(land(n.home), n.id).toBe(true);
      expect(land(n.work), n.id).toBe(true);
    }
  });
});
