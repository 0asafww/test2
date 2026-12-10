// Ortak yardımcılar, dünya sabitleri ve çarpışma sistemi
import { coastalRelief, isCoastalDistrict, nearestCoastalRoad } from './coastaldistrict';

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
export function shoreDist(x: number, z: number) {
  const dx = Math.max(SHORE.minX - x, 0, x - SHORE.maxX);
  const dz = Math.max(SHORE.minZ - z, 0, z - SHORE.maxZ);
  return Math.hypot(dx, dz);
}
export function terrainH(x: number, z: number) {
  let h = -Math.min(shoreDist(x, z) * SLOPE, 12);
  // Nehir yatağı: kuzey kenardaki kanal (köprülerle geçilir)
  if (inRiver(x, z)) h -= 2.2;
  return h;
}
// ---- Nehir: şehrin kuzey kenarında doğu-batı kanal; yollar köprüyle geçer
export const RIVER = { z0: -352, z1: -324 };
export function onBridge(x: number, z: number) {
  if (z < RIVER.z0 - 1.5 || z > RIVER.z1 + 1.5) return false;
  for (let k = 0; k <= NB; k++) if (Math.abs(x - roadC(k)) < ROAD_HALF + 1.2) return true;
  return false;
}
export function inRiver(x: number, z: number) {
  return z > RIVER.z0 && z < RIVER.z1 && Math.abs(x) < 382 && !onBridge(x, z) && !inInterior(x, z);
}
// ---- Tepeler: şehir dışındaki bantlarda yumuşak yükseltiler (yokuş/iniş)
// Batıdaki iki tepe kumsalın ve tahta yolun tam üstündeydi; kumda aniden yükselen
// bir tümsek gibi görünüyordu. Bu yüzden kaldırıldı. Yeni tepeler yalnız şehir
// dışındaki kuzey/güney bantlarında kalır.
const HILLS: [number, number, number, number][] = [
  [352, -210, 78, 13], [344, 210, 66, 8],
  [-40, 372, 80, 7], [150, -372, 70, 10], [-250, 366, 74, 8], [372, 20, 60, 9],
];
export function hillH(x: number, z: number) {
  let h = coastalRelief(x, z);
  for (const [hx, hz, r, hh] of HILLS) {
    const d = Math.hypot(x - hx, z - hz);
    if (d >= r) continue;
    const t = 1 - d / r;
    h = Math.max(h, hh * t * t * (3 - 2 * t));
  }
  return h;
}
/** Grid yokuşlarını yalnız gerçek yol parçalarında düzleştir; koordinat eksenlerini sonsuza uzatma. */
export function hillMask(x: number, z: number) {
  if (x < -334) return 0;   // kumsal + tahta yol: düz kalsın, tepe oluşmasın
  if (onBlockSlab(x, z) || onBridge(x, z) || onPier(x, z) || inRiver(x, z)) return 0;
  let roadDistance = 1e9;
  for (let k = 0; k <= NB; k++) {
    const c = roadC(k);
    const dx = Math.max(Math.abs(x) - CITY_HALF, 0);
    const dz = Math.max(Math.abs(z) - CITY_HALF, 0);
    roadDistance = Math.min(roadDistance, Math.hypot(dx, z - c), Math.hypot(x - c, dz));
  }
  return clamp((roadDistance - ROAD_HALF - 3) / 7, 0, 1);
}
/** Yüzme / boğulma derinliği (m). 0 = karada */
export function waterDepth(x: number, z: number) {
  if (inInterior(x, z)) return 0;
  if (inInteriorDistrict(x, z)) return 0;
  if (onPier(x, z)) return 0;
  if (onBridge(x, z)) return 0;
  return Math.max(0, WATER_Y - groundHeight(x, z));
}
export function boatBounds(x: number, z: number) { return x > SEA.minX && x < SEA.maxX && z > SEA.minZ && z < SEA.maxZ; }
// Trafik ışıkları: 24 sn'lik döngü. axis: 'z' = z ekseninde giden araçlar
export function lightState(axis: 'x' | 'z', t: number): 'g' | 'y' | 'r' {
  const c = t % 24;
  if (axis === 'z') return c < 10 ? 'g' : c < 12 ? 'y' : 'r';
  return c >= 12 && c < 22 ? 'g' : c >= 22 ? 'y' : 'r';
}
// Kaldırım çizgileri (yaya düğümleri)
export const sideX = (u: number) => roadC(u >> 1) + (u & 1 ? 7.5 : -7.5);

const mod = (a: number, n: number) => ((a % n) + n) % n;
export function onBlockSlab(x: number, z: number) {
  if (Math.abs(x) > CITY_HALF || Math.abs(z) > CITY_HALF) return false;
  const mx = mod(x + CITY_HALF, P);
  const mz = mod(z + CITY_HALF, P);
  return mx > ROAD_HALF && mx < P - ROAD_HALF && mz > ROAD_HALF && mz < P - ROAD_HALF;
}
export function onPier(x: number, z: number) {
  return x < -425 && x > -485 && Math.abs(z + 100) < 3.5;
}
/** Bina içi (eğlence merkezi): haritanın dışında ayrı bir oda */
export const INT = { x: 2000, z: 2000, hx: 23, hz: 16 };
export const CAFE = { x: 2100, z: 2000, hx: 12, hz: 9 };
export type VenueId = 'gun' | 'clothes' | 'home' | 'hospital' | 'bank' | 'restaurant' | 'market' | 'barber' | 'gym' | 'police' | 'club';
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
};
const VENUE_LIST = Object.values(VENUES);
export const inInterior = (x: number, z: number) => VENUE_LIST.some((v) => Math.abs(x - v.x) < v.hx + 2 && Math.abs(z - v.z) < v.hz + 2) || (Math.abs(x - INT.x) < INT.hx + 2 && Math.abs(z - INT.z) < INT.hz + 2) || (Math.abs(x - CAFE.x) < CAFE.hx + 2 && Math.abs(z - CAFE.z) < CAFE.hz + 2);
/** İç mekan bölgesi (venue'lerin bulunduğu ayrı district): deniz/derin arazi görünmesin. */
export const inInteriorDistrict = (x: number, z: number) => x > 1900 && x < 2650 && z > 1900 && z < 2650;
export function groundHeight(x: number, z: number) {
  if (inInterior(x, z)) return 0;
  if (inInteriorDistrict(x, z)) return 0;
  if (onBridge(x, z)) return 0;          // köprü güvertesi
  if (onBlockSlab(x, z)) return 0;
  if (onPier(x, z)) return 0.45;
  const natural = terrainH(x, z) + hillH(x, z) * hillMask(x, z);
  const road = isCoastalDistrict(x, z) ? nearestCoastalRoad(x, z) : null;
  if (!road || road.distance >= 14) return natural;
  const t = clamp((road.distance - 5) / 9, 0, 1);
  const blend = t * t * (3 - 2 * t);
  return road.y + (natural - road.y) * blend;
}
/** Yaya/kara aracı için yürünebilir + yüzülebilir bölge */
export function inBounds(x: number, z: number) {
  if (inInterior(x, z)) return true;
  if (inInteriorDistrict(x, z)) return true;
  if (onPier(x, z)) return true;
  return shoreDist(x, z) < 110;
}
export function areaName(x: number, z: number) {
  if (inInteriorDistrict(x, z)) return 'İç Mekan';
  if (isCoastalDistrict(x, z)) return 'Coastal Heights';
  if (shoreDist(x, z) > 12) return 'Açık Deniz';
  if (x < -335) return x < -420 ? 'Okyanus İskelesi' : 'Gün Batımı Plajı';
  if (x > 335) return 'Doğu Kıyısı';
  if (z > 335 || z < -335) return 'Dış Mahalle';
  const i = Math.floor((x + CITY_HALF) / P);
  const j = Math.floor((z + CITY_HALF) / P);
  if (i <= 1 && j >= 5) return 'Liman Bölgesi';
  if (i >= 2 && i <= 5 && j >= 2 && j <= 5) return 'Finans Merkezi';
  if (i >= 6) return 'Palmiye Caddesi';
  if (j <= 1) return 'Art Deco Mahallesi';
  return 'Okyanus Bulvarı';
}

// ---- Çarpışma ----
export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; h: number }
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
export function resolveCircle(col: Colliders, p: { x: number; z: number }, r: number, res: Hit) {
  res.pen = 0; res.nx = 0; res.nz = 0;
  for (const b of col.nearBoxes(p.x, p.z, r + 1)) {
    const cx = clamp(p.x, b.minX, b.maxX), cz = clamp(p.z, b.minZ, b.maxZ);
    let dx = p.x - cx, dz = p.z - cz;
    const d2 = dx * dx + dz * dz;
    if (d2 < r * r) {
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2), pen = r - d;
        dx /= d; dz /= d;
        p.x += dx * pen; p.z += dz * pen;
        res.nx = dx; res.nz = dz; res.pen = Math.max(res.pen, pen);
      } else {
        const l = p.x - b.minX, rr = b.maxX - p.x, t = p.z - b.minZ, bt = b.maxZ - p.z;
        const m = Math.min(l, rr, t, bt);
        if (m === l) { p.x = b.minX - r; res.nx = -1; res.nz = 0; }
        else if (m === rr) { p.x = b.maxX + r; res.nx = 1; res.nz = 0; }
        else if (m === t) { p.z = b.minZ - r; res.nx = 0; res.nz = -1; }
        else { p.z = b.maxZ + r; res.nx = 0; res.nz = 1; }
        res.pen = Math.max(res.pen, r);
      }
    }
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
  if (!slab(ox, dx, b.minX, b.maxX)) return Infinity;
  if (!slab(oy, dy, 0, b.h)) return Infinity;
  if (!slab(oz, dz, b.minZ, b.maxZ)) return Infinity;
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
