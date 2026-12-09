// Ortam yönetimi: yere, saate ve havaya göre seyrek, konumlu ortam sesleri.
// Tek yerden zamanlanır (0,65 s'de bir karar) → aynı anda ses yığılmaz, spam olmaz.
import type { Game } from './Game';
import { shoreDist } from './physics';

export class Ambience {
  private t = 1.5;
  /** Tek seferlik ses (martı, kuş, köpek…) ile aralık: ardışık tekrar yerine seyrek olay. */
  private cool = 0;
  constructor(private g: Game) {}
  private pan() { return Math.random() * 2 - 1; }
  update(dt: number) {
    const g = this.g;
    // iç mekanda dış ortam sesi yok
    if (g.interior?.inside || g.cafe?.inside || g.venues?.inside) return;
    this.t -= dt; this.cool -= dt;
    if (this.t > 0) return;
    this.t = 1.6;
    const hour = g.hour % 24, night = hour >= 21 || hour < 5.5;
    const coast = shoreDist(g.pl.x, g.pl.z);
    // Kamera/oyuncu yakınında yoksa kıyı/kuş sesi hiç üretilmez (uzak deniz/martı mesafesiz çalmasın).
    if (this.cool > 0) return;
    const r = Math.random();
    if (night) {
      if (r < 0.06) { g.audio.hum(this.pan(), 0.7); this.cool = 6; }                                    // neon uğultusu
      else if (r < 0.08) { g.audio.fx2('dog-bark', { volume: 0.12, cooldown: 4, pan: this.pan() }); this.cool = 8; }
    } else if (coast < 60 && r < 0.35) { g.audio.gull(this.pan(), 0.8); this.cool = 9; }              // kıyıda martı
    else if (coast >= 60 && r < 0.2) { g.audio.bird(this.pan(), 0.9); this.cool = 7; }                // parkta kuş
    else if (r < 0.22) { g.audio.whoosh(this.pan(), 0.8); this.cool = 5; }                             // uzak araba geçişi
  }
}

