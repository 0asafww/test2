import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { WM } from './worldmap';
import { SEA_LEVEL, Surface } from './mapgen';
import { DECK, RC, signalPhase, type REdge } from './roadnet';
import { sidewalkWidth } from './urbanlayout';
import { insideParcel, type Building, type Parcel } from './urbanparcels';
import { UrbanBatch, drawBuilding, drawParcel } from './urbanrender';
import type { Colliders } from './physics';

export const CH = 200;
const HALF = WM.map.half;
const NCH = Math.round((HALF * 2) / CH);
export const LOD_RES = [4, 8, 20, 40];
const LOD_DIST = [330, 700, 1250];

interface Chunk {
  ci: number; cj: number; cx: number; cz: number;
  terrain: THREE.Mesh | null; lod: number;
  detail: THREE.Group | null; near: THREE.Group | null; far: THREE.Group | null;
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

/** Prosedüel roughnessMap (gri, linear): yüzeylere ışık altında doku değişimi
 *  verir. Tek seferlik canvas; kare başına maliyeti yoktur. Yol için lekeler
 *  gidiş yönünde uzar (v ekseni), arazi/zemin için benekli olur. */
function roughnessNoise(w: number, h: number, base: number, vary: number, streak: boolean) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = `rgb(${base},${base},${base})`;
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < w * h / 8; i++) {
    const v = Math.round(base + (Math.random() - 0.5) * vary);
    g.fillStyle = `rgb(${v},${v},${v})`;
    if (streak) g.fillRect(Math.random() * w, Math.random() * h, 2, 5 + Math.random() * 15);
    else g.fillRect(Math.random() * w, Math.random() * h, 3, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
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
  private lakeMat: THREE.MeshStandardMaterial;
  private roughMaps: THREE.Texture[] = [];
  private lampMat: THREE.MeshBasicMaterial;
  private waterMat: THREE.Material;
  private treeGeo: THREE.BufferGeometry;
  private rockGeo: THREE.BufferGeometry;
  private lampGeo: THREE.BufferGeometry;
  private byChunk = new Map<number, Building[]>();
  private lotsByChunk = new Map<number, Parcel[]>();
  private roadsByChunk = new Map<number, REdge[]>();
  private nodesByChunk = new Map<number, typeof WM.roads.nodes>();
  private signalHeads: { mesh: THREE.InstancedMesh; node: number; groups: number[]; phase: number[] }[] = [];
  private signalGeo = new THREE.SphereGeometry(0.14, 6, 4);
  private signalMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
  private focusX = Infinity;
  private focusZ = Infinity;
  private lastRadius = 0;
  private lastLod = 0;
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
    // PBR yüzey detayı: roughnessMap'ler bir kez üretilir; lastik/yağ izleri yol
    // boyunca uzar, arazi ve kaldırımda benekli değişim olur. Kare maliyeti yok.
    const roadRough = roughnessNoise(128, 256, 225, 55, true);
    const groundRough = roughnessNoise(256, 256, 210, 70, false);
    const terrainRough = roughnessNoise(256, 256, 215, 65, false);
    const wallRough = roughnessNoise(128, 128, 215, 45, false);
    this.roughMaps.push(roadRough, groundRough, terrainRough, wallRough);
    this.terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.96, roughnessMap: terrainRough, metalness: 0 });
    const asphalt = canvasTexture(192, 128, (g) => {
      g.fillStyle = '#54575e'; g.fillRect(0, 0, 192, 128);
      for (let i = 0; i < 2600; i++) { const v = 70 + Math.floor(Math.random() * 50); g.fillStyle = `rgb(${v},${v},${v + 3})`; g.fillRect(Math.random() * 192, Math.random() * 128, 2, 2); }
      const band = (x0: number, w: number, fn: (x: (f: number) => number) => void) => fn((f) => x0 + f * w);
      band(0, 64, (x) => {
        g.fillStyle = '#f2f2ee'; g.fillRect(x(0.05), 0, 4, 128); g.fillRect(x(0.95) - 4, 0, 4, 128);
        g.fillStyle = '#e8b923'; g.fillRect(x(0.45), 0, 3, 128); g.fillRect(x(0.55) - 3, 0, 3, 128);
      });
      band(64, 64, (x) => {
        g.fillStyle = '#f2f2ee'; g.fillRect(x(0.05), 0, 3.5, 128); g.fillRect(x(0.95) - 3.5, 0, 3.5, 128);
        g.fillStyle = '#fafafa'; g.fillRect(x(0.5) - 2, 8, 4, 52);
      });
      band(128, 64, (x) => {
        g.fillStyle = '#f2f2ee'; g.fillRect(x(0.04), 0, 3, 128); g.fillRect(x(0.96) - 3, 0, 3, 128);
        g.fillStyle = '#fafafa'; g.fillRect(x(0.5) - 1.5, 10, 3, 42);
      });
    });
    asphalt.anisotropy = 8;
    this.roadMat = new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.9, roughnessMap: roadRough, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.plainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, roughnessMap: groundRough, metalness: 0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const facade = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#f2f2f0'; g.fillRect(0, 0, 128, 128);
      for (let i = 0; i < 700; i++) { const v = 215 + Math.floor(Math.random() * 30); g.fillStyle = `rgb(${v},${v},${v})`; g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); }
    });
    const lit = canvasTexture(128, 128, (g) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
      for (let cx = 0; cx < 2; cx++) for (let cy = 0; cy < 2; cy++) {
        if (Math.random() < 0.55) { g.fillStyle = Math.random() < 0.5 ? '#ffd98a' : '#fff1c2'; g.fillRect(cx * 64 + 18, cy * 64 + 16, 26, 30); }
      }
    }, true);
    this.wallMat = new THREE.MeshStandardMaterial({ map: facade, vertexColors: true, roughness: 0.82, roughnessMap: wallRough, metalness: 0, emissive: 0xffffff, emissiveMap: lit, emissiveIntensity: 0 });
    this.windowMat = this.wallMat;
    this.roofMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.lakeMat = new THREE.MeshStandardMaterial({ color: 0x2e7cb5, roughness: 0.14, metalness: 0.5, transparent: true, opacity: 0.94 });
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
    this.buildings = WM.buildings;
    const insert = <T,>(list: Map<number, T[]>, k: number, value: T) => {
      const a = list.get(k); if (a) a.push(value); else list.set(k, [value]);
    };
    const coord = (x: number) => Math.floor((x + HALF) / CH);
    const key = (x: number, z: number) => coord(x) * 64 + coord(z);
    for (const p of WM.parcels) insert(this.lotsByChunk, key(p.center.x, p.center.z), p);
    for (const nd of WM.roads.nodes) insert(this.nodesByChunk, key(nd.x, nd.z), nd);
    for (const e of WM.roads.edges) {
      const keys = new Set<number>();
      for (let i = 1; i < e.xs.length; i++) keys.add(key((e.xs[i] + e.xs[i - 1]) / 2, (e.zs[i] + e.zs[i - 1]) / 2));
      for (const k of keys) insert(this.roadsByChunk, k, e);
    }
    for (const b of this.buildings) {
      const c = Math.cos(b.ang), s = Math.sin(b.ang), w = b.w / 2, d = b.d / 2;
      const hx = Math.abs(c) * w + Math.abs(s) * d, hz = Math.abs(s) * w + Math.abs(c) * d;
      this.col.addBox({ minX: b.x - hx, maxX: b.x + hx, minZ: b.z - hz, maxZ: b.z + hz, h: b.y0 + b.h, rotation: { x: b.x, z: b.z, c, s, w, d, base: b.y0 - 3.7 } });
      insert(this.byChunk, key(b.x, b.z), b);
    }
    for (let cj = 0; cj < NCH; cj++) for (let ci = 0; ci < NCH; ci++) {
      this.chunks.push({ ci, cj, cx: -HALF + (ci + 0.5) * CH, cz: -HALF + (cj + 0.5) * CH, terrain: null, lod: -1, detail: null, near: null, far: null, nb: 0, nt: 0 });
    }
    this.buildWater();
  }

  private buildWater() {
    const { map } = WM;
    const g = new THREE.Group();
    for (const lk of map.lakes) {
      const m = new THREE.Mesh(new THREE.CircleGeometry(lk.r * 1.32, 48).rotateX(-Math.PI / 2), this.lakeMat);
      m.position.set(lk.x, lk.level + 0.02, lk.z);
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
        pos.push(r[i].x + nx * w, r[i].level + 0.02, r[i].z + nz * w, r[i].x - nx * w, r[i].level + 0.02, r[i].z - nz * w);
      }
      for (let i = 0; i < r.length - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      this.river = new THREE.Mesh(geo, this.lakeMat);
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
    if (s === Surface.Rock || s === Surface.Alpine) {
      // Bölge tonu: bazı masifler açık granit, bazıları koyu bazalt. Yükseklik
      // katmanları (strata) ve güneş görmeyen (yağışlı) yamaç ayrımı eklenir.
      const region = hash2(Math.floor(x / 110) + 7, Math.floor(z / 110) - 3);
      const dry = (map.heightAt(x, z + 7) - map.heightAt(x, z - 7)) + (map.heightAt(x + 7, z) - map.heightAt(x - 7, z)) * 0.35;
      const shade = 0.78 + region * 0.42 - Math.max(0, dry) * 0.05;
      const strata = 1 + Math.sin(y * 0.5 + region * 40) * 0.055;
      r = r * shade * strata; g = g * shade * strata * 0.98; b = b * shade * strata * 0.95;
      if (s === Surface.Alpine && y < 108 && hash2(Math.floor(x / 17), Math.floor(z / 17)) > 0.55) {
        // Alp çayırları: kar üstünde açıkalanlar
        r = 0.5 + region * 0.14; g = 0.55; b = 0.42;
      }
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
    const chunkKey = ch.ci * 64 + ch.cj;
    const trim = new UrbanBatch();
    for (const e of this.roadsByChunk.get(chunkKey) ?? []) {
      const bandU: [number, number] = e.cls === RC.Highway ? [0.01, 0.32] : e.cls === RC.Arterial ? [0.34, 0.65] : [0.67, 0.98];
      const tint: [number, number, number] = e.cls === RC.Highway ? [0.92, 0.92, 0.95] : [1, 1, 1];
      let runStart = -1;
      const flush = (iEnd: number) => {
        if (runStart < 0 || iEnd <= runStart) { runStart = -1; return; }
        ribbon(e, runStart, iEnd, -e.width / 2, e.width / 2, 0.1, rp, ru, rc, ri, tint, bandU, 8, 0);
        if (e.cls !== RC.Highway) {
          const sw = sidewalkWidth(e.cls, e.street);
          const curb: [number, number, number] = e.street === 'promenade' ? [0.82, 0.7, 0.53] : [0.74, 0.72, 0.68];
          ribbon(e, runStart, iEnd, e.width / 2 + 0.05, e.width / 2 + sw, 0.2, sp, su, sc, si, curb, [0, 0], 1, 0);
          ribbon(e, runStart, iEnd, -e.width / 2 - sw, -e.width / 2 - 0.05, 0.2, sp, su, sc, si, curb, [0, 0], 1, 0);
          ribbon(e, runStart, iEnd, e.width / 2, e.width / 2 + 0.32, 0.26, sp, su, sc, si, [0.5, 0.48, 0.45], [0, 0], 1, 0);
          ribbon(e, runStart, iEnd, -e.width / 2 - 0.32, -e.width / 2, 0.26, sp, su, sc, si, [0.5, 0.48, 0.45], [0, 0], 1, 0);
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
    for (const nd of this.nodesByChunk.get(chunkKey) ?? []) {
      const es = nd.edges.map((id) => roads.edges[id]);
      if (!es.length) continue;
      const circle = es.some((e) => e.street === 'circle');
      const size = Math.max(...es.map((e) => e.width / 2)) + (circle ? 0.45 : 1.0);
      const cg = new THREE.CircleGeometry(size, 14).rotateX(-Math.PI / 2).translate(nd.x, nd.y + 0.12, nd.z);
      const col: number[] = [];
      for (let k = 0; k < cg.attributes.position.count; k++) col.push(0.33, 0.34, 0.37);
      cg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      structs.push(cg.toNonIndexed()); cg.dispose();
      const signal = roads.signals.get(nd.id);
      if (!signal) continue;
      const im = new THREE.InstancedMesh(this.signalGeo, this.signalMat, signal.approaches.length * 3);
      const matrix = new THREE.Matrix4();
      signal.approaches.forEach((a, k) => {
        const e = roads.edges[a.edge], nx = -a.tz, nz = a.tx;
        const half = e.width / 2, d = a.stop - 1.7;
        const p = (u: number, v: number, h = 0.26) => {
          const x = nd.x + a.tx * u + nx * v, z = nd.z + a.tz * u + nz * v;
          return [x, roads.groundAt(x, z) + h, z];
        };
        for (let v = -half + 0.26; v + 0.34 < half; v += 0.76) trim.face([p(d, v), p(d, v + 0.34), p(d + 1.35, v + 0.34), p(d + 1.35, v)], [0.77, 0.79, 0.75]);
        trim.face([p(a.stop, -half + 0.2), p(a.stop, -0.05), p(a.stop + 0.22, -0.05), p(a.stop + 0.22, -half + 0.2)], [0.79, 0.8, 0.74]);
        const off = -half - 0.56;
        const pole = p(d - 0.35, off, 0);
        const G = new THREE.BoxGeometry(0.16, 3.5, 0.16).translate(pole[0], pole[1] + 1.75, pole[2]);
        const H = new THREE.BoxGeometry(0.45, 1.05, 0.45).translate(pole[0], pole[1] + 3.48, pole[2]);
        for (const gg of [G, H]) {
          gg.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(gg.attributes.position.count * 3).fill(0.12), 3));
          structs.push(gg.toNonIndexed()); gg.dispose();
        }
        for (let i = 0; i < 3; i++) im.setMatrixAt(k * 3 + i, matrix.makeTranslation(pole[0] + a.tx * 0.23, pole[1] + 3.8 - i * 0.31, pole[2] + a.tz * 0.23));
        this.col.addCirc({ x: pole[0] + a.tx * 0.23, z: pole[2] + a.tz * 0.23, r: 0.34, h: pole[1] + 4 });
      });
      im.matrixAutoUpdate = false; im.computeBoundingSphere();
      this.signalHeads.push({ mesh: im, node: nd.id, groups: signal.approaches.map((a) => a.group), phase: [] });
      g.add(im);
    }
    const ring = roads.city?.roundabout;
    if (ring && ring.x >= x0 && ring.x < x1 && ring.z >= z0 && ring.z < z1 && roads.edges.some((e) => e.street === 'circle')) {
      const r = ring.radius - 4.0;
      for (let i = 0; i < 24; i++) {
        const pt = (a: number, d: number, lift: number) => {
          const x = ring.x + Math.cos(a) * d, z = ring.z + Math.sin(a) * d;
          return [x, roads.groundAt(x, z) + lift, z];
        };
        const a = i * Math.PI / 12, b = (i + 1) * Math.PI / 12;
        trim.face([pt(0, 0, 0.17), pt(b, r, 0.17), pt(a, r, 0.17)], [0.28, 0.43, 0.23]);
        trim.face([pt(a, r, 0.17), pt(b, r, 0.17), pt(b, r + 0.37, 0.18), pt(a, r + 0.37, 0.18)], [0.60, 0.60, 0.55]);
      }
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
      lampPts.forEach((l, k) => { q.setFromAxisAngle(up, -l[3]); p.set(l[0], l[1], l[2]); mat.compose(p, q, sc2); im.setMatrixAt(k, mat); this.col.addCirc({ x: l[0], z: l[2], r: 0.28, h: l[1] + 6.4 }); });
      im.matrixAutoUpdate = false; im.frustumCulled = true;
      g.add(im);
    }
    const key = ch.ci * 64 + ch.cj;
    const bl = this.byChunk.get(key) ?? [], lots = this.lotsByChunk.get(key) ?? [];
    const walls = new UrbanBatch(), skyline = new UrbanBatch();
    for (const b of bl) { drawBuilding(b, walls, trim, true); drawBuilding(b, walls, skyline, false); }
    for (const p of lots) { drawParcel(p, roads, trim, true); drawParcel(p, roads, skyline, false); }
    const wm = walls.mesh(this.wallMat), rm = trim.mesh(this.roofMat), fm = skyline.mesh(this.roofMat);
    if (wm || rm) {
      const nearG = new THREE.Group(); nearG.matrixAutoUpdate = false;
      if (wm) { wm.castShadow = true; wm.receiveShadow = true; nearG.add(wm); }
      if (rm) { rm.receiveShadow = true; nearG.add(rm); }
      g.add(nearG);
      ch.near = nearG;
    }
    if (fm) {
      const far = new THREE.Group(); far.matrixAutoUpdate = false; far.add(fm); g.add(far);
      ch.far = far;
    }
    this.stats.buildings += bl.length;
    ch.nb = bl.length;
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
      if (this.nearParcel(ch, x, z)) continue;
      if (s === Surface.Forest) {
        if (slope > 0.6 || rnd() > 0.85) continue;
      } else if (s === Surface.Grass) {
        if (slope > 0.4 || rnd() > 0.05) continue;
      } else if (s === Surface.Rock) {
        if (rnd() < 0.18) rocks.push([x, y, z, 0.7 + rnd() * 1.8]);
        continue;
      } else continue;
      trees.push([x, y - 0.2, z, 0.75 + rnd() * 0.7]);
      if (trees.length >= 100) break;
    }
    for (const p of this.lotsByChunk.get(ch.ci * 64 + ch.cj) ?? []) {
      if (!['park', 'green', 'court', 'house'].includes(p.use)) continue;
      for (const u of [-0.29, 0.29]) for (const v of p.use === 'house' ? [0.83] : [0.28, 0.73]) {
        const x = p.face.x + p.tangent.x * p.frontage * u + p.inward.x * p.depth * v;
        const z = p.face.z + p.tangent.z * p.frontage * u + p.inward.z * p.depth * v;
        if (insideParcel(p.polygon, { x, z })) trees.push([x, roads.groundAt(x, z) - 0.12, z, 0.63 + rnd() * 0.42]);
      }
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

  private nearParcel(ch: Chunk, x: number, z: number) {
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const list = this.lotsByChunk.get((ch.ci + di) * 64 + (ch.cj + dj));
      if (!list) continue;
      for (const p of list) if (insideParcel(p.polygon, { x, z })) return true;
    }
    return false;
  }

  private lodFor(d: number) {
    const s = this.lodScale;
    return d < LOD_DIST[0] * s ? 0 : d < LOD_DIST[1] * s ? 1 : d < LOD_DIST[2] * s ? 2 : 3;
  }

  update(px: number, pz: number, detailRadius = this.detailRadius, budget = 2) {
    let ops = 0;
    this.focusX = px; this.focusZ = pz;
    this.lastRadius = detailRadius;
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
      if (c.detail) {
        const nearEdge = detailRadius * 0.72;
        if (c.near) c.near.visible = d <= nearEdge;
        if (c.far) c.far.visible = d > nearEdge;
      }
    }
  }

  private disposeDetail(c: Chunk) {
    if (!c.detail) return;
    const decay = (g: THREE.Object3D | null) => {
      if (!g) return;
      this.group.remove(g);
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry && m.geometry !== this.treeGeo && m.geometry !== this.rockGeo && m.geometry !== this.lampGeo && m.geometry !== this.signalGeo) m.geometry.dispose();
      });
    };
    decay(c.detail); decay(c.near); decay(c.far);
    c.detail = null; c.near = null; c.far = null;
    this.stats.detailChunks = Math.max(0, this.stats.detailChunks - 1);
    this.stats.buildings = Math.max(0, this.stats.buildings - c.nb);
    this.stats.trees = Math.max(0, this.stats.trees - c.nt);
    c.nb = 0; c.nt = 0;
  }

  updateSignals(time: number) {
    for (const head of this.signalHeads) {
      const s = WM.roads.signals.get(head.node);
      if (!s) continue;
      head.phase = head.groups.map((g) => signalPhase(s, g, time));
    }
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
    this.signalHeads = [];
    for (const c of this.chunks) {
      if (c.terrain) { this.group.remove(c.terrain); c.terrain.geometry.dispose(); c.terrain = null; }
      c.lod = -1;
      this.disposeDetail(c);
    }
    this.scene.remove(this.group);
    for (const m of [this.terrainMat, this.roadMat, this.plainMat, this.wallMat, this.roofMat, this.treeMat, this.lakeMat]) m.dispose();
    for (const t of this.roughMaps) t.dispose();
    this.signalGeo.dispose(); this.signalMat.dispose();
    this.treeGeo.dispose(); this.rockGeo.dispose(); this.lampGeo.dispose();
  }
}

void DECK;
