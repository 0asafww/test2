// Ortam yönetimi: yere, saate ve havaya göre seyrek, konumlu ortam sesleri.
// Tek yerden zamanlanır (0,65 s'de bir karar) → aynı anda ses yığılmaz, spam olmaz.
import type { Game } from './Game';
import { shoreDist } from './physics';

export class Ambience {
  private t = 1.5;
  constructor(private g: Game) {}
  private pan() { return Math.random() * 2 - 1; }
  update(dt: number) {
    const g = this.g;
    // iç mekanda dış ortam sesi yok
    if (g.interior?.inside || g.cafe?.inside || g.venues?.inside) return;
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.65;
    const hour = g.hour % 24, night = hour >= 21 || hour < 5.5;
    const coast = shoreDist(g.pl.x, g.pl.z);
    const r = Math.random();
    if (night) {
      if (r < 0.1) g.audio.hum(this.pan(), 0.9);                                                   // neon uğultusu
      else if (r < 0.14) g.audio.fx2('dog-bark', { volume: 0.16, cooldown: 1.2, pan: this.pan() });  // uzak köpek
      else if (r < 0.16) g.audio.fx2('cat-meow', { volume: 0.12, cooldown: 2, pan: this.pan() });
    } else if (coast < 70 && r < 0.22) g.audio.gull(this.pan(), 1);                                  // kıyıda martı
    else if (r < 0.2) g.audio.bird(this.pan(), 1.2);                                                 // parkta kuş
    else if (r < 0.24) g.audio.whoosh(this.pan(), 1);                                                 // uzak araba geçişi
  }
}
