// NPC günlük yaşamı: sakinlerin ev/iş/uğrak kapıları (gerçek bina kapıları),
// günlük program (sabah evden çıkış → iş; akşam işten çıkış → uğrak → ev),
// içeride kalma süreleri, görev merkezleri ve meslek park noktaları.
// Saf veri + saf fonksiyon: render yok, test edilebilir.
import { ROADS } from './roadgraph';
import { WM } from './worldmap';
import { houseDoor, houseSites } from './housing';
import { BIZ_SPECS, bizDoor } from './business';
import { siteByVenue } from './sitemap';
import type { VenueId } from './physics';
import type { DutyKind, PedDoor } from './types';

/** Gerçek bina kapısı olan işyeri/mekân noktaları. */
export const WORK_IDS = ['bank', 'cafe', 'restaurant', 'barber', 'market', 'pizzeria', 'hospital', 'police', 'gun', 'clothes', 'garage', 'club', 'firestation', 'gym', 'cityhall', 'school', 'mall', 'busstation', 'tow'] as const;
/** Sakinin uğradığı (akşam ziyaret ettiği) mekân kapıları. */
export const VISIT_IDS = ['cafe', 'restaurant', 'market', 'club', 'pizzeria', 'barber', 'bank'] as const;

const DOOR_NAME: Record<string, string> = {
  bank: 'Neon Bank', cafe: 'Café Luna', restaurant: 'Ristorante Costa', barber: 'Berber Salih', market: 'Neon Market',
  pizzeria: 'Pizza Napoli', hospital: 'Devlet Hastanesi', police: 'Neon Karakol', gun: 'Silah Dükkânı',
  clothes: 'Moda Butik', garage: 'Garaj', club: 'Neon Club', firestation: 'İtfaiye',
};

export function doorNode(x: number, z: number) { return ROADS.nearest(x, z); }
/** Kapı noktası mı: ev kapısı ya da işyeri/mekân kapısı (g.spots içinde). */
export function isDoorSpot(id: string) {
  return id.startsWith('ev') || (WORK_IDS as readonly string[]).includes(id) || (VISIT_IDS as readonly string[]).includes(id);
}

function yawToRoad(x: number, z: number, node: number, fallback = 0) {
  const n = ROADS.nodes[node];
  if (!n) return fallback;
  const dx = n.x - x, dz = n.z - z, l = Math.hypot(dx, dz);
  return l > 0.5 ? Math.atan2(dx, dz) : fallback;
}

export interface DoorSets { homes: PedDoor[]; works: PedDoor[]; visits: PedDoor[] }

/**
 * Gerçek bina kapıları: evler houseSites'tan (kapı yönü houseDoor), işletme ve
 * mekânlar şehirdeki kapı noktalarından (bizDoor/spot). Yol düğümü en yakın
 * sokak düğümüdür; yola bağlanmayan nokta alınmaz. Aynı kapı iki kez sayılmaz.
 */
export function doorSets(spots: readonly { id: string; x: number; z: number }[]): DoorSets {
  const homes: PedDoor[] = [], works: PedDoor[] = [], visits: PedDoor[] = [];
  for (const s of houseSites()) {
    const d = houseDoor(s.i);
    const node = doorNode(d.x, d.z);
    if (node < 0) continue;
    homes.push({ id: 'ev' + s.i, name: 'Ev', x: d.x, z: d.z, yaw: d.yaw, node });
  }
  const seen = new Set<string>();
  for (const s of spots) {
    if (s.id.startsWith('ev')) continue;
    const isWork = (WORK_IDS as readonly string[]).includes(s.id), isVisit = (VISIT_IDS as readonly string[]).includes(s.id);
    if (!isWork && !isVisit) continue;
    const key = s.id + ':' + Math.round(s.x) + ',' + Math.round(s.z);
    if (seen.has(key)) continue;
    seen.add(key);
    const node = doorNode(s.x, s.z);
    if (node < 0) continue;
    let yaw = yawToRoad(s.x, s.z, node), name = DOOR_NAME[s.id] ?? s.id;
    if (s.id in BIZ_SPECS) {
      const id = s.id as keyof typeof BIZ_SPECS;
      yaw = bizDoor(id).exit.yaw;
      name = DOOR_NAME[id] ?? BIZ_SPECS[id].name;
    } else {
      // Şehir planındaki hizmet yapısı (kütüphane, otogar, belediye...): kapı yönü
      // ve adı Site kaydından gelir.
      const site = siteByVenue(s.id as VenueId);
      if (site) { yaw = site.doorYaw; name = site.title; }
    }
    const door: PedDoor = { id: s.id, name, x: s.x, z: s.z, yaw, node };
    if (isWork) works.push(door);
    if (isVisit) visits.push({ ...door });
  }
  return { homes, works, visits };
}

function pickDoor(list: readonly PedDoor[], x: number, z: number, maxD: number, rnd: () => number, skipId?: string): PedDoor | null {
  if (!list.length) return null;
  const cand = list.filter((d) => d.id !== skipId);
  const pool = cand.length ? cand : list;
  const near = pool.filter((d) => Math.hypot(d.x - x, d.z - z) <= maxD);
  const use = (near.length ? near : pool).slice().sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  const n = Math.min(3, use.length);
  return use[Math.min(n - 1, Math.max(0, Math.floor(rnd() * n)))];
}

/** Sakin için kapılar: ev, iş ve uğrak yeri gerçek bina kapılarından seçilir. */
export function pickSched(sets: DoorSets, x: number, z: number, rnd: () => number): { home: PedDoor; work: PedDoor; visit: PedDoor } | null {
  const home = pickDoor(sets.homes, x, z, 480, rnd);
  const work = pickDoor(sets.works, x, z, 560, rnd, home?.id);
  const visit = pickDoor(sets.visits, x, z, 520, rnd, work?.id);
  if (!home || !work || !visit) return null;
  return { home, work, visit };
}

export type RoutineName = 'ev' | 'iş' | 'ziyaret';
export interface RoutineGoal { name: RoutineName; door: PedDoor }
const nh = (h: number) => ((h % 24) + 24) % 24;

/**
 * Günlük program: sabah evden çıkıp işe, akşam işten çıkıp uğradığı yere, gece eve.
 * `cur`, yol üstündeki NPC'nin vardığı hedefi: pencere kapansa da (iş 9.5-17.5,
 * ev 5.5-6.5) hedefe varana kadar (kendi çıkış saatine dek) hedefi kaybetmez.
 */
export function routineGoal(sc: { home: PedDoor; work: PedDoor; visit: PedDoor }, h: number, cur?: RoutineName | null): RoutineGoal | null {
  const hh = nh(h);
  if (hh >= 6.5 && hh < 9.5) return { name: 'iş', door: sc.work };
  if (hh >= 17.5 && hh < 20.5) return { name: 'ziyaret', door: sc.visit };
  if (hh >= 21.5 || hh < 5.5) return { name: 'ev', door: sc.home };
  if (cur === 'iş' && hh >= 9.5 && hh < 17.5) return { name: 'iş', door: sc.work };
  if (cur === 'ziyaret' && hh >= 20.5 && hh < 21.3) return { name: 'ziyaret', door: sc.visit };
  if (cur === 'ev' && hh >= 5.5 && hh < 6.5) return { name: 'ev', door: sc.home };
  return null;
}

/** Hedefe varınca binada ne zamana kadar kalınır (çıkış saati, 0-24). */
export function stayUntil(name: RoutineName): number {
  if (name === 'iş') return 17.5;
  if (name === 'ziyaret') return 21.3;
  return 6.5;
}

/** Saate göre sakinin o an binada olması gereken yer (spawn uyumu için). */
export function insideAt(sc: { home: PedDoor; work: PedDoor; visit: PedDoor }, h: number): { name: RoutineName; door: PedDoor; until: number } | null {
  const hh = nh(h);
  if (hh >= 9.5 && hh < 17.5) return { name: 'iş', door: sc.work, until: 17.5 };
  if (hh >= 21.5 || hh < 6.5) return { name: 'ev', door: sc.home, until: 6.5 };
  return null;
}

export interface DutyCenter {
  kind: DutyKind; x: number; z: number; yaw: number;
  /** Merkezin otoparkı (görev aracı burada durur). */
  park: [number, number];
  /** Nöbetçilerin merkez önünde durduğu noktalar. */
  stands: [number, number][];
  ped: 'cop' | 'doc'; name: string;
}

/**
 * Görev merkezi: polis/hastane/itfaiye kendi merkezinde (en yakın polis /
 * hastane / itfaiye noktası; itfaiye yoksa hastane) nöbet tutar. Merkezin
 * otoparkı ve nöbetçi duruş noktaları döner.
 */
export function dutyCenter(kind: DutyKind, spots: readonly { id: string; x: number; z: number }[], x: number, z: number): DutyCenter | null {
  const ids = kind === 'police' ? ['police'] : kind === 'med' ? ['hospital'] : ['firestation', 'hospital'];
  // Merkezler arasından olaya/oyuncuya EN YAKIN olanı seçilir: şehirde itfaiye
  // binası yoksa (başka kasabadaki istasyon uzaksa) en yakın hastane merkez olur.
  let s: { id: string; x: number; z: number } | null = null, bd = Infinity;
  for (const q of spots) {
    if (!(ids as readonly string[]).includes(q.id)) continue;
    const d = Math.hypot(q.x - x, q.z - z);
    if (d < bd) { bd = d; s = q; }
  }
  if (!s) return null;
  const ped: 'cop' | 'doc' = kind === 'police' ? 'cop' : 'doc';
  const name = kind === 'police' ? 'Memur' : kind === 'fire' ? 'İtfaiyeci' : 'Sağlıkçı';
  const park: [number, number] = kind === 'fire' ? [s.x - 14, s.z - 3] : [s.x + 12, s.z - 3];
  const stands: [number, number][] = [[s.x + 4.8, s.z - 1.5], [s.x - 4.8, s.z - 3.4]];
  return { kind, x: s.x, z: s.z, yaw: 0, park, stands, ped, name };
}

export type JobParkKind = 'taxi' | 'garbage';
export interface JobPark { x: number; z: number; yaw: number; tx: number; tz: number; nx: number; nz: number }

/**
 * Meslek park noktası: şehir içi bir sokağın kenarında (kaldırıma yakın),
 * yola bağlı boş alan. Taksi durağı şehir merkezine, çöp toplama noktası
 * sanayi bölgesine yakın seçilir; su ve diğer noktalar denetlenir.
 */
export function jobPark(kind: JobParkKind, avoid: readonly [number, number][] = []): JobPark | null {
  const city = WM.roads.hubs[0];
  if (!city) return null;
  let target = { x: city.x, z: city.z };
  if (kind === 'garbage') {
    const d = (WM.roads.city?.districts ?? []).find((q) => q.kind === 'industry');
    if (d) target = { x: d.x, z: d.z };
  }
  let best: JobPark | null = null, bs = 1e9;
  for (const e of WM.roads.edges) {
    if (!e.street || e.street === 'circle' || e.street === 'parkway' || e.len < 60) continue;
    const n = e.xs.length, step = Math.max(1, Math.ceil(n / 8));
    for (let i = 2; i < n - 2; i += step) {
      const x0 = e.xs[i], z0 = e.zs[i];
      const dx = e.xs[i + 1] - e.xs[i - 1], dz = e.zs[i + 1] - e.zs[i - 1], l = Math.hypot(dx, dz) || 1;
      const tx = dx / l, tz = dz / l, nx = -tz, nz = tx, half = e.width / 2;
      for (const side of [1, -1]) {
        const px = x0 + nx * side * (half - 1.9), pz = z0 + nz * side * (half - 1.9);
        const dc = Math.hypot(px - city.x, pz - city.z);
        if (dc > city.radius * 0.95 || dc < 45) continue;
        if (WM.map.isWater(px, pz) || !WM.map.inBounds(px, pz) || WM.roads.groundAt(px, pz) < 0.5) continue;
        if (avoid.some(([ax, az]) => Math.hypot(ax - px, az - pz) < 70)) continue;
        const hit = WM.roads.nearest(px, pz, 24, false);
        if (hit && hit.edge !== e.id && hit.d < half + 6) continue;
        const yaw = side > 0 ? Math.atan2(tx, tz) : Math.atan2(-tx, -tz);
        const score = Math.hypot(px - target.x, pz - target.z);
        if (score < bs) { bs = score; best = { x: px, z: pz, yaw, tx, tz, nx: nx * side, nz: nz * side }; }
      }
    }
  }
  return best;
}
