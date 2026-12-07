// Tek yetkili para servisi. Bakiye asla negatif olmaz, NaN/negatif reddedilir,
// `once` anahtarı verilen işlemler ikinci kez düşülmez (çift ödeme koruması).
export interface MoneyEntry { t: number; d: number; bal: number; reason: string }

const MAX = 99_999_999;

export class Ledger {
  readonly log: MoneyEntry[] = [];
  private bal = 0;
  private seen = new Set<string>();

  constructor(start = 0) { this.balance = start; }

  get balance() { return this.bal; }
  set balance(v: number) {
    if (!Number.isFinite(v)) return;
    this.bal = Math.max(0, Math.min(MAX, Math.floor(v)));
  }

  canAfford(n: number) { return Number.isFinite(n) && n >= 0 && Math.floor(n) <= this.bal; }

  /** Para ekler; gerçekten eklenen miktarı döndürür. */
  earn(n: number, reason = 'earn'): number {
    if (!Number.isFinite(n) || n <= 0) return 0;
    const add = Math.min(Math.floor(n), MAX - this.bal);
    if (add <= 0) return 0;
    this.bal += add; this.push(add, reason);
    return add;
  }

  /** Tam tutarı düşer. Yetersizse hiçbir şey düşmez ve false döner. */
  charge(n: number, reason = 'charge', once?: string): boolean {
    if (!Number.isFinite(n) || n < 0) return false;
    const cost = Math.floor(n);
    if (once && this.seen.has(once)) return false;
    if (cost > this.bal) return false;
    if (once) this.seen.add(once);
    if (cost > 0) { this.bal -= cost; this.push(-cost, reason); }
    return true;
  }

  /** Bakiyenin elverdiği kadarını düşer (zorunlu ücretler: hastane, tutuklanma). */
  chargeUpTo(n: number, reason = 'charge'): number {
    if (!Number.isFinite(n) || n <= 0) return 0;
    const d = Math.min(this.bal, Math.floor(n));
    if (d <= 0) return 0;
    this.bal -= d; this.push(-d, reason);
    return d;
  }

  private push(d: number, reason: string) {
    this.log.push({ t: Date.now(), d, bal: this.bal, reason });
    if (this.log.length > 200) this.log.shift();
  }
}
