// Bitki örtüsü: renkli, türlü ağaçlar (yapraklı, çam, servi, çiçekli), palmiye,
// çalı, çiçek ve ot. Her chunk için TEK birleşik mesh üretilir (1 çizim çağrısı),
// renkler vertex başına pişirilir → örnek (instance) rengi yok, soluk görünüm yok.
import * as THREE from 'three';
import { extendVeg } from './shaderfx';
import { Surface } from './mapgen';
import { sidewalkWidth, type StreetKind } from './urbanlayout';

type RGB = [number, number, number];
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const rgb = (hex: number, k = 1): RGB => [lin(((hex >> 16) & 255) / 255) * k, lin(((hex >> 8) & 255) / 255) * k, lin((hex & 255) / 255) * k];

/** Renk paletleri — doygun ve çeşitli. */
const LEAF: number[] = [0x3d6a32, 0x4b7a3a, 0x355c2c, 0x567f40, 0x2f5529, 0x638a48, 0x708f50];
const AUTUMN: number[] = [0xc9771f, 0xd99a2b, 0xb85c22, 0xe0b04a];
const BLOSSOM: number[] = [0xe98fb0, 0xf1a9c4, 0xdf7ba2, 0xf7c2d6];
const PINE: number[] = [0x255a32, 0x1f4e2b, 0x2e6b3a, 0x3a7a44];
const TRUNK: number[] = [0x6b4a2f, 0x5a3d26, 0x7a5735, 0x4f3722];
const PALM_LEAF: number[] = [0x32704a, 0x3c7e52, 0x2c6642, 0x46885a];
const BUSH: number[] = [0x3a6030, 0x446b36, 0x315429, 0x4f783c];
const FLOWER: number[] = [0xf25c7a, 0xffc93c, 0xe86ad0, 0xf7f2f0, 0xf08a30, 0x8f6df0];
const GRASS_C: number[] = [0x6f8b4c, 0x7f9958, 0x627f44, 0x8aa260];

export interface VegRoads {
  nearest(x: number, z: number, maxD: number): { d: number; edge: number } | null;
  /**
   * Asfalt parçasına kesin yanal uzaklık ve bordür çizgisi. Örnek noktasına
   * (8 m aralıklı) göre ölçmek yolun üstünde çimen bırakıyordu; bitki, çalı ve
   * ağaç bu kesin değerle kaplamanın dışına yerleşir.
   */
  distAt?(x: number, z: number, maxR: number): { d: number; lane: number; edge: number } | null;
  edges: { xs: ArrayLike<number>; zs: ArrayLike<number>; width: number; cls: number; deck: ArrayLike<number>; street?: StreetKind }[];
  groundAt(x: number, z: number): number;
}

export interface VegCtx {
  x0: number; z0: number; size: number; seed: number; scale: number;
  roads: VegRoads;
  surfaceAt(x: number, z: number): number;
  slopeAt(x: number, z: number): number;
  inBounds(x: number, z: number): boolean;
  nearBuilding(x: number, z: number, r: number): boolean;
  /** Bahçe/park içinde: yabani ağaç ekilmez. */
  inPark?: (x: number, z: number) => boolean;
  /** Semt kimliği: ağaç/çalı yoğunluğu çarpanı (merkez seyrek, kırsal bol). */
  densityAt?: (x: number, z: number) => number;
  /** Semt kimliği: kaldırım genişliği (cadde ağaçları kaldırım dışına dikilir). */
  walkAt?: (cls: number, street: StreetKind | undefined, x: number, z: number) => number;
  /** Yalnız bu chunk'a komşu yol kenarları (dünya çapında tarama yok). */
  edges?: VegRoads['edges'];
}

// ---------------------------------------------------------------- mesh kurucu

class Builder {
  pos: number[] = []; nor: number[] = []; col: number[] = [];
  private A = new THREE.Vector3(); private B = new THREE.Vector3(); private C = new THREE.Vector3();
  /** Düz gölgeli üçgen; normal köşe sırasından hesaplanır. */
  tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, c: RGB) {
    this.A.set(bx - ax, by - ay, bz - az); this.B.set(cx - ax, cy - ay, cz - az);
    this.C.crossVectors(this.A, this.B).normalize();
    const nx = this.C.x, ny = this.C.y, nz = this.C.z;
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    this.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    this.col.push(c[0], c[1], c[2], c[0], c[1], c[2], c[0], c[1], c[2]);
  }
  quad(a: number[], b: number[], c: number[], d: number[], col: RGB) {
    this.tri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], col);
    this.tri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], col);
  }
  smooth(p: number[][], n: number[][], c: RGB[]) {
    for (const k of [0, 1, 2]) {
      this.pos.push(p[k][0], p[k][1], p[k][2]);
      this.nor.push(n[k][0], n[k][1], n[k][2]);
      this.col.push(c[k][0], c[k][1], c[k][2]);
    }
  }
  get tris() { return this.pos.length / 9; }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeBoundingSphere();
    return g;
  }
}

type Rng = () => number;
const pick = <T,>(a: T[], r: Rng): T => a[Math.floor(r() * a.length) % a.length];
const jitter = (c: RGB, r: Rng, k = 0.12): RGB => { const f = 1 - k + r() * k * 2; return [Math.min(1.6, c[0] * f), Math.min(1.6, c[1] * f), Math.min(1.6, c[2] * f)]; };

const shade = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Yumuşak gölgeli küre: köşe normalleri ve alttan üste aydınlık geçişi. */
function ball(M: Builder, cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, col: RGB, r: Rng, lat = 4, lon = 8) {
  const P = (t: number, a: number) => [cx + Math.cos(t) * Math.cos(a) * rx, cy + Math.sin(t) * ry, cz + Math.cos(t) * Math.sin(a) * rz];
  const N = (t: number, a: number) => {
    const x = Math.cos(t) * Math.cos(a) / rx, y = Math.sin(t) / ry, z = Math.cos(t) * Math.sin(a) / rz;
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };
  const G = (t: number, base: RGB): RGB => shade(base, 0.6 + 0.5 * (Math.sin(t) * 0.5 + 0.5));
  for (let i = 0; i < lat; i++) {
    const t0 = (i / lat - 0.5) * Math.PI, t1 = ((i + 1) / lat - 0.5) * Math.PI;
    for (let j = 0; j < lon; j++) {
      const a0 = (j / lon) * Math.PI * 2, a1 = ((j + 1) / lon) * Math.PI * 2;
      const c = jitter(col, r, 0.06);
      const A = P(t0, a0), B = P(t0, a1), C = P(t1, a1), D = P(t1, a0);
      const nA = N(t0, a0), nB = N(t0, a1), nC = N(t1, a1), nD = N(t1, a0);
      const cA = G(t0, c), cB = G(t0, c), cC = G(t1, c), cD = G(t1, c);
      M.smooth([A, B, C], [nA, nB, nC], [cA, cB, cC]);
      M.smooth([A, C, D], [nA, nC, nD], [cA, cC, cD]);
    }
  }
}

function trunk(M: Builder, x: number, y: number, z: number, h: number, r0: number, r1: number, col: RGB, sides = 6, lean = 0) {
  const top = [x + lean * h, y + h, z];
  const lo = shade(col, 0.62), hi = shade(col, 1.05);
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * 6.2832, a1 = ((i + 1) / sides) * 6.2832;
    const b0 = [x + Math.cos(a0) * r0, y, z + Math.sin(a0) * r0], b1 = [x + Math.cos(a1) * r0, y, z + Math.sin(a1) * r0];
    const t0 = [top[0] + Math.cos(a0) * r1, top[1], top[2] + Math.sin(a0) * r1], t1 = [top[0] + Math.cos(a1) * r1, top[1], top[2] + Math.sin(a1) * r1];
    const n0 = [Math.cos(a0), 0, Math.sin(a0)], n1 = [Math.cos(a1), 0, Math.sin(a1)];
    M.smooth([b0, b1, t1], [n0, n1, n1], [lo, lo, hi]);
    M.smooth([b0, t1, t0], [n0, n1, n0], [lo, hi, hi]);
  }
}

function cone(M: Builder, x: number, y: number, z: number, r: number, h: number, col: RGB, sides = 8) {
  const lo = shade(col, 0.62), hi = shade(col, 1.12);
  const slope = r / h;
  for (let i = 0; i < sides; i++) {
    const a0 = (i / sides) * 6.2832, a1 = ((i + 1) / sides) * 6.2832, am = (a0 + a1) / 2;
    const b0 = [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], b1 = [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r];
    const nn = (a: number) => { const l = Math.hypot(1, slope); return [Math.cos(a) / l, slope / l, Math.sin(a) / l]; };
    M.smooth([b0, b1, [x, y + h, z]], [nn(a0), nn(a1), nn(am)], [lo, lo, hi]);
  }
}

// ---------------------------------------------------------------- türler

function broadleaf(M: Builder, x: number, y: number, z: number, s: number, r: Rng, leafCol: RGB) {
  const th = (3.1 + r() * 1.4) * s;
  trunk(M, x, y, z, th, 0.24 * s, 0.15 * s, jitter(rgb(pick(TRUNK, r)), r), 5);
  const cy = y + th + 1.15 * s;
  ball(M, x, cy, z, 1.75 * s, 1.5 * s, 1.7 * s, leafCol, r, 3, 6);
  ball(M, x - 1.05 * s, cy - 0.5 * s, z + 0.35 * s, 1.15 * s, 1.0 * s, 1.1 * s, jitter(leafCol, r, 0.16), r, 3, 5);
  ball(M, x + 0.95 * s, cy - 0.25 * s, z - 0.5 * s, 1.1 * s, 1.05 * s, 1.0 * s, jitter(leafCol, r, 0.16), r, 3, 5);
  ball(M, x + 0.15 * s, cy + 0.95 * s, z + 0.1 * s, 1.0 * s, 0.9 * s, 1.0 * s, jitter(leafCol, r, 0.2), r, 2, 5);
}

function pine(M: Builder, x: number, y: number, z: number, s: number, r: Rng) {
  const th = (4.4 + r() * 2.2) * s, col = pick(PINE, r);
  trunk(M, x, y, z, th * 0.55, 0.2 * s, 0.14 * s, rgb(0x4a3320), 4);
  const tiers = 3 + (r() < 0.5 ? 1 : 0);
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    cone(M, x, y + th * (0.28 + t * 0.72), z, (1.55 - t * 0.95) * s, (1.9 - t * 0.5) * s, jitter(rgb(col), r, 0.14), 7);
  }
}

function cypress(M: Builder, x: number, y: number, z: number, s: number, r: Rng) {
  const col = jitter(rgb(pick(PINE, r)), r, 0.1);
  trunk(M, x, y, z, 1.2 * s, 0.16 * s, 0.14 * s, rgb(0x4a3320), 4);
  cone(M, x, y + 1.0 * s, z, 0.72 * s, 6.4 * s, col, 6);
  cone(M, x, y + 4.6 * s, z, 0.42 * s, 3.2 * s, jitter(col, r, 0.1), 6);
}

function palm(M: Builder, x: number, y: number, z: number, s: number, r: Rng) {
  const th = (5.2 + r() * 3.2) * s, segs = 6, lean = (r() - 0.5) * 0.16, dir = r() * 6.2832;
  const dx = Math.cos(dir) * lean, dz = Math.sin(dir) * lean;
  const barkCol = jitter(rgb(0x8a7047), r, 0.1);
  let px = x, pz = z, py = y;
  const ring: number[][] = [];
  for (let i = 0; i <= segs; i++) {
    const t = i / segs, rr = (0.26 - t * 0.1) * s;
    ring.push([px, py + t * th, pz, rr]);
    px += dx * th * 0.16; pz += dz * th * 0.16;
  }
  for (let i = 0; i < segs; i++) {
    const [ax, ay, az, ar] = ring[i], [bx, by, bz, br] = ring[i + 1];
    for (let j = 0; j < 5; j++) {
      const a0 = (j / 5) * 6.2832, a1 = ((j + 1) / 5) * 6.2832;
      M.quad(
        [ax + Math.cos(a0) * ar, ay, az + Math.sin(a0) * ar], [ax + Math.cos(a1) * ar, ay, az + Math.sin(a1) * ar],
        [bx + Math.cos(a1) * br, by, bz + Math.sin(a1) * br], [bx + Math.cos(a0) * br, by, bz + Math.sin(a0) * br],
        i % 2 ? jitter(barkCol, r, 0.06) : barkCol,
      );
    }
  }
  const tx = ring[segs][0], ty = ring[segs][1], tz = ring[segs][2];
  // taç: 9 yaprak, dışa uzanıp sarkar
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.2832 + r() * 0.2, col = jitter(rgb(pick(PALM_LEAF, r)), r, 0.14);
    const len = (2.2 + r() * 0.9) * s, bow = 0.55 + r() * 0.35;
    let pL: number[] | null = null, pR: number[] | null = null;
    for (let k = 0; k <= 3; k++) {
      const t = k / 3, w = (0.34 * (1 - t * 0.85) + 0.03) * s;
      const cx = tx + Math.cos(a) * len * t, cz = tz + Math.sin(a) * len * t;
      const cy = ty + Math.sin(t * 1.6) * bow * s - t * t * 1.15 * s;
      const nxa = Math.sin(a) * w, nza = -Math.cos(a) * w;
      const L = [cx - nxa, cy, cz - nza], R = [cx + nxa, cy, cz + nza];
      if (pL && pR) M.quad(pL, pR, R, L, col);
      pL = L; pR = R;
    }
  }
  // hindistan cevizleri
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 6.2832 + 0.4;
    ball(M, tx + Math.cos(a) * 0.35 * s, ty - 0.35 * s, tz + Math.sin(a) * 0.35 * s, 0.22 * s, 0.24 * s, 0.22 * s, rgb(0x6b4a22), r, 2, 4);
  }
}

function bush(M: Builder, x: number, y: number, z: number, s: number, r: Rng) {
  const col = jitter(rgb(pick(BUSH, r)), r, 0.14);
  ball(M, x, y + 0.4 * s, z, 0.75 * s, 0.5 * s, 0.7 * s, col, r, 2, 5);
  ball(M, x + 0.45 * s, y + 0.3 * s, z + 0.2 * s, 0.5 * s, 0.38 * s, 0.5 * s, jitter(col, r, 0.18), r, 2, 4);
  if (r() < 0.45) ball(M, x - 0.4 * s, y + 0.32 * s, z - 0.25 * s, 0.45 * s, 0.34 * s, 0.45 * s, jitter(col, r, 0.18), r, 2, 4);
}

function flowers(M: Builder, x: number, y: number, z: number, s: number, r: Rng) {
  const n = 4 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const fx = x + (r() - 0.5) * 1.5 * s, fz = z + (r() - 0.5) * 1.5 * s, h = (0.28 + r() * 0.3) * s;
    const stem = rgb(0x4c7a2c);
    M.quad([fx - 0.02, y, fz], [fx + 0.02, y, fz], [fx + 0.02, y + h, fz], [fx - 0.02, y + h, fz], stem);
    const col = rgb(pick(FLOWER, r));
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * 6.2832 + r();
      const px = Math.cos(a) * 0.1 * s, pz = Math.sin(a) * 0.1 * s;
      M.tri(fx, y + h, fz, fx + px - pz * 0.6, y + h + 0.05 * s, fz + pz + px * 0.6, fx + px + pz * 0.6, y + h - 0.02 * s, fz + pz - px * 0.6, col);
    }
  }
}

function grassTuft(M: Builder, x: number, y: number, z: number, s: number, r: Rng, col?: RGB) {
  const c = col ?? rgb(pick(GRASS_C, r));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * 3.1416 + r() * 0.4, w = 0.12 * s, h = (0.3 + r() * 0.28) * s, lean = (r() - 0.5) * 0.3;
    const dx = Math.cos(a) * w, dz = Math.sin(a) * w;
    M.quad([x - dx, y, z - dz], [x + dx, y, z + dz], [x + dx * 0.2 + lean, y + h, z + dz * 0.2], [x - dx * 0.2 + lean, y + h, z - dz * 0.2], jitter(c, r, 0.15));
  }
}

/** Ağaç dibi: koyu toprak/çim yaması (ağaçlar havada durmaz). */
function pit(M: Builder, x: number, y: number, z: number, s: number) {
  M.quad([x - s, y + 0.03, z - s], [x + s, y + 0.03, z - s], [x + s, y + 0.03, z + s], [x - s, y + 0.03, z + s], rgb(0x4a3a26));
}

// ---------------------------------------------------------------- yerleştirme

interface Spot { x: number; z: number; y: number; r: number }

export interface VegResult {
  /** Ağaçlar, palmiyeler ve gövdeler (uzakta da görünür). */
  mesh: THREE.Mesh | null;
  /** Çalı, çiçek, ot (küçük bitkiler): uzak chunk'ta hiç çizilmez. */
  near: THREE.Mesh | null;
  trees: number; palms: number; bushes: number; flowers: number; grasses: number; trunks: { x: number; z: number; h: number }[];
}

export function buildVegetation(ctx: VegCtx): VegResult {
  const M = new Builder();
  // Küçük bitkiler ayrı geometride toplanır: uzakta (çok küçük kaldıklarında) tek
  // görünürlük bayrağıyla kapatılır, üçgenleri GPU'ya hiç gitmez.
  const MS = new Builder();
  const { x0, z0, size, roads } = ctx;
  let seed = (ctx.seed | 0) || 12345;
  const rnd: Rng = () => { seed = (seed * 1664525 + 1013904223) | 0; return ((seed >>> 8) & 0xffffff) / 0x1000000; };
  const placed: Spot[] = [];
  const grid = new Map<number, number[]>();
  const gkey = (x: number, z: number) => (Math.floor(x / 6) + 400) * 900 + (Math.floor(z / 6) + 400);
  const free = (x: number, z: number, r: number) => {
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const a = grid.get(gkey(x + i * 6, z + j * 6));
      if (!a) continue;
      for (const id of a) { const s = placed[id]; if (Math.hypot(s.x - x, s.z - z) < s.r + r) return false; }
    }
    return true;
  };
  const add = (x: number, z: number, r: number) => {
    const id = placed.length;
    placed.push({ x, z, y: 0, r });
    const k = gkey(x, z), a = grid.get(k);
    if (a) a.push(id); else grid.set(k, [id]);
  };

  /**
   * Kaplama kenarından (asfalt + kaldırım) uzaklık. `distAt` varsa kesin
   * segment uzaklığı kullanılır: eskiden 8 m aralıklı örnek noktalarına göre
   * ölçülüyordu ve yolun üstüne çimen/çalı düşebiliyordu.
   */
  const roadGap = (x: number, z: number, maxR: number) => {
    const q = roads.distAt?.(x, z, maxR);
    if (q) return q.d - q.edge;
    const hit = roads.nearest(x, z, maxR);
    if (!hit) return Infinity;
    const e = roads.edges[hit.edge];
    // Koridor: asfalt + kaldırım (semt kimliği kaldırımı genişletir/daraltır).
    const walk = ctx.walkAt ? Math.max(1.1, ctx.walkAt(e.cls, e.street, x, z)) : Math.max(1.8, sidewalkWidth(e.cls, e.street));
    return hit.d - (e.width * 0.5 + walk);
  };
  const roadClear = (x: number, z: number) => {
    // Bitki asfalt ve kaldırım koridorunun dışında kalmalı; bordürün dibinde
    // 1,2 m boşluk bırakır, doğal geçişi bozmaz.
    return roadGap(x, z, 30) > 1.2;
  };
  const ok = (x: number, z: number, minRoad: number) => {
    if (!ctx.inBounds(x, z)) return false;
    if (ctx.nearBuilding(x, z, 3.2)) return false;
    if (ctx.inPark && ctx.inPark(x, z)) return false;
    if (!roadClear(x, z)) return false;
    if (roadGap(x, z, minRoad + 10) < minRoad) return false;
    return true;
  };

  // kümelenme gürültüsü: ağaçlar düzgün serpilmez, koru/açıklık oluşturur
  const clump = (x: number, z: number) => {
    const n1 = hash(floor(x / 46), floor(z / 46)), n2 = hash(floor(x / 19) + 77, floor(z / 19) + 31);
    return n1 * 0.65 + n2 * 0.35;
  };

  let trees = 0, palms = 0, bushes = 0, flowersN = 0, grasses = 0;
  // Gövdeler çarpışma olarak eklenir (ağacın içinden geçilmesin).
  const trunks: { x: number; z: number; h: number }[] = [];
  const tries = Math.round(760 * ctx.scale);
  for (let t = 0; t < tries; t++) {
    const x = x0 + rnd() * size, z = z0 + rnd() * size;
    // Semt kimliği: ağaç/çalı yoğunluğu (merkezde seyrek, kırsal/lüks bol).
    if (ctx.densityAt && rnd() > ctx.densityAt(x, z)) continue;
    const surf = ctx.surfaceAt(x, z);
    const y = roads.groundAt(x, z);
    if (y < 1.2) continue;
    const slope = ctx.slopeAt(x, z);

    if (surf === Surface.Sand) {
      // kumsal: palmiye + kum otu — tüm kıyı şeridinde
      if (!ok(x, z, 4.5)) continue;
      const dune = rnd() < 0.45;
      if (rnd() < 0.2) {
        if (!free(x, z, 4.4)) continue;
        const s = 0.85 + rnd() * 0.45;
        palm(M, x, y - 0.1, z, s, rnd);
        pit(M, x, y, z, 0.75 * s);
        trunks.push({ x, z, h: 7 * s });
        add(x, z, 2.2); palms++;
      } else if (dune) {
        if (!free(x, z, 1.0)) continue;
        if (rnd() < 0.5) grassTuft(MS, x, y, z, 1.1, rnd, rgb(0xbfae76)); else bush(MS, x, y, z, 0.6, rnd);
        add(x, z, 0.7); bushes++;
      }
      continue;
    }

    if (surf === Surface.Rock || surf === Surface.Alpine) {
      if (slope > 0.85) continue;
      if (rnd() < 0.5) {
        if (!ok(x, z, 5) || !free(x, z, 1.1)) continue;
        bush(MS, x, y, z, 0.5 + rnd() * 0.4, rnd); add(x, z, 0.9); bushes++;
      } else {
        if (!ok(x, z, 5) || !free(x, z, 1.6)) continue;
        grassTuft(MS, x, y, z, 0.9, rnd); add(x, z, 0.8); grasses++;
      }
      continue;
    }

    if (surf === Surface.Forest) {
      const c = clump(x, z);
      if (rnd() > (c > 0.48 ? 0.92 : 0.2)) continue;
      if (slope > 0.62) continue;
      if (!ok(x, z, 6)) continue;
      if (!free(x, z, 3.0)) continue;
      const roll = rnd();
      const s = 0.8 + rnd() * 0.55;
      if (roll < 0.46) { pine(M, x, y - 0.1, z, s, rnd); trees++; }
      else if (roll < 0.82) { broadleaf(M, x, y - 0.1, z, s, rnd, rgb(pick(rnd() < 0.12 ? AUTUMN : LEAF, rnd))); trees++; }
      else if (roll < 0.93) { cypress(M, x, y - 0.1, z, s, rnd); trees++; }
      else { broadleaf(M, x, y - 0.1, z, s * 0.9, rnd, rgb(pick(BLOSSOM, rnd))); trees++; }
      pit(M, x, y, z, 0.65 * s);
      trunks.push({ x, z, h: 6 * s });
      add(x, z, 2.0);
      continue;
    }

    if (surf === Surface.Grass) {
      const c = clump(x, z);
      const roll = rnd();
      if (roll < 0.045 + c * 0.1) {
        if (slope > 0.42 || !ok(x, z, 7) || !free(x, z, 3.2)) continue;
        const s = 0.8 + rnd() * 0.5;
        const kind = rnd();
        if (kind < 0.62) broadleaf(M, x, y - 0.1, z, s, rnd, rgb(pick(rnd() < 0.1 ? AUTUMN : LEAF, rnd)));
        else if (kind < 0.78) pine(M, x, y - 0.1, z, s * 0.9, rnd);
        else if (kind < 0.88) cypress(M, x, y - 0.1, z, s * 0.9, rnd);
        else broadleaf(M, x, y - 0.1, z, s * 0.85, rnd, rgb(pick(BLOSSOM, rnd)));
        pit(M, x, y, z, 0.6 * s);
        trunks.push({ x, z, h: 5.5 * s });
        add(x, z, 2.1); trees++;
      } else if (roll < 0.12) {
        if (!ok(x, z, 5) || !free(x, z, 1.2)) continue;
        bush(MS, x, y, z, 0.55 + rnd() * 0.5, rnd); add(x, z, 1.0); bushes++;
      } else if (roll < 0.19) {
        if (!ok(x, z, 4) || !free(x, z, 1.1)) continue;
        flowers(MS, x, y, z, 0.8 + rnd() * 0.5, rnd); add(x, z, 0.9); flowersN++;
      } else if (roll < 0.36) {
        if (!ok(x, z, 4) || !free(x, z, 0.5)) continue;
        grassTuft(MS, x, y, z, 0.9 + rnd() * 0.5, rnd); add(x, z, 0.4); grasses++;
      }
      continue;
    }
  }

  // ---- cadde ağaçları: kaldırım dışına eşit aralıkla, bakımlı
  const streetEvery = 30;
  for (const e of ctx.edges ?? roads.edges) {
    if (e.cls === 2) continue;
    for (let i = 2; i < e.xs.length - 2; i++) {
      const x = e.xs[i], z = e.zs[i];
      if (x < x0 - 4 || x > x0 + size + 4 || z < z0 - 4 || z > z0 + size + 4) continue;
      if (e.deck[i]) continue;
      // Cadde ağaçları semt kimliğine göre sık/seyrek dikilir (merkez seyrek, kırsal sık).
      const dens = ctx.densityAt ? ctx.densityAt(x, z) : 1;
      const every = Math.max(8, Math.round(streetEvery / Math.max(0.25, dens)));
      if ((i + e.width * 7) % every > 1) continue;
      const dx = e.xs[i + 1] - e.xs[i - 1], dz = e.zs[i + 1] - e.zs[i - 1], l = Math.hypot(dx, dz) || 1;
      const nx = dz / l, nz = -dx / l;
      const side = ((i * 31) % 2 === 0) ? 1 : -1;
      // Ağaç kaldırımın dışına dikilir: bordür çizgisinden 1,7 m dışarı.
      const walk = ctx.walkAt ? Math.max(1.1, ctx.walkAt(e.cls, e.street, x, z)) : Math.max(1.8, sidewalkWidth(e.cls, e.street));
      const off = e.width / 2 + walk + 1.7;
      const sx = x + nx * off * side, sz = z + nz * off * side;
      const y = roads.groundAt(sx, sz);
      if (y < 1.5 || ctx.nearBuilding(sx, sz, 2.6) || (ctx.inPark && ctx.inPark(sx, sz))) continue;
      // Kesin segment uzaklığı: ağaç asfalta veya kaldırıma taşmaz.
      if (roadGap(sx, sz, 14) < 1.5) continue;
      if (!free(sx, sz, 2.6)) continue;
      const s = 0.78 + rnd() * 0.2;
      if (rnd() < 0.5) broadleaf(M, sx, y - 0.1, sz, s, rnd, rgb(pick(LEAF, rnd)));
      else broadleaf(M, sx, y - 0.1, sz, s * 0.95, rnd, rgb(pick(BLOSSOM, rnd)));
      pit(M, sx, y, sz, 0.9);
      trunks.push({ x: sx, z: sz, h: 5.4 });
      add(sx, sz, 1.9);
      trees++;
    }
  }

  if (!M.tris && !MS.tris) return { mesh: null, near: null, trees: 0, palms: 0, bushes: 0, flowers: 0, grasses: 0, trunks: [] };
  const mat = vegMaterial();
  const mesh = M.tris ? new THREE.Mesh(M.geometry(), mat) : null;
  if (mesh) { mesh.castShadow = false; mesh.receiveShadow = false; mesh.matrixAutoUpdate = false; }
  const near = MS.tris ? new THREE.Mesh(MS.geometry(), mat) : null;
  if (near) { near.castShadow = false; near.receiveShadow = false; near.matrixAutoUpdate = false; }
  return { mesh, near, trees, palms, bushes, flowers: flowersN, grasses, trunks };
}

let leafTexCache: THREE.CanvasTexture | null = null;
function leafTex() {
  if (leafTexCache) return leafTexCache;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#9a9a9a'; g.fillRect(0, 0, 128, 128);
  let s = 1337;
  const rnd = () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 8) & 0xffffff) / 0x1000000; };
  for (let i = 0; i < 420; i++) {
    const x = rnd() * 128, y = rnd() * 128, a = rnd() * Math.PI, r = 2 + rnd() * 5;
    const v = Math.floor(70 + rnd() * 150);
    g.fillStyle = `rgba(${v},${v},${v},0.62)`;
    g.beginPath(); g.ellipse(x, y, r * 1.9, r * 0.72, a, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 90; i++) {
    const x = rnd() * 128, y = rnd() * 128, a = rnd() * Math.PI;
    g.strokeStyle = 'rgba(215,215,215,0.4)'; g.lineWidth = 1;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 6, y + Math.sin(a) * 4); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true;
  leafTexCache = t;
  return t;
}
let sharedMat: THREE.MeshStandardMaterial | null = null;
/** Rüzgâr uniform'ları: onBeforeCompile sonrası doldurulur. */
export const vegWindUniforms: { uTime?: { value: number }; uWind?: { value: number } } = {};
export function vegMaterial() {
  if (!sharedMat) {
    sharedMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.02, side: THREE.DoubleSide });
    sharedMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = { value: 0 };
      shader.uniforms.uWind = { value: 1 };
      shader.uniforms.uLeaf = { value: leafTex() };
      vegWindUniforms.uTime = shader.uniforms.uTime;
      vegWindUniforms.uWind = shader.uniforms.uWind;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uTime;\nuniform float uWind;\nvarying vec3 vVegW;',
      ).replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float _h = max(0.0, transformed.y);
        float _gust = sin(uTime*0.8 + transformed.x*0.07 + transformed.z*0.05) * 0.5 + 0.5;
        float _sway = (sin(uTime*1.9 + transformed.x*0.42 + transformed.z*0.33) * 0.085 + _gust * 0.055) * _h * uWind;
        transformed.x += _sway;
        transformed.z += _sway * 0.35;
        vVegW = (modelMatrix * vec4(transformed, 1.0)).xyz;`
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vVegW;\nuniform sampler2D uLeaf;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          {
            float lv = texture2D(uLeaf, vVegW.xz * 0.34 + vVegW.y * 0.22).r;
            float lv2 = texture2D(uLeaf, vVegW.xz * 1.15 + vVegW.y * 0.63 + 0.37).r;
            float lmask = smoothstep(0.015, 0.11, diffuseColor.g - diffuseColor.r * 0.72);
            diffuseColor.rgb *= mix(1.0, mix(0.72, 1.28, lv * 0.62 + lv2 * 0.38), lmask * 0.85);
          }`);
    };
    extendVeg(sharedMat);
  }
  return sharedMat;
}
export function setVegWind(on: boolean) { if (vegWindUniforms.uWind) vegWindUniforms.uWind.value = on ? 1 : 0; }
export function updateVegWind(time: number) { if (vegWindUniforms.uTime) vegWindUniforms.uTime.value = time; }

function hash(a: number, b: number) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const floor = Math.floor;

// ---------------------------------------------------------------- park geometrisi

/** Park parçası: çim, yol, bank, çiçek tarhı, fıskiye. */
export function buildParkGeometry(x: number, z: number, hw: number, hd: number, y: number, seed: number, groundAt: (x: number, z: number) => number) {
  let s = seed | 0;
  const rnd: Rng = () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 8) & 0xffffff) / 0x1000000; };
  const M = new Builder();
  const gy = (px: number, pz: number) => groundAt(px, pz);
  // çim halı (hafif koyu, biçilmiş)
  const c0: RGB = rgb(0x55793f), c1: RGB = rgb(0x638749);
  const nx = 6, nz = 5;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const ax = x - hw + (i / nx) * hw * 2, bx = x - hw + ((i + 1) / nx) * hw * 2;
    const az = z - hd + (j / nz) * hd * 2, bz = z - hd + ((j + 1) / nz) * hd * 2;
    const col = (i + j) % 2 ? c0 : c1;
    M.quad([ax, gy(ax, az) + 0.03, az], [bx, gy(bx, az) + 0.03, az], [bx, gy(bx, bz) + 0.03, bz], [ax, gy(ax, bz) + 0.03, bz], jitter(col, rnd, 0.06));
  }
  // çapraz yürüyüş yolu (taş)
  const path: RGB = rgb(0xc9c3b2);
  M.quad([x - hw, y + 0.05, z - 1.6], [x + hw, y + 0.05, z - 1.6], [x + hw, y + 0.05, z + 1.6], [x - hw, y + 0.05, z + 1.6], path);
  M.quad([x - 1.5, y + 0.05, z - hd], [x + 1.5, y + 0.05, z - hd], [x + 1.5, y + 0.05, z + hd], [x - 1.5, y + 0.05, z + hd], path);
  // fıskiye: taş havuz + su
  const stone: RGB = rgb(0xa9a49a);
  for (let i = 0; i < 10; i++) {
    const a0 = (i / 10) * 6.2832, a1 = ((i + 1) / 10) * 6.2832;
    const r = 2.3;
    M.quad([x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], [x + Math.cos(a1) * r, y + 0.55, z + Math.sin(a1) * r], [x + Math.cos(a0) * r, y + 0.55, z + Math.sin(a0) * r], stone);
  }
  const water: RGB = rgb(0x3f7fa8);
  M.quad([x - 2.1, y + 0.42, z - 2.1], [x + 2.1, y + 0.42, z - 2.1], [x + 2.1, y + 0.42, z + 2.1], [x - 2.1, y + 0.42, z + 2.1], water);
  ball(M, x, y + 0.7, z, 0.35, 0.5, 0.35, stone, rnd, 2, 5);
  // çiçek tarhları (köşelerde)
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const bx = x + sx * (hw - 3.4), bz = z + sz * (hd - 3.6);
    flowers(M, bx, gy(bx, bz), bz, 1.5, rnd);
    for (let i = 0; i < 3; i++) bush(M, bx + (rnd() - 0.5) * 1.4, gy(bx, bz), bz + (rnd() - 0.5) * 1.4, 0.55, rnd);
  }
  // banklar (yola bakar) — geometri ayrıca çarpışma olarak eklenir
  const benches: { x: number; z: number; yaw: number }[] = [];
  for (const sx of [-1, 1]) {
    const bx = x + sx * (hw - 2.2);
    for (const dz of [-4.2, 4.2]) { benches.push({ x: bx, z: z + dz, yaw: sx > 0 ? -Math.PI / 2 : Math.PI / 2 }); }
  }
  for (const b of benches) {
    const by = gy(b.x, b.z);
    benchAt(M, b.x, by, b.z, b.yaw, rnd);
  }
  // park lambaları
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const lx = x + sx * (hw - 1.5), lz = z + sz * (hd - 1.5), ly = gy(lx, lz);
    const metal: RGB = rgb(0x2b3036);
    trunk(M, lx, ly, lz, 3.4, 0.09, 0.07, metal, 5);
    ball(M, lx, ly + 3.55, lz, 0.3, 0.34, 0.3, rgb(0xfff1c8), rnd, 2, 5);
  }
  // parkın içinde ağaçlar
  for (let i = 0; i < 10; i++) {
    const ax = x + (rnd() - 0.5) * (hw * 2 - 5), az = z + (rnd() - 0.5) * (hd * 2 - 5);
    if (Math.hypot(ax - x, az - z) < 3.4) continue;
    const ay = gy(ax, az);
    if (rnd() < 0.55) broadleaf(M, ax, ay - 0.1, az, 0.8 + rnd() * 0.3, rnd, rgb(pick(LEAF, rnd)));
    else if (rnd() < 0.5) broadleaf(M, ax, ay - 0.1, az, 0.9, rnd, rgb(pick(BLOSSOM, rnd)));
    else pine(M, ax, ay - 0.1, az, 0.8, rnd);
  }
  return { benches, geometry: () => M.geometry(), tris: M.tris };
}

/** Bank geometrisi: ahşap oturak + sırt + döküm ayaklar. */
export function benchAt(M: Builder | null, x: number, y: number, z: number, yaw: number, r: Rng, standalone = false) {
  const B = M ?? new Builder();
  const ca = Math.cos(yaw), sa = Math.sin(yaw);
  const L = (lx: number, ly: number, lz: number): number[] => [x + lx * ca + lz * sa, y + ly, z - lx * sa + lz * ca];
  const wood: RGB = rgb(0x9a6b3c), wood2: RGB = rgb(0x855a30), iron: RGB = rgb(0x2e3238);
  // oturak: 3 ince tahta
  for (let i = 0; i < 3; i++) {
    const d = -0.22 + i * 0.22;
    B.quad(L(-0.85, 0.46, d - 0.09), L(0.85, 0.46, d - 0.09), L(0.85, 0.46, d + 0.09), L(-0.85, 0.46, d + 0.09), jitter(i === 1 ? wood2 : wood, r, 0.05));
    B.quad(L(-0.85, 0.46, d + 0.09), L(0.85, 0.46, d + 0.09), L(0.85, 0.44, d + 0.09), L(-0.85, 0.44, d + 0.09), wood2);
  }
  // sırt
  for (let i = 0; i < 2; i++) {
    const yy = 0.62 + i * 0.19;
    B.quad(L(-0.85, yy, -0.3), L(0.85, yy, -0.3), L(0.85, yy + 0.15, -0.3), L(-0.85, yy + 0.15, -0.3), jitter(wood, r, 0.05));
  }
  // ayaklar
  for (const sx of [-0.72, 0.72]) {
    B.quad(L(sx - 0.04, 0, -0.26), L(sx + 0.04, 0, -0.26), L(sx + 0.04, 0.46, -0.26), L(sx - 0.04, 0.46, -0.26), iron);
    B.quad(L(sx - 0.04, 0, 0.26), L(sx + 0.04, 0, 0.26), L(sx + 0.04, 0.46, 0.26), L(sx - 0.04, 0.46, 0.26), iron);
    B.quad(L(sx - 0.04, 0.4, -0.26), L(sx + 0.04, 0.4, -0.26), L(sx + 0.04, 0.92, -0.3), L(sx - 0.04, 0.92, -0.3), iron);
  }
  return standalone ? B.geometry() : null;
}

export interface BenchSpot { x: number; z: number; y: number; yaw: number }

/** Sokak mobilyası: banklar + çöp kutuları, tek mesh. */
export function buildFurniture(benches: BenchSpot[], bins: BenchSpot[]): THREE.BufferGeometry | null {
  if (!benches.length && !bins.length) return null;
  const M = new Builder();
  let s = 7771;
  const rnd: Rng = () => { s = (s * 1664525 + 1013904223) | 0; return ((s >>> 8) & 0xffffff) / 0x1000000; };
  for (const b of benches) benchAt(M, b.x, b.y, b.z, b.yaw, rnd);
  for (const b of bins) {
    // çöp kutusu: koyu yeşil gövde + kapak
    const body: RGB = rgb(0x2f5a3a), lid: RGB = rgb(0x4a4f55);
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * 6.2832, a1 = ((i + 1) / 6) * 6.2832;
      const r0 = 0.27, r1 = 0.24, h = 0.78;
      M.quad([b.x + Math.cos(a0) * r0, b.y, b.z + Math.sin(a0) * r0], [b.x + Math.cos(a1) * r0, b.y, b.z + Math.sin(a1) * r0],
        [b.x + Math.cos(a1) * r1, b.y + h, b.z + Math.sin(a1) * r1], [b.x + Math.cos(a0) * r1, b.y + h, b.z + Math.sin(a0) * r1], body);
    }
    ball(M, b.x, b.y + 0.82, b.z, 0.29, 0.1, 0.29, lid, rnd, 2, 6);
  }
  return M.geometry();
}
