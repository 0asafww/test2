import { describe, expect, it } from 'vitest';
import { nextWantedLevel } from '../wanted';

describe('aranma seviyesi', () => {
  it('adım başına en fazla bir yıldız yükselir', () => {
    expect(nextWantedLevel(0, 4)).toBe(1);
    expect(nextWantedLevel(1, 4)).toBe(2);
    expect(nextWantedLevel(2, 4)).toBe(3);
    expect(nextWantedLevel(4, 4)).toBe(4);
  });

  it('hedefin üstüne çıkmaz ve geri inmez', () => {
    expect(nextWantedLevel(3, 1)).toBe(3);
    expect(nextWantedLevel(5, 5)).toBe(5);
    expect(nextWantedLevel(0, 0)).toBe(0);
  });
});