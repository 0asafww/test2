// Şehir sakinleri: kimlik, ev, iş, sevdiği mekân ve saatlik program. Ev, iş ve
// uğrak yeri gerçek bina kapılarıdır (ev: satılık evlerin gerçek kapıları;
// iş/uğrak: şehirdeki işletme binalarının ve mekânların kapı noktaları).
// Saf veri + saf fonksiyon (render yok, test edilebilir). Telefon "nerede?"
// uygulaması ve NPC hedef seçimi buradan beslenir.
import { WM, cityRoadside } from './worldmap';
import { houseDoor, houseSites } from './housing';
import { BIZ_SPECS, bizDoor } from './business';

export interface Neighbour {
  id: string;
  name: string;
  home: [number, number];
  work: [number, number];
  /** Akşam gittiği mekânın adı ve kapısı. */
  spot: { name: string; at: [number, number] };
  /** Çalışma saatleri [başlangıç, bitiş] (0-24). */
  shift: [number, number];
  /** Gece evde mi? (gece çalışanlar için false) */
  nightOwl?: boolean;
}

interface DoorAt { name: string; x: number; z: number }

/**
 * Gerçek bina kapıları: işletme binaları (kafe, restoran, berber, market,
 * banka) gerçek binalarının kapı noktaları; diğer mekânlar (hastane, karakol,
 * dükkânlar, kulüp) şehirdeki kapı işaretçileri. Evler satılık evlerin gerçek
 * kapılarıdır (houseDoor); hiç ev yoksa eski yol kenarı yedeğine düşülür.
 */
function doorList(): { work: DoorAt[]; visit: DoorAt[]; home: DoorAt[] } {
  const work: DoorAt[] = [], visit: DoorAt[] = [], home: DoorAt[] = [];
  for (const id of ['cafe', 'restaurant', 'barber', 'market', 'bank'] as const) {
    const d = bizDoor(id), sp = BIZ_SPECS[id];
    const door: DoorAt = { name: sp.name, x: d.spot[0], z: d.spot[1] };
    work.push(door); visit.push(door);
  }
  const venue: [keyof typeof WM.locs, string, boolean][] = [
    ['hospital', 'Devlet Hastanesi', false], ['police', 'Neon Karakol', false],
    ['gunshop', 'Silah Dükkânı', false], ['clothes', 'Moda Butik', false],
    ['garage', 'Garaj', false], ['club', 'Neon Club', true],
  ];
  for (const [k, name, isVisit] of venue) {
    const p = WM.locs[k] as [number, number];
    const door: DoorAt = { name, x: p[0], z: p[1] };
    work.push(door);
    if (isVisit) visit.push(door);
  }
  for (const s of houseSites()) {
    const d = houseDoor(s.i);
    home.push({ name: 'Ev', x: d.x, z: d.z });
  }
  if (!home.length) for (let i = 0; i < 8; i++) {
    const p = cityRoadside(i + 2, 20, i % 2 ? 1 : -1);
    home.push({ name: 'Ev', x: p[0], z: p[1] });
  }
  return { work, visit, home };
}
const DOORS = doorList();

const RESIDENTS: [string, string, [number, number], boolean?][] = [
  ['ayse', 'Ayşe', [9, 17]],
  ['mert', 'Mert', [12, 20]],
  ['lale', 'Lale', [10, 18]],
  ['kerem', 'Kerem', [8, 16]],
  ['deniz', 'Deniz', [11, 19]],
  ['ece', 'Ece', [7, 15]],
  ['burak', 'Burak', [14, 22]],
  ['selin', 'Selin', [21, 1], true],
];

export const NEIGHBOURS: Neighbour[] = RESIDENTS.map(([id, name, shift, nightOwl], i): Neighbour => {
  const h = DOORS.home[i % DOORS.home.length];
  const w = DOORS.work[(i * 3) % DOORS.work.length];
  // Uğradığı mekân iş yeriyle aynı kapı olmasın.
  let v = DOORS.visit[(i + 2) % DOORS.visit.length];
  if (v.x === w.x && v.z === w.z) v = DOORS.visit[(i + 3) % DOORS.visit.length];
  return {
    id, name,
    home: [h.x, h.z],
    work: [w.x, w.z],
    spot: { name: v.name, at: [v.x, v.z] },
    shift,
    nightOwl,
  };
});

export interface Whereabouts { name: string; x: number; z: number; label: string }

const HOME_HOURS = (h: number, s: [number, number]) => s[0] > s[1]
  ? (h >= s[0] || h < s[1])   // gece vardiyası
  : h >= s[0] && h < s[1];

/** Saate göre kişinin nerede olduğu: iş / sevdiği mekân / ev. */
export function whereAt(n: Neighbour, hour: number): Whereabouts {
  const h = ((hour % 24) + 24) % 24;
  if (HOME_HOURS(h, n.shift)) return { name: n.name, x: n.work[0], z: n.work[1], label: 'İşte' };
  if (h >= 18 && h < 23) return { name: n.name, x: n.spot.at[0], z: n.spot.at[1], label: n.spot.name };
  if (h >= 23 || h < 7) {
    if (n.nightOwl) return { name: n.name, x: n.spot.at[0], z: n.spot.at[1], label: n.spot.name };
    return { name: n.name, x: n.home[0], z: n.home[1], label: 'Evde' };
  }
  return { name: n.name, x: n.home[0], z: n.home[1], label: 'Evde' };
}

export function findNeighbour(name: string): Neighbour | undefined {
  const q = name.trim().toLocaleLowerCase('tr');
  return NEIGHBOURS.find((n) => n.name.toLocaleLowerCase('tr') === q || n.id === q);
}
