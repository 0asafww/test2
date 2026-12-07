// Şehir sakinleri: kimlik, ev, iş, sevdiği mekân ve saatlik program. Saf veri + saf fonksiyon
// (render yok, test edilebilir). Telefon "nerede?" uygulaması ve NPC hedef seçimi buradan beslenir.
import { blockC, roadC } from './physics';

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
  { id: 'ayse', name: 'Ayşe', home: [blockC(2) + 10, blockC(6) - 8], work: [roadC(3) + 7, roadC(2) + 7], spot: { name: 'Café Luna', at: [blockC(5) - 12, blockC(3) + 9] }, shift: [9, 17] },
  { id: 'mert', name: 'Mert', home: [blockC(6) - 6, blockC(1) + 9], work: [blockC(4) + 4, blockC(4) - 10], spot: { name: 'Neon Arcade', at: [blockC(4) + 6, blockC(4) + 6] }, shift: [12, 20] },
  { id: 'lale', name: 'Lale', home: [blockC(1) + 8, blockC(2) + 6], work: [roadC(6) - 7, roadC(5) - 7], spot: { name: 'Moda Butik', at: [blockC(3) - 9, blockC(5) + 8] }, shift: [10, 18] },
  { id: 'kerem', name: 'Kerem', home: [blockC(7) - 9, blockC(7) - 7], work: [roadC(2) + 7, roadC(1) + 7], spot: { name: 'Okyanus Bulvarı', at: [blockC(5), blockC(6)] }, shift: [8, 16] },
  { id: 'deniz', name: 'Deniz', home: [roadC(4) + 7, blockC(0) + 7], work: [blockC(0) - 8, blockC(4) - 8], spot: { name: 'Gün Batımı Plajı', at: [-370, 20] }, shift: [11, 19] },
  { id: 'ece', name: 'Ece', home: [blockC(3) - 8, blockC(3) + 8], work: [blockC(6) + 9, blockC(2) - 9], spot: { name: 'Liman', at: [blockC(0) + 6, blockC(6) - 6] }, shift: [7, 15] },
  { id: 'burak', name: 'Burak', home: [blockC(5) + 7, blockC(0) - 7], work: [roadC(7) + 7, roadC(3) - 7], spot: { name: 'Spor Salonu', at: [blockC(2) + 9, blockC(2) - 9] }, shift: [14, 22] },
  { id: 'selin', name: 'Selin', home: [blockC(0) + 9, blockC(1) + 9], work: [blockC(5) - 7, blockC(5) + 7], spot: { name: 'Palmiye Caddesi', at: [blockC(7), blockC(4)] }, shift: [22, 6], nightOwl: true },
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
