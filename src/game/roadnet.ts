import { MinHeap } from './minheap';
import type { MapData } from './mapgen';
import { surveyCity, sidewalkWidth, streetWidths, type CityPlan, type StreetKind } from './urbanlayout';

export const RC = { Highway: 0, Arterial: 1, Street: 2 } as const;
export const DECK = { None: 0, Bridge: 1, Overpass: 2 } as const;
export type HubKind = 'city' | 'coast' | 'lake' | 'mountain' | 'plain';

export interface Hub { id: number; kind: HubKind; x: number; z: number; radius: number; node: number }
export interface RNode { id: number; x: number; z: number; y: number; edges: number[] }
export interface Profile { hw: number; sw: number; oc: number; hwy: boolean }
export interface REdge {
  id: number; a: number; b: number; cls: number; width: number; len: number; street?: StreetKind;
  xs: Float32Array; zs: Float32Array; ys: Float32Array; deck: Uint8Array;
  prof?: Profile; cum?: Float64Array; cutA?: number; cutB?: number;
}
export interface SignalApproach { edge: number; group: 0 | 1; tx: number; tz: number; stop: number }
export interface Signal { node: number; offset: number; approaches: SignalApproach[] }
export function signalPhase(s: Signal, group: number, time: number) {
  const t = (time + s.offset + (group ? 12 : 0)) % 24;
  return t < 9 ? 2 : t < 11 ? 1 : 0;
}
export interface RoadHit { d: number; edge: number; i: number; x: number; z: number; y: number }

const WIDTH = [14, 11, 8];
const SAMPLE = 8;
const GRADE = 0.13;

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

export const LIFT = { asphalt: 0.08, curb: 0.23, walk: 0.21, shoulder: 0.05, dip: 0.3 };
const BLEND = 14;
const SHOULDER = 4.4;
const OVER_H = 6.8;
const OVER_FLAT = 26;
const OVER_REACH = 108;

export function profileOf(e: REdge): Profile {
  const hwy = e.cls === RC.Highway;
  const hw = e.width * 0.5;
  const sw = hwy ? 1.8 : Math.max(1.7, sidewalkWidth(e.cls, e.street));
  return { hw, sw, oc: hw + sw, hwy };
}

export function profilePoints(p: Profile): [number, number][] {
  if (p.hwy) return [[p.hw - 0.05, LIFT.asphalt], [p.hw + 0.05, LIFT.shoulder], [p.oc, LIFT.shoulder]];
  return [[p.hw - 0.05, LIFT.asphalt], [p.hw + 0.1, LIFT.curb], [p.hw + 0.24, LIFT.curb], [p.hw + 0.34, LIFT.walk], [p.oc, LIFT.walk]];
}

export function liftAt(p: Profile, o: number) {
  const pts = profilePoints(p);
  if (o <= pts[0][0]) return LIFT.asphalt;
  for (let i = 1; i < pts.length; i++) {
    if (o <= pts[i][0]) return lerp(pts[i - 1][1], pts[i][1], (o - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]));
  }
  return pts[pts.length - 1][1];
}

export interface Zebra { x: number; z: number; nx: number; nz: number; h: number }

export interface SurfHit { y: number; o: number; s: number; edge: number; zone: number }

export class RoadNet {
  nodes: RNode[] = [];
  edges: REdge[] = [];
  hubs: Hub[] = [];
  city: CityPlan | null = null;
  signals = new Map<number, Signal>();
  private grid = new Map<number, number[]>();
  private deckGrid = new Map<number, number[]>();
  private ground: Float32Array | null = null;
  private flat: Float32Array | null = null;
  private cuts = new Float32Array(0);
  private zebraList: Zebra[] | null = null;
  private gn = 0;
  readonly gres = 4;
  private map: MapData;
  constructor(map: MapData) { this.map = map; }

  get zebras(): Zebra[] {
    if (this.zebraList) return this.zebraList;
    const out: Zebra[] = [];
    for (const nd of this.nodes) {
      if (nd.edges.length < 3) continue;
      for (const ei of nd.edges) {
        const e = this.edges[ei];
        const u = e.a === nd.id ? 0 : e.xs.length - 1;
        const v = e.a === nd.id ? Math.min(e.xs.length - 1, 2) : Math.max(0, e.xs.length - 3);
        let dx = e.xs[v] - e.xs[u], dz = e.zs[v] - e.zs[u];
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const hw = e.prof ? e.prof.hw : e.width / 2;
        const c = hw + 1.0 + 1.3;
        out.push({ x: nd.x + dx * c, z: nd.z + dz * c, nx: dz, nz: -dx, h: hw });
      }
    }
    this.zebraList = out;
    return out;
  }

  private key(cx: number, cz: number) { return (cx + 1024) * 2048 + (cz + 1024); }

  private prep() {
    for (const e of this.edges) {
      e.prof = profileOf(e);
      const n = e.xs.length, cum = new Float64Array(n);
      for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]);
      e.cum = cum;
    }
    this.cuts = new Float32Array(this.nodes.length);
    for (const nd of this.nodes) {
      if (nd.edges.length < 2) continue;
      if (nd.edges.length === 2) {
        const dir = (id: number) => {
          const e = this.edges[id], n = e.xs.length;
          const dx = e.a === nd.id ? e.xs[1] - e.xs[0] : e.xs[n - 2] - e.xs[n - 1];
          const dz = e.a === nd.id ? e.zs[1] - e.zs[0] : e.zs[n - 2] - e.zs[n - 1];
          const l = Math.hypot(dx, dz) || 1;
          return [dx / l, dz / l];
        };
        const [ax, az] = dir(nd.edges[0]), [bx, bz] = dir(nd.edges[1]);
        if (ax * bx + az * bz < -0.94) continue;
      }
      let m = 0;
      for (const id of nd.edges) m = Math.max(m, this.edges[id].prof!.oc);
      let cut = m + 0.6;
      for (let ia = 0; ia < nd.edges.length; ia++) for (let ib = ia + 1; ib < nd.edges.length; ib++) {
        const A = this.edges[nd.edges[ia]], B = this.edges[nd.edges[ib]];
        const need = A.prof!.oc + B.prof!.oc - 0.3;
        for (const [X, Y] of [[A, B], [B, A]] as [REdge, REdge][]) {
          const fromA = X.a === nd.id, nx = X.xs.length, ny = Y.xs.length;
          let clear = 0;
          for (let k = 1; k < nx; k++) {
            const i = fromA ? k : nx - 1 - k;
            const sx = fromA ? X.cum![i] : X.cum![nx - 1] - X.cum![i];
            if (sx > 75) break;
            let md = 1e9;
            for (let t = 0; t < ny; t++) {
              const j = Y.a === nd.id ? t : ny - 1 - t;
              const sy = Y.a === nd.id ? Y.cum![j] : Y.cum![ny - 1] - Y.cum![j];
              if (sy > 70) break;
              md = Math.min(md, Math.hypot(X.xs[i] - Y.xs[j], X.zs[i] - Y.zs[j]));
            }
            if (md < need) clear = sx;
          }
          if (clear > 0) cut = Math.max(cut, Math.min(A.prof!.hwy || B.prof!.hwy ? 70 : 30, clear + 1.2));
        }
      }
      this.cuts[nd.id] = cut;
    }
    for (const e of this.edges) {
      const len = e.cum![e.cum!.length - 1];
      let ca = this.cuts[e.a], cb = this.cuts[e.b];
      const room = Math.max(0, len - 3);
      if (ca + cb > room) { const k = room / (ca + cb || 1); ca *= k; cb *= k; }
      e.cutA = ca; e.cutB = cb;
      const n = e.ys.length, cum = e.cum!;
      const ya = this.nodes[e.a].y, yb = this.nodes[e.b].y;
      let za = ca > 0 ? ca + 8.5 : 0, zb = cb > 0 ? cb + 8.5 : 0;
      const need = Math.abs(ya - yb) / 0.1;
      const avail = len - need;
      if (za + zb > avail) {
        const extra = Math.max(0, avail - ca - cb);
        const wa = za > 0 ? 8.5 : 0, wb = zb > 0 ? 8.5 : 0;
        const k = wa + wb > 0 ? Math.min(1, extra / (wa + wb)) : 0;
        za = ca > 0 ? ca + wa * k : 0;
        zb = cb > 0 ? cb + wb * k : 0;
      }
      const flat = (from: number, zone: number, y0: number) => {
        if (zone <= 0) return;
        let dev = 0;
        for (let i = 0; i < n; i++) {
          const d = from === 0 ? cum[i] : len - cum[i];
          if (d <= zone + 14) dev = Math.max(dev, Math.abs(e.ys[i] - y0));
        }
        const other = from === 0 ? zb : za;
        const blend = Math.min(Math.max(10, dev / 0.06), Math.max(4, (len - zone - other) * 0.5));
        for (let i = 1; i < n - 1; i++) {
          if (e.deck[i]) continue;
          const d = from === 0 ? cum[i] : len - cum[i];
          if (d <= zone) e.ys[i] = y0;
          else if (d < zone + blend) e.ys[i] = lerp(y0, e.ys[i], smooth(zone, zone + blend, d));
        }
      };
      flat(0, za, ya);
      flat(1, zb, yb);
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 1; i < n - 1; i++) {
          if (e.deck[i]) continue;
          const lim = 0.15 * (cum[i] - cum[i - 1]);
          e.ys[i] = Math.min(e.ys[i - 1] + lim, Math.max(e.ys[i - 1] - lim, e.ys[i]));
        }
        for (let i = n - 2; i >= 1; i--) {
          if (e.deck[i]) continue;
          const lim = 0.15 * (cum[i + 1] - cum[i]);
          e.ys[i] = Math.min(e.ys[i + 1] + lim, Math.max(e.ys[i + 1] - lim, e.ys[i]));
        }
      }
    }
  }

  index() {
    this.prep();
    this.grid.clear();
    this.deckGrid.clear();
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
    this.bake();
  }

  private bake() {
    const H = this.map.half, R = this.gres;
    const n = Math.floor((H * 2) / R) + 1;
    const nat = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) nat[j * n + i] = this.map.heightAt(i * R - H, j * R - H);
    const ground = Float32Array.from(nat), flat = Float32Array.from(nat);
    const touched = new Uint8Array(n * n);
    const fbest = new Float32Array(n * n).fill(1e9);
    const ec = new Float32Array(n * n).fill(1e9);
    const ey = new Float32Array(n * n);
    const list: number[] = [];
    for (const e of this.edges) {
      const p = e.prof!;
      const reach = p.oc + SHOULDER + BLEND + 3;
      list.length = 0;
      for (let s = 0; s + 1 < e.xs.length; s++) {
        if (e.deck[s] || e.deck[s + 1]) continue;
        const ax = e.xs[s], az = e.zs[s], dx = e.xs[s + 1] - ax, dz = e.zs[s + 1] - az;
        const l2 = dx * dx + dz * dz || 1;
        const i0 = Math.max(0, Math.floor((Math.min(ax, ax + dx) - reach + H) / R)), i1 = Math.min(n - 1, Math.ceil((Math.max(ax, ax + dx) + reach + H) / R));
        const j0 = Math.max(0, Math.floor((Math.min(az, az + dz) - reach + H) / R)), j1 = Math.min(n - 1, Math.ceil((Math.max(az, az + dz) + reach + H) / R));
        for (let j = j0; j <= j1; j++) {
          for (let i = i0; i <= i1; i++) {
            const gx = i * R - H, gz = j * R - H;
            const t = Math.max(0, Math.min(1, ((gx - ax) * dx + (gz - az) * dz) / l2));
            const c = Math.hypot(ax + dx * t - gx, az + dz * t - gz) - p.oc;
            const k = j * n + i;
            if (ec[k] > 1e8) list.push(k);
            if (c < ec[k]) { ec[k] = c; ey[k] = e.ys[s] + (e.ys[s + 1] - e.ys[s]) * t; }
          }
        }
      }
      for (const k of list) {
        const c = ec[k], y = ey[k];
        ec[k] = 1e9;
        if (c >= SHOULDER + BLEND) continue;
        const f = c <= 0 ? y + 0.04 : c >= BLEND ? nat[k] : lerp(y + 0.04, nat[k], smooth(0, BLEND, c));
        const base = lerp(y - LIFT.dip, y - 0.1, smooth(-0.3, SHOULDER, c));
        const g = c <= SHOULDER ? base : lerp(base, nat[k], smooth(SHOULDER, SHOULDER + BLEND, c));
        if (!touched[k]) { touched[k] = 1; ground[k] = g; } else ground[k] = Math.min(ground[k], g);
        if (c < fbest[k]) { fbest[k] = c; flat[k] = f; }
      }
    }
    this.ground = ground;
    this.flat = flat;
    this.gn = n;
  }

  private static CE = new Int32Array(64);
  private static CO = new Float64Array(64);
  private static CY = new Float64Array(64);
  private static CS = new Float64Array(64);

  private surf(x: number, z: number, deckMode: boolean, refY: number | undefined, out: SurfHit): boolean {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    const gridMap = deckMode ? this.deckGrid : this.grid;
    const CE = RoadNet.CE, CO = RoadNet.CO, CY = RoadNet.CY, CS = RoadNet.CS;
    let nc = 0;
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        const list = gridMap.get(this.key(i, j));
        if (!list) continue;
        for (const ref of list) {
          const ei = (ref / 4096) | 0, si = ref % 4096;
          const e = this.edges[ei];
          const p = e.prof!;
          for (let sj = si - 1; sj <= si; sj++) {
            if (sj < 0 || sj + 1 >= e.xs.length) continue;
            const dk = e.deck[sj] || e.deck[sj + 1];
            if (deckMode ? !dk : !!dk) continue;
            const ax = e.xs[sj], az = e.zs[sj], dx = e.xs[sj + 1] - ax, dz = e.zs[sj + 1] - az;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
            const o = Math.hypot(ax + dx * t - x, az + dz * t - z);
            if (o > p.oc) continue;
            const y = e.ys[sj] + (e.ys[sj + 1] - e.ys[sj]) * t;
            if (deckMode && dk === DECK.Overpass && (refY === undefined || Math.abs(refY - y) > 2.6)) continue;
            const cum = e.cum!;
            const s = cum[sj] + (cum[sj + 1] - cum[sj]) * t;
            let k = 0;
            while (k < nc && CE[k] !== ei) k++;
            if (k === nc) { if (nc >= 64) continue; nc++; CE[k] = ei; CO[k] = 1e9; }
            if (o < CO[k]) { CO[k] = o; CY[k] = y; CS[k] = s; }
          }
        }
      }
    }
    if (!nc) return false;
    let bt = -1e9;
    for (let k = 0; k < nc; k++) {
      const e = this.edges[CE[k]];
      const len = e.cum![e.cum!.length - 1];
      const inCut = CS[k] < e.cutA! || CS[k] > len - e.cutB!;
      const top = CY[k] + (inCut ? LIFT.asphalt : liftAt(e.prof!, CO[k]));
      if (top > bt) { bt = top; out.edge = CE[k]; out.o = CO[k]; out.s = CS[k]; out.y = top; }
    }
    const e = this.edges[out.edge];
    const len = e.cum![e.cum!.length - 1];
    out.zone = out.s < e.cutA! || out.s > len - e.cutB! || out.o <= e.prof!.hw - 0.05 ? 0 : 1;
    return true;
  }

  private static HIT: SurfHit = { y: 0, o: 0, s: 0, edge: 0, zone: 0 };

  deckAt(x: number, z: number, refY?: number): number | null {
    const h = RoadNet.HIT;
    return this.surf(x, z, true, refY, h) ? h.y : null;
  }

  roadSurface(x: number, z: number, refY?: number, out: SurfHit = { y: 0, o: 0, s: 0, edge: 0, zone: 0 }): SurfHit | null {
    if (this.surf(x, z, true, refY, out)) return out;
    if (this.surf(x, z, false, undefined, out)) return out;
    return null;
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

  terrainH(x: number, z: number, trench = true) {
    const g = trench ? this.ground : this.flat;
    if (!g) return this.map.heightAt(x, z);
    const n = this.gn, R = this.gres, H = this.map.half;
    const fx = (x + H) / R, fz = (z + H) / R;
    const i0 = Math.max(0, Math.min(n - 2, Math.floor(fx))), j0 = Math.max(0, Math.min(n - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - i0)), tz = Math.max(0, Math.min(1, fz - j0));
    const a = g[j0 * n + i0], b = g[j0 * n + i0 + 1], c = g[(j0 + 1) * n + i0], d = g[(j0 + 1) * n + i0 + 1];
    if (tx + tz <= 1) return a + tx * (b - a) + tz * (c - a);
    return (1 - tz) * b + (1 - tx) * c + (tx + tz - 1) * d;
  }

  groundAt(x: number, z: number) {
    const h = RoadNet.HIT;
    if (this.ground && this.surf(x, z, false, undefined, h)) return h.y;
    return this.terrainH(x, z, true);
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
  const deg = new Int32Array(sx.length);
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
      const dab = rr * 2;
      for (const c of near(mx, mz, dab)) {
        if (c === a || c === b) continue;
        if (Math.max(Math.hypot(sx[c] - sx[a], sz[c] - sz[a]), Math.hypot(sx[c] - sx[b], sz[c] - sz[b])) < dab * 0.94) { blocked = true; break; }
      }
      if (blocked) continue;
      const pts = bend(a, b, 0.035);
      if (!checkPoly(pts, 64, 0.2)) continue;
      pairSeen.add(pairKey(a, b));
      link(a, b);
      deg[a]++; deg[b]++;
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
  const hubPairs = new Set<number>();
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
    hubPairs.add(pairKey(bi, bj));
  }
  const extra: { i: number; j: number; d: number }[] = [];
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      if (hubPairs.has(pairKey(i, j))) continue;
      const d = Math.hypot(live[i].x - live[j].x, live[i].z - live[j].z);
      if (d < 900) extra.push({ i, j, d });
    }
  }
  extra.sort((p, q) => p.d - q.d);
  for (const e of extra.slice(0, 3)) hubEdges.push([e.i, e.j]);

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

  const cityUsed = new Set<number>(planned?.streets.flatMap((q) => [q.a, q.b]) ?? []);
  const gate = (hub: Hub, tx: number, tz: number) => {
    let best = hub.node, bd = 1e18;
    for (let i = 0; i < sx.length; i++) {
      if (sh[i] !== hub.id || (planned && hub.kind === 'city' ? !cityUsed.has(i) : deg[i] === 0)) continue;
      if (Math.hypot(sx[i] - hub.x, sz[i] - hub.z) > hub.radius * 0.85) continue;
      const d = (sx[i] - tx) ** 2 + (sz[i] - tz) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  for (const [i, j] of hubEdges) {
    const a = gate(live[i], live[j].x, live[j].z), b = gate(live[j], live[i].x, live[i].z);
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
    const clear = stops.every((q) => Math.abs(q - c.so) > OVER_REACH + 12) && c.so > OVER_REACH + 12 && poly.total - c.so > OVER_REACH + 12;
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
        const lift = OVER_H * smooth(OVER_REACH, OVER_FLAT, Math.abs(s - sc));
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
