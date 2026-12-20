// Kayıt katmanı: şema doğrulama, sürüm göçü (v1→v2), yedek (.bak) ve bozuk kayıttan kurtarma.
// Geçersiz durum asla iyi kaydın üzerine yazılmaz; yazmadan önce geri okuma doğrulaması yapılır.
export const SAVE_VERSION = 3;
/** Kayıt ve grafik ayarı anahtarları (küçük modül: arayüz paketi oyun motorunu yüklemez). */
export const SAVE_KEY = 'neoncoast_save_v3';
export const GFX_KEY = 'neoncoast_gfx_v1';
export interface SaveData {
  v: number; money: number; mIdx: number; storyDone: boolean;
  owned: boolean[]; mag: number[]; reserve: number[]; hour: number;
  outfit: number; ownedOutfits: boolean[]; packages: number[]; t: number; n: number;
  /** Banka kasası ve işleme başladığı saat. */
  bankBalance: number; bankHour: number;
  /** Berberde seçilen saç rengi ve spor salonu formu (0-5). */
  hairColor: number; fitness: number;
  /** Satın alınan ev indeksi (-1 = ev yok). */
  house: number;
}
const num = (x: unknown, d: number) => (typeof x === 'number' && isFinite(x) ? x : d);
const arr = (x: unknown, len: number, f: (v: unknown) => unknown, d: unknown) =>
  Array.isArray(x) ? Array.from({ length: len }, (_, i) => (i < x.length ? f(x[i]) : d)) : Array.from({ length: len }, () => d);

/** Ham nesneyi doğrular/göç ettirir; kullanılamazsa null. */
export function migrate(raw: unknown, nOutfits: number): SaveData | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  if (d.v !== 1 && d.v !== 2 && d.v !== SAVE_VERSION) return null;  // bilinmeyen/gelecek sürüm: dokunma
  if (typeof d.money !== 'number' || !isFinite(d.money)) return null;
  const owned = arr(d.owned, 5, v => !!v, false) as boolean[]; owned[0] = true;
  return {
    v: SAVE_VERSION,
    money: Math.max(0, Math.min(99_999_999, Math.floor(d.money))),
    mIdx: Math.max(0, Math.floor(num(d.mIdx, 0))), storyDone: !!d.storyDone,
    owned,
    mag: arr(d.mag, 5, v => Math.max(0, Math.floor(num(v, 0))), 0) as number[],
    reserve: arr(d.reserve, 5, v => Math.max(0, Math.floor(num(v, 0))), 0) as number[],
    hour: ((num(d.hour, 18) % 24) + 24) % 24,
    outfit: Math.max(0, Math.floor(num(d.outfit, 0))),
    ownedOutfits: arr(d.ownedOutfits, nOutfits, v => !!v, false) as boolean[],
    packages: Array.isArray(d.packages) ? (d.packages as unknown[]).map(v => Math.floor(num(v, -1))).filter(v => v >= 0) : [],
    t: num(d.t, 0), n: Math.floor(num(d.n, 0)),
    bankBalance: Math.max(0, Math.floor(num(d.bankBalance, 0))),
    bankHour: num(d.bankHour, 0),
    hairColor: Math.floor(num(d.hairColor, 0x1a1209)),
    fitness: Math.max(0, Math.min(5, Math.floor(num(d.fitness, 0)))),
    house: Math.max(-1, Math.min(11, Math.floor(num(d.house, -1)))),
  };
}

const parse = (s: string | null, nOutfits: number): SaveData | null => { if (!s) return null; try { return migrate(JSON.parse(s), nOutfits); } catch { return null; } };

export type LoadResult = { data: SaveData; from: 'main' | 'backup' } | null;

export function readSave(key: string, nOutfits: number): LoadResult {
  let main: string | null = null, bak: string | null = null;
  try { main = localStorage.getItem(key); bak = localStorage.getItem(key + '_bak'); } catch { return null; }
  const m = parse(main, nOutfits); if (m) return { data: m, from: 'main' };
  if (main) { try { localStorage.setItem(key + '_corrupt', main); } catch { /* */ } }   // bozuk kopyayı sakla
  const b = parse(bak, nOutfits); if (b) return { data: b, from: 'backup' };
  return null;
}

/** true: yazıldı ve doğrulandı. Önceki iyi kayıt yedeğe alınır. */
export function writeSave(key: string, d: SaveData, nOutfits: number): boolean {
  try {
    if (!migrate(d, nOutfits)) return false;          // geçersiz durum kaydedilmez
    const json = JSON.stringify(d);
    const prev = localStorage.getItem(key);
    if (prev && parse(prev, nOutfits)) localStorage.setItem(key + '_bak', prev);
    localStorage.setItem(key, json);
    return localStorage.getItem(key) === json;       // geri okuma doğrulaması
  } catch { return false; }
}


// ---- Kayıt slotları (3 adet). Ana anahtar (SAVE_KEY) hızlı kayıt olarak korunur.
export const slotKey = (slot: number) => `neoncoast_save_v3_s${slot}`;

export interface SlotInfo { slot: number; t: number; money: number; mIdx: number }

export function readSlot(slot: number, nOutfits: number): LoadResult { return readSave(slotKey(slot), nOutfits); }
export function writeSlot(slot: number, d: SaveData, nOutfits: number): boolean { return writeSave(slotKey(slot), d, nOutfits); }

/** Slot özeti (boşsa null) — arayüzde tarih/para göstermek için. */
export function slotInfo(slot: number, nOutfits: number): SlotInfo | null {
  const r = readSlot(slot, nOutfits);
  return r ? { slot, t: r.data.t, money: r.data.money, mIdx: r.data.mIdx } : null;
}
