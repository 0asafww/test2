// Şehir sakinleri: kimlik, ev, iş, sevdiği mekân ve saatlik program. Saf veri + saf fonksiyon
// (render yok, test edilebilir). Telefon "nerede?" uygulaması ve NPC hedef seçimi buradan beslenir.
import { cityRoadside, WM } from './worldmap';

export interface Neighbour {
  id: string;
  name: string;
  home: [number, number];
  work: [number, number];
  /** Akşam gittiği mekânın adı ve konumu. */
  spot: { name: string; at: [number, number] };
  /** Çalışma saatleri [başlangıç, bitiş] (0-24). */
  shift: [number, number];
  /** Gece evde mi? (gece çalışanlar için false) */
  nightOwl?: boolean;
}

export const NEIGHBOURS: Neighbour[] = [
  { id: 'ayse', name: 'Ayşe', home: cityRoadside(1, 18, 1), work: cityRoadside(4, 12, -1), spot: { name: 'Café Luna', at: cityRoadside(7, 16, 1) }, shift: [9, 17] },
  { id: 'mert', name: 'Mert', home: cityRoadside(9, 18, -1), work: cityRoadside(12, 12, 1), spot: { name: 'Neon Arcade', at: cityRoadside(15, 16, -1) }, shift: [12, 20] },
  { id: 'lale', name: 'Lale', home: cityRoadside(3, 22, 1), work: cityRoadside(6, 12, -1), spot: { name: 'Moda Butik', at: WM.locs.clothes }, shift: [10, 18] },
  { id: 'kerem', name: 'Kerem', home: WM.locs.start, work: cityRoadside(10, 12, 1), spot: { name: 'Okyanus Bulvarı', at: cityRoadside(13, 30, 1) }, shift: [8, 16] },
  { id: 'deniz', name: 'Deniz', home: cityRoadside(5, 22, -1), work: cityRoadside(8, 14, 1), spot: { name: 'Gün Batımı Plajı', at: WM.locs.pier }, shift: [11, 19] },
  { id: 'ece', name: 'Ece', home: cityRoadside(11, 20, 1), work: cityRoadside(14, 14, -1), spot: { name: 'Liman', at: WM.locs.dock }, shift: [7, 15] },
  { id: 'burak', name: 'Burak', home: cityRoadside(2, 24, -1), work: cityRoadside(16, 12, 1), spot: { name: 'Spor Salonu', at: WM.locs.garage }, shift: [14, 22] },
  { id: 'selin', name: 'Selin', home: cityRoadside(17, 20, -1), work: cityRoadside(19, 14, 1), spot: { name: 'Palmiye Caddesi', at: cityRoadside(21, 28, 1) }, shift: [21, 1], nightOwl: true },
];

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
