import { describe, expect, it } from 'vitest';
import { VENUES, inInteriorDistrict } from '../physics';
import { ROOMS } from '../venuedef';

describe('mekân odaları', () => {
  it('pizza şubesi bina içi odası tanımlı', () => {
    const room = ROOMS.pizzeria;
    expect(room).toBeTruthy();
    // Tezgâh, fırın, masalar ve vitrin: oda boş bir kutu değil.
    expect(room!.items.length).toBeGreaterThan(15);
    expect(room!.items.some((i) => i.k === 'sign' && i.text.includes('PIZZA'))).toBe(true);
    const v = VENUES.pizzeria;
    expect(inInteriorDistrict(v.x, v.z)).toBe(true);
    // Kapıdan girilen oda: başlık ve ölçü var.
    expect(v.title.length).toBeGreaterThan(5);
    expect(v.hx).toBeGreaterThan(4);
    expect(v.hz).toBeGreaterThan(4);
  });

  it('her eşya odanın ölçüsünün içinde kalır', () => {
    for (const [id, def] of Object.entries(ROOMS)) {
      const v = VENUES[id as keyof typeof VENUES];
      expect(v).toBeTruthy();
      // Pizza şubesi kapıdan girilen yeni oda: eşya duvarların içinde kalır.
      const pad = id === 'pizzeria' ? 0.5 : 4;
      for (const it of def!.items) {
        if (it.k === 'prop') {
          expect(Math.abs(it.x)).toBeLessThanOrEqual(v.hx + pad);
          expect(Math.abs(it.z)).toBeLessThanOrEqual(v.hz + pad);
        } else if (it.k === 'box') {
          expect(Math.abs(it.x) + it.w / 2).toBeLessThanOrEqual(v.hx + pad);
          expect(Math.abs(it.z) + it.d / 2).toBeLessThanOrEqual(v.hz + pad);
        }
      }
    }
  });

  it('odalar birbirine girmez (her mekân ayrı)', () => {
    const ids = Object.keys(VENUES) as (keyof typeof VENUES)[];
    for (let a = 0; a < ids.length; a++) {
      for (let b = a + 1; b < ids.length; b++) {
        const A = VENUES[ids[a]], B = VENUES[ids[b]];
        const ox = Math.abs(A.x - B.x) < A.hx + B.hx + 4;
        const oz = Math.abs(A.z - B.z) < A.hz + B.hz + 4;
        expect(ox && oz).toBe(false);
      }
    }
  });
});
