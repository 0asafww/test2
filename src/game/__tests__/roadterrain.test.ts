import { describe, it, expect } from 'vitest';
import { WM } from '../worldmap';
import { CH, LOD_RES } from '../openworld';
import { DECK, ROAD_LIFT, ROAD_MESH_RES, TERRAIN_SHELF } from '../roadnet';

const net = WM.roads;
const HALF = WM.map.half;
const NCH = Math.round((HALF * 2) / CH);

function chunkOf(x: number, z: number) {
  const ci = Math.min(NCH - 1, Math.max(0, Math.floor((x + HALF) / CH)));
  const cj = Math.min(NCH - 1, Math.max(0, Math.floor((z + HALF) / CH)));
  return { x0: -HALF + ci * CH, z0: -HALF + cj * CH };
}

/** Kenarın asfalt yüzeyi: en yakın parça üzerinde yükseklik ve yanal uzaklık. */
function surfaceOf(e: (typeof net.edges)[number], x: number, z: number) {
  let bd = Infinity, y = 0;
  for (let i = 0; i + 1 < e.xs.length; i++) {
    const ax = e.xs[i], az = e.zs[i], dx = e.xs[i + 1] - ax, dz = e.zs[i + 1] - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
    if (d < bd) { bd = d; y = e.ys[i] + (e.ys[i + 1] - e.ys[i]) * t; }
  }
  return { d: bd, y: y + ROAD_LIFT };
}

/** Başka bir yolun asfaltına en yakın mesafe (kendi yarı genişliği çıkarılmış). */
function otherRoadClearance(e: (typeof net.edges)[number], x: number, z: number) {
  let best = Infinity;
  for (const o of net.edges) {
    if (o.id === e.id) continue;
    for (let i = 0; i + 1 < o.xs.length; i++) {
      const ax = o.xs[i], az = o.zs[i], dx = o.xs[i + 1] - ax, dz = o.zs[i + 1] - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const d = Math.hypot(ax + dx * t - x, az + dz * t - z) - o.width * 0.5;
      if (d < best) best = d;
    }
  }
  return best;
}

/** Ayrık yol parçaları: köprü, üst geçit, kavşak ve üst üste binen yollar hariç. */
function lonelSamples(step = 11) {
  const out: { e: (typeof net.edges)[number]; i: number; x: number; z: number }[] = [];
  for (const e of net.edges) {
    if (e.deck.some((d) => d !== DECK.None)) continue;
    for (let i = 2; i + 2 < e.xs.length; i += step) {
      const ax = e.xs[i], az = e.zs[i], bx = e.xs[i + 1], bz = e.zs[i + 1];
      const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1;
      const nx = dz / l, nz = -dx / l;
      for (const off of [-e.width * 0.22, 0, e.width * 0.22]) {
        const x = ax + nx * off, z = az + nz * off;
        if (net.nodes.some((nd) => Math.hypot(nd.x - x, nd.z - z) < 25)) continue;
        const hit = net.nearest(x, z, 45, true);
        if (!hit || hit.edge !== e.id) continue;
        if (otherRoadClearance(e, x, z) < 2) continue;
        out.push({ e, i, x, z });
      }
    }
  }
  return out;
}

describe('yol profili sorgusu', () => {
  // Örnekler bir kez toplanır: her testte tüm ağı yeniden taramak yavaştı.
  const S = lonelSamples();

  it('en yakın parçayı kaba noktalar yerine kesin segment uzaklığıyla bulur', () => {
    let checked = 0;
    for (const s of S) {
      const p = net.profileAt(s.x, s.z);
      expect(p).not.toBeNull();
      // Kaba kuvvet: bütün karadaki asfalt parçaları üzerinde en kısa uzaklık.
      let bd = Infinity;
      for (const e of net.edges) {
        if (e.deck.some((d) => d !== DECK.None)) continue;
        for (let i = 0; i + 1 < e.xs.length; i++) {
          const ax = e.xs[i], az = e.zs[i], dx = e.xs[i + 1] - ax, dz = e.zs[i + 1] - az;
          const t = Math.max(0, Math.min(1, ((s.x - ax) * dx + (s.z - az) * dz) / (dx * dx + dz * dz || 1)));
          const d = Math.hypot(ax + dx * t - s.x, az + dz * t - s.z);
          if (d < bd) bd = d;
        }
      }
      expect(p!.d).toBeCloseTo(bd, 3);
      checked++;
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('asfalt şeridinin her noktasında arazi asfaltın altında kalır', () => {
    let checked = 0;
    for (const s of S) {
      for (let du = -1; du <= 1; du++) {
        for (let dv = -1; dv <= 1; dv++) {
          const x = s.x + du * 1.5, z = s.z + dv * 1.5;
          const surf = surfaceOf(s.e, x, z);
          // Yalnız asfalt şeridinin içi: kaplama ile arazi arasındaki katman.
          if (surf.d > s.e.width * 0.5 - 0.2) continue;
          expect(net.terrainAt(x, z)).toBeLessThan(surf.y - 0.05);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('asfalt zemini arazi örgüsünden ayrı, gerçek bir katmandır', () => {
    let checked = 0;
    for (const s of S) {
      const p = net.profileAt(s.x, s.z);
      if (!p || p.d > p.lane * 0.5) continue;
      const lift = net.groundAt(s.x, s.z) - net.terrainAt(s.x, s.z);
      expect(lift).toBeCloseTo(ROAD_LIFT - TERRAIN_SHELF, 2);
      expect(lift).toBeGreaterThan(0.2);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
});

describe('yol-arazi profili', () => {
  it('fizik zemini asfalt yüzeyiyle aynı profili izler', () => {
    let worst = 0, checked = 0;
    for (const s of lonelSamples()) {
      const want = surfaceOf(s.e, s.x, s.z).y;
      worst = Math.max(worst, Math.abs(net.groundAt(s.x, s.z) - want));
      checked++;
    }
    expect(checked).toBeGreaterThan(200);
    // Profil kesin: fizik zemini artık arazi ızgarasından yumuşatılmaz.
    expect(worst).toBeLessThan(0.02);
  });

  it('yol üzerinde yükseklik sıçraması yok', () => {
    let worstStep = 0, worstDev = 0, checked = 0;
    for (const e of net.edges) {
      if (e.deck.some((d) => d !== DECK.None) || e.len < 60) continue;
      const i = Math.floor(e.xs.length / 2) - 1;
      const ax = e.xs[i], az = e.zs[i], bx = e.xs[i + 1], bz = e.zs[i + 1];
      if (net.nodes.some((nd) => Math.hypot(nd.x - ax, nd.z - az) < 25 || Math.hypot(nd.x - bx, nd.z - bz) < 25)) continue;
      const hit = net.nearest(ax, az, 45, true);
      if (!hit || hit.edge !== e.id) continue;
      if (otherRoadClearance(e, ax, az) < 2) continue;
      let prev = net.groundAt(ax, az);
      for (let k = 1; k <= 40; k++) {
        const t = k / 40;
        const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
        const g = net.groundAt(x, z);
        worstStep = Math.max(worstStep, Math.abs(g - prev));
        worstDev = Math.max(worstDev, Math.abs(g - surfaceOf(e, x, z).y));
        prev = g;
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(20);
    // 0,2 m'lik adımlarda sıçrama olmamalı (yokuş fiziği hissi).
    expect(worstStep).toBeLessThan(0.08);
    expect(worstDev).toBeLessThan(0.1);
  });

  it('hiçbir LOD seviyesinde arazi asfaltın üstüne çıkmaz', () => {
    let checked = 0;
    const cache = new Map<string, Uint8Array | null>();
    for (const s of lonelSamples()) {
      for (let lod = 0; lod < 4; lod++) {
        const res = LOD_RES[lod];
        const { x0, z0 } = chunkOf(s.x, s.z);
        const n = CH / res;
        const k = `${x0},${z0},${res}`;
        if (!cache.has(k)) cache.set(k, res > ROAD_MESH_RES ? net.refineCells(x0, z0, CH, n, res) : null);
        const refine = cache.get(k)!;
        if (refine) {
          const bi = Math.floor((s.x - x0) / res), bj = Math.floor((s.z - z0) / res);
          expect(refine[bj * n + bi]).toBe(1);
        }
        const cx = x0 + Math.floor((s.x - x0) / 4) * 4;
        const cz = z0 + Math.floor((s.z - z0) / 4) * 4;
        for (const [qx, qz] of [[cx, cz], [cx + 4, cz], [cx, cz + 4], [cx + 4, cz + 4]]) {
          const surf = surfaceOf(s.e, qx, qz);
          // Hücrenin dört köşesi de düz omuz içinde kalır.
          expect(surf.d).toBeLessThan(s.e.width * 0.5 + 5.5);
          expect(net.terrainAt(qx, qz)).toBeLessThan(surf.y - 0.02);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('yol dışında fizik doğal araziyi kullanır', () => {
    let checked = 0;
    const canvas = WM.map;
    for (let z = -900; z <= 900; z += 90) {
      for (let x = -900; x <= 900; x += 90) {
        if (!canvas.inBounds(x, z)) continue;
        const near = net.nearest(x, z, 60);
        if (near && near.d < 45) continue;
        expect(Math.abs(net.groundAt(x, z) - net.terrainAt(x, z))).toBeLessThan(1e-3);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(40);
  });

  it('üst geçidin altındaki zemin güverte yüksekliğine taşınmaz', () => {
    let checked = 0;
    for (const e of net.edges) {
      let run = -1;
      for (let i = 0; i <= e.xs.length; i++) {
        const over = i < e.xs.length && e.deck[i] === DECK.Overpass;
        if (over) { if (run < 0) run = i; continue; }
        if (run >= 0) {
          const mid = run + Math.floor((i - run) / 2);
          const g = net.groundAt(e.xs[mid], e.zs[mid]);
          expect(e.ys[mid] - g).toBeGreaterThan(1);
          checked++;
          run = -1;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('köprü yaklaşımında karada yol profili korunur', () => {
    let checked = 0;
    for (const e of net.edges) {
      const bi = e.deck.findIndex((d) => d === DECK.Bridge);
      if (bi < 0) continue;
      for (const i of [Math.max(0, bi - 3), Math.min(e.xs.length - 1, bi + 3)]) {
        if (e.deck[i] === DECK.Bridge) continue;
        const g = net.groundAt(e.xs[i], e.zs[i]);
        expect(Math.abs(g - surfaceOf(e, e.xs[i], e.zs[i]).y)).toBeLessThan(0.3);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
