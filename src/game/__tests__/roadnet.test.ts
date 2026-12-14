import { describe, expect, it } from 'vitest';
import { generateMap } from '../mapgen';
import { generateRoads, DECK, RC, ROAD_LIFT } from '../roadnet';
import { sidewalkWidth } from '../urbanlayout';

const map = generateMap(1337);
const net = generateRoads(map, 1);

describe('roadnet', () => {
  it('aynı seed aynı ağı üretir', () => {
    const b = generateRoads(map, 1);
    expect(b.nodes.length).toBe(net.nodes.length);
    expect(b.edges.length).toBe(net.edges.length);
    expect(b.edges[5].len).toBeCloseTo(net.edges[5].len, 3);
  });

  it('üretim süresi makul', () => {
    const t0 = performance.now();
    generateRoads(map, 2);
    expect(performance.now() - t0).toBeLessThan(3000);
  });

  it('birden çok mahalle, şehir ve dağ köyü içerir', () => {
    expect(net.hubs.length).toBeGreaterThanOrEqual(5);
    expect(net.hubs[0].kind).toBe('city');
    expect(net.hubs.some((h) => h.kind === 'mountain')).toBe(true);
    expect(net.nodes.length).toBeGreaterThan(90);
  });

  it('bütün yol ağı tek parça ve her mahalle birbirine ulaşır', () => {
    const seen = new Set<number>([0]);
    const stack = [0];
    while (stack.length) {
      const c = stack.pop()!;
      for (const ei of net.nodes[c].edges) {
        const e = net.edges[ei];
        const o = e.a === c ? e.b : e.a;
        if (!seen.has(o)) { seen.add(o); stack.push(o); }
      }
    }
    expect(seen.size).toBe(net.nodes.length);
    const city = net.hubs[0].node;
    for (const h of net.hubs) {
      const p = net.path(city, h.node);
      expect(p).not.toBeNull();
    }
  });

  it('eğim sınırı aşılmaz ve yükseklik kesintisiz', () => {
    for (const e of net.edges) {
      for (let i = 1; i < e.xs.length; i++) {
        const d = Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]);
        expect(Math.abs(e.ys[i] - e.ys[i - 1]) / d).toBeLessThan(0.22);
      }
      expect(e.ys[0]).toBeCloseTo(net.nodes[e.a].y, 3);
      expect(e.ys[e.ys.length - 1]).toBeCloseTo(net.nodes[e.b].y, 3);
    }
  });

  it('yol su içinde köprü olmadan ilerlemez', () => {
    for (const e of net.edges) {
      for (let i = 0; i < e.xs.length; i++) {
        if (map.isWater(e.xs[i], e.zs[i])) {
          expect(e.deck[i]).toBe(DECK.Bridge);
          expect(e.ys[i]).toBeGreaterThan(map.waterLevelAt(e.xs[i], e.zs[i]) + 1.2);
        }
      }
    }
  });

  it('köprü ve üst geçit var', () => {
    expect(net.edges.some((e) => e.deck.some((d) => d === DECK.Bridge))).toBe(true);
    expect(net.edges.some((e) => e.deck.some((d) => d === DECK.Overpass))).toBe(true);
  });

  it('üç yol sınıfı da kullanılır', () => {
    for (const c of [RC.Highway, RC.Arterial, RC.Street]) expect(net.edges.some((e) => e.cls === c)).toBe(true);
  });

  it('sokaklar kare ızgara oluşturmaz', () => {
    let axis = 0, total = 0;
    for (const e of net.edges) {
      if (e.cls !== RC.Street) continue;
      const dx = e.xs[e.xs.length - 1] - e.xs[0], dz = e.zs[e.zs.length - 1] - e.zs[0];
      const ang = ((Math.atan2(dz, dx) * 180) / Math.PI + 180) % 90;
      total++;
      if (ang < 7 || ang > 83) axis++;
    }
    expect(total).toBeGreaterThan(80);
    expect(axis / total).toBeLessThan(0.3);
  });

  it('en yakın yol sorgusu ve zemin uyumu çalışır', () => {
    const e = net.edges[3];
    const mid = e.xs.length >> 1;
    const hit = net.nearest(e.xs[mid], e.zs[mid], 20);
    expect(hit).not.toBeNull();
    expect(hit!.d).toBeLessThan(1);
    if (!e.deck[mid]) expect(net.groundAt(e.xs[mid], e.zs[mid])).toBeCloseTo(e.ys[mid], 1);
    expect(net.nearestNode(net.nodes[7].x + 2, net.nodes[7].z)).toBe(7);
  });

  it('yol üstü fiziksel yükseklik asfalt profilinden hesaplanır', () => {
    for (const e of net.edges) {
      if (e.xs.length < 3 || e.deck.some((d) => d !== DECK.None)) continue;
      const mid = Math.floor(e.xs.length / 2);
      const x = e.xs[mid], z = e.zs[mid];
      const hit = net.nearest(x, z, 10, true);
      expect(hit).not.toBeNull();
      const under = net.terrainAt(x, z);
      const g = net.groundAt(x, z);
      // Fizik yüzeyi (asfalt) yol profilinden gelir ve arazinin üstünde durur.
      expect(g).toBeCloseTo(e.ys[mid] + ROAD_LIFT, 0.6);
      expect(g).toBeGreaterThan(under - 0.01);
    }
  });

  it('koridor içi arazi kaplamanın altında kalır', () => {
    for (const e of net.edges) {
      if (e.xs.length < 3 || e.deck.some((d) => d !== DECK.None)) continue;
      const mid = Math.floor(e.xs.length / 2);
      const x = e.xs[mid], z = e.zs[mid];
      const top = net.surfaceAt(x, z);
      if (top === null) continue;
      // Arazi örgüsü kaplamanın altında kalır: çimen asfaltın üstüne çıkamaz.
      expect(net.terrainAt(x, z)).toBeLessThan(top + 0.01);
    }
  });

  it('koridor dışında arazi doğal yüksekliğe döner', () => {
    // Bir noktaya en yakın kaplama kenarı: başka bir yolun koridoru da sayılır.
    const nearestGap = (x: number, z: number) => {
      let best = Infinity;
      for (const o of net.edges) {
        const lane = o.width * 0.5;
        const walk = o.cls === RC.Highway ? 1.8 : Math.max(1.8, sidewalkWidth(o.cls, o.street));
        for (let i = 0; i + 1 < o.xs.length; i++) {
          // Köprü güvertesi havada durur: yalnız güvertesiz parçalar zemini kaplar.
          if (o.deck[i] !== DECK.None) continue;
          const ax = o.xs[i], az = o.zs[i], dx = o.xs[i + 1] - ax, dz = o.zs[i + 1] - az;
          const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
          const gap = Math.hypot(ax + dx * t - x, az + dz * t - z) - (lane + walk);
          if (gap < best) best = gap;
        }
      }
      return best;
    };
    let checked = 0;
    for (const e of net.edges) {
      if (e.xs.length < 3 || e.deck.some((d) => d !== DECK.None)) continue;
      const mid = Math.floor(e.xs.length / 2);
      const lane = e.width * 0.5;
      const walk = e.cls === RC.Highway ? 1.8 : Math.max(1.8, sidewalkWidth(e.cls, e.street));
      const half = lane + walk + 0.3;
      const dx = e.xs[mid + 1] - e.xs[mid - 1] || 0, dz = e.zs[mid + 1] - e.zs[mid - 1] || 0;
      const l = Math.hypot(dx, dz) || 1;
      const nx = dz / l, nz = -dx / l;
      const x = e.xs[mid] + nx * (half + 40), z = e.zs[mid] + nz * (half + 40);
      // Başka bir yolun kaplaması bu noktaya değiyorsa orada yüzey vardır: atla.
      if (nearestGap(x, z) <= 1) continue;
      // Yoldan uzakta kaplama yok: doğal arazi ve yokuş fiziği korunur.
      expect(net.surfaceAt(x, z)).toBeNull();
      expect(net.terrainAt(x, z)).toBeCloseTo(net.groundAt(x, z), 1);
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
  });
});
