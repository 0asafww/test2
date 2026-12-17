import { describe, expect, it } from 'vitest';
import { NEIGHBOURS, findNeighbour, whereAt } from '../npcdata';
import { WM } from '../worldmap';
import { houseDoor, houseSites } from '../housing';
import { bizDoor } from '../business';

const same = (a: [number, number], b: [number, number]) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
const homeDoors = () => houseSites().map((s) => { const d = houseDoor(s.i); return [d.x, d.z] as [number, number]; });
const realWorkDoors = () => {
  const out: [number, number][] = [];
  for (const id of ['cafe', 'restaurant', 'barber', 'market', 'bank'] as const) out.push(bizDoor(id).spot);
  for (const k of ['hospital', 'police', 'gunshop', 'clothes', 'garage', 'club'] as const) {
    const p = WM.locs[k] as [number, number];
    out.push([p[0], p[1]]);
  }
  return out;
};

describe('şehir sakinleri programı', () => {
  it('kimlikler ve isimler benzersiz', () => {
    expect(NEIGHBOURS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(NEIGHBOURS.map((n) => n.id)).size).toBe(NEIGHBOURS.length);
    expect(new Set(NEIGHBOURS.map((n) => n.name)).size).toBe(NEIGHBOURS.length);
  });

  it('ev, iş ve uğrak yerleri gerçek bina kapılarıdır', () => {
    const homes = homeDoors(), works = realWorkDoors();
    for (const n of NEIGHBOURS) {
      // Ev kapısı satılık evlerin gerçek kapılarından biridir.
      expect(homes.some((d) => same(d, n.home)), `${n.id} ev`).toBe(true);
      // İş ve uğrak kapısı gerçek işletme/mekân kapı noktasıdır (rastgele yol kenarı değil).
      expect(works.some((d) => same(d, n.work)), `${n.id} iş`).toBe(true);
      expect(works.some((d) => same(d, n.spot.at)), `${n.id} uğrak`).toBe(true);
      // Uğradığı mekân iş yeriyle aynı kapı değildir.
      expect(Math.hypot(n.work[0] - n.spot.at[0], n.work[1] - n.spot.at[1])).toBeGreaterThan(0.5);
    }
  });

  it('vardiya saatinde işte', () => {
    const ayse = NEIGHBOURS[0];
    const w = whereAt(ayse, 10);
    expect(w.label).toBe('İşte');
    expect([w.x, w.z]).toEqual(ayse.work);
  });

  it('akşam sevdiği mekânda', () => {
    const ayse = NEIGHBOURS[0];
    const w = whereAt(ayse, 20);
    expect(w.label).toBe(ayse.spot.name);
    expect([w.x, w.z]).toEqual(ayse.spot.at);
  });

  it('gece evde, gece kuşu mekânda', () => {
    const day = NEIGHBOURS.find((n) => !n.nightOwl)!;
    expect(whereAt(day, 2).label).toBe('Evde');
    const owl = NEIGHBOURS.find((n) => n.nightOwl)!;
    expect(whereAt(owl, 2).label).toBe(owl.spot.name);
  });

  it('saat negatif/24+ olsa da normalize eder', () => {
    const n = NEIGHBOURS[0];
    expect(whereAt(n, 34).label).toBe(whereAt(n, 10).label);
    expect(whereAt(n, -14).label).toBe(whereAt(n, 10).label);
  });

  it('isimle arama Türkçe küçük harfle çalışır', () => {
    expect(findNeighbour('AYŞE')?.id).toBe('ayse');
    expect(findNeighbour('yok')).toBeUndefined();
  });
});
