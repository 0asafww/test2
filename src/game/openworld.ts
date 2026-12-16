import { SignalSystem } from './signals';
import * as THREE from 'three';
import { createNoiseTexture, patchTerrain, patchWall, srgbHex, mixRgb, fbm, type Rgb } from './terrainfx';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WM, inlandDistAt } from './worldmap';
import { SEA_LEVEL, Surface } from './mapgen';
import { DECK, RC, LIFT, profilePoints, type Profile, type REdge } from './roadnet';
import type { Colliders } from './physics';
import { disposeGroup } from './architecture';
import { buildBuildingsGeometry, createArchMaterials, disposeArchMaterials, setArchRich, type ArchKind, type ArchMaterials } from './architecture';
import { buildVegetation, buildParkGeometry, buildFurniture, vegMaterial } from './vegetation';

type ParkSite = { x: number; z: number; hw: number; hd: number; y: number; seed: number };
export type Seat = { x: number; z: number; y: number; yaw: number; park: boolean };

export const CH = 200;
const HALF = WM.map.half;
const NCH = Math.round((HALF * 2) / CH);
export const LOD_RES = [4, 8, 20, 40];
const LOD_DIST = [330, 700, 1250];

export interface Building {
  x: number; z: number; w: number; d: number; h: number; ang: number; y0: number;
  r: number; g: number; b: number; hub: number; seed: number;
  /** Mimari aile, kat sayısı, yola bakan yerel yüz (+1/-1) ve semt karakteri. */
  kind: ArchKind; floors: number; face: number; district: string;
}

interface Chunk {
  ci: number; cj: number; cx: number; cz: number;
  terrain: THREE.Mesh | null; lod: number; road: boolean; trench: boolean;
  detail: THREE.Group | null;
  bg: THREE.Group | null; blod: number;
  nb: number; nt: number;
  lamps?: { im: THREE.InstancedMesh; pts: [number, number, number, number][] };
}

const C_GRASS = srgbHex(0x3f9a2b), C_MEADOW = srgbHex(0x62ad34), C_DRY = srgbHex(0x9aa83a), C_FOREST = srgbHex(0x2a6a29);
const C_SAND = srgbHex(0xeedaa8), C_SAND_DK = srgbHex(0xd9c08a), C_WET = srgbHex(0xb89f72), C_ROCK = srgbHex(0x8d867b), C_ROCK_DK = srgbHex(0x6f6a62);
const C_ALPINE = srgbHex(0xf2f5f9), C_BED = srgbHex(0x4f8f86);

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
        // ---- parsel kullanımı: semt karakterine göre mimari aile
        // Kıyıya yakın parseller hub etiketinden bağımsız olarak sahil karakteri alır
        // (haritada tek bir "coast" hub'ı var; sahilin tamamı ev/villa olmalı).
        // inlandDistAt: denizden içeri doğru mesafe (land üzerinde > 0).
        const district = inlandDistAt(cx, cz) < 120 ? 'coast' : hub.kind;
        const r2 = rnd();
        let kind: ArchKind;
        if (district === 'city') {
          if (f > 0.48 && r2 < 0.62) kind = 'tower';
          else if (r2 < 0.3) kind = 'office';
          else if (r2 < 0.58) kind = 'apartment';
          else if (r2 < 0.84) kind = 'shop';
          else kind = 'hotel';
        } else if (district === 'coast') {
          if (r2 < 0.3) kind = 'house';
          else if (r2 < 0.55) kind = 'villa';
          else if (r2 < 0.75) kind = 'duplex';
          else if (r2 < 0.92) kind = 'shop';
          else kind = 'hotel';
        } else if (district === 'mountain') {
          kind = r2 < 0.55 ? 'house' : r2 < 0.72 ? 'duplex' : r2 < 0.9 ? 'warehouse' : 'factory';
        } else if (district === 'lake') {
          kind = r2 < 0.6 ? 'house' : r2 < 0.82 ? 'duplex' : 'villa';
        } else {
          kind = r2 < 0.42 ? 'house' : r2 < 0.62 ? 'duplex' : r2 < 0.78 ? 'shop' : r2 < 0.92 ? 'warehouse' : 'factory';
        }
        const floorH = kind === 'tower' ? 3.7 : kind === 'factory' || kind === 'warehouse' ? 7.2 : kind === 'shop' ? 4.3 : 3.05;
        let floors: number;
        if (kind === 'tower') floors = 9 + Math.round(Math.pow(f, 1.1) * 17 * (0.4 + rnd() * 0.6));
        else if (kind === 'office') floors = 5 + Math.round(rnd() * (4 + f * 6));
        else if (kind === 'apartment') floors = 4 + Math.round(rnd() * 5);
        else if (kind === 'hotel') floors = 5 + Math.round(rnd() * 6);
        else if (kind === 'factory' || kind === 'warehouse') floors = rnd() < 0.4 ? 2 : 1;
        else if (kind === 'villa') floors = 2 + (rnd() < 0.5 ? 1 : 0);
        else if (kind === 'duplex') floors = 2;
        else if (kind === 'shop') floors = 1 + (rnd() < 0.55 ? 1 : 0);
        else floors = 1 + (rnd() < 0.35 ? 1 : 0);
        const h = floors * floorH + 1.0;
        const id = out.length;
        out.push({ x: cx, z: cz, w, d, h, ang, y0: hmax, r: 0, g: 1, b: 1, hub: best, seed: Math.floor(rnd() * 1e6), kind, floors, face: side, district });
        out[id].r = r;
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


export interface Geo { p: number[]; u: number[]; c: number[]; i: number[] }
interface Pt { x: number; z: number; y: number; nx: number; nz: number; s: number }
const nrmCache = new WeakMap<REdge, Float32Array>();

function edgeNormals(e: REdge) {
  let a = nrmCache.get(e);
  if (!a) {
    const n = e.xs.length;
    a = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const p = Math.max(0, i - 1), q = Math.min(n - 1, i + 1);
      const dx = e.xs[q] - e.xs[p], dz = e.zs[q] - e.zs[p], l = Math.hypot(dx, dz) || 1;
      a[i * 2] = dz / l; a[i * 2 + 1] = -dx / l;
    }
    nrmCache.set(e, a);
  }
  return a;
}

function pointAt(e: REdge, k: number, t: number, s: number): Pt {
  const nr = edgeNormals(e);
  let nx = nr[k * 2] + (nr[k * 2 + 2] - nr[k * 2]) * t, nz = nr[k * 2 + 1] + (nr[k * 2 + 3] - nr[k * 2 + 1]) * t;
  const l = Math.hypot(nx, nz) || 1;
  nx /= l; nz /= l;
  return { x: e.xs[k] + (e.xs[k + 1] - e.xs[k]) * t, z: e.zs[k] + (e.zs[k + 1] - e.zs[k]) * t, y: e.ys[k] + (e.ys[k + 1] - e.ys[k]) * t, nx, nz, s };
}

export function edgePointAtS(e: REdge, s: number): Pt {
  const cum = e.cum!;
  const last = cum.length - 1;
  const ss = Math.max(0, Math.min(cum[last], s));
  let k = 0;
  while (k < last - 1 && cum[k + 1] < ss) k++;
  const l = cum[k + 1] - cum[k] || 1;
  return pointAt(e, k, Math.max(0, Math.min(1, (ss - cum[k]) / l)), ss);
}

function slicePts(e: REdge, i0: number, i1: number, s0: number, s1: number): Pt[] {
  const cum = e.cum!;
  const lo = Math.max(s0, cum[i0]), hi = Math.min(s1, cum[i1]);
  const out: Pt[] = [];
  if (hi - lo < 0.05) return out;
  out.push(edgePointAtS(e, lo));
  for (let k = i0; k <= i1; k++) if (cum[k] > lo + 0.05 && cum[k] < hi - 0.05) out.push(pointAt(e, Math.min(k, e.xs.length - 2), k >= e.xs.length - 1 ? 1 : 0, cum[k]));
  out.push(edgePointAtS(e, hi));
  return out;
}

function gv(g: Geo, x: number, y: number, z: number, c: [number, number, number], u = 0, v = 0) {
  g.p.push(x, y, z); g.u.push(u, v); g.c.push(c[0], c[1], c[2]);
  return g.p.length / 3 - 1;
}

function quad(g: Geo, a: number, b: number, c: number, d: number, nx: number, ny: number, nz: number) {
  const p = g.p;
  const ux = p[b * 3] - p[a * 3], uy = p[b * 3 + 1] - p[a * 3 + 1], uz = p[b * 3 + 2] - p[a * 3 + 2];
  const vx = p[c * 3] - p[a * 3], vy = p[c * 3 + 1] - p[a * 3 + 1], vz = p[c * 3 + 2] - p[a * 3 + 2];
  const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx;
  if (cx * nx + cy * ny + cz * nz >= 0) g.i.push(a, b, c, a, c, d);
  else g.i.push(a, c, b, a, d, c);
}

const COL_CURB: [number, number, number] = [0.55, 0.54, 0.51];
const COL_WALK: [number, number, number] = [0.74, 0.73, 0.7];
const COL_SHOULDER: [number, number, number] = [0.62, 0.55, 0.42];
const COL_RISER: [number, number, number] = [0.46, 0.45, 0.43];
const WALL_DEPTH = 0.6;

function asphaltRun(pts: Pt[], wl: number, wr: number, bandU: [number, number], tint: [number, number, number], g: Geo) {
  const ids: number[][] = [];
  for (const q of pts) {
    ids.push([
      gv(g, q.x - q.nx * wl, q.y + LIFT.asphalt, q.z - q.nz * wl, tint, bandU[0], q.s / 8),
      gv(g, q.x + q.nx * wr, q.y + LIFT.asphalt, q.z + q.nz * wr, tint, bandU[1], q.s / 8),
    ]);
  }
  for (let k = 0; k + 1 < ids.length; k++) quad(g, ids[k][0], ids[k][1], ids[k + 1][1], ids[k + 1][0], 0, 1, 0);
}

function wallRun(pts: Pt[], side: number, off: number, topLift: number, g: Geo, col = COL_RISER) {
  const ids: number[][] = [];
  for (const q of pts) {
    const x = q.x + q.nx * off * side, z = q.z + q.nz * off * side;
    ids.push([gv(g, x, q.y + topLift, z, col), gv(g, x, q.y + topLift - WALL_DEPTH, z, col)]);
  }
  for (let k = 0; k + 1 < ids.length; k++) quad(g, ids[k][0], ids[k + 1][0], ids[k + 1][1], ids[k][1], pts[k].nx * side, 0, pts[k].nz * side);
}

function sideRun(pts: Pt[], side: number, prof: Profile, g: Geo) {
  const pp = profilePoints(prof);
  const colors: [number, number, number][] = prof.hwy ? pp.map(() => COL_SHOULDER) : [COL_CURB, COL_CURB, COL_CURB, COL_WALK, COL_WALK];
  const ids: number[][] = [];
  for (const q of pts) ids.push(pp.map((m, j) => gv(g, q.x + q.nx * m[0] * side, q.y + m[1], q.z + q.nz * m[0] * side, colors[j])));
  for (let k = 0; k + 1 < ids.length; k++) for (let j = 0; j + 1 < pp.length; j++) quad(g, ids[k][j], ids[k][j + 1], ids[k + 1][j + 1], ids[k + 1][j], 0, 1, 0);
  wallRun(pts, side, prof.oc, pp[pp.length - 1][1], g);
}

function capRun(q: Pt, side: number, prof: Profile, dir: number, g: Geo) {
  const pp = profilePoints(prof);
  const bot = pp.map((m) => gv(g, q.x + q.nx * m[0] * side, q.y + LIFT.asphalt, q.z + q.nz * m[0] * side, COL_RISER));
  const top = pp.map((m) => gv(g, q.x + q.nx * m[0] * side, q.y + m[1], q.z + q.nz * m[0] * side, COL_RISER));
  const tx = -q.nz * dir, tz = q.nx * dir;
  for (let j = 0; j + 1 < pp.length; j++) quad(g, bot[j], bot[j + 1], top[j + 1], top[j], tx, 0, tz);
}

export function buildEdgeSurface(e: REdge, i0: number, i1: number, road: Geo, side: Geo, bandU: [number, number], tint: [number, number, number]) {
  const prof = e.prof!, cum = e.cum!, len = cum[cum.length - 1];
  const m0 = e.cutA!, m1 = len - e.cutB!;
  const spans: [number, number, number][] = [];
  if (m0 > 0.05) spans.push([0, m0, prof.oc]);
  spans.push([m0, m1, prof.hw - 0.05]);
  if (len - m1 > 0.05) spans.push([m1, len, prof.oc]);
  for (const [f, t, w] of spans) {
    const pts = slicePts(e, i0, i1, f, t);
    if (pts.length < 2) continue;
    asphaltRun(pts, w, w, bandU, tint, road);
    if (w === prof.oc) for (const sd of [-1, 1]) wallRun(pts, sd, prof.oc, LIFT.asphalt, side);
  }
  const mid = slicePts(e, i0, i1, m0, m1);
  if (mid.length >= 2) {
    for (const sd of [-1, 1]) sideRun(mid, sd, prof, side);
    if (!prof.hwy) {
      if (m0 > 0.05 && m0 >= cum[i0] - 1e-6 && m0 < cum[i1]) for (const sd of [-1, 1]) capRun(mid[0], sd, prof, -1, side);
      if (len - m1 > 0.05 && m1 > cum[i0] && m1 <= cum[i1] + 1e-6) for (const sd of [-1, 1]) capRun(mid[mid.length - 1], sd, prof, 1, side);
    }
  }
}

export class OpenWorld {
  readonly group = new THREE.Group();
  readonly buildings: Building[];
  private chunks: Chunk[] = [];
  private terrainMat: THREE.MeshStandardMaterial;
  private noiseTex: THREE.DataTexture;
  private roadMat: THREE.MeshStandardMaterial;
  private plainMat: THREE.MeshStandardMaterial;
  private wallMat: THREE.MeshStandardMaterial;
  private roofMat: THREE.MeshStandardMaterial;
  private lampMat: THREE.MeshBasicMaterial;
  private waterMat: THREE.Material;
  private lampGeo: THREE.BufferGeometry;
  private sig: SignalSystem;
  private brokenLamps = new Set<number>();
  private lampZero = new THREE.Matrix4().makeScale(0, 0, 0);
  private parks: ParkSite[] = [];
  /** Oturulabilir banklar: kaldırım, park ve tepe manzaraları. */
  readonly seats: Seat[] = [];
  private byChunk = new Map<number, Building[]>();
  detailRadius = 420;
  lodScale = 1;
  stats = { terrainTris: 0, detailChunks: 0, buildings: 0, trees: 0, palms: 0 };
  readonly windowMat: THREE.MeshStandardMaterial;
  /** Prosedürel mimari malzemeleri (chunk'lar arasında paylaşılır). */
  readonly archMats: ArchMaterials;
  private river: THREE.Mesh | null = null;

  constructor(private scene: THREE.Scene, private col: Colliders, waterMat: THREE.Material, lampMat: THREE.MeshBasicMaterial) {
    this.waterMat = waterMat;
    this.lampMat = lampMat;
    this.sig = new SignalSystem(scene);
    this.sig.build(WM.roads);
    this.scene.add(this.group);
    const grain = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#c8c8c8'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 3500; i++) { const v = 150 + Math.floor(Math.random() * 90); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5); }
    });
    this.terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.96, metalness: 0 });
    this.noiseTex = createNoiseTexture(256);
    patchTerrain(this.terrainMat, this.noiseTex);
    const asphalt = canvasTexture(192, 128, (g) => {
      g.fillStyle = '#3b3d42'; g.fillRect(0, 0, 192, 128);
      for (let i = 0; i < 2600; i++) { const v = 40 + Math.floor(Math.random() * 40); g.fillStyle = `rgb(${v},${v},${v + 3})`; g.fillRect(Math.random() * 192, Math.random() * 128, 1.5, 1.5); }
      const band = (x0: number, w: number, fn: (x: (f: number) => number) => void) => fn((f) => x0 + f * w);
      // Çizgiler kalınlaştırıldı: 1,5–2 px ince çizgiler oyunda kayboluyordu.
      band(0, 64, (x) => {
        g.fillStyle = '#f2f2f2'; g.fillRect(x(0.05), 0, 3, 128); g.fillRect(x(0.95) - 3, 0, 3, 128);
        g.fillStyle = '#e3b72a'; g.fillRect(x(0.46), 0, 3, 128); g.fillRect(x(0.54) - 3, 0, 3, 128);
        g.fillStyle = '#f2f2f2'; g.fillRect(x(0.25), 0, 2, 128); g.fillRect(x(0.75) - 2, 0, 2, 128);
      });
      band(64, 64, (x) => {
        g.fillStyle = '#f2f2f2'; g.fillRect(x(0.05), 0, 3, 128); g.fillRect(x(0.95) - 3, 0, 3, 128);
        g.fillStyle = '#f7f7f7'; g.fillRect(x(0.5) - 2.5, 6, 5, 58);
        g.fillStyle = '#f2f2f2'; g.fillRect(x(0.25), 0, 2, 128); g.fillRect(x(0.75) - 2, 0, 2, 128);
      });
      band(128, 64, (x) => {
        g.fillStyle = '#f7f7f7'; g.fillRect(x(0.5) - 2.5, 8, 5, 52);
        g.fillStyle = '#e9e9e9'; g.fillRect(x(0.07), 0, 2.5, 128); g.fillRect(x(0.93) - 2.5, 0, 2.5, 128);
      });
    });
    asphalt.anisotropy = 8;
    this.roadMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.9, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.plainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const facade = canvasTexture(256, 256, (g) => {
      g.fillStyle = '#efefec'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 4200; i++) { const v = 208 + Math.floor(Math.random() * 38); g.fillStyle = `rgba(${v},${v},${v - 2},0.65)`; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
      for (let cx = 0; cx < 2; cx++) for (let cy = 0; cy < 2; cy++) {
        const x = cx * 128 + 28, y = cy * 128 + 24;
        g.fillStyle = '#8c8c88'; g.fillRect(x - 5, y - 5, 82, 90);
        g.fillStyle = '#e6e6e2'; g.fillRect(x - 3, y - 3, 78, 86);
        const gr = g.createLinearGradient(x, y, x + 72, y + 80);
        gr.addColorStop(0, '#6f98c0'); gr.addColorStop(0.45, '#31465f'); gr.addColorStop(1, '#1d2b3c');
        g.fillStyle = gr; g.fillRect(x, y, 72, 80);
        g.fillStyle = 'rgba(255,255,255,0.16)';
        g.beginPath(); g.moveTo(x, y + 6); g.lineTo(x + 40, y); g.lineTo(x + 18, y + 80); g.lineTo(x, y + 80); g.fill();
        g.fillStyle = '#d4d4cf'; g.fillRect(x + 34, y, 4, 80); g.fillRect(x, y + 36, 72, 4);
        g.fillStyle = '#b3b3ae'; g.fillRect(x - 6, y + 82, 84, 7);
        g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(x - 6, y + 89, 84, 3);
      }
    });
    const lit = canvasTexture(256, 256, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 256, 256);
      for (let cx = 0; cx < 2; cx++) for (let cy = 0; cy < 2; cy++) {
        if (Math.random() < 0.55) {
          const gr = g.createLinearGradient(0, cy * 128 + 28, 0, cy * 128 + 104);
          const warm = Math.random() < 0.5;
          gr.addColorStop(0, warm ? '#ffd98a' : '#fff1c2'); gr.addColorStop(1, warm ? '#e8a95c' : '#f4d98a');
          g.fillStyle = gr; g.fillRect(cx * 128 + 28, cy * 128 + 24, 72, 80);
          g.fillStyle = '#000'; g.fillRect(cx * 128 + 62, cy * 128 + 24, 4, 80); g.fillRect(cx * 128 + 28, cy * 128 + 60, 72, 4);
        }
      }
    }, true);
    this.wallMat = new THREE.MeshStandardMaterial({ map: facade, vertexColors: true, roughness: 0.82, metalness: 0, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0 });
    this.windowMat = this.wallMat;
    this.roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    for (const m of [this.wallMat, this.roofMat, this.plainMat]) patchWall(m);
    this.archMats = createArchMaterials();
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
    this.parks = this.findParks();
    this.seats = this.makeSeats();
    for (let cj = 0; cj < NCH; cj++) for (let ci = 0; ci < NCH; ci++) {
      this.chunks.push({ ci, cj, cx: -HALF + (ci + 0.5) * CH, cz: -HALF + (cj + 0.5) * CH, terrain: null, lod: -1, road: false, trench: false, detail: null, bg: null, blod: -1, nb: 0, nt: 0 });
    }
    for (const e of WM.roads.edges) {
      const reach = e.prof!.oc + 18;
      for (let k = 0; k < e.xs.length; k++) {
        const i0 = Math.max(0, Math.floor((e.xs[k] - reach + HALF) / CH)), i1 = Math.min(NCH - 1, Math.floor((e.xs[k] + reach + HALF) / CH));
        const j0 = Math.max(0, Math.floor((e.zs[k] - reach + HALF) / CH)), j1 = Math.min(NCH - 1, Math.floor((e.zs[k] + reach + HALF) / CH));
        for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) this.chunks[j * NCH + i].road = true;
      }
    }
    this.buildWater();
  }

  /** Banklar: kaldırım, park ve yüksek manzara noktaları. */
  private makeSeats(): Seat[] {
    const out: Seat[] = [];
    const { roads, map } = WM;
    // ---- kaldırım bankları
    for (const e of roads.edges) {
      if (e.cls === RC.Highway) continue;
      for (let i = 3; i < e.xs.length - 3; i++) {
        if (e.deck[i] || (i + Math.round(e.width)) % 13 !== 0) continue;
        const x = e.xs[i], z = e.zs[i];
        const dx = e.xs[i + 1] - e.xs[i - 1], dz = e.zs[i + 1] - e.zs[i - 1], l = Math.hypot(dx, dz) || 1;
        const nx = dz / l, nz = -dx / l;
        const side = ((i * 13) % 2 === 0) ? 1 : -1;
        const off = e.width / 2 + 1.55;
        const bx = x + nx * off * side, bz = z + nz * off * side;
        const y = roads.groundAt(bx, bz);
        if (y < SEA_LEVEL + 1.2) continue;
        out.push({ x: bx, z: bz, y, yaw: Math.atan2(-nx * side, -nz * side), park: false });
      }
    }
    // ---- park bankları (park geometrisi kendi banklarını çizer; burada sadece oturak)
    for (const p of this.parks) {
      for (const sx of [-1, 1]) for (const dz of [-4.2, 4.2]) {
        const bx = p.x + sx * (p.hw - 2.2), bz = p.z + dz;
        out.push({ x: bx, z: bz, y: roads.groundAt(bx, bz), yaw: sx > 0 ? -Math.PI / 2 : Math.PI / 2, park: true });
      }
    }
    // ---- tepe manzara bankları: yüksek ve düz noktalar
    roads.hubs.forEach((h, hi) => {
      let best: Seat | null = null, bestY = -1e9;
      for (let k = 0; k < 90; k++) {
        const a = (k / 90) * 6.2832 + hi * 2.1, r = 130 + ((k * 37) % 190);
        const x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r;
        if (!map.inBounds(x, z) || map.isWater(x, z)) continue;
        const y = roads.groundAt(x, z);
        if (y < bestY || y < SEA_LEVEL + 8 || map.slopeAt(x, z) > 0.22) continue;
        const hit = roads.nearest(x, z, 20);
        if (hit && hit.d < 10) continue;
        let bad = false;
        for (const b of this.buildings) if (Math.hypot(b.x - x, b.z - z) < b.r + 9) { bad = true; break; }
        if (bad) continue;
        bestY = y;
        best = { x, z, y, yaw: Math.atan2(h.x - x, h.z - z), park: false };
      }
      if (best) out.push(best);
    });
    return out;
  }

  /** En yakın bank (oturmak için). */
  nearestSeat(x: number, z: number, maxD = 1.9): Seat | null {
    let best: Seat | null = null, bd = maxD;
    for (const s of this.seats) {
      const d = Math.hypot(s.x - x, s.z - z);
      if (d < bd) { bd = d; best = s; }
    }
    return best;
  }

  /** Şehir içinde düz, boş alanlara park: her hub için en fazla bir tane. */
  private findParks(): ParkSite[] {
    const out: ParkSite[] = [];
    const { roads, map } = WM;
    roads.hubs.forEach((h, hi) => {
      let done = false;
      for (const rf of [0.36, 0.5, 0.64, 0.76]) {
        if (done) break;
        for (let k = 0; k < 12 && !done; k++) {
          const a = (k / 12) * 6.2832 + hi * 1.7;
          const cx = h.x + Math.cos(a) * h.radius * rf, cz = h.z + Math.sin(a) * h.radius * rf;
          const hit = roads.nearest(cx, cz, 40);
          if (hit && hit.d < 24) continue;
          if (!map.inBounds(cx, cz) || map.isWater(cx, cz)) continue;
          let hmin = 1e9, hmax = -1e9, ok = true;
          for (const [dx, dz] of [[0, 0], [15, 0], [-15, 0], [0, 11], [0, -11], [11, 9], [-11, -9]]) {
            const px = cx + dx, pz = cz + dz;
            if (!map.inBounds(px, pz) || map.isWater(px, pz)) { ok = false; break; }
            const gh = roads.groundAt(px, pz);
            if (gh < SEA_LEVEL + 2.2) { ok = false; break; }
            hmin = Math.min(hmin, gh); hmax = Math.max(hmax, gh);
          }
          if (!ok || hmax - hmin > 2.2) continue;
          let bad = false;
          for (const b of this.buildings) if (Math.hypot(b.x - cx, b.z - cz) < b.r + 23) { bad = true; break; }
          if (bad) continue;
          if (out.some((p) => Math.hypot(p.x - cx, p.z - cz) < 80)) continue;
          out.push({ x: cx, z: cz, hw: 15, hd: 11, y: hmax, seed: 4100 + out.length * 97 });
          done = true;
        }
      }
    });
    return out;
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

  private terrainMesh(ch: Chunk, lod: number, trench: boolean) {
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
        const y = roads.terrainH(x, z, trench);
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
    const m1 = fbm(x * 0.0055, z * 0.0055, 11);
    const m2 = fbm(x * 0.027, z * 0.027, 23);
    let c: Rgb;
    switch (s) {
      case Surface.Sand: c = mixRgb(C_SAND, C_SAND_DK, m2 * 0.8); break;
      case Surface.Rock: c = mixRgb(C_ROCK, C_ROCK_DK, m2); break;
      case Surface.Forest: c = mixRgb(C_FOREST, C_GRASS, m2 * 0.55); break;
      case Surface.Alpine: c = C_ALPINE; break;
      case Surface.Water: c = C_BED; break;
      default: c = mixRgb(mixRgb(C_GRASS, C_MEADOW, m2), C_DRY, (m1 - 0.5) * 2.2 + 0.1); break;
    }
    if (s === Surface.Grass || s === Surface.Forest) {
      const rock = Math.min(1, Math.max(0, (slope - 0.38) / 0.35));
      c = mixRgb(c, C_ROCK, rock);
    }
    if (s === Surface.Sand && y < SEA_LEVEL + 0.9) c = mixRgb(c, C_WET, 1 - (y - SEA_LEVEL) / 0.9);
    let r = c[0], g = c[1], b = c[2];
    if (y < SEA_LEVEL) {
      const d = Math.min(1, (SEA_LEVEL - y) / 6);
      r *= 0.75 - d * 0.5; g *= 0.92 - d * 0.4; b *= 0.95 - d * 0.25;
    }
    const k = 0.94 + n * 0.12;
    out[o] = Math.min(1, r * k); out[o + 1] = Math.min(1, g * k); out[o + 2] = Math.min(1, b * k);
  }

  private detailFor(ch: Chunk, blod: number): THREE.Group {
    ch.blod = blod;
    const g = new THREE.Group();
    const x0 = -HALF + ch.ci * CH, z0 = -HALF + ch.cj * CH, x1 = x0 + CH, z1 = z0 + CH;
    const { roads, map } = WM;
    const road: Geo = { p: [], u: [], c: [], i: [] };
    const side: Geo = { p: [], u: [], c: [], i: [] };
    const zp: number[] = [], zc: number[] = [], zi: number[] = [];
    const structs: THREE.BufferGeometry[] = [];
    const lampPts: [number, number, number, number][] = [];
    for (const e of roads.edges) {
      const bandU: [number, number] = e.cls === RC.Highway ? [0.01, 0.32] : e.cls === RC.Arterial ? [0.34, 0.65] : [0.67, 0.98];
      const tint: [number, number, number] = e.cls === RC.Highway ? [0.92, 0.92, 0.95] : [1, 1, 1];
      const cum = e.cum!, len = cum[cum.length - 1];
      let runStart = -1;
      const flush = (iEnd: number) => {
        if (runStart >= 0 && iEnd > runStart) buildEdgeSurface(e, runStart, iEnd, road, side, bandU, tint);
        runStart = -1;
      };
      for (let i = 0; i < e.xs.length - 1; i++) {
        const mx = (e.xs[i] + e.xs[i + 1]) / 2, mz = (e.zs[i] + e.zs[i + 1]) / 2;
        const inside = mx >= x0 && mx < x1 && mz >= z0 && mz < z1;
        if (inside) { if (runStart < 0) runStart = i; } else flush(i);
        if (inside && i === e.xs.length - 2) flush(i + 1);
        if (!inside) continue;
        if (e.deck[i] || e.deck[i + 1]) this.deckParts(e, i, structs);
        if (e.cls !== RC.Highway && !e.deck[i] && !e.deck[i + 1] && (i + e.id) % 5 === 0 && cum[i] > e.cutA! + 3 && cum[i] < len - e.cutB! - 3) {
          const sd = ((i + e.id) / 5) % 2 === 0 ? 1 : -1;
          const q = edgePointAtS(e, cum[i]);
          const prof = e.prof!;
          const off = prof.hw + 0.34 + (prof.sw - 0.34) * 0.5;
          lampPts.push([q.x + q.nx * off * sd, q.y + LIFT.walk, q.z + q.nz * off * sd, Math.atan2(q.nz * sd, q.nx * sd)]);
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
    if (road.i.length) {
      const m = new THREE.Mesh(mk(road.p, road.u, road.c, road.i), this.roadMat);
      m.receiveShadow = true; m.matrixAutoUpdate = false;
      g.add(m);
    }
    if (side.i.length) {
      const m = new THREE.Mesh(mk(side.p, side.u, side.c, side.i), this.plainMat);
      m.receiveShadow = true; m.matrixAutoUpdate = false;
      g.add(m);
    }
    for (const nd of roads.nodes) {
      if (nd.x < x0 || nd.x >= x1 || nd.z < z0 || nd.z >= z1 || nd.edges.length < 2) continue;
      let w = 0;
      for (const ei of nd.edges) w = Math.max(w, roads.edges[ei].width);
      const cg = new THREE.CircleGeometry(w * 0.5 + 1.4, 18).rotateX(-Math.PI / 2).translate(nd.x, nd.y + 0.07, nd.z);
      const col: number[] = [];
      for (let k = 0; k < cg.attributes.position.count; k++) col.push(0.23, 0.24, 0.26);
      cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      structs.push(cg.toNonIndexed());
      if (nd.edges.length < 3) continue;
      // Kavşağın her ağzında zebra: yol enine beyaz şeritler.
      const zy = nd.y + LIFT.asphalt + 0.03;
      for (const ei of nd.edges) {
        const e = roads.edges[ei];
        const u = e.a === nd.id ? 0 : e.xs.length - 1;
        const v = e.a === nd.id ? Math.min(e.xs.length - 1, 2) : Math.max(0, e.xs.length - 3);
        let dx = e.xs[v] - e.xs[u], dz = e.zs[v] - e.zs[u];
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const nx = dz, nz = -dx;
        const half = e.prof ? e.prof.hw : e.width / 2, len = 2.6, d0 = half + 1.0;
        const ns = Math.max(3, Math.floor((half * 2) / 1.1));
        for (let s = 0; s < ns; s++) {
          const off = -half + (s + 0.5) * ((half * 2) / ns);
          const mx = nd.x + dx * (d0 + len / 2) + nx * off, mz = nd.z + dz * (d0 + len / 2) + nz * off;
          const sw = 0.26, hl = len / 2;
          const ax = mx - nx * sw - dx * hl, az = mz - nz * sw - dz * hl;
          const bx = mx + nx * sw - dx * hl, bz = mz + nz * sw - dz * hl;
          const cx2 = mx + nx * sw + dx * hl, cz2 = mz + nz * sw + dz * hl;
          const dx2 = mx - nx * sw + dx * hl, dz2 = mz - nz * sw + dz * hl;
          const base = zp.length / 3;
          zp.push(ax, zy, az, bx, zy, bz, cx2, zy, cz2, dx2, zy, dz2);
          for (let k = 0; k < 4; k++) zc.push(0.93, 0.93, 0.9);
          zi.push(base, base + 2, base + 1, base, base + 3, base + 2);
        }
      }
    }
    if (zi.length) {
      const zg = new THREE.BufferGeometry();
      zg.setAttribute('position', new THREE.Float32BufferAttribute(zp, 3));
      zg.setAttribute('color', new THREE.Float32BufferAttribute(zc, 3));
      zg.setIndex(zi);
      zg.computeVertexNormals();
      const zm = new THREE.Mesh(zg, this.plainMat);
      zm.receiveShadow = true; zm.matrixAutoUpdate = false;
      g.add(zm);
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
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      lampPts.forEach((l, k) => {
        if (this.brokenLamps.has((ch.cj * NCH + ch.ci) * 8192 + k)) { im.setMatrixAt(k, zero); return; }
        q.setFromAxisAngle(up, -l[3]); p.set(l[0], l[1], l[2]); mat.compose(p, q, sc2); im.setMatrixAt(k, mat);
      });
      ch.lamps = { im, pts: lampPts };
      im.matrixAutoUpdate = false; im.frustumCulled = true;
      g.add(im);
    }
    const bl = this.byChunk.get(ch.ci * 64 + ch.cj);
    if (bl && bl.length) {
      const bg = this.buildBldGroup(ch, ch.blod);
      if (bg) { g.add(bg); ch.bg = bg; }
      this.stats.buildings += bl.length;
      ch.nb = bl.length;
    }
    this.addVegetation(ch, g, roads, map);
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

  private addVegetation(ch: Chunk, g: THREE.Group, roads: typeof WM.roads, map: typeof WM.map) {
    const x0 = -HALF + ch.ci * CH, z0 = -HALF + ch.cj * CH;
    const inPark = (x: number, z: number) => this.parks.some((p) => Math.abs(x - p.x) < p.hw + 1.5 && Math.abs(z - p.z) < p.hd + 1.5);
    const res = buildVegetation({
      x0, z0, size: CH, seed: ch.ci * 7331 + ch.cj * 197 + 11, scale: this.treeScale,
      roads,
      surfaceAt: (x, z) => map.surfaceAt(x, z), slopeAt: (x, z) => map.slopeAt(x, z),
      inBounds: (x, z) => map.inBounds(x, z),
      nearBuilding: (x, z, r) => this.nearBuilding(ch, x, z, r),
      inPark,
    });
    if (res.mesh) {
      g.add(res.mesh);
      const n = res.trees + res.palms;
      this.stats.trees += n; this.stats.palms = Math.max(this.stats.palms, 0) + res.palms; ch.nt += n;
    }

    // ---- sokak mobilyası: kaldırım/tepe bankları ve çöp kutuları
    const benches: { x: number; z: number; y: number; yaw: number }[] = [];
    const bins: { x: number; z: number; y: number; yaw: number }[] = [];
    for (const s of this.seats) {
      if (s.park) continue;
      if (s.x < x0 - 2 || s.x > x0 + CH + 2 || s.z < z0 - 2 || s.z > z0 + CH + 2) continue;
      benches.push({ x: s.x, z: s.z, y: s.y, yaw: s.yaw });
      this.col.addBox({ minX: s.x - 1.0, maxX: s.x + 1.0, minZ: s.z - 0.5, maxZ: s.z + 0.5, h: s.y + 0.9 });
      if (benches.length % 3 === 0) {
        const tx = s.x + Math.sin(s.yaw) * 1.15, tz = s.z + Math.cos(s.yaw) * 1.15;
        bins.push({ x: tx, z: tz, y: roads.groundAt(tx, tz), yaw: 0 });
      }
    }
    const fg = buildFurniture(benches, bins);
    if (fg) {
      const m = new THREE.Mesh(fg, vegMaterial());
      m.castShadow = false; m.receiveShadow = true; m.matrixAutoUpdate = false;
      g.add(m);
    }

    // ---- parklar
    for (const p of this.parks) {
      if (p.x + p.hw < x0 || p.x - p.hw > x0 + CH || p.z + p.hd < z0 || p.z - p.hd > z0 + CH) continue;
      const pk = buildParkGeometry(p.x, p.z, p.hw, p.hd, p.y, p.seed, (qx, qz) => roads.groundAt(qx, qz));
      const mesh = new THREE.Mesh(pk.geometry(), vegMaterial());
      mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
      g.add(mesh);
      for (const b of pk.benches) this.col.addBox({ minX: b.x - 0.95, maxX: b.x + 0.95, minZ: b.z - 0.5, maxZ: b.z + 0.5, h: roads.groundAt(b.x, b.z) + 0.95 });
      this.col.addCirc({ x: p.x, z: p.z, r: 2.45, h: p.y + 0.6 });
    }
  }

  treeScale = 1;

  private nearBuilding(ch: Chunk, x: number, z: number, pad = 2.5) {
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const list = this.byChunk.get((ch.ci + di) * 64 + (ch.cj + dj));
      if (!list) continue;
      for (const b of list) if (Math.hypot(b.x - x, b.z - z) < b.r + pad) return true;
    }
    return false;
  }

  private lodFor(d: number) {
    const s = this.lodScale;
    return d < LOD_DIST[0] * s ? 0 : d < LOD_DIST[1] * s ? 1 : d < LOD_DIST[2] * s ? 2 : 3;
  }

  /** Bina detay LOD'u: 0 tam, 1 orta, 2 uzak siluet. */
  private bLodFor(d: number) { return d < 110 * this.lodScale ? 0 : d < 280 * this.lodScale ? 1 : 2; }

  private buildBldGroup(ch: Chunk, lod: number): THREE.Group | null {
    const bl = this.byChunk.get(ch.ci * 64 + ch.cj);
    if (!bl || !bl.length) return null;
    const g = new THREE.Group();
    for (const m of buildBuildingsGeometry(bl, lod, this.archMats)) g.add(m);
    g.matrixAutoUpdate = false;
    return g;
  }

  // Chunk sıralama önbelleği: her karede 36 chunk için yeni obje + sort yapmak
  // GC baskısı ve CPU yükü yaratıyordu. Yalnız oyuncu 60 m'den fazla hareket
  // ettiyse yeniden sırala.
  private _chunkOrder: Chunk[] = [];
  private _sortPx = NaN; private _sortPz = NaN;
  update(px: number, pz: number, detailRadius = this.detailRadius, budget = 2) {
    let ops = 0;
    if (this._chunkOrder.length !== this.chunks.length ||
        Math.abs(px - this._sortPx) > 60 || Math.abs(pz - this._sortPz) > 60) {
      this._chunkOrder = this.chunks.slice().sort((a, b) =>
        Math.hypot(a.cx - px, a.cz - pz) - Math.hypot(b.cx - px, b.cz - pz));
      this._sortPx = px; this._sortPz = pz;
    }
    for (const c of this._chunkOrder) {
      const d = Math.hypot(c.cx - px, c.cz - pz);
      const want = d < detailRadius + CH * 0.5;
      const trench = c.road && (want || !!c.detail);
      const lod = trench ? 0 : this.lodFor(d);
      if ((c.lod !== lod || c.trench !== trench) && ops < budget) {
        if (c.terrain) { this.group.remove(c.terrain); c.terrain.geometry.dispose(); this.stats.terrainTris = Math.max(0, this.stats.terrainTris - (c.terrain.geometry.index?.count ?? 0) / 3); }
        c.terrain = this.terrainMesh(c, lod, trench);
        c.lod = lod;
        c.trench = trench;
        this.group.add(c.terrain);
        ops++;
      }
      const blod = this.bLodFor(d);
      if (want && !c.detail && ops < budget + 1) {
        c.detail = this.detailFor(c, blod);
        ops++;
      } else if (want && c.detail && c.blod !== blod && ops < budget + 2) {
        // Bina LOD'u mesafeye göre yükselt/düşür (yol geometrisi yeniden kurulmaz).
        if (c.bg) { c.detail.remove(c.bg); disposeGroup(c.bg); c.bg = null; }
        const ng = this.buildBldGroup(c, blod);
        if (ng) { c.detail.add(ng); c.bg = ng; }
        c.blod = blod;
        ops++;
      } else if (!want && c.detail && d > detailRadius + CH * 1.2) {
        this.disposeDetail(c);
      }
    }
  }

  private disposeDetail(c: Chunk) {
    if (!c.detail) return;
    c.bg = null; c.blod = -1;
    this.group.remove(c.detail);
    c.detail.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry && m.geometry !== this.lampGeo) m.geometry.dispose();
    });
    c.detail = null;
    this.stats.detailChunks = Math.max(0, this.stats.detailChunks - 1);
    this.stats.buildings = Math.max(0, this.stats.buildings - c.nb);
    this.stats.trees = Math.max(0, this.stats.trees - c.nt);
    c.nb = 0; c.nt = 0;
  }

  setRich(on: boolean) {
    const want = on ? this.wallMat.map : null;
    if (this.wallMat.bumpMap !== want) { this.wallMat.bumpMap = want; this.wallMat.bumpScale = 0.9; this.wallMat.needsUpdate = true; }
    setArchRich(this.archMats, on);
  }

  setTrees(scale: number) {
    if (scale === this.treeScale) return;
    this.treeScale = scale;
    for (const c of this.chunks) this.disposeDetail(c);
  }

  updateSignals(dt: number, time: number) { this.sig.update(dt, time); }

  breakSignalNear(x: number, z: number, r: number) { return this.sig.breakNear(x, z, r); }

  breakLampNear(x: number, z: number, r: number): { x: number; y: number; z: number } | null {
    const ci = Math.floor((x + HALF) / CH), cj = Math.floor((z + HALF) / CH);
    let best: { ch: Chunk; k: number } | null = null, bd = r * r;
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      if (i < 0 || j < 0 || i >= NCH || j >= NCH) continue;
      const ch = this.chunks[j * NCH + i];
      if (!ch.lamps) continue;
      const pts = ch.lamps.pts;
      for (let k = 0; k < pts.length; k++) {
        if (this.brokenLamps.has((j * NCH + i) * 8192 + k)) continue;
        const d = (pts[k][0] - x) ** 2 + (pts[k][2] - z) ** 2;
        if (d < bd) { bd = d; best = { ch, k }; }
      }
    }
    if (!best) return null;
    const { ch, k } = best;
    this.brokenLamps.add((ch.cj * NCH + ch.ci) * 8192 + k);
    ch.lamps!.im.setMatrixAt(k, this.lampZero);
    ch.lamps!.im.instanceMatrix.needsUpdate = true;
    const l = ch.lamps!.pts[k];
    return { x: l[0], y: l[1], z: l[2] };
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
    for (const m of [this.terrainMat, this.roadMat, this.plainMat, this.wallMat, this.roofMat]) m.dispose();
    this.noiseTex.dispose();
    disposeArchMaterials(this.archMats);
    this.lampGeo.dispose();
    this.sig.dispose();
  }
}

void DECK;
