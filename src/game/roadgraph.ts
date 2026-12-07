// Ortak yol grafiği (Faz 2 / M2.2). Tek kaynak: physics.ts ızgarası (roadC, P). Şehir planı DEĞİŞTİRİLMEZ;
// graf yalnızca ızgaradan türetilir. GPS rotası, ileride trafik/yaya/ambulans aynı grafiği kullanır.
import { NB, P, roadC } from './physics';

export interface GNode { id: number; k: number; l: number; x: number; z: number }
export interface GEdge { a: number; b: number; len: number; lanes: number; closed: boolean }
const N = NB + 1;                               // yol çizgisi sayısı (0..NB)
export const nodeId = (k: number, l: number) => k * N + l;

export class RoadGraph {
  nodes: GNode[] = []; edges: GEdge[] = []; adj: number[][] = [];
  private closedSet = new Set<string>();
  constructor() {
    for (let k = 0; k < N; k++) for (let l = 0; l < N; l++) this.nodes.push({ id: nodeId(k, l), k, l, x: roadC(k), z: roadC(l) });
    this.adj = this.nodes.map(() => []);
    const add = (a: number, b: number) => { const e: GEdge = { a, b, len: P, lanes: 4, closed: false }; this.edges.push(e); this.adj[a].push(b); this.adj[b].push(a); };
    for (let k = 0; k < N; k++) for (let l = 0; l < N; l++) { if (k + 1 < N) add(nodeId(k, l), nodeId(k + 1, l)); if (l + 1 < N) add(nodeId(k, l), nodeId(k, l + 1)); }
  }
  private key(a: number, b: number) { return a < b ? a + '-' + b : b + '-' + a; }
  setClosed(a: number, b: number, closed: boolean) { const k = this.key(a, b); if (closed) this.closedSet.add(k); else this.closedSet.delete(k); }
  isClosed(a: number, b: number) { return this.closedSet.has(this.key(a, b)); }
  nearest(x: number, z: number): number {
    const k = Math.max(0, Math.min(NB, Math.round(x / P + NB / 2))), l = Math.max(0, Math.min(NB, Math.round(z / P + NB / 2)));
    return nodeId(k, l);
  }
  /** A* (Manhattan sezgisi). Kapalı kenarlar atlanır; yol yoksa null. */
  path(from: number, to: number): number[] | null {
    if (from === to) return [from];
    const g = new Map<number, number>([[from, 0]]), prev = new Map<number, number>(), open = new Set<number>([from]);
    const h = (i: number) => Math.abs(this.nodes[i].x - this.nodes[to].x) + Math.abs(this.nodes[i].z - this.nodes[to].z);
    const f = new Map<number, number>([[from, h(from)]]);
    while (open.size) {
      let cur = -1, best = Infinity; for (const o of open) { const v = f.get(o)!; if (v < best) { best = v; cur = o; } }
      if (cur === to) { const out = [cur]; while (prev.has(cur)) { cur = prev.get(cur)!; out.push(cur); } return out.reverse(); }
      open.delete(cur);
      for (const nb of this.adj[cur]) {
        if (this.isClosed(cur, nb)) continue;
        const tg = g.get(cur)! + P;
        if (tg < (g.get(nb) ?? Infinity)) { prev.set(nb, cur); g.set(nb, tg); f.set(nb, tg + h(nb)); open.add(nb); }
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
