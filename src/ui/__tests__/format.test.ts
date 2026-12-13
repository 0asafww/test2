import { describe, expect, it } from 'vitest';
import { dist, eta, keyName, money, moneyDelta, pct, promptText } from '../format';

describe('para biçimi', () => {
  it('tek biçim: binlik ayırıcı ve dolar işareti', () => {
    expect(money(0)).toBe('$0');
    expect(money(900)).toBe('$900');
    expect(money(12345)).toBe('$12.345');
    expect(money(999999)).toBe('$999.999');
  });
  it('negatif ve geçersiz değerleri güvenle biçimler', () => {
    expect(money(-40)).toBe('-$40');
    expect(money(Number.NaN)).toBe('$0');
    expect(money(12.6)).toBe('$13');
  });
  it('kazanç/kayıp işareti her zaman yazılır', () => {
    expect(moneyDelta(120)).toBe('+$120');
    expect(moneyDelta(-30)).toBe('-$30');
    expect(moneyDelta(0)).toBe('+$0');
  });
});

describe('mesafe ve süre', () => {
  it('bir kilometreden sonra km, öncesinde metre', () => {
    expect(dist(840)).toBe('840 m');
    expect(dist(999)).toBe('999 m');
    expect(dist(1234)).toBe('1,2 km');
    expect(dist(-5)).toBe('0 m');
  });
  it('süre tam dakikaya yuvarlanır', () => {
    expect(eta(0)).toBe('0 dk');
    expect(eta(11.6)).toBe('12 dk');
    expect(eta(Number.NaN)).toBe('0 dk');
  });
  it('yüzde 0..1 aralığına kırpılır', () => {
    expect(pct(0.62)).toBe('%62');
    expect(pct(2)).toBe('%100');
    expect(pct(-1)).toBe('%0');
  });
});

describe('tuş ipuçları', () => {
  it('tuş kodlarını kısa ada çevirir', () => {
    expect(keyName('KeyW')).toBe('W');
    expect(keyName('Digit3')).toBe('3');
    expect(keyName('ShiftLeft')).toBe('SHIFT SOL');
  });
  it('masaüstünde tuşu, dokunmatikte yalnız eylemi gösterir', () => {
    expect(promptText('Araca bin', 'F', false)).toBe('[F] Araca bin');
    expect(promptText('Araca bin', 'F', true)).toBe('Araca bin');
  });
});
