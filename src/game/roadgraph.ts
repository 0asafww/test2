// Ortak yol grafiği (Faz 2 / M2.2). Tek kaynak: physics.ts ızgarası (roadC, P). Şehir planı DEĞİŞTİRİLMEZ;
// graf yalnızca ızgaradan türetilir. GPS rotası, trafik/yaya/ambulans aynı grafiği kullanır.
// A* ikili yığınla çalışır ve rota önbelleği tutar (kapalı kenar değişince temizlenir).
import { NB, P, roadC } from './physics';

export interface GNode { id: number; k: number; l: number; x: number; z: number }
export interface GEdge { a: number; b: number; len: number; lanes: number; closed: boolean }
const N = NB + 1;                               // yol çizgisi sayısı (0..NB)
export const nodeId = (k: number, l: number) => k * N + l;

/** İkili yığın (A* açık kümesi). Küçük f değeri önce çıkar. */
class MinHeap {
  private ids: number[] = [];
  private fs: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, f: number) {
    this.ids.push(id); this.fs.push(f);
    let i = this.ids.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.fs[p] <= this.fs[i]) break;
      this.swap(i, p); i = p;
    }
  }
  pop(): number {
    const top = this.ids[0];
    const lastId = this.ids.pop()!;
    const lastF = this.fs.pop()!;
    if (this.ids.length) {
      this.ids[0] = lastId; this.fs[0] = lastF;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.ids.length && this.fs[l] < this.fs[m]) m = l;
        if (r < this.ids.length && this.fs[r] < this.fs[m]) m = r;
        if (m === i) break;
        this.swap(i, m); i = m;
      }
    }
    return top;
  }
  private swap(a: number, b: number) {
    const ti = this.ids[a]; this.ids[a] = this.ids[b]; this.ids[b] = ti;
    const tf = this.fs[a]; this.fs[a] = this.fs[b]; this.fs[b] = tf;
  }
}

export class RoadGraph {
  nodes: GNode[] = []; edges: GEdge[] = []; adj: number[][] = [];
  private closedSet = new Set<string>();
  private cache = new Map<string, number[] | null>();
  constructor() {
    for (let k = 0; k < N; k++) for (let l = 0; l < N; l++) this.nodes.push({ id: nodeId(k, l), k, l, x: roadC(k), z: roadC(l) });
    this.adj = this.nodes.map(() => []);
    const add = (a: number, b: number) => { const e: GEdge = { a, b, len: P, lanes: 4, closed: false }; this.edges.push(e); this.adj[a].push(b); this.adj[b].push(a); };
    for (let k = 0; k < N; k++) for (let l = 0; l < N; l++) { if (k + 1 < N) add(nodeId(k, l), nodeId(k + 1, l)); if (l + 1 < N) add(nodeId(k, l), nodeId(k, l + 1)); }
  }
  private key(a: number, b: number) { return a < b ? a + '-' + b : b + '-' + a; }
  setClosed(a: number, b: number, closed: boolean) {
    const k = this.key(a, b);
    if (closed) this.closedSet.add(k); else this.closedSet.delete(k);
    this.cache.clear();
  }
  isClosed(a: number, b: number) { return this.closedSet.has(this.key(a, b)); }
  nearest(x: number, z: number): number {
    const k = Math.max(0, Math.min(NB, Math.round(x / P + NB / 2))), l = Math.max(0, Math.min(NB, Math.round(z / P + NB / 2)));
    return nodeId(k, l);
  }
  /** A* (Manhattan sezgisi). Kapalı kenarlar atlanır; yol yoksa null. Sonuç önbelleklenir. */
  path(from: number, to: number): number[] | null {
    if (from === to) return [from];
    const ck = from + '>' + to;
    if (this.cache.has(ck)) return this.cache.get(ck)!;
    const res = this.astar(from, to);
    if (this.cache.size > 512) this.cache.clear();
    this.cache.set(ck, res);
    return res;
  }
  private astar(from: number, to: number): number[] | null {
    const n = this.nodes.length;
    const g = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const h = (i: number) => Math.abs(this.nodes[i].x - this.nodes[to].x) + Math.abs(this.nodes[i].z - this.nodes[to].z);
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
        const tg = g[cur] + P;
        if (tg < g[nb]) { g[nb] = tg; prev[nb] = cur; heap.push(nb, tg + h(nb)); }
      }
    }
    return null;
  }
  /** Noktayı en yakın yol eksenine (kaldırımdan yola) iz düşürür. */
  snap(x: number, z: number): [number, number] {
    const k = Math.max(0, Math.min(NB, Math.round(x / P + NB / 2))), l = Math.max(0, Math.min(NB, Math.round(z / P + NB / 2)));
    const ax = roadC(k), az = roadC(l);
    const cx = Math.max(-roadC(0) * -1, Math.min(roadC(NB), x)), cz = Math.max(roadC(0), Math.min(roadC(NB), z));
    return Math.abs(x - ax) <= Math.abs(z - az) ? [ax, cz] : [cx, az];
  }
  /** Dünya koordinatından koordinata nokta dizisi (başlangıç, yola iz düşüm, düğümler, hedef). */
  route(fx: number, fz: number, tx: number, tz: number): [number, number][] | null {
    const s0 = this.snap(fx, fz), s1 = this.snap(tx, tz);
    const p = this.path(this.nearest(s0[0], s0[1]), this.nearest(s1[0], s1[1])); if (!p) return null;
    const pts: [number, number][] = [[fx, fz], s0];
    for (const id of p) pts.push([this.nodes[id].x, this.nodes[id].z]);
    pts.push(s1, [tx, tz]);
    return pts;
  }
  toJSON() { return { P, N, nodes: this.nodes.map((n) => [n.k, n.l, +n.x.toFixed(3), +n.z.toFixed(3)]), edges: this.edges.map((e) => [e.a, e.b, +e.len.toFixed(3), e.lanes]) }; }
}
export const ROADS = new RoadGraph();
