import { beforeEach, describe, expect, it } from 'vitest';
import { installStorage } from './storage';
import { Ledger } from '../economy';

beforeEach(() => { installStorage(); });

describe('Ledger (tek yetkili para servisi)', () => {
  it('başlangıç bakiyesini kabul eder, negatifi kırpar', () => {
    expect(new Ledger(250).balance).toBe(250);
    expect(new Ledger(-5).balance).toBe(0);
    expect(new Ledger(NaN).balance).toBe(0);
  });

  it('earn yalnızca pozitif ve sonlu miktar ekler', () => {
    const l = new Ledger(10);
    expect(l.earn(5)).toBe(5);
    expect(l.balance).toBe(15);
    l.earn(-3); l.earn(NaN); l.earn(0);
    expect(l.balance).toBe(15);
  });

  it('charge yetersiz bakiyede hiçbir şey düşmez ve false döner', () => {
    const l = new Ledger(100);
    expect(l.charge(60)).toBe(true);
    expect(l.balance).toBe(40);
    expect(l.charge(41)).toBe(false);
    expect(l.balance).toBe(40);
  });

  it('once anahtarı çift ödemeyi engeller', () => {
    const l = new Ledger(500);
    expect(l.charge(100, 'shop', 'shop:w2')).toBe(true);
    expect(l.charge(100, 'shop', 'shop:w2')).toBe(false);
    expect(l.balance).toBe(400);
  });

  it('chargeUpTo bakiyenin elverdiği kadarını düşer', () => {
    const l = new Ledger(30);
    expect(l.chargeUpTo(200, 'hospital')).toBe(30);
    expect(l.balance).toBe(0);
    expect(l.chargeUpTo(50)).toBe(0);
  });

  it('bakiye üst sınırı aşmaz ve log tutulur', () => {
    const l = new Ledger(99_999_990);
    l.earn(1000, 'bonus');
    expect(l.balance).toBe(99_999_999);
    const last = l.log[l.log.length - 1];
    expect(last.reason).toBe('bonus');
    expect(last.bal).toBe(99_999_999);
  });
});
