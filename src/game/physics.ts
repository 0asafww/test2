// Ortak yardımcılar, dünya sabitleri ve çarpışma sistemi
import { WM, shoreDistAt, areaNameAt } from './worldmap';

export const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const damp = (a: number, b: number, l: number, dt: number) => a + (b - a) * (1 - Math.exp(-l * dt));
export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const pick = <T,>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
export function angleDiff(a: number, b: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
export function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- Dünya düzeni ----
export const P = 84.667; // yol aralığı: Quaternius kavşak 24.667 m + 10 × 6 m düz yol parçası
export const NB = 8; // blok sayısı
export const ROAD_HALF = 9; // yol koridoru yarı genişliği (4 şerit 12 m + 2×3 m kaldırım = 18 m)
export const roadC = (k: number) => (k - NB / 2) * P;
export const blockC = (i: number) => (i - (NB - 1) / 2) * P;
export const CITY_HALF = (NB / 2) * P; // 320
export const ISLAND = { minX: -430, maxX: 540, minZ: -400, maxZ: 400 };
export const CITY_INT = 24.667; // paket kavşak boyutu
// Çapraz bulvar: şehrin ortasından geçen ağaçlı yol (x = z doğrusu).
// 8×8 ızgara tekrarını kırar; binalar bu koridordan çekilir.
export const BOULEVARD = { halfW: 13 };
export function onBoulevard(x: number, z: number, pad = 0) {
  return Math.abs(x - z) * Math.SQRT1_2 < BOULEVARD.halfW + pad;
}
// Kıyı / deniz
export const WATER_Y = -0.55;
export const SHORE = { minX: -385, maxX: 510, minZ: -360, maxZ: 360 }; // kara ile kıyı yükseltileri
export const SLOPE = 0.06;
export const SEA = { minX: -760, maxX: 680, minZ: -560, maxZ: 560 }; // tekne sınırı
export function shoreDist(x: number, z: number) { return shoreDistAt(x, z); }
export function terrainH(x: number, z: number) { return WM.map.heightAt(x, z); }
// ---- Nehir: şehrin kuzey kenarında doğu-batı kanal; yollar köprüyle geçer
export const RIVER = { z0: -352, z1: -324 };
export function onBridge(x: number, z: number) { return WM.roads.deckAt(x, z) !== null; }
export function inRiver(x: number, z: number) { return WM.map.isWater(x, z) && WM.map.waterLevelAt(x, z) > WATER_Y + 0.2; }
// ---- Tepeler: şehir dışındaki bantlarda yumuşak yükseltiler (yokuş/iniş)
// Batıdaki iki tepe kumsalın ve tahta yolun tam üstündeydi; kumda aniden yükselen
// bir tümsek gibi görünüyordu. Bu yüzden kaldırıldı. Yeni tepeler yalnız şehir
// dışındaki kuzey/güney bantlarında kalır.
export function hillH(x: number, z: number) { void x; void z; return 0; }
export function hillMask(x: number, z: number) { void x; void z; return 0; }
/** Yüzme / boğulma derinliği (m). 0 = karada */
export function waterDepth(x: number, z: number) {
  if (inInterior(x, z)) return 0;
  if (inInteriorDistrict(x, z)) return 0;
  if (WM.roads.deckAt(x, z) !== null) return 0;
  const wl = WM.map.waterLevelAt(x, z);
  if (wl < -1e8) return 0;
  return Math.max(0, wl - WM.roads.groundAt(x, z));
}
export function boatBounds(x: number, z: number) { return Math.abs(x) < WM.map.half - 10 && Math.abs(z) < WM.map.half - 10; }
// Trafik ışıkları: 24 sn'lik döngü. axis: 'z' = z ekseninde giden araçlar
export function lightState(axis: 'x' | 'z', t: number): 'g' | 'y' | 'r' {
  const c = t % 24;
  if (axis === 'z') return c < 10 ? 'g' : c < 12 ? 'y' : 'r';
  return c >= 12 && c < 22 ? 'g' : c >= 22 ? 'y' : 'r';
}
// Kaldırım çizgileri (yaya düğümleri)
export const sideX = (u: number) => roadC(u >> 1) + (u & 1 ? 7.5 : -7.5);

export function onBlockSlab(x: number, z: number) { void x; void z; return false; }
export function onPier(x: number, z: number) { void x; void z; return false; }
/** Bina içi (eğlence merkezi): haritanın dışında ayrı bir oda */
export const INT = { x: 2000, z: 2000, hx: 23, hz: 16 };
export const CAFE = { x: 2100, z: 2000, hx: 12, hz: 9 };
export type VenueId = 'gun' | 'clothes' | 'home' | 'hospital' | 'bank' | 'restaurant' | 'market' | 'barber' | 'gym' | 'police' | 'club' | 'pizzeria'
  | 'firestation' | 'cityhall' | 'school' | 'mall' | 'busstation' | 'tow';
export const VENUES: Record<VenueId, { x: number; z: number; hx: number; hz: number; title: string }> = {
  gun: { x: 2200, z: 2000, hx: 11, hz: 9, title: 'Silah & Mühimmat — tezgâhtan alışveriş yap.' },
  clothes: { x: 2300, z: 2000, hx: 11, hz: 9, title: 'Moda Butik — askıları gez, aynada dene.' },
  home: { x: 2400, z: 2000, hx: 11, hz: 9, title: 'Evin — yat, kaydet, kıyafet değiştir.' },
  hospital: { x: 2200, z: 2200, hx: 11, hz: 9, title: 'Devlet Hastanesi — kayıt ve tedavi.' },
  bank: { x: 2300, z: 2200, hx: 11, hz: 9, title: 'Neon Bank — kasa ve yatırım.' },
  restaurant: { x: 2400, z: 2200, hx: 11, hz: 9, title: 'Ristorante Costa — yemek ye.' },
  market: { x: 2200, z: 2400, hx: 11, hz: 9, title: 'Neon Market — alışveriş.' },
  barber: { x: 2300, z: 2400, hx: 11, hz: 9, title: 'Berber Salih — saç, sakal, tarz.' },
  gym: { x: 2400, z: 2400, hx: 11, hz: 9, title: 'Iron Coast Gym — antrenman.' },
  police: { x: 2500, z: 2000, hx: 13, hz: 10, title: 'Neon Karakol — gözaltı ve ifade.' },
  club: { x: 2500, z: 2400, hx: 16, hz: 12, title: 'Neon Club — dans et, iç, DJ’i dinle.' },
  pizzeria: { x: 2600, z: 2000, hx: 12, hz: 9, title: 'Pizza Napoli — sıcak pizza tezgahta hazır.' },
  firestation: { x: 2200, z: 2600, hx: 12, hz: 9, title: 'Neon İtfaiye — nöbetçi masası ve araç hangarı.' },
  cityhall: { x: 2300, z: 2600, hx: 12, hz: 9, title: 'Neon Belediyesi — hizmet masası.' },
  school: { x: 2400, z: 2600, hx: 12, hz: 9, title: 'Neon İlköğretim Okulu — koridor ve kütüphane.' },
  mall: { x: 2500, z: 2600, hx: 14, hz: 10, title: 'Coast Plaza — mağazalar ve yemek katı.' },
  busstation: { x: 2600, z: 2600, hx: 13, hz: 9, title: 'Neon Otogar — bilet gişesi ve bekleme salonu.' },
  tow: { x: 2700, z: 2600, hx: 11, hz: 9, title: 'Kıyı Çekici — otopark ve çekici ofisi.' },
};
const VENUE_LIST = Object.values(VENUES);
export const inInterior = (x: number, z: number) => VENUE_LIST.some((v) => Math.abs(x - v.x) < v.hx + 2 && Math.abs(z - v.z) < v.hz + 2) || (Math.abs(x - INT.x) < INT.hx + 2 && Math.abs(z - INT.z) < INT.hz + 2) || (Math.abs(x - CAFE.x) < CAFE.hx + 2 && Math.abs(z - CAFE.z) < CAFE.hz + 2);
/** İç mekan bölgesi (venue'lerin bulunduğu ayrı district): deniz/derin arazi görünmesin. */
export const inInteriorDistrict = (x: number, z: number) => x > 1900 && x < 2850 && z > 1900 && z < 2750;
export function groundHeight(x: number, z: number, refY?: number) {
  if (inInterior(x, z)) return 0;
  if (inInteriorDistrict(x, z)) return 0;
  const deck = WM.roads.deckAt(x, z, refY);
  if (deck !== null) return deck;
  const surf = WM.roads.surfaceAt(x, z, refY);
  if (surf !== null) return surf;
  return WM.roads.groundAt(x, z);
}
/** Yaya/kara aracı için yürünebilir + yüzülebilir bölge */
export function inBounds(x: number, z: number) {
  if (inInterior(x, z)) return true;
  if (inInteriorDistrict(x, z)) return true;
  const H = WM.map.half - 6;
  return Math.abs(x) < H && Math.abs(z) < H && shoreDistAt(x, z) < 110;
}
export function areaName(x: number, z: number) {
  if (inInteriorDistrict(x, z)) return 'İç Mekan';
  return areaNameAt(x, z);
}

// ---- Çarpışma ----
export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; h: number; rail?: boolean; rotation?: { x: number; z: number; c: number; s: number; w: number; d: number; base: number } }
export function boxContains(b: Box, x: number, z: number, pad = 0) {
  const a = b.rotation;
  if (!a) return x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad;
  const dx = x - a.x, dz = z - a.z;
  return Math.abs(dx * a.c - dz * a.s) < a.w + pad && Math.abs(dx * a.s + dz * a.c) < a.d + pad;
}
export interface Circ { x: number; z: number; r: number; h: number }

export class Colliders {
  boxes: Box[] = [];
  circs: Circ[] = [];
  private cell = 40;
  private gb = new Map<number, Box[]>();
  private gc = new Map<number, Circ[]>();
  private key(i: number, j: number) { return (i + 200) * 1000 + (j + 200); }
  addBox(b: Box) {
    this.boxes.push(b);
    const c = this.cell;
    for (let i = Math.floor(b.minX / c); i <= Math.floor(b.maxX / c); i++)
      for (let j = Math.floor(b.minZ / c); j <= Math.floor(b.maxZ / c); j++) {
        const k = this.key(i, j);
        let a = this.gb.get(k);
        if (!a) this.gb.set(k, (a = []));
        a.push(b);
      }
  }
  addCirc(ci: Circ) {
    this.circs.push(ci);
    const k = this.key(Math.floor(ci.x / this.cell), Math.floor(ci.z / this.cell));
    let a = this.gc.get(k);
    if (!a) this.gc.set(k, (a = []));
    a.push(ci);
  }
  nearBoxes(x: number, z: number, r: number): Box[] {
    const c = this.cell, out: Box[] = [];
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const a = this.gb.get(this.key(i, j));
        if (a) for (const b of a) out.push(b);
      }
    return out;
  }
  nearCircs(x: number, z: number, r: number): Circ[] {
    const c = this.cell, out: Circ[] = [];
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++)
      for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
        const a = this.gc.get(this.key(i, j));
        if (a) for (const b of a) out.push(b);
      }
    return out;
  }
}

export interface Hit { nx: number; nz: number; pen: number }
export function resolveCircle(col: Colliders, p: { x: number; z: number }, r: number, res: Hit, y?: number) {
  res.pen = 0; res.nx = 0; res.nz = 0;
  for (const b of col.nearBoxes(p.x, p.z, r + 1)) {
    const a = b.rotation;
    if (b.rail && (y === undefined || y < (a?.base ?? 0) - 1.4 || y > b.h + 0.5)) continue;
    const lx = a ? (p.x - a.x) * a.c - (p.z - a.z) * a.s : p.x;
    const lz = a ? (p.x - a.x) * a.s + (p.z - a.z) * a.c : p.z;
    const minX = a ? -a.w : b.minX, maxX = a ? a.w : b.maxX, minZ = a ? -a.d : b.minZ, maxZ = a ? a.d : b.maxZ;
    const x = clamp(lx, minX, maxX), z = clamp(lz, minZ, maxZ);
    let dx = lx - x, dz = lz - z;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    let pen: number;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2); pen = r - d; dx /= d; dz /= d;
    } else {
      const l = lx - minX, rr = maxX - lx, t = lz - minZ, bt = maxZ - lz;
      const m = Math.min(l, rr, t, bt);
      dx = m === l ? -1 : m === rr ? 1 : 0;
      dz = dx ? 0 : m === t ? -1 : 1;
      pen = m + r;
    }
    const nx = a ? dx * a.c + dz * a.s : dx, nz = a ? -dx * a.s + dz * a.c : dz;
    p.x += nx * pen; p.z += nz * pen;
    res.nx = nx; res.nz = nz; res.pen = Math.max(res.pen, pen);
  }
  for (const c of col.nearCircs(p.x, p.z, r + 2)) {
    const dx = p.x - c.x, dz = p.z - c.z, rr = r + c.r;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 1e-8) {
      const d = Math.sqrt(d2), pen = rr - d;
      p.x += (dx / d) * pen; p.z += (dz / d) * pen;
      res.nx = dx / d; res.nz = dz / d; res.pen = Math.max(res.pen, pen);
    }
  }
  return res.pen > 0;
}

// Işın - kutu (y: 0..h). Mesafe (t) veya Infinity döner
export function rayBox(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, b: Box): number {
  let tmin = 0, tmax = Infinity;
  const slab = (o: number, d: number, lo: number, hi: number) => {
    if (Math.abs(d) < 1e-9) return o >= lo && o <= hi;
    let t1 = (lo - o) / d, t2 = (hi - o) / d;
    if (t1 > t2) { const t = t1; t1 = t2; t2 = t; }
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    return tmin <= tmax;
  };
  const a = b.rotation;
  if (a) {
    const x = ox - a.x, z = oz - a.z, rx = dx;
    ox = x * a.c - z * a.s; oz = x * a.s + z * a.c;
    dx = rx * a.c - dz * a.s; dz = rx * a.s + dz * a.c;
  }
  if (!slab(ox, dx, a ? -a.w : b.minX, a ? a.w : b.maxX)) return Infinity;
  if (!slab(oy, dy, a?.base ?? 0, b.h)) return Infinity;
  if (!slab(oz, dz, a ? -a.d : b.minZ, a ? a.d : b.maxZ)) return Infinity;
  return tmin;
}
export function raySphere(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, cx: number, cy: number, cz: number, r: number): number {
  const lx = cx - ox, ly = cy - oy, lz = cz - oz;
  const tca = lx * dx + ly * dy + lz * dz;
  if (tca < 0) return Infinity;
  const d2 = lx * lx + ly * ly + lz * lz - tca * tca;
  if (d2 > r * r) return Infinity;
  return tca - Math.sqrt(r * r - d2);
}
const _seen = new Set<Box>();
export function rayWorld(col: Colliders, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT: number): number {
  let best = maxT;
  // Işın boyunca ızgara hücrelerini tara (tüm kutuları gezmek yerine)
  const horiz = Math.hypot(dx, dz);
  const reach = Math.min(maxT, 400) * (horiz > 1e-6 ? horiz : 0);
  const steps = Math.max(1, Math.ceil(reach / 20));
  _seen.clear();
  for (let i = 0; i <= steps; i++) {
    const t = (reach / steps) * i / (horiz || 1);
    for (const b of col.nearBoxes(ox + dx * t, oz + dz * t, 22)) {
      if (_seen.has(b)) continue;
      _seen.add(b);
      const tt = rayBox(ox, oy, oz, dx, dy, dz, b);
      if (tt < best) best = tt;
    }
  }
  if (Math.abs(dy) < 0.05) {
    const lim = Math.min(best, 400) + 2;
    for (let i = 0; i <= steps; i++) {
      const t = (reach / steps) * i / (horiz || 1);
      for (const c of col.nearCircs(ox + dx * t, oz + dz * t, 22)) {
        if (Math.abs(c.x - ox) > lim || Math.abs(c.z - oz) > lim) continue;
        const tt = raySphere(ox, 0, oz, dx, 0, dz, c.x, 0, c.z, c.r);
        if (tt < best && oy < c.h) best = tt;
      }
    }
  }
  if (dy < 0 && oy > 0) {
    const t = -oy / dy;
    if (t < best) best = t;
  }
  return best;
}
export function lineBlocked(col: Colliders, ax: number, az: number, bx: number, bz: number, y = 1.4): boolean {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.01) return false;
  return rayWorld(col, ax, y, az, dx / len, 0, dz / len, len) < len - 0.2;
}
