// Arayüzde tek biçim kaynağı: para, mesafe, süre, yüzde ve tuş ipucu.
// Saf fonksiyonlar: React'e bağlı değil, test edilebilir (src/ui/__tests__/format.test.ts).
export const VERSION = '0.5';

/** 12345 -> "12.345" (binlik ayırıcı sabit; cihaz yereline bağlı değil). */
function group(n: number): string {
  return String(Math.abs(Math.round(n))).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

/** Para: tek biçim. Örnek: 12345 -> "$12.345", -40 -> "-$40" */
export function money(n: number): string {
  const v = Number.isFinite(n) ? Math.round(n) : 0;
  return (v < 0 ? '-' : '') + '$' + group(v);
}

/** Kazanç/kayıp işareti: +$120 / -$30 */
export function moneyDelta(n: number): string {
  const v = Number.isFinite(n) ? Math.round(n) : 0;
  return (v < 0 ? '-' : '+') + money(Math.abs(v));
}

/** Mesafe: 840 m / 1,2 km */
export function dist(m: number): string {
  const v = Number.isFinite(m) ? Math.max(0, m) : 0;
  return v >= 1000 ? (v / 1000).toFixed(1).replace('.', ',') + ' km' : Math.round(v) + ' m';
}

/** Süre (dakika): 0 dk / 12 dk */
export function eta(min: number): string {
  const v = Number.isFinite(min) ? Math.max(0, Math.round(min)) : 0;
  return v + ' dk';
}

/** Yüzde: 0..1 -> "%62" */
export function pct(v: number): string {
  const n = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  return '%' + Math.round(n * 100);
}

/** Kısa tuş adı: KeyW -> W, Digit3 -> 3, ShiftLeft -> SHIFT SOL. */
export function keyName(code: string): string {
  return code.replace('Key', '').replace('Digit', '').replace('Numpad', '')
    .replace('Left', ' Sol').replace('Right', ' Sağ').replace('Arrow', '→ ').trim().toUpperCase();
}

/**
 * Etkileşim ipucu. Masaüstünde tuşu gösterir; dokunmatikte yalnız eylemi
 * (tuş takımı ekranda olduğu için harf yazmak anlamsız).
 */
export function promptText(label: string, key: string, touch: boolean): string {
  return touch ? label : `[${key}] ${label}`;
}
