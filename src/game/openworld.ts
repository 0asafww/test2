import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WM } from './worldmap';
import { SEA_LEVEL, Surface } from './mapgen';
import { DECK, RC, type REdge } from './roadnet';
import type { Colliders } from './physics';

export const CH = 200;
const HALF = WM.map.half;
const NCH = Math.round((HALF * 2) / CH);
export const LOD_RES = [4, 8, 20, 40];
const LOD_DIST = [330, 700, 1250];

export interface Building {
  x: number; z: number; w: number; d: number; h: number; ang: number; y0: number;
  r: number; g: number; b: number; gable: boolean; hub: number; seed: number;
}

interface Chunk {
  ci: number; cj: number; cx: number; cz: number;
  terrain: THREE.Mesh | null; lod: number;
  detail: THREE.Group | null;
  nb: number; nt: number;
}

function hash2(a: number, b: number) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function rngOf(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const PAL: Record<string, [number, number, number][]> = {
  city: [[0.62, 0.7, 0.8], [0.72, 0.78, 0.86], [0.55, 0.6, 0.7], [0.84, 0.86, 0.9], [0.95, 0.9, 0.82]],
  coast: [[0.98, 0.95, 0.86], [0.88, 0.94, 0.9], [0.99, 0.87, 0.76], [0.92, 0.9, 0.96]],
  lake: [[0.9, 0.84, 0.74], [0.82, 0.88, 0.84], [0.96, 0.9, 0.8]],
  mountain: [[0.62, 0.45, 0.32], [0.72, 0.58, 0.42], [0.55, 0.5, 0.44], [0.8, 0.7, 0.55]],
  plain: [[0.94, 0.9, 0.84], [0.88, 0.84, 0.78], [0.96, 0.88, 0.8], [0.86, 0.9, 0.88], [0.98, 0.84, 0.88]],
};

function buildingsList(): Building[] {
  const out: Building[] = [];
  const { map, roads } = WM;
  const rnd = rngOf(9091);
  const cellG = new Map<number, number[]>();
  const key = (i: number, j: number) => (i + 256) * 512 + (j + 256);
  const hubIdx = (x: number, z: number) => {
    let best = -1, bd = 1.15;
    roads.hubs.forEach((h, i) => {
      const d = Math.hypot(h.x - x, h.z - z) / h.radius;
      if (d < bd) { bd = d; best = i; }
    });
    return { best, d: bd };
  };
  const spots: [number, number][] = [];
  const L = WM.locs;
  for (const k of Object.keys(L) as (keyof typeof L)[]) {
    const v = L[k] as [number, number] | [number, number][] | number;
    if (typeof v === 'number') continue;
    if (typeof v[0] === 'number') spots.push(v as [number, number]);
    else for (const q of v as [number, number][]) spots.push(q);
  }
  const free = (x: number, z: number, r: number) => {
    for (let i = Math.floor((x - r - 30) / 24); i <= Math.floor((x + r + 30) / 24); i++) {
      for (let j = Math.floor((z - r - 30) / 24); j <= Math.floor((z + r + 30) / 24); j++) {
        const a = cellG.get(key(i, j));
        if (!a) continue;
        for (const id of a) {
          const b = out[id];
          if (Math.hypot(b.x - x, b.z - z) < b.r + r) return false;
        }
      }
    }
    return true;
  };
  for (const e of roads.edges) {
    if (e.cls === RC.Highway) continue;
    const mi = e.xs.length >> 1;
    const { best, d: hd } = hubIdx(e.xs[mi], e.zs[mi]);
    if (best < 0) continue;
    const hub = roads.hubs[best];
    const palette = PAL[hub.kind] ?? PAL.plain;
    let acc = 0, next = 6 + rnd() * 6;
    for (let i = 1; i < e.xs.length; i++) {
      const dx = e.xs[i] - e.xs[i - 1], dz = e.zs[i] - e.zs[i - 1];
      const seg = Math.hypot(dx, dz);
      acc += seg;
      if (acc < next) continue;
      next = acc + (hub.kind === 'city' ? 15 : 20) + rnd() * 8;
      if (e.deck[i]) continue;
      const tx = dx / seg, tz = dz / seg;
      for (const side of [-1, 1]) {
        if (rnd() < 0.12) continue;
        const dist = Math.hypot(e.xs[i] - hub.x, e.zs[i] - hub.z);
        const f = Math.max(0, 1 - dist / hub.radius);
        const w = (hub.kind === 'city' ? 11 + rnd() * 8 : 8 + rnd() * 6);
        const d = 9 + rnd() * 7;
        const setback = e.width * 0.5 + 4.2 + rnd() * 3.2;
        const cx = e.xs[i] - tz * side * (setback + d / 2), cz = e.zs[i] + tx * side * (setback + d / 2);
        const ang = Math.atan2(tx, tz);
        const r = Math.hypot(w, d) * 0.5 * 0.9;
        if (!free(cx, cz, r)) continue;
        if (spots.some(([sx, sz]) => Math.hypot(sx - cx, sz - cz) < 13 + r)) continue;
        const ca = Math.cos(ang), sa = Math.sin(ang);
        let hmin = 1e9, hmax = -1e9, ok = true;
        const pts: [number, number][] = [[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]];
        for (const [lx, lz] of pts) {
          const px = cx + lx * ca + lz * sa, pz = cz - lx * sa + lz * ca;
          if (!map.inBounds(px, pz) || map.isWater(px, pz) || map.surfaceAt(px, pz) === Surface.Water) { ok = false; break; }
          const gh = roads.groundAt(px, pz);
          if (gh < SEA_LEVEL + 1.1) { ok = false; break; }
          hmin = Math.min(hmin, gh); hmax = Math.max(hmax, gh);
          const hit = roads.nearest(px, pz, 22);
          if (hit && hit.d < roads.edges[hit.edge].width * 0.5 + 3.4) { ok = false; break; }
        }
        if (!ok || hmax - hmin > 2.4) continue;
        let h: number;
        if (hub.kind === 'city') h = f < 0.22 ? 7 + rnd() * 7 : 9 + Math.pow(f, 1.5) * 54 * (0.35 + rnd() * 0.65);
        else if (hub.kind === 'mountain') h = 4.5 + rnd() * 3.5;
        else h = 5.5 + rnd() * 8 * (0.4 + f);
        const c = palette[Math.floor(rnd() * palette.length)];
        const k = 0.9 + rnd() * 0.2;
        const id = out.length;
        out.push({ x: cx, z: cz, w, d, h, ang, y0: hmax, r, g: c[1] * k, b: c[2] * k, gable: h < 12 && rnd() < 0.65, hub: best, seed: Math.floor(rnd() * 1e6) });
        out[id].r = r;
        (out[id] as Building & { cr: number }).cr = c[0] * k;
        for (let a = Math.floor((cx - r) / 24); a <= Math.floor((cx + r) / 24); a++) for (let b = Math.floor((cz - r) / 24); b <= Math.floor((cz + r) / 24); b++) {
          const kk = key(a, b);
          const arr = cellG.get(kk);
          if (arr) arr.push(id); else cellG.set(kk, [id]);
        }
        void hd;
      }
    }
  }
  return out;
}

function wallGeometry(bl: Building, y0: number, hgt: number) {
  const hw = bl.w / 2, hd = bl.d / 2;
  const ca = Math.cos(bl.ang), sa = Math.sin(bl.ang);
  const world = (lx: number, lz: number): [number, number] => [bl.x + lx * ca + lz * sa, bl.z - lx * sa + lz * ca];
  const corners: [number, number][] = [world(-hw, -hd), world(hw, -hd), world(hw, hd), world(-hw, hd)];
  const pos: number[] = [], uv: number[] = [], col: number[] = [], idx: number[] = [];
  const cr = (bl as Building & { cr: number }).cr;
  const off = (bl.seed % 97) / 97;
  const top = y0 + hgt;
  for (let s = 0; s < 4; s++) {
    const a = corners[s], b = corners[(s + 1) % 4];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const base = pos.length / 3;
    pos.push(a[0], y0, a[1], b[0], y0, b[1], b[0], top, b[1], a[0], top, a[1]);
    const u1 = len / 3.4, v1 = hgt / 3.3;
    uv.push(off, 0, off + u1, 0, off + u1, v1, off, v1);
    for (let k = 0; k < 4; k++) col.push(cr, bl.g, bl.b);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return { g, corners, top };
}

function roofGeometry(bl: Building, corners: [number, number][], top: number) {
  const pos: number[] = [], col: number[] = [], idx: number[] = [];
  const cr = (bl as Building & { cr: number }).cr * 0.55, cg = bl.g * 0.5, cb = bl.b * 0.5;
  if (!bl.gable) {
    const y = top + 0.12;
    for (const c of corners) { pos.push(c[0], y, c[1]); col.push(cr, cg, cb); }
    idx.push(0, 2, 1, 0, 3, 2);
  } else {
    const rise = Math.min(bl.w, bl.d) * 0.32;
    const mid = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const m1 = mid(corners[0], corners[3]), m2 = mid(corners[1], corners[2]);
    const longAxis = bl.w >= bl.d;
    const ridgeA = longAxis ? m1 : mid(corners[0], corners[1]);
    const ridgeB = longAxis ? m2 : mid(corners[3], corners[2]);
    const pts: [number, number, number][] = [
      [corners[0][0], top, corners[0][1]], [corners[1][0], top, corners[1][1]], [corners[2][0], top, corners[2][1]], [corners[3][0], top, corners[3][1]],
      [ridgeA[0], top + rise, ridgeA[1]], [ridgeB[0], top + rise, ridgeB[1]],
    ];
    for (const p of pts) { pos.push(p[0], p[1], p[2]); col.push(cr * 1.5, cg * 0.9, cb * 0.8); }
    if (longAxis) idx.push(0, 4, 5, 0, 5, 1, 3, 2, 5, 3, 5, 4, 0, 3, 4, 1, 5, 2);
    else idx.push(0, 1, 5, 0, 5, 4, 3, 5, 2, 3, 4, 5, 0, 4, 3, 1, 2, 5);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function ribbon(e: REdge, i0: number, i1: number, off0: number, off1: number, lift: number, pos: number[], uv: number[], col: number[], idx: number[], tint: [number, number, number], uBand: [number, number], vScale: number, vBase: number) {
  const base = pos.length / 3;
  for (let i = i0; i <= i1; i++) {
    const a = e.xs.length > 1 ? Math.max(0, i - 1) : i, b = Math.min(e.xs.length - 1, i + 1);
    const dx = e.xs[b] - e.xs[a], dz = e.zs[b] - e.zs[a];
    const l = Math.hypot(dx, dz) || 1;
    const nx = dz / l, nz = -dx / l;
    const y = e.ys[i] + lift;
    pos.push(e.xs[i] + nx * off0, y, e.zs[i] + nz * off0, e.xs[i] + nx * off1, y, e.zs[i] + nz * off1);
    let dist = 0;
    for (let k = 1; k <= i; k++) dist += Math.hypot(e.xs[k] - e.xs[k - 1], e.zs[k] - e.zs[k - 1]);
    const v = (dist + vBase) / vScale;
    uv.push(uBand[0], v, uBand[1], v);
    for (let k = 0; k < 2; k++) col.push(tint[0], tint[1], tint[2]);
  }
  const n = i1 - i0;
  for (let k = 0; k < n; k++) {
    const a = base + k * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

export class OpenWorld {
  readonly group = new THREE.Group();
  readonly buildings: Building[];
  private chunks: Chunk[] = [];
  private terrainMat: THREE.MeshStandardMaterial;
  private roadMat: THREE.MeshStandardMaterial;
  private plainMat: THREE.MeshStandardMaterial;
  private wallMat: THREE.MeshStandardMaterial;
  private roofMat: THREE.MeshStandardMaterial;
  private treeMat: THREE.MeshStandardMaterial;
  private lampMat: THREE.MeshBasicMaterial;
  private waterMat: THREE.Material;
  private treeGeo: THREE.BufferGeometry;
  private rockGeo: THREE.BufferGeometry;
  private lampGeo: THREE.BufferGeometry;
  private byChunk = new Map<number, Building[]>();
  detailRadius = 420;
  lodScale = 1;
  stats = { terrainTris: 0, detailChunks: 0, buildings: 0, trees: 0 };
  readonly windowMat: THREE.MeshStandardMaterial;
  private river: THREE.Mesh | null = null;

  constructor(private scene: THREE.Scene, private col: Colliders, waterMat: THREE.Material, lampMat: THREE.MeshBasicMaterial) {
    this.waterMat = waterMat;
    this.lampMat = lampMat;
    this.scene.add(this.group);
    const grain = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 3500; i++) { const v = 150 + Math.floor(Math.random() * 90); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5); }
    });
    this.terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.96, metalness: 0 });
    const asphalt = canvasTexture(192, 128, (g) => {
      g.fillStyle = '#3b3d42'; g.fillRect(0, 0, 192, 128);
      for (let i = 0; i < 2600; i++) { const v = 40 + Math.floor(Math.random() * 40); g.fillStyle = `rgb(${v},${v},${v + 3})`; g.fillRect(Math.random() * 192, Math.random() * 128, 1.5, 1.5); }
      const band = (x0: number, w: number, fn: (x: (f: number) => number) => void) => fn((f) => x0 + f * w);
      band(0, 64, (x) => {
        g.fillStyle = '#e8e8e8'; g.fillRect(x(0.06), 0, 2, 128); g.fillRect(x(0.94) - 2, 0, 2, 128);
        g.fillStyle = '#e3b72a'; g.fillRect(x(0.46), 0, 2, 128); g.fillRect(x(0.54) - 2, 0, 2, 128);
      });
      band(64, 64, (x) => {
        g.fillStyle = '#d8d8d8'; g.fillRect(x(0.05), 0, 1.5, 128); g.fillRect(x(0.95) - 1.5, 0, 1.5, 128);
        g.fillStyle = '#f0f0f0'; g.fillRect(x(0.5) - 1.5, 8, 3, 56);
      });
      band(128, 64, (x) => {
        g.fillStyle = '#c9c9c9'; g.fillRect(x(0.5) - 1, 10, 2, 44);
      });
    });
    asphalt.anisotropy = 8;
    this.roadMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.plainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const facade = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#f2f2f0'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 700; i++) { const v = 215 + Math.floor(Math.random() * 30); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); }
      for (let cx = 0; cx < 2; cx++) for (let cy = 0; cy < 2; cy++) {
        const x = cx * 64 + 14, y = cy * 64 + 12;
        g.fillStyle = '#26364a'; g.fillRect(x, y, 36, 40);
        g.fillStyle = '#4b6585'; g.fillRect(x + 2, y + 2, 32, 14);
        g.fillStyle = '#d8d8d4'; g.fillRect(x - 2, y + 40, 40, 4);
      }
    });
    const lit = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
      for (let cx = 0; cx < 2; cx++) for (let cy = 0; cy < 2; cy++) {
        if (Math.random() < 0.55) { g.fillStyle = Math.random() < 0.5 ? '#ffd98a' : '#fff1c2'; g.fillRect(cx * 64 + 16, cy * 64 + 14, 32, 34); }
      }
    }, true);
    this.wallMat = new THREE.MeshStandardMaterial({ map: facade, vertexColors: true, roughness: 0.82, metalness: 0, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0 });
    this.windowMat = this.wallMat;
    this.roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    this.treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
    const crown = (r: number, h: number, y: number, c: [number, number, number]) => {
      const g = new THREE.ConeGeometry(r, h, 7).translate(0, y + h / 2, 0);
      const colors: number[] = [];
      for (let i = 0; i < g.attributes.position.count; i++) colors.push(c[0], c[1], c[2]);
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      return g;
    };
    const trunk = new THREE.CylinderGeometry(0.22, 0.3, 2.2, 5).translate(0, 1.1, 0);
    { const colors: number[] = []; for (let i = 0; i < trunk.attributes.position.count; i++) colors.push(0.36, 0.25, 0.16); trunk.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); }
    this.treeGeo = mergeGeometries([trunk.toNonIndexed(), crown(2.1, 4.2, 1.7, [0.9, 1, 0.9]).toNonIndexed(), crown(1.5, 3.2, 4.4, [1, 1, 1]).toNonIndexed()])!;
    const rock = new THREE.DodecahedronGeometry(1, 0);
    { const colors: number[] = []; for (let i = 0; i < rock.attributes.position.count; i++) colors.push(0.48, 0.46, 0.44); rock.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); }
    this.rockGeo = rock;
    const pole = new THREE.BoxGeometry(0.22, 6.6, 0.22).translate(0, 3.3, 0);
    const arm = new THREE.BoxGeometry(1.7, 0.18, 0.22).translate(0.85, 6.5, 0);
    const head = new THREE.BoxGeometry(0.9, 0.22, 0.45).translate(1.55, 6.42, 0);
    this.lampGeo = mergeGeometries([pole, arm, head])!;
    this.buildings = buildingsList();
    for (const b of this.buildings) {
      const n = Math.max(1, Math.ceil(Math.max(b.w, b.d) / (Math.min(b.w, b.d) * 0.95)));
      const long = b.w >= b.d, thick = Math.min(b.w, b.d) / 2;
      const ca = Math.cos(b.ang), sa = Math.sin(b.ang);
      const span = Math.max(b.w, b.d) - 2 * thick;
      for (let k = 0; k < n; k++) {
        const t = n === 1 ? 0 : (k / (n - 1) - 0.5) * span;
        const lx = long ? t : 0, lz = long ? 0 : t;
        this.col.addCirc({ x: b.x + lx * ca + lz * sa, z: b.z - lx * sa + lz * ca, r: thick * 1.02, h: b.y0 + b.h });
      }
      const ci = Math.floor((b.x + HALF) / CH), cj = Math.floor((b.z + HALF) / CH);
      const kk = ci * 64 + cj;
      const arr = this.byChunk.get(kk);
      if (arr) arr.push(b); else this.byChunk.set(kk, [b]);
    }
    for (let cj = 0; cj < NCH; cj++) for (let ci = 0; ci < NCH; ci++) {
      this.chunks.push({ ci, cj, cx: -HALF + (ci + 0.5) * CH, cz: -HALF + (cj + 0.5) * CH, terrain: null, lod: -1, detail: null, nb: 0, nt: 0 });
    }
    this.buildWater();
  }

  private buildWater() {
    const { map } = WM;
    const g = new THREE.Group();
    for (const lk of map.lakes) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(lk.r * 1.32, 40).rotateX(-Math.PI / 2), this.waterMat);
      m.position.set(lk.x, lk.level, lk.z);
      m.renderOrder = -1;
      g.add(m);
    }
    const r = map.river;
    if (r.length > 1) {
      const pos: number[] = [], idx: number[] = [];
      for (let i = 0; i < r.length; i++) {
        const a = r[Math.max(0, i - 1)], b = r[Math.min(r.length - 1, i + 1)];
        const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
        const nx = dz / l, nz = -dx / l, w = r[i].width * 0.62;
        pos.push(r[i].x + nx * w, r[i].level, r[i].z + nz * w, r[i].x - nx * w, r[i].level, r[i].z - nz * w);
      }
      for (let i = 0; i < r.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      this.river = new THREE.Mesh(geo, this.waterMat);
      this.river.renderOrder = -1;
      this.river.frustumCulled = false;
      g.add(this.river);
    }
    this.group.add(g);
  }

  private terrainMesh(ch: Chunk, lod: number) {
    const res = LOD_RES[lod];
    const n = CH / res;
    const x0 = -HALF + ch.ci * CH, z0 = -HALF + ch.cj * CH;
    const { map, roads } = WM;
    const vc = (n + 1) * (n + 1);
    const skirtCount = (n + 1) * 4;
    const pos = new Float32Array((vc + skirtCount) * 3), nor = new Float32Array((vc + skirtCount) * 3), col = new Float32Array((vc + skirtCount) * 3), uv = new Float32Array((vc + skirtCount) * 2);
    const nv = { x: 0, y: 1, z: 0 };
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const x = x0 + i * res, z = z0 + j * res, k = j * (n + 1) + i;
        const y = roads.groundAt(x, z);
        pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
        map.normalAt(x, z, nv);
        nor[k * 3] = nv.x; nor[k * 3 + 1] = nv.y; nor[k * 3 + 2] = nv.z;
        uv[k * 2] = x / 9; uv[k * 2 + 1] = z / 9;
        this.vertexColor(x, z, y, col, k * 3);
      }
    }
    const skirt = (i: number, j: number, s: number) => {
      const k = j * (n + 1) + i, sk = vc + s;
      pos[sk * 3] = pos[k * 3]; pos[sk * 3 + 1] = pos[k * 3 + 1] - 5; pos[sk * 3 + 2] = pos[k * 3 + 2];
      nor[sk * 3] = nor[k * 3]; nor[sk * 3 + 1] = nor[k * 3 + 1]; nor[sk * 3 + 2] = nor[k * 3 + 2];
      col[sk * 3] = col[k * 3]; col[sk * 3 + 1] = col[k * 3 + 1]; col[sk * 3 + 2] = col[k * 3 + 2];
      uv[sk * 2] = uv[k * 2]; uv[sk * 2 + 1] = uv[k * 2 + 1];
    };
    const idx: number[] = [];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
    let s = 0;
    const edgeS: number[][] = [[], [], [], []];
    for (let i = 0; i <= n; i++) { skirt(i, 0, s); edgeS[0].push(vc + s); s++; }
    for (let i = 0; i <= n; i++) { skirt(i, n, s); edgeS[1].push(vc + s); s++; }
    for (let j = 0; j <= n; j++) { skirt(0, j, s); edgeS[2].push(vc + s); s++; }
    for (let j = 0; j <= n; j++) { skirt(n, j, s); edgeS[3].push(vc + s); s++; }
    for (let i = 0; i < n; i++) {
      idx.push(i, edgeS[0][i], i + 1, i + 1, edgeS[0][i], edgeS[0][i + 1]);
      const t0 = n * (n + 1) + i;
      idx.push(t0, t0 + 1, edgeS[1][i], t0 + 1, edgeS[1][i + 1], edgeS[1][i]);
    }
    for (let j = 0; j < n; j++) {
      const l0 = j * (n + 1), l1 = (j + 1) * (n + 1);
      idx.push(l0, l1, edgeS[2][j], l1, edgeS[2][j + 1], edgeS[2][j]);
      const r0 = j * (n + 1) + n, r1 = (j + 1) * (n + 1) + n;
      idx.push(r0, edgeS[3][j], r1, r1, edgeS[3][j], edgeS[3][j + 1]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeBoundingSphere();
    this.stats.terrainTris += idx.length / 3;
    const m = new THREE.Mesh(g, this.terrainMat);
    m.receiveShadow = false;
    m.matrixAutoUpdate = false;
    return m;
  }

  private vertexColor(x: number, z: number, y: number, out: Float32Array, o: number) {
    const { map } = WM;
    const s = map.surfaceAt(x, z), slope = map.slopeAt(x, z);
    const n = hash2(Math.floor(x / 6), Math.floor(z / 6));
    let r = 0.45, g = 0.64, b = 0.3;
    switch (s) {
      case Surface.Sand: r = 0.89; g = 0.8; b = 0.58; break;
      case Surface.Rock: r = 0.5; g = 0.47; b = 0.44; break;
      case Surface.Forest: r = 0.27; g = 0.46; b = 0.22; break;
      case Surface.Alpine: r = 0.88; g = 0.89; b = 0.92; break;
      case Surface.Water: r = 0.62; g = 0.7; b = 0.62; break;
      default: break;
    }
    if (s === Surface.Grass || s === Surface.Forest) {
      const rock = Math.min(1, Math.max(0, (slope - 0.38) / 0.35));
      r += (0.5 - r) * rock; g += (0.47 - g) * rock; b += (0.44 - b) * rock;
    }
    if (y < SEA_LEVEL) {
      const d = Math.min(1, (SEA_LEVEL - y) / 6);
      r *= 0.8 - d * 0.45; g *= 0.9 - d * 0.35; b *= 0.95 - d * 0.2;
    }
    const k = 0.93 + n * 0.14;
    out[o] = r * k; out[o + 1] = g * k; out[o + 2] = b * k;
  }

  private detailFor(ch: Chunk): THREE.Group {
    const g = new THREE.Group();
    const x0 = -HALF + ch.ci * CH, z0 = -HALF + ch.cj * CH, x1 = x0 + CH, z1 = z0 + CH;
    const { roads, map } = WM;
    const rp: number[] = [], ru: number[] = [], rc: number[] = [], ri: number[] = [];
    const sp: number[] = [], su: number[] = [], sc: number[] = [], si: number[] = [];
    const structs: THREE.BufferGeometry[] = [];
    const lampPts: [number, number, number, number][] = [];
    const lampCol: Record<number, number> = {};
    void lampCol;
    for (const e of roads.edges) {
      const bandU: [number, number] = e.cls === RC.Highway ? [0.01, 0.32] : e.cls === RC.Arterial ? [0.34, 0.65] : [0.67, 0.98];
      const tint: [number, number, number] = e.cls === RC.Highway ? [0.92, 0.92, 0.95] : [1, 1, 1];
      let runStart = -1;
      const flush = (iEnd: number) => {
        if (runStart < 0 || iEnd <= runStart) { runStart = -1; return; }
        ribbon(e, runStart, iEnd, -e.width / 2, e.width / 2, 0.08, rp, ru, rc, ri, tint, bandU, 8, 0);
        if (e.cls !== RC.Highway) {
          ribbon(e, runStart, iEnd, e.width / 2, e.width / 2 + 2.2, 0.17, sp, su, sc, si, [0.74, 0.73, 0.7], [0, 0], 1, 0);
          ribbon(e, runStart, iEnd, -e.width / 2 - 2.2, -e.width / 2, 0.17, sp, su, sc, si, [0.74, 0.73, 0.7], [0, 0], 1, 0);
        } else {
          ribbon(e, runStart, iEnd, e.width / 2, e.width / 2 + 1.8, 0.05, sp, su, sc, si, [0.62, 0.55, 0.42], [0, 0], 1, 0);
          ribbon(e, runStart, iEnd, -e.width / 2 - 1.8, -e.width / 2, 0.05, sp, su, sc, si, [0.62, 0.55, 0.42], [0, 0], 1, 0);
        }
        runStart = -1;
      };
      for (let i = 0; i < e.xs.length - 1; i++) {
        const mx = (e.xs[i] + e.xs[i + 1]) / 2, mz = (e.zs[i] + e.zs[i + 1]) / 2;
        const inside = mx >= x0 && mx < x1 && mz >= z0 && mz < z1;
        if (inside) { if (runStart < 0) runStart = i; } else flush(i);
        if (inside && i === e.xs.length - 2) flush(i + 1);
        if (!inside) continue;
        if (e.deck[i] || e.deck[i + 1]) this.deckParts(e, i, structs);
        if (e.cls !== RC.Highway && !e.deck[i] && (i + e.id) % 5 === 0) {
          const side = ((i + e.id) / 5) % 2 === 0 ? 1 : -1;
          const dx = e.xs[i + 1] - e.xs[i], dz = e.zs[i + 1] - e.zs[i], l = Math.hypot(dx, dz) || 1;
          const off = e.width / 2 + 1.1;
          lampPts.push([e.xs[i] - (dz / l) * off * side, e.ys[i], e.zs[i] + (dx / l) * off * side, Math.atan2(dz, dx) + (side > 0 ? Math.PI / 2 : -Math.PI / 2)]);
        }
      }
    }
    const mk = (p: number[], u: number[], c: number[], ix: number[]) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      if (u.length) geo.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      geo.setIndex(ix);
      geo.computeVertexNormals();
      return geo;
    };
    if (ri.length) {
      const m = new THREE.Mesh(mk(rp, ru, rc, ri), this.roadMat);
      m.receiveShadow = true; m.matrixAutoUpdate = false;
      g.add(m);
    }
    if (si.length) {
      const m = new THREE.Mesh(mk(sp, su, sc, si), this.plainMat);
      m.receiveShadow = true; m.matrixAutoUpdate = false;
      g.add(m);
    }
    for (const nd of roads.nodes) {
      if (nd.x < x0 || nd.x >= x1 || nd.z < z0 || nd.z >= z1 || nd.edges.length < 2) continue;
      let w = 0;
      for (const ei of nd.edges) w = Math.max(w, roads.edges[ei].width);
      const cg = new THREE.CircleGeometry(w * 0.5 + 1.4, 18).rotateX(-Math.PI / 2).translate(nd.x, nd.y + 0.085, nd.z);
      const col: number[] = [];
      for (let k = 0; k < cg.attributes.position.count; k++) col.push(0.23, 0.24, 0.26);
      cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      structs.push(cg.toNonIndexed());
    }
    if (structs.length) {
      const sg = mergeGeometries(structs.map((s) => { const q = s.index ? s.toNonIndexed() : s; if (!q.attributes.uv) q.deleteAttribute('uv'); return q; }), false);
      if (sg) {
        sg.deleteAttribute('uv');
        const m = new THREE.Mesh(sg, this.plainMat);
        m.receiveShadow = true; m.castShadow = false; m.matrixAutoUpdate = false;
        g.add(m);
      }
    }
    if (lampPts.length) {
      const im = new THREE.InstancedMesh(this.lampGeo, this.lampMat, lampPts.length);
      const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc2 = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
      lampPts.forEach((l, k) => { q.setFromAxisAngle(up, -l[3]); p.set(l[0], l[1], l[2]); mat.compose(p, q, sc2); im.setMatrixAt(k, mat); });
      im.matrixAutoUpdate = false; im.frustumCulled = true;
      g.add(im);
    }
    const bl = this.byChunk.get(ch.ci * 64 + ch.cj);
    if (bl && bl.length) {
      const walls: THREE.BufferGeometry[] = [], roofs: THREE.BufferGeometry[] = [];
      for (const b of bl) {
        const bottom = b.y0 - 3.5;
        const w = wallGeometry(b, bottom, b.h + (b.y0 - bottom));
        walls.push(w.g);
        roofs.push(roofGeometry(b, w.corners, w.top));
      }
      const wm = new THREE.Mesh(mergeGeometries(walls)!, this.wallMat);
      wm.castShadow = true; wm.receiveShadow = true; wm.matrixAutoUpdate = false;
      const rm = new THREE.Mesh(mergeGeometries(roofs)!, this.roofMat);
      rm.castShadow = true; rm.receiveShadow = true; rm.matrixAutoUpdate = false;
      g.add(wm, rm);
      this.stats.buildings += bl.length;
      ch.nb = bl.length;
    }
    this.addTrees(ch, g, roads, map);
    this.group.add(g);
    this.stats.detailChunks++;
    return g;
  }

  private deckParts(e: REdge, i: number, out: THREE.BufferGeometry[]) {
    const { map } = WM;
    const ax = e.xs[i], az = e.zs[i], bx = e.xs[i + 1], bz = e.zs[i + 1];
    const ay = e.ys[i], by = e.ys[i + 1];
    const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1;
    const nx = dz / len, nz = -dx / len;
    const half = e.width / 2 + 0.3;
    const slab = new THREE.BoxGeometry(half * 2, 0.9, len + 0.2);
    const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(by - ay, len);
    const mat = new THREE.Matrix4().compose(new THREE.Vector3((ax + bx) / 2, (ay + by) / 2 - 0.42, (az + bz) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
    slab.applyMatrix4(mat);
    const paint = (g: THREE.BufferGeometry, c: [number, number, number]) => {
      const colors: number[] = [];
      for (let k = 0; k < g.attributes.position.count; k++) colors.push(c[0], c[1], c[2]);
      g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      return g;
    };
    out.push(paint(slab, [0.62, 0.62, 0.6]).toNonIndexed());
    for (const sd of [-1, 1]) {
      const rail = new THREE.BoxGeometry(0.26, 1.0, len + 0.1);
      const rm = new THREE.Matrix4().compose(new THREE.Vector3((ax + bx) / 2 + nx * sd * (e.width / 2 + 0.1), (ay + by) / 2 + 0.58, (az + bz) / 2 + nz * sd * (e.width / 2 + 0.1)), new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')), new THREE.Vector3(1, 1, 1));
      rail.applyMatrix4(rm);
      out.push(paint(rail, [0.78, 0.78, 0.76]).toNonIndexed());
    }
    if (i % 3 === 0) {
      const gy = Math.min(map.heightAt(ax, az), ay - 2);
      const hgt = Math.max(1, ay - 0.85 - gy);
      const pier = new THREE.BoxGeometry(1.5, hgt, e.width * 0.55).translate(0, hgt / 2, 0);
      pier.rotateY(Math.atan2(nx, nz));
      pier.translate(ax, gy, az);
      out.push(paint(pier, [0.55, 0.55, 0.54]).toNonIndexed());
    }
  }

  private addTrees(ch: Chunk, g: THREE.Group, roads: typeof WM.roads, map: typeof WM.map) {
    const rnd = rngOf(ch.ci * 977 + ch.cj * 131 + 5);
    const x0 = -HALF + ch.ci * CH, z0 = -HALF + ch.cj * CH;
    const trees: [number, number, number, number][] = [], rocks: [number, number, number, number][] = [];
    const tries = Math.floor(900 * this.treeScale);
    for (let t = 0; t < tries; t++) {
      const x = x0 + rnd() * CH, z = z0 + rnd() * CH;
      const s = map.surfaceAt(x, z);
      if (s === Surface.Water || s === Surface.Sand) continue;
      const slope = map.slopeAt(x, z);
      const y = roads.groundAt(x, z);
      if (y < SEA_LEVEL + 1) continue;
      const hit = roads.nearest(x, z, 18);
      if (hit && hit.d < roads.edges[hit.edge].width * 0.5 + 6) continue;
      if (s === Surface.Forest) {
        if (slope > 0.6 || rnd() > 0.85) continue;
      } else if (s === Surface.Grass) {
        if (slope > 0.4 || rnd() > 0.05) continue;
      } else if (s === Surface.Rock) {
        if (rnd() < 0.18) rocks.push([x, y, z, 0.7 + rnd() * 1.8]);
        continue;
      } else continue;
      if (this.nearBuilding(ch, x, z)) continue;
      trees.push([x, y - 0.2, z, 0.75 + rnd() * 0.7]);
    }
    if (trees.length) {
      const im = new THREE.InstancedMesh(this.treeGeo, this.treeMat, trees.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
      trees.forEach((t, k) => {
        q.setFromAxisAngle(up, (t[0] * 7.3 + t[2] * 3.1) % 6.283);
        p.set(t[0], t[1], t[2]); sc.set(t[3], t[3] * (0.9 + (k % 5) * 0.08), t[3]);
        m.compose(p, q, sc); im.setMatrixAt(k, m);
        c.setRGB(0.85 + ((k * 37) % 23) / 100, 0.9 + ((k * 17) % 19) / 100, 0.8 + ((k * 29) % 21) / 100);
        im.setColorAt(k, c);
      });
      im.castShadow = false; im.matrixAutoUpdate = false;
      im.computeBoundingSphere();
      g.add(im);
      this.stats.trees += trees.length;
      ch.nt += trees.length;
    }
    if (rocks.length) {
      const im = new THREE.InstancedMesh(this.rockGeo, this.treeMat, rocks.length);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      rocks.forEach((t, k) => { q.setFromAxisAngle(up, k * 1.7); p.set(t[0], t[1] + t[3] * 0.3, t[2]); sc.set(t[3], t[3] * 0.7, t[3]); m.compose(p, q, sc); im.setMatrixAt(k, m); });
      im.matrixAutoUpdate = false; im.computeBoundingSphere();
      g.add(im);
    }
  }

  treeScale = 1;

  private nearBuilding(ch: Chunk, x: number, z: number) {
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const list = this.byChunk.get((ch.ci + di) * 64 + (ch.cj + dj));
      if (!list) continue;
      for (const b of list) if (Math.hypot(b.x - x, b.z - z) < b.r + 2.5) return true;
    }
    return false;
  }

  private lodFor(d: number) {
    const s = this.lodScale;
    return d < LOD_DIST[0] * s ? 0 : d < LOD_DIST[1] * s ? 1 : d < LOD_DIST[2] * s ? 2 : 3;
  }

  update(px: number, pz: number, detailRadius = this.detailRadius, budget = 2) {
    let ops = 0;
    const order = this.chunks.map((c) => ({ c, d: Math.hypot(c.cx - px, c.cz - pz) })).sort((a, b) => a.d - b.d);
    for (const { c, d } of order) {
      const lod = this.lodFor(d);
      if (c.lod !== lod && ops < budget) {
        if (c.terrain) { this.group.remove(c.terrain); c.terrain.geometry.dispose(); this.stats.terrainTris = Math.max(0, this.stats.terrainTris - (c.terrain.geometry.index?.count ?? 0) / 3); }
        c.terrain = this.terrainMesh(c, lod);
        c.lod = lod;
        this.group.add(c.terrain);
        ops++;
      }
      const want = d < detailRadius + CH * 0.5;
      if (want && !c.detail && ops < budget + 1) {
        c.detail = this.detailFor(c);
        ops++;
      } else if (!want && c.detail && d > detailRadius + CH * 1.2) {
        this.disposeDetail(c);
      }
    }
  }

  private disposeDetail(c: Chunk) {
    if (!c.detail) return;
    this.group.remove(c.detail);
    c.detail.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== this.treeGeo && m.geometry !== this.rockGeo && m.geometry !== this.lampGeo) m.geometry.dispose();
    });
    c.detail = null;
    this.stats.detailChunks = Math.max(0, this.stats.detailChunks - 1);
    this.stats.buildings = Math.max(0, this.stats.buildings - c.nb);
    this.stats.trees = Math.max(0, this.stats.trees - c.nt);
    c.nb = 0; c.nt = 0;
  }

  setTrees(scale: number) {
    if (scale === this.treeScale) return;
    this.treeScale = scale;
    for (const c of this.chunks) this.disposeDetail(c);
  }

  wetMaterials() { return [this.roadMat]; }

  settle(px: number, pz: number, radius = this.detailRadius) {
    for (let i = 0; i < 4; i++) this.update(px, pz, radius, 1e9);
  }

  dispose() {
    for (const c of this.chunks) {
      if (c.terrain) { this.group.remove(c.terrain); c.terrain.geometry.dispose(); c.terrain = null; }
      this.disposeDetail(c);
    }
    this.scene.remove(this.group);
    for (const m of [this.terrainMat, this.roadMat, this.plainMat, this.wallMat, this.roofMat, this.treeMat]) m.dispose();
    this.treeGeo.dispose(); this.rockGeo.dispose(); this.lampGeo.dispose();
  }
}

void DECK;
