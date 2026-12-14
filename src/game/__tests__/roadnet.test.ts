import { describe, expect, it } from 'vitest';
import { generateMap } from '../mapgen';
import { generateRoads, DECK, RC } from '../roadnet';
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
      if (e.xs.length < 3 || e.deck.some(Boolean)) continue;
      const mid = Math.floor(e.xs.length / 2);
      const lane = e.width * 0.5;
      const walk = e.cls === RC.Highway ? 1.8 : Math.max(1.8, sidewalkWidth(e.cls, e.street));
      const half = lane + walk + 0.3;
      const x = e.xs[mid], z = e.zs[mid];
      const hit = net.nearest(x, z, 10, true);
      expect(hit).not.toBeNull();
      // Aynı noktada fiziksel zemin ve kaplama yüzeyi aynı profilden gelir.
      expect(net.groundAt(x, z)).toBeCloseTo(net.surfaceAt(x, z) ?? hit!.y, 0.5);
      expect(net.roadHoleAt(x, z)).toBe(true);
    }
  });

  it('koridor içi arazi yüksekliği asfaltın altında kalır', () => {
    for (const e of net.edges) {
      if (e.xs.length < 3 || e.deck.some(Boolean)) continue;
      const mid = Math.floor(e.xs.length / 2);
      const x = e.xs[mid], z = e.zs[mid];
      const top = net.surfaceAt(x, z);
      if (top === null) continue;
      // Her LOD çözünürlüğünde arazi düğümü kaplamanın en az 34 cm altına
      // kırpılır: 40 m'lik kaba ızgarada bile çimen asfaltı örtemez.
      for (const res of [4, 8, 20, 40]) {
        const natural = net.terrainAt(x, z);
        const cap = net.corridorCap(x, z, res);
        const y = cap === Infinity ? natural : Math.min(natural, cap - 0.34);
        expect(y).toBeLessThanOrEqual(top - 0.3);
      }
    }
  });

  it('koridor dışında arazi doğal yüksekliğe döner', () => {
    for (const e of net.edges) {
      if (e.xs.length < 3 || e.deck.some(Boolean)) continue;
      const mid = Math.floor(e.xs.length / 2);
      const lane = e.width * 0.5;
      const walk = e.cls === RC.Highway ? 1.8 : Math.max(1.8, sidewalkWidth(e.cls, e.street));
      const half = lane + walk + 0.3;
      const dx = e.xs[mid + 1] - e.xs[mid - 1] || 0, dz = e.zs[mid + 1] - e.zs[mid - 1] || 0;
      const l = Math.hypot(dx, dz) || 1;
      const nx = dz / l, nz = -dx / l;
      const x = e.xs[mid] + nx * (half + 40), z = e.zs[mid] + nz * (half + 40);
      // Yoldan uzakta kırpma devrede değil: doğal arazi ve yokuş fiziği korunur.
      expect(net.corridorCap(x, z, 4)).toBe(Infinity);
      expect(net.surfaceAt(x, z)).toBeNull();
      expect(net.terrainAt(x, z)).toBeCloseTo(net.groundAt(x, z), 1);
    }
  });
});
