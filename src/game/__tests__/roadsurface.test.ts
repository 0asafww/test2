import { describe, expect, it } from 'vitest';
import { WM } from '../worldmap';
import { DECK, LIFT, RC, liftAt } from '../roadnet';
import { buildEdgeSurface, edgePointAtS, type Geo } from '../openworld';
import { groundHeight } from '../physics';

const roads = WM.roads;
const R = roads.gres;
const H = WM.map.half;

function meshH(x: number, z: number) {
  const fx = (x + H) / R, fz = (z + H) / R;
  const i = Math.floor(fx), j = Math.floor(fz);
  const u = fx - i, v = fz - j;
  const h = (a: number, b: number) => roads.terrainH(a * R - H, b * R - H, true);
  const ha = h(i, j), hb = h(i + 1, j), hc = h(i, j + 1), hd = h(i + 1, j + 1);
  if (u + v <= 1) return ha + u * (hb - ha) + v * (hc - ha);
  return (1 - v) * hb + (1 - u) * hc + (u + v - 1) * hd;
}

function geoH(g: Geo, x: number, z: number, minY = -1e9, maxY = 1e9) {
  let best = -1e9;
  for (let t = 0; t < g.i.length; t += 3) {
    const a = g.i[t] * 3, b = g.i[t + 1] * 3, c = g.i[t + 2] * 3;
    const p = g.p;
    const d = (p[b + 2] - p[c + 2]) * (p[a] - p[c]) + (p[c] - p[b]) * (p[a + 2] - p[c + 2]);
    if (Math.abs(d) < 1e-9) continue;
    const l1 = ((p[b + 2] - p[c + 2]) * (x - p[c]) + (p[c] - p[b]) * (z - p[c + 2])) / d;
    const l2 = ((p[c + 2] - p[a + 2]) * (x - p[c]) + (p[a] - p[c]) * (z - p[c + 2])) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-6 || l2 < -1e-6 || l3 < -1e-6) continue;
    const y = l1 * p[a + 1] + l2 * p[b + 1] + l3 * p[c + 1];
    if (y >= minY && y <= maxY && y > best) best = y;
  }
  return best;
}

const overlapped = new Set<number>();
const inCutZone = (e: (typeof roads.edges)[number], i: number) => e.cum![i] < e.cutA! + 1 || e.cum![e.cum!.length - 1] - e.cum![i] < e.cutB! + 1;
for (let i = 0; i < roads.edges.length; i++) {
  for (let j = i + 1; j < roads.edges.length; j++) {
    const a = roads.edges[i], b = roads.edges[j];
    const lim = a.prof!.oc + b.prof!.oc + 1;
    let hit = false;
    for (let p = 0; p < a.xs.length && !hit; p++) {
      if (inCutZone(a, p)) continue;
      for (let q = 0; q < b.xs.length; q++) {
        if (inCutZone(b, q)) continue;
        if (Math.hypot(a.xs[p] - b.xs[q], a.zs[p] - b.zs[q]) < lim) { hit = true; break; }
      }
    }
    if (hit) { overlapped.add(a.id); overlapped.add(b.id); }
  }
}
const flatEdges = roads.edges.filter((e) => !e.deck.some(Boolean) && !overlapped.has(e.id));

function samples(e: (typeof roads.edges)[number], step = 3) {
  const len = e.cum![e.cum!.length - 1];
  const out: { x: number; z: number; y: number; nx: number; nz: number; s: number }[] = [];
  for (let s = 0.5; s < len - 0.5; s += step) out.push(edgePointAtS(e, s));
  return out;
}

describe('road surface', () => {
  it('flat road: terrain never rises above asphalt', () => {
    let worst = -1e9;
    for (const e of flatEdges.filter((q) => q.cls === RC.Arterial).slice(0, 30)) {
      for (const q of samples(e)) for (const o of [-0.9, -0.5, 0, 0.5, 0.9]) {
        const x = q.x + q.nx * o * e.prof!.hw, z = q.z + q.nz * o * e.prof!.hw;
        worst = Math.max(worst, meshH(x, z) - (q.y + LIFT.asphalt));
      }
    }
    expect(worst).toBeLessThan(-0.1);
  });

  it('sloped road: terrain stays below the asphalt on steep edges', () => {
    const steep = flatEdges.filter((e) => {
      let g = 0;
      for (let i = 1; i < e.xs.length; i++) g = Math.max(g, Math.abs(e.ys[i] - e.ys[i - 1]) / Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]));
      return g > 0.08;
    });
    expect(steep.length).toBeGreaterThan(0);
    let worst = -1e9;
    for (const e of steep.slice(0, 20)) for (const q of samples(e, 1.7)) for (const o of [-0.95, 0, 0.95]) {
      const x = q.x + q.nx * o * e.prof!.hw, z = q.z + q.nz * o * e.prof!.hw;
      worst = Math.max(worst, meshH(x, z) - (q.y + LIFT.asphalt));
    }
    expect(worst).toBeLessThan(-0.1);
  });

  it('sidewalk and curb are not covered by terrain', () => {
    let worst = -1e9;
    for (const e of flatEdges.filter((q) => q.cls !== RC.Highway).slice(0, 40)) {
      const p = e.prof!;
      for (const q of samples(e, 2.3)) {
        if (q.s < e.cutA! + 0.5 || q.s > e.cum![e.cum!.length - 1] - e.cutB! - 0.5) continue;
        for (const sd of [-1, 1]) for (const f of [0.1, 0.3, 0.6, 0.95]) {
          const o = p.hw + (p.sw) * f;
          const x = q.x + q.nx * o * sd, z = q.z + q.nz * o * sd;
          worst = Math.max(worst, meshH(x, z) - (q.y + liftAt(p, o)));
        }
      }
    }
    expect(worst).toBeLessThan(-0.05);
  });

  it('physics ground equals the rendered road geometry', () => {
    const geos = roads.edges.filter((e) => !e.deck.some(Boolean)).map((e) => {
      const road: Geo = { p: [], u: [], c: [], i: [] }, side: Geo = { p: [], u: [], c: [], i: [] };
      buildEdgeSurface(e, 0, e.xs.length - 1, road, side, [0, 1], [1, 1, 1]);
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
      for (let k = 0; k < e.xs.length; k++) { x0 = Math.min(x0, e.xs[k]); x1 = Math.max(x1, e.xs[k]); z0 = Math.min(z0, e.zs[k]); z1 = Math.max(z1, e.zs[k]); }
      return { road, side, x0: x0 - 20, x1: x1 + 20, z0: z0 - 20, z1: z1 + 20 };
    });
    const visH = (x: number, z: number, phys: number) => {
      let best = -1e9;
      for (const g of geos) {
        if (x < g.x0 || x > g.x1 || z < g.z0 || z > g.z1) continue;
        best = Math.max(best, geoH(g.road, x, z, phys - 0.6, phys + 0.6), geoH(g.side, x, z, phys - 0.6, phys + 0.6));
      }
      return best;
    };
    let worst = 0, n = 0;
    for (const e of flatEdges.slice(0, 25)) {
      for (const q of samples(e, 2.9)) for (const o of [-0.8, 0, 0.6, 0.9]) {
        const x = q.x + q.nx * o * e.prof!.hw, z = q.z + q.nz * o * e.prof!.hw;
        const phys = roads.groundAt(x, z);
        const vis = visH(x, z, phys);
        if (vis < -1e8) continue;
        worst = Math.max(worst, Math.abs(phys - vis));
        n++;
      }
    }
    expect(n).toBeGreaterThan(100);
    expect(worst).toBeLessThan(0.08);
  });

  it('walking along the road has no jumps', () => {
    let worst = 0;
    for (const e of flatEdges.slice(0, 30)) {
      let prev: number | null = null;
      for (let s = e.cutA! + 1; s < e.cum![e.cum!.length - 1] - e.cutB! - 1; s += 0.4) {
        const q = edgePointAtS(e, s);
        const y = groundHeight(q.x, q.z);
        if (prev !== null) worst = Math.max(worst, Math.abs(y - prev) - 0.4 * 0.16);
        prev = y;
      }
    }
    expect(worst).toBeLessThan(0.02);
  });

  it('curb step is a short ramp, not a wall', () => {
    let worst = 0;
    for (const e of flatEdges.filter((q) => q.cls !== RC.Highway).slice(0, 25)) {
      for (const q of samples(e, 7)) {
        if (q.s < e.cutA! + 1 || q.s > e.cum![e.cum!.length - 1] - e.cutB! - 1) continue;
        let prev = groundHeight(q.x + q.nx * (e.prof!.hw - 0.3), q.z + q.nz * (e.prof!.hw - 0.3));
        for (let o = e.prof!.hw - 0.25; o <= e.prof!.hw + 0.6; o += 0.05) {
          const y = groundHeight(q.x + q.nx * o, q.z + q.nz * o);
          worst = Math.max(worst, Math.abs(y - prev));
          prev = y;
        }
      }
    }
    expect(worst).toBeLessThan(0.06);
  });

  it('off road ground follows the visible terrain', () => {
    let worst = 0, n = 0;
    for (const e of flatEdges.slice(0, 20)) for (const q of samples(e, 11)) for (const o of [e.prof!.oc + 3, e.prof!.oc + 7, e.prof!.oc + 12]) {
      const x = q.x + q.nx * o, z = q.z + q.nz * o;
      if (roads.edges.some((q) => q.id !== e.id && q.xs.some((qx, k) => Math.hypot(qx - x, q.zs[k] - z) < q.prof!.oc + 24))) continue;
      worst = Math.max(worst, Math.abs(roads.groundAt(x, z) - meshH(x, z)));
      n++;
    }
    expect(n).toBeGreaterThan(20);
    expect(worst).toBeLessThan(0.02);
  });

  it('junction zones are flat asphalt', () => {
    let n = 0;
    for (const nd of roads.nodes) {
      if (nd.edges.length < 3 || nd.edges.some((id) => overlapped.has(id))) continue;
      const cuts = nd.edges.map((id) => (roads.edges[id].a === nd.id ? roads.edges[id].cutA! : roads.edges[id].cutB!));
      if (Math.max(...cuts) - Math.min(...cuts) > 0.01) continue;
      for (const id of nd.edges) {
        const e = roads.edges[id];
        const atA = e.a === nd.id;
        const cut = atA ? e.cutA! : e.cutB!;
        if (cut < 3) continue;
        const len = e.cum![e.cum!.length - 1];
        const q = edgePointAtS(e, atA ? cut * 0.5 : len - cut * 0.5);
        for (const o of [-e.prof!.oc + 0.3, 0, e.prof!.oc - 0.3]) {
          expect(roads.groundAt(q.x + q.nx * o, q.z + q.nz * o)).toBeCloseTo(q.y + LIFT.asphalt, 2);
          n++;
        }
      }
    }
    expect(n).toBeGreaterThan(30);
  });

  it('bridges and overpasses separate deck from ground', () => {
    const decks = roads.edges.filter((e) => e.deck.some(Boolean));
    expect(decks.length).toBeGreaterThan(0);
    let bridges = 0, overpasses = 0;
    for (const e of decks) {
      for (let i = 1; i < e.xs.length - 1; i++) {
        if (!e.deck[i]) continue;
        const y = roads.deckAt(e.xs[i], e.zs[i], e.ys[i]);
        expect(y).not.toBeNull();
        expect(Math.abs(y! - (e.ys[i] + LIFT.asphalt))).toBeLessThan(0.3);
        if (e.deck[i] === DECK.Overpass) overpasses++; else bridges++;
      }
    }
    expect(bridges + overpasses).toBeGreaterThan(5);
  });

  it('overpass crests clear the crossed road by at least 5.5 m', () => {
    let crests = 0;
    for (const e of roads.edges) {
      let top = -1, ty = -1e9;
      for (let i = 0; i < e.xs.length; i++) if (e.deck[i] === DECK.Overpass && e.ys[i] > ty) { ty = e.ys[i]; top = i; }
      if (top < 0) continue;
      crests++;
      const below = groundHeight(e.xs[top], e.zs[top], e.ys[top] - 7);
      expect(e.ys[top] + LIFT.asphalt - below).toBeGreaterThan(5.5);
      expect(roads.deckAt(e.xs[top], e.zs[top], below)).toBeNull();
    }
    expect(crests).toBeGreaterThan(0);
  });

  it('terrain beneath an overpass crest stays at ground level', () => {
    for (const e of roads.edges) {
      let top = -1, ty = -1e9;
      for (let i = 0; i < e.xs.length; i++) if (e.deck[i] === DECK.Overpass && e.ys[i] > ty) { ty = e.ys[i]; top = i; }
      if (top < 0) continue;
      expect(roads.terrainH(e.xs[top], e.zs[top], true)).toBeLessThan(e.ys[top] - 5.5);
    }
  });

  it('far terrain mesh has no groove under roads', () => {
    for (const e of flatEdges.slice(0, 20)) for (const q of samples(e, 13)) {
      expect(Math.abs(roads.terrainH(q.x, q.z, false) - q.y)).toBeLessThan(0.2);
    }
  });

  it('zebra crossings sit on asphalt at junction arms and cross the whole carriageway', () => {
    const zs = roads.zebras;
    expect(zs.length).toBeGreaterThan(20);
    let onRoad = 0;
    for (const z of zs) {
      const h = roads.roadSurface(z.x, z.z);
      if (h && h.zone === 0) onRoad++;
      const a = roads.roadSurface(z.x + z.nx * (z.h + 0.9), z.z + z.nz * (z.h + 0.9));
      const b = roads.roadSurface(z.x - z.nx * (z.h + 0.9), z.z - z.nz * (z.h + 0.9));
      expect(a).not.toBeNull();
      expect(b).not.toBeNull();
    }
    expect(onRoad / zs.length).toBeGreaterThan(0.9);
  });

  it('only a handful of road corridors overlap outside junction cuts', () => {
    const E = roads.edges;
    let n = 0;
    for (let i = 0; i < E.length; i++) for (let j = i + 1; j < E.length; j++) {
      const A = E[i], B = E[j], need = A.prof!.oc + B.prof!.oc;
      let hit = false;
      for (let a = 0; a < A.xs.length && !hit; a++) {
        if (A.cum![a] < A.cutA! || A.cum![A.cum!.length - 1] - A.cum![a] < A.cutB!) continue;
        for (let b = 0; b < B.xs.length; b++) {
          if (B.cum![b] < B.cutA! || B.cum![B.cum!.length - 1] - B.cum![b] < B.cutB!) continue;
          if (A.deck[a] === B.deck[b] && Math.hypot(A.xs[a] - B.xs[b], A.zs[a] - B.zs[b]) < need - 0.5) { hit = true; break; }
        }
      }
      if (hit) n++;
    }
    expect(n).toBeLessThanOrEqual(12);
  });
});
