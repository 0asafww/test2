import { describe, expect, it } from 'vitest';
import { pickVictim, voicePriority } from '../voicelimit';

describe('ses sınırı seçimi', () => {
  it('boş listede kimseyi kesmez', () => {
    expect(pickVictim([], 5)).toBe(-1);
  });

  it('aynı öncelikte yeni ses çalınmaz', () => {
    expect(pickVictim([{ prio: 5 }, { prio: 5 }], 5)).toBe(-1);
  });

  it('daha öncelikli ses en düşük öncelikliyi keser', () => {
    const idx = pickVictim([{ prio: 3 }, { prio: 9 }, { prio: 1 }], 8);
    expect(idx).toBe(2);
  });

  it('yakın ses uzaktan yüksek öncelik alır', () => {
    expect(voicePriority(0, 0)).toBe(10);
    expect(voicePriority(0, 60)).toBe(5);
    expect(voicePriority(0, 500)).toBe(0);
    expect(voicePriority(0, 500) < voicePriority(0, 10)).toBe(true);
  });
});
