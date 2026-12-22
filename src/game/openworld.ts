import * as THREE from 'three';
import { createNoiseTexture, patchTerrain, srgbHex, mixRgb, fbm, type Rgb } from './terrainfx';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WM, inlandDistAt, BIZ } from './worldmap';
import { districtAt, sidewalkWidth, type DistrictKind } from './urbanlayout';
import { SEA_LEVEL, Surface } from './mapgen';
import { DECK, RC, ROAD_LIFT, SIDEWALK_LIFT, SHOULDER_FLAT, SHOULDER_RAMP, TERRAIN_SHELF, ROAD_MESH_RES, terrainHeight, type REdge } from './roadnet';
import { boxContains, type Colliders } from './physics';
import { buildTrails } from './trails';
import { disposeGroup } from './architecture';
import { buildBuildingsGeometry, createArchMaterials, disposeArchMaterials, type ArchKind, type ArchMaterials } from './architecture';
import { cloneTex, type PbrPack } from './pbrtex';
import { buildVegetation, buildParkGeometry, buildFurniture, vegMaterial } from './vegetation';
import { JOB_PARCEL_USES, HOME_PARCEL_USES, parcelDist } from './urbanparcels';
import { houseSites } from './housing';
import { districtKindAt, styleOf, EMPTY_PARCEL_USES, roadEnds, sidewalkCorners, type SidewalkCorner } from './districtstyle';
import { UrbanBatch, drawParcel } from './urbanrender';
import { SignalSystem } from './signals';
import { buildRoadDecals } from './roaddetail';
import { siteBlocks } from './sitemap';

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
  terrain: THREE.Mesh | null; lod: number;
  detail: THREE.Group | null;
  bg: THREE.Group | null; blod: number;
  /** Küçük bitkiler (çalı/çiçek/ot): uzakta gizlenir. */
  vegNear: THREE.Mesh | null;
  nb: number; nt: number;
  lamps?: { im: THREE.InstancedMesh; pts: [number, number, number, number, number][] };
}

const C_GRASS = srgbHex(0x48753a), C_MEADOW = srgbHex(0x5f8a42), C_DRY = srgbHex(0x8a8a55), C_FOREST = srgbHex(0x35563a);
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

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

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
  const cityDistricts = roads.city?.districts ?? [];
  // Meslek binalarının ve satılık evlerin parselleri şehir binasından boş kalır:
  // kargo, çekici, pizzacı, soygun deposu ve evler (Houses) kendi arsasına kurulur.
  const jobParcels = WM.parcels.filter((p) => JOB_PARCEL_USES.has(p.use) || HOME_PARCEL_USES.has(p.use));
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
        if (jobParcels.some((p) => parcelDist(p.polygon, { x: cx, z: cz }) < r + 4)) continue;
        if (spots.some(([sx, sz]) => Math.hypot(sx - cx, sz - cz) < 13 + r)) continue;
        if (siteBlocks(cx, cz, r)) continue;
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
        // ---- parsel kullanımı: semt kimliğine göre mimari aile
        // Kıyıya yakın parseller hub etiketinden bağımsız olarak sahil karakteri alır
        // (haritada tek bir "coast" hub'ı var; sahilin tamamı ev/villa olmalı).
        // inlandDistAt: denizden içeri doğru mesafe (land üzerinde > 0).
        const dd = districtAt(cityDistricts, cx, cz);
        const dk: DistrictKind | null = dd && Math.hypot(dd.x - cx, dd.z - cz) <= dd.radius * 1.08 ? dd.kind : districtKindAt(cityDistricts, cx, cz);
        const district = inlandDistAt(cx, cz) < 120 ? 'coast' : (dk ?? hub.kind);
        const r2 = rnd();
        let kind: ArchKind;
        if (district === 'center' || district === 'city') {
          if (f > 0.48 && r2 < 0.62) kind = 'tower';
          else if (r2 < 0.3) kind = 'office';
          else if (r2 < 0.58) kind = 'apartment';
          else if (r2 < 0.84) kind = 'shop';
          else kind = 'hotel';
        } else if (district === 'apartments') {
          // Apartman mahallesi: apartman/hotel, zemin katta dükkân, az ofis.
          if (r2 < 0.5) kind = 'apartment';
          else if (r2 < 0.68) kind = 'shop';
          else if (r2 < 0.84) kind = 'office';
          else kind = 'hotel';
        } else if (district === 'houses') {
          // Müstakil ev mahallesi: ev/ikiz ev, az sayıda villa.
          kind = r2 < 0.72 ? 'house' : r2 < 0.9 ? 'duplex' : 'villa';
        } else if (district === 'luxury') {
          // Lüks konut: yalnız büyük villa ve dubleks.
          kind = r2 < 0.62 ? 'villa' : 'duplex';
        } else if (district === 'industry') {
          // Sanayi: depo ve fabrika; konut yok.
          kind = r2 < 0.62 ? 'warehouse' : 'factory';
        } else if (district === 'village') {
          kind = r2 < 0.62 ? 'house' : r2 < 0.82 ? 'duplex' : r2 < 0.92 ? 'warehouse' : 'factory';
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


/**
 * Yol noktalarının kümülatif yay uzunluğu (m), kenar başına BİR kez.
 * `ribbon()` aynı kenar için defalarca çağrılır (asfalt, iki kaldırım, bordürler,
 * otoban omzu…). UV mesafesi her noktada baştan toplandığında O(n²) idi; ön ek
 * toplamı O(n). Toplama sırası aynı kaldığı için UV değerleri bire bir aynıdır.
 */
const arcCache = new WeakMap<REdge, Float32Array>();
function arcLengths(e: REdge) {
  const n = e.xs.length;
  let a = arcCache.get(e);
  if (!a || a.length !== n) {
    a = new Float32Array(n);
    let sum = 0;
    for (let k = 1; k < n; k++) {
      sum += Math.hypot(e.xs[k] - e.xs[k - 1], e.zs[k] - e.zs[k - 1]);
      a[k] = sum;
    }
    arcCache.set(e, a);
  }
  return a;
}

function ribbon(e: REdge, i0: number, i1: number, off0: number, off1: number, lift: number, pos: number[], uv: number[], col: number[], idx: number[], tint: [number, number, number], uBand: [number, number], vScale: number, vBase: number) {
  const base = pos.length / 3;
  const arc = arcLengths(e);
  // Yay uzunluğu üst sınırı: v/i ön ek toplamı. Aynı değeri tekrar tekrar toplamak yerine oku.
  const invV = 1 / vScale;
  for (let i = i0; i <= i1; i++) {
    const a = e.xs.length > 1 ? Math.max(0, i - 1) : i, b = Math.min(e.xs.length - 1, i + 1);
    const dx = e.xs[b] - e.xs[a], dz = e.zs[b] - e.zs[a];
    const l = Math.hypot(dx, dz) || 1;
    const nx = dz / l, nz = -dx / l;
    const y = e.ys[i] + lift;
    pos.push(e.xs[i] + nx * off0, y, e.zs[i] + nz * off0, e.xs[i] + nx * off1, y, e.zs[i] + nz * off1);
    const v = (arc[i] + vBase) * invV;
    uv.push(uBand[0], v, uBand[1], v);
    for (let k = 0; k < 2; k++) col.push(tint[0], tint[1], tint[2]);
  }
  const n = i1 - i0;
  // Sarma yönü: (a,a+1,a+2) normali AŞAĞI bakıyordu; FrontSide materyalde yol ve
  // kaldırım tamamen görünmezdi (asfalt yerine çıplak arazi görünüyordu).
  for (let k = 0; k < n; k++) {
    const a = base + k * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
}

const bandRange = (k: number): [number, number] => [k * 0.125 + 0.012, k * 0.125 + 0.113];
const PLAIN_BAND = 3;
function roadBand(e: REdge): number {
  if (e.cls === RC.Highway) return 0;
  if (e.street === 'circle') return PLAIN_BAND;
  const h = (Math.imul(e.id + 7, 2654435761) >>> 0) % 100;
  if (e.street === 'promenade') return 7;
  if (e.street === 'close') return 6;
  if (e.street === 'service') return 5;
  if (e.cls === RC.Arterial || e.street === 'boulevard') return h < 28 ? 4 : 1;
  if (e.street === 'collector') return h < 40 ? 4 : 1;
  if (e.street === 'lane') return h < 18 ? 6 : h < 45 ? 4 : 2;
  return h < 35 ? 4 : h < 50 ? 6 : 2;
}
function roadRibbon(e: REdge, i0: number, i1: number, lift: number, pos: number[], uv: number[], col: number[], idx: number[], tint: [number, number, number]) {
  const lane = e.width / 2, arc = arcLengths(e), total = arc[arc.length - 1];
  const za = WM.roads.nodes[e.a].edges.length >= 3 ? lane + 6 : 0, zb = WM.roads.nodes[e.b].edges.length >= 3 ? lane + 6 : 0;
  const band = bandRange(roadBand(e)), plain = bandRange(PLAIN_BAND);
  let m0 = i0, m1 = i1;
  while (m0 < i1 && arc[m0] < za) m0++;
  while (m1 > m0 && arc[m1] > total - zb) m1--;
  if (m1 <= m0) { ribbon(e, i0, i1, -lane, lane, lift, pos, uv, col, idx, tint, plain, 8, 0); return; }
  if (m0 > i0) ribbon(e, i0, m0, -lane, lane, lift, pos, uv, col, idx, tint, plain, 8, 0);
  ribbon(e, m0, m1, -lane, lane, lift, pos, uv, col, idx, tint, band, 8, 0);
  if (m1 < i1) ribbon(e, m1, i1, -lane, lane, lift, pos, uv, col, idx, tint, plain, 8, 0);
}
function scaleUV(g: THREE.BufferGeometry, su: number, sv: number) {
  const uv = g.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * su, uv.getY(k) * sv);
  return g;
}

/**
 * Bordür dikey yüzü: kaplamanın kenarını araziye dik bir şeritle bağlar.
 * Yatay bir şerit alçak kamera açısında görünmediği için asfalt zemine
 * yapışmış bir desen gibi okunuyordu; bu yüz asfaltı gerçek bir katman yapar.
 */
function curbFace(e: REdge, i0: number, i1: number, off: number, lo: number, hi: number, outward: boolean, pos: number[], uv: number[], col: number[], idx: number[], tint: [number, number, number]) {
  const base = pos.length / 3;
  for (let i = i0; i <= i1; i++) {
    const a = Math.max(0, i - 1), b = Math.min(e.xs.length - 1, i + 1);
    const dx = e.xs[b] - e.xs[a], dz = e.zs[b] - e.zs[a];
    const l = Math.hypot(dx, dz) || 1;
    const nx = dz / l, nz = -dx / l;
    const x = e.xs[i] + nx * off, z = e.zs[i] + nz * off, y = e.ys[i];
    pos.push(x, y + hi, z, x, y + lo, z);
    uv.push(0.25, 0.25, 0.25, 0.25);
    for (let k = 0; k < 2; k++) col.push(tint[0], tint[1], tint[2]);
  }
  for (let k = 0; k < i1 - i0; k++) {
    const a = base + k * 2;
    // Sarma yönü offset işaretine göre aynalanır; dış yüzler ayrıca ters çevrilir.
    if ((off > 0) !== outward) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
}

/**
 * Arazi örgüsünün ürettiği ham diziler. `OpenWorld.terrainMesh()` bunlardan
 * BufferGeometry kurar; testler aynı çıktıdan GERÇEK üçgenleri doğrular.
 */
export interface TerrainMeshData {
  pos: number[]; nor: number[]; col: number[]; uv: number[]; idx: number[];
}

export interface TerrainBuildOptions {
  /** Chunk köşesi (dünya uzayı). */
  x0: number; z0: number;
  /** Chunk kenarı (m) ve bu LOD'un hücre boyu (m). */
  size: number; res: number;
  /** Yol profili + alt hücre bölünmesi kaynağı (normalde WM.roads). */
  roads: {
    profileAt(x: number, z: number): { d: number; y: number; lane: number; edge: number } | null;
    refineCells(x0: number, z0: number, size: number, n: number, res: number, band?: number): Uint8Array;
  };
  /** Doğal (yolsuz) arazi yüksekliği. */
  heightAt(x: number, z: number): number;
  /** Köşe rengi: out[0..2] doldurulur. */
  color: (x: number, z: number, y: number, out: Float32Array) => void;
  /** 4 m'ye bölünecek omuz payı. */
  band: number;
  /** Yol koridoru için en fazla hücre boyu (ROAD_MESH_RES). */
  roadRes: number;
}

/**
 * Bir arazi chunk'ının köşe ve üçgen dizilerini üretir. Saf fonksiyon: DOM'a,
 * THREE'ye ve sınıf durumuna dokunmaz, böylece LOD geçişleri testte
 * doğrulanabilir.
 *
 * Yükseklik her köşe için yol profilinden okunur (4 m ızgara enterpolasyonu
 * yok); yol koridorundaki hücreler 4 m'lik alt hücrelere bölünür, böylece kaba
 * LOD üçgeni asfaltın üstüne köprü kuramaz.
 */
export function buildTerrainData(o: TerrainBuildOptions): TerrainMeshData {
  const { x0, z0, size, res, roads, heightAt, color, band, roadRes } = o;
  const z1 = z0 + size, x1 = x0 + size;
  const n = size / res;
  const refine = res > roadRes ? roads.refineCells(x0, z0, size, n, res, band) : null;
  const pos: number[] = [], nor: number[] = [], col: number[] = [], uv: number[] = [], idx: number[] = [];
  const seen = new Map<number, number>();
  const border: number[][] = [[], [], [], []];
  const tmp = new Float32Array(3);
  // 4 m ızgarasına hizalı anahtar: komşu hücreler aynı köşeyi paylaşır.
  const key = (x: number, z: number) => (Math.round(x / 4) + 4096) * 8192 + (Math.round(z / 4) + 4096);
  const vtx = (x: number, z: number) => {
    const k = key(x, z);
    const hit = seen.get(k);
    if (hit !== undefined) return hit;
    const p = roads.profileAt(x, z);
    const nat = heightAt(x, z);
    const y = p ? terrainHeight(p, nat) : nat;
    const id = pos.length / 3;
    pos.push(x, y, z);
    // Normal: düz omuzda yukarı bakar, rampa boyunca doğal arazi eğimine geçer.
    const e = 1.5;
    const ramp = p ? smoothstep(p.edge + SHOULDER_FLAT, p.edge + SHOULDER_FLAT + SHOULDER_RAMP, p.d) : 1;
    const gx = (heightAt(x + e, z) - heightAt(x - e, z)) * ramp;
    const gz = (heightAt(x, z + e) - heightAt(x, z - e)) * ramp;
    const gl = Math.hypot(gx, 2 * e, gz) || 1;
    nor.push(-gx / gl, (2 * e) / gl, -gz / gl);
    uv.push(x / 9, z / 9);
    color(x, z, y, tmp);
    col.push(tmp[0], tmp[1], tmp[2]);
    seen.set(k, id);
    if (Math.abs(z - z0) < 1e-6) border[0].push(id);
    if (Math.abs(z - z1) < 1e-6) border[1].push(id);
    if (Math.abs(x - x0) < 1e-6) border[2].push(id);
    if (Math.abs(x - x1) < 1e-6) border[3].push(id);
    return id;
  };
  const quad = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) => {
    const a = vtx(ax, az), b = vtx(bx, bz), c = vtx(cx, cz), d = vtx(dx, dz);
    idx.push(a, c, b, b, c, d);
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const bx0 = x0 + i * res, bz0 = z0 + j * res;
      if (refine && refine[j * n + i]) {
        const k = Math.max(1, Math.round(res / roadRes));
        const s = res / k;
        for (let jj = 0; jj < k; jj++) for (let ii = 0; ii < k; ii++) {
          const sx = bx0 + ii * s, sz = bz0 + jj * s;
          quad(sx, sz, sx + s, sz, sx, sz + s, sx + s, sz + s);
        }
      } else {
        quad(bx0, bz0, bx0 + res, bz0, bx0, bz0 + res, bx0 + res, bz0 + res);
      }
    }
  }
  // Chunk sınırı eteği: farklı LOD'daki komşu chunk ile çatlağı kapatır.
  border[0].sort((a, b) => pos[a * 3] - pos[b * 3]);
  border[1].sort((a, b) => pos[a * 3] - pos[b * 3]);
  border[2].sort((a, b) => pos[a * 3 + 2] - pos[b * 3 + 2]);
  border[3].sort((a, b) => pos[a * 3 + 2] - pos[b * 3 + 2]);
  for (let e = 0; e < 4; e++) {
    const arr = border[e];
    if (arr.length < 2) continue;
    const base = pos.length / 3;
    for (const id of arr) {
      pos.push(pos[id * 3], pos[id * 3 + 1] - 6, pos[id * 3 + 2]);
      nor.push(nor[id * 3], nor[id * 3 + 1], nor[id * 3 + 2]);
      col.push(col[id * 3], col[id * 3 + 1], col[id * 3 + 2]);
      uv.push(uv[id * 2], uv[id * 2 + 1]);
    }
    for (let q = 0; q < arr.length - 1; q++) {
      const a = arr[q], b = arr[q + 1], sa = base + q, sb = base + q + 1;
      if (e === 0 || e === 3) idx.push(a, sa, b, b, sa, sb);
      else idx.push(a, b, sa, b, sb, sa);
    }
  }
  // Kavşaklarda iki yolun profili farklı yüksekte olabilir; iki profilin arasındaki
  // dikişi geçen üçgen asfaltın üstüne taşabilir. Yalnız bu üçgenin köşeleri
  // çoğaltılıp en alçak asfaltın altına (1 cm payla) indirilir; yol şeridinin
  // altında kaldığı için görünmez, komşu arazi üçgenleri değişmez.
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t], b = idx[t + 1], c = idx[t + 2];
    const gx = (pos[a * 3] + pos[b * 3] + pos[c * 3]) / 3;
    const gz = (pos[a * 3 + 2] + pos[b * 3 + 2] + pos[c * 3 + 2]) / 3;
    const p = roads.profileAt(gx, gz);
    if (!p || p.d > p.lane - 0.2) continue;
    const surf = p.y + ROAD_LIFT;
    const ty = (pos[a * 3 + 1] + pos[b * 3 + 1] + pos[c * 3 + 1]) / 3;
    if (ty < surf - 0.002) continue;
    const drop = ty - surf + 0.003, base = pos.length / 3;
    for (const k of [a, b, c]) {
      pos.push(pos[k * 3], pos[k * 3 + 1] - drop, pos[k * 3 + 2]);
      nor.push(nor[k * 3], nor[k * 3 + 1], nor[k * 3 + 2]);
      col.push(col[k * 3], col[k * 3 + 1], col[k * 3 + 2]);
      uv.push(uv[k * 2], uv[k * 2 + 1]);
    }
    idx[t] = base; idx[t + 1] = base + 1; idx[t + 2] = base + 2;
  }
  return { pos, nor, col, uv, idx };
}

export class OpenWorld {
  readonly group = new THREE.Group();
  readonly buildings: Building[];
  private chunks: Chunk[] = [];
  private sig: SignalSystem;
  private brokenLamps = new Set<number>();
  private terrainMat: THREE.MeshStandardMaterial;
  private noiseTex: THREE.DataTexture;
  private roadMat: THREE.MeshStandardMaterial;
  private walkMat: THREE.MeshStandardMaterial;
  private trailMat: THREE.MeshStandardMaterial | null = null;
  private structMat: THREE.MeshStandardMaterial;
  private plainMat: THREE.MeshStandardMaterial;
  private wallMat: THREE.MeshStandardMaterial;
  private roofMat: THREE.MeshStandardMaterial;
  private lampMat: THREE.MeshBasicMaterial;
  private waterMat: THREE.Material;
  private lampGeo: THREE.BufferGeometry;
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
  /** Sokak lambası çarpışmaları: chunk yeniden kurulunca yinelenmesin. */
  private lampCols = new Set<number>();
  /** Chunk indeksleri: detailFor tüm dünyayı taramaz, yalnız kendi hücresini okur. */
  private edgeChunks = new Map<number, (typeof WM.roads.edges)[number][]>();
  private nodeChunks = new Map<number, (typeof WM.roads.nodes)[number][]>();
  private cornerChunks = new Map<number, SidewalkCorner[]>();
  private endChunks = new Map<number, (typeof WM.roads.nodes)[number][]>();
  private parcelChunks = new Map<number, (typeof WM.parcels)[number][]>();
  private seatChunks = new Map<number, Seat[]>();
  private parkChunks = new Map<number, ParkSite[]>();
  private chunkKeyAt(x: number, z: number) {
    const ci = Math.floor((x + HALF) / CH), cj = Math.floor((z + HALF) / CH);
    return ci < 0 || cj < 0 || ci >= NCH || cj >= NCH ? -1 : ci * 64 + cj;
  }
  private pushChunk<T>(map: Map<number, T[]>, k: number, v: T) {
    if (k < 0) return;
    const a = map.get(k); if (a) a.push(v); else map.set(k, [v]);
  }
  /** Dünya bir kez taranır: yol, düğüm, köşe, uç, parsel, bank ve parklar chunk'a yazılır. */
  private buildChunkIndex() {
    const { roads } = WM;
    for (const e of roads.edges) {
      const seen = new Set<number>();
      const put = (x: number, z: number) => {
        const k = this.chunkKeyAt(x, z);
        if (k < 0 || seen.has(k)) return;
        seen.add(k); this.pushChunk(this.edgeChunks, k, e);
      };
      for (let i = 0; i + 1 < e.xs.length; i++) {
        put(e.xs[i], e.zs[i]);
        put(e.xs[i + 1], e.zs[i + 1]);
        put((e.xs[i] + e.xs[i + 1]) / 2, (e.zs[i] + e.zs[i + 1]) / 2);
      }
    }
    for (const nd of roads.nodes) this.pushChunk(this.nodeChunks, this.chunkKeyAt(nd.x, nd.z), nd);
    for (const c of sidewalkCorners(roads.nodes, roads.edges)) this.pushChunk(this.cornerChunks, this.chunkKeyAt(c.x, c.z), c);
    for (const nd of roadEnds(roads.nodes, roads.edges)) this.pushChunk(this.endChunks, this.chunkKeyAt(nd.x, nd.z), nd);
    for (const p of WM.parcels) {
      let xa = Infinity, xb = -Infinity, za = Infinity, zb = -Infinity;
      for (const q of p.polygon) { xa = Math.min(xa, q.x); xb = Math.max(xb, q.x); za = Math.min(za, q.z); zb = Math.max(zb, q.z); }
      const ci0 = Math.max(0, Math.floor((xa + HALF) / CH)), ci1 = Math.min(NCH - 1, Math.floor((xb + HALF) / CH));
      const cj0 = Math.max(0, Math.floor((za + HALF) / CH)), cj1 = Math.min(NCH - 1, Math.floor((zb + HALF) / CH));
      for (let ci = ci0; ci <= ci1; ci++) for (let cj = cj0; cj <= cj1; cj++) this.pushChunk(this.parcelChunks, ci * 64 + cj, p);
    }
    for (const s of this.seats) {
      // Bank komşu chunk sınırında da çizilir (önceki 2 m'lik pay aynen korunur).
      const ci = Math.floor((s.x + HALF) / CH), cj = Math.floor((s.z + HALF) / CH);
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        const ki = ci + di, kj = cj + dj;
        if (ki < 0 || kj < 0 || ki >= NCH || kj >= NCH) continue;
        const cx0 = -HALF + ki * CH, cz0 = -HALF + kj * CH;
        if (s.x < cx0 - 2 || s.x > cx0 + CH + 2 || s.z < cz0 - 2 || s.z > cz0 + CH + 2) continue;
        this.pushChunk(this.seatChunks, ki * 64 + kj, s);
      }
    }
    for (const p of this.parks) {
      const ci0 = Math.max(0, Math.floor((p.x - p.hw + HALF) / CH)), ci1 = Math.min(NCH - 1, Math.floor((p.x + p.hw + HALF) / CH));
      const cj0 = Math.max(0, Math.floor((p.z - p.hd + HALF) / CH)), cj1 = Math.min(NCH - 1, Math.floor((p.z + p.hd + HALF) / CH));
      for (let ci = ci0; ci <= ci1; ci++) for (let cj = cj0; cj <= cj1; cj++) this.pushChunk(this.parkChunks, ci * 64 + cj, p);
    }
  }
  /** Semt adı tabelası malzemeleri: ad başına bir doku (renk semt kimliğinden). */
  private signMats = new Map<string, THREE.MeshBasicMaterial>();
  /** Semt adı tabelası: semtin zemin/yazı rengiyle (ad başına bir kez üretilir). */
  private signMaterial(name: string, kind: DistrictKind) {
    let m = this.signMats.get(name);
    if (m) return m;
    const st = styleOf(kind);
    const c = document.createElement('canvas'); c.width = 256; c.height = 56;
    const x = c.getContext('2d')!;
    x.fillStyle = st.signBg; x.fillRect(0, 0, 256, 56);
    x.strokeStyle = st.signInk; x.lineWidth = 3; x.strokeRect(2, 2, 252, 52);
    x.fillStyle = st.signInk; x.textAlign = 'center'; x.textBaseline = 'middle';
    let fs = 30; x.font = `bold ${fs}px system-ui, sans-serif`;
    while (x.measureText(name).width > 236 && fs > 12) { fs -= 2; x.font = `bold ${fs}px system-ui, sans-serif`; }
    x.fillText(name, 128, 30);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    m = new THREE.MeshBasicMaterial({ map: t, toneMapped: false, side: THREE.DoubleSide });
    this.signMats.set(name, m);
    return m;
  }

  constructor(private scene: THREE.Scene, private col: Colliders, waterMat: THREE.Material, lampMat: THREE.MeshBasicMaterial, pack?: PbrPack) {
    this.waterMat = waterMat;
    this.lampMat = lampMat;
    this.scene.add(this.group);
    this.sig = new SignalSystem(scene);
    this.sig.build(WM.roads);
    // Arazi detay dokusu: düz gri gren yerine ince çim yaprağı/çayır dokusu.
    // Renk vertex renginden gelir; bu doku yalnız ışık-gölge ve doku hissi verir.
    const grain = canvasTexture(256, 256, (g) => {
      g.fillStyle = '#c4c4c4'; g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 140; i++) {
        const x = Math.random() * 256, y = Math.random() * 256, r = 8 + Math.random() * 26;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        const v = Math.random() < 0.5 ? 168 : 214;
        gr.addColorStop(0, `rgba(${v},${v},${v},0.22)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let i = 0; i < 9000; i++) {
        const x = Math.random() * 256, y = Math.random() * 256, len = 2 + Math.random() * 5;
        const v = 140 + Math.floor(Math.random() * 112);
        g.strokeStyle = `rgba(${v},${v},${v},0.5)`; g.lineWidth = 0.7 + Math.random() * 0.7;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 3, y - len); g.stroke();
      }
      for (let i = 0; i < 1800; i++) {
        const x = Math.random() * 256, y = Math.random() * 256, v = 105 + Math.floor(Math.random() * 70);
        g.fillStyle = `rgba(${v},${v},${v},0.45)`; g.fillRect(x, y, 1 + Math.random() * 2.2, 1 + Math.random() * 1.4);
      }
    });
    grain.anisotropy = 8;
    this.terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.96, metalness: 0 });
    this.noiseTex = createNoiseTexture(256);
    patchTerrain(this.terrainMat, this.noiseTex, pack?.sets.grass.color, pack?.sets.dirt.color);
    const asphalt = canvasTexture(1024, 256, (g) => {
      g.fillStyle = '#282a2e'; g.fillRect(0, 0, 1024, 256);
      // İnce agrega + hafif yama/tekerlek izi: düz gri yerine gerçek asfalt dokusu.
      for (let i = 0; i < 42000; i++) {
        const v = 32 + Math.floor(Math.random() * 34);
        g.fillStyle = `rgba(${v},${v},${v + 2},0.7)`;
        g.fillRect(Math.random() * 1024, Math.random() * 256, 1 + Math.random() * 1.6, 1 + Math.random() * 1.6);
      }
      for (let i = 0; i < 42; i++) {
        const x = Math.random() * 1024, y = Math.random() * 256, r = 24 + Math.random() * 70;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${Math.random() < 0.5 ? '12,12,14' : '70,72,76'},0.10)`); gr.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      for (let i = 0; i < 24; i++) {
        g.strokeStyle = 'rgba(14,14,16,0.28)'; g.lineWidth = 1;
        let x = Math.random() * 1024, y = Math.random() * 256; g.beginPath(); g.moveTo(x, y);
        for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 30; y += (Math.random() - 0.3) * 26; g.lineTo(x, y); }
        g.stroke();
      }
      const band = (x0: number, w: number, fn: (x: (f: number) => number) => void) => fn((f) => x0 + f * w);
      // Şerit çizgileri ince ve hafif aşınmış: kalın parlak çizgiler çizgi film hissi veriyordu.
      band(0, 128, (x) => {
        g.fillStyle = 'rgba(230,230,224,0.78)'; g.fillRect(x(0.04), 0, 3, 256); g.fillRect(x(0.96) - 3, 0, 3, 256);
        g.fillStyle = 'rgba(214,172,54,0.86)'; g.fillRect(x(0.48), 0, 3, 256); g.fillRect(x(0.52) - 3, 0, 3, 256);
        g.fillStyle = 'rgba(230,230,224,0.55)';
        for (let y = 0; y < 256; y += 64) { g.fillRect(x(0.26), y, 2, 34); g.fillRect(x(0.74) - 2, y, 2, 34); }
      });
      band(128, 128, (x) => {
        g.fillStyle = 'rgba(232,232,226,0.76)'; g.fillRect(x(0.045), 0, 3, 256); g.fillRect(x(0.955) - 3, 0, 3, 256);
        for (let y = 0; y < 256; y += 72) g.fillRect(x(0.5) - 2.5, y + 8, 5, 44);
      });
      band(256, 128, (x) => {
        g.fillStyle = 'rgba(232,232,226,0.72)'; g.fillRect(x(0.055), 0, 3, 256); g.fillRect(x(0.945) - 3, 0, 3, 256);
        for (let y = 0; y < 256; y += 76) g.fillRect(x(0.5) - 2.5, y + 10, 5, 46);
      });
      band(512, 128, (x) => {
        g.fillStyle = 'rgba(70,70,66,0.4)'; g.fillRect(x(0), 0, 128, 256);
        for (let i = 0; i < 30; i++) {
          g.fillStyle = `rgba(${Math.random() < 0.5 ? '16,16,18' : '96,98,100'},0.30)`;
          g.fillRect(x(Math.random()), Math.random() * 256, 10 + Math.random() * 34, 6 + Math.random() * 26);
        }
        for (let i = 0; i < 14; i++) {
          g.strokeStyle = 'rgba(10,10,12,0.5)'; g.lineWidth = 1;
          let cx = x(Math.random()), cy = Math.random() * 256; g.beginPath(); g.moveTo(cx, cy);
          for (let k = 0; k < 6; k++) { cx += (Math.random() - 0.5) * 18; cy += Math.random() * 20; g.lineTo(cx, cy); }
          g.stroke();
        }
        g.fillStyle = 'rgba(205,205,198,0.32)'; g.fillRect(x(0.05), 0, 2, 256); g.fillRect(x(0.95) - 2, 0, 2, 256);
        for (let y = 0; y < 256; y += 80) g.fillRect(x(0.5) - 1.5, y + 14, 3, 38);
      });
      band(640, 128, (x) => {
        g.fillStyle = '#85877f'; g.fillRect(x(0), 0, 128, 256);
        for (let sy = 0; sy < 256; sy += 64) for (let sx = 0; sx < 2; sx++) {
          const t = 120 + Math.floor(Math.random() * 28);
          g.fillStyle = `rgba(${t},${t},${t - 4},0.55)`; g.fillRect(x(0) + sx * 64, sy, 64, 64);
        }
        for (let i = 0; i < 2600; i++) { const v = 90 + Math.floor(Math.random() * 70); g.fillStyle = `rgba(${v},${v},${v - 3},0.4)`; g.fillRect(x(Math.random()), Math.random() * 256, 1.5, 1.5); }
        g.fillStyle = 'rgba(30,30,28,0.65)';
        for (let sy = 0; sy < 256; sy += 64) g.fillRect(x(0), sy, 128, 2);
        g.fillRect(x(0.5) - 1, 0, 2, 256);
        g.fillStyle = 'rgba(225,225,218,0.5)'; g.fillRect(x(0.06), 0, 3, 256); g.fillRect(x(0.94) - 3, 0, 3, 256);
      });
      band(768, 128, (x) => {
        g.fillStyle = '#3f3e3b'; g.fillRect(x(0), 0, 128, 256);
        for (let y = 0; y < 256; y += 16) {
          let sx = (y / 16) % 2 ? -9 : 0;
          while (sx < 128) {
            const w = 15 + Math.random() * 9, t = 88 + Math.floor(Math.random() * 56);
            g.fillStyle = `rgb(${t},${t - 3},${t - 9})`;
            g.fillRect(x(0) + Math.max(0, sx) + 1, y + 1, Math.min(128 - Math.max(0, sx), w - 2 + Math.min(0, sx)), 13);
            sx += w;
          }
        }
      });
      band(896, 128, (x) => {
        g.fillStyle = '#4a2f26'; g.fillRect(x(0), 0, 128, 256);
        for (let y = 0; y < 256; y += 12) {
          let sx = (y / 12) % 2 ? -13 : 0;
          while (sx < 128) {
            const r = 120 + Math.floor(Math.random() * 56), gg = 66 + Math.floor(Math.random() * 30), b = 52 + Math.floor(Math.random() * 24);
            g.fillStyle = `rgb(${r},${gg},${b})`;
            g.fillRect(x(0) + Math.max(0, sx) + 1, y + 1, Math.min(128 - Math.max(0, sx), 24 + Math.min(0, sx)), 10);
            sx += 26;
          }
        }
      });
    });
    asphalt.anisotropy = 8;
    this.roadMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.82, metalness: 0.04, color: 0xe8e8e8, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    {
      const asph = pack?.sets.asphalt;
      const ac = cloneTex(asph?.color ?? null, 1), an = cloneTex(asph?.normal ?? null, 1), ar = cloneTex(asph?.rough ?? null, 1);
      if (ac && an && ar) {
        this.roadMat.roughness = 1;
        this.roadMat.onBeforeCompile = (sh) => {
          sh.uniforms.uAsC = { value: ac };
          sh.uniforms.uAsN = { value: an };
          sh.uniforms.uAsR = { value: ar };
          sh.vertexShader = sh.vertexShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vRoadW;')
            .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoadW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
          sh.fragmentShader = sh.fragmentShader
            .replace('#include <common>', '#include <common>\nvarying vec3 vRoadW;\nuniform sampler2D uAsC;\nuniform sampler2D uAsN;\nuniform sampler2D uAsR;')
            .replace('#include <color_fragment>', `#include <color_fragment>
              vec2 ruv = vRoadW.xz * 0.16;
              vec3 rc = texture2D(uAsC, ruv).rgb;
              float rl = dot(rc, vec3(0.333));
              diffuseColor.rgb *= mix(0.9, 1.55, smoothstep(0.08, 0.42, rl));`)
            .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
              roughnessFactor = clamp(roughnessFactor * mix(0.8, 1.15, texture2D(uAsR, vRoadW.xz * 0.16).r), 0.06, 1.0);`)
            .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
              {
                vec3 rn = texture2D(uAsN, vRoadW.xz * 0.16).xyz * 2.0 - 1.0;
                float rnear = 1.0 - smoothstep(18.0, 85.0, length(vViewPosition));
                normal = normalize(normal + vec3(rn.x, 0.0, rn.y) * 0.45 * rnear);
              }`);
        };
        this.roadMat.customProgramCacheKey = () => 'roadpbr1';
      }
    }
    // Kaldırım/zebra/kavşak yamaları asfaltın ÜSTÜNDE kalsın: negatif offset
    // yoldan daha güçlü olmalı, yoksa ince yüzeyler z-fighting ile kayboluyor.
    this.plainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const pave = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#d8d6d0'; g.fillRect(0, 0, 128, 128);
      for (let sy = 0; sy < 2; sy++) for (let sx = 0; sx < 2; sx++) {
        const t = 206 + Math.floor(Math.random() * 28);
        g.fillStyle = `rgb(${t},${t - 2},${t - 8})`; g.fillRect(sx * 64 + 2, sy * 64 + 2, 60, 60);
      }
      for (let i = 0; i < 1500; i++) { const v = 170 + Math.floor(Math.random() * 70); g.fillStyle = `rgba(${v},${v},${v - 6},0.45)`; g.fillRect(Math.random() * 128, Math.random() * 128, 1.5, 1.5); }
      g.fillStyle = 'rgba(70,68,62,0.55)';
      g.fillRect(0, 0, 128, 2); g.fillRect(0, 62, 128, 3); g.fillRect(0, 0, 2, 128); g.fillRect(62, 0, 3, 128);
      g.fillStyle = '#cfcdc6'; g.fillRect(24, 24, 16, 16);
    });
    const pv = pack?.sets.paving;
    this.walkMat = (pv?.color && pv.normal && pv.rough)
      ? new THREE.MeshStandardMaterial({ map: cloneTex(pv.color, 2), normalMap: cloneTex(pv.normal, 2), roughnessMap: cloneTex(pv.rough, 2), normalScale: new THREE.Vector2(0.85, 0.85), vertexColors: true, roughness: 1, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
      : new THREE.MeshStandardMaterial({ map: pave, vertexColors: true, roughness: 0.9, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    const concrete = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#c9c9c4'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 2400; i++) { const v = 170 + Math.floor(Math.random() * 60); g.fillStyle = `rgba(${v},${v},${v - 4},0.5)`; g.fillRect(Math.random() * 128, Math.random() * 128, 1 + Math.random() * 2, 1 + Math.random() * 2); }
      for (let i = 0; i < 6; i++) { const gr = g.createRadialGradient(Math.random() * 128, Math.random() * 128, 0, Math.random() * 128, Math.random() * 128, 40); gr.addColorStop(0, 'rgba(90,90,86,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
      g.fillStyle = 'rgba(60,60,56,0.35)'; g.fillRect(0, 63, 128, 2); g.fillRect(0, 0, 128, 1);
    });
    const cn = pack?.sets.concrete;
    this.structMat = (cn?.color && cn.normal && cn.rough)
      ? new THREE.MeshStandardMaterial({ map: cloneTex(cn.color, 1), normalMap: cloneTex(cn.normal, 1), roughnessMap: cloneTex(cn.rough, 1), normalScale: new THREE.Vector2(0.7, 0.7), vertexColors: true, roughness: 1, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })
      : new THREE.MeshStandardMaterial({ map: concrete, vertexColors: true, roughness: 0.92, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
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
      const cols = ['#ffd08a', '#ffe6b8', '#cfe4ff', '#ffbf6a', '#eaf4ff', '#ffcf9a'];
      for (let cx = 0; cx < 2; cx++) for (let cy = 0; cy < 2; cy++) {
        // Pencere camı: 2×2 kanat, sıcak/soğuk oda ışığı; bazı daireler
        // karanlık, bazılarında perde çekili (düz tek renk levha değil).
        const r2 = Math.random(), x0 = cx * 64 + 14, y0 = cy * 64 + 12;
        if (r2 < 0.22) continue;
        const base = cols[Math.floor(Math.random() * cols.length)];
        if (r2 > 0.86) {
          g.globalAlpha = 0.45; g.fillStyle = base; g.fillRect(x0, y0, 36, 40);
          g.globalAlpha = 1; g.fillStyle = 'rgba(0,0,0,0.5)';
          for (let k = 0; k < 6; k++) g.fillRect(x0 + k * 6, y0, 2, 40);
        } else {
          g.fillStyle = base; g.fillRect(x0, y0, 36, 40);
          g.fillStyle = 'rgba(0,0,0,0.62)';
          g.fillRect(x0 + 17, y0, 2, 40); g.fillRect(x0, y0 + 19, 36, 2);
          g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x0, y0 + 34, 36, 6);
        }
      }
    }, true);
    this.wallMat = new THREE.MeshStandardMaterial({ map: facade, vertexColors: true, roughness: 0.82, metalness: 0, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0 });
    this.windowMat = this.wallMat;
    this.roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
    this.buildings = buildingsList();
    this.archMats = createArchMaterials(this.buildings);
    const pole = new THREE.BoxGeometry(0.22, 6.6, 0.22).translate(0, 3.3, 0);
    const arm = new THREE.BoxGeometry(1.7, 0.18, 0.22).translate(0.85, 6.5, 0);
    const head = new THREE.BoxGeometry(0.9, 0.22, 0.45).translate(1.55, 6.42, 0);
    this.lampGeo = mergeGeometries([pole, arm, head])!;
    for (const b of this.buildings) {
      // Bina çarpışması görsel gövdeyle aynı döndürülmüş dikdörtgen: köşeden
      // ve cepheden içeri girilmez (eskiden daireler köşeleri boşta bırakıyordu).
      const ca2 = Math.cos(b.ang), sa2 = Math.sin(b.ang);
      const hx2 = Math.abs((b.w / 2) * ca2) + Math.abs((b.d / 2) * sa2);
      const hz2 = Math.abs((b.w / 2) * sa2) + Math.abs((b.d / 2) * ca2);
      this.col.addBox({
        minX: b.x - hx2, maxX: b.x + hx2, minZ: b.z - hz2, maxZ: b.z + hz2, h: b.y0 + b.h,
        rotation: { x: b.x, z: b.z, c: ca2, s: sa2, w: b.w / 2, d: b.d / 2, base: b.y0 },
      });
      const ci = Math.floor((b.x + HALF) / CH), cj = Math.floor((b.z + HALF) / CH);
      const kk = ci * 64 + cj;
      const arr = this.byChunk.get(kk);
      if (arr) arr.push(b); else this.byChunk.set(kk, [b]);
    }
    this.parks = this.findParks();
    for (const e of WM.roads.edges) {
      for (let i = 0; i + 1 < e.xs.length; i++) {
        if (!e.deck[i] && !e.deck[i + 1]) continue;
        const ax = e.xs[i], az = e.zs[i], dx = e.xs[i + 1] - ax, dz = e.zs[i + 1] - az, len = Math.hypot(dx, dz);
        if (len < 0.2) continue;
        const ux = dx / len, uz = dz / len, c = uz, sn = ux, nx = uz, nz = -ux;
        const y = (e.ys[i] + e.ys[i + 1]) / 2;
        for (const sd of [-1, 1]) {
          const cx = ax + dx / 2 + nx * sd * (e.width / 2 + 0.1), cz = az + dz / 2 + nz * sd * (e.width / 2 + 0.1);
          const hw = 0.18, hd = len / 2 + 0.05;
          this.col.addBox({ minX: cx - (Math.abs(hw * c) + Math.abs(hd * sn)), maxX: cx + (Math.abs(hw * c) + Math.abs(hd * sn)), minZ: cz - (Math.abs(hw * sn) + Math.abs(hd * c)), maxZ: cz + (Math.abs(hw * sn) + Math.abs(hd * c)), h: y + 1.08, rail: true, rotation: { x: cx, z: cz, c, s: sn, w: hw, d: hd, base: y - 0.2 } });
        }
      }
    }
    this.seats = this.makeSeats();
    this.buildChunkIndex();
    for (let cj = 0; cj < NCH; cj++) for (let ci = 0; ci < NCH; ci++) {
      this.chunks.push({ ci, cj, cx: -HALF + (ci + 0.5) * CH, cz: -HALF + (cj + 0.5) * CH, terrain: null, lod: -1, detail: null, bg: null, blod: -1, vegNear: null, nb: 0, nt: 0 });
    }
    this.buildWater();
    this.farRoads = this.buildFarRoads();
    if (this.farRoads) this.group.add(this.farRoads);
  }

  private farRoads: THREE.Mesh | null = null;
  /**
   * Uzak yol ağı: detay chunk'ları (bina/kaldırım/lamba) görüş yarıçapının
   * dışında kaldığında yol tamamen kayboluyordu. Asfalt şeritleri tüm harita
   * için tek seferde, detay yolunun 4,5 cm altına çizilir; yakında detay yolu
   * üstte kalır, uzakta yol sisin içine kadar devam eder.
   */
  private buildFarRoads(): THREE.Mesh | null {
    const { roads } = WM;
    const rp: number[] = [], ru: number[] = [], rc: number[] = [], ri: number[] = [];
    for (const e of roads.edges) {
      const tint: [number, number, number] = e.cls === RC.Highway ? [0.92, 0.92, 0.95] : [1, 1, 1];
      let run = -1;
      const flushFar = (iEnd: number) => {
        if (run < 0 || iEnd <= run) { run = -1; return; }
        roadRibbon(e, run, iEnd, ROAD_LIFT - 0.045, rp, ru, rc, ri, tint);
        run = -1;
      };
      for (let i = 0; i + 1 < e.xs.length; i++) {
        if (e.deck[i] || e.deck[i + 1]) { flushFar(i); continue; }
        if (run < 0) run = i;
        if (i === e.xs.length - 2) flushFar(i + 1);
      }
    }
    if (!ri.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(ru, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
    g.setIndex(ri);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, this.roadMat);
    m.receiveShadow = true; m.matrixAutoUpdate = false;
    return m;
  }

  /** Banklar: kaldırım, park ve yüksek manzara noktaları. */
  private makeSeats(): Seat[] {
    const out: Seat[] = [];
    const { roads, map } = WM;
    // ---- kaldırım bankları (semt kimliği: merkez/sahil/lüks sık, sanayi/kırsal yok)
    const cityDistricts = roads.city?.districts ?? [];
    for (const e of roads.edges) {
      if (e.cls === RC.Highway) continue;
      const bk = districtKindAt(cityDistricts, e.xs[e.xs.length >> 1], e.zs[e.zs.length >> 1]);
      const st = styleOf(bk);
      if (st.benchEvery <= 0) continue;
      for (let i = 3; i < e.xs.length - 3; i++) {
        if (e.deck[i] || (i + Math.round(e.width)) % st.benchEvery !== 0) continue;
        const x = e.xs[i], z = e.zs[i];
        const dx = e.xs[i + 1] - e.xs[i - 1], dz = e.zs[i + 1] - e.zs[i - 1], l = Math.hypot(dx, dz) || 1;
        const nx = dz / l, nz = -dx / l;
        const side = ((i * 13) % 2 === 0) ? 1 : -1;
        const sw = sidewalkWidth(e.cls, e.street, bk ?? undefined) || 1.8;
        const off = e.width / 2 + Math.max(1.15, sw * 0.56);
        const bx = x + nx * off * side, bz = z + nz * off * side;
        const y = roads.groundAt(bx, bz);
        if (y < SEA_LEVEL + 1.2) continue;
        // Kavşak ağızlarında ve dar kaldırımlarda bank asfalta taşmasın: en yakın
        // yolun asfaltına bank genişliği kadar mesafe bırak, başka yola yaklaşma.
        const hit = roads.nearest(bx, bz, 30);
        if (hit) {
          const he = roads.edges[hit.edge];
          const need = he.width * 0.5 + (hit.edge === e.id ? 1.25 : 3.2);
          if (hit.d < need) continue;
        }
        if (roads.nodes.some((nd) => nd.edges.length >= 3 && Math.hypot(nd.x - bx, nd.z - bz) < 11)) continue;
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
        if (!bad) for (const s of houseSites()) if (Math.hypot(s.x - x, s.z - z) < s.r + 9) { bad = true; break; }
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
          if (!bad) for (const s of houseSites()) if (Math.hypot(s.x - cx, s.z - cz) < s.r + 23) { bad = true; break; }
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

  private terrainMesh(ch: Chunk, lod: number) {
    const res = LOD_RES[lod];
    const x0 = -HALF + ch.ci * CH, z0 = -HALF + ch.cj * CH;
    // Patrol yolu ve düz çimen omuz 4 m'lik alt hücrelere bölünür...
    const { roads, map } = WM;
    const d = buildTerrainData({
      x0, z0, size: CH, res, roads, heightAt: (x, z) => map.heightAt(x, z),
      color: (x, z, y, out) => this.vertexColor(x, z, y, out, 0),
      band: lod <= 1 ? SHOULDER_FLAT : 0.5,
      roadRes: ROAD_MESH_RES,
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(d.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(d.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(d.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(d.uv, 2));
    g.setIndex(d.idx);
    g.computeBoundingSphere();
    this.stats.terrainTris += d.idx.length / 3;
    const m = new THREE.Mesh(g, this.terrainMat);
    m.receiveShadow = true;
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
      default: c = mixRgb(mixRgb(C_GRASS, C_MEADOW, m2), C_DRY, (m1 - 0.5) * 1.3 + 0.06); break;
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
    const cityDistricts = roads.city?.districts ?? [];
    const rp: number[] = [], ru: number[] = [], rc: number[] = [], ri: number[] = [];
    const sp: number[] = [], su: number[] = [], sc: number[] = [], si: number[] = [];
    // Yaya geçidi (zebra) parçaları: kavşak ağızlarında, ayrı bir beyaz çizgi ağı.
    const zp: number[] = [], zc: number[] = [], zi: number[] = [];
    const structs: THREE.BufferGeometry[] = [];
    // [x, y, z, dönüş, lamba tonu]: semt kimliği lamba sıklığını ve tonunu belirler.
    const lampPts: [number, number, number, number, number][] = [];
    // Semt adı tabelaları: kapı önlerinde, semtin renginde.
    const signPts: { x: number; y: number; z: number; rot: number; name: string; kind: DistrictKind }[] = [];
    const ck = ch.ci * 64 + ch.cj;
    for (const e of this.edgeChunks.get(ck) ?? []) {
      const dk = districtKindAt(cityDistricts, e.xs[e.xs.length >> 1], e.zs[e.zs.length >> 1]);
      const st = styleOf(dk);
      const swD = e.cls === RC.Highway ? 0 : sidewalkWidth(e.cls, e.street, dk ?? undefined);
      const tint: [number, number, number] = e.cls === RC.Highway ? [0.92, 0.92, 0.95] : [1, 1, 1];
      let runStart = -1;
      const flush = (iEnd: number) => {
        if (runStart < 0 || iEnd <= runStart) { runStart = -1; return; }
        const lane = e.width / 2;
        roadRibbon(e, runStart, iEnd, ROAD_LIFT, rp, ru, rc, ri, tint);
        if (e.cls !== RC.Highway) {
          // Kaldırım genişliği sokak tipine ve semt kimliğine göre.
          const sw = swD;
          ribbon(e, runStart, iEnd, lane, lane + sw, SIDEWALK_LIFT, sp, su, sc, si, [0.62, 0.61, 0.59], [0, sw / 1.5], 1.5, 0);
          ribbon(e, runStart, iEnd, -lane - sw, -lane, SIDEWALK_LIFT, sp, su, sc, si, [0.62, 0.61, 0.59], [0, sw / 1.5], 1.5, 0);
          // Bordür üst şeridi: kaldırımı yoldan ayıran ince koyu kenar.
          ribbon(e, runStart, iEnd, lane - 0.03, lane + 0.05, SIDEWALK_LIFT + 0.01, sp, su, sc, si, [0.55, 0.54, 0.51], [0.25, 0.25], 100000, 25000);
          ribbon(e, runStart, iEnd, -lane - 0.05, -lane + 0.03, SIDEWALK_LIFT + 0.01, sp, su, sc, si, [0.55, 0.54, 0.51], [0.25, 0.25], 100000, 25000);
          // Bordürün asfalt ile kaldırım arasındaki dikey yüzü.
          curbFace(e, runStart, iEnd, lane - 0.02, ROAD_LIFT - 0.01, SIDEWALK_LIFT, false, sp, su, sc, si, [0.5, 0.49, 0.46]);
          curbFace(e, runStart, iEnd, -lane + 0.02, ROAD_LIFT - 0.01, SIDEWALK_LIFT, false, sp, su, sc, si, [0.5, 0.49, 0.46]);
          // Kaldırımın dış yüzü: çimen omzuna inen gerçek bordür geometrisi.
          curbFace(e, runStart, iEnd, lane + sw - 0.01, TERRAIN_SHELF - 0.05, SIDEWALK_LIFT, true, sp, su, sc, si, [0.54, 0.53, 0.5]);
          curbFace(e, runStart, iEnd, -lane - sw + 0.01, TERRAIN_SHELF - 0.05, SIDEWALK_LIFT, true, sp, su, sc, si, [0.54, 0.53, 0.5]);
        } else {
          // Otoban: asfaltın yanında çakıl omuz, sonra araziye inen şev yüzü.
          // Şev yüzü olmadan omzun altında açık bir çukur kalıyordu.
          ribbon(e, runStart, iEnd, lane, lane + 1.8, ROAD_LIFT - 0.01, sp, su, sc, si, [0.62, 0.55, 0.42], [0.25, 0.25], 100000, 25000);
          ribbon(e, runStart, iEnd, -lane - 1.8, -lane, ROAD_LIFT - 0.01, sp, su, sc, si, [0.62, 0.55, 0.42], [0.25, 0.25], 100000, 25000);
          curbFace(e, runStart, iEnd, lane + 1.79, TERRAIN_SHELF - 0.05, ROAD_LIFT - 0.01, true, sp, su, sc, si, [0.5, 0.5, 0.42]);
          curbFace(e, runStart, iEnd, -lane - 1.79, TERRAIN_SHELF - 0.05, ROAD_LIFT - 0.01, true, sp, su, sc, si, [0.5, 0.5, 0.42]);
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
        if (e.cls !== RC.Highway && !e.deck[i] && (i + e.id) % st.lampEvery === 0) {
          const side = (Math.floor((i + e.id) / st.lampEvery) % 2) === 0 ? 1 : -1;
          const dx = e.xs[i + 1] - e.xs[i], dz = e.zs[i + 1] - e.zs[i], l = Math.hypot(dx, dz) || 1;
          // Direk kaldırımın içinde kalır: dar kaldırımda dışa taşmaz.
          const off = e.width / 2 + Math.max(0.75, Math.min(1.1, swD * 0.75));
          lampPts.push([e.xs[i] - (dz / l) * off * side, e.ys[i] + SIDEWALK_LIFT, e.zs[i] + (dx / l) * off * side, Math.atan2(dz, dx) + (side > 0 ? Math.PI / 2 : -Math.PI / 2), st.lamp]);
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
    for (const nd of roads.nodes) {
      if (nd.x < x0 || nd.x >= x1 || nd.z < z0 || nd.z >= z1 || nd.edges.length < 2) continue;
      let w = 0;
      for (const ei of nd.edges) w = Math.max(w, roads.edges[ei].width);
      const rr = w * 0.5 + 0.4, dy = nd.y + ROAD_LIFT + 0.012, b0 = rp.length / 3, pu = bandRange(PLAIN_BAND);
      rp.push(nd.x, dy, nd.z); ru.push((pu[0] + pu[1]) / 2, nd.z / 8); rc.push(1, 1, 1);
      for (let k = 0; k <= 18; k++) {
        const an = (k / 18) * Math.PI * 2, qx = nd.x + Math.cos(an) * rr, qz = nd.z + Math.sin(an) * rr;
        rp.push(qx, dy, qz); ru.push((pu[0] + pu[1]) / 2 + Math.cos(an) * 0.02, qz / 8); rc.push(1, 1, 1);
      }
      for (let k = 0; k < 18; k++) ri.push(b0, b0 + 2 + k, b0 + 1 + k);
    }
    if (ri.length) {
      const m = new THREE.Mesh(mk(rp, ru, rc, ri), this.roadMat);
      m.receiveShadow = true; m.matrixAutoUpdate = false;
      g.add(m);
    }
    // Yol yüzeyi detayları (rögar kapağı, asfalt yaması, yağmur ızgarası):
    // chunk'a komşu kenarlardan üretilir, asfaltın 8 mm üstünde; statik
    // parçalarla birlikte tek mesh'e birleşir.
    {
      const dec = buildRoadDecals({ x0, z0, size: CH, edges: this.edgeChunks.get(ck) ?? [] });
      if (dec) {
        const dg = new THREE.BufferGeometry();
        dg.setAttribute('position', new THREE.Float32BufferAttribute(dec.pos, 3));
        dg.setAttribute('normal', new THREE.Float32BufferAttribute(dec.nor, 3));
        dg.setAttribute('color', new THREE.Float32BufferAttribute(dec.col, 3));
        dg.setIndex(dec.idx);
        dg.computeBoundingSphere();
        structs.push(dg);
      }
    }
    for (const nd of this.nodeChunks.get(ck) ?? []) {
      if (nd.x < x0 || nd.x >= x1 || nd.z < z0 || nd.z >= z1 || nd.edges.length < 2) continue;
      let w = 0;
      for (const ei of nd.edges) w = Math.max(w, roads.edges[ei].width);
      if (nd.edges.length < 3) continue;
      // Kavşağın her ağzında zebra: yol enine beyaz şeritler.
      const zy = nd.y + ROAD_LIFT + 0.01;
      for (const ei of nd.edges) {
        const e = roads.edges[ei];
        if (e.cls === RC.Highway || e.street === 'circle') continue;
        const u = e.a === nd.id ? 0 : e.xs.length - 1;
        const v = e.a === nd.id ? Math.min(e.xs.length - 1, 2) : Math.max(0, e.xs.length - 3);
        let dx = e.xs[v] - e.xs[u], dz = e.zs[v] - e.zs[u];
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const nx = dz, nz = -dx;
        const half = e.width / 2, len = 2.2, d0 = half + 1.2;
        const ns = Math.max(3, Math.floor((half * 2) / 1.35));
        for (let s = 0; s < ns; s++) {
          const off = -half + (s + 0.5) * ((half * 2) / ns);
          const mx = nd.x + dx * (d0 + len / 2) + nx * off, mz = nd.z + dz * (d0 + len / 2) + nz * off;
          const sw = 0.22, hl = len / 2;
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
    // ---- kopuk kaldırım köşeleri: komşu iki kaldırım şeridinin arasındaki köşe
    // boşluğu kaldırım taşıyla doldurulur (yaya köşede asfalta inmez).
    const kaldirimYonu = (e: REdge, nodeId: number) => {
      const atA = e.a === nodeId, i0 = atA ? 0 : e.xs.length - 1, i1 = atA ? 1 : e.xs.length - 2;
      if (e.deck[i0] || e.deck[i1]) return null;
      const dx = e.xs[i1] - e.xs[i0], dz = e.zs[i1] - e.zs[i0], l = Math.hypot(dx, dz) || 1;
      const nx = dz / l, nz = -dx / l;
      const lane = e.width / 2;
      const dk = districtKindAt(cityDistricts, e.xs[i0], e.zs[i0]);
      const sw = sidewalkWidth(e.cls, e.street, dk ?? undefined);
      const y = e.ys[i0] + SIDEWALK_LIFT;
      const out: { inner: number[]; outer: number[] }[] = [];
      for (const side of [-1, 1]) {
        const ix = e.xs[i0] + nx * lane * side, iz = e.zs[i0] + nz * lane * side;
        out.push({ inner: [ix, y, iz], outer: [ix + nx * sw * side, y, iz + nz * sw * side] });
      }
      return out;
    };
    for (const c of this.cornerChunks.get(ck) ?? []) {
      if (c.x < x0 || c.x >= x1 || c.z < z0 || c.z >= z1) continue;
      const ea = roads.edges[c.a], eb = roads.edges[c.b];
      const ba = kaldirimYonu(ea, c.node), bb = kaldirimYonu(eb, c.node);
      if (!ba || !bb) continue;
      let best: { A: { inner: number[]; outer: number[] }; B: { inner: number[]; outer: number[] }; d: number } | null = null;
      for (const pa of ba) for (const pb of bb) {
        const d2 = (pa.outer[0] - pb.outer[0]) ** 2 + (pa.outer[2] - pb.outer[2]) ** 2;
        if (!best || d2 < best.d) best = { A: pa, B: pb, d: d2 };
      }
      if (!best) continue;
      // Apron: [iç A, dış A, dış B, iç B]; normal her zaman yukarı bakar.
      const pushTri = (p1: number[], p2: number[], p3: number[]) => {
        const ux = p2[0] - p1[0], uz = p2[2] - p1[2], vx = p3[0] - p1[0], vz = p3[2] - p1[2];
        const ny = uz * vx - ux * vz;
        const tri = ny >= 0 ? [p1, p2, p3] : [p1, p3, p2];
        const base = sp.length / 3;
        for (const q of tri) { sp.push(q[0], q[1], q[2]); sc.push(0.62, 0.61, 0.59); }
        si.push(base, base + 1, base + 2);
      };
      pushTri(best.A.inner, best.A.outer, best.B.outer);
      pushTri(best.A.inner, best.B.outer, best.B.inner);
    }
    if (si.length) {
      const m = new THREE.Mesh(mk(sp, su, sc, si), this.walkMat);
      m.receiveShadow = true; m.matrixAutoUpdate = false;
      g.add(m);
    }
    // ---- boşta biten yol ucu (çıkmaz sokak olmayan): dönüş başı (asfalt kapak).
    for (const nd of this.endChunks.get(ck) ?? []) {
      if (nd.x < x0 || nd.x >= x1 || nd.z < z0 || nd.z >= z1) continue;
      const e = roads.edges[nd.edges[0]];
      const cap = new THREE.CircleGeometry(e.width / 2 + 0.6, 18).rotateX(-Math.PI / 2).translate(nd.x, nd.y + ROAD_LIFT + 0.004, nd.z);
      const cc: number[] = [];
      for (let k = 0; k < cap.attributes.position.count; k++) cc.push(0.25, 0.255, 0.27);
      cap.setAttribute('color', new THREE.Float32BufferAttribute(cc, 3));
      structs.push(cap.toNonIndexed());
    }
    // ---- semt adı tabelaları: kavşak köşesinde direkli levha (yakın LOD).
    if (blod <= 1) {
      for (const nd of this.nodeChunks.get(ck) ?? []) {
        if (nd.x < x0 || nd.x >= x1 || nd.z < z0 || nd.z >= z1 || nd.edges.length < 2) continue;
        const dd = districtAt(cityDistricts, nd.x, nd.z);
        if (!dd || Math.hypot(dd.x - nd.x, dd.z - nd.z) > dd.radius) continue;
        const st = styleOf(dd.kind);
        if (((nd.id * 37 + 11) % 100) / 100 >= st.sign) continue;
        const e0 = roads.edges[nd.edges[0]];
        const atA = e0.a === nd.id;
        const i0 = atA ? 0 : e0.xs.length - 1, i1 = atA ? 1 : e0.xs.length - 2;
        const dx = e0.xs[i1] - e0.xs[i0], dz = e0.zs[i1] - e0.zs[i0], l = Math.hypot(dx, dz) || 1;
        const nx = dz / l, nz = -dx / l, side = nd.id % 2 ? 1 : -1;
        const dk0 = districtKindAt(cityDistricts, e0.xs[i0], e0.zs[i0]);
        const sw = sidewalkWidth(e0.cls, e0.street, dk0 ?? undefined);
        const off = e0.width / 2 + Math.max(1.0, sw * 0.7);
        const sx = nd.x + nx * off * side, sz = nd.z + nz * off * side;
        const sy = nd.y + SIDEWALK_LIFT;
        signPts.push({ x: sx, y: sy, z: sz, rot: Math.atan2(-nx * side, -nz * side), name: dd.name, kind: dd.kind });
        const pole = new THREE.BoxGeometry(0.08, 2.5, 0.08).translate(sx, sy + 1.25, sz);
        const pc: number[] = [];
        for (let k = 0; k < pole.attributes.position.count; k++) pc.push(0.2, 0.21, 0.23);
        pole.setAttribute('color', new THREE.Float32BufferAttribute(pc, 3));
        structs.push(pole.toNonIndexed());
      }
    }
    // ---- boş kalan parseller: zemin kaplamasıyla doldurulur (çıplak çim kalmaz).
    if (blod <= 1) {
      const pb = new UrbanBatch();
      let any = false;
      for (const p of this.parcelChunks.get(ck) ?? []) {
        if (!EMPTY_PARCEL_USES.has(p.use)) continue;
        let xa = Infinity, xb = -Infinity, za = Infinity, zb = -Infinity;
        for (const q of p.polygon) { xa = Math.min(xa, q.x); xb = Math.max(xb, q.x); za = Math.min(za, q.z); zb = Math.max(zb, q.z); }
        if (xb < x0 || xa > x1 || zb < z0 || za > z1) continue;
        drawParcel(p, roads, pb, true);
        any = true;
      }
      if (any) { const pm = pb.mesh(this.plainMat); if (pm) { pm.receiveShadow = true; g.add(pm); } }
    }
    if (signPts.length) {
      const by = new Map<string, { kind: DistrictKind; list: { x: number; y: number; z: number; rot: number }[] }>();
      for (const s of signPts) { const a = by.get(s.name) ?? { kind: s.kind, list: [] }; a.list.push(s); by.set(s.name, a); }
      for (const [name, a] of by) {
        const geos: THREE.BufferGeometry[] = [];
        for (const s of a.list) {
          const pl = new THREE.PlaneGeometry(2.2, 0.5);
          pl.rotateY(s.rot);
          pl.translate(s.x, s.y + 2.62, s.z);
          geos.push(pl);
        }
        const merged = mergeGeometries(geos, false);
        for (const q of geos) q.dispose();
        if (!merged) continue;
        const sm = new THREE.Mesh(merged, this.signMaterial(name, a.kind));
        sm.matrixAutoUpdate = false;
        g.add(sm);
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
      const sg = mergeGeometries(structs.map((s) => { const q = s.index ? s.toNonIndexed() : s; if (!q.attributes.uv) q.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(q.attributes.position.count * 2), 2)); return q; }), false);
      if (sg) {
        const m = new THREE.Mesh(sg, this.structMat);
        m.receiveShadow = true; m.castShadow = false; m.matrixAutoUpdate = false;
        g.add(m);
      }
    }
    if (lampPts.length) {
      // Direkler katı: sokak lambasının içinden geçilmez. Chunk yeniden
      // kurulsa da çarpışma bir kez eklenir (yinelenen yok).
      for (const l of lampPts) {
        const k = Math.round(l[0] * 4) * 100003 + Math.round(l[2] * 4);
        if (this.lampCols.has(k)) continue;
        this.lampCols.add(k);
        this.col.addCirc({ x: l[0], z: l[2], r: 0.28, h: l[1] + 6.7 });
      }
      const im = new THREE.InstancedMesh(this.lampGeo, this.lampMat, lampPts.length);
      const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc2 = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
      // Lamba tonu semt kimliğinden gelir: merkez sıcak, sahil soğuk, sanayi yeşilimsi.
      lampPts.forEach((l, k) => { q.setFromAxisAngle(up, -l[3]); p.set(l[0], l[1], l[2]); mat.compose(p, q, sc2); im.setMatrixAt(k, mat); im.setColorAt(k, tint.setHex(l[4])); });
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      const lk = ch.ci * 64 + ch.cj;
      const zero = new THREE.Matrix4().makeScale(0, 0, 0);
      for (let k = 0; k < lampPts.length; k++) if (this.brokenLamps.has(lk * 8192 + k)) im.setMatrixAt(k, zero);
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
    this.addTrails(ch, g, roads, map);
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
    scaleUV(slab, half * 2 / 2.5, (len + 0.2) / 2.5);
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
      scaleUV(rail, 0.3, len / 2.5);
      rail.applyMatrix4(rm);
      out.push(paint(rail, [0.78, 0.78, 0.76]).toNonIndexed());
    }
    if (i % 3 === 0) {
      const gy = Math.min(map.heightAt(ax, az), ay - 2);
      const hgt = Math.max(1, ay - 0.85 - gy);
      const pier = new THREE.BoxGeometry(1.5, hgt, e.width * 0.55).translate(0, hgt / 2, 0);
      scaleUV(pier, 0.6, hgt / 2.5);
      pier.rotateY(Math.atan2(nx, nz));
      pier.translate(ax, gy, az);
      out.push(paint(pier, [0.55, 0.55, 0.54]).toNonIndexed());
    }
  }

  private addVegetation(ch: Chunk, g: THREE.Group, roads: typeof WM.roads, map: typeof WM.map) {
    const x0 = -HALF + ch.ci * CH, z0 = -HALF + ch.cj * CH;
    const inPark = (x: number, z: number) => this.parks.some((p) => Math.abs(x - p.x) < p.hw + 1.5 && Math.abs(z - p.z) < p.hd + 1.5);
    const cityDistricts = roads.city?.districts ?? [];
    const res = buildVegetation({
      x0, z0, size: CH, seed: ch.ci * 7331 + ch.cj * 197 + 11, scale: this.treeScale,
      roads,
      surfaceAt: (x, z) => map.surfaceAt(x, z), slopeAt: (x, z) => map.slopeAt(x, z),
      inBounds: (x, z) => map.inBounds(x, z),
      nearBuilding: (x, z, r) => this.nearBuilding(ch, x, z, r),
      inPark,
      // Semt kimliği ağaç/çalı yoğunluğunu ve kaldırım genişliğini belirler:
      // merkez seyrek ağaç, kırsal/lüks bol ağaç, sanayi neredeyse boş.
      densityAt: (x, z) => styleOf(districtKindAt(cityDistricts, x, z)).trees,
      walkAt: (cls, street, x, z) => sidewalkWidth(cls, street, districtKindAt(cityDistricts, x, z) ?? undefined),
      // Cadde ağaçları yalnız chunk'a komşu kenarlardan dikilir (dünya taraması yok).
      edges: this.edgeChunks.get(ch.ci * 64 + ch.cj) ?? [],
    });
    if (res.mesh) {
      g.add(res.mesh);
      const n = res.trees + res.palms;
      this.stats.trees += n; this.stats.palms = Math.max(this.stats.palms, 0) + res.palms; ch.nt += n;
    }
    if (res.near) { g.add(res.near); ch.vegNear = res.near; }
    // Ağaç gövdeleri katı: ağacın içinden geçilmez (gövde çapı kadar itme).
    for (const t of res.trunks) {
      const gy = roads.groundAt(t.x, t.z);
      this.col.addCirc({ x: t.x, z: t.z, r: 0.34, h: gy + t.h });
    }

    // ---- sokak mobilyası: kaldırım/tepe bankları ve çöp kutuları
    const benches: { x: number; z: number; y: number; yaw: number }[] = [];
    const bins: { x: number; z: number; y: number; yaw: number }[] = [];
    for (const s of this.seatChunks.get(ch.ci * 64 + ch.cj) ?? []) {
      if (s.park) continue;
      if (s.x < x0 - 2 || s.x > x0 + CH + 2 || s.z < z0 - 2 || s.z > z0 + CH + 2) continue;
      benches.push({ x: s.x, z: s.z, y: s.y, yaw: s.yaw });
      {
        const bc = Math.cos(s.yaw), bs = Math.sin(s.yaw);
        const hx = 0.95, hz = 0.4;
        const ex = Math.abs(hx * bc) + Math.abs(hz * bs), ez = Math.abs(hx * bs) + Math.abs(hz * bc);
        this.col.addBox({ minX: s.x - ex, maxX: s.x + ex, minZ: s.z - ez, maxZ: s.z + ez, h: s.y + 0.9, rotation: { x: s.x, z: s.z, c: bc, s: bs, w: hx, d: hz, base: s.y } });
      }
      const bst = styleOf(districtKindAt(cityDistricts, s.x, s.z));
      if (benches.length % Math.max(1, bst.binEvery) === 0) {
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
    for (const p of this.parkChunks.get(ch.ci * 64 + ch.cj) ?? []) {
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

  private trailMaterial() {
    if (this.trailMat) return this.trailMat;
    const tex = canvasTexture(64, 128, (c) => {
      const img = c.createImageData(64, 128);
      for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
        const u = (x + 0.5) / 64 * 2 - 1;
        const edge = 1 - Math.pow(Math.abs(u), 2.4);
        const n = fbm(x * 0.21 + 3.1, y * 0.17 + 7.7, 3);
        const k = 0.78 + n * 0.42;
        const i = (y * 64 + x) * 4;
        img.data[i] = Math.min(255, 142 * k);
        img.data[i + 1] = Math.min(255, 112 * k);
        img.data[i + 2] = Math.min(255, 78 * k);
        const speck = fbm(x * 0.9 + 40, y * 0.9 + 11, 2) > 0.62 ? 0.78 : 1;
        img.data[i] *= speck; img.data[i + 1] *= speck; img.data[i + 2] *= speck;
        img.data[i + 3] = Math.max(0, Math.min(255, edge * 330 - 40));
      }
      c.putImageData(img, 0, 0);
    });
    tex.wrapS = THREE.ClampToEdgeWrapping;
    this.trailMat = new THREE.MeshStandardMaterial({
      map: tex, roughness: 1, metalness: 0, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    });
    return this.trailMat;
  }

  private addTrails(ch: Chunk, g: THREE.Group, roads: typeof WM.roads, map: typeof WM.map) {
    const x0 = -HALF + ch.ci * CH, z0 = -HALF + ch.cj * CH;
    const districts = roads.city?.districts ?? [];
    const inPark = (x: number, z: number) => this.parks.some((p) => Math.abs(x - p.x) < p.hw + 4 && Math.abs(z - p.z) < p.hd + 4);
    const open = (x: number, z: number) => {
      const sf = map.surfaceAt(x, z);
      return (sf === Surface.Grass || sf === Surface.Forest || sf === Surface.Sand) && districtKindAt(districts, x, z) === null && !inPark(x, z);
    };
    const trails = buildTrails({
      x0, z0, size: CH, seed: ch.ci * 4099 + ch.cj * 1223 + 17, roads,
      isWater: (x, z) => map.isWater(x, z) || !map.inBounds(x, z) || !open(x, z),
      slopeAt: (x, z) => map.slopeAt(x, z),
      blocked: (x, z, pad) => {
        if (this.nearBuilding(ch, x, z, pad + 3)) return true;
        for (const b of this.col.nearBoxes(x, z, pad + 4)) if (!b.rail && boxContains(b, x, z, pad)) return true;
        for (const c of this.col.nearCircs(x, z, pad + 3)) if (Math.hypot(c.x - x, c.z - z) < c.r + pad) return true;
        return false;
      },
    });
    if (!trails.length) return;
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (const t of trails) {
      const base = pos.length / 3;
      let run = 0;
      for (let i = 0; i < t.length; i++) {
        const a = t[Math.max(0, i - 1)], b = t[Math.min(t.length - 1, i + 1)];
        const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
        const nx = -dz / l, nz = dx / l;
        const w = 0.62 + 0.14 * Math.sin(i * 0.7 + ch.ci);
        if (i) run += Math.hypot(t[i].x - t[i - 1].x, t[i].z - t[i - 1].z);
        for (const sgn of [-1, 1]) {
          const px = t[i].x + nx * w * sgn, pz = t[i].z + nz * w * sgn;
          pos.push(px, roads.groundAt(px, pz) + 0.07, pz);
          uv.push(sgn < 0 ? 0 : 1, run / 4);
        }
        if (i) {
          const k = base + i * 2;
          idx.push(k - 2, k - 1, k, k - 1, k + 1, k);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, this.trailMaterial());
    m.matrixAutoUpdate = false; m.frustumCulled = true; m.renderOrder = 1;
    g.add(m);
  }

  private nearBuilding(ch: Chunk, x: number, z: number, pad = 2.5) {
    // İşletme binaları (kafe/restoran, berber, market, banka) ve ön sahaları:
    // ağaç/çalı binanın, otoparkın ve servis alanının içine dikilmez.
    for (const id of Object.keys(BIZ) as (keyof typeof BIZ)[]) {
      const s = BIZ[id];
      if (Math.hypot(s.x - x, s.z - z) < 17 + pad) return true;
    }
    // Satılık evlerin arsası (çit + bahçe): ağaç/çalı evin içine ve çitine girmez.
    for (const s of houseSites()) if (Math.hypot(s.x - x, s.z - z) < s.r + pad) return true;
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
      // Küçük bitkiler (çalı/çiçek/ot) uzak chunk'ta çizilmez: üçgen yükü ciddi düşer.
      if (c.vegNear) c.vegNear.visible = d < 150;
      const lod = this.lodFor(d);
      if (c.lod !== lod && ops < budget) {
        if (c.terrain) { this.group.remove(c.terrain); c.terrain.geometry.dispose(); this.stats.terrainTris = Math.max(0, this.stats.terrainTris - (c.terrain.geometry.index?.count ?? 0) / 3); }
        c.terrain = this.terrainMesh(c, lod);
        c.lod = lod;
        this.group.add(c.terrain);
        ops++;
      }
      const want = d < detailRadius + CH * 0.5;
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
    c.bg = null; c.blod = -1; c.vegNear = null;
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

  setTrees(scale: number) {
    if (scale === this.treeScale) return;
    this.treeScale = scale;
    for (const c of this.chunks) this.disposeDetail(c);
  }

  updateSignals(dt: number, time: number) { this.sig.update(dt, time); }

  breakSignalNear(x: number, z: number, r: number) { return this.sig.breakNear(x, z, r); }

  breakLampNear(x: number, z: number, r: number): { x: number; y: number; z: number } | null {
    for (const c of this.chunks) {
      if (!c.lamps) continue;
      const lk = c.ci * 64 + c.cj;
      const pts = c.lamps.pts;
      for (let k = 0; k < pts.length; k++) {
        if (this.brokenLamps.has(lk * 8192 + k)) continue;
        const l = pts[k];
        if ((l[0] - x) ** 2 + (l[2] - z) ** 2 > r * r) continue;
        this.brokenLamps.add(lk * 8192 + k);
        c.lamps.im.setMatrixAt(k, new THREE.Matrix4().makeScale(0, 0, 0));
        c.lamps.im.instanceMatrix.needsUpdate = true;
        return { x: l[0], y: l[1], z: l[2] };
      }
    }
    return null;
  }

  wetMaterials() { return [this.roadMat]; }

  settle(px: number, pz: number, radius = this.detailRadius) {
    for (let i = 0; i < 4; i++) this.update(px, pz, radius, 1e9);
  }

  dispose() {
    this.sig.dispose();
    for (const c of this.chunks) {
      if (c.terrain) { this.group.remove(c.terrain); c.terrain.geometry.dispose(); c.terrain = null; }
      this.disposeDetail(c);
    }
    this.scene.remove(this.group);
    if (this.farRoads) { this.farRoads.geometry.dispose(); this.farRoads = null; }
    for (const m of [this.terrainMat, this.roadMat, this.walkMat, this.structMat, this.plainMat, this.wallMat, this.roofMat]) m.dispose();
    if (this.trailMat) { this.trailMat.map?.dispose(); this.trailMat.dispose(); }
    this.noiseTex.dispose();
    disposeArchMaterials(this.archMats);
    this.lampGeo.dispose();
    for (const m of this.signMats.values()) { m.map?.dispose(); m.dispose(); }
    this.signMats.clear();
  }
}

void DECK;
