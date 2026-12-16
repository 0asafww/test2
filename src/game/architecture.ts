// Prosedürel mimari motoru — Map v2
// ---------------------------------------------------------------
// Amaç: kutu şehir yerine, her binası kendi silueti, kat planı, cephesi ve
// çatısı olan bir şehir. Geometri çalışma anında (deterministik tohumla)
// üretilir; chunk başına materyal başına tek mesh'te birleştirilir.
//
// Neden Houdini/Blender/CityEngine değil?
//  - Houdini Engine runtime değil (resmî doküman) ve web'de çalışmaz.
//  - Blender headless GLB ancak önceden pişirir; her varyant disk/indirme
//    maliyeti getirir, çeşitlilik sabitlenir.
//  - Bu motor aynı kaliteyi 0 ek varlıkla, mobilde LOD ile üretir.
import * as THREE from 'three';

export type ArchKind =
  | 'house' | 'duplex' | 'villa' | 'apartment' | 'tower'
  | 'shop' | 'office' | 'hotel' | 'factory' | 'warehouse';

export type RoofKind = 'flat' | 'gable' | 'hip' | 'saw' | 'terrace';

export interface ArchBuilding {
  x: number; z: number; w: number; d: number; h: number; ang: number; y0: number; seed: number;
  kind?: ArchKind; floors?: number; face?: number; district?: string;
}

type V3 = [number, number, number];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const nrm = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Renk: sRGB hex → lineer vertex rengi. */
const linCache = new Map<number, V3>();
function C(hex: number, k = 1): V3 {
  let c = linCache.get(hex);
  if (!c) {
    const col = new THREE.Color(hex).convertSRGBToLinear();
    c = [col.r, col.g, col.b];
    linCache.set(hex, c);
  }
  return [c[0] * k, c[1] * k, c[2] * k];
}

// ---------------------------------------------------------------- rastgele
function rngOf(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------- geometri tamponu
class Buf {
  p: number[] = []; n: number[] = []; u: number[] = []; c: number[] = []; i: number[] = [];
  quad(a: V3, b: V3, c: V3, d: V3, exp: V3, col: V3) {
    const nn = nrm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
    let A = a, B = b, Cc = c, D = d;
    if (dot(nn, exp) < 0) { A = a; B = d; Cc = c; D = b; }
    const base = this.p.length / 3;
    const en = nrm(exp);
    for (const q of [A, B, Cc, D]) {
      this.p.push(q[0], q[1], q[2]);
      this.n.push(en[0], en[1], en[2]);
      this.u.push((q[0] + q[2]) * 0.25, q[1] * 0.25);
      this.c.push(col[0], col[1], col[2]);
    }
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  tri(a: V3, b: V3, c: V3, exp: V3, col: V3) {
    const nn = nrm(cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]));
    let B = b, Cc = c;
    if (dot(nn, exp) < 0) { B = c; Cc = b; }
    const base = this.p.length / 3;
    const en = nrm(exp);
    for (const q of [a, B, Cc]) {
      this.p.push(q[0], q[1], q[2]); this.n.push(en[0], en[1], en[2]);
      this.u.push((q[0] + q[2]) * 0.25, q[1] * 0.25);
      this.c.push(col[0], col[1], col[2]);
    }
    this.i.push(base, base + 1, base + 2);
  }
  build(): THREE.BufferGeometry | null {
    if (!this.i.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------- malzemeler
function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function plasterTex() {
  return tex(128, 128, (g) => {
    g.fillStyle = '#d9d9d6'; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2600; i++) {
      const v = 205 + Math.floor(Math.random() * 45);
      g.fillStyle = `rgba(${v},${v},${v - 2},0.7)`;
      g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2);
    }
    g.strokeStyle = 'rgba(120,120,118,0.16)'; g.lineWidth = 1;
    for (let y = 0; y < 128; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); }
  });
}

function brickTex() {
  return tex(256, 256, (g) => {
    g.fillStyle = '#b9b0a4'; g.fillRect(0, 0, 256, 256);
    const bw = 64, bh = 16;
    for (let r = 0; r < 256 / bh; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let x = -bw; x < 256 + bw; x += bw) {
        const v = 150 + Math.floor(Math.random() * 55);
        g.fillStyle = `rgb(${v},${Math.floor(v * 0.72)},${Math.floor(v * 0.58)})`;
        g.fillRect(x + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
        g.fillStyle = 'rgba(255,255,255,0.07)';
        g.fillRect(x + off + 1.5, r * bh + 1.5, bw - 3, 2);
      }
    }
  });
}

function stoneTex() {
  return tex(256, 256, (g) => {
    g.fillStyle = '#8f8b83'; g.fillRect(0, 0, 256, 256);
    const bw = 85, bh = 43;
    for (let r = 0; r < 6; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let x = -bw; x < 256 + bw; x += bw) {
        const v = 155 + Math.floor(Math.random() * 55);
        g.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
        g.fillRect(x + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
  });
}

// ---------------------------------------------------------------- özel gökdelen cephesi
/** Spawn'a (WM.locs.start) en yakın kule: cephesi özel dokuyla kaplanır. */
export const FEATURE_TOWER_SEED = 656059;

/** Kule cephesi dokusu (1024×1024 = 4 aks × 8 kat): beton balkon kafesi,
 *  cam korkuluk + saksı bitkileri, çelik çaprazlar, sıcak ışıklı cam perde.
 *  Dikeyde kat sınırında tekrar ettiği için yükseklik boyunca kusursuz döşenir. */
function towerFacadeTex(): [THREE.CanvasTexture, THREE.CanvasTexture] {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const ce = document.createElement('canvas'); ce.width = ce.height = 1024;
  const g = c.getContext('2d')!;
  const e = ce.getContext('2d')!;
  e.fillStyle = '#000'; e.fillRect(0, 0, 1024, 1024);
  {
    const rnd = rngOf(656059);
    const FH = 128; // kat yüksekliği (px)
    const yOf = (f: number) => f * FH;
    // ---- zemin cam (dış şeritler + orta perde + çapraz paneller)
    g.fillStyle = '#2b4159'; g.fillRect(0, 0, 1024, 1024);
    const glassPanel = (x: number, y: number, w: number, h: number, warm: boolean) => {
      const gr = g.createLinearGradient(0, y, 0, y + h);
      if (warm) {
        gr.addColorStop(0, '#f4dba6'); gr.addColorStop(0.55, '#d9b273'); gr.addColorStop(1, '#8e6436');
        g.fillStyle = gr; g.fillRect(x, y, w, h);
        e.fillStyle = '#ffcf8a'; e.fillRect(x, y, w, h);
        // iç mekân silueti (perde/koltuk) + sıcak ışık lekesi
        g.fillStyle = 'rgba(70,45,25,0.32)'; g.fillRect(x, y + h - 12, w, 12);
        e.fillStyle = 'rgba(90,45,10,0.5)'; e.fillRect(x, y + h - 12, w, 12);
        if (rnd() < 0.6) {
          const sx = x + 4 + rnd() * (w - 16), sw = 8 + rnd() * 10;
          g.fillStyle = 'rgba(70,45,25,0.32)'; g.fillRect(sx, y + h * 0.45, sw, h * 0.55 - 5);
          e.fillStyle = 'rgba(120,60,15,0.55)'; e.fillRect(sx, y + h * 0.45, sw, h * 0.55 - 5);
        }
        g.fillStyle = 'rgba(255,246,214,0.5)'; g.fillRect(x + 4, y + 4, w * 0.3, h * 0.3);
        e.fillStyle = 'rgba(255,240,200,0.6)'; e.fillRect(x + 4, y + 4, w * 0.3, h * 0.3);
      } else {
        gr.addColorStop(0, '#6d90b2'); gr.addColorStop(0.5, '#3f6183'); gr.addColorStop(1, '#243c55');
        g.fillStyle = gr; g.fillRect(x, y, w, h);
        g.fillStyle = 'rgba(190,220,240,0.16)';
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + w * 0.55, y); g.lineTo(x + w * 0.2, y + h); g.lineTo(x, y + h); g.closePath(); g.fill();
      }
    };
    for (let f = 0; f < 8; f++) {
      const fy = yOf(f);
      // ---- dış mavi cam şeritleri (sol/sağ)
      for (const [x0, x1] of [[0, 78], [946, 1024]]) {
        g.fillStyle = '#22384c'; g.fillRect(x0, fy, x1 - x0, 4);
        glassPanel(x0 + 2, fy + 4, x1 - x0 - 4, FH - 6, false);
        g.fillStyle = '#1f3346'; g.fillRect(x0 + 36, fy, 4, FH);
        g.fillStyle = 'rgba(200,226,244,0.20)'; g.fillRect(x0 + 6, fy + 8, 10, FH - 18);
      }
      // ---- orta cam perde duvarı: 4 dikey panel + spandrel
      g.fillStyle = '#213548'; g.fillRect(404, fy, 216, 15);
      g.fillStyle = '#3a5570'; g.fillRect(404, fy + 12, 216, 3);
      for (let s = 0; s < 4; s++) {
        const px = 404 + s * 54;
        glassPanel(px + 5, fy + 16, 45, FH - 20, rnd() < 0.34);
        g.fillStyle = '#1d2f40'; g.fillRect(px, fy, 5, FH);
      }
      g.fillStyle = '#1d2f40'; g.fillRect(404, fy, 3, FH); g.fillRect(617, fy, 3, FH);
      // ---- çelik çapraz paneller (X kuşak)
      for (const [x0, x1] of [[306, 386], [638, 718]]) {
        glassPanel(x0 + 3, fy + 4, x1 - x0 - 6, FH - 8, false);
        g.fillStyle = 'rgba(10,18,26,0.35)'; g.fillRect(x0 + 3, fy + 4, x1 - x0 - 6, FH - 8);
        const inset = 6;
        const beam = (ax: number, ay: number, bx: number, by: number) => {
          g.strokeStyle = '#6f685c'; g.lineWidth = 11; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
          g.strokeStyle = '#b3a996'; g.lineWidth = 6; g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
          g.strokeStyle = 'rgba(240,234,220,0.45)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(ax - 2, ay - 2); g.lineTo(bx - 2, by - 2); g.stroke();
        };
        beam(x0 + inset, fy + inset, x1 - inset, fy + FH - inset);
        beam(x0 + inset, fy + FH - inset, x1 - inset, fy + inset);
        g.fillStyle = '#8d8474';
        g.fillRect(x0 + 1, fy + 2, 11, 11); g.fillRect(x1 - 12, fy + 2, 11, 11);
        g.fillRect(x0 + 1, fy + FH - 13, 11, 11); g.fillRect(x1 - 12, fy + FH - 13, 11, 11);
      }
      // ---- balkon aksları
      for (const [x0, x1] of [[112, 282], [742, 912]]) {
        const w = x1 - x0;
        g.fillStyle = '#1b242e'; g.fillRect(x0, fy + 16, w, 72);
        // geri çekilmiş balkon kapısı / camı
        glassPanel(x0 + 12, fy + 24, w - 24, 56, rnd() < 0.4);
        g.fillStyle = '#18202a'; g.fillRect(x0 + w / 2 - 2, fy + 24, 4, 56);
        g.fillStyle = 'rgba(10,14,18,0.55)'; g.fillRect(x0, fy + 18, 12, 66); g.fillRect(x1 - 12, fy + 18, 12, 66);
        // cam korkuluk
        g.fillStyle = 'rgba(170,192,210,0.82)'; g.fillRect(x0 + 2, fy + 80, w - 4, 32);
        g.fillStyle = 'rgba(220,235,245,0.35)'; g.fillRect(x0 + 8, fy + 84, w * 0.3, 22);
        g.fillStyle = '#dcdcd6'; g.fillRect(x0, fy + 80, w, 4);
        g.fillStyle = 'rgba(40,55,70,0.35)';
        for (let px = x0 + 22; px < x1 - 8; px += 34) g.fillRect(px, fy + 84, 2, 28);
        // balkon döşemesi (beton slab)
        const slab = g.createLinearGradient(0, fy, 0, fy + 16);
        slab.addColorStop(0, '#e6dbc6'); slab.addColorStop(0.55, '#c9bda7'); slab.addColorStop(1, '#a89c87');
        g.fillStyle = slab; g.fillRect(x0, fy, w, 16);
        g.fillStyle = 'rgba(30,22,14,0.5)'; g.fillRect(x0, fy + 16, w, 4);
        // saksı bitkileri
        if (rnd() < 0.78) {
          const bx = rnd() < 0.5 ? x0 + 26 + rnd() * 18 : x1 - 26 - rnd() * 18;
          g.fillStyle = '#4a3a2e'; g.fillRect(bx - 7, fy + 70, 14, 11);
          for (let k = 0; k < 9; k++) {
            const lx = bx + (rnd() - 0.5) * 26, ly = fy + 70 - rnd() * 22;
            g.fillStyle = ['#3f6b3a', '#4f7d45', '#2f5530', '#5b8a4c'][Math.floor(rnd() * 4)];
            g.beginPath(); g.arc(lx, ly, 5 + rnd() * 6, 0, 6.2832); g.fill();
          }
        }
      }
    }
    // ---- beton düşey kolonlar (katlar boyunca) + derz izleri
    const concrete = (x0: number, x1: number) => {
      const gr = g.createLinearGradient(x0, 0, x1, 0);
      gr.addColorStop(0, '#d6cab5'); gr.addColorStop(0.2, '#bfb39d'); gr.addColorStop(0.78, '#a99d88'); gr.addColorStop(1, '#8b8070');
      g.fillStyle = gr; g.fillRect(x0, 0, x1 - x0, 1024);
      g.fillStyle = 'rgba(255,250,240,0.28)'; g.fillRect(x0 + 2, 0, 2, 1024);
      g.fillStyle = 'rgba(40,32,24,0.3)'; g.fillRect(x1 - 4, 0, 2, 1024);
      g.fillStyle = 'rgba(60,50,40,0.35)';
      for (let f = 0; f < 8; f++) { g.fillRect(x0, f * FH, x1 - x0, 2); g.fillRect(x0, f * FH + 62, x1 - x0, 1); }
    };
    for (const [x0, x1] of [[78, 112], [282, 306], [386, 404], [620, 638], [718, 742], [912, 946]]) concrete(x0, x1);
  }
  const mk = (cv: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  };
  return [mk(c), mk(ce)];
}

export interface ArchMaterials {
  plaster: THREE.MeshStandardMaterial;
  brick: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  glass: THREE.MeshStandardMaterial;
  lit: THREE.MeshStandardMaterial;
  /** Vitrin camı: gündüz de sıcak iç mekân ışığı verir. */
  shop: THREE.MeshStandardMaterial;
  /** Özel gökdelenin dokulu cephesi ve çatısı. */
  towerFacade: THREE.MeshStandardMaterial;
  towerRoof: THREE.MeshStandardMaterial;
}

export function createArchMaterials(): ArchMaterials {
  const mk = (map: THREE.Texture, rough: number, metal = 0) =>
    new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: rough, metalness: metal });
  const plaster = mk(plasterTex(), 0.86);
  const brick = mk(brickTex(), 0.92);
  const stone = mk(stoneTex(), 0.9);
  const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.22 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x1d2a33, roughness: 0.12, metalness: 0.62, envMapIntensity: 1.3 });
  const lit = new THREE.MeshStandardMaterial({ color: 0x121417, emissive: 0xffcf92, emissiveIntensity: 0, roughness: 0.5 });
  const shop = new THREE.MeshStandardMaterial({ color: 0x2b2320, emissive: 0xffc47a, emissiveIntensity: 0.5, roughness: 0.38, metalness: 0.1 });
  const [towerMap, towerEm] = towerFacadeTex();
  const towerFacade = new THREE.MeshStandardMaterial({ map: towerMap, emissiveMap: towerEm, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.52, metalness: 0.16, envMapIntensity: 0.9 });
  const towerRoof = new THREE.MeshStandardMaterial({ color: 0x565b62, roughness: 0.9, metalness: 0.08, side: THREE.DoubleSide });
  return { plaster, brick, stone, trim, glass, lit, shop, towerFacade, towerRoof };
}

export function disposeGroup(g: THREE.Group) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry) m.geometry.dispose();
  });
}

export function disposeArchMaterials(m: ArchMaterials) {
  for (const x of [m.plaster, m.brick, m.stone, m.trim, m.glass, m.lit, m.shop, m.towerFacade, m.towerRoof]) {
    x.map?.dispose(); x.emissiveMap?.dispose(); x.dispose();
  }
}

// ---------------------------------------------------------------- dönüşüm yardımcıları
class Frame {
  ca: number; sa: number; x: number; z: number;
  constructor(b: ArchBuilding) { this.ca = Math.cos(b.ang); this.sa = Math.sin(b.ang); this.x = b.x; this.z = b.z; }
  W(lx: number, ly: number, lz: number): V3 {
    return [this.x + lx * this.ca + lz * this.sa, ly, this.z - lx * this.sa + lz * this.ca];
  }
  N(lx: number, ly: number, lz: number): V3 {
    return [lx * this.ca + lz * this.sa, ly, -lx * this.sa + lz * this.ca];
  }
}

interface Face {
  ox: number; oz: number;   // local start corner
  ax: number; az: number;   // along unit (local)
  nx: number; nz: number;   // outward normal (local)
  len: number;
  main: boolean;
}

function facesOf(w: number, d: number, mainFace: number): Face[] {
  const f: Face[] = [
    { ox: -w / 2, oz: d / 2, ax: 1, az: 0, nx: 0, nz: 1, len: w, main: false },
    { ox: w / 2, oz: -d / 2, ax: -1, az: 0, nx: 0, nz: -1, len: w, main: false },
    { ox: w / 2, oz: d / 2, ax: 0, az: -1, nx: 1, nz: 0, len: d, main: false },
    { ox: -w / 2, oz: -d / 2, ax: 0, az: 1, nx: -1, nz: 0, len: d, main: false },
  ];
  const mi = mainFace > 0 ? 2 : 3;
  f[mi].main = true;
  return f;
}

// ---------------------------------------------------------------- palet / plan
interface Palette { wall: number; trim: number; roof: number; accent: number; glassy: boolean; masonry: 'plaster' | 'brick' | 'stone' }

const HOUSE_WALL = [0xf2ece0, 0xe8dcc8, 0xf0e2cf, 0xdccbb2, 0xf5f2ea, 0xe6d9c4, 0xead9c0];
const CITY_WALL = [0xd8d4cc, 0xc7c1b8, 0xb4b0a8, 0xd6cec0, 0xa9b0b8, 0xcfc7ba];
const TOWER_WALL = [0x9aa3ad, 0xb9c0c6, 0x8b949e, 0xa7a39c];
const IND_WALL = [0xb8bcc0, 0x9ca3a8, 0xc7c9c9, 0xa9a49b];

function paletteFor(b: ArchBuilding, rnd: () => number): Palette {
  const kind = b.kind ?? 'house';
  if (kind === 'tower') return { wall: TOWER_WALL[Math.floor(rnd() * TOWER_WALL.length)], trim: 0x8e969e, roof: 0x5c6268, accent: 0x2f3a44, glassy: true, masonry: 'plaster' };
  if (kind === 'factory' || kind === 'warehouse') {
    const w = IND_WALL[Math.floor(rnd() * IND_WALL.length)];
    return { wall: w, trim: 0x7d848a, roof: 0x7d848a, accent: 0xc4913a, glassy: false, masonry: 'plaster' };
  }
  if (kind === 'villa' || kind === 'house' || kind === 'duplex') {
    const w = HOUSE_WALL[Math.floor(rnd() * HOUSE_WALL.length)];
    const masonry = rnd() < 0.16 ? 'stone' : 'plaster';
    return { wall: w, trim: rnd() < 0.5 ? 0xfaf8f2 : 0xd9cdbb, roof: rnd() < 0.55 ? 0xa64f36 : 0x6a7078, accent: 0x8a5a3a, glassy: false, masonry };
  }
  const w = CITY_WALL[Math.floor(rnd() * CITY_WALL.length)];
  return { wall: w, trim: rnd() < 0.4 ? 0xe6e2da : 0x9aa0a6, roof: 0x5a5f63, accent: rnd() < 0.3 ? 0x9a5a3a : 0x3a444c, glassy: false, masonry: rnd() < 0.22 ? 'brick' : 'plaster' };
}

const wallTex = (p: Palette) => (p.masonry === 'brick' ? 'brick' : p.masonry === 'stone' ? 'stone' : 'plaster');

interface Wing { cx: number; cz: number; w: number; d: number; floors: number; base: number; kind: ArchKind }

function planWings(b: ArchBuilding, kind: ArchKind, floors: number, floorH: number, rnd: () => number): Wing[] {
  const w = b.w, d = b.d;
  const base = b.y0;
  switch (kind) {
    case 'house':
    case 'duplex': {
      if (rnd() < 0.42) {               // L plan: ana kütle + arka kanat
        return [
          { cx: 0, cz: -d * 0.12, w, d: d * 0.74, floors, base, kind },
          { cx: -w * 0.1, cz: -d * 0.26, w: w * 0.56, d: d * 0.62, floors: Math.max(1, floors - (kind === 'house' ? 1 : 0)), base, kind },
        ];
      }
      return [{ cx: 0, cz: 0, w, d, floors, base, kind }];
    }
    case 'villa': {
      const two = rnd() < 0.55;
      if (!two) return [{ cx: 0, cz: 0, w, d, floors, base, kind }];
      return [
        { cx: 0, cz: 0, w: w * 0.82, d: d * 0.8, floors, base, kind },
        { cx: w * 0.38, cz: -d * 0.08, w: w * 0.42, d: d * 0.66, floors: Math.max(1, floors - 1), base, kind },
      ];
    }
    case 'tower': {
      const podium = Math.min(3, Math.max(1, Math.round(floors * 0.16)));
      const out: Wing[] = [{ cx: 0, cz: 0, w: w * 1.06, d: d * 1.06, floors: podium, base, kind: 'shop' }];
      const shrink = 0.68 + rnd() * 0.14;
      out.push({ cx: 0, cz: 0, w: w * shrink, d: d * shrink, floors: floors - podium, base: base + podium * floorH, kind });
      if (floors > 16 && rnd() < 0.5) {
        const s2 = shrink * 0.78;
        const top2 = out[1];
        top2.floors -= 2;
        out.push({ cx: 0, cz: 0, w: w * s2, d: d * s2, floors: 2, base: top2.base + top2.floors * floorH, kind });
      }
      return out;
    }
    case 'apartment':
    case 'hotel':
      return [{ cx: 0, cz: 0, w, d, floors, base, kind }];
    default:
      return [{ cx: 0, cz: 0, w, d, floors, base, kind }];
  }
}

// ---------------------------------------------------------------- bina üretici
type Put = (m: keyof ArchMaterials) => Buf;

export function buildBuildingsGeometry(blds: ArchBuilding[], lod: number, mats: ArchMaterials): THREE.Mesh[] {
  const bufs = new Map<keyof ArchMaterials, Buf>();
  const put: Put = (k) => {
    let b = bufs.get(k);
    if (!b) bufs.set(k, (b = new Buf()));
    return b;
  };
  const special: ArchBuilding[] = [];
  for (const b of blds) {
    try {
      if (b.kind === 'tower' && b.seed === FEATURE_TOWER_SEED) { special.push(b); continue; }
      emitBuilding(b, lod, put);
    } catch { /* tek bina hatası şehri düşürmesin */ }
  }
  const out: THREE.Mesh[] = [];
  for (const [k, buf] of bufs) {
    const g = buf.build();
    if (!g) continue;
    const m = new THREE.Mesh(g, mats[k]);
    m.castShadow = lod === 0; m.receiveShadow = true;
    m.matrixAutoUpdate = false;
    out.push(m);
  }
  for (const b of special) {
    try { for (const m of buildFeatureTower(b, lod, mats)) out.push(m); } catch { /* tek bina hatası şehri düşürmesin */ }
  }
  return out;
}

/** Özel kule: podyum + daralan gövde + taç kütlesi, dört yüzü cephe dokusuyla.
 *  Çarpışma ve LOD openworld'deki genel kutu mantığıyla aynı kalır. */
function buildFeatureTower(b: ArchBuilding, lod: number, mats: ArchMaterials): THREE.Mesh[] {
  const floorH = 3.7;
  const floors = b.floors ?? Math.max(1, Math.round(b.h / floorH));
  const podium = Math.min(3, Math.max(1, Math.round(floors * 0.16)));
  const F = new Frame(b);
  const tileH = 8 * floorH;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const rp: number[] = [], rn: number[] = [], ri: number[] = [];
  const wall = (a: V3, bb: V3, c: V3, d: V3, nL: V3, u0: number, u1: number, v0: number, v1: number) => {
    const base = pos.length / 3;
    const n = F.N(nL[0], nL[1], nL[2]);
    const q: [V3, number, number][] = [[a, u0, v0], [bb, u1, v0], [c, u1, v1], [d, u0, v1]];
    for (const [pt, uu, vv] of q) { pos.push(pt[0], pt[1], pt[2]); nor.push(n[0], n[1], n[2]); uv.push(uu, vv); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const walls = (w: number, d: number, y0: number, y1: number) => {
    const hw = w / 2, hd = d / 2;
    const P = (lx: number, y: number, lz: number) => F.W(lx, y, lz);
    const v0 = y0 / tileH, v1 = y1 / tileH;
    const un = Math.max(1, Math.round(w / 12)), ux = Math.max(1, Math.round(d / 12));
    wall(P(-hw, y0, hd), P(hw, y0, hd), P(hw, y1, hd), P(-hw, y1, hd), [0, 0, 1], 0, un, v0, v1);
    wall(P(hw, y0, -hd), P(-hw, y0, -hd), P(-hw, y1, -hd), P(hw, y1, -hd), [0, 0, -1], 0, un, v0, v1);
    wall(P(hw, y0, hd), P(hw, y0, -hd), P(hw, y1, -hd), P(hw, y1, hd), [1, 0, 0], 0, ux, v0, v1);
    wall(P(-hw, y0, -hd), P(-hw, y0, hd), P(-hw, y1, hd), P(-hw, y1, -hd), [-1, 0, 0], 0, ux, v0, v1);
  };
  const roof = (w: number, d: number, y: number) => {
    const hw = w / 2, hd = d / 2;
    const base = rp.length / 3;
    const n = F.N(0, 1, 0);
    for (const pt of [F.W(-hw, y, -hd), F.W(hw, y, -hd), F.W(hw, y, hd), F.W(-hw, y, hd)]) { rp.push(pt[0], pt[1], pt[2]); rn.push(n[0], n[1], n[2]); }
    ri.push(base, base + 2, base + 1, base, base + 3, base + 2);
  };
  const podH = podium * floorH;
  const crownFloors = floors > 16 ? Math.min(2, floors - podium - 1) : 0;
  const bodyFloors = Math.max(1, floors - podium - crownFloors);
  const shrink = 0.72, shrink2 = 0.58;
  const y0 = b.y0;
  const bodyY0 = y0 + podH;
  const bodyTop = bodyY0 + bodyFloors * floorH;
  const topY = bodyTop + crownFloors * floorH;
  // podyum (zemin eğimini kapatmak için 2.4 m aşağı taşar)
  walls(b.w * 1.06, b.d * 1.06, y0 - 2.4, bodyY0);
  roof(b.w * 1.06 + 0.24, b.d * 1.06 + 0.24, bodyY0 + 0.14);
  walls(b.w * shrink, b.d * shrink, bodyY0, bodyTop);
  if (crownFloors > 0) {
    roof(b.w * shrink + 0.24, b.d * shrink + 0.24, bodyTop + 0.14);
    walls(b.w * shrink2, b.d * shrink2, bodyTop, topY);
    roof(b.w * shrink2 + 0.24, b.d * shrink2 + 0.24, topY + 0.14);
  } else {
    roof(b.w * shrink + 0.24, b.d * shrink + 0.24, topY + 0.14);
  }
  const out: THREE.Mesh[] = [];
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  wg.setIndex(idx);
  wg.computeBoundingSphere();
  const wm = new THREE.Mesh(wg, mats.towerFacade);
  wm.castShadow = lod === 0; wm.receiveShadow = true; wm.matrixAutoUpdate = false;
  out.push(wm);
  const rg = new THREE.BufferGeometry();
  rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  rg.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3));
  rg.setIndex(ri);
  rg.computeBoundingSphere();
  const rm = new THREE.Mesh(rg, mats.towerRoof);
  rm.castShadow = lod === 0; rm.receiveShadow = true; rm.matrixAutoUpdate = false;
  out.push(rm);
  return out;
}

function emitBuilding(b: ArchBuilding, lod: number, put: Put) {
  const kind: ArchKind = b.kind ?? 'house';
  const floorH = kind === 'tower' ? 3.7 : kind === 'factory' || kind === 'warehouse' ? 7.2 : kind === 'shop' ? 4.3 : 3.05;
  const floors = b.floors ?? Math.max(1, Math.round(b.h / floorH));
  const rnd = rngOf(b.seed);
  const pal = paletteFor(b, rnd);
  const F = new Frame(b);
  const faceKind = wallTex(pal);
  const wallBuf = put(faceKind);
  const trimBuf = put('trim');
  const glassBuf = put('glass');
  const litBuf = put('lit');
  const shopBuf = put('shop');
  const W = wallBuf;
  const T = trimBuf;

  const wallCol = C(pal.wall, 0.94 + rnd() * 0.12);
  const trimCol = C(pal.trim);
  const roofCol = C(pal.roof);
  const darkCol = C(0x3a3d40);
  const mainFace = b.face ?? 1;

  const wings = planWings(b, kind, floors, floorH, rnd);

  for (let wi = 0; wi < wings.length; wi++) {
    const wg = wings[wi];
    const wk = wg.kind;
    const base = wg.base;
    const top = base + wg.floors * floorH;
    const hw = wg.w / 2, hd = wg.d / 2;
    const ox = wg.cx, oz = wg.cz;
    const faces = facesOf(wg.w, wg.d, kind === 'tower' ? 0 : mainFace);

    // Yerel kutu yardımcıları (kanat merkezine göre)
    const p = (lx: number, ly: number, lz: number) => F.W(ox + lx, ly, oz + lz);
    const nl = (lx: number, ly: number, lz: number) => F.N(lx, ly, lz);
    const box = (buf: Buf, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: V3) => {
      const x0 = ox + cx - sx / 2, x1 = ox + cx + sx / 2;
      const z0 = oz + cz - sz / 2, z1 = oz + cz + sz / 2;
      const y0 = cy - sy / 2, y1 = cy + sy / 2;
      buf.quad(p(x0, y1, z0), p(x1, y1, z0), p(x1, y1, z1), p(x0, y1, z1), nl(0, 1, 0), col);
      buf.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y0, z0), p(x0, y0, z0), nl(0, -1, 0), col);
      buf.quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), nl(0, 0, 1), col);
      buf.quad(p(x1, y0, z0), p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), nl(0, 0, -1), col);
      buf.quad(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), nl(1, 0, 0), col);
      buf.quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), nl(-1, 0, 0), col);
    };

    // ---- bodrum / taban: yamaca oturur (yalnız zemin seviyesindeki kanat)
    if (base <= b.y0 + 0.01) {
      const plinth = 2.6;
      box(W, 0, base - plinth / 2 + 0.4, 0, wg.w + 0.5, plinth, wg.d + 0.5, C(0x8c867c));
    }

    if (lod >= 2) {
      // Uzak LOD: kütle + çatı + düz pencere bantları
      box(W, 0, base + (top - base) / 2, 0, wg.w, top - base, wg.d, wallCol);
      for (const f of faces) {
        const bays = clamp(Math.round(f.len / 3.4), 1, 7);
        const bayW = (f.len - 1) / bays;
        for (let fl = 0; fl < wg.floors; fl++) {
          const yy = base + fl * floorH + floorH * 0.58;
          for (let i = 0; i < bays; i++) {
            const s = 0.5 + (i + 0.5) * bayW;
            const a = s - bayW * 0.3, bb = s + bayW * 0.3;
            const pt = (ss: number, yy2: number) => [f.ox + f.ax * ss + f.nx * 0.03, yy2, f.oz + f.az * ss + f.nz * 0.03] as V3;
            W.quad(p(pt(a, yy - floorH * 0.22)[0], pt(a, yy - floorH * 0.22)[1], pt(a, yy - floorH * 0.22)[2]),
              p(...pt(bb, yy - floorH * 0.22)), p(...pt(bb, yy + floorH * 0.22)), p(...pt(a, yy + floorH * 0.22)),
              nl(f.nx, 0, f.nz), C(0x27313a));
          }
        }
      }
      roofShape(W, T, p, nl, wg, top, kind, pal, roofCol, trimCol, lod, rnd, box);
      continue;
    }

    const lodFull = lod === 0;

    for (const f of faces) {
      facade(W, T, glassBuf, shopBuf, litBuf, p, nl, f, wg, base, floorH, wk, pal, wallCol, trimCol, darkCol, lodFull, f.main, rnd);
    }

    // ---- köşe pilastrları / kolonlar
    if (lodFull && (kind === 'tower' || kind === 'office' || kind === 'apartment')) {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        box(T, sx * (hw - 0.16), base + (top - base) / 2, sz * (hd - 0.16), 0.4, top - base, 0.4, trimCol);
      }
    }

    // ---- kat kornişleri: cepheye yatay döşeme izi
    if (lodFull && wg.floors > 2) {
      const step = wg.floors > 8 ? 3 : 1;
      for (let fl = step; fl < wg.floors; fl += step) {
        const yy = base + fl * floorH;
        box(T, 0, yy, 0, wg.w + 0.24, 0.16, wg.d + 0.24, trimCol);
      }
    }
    // ---- üst korniş
    if (wg.floors > 1) box(T, 0, top - 0.14, 0, wg.w + 0.3, 0.2, wg.d + 0.3, trimCol);

    roofShape(W, T, p, nl, wg, top, kind, pal, roofCol, trimCol, lod, rnd, box);

    // ---- giriş kapısı + sundurma (ana cephe)
    if (lodFull && f_mainDoor(kind) && wi === 0) {
      const f = faces.find((q) => q.main) ?? faces[0];
      const s = f.len * (0.35 + rnd() * 0.3);
      door(W, T, glassBuf, p, nl, f, s, base, trimCol, darkCol, kind);
    }

    // ---- bahçe çiti / havuz (ev, villa)
    if (wi === 0 && (kind === 'house' || kind === 'villa' || kind === 'duplex')) {
      garden(W, T, glassBuf, p, box, wg, base, kind, rnd);
    }
  }

  // gece yanan pencere camları
  if (lod >= 2) { /* uzakta ışık yok */ }
  void litBuf;
}

const f_mainDoor = (k: ArchKind) => k === 'house' || k === 'duplex' || k === 'villa' || k === 'apartment' || k === 'office' || k === 'hotel' || k === 'factory' || k === 'warehouse';

// ---------------------------------------------------------------- cephe
function facade(
  W: Buf, T: Buf, G: Buf, S: Buf, L: Buf,
  p: (lx: number, ly: number, lz: number) => V3, nl: (lx: number, ly: number, lz: number) => V3,
  f: Face, wg: Wing, base: number, floorH: number, kind: ArchKind, pal: Palette,
  wallCol: V3, trimCol: V3, darkCol: V3, full: boolean, main: boolean, rnd: () => number,
) {
  const put = (b: Buf, s0: number, s1: number, y0: number, y1: number, depth: number, col: V3) => {
    const q = (s: number, y: number): V3 => [f.ox + f.ax * s + f.nx * depth, y, f.oz + f.az * s + f.nz * depth];
    b.quad(p(...q(s0, y0)), p(...q(s1, y0)), p(...q(s1, y1)), p(...q(s0, y1)), nl(f.nx, 0, f.nz), col);
  };
  // Cephede (s,y) düzleminde kutu: derinlik boyunca
  const fbox = (b: Buf, s: number, y: number, depth: number, sLen: number, yLen: number, dLen: number, col: V3) => {
    const q = (ss: number, yy: number, dd: number): V3 => [f.ox + f.ax * ss + f.nx * dd, yy, f.oz + f.az * ss + f.nz * dd];
    const s0 = s - sLen / 2, s1 = s + sLen / 2, d0 = depth - dLen / 2, d1 = depth + dLen / 2;
    const y0 = y - yLen / 2, y1 = y + yLen / 2;
    b.quad(p(...q(s0, y1, d0)), p(...q(s1, y1, d0)), p(...q(s1, y1, d1)), p(...q(s0, y1, d1)), nl(0, 1, 0), col);
    b.quad(p(...q(s0, y0, d1)), p(...q(s1, y0, d1)), p(...q(s1, y0, d0)), p(...q(s0, y0, d0)), nl(0, -1, 0), col);
    b.quad(p(...q(s0, y0, d1)), p(...q(s1, y0, d1)), p(...q(s1, y1, d1)), p(...q(s0, y1, d1)), nl(f.nx, 0, f.nz), col);
    b.quad(p(...q(s1, y0, d0)), p(...q(s0, y0, d0)), p(...q(s0, y1, d0)), p(...q(s1, y1, d0)), nl(-f.nx, 0, -f.nz), col);
    b.quad(p(...q(s1, y0, d1)), p(...q(s1, y0, d0)), p(...q(s1, y1, d0)), p(...q(s1, y1, d1)), nl(f.ax, 0, f.az), col);
    b.quad(p(...q(s0, y0, d0)), p(...q(s0, y0, d1)), p(...q(s0, y1, d1)), p(...q(s0, y1, d0)), nl(-f.ax, 0, -f.az), col);
  };

  const len = f.len;
  const shopGround = kind === 'shop' || kind === 'office' || kind === 'hotel' || (kind === 'apartment' && main && rnd() < 0.35);
  const bays = clamp(Math.round(len / (kind === 'tower' ? 2.7 : kind === 'factory' || kind === 'warehouse' ? 4.2 : 3.15)), 1, 9);
  const margin = Math.min(0.9, len * 0.08);
  const bayW = (len - margin * 2) / bays;
  const winW = bayW * (kind === 'tower' ? 0.86 : kind === 'house' ? 0.46 : 0.56);
  const winH = floorH * (kind === 'tower' ? 0.72 : 0.46);
  const balconyKind = kind === 'apartment' || kind === 'hotel' || kind === 'villa' || kind === 'duplex';

  for (let fl = 0; fl < wg.floors; fl++) {
    const y0 = base + fl * floorH;
    const y1 = y0 + floorH;
    const isGround = fl === 0;

    // ---- zemin kat: vitrin (ticari)
    if (isGround && shopGround) {
      const gh = Math.min(floorH - 0.55, 3.1);
      put(W, 0, len, y0, y0 + 0.45, 0, darkCol);               // baza
      put(W, 0, len, y0 + gh, y1, 0, wallCol);                 // üst duvar
      // vitrin camı (sıcak iç mekân) + ara kayıtlar
      put(S, margin, len - margin, y0 + 0.45, y0 + gh, 0.05, wallCol);
      if (full) {
        for (let i = 0; i <= bays; i++) {
          const s = margin + i * bayW;
          fbox(T, s, y0 + (0.45 + gh) / 2, 0.1, 0.09, gh - 0.45, 0.12, C(0x2a2d30));
        }
        // tente (güneşlik)
        const s = len / 2;
        const yy = y0 + gh + 0.25;
        fbox(T, s, yy, 0.55, len - margin * 1.4, 0.12, 1.15, pal.accent === 0x9a5a3a ? C(0x9a4f36) : C(0x3f4a52));
        fbox(T, s, yy - 0.28, 0.98, len - margin * 1.4, 0.5, 0.06, C(0xb8b2a8));
        // tabela bandı
        fbox(W, s, y1 - 0.22, 0.16, Math.min(len * 0.55, 5.5), 0.34, 0.14, C(0x23262a));
      } else {
        put(S, margin, len - margin, y0 + 0.45, y0 + gh, 0.08, wallCol);
      }
      continue;
    }

    // ---- gökdelen: cam perde duvar (spandrel + cam bant + kayıtlar)
    if (kind === 'tower') {
      put(W, 0, len, y0, y0 + 0.36, 0, C(0x6d757d));
      fbox(T, len / 2, y0 + 0.46, 0.06, len, 0.2, 0.16, trimCol);
      const gy0 = y0 + 0.58, gy1 = y1 - 0.16;
      const qq = (s: number, y: number, dd: number): V3 => [f.ox + f.ax * s + f.nx * dd, y, f.oz + f.az * s + f.nz * dd];
      G.quad(p(...qq(0.02, gy0, -0.09)), p(...qq(len - 0.02, gy0, -0.09)), p(...qq(len - 0.02, gy1, -0.09)), p(...qq(0.02, gy1, -0.09)), nl(f.nx, 0, f.nz), wallCol);
      for (let i = 1; i < bays; i++) {
        const s = (i / bays) * len;
        fbox(T, s, (gy0 + gy1) / 2, 0.02, 0.11, gy1 - gy0, 0.16, C(0x39424a));
      }
      fbox(T, len / 2, gy1, 0.04, len, 0.12, 0.14, C(0x39424a));
      for (let i = 0; i < bays; i++) {
        if (rnd() > 0.45) continue;
        const s0 = (i / bays) * len + 0.35, s1 = ((i + 1) / bays) * len - 0.35;
        L.quad(p(...qq(s0, gy0 + 0.25, -0.055)), p(...qq(s1, gy0 + 0.25, -0.055)), p(...qq(s1, gy1 - 0.25, -0.055)), p(...qq(s0, gy1 - 0.25, -0.055)), nl(f.nx, 0, f.nz), C(0xffffff));
      }
      continue;
    }

    // ---- normal kat: gerçek girintili pencereler
    const sill = (floorH - winH) * 0.42;
    const wy0 = y0 + sill, wy1 = wy0 + winH;

    // kat arası döşeme bandı
    if (fl > 0) put(W, 0, len, y0 - 0.06, y0 + 0.1, 0, C(0xc9c5bc, 0.98));

    if (!full) {
      // orta LOD: düz duvar + gömme olmayan koyu cam
      put(W, 0, len, y0 + 0.1, y1, 0, wallCol);
      for (let i = 0; i < bays; i++) {
        const c = margin + (i + 0.5) * bayW;
        put(G, c - winW / 2, c + winW / 2, wy0, wy1, 0.03, wallCol);
        put(T, c - winW / 2 - 0.08, c + winW / 2 + 0.08, wy0 - 0.06, wy0 + 0.03, 0.12, trimCol);
      }
      continue;
    }

    // alt ve üst duvar şeritleri
    put(W, 0, len, y0 + 0.1, wy0, 0, wallCol);
    put(W, 0, len, wy1, y1, 0, wallCol);

    let cursor = 0;
    for (let i = 0; i < bays; i++) {
      const c = margin + (i + 0.5) * bayW;
      const a = c - winW / 2, bb = c + winW / 2;
      if (a > cursor) put(W, cursor, a, wy0, wy1, 0, wallCol);       // ayak (pier)
      cursor = bb;

      const recess = 0.24;
      const gd = -recess;
      const q = (s: number, y: number, dd: number): V3 => [f.ox + f.ax * s + f.nx * dd, y, f.oz + f.az * s + f.nz * dd];
      // kasnak (reveal)
      W.quad(p(...q(a, wy0, 0)), p(...q(a, wy0, gd)), p(...q(a, wy1, gd)), p(...q(a, wy1, 0)), nl(f.ax, 0, f.az), wallCol);
      W.quad(p(...q(bb, wy0, gd)), p(...q(bb, wy0, 0)), p(...q(bb, wy1, 0)), p(...q(bb, wy1, gd)), nl(-f.ax, 0, -f.az), wallCol);
      W.quad(p(...q(a, wy1, 0)), p(...q(bb, wy1, 0)), p(...q(bb, wy1, gd)), p(...q(a, wy1, gd)), nl(0, -1, 0), wallCol);
      W.quad(p(...q(a, wy0, gd)), p(...q(bb, wy0, gd)), p(...q(bb, wy0, 0)), p(...q(a, wy0, 0)), nl(0, 1, 0), trimCol);

      // cam
      G.quad(p(...q(a + 0.03, wy0 + 0.03, gd + 0.02)), p(...q(bb - 0.03, wy0 + 0.03, gd + 0.02)), p(...q(bb - 0.03, wy1 - 0.03, gd + 0.02)), p(...q(a + 0.03, wy1 - 0.03, gd + 0.02)), nl(f.nx, 0, f.nz), wallCol);

      // gece ışığı (bazı pencereler)
      if (rnd() < 0.34) {
        const lq = 0.06;
        L.quad(p(...q(a + lq, wy0 + lq, gd + 0.035)), p(...q(bb - lq, wy0 + lq, gd + 0.035)), p(...q(bb - lq, wy1 - lq, gd + 0.035)), p(...q(a + lq, wy1 - lq, gd + 0.035)), nl(f.nx, 0, f.nz), C(0xffffff));
      }

      // çerçeve (4 ince kayıt) + orta kayıt
      const fd = -0.06;
      const fw = 0.07;
      fbox(T, (a + bb) / 2, wy0 + fw / 2, fd, winW, fw * 1.6, 0.09, trimCol);
      fbox(T, (a + bb) / 2, wy1 - fw / 2, fd, winW, fw * 1.6, 0.09, trimCol);
      fbox(T, a + fw / 2, (wy0 + wy1) / 2, fd, fw, winH, 0.09, trimCol);
      fbox(T, bb - fw / 2, (wy0 + wy1) / 2, fd, fw, winH, 0.09, trimCol);
      if (winW > 1.4) fbox(T, (a + bb) / 2, (wy0 + wy1) / 2, fd, fw * 0.8, winH, 0.07, trimCol);

      // denizlik
      fbox(T, (a + bb) / 2, wy0 - 0.05, 0.09, winW + 0.24, 0.09, 0.24, trimCol);

      // balkon
      if (balconyKind && fl > 0 && fl < wg.floors - 1 && i % 2 === (main ? 0 : 1) && bayW > 2.1) {
        const bd = 0.62;
        const bw = Math.min(winW + 0.7, bayW - 0.15);
        // döşeme
        fbox(T, c, wy0 - 0.12, bd, bw, 0.18, 1.24, pal.glassy ? C(0xd8d8d4) : trimCol);
        // korkuluk
        if (pal.glassy) {
          fbox(G, c, wy0 + 0.5, bd + 0.52, bw, 1.02, 0.04, trimCol);
          fbox(T, c, wy0 + 1.02, bd + 0.52, bw, 0.07, 0.1, trimCol);
        } else {
          for (let r = 1; r <= 3; r++) fbox(T, c, wy0 + r * 0.3, bd + 0.56, bw, 0.05, 0.06, trimCol);
          for (const sx of [-1, 1]) fbox(T, c + sx * (bw / 2 - 0.05), wy0 + 0.6, bd + 0.56, 0.07, 1.1, 0.07, trimCol);
        }
        // balkon kapısı (cam)
        G.quad(p(...q(a + 0.02, wy0, gd + 0.01)), p(...q(bb - 0.02, wy0, gd + 0.01)), p(...q(bb - 0.02, wy1 - 0.02, gd + 0.01)), p(...q(a + 0.02, wy1 - 0.02, gd + 0.01)), nl(f.nx, 0, f.nz), wallCol);
      }
    }
    if (cursor < len) put(W, cursor, len, wy0, wy1, 0, wallCol);
  }

  // köşe pervazı (söve)
  if (full) {
    put(T, 0, 0.14, base, base + wg.floors * floorH, 0.06, trimCol);
    put(T, len - 0.14, len, base, base + wg.floors * floorH, 0.06, trimCol);
  }
}

// ---------------------------------------------------------------- kapı
function door(W: Buf, T: Buf, G: Buf, p: (a: number, b: number, c: number) => V3, nl: (a: number, b: number, c: number) => V3, f: Face, s: number, base: number, trimCol: V3, darkCol: V3, kind: ArchKind) {
  const q = (ss: number, yy: number, dd: number): V3 => [f.ox + f.ax * ss + f.nx * dd, yy, f.oz + f.az * ss + f.nz * dd];
  const wide = kind === 'warehouse' || kind === 'factory' ? 2.6 : 1.15;
  const h = kind === 'warehouse' || kind === 'factory' ? 3.4 : 2.15;
  const a = s - wide / 2, b = s + wide / 2;
  // giriş nişi
  W.quad(p(...q(a, base, 0)), p(...q(a, base, -0.3)), p(...q(a, base + h, -0.3)), p(...q(a, base + h, 0)), nl(f.ax, 0, f.az), darkCol);
  W.quad(p(...q(b, base, -0.3)), p(...q(b, base, 0)), p(...q(b, base + h, 0)), p(...q(b, base + h, -0.3)), nl(-f.ax, 0, -f.az), darkCol);
  W.quad(p(...q(a, base + h, 0)), p(...q(b, base + h, 0)), p(...q(b, base + h, -0.3)), p(...q(a, base + h, -0.3)), nl(0, -1, 0), darkCol);
  // kapı kanadı
  G.quad(p(...q(a + 0.05, base, -0.28)), p(...q(b - 0.05, base, -0.28)), p(...q(b - 0.05, base + h - 0.05, -0.28)), p(...q(a + 0.05, base + h - 0.05, -0.28)), nl(f.nx, 0, f.nz), darkCol);
  // çerçeve
  const fbox = (ss: number, yy: number, dd: number, sl: number, yl: number, dl: number) => {
    const s0 = ss - sl / 2, s1 = ss + sl / 2, d0 = dd - dl / 2, d1 = dd + dl / 2, y0 = yy - yl / 2, y1 = yy + yl / 2;
    T.quad(p(...q(s0, y1, d0)), p(...q(s1, y1, d0)), p(...q(s1, y1, d1)), p(...q(s0, y1, d1)), nl(0, 1, 0), trimCol);
    T.quad(p(...q(s0, y0, d1)), p(...q(s1, y0, d1)), p(...q(s1, y0, d0)), p(...q(s0, y0, d0)), nl(0, -1, 0), trimCol);
    T.quad(p(...q(s0, y0, d1)), p(...q(s1, y0, d1)), p(...q(s1, y1, d1)), p(...q(s0, y1, d1)), nl(f.nx, 0, f.nz), trimCol);
    T.quad(p(...q(s0, y0, d0)), p(...q(s0, y0, d1)), p(...q(s0, y1, d1)), p(...q(s0, y1, d0)), nl(-f.ax, 0, -f.az), trimCol);
    T.quad(p(...q(s1, y0, d1)), p(...q(s1, y0, d0)), p(...q(s1, y1, d0)), p(...q(s1, y1, d1)), nl(f.ax, 0, f.az), trimCol);
  };
  fbox(s, base + h + 0.06, 0.12, wide + 0.34, 0.14, 0.26);
  // sundurma
  fbox(s, base + h + 0.42, 0.62, wide + 1.2, 0.16, 1.3);
  // basamak
  fbox(s, base + 0.08, 0.35, wide + 0.9, 0.16, 0.9);
}

// ---------------------------------------------------------------- çatı
function roofShape(
  W: Buf, T: Buf, p: (a: number, b: number, c: number) => V3, nl: (a: number, b: number, c: number) => V3,
  wg: Wing, top: number, kind: ArchKind, pal: Palette, roofCol: V3, trimCol: V3, lod: number,
  rnd: () => number, box: (b: Buf, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: V3) => void,
) {
  const hw = wg.w / 2, hd = wg.d / 2;
  const style: RoofKind =
    kind === 'factory' || kind === 'warehouse' ? 'saw'
      : kind === 'house' ? (rnd() < 0.62 ? 'gable' : rnd() < 0.6 ? 'hip' : 'flat')
        : kind === 'duplex' ? (rnd() < 0.5 ? 'hip' : 'gable')
          // Villa: Akdeniz/modern karışık — beşik, kırma ve teras çatı.
          : kind === 'villa' ? (rnd() < 0.42 ? 'gable' : rnd() < 0.55 ? 'hip' : 'terrace')
            : kind === 'tower' ? 'flat'
              : rnd() < 0.16 ? 'hip' : 'flat';

  // Düz çatı levhası kiremit rengi olmaz: gri membran/çakıl rengi kullan.
  const flatCol = C(0x74777b);

  // düz levha (her zaman)
  if (style === 'flat' || style === 'terrace' || style === 'saw') {
    W.quad(p(-hw, top + 0.14, -hd), p(hw, top + 0.14, -hd), p(hw, top + 0.14, hd), p(-hw, top + 0.14, hd), nl(0, 1, 0), flatCol);
  }

  if (style === 'flat' || style === 'terrace') {
    // parapet
    const ph = style === 'terrace' ? 0.95 : 0.55;
    box(T, 0, top + ph / 2, hd - 0.09, wg.w, ph, 0.18, trimCol);
    box(T, 0, top + ph / 2, -hd + 0.09, wg.w, ph, 0.18, trimCol);
    box(T, hw - 0.09, top + ph / 2, 0, 0.18, ph, wg.d, trimCol);
    box(T, -hw + 0.09, top + ph / 2, 0, 0.18, ph, wg.d, trimCol);
    if (lod < 2) {
      if (style === 'terrace') {
        // teras korkuluğu + pergola (villa/otel terasları)
        for (let i = 1; i < 6; i++) {
          const s = -hw + (i / 6) * wg.w;
          box(T, s, top + 1.25, hd - 0.12, 0.05, 0.5, 0.05, trimCol);
        }
        box(T, 0, top + 1.55, hd - 0.12, wg.w - 0.2, 0.06, 0.06, trimCol);
        // gölgelik/pergola
        if (rnd() < 0.6) {
          for (let i = 0; i < 4; i++) box(T, -hw + 0.6 + i * ((wg.w - 1.2) / 3), top + 2.5, hd - 0.9, 0.1, 2.0, 0.1, trimCol);
          box(W, 0, top + 3.55, hd - 0.9, wg.w - 0.9, 0.1, 1.7, C(0x8a6a4a));
        }
      } else {
        // çatı ekipmanı: klima, merdiven evi, baca
        if (rnd() < 0.75) box(T, (rnd() - 0.5) * wg.w * 0.4, top + 0.62, (rnd() - 0.5) * wg.d * 0.4, 1.5, 0.9, 1.1, C(0xa8adb2));
        if (rnd() < 0.6) box(T, (rnd() - 0.5) * wg.w * 0.5, top + 1.0, (rnd() - 0.5) * wg.d * 0.5, 2.2, 1.9, 2.2, C(0xd6d2ca));
        if (rnd() < 0.4) box(T, (rnd() - 0.5) * wg.w * 0.6, top + 0.8, (rnd() - 0.5) * wg.d * 0.6, 0.4, 1.4, 0.4, C(0x8a7a6a));
      }
    }
  }

  if (style === 'gable' || style === 'hip') {
    const along = wg.w >= wg.d;
    const span = along ? wg.d : wg.w;       // eğim yönü
    const len = along ? wg.w : wg.d;
    const rise = span * (style === 'hip' ? 0.36 : 0.4);
    const ov = 0.4;
    const half = span / 2 + ov;
    const A = (u: number, y: number, v: number): V3 => (along ? p(u, y, v) : p(v, y, u));
    const n1 = along ? nl(0, span, half) : nl(half, span, 0);
    const n2 = along ? nl(0, span, -half) : nl(-half, span, 0);
    const eaveY = top + 0.02;
    if (style === 'gable') {
      W.quad(A(-len / 2 - ov, eaveY, -half), A(len / 2 + ov, eaveY, -half), A(len / 2 + ov, top + rise, 0), A(-len / 2 - ov, top + rise, 0), n1, roofCol);
      W.quad(A(-len / 2 - ov, eaveY, half), A(len / 2 + ov, eaveY, half), A(len / 2 + ov, top + rise, 0), A(-len / 2 - ov, top + rise, 0), n2, roofCol);
      // alınlık üçgenleri
      W.tri(A(-len / 2, top, -span / 2), A(-len / 2, top, span / 2), A(-len / 2, top + rise * (span / (span + ov * 2)), 0), along ? nl(-1, 0, 0) : nl(0, 0, -1), pal.wall === 0 ? trimCol : trimCol);
      W.tri(A(len / 2, top, span / 2), A(len / 2, top, -span / 2), A(len / 2, top + rise * (span / (span + ov * 2)), 0), along ? nl(1, 0, 0) : nl(0, 0, 1), trimCol);
      // mahya
      box(T, 0, top + rise + 0.04, 0, along ? len + ov * 2 : 0.16, 0.12, along ? 0.16 : len + ov * 2, roofCol);
    } else {
      const rl = len * 0.3;
      W.quad(A(-len / 2 - ov, eaveY, -half), A(len / 2 + ov, eaveY, -half), A(rl, top + rise, 0), A(-rl, top + rise, 0), n1, roofCol);
      W.quad(A(-len / 2 - ov, eaveY, half), A(len / 2 + ov, eaveY, half), A(rl, top + rise, 0), A(-rl, top + rise, 0), n2, roofCol);
      W.tri(A(-len / 2 - ov, eaveY, -half), A(-len / 2 - ov, eaveY, half), A(-rl, top + rise, 0), n1, roofCol);
      W.tri(A(len / 2 + ov, eaveY, half), A(len / 2 + ov, eaveY, -half), A(rl, top + rise, 0), n2, roofCol);
    }
    // saçak
    box(T, 0, eaveY - 0.07, along ? hd : 0, along ? wg.w + ov * 2 : 0.12, 0.14, along ? 0.12 : wg.d + ov * 2, trimCol);
  }

  if (style === 'saw') {
    const along = wg.w >= wg.d;
    const span = along ? wg.d : wg.w;
    const len = along ? wg.w : wg.d;
    const n = Math.max(2, Math.round(len / 6));
    const step = len / n;
    const rise = Math.min(2.4, span * 0.3);
    for (let i = 0; i < n; i++) {
      const u0 = -len / 2 + i * step, u1 = u0 + step;
      const A = (u: number, y: number, v: number): V3 => (along ? p(u, y, v) : p(v, y, u));
      // eğimli yüz + dikey cam (testere dişi)
      W.quad(A(u0, top + 0.1, -span / 2), A(u1, top + 0.1, -span / 2), A(u1, top + rise, span / 2), A(u0, top + rise, span / 2), nrm([0, 1, along ? -span : -span]), roofCol);
      W.quad(A(u1, top + 0.1, -span / 2), A(u1, top + 0.1, span / 2), A(u1, top + rise, span / 2), A(u1, top + rise, span / 2), along ? nl(1, 0, 0) : nl(0, 0, 1), C(0x6e7a80));
    }
  }

  // çatı anteni / baca
  if (lod < 2 && rnd() < 0.22) {
    box(T, (rnd() - 0.5) * wg.w * 0.5, top + 1.6, (rnd() - 0.5) * wg.d * 0.5, 0.08, 2.6, 0.08, C(0x777c80));
  }
}

// ---------------------------------------------------------------- bahçe
function garden(
  W: Buf, T: Buf, G: Buf, p: (a: number, b: number, c: number) => V3,
  box: (b: Buf, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, col: V3) => void,
  wg: Wing, base: number, kind: ArchKind, rnd: () => number,
) {
  const hw = wg.w / 2 + 1.7, hd = wg.d / 2 + 1.7;
  const back = wg.d / 2 + (kind === 'villa' ? 5.4 : 1.7);
  const hedge = C(0x4a6b3a);
  // çit: ön tarafta kapı boşluğu
  box(T, -hw + wg.w * 0.2, base + 0.42, hd, wg.w * 0.4, 0.85, 0.28, hedge);
  box(T, hw - wg.w * 0.2, base + 0.42, hd, wg.w * 0.4, 0.85, 0.28, hedge);
  box(T, 0, base + 0.42, -back, wg.w + 3.4, 0.85, 0.28, hedge);
  box(T, hw, base + 0.42, -(back - hd) / 2, 0.28, 0.85, back + hd, hedge);
  box(T, -hw, base + 0.42, -(back - hd) / 2, 0.28, 0.85, back + hd, hedge);
  // havuz (villa): arka bahçe
  if (kind === 'villa' && rnd() < 0.72) {
    const pz = -(wg.d / 2 + 3.0);
    const pw = Math.min(4.4, wg.w * 0.6), pd = 2.4;
    box(T, 0, base + 0.07, pz, pw + 1.4, 0.14, pd + 1.4, C(0xd8d2c6));
    box(T, 0, base + 0.14, pz, pw, 0.1, pd, C(0x2f9ec9));
    const y = base + 0.2;
    W.quad(p(-pw / 2, y, pz - pd / 2), p(pw / 2, y, pz - pd / 2), p(pw / 2, y, pz + pd / 2), p(-pw / 2, y, pz + pd / 2), [0, 1, 0], C(0x36b2dc));
    void G;
  }
}
