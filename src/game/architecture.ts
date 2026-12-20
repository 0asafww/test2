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
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchWall } from './terrainfx';
import { drawUniqueFacadeCell } from './facadeart';

export type ArchKind =
  | 'house' | 'duplex' | 'villa' | 'apartment' | 'tower'
  | 'shop' | 'office' | 'hotel' | 'factory' | 'warehouse';

export type RoofKind = 'flat' | 'gable' | 'hip' | 'saw' | 'terrace';

export interface ArchBuilding {
  x: number; z: number; w: number; d: number; h: number; ang: number; y0: number; seed: number;
  kind?: ArchKind; floors?: number; face?: number; district?: string;
  /** Bu binaya özel cephe atlası hücresi (yoksa tipin paylaşılan varyantı kullanılır). */
  facadeCell?: number;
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
  t.anisotropy = 8;
  return t;
}

function plasterTex() {
  return tex(256, 256, (g) => {
    g.fillStyle = '#d9d9d6'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const v = 196 + Math.floor(Math.random() * 56);
      g.fillStyle = `rgba(${v},${v},${v - 3},0.6)`;
      const sz = Math.random() < 0.15 ? 3 : 1.5;
      g.fillRect(Math.random() * 256, Math.random() * 256, sz, sz);
    }
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(140,138,132,${0.05 + Math.random() * 0.06})`;
      g.beginPath(); g.ellipse(Math.random() * 256, Math.random() * 256, 8 + Math.random() * 22, 6 + Math.random() * 16, Math.random() * 3, 0, 6.283); g.fill();
    }
    g.strokeStyle = 'rgba(120,120,118,0.2)'; g.lineWidth = 1.5;
    for (let y = 0; y < 256; y += 64) { g.beginPath(); g.moveTo(0, y); g.lineTo(256, y); g.stroke(); }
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

// ---------------------------------------------------------------- cephe atlası
// Paylaşılan tip hücreleri (10 tip × 12 = 120) + şehirdeki her bina için ayrı
// bir özel hücre. Tek atlas dokusu + tek materyal: chunk başına tek ek çizim
// çağrısı. Her gökdelen ve ev kendi rengi, düzeni ve pencereleriyle gelir.
const ARCH_KINDS: ArchKind[] = ['house', 'duplex', 'villa', 'apartment', 'tower', 'shop', 'office', 'hotel', 'factory', 'warehouse'];
const FACADE_VARIANTS = 12;
const BASE_FACADE_CELLS = ARCH_KINDS.length * FACADE_VARIANTS;
const ATLAS_COLS = 16, CELL = 96;
let atlasRows = 10;
const FACADE_BAY: Record<ArchKind, number> = { house: 3.0, duplex: 3.2, villa: 3.8, apartment: 3.4, tower: 3.0, shop: 4.2, office: 3.6, hotel: 3.3, factory: 5.0, warehouse: 5.4 };

interface FacadePal { h: number; s: number; l: number; glass: number; lit: number; trim: string }
const FACADE_PAL: Record<ArchKind, FacadePal> = {
  house: { h: 36, s: 34, l: 78, glass: 205, lit: 0.32, trim: '#f4efe4' },
  duplex: { h: 22, s: 28, l: 70, glass: 200, lit: 0.36, trim: '#e9e2d4' },
  villa: { h: 42, s: 36, l: 82, glass: 195, lit: 0.34, trim: '#f6f1e6' },
  apartment: { h: 30, s: 16, l: 70, glass: 208, lit: 0.42, trim: '#d8d2c6' },
  tower: { h: 210, s: 22, l: 42, glass: 205, lit: 0.5, trim: '#3a444e' },
  shop: { h: 18, s: 24, l: 60, glass: 200, lit: 0.85, trim: '#2c2a28' },
  office: { h: 205, s: 12, l: 62, glass: 198, lit: 0.46, trim: '#9aa2aa' },
  hotel: { h: 28, s: 30, l: 66, glass: 202, lit: 0.55, trim: '#e6dcc8' },
  factory: { h: 24, s: 14, l: 50, glass: 196, lit: 0.35, trim: '#555b60' },
  warehouse: { h: 210, s: 8, l: 52, glass: 198, lit: 0.28, trim: '#6e767e' },
};
const FACADE_ACCENTS = ['#9a4f36', '#2f6f8a', '#c79a3a', '#3f7a55', '#7a3f8a', '#2c3e50'];

function drawFacadeCell(g: CanvasRenderingContext2D, e: CanvasRenderingContext2D, kind: ArchKind, v: number, rnd: () => number) {
  const R = 128;
  const pal = FACADE_PAL[kind];
  const hue = (pal.h + (v - 5.5) * (kind === 'tower' || kind === 'office' ? 4 : 3.2) + 360) % 360;
  const sat = clamp(pal.s + (v % 3 - 1) * 5, 4, 60);
  const lig = clamp(pal.l + ((v * 7) % 5 - 2) * 3.2, 26, 90);
  const accent = FACADE_ACCENTS[v % FACADE_ACCENTS.length];
  const hsl = (hh: number, ss: number, ll: number) => `hsl(${hh} ${ss}% ${ll}%)`;

  // duvar zemini + doku
  const bg = g.createLinearGradient(0, 0, 0, R);
  bg.addColorStop(0, hsl(hue, sat, lig + 4)); bg.addColorStop(1, hsl(hue, sat, lig - 5));
  g.fillStyle = bg; g.fillRect(0, 0, R, R);
  for (let i = 0; i < 46; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '20,16,12'},${0.03 + rnd() * 0.05})`;
    g.fillRect(rnd() * R, rnd() * R, 2 + rnd() * 7, 1 + rnd() * 3);
  }
  // kat döşemesi (alt kenar) + gölge
  g.fillStyle = hsl(hue, sat * 0.7, lig - 18); g.fillRect(0, R - 11, R, 11);
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(0, R - 12, R, 2);
  g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 0, R, 2);

  let lit = false;
  const glass = (x: number, y: number, w: number, h: number, chance = pal.lit, glow = 1) => {
    const isLit = rnd() < chance;
    if (isLit) {
      lit = true;
      const gr = g.createLinearGradient(0, y, 0, y + h);
      if (glow > 1.4) { gr.addColorStop(0, '#fff2d0'); gr.addColorStop(0.55, '#f0c98e'); gr.addColorStop(1, '#b88650'); }
      else { gr.addColorStop(0, '#f6dfb2'); gr.addColorStop(0.55, '#dcb47a'); gr.addColorStop(1, '#8f6338'); }
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      // perde / iç siluet
      if (rnd() < 0.7) { g.fillStyle = 'rgba(60,38,20,0.32)'; g.fillRect(x, y, w * (0.15 + rnd() * 0.3), h); g.fillRect(x + w * (0.7 + rnd() * 0.25), y, w * 0.14, h); }
      if (rnd() < 0.5) { g.fillStyle = 'rgba(48,30,16,0.38)'; g.fillRect(x + w * (0.2 + rnd() * 0.45), y + h * 0.5, w * 0.18, h * 0.5); }
      e.fillStyle = rnd() < 0.4 ? '#ffe1ae' : '#ffc684'; e.fillRect(x, y, w, h);
      e.fillStyle = 'rgba(30,14,4,0.4)'; e.fillRect(x, y + h - 3, w, 3);
    } else {
      const gh = (pal.glass + (v - 5) * 3 + 360) % 360;
      const gr = g.createLinearGradient(0, y, 0, y + h);
      gr.addColorStop(0, hsl(gh, 42, 58 + (v % 3) * 4)); gr.addColorStop(0.5, hsl(gh, 38, 38)); gr.addColorStop(1, hsl(gh + 8, 34, 25));
      g.fillStyle = gr; g.fillRect(x, y, w, h);
      // gökyüzü yansıması
      g.fillStyle = 'rgba(215,235,250,0.20)';
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + w * 0.6, y); g.lineTo(x + w * 0.22, y + h); g.lineTo(x, y + h); g.closePath(); g.fill();
      g.fillStyle = 'rgba(10,18,26,0.28)'; g.fillRect(x, y, w, 2);
    }
    g.strokeStyle = 'rgba(18,22,26,0.8)'; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, w - 2, h - 2);
  };
  const balcony = (x: number, y: number, w: number, glassRail: boolean, plants: boolean) => {
    // döşeme
    const sl = g.createLinearGradient(0, y, 0, y + 9);
    sl.addColorStop(0, hsl(hue, 12, 86)); sl.addColorStop(1, hsl(hue, 12, 58));
    g.fillStyle = sl; g.fillRect(x - 3, y, w + 6, 9);
    g.fillStyle = 'rgba(20,14,8,0.4)'; g.fillRect(x - 3, y + 9, w + 6, 3);
    const ry = y - 26;
    if (glassRail) {
      const gr = g.createLinearGradient(0, ry, 0, y); gr.addColorStop(0, 'rgba(190,214,230,0.55)'); gr.addColorStop(1, 'rgba(150,178,198,0.85)');
      g.fillStyle = gr; g.fillRect(x, ry, w, 26);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + 3, ry + 3, w * 0.3, 4);
      g.fillStyle = pal.trim; g.fillRect(x - 1, ry - 2, w + 2, 3);
    } else {
      g.fillStyle = pal.trim; g.fillRect(x, ry, w, 3);
      for (let k = 0; k <= w; k += 8) { g.fillStyle = pal.trim; g.fillRect(x + k, ry, 2, 26); }
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y - 4, w, 4);
    }
    if (plants) {
      for (let k = 0; k < 3; k++) {
        const bx = x + 6 + rnd() * (w - 12), by = ry + 4 - rnd() * 8;
        g.fillStyle = '#4a382c'; g.fillRect(bx - 5, y - 12, 10, 8);
        for (let j = 0; j < 7; j++) { g.fillStyle = ['#3f6b3a', '#4f7d45', '#2f5530', '#6a9a52'][Math.floor(rnd() * 4)]; g.beginPath(); g.arc(bx + (rnd() - 0.5) * 16, by + (rnd() - 0.5) * 9, 3 + rnd() * 3.5, 0, 6.2832); g.fill(); }
      }
    }
  };

  if (kind === 'tower') {
    // tam cam perde: 3 düşey panel + spandrel + düşey güneş kırıcı
    g.fillStyle = hsl(hue, 18, 22); g.fillRect(0, 0, R, R);
    g.fillStyle = '#5b6a74'; g.fillRect(0, R - 20, R, 20); g.fillStyle = 'rgba(255,255,255,0.25)'; g.fillRect(0, R - 21, R, 2);
    const mull = [0, 42, 85, 128];
    for (let k = 0; k < 3; k++) glass(mull[k] + 3, 8, mull[k + 1] - mull[k] - 6, R - 34, pal.lit * (0.7 + rnd() * 0.6), 1.2);
    g.fillStyle = hsl(hue, 20, 20); g.fillRect(0, 0, R, 7);
    for (const mx of [41, 84]) { g.fillStyle = pal.trim; g.fillRect(mx, 0, 3, R); g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(mx, 0, 1, R); }
    if (v % 3 === 0) { g.fillStyle = 'rgba(200,225,240,0.28)'; g.beginPath(); g.moveTo(6, 8); g.lineTo(40, 8); g.lineTo(18, R - 22); g.lineTo(6, R - 22); g.closePath(); g.fill(); }
    else if (v % 3 === 1) { g.fillStyle = accent; g.globalAlpha = 0.5; g.fillRect(0, 52, R, 4); g.globalAlpha = 1; }
    else { g.fillStyle = 'rgba(255,255,255,0.12)'; for (let k = 0; k < 4; k++) g.fillRect(0, 14 + k * 26, R, 1); }
  } else if (kind === 'office') {
    // yatay pencere kuşağı + beton düşey akslar
    glass(8, 22, 112, 64, pal.lit * (0.7 + rnd() * 0.6));
    for (let x = 8 + 28; x < 120; x += 28) { g.fillStyle = pal.trim; g.fillRect(x - 1, 22, 3, 64); }
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(8, 50, 112, 2);
    if (v % 2) { g.fillStyle = hsl(hue, sat, lig - 10); g.fillRect(0, 16, 6, 80); g.fillRect(122, 16, 6, 80); }
    g.fillStyle = hsl(hue + 8, sat + 6, lig - 4); g.fillRect(8, 92, 112, 14);
    g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(8, 92, 112, 2);
    if (v % 4 === 0) { g.fillStyle = accent; g.fillRect(0, 0, R, 5); }
  } else if (kind === 'apartment') {
    glass(24, 26, 80, 62, pal.lit * (0.7 + rnd() * 0.7));
    g.fillStyle = pal.trim; g.fillRect(22, 24, 84, 3); g.fillRect(22, 27, 3, 61); g.fillRect(103, 27, 3, 61);
    g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(64, 26, 2, 62);
    balcony(18, 94, 92, v % 2 === 0, rnd() < 0.75);
    if (rnd() < 0.5) { g.fillStyle = '#c9ced2'; g.fillRect(4, 72, 14, 16); g.fillStyle = '#7a8086'; for (let k = 0; k < 3; k++) g.fillRect(6, 75 + k * 4, 10, 2); }
    if (v % 3 === 2) { g.fillStyle = accent; g.fillRect(0, 0, R, 4); }
  } else if (kind === 'hotel') {
    const aw = accent;
    g.fillStyle = hsl(hue, sat, lig - 8); g.fillRect(0, 0, R, 8);
    glass(16, 22, 96, 60, pal.lit * (0.8 + rnd() * 0.5), 1.6);
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(62, 22, 3, 60);
    g.fillStyle = pal.trim; g.fillRect(14, 20, 100, 3); g.fillRect(14, 82, 100, 4);
    // fransız balkon + tenteli gölgelik
    for (let k = 0; k <= 92; k += 9) { g.fillStyle = '#2b2f34'; g.fillRect(18 + k, 82, 2, 24); }
    g.fillStyle = '#2b2f34'; g.fillRect(16, 82, 96, 3); g.fillRect(16, 102, 96, 3);
    g.fillStyle = aw; g.beginPath(); g.moveTo(22, 88); g.lineTo(78, 88); g.lineTo(90, 78); g.lineTo(34, 78); g.closePath(); g.fill();
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(34, 78, 56, 2);
    if (v % 3 === 0) balcony(12, 108, 104, true, true);
  } else if (kind === 'duplex') {
    // iki tonlu cephe + ahşap balkon
    g.fillStyle = hsl(hue + 14, sat + 8, lig - 10); g.fillRect(0, 0, R, 56);
    glass(28, 20, 72, 58, pal.lit * (0.7 + rnd() * 0.6));
    g.fillStyle = '#3a2a1e'; g.fillRect(60, 20, 3, 58); g.fillRect(26, 18, 76, 3);
    // ahşap kafes balkon
    const x0 = 14, w = 100, y = 84;
    g.fillStyle = '#8a5a36'; g.fillRect(x0, y, w, 6); g.fillStyle = '#b78556'; g.fillRect(x0, y, w, 2);
    for (let k = 0; k <= w; k += 7) { g.fillStyle = k % 14 ? '#7a4c2c' : '#9a6a40'; g.fillRect(x0 + k, y + 6, 3, 24); }
    g.fillStyle = '#8a5a36'; g.fillRect(x0, y + 28, w, 4);
    for (let k = 0; k < 2; k++) { g.fillStyle = '#4a382c'; g.fillRect(x0 + 10 + k * 70, y - 8, 12, 9); g.fillStyle = '#4f7d45'; g.beginPath(); g.arc(x0 + 16 + k * 70, y - 12, 7, 0, 6.2832); g.fill(); }
  } else if (kind === 'villa') {
    // sıvalı/taş villa: büyük pencere, kepenk, çardak veya havuz mozaiği
    if (v % 3 === 0) { for (let yy = 8; yy < R; yy += 16) { g.strokeStyle = 'rgba(80,66,50,0.14)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, yy); g.lineTo(R, yy); g.stroke(); } }
    const wx = 26, wy = 24, ww = 76, wh = 66;
    glass(wx, wy, ww, wh, pal.lit * (0.6 + rnd() * 0.7), 1.5);
    g.fillStyle = pal.trim; g.fillRect(wx - 4, wy - 4, ww + 8, 4); g.fillRect(wx - 4, wy + wh, ww + 8, 4);
    g.fillStyle = '#2f4a3a'; g.fillRect(wx - 15, wy, 11, wh); g.fillRect(wx + ww + 4, wy, 11, wh);
    for (let k = 2; k < wh; k += 6) { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(wx - 15, wy + k, 11, 2); g.fillRect(wx + ww + 4, wy + k, 11, 2); }
    g.fillStyle = '#6b4a32'; g.fillRect(wx, wy + wh, ww, 6);
    for (let k = 0; k < 9; k++) { g.fillStyle = ['#e0556a', '#f2c14e', '#e8e0d0', '#d05a8a'][k % 4]; g.beginPath(); g.arc(wx + 4 + k * 8.5, wy + wh - 2 - (k % 2) * 4, 3, 0, 6.2832); g.fill(); }
    if (v % 2 === 0) { g.fillStyle = '#3a9fc4'; g.fillRect(0, 108, R, 20); g.fillStyle = 'rgba(255,255,255,0.35)'; for (let k = 0; k < 7; k++) g.fillRect(k * 20 + (v % 5), 112, 8, 1); g.fillStyle = '#e6e0d2'; g.fillRect(0, 104, R, 4); }
    else { g.fillStyle = '#8a5a36'; for (let k = 0; k < 7; k++) g.fillRect(8 + k * 18, 96, 4, 26); g.fillStyle = '#8a5a36'; g.fillRect(6, 94, 120, 4); }
  } else if (kind === 'house') {
    // dış cephe kaplaması + kepenkli pencere + çiçeklik
    if (v % 2 === 0) { for (let yy = 10; yy < R; yy += 11) { g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, yy, R, 2); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, yy + 2, R, 1); } }
    const wx = 34, wy = 30, ww = 60, wh = 56;
    glass(wx, wy, ww, wh, pal.lit * (0.6 + rnd() * 0.7));
    g.fillStyle = pal.trim; g.fillRect(wx - 3, wy - 4, ww + 6, 4); g.fillRect(wx - 3, wy + wh, ww + 6, 4);
    g.fillStyle = accent; g.fillRect(wx - 14, wy, 10, wh); g.fillRect(wx + ww + 4, wy, 10, wh);
    for (let k = 3; k < wh; k += 5) { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(wx - 14, wy + k, 10, 2); g.fillRect(wx + ww + 4, wy + k, 10, 2); }
    g.fillStyle = '#6b4a32'; g.fillRect(wx - 2, wy + wh + 4, ww + 4, 7);
    for (let k = 0; k < 7; k++) { g.fillStyle = ['#e0556a', '#f2c14e', '#6a9a52', '#d05a8a'][k % 4]; g.beginPath(); g.arc(wx + 4 + k * 9, wy + wh + 3 - (k % 2) * 3, 3.2, 0, 6.2832); g.fill(); }
  } else if (kind === 'shop') {
    // vitrin + tente + tabela bandı
    g.fillStyle = hsl(hue, sat * 0.5, 20); g.fillRect(0, 0, R, R);
    g.fillStyle = accent; g.fillRect(0, 6, R, 20);
    for (let k = 0; k < 8; k += 2) { g.fillStyle = 'rgba(255,255,255,0.72)'; g.fillRect(k * 16 + 1, 6, 16, 20); }
    g.fillStyle = '#1c1e22'; g.fillRect(0, 28, R, 16);
    g.fillStyle = '#ffe2a0'; g.fillRect(12, 33, 104 - (v % 3) * 12, 5);
    // vitrin
    const gr = g.createLinearGradient(0, 46, 0, 112); gr.addColorStop(0, '#ffe7b4'); gr.addColorStop(0.5, '#e8b878'); gr.addColorStop(1, '#8a5c32');
    g.fillStyle = gr; g.fillRect(6, 48, 116, 62);
    for (let k = 0; k < 5; k++) { g.fillStyle = ['#a34a3a', '#3f7a55', '#c7a03a', '#4a6a9a', '#7a3f8a'][(k + v) % 5]; g.globalAlpha = 0.55; g.fillRect(12 + k * 22, 72 + (k % 2) * 8, 14, 34 - (k % 2) * 8); }
    g.globalAlpha = 1;
    e.fillStyle = '#ffd292'; e.fillRect(6, 48, 116, 62); e.fillStyle = 'rgba(70,34,10,0.42)'; for (let k = 0; k < 5; k++) e.fillRect(12 + k * 22, 72 + (k % 2) * 8, 14, 34);
    g.fillStyle = '#23262a'; g.fillRect(62, 48, 4, 62); g.fillRect(4, 46, 120, 4); g.fillRect(4, 108, 120, 4); g.fillRect(4, 46, 4, 64); g.fillRect(120, 46, 4, 64);
    if (v % 3 === 1) { glass(94, 54, 24, 54, 0.1); g.fillStyle = '#2b2f34'; g.fillRect(104, 80, 3, 12); }
    // kaldırım ışığı
    g.fillStyle = 'rgba(255,214,150,0.25)'; g.fillRect(0, 110, R, 8);
  } else if (kind === 'factory') {
    // oluklu sac + endüstriyel çok kanatlı pencere
    for (let x = 0; x < R; x += 8) { g.fillStyle = 'rgba(0,0,0,0.13)'; g.fillRect(x, 0, 2, R); g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(x + 2, 0, 1, R); }
    g.fillStyle = '#3d444a'; g.fillRect(0, 0, R, 9); g.fillStyle = accent; g.fillRect(0, 9, R, 3);
    glass(8, 20, 112, 58, pal.lit * (0.6 + rnd() * 0.7));
    for (let k = 1; k < 4; k++) { g.fillStyle = '#2b3136'; g.fillRect(8 + k * 28 - 1, 20, 3, 58); }
    g.fillStyle = '#2b3136'; g.fillRect(8, 47, 112, 3);
    g.fillStyle = hsl(hue, 14, lig - 16); g.fillRect(0, 84, R, 32);
    g.fillStyle = '#1f2428'; g.fillRect(14, 86, 100, 34);
    for (let k = 0; k < 6; k++) { g.fillStyle = '#3b4248'; g.fillRect(18 + k * 16, 90, 14, 3); }
    g.fillStyle = '#e2b23a'; g.fillRect(10, 60, 4, 12);
  } else {
    // depo: metal panel, yüksek küçük pencereler, kepenk
    for (let x = 0; x < R; x += 16) { g.fillStyle = 'rgba(0,0,0,0.15)'; g.fillRect(x, 0, 2, R); g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(x + 2, 0, 2, R); }
    g.fillStyle = hsl(hue + 6, 12, 30); g.fillRect(0, 0, R, 12);
    for (let k = 0; k < 3; k++) glass(16 + k * 36, 20, 28, 22, pal.lit * 0.55);
    g.fillStyle = accent; g.fillRect(0, 48, R, 5);
    const dx = 30 + (v % 3) * 6;
    g.fillStyle = '#4c555c'; g.fillRect(dx, 62, 68, 62);
    for (let yy = 66; yy < 122; yy += 7) { g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(dx + 2, yy, 64, 2); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(dx + 2, yy + 2, 64, 2); }
    g.fillStyle = '#20252a'; g.fillRect(dx - 3, 59, 74, 4);
    if (v % 4 === 0) { g.fillStyle = '#e8c23a'; for (let k = 0; k < 8; k++) { g.beginPath(); g.moveTo(k * 16, 52); g.lineTo(k * 16 + 8, 44); g.lineTo(k * 16 + 16, 52); g.closePath(); g.fill(); } }
  }
  void lit;
  // ince dış çerçeve: komşu hücrelerle dikiş izi
  g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 2; g.strokeRect(0, 0, R, R);
}

function facadeAtlasTex(blds: ArchBuilding[]): [THREE.CanvasTexture, THREE.CanvasTexture] {
  // Her binaya özel hücre: facadeCell verilmemişse sırayla ata.
  const uniq = new Map<number, ArchBuilding>();
  let maxCell = BASE_FACADE_CELLS - 1;
  let next = BASE_FACADE_CELLS;
  for (const b of blds) {
    if (b.facadeCell == null) b.facadeCell = next++;
    else next = Math.max(next, b.facadeCell + 1);
    uniq.set(b.facadeCell, b);
    maxCell = Math.max(maxCell, b.facadeCell);
  }
  const total = Math.max(BASE_FACADE_CELLS, maxCell + 1);
  atlasRows = Math.ceil(total / ATLAS_COLS);
  const c = document.createElement('canvas'); c.width = ATLAS_COLS * CELL; c.height = atlasRows * CELL;
  const ce = document.createElement('canvas'); ce.width = c.width; ce.height = c.height;
  const g = c.getContext('2d')!, e = ce.getContext('2d')!;
  e.fillStyle = '#000'; e.fillRect(0, 0, ce.width, ce.height);
  const k = CELL / 128;
  for (let row = 0; row < atlasRows; row++) for (let col = 0; col < ATLAS_COLS; col++) {
    const idx = row * ATLAS_COLS + col;
    const ox = col * CELL, oy = row * CELL;
    g.save(); e.save();
    g.beginPath(); g.rect(ox, oy, CELL, CELL); g.clip();
    e.beginPath(); e.rect(ox, oy, CELL, CELL); e.clip();
    g.translate(ox, oy); g.scale(k, k); e.translate(ox, oy); e.scale(k, k);
    if (idx < BASE_FACADE_CELLS) {
      const kr = Math.floor(idx / FACADE_VARIANTS), kv = idx % FACADE_VARIANTS;
      drawFacadeCell(g, e, ARCH_KINDS[kr], kv, rngOf(90210 + kr * 131 + kv * 977));
    } else {
      const b = uniq.get(idx);
      if (b) drawUniqueFacadeCell(g, e, b.kind ?? 'house', rngOf(((b.seed ^ 0x9e3779b1) + idx * 7919) | 0));
      else drawFacadeCell(g, e, 'house', idx % FACADE_VARIANTS, rngOf(7000 + idx * 31));
    }
    g.restore(); e.restore();
  }
  const mk = (cv: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
    return t;
  };
  return [mk(c), mk(ce)];
}

/** Cephe atlasından hücre UV'si: (row, col) hücrenin içinde yerel (lu, lv). */
function atlasUV(row: number, col: number, lu: number, lv: number): [number, number] {
  const eps = 0.35 / CELL;
  const u = (col + clamp(lu, eps, 1 - eps)) / ATLAS_COLS;
  const v = (atlasRows - 1 - row + clamp(lv, eps, 1 - eps)) / atlasRows;
  return [u, v];
}

/** Hücre numarasını atlas ızgarasındaki (satır, sütun) çiftine çevirir. */
function cellAt(cell: number): [number, number] { return [Math.floor(cell / ATLAS_COLS), cell % ATLAS_COLS]; }

interface SkinAcc { p: number[]; n: number[]; uv: number[]; i: number[] }

/** Dört duvarı, kat × aks başına atlas hücresiyle kaplar. */
function addFacadeSkin(b: ArchBuilding, acc: SkinAcc, cellOverride?: number) {
  const kind: ArchKind = b.kind ?? 'house';
  const floorH = kind === 'tower' ? 3.7 : kind === 'factory' || kind === 'warehouse' ? 7.2 : kind === 'shop' ? 4.3 : 3.05;
  const floors = b.floors ?? Math.max(1, Math.round(b.h / floorH));
  const rnd = rngOf(b.seed);
  paletteFor(b, rnd);
  const wings = planWings(b, kind, floors, floorH, rnd);
  let cell: number;
  if (cellOverride != null) cell = cellOverride;
  else if (b.facadeCell != null) cell = b.facadeCell;
  else cell = Math.max(0, ARCH_KINDS.indexOf(kind)) * FACADE_VARIANTS + Math.floor(rngOf((b.seed ^ 0x51ed) + 17)() * FACADE_VARIANTS) % FACADE_VARIANTS;
  const [row, col] = cellAt(cell);
  const F = new Frame(b);
  const off = 0.07;
  for (const wg of wings) {
    const faces = facesOf(wg.w, wg.d, kind === 'tower' ? 0 : (b.face ?? 1));
    const base = wg.base;
    for (const f of faces) {
      const bays = clamp(Math.round(f.len / FACADE_BAY[kind]), 1, 14);
      const bw = f.len / bays;
      for (let fl = 0; fl < wg.floors; fl++) {
        const y0 = base + fl * floorH, y1 = y0 + floorH;
        for (let k = 0; k < bays; k++) {
          const s0 = k * bw, s1 = s0 + bw;
          const P = (s: number, y: number): V3 => F.W(wg.cx + f.ox + f.ax * s + f.nx * off, y, wg.cz + f.oz + f.az * s + f.nz * off);
          const N = F.N(f.nx, 0, f.nz);
          const pts = [P(s0, y0), P(s1, y0), P(s1, y1), P(s0, y1)];
          const luv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
          const baseIdx = acc.p.length / 3;
          for (let q = 0; q < 4; q++) {
            acc.p.push(pts[q][0], pts[q][1], pts[q][2]); acc.n.push(N[0], N[1], N[2]);
            const [uu, vv] = atlasUV(row, col, luv[q][0], luv[q][1]); acc.uv.push(uu, vv);
          }
          acc.i.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
        }
      }
    }
  }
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
  /** Tüm bina tipleri için 120 hücrelik cephe atlası (10 tip × 12 varyant). */
  facadeAtlas: THREE.MeshStandardMaterial;
}

export function createArchMaterials(blds: ArchBuilding[] = []): ArchMaterials {
  const mk = (map: THREE.Texture, rough: number, metal = 0) =>
    new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: rough, metalness: metal });
  const plaster = mk(plasterTex(), 0.86);
  const brick = mk(brickTex(), 0.92);
  const stone = mk(stoneTex(), 0.9);
  const trim = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.22 });
  for (const m of [plaster, brick, stone, trim]) patchWall(m);
  const glass = new THREE.MeshStandardMaterial({ color: 0x8a99a2, roughness: 0.09, metalness: 0.55, envMapIntensity: 1.25 });
  const lit = new THREE.MeshStandardMaterial({ color: 0x121417, emissive: 0xffcf92, emissiveIntensity: 0, roughness: 0.5 });
  const shop = new THREE.MeshStandardMaterial({ color: 0x2b2320, emissive: 0xffc47a, emissiveIntensity: 0.5, roughness: 0.38, metalness: 0.1 });
  const [towerMap, towerEm] = towerFacadeTex();
  const towerFacade = new THREE.MeshStandardMaterial({ map: towerMap, emissiveMap: towerEm, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.52, metalness: 0.16, envMapIntensity: 0.9 });
  const towerRoof = new THREE.MeshStandardMaterial({ color: 0x565b62, roughness: 0.9, metalness: 0.08, side: THREE.DoubleSide });
  const [atlasMap, atlasEm] = facadeAtlasTex(blds);
  const facadeAtlas = new THREE.MeshStandardMaterial({ map: atlasMap, emissiveMap: atlasEm, emissive: 0xffffff, emissiveIntensity: 0, roughness: 0.64, metalness: 0.1, envMapIntensity: 0.75 });
  return { plaster, brick, stone, trim, glass, lit, shop, towerFacade, towerRoof, facadeAtlas };
}

export function disposeGroup(g: THREE.Group) {
  g.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.geometry) m.geometry.dispose();
  });
}

/** Statik birleştirme ızgarası (m): dünya uzayı chunk boyu. Tek dev mesh yerine
 *  her chunk kendi sınır küresine sahip olur; kamera frustum'u ekran dışındaki
 *  chunk'ları tek seferde eler (çizim çağrısı ve üçgen yükü düşer). */
export const STATIC_CHUNK = 96;
const _mc = new THREE.Vector3();
const _mMul = new THREE.Matrix4();

export interface MergeStaticOpts {
  /** Chunk kenarı (m). 0 = uzamsal bölme yok (iç mekân gibi tek oda). */
  chunk?: number;
  /** Bu nesneyi ve alt ağacını atla (iç mekân grubu, dinamik parça, iskeletli model). */
  skip?: (o: THREE.Object3D) => boolean;
  /** Kaynak mesh'lerin artık kimsenin kullanmadığı geometrilerini serbest bırak. */
  disposeSrc?: boolean;
}

/** Statik mesh'leri materyal + öznitelik düzeni + uzamsal chunk başına tek
 *  geometride birleştirir. Görünüm değişmez; kaynak mesh'ler (ve boşalan ara
 *  gruplar) kaldırılır. `userData.dyn` / `userData.sharedGeo` işaretli parçalar
 *  korunur (paylaşılan GLB geometrisi serbest bırakılmaz). */
export function mergeStaticChunked(root: THREE.Object3D, opts: MergeStaticOpts = {}): number {
  const chunk = opts.chunk ?? STATIC_CHUNK;
  const disposeSrc = opts.disposeSrc !== false;
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(root.matrixWorld).invert();
  interface Grp { mat: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[]; src: THREE.Mesh[] }
  const buckets = new Map<string, Grp>();
  const refs = new Map<THREE.BufferGeometry, number>();
  const keep = new Set<THREE.BufferGeometry>();
  const srcGeo = new Map<THREE.Mesh, THREE.BufferGeometry>();
  const visit = (o: THREE.Object3D, shared: boolean) => {
    if (opts.skip?.(o) || o.userData?.dyn) return;
    const sh = shared || !!o.userData?.sharedGeo;
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      if ((m as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh || Array.isArray(m.material)) return;
      const mat = m.material as THREE.Material | undefined;
      const geo = m.geometry as THREE.BufferGeometry | undefined;
      if (!mat || !geo || !geo.getAttribute('position') || mat.transparent) return;
      refs.set(geo, (refs.get(geo) ?? 0) + 1);
      if (sh) keep.add(geo);
      const bb = geo.boundingBox ?? (geo.computeBoundingBox(), geo.boundingBox!);
      _mc.set((bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2).applyMatrix4(m.matrixWorld).applyMatrix4(inv);
      const ck = chunk > 0 ? `${Math.floor(_mc.x / chunk)}|${Math.floor(_mc.z / chunk)}` : '0';
      const sig = Object.keys(geo.attributes).sort().join(',') + (geo.index ? ':i' : ':n');
      const key = `${ck}|${mat.uuid}|${sig}|${m.castShadow ? 1 : 0}${m.receiveShadow ? 1 : 0}`;
      let gr = buckets.get(key);
      if (!gr) buckets.set(key, (gr = { mat, cast: m.castShadow, receive: m.receiveShadow, geos: [], src: [] }));
      gr.geos.push(geo.clone().applyMatrix4(_mMul.multiplyMatrices(inv, m.matrixWorld)));
      gr.src.push(m); srcGeo.set(m, geo);
      return;
    }
    if ((o as THREE.Light).isLight || (o as unknown as { isSprite?: boolean }).isSprite) return;
    for (const c of o.children) visit(c, sh);
  };
  for (const c of root.children) visit(c, false);
  let made = 0;
  for (const gr of buckets.values()) {
    if (gr.geos.length < 2) { for (const g of gr.geos) g.dispose(); continue; }
    const merged = mergeGeometries(gr.geos, false);
    for (const g of gr.geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    for (const m of gr.src) {
      const p = m.parent;
      p?.remove(m);
      const geo = srcGeo.get(m);
      if (geo) {
        const n = (refs.get(geo) ?? 1) - 1;
        refs.set(geo, n);
        if (n <= 0 && disposeSrc && !keep.has(geo)) geo.dispose();
      }
      // boş kalan ara grupları temizle (kök kalır)
      let q: THREE.Object3D | null = p;
      while (q && q !== root && q.children.length === 0 && q.type === 'Group') { const up = q.parent; up?.remove(q); q = up; }
    }
    const mesh = new THREE.Mesh(merged, gr.mat);
    mesh.castShadow = gr.cast; mesh.receiveShadow = gr.receive; mesh.matrixAutoUpdate = false;
    root.add(mesh); made++;
  }
  return made;
}

export function setArchRich(m: ArchMaterials, on: boolean) {
  const k: [THREE.MeshStandardMaterial, number][] = [[m.plaster, 0.5], [m.brick, 1.4], [m.stone, 1.2]];
  for (const [x, s] of k) {
    const want = on ? x.map : null;
    if (x.bumpMap === want) continue;
    x.bumpMap = want; x.bumpScale = s; x.needsUpdate = true;
  }
}

export function disposeArchMaterials(m: ArchMaterials) {
  for (const x of [m.plaster, m.brick, m.stone, m.trim, m.glass, m.lit, m.shop, m.towerFacade, m.towerRoof, m.facadeAtlas]) {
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
  const skin: SkinAcc = { p: [], n: [], uv: [], i: [] };
  for (const b of blds) {
    try {
      if (b.kind === 'tower' && b.seed === FEATURE_TOWER_SEED) { special.push(b); continue; }
      emitBuilding(b, lod, put);
      // Yakın ve orta LOD: her binanın kendi özel cephe dokusu (pencere, balkon, kepenk, tenteyi de çizer).
      if (lod <= 1) addFacadeSkin(b, skin);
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
  if (skin.i.length) {
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(skin.p, 3));
    sg.setAttribute('normal', new THREE.Float32BufferAttribute(skin.n, 3));
    sg.setAttribute('uv', new THREE.Float32BufferAttribute(skin.uv, 2));
    sg.setIndex(skin.i);
    sg.computeBoundingSphere();
    const sm = new THREE.Mesh(sg, mats.facadeAtlas);
    sm.castShadow = false; sm.receiveShadow = true; sm.matrixAutoUpdate = false;
    out.push(sm);
  }
  for (const b of special) {
    try { for (const m of buildFeatureTower(b, lod, mats)) out.push(m); } catch { /* tek bina hatası şehri düşürmesin */ }
  }
  return out;
}

// ---------------------------------------------------------------- hizmet binaları
export type CivicKind = 'police' | 'hospital' | 'bank' | 'gun' | 'clothes' | 'garage' | 'club'
  | 'firestation' | 'restaurant' | 'market' | 'barber' | 'gym' | 'pizzeria'
  | 'cityhall' | 'school' | 'mall' | 'busstation' | 'tow';
export interface CivicExteriorSpec {
  kind: CivicKind; x: number; z: number; w: number; d: number; h: number; ang: number; y0: number;
  title: string; sub?: string; color: number;
}
const CIVIC_STYLE: Record<CivicKind, { row: number; col: number; sign: string; accent: string; glow: number; facade: ArchKind }> = {
  police: { row: 6, col: 10, sign: 'NEON POLİS MERKEZİ', accent: '#2f7bff', glow: 0x3a8bff, facade: 'office' },
  hospital: { row: 6, col: 11, sign: 'NEON DEVLET HASTANESİ', accent: '#ff3b52', glow: 0xff4050, facade: 'hotel' },
  bank: { row: 6, col: 9, sign: 'NEON BANK', accent: '#d8b45a', glow: 0xffcf6a, facade: 'office' },
  gun: { row: 5, col: 8, sign: 'SİLAH & MÜHİMMAT', accent: '#ff9f43', glow: 0xffa040, facade: 'shop' },
  clothes: { row: 5, col: 7, sign: 'MODA BUTİK', accent: '#ff5fa8', glow: 0xff5fa8, facade: 'shop' },
  garage: { row: 9, col: 5, sign: 'NEON GARAJ', accent: '#ffd23f', glow: 0xffd040, facade: 'factory' },
  club: { row: 5, col: 6, sign: 'NEON CLUB', accent: '#ff3fa4', glow: 0xff3fa4, facade: 'shop' },
  firestation: { row: 6, col: 8, sign: 'NEON İTFAİYE', accent: '#ff5a3a', glow: 0xff5a30, facade: 'factory' },
  restaurant: { row: 5, col: 5, sign: 'RISTORANTE COSTA', accent: '#ffb070', glow: 0xffa050, facade: 'shop' },
  market: { row: 5, col: 4, sign: 'NEON MARKET', accent: '#5ef2a5', glow: 0x50ffb0, facade: 'shop' },
  barber: { row: 5, col: 3, sign: 'BERBER SALİH', accent: '#9ec7ff', glow: 0x8ec0ff, facade: 'shop' },
  gym: { row: 5, col: 2, sign: 'IRON COAST GYM', accent: '#ffcf6a', glow: 0xffc050, facade: 'shop' },
  pizzeria: { row: 5, col: 1, sign: 'PIZZA NAPOLI', accent: '#ffb347', glow: 0xffa030, facade: 'shop' },
  cityhall: { row: 6, col: 7, sign: 'NEON BELEDİYESİ', accent: '#ffd88a', glow: 0xffd070, facade: 'office' },
  school: { row: 6, col: 6, sign: 'NEON İLKÖĞRETİM OKULU', accent: '#ffd23f', glow: 0xffc840, facade: 'apartment' },
  mall: { row: 6, col: 5, sign: 'COAST PLAZA', accent: '#7dd3fc', glow: 0x70c8ff, facade: 'apartment' },
  busstation: { row: 6, col: 4, sign: 'NEON OTOGAR', accent: '#38e8ff', glow: 0x30d8ff, facade: 'office' },
  tow: { row: 9, col: 4, sign: 'KIYI ÇEKİCİ', accent: '#ffd23f', glow: 0xffc030, facade: 'factory' },
};

/** Hizmet binası dış cephesi: cephe atlası + tabela + giriş sundurması + çatı.
 *  Collider'ı çağıran taraf ekler; iç mekâna giriş kapıdaki halkadan olur. */
/** Hizmet binası dış cephe parçaları: aynı renk/parametreli materyaller paylaşılır.
 *  Böylece bütün dış cepheler materyal başına tek geometride birleştirilebilir (çizim çağrısı düşer). */
const extStdCache = new Map<string, THREE.MeshStandardMaterial>();
function extStd(c: number, rough = 0.65, metal = 0.15, emissive?: number, ei = 0) {
  const key = `${c}|${rough}|${metal}|${emissive ?? -1}|${ei}`;
  let m = extStdCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
    if (emissive !== undefined) { m.emissive.setHex(emissive); m.emissiveIntensity = ei; }
    extStdCache.set(key, m);
  }
  return m;
}
const extBasicCache = new Map<string, THREE.MeshBasicMaterial>();
function extBasic(c: number, mul = 1) {
  const key = `${c}|${mul}`;
  let m = extBasicCache.get(key);
  if (!m) { m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(mul), toneMapped: false }); extBasicCache.set(key, m); }
  return m;
}

export function buildCivicExterior(spec: CivicExteriorSpec, mats: ArchMaterials): THREE.Group {
  const { w, d, h, y0 } = spec;
  const st = CIVIC_STYLE[spec.kind];
  const floorH = 3.4;
  const floors = Math.max(1, Math.round(h / floorH));
  const top = y0 + floors * floorH;
  const G = new THREE.Group();
  G.position.set(spec.x, 0, spec.z); G.rotation.y = spec.ang;
  // Cephe atlası ile dört duvar: yapı tipine uygun mimari (dükkân/ofis/otel/fabrika)
  // ve her binaya konuma bağlı farklı varyant → iki hizmet binası aynı cepheyle görünmez.
  const acc: SkinAcc = { p: [], n: [], uv: [], i: [] };
  const hsh = Math.abs((Math.floor(spec.x * 31) * 73856093) ^ (Math.floor(spec.z * 31) * 19349663) ^ (st.row * 83492791 + st.col * 297121507)) % FACADE_VARIANTS;
  const cell = ARCH_KINDS.indexOf(st.facade) * FACADE_VARIANTS + hsh;
  addFacadeSkin({ x: 0, z: 0, w, d, h, ang: 0, y0, seed: 4400 + st.row * 97 + st.col * 13 + hsh * 7, kind: st.facade, floors, face: 1 }, acc, cell);
  // atlas hücre yüksekliğini bina kat yüksekliğine ölçekle; zemin katı zemine oturt
  const ky = floorH / 3.05;
  for (let k = 1; k < acc.p.length; k += 3) { const dy = acc.p[k] - y0; acc.p[k] = y0 + (dy < 0.01 ? -0.6 : dy * ky); }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(acc.p, 3));
  wg.setAttribute('normal', new THREE.Float32BufferAttribute(acc.n, 3));
  wg.setAttribute('uv', new THREE.Float32BufferAttribute(acc.uv, 2));
  wg.setIndex(acc.i); wg.computeBoundingSphere();
  const walls = new THREE.Mesh(wg, mats.facadeAtlas); walls.receiveShadow = true; walls.castShadow = false; G.add(walls);
  // Taş kaide (doku + kabartma): bina zeminine gerçek malzeme dokusu katar.
  {
    const pg = new THREE.BoxGeometry(w + 0.18, 1.15, d + 0.18);
    const uv = pg.getAttribute('uv');
    const us = Math.max(w, d) / 5.5;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * us, uv.getY(i) * 0.85);
    const tint = new THREE.Color(0xffffff).lerp(new THREE.Color(spec.color), 0.16);
    const n = pg.getAttribute('position').count, ca = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { ca[i * 3] = tint.r; ca[i * 3 + 1] = tint.g; ca[i * 3 + 2] = tint.b; }
    pg.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    const plinth = new THREE.Mesh(pg, mats.stone);
    plinth.position.set(0, y0 + 0.575, 0); plinth.receiveShadow = true; plinth.castShadow = false; G.add(plinth);
  }
  // çatı + korkuluk + renkli bant
  const roof = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.35, d + 0.5), mats.towerRoof);
  roof.position.y = top + 0.16; roof.receiveShadow = true; G.add(roof);
  const bandMat = extStd(spec.color, 0.5, 0.25);
  const band = new THREE.Mesh(new THREE.BoxGeometry(w + 0.14, 0.32, 0.16), bandMat); band.position.set(0, y0 + floorH - 0.16, d / 2 + 0.1); G.add(band);
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.5, 0.55, 0.22), extStd(0xb9bec4, 0.7, 0.22)); parapet.position.set(0, top + 0.6, d / 2); G.add(parapet);
  // giriş: koyu cam kapı, söveler, sundurma, basamak
  const dark = extStd(0x18232e, 0.25, 0.55, 0x2a1c0c, 0.25);
  const frame = extStd(0x9aa3ac, 0.4, 0.6);
  const doorW = 3.0, doorH = 2.75, dz = d / 2 + 0.14;
  const door = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, 0.16), dark); door.position.set(0, y0 + doorH / 2, dz); G.add(door);
  for (const sx of [-1, 1]) { const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.22, doorH + 0.2, 0.3), frame); jamb.position.set(sx * (doorW / 2 + 0.1), y0 + doorH / 2, dz); G.add(jamb); }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.45, 0.24, 0.32), frame); lintel.position.set(0, y0 + doorH + 0.1, dz); G.add(lintel);
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(Math.min(w - 1.5, 8.5), 0.22, 2.2), bandMat); canopy.position.set(0, y0 + doorH + 0.55, dz + 1.0); canopy.castShadow = true; G.add(canopy);
  const step = new THREE.Mesh(new THREE.BoxGeometry(doorW + 1.8, 0.16, 1.1), extStd(0x565b62, 0.9, 0.08)); step.position.set(0, y0 + 0.08, dz + 0.45); G.add(step);
  // tabela: koyu pano + parlak yazı (gece de okunur)
  const st2 = document.createElement('canvas'); st2.width = 1024; st2.height = 160;
  const sg = st2.getContext('2d')!;
  sg.fillStyle = '#0d1219'; sg.fillRect(0, 0, 1024, 160);
  sg.fillStyle = st.accent; sg.fillRect(0, 0, 1024, 10); sg.fillRect(0, 150, 1024, 10);
  let fs = 86; sg.font = `bold ${fs}px system-ui, sans-serif`; while (sg.measureText(st.sign).width > 940 && fs > 30) { fs -= 4; sg.font = `bold ${fs}px system-ui, sans-serif`; }
  sg.textAlign = 'center'; sg.textBaseline = 'middle'; sg.fillStyle = '#f4f7fb'; sg.fillText(st.sign, 512, 78); if (sg.measureText(st.sign).width > 850) { /* sığdır */ }
  sg.shadowColor = st.accent; sg.shadowBlur = 14; sg.fillText(st.sign, 512, 78);
  const stx = new THREE.CanvasTexture(st2); stx.colorSpace = THREE.SRGBColorSpace; stx.anisotropy = 4;
  const signMat = new THREE.MeshBasicMaterial({ map: stx, toneMapped: false });
  const signW = Math.min(w - 1.2, 10.5);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, signW * 160 / 1024), signMat);
  sign.position.set(0, y0 + floorH + 0.8, d / 2 + 0.24); G.add(sign);
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(signW + 0.3, signW * 160 / 1024 + 0.3, 0.18), extStd(0x141a22, 0.6, 0.3));
  signBack.position.set(0, y0 + floorH + 0.8, d / 2 + 0.13); G.add(signBack);
  // renkli LED şerit (gece parlar)
  const ledMat = extBasic(st.glow, 1.8);
  const led = new THREE.Mesh(new THREE.BoxGeometry(w - 0.8, 0.12, 0.12), ledMat); led.position.set(0, top - 0.12, d / 2 + 0.14); G.add(led);
  // tipin simgesi: çatıda ışıklı işaret
  const emblemMat = extBasic(st.glow, 2.0);
  if (spec.kind === 'police') {
    for (const [sx, cc] of [[-0.55, 0xff3040], [0.55, 0x3060ff]] as [number, number][]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.34, 0.36), extBasic(cc));
      bar.position.set(sx, y0 + floorH + 1.55, d / 2 + 0.2); G.add(bar);
    }
    const base = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.16, 0.5), frame); base.position.set(0, y0 + floorH + 1.32, d / 2 + 0.2); G.add(base);
  } else if (spec.kind === 'hospital') {
    const a = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.3, 0.2), emblemMat); a.position.set(0, y0 + floorH + 1.6, d / 2 + 0.2); G.add(a);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.0, 0.2), emblemMat); b.position.set(0, y0 + floorH + 1.6, d / 2 + 0.2); G.add(b);
  } else {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.22, 0.22), emblemMat); bar.position.set(0, y0 + floorH + 1.5, d / 2 + 0.2); G.add(bar);
  }
  // çatı kliması / su deposu
  const box2 = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.3, 2.0), extStd(0x565b62, 0.9, 0.08)); box2.position.set(w * 0.24, top + 0.95, -d * 0.16); G.add(box2);

  // ---- yapı tipine özgü mimari: her bina aynı kutunun farklı adı değil.
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; G.add(m); return m;
  };
  const paint = (c: number, rough = 0.65, metal = 0.15) => extStd(c, rough, metal);
  const glassM = extStd(0x8fc4e8, 0.12, 0.55, 0x1a3048, 0.35);
  const white = paint(0xe8ecef, 0.7, 0.05), steel = paint(0x9aa3ac, 0.4, 0.6), darkM = paint(0x1c232c, 0.5, 0.3);
  const frontZ = d / 2;
  if (spec.kind === 'firestation') {
    // Üç büyük kepenkli araç çıkışı, hortum kulesi ve kırmızı şerit.
    const red = paint(0xb3261e, 0.55, 0.2);
    for (let i = -1; i <= 1; i++) {
      const bx = i * (w * 0.27);
      add(new THREE.BoxGeometry(w * 0.22, floorH * 0.82, 0.18), paint(0xd8dde2, 0.5, 0.35), bx, y0 + floorH * 0.42, frontZ + 0.16);
      for (let k = 0; k < 5; k++) add(new THREE.BoxGeometry(w * 0.22, 0.05, 0.2), paint(0x9aa3ac, 0.5, 0.4), bx, y0 + 0.5 + k * 0.55, frontZ + 0.2);
      add(new THREE.BoxGeometry(w * 0.24, 0.22, 0.3), red, bx, y0 + floorH * 0.86, frontZ + 0.2);
    }
    add(new THREE.BoxGeometry(3.2, floorH * 1.9, 3.2), paint(0xc9c2b6, 0.8, 0.05), w * 0.36, y0 + floorH * 0.95, -d * 0.18);
    add(new THREE.BoxGeometry(3.6, 0.3, 3.6), red, w * 0.36, y0 + floorH * 1.92, -d * 0.18);
    add(new THREE.BoxGeometry(w + 0.3, 0.35, 0.3), red, 0, y0 + floorH * 2 + 0.1, frontZ + 0.12);
  } else if (spec.kind === 'hospital') {
    // Acil servis sundurması, kırmızı haç ve ambulans girişi.
    const redM = extBasic(0xff3048);
    add(new THREE.BoxGeometry(1.1, 0.34, 0.24), redM, -w * 0.28, y0 + floorH + 1.9, frontZ + 0.22);
    add(new THREE.BoxGeometry(0.34, 1.1, 0.24), redM, -w * 0.28, y0 + floorH + 1.9, frontZ + 0.22);
    add(new THREE.BoxGeometry(7.5, 0.28, 4.2), white, w * 0.26, y0 + 3.35, frontZ + 2.0);
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(0.22, 3.3, 0.22), steel, w * 0.26 + sx * 3.4, y0 + 1.65, frontZ + 3.8);
    add(new THREE.BoxGeometry(5.4, 2.5, 0.16), glassM, w * 0.26, y0 + 1.35, frontZ + 0.16);
    add(new THREE.BoxGeometry(7.8, 0.3, 0.3), paint(0xd94a57, 0.5, 0.2), w * 0.26, y0 + 3.62, frontZ + 4.0);
  } else if (spec.kind === 'police') {
    // Güvenlik bariyerleri, mavi şerit, bayrak direği ve ışıklı tepe.
    const blue = paint(0x1f4f9a, 0.5, 0.25);
    add(new THREE.BoxGeometry(w + 0.2, 0.42, 0.24), blue, 0, y0 + floorH * 2 - 0.2, frontZ + 0.14);
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(0.28, 1.1, 0.28), steel, sx * (doorW / 2 + 1.4), y0 + 0.55, frontZ + 1.8);
      add(new THREE.BoxGeometry(0.28, 1.1, 0.28), steel, sx * (doorW / 2 + 3.2), y0 + 0.55, frontZ + 1.8);
      add(new THREE.BoxGeometry(2.2, 0.12, 0.12), paint(0xd8b23a, 0.5, 0.3), sx * (doorW / 2 + 2.3), y0 + 0.95, frontZ + 1.8);
    }
    add(new THREE.CylinderGeometry(0.06, 0.08, 7.5, 8), steel, -w * 0.42, y0 + 3.75, frontZ + 2.2);
    add(new THREE.BoxGeometry(1.8, 1.1, 0.06), paint(0x2f6bbf, 0.7, 0.05), -w * 0.42 + 0.95, y0 + 6.9, frontZ + 2.2);
  } else if (spec.kind === 'cityhall') {
    // Sütunlu portik, alınlık ve saat kulesi.
    const stone = paint(0xd8cdb8, 0.85, 0.05);
    for (let i = -3; i <= 3; i++) add(new THREE.CylinderGeometry(0.32, 0.38, floorH * 1.25, 10), stone, i * 1.55, y0 + floorH * 0.62, frontZ + 1.5);
    add(new THREE.BoxGeometry(w * 0.62, 0.55, 3.4), stone, 0, y0 + floorH * 1.28, frontZ + 1.5);
    add(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6).rotateZ(Math.PI / 2), stone, 0, y0 + floorH * 1.28 + 0.35, frontZ + 1.5);
    add(new THREE.BoxGeometry(4.2, 5.0, 4.2), stone, 0, top + 2.5, -d * 0.1);
    add(new THREE.CylinderGeometry(1.25, 1.25, 0.2, 20).rotateX(Math.PI / 2), paint(0xf4f1e6, 0.5, 0.1), 0, top + 4.2, -d * 0.1 + 2.15);
    add(new THREE.BoxGeometry(4.8, 0.4, 4.8), paint(0x8a7a5a, 0.7, 0.1), 0, top + 5.15, -d * 0.1);
  } else if (spec.kind === 'school') {
    // Alçak geniş okul, bayrak direği, büyük saat ve giriş merdiveni.
    add(new THREE.BoxGeometry(w * 0.36, floorH * 0.95, 2.2), paint(0xe0c08a, 0.8, 0.05), 0, y0 + floorH * 0.48, frontZ + 1.0);
    add(new THREE.CylinderGeometry(1.0, 1.0, 0.18, 20).rotateX(Math.PI / 2), white, 0, y0 + floorH + 0.75, frontZ + 2.15);
    add(new THREE.CylinderGeometry(0.07, 0.09, 8.5, 8), steel, -w * 0.36, y0 + 4.25, frontZ + 2.6);
    add(new THREE.BoxGeometry(1.7, 1.05, 0.06), paint(0xd94a57, 0.7, 0.05), -w * 0.36 + 0.9, y0 + 7.7, frontZ + 2.6);
    for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(2.4, 1.5, 0.14), glassM, i * 3.1, y0 + 1.55, frontZ + 0.16);
  } else if (spec.kind === 'mall') {
    // Cam giriş atriyumu, çatı ışıklığı ve büyük totem tabela.
    add(new THREE.BoxGeometry(w * 0.34, floorH * 2.2, 2.6), glassM, 0, y0 + floorH * 1.1, frontZ + 0.9);
    add(new THREE.BoxGeometry(w * 0.38, 0.4, 3.0), paint(0x3a4a5a, 0.5, 0.4), 0, y0 + floorH * 2.24, frontZ + 0.9);
    for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(0.22, floorH * 2.2, 0.22), steel, i * w * 0.075, y0 + floorH * 1.1, frontZ + 2.25);
    add(new THREE.BoxGeometry(w * 0.5, 0.35, d * 0.42), paint(0x9fb8c8, 0.3, 0.4), 0, top + 0.35, -d * 0.1);
    add(new THREE.BoxGeometry(1.4, 6.5, 0.5), paint(0x2a3440, 0.5, 0.3), -w * 0.42, y0 + 3.25, frontZ + 4.2);
    add(new THREE.BoxGeometry(1.1, 2.4, 0.1), extBasic(0x7dd3fc), -w * 0.42, y0 + 5.2, frontZ + 4.47);
  } else if (spec.kind === 'busstation') {
    // Uzun peron kanopisi, otobüs körüklü kapılar ve sefer panosu.
    add(new THREE.BoxGeometry(w * 0.92, 0.3, 5.2), paint(0x2f6a8a, 0.5, 0.3), 0, y0 + 4.1, frontZ + 2.4);
    for (let i = -3; i <= 3; i++) add(new THREE.BoxGeometry(0.26, 4.1, 0.26), steel, i * w * 0.13, y0 + 2.05, frontZ + 4.6);
    for (let i = -2; i <= 2; i++) add(new THREE.BoxGeometry(2.6, 2.5, 0.16), glassM, i * w * 0.17, y0 + 1.3, frontZ + 0.16);
    add(new THREE.BoxGeometry(3.6, 2.2, 0.16), darkM, w * 0.34, y0 + 2.0, frontZ + 0.2);
    add(new THREE.BoxGeometry(3.2, 1.8, 0.06), extBasic(0x38e8ff), w * 0.34, y0 + 2.0, frontZ + 0.3);
  } else if (spec.kind === 'garage' || spec.kind === 'tow') {
    // İki kepenkli tamir körüğü, lastik yığını ve çekici vinci.
    for (const sx of [-1, 1]) {
      add(new THREE.BoxGeometry(w * 0.3, floorH * 0.86, 0.18), paint(0x4a5560, 0.55, 0.35), sx * w * 0.24, y0 + floorH * 0.43, frontZ + 0.16);
      for (let k = 0; k < 4; k++) add(new THREE.BoxGeometry(w * 0.3, 0.05, 0.2), paint(0x2a3038, 0.6, 0.3), sx * w * 0.24, y0 + 0.6 + k * 0.6, frontZ + 0.2);
    }
    for (let k = 0; k < 3; k++) add(new THREE.TorusGeometry(0.42, 0.16, 8, 14), paint(0x1a1c20, 0.9, 0.05), w * 0.42, y0 + 0.42 + k * 0.3, frontZ + 1.6);
    if (spec.kind === 'tow') {
      add(new THREE.BoxGeometry(0.26, 5.2, 0.26), paint(0xd8a020, 0.5, 0.35), -w * 0.36, y0 + 2.6, frontZ + 2.2);
      add(new THREE.BoxGeometry(3.4, 0.24, 0.24), paint(0xd8a020, 0.5, 0.35), -w * 0.36 + 1.5, y0 + 5.1, frontZ + 2.2);
      add(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6), steel, -w * 0.36 + 3.0, y0 + 3.9, frontZ + 2.2);
    }
  } else if (spec.kind === 'restaurant' || spec.kind === 'market' || spec.kind === 'barber' || spec.kind === 'gym' || spec.kind === 'pizzeria') {
    // Dükkân cephesi: tente, vitrin bandı ve tipin kendi rengi.
    const awn = paint(spec.color, 0.75, 0.05);
    add(new THREE.BoxGeometry(w * 0.82, 0.22, 2.4), awn, 0, y0 + 3.05, frontZ + 1.05).rotation.x = 0.16;
    add(new THREE.BoxGeometry(w * 0.72, 1.9, 0.14), glassM, 0, y0 + 1.55, frontZ + 0.16);
    for (let i = -3; i <= 3; i++) add(new THREE.BoxGeometry(0.12, 1.9, 0.18), white, i * w * 0.1, y0 + 1.55, frontZ + 0.2);
    if (spec.kind === 'barber') {
      add(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 10), extBasic(0x4a8cff), -w * 0.42, y0 + 2.2, frontZ + 0.3);
      add(new THREE.CylinderGeometry(0.16, 0.16, 1.1, 10), extBasic(0xff4a5a), -w * 0.42, y0 + 2.2, frontZ + 0.3).position.y = y0 + 2.2;
    }
    if (spec.kind === 'pizzeria') add(new THREE.BoxGeometry(2.2, 0.9, 0.5), paint(0x8a3a28, 0.6, 0.1), w * 0.32, y0 + 2.6, frontZ + 0.5);
  }
  return G;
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
      door(W, T, glassBuf, p, nl, f, s, base, trimCol, darkCol, kind, 0.13);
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
function door(W: Buf, T: Buf, G: Buf, p: (a: number, b: number, c: number) => V3, nl: (a: number, b: number, c: number) => V3, f: Face, s: number, base: number, trimCol: V3, darkCol: V3, kind: ArchKind, shift = 0) {
  const q = (ss: number, yy: number, dd: number): V3 => [f.ox + f.ax * ss + f.nx * (dd + shift), yy, f.oz + f.az * ss + f.nz * (dd + shift)];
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
