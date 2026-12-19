import { describe, expect, it } from 'vitest';
import { SITES, CITY_SITES, siteByVenue } from '../sitemap';
import { VENUES, type VenueId } from '../physics';
import { WM } from '../worldmap';
import { houseDoorFrom, HOUSES } from '../housing';

describe('şehir planı bağlantıları', () => {
  it('her girişi olan işletmenin şehirde gerçek bir yapısı var', () => {
    const ids: VenueId[] = ['police', 'hospital', 'firestation', 'bank', 'gun', 'clothes', 'club', 'restaurant', 'market', 'barber', 'gym', 'pizzeria', 'cityhall', 'school', 'mall', 'busstation', 'tow'];
    for (const id of ids) {
      const s = siteByVenue(id);
      expect(s, `eksik yapı: ${id}`).toBeTruthy();
      expect(s!.venue).toBe(id);
      expect(s!.w).toBeGreaterThan(10);
      expect(s!.d).toBeGreaterThan(8);
      expect(s!.bays.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('yapılar, kapılar ve araç alanları çakışmaz', () => {
    for (const s of CITY_SITES) {
      expect(s.top).toBeGreaterThan(s.y0 + 3);
      // Kapı binanın önünde, gövdenin dışında.
      const dist = Math.hypot(s.x - s.cx, s.z - s.cz);
      expect(dist).toBeGreaterThan(s.d / 2 + 2);
      for (const b of s.bays) {
        expect(Math.hypot(b.x - s.x, b.z - s.z)).toBeLessThan(s.w * 1.7);
      }
    }
    for (let i = 0; i < CITY_SITES.length; i++) for (let j = i + 1; j < CITY_SITES.length; j++) {
      const a = CITY_SITES[i], b = CITY_SITES[j];
      expect(Math.hypot(a.cx - b.cx, a.cz - b.cz), `${a.id} / ${b.id}`).toBeGreaterThan((a.radius + b.radius) * 0.55);
    }
  });

  it('mahallelerin kendi hizmet yapıları var', () => {
    const hubs = WM.roads.hubs.map((h, i) => ({ h, i })).filter(({ h, i }) => i > 0 && Math.hypot(h.x - WM.roads.hubs[0].x, h.z - WM.roads.hubs[0].z) >= 220);
    for (const { i } of hubs) {
      for (const id of ['hospital', 'police', 'firestation', 'garage']) {
        expect(SITES.some((s) => s.hub === i && s.id === id), `${id} @ hub ${i}`).toBe(true);
      }
    }
  });

  it('ev ilanları gerçek şehir binalarına bağlanır', () => {
    const fake = [
      { x: 0, z: 0, w: 12, d: 10, ang: 0, kind: 'house', seed: 5 },
      { x: 60, z: 20, w: 14, d: 12, ang: 0, kind: 'villa', seed: 2 },
      { x: 120, z: -40, w: 12, d: 10, ang: 0, kind: 'tower', seed: 1 },
      { x: 180, z: 30, w: 14, d: 12, ang: 0, kind: 'duplex', seed: 9 },
    ];
    const roads = { nearest: () => ({ x: 0, z: 20, d: 20 }) };
    const doors = HOUSES.map((_, i) => houseDoorFrom(fake, roads, i));
    expect(doors.every(Boolean)).toBe(true);
    expect(new Set(doors.map((d) => `${d!.x.toFixed(1)},${d!.z.toFixed(1)}`)).size).toBeGreaterThan(1);
    for (const d of doors) {
      const near = fake.some((b) => b.kind !== 'tower' && Math.hypot(d!.x - b.x, d!.z - b.z) < 14);
      expect(near).toBe(true);
    }
  });

  it('tüm iç mekânlar ayrı odalarda tanımlı', () => {
    for (const id of Object.keys(VENUES)) expect(VENUES[id as VenueId].hx).toBeGreaterThan(4);
  });
});
