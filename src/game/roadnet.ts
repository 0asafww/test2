import { MinHeap } from './minheap';
import type { MapData } from './mapgen';
import { surveyCity, sidewalkWidth, streetWidths, type CityPlan, type StreetKind } from './urbanlayout';

export const RC = { Highway: 0, Arterial: 1, Street: 2 } as const;
export const DECK = { None: 0, Bridge: 1, Overpass: 2 } as const;
export type HubKind = 'city' | 'coast' | 'lake' | 'mountain' | 'plain';

export interface Hub { id: number; kind: HubKind; x: number; z: number; radius: number; node: number }
export interface RNode { id: number; x: number; z: number; y: number; edges: number[] }
export interface REdge {
  id: number; a: number; b: number; cls: number; width: number; len: number; street?: StreetKind;
  xs: Float32Array; zs: Float32Array; ys: Float32Array; deck: Uint8Array;
}
export interface SignalApproach { edge: number; group: 0 | 1; tx: number; tz: number; stop: number }
export interface Signal { node: number; offset: number; approaches: SignalApproach[] }
export function signalPhase(s: Signal, group: number, time: number) {
  const t = (time + s.offset + (group ? 12 : 0)) % 24;
  return t < 9 ? 2 : t < 11 ? 1 : 0;
}
export interface RoadHit { d: number; edge: number; i: number; x: number; z: number; y: number }
interface SegRec { ei: number; i: number; ax: number; az: number; bx: number; bz: number; lane: number; half: number }

const WIDTH = [14, 11, 8];
const SAMPLE = 8;
const GRADE = 0.13;
/**
 * Kaplama yükseklikleri. Ribbon geometrisi (openworld) ve fizik (physics) aynı
 * sabitleri okur; böylece görünen asfalt ile yürünen zemin birbirinden ayrışmaz.
 */
export const LANE_LIFT = 0.08;
export const WALK_LIFT = 0.2;
export const SHOULDER_LIFT = 0.05;
/**
 * Arazi ızgarası kaplamanın bu kadar altında tutulur. Koridorun hemen dışında
 * kalan arazi üçgenleri eğimli yolda asfaltın üstüne taşabiliyordu; bu pay
 * bir üçgenin koridora soktuğu taşma miktarından fazladır.
 */
export const ROAD_SINK = 0.45;

// ---- Yol profili ----
// Görsel kaplama, arazi örgüsü ve fizik aynı profil sabitlerini kullanır.
/** Asfalt üst yüzeyinin yol merkez çizgisinin üstündeki yüksekliği (m). */
export const ROAD_LIFT = 0.05;
/** Kaldırım üst yüzeyinin yol merkez çizgisinin üstündeki yüksekliği (m). */
export const SIDEWALK_LIFT = 0.15;
/** Yol koridoru altındaki arazi, asfaltın bu kadar altında kalır (m, işaretli). */
export const TERRAIN_SHELF = -0.1;
/** Kaldırım dışındaki düz çimen omuz (m). 4 m hücre köşegenini (5,66 m) kapsar. */
export const SHOULDER_FLAT = 5;
/** Omuzdan doğal araziye geçiş uzunluğu (m). */
export const SHOULDER_RAMP = 14;
/** Yol koridoru içeren hücrelerin en fazla arazi örgü çözünürlüğü (m). */
export const ROAD_MESH_RES = 4;

/** Bir yol kenarının asfalt ve kaldırım yarı genişlikleri (m). */
export function roadBands(e: REdge) {
  return { lane: e.width * 0.5, half: e.width * 0.5 + Math.max(1.8, sidewalkWidth(e.cls, e.street)) + 0.3 };
}

function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function segPointDist(ax: number, az: number, bx: number, bz: number, px: number, pz: number) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(ax + dx * t - px, az + dz * t - pz);
}

/** İki doğru parçası arasındaki en kısa mesafe (2B). */
function segSegDist(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) {
  const cross = (ox: number, oz: number, px: number, pz: number, qx: number, qz: number) => (px - ox) * (qz - oz) - (pz - oz) * (qx - ox);
  const d1 = cross(ax, az, bx, bz, cx, cz), d2 = cross(ax, az, bx, bz, dx, dz);
  const d3 = cross(cx, cz, dx, dz, ax, az), d4 = cross(cx, cz, dx, dz, bx, bz);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(
    segPointDist(ax, az, bx, bz, cx, cz), segPointDist(ax, az, bx, bz, dx, dz),
    segPointDist(cx, cz, dx, dz, ax, az), segPointDist(cx, cz, dx, dz, bx, bz),
  );
}

/** Doğru parçası ile eksen hizalı dikdörtgen arasındaki en kısa mesafe (2B). */
function segRectDist(ax: number, az: number, bx: number, bz: number, x0: number, z0: number, x1: number, z1: number) {
  const inside = (x: number, z: number) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  if (inside(ax, az) || inside(bx, bz)) return 0;
  return Math.min(
    segSegDist(ax, az, bx, bz, x0, z0, x1, z0), segSegDist(ax, az, bx, bz, x1, z0, x1, z1),
    segSegDist(ax, az, bx, bz, x1, z1, x0, z1), segSegDist(ax, az, bx, bz, x0, z1, x0, z0),
  );
}

export class RoadNet {
  nodes: RNode[] = [];
  edges: REdge[] = [];
  hubs: Hub[] = [];
  city: CityPlan | null = null;
  signals = new Map<number, Signal>();
  private grid = new Map<number, number[]>();
  private deckGrid = new Map<number, number[]>();
  private segRecs: SegRec[] = [];
  private ground: Float32Array | null = null;
  private terrain: Float32Array | null = null;
  /** Yol koridoru maskesi: arazi mesh'i bu hücrelerde çizilmez. */
  private mask: Uint8Array | null = null;
  /** Hücre başına kaplama üst yüzeyi: arazi mesh'i bunun altına kırpılır. */
  private floor: Float32Array | null = null;
  private gn = 0;
  readonly gres = 4;
  private map: MapData;
  constructor(map: MapData) { this.map = map; }

  private key(cx: number, cz: number) { return (cx + 1024) * 2048 + (cz + 1024); }

  index() {
    this.grid.clear();
    this.deckGrid.clear();
    this.buildSegIndex();
    for (const e of this.edges) {
      for (let i = 0; i < e.xs.length; i++) {
        const k = this.key(Math.floor(e.xs[i] / 16), Math.floor(e.zs[i] / 16));
        let a = this.grid.get(k);
        if (!a) this.grid.set(k, (a = []));
        a.push(e.id * 4096 + i);
        if (e.deck[i]) {
          let d = this.deckGrid.get(k);
          if (!d) this.deckGrid.set(k, (d = []));
          d.push(e.id * 4096 + i);
        }
      }
    }
    this.buildGrid();
  }

  /** Yol koridoru sorguları için segment listesi (önceden süzülür). */
  private buildSegIndex() {
    const recs: SegRec[] = [];
    for (const e of this.edges) {
      const { lane, half } = roadBands(e);
      for (let i = 0; i + 1 < e.xs.length; i++) {
        recs.push({ ei: e.id, i, ax: e.xs[i], az: e.zs[i], bx: e.xs[i + 1], bz: e.zs[i + 1], lane, half });
      }
    }
    this.segRecs = recs;
  }

  /**
   * Bir baz arazi hücresinin yol koridoruna (omuz dahil) değip değmediği.
   * Değiyorsa hücre 4 m'lik alt hücrelere bölünür: kaba LOD üçgeni asfaltın
   * üstüne köprü kuramaz.
   */
  refineCells(x0: number, z0: number, size: number, n: number, res: number): Uint8Array {
    const out = new Uint8Array(n * n);
    if (res <= ROAD_MESH_RES) { out.fill(1); return out; }
    const x1 = x0 + size, z1 = z0 + size;
    const near: SegRec[] = [];
    for (const r of this.segRecs) {
      const xa = Math.min(r.ax, r.bx) - r.half, xb = Math.max(r.ax, r.bx) + r.half;
      const za = Math.min(r.az, r.bz) - r.half, zb = Math.max(r.az, r.bz) + r.half;
      if (xb < x0 || xa > x1 || zb < z0 || za > z1) continue;
      near.push(r);
    }
    if (!near.length) return out;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const cx0 = x0 + i * res, cz0 = z0 + j * res, cx1 = cx0 + res, cz1 = cz0 + res;
        for (const r of near) {
          if (segRectDist(r.ax, r.az, r.bx, r.bz, cx0, cz0, cx1, cz1) <= r.half + 0.5) { out[j * n + i] = 1; break; }
        }
      }
    }
    return out;
  }

  private buildGrid() {
    const H = this.map.half, R = this.gres;
    const n = Math.floor((H * 2) / R) + 1;
    const ground = new Float32Array(n * n);
    const terrain = new Float32Array(n * n);
    const mask = new Uint8Array(n * n);
    const floor = new Float32Array(n * n).fill(Infinity);
    const best = new Float32Array(n * n).fill(1e9);
    const by = new Float32Array(n * n);
    const bh = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      ground[j * n + i] = this.map.heightAt(i * R - H, j * R - H);
      terrain[j * n + i] = ground[j * n + i];
    }
    for (const e of this.edges) {
      const lane = e.width * 0.5;
      const walk = e.cls === RC.Highway ? 1.8 : Math.max(1.8, sidewalkWidth(e.cls, e.street));
      const half = lane + walk + 0.3;
      const reach = half + 16;
      // Yol profili segment segment örneklenir: bir hücrenin yüksekliği en yakın
      // örnek noktasından değil, en yakın segment üzerindeki izdüşümünden gelir.
      // 8 m aralıklı noktaları tek tek kullanmak eğimli yollarda zemini
      // basamaklandırıyor, arazi asfaltın üstüne taşıyordu.
      for (let s = 0; s + 1 < e.xs.length; s++) {
        // Köprü ve üst geçit güverteleri havada durur: altındaki arazi ve fizik
        // doğal kalır, yoksa güvertedeki yükseklik zemine kopyalanır.
        if (e.deck[s] !== DECK.None) continue;
        const ax = e.xs[s], az = e.zs[s], bx = e.xs[s + 1], bz = e.zs[s + 1];
        const dx = bx - ax, dz = bz - az;
        const len2 = dx * dx + dz * dz || 1;
        const y0 = e.ys[s], y1 = e.ys[s + 1];
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach + H) / R));
        const i1 = Math.min(n - 1, Math.ceil((Math.max(ax, bx) + reach + H) / R));
        const j0 = Math.max(0, Math.floor((Math.min(az, bz) - reach + H) / R));
        const j1 = Math.min(n - 1, Math.ceil((Math.max(az, bz) + reach + H) / R));
        const overpass = e.deck[s] === DECK.Overpass;
        for (let j = j0; j <= j1; j++) {
          const pz = j * R - H;
          for (let i = i0; i <= i1; i++) {
            const px = i * R - H;
            const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2));
            const d = Math.hypot(ax + dx * t - px, az + dz * t - pz);
            if (d > reach) continue;
            const k = j * n + i;
            // Kaplama üst hedefi (asfalt şeridi genişliği ayrıca saklanır).
            if (d <= half) mask[k] = 1;
            const top = y0 + (y1 - y0) * t + (d <= lane ? ROAD_LIFT : SIDEWALK_LIFT);
            if (top < floor[k]) floor[k] = top;
            if (d < best[k]) { best[k] = d; by[k] = y0 + (y1 - y0) * t; bh[k] = half; bw[k] = lane; }
          }
        }
      }
    }
    for (let k = 0; k < n * n; k++) {
      if (best[k] >= 1e8) { terrain[k] = ground[k]; continue; }
      const d = best[k], h = bh[k], lane = bw[k], y = by[k], nat = ground[k];
      const flat = h + SHOULDER_FLAT;
      // Fizik yüzeyi: asfalt, kaldırım, sonra çimen omuz. Görsel kaplamalarla
      // aynı yükseklikler: oyuncu ve araçlar yolda düz yüzeyde kalır.
      if (d <= lane) ground[k] = y + ROAD_LIFT;
      else if (d <= h) ground[k] = y + SIDEWALK_LIFT;
      else if (d <= flat) ground[k] = y + TERRAIN_SHELF;
      else ground[k] = lerp(y + TERRAIN_SHELF, nat, smooth(flat, flat + SHOULDER_RAMP, d));
      // Arazi örgüsü kaplamanın altında kalır. Omuz düz tutulur; 4 m hücrenin
      // bütün köşeleri bu düz bölgede olduğu için kaba LOD bile asfaltı örtemez.
      terrain[k] = d <= flat ? y + TERRAIN_SHELF : lerp(y + TERRAIN_SHELF, nat, smooth(flat, flat + SHOULDER_RAMP, d));
    }
    this.ground = ground;
    this.terrain = terrain;
    this.floor = floor;
    this.mask = mask;
    this.gn = n;
  }

  private sample(grid: Float32Array | null, x: number, z: number) {
    if (!grid) return NaN;
    const n = this.gn, R = this.gres, H = this.map.half;
    const fx = (x + H) / R, fz = (z + H) / R;
    const i0 = Math.max(0, Math.min(n - 2, Math.floor(fx))), j0 = Math.max(0, Math.min(n - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - i0)), tz = Math.max(0, Math.min(1, fz - j0));
    const a = grid[j0 * n + i0], b = grid[j0 * n + i0 + 1], c = grid[(j0 + 1) * n + i0], d = grid[(j0 + 1) * n + i0 + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  }

  /** Bu noktada arazi mesh'i çizilmiyor mu (yol koridoru)? */
  roadHoleAt(x: number, z: number) {
    const m = this.mask;
    if (!m) return false;
    const n = this.gn, R = this.gres, H = this.map.half;
    const i = Math.floor((x + H) / R), j = Math.floor((z + H) / R);
    if (i < 0 || j < 0 || i >= n || j >= n) return false;
    return m[j * n + i] === 1;
  }

  /**
   * Yolun gerçek üst yüzeyi (asfalt/kaldırım/omuz). Fizik de bu değeri kullanır:
   * görünen kaplama ile yürünen zemin aynı profilden gelir. Yol koridorunun
   * dışında null döner.
   */
  surfaceAt(x: number, z: number, refY?: number): number | null {
    if (refY !== undefined) {
      const deck = this.deckAt(x, z, refY);
      if (deck !== null) return deck;
    }
    if (!this.roadHoleAt(x, z)) return null;
    const g = this.ground;
    if (!g) return this.groundAtExact(x, z);
    return this.sample(g, x, z);
  }

  deckAt(x: number, z: number, refY?: number): number | null {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    let best: number | null = null, bd = 1e9;
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        const list = this.deckGrid.get(this.key(i, j));
        if (!list) continue;
        for (const ref of list) {
          const e = this.edges[(ref / 4096) | 0], si = ref % 4096;
          for (let sj = si - 1; sj <= si; sj++) {
            if (sj < 0 || sj + 1 >= e.xs.length) continue;
            const ax = e.xs[sj], az = e.zs[sj], dx = e.xs[sj + 1] - ax, dz = e.zs[sj + 1] - az;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
            const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
            if (d > e.width * 0.5 + 1 || d >= bd) continue;
            const y = e.ys[sj] + (e.ys[sj + 1] - e.ys[sj]) * t;
            if (e.deck[si] === DECK.Overpass && (refY === undefined || Math.abs(refY - y) > 2.6)) continue;
            bd = d;
            best = y;
          }
        }
      }
    }
    return best;
  }

  nearest(x: number, z: number, maxR = 40, skipDeck = false): RoadHit | null {
    const r = Math.ceil(maxR / 16);
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    let best: RoadHit | null = null;
    let bd = maxR * maxR;
    for (let i = cx - r; i <= cx + r; i++) {
      for (let j = cz - r; j <= cz + r; j++) {
        const list = this.grid.get(this.key(i, j));
        if (!list) continue;
        for (const ref of list) {
          const ei = (ref / 4096) | 0, si = ref % 4096;
          const e = this.edges[ei];
          if (skipDeck && e.deck[si]) continue;
          const dx = e.xs[si] - x, dz = e.zs[si] - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bd) { bd = d2; best = { d: Math.sqrt(d2), edge: ei, i: si, x: e.xs[si], z: e.zs[si], y: e.ys[si] }; }
        }
      }
    }
    return best;
  }

  /** Yürünebilir/sürülebilir yüzey: asfalt, kaldırım, omuz ve arazi tek profilde. */
  groundAt(x: number, z: number) {
    const g = this.ground;
    if (!g) return this.groundAtExact(x, z);
    return this.sample(g, x, z);
  }

  /**
   * Arazi mesh'inin yüksekliği. Yol koridorunun altında asfaltın
   * üzerinden çıkmaması için koridorun içinde arazi yüzeyi asfaltın
   * belirli bir mesafe altında (ROAD_SINK) tutulur; kenarda yumuşakça
   * doğal arazi yüksekliğine dönüşür, böylece LOD değişimi veya kaba
   * ızgarda yolun üzerinden çimen çıkmaz.
   */
  terrainAt(x: number, z: number) {
    const t = this.terrain;
    const g = this.ground;
    if (!t && !g) return this.map.heightAt(x, z);
    return this.sample(t ?? g, x, z);
  }

  /**
   * Arazi mesh'i için üst sınır: x,z çevresindeki `window` metre içinde kalan
   * kaplama tepelerinin en alçağı. Kaba LOD'da bir üçgen yol koridorunu tamamen
   * atlayabiliyor; köşe düğümleri bu sınıra kırpılınca yolun üzerinden çimen
   * çıkamaz. Pencere, kenar uzunluğu kadar geniş olduğu için koridorun iki
   * yakasındaki düğümler de kırpılır.
   */
  corridorCap(x: number, z: number, window: number) {
    const f = this.floor;
    if (!f) return Infinity;
    const n = this.gn, R = this.gres, H = this.map.half;
    const ci = Math.floor((x + H) / R), cj = Math.floor((z + H) / R);
    const r = Math.max(1, Math.ceil(window / R) + 1);
    let cap = Infinity;
    for (let j = cj - r; j <= cj + r; j++) {
      if (j < 0 || j >= n) continue;
      for (let i = ci - r; i <= ci + r; i++) {
        if (i < 0 || i >= n) continue;
        const v = f[j * n + i];
        if (v < cap) cap = v;
      }
    }
    return cap;
  }

  groundAtExact(x: number, z: number) {
    const nat = this.map.heightAt(x, z);
    const hit = this.nearest(x, z, 40, true);
    if (!hit) return nat;
    const e = this.edges[hit.edge];
    const { lane, half } = roadBands(e);
    const flat = half + SHOULDER_FLAT;
    if (hit.d <= lane) return hit.y + ROAD_LIFT;
    if (hit.d <= half) return hit.y + SIDEWALK_LIFT;
    if (hit.d <= flat) return hit.y + TERRAIN_SHELF;
    return lerp(hit.y + TERRAIN_SHELF, nat, smooth(flat, flat + SHOULDER_RAMP, hit.d));
  }

  nearestNode(x: number, z: number) {
    let best = -1, bd = 1e18;
    for (const n of this.nodes) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bd) { bd = d; best = n.id; }
    }
    return best;
  }

  path(a: number, b: number): number[] | null {
    if (a === b) return [a];
    const g = new Float64Array(this.nodes.length).fill(Infinity);
    const prev = new Int32Array(this.nodes.length).fill(-1);
    const done = new Uint8Array(this.nodes.length);
    const heap = new MinHeap();
    const tb = this.nodes[b];
    g[a] = 0;
    heap.push(a, 0);
    while (heap.size) {
      const cur = heap.pop();
      if (done[cur]) continue;
      done[cur] = 1;
      if (cur === b) {
        const out: number[] = [];
        for (let c = b; c >= 0; c = prev[c]) out.push(c);
        return out.reverse();
      }
      for (const ei of this.nodes[cur].edges) {
        const e = this.edges[ei];
        const o = e.a === cur ? e.b : e.a;
        if (done[o]) continue;
        const ng = g[cur] + e.len;
        if (ng < g[o]) {
          g[o] = ng;
          prev[o] = cur;
          const n = this.nodes[o];
          heap.push(o, ng + Math.hypot(n.x - tb.x, n.z - tb.z));
        }
      }
    }
    return null;
  }
}

interface Poly { pts: { x: number; z: number }[]; cls: number; s: number[]; total: number; overs: number[]; street?: StreetKind }

function makePoly(pts: { x: number; z: number }[], cls: number, street?: StreetKind): Poly {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return { pts, cls, s, total: s[s.length - 1], overs: [], street };
}

function pointAt(p: Poly, d: number) {
  let lo = 0, hi = p.s.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (p.s[m] <= d) lo = m; else hi = m;
  }
  const seg = p.s[hi] - p.s[lo] || 1;
  const t = Math.min(1, Math.max(0, (d - p.s[lo]) / seg));
  return { x: lerp(p.pts[lo].x, p.pts[hi].x, t), z: lerp(p.pts[lo].z, p.pts[hi].z, t) };
}

function resample(pts: { x: number; z: number }[], step: number) {
  const p = makePoly(pts, 0);
  const n = Math.max(1, Math.round(p.total / step));
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i <= n; i++) out.push(pointAt(p, (p.total * i) / n));
  return out;
}

function chaikin(pts: { x: number; z: number }[], passes: number) {
  let cur = pts;
  for (let k = 0; k < passes; k++) {
    const out = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i], b = cur[i + 1];
      out.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

function simplify(pts: { x: number; z: number }[], tol: number): { x: number; z: number }[] {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts[pts.length - 1];
  const dx = b.x - a.x, dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  let md = 0, mi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((pts[i].x - a.x) * dz - (pts[i].z - a.z) * dx) / l;
    if (d > md) { md = d; mi = i; }
  }
  if (md <= tol) return [a, b];
  const left = simplify(pts.slice(0, mi + 1), tol);
  const right = simplify(pts.slice(mi), tol);
  return left.slice(0, -1).concat(right);
}

export function generateRoads(map: MapData, seed = 1): RoadNet {
  const rand = rng(seed * 104729 + 7);
  const H = map.half;
  const net = new RoadNet(map);

  const GC = 16;
  const GN = Math.floor((H * 2) / GC) + 1;
  const gx = (i: number) => i * GC - H;
  const suit = new Float32Array(GN * GN);
  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) {
      const x = gx(i), z = gx(j);
      const h = map.heightAt(x, z);
      const s = map.slopeAt(x, z);
      let ok = !map.isWater(x, z) && h >= 2 && h <= 100 && s < 0.2;
      if (ok) for (const [ox, oz] of [[24, 0], [-24, 0], [0, 24], [0, -24]]) if (map.isWater(x + ox, z + oz)) ok = false;
      suit[j * GN + i] = ok ? Math.max(0, 1 - s * 3.5) : 0;
    }
  }
  const integ = new Float64Array((GN + 1) * (GN + 1));
  for (let j = 0; j < GN; j++) {
    let row = 0;
    for (let i = 0; i < GN; i++) {
      row += suit[j * GN + i];
      integ[(j + 1) * (GN + 1) + i + 1] = integ[j * (GN + 1) + i + 1] + row;
    }
  }
  const window = (i: number, j: number, r: number) => {
    const i0 = Math.max(0, i - r), i1 = Math.min(GN - 1, i + r), j0 = Math.max(0, j - r), j1 = Math.min(GN - 1, j + r);
    const sum = integ[(j1 + 1) * (GN + 1) + i1 + 1] - integ[j0 * (GN + 1) + i1 + 1] - integ[(j1 + 1) * (GN + 1) + i0] + integ[j0 * (GN + 1) + i0];
    return sum / ((2 * r + 1) * (2 * r + 1));
  };

  const cityR = 15;
  let cb = -1, cs = -1;
  for (let j = cityR; j < GN - cityR; j++) {
    for (let i = cityR; i < GN - cityR; i++) {
      if (suit[j * GN + i] < 0.5) continue;
      const sc = window(i, j, cityR);
      if (sc > cs) { cs = sc; cb = j * GN + i; }
    }
  }
  const hubs: Hub[] = [];
  if (cb >= 0) hubs.push({ id: 0, kind: 'city', x: gx(cb % GN), z: gx((cb / GN) | 0), radius: 470, node: -1 });

  const kindAt = (x: number, z: number): HubKind => {
    const h = map.heightAt(x, z);
    if (h > 30) return 'mountain';
    if (map.lakes.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + 170)) return 'lake';
    for (let a = 0; a < 12; a++) {
      if (map.surfaceAt(x + Math.cos((a / 12) * 6.283) * 120, z + Math.sin((a / 12) * 6.283) * 120) === 1) return 'coast';
    }
    return 'plain';
  };
  const far = (x: number, z: number, gap: number) => hubs.every((h) => Math.hypot(h.x - x, h.z - z) >= gap + (h.kind === 'city' ? 300 : 0));
  const cand: { i: number; j: number; sc: number }[] = [];
  for (let j = 8; j < GN - 8; j += 2) {
    for (let i = 8; i < GN - 8; i += 2) {
      if (suit[j * GN + i] < 0.4) continue;
      const sc = window(i, j, 5);
      if (sc > 0.38) cand.push({ i, j, sc: sc * (0.6 + 0.8 * rand()) });
    }
  }
  cand.sort((p, q) => q.sc - p.sc);
  for (const c of cand) {
    if (hubs.length >= 8) break;
    const x = gx(c.i), z = gx(c.j);
    if (!far(x, z, 400)) continue;
    hubs.push({ id: hubs.length, kind: kindAt(x, z), x, z, radius: 140 + rand() * 80, node: -1 });
  }
  const high: { x: number; z: number; h: number }[] = [];
  for (let j = 8; j < GN - 8; j += 2) {
    for (let i = 8; i < GN - 8; i += 2) {
      const x = gx(i), z = gx(j);
      const h = map.heightAt(x, z);
      if (h < 38 || h > 92 || map.slopeAt(x, z) > 0.2 || map.isWater(x, z)) continue;
      high.push({ x, z, h: h * (0.7 + 0.6 * rand()) });
    }
  }
  high.sort((p, q) => q.h - p.h);
  let villages = 0;
  for (const c of high) {
    if (villages >= 3) break;
    if (!far(c.x, c.z, 520)) continue;
    hubs.push({ id: hubs.length, kind: 'mountain', x: c.x, z: c.z, radius: 95, node: -1 });
    villages++;
  }

  const planned = hubs[0]?.kind === 'city' ? surveyCity(map, hubs[0], seed) : null;
  net.city = planned;

  const sx: number[] = [], sz: number[] = [], sh: number[] = [];
  const nodeGrid = new Map<number, number[]>();
  const NC = 48;
  const nk = (i: number, j: number) => (i + 256) * 512 + (j + 256);
  const addSNode = (x: number, z: number, hub: number) => {
    const id = sx.length;
    sx.push(x); sz.push(z); sh.push(hub);
    const k = nk(Math.floor(x / NC), Math.floor(z / NC));
    const a = nodeGrid.get(k);
    if (a) a.push(id); else nodeGrid.set(k, [id]);
    return id;
  };
  const near = (x: number, z: number, r: number) => {
    const out: number[] = [];
    const c = Math.ceil(r / NC);
    const cx = Math.floor(x / NC), cz = Math.floor(z / NC);
    for (let i = cx - c; i <= cx + c; i++) for (let j = cz - c; j <= cz + c; j++) {
      const a = nodeGrid.get(nk(i, j));
      if (a) for (const id of a) if ((sx[id] - x) ** 2 + (sz[id] - z) ** 2 <= r * r) out.push(id);
    }
    return out;
  };
  const suitable = (x: number, z: number) => {
    if (Math.abs(x) > H - 60 || Math.abs(z) > H - 60) return false;
    if (map.isWater(x, z) || map.heightAt(x, z) < 1.8 || map.slopeAt(x, z) > 0.22) return false;
    for (const [ox, oz] of [[9, 0], [-9, 0], [0, 9], [0, -9]]) if (map.isWater(x + ox, z + oz)) return false;
    return true;
  };
  const cityNodes = planned?.anchors.map((p) => addSNode(p.x, p.z, 0));
  for (const hub of hubs) {
    if (hub.kind === 'city' && planned) continue;
    const tries = hub.kind === 'city' ? 5000 : 1400;
    for (let t = 0; t < tries; t++) {
      const r = hub.radius * Math.sqrt(rand());
      const a = rand() * Math.PI * 2;
      const x = hub.x + Math.cos(a) * r, z = hub.z + Math.sin(a) * r;
      const f = r / hub.radius;
      const spacing = hub.kind === 'city' ? lerp(64, 120, Math.pow(f, 1.1)) : lerp(66, 104, f);
      if (!suitable(x, z)) continue;
      if (near(x, z, spacing).length) continue;
      addSNode(x + (rand() - 0.5) * 6, z + (rand() - 0.5) * 6, hub.id);
    }
  }

  const polys: Poly[] = [];
  const pairSeen = new Set<number>();
  if (planned && cityNodes) for (const s of planned.streets) {
    const a = cityNodes[s.a], b = cityNodes[s.b];
    pairSeen.add(Math.min(a, b) * 65536 + Math.max(a, b));
    polys.push(makePoly(s.points, ['boulevard', 'collector', 'promenade', 'parkway'].includes(s.kind) ? RC.Arterial : RC.Street, s.kind));
  }
  const checkPoly = (pts: { x: number; z: number }[], maxWaterRun: number, maxGrade: number) => {
    const n = pts.length;
    const wetA = new Array<boolean>(n), hh = new Array<number>(n);
    let wet = 0, run = 0, maxRun = 0;
    for (let i = 0; i < n; i++) {
      wetA[i] = map.isWater(pts[i].x, pts[i].z);
      hh[i] = map.heightAt(pts[i].x, pts[i].z);
      if (wetA[i]) {
        if (map.waterLevelAt(pts[i].x, pts[i].z) > 10) return false;
        wet++; run++;
        maxRun = Math.max(maxRun, run);
        if (hh[i] < -1.5) return false;
      } else run = 0;
    }
    const skip = new Array<boolean>(n).fill(false);
    for (let i = 0; i < n; i++) if (wetA[i]) for (let k = -6; k <= 6; k++) if (i + k >= 0 && i + k < n) skip[i + k] = true;
    for (let i = 1; i < n; i++) {
      if (skip[i] || skip[i - 1]) continue;
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) || 1;
      if (Math.abs(hh[i] - hh[i - 1]) / d > maxGrade) return false;
    }
    let ext = 0, runs = 0;
    for (let i = 0; i < n; i++) {
      if (skip[i]) ext++;
      if (wetA[i] && (i === 0 || !wetA[i - 1])) runs++;
    }
    if (runs > 1) return false;
    return maxRun * SAMPLE <= maxWaterRun && wet <= n * 0.35 && ext <= (wet ? 17 : 0) + 0;
  };
  const bend = (a: number, b: number, amt: number) => {
    const ax = sx[a], az = sz[a], bx = sx[b], bz = sz[b];
    const len = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / len, nz = (bx - ax) / len;
    const off = (rand() - 0.5) * 2 * len * amt;
    const cx = (ax + bx) / 2 + nx * off, cz = (az + bz) / 2 + nz * off;
    const n = Math.max(2, Math.ceil(len / SAMPLE));
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      pts.push({ x: u * u * ax + 2 * u * t * cx + t * t * bx, z: u * u * az + 2 * u * t * cz + t * t * bz });
    }
    return pts;
  };
  const uf = new Int32Array(sx.length).map((_, i) => i);
  const find = (i: number): number => { while (uf[i] !== i) { uf[i] = uf[uf[i]]; i = uf[i]; } return i; };
  const link = (a: number, b: number) => { uf[find(a)] = find(b); };
  const pairKey = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);

  for (let a = 0; a < sx.length; a++) {
    for (const b of near(sx[a], sz[a], 175)) {
      if (b <= a || (planned && (sh[a] === 0 || sh[b] === 0))) continue;
      const mx = (sx[a] + sx[b]) / 2, mz = (sz[a] + sz[b]) / 2;
      const rr = Math.hypot(sx[a] - sx[b], sz[a] - sz[b]) / 2;
      let blocked = false;
      for (const c of near(mx, mz, rr)) {
        if (c === a || c === b) continue;
        if ((sx[c] - mx) ** 2 + (sz[c] - mz) ** 2 < rr * rr * 0.96) { blocked = true; break; }
      }
      if (blocked) continue;
      const pts = bend(a, b, 0.09);
      if (!checkPoly(pts, 64, 0.2)) continue;
      pairSeen.add(pairKey(a, b));
      link(a, b);
      polys.push(makePoly(pts, rr * 2 > 120 && (a + b) % 5 === 0 ? RC.Arterial : RC.Street));
    }
  }

  const hubNode = (hub: Hub) => {
    if (hub.kind === 'city' && cityNodes && planned) return cityNodes[planned.gateway];
    let best = -1, bd = 1e18;
    for (let i = 0; i < sx.length; i++) {
      if (sh[i] !== hub.id) continue;
      const d = (sx[i] - hub.x) ** 2 + (sz[i] - hub.z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  const live = hubs.filter((h) => (h.node = hubNode(h)) >= 0);

  const hubEdges: [number, number][] = [];
  const inTree = new Set<number>([0]);
  while (inTree.size < live.length) {
    let bi = -1, bj = -1, bd = 1e18;
    for (const i of inTree) {
      for (let j = 0; j < live.length; j++) {
        if (inTree.has(j)) continue;
        const d = Math.hypot(live[i].x - live[j].x, live[i].z - live[j].z);
        if (d < bd) { bd = d; bi = i; bj = j; }
      }
    }
    inTree.add(bj);
    hubEdges.push([bi, bj]);
  }

  const heap = new MinHeap();
  const routeGrid = (ax: number, az: number, bx: number, bz: number) => {
    const si = Math.round((ax + H) / GC), sj = Math.round((az + H) / GC);
    const ti = Math.round((bx + H) / GC), tj = Math.round((bz + H) / GC);
    const dist = new Float64Array(GN * GN).fill(1e12);
    const prev = new Int32Array(GN * GN).fill(-1);
    const closed = new Uint8Array(GN * GN);
    heap.clear();
    const s0 = sj * GN + si, t0 = tj * GN + ti;
    dist[s0] = 0;
    heap.push(s0, 0);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
    while (heap.size) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === t0) break;
      const ci = cur % GN, cj = (cur / GN) | 0;
      const ch = map.heights[(cj * GC / map.cell) * map.n + (ci * GC / map.cell)];
      for (const [di, dj] of dirs) {
        const ni = ci + di, nj = cj + dj;
        if (ni < 1 || nj < 1 || ni >= GN - 1 || nj >= GN - 1) continue;
        const nh = map.heights[(nj * GC / map.cell) * map.n + (ni * GC / map.cell)];
        if (nh < -1.2) continue;
        const wx = gx(ni), wz = gx(nj);
        const step = Math.hypot(di, dj) * GC;
        const g = Math.abs(nh - ch) / step;
        let cost = step * (1 + (g > 0.055 ? (g - 0.055) * 34 : 0));
        if (map.isWater(wx, wz)) {
          if (map.waterLevelAt(wx, wz) > 10) continue;
          cost = step * 9;
        }
        else if (map.isWater(wx + 16, wz) || map.isWater(wx - 16, wz) || map.isWater(wx, wz + 16) || map.isWater(wx, wz - 16)) cost += step * 1.2;
        else if (map.slopeAt(wx, wz) > 0.45) cost += step * 6;
        const nid = nj * GN + ni;
        const nd = dist[cur] + cost;
        if (nd < dist[nid]) { dist[nid] = nd; prev[nid] = cur; heap.push(nid, nd); }
      }
    }
    if (prev[t0] < 0 && t0 !== s0) return null;
    const out: { x: number; z: number }[] = [];
    for (let c = t0; c >= 0; c = prev[c]) out.push({ x: gx(c % GN), z: gx((c / GN) | 0) });
    return out.reverse();
  };

  for (const [i, j] of hubEdges) {
    const a = live[i].node, b = live[j].node;
    const raw = routeGrid(sx[a], sz[a], sx[b], sz[b]);
    if (!raw || raw.length < 2) continue;
    raw[0] = { x: sx[a], z: sz[a] };
    raw[raw.length - 1] = { x: sx[b], z: sz[b] };
    let pts = simplify(raw, 11);
    pts = chaikin(pts, 3);
    pts = resample(pts, SAMPLE);
    pts[0] = { x: sx[a], z: sz[a] };
    pts[pts.length - 1] = { x: sx[b], z: sz[b] };
    polys.push(makePoly(pts, RC.Highway));
    link(a, b);
  }

  const activeCity = new Set(planned?.streets.flatMap((s) => [s.a, s.b]) ?? []);
  const comps = new Map<number, number[]>();
  for (let i = 0; i < sx.length; i++) {
    if (planned && sh[i] === 0 && !activeCity.has(i) && i !== planned.gateway) continue;
    if (!live.some((h) => h.id === sh[i])) continue;
    const r = find(i);
    const arr = comps.get(r);
    if (arr) arr.push(i); else comps.set(r, [i]);
  }
  let mainRoot = -1, mainSize = 0;
  for (const [r, arr] of comps) if (arr.length > mainSize) { mainSize = arr.length; mainRoot = r; }
  for (const [r, arr] of comps) {
    if (r === mainRoot) continue;
    let bp: { x: number; z: number }[] | null = null, bl = 1e18, ba = -1, bb = -1;
    for (const a of arr) {
      for (const b of near(sx[a], sz[a], 320)) {
        if (find(b) !== mainRoot) continue;
        const l = Math.hypot(sx[a] - sx[b], sz[a] - sz[b]);
        if (l >= bl) continue;
        const pts = bend(a, b, 0.07);
        if (!checkPoly(pts, 64, 0.2)) continue;
        bl = l; bp = pts; ba = a; bb = b;
      }
    }
    if (bp) { polys.push(makePoly(bp, RC.Arterial)); link(ba, bb); }
  }

  const SEG = 32;
  const segGrid = new Map<number, number[]>();
  const segs: { p: number; i: number }[] = [];
  const sk = (i: number, j: number) => (i + 512) * 1024 + (j + 512);
  polys.forEach((p, pi) => {
    for (let i = 0; i < p.pts.length - 1; i++) {
      const id = segs.length;
      segs.push({ p: pi, i });
      const a = p.pts[i], b = p.pts[i + 1];
      for (let ci = Math.floor(Math.min(a.x, b.x) / SEG); ci <= Math.floor(Math.max(a.x, b.x) / SEG); ci++) {
        for (let cj = Math.floor(Math.min(a.z, b.z) / SEG); cj <= Math.floor(Math.max(a.z, b.z) / SEG); cj++) {
          const k = sk(ci, cj);
          const arr = segGrid.get(k);
          if (arr) arr.push(id); else segGrid.set(k, [id]);
        }
      }
    }
  });
  const splits: number[][] = polys.map(() => []);
  const seenSeg = new Set<number>();
  const cross: { a: number; sa: number; b: number; sb: number; over: number; so: number }[] = [];
  const hashBit = (a: number, b: number) => (Math.imul(a * 31 + b, 2654435761) >>> 0) % 100;
  for (const arr of segGrid.values()) {
    for (let u = 0; u < arr.length; u++) {
      for (let v = u + 1; v < arr.length; v++) {
        const s1 = segs[arr[u]], s2 = segs[arr[v]];
        if (s1.p === s2.p) continue;
        const key = arr[u] < arr[v] ? arr[u] * 262144 + arr[v] : arr[v] * 262144 + arr[u];
        if (seenSeg.has(key)) continue;
        seenSeg.add(key);
        const p1 = polys[s1.p], p2 = polys[s2.p];
        const a = p1.pts[s1.i], b = p1.pts[s1.i + 1], c = p2.pts[s2.i], d = p2.pts[s2.i + 1];
        const r1x = b.x - a.x, r1z = b.z - a.z, r2x = d.x - c.x, r2z = d.z - c.z;
        const den = r1x * r2z - r1z * r2x;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((c.x - a.x) * r2z - (c.z - a.z) * r2x) / den;
        const w = ((c.x - a.x) * r1z - (c.z - a.z) * r1x) / den;
        if (t < -1e-6 || t > 1 + 1e-6 || w < -1e-6 || w > 1 + 1e-6) continue;
        const atEnd = (p: Poly, i: number, v: number) => (i === 0 && v < 0.001) || (i === p.pts.length - 2 && v > 0.999);
        if (atEnd(p1, s1.i, t) && atEnd(p2, s2.i, w)) continue;
        const x = a.x + r1x * t, z = a.z + r1z * t;
        if (map.isWater(x, z)) continue;
        const s1d = p1.s[s1.i] + t * (p1.s[s1.i + 1] - p1.s[s1.i]);
        const s2d = p2.s[s2.i] + w * (p2.s[s2.i + 1] - p2.s[s2.i]);
        const hi = p1.cls === RC.Highway || p2.cls === RC.Highway;
        const bothHi = p1.cls === RC.Highway && p2.cls === RC.Highway;
        if (p1.street === 'circle' || p2.street === 'circle' || atEnd(p1, s1.i, t) || atEnd(p2, s2.i, w)) {
          splits[s1.p].push(s1d); splits[s2.p].push(s2d); continue;
        }
        const angle = Math.abs(den) / (Math.hypot(r1x, r1z) * Math.hypot(r2x, r2z));
        if (bothHi || (hi && angle > 0.5 && hashBit(s1.p, s2.p) < 40)) {
          const over = p1.cls === RC.Highway ? s1.p : s2.p;
          cross.push({ a: s1.p, sa: s1d, b: s2.p, sb: s2d, over, so: over === s1.p ? s1d : s2d });
          continue;
        }
        splits[s1.p].push(s1d);
        splits[s2.p].push(s2d);
      }
    }
  }
  for (const c of cross) {
    const poly = polys[c.over];
    const stops = [0, poly.total, ...splits[c.over], ...poly.overs];
    const clear = stops.every((q) => Math.abs(q - c.so) > 82) && c.so > 82 && poly.total - c.so > 82;
    if (clear) poly.overs.push(c.so);
    else { splits[c.a].push(c.sa); splits[c.b].push(c.sb); }
  }

  const nodes: RNode[] = [];
  const ng = new Map<number, number[]>();
  const nodeAt = (x: number, z: number) => {
    const ci = Math.floor(x / 16), cj = Math.floor(z / 16);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
      const a = ng.get(sk(i, j));
      if (a) for (const id of a) if ((nodes[id].x - x) ** 2 + (nodes[id].z - z) ** 2 < 49) return id;
    }
    const id = nodes.length;
    nodes.push({ id, x, z, y: 0, edges: [] });
    const k = sk(ci, cj);
    const a = ng.get(k);
    if (a) a.push(id); else ng.set(k, [id]);
    return id;
  };

  interface Raw { a: number; b: number; cls: number; xs: number[]; zs: number[]; p: number; s0: number }
  const raws: Raw[] = [];
  const edgeSeen = new Set<string>();
  polys.forEach((p, pi) => {
    const cuts = [0, ...splits[pi].sort((m, n) => m - n), p.total];
    for (let k = 0; k < cuts.length - 1; k++) {
      const s0 = cuts[k], s1 = cuts[k + 1];
      if (s1 - s0 < 6) continue;
      const pa = pointAt(p, s0), pb = pointAt(p, s1);
      const a = nodeAt(pa.x, pa.z), b = nodeAt(pb.x, pb.z);
      if (a === b) continue;
      const mid: { x: number; z: number }[] = [];
      for (let i = 0; i < p.pts.length; i++) if (p.s[i] > s0 + 2 && p.s[i] < s1 - 2) mid.push(p.pts[i]);
      const pts = [{ x: nodes[a].x, z: nodes[a].z }, ...mid, { x: nodes[b].x, z: nodes[b].z }];
      const sig = `${Math.min(a, b)}_${Math.max(a, b)}_${Math.round((s1 - s0) / 12)}`;
      if (edgeSeen.has(sig)) continue;
      edgeSeen.add(sig);
      raws.push({ a, b, cls: p.cls, xs: pts.map((q) => q.x), zs: pts.map((q) => q.z), p: pi, s0 });
    }
  });

  const uf2 = new Int32Array(nodes.length).map((_, i) => i);
  const f2 = (i: number): number => { while (uf2[i] !== i) { uf2[i] = uf2[uf2[i]]; i = uf2[i]; } return i; };
  for (const r of raws) uf2[f2(r.a)] = f2(r.b);
  const csize = new Map<number, number>();
  for (const n of nodes) csize.set(f2(n.id), (csize.get(f2(n.id)) ?? 0) + 1);
  let keepRoot = -1, keepSize = 0;
  for (const [r, s] of csize) if (s > keepSize) { keepSize = s; keepRoot = r; }
  const remap = new Int32Array(nodes.length).fill(-1);
  for (const n of nodes) {
    if (f2(n.id) !== keepRoot) continue;
    remap[n.id] = net.nodes.length;
    net.nodes.push({ id: net.nodes.length, x: n.x, z: n.z, y: 0, edges: [] });
  }

  const groundProfile = (xs: number[], zs: number[]) => {
    const n = xs.length;
    const g = new Array<number>(n), wl = new Array<number>(n), wet = new Array<boolean>(n);
    for (let i = 0; i < n; i++) {
      g[i] = map.heightAt(xs[i], zs[i]);
      wl[i] = map.waterLevelAt(xs[i], zs[i]);
      wet[i] = g[i] < wl[i] + 0.4;
    }
    return { g, wl, wet };
  };

  for (const r of raws) {
    if (remap[r.a] < 0 || remap[r.b] < 0) continue;
    const a = remap[r.a], b = remap[r.b];
    const { g, wl, wet } = groundProfile(r.xs, r.zs);
    const n = r.xs.length;
    const deck = new Uint8Array(n);
    const y = new Array<number>(n);
    const sm = g.map((_, i) => {
      let s = 0, c = 0;
      for (let k = -3; k <= 3; k++) { const q = Math.min(n - 1, Math.max(0, i + k)); if (!wet[q]) { s += g[q]; c++; } }
      return c ? s / c : g[i];
    });
    for (let i = 0; i < n; i++) y[i] = sm[i];
    for (let i = 0; i < n; i++) {
      if (!wet[i]) continue;
      let j = i;
      while (j < n && wet[j]) j++;
      let peak = 0;
      for (let k = i; k < j; k++) peak = Math.max(peak, wl[k]);
      let lo = i, hi = j - 1;
      while (lo > 0 && i - lo < 6 && g[lo - 1] < peak + 2.5) lo--;
      while (hi < n - 1 && hi - (j - 1) < 6 && g[hi + 1] < peak + 2.5) hi++;
      lo = Math.max(1, lo - 1);
      hi = Math.min(n - 2, hi + 1);
      for (let k = lo; k <= hi; k++) {
        const t = hi === lo ? 0 : (k - lo) / (hi - lo);
        y[k] = Math.max(lerp(sm[lo], sm[hi], t), peak + 3.2);
        deck[k] = DECK.Bridge;
      }
      i = hi;
    }
    const poly = polys[r.p];
    let s = r.s0;
    for (let i = 0; i < n; i++) {
      if (i > 0) s += Math.hypot(r.xs[i] - r.xs[i - 1], r.zs[i] - r.zs[i - 1]);
      for (const sc of poly.overs) {
        const lift = 6.6 * smooth(70, 30, Math.abs(s - sc));
        if (lift > 0.01) { y[i] += lift; if (lift > 1.2) deck[i] = DECK.Overpass; }
      }
    }
    net.edges.push({
      id: net.edges.length, a, b, cls: r.cls, width: poly.street ? streetWidths[poly.street] : WIDTH[r.cls], len: 0, street: poly.street,
      xs: Float32Array.from(r.xs), zs: Float32Array.from(r.zs), ys: Float32Array.from(y), deck,
    });
  }

  for (const e of net.edges) {
    let l = 0;
    for (let i = 1; i < e.xs.length; i++) l += Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]);
    e.len = l;
    net.nodes[e.a].edges.push(e.id);
    net.nodes[e.b].edges.push(e.id);
  }

  for (const nd of net.nodes) nd.y = map.heightAt(nd.x, nd.z);
  const lowerBound = new Float64Array(net.nodes.length).fill(-1e9);
  for (const e of net.edges) {
    const n = e.xs.length;
    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]);
    const total = cum[n - 1];
    for (let i = 1; i < n - 1; i++) {
      if (e.deck[i] !== DECK.Bridge) continue;
      const f = map.waterLevelAt(e.xs[i], e.zs[i]) + 1.6;
      lowerBound[e.a] = Math.max(lowerBound[e.a], f - GRADE * 0.8 * cum[i]);
      lowerBound[e.b] = Math.max(lowerBound[e.b], f - GRADE * 0.8 * (total - cum[i]));
    }
  }
  for (let it = 0; it < 160; it++) {
    let moved = 0;
    for (const nd of net.nodes) if (nd.y < lowerBound[nd.id]) { nd.y = lowerBound[nd.id]; moved++; }
    for (const e of net.edges) {
      const na = net.nodes[e.a], nb = net.nodes[e.b];
      const lim = GRADE * 0.85 * e.len;
      const diff = na.y - nb.y;
      if (Math.abs(diff) > lim) {
        const ex = ((Math.abs(diff) - lim) / 2) * Math.sign(diff);
        na.y -= ex;
        nb.y += ex;
        moved++;
      }
    }
    if (!moved) break;
  }
  for (const e of net.edges) {
    const n = e.ys.length;
    const d0 = net.nodes[e.a].y - e.ys[0], d1 = net.nodes[e.b].y - e.ys[n - 1];
    let acc = 0;
    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++) { acc += Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]); cum[i] = acc; }
    for (let i = 0; i < n; i++) {
      const t = acc > 0 ? cum[i] / acc : 0;
      e.ys[i] += d0 * (1 - t) + d1 * t;
    }
    const floor = new Float64Array(n).fill(-1e9);
    for (let i = 0; i < n; i++) if (e.deck[i] === DECK.Bridge) floor[i] = map.waterLevelAt(e.xs[i], e.zs[i]) + 1.6;
    for (let k = 0; k < 10; k++) {
      for (let i = 1; i < n - 1; i++) {
        const lim = GRADE * (cum[i] - cum[i - 1]);
        e.ys[i] = Math.min(e.ys[i - 1] + lim, Math.max(e.ys[i - 1] - lim, e.ys[i]));
      }
      for (let i = n - 2; i >= 1; i--) {
        const lim = GRADE * (cum[i + 1] - cum[i]);
        e.ys[i] = Math.min(e.ys[i + 1] + lim, Math.max(e.ys[i + 1] - lim, e.ys[i]));
      }
      for (let i = 1; i < n - 1; i++) if (e.ys[i] < floor[i]) e.ys[i] = floor[i];
    }
  }

  for (const h of live) {
    const nd = net.nearestNode(sx[h.node], sz[h.node]);
    if (nd >= 0 && Math.hypot(net.nodes[nd].x - sx[h.node], net.nodes[nd].z - sz[h.node]) < 12) {
      h.node = nd;
      net.hubs.push(h);
    }
  }
  // Only major, non-circular junctions get signals. Opposing approaches
  // share a phase based on their actual tangent, not the global X/Z axes.
  for (const nd of net.nodes) {
    if (nd.edges.length < 3 || nd.edges.some((id) => net.edges[id].street === 'circle')) continue;
    const main = nd.edges.find((id) => net.edges[id].cls === RC.Arterial && net.edges[id].street);
    if (main === undefined || !nd.edges.some((id) => id !== main && net.edges[id].cls === RC.Arterial && net.edges[id].len > 25)) continue;
    if (nd.edges.some((id) => net.edges[id].len < 24 || net.edges[id].deck.some(Boolean))) continue;
    if ([...net.signals.keys()].some((id) => Math.hypot(net.nodes[id].x - nd.x, net.nodes[id].z - nd.z) < 62)) continue;
    const tangent = (id: number) => {
      const e = net.edges[id], i = e.a === nd.id ? 1 : e.xs.length - 2;
      const dx = e.xs[i] - nd.x, dz = e.zs[i] - nd.z, length = Math.hypot(dx, dz) || 1;
      return [dx / length, dz / length];
    };
    const [mx, mz] = tangent(main);
    const approaches: SignalApproach[] = nd.edges.map((id) => {
      const e = net.edges[id], [tx, tz] = tangent(id);
      return { edge: id, tx, tz, group: Math.abs(mx * tx + mz * tz) > 0.72 ? 0 : 1, stop: Math.max(...nd.edges.map((k) => net.edges[k].width / 2)) + 3.9 + sidewalkWidth(e.cls, e.street) * 0.25 };
    });
    if (approaches.some((a) => a.group === 1)) net.signals.set(nd.id, { node: nd.id, offset: (nd.id * 7) % 24, approaches });
  }
  net.index();
  return net;
}
