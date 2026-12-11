import { describe, expect, it } from 'vitest';
import { generateMap, MAP_HALF, MAP_N, SEA_LEVEL, Surface } from '../mapgen';

const map = generateMap(1337);

function stats() {
  let land = 0, water = 0, flat = 0, sand = 0, rock = 0, forest = 0, maxH = -1e9, minH = 1e9;
  for (let k = 0; k < MAP_N * MAP_N; k++) {
    const h = map.heights[k];
    maxH = Math.max(maxH, h);
    minH = Math.min(minH, h);
    const s = map.surfaces[k];
    if (s === Surface.Water) water++;
    else {
      land++;
      if (map.slopes[k] < 0.1 && h > SEA_LEVEL + 3) flat++;
      if (s === Surface.Sand) sand++;
      if (s === Surface.Rock) rock++;
      if (s === Surface.Forest) forest++;
    }
  }
  return { land, water, flat, sand, rock, forest, maxH, minH };
}

describe('mapgen', () => {
  it('aynı seed aynı haritayı üretir', () => {
    const b = generateMap(1337);
    expect(b.heights[12345]).toBe(map.heights[12345]);
    expect(b.river.length).toBe(map.river.length);
    expect(b.lakes).toEqual(map.lakes);
  });

  it('farklı seed farklı harita üretir', () => {
    const b = generateMap(42);
    let diff = 0;
    for (let k = 0; k < MAP_N * MAP_N; k += 97) if (Math.abs(b.heights[k] - map.heights[k]) > 0.5) diff++;
    expect(diff).toBeGreaterThan(50);
  });

  it('değerler sonlu ve makul aralıkta', () => {
    for (let k = 0; k < MAP_N * MAP_N; k++) {
      expect(Number.isFinite(map.heights[k])).toBe(true);
      expect(Number.isFinite(map.slopes[k])).toBe(true);
    }
    const s = stats();
    expect(s.maxH).toBeGreaterThan(60);
    expect(s.maxH).toBeLessThan(220);
    expect(s.minH).toBeLessThan(-8);
  });

  it('kara, deniz, düz alan, kumsal, kayalık ve orman birlikte var', () => {
    const s = stats();
    const total = MAP_N * MAP_N;
    expect(s.land / total).toBeGreaterThan(0.3);
    expect(s.land / total).toBeLessThan(0.85);
    expect(s.water).toBeGreaterThan(total * 0.1);
    expect(s.flat * 64).toBeGreaterThan(1_200_000);
    expect(s.sand).toBeGreaterThan(300);
    expect(s.rock).toBeGreaterThan(300);
    expect(s.forest).toBeGreaterThan(300);
  });

  it('haritanın kenarı denizdir', () => {
    for (const t of [-1, -0.5, 0, 0.5, 1]) {
      expect(map.isWater(-MAP_HALF + 4, t * (MAP_HALF - 4))).toBe(true);
    }
  });

  it('göller var ve su seviyesinin altında kalan çanak içerir', () => {
    expect(map.lakes.length).toBeGreaterThanOrEqual(1);
    for (const lk of map.lakes) {
      expect(map.isWater(lk.x, lk.z)).toBe(true);
      expect(map.heightAt(lk.x, lk.z)).toBeLessThan(lk.level);
      expect(map.waterLevelAt(lk.x, lk.z)).toBeCloseTo(lk.level, 3);
    }
  });

  it('nehir dağdan denize kesintisiz akar', () => {
    expect(map.river.length).toBeGreaterThan(40);
    const first = map.river[0], last = map.river[map.river.length - 1];
    expect(first.level).toBeGreaterThan(10);
    expect(last.level).toBeLessThan(SEA_LEVEL + 1);
    for (let i = 1; i < map.river.length; i++) {
      expect(map.river[i].level).toBeLessThanOrEqual(map.river[i - 1].level + 1e-4);
      expect(Math.hypot(map.river[i].x - map.river[i - 1].x, map.river[i].z - map.river[i - 1].z)).toBeLessThan(14);
    }
    let wet = 0;
    for (const p of map.river) if (map.isWater(p.x, p.z)) wet++;
    expect(wet / map.river.length).toBeGreaterThan(0.9);
  });

  it('eğim ve normal tutarlı', () => {
    const n = { x: 0, y: 0, z: 0 };
    for (let k = 0; k < 200; k++) {
      const x = ((k * 37) % 1900) - 950, z = ((k * 91) % 1900) - 950;
      map.normalAt(x, z, n);
      expect(Math.hypot(n.x, n.y, n.z)).toBeCloseTo(1, 4);
      expect(n.y).toBeGreaterThan(0);
    }
  });

  it('üretim süresi makul', () => {
    const t0 = performance.now();
    generateMap(7);
    expect(performance.now() - t0).toBeLessThan(1500);
  });
});
