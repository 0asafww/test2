import { beforeEach, describe, expect, it } from 'vitest';
import { installStorage, type MemoryStorage } from './storage';
import { SAVE_VERSION, migrate, readSave, readSlot, slotInfo, writeSave, writeSlot } from '../save';

const N_OUTFITS = 5;
const KEY = 'neoncoast_save_v2';
let db: MemoryStorage;
beforeEach(() => { db = installStorage(); });

const valid = (over: Record<string, unknown> = {}) => ({
  v: 1, money: 500, mIdx: 2, storyDone: false, owned: [true, true, false, false, false],
  mag: [0, 7, 0, 0, 0], reserve: [0, 30, 0, 0, 0], hour: 19.5, outfit: 1,
  ownedOutfits: [true, true, false, false, false], packages: [1, 3], t: 1234, n: 7, ...over,
});

describe('save.migrate', () => {
  it('v1 kaydını v2 şemasına taşır', () => {
    const d = migrate(valid(), N_OUTFITS);
    expect(d).not.toBeNull();
    expect(d!.v).toBe(SAVE_VERSION);
    expect(d!.money).toBe(500);
    expect(d!.owned[0]).toBe(true);
    expect(d!.ownedOutfits).toHaveLength(N_OUTFITS);
  });

  it('bilinmeyen/gelecek sürümü reddeder', () => {
    expect(migrate(valid({ v: 9 }), N_OUTFITS)).toBeNull();
    expect(migrate(null, N_OUTFITS)).toBeNull();
    expect(migrate('kayıt', N_OUTFITS)).toBeNull();
  });

  it('bozuk alanları güvenli varsayılanlara çeker', () => {
    const d = migrate(valid({ money: -50, mIdx: 999, hour: 99, owned: 'x', packages: ['a', 2, -1] }), N_OUTFITS)!;
    expect(d.money).toBe(0);
    expect(d.mIdx).toBe(999);
    expect(d.hour).toBeGreaterThanOrEqual(0);
    expect(d.hour).toBeLessThan(24);
    expect(d.packages).toEqual([2]);
  });
});

describe('save.readSave / writeSave', () => {
  it('yazılan kayıt geri okunur ve doğrulanır', () => {
    const d = migrate(valid(), N_OUTFITS)!;
    expect(writeSave(KEY, d, N_OUTFITS)).toBe(true);
    const r = readSave(KEY, N_OUTFITS);
    expect(r?.from).toBe('main');
    expect(r?.data.money).toBe(500);
  });

  it('bozuk ana kayıtta yedeğe düşer ve bozuk kopyayı saklar', () => {
    const d = migrate(valid(), N_OUTFITS)!;
    writeSave(KEY, d, N_OUTFITS);                 // ilk yazım (yedek yok)
    writeSave(KEY, d, N_OUTFITS);                 // ikinci yazım: önceki iyi kayıt yedeğe
    db.setItem(KEY, '{bozuk');
    const r = readSave(KEY, N_OUTFITS);
    expect(r?.from).toBe('backup');
    expect(r?.data.money).toBe(500);
    expect(db.getItem(KEY + '_corrupt')).toBe('{bozuk');
  });

  it('geçersiz veri iyi kaydın üzerine yazılmaz', () => {
    const d = migrate(valid(), N_OUTFITS)!;
    writeSave(KEY, d, N_OUTFITS);
    const bad = { ...d, money: NaN } as unknown as typeof d;
    expect(writeSave(KEY, bad, N_OUTFITS)).toBe(false);
    expect(readSave(KEY, N_OUTFITS)?.data.money).toBe(500);
  });
});

describe('slotlar', () => {
  it('slotlar birbirinden bağımsızdır ve özet verir', () => {
    const a = migrate(valid({ money: 111 }), N_OUTFITS)!;
    const b = migrate(valid({ money: 222 }), N_OUTFITS)!;
    expect(writeSlot(1, a, N_OUTFITS)).toBe(true);
    expect(writeSlot(3, b, N_OUTFITS)).toBe(true);
    expect(readSlot(1, N_OUTFITS)?.data.money).toBe(111);
    expect(readSlot(2, N_OUTFITS)).toBeNull();
    expect(slotInfo(3, N_OUTFITS)?.money).toBe(222);
    expect(slotInfo(2, N_OUTFITS)).toBeNull();
  });
});
