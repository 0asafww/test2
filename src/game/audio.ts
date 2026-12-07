// Ses cephesi: motor ./sound.ts içinde (bus yapısı, ses sınırı + öncelik, 3B konum,
// oklüzyon, ambiyans katmanları). Eski `AudioEngine` API'si korunur; çağrı yerleri değişmez,
// dünya seslerine isteğe bağlı `at` (konum) eklenir.
export { STATIONS, SoundEngine as AudioEngine } from './sound';
export type { At, SoundCat, SoundStats } from './sound';
