// Sokak hayvanları: Kenney/Quaternius CC0 husky, shiba, kedi. Blok kaldırımında dolaşır (yol karşıya geçmez).
import type { Game } from './Game';
import { makeAnimal, type AnimalRig } from './glbmodels';
import { ROADS } from './roadgraph';
import { waterDepth, groundHeight } from './physics';

interface Animal { rig: AnimalRig; edge: number; edgeDir: number; pi: number; prevA: number; nodeA: number; side: number; x: number; z: number; yaw: number; speed: number; wait: number; cat: boolean; friend?: boolean; love?: number; petT?: number; name?: string }
const KINDS: [string, number, number][] = [['k_husky', 1.1, 1.3], ['k_shiba', 0.9, 1.2], ['k_cat', 0.55, 1.0], ['k_pug', 0.6, 0.9]];
/** Hayvanın kameraya göre sağ/sol konumu (-1..1) ve uzaklığa göre ses seviyesi. */
function voice(g: Game, x: number, z: number): { pan: number; volume: number } {
  const cam = g.camera, dx = x - cam.position.x, dz = z - cam.position.z, d = Math.hypot(dx, dz) || 1;
  const pan = Math.max(-1, Math.min(1, (dx * Math.cos(g.camYaw) - dz * Math.sin(g.camYaw)) / d));
  return { pan, volume: Math.max(0.05, Math.min(1, 1 - d / 45)) };
}

export class AnimalManager {
  list: Animal[] = []; private spawnT = 0;
  /** E ile: en yakın hayvanı sev (arkadaş olur ve takip eder); arkadaşsa ve paran varsa mama ver. true = işlendi. */
  nearest(maxD = 2.6): Animal | null { const g = this.g; let b: Animal | null = null, bd = maxD; for (const a of this.list) { const d = Math.hypot(a.x - g.pl.x, a.z - g.pl.z); if (d < bd) { bd = d; b = a; } } return b; }
  petNearest(): boolean {
    const g = this.g, a = this.nearest(); if (!a || g.inCar) return false;
    a.petT = 3; a.wait = Math.max(a.wait, 3); a.yaw = Math.atan2(g.pl.x - a.x, g.pl.z - a.z); a.love = (a.love ?? 0) + 1;
    const vc = voice(g, a.x, a.z);
    g.audio.fx2(a.cat ? 'cat-meow' : 'dog-bark', { volume: 0.35 * vc.volume, cooldown: 0.5, pan: vc.pan });
    if (!a.friend) { a.friend = true; g.toast(a.cat ? 'Kedi seni sevdi — artık peşinden geliyor' : 'Köpeğin kuyruğu çalışıyor — artık peşinden geliyor'); return true; }
    if (a.love > 1 && g.charge(5, 'pet-food')) { a.love = 0; g.toast('Mama verdin (-$5) · çok mutlu'); g.audio.cash(); return true; }
    g.toast(a.cat ? 'Kediyi sevdin' : 'Köpeği sevdin'); return true;
  }
  dismissFriends() { for (const a of this.list) a.friend = false; }
  constructor(private g: Game) {}
  private spawn() {
    const g = this.g;
    for (let i = 0; i < 12; i++) {
      const r = ROADS.randomSpot(g.pl.x, g.pl.z, 35, 150, 20, false);
      if (!r) return;
      const side = Math.random() < 0.5 ? 1 : -1;
      const q = ROADS.spotOff(r.edge, r.i, r.dir, ROADS.sidewalkOffset(r.edge, side));
      if (waterDepth(q.x, q.z) > 0) continue;
      const [nm, len, sp] = KINDS[Math.floor(Math.random() * KINDS.length)];
      const rig = makeAnimal(nm, len); if (!rig) return;
      rig.obj.position.set(q.x, groundHeight(q.x, q.z), q.z); g.scene.add(rig.obj); rig.play('idle');
      const a: Animal = { rig, edge: 0, edgeDir: 1, pi: 0, prevA: 0, nodeA: 0, side, x: q.x, z: q.z, yaw: q.yaw, speed: sp, wait: Math.random() * 3, cat: nm === 'k_cat' };
      ROADS.adopt(a, r);
      this.list.push(a); return;
    }
  }
  update(dt: number) {
    const g = this.g;
    if (g.interior?.inside || g.cafe?.inside || g.venues?.inside) { for (const a of this.list) a.rig.obj.visible = false; return; }
    this.spawnT -= dt;
    if (this.spawnT <= 0) { this.spawnT = 2; if (this.list.filter((q) => !q.friend).length < 6 && !(g.hour >= 23 || g.hour < 5)) this.spawn(); }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i], d = Math.hypot(a.x - g.pl.x, a.z - g.pl.z);
      if (d > 220 && !a.friend) { g.scene.remove(a.rig.obj); this.list.splice(i, 1); continue; }
      a.rig.obj.visible = true;
      // oyuncu/araç yaklaşırsa kaç
      let flee = d < 6 && Math.hypot(g.pl.vx ?? 0, g.pl.vz ?? 0) > 6;
      if (a.petT && a.petT > 0) a.petT -= dt;
      // dost hayvan: oyuncu dururken yanına oturur, arada bir ses verir (konumlu)
      if (a.friend && d < 3.4 && !g.inCar) {
        a.rig.play('idle'); a.yaw = Math.atan2(g.pl.x - a.x, g.pl.z - a.z);
        a.rig.obj.position.set(a.x, groundHeight(a.x, a.z), a.z); a.rig.obj.rotation.y = a.yaw; a.rig.update(dt);
        if (Math.random() < dt * (a.cat ? 0.25 : 0.5)) { const vc = voice(g, a.x, a.z); g.audio.fx2(a.cat ? 'cat-meow' : 'dog-bark', { volume: (a.cat ? 0.18 : 0.28) * vc.volume, cooldown: 1.6, pan: vc.pan }); }
        continue;
      }
      if (a.friend && !(a.petT && a.petT > 0)) {
        // arkadaş: oyuncuyu takip et (kaldırım/yol sınırı gözetmeksizin; arabadayken uzakta bekler)
        const fd = d, want = Math.atan2(g.pl.x - a.x, g.pl.z - a.z); let da = want - a.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); a.yaw += da * Math.min(1, dt * 7);
        if (fd > 2.4 && !g.inCar) { const sp = fd > 9 ? a.speed * 3.2 : fd > 5 ? a.speed * 2.2 : a.speed * 1.3; a.x += Math.sin(a.yaw) * sp * dt; a.z += Math.cos(a.yaw) * sp * dt; a.rig.play(fd > 5 ? 'run' : 'walk'); }
        else a.rig.play('idle');
        if (fd > 60 || g.inCar && fd > 25) { a.friend = false; }
        a.rig.obj.position.set(a.x, groundHeight(a.x, a.z), a.z); a.rig.obj.rotation.y = a.yaw; a.rig.update(dt); continue;
      }
      if (a.wait > 0) { a.wait -= dt; a.rig.play('idle'); }
      else {
        const [tx, tz, de] = ROADS.advanceOff(a, 4, ROADS.sidewalkOffset(a.edge, a.side)), dx = tx - a.x, dz = tz - a.z;
        if (de < 2.4) {
          ROADS.pickNext(a);
          a.wait = Math.random() < 0.4 ? 1 + Math.random() * 4 : 0;
        } else {
          const sp = a.speed * (flee ? 3 : 1), want = Math.atan2(dx, dz); let da = want - a.yaw; da = Math.atan2(Math.sin(da), Math.cos(da));
          a.yaw += da * Math.min(1, dt * 6); a.x += Math.sin(a.yaw) * sp * dt; a.z += Math.cos(a.yaw) * sp * dt;
          a.rig.play(flee ? 'run' : 'walk');
        }
      }
      a.rig.obj.position.set(a.x, groundHeight(a.x, a.z), a.z); a.rig.obj.rotation.y = a.yaw;
      a.rig.update(dt);
      if (d < 14 && a.wait > 0 && Math.random() < dt * 0.04) { const vc = voice(g, a.x, a.z); g.audio.fx2(a.cat ? 'cat-meow' : 'dog-bark', { volume: 0.25 * vc.volume, cooldown: 4, pan: vc.pan }); }
    }
  }
}
