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
    // Uğultu/rüzgâr katmanı kaldırıldı (rahatsız ediyordu). Kalan sesler seyrek ve kısık.
    if (night) {
      if (r < 0.05) { g.audio.fx2('dog-bark', { volume: 0.08, cooldown: 5, pan: this.pan() }); this.cool = 10; }
    } else if (coast < 60 && r < 0.3) { g.audio.gull(this.pan(), 0.5); this.cool = 11; }               // kıyıda martı
    else if (coast >= 60 && r < 0.24) { g.audio.bird(this.pan(), 0.6); this.cool = 8; }               // parkta kuş
  }
}

