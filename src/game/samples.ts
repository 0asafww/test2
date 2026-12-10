// Gerçek kayıt ses bankası. Dosyalar `public/audio/*.mp3` (Mixkit Ücretsiz Ses Lisansı).
// Sentez yerine sesler bir kez çözülür ve AudioBuffer olarak saklanır: her atışta
// osilatör/filtre grafiği kurulmaz. Böylece hem ses gerçekçi olur hem de çalma ucuzlar.
export interface SampleSpec {
  /** public/audio/<file>.mp3 */
  file: string;
  /** Taban seviye (1 = kaydın kendi seviyesi). */
  gain?: number;
  /** Perde varyasyonu [alt, üst]; tekrarı gizler. */
  rate?: [number, number];
  /** Kaydın yalnız bu uzunluktaki rastgele bir penceresini çal (sn) — adım kayıtları için. */
  chunk?: number;
  /** Kısılmış (indoor) çalınacak ses. */
  soft?: boolean;
}

export const SAMPLES = {
  // ---- silahlar
  gun_pistol: { file: 'gun_pistol', rate: [0.94, 1.06] },
  gun_smg: { file: 'gun_smg', rate: [0.96, 1.08] },
  gun_shotgun: { file: 'gun_shotgun', rate: [0.94, 1.04] },
  gun_rocket: { file: 'gun_rocket', rate: [0.9, 1.0] },
  // ---- adımlar (kısa pencere + perde)
  step_stone: { file: 'step_stone', chunk: 0.42, rate: [0.92, 1.1] },
  step_sand: { file: 'step_sand', chunk: 0.42, rate: [0.92, 1.1] },
  step_grass: { file: 'step_grass', chunk: 0.42, rate: [0.92, 1.1] },
  step_wood: { file: 'step_wood', chunk: 0.42, rate: [0.92, 1.1] },
  step_metal: { file: 'step_metal', rate: [0.9, 1.08] },
  step_wet: { file: 'step_wet', chunk: 0.5, rate: [0.94, 1.08] },
  // ---- darbeler
  punch: { file: 'punch', rate: [0.9, 1.12] },
  body_hit: { file: 'body_hit', rate: [0.94, 1.06] },
  // ---- mekanik
  door: { file: 'door', rate: [0.95, 1.05] },
  car_door: { file: 'car_door', rate: [0.94, 1.06] },
  reload: { file: 'reload', rate: [0.97, 1.03] },
  empty_click: { file: 'empty_click', rate: [0.98, 1.02] },
  // ---- patlama / çarpışma
  explosion_big: { file: 'explosion_big', rate: [0.92, 1.0] },
  explosion_small: { file: 'explosion_small', rate: [0.94, 1.06] },
  crash_heavy: { file: 'crash_heavy', rate: [0.94, 1.04] },
  crash_light: { file: 'crash_light', rate: [0.94, 1.06] },
  // ---- su / çevre
  splash: { file: 'splash', rate: [0.94, 1.06] },
  horn: { file: 'horn', rate: [1, 1] },
  pickup: { file: 'pickup', rate: [1, 1] },
  cash: { file: 'cash', rate: [0.98, 1.04] },
  ui_click: { file: 'ui_click', rate: [1, 1] },
  bird: { file: 'bird', rate: [0.94, 1.08] },
  gull: { file: 'gull', rate: [0.94, 1.06] },
  // ---- döngüler
  loop_siren: { file: 'loop_siren' },
  loop_engine: { file: 'loop_engine' },
  loop_rain: { file: 'loop_rain' },
  loop_ocean: { file: 'loop_ocean' },
  loop_city: { file: 'loop_city' },
  loop_crowd: { file: 'loop_crowd' },
  loop_wind: { file: 'loop_wind' },
  loop_crickets: { file: 'loop_crickets' },
  loop_skid: { file: 'loop_skid' },
} satisfies Record<string, SampleSpec>;

export type SampleName = keyof typeof SAMPLES;
export const SAMPLE_NAMES = Object.keys(SAMPLES) as SampleName[];

/** Ses dosyalarını bir kez indirip çözer; çözülen tamponlar yeniden kullanılır. */
export class SampleBank {
  private bufs = new Map<SampleName, AudioBuffer>();
  private failed = new Set<SampleName>();
  loaded = 0;

  constructor(private ctx: BaseAudioContext, private base = 'audio/') {}

  has(n: SampleName) { return this.bufs.has(n); }
  get(n: SampleName) { return this.bufs.get(n); }

  /** Sınırlı eşzamanlılıkla indir + çöz. Her dosya hazır olunca onEach çağrılır. */
  async preload(names: SampleName[], onEach?: (n: SampleName) => void, concurrency = 5): Promise<void> {
    let i = 0;
    const worker = async () => {
      while (i < names.length) {
        const n = names[i++];
        if (this.bufs.has(n) || this.failed.has(n)) continue;
        try {
          const r = await fetch(`${this.base}${SAMPLES[n].file}.mp3`, { cache: 'force-cache' });
          if (!r.ok) throw new Error(String(r.status));
          const raw = await r.arrayBuffer();
          const buf = await this.ctx.decodeAudioData(raw);
          this.bufs.set(n, buf); this.loaded++;
          onEach?.(n);
        } catch { this.failed.add(n); }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, names.length) }, worker));
  }

  /** Kullanılamayan dosya var mı (tanılama). */
  get missing(): number { return this.failed.size; }
}
