import { describe, expect, it } from 'vitest';
import { NEIGHBOURS, findNeighbour, whereAt } from '../npcdata';

describe('şehir sakinleri programı', () => {
  it('kimlikler ve isimler benzersiz', () => {
    expect(NEIGHBOURS.length).toBeGreaterThanOrEqual(8);
    expect(new Set(NEIGHBOURS.map((n) => n.id)).size).toBe(NEIGHBOURS.length);
    expect(new Set(NEIGHBOURS.map((n) => n.name)).size).toBe(NEIGHBOURS.length);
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
