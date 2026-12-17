// Kafe/restoran, berber, market ve banka: yalnız ışınlayan nokta değil,
// şehirdeki gerçek binalar. Tabela, vitrin, caddeye bakan kapı, otopark veya
// servis girişi, harita işaretçisi (binanın kapısında) ve iç mekâna giriş
// (Venues/Cafe) aynı binadan gelir; her işletmenin tek mekânı vardır.
import * as THREE from 'three';
import type { Game } from './Game';
import { BIZ, type BizId } from './worldmap';
import { CAFE, VENUES, groundHeight, type VenueId } from './physics';

type C3 = [number, number, number];
const rgbCache = new Map<number, C3>();
const lin = (hex: number): C3 => {
  let c = rgbCache.get(hex);
  if (!c) { const k = new THREE.Color(hex); c = [k.r, k.g, k.b]; rgbCache.set(hex, c); }
  return c;
};
const shade = (a: readonly number[], k: number): C3 => [a[0] * k, a[1] * k, a[2] * k];

export interface BizSpec {
  id: BizId;
  /** Girilen iç mekân: banka/restoran/berber/market Venues, kafe Cafe. */
  venue: VenueId | 'cafe';
  /** Cephe tabelası: ad ve renkler. */
  name: string; bg: string; fg: string;
  /** Harita işaretçisi: etiket, renk, simge. */
  label: string; color: string; icon: string;
  w: number; d: number; h: number; fore: number;
  base: number; upper: number; trim: number; roof: number; accent: number; glow: number;
  doorLx: number; doorW: number;
  /** Tente rengi (yoksa null) ve saçak rengi. */
  awning: number | null; edge: number;
  terrace: boolean;
  park: { x0: number; bays: number; bayW: number }[];
  service: 'left' | 'right';
  pole: boolean; portico: boolean; loading: boolean;
}

// Ölçüler ön yüzey (yerel z=0) ve yoldan uzağa (yerel +z) göre; ön saha
// `fore` metre caddeye doğru uzanır (otopark / servis girişi / teras).
export const BIZ_SPECS: Record<BizId, BizSpec> = {
  cafe: {
    id: 'cafe', venue: 'cafe', name: 'CAFÉ LUNA', bg: '#3a2418', fg: '#ffd9a0',
    label: 'Café Luna · kafeye gir', color: '#ffd9a0', icon: '☕',
    w: 13.5, d: 9.0, h: 5.0, fore: 5.6,
    base: 0x7a4a32, upper: 0xf0e4cc, trim: 0xd9c4a2, roof: 0x3a2a22, accent: 0xb85a3a, glow: 0xffd9a0,
    doorLx: 2.2, doorW: 1.4, awning: 0xb85a3a, edge: 0x8f3a2a,
    terrace: true, park: [], service: 'right', pole: false, portico: false, loading: false,
  },
  restaurant: {
    id: 'restaurant', venue: 'restaurant', name: 'RISTORANTE COSTA', bg: '#3a1c10', fg: '#ffd9a0',
    label: 'Ristorante Costa · restorana gir', color: '#ff6a4a', icon: '●',
    w: 15.0, d: 9.6, h: 5.4, fore: 5.6,
    base: 0x8a4a36, upper: 0xf2e2c8, trim: 0xd9c4a2, roof: 0x4a2e22, accent: 0x8f2a24, glow: 0xffb060,
    doorLx: 0, doorW: 1.4, awning: 0xc23a2a, edge: 0x2f6a44,
    terrace: true, park: [{ x0: 2.7, bays: 2, bayW: 2.3 }], service: 'right', pole: false, portico: false, loading: false,
  },
  barber: {
    id: 'barber', venue: 'barber', name: 'BERBER SALİH', bg: '#1c1c2a', fg: '#9ec7ff',
    label: 'Berber Salih · berbere gir', color: '#9ec7ff', icon: '✂',
    w: 10.5, d: 8.4, h: 5.0, fore: 5.6,
    base: 0x2a3242, upper: 0xd9dde4, trim: 0xc8ccd4, roof: 0x2a3038, accent: 0x3a6ab0, glow: 0xcfe8ff,
    doorLx: 0, doorW: 1.35, awning: 0x2f5a9a, edge: 0xe8edf2,
    terrace: false, park: [{ x0: -5.0, bays: 1, bayW: 2.3 }, { x0: 2.7, bays: 1, bayW: 2.3 }], service: 'left', pole: true, portico: false, loading: false,
  },
  market: {
    id: 'market', venue: 'market', name: 'NEON MARKET', bg: '#0f2a1a', fg: '#7dffb0',
    label: 'Neon Market · markete gir', color: '#7dffb0', icon: '▣',
    w: 16.0, d: 10.0, h: 5.8, fore: 5.6,
    base: 0x1f3a2c, upper: 0xe8ead8, trim: 0xc8d2c0, roof: 0x2a3a32, accent: 0x2f8a4a, glow: 0xc8ffd8,
    doorLx: 0, doorW: 1.6, awning: 0x2f7a48, edge: 0xe8f0d8,
    terrace: false, park: [{ x0: -8.0, bays: 2, bayW: 2.2 }, { x0: 3.6, bays: 2, bayW: 2.2 }], service: 'left', pole: false, portico: false, loading: true,
  },
  bank: {
    id: 'bank', venue: 'bank', name: 'NEON BANK', bg: '#0f172a', fg: '#7dd3fc',
    label: 'Neon Bank · bankaya gir', color: '#5ef2a5', icon: '$',
    w: 15.0, d: 10.0, h: 6.6, fore: 5.6,
    base: 0x2a3442, upper: 0xd6dde6, trim: 0xe2e8ef, roof: 0x2f3742, accent: 0x3a8ad8, glow: 0x9fd8ff,
    doorLx: 0, doorW: 1.8, awning: null, edge: 0,
    terrace: false, park: [{ x0: -7.4, bays: 2, bayW: 2.25 }, { x0: 2.9, bays: 2, bayW: 2.25 }], service: 'left', pole: false, portico: true, loading: false,
  },
};

export interface BizDoor {
  /** Harita işaretçisi: binanın kapısının önü (ön saha). */
  spot: [number, number];
  /** İç mekândan çıkış: kapı önü, sokağa bakan yön (oyuncu yönü). */
  exit: { x: number; z: number; yaw: number };
}
export function bizDoor(id: BizId): BizDoor {
  const s = BIZ[id], sp = BIZ_SPECS[id];
  const ca = Math.cos(s.yaw), sa = Math.sin(s.yaw);
  const P = (lx: number, lz: number): [number, number] => [s.x + lx * ca + lz * sa, s.z - lx * sa + lz * ca];
  const spot = P(sp.doorLx, -2.1);
  const ex = P(sp.doorLx, -2.8);
  return { spot, exit: { x: ex[0], z: ex[1], yaw: s.yaw + Math.PI } };
}

/** Yerel uzayda (x cephe boyunca, y yukarı, z içeri) renkleri köşeye pişmiş geometri. */
class Geo {
  private p: number[] = []; private n: number[] = []; private c: number[] = [];
  tri(a: number[], b: number[], c: number[], col: readonly number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const q of [a, b, c]) { this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); }
  }
  quad(a: number[], b: number[], c: number[], d: number[], col: readonly number[]) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  /** Eksen hizalı kutu: x,z merkez; y TABAN (alt yüz). */
  box(w: number, h: number, d: number, x: number, y: number, z: number, col: readonly number[]) {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
    this.quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], col);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], col);
    this.quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], col);
    this.quad([x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [x0, y0, z1], col);
    this.quad([x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [x0, y0, z0], col);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], col);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

export class Businesses {
  readonly group = new THREE.Group();
  /** Kurulan işletme binası sayısı (her işletme için tek bina). */
  built = 0;
  private mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.05, side: THREE.DoubleSide });
  private geos: THREE.BufferGeometry[] = [];
  private glassMats = new Map<number, THREE.MeshStandardMaterial>();
  private texMats: THREE.MeshBasicMaterial[] = [];

  constructor(private g: Game) {
    // Bank/restoran/berber/market binaları şehir planındaki Site kayıtlarından
    // (Venues.buildExteriors) gelir; burada yalnız kafenin kendi binası kurulur.
    this.build('cafe');
    g.scene.add(this.group);
  }

  private glassMat(glow: number) {
    let m = this.glassMats.get(glow);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: 0x12222c, roughness: 0.1, metalness: 0.25, emissive: glow, emissiveIntensity: 0.42 });
      this.glassMats.set(glow, m);
    }
    return m;
  }

  /** Rotasyonlu bina çarpışma kutusu (yerel x,z ve taban, dünya yüksekliğiyle). */
  private solid(P: (lx: number, lz: number) => [number, number], ca: number, sa: number, y0: number, lx: number, lz: number, w: number, d: number, yb: number, h: number) {
    const [cx, cz] = P(lx, lz);
    const hx = Math.abs((w / 2) * ca) + Math.abs((d / 2) * sa) + 0.05;
    const hz = Math.abs((w / 2) * sa) + Math.abs((d / 2) * ca) + 0.05;
    this.g.col.addBox({ minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz, h: y0 + yb + h, rotation: { x: cx, z: cz, c: ca, s: sa, w: w / 2, d: d / 2, base: y0 + yb } });
  }

  private build(id: BizId) {
    const sp = BIZ_SPECS[id], site = BIZ[id];
    const { w: W, d: D, h: H, fore } = sp, half = W / 2, yaw = site.yaw;
    if (!Number.isFinite(yaw) || !Number.isFinite(site.x + site.z)) return;
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    const P = (lx: number, lz: number): [number, number] => [site.x + lx * ca + lz * sa, site.z - lx * sa + lz * ca];
    const gs = (lx: number, lz: number) => { const [x, z] = P(lx, lz); return groundHeight(x, z); };
    // Zemin: bina + ön saha ayak izinin en yüksek/alçak kotu (taban açıkta kalmasın).
    let y0 = -Infinity, lo = Infinity;
    for (const lx of [-half - 1.2, -half, 0, half, half + 1.2]) for (const lz of [-fore, -fore * 0.5, 0, D * 0.5, D]) {
      const h = gs(lx, lz); y0 = Math.max(y0, h); lo = Math.min(lo, h);
    }
    if (!(y0 > 0.4) || !Number.isFinite(lo)) return;
    const gy = (lx: number, lz: number) => gs(lx, lz) - y0;

    const geo = new Geo();
    const grp = new THREE.Group();
    grp.position.set(site.x, y0, site.z);
    grp.rotation.y = yaw;
    const baseC = lin(sp.base), upperC = lin(sp.upper), trimC = lin(sp.trim), roofC = lin(sp.roof);
    const box = (w: number, h: number, d: number, lx: number, yb: number, lz: number, col: number | readonly number[], solid = false) => {
      geo.box(w, h, d, lx, yb, lz, typeof col === 'number' ? lin(col) : col);
      if (solid) this.solid(P, ca, sa, y0, lx, lz, w, d, yb, h);
    };
    const glass = (w: number, h: number, d: number, lx: number, yb: number, lz: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.glassMat(sp.glow));
      m.position.set(lx, yb + h / 2, lz); m.castShadow = false; m.receiveShadow = false;
      grp.add(m);
    };
    const sign = (text: string, lx: number, ly: number, lz: number, w: number, h: number) => {
      const c = document.createElement('canvas'); c.width = 768; c.height = 128;
      const x2 = c.getContext('2d')!;
      x2.fillStyle = sp.bg; x2.fillRect(0, 0, 768, 128);
      x2.strokeStyle = sp.fg; x2.lineWidth = 7; x2.strokeRect(9, 9, 750, 110);
      let fs = 66; x2.font = `bold ${fs}px system-ui, sans-serif`; x2.textAlign = 'center'; x2.textBaseline = 'middle'; x2.fillStyle = sp.fg;
      while (x2.measureText(text).width > 700 && fs > 22) { fs -= 4; x2.font = `bold ${fs}px system-ui, sans-serif`; }
      x2.fillText(text, 384, 68);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      const m = new THREE.MeshBasicMaterial({ map: t, toneMapped: false }); this.texMats.push(m);
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      p.position.set(lx, ly, lz); p.rotation.y = Math.PI; grp.add(p);
    };

    // ---- temel (eğimde taban açıkta kalmasın) + iki tonlu gövde
    const fh = Math.max(1.0, y0 - lo + 0.7);
    box(W + 0.6, fh, D + 0.6, 0, -fh, D / 2, shade(baseC, 0.72));
    box(W, 1.15, D, 0, 0, D / 2, baseC);
    box(W, H - 1.15, D, 0, 1.15, D / 2, upperC);
    box(W + 0.5, 0.32, D + 0.5, 0, H, D / 2, roofC);
    // köşe pilastrları (cepheyi ve yanları çerçeveler)
    for (const sx of [-1, 1]) box(0.42, H, D + 0.06, sx * (half - 0.21), 0, D / 2, trimC);
    // saçak: ön/arka parapet ve yan bantlar
    box(W + 0.5, 0.42, 0.28, 0, H + 0.32, 0.11, trimC);
    box(W + 0.5, 0.42, 0.28, 0, H + 0.32, D - 0.11, trimC);
    for (const sx of [-1, 1]) box(0.26, 0.42, D, sx * (half + 0.13), H + 0.32, D / 2, trimC);

    // ---- bina çarpışması: gövde + ön kaide (kapıdan yürünüp içeri girilmez, E ile girilir)
    this.solid(P, ca, sa, y0, 0, (D - 0.3) / 2, W + 0.6, D + 0.3, -0.5, H + 0.5);

    // ---- ön saha: zemine oturan beton ızgara (yol ⇄ bina arası)
    const fx0 = -half - 1.2, fx1 = half + 1.2, fz0 = -fore, fz1 = 0.12, nx = 4, nz = 3;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      const xa = fx0 + (fx1 - fx0) * i / nx, xb = fx0 + (fx1 - fx0) * (i + 1) / nx;
      const za = fz0 + (fz1 - fz0) * j / nz, zb = fz0 + (fz1 - fz0) * (j + 1) / nz;
      const c = shade(lin(0x73777d), 0.94 + ((i + j) % 3) * 0.04);
      geo.quad([xa, gy(xa, za) + 0.05, za], [xa, gy(xa, zb) + 0.05, zb], [xb, gy(xb, zb) + 0.05, zb], [xb, gy(xb, za) + 0.05, za], c);
    }

    // ---- vitrin (caddeye bakan cam) + kapı
    const db = Math.min(0, gy(sp.doorLx, -0.4));            // kapı eşiği yere değsin
    const dh = 2.5 - db;
    const storeBase = 1.15, storeTop = 3.35;
    const doorL = sp.doorLx - sp.doorW / 2, doorR = sp.doorLx + sp.doorW / 2;
    const winLeft0 = -half + 0.95, winLeft1 = doorL - 0.55;
    const winRight0 = doorR + 0.55, winRight1 = half - 0.95;
    const pane = (x0: number, x1: number) => {
      if (x1 - x0 < 1.1) return;
      const w = x1 - x0, cx = (x0 + x1) / 2, h = storeTop - storeBase;
      glass(w, h, 0.08, cx, storeBase, -0.06);
      box(w + 0.22, 0.16, 0.18, cx, storeBase - 0.16, -0.09, trimC);          // denizlik
      box(w + 0.22, 0.2, 0.18, cx, storeTop, -0.09, trimC);                    // üst kayıt
      for (const x of [x0 - 0.08, x1 + 0.08]) box(0.16, h, 0.18, x, storeBase, -0.09, trimC);
      const n = Math.max(1, Math.round(w / 1.6));
      for (let k = 1; k < n; k++) box(0.11, h, 0.16, x0 + w * k / n, storeBase, -0.1, trimC);
      box(w, 0.1, 0.16, cx, storeBase + h * 0.56, -0.1, trimC);                // yatay kayıt
    };
    pane(winLeft0, winLeft1);
    pane(winRight0, winRight1);
    {
      const x = sp.doorLx, w = sp.doorW;
      box(w + 0.36, 0.2, 0.22, x, 2.5, -0.1, trimC);                           // lento
      for (const sx of [-1, 1]) box(0.2, dh, 0.22, x + sx * (w / 2 + 0.1), db, -0.1, trimC);
      box(w, dh, 0.12, x, db, -0.08, 0x1b242b);                                 // kapı kanadı
      glass(w * 0.56, Math.min(1.2, dh * 0.45), 0.09, x, db + dh * 0.46, -0.15);  // camlı üst panel
      box(0.08, 0.34, 0.1, x + w / 2 - 0.26, 1.1, -0.17, 0xd8c07a);             // tokmak
    }

    // ---- tente (caddeye taşan gölgelik + saçak)
    if (sp.awning !== null) {
      const ax0 = id === 'cafe' ? -half + 0.7 : -half + 0.5, ax1 = id === 'cafe' ? doorR + 0.9 : half - 0.5;
      const cw = ax1 - ax0, ccx = (ax0 + ax1) / 2, ay = storeTop + 0.07;
      box(cw, 0.24, 1.85, ccx, ay, -0.95, sp.awning);
      box(cw, 0.3, 0.14, ccx, ay - 0.08, -1.86, sp.edge);
      for (const sx of [ax0 + 0.25, ax1 - 0.25]) box(0.12, 0.12, 1.7, sx, ay - 0.1, -0.9, 0x3a3f46);
    }

    // ---- tabela: ön cephede, yola bakar; altında koyu arkalık
    const signW = Math.min(W - 2.0, 10.2), signH = H > 6 ? 1.3 : 1.05;
    const signY = H - signH / 2 - 0.24;
    box(signW + 0.5, signH + 0.34, 0.2, 0, signY - signH / 2 - 0.17, -0.1, shade(roofC, 0.9));
    sign(sp.name, 0, signY, -0.22, signW, signH);

    // ---- yan pencereler (servis kapısı olan tarafta tek pencere)
    for (const sx of [-1, 1]) {
      const isService = (sx > 0 ? 'right' : 'left') === sp.service;
      for (const [k, lz] of [D * 0.3, D * 0.66].entries()) {
        if (k === 1 && isService) continue;
        glass(0.08, 1.5, 1.7, sx * (half + 0.04), 1.75, lz);
        box(0.14, 0.14, 1.9, sx * (half + 0.06), 1.61, lz, trimC);
        box(0.14, 0.14, 1.9, sx * (half + 0.06), 3.25, lz, trimC);
        for (const dz of [-0.85, 0.85]) box(0.14, 1.5, 0.14, sx * (half + 0.06), 1.75, lz + dz, trimC);
      }
    }

    // ---- servis girişi: yan kapı (market: kepenkli yükleme kapısı + servis alanı)
    const ssx = sp.service === 'right' ? 1 : -1;
    if (sp.loading) {
      const lz = D * 0.68, lw = 2.5;
      box(0.12, 2.55, lw, ssx * (half + 0.05), 0, lz, 0x5e6872);
      for (let k = 0; k < 6; k++) box(0.16, 0.07, lw - 0.24, ssx * (half + 0.1), 0.22 + k * 0.42, lz, 0x2f3740);
      for (const dz of [-lw / 2 - 0.1, lw / 2 + 0.1]) box(0.18, 2.7, 0.22, ssx * (half + 0.08), 0, lz + dz, trimC);
      box(0.2, 0.2, lw + 0.6, ssx * (half + 0.08), 2.7, lz, trimC);
      const px = ssx * (half + 1.1), py = gy(px, lz) + 0.05;
      geo.box(2.0, 0.12, 3.2, px, py - 0.12, lz, lin(0x6e7278));
      box(0.62, 0.5, 0.62, ssx * (half + 0.95), py, lz - 0.9, 0xa07c4c, true);
      box(0.62, 0.5, 0.62, ssx * (half + 0.95), py + 0.5, lz - 0.85, 0xb08a5a);
      box(0.55, 0.8, 0.55, ssx * (half + 1.75), py, lz + 1.0, 0x3f4a44, true);
      box(2.1, 0.12, 1.3, ssx * (half + 0.95), 2.55, lz, roofC);
    } else {
      const lz = D * 0.68;
      box(0.12, 2.2, 1.15, ssx * (half + 0.05), 0, lz, 0x4a525a);
      for (const dz of [-0.66, 0.66]) box(0.18, 2.35, 0.16, ssx * (half + 0.07), 0, lz + dz, trimC);
      box(0.2, 0.18, 1.5, ssx * (half + 0.07), 2.2, lz, trimC);
      box(0.8, 0.12, 1.55, ssx * (half + 0.4), 2.5, lz, roofC);
      box(0.12, 0.18, 0.2, ssx * (half + 0.55), 2.3, lz, 0xfff0c8);
      const px = ssx * (half + 0.6), sgy = gy(px, lz);
      box(0.95, 0.16, 1.5, px, sgy - 0.04, lz, 0x74787e);
      box(0.5, 0.5, 0.5, ssx * (half + 0.65), sgy + 0.1, lz + 0.9, 0xa07c4c, true);
      box(0.45, 0.75, 0.45, ssx * (half + 1.25), sgy + 0.1, lz - 0.7, 0x3f4a44, true);
    }

    // ---- çatı üniteleri: klima grupları + havalandırma bacası
    const units: [number, number, number, number][] = id === 'market'
      ? [[-4.8, 6.0, 2.2, 1.5], [0.6, 6.3, 2.4, 1.6], [5.0, 6.0, 2.0, 1.4]]
      : id === 'bank' ? [[-4.2, 6.2, 2.2, 1.5], [3.8, 5.6, 2.0, 1.4]]
        : id === 'restaurant' ? [[-3.4, 5.6, 1.8, 1.3], [3.2, 5.2, 1.6, 1.2]]
          : [[-2.0, 5.0, 1.6, 1.2]];
    for (const [ux, uz, uw, ud] of units) {
      box(uw, 0.9, ud, ux, H + 0.32, uz, 0x8d959d);
      box(uw - 0.3, 0.08, ud - 0.3, ux, H + 1.22, uz, 0x2b333b);
    }
    box(0.55, 1.5, 0.55, -half + 1.6, H + 0.32, D - 1.6, 0x737b83);
    box(0.8, 0.16, 0.8, -half + 1.6, H + 1.82, D - 1.6, 0x3f474f);

    // ---- otopark: boyalı çizgiler (zemine oturur) + tekerlek durdurucular
    const lineX = (lx: number, z0: number, z1: number, col: number) => {
      for (let k = 0; k < 3; k++) {
        const za = z0 + (z1 - z0) * k / 3, zb = z0 + (z1 - z0) * (k + 1) / 3, zc = (za + zb) / 2;
        box(0.13, 0.03, zb - za + 0.01, lx, gy(lx, zc) + 0.075, zc, col);
      }
    };
    const lineZ = (lx0: number, lx1: number, lz: number, col: number) => {
      const n = Math.max(2, Math.ceil((lx1 - lx0) / 2.2));
      for (let k = 0; k < n; k++) {
        const xa = lx0 + (lx1 - lx0) * k / n, xb = lx0 + (lx1 - lx0) * (k + 1) / n, xc = (xa + xb) / 2;
        box(xb - xa + 0.01, 0.03, 0.13, xc, gy(xc, lz) + 0.075, lz, col);
      }
    };
    for (const pk of sp.park) {
      const z0 = -fore + 0.5, z1 = -0.85;
      for (let k = 0; k <= pk.bays; k++) lineX(pk.x0 + k * pk.bayW, z0, z1, 0xf0efe6);
      lineZ(pk.x0, pk.x0 + pk.bays * pk.bayW, z1, 0xf0efe6);
      for (let k = 0; k < pk.bays; k++) {
        const cx2 = pk.x0 + (k + 0.5) * pk.bayW;
        box(0.95, 0.16, 0.3, cx2, gy(cx2, z1 + 0.45) + 0.03, z1 + 0.45, 0x8f949a);
      }
    }

    // ---- teras: masa, sandalye, şemsiye (kafe/restoran ön sahası)
    if (sp.terrace) {
      const tables: [number, number][] = id === 'cafe' ? [[-4.6, -2.9], [-2.4, -2.9]] : [[-5.2, -2.9], [-2.8, -2.9]];
      for (const [lx, lz] of tables) {
        const y = gy(lx, lz) + 0.06;
        box(0.14, 0.72, 0.14, lx, y, lz, 0x3a3d42, true);
        box(1.0, 0.07, 1.0, lx, y + 0.72, lz, 0x9a6b3c, true);
        for (const sx of [-1, 1]) {
          const cx2 = lx + sx * 0.92;
          box(0.44, 0.44, 0.44, cx2, y, lz, 0x5a4a3a, true);
          box(0.09, 0.52, 0.44, lx + sx * 1.13, y + 0.44, lz, 0x5a4a3a);
        }
        box(0.08, 1.48, 0.08, lx, y + 0.72, lz, 0x4a4f56);
        box(1.7, 0.08, 1.7, lx, y + 2.2, lz, sp.awning ?? sp.accent);
      }
    }

    // ---- saksılar (ön saha köşeleri; yürüme yolunu kapatmaz)
    for (const sx of [-1, 1]) {
      const lx = sx * (half + 0.85), lz = -fore + 0.75, y = gy(lx, lz) + 0.05;
      box(0.7, 0.85, 0.7, lx, y, lz, 0x8a8d92, true);
      box(0.56, 0.5, 0.56, lx, y + 0.85, lz, 0x2f6b3a);
    }

    // ---- banka: sütunlu giriş (portik) + ışıklı ATM/7-24 paneli
    if (sp.portico) {
      for (const sx of [-1, 1]) {
        box(0.55, 4.0, 0.55, sx * 2.25, 0, -1.35, trimC, true);
        box(0.72, 0.2, 0.72, sx * 2.25, 3.9, -1.35, trimC);
        box(0.72, 0.16, 0.72, sx * 2.25, 0, -1.35, 0x8a8f95);
        box(0.16, 0.14, 0.3, sx * 2.25, 3.7, -1.35, 0xfff0c8);
      }
      box(6.0, 0.34, 2.3, 0, 4.1, -0.65, roofC);
      box(6.2, 0.16, 0.25, 0, 4.44, -1.75, trimC);
      box(1.5, 0.55, 0.14, half - 1.35, 3.45, -0.16, 0x16222e);
      box(1.25, 0.24, 0.1, half - 1.35, 3.6, -0.24, 0x7dd3fc);
    }

    // ---- berber: dönen direk (kırmızı/beyaz/mavi halkalar)
    if (sp.pole) {
      const lx = half - 0.21, lz = -0.28;
      box(0.2, 0.12, 0.2, lx, 0.95, lz, 0xcfd4da);
      for (let k = 0; k < 6; k++) box(0.18, 0.25, 0.18, lx, 1.07 + k * 0.25, lz, k % 3 === 0 ? 0xd03a3a : k % 3 === 1 ? 0xf2f2f2 : 0x3a6ad0);
      box(0.24, 0.12, 0.24, lx, 2.57, lz, 0xcfd4da);
    }

    const mesh = new THREE.Mesh(geo.build(), this.mat);
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    grp.add(mesh);
    this.geos.push(mesh.geometry);
    grp.matrixAutoUpdate = false; grp.updateMatrix();
    this.group.add(grp);
    this.built++;

    // ---- harita işaretçisi binanın kapısında; E ile içeri girilir (tek mekân)
    const door = bizDoor(id);
    this.g.spots.push({ id, x: door.spot[0], z: door.spot[1], r: id === 'bank' ? 2.6 : 2.4, label: sp.label, color: sp.color, icon: sp.icon });
    if (id === 'cafe') this.g.cafe.setDoor(door.exit.x, door.exit.z, door.exit.yaw);
  }

  dispose() {
    this.g.scene.remove(this.group);
    for (const geo of this.geos) geo.dispose();
    this.geos.length = 0;
    this.mat.dispose();
    for (const m of this.glassMats.values()) m.dispose();
    this.glassMats.clear();
    for (const m of this.texMats) { m.map?.dispose(); m.dispose(); }
    this.texMats.length = 0;
  }
}

/** İç mekânların tanımlı olduğunu doğrulamak için (kafe ayrı CAFE odasıdır). */
export const BIZ_INTERIOR = (id: BizId) => id === 'cafe' ? CAFE : VENUES[BIZ_SPECS[id].venue as VenueId];
