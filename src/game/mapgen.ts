export const SEA_LEVEL = -0.55;
export const MAP_HALF = 1200;
export const MAP_CELL = 8;
export const MAP_N = (MAP_HALF * 2) / MAP_CELL + 1;
const NO_WATER = -1e9;

export const enum Surface { Water = 0, Sand = 1, Rock = 2, Grass = 3, Forest = 4, Alpine = 5 }

export interface RiverPoint { x: number; z: number; level: number; width: number }
export interface Lake { x: number; z: number; r: number; level: number }
export interface MapData {
  seed: number;
  half: number;
  cell: number;
  n: number;
  heights: Float32Array;
  waterLevels: Float32Array;
  slopes: Float32Array;
  surfaces: Uint8Array;
  river: RiverPoint[];
  lakes: Lake[];
  heightAt(x: number, z: number): number;
  slopeAt(x: number, z: number): number;
  waterLevelAt(x: number, z: number): number;
  isWater(x: number, z: number): boolean;
  waterDepthAt(x: number, z: number): number;
  surfaceAt(x: number, z: number): Surface;
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): void;
  inBounds(x: number, z: number): boolean;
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

function makeNoise(seed: number) {
  const hash = (ix: number, iz: number) => {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const value = (x: number, z: number) => {
    const ix = Math.floor(x), iz = Math.floor(z);
    const fx = x - ix, fz = z - iz;
    const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
    const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const a = hash(ix, iz), b = hash(ix + 1, iz), c = hash(ix, iz + 1), d = hash(ix + 1, iz + 1);
    return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
  };
  const fbm = (x: number, z: number, oct: number) => {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      s += value(x * f + i * 31.7, z * f - i * 17.3) * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return s / norm;
  };
  const ridged = (x: number, z: number, oct: number) => {
    let s = 0, amp = 0.5, f = 1, norm = 0;
    for (let i = 0; i < oct; i++) {
      const v = 1 - Math.abs(value(x * f + i * 13.1, z * f + i * 7.9) * 2 - 1);
      s += v * v * amp;
      norm += amp;
      amp *= 0.5;
      f *= 2.1;
    }
    return s / norm;
  };
  return { value, fbm, ridged };
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

class MinHeap {
  private ids: number[] = [];
  private fs: number[] = [];
  get size() { return this.ids.length; }
  push(id: number, f: number) {
    this.ids.push(id);
    this.fs.push(f);
    let i = this.ids.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.fs[p] <= this.fs[i]) break;
      const ti = this.ids[i]; this.ids[i] = this.ids[p]; this.ids[p] = ti;
      const tf = this.fs[i]; this.fs[i] = this.fs[p]; this.fs[p] = tf;
      i = p;
    }
  }
  pop() {
    const top = this.ids[0];
    const li = this.ids.pop()!;
    const lf = this.fs.pop()!;
    if (this.ids.length) {
      this.ids[0] = li;
      this.fs[0] = lf;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < this.ids.length && this.fs[l] < this.fs[m]) m = l;
        if (r < this.ids.length && this.fs[r] < this.fs[m]) m = r;
        if (m === i) break;
        const ti = this.ids[i]; this.ids[i] = this.ids[m]; this.ids[m] = ti;
        const tf = this.fs[i]; this.fs[i] = this.fs[m]; this.fs[m] = tf;
        i = m;
      }
    }
    return top;
  }
}

export function generateMap(seed = 1337): MapData {
  const nz = makeNoise(seed);
  const rand = rng(seed * 7919 + 13);
  const N = MAP_N, H = MAP_HALF, C = MAP_CELL;
  const heights = new Float32Array(N * N);
  const waterLevels = new Float32Array(N * N).fill(NO_WATER);
  const slopes = new Float32Array(N * N);
  const surfaces = new Uint8Array(N * N);
  const cx = (i: number) => i * C - H;

  const landField = (x: number, z: number) => {
    const nx = (x - 180) / 1000, nz2 = z / 1050;
    let d = 1 - Math.hypot(nx, nz2);
    d += (nz.fbm(x * 0.0011 + 5.2, z * 0.0011 - 3.1, 4) - 0.5) * 0.62;
    const bay = Math.exp(-(((x + 760) / 300) ** 2 + ((z - 80) / 340) ** 2));
    const cape = Math.exp(-(((x + 520) / 210) ** 2 + ((z + 520) / 260) ** 2));
    return d - bay * 0.34 + cape * 0.2;
  };

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const x = cx(i), z = cx(j);
      const L = landField(x, z);
      let h: number;
      if (L < 0) {
        h = SEA_LEVEL - 18 * smooth(0, 0.28, -L) - 0.4 * smooth(0, 0.03, -L);
      } else {
        const rockMask = smooth(0.52, 0.68, nz.fbm(x * 0.0042 + 40, z * 0.0042 + 11, 3));
        const shoreW = lerp(0.075, 0.018, rockMask);
        const shore = smooth(0, shoreW, L);
        const mMask = smooth(0.38, 0.72, nz.fbm(x * 0.0013 + 90, z * 0.0013 - 20, 3) * 0.7 + smooth(-200, 900, x * 0.55 - z * 0.75) * 0.5);
        const plain = Math.exp(-(((x - 140) / 640) ** 2 + ((z + 30) / 540) ** 2));
        const calm = 1 - 0.92 * smooth(0.15, 0.7, plain);
        const rolling = 3.2 + 9 * nz.fbm(x * 0.0034, z * 0.0034, 5) * (0.2 + 0.8 * calm);
        const hills = 24 * calm * smooth(0.45, 0.8, nz.fbm(x * 0.0021 - 70, z * 0.0021 + 33, 4)) * nz.fbm(x * 0.008, z * 0.008, 3);
        const mount = 150 * calm * mMask * nz.ridged(x * 0.0024 + 10, z * 0.0024 + 60, 5);
        const cliff = rockMask * 7 * smooth(0.0, 0.03, L) * (1 - smooth(0.03, 0.1, L));
        const land = rolling + hills + mount + cliff;
        h = SEA_LEVEL + 0.18 + shore * Math.max(land - 0.2, 0.05);
        const sandRise = (1 - rockMask) * smooth(0, 0.05, L) * 1.4;
        h += sandRise * (1 - smooth(0.05, 0.12, L));
      }
      heights[j * N + i] = h;
      if (h < SEA_LEVEL) waterLevels[j * N + i] = SEA_LEVEL;
    }
  }

  const sample = (arr: Float32Array, x: number, z: number) => {
    const fx = (x + H) / C, fz = (z + H) / C;
    const i0 = Math.max(0, Math.min(N - 2, Math.floor(fx)));
    const j0 = Math.max(0, Math.min(N - 2, Math.floor(fz)));
    const tx = Math.max(0, Math.min(1, fx - i0)), tz = Math.max(0, Math.min(1, fz - j0));
    const a = arr[j0 * N + i0], b = arr[j0 * N + i0 + 1], c = arr[(j0 + 1) * N + i0], d = arr[(j0 + 1) * N + i0 + 1];
    return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  };

  const lakes: Lake[] = [];
  const lakeTarget = 3;
  for (let tries = 0; tries < 400 && lakes.length < lakeTarget; tries++) {
    const x = (rand() * 2 - 1) * 900, z = (rand() * 2 - 1) * 900;
    const h = sample(heights, x, z);
    if (h < 6 || h > 34) continue;
    const r = 55 + rand() * 80;
    if (lakes.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + r + 220)) continue;
    let lo = 1e9, hi = -1e9, ok = true;
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const hh = sample(heights, x + Math.cos(ang) * r * 1.2, z + Math.sin(ang) * r * 1.2);
      if (hh < SEA_LEVEL + 1) ok = false;
      lo = Math.min(lo, hh);
      hi = Math.max(hi, hh);
    }
    if (!ok || hi - lo > 14) continue;
    lakes.push({ x, z, r, level: lo - 0.6 });
  }
  for (const lk of lakes) {
    const R = lk.r * 1.6;
    const i0 = Math.max(0, Math.floor((lk.x - R + H) / C)), i1 = Math.min(N - 1, Math.ceil((lk.x + R + H) / C));
    const j0 = Math.max(0, Math.floor((lk.z - R + H) / C)), j1 = Math.min(N - 1, Math.ceil((lk.z + R + H) / C));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = cx(i), z = cx(j);
        const wob = 1 + (nz.fbm(x * 0.02 + 7, z * 0.02 - 4, 3) - 0.5) * 0.7;
        const d = Math.hypot(x - lk.x, z - lk.z) / (lk.r * wob);
        if (d > 1.6) continue;
        const idx = j * N + i;
        const bed = lk.level - 4.5 * (1 - smooth(0, 0.85, d));
        const rim = lerp(bed, lk.level + 0.5, smooth(0.8, 1.0, d));
        const skirt = lerp(rim, heights[idx], smooth(1.0, 1.6, d));
        heights[idx] = Math.min(heights[idx], skirt);
        if (d < 0.95 && heights[idx] < lk.level) waterLevels[idx] = Math.max(waterLevels[idx], lk.level);
      }
    }
  }

  const GC = 16;
  const GN = Math.floor((H * 2) / GC) + 1;
  const gh = (gi: number, gj: number) => heights[(gj * GC / C) * N + gi * GC / C];
  let src = -1, srcH = -1;
  for (let gj = 6; gj < GN - 6; gj++) {
    for (let gi = 6; gi < GN - 6; gi++) {
      const h = gh(gi, gj);
      if (h < 38 || h > 90) continue;
      const wx = gi * GC - H, wz = gj * GC - H;
      let far = true;
      for (const lk of lakes) if (Math.hypot(lk.x - wx, lk.z - wz) < lk.r * 2) far = false;
      if (!far) continue;
      const score = h + (nz.value(gi * 0.31, gj * 0.31) * 20);
      if (score > srcH && Math.hypot(wx, wz) > 300) { srcH = score; src = gj * GN + gi; }
    }
  }
  let river: RiverPoint[] = [];
  if (src >= 0) {
    const dist = new Float32Array(GN * GN).fill(1e12);
    const prev = new Int32Array(GN * GN).fill(-1);
    const heap = new MinHeap();
    dist[src] = 0;
    heap.push(src, 0);
    let goal = -1;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    while (heap.size) {
      const cur = heap.pop();
      const ci = cur % GN, cj = (cur / GN) | 0;
      const ch = gh(ci, cj);
      if (ch < SEA_LEVEL + 0.2 && cur !== src) { goal = cur; break; }
      for (const [di, dj] of dirs) {
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= GN || nj >= GN) continue;
        const nh = gh(ni, nj);
        const step = Math.hypot(di, dj) * GC;
        const rise = nh - ch;
        const cost = step * (1 + Math.max(rise, 0) * 0.9 + Math.abs(rise) * 0.04) + (nh > ch + 0.01 ? 6 : 0);
        const nid = nj * GN + ni;
        const nd = dist[cur] + cost;
        if (nd < dist[nid]) { dist[nid] = nd; prev[nid] = cur; heap.push(nid, nd); }
      }
    }
    if (goal >= 0) {
      const raw: { x: number; z: number }[] = [];
      for (let c = goal; c >= 0; c = prev[c]) raw.push({ x: (c % GN) * GC - H, z: ((c / GN) | 0) * GC - H });
      raw.reverse();
      let pts = raw;
      for (let pass = 0; pass < 3; pass++) {
        const out: { x: number; z: number }[] = [pts[0]];
        for (let i = 0; i < pts.length - 1; i++) {
          const a = pts[i], b = pts[i + 1];
          out.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
        }
        out.push(pts[pts.length - 1]);
        pts = out;
      }
      const meander: { x: number; z: number }[] = pts.map((p, i) => {
        const prevP = pts[Math.max(0, i - 1)], nextP = pts[Math.min(pts.length - 1, i + 1)];
        let tx = nextP.x - prevP.x, tz = nextP.z - prevP.z;
        const tl = Math.hypot(tx, tz) || 1;
        tx /= tl; tz /= tl;
        const off = (nz.fbm(p.x * 0.006 + 3, p.z * 0.006 + 9, 2) - 0.5) * 36;
        return { x: p.x - tz * off, z: p.z + tx * off };
      });
      const total = meander.length;
      let level = 1e9;
      river = meander.map((p, i) => {
        const h = sample(heights, p.x, p.z);
        level = Math.min(level, h - 0.7);
        const t = i / Math.max(1, total - 1);
        return { x: p.x, z: p.z, level: Math.max(level, SEA_LEVEL + 0.05), width: lerp(7, 17, t) };
      });
      for (let i = river.length - 1; i > 0; i--) river[i - 1].level = Math.max(river[i - 1].level, river[i].level);
    }
  }
  const carve = river.map((p) => ({ ...p }));
  for (const p of carve) {
    const R = p.width * 1.9;
    const i0 = Math.max(0, Math.floor((p.x - R + H) / C)), i1 = Math.min(N - 1, Math.ceil((p.x + R + H) / C));
    const j0 = Math.max(0, Math.floor((p.z - R + H) / C)), j1 = Math.min(N - 1, Math.ceil((p.z + R + H) / C));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const d = Math.hypot(cx(i) - p.x, cx(j) - p.z);
        if (d > R) continue;
        const idx = j * N + i;
        const t = d / R;
        const bed = p.level - 2.6;
        const target = lerp(bed, heights[idx], smooth(0.3, 1, t));
        if (target < heights[idx]) heights[idx] = target;
        if (t < 0.46 && heights[idx] < p.level) waterLevels[idx] = Math.max(waterLevels[idx], p.level);
      }
    }
  }

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const il = Math.max(0, i - 1), ir = Math.min(N - 1, i + 1), jl = Math.max(0, j - 1), jr = Math.min(N - 1, j + 1);
      const dx = (heights[j * N + ir] - heights[j * N + il]) / ((ir - il) * C);
      const dz = (heights[jr * N + i] - heights[jl * N + i]) / ((jr - jl) * C);
      slopes[j * N + i] = Math.hypot(dx, dz);
    }
  }

  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const idx = j * N + i;
      const h = heights[idx], s = slopes[idx];
      const x = cx(i), z = cx(j);
      let surf: Surface;
      if (h < waterLevels[idx]) surf = Surface.Water;
      else if (s > 0.75 || h > 105) surf = h > 85 ? Surface.Alpine : Surface.Rock;
      else if (h < SEA_LEVEL + 1.9 && s < 0.28) surf = Surface.Sand;
      else if (h > 85) surf = Surface.Alpine;
      else if (h > 8 && s < 0.55 && nz.fbm(x * 0.006 + 200, z * 0.006 - 80, 3) > 0.54 && h < 75) surf = Surface.Forest;
      else surf = Surface.Grass;
      surfaces[idx] = surf;
    }
  }
  for (const lk of lakes) {
    const R = lk.r * 1.6;
    const i0 = Math.max(0, Math.floor((lk.x - R + H) / C)), i1 = Math.min(N - 1, Math.ceil((lk.x + R + H) / C));
    const j0 = Math.max(0, Math.floor((lk.z - R + H) / C)), j1 = Math.min(N - 1, Math.ceil((lk.z + R + H) / C));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const idx = j * N + i;
        if (surfaces[idx] === Surface.Water) continue;
        const near = [-1, 1].some((o) => surfaces[idx + o] === Surface.Water || surfaces[idx + o * N] === Surface.Water);
        if (near && slopes[idx] < 0.3) surfaces[idx] = Surface.Sand;
      }
    }
  }

  const heightAt = (x: number, z: number) => sample(heights, x, z);
  const slopeAt = (x: number, z: number) => sample(slopes, x, z);
  const waterLevelAt = (x: number, z: number) => {
    const fx = (x + H) / C, fz = (z + H) / C;
    const i = Math.max(0, Math.min(N - 1, Math.round(fx))), j = Math.max(0, Math.min(N - 1, Math.round(fz)));
    return waterLevels[j * N + i];
  };
  const isWater = (x: number, z: number) => heightAt(x, z) < waterLevelAt(x, z);
  const waterDepthAt = (x: number, z: number) => Math.max(0, waterLevelAt(x, z) - heightAt(x, z));
  const surfaceAt = (x: number, z: number): Surface => {
    const i = Math.max(0, Math.min(N - 1, Math.round((x + H) / C))), j = Math.max(0, Math.min(N - 1, Math.round((z + H) / C)));
    return surfaces[j * N + i] as Surface;
  };
  const normalAt = (x: number, z: number, out: { x: number; y: number; z: number }) => {
    const e = C * 0.5;
    const dx = heightAt(x + e, z) - heightAt(x - e, z);
    const dz = heightAt(x, z + e) - heightAt(x, z - e);
    const l = Math.hypot(dx, 2 * e, dz);
    out.x = -dx / l; out.y = (2 * e) / l; out.z = -dz / l;
  };
  const inBounds = (x: number, z: number) => Math.abs(x) <= H && Math.abs(z) <= H;

  return { seed, half: H, cell: C, n: N, heights, waterLevels, slopes, surfaces, river, lakes, heightAt, slopeAt, waterLevelAt, isWater, waterDepthAt, surfaceAt, normalAt, inBounds };
}
