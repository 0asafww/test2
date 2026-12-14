import { describe, expect, it } from 'vitest';
import { levelOf, levelMult, jobPay, stopQueue, busExchange, CARRY_MAX, VAN_CAP, BUS_CAP, JOBS } from '../jobs';

describe('meslekler', () => {
  it('tecrübe seviyeyi büyütür, seviye kazancı', () => {
    expect(levelOf(0)).toBe(1);
    expect(levelOf(30)).toBe(2);
    expect(levelOf(120)).toBe(3);
    expect(levelOf(1e9)).toBe(12);
    expect(levelOf(NaN)).toBe(1);
    expect(levelMult(1)).toBe(1);
    expect(levelMult(4)).toBeGreaterThan(levelMult(2));
  });

  it('ücret taban + mesafe, seviye ve kaliteyle artar', () => {
    const a = jobPay(30, 200, 1);
    expect(a).toBeGreaterThan(30);
    expect(jobPay(30, 200, 3)).toBeGreaterThan(a);
    expect(jobPay(30, 200, 1, 0.5)).toBeLessThan(a);
    // Kalite alt/üst sınırı aşmaz (soğuk pizza ücreti sıfırlamaz).
    expect(jobPay(30, 0, 1, 0)).toBeGreaterThan(0);
    expect(Number.isFinite(jobPay(30, -50, 1))).toBe(true);
  });

  it('durakta bekleyen yolcu 0 ile sınır arasında, bazen hiç yok', () => {
    let zero = 0;
    for (let i = 0; i < 400; i++) {
      const n = stopQueue(() => (i % 100) / 100);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(5);
      if (n === 0) zero++;
    }
    expect(zero).toBeGreaterThan(0);
  });

  it('otobüs durağında inen yer açar, kapasite dolmadan binen alınır', () => {
    // Dolu otobüs: inen kadar yer açılır, kapasite aşılmaz.
    const full = busExchange(BUS_CAP, 9, BUS_CAP, () => 0.5);
    expect(full.alight).toBeGreaterThan(0);
    expect(full.onboard).toBeLessThanOrEqual(BUS_CAP);
    // Boş otobüs, boş durak: kimse binmez, inmez.
    expect(busExchange(0, 0, BUS_CAP, () => 0.9)).toEqual({ alight: 0, board: 0, onboard: 0 });
    // Kapasite sınırı: 30 bekleyen olsa da en fazla boş yer kadar biner.
    const cap = busExchange(0, 30, BUS_CAP, () => 0.99);
    expect(cap.board).toBe(BUS_CAP);
  });

  it('taşıma ve kamyonet kapasitesi makul', () => {
    expect(CARRY_MAX).toBeGreaterThan(0);
    expect(CARRY_MAX).toBeLessThan(VAN_CAP);
    expect(VAN_CAP).toBeLessThanOrEqual(12);
  });

  it('yedi meslek tanımlı: taksi, pizza, otobüs, kargo, çöp, çekici, soygun', () => {
    expect(JOBS.map((j) => j.id).sort()).toEqual(['bus', 'cargo', 'garbage', 'heist', 'pizza', 'taxi', 'tow']);
    for (const j of JOBS) expect(j.name.length).toBeGreaterThan(2);
  });
});
