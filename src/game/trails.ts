import type { RoadNet } from './roadnet';

export interface TrailEnv {
  x0: number;
  z0: number;
  size: number;
  seed: number;
  roads: RoadNet;
  isWater(x: number, z: number): boolean;
  slopeAt(x: number, z: number): number;
  blocked(x: number, z: number, pad: number): boolean;
}

export interface TrailPoint { x: number; z: number }

const CELL = 4;
const EDGE_GAP = 3;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(x: number, z: number, seed: number) {
  let h = Math.imul(x * 374761393 + z * 668265263 + seed, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function corridorGap(env: TrailEnv, x: number, z: number) {
  const p = env.roads.profileAt(x, z, 24);
  return p ? p.d - p.edge : 99;
}

function clear(env: TrailEnv, x: number, z: number, gap: number, pad: number) {
  if (env.isWater(x, z) || env.slopeAt(x, z) > 0.34) return false;
  if (env.roads.deckAt(x, z) !== null) return false;
  if (corridorGap(env, x, z) < gap) return false;
  return !env.blocked(x, z, pad);
}

class MinQueue {
  private ids: number[] = [];
  private fs: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, f: number) {
    let i = this.ids.length;
    this.ids.push(id); this.fs.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.fs[p] <= this.fs[i]) break;
      [this.ids[p], this.ids[i]] = [this.ids[i], this.ids[p]];
      [this.fs[p], this.fs[i]] = [this.fs[i], this.fs[p]];
      i = p;
    }
  }
  pop() {
    const top = this.ids[0];
    const lastId = this.ids.pop()!, lastF = this.fs.pop()!;
    if (this.ids.length) {
      this.ids[0] = lastId; this.fs[0] = lastF;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.ids.length && this.fs[l] < this.fs[m]) m = l;
        if (r < this.ids.length && this.fs[r] < this.fs[m]) m = r;
        if (m === i) break;
        [this.ids[m], this.ids[i]] = [this.ids[i], this.ids[m]];
        [this.fs[m], this.fs[i]] = [this.fs[i], this.fs[m]];
        i = m;
      }
    }
    return top;
  }
}

function chaikin(pts: TrailPoint[], rounds: number) {
  let out = pts;
  for (let r = 0; r < rounds; r++) {
    const next: TrailPoint[] = [out[0]];
    for (let i = 0; i < out.length - 1; i++) {
      const a = out[i], b = out[i + 1];
      next.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    next.push(out[out.length - 1]);
    out = next;
  }
  return out;
}

function resample(pts: TrailPoint[], step: number) {
  const out: TrailPoint[] = [pts[0]];
  let carry = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let t = step - carry;
    while (t <= len) {
      out.push({ x: a.x + ((b.x - a.x) * t) / len, z: a.z + ((b.z - a.z) * t) / len });
      t += step;
    }
    carry = len - (t - step);
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function buildTrails(env: TrailEnv): TrailPoint[][] {
  const rnd = rng(env.seed);
  const margin = 8;
  const n = Math.floor((env.size - margin * 2) / CELL);
  const ox = env.x0 + margin, oz = env.z0 + margin;
  const cx = (i: number) => ox + (i + 0.5) * CELL, cz = (j: number) => oz + (j + 0.5) * CELL;
  const open = new Uint8Array(n * n), near = new Uint8Array(n * n);
  const starts: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = cx(i), z = cz(j);
    if (!clear(env, x, z, EDGE_GAP, 2.6)) continue;
    open[j * n + i] = 1;
    const g = corridorGap(env, x, z);
    if (g < EDGE_GAP + 4) { near[j * n + i] = 1; starts.push(j * n + i); }
  }
  const out: TrailPoint[][] = [];
  if (starts.length < 2) return out;
  const dist = new Float32Array(n * n), prev = new Int32Array(n * n);
  for (let attempt = 0; attempt < 10 && out.length < 2; attempt++) {
    const s = starts[Math.floor(rnd() * starts.length)];
    const si = s % n, sj = (s / n) | 0;
    const cand = starts.filter((q) => {
      const d = Math.hypot(((q % n) - si) * CELL, (((q / n) | 0) - sj) * CELL);
      return d > 50 && d < 150;
    });
    if (!cand.length) continue;
    const goal = cand[Math.floor(rnd() * cand.length)];
    const gi = goal % n, gj = (goal / n) | 0;
    dist.fill(1e9); prev.fill(-1);
    const q = new MinQueue();
    dist[s] = 0; q.push(s, 0);
    const seed = (env.seed & 0xffff) + attempt * 977;
    let found = false;
    while (q.size) {
      const cur = q.pop();
      if (cur === goal) { found = true; break; }
      const ci = cur % n, cj = (cur / n) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const nid = nj * n + ni;
        if (!open[nid]) continue;
        if (di && dj && (!open[cj * n + ni] || !open[nj * n + ci])) continue;
        const step = di && dj ? 1.414 : 1;
        const c = step * (1 + 2.6 * hash2(ni, nj, seed) + (near[nid] ? 0.5 : 0)) + 5 * env.slopeAt(cx(ni), cz(nj));
        const nd = dist[cur] + c;
        if (nd < dist[nid]) {
          dist[nid] = nd; prev[nid] = cur;
          q.push(nid, nd + Math.hypot(ni - gi, nj - gj) * 1.2);
        }
      }
    }
    if (!found) continue;
    const cells: TrailPoint[] = [];
    for (let c = goal; c !== -1; c = prev[c]) cells.push({ x: cx(c % n), z: cz((c / n) | 0) });
    cells.reverse();
    if (cells.length < 12) continue;
    const straight = Math.hypot(cells[0].x - cells[cells.length - 1].x, cells[0].z - cells[cells.length - 1].z);
    let len = 0;
    for (let i = 1; i < cells.length; i++) len += Math.hypot(cells[i].x - cells[i - 1].x, cells[i].z - cells[i - 1].z);
    if (len > straight * 2.4) continue;
    const smooth = resample(chaikin(cells, 3), 2.2);
    if (!smooth.every((p) => clear(env, p.x, p.z, 1.8, 1.2))) continue;
    if (out.length) {
      let shared = 0;
      for (const p of smooth) if (out.some((o) => o.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 6))) shared++;
      if (shared > smooth.length * 0.12) continue;
    }
    out.push(smooth);
  }
  return out;
}
