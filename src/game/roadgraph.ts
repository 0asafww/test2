import { WM } from './worldmap';
import { RC, signalPhase } from './roadnet';
import { sidewalkWidth } from './urbanlayout';
import { districtKindAt } from './districtstyle';
import { MinHeap } from './minheap';

export interface GNode { id: number; x: number; z: number; y: number }
export interface GEdge { a: number; b: number; len: number; lanes: number; closed: boolean }
export interface RoadSpot { x: number; z: number; yaw: number; edge: number; i: number; dir: number }
export interface RoadFollower { x: number; z: number; yaw: number; edge: number; edgeDir: number; pi: number; prevA: number; nodeA: number }

export class RoadGraph {
  nodes: GNode[] = WM.roads.nodes;
  edges: GEdge[] = [];
  adj: number[][] = [];
  private closedSet = new Set<string>();
  private cache = new Map<string, number[] | null>();
  private between = new Map<string, number>();
  constructor() {
    const net = WM.roads;
    this.adj = net.nodes.map(() => []);
    for (const e of net.edges) {
      this.edges.push({ a: e.a, b: e.b, len: e.len, lanes: e.cls === RC.Street ? 2 : 4, closed: false });
      this.adj[e.a].push(e.b);
      this.adj[e.b].push(e.a);
      this.between.set(this.key(e.a, e.b), e.id);
    }
  }
  private key(a: number, b: number) { return a < b ? a + '-' + b : b + '-' + a; }
  edgeBetween(a: number, b: number) { return this.between.get(this.key(a, b)) ?? -1; }
  setClosed(a: number, b: number, closed: boolean) {
    const k = this.key(a, b);
    if (closed) this.closedSet.add(k); else this.closedSet.delete(k);
    this.cache.clear();
  }
  isClosed(a: number, b: number) { return this.closedSet.has(this.key(a, b)); }
  nearest(x: number, z: number): number { return WM.roads.nearestNode(x, z); }
  path(from: number, to: number): number[] | null {
    if (from === to) return [from];
    const ck = from + '>' + to;
    if (this.cache.has(ck)) return this.cache.get(ck)!;
    const res = this.astar(from, to);
    if (this.cache.size > 4096) this.cache.clear();
    this.cache.set(ck, res);
    return res;
  }
  private astar(from: number, to: number): number[] | null {
    const n = this.nodes.length;
    const g = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const h = (i: number) => Math.hypot(this.nodes[i].x - this.nodes[to].x, this.nodes[i].z - this.nodes[to].z);
    const heap = new MinHeap();
    g[from] = 0; heap.push(from, h(from));
    while (heap.size) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      if (cur === to) {
        const out = [cur];
        let c = cur;
        while (prev[c] >= 0) { c = prev[c]; out.push(c); }
        return out.reverse();
      }
      closed[cur] = 1;
      for (const nb of this.adj[cur]) {
        if (this.isClosed(cur, nb)) continue;
        const tg = g[cur] + this.edges[this.edgeBetween(cur, nb)].len;
        if (tg < g[nb]) { g[nb] = tg; prev[nb] = cur; heap.push(nb, tg + h(nb)); }
      }
    }
    return null;
  }
  snap(x: number, z: number): [number, number] {
    const hit = WM.roads.nearest(x, z, 240, true);
    if (hit) return [hit.x, hit.z];
    const n = this.nodes[this.nearest(x, z)];
    return [n.x, n.z];
  }
  private anchor(x: number, z: number) {
    const net = WM.roads;
    const hit = net.nearest(x, z, 240, true);
    if (hit) return { edge: hit.edge, i: hit.i };
    const n = net.nodes[this.nearest(x, z)];
    if (!n || !n.edges.length) return null;
    const e = net.edges[n.edges[0]];
    return { edge: e.id, i: e.a === n.id ? 0 : e.xs.length - 1 };
  }
  private slice(edge: number, from: number, to: number): [number, number][] {
    const e = WM.roads.edges[edge], step = from <= to ? 1 : -1;
    const out: [number, number][] = [];
    for (let i = from; ; i += step) {
      out.push([e.xs[i], e.zs[i]]);
      if (i === to) break;
    }
    return out;
  }
  private span(edge: number, from: number, to: number) {
    const pts = this.slice(edge, from, to);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return len;
  }
  route(fx: number, fz: number, tx: number, tz: number): [number, number][] | null {
    const net = WM.roads;
    const s = this.anchor(fx, fz), t = this.anchor(tx, tz);
    if (!s || !t) return null;
    const se = net.edges[s.edge], te = net.edges[t.edge];
    const ends = (e: typeof se, i: number): [number, number, number][] => [[e.a, 0, this.span(e.id, i, 0)], [e.b, e.xs.length - 1, this.span(e.id, i, e.xs.length - 1)]];
    let best: { cost: number; path: number[]; si: number; ti: number } | null = null;
    for (const [sn, si, sl] of ends(se, s.i)) for (const [tn, ti, tl] of ends(te, t.i)) {
      const path = this.path(sn, tn);
      if (!path) continue;
      let cost = sl + tl;
      for (let k = 1; k < path.length; k++) cost += this.edges[this.edgeBetween(path[k - 1], path[k])].len;
      if (!best || cost < best.cost) best = { cost, path, si, ti };
    }
    let road: [number, number][];
    if (s.edge === t.edge && (!best || this.span(s.edge, s.i, t.i) <= best.cost)) road = this.slice(s.edge, s.i, t.i);
    else {
      if (!best) return null;
      road = this.slice(s.edge, s.i, best.si);
      for (let k = 1; k < best.path.length; k++) {
        const e = net.edges[this.edgeBetween(best.path[k - 1], best.path[k])];
        const forward = e.a === best.path[k - 1];
        road.push(...this.slice(e.id, forward ? 0 : e.xs.length - 1, forward ? e.xs.length - 1 : 0).slice(1));
      }
      road.push(...this.slice(t.edge, best.ti, t.i).slice(1));
    }
    return [[fx, fz], ...road, [tx, tz]];
  }
  private tangent(edge: number, i: number, dir: number): [number, number] {
    const e = WM.roads.edges[edge], n = e.xs.length;
    const i0 = Math.max(0, Math.min(n - 1, i)), i1 = Math.max(0, Math.min(n - 1, i + dir));
    let dx = e.xs[i1] - e.xs[i0], dz = e.zs[i1] - e.zs[i0];
    if (dx === 0 && dz === 0) { dx = e.xs[n - 1] - e.xs[0]; dz = e.zs[n - 1] - e.zs[0]; if (dir < 0) { dx = -dx; dz = -dz; } }
    const l = Math.hypot(dx, dz) || 1;
    return [dx / l, dz / l];
  }
  spotAt(edge: number, i: number, dir: number, lane = 0.25): RoadSpot {
    return this.spotOff(edge, i, dir, WM.roads.edges[edge].width * lane);
  }
  spotOff(edge: number, i: number, dir: number, off: number): RoadSpot {
    const e = WM.roads.edges[edge];
    const [dx, dz] = this.tangent(edge, i, dir);
    return { x: e.xs[i] - dz * off, z: e.zs[i] + dx * off, yaw: Math.atan2(dx, dz), edge, i, dir };
  }
  randomSpot(px: number, pz: number, minD: number, maxD: number, tries = 30, allowDeck = false): RoadSpot | null {
    const edges = WM.roads.edges;
    for (let t = 0; t < tries; t++) {
      const e = edges[Math.floor(Math.random() * edges.length)];
      const i = Math.floor(Math.random() * e.xs.length);
      if (!allowDeck && e.deck[i] !== 0) continue;
      const dir = Math.random() < 0.5 ? 1 : -1;
      const s = this.spotAt(e.id, i, dir);
      const d = Math.hypot(s.x - px, s.z - pz);
      if (d >= minD && d <= maxD) return s;
    }
    return null;
  }
  place(c: RoadFollower): boolean {
    let hit = WM.roads.nearest(c.x, c.z, 70, false);
    if (!hit) {
      // Yol 70 m içinde yoksa en yakın düğüme snap et; takılı kalmasın.
      const nid = WM.roads.nearestNode(c.x, c.z);
      if (nid < 0 || nid >= this.nodes.length) return false;
      const rnd = WM.roads.nodes[nid];
      if (!rnd || !rnd.edges.length) return false;
      const eid = rnd.edges[0];
      const e = WM.roads.edges[eid];
      const i = e.a === nid ? 0 : e.xs.length - 1;
      hit = { d: 0, edge: eid, i, x: e.xs[i], z: e.zs[i], y: e.ys[i] } as any;
    }
    const [dx, dz] = this.tangent(hit!.edge, hit!.i, 1);
    const dir = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw) >= 0 ? 1 : -1;
    const e = WM.roads.edges[hit!.edge];
    c.edge = hit!.edge; c.edgeDir = dir; c.pi = hit!.i;
    c.prevA = dir > 0 ? e.a : e.b; c.nodeA = dir > 0 ? e.b : e.a;
    if (c.nodeA < 0 || c.nodeA >= this.nodes.length) c.nodeA = this.nodes.length > 0 ? 0 : c.nodeA;
    return true;
  }
  adopt(c: RoadFollower, s: RoadSpot) {
    if (!s || s.edge < 0 || !WM.roads.edges[s.edge]) { this.place(c); return; }
    const e = WM.roads.edges[s.edge];
    c.edge = s.edge; c.edgeDir = s.dir; c.pi = s.i;
    c.prevA = s.dir > 0 ? e.a : e.b; c.nodeA = s.dir > 0 ? e.b : e.a;
    if (c.nodeA < 0 || c.nodeA >= this.nodes.length) this.place(c);
  }
  advance(c: RoadFollower, look: number): [number, number, number] {
    const e = WM.roads.edges[c.edge];
    if (!e) { this.place(c); return [c.x, c.z, 0]; }
    return this.advanceOff(c, look, e.width * 0.25);
  }
  sideOf(c: RoadFollower): number {
    const e = WM.roads.edges[c.edge];
    const i = Math.max(0, Math.min(e.xs.length - 1, c.pi));
    const [tx, tz] = this.tangent(c.edge, i, c.edgeDir);
    return (c.x - e.xs[i]) * -tz + (c.z - e.zs[i]) * tx >= 0 ? 1 : -1;
  }
  sidewalkOffset(edge: number, side: number) {
    const e = WM.roads.edges[edge];
    // Yaya kaldırımın ortasında yürür: semt kimliği kaldırımı genişletir/daraltır.
    const kind = districtKindAt(WM.roads.city?.districts ?? [], e.xs[e.xs.length >> 1], e.zs[e.zs.length >> 1]);
    return side * (e.width * 0.5 + (sidewalkWidth(e.cls, e.street, kind ?? undefined) || 1.8) * 0.63);
  }
  stopDistance(c: RoadFollower, time: number): number | null {
    const s = WM.roads.signals.get(c.nodeA);
    if (!s) return null;
    const a = s.approaches.find((q) => q.edge === c.edge);
    if (!a || signalPhase(s, a.group, time) === 2) return null;
    const n = this.nodes[c.nodeA];
    const d = (c.x - n.x) * a.tx + (c.z - n.z) * a.tz - a.stop;
    return d < -2.2 || d > 23 ? null : Math.max(0, d);
  }
  advanceOff(c: RoadFollower, look: number, off: number): [number, number, number] {
    if (!WM.roads.edges[c.edge] || c.nodeA < 0 || c.nodeA >= this.nodes.length) {
      const ok = this.place(c);
      if (!ok) return [c.x, c.z, 0];
    }
    const e = WM.roads.edges[c.edge], n = e.xs.length;
    let i = c.pi;
    for (;;) {
      const ni = i + c.edgeDir;
      if (ni < 0 || ni >= n) break;
      const d0 = (e.xs[i] - c.x) ** 2 + (e.zs[i] - c.z) ** 2, d1 = (e.xs[ni] - c.x) ** 2 + (e.zs[ni] - c.z) ** 2;
      if (d1 <= d0) i = ni; else break;
    }
    c.pi = i;
    let j = i, acc = 0;
    while (acc < look) {
      const nj = j + c.edgeDir;
      if (nj < 0 || nj >= n) break;
      acc += Math.hypot(e.xs[nj] - e.xs[j], e.zs[nj] - e.zs[j]);
      j = nj;
    }
    const s = this.spotOff(c.edge, j, c.edgeDir, off);
    // Kalan mesafe kenar boyunca ölçülür. Düğüme kuş uçuşu uzaklık, kaldırımda
    // yürüyen yaya/hayvan için hiç 2.4 m altına inmiyordu: NPC kenar sonunda kilitleniyordu.
    let de = 0;
    if (c.edgeDir > 0) {
      for (let k = i; k < n - 1; k++) de += Math.hypot(e.xs[k + 1] - e.xs[k], e.zs[k + 1] - e.zs[k]);
    } else {
      for (let k = i; k > 0; k--) de += Math.hypot(e.xs[k - 1] - e.xs[k], e.zs[k - 1] - e.zs[k]);
    }
    return [s.x, s.z, Number.isFinite(de) ? de : 0];
  }
  pickNext(c: RoadFollower, target?: number, avoid?: [number, number]) {
    const node = c.nodeA, net = WM.roads, nd = net.nodes[node];
    if (!nd || !nd.edges.length) { this.place(c); return; }
    const hx = Math.sin(c.yaw), hz = Math.cos(c.yaw);
    let wanted = -1;
    if (target !== undefined && target !== node) {
      const p = this.path(node, target);
      if (p && p.length > 1) wanted = this.edgeBetween(node, p[1]);
    }
    const opts: { id: number; w: number }[] = [];
    for (const eid of nd.edges) {
      const e = net.edges[eid], other = e.a === node ? e.b : e.a;
      if (this.isClosed(node, other)) continue;
      if (eid === c.edge && nd.edges.length > 1) continue;
      const dir = e.a === node ? 1 : -1;
      const [dx, dz] = this.tangent(eid, dir > 0 ? 0 : e.xs.length - 1, dir);
      let w = 1 + Math.max(0, dx * hx + dz * hz) * 2;
      if (wanted >= 0) w = eid === wanted ? 1000 : 0.01;
      else if (avoid) { const o = net.nodes[other]; w = 0.05 + Math.hypot(o.x - avoid[0], o.z - avoid[1]) ** 2; }
      opts.push({ id: eid, w });
    }
    if (!opts.length) {
      c.edgeDir = -c.edgeDir;
      const e = net.edges[c.edge];
      c.prevA = c.nodeA; c.nodeA = c.prevA === e.a ? e.b : e.a;
      return;
    }
    let sum = 0; for (const o of opts) sum += o.w;
    let r = Math.random() * sum, ch = opts[0];
    for (const o of opts) { r -= o.w; if (r <= 0) { ch = o; break; } }
    const e = net.edges[ch.id], dir = e.a === node ? 1 : -1;
    c.prevA = node; c.nodeA = dir > 0 ? e.b : e.a;
    c.edge = ch.id; c.edgeDir = dir; c.pi = dir > 0 ? 0 : e.xs.length - 1;
  }
}
export const ROADS = new RoadGraph();
