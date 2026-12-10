// İlişki sistemi: Luna Vasquez. Evin önünde durur; sohbetle güven kazanılır,
// yeterli seviyede öpüşme sahnesi (kamera + animasyon) oynar. Kayda yazılmaz (oturum).
import * as THREE from 'three';
import type { Game } from './Game';
import type { Ped } from './types';

const NAMES = ['Luna'];
// seviye eşikleri: tanışma → tanıdık → arkadaş → flört → sevgili → aşık
const TH = [0, 3, 8, 15, 24, 36];
const LABEL = ['Luna · tanış', 'Luna · sohbet et', 'Luna · sohbet et', 'Luna · flört et', 'Luna · öpüş', 'Luna · öpüş'];

export class Romance {
  ped: Ped | null = null;
  points = 0;
  /** 0..5 — seviye adı `title` ile okunur. */
  get level() { let l = 0; while (l + 1 < TH.length && this.points >= TH[l + 1]) l++; return l; }
  get title() { return ['Tanışma', 'Tanıdık', 'Arkadaş', 'Flört', 'Sevgili', 'Aşık'][this.level]; }
  get hearts() { return Math.min(5, Math.max(0, this.level)); }
  get busy() { return this.kissT > 0; }
  kissT = 0;
  private spot: { id: string; x: number; z: number; r: number; label: string; color: string; icon: string } | null = null;
  private said = false;
  private cooldown = 0;
  private heartT = 0;

  constructor(private g: Game) {}

  init() {
    const home = this.g.spotById('home');
    const x = (home ? home.x : -346) - 7, z = (home ? home.z : -234) + 9;
    try {
      const p = this.g.spawnPed('civ', x, z, { keep: true, female: true, name: NAMES[0], yaw: Math.PI * 0.5 });
      p.state = 'idle'; p.homeX = x; p.homeZ = z;
      this.ped = p;
      this.spot = { id: 'romance', x, z, r: 2.7, label: LABEL[0], color: '#ff5fa8', icon: '♥' };
      this.g.spots.push(this.spot);
    } catch { /* model yoksa ilişki sistemi sessizce kapalı kalır */ }
  }

  update(dt: number) {
    const p = this.ped; if (!p) return;
    if (this.cooldown > 0) this.cooldown -= dt;
    if (p.state === 'dead') { if (this.spot) this.spot.label = 'Luna · (baygın)'; return; }
    if (this.spot) {
      this.spot.x = p.x; this.spot.z = p.z;
      const lvl = this.level;
      this.spot.label = this.kissT > 0 ? 'Luna ♥' : (lvl >= 4 ? 'Luna · öpüş' : lvl >= 3 ? 'Luna · flört et' : LABEL[lvl]);
    }
    if (this.kissT > 0) {
      this.kissT -= dt;
      const pl = this.g.player, a = Math.atan2(p.x - pl.x, p.z - pl.z);
      if (this.ped) this.ped.yaw = a + Math.PI;
      // kalp parçacıkları
      this.heartT -= dt;
      if (this.heartT <= 0 && this.g.fx) {
        this.heartT = 0.28;
        this.g.fx.smokePuff((p.x + pl.x) / 2, pl.y + 1.75, (p.z + pl.z) / 2, (Math.random() - 0.5) * 0.3, 1.1, (Math.random() - 0.5) * 0.3, 0.35, 1.2, 0xff5fa8, 0.75);
      }
      if (this.kissT <= 0) { this.cooldown = 14; this.g.toast('Luna: Bu iyiydi... ♥'); }
    }
    // çok uzaklaşırsa evine döner (ıstakoz değil)
    const d = Math.hypot(p.x - this.g.player.x, p.z - this.g.player.z);
    if (d > 140 && this.kissT <= 0) { p.x = p.homeX; p.z = p.homeZ; p.state = 'idle'; }
  }

  /** Öpüşme sahnesi kamerası; true dönerse normal kamera atlanır. */
  camera(cam: THREE.PerspectiveCamera, dt: number): boolean {
    if (this.kissT <= 0) return false;
    const pl = this.g.player, q = this.ped;
    if (!q) return false;
    const mx = (pl.x + q.x) / 2, mz = (pl.z + q.z) / 2;
    const ang = Math.atan2(pl.x - q.x, pl.z - q.z) + 1.15;
    const want = _v.set(mx + Math.sin(ang) * 2.6, pl.y + 1.5, mz + Math.cos(ang) * 2.6);
    cam.position.lerp(want, Math.min(1, 4 * dt));
    cam.lookAt(mx, pl.y + 1.45, mz);
    if (Math.abs(cam.fov - 40) > 0.1) { cam.fov = THREE.MathUtils.damp(cam.fov, 40, 4, dt); cam.updateProjectionMatrix(); }
    return true;
  }

  use(id: string): boolean {
    if (id !== 'romance') return false;
    const g = this.g, p = this.ped;
    if (!p || p.state === 'dead') return true;
    if (this.kissT > 0) return true;
    if (this.cooldown > 0) { g.toast('Luna: Biraz nefes alalım...'); return true; }
    this.points += 1;
    const lvl = this.level;
    if (!this.said) {
      this.said = true;
      g.startDialog([
        ['Luna', 'Hey. Yeni komşu sensin, değil mi? Bu adada herkes birbirini tanır.'],
        ['Luna', 'Ben Luna. Kıyıdaki barda çalışıyorum. Geceleri gitar, gündüzleri kahve.'],
        ['Luna', 'Kapım her zaman açık. Konuşacak biri lazım olursa buradayım.'],
      ], true, () => [(g.player.x + p.x) / 2, (g.player.z + p.z) / 2]);
      return true;
    }
    if (lvl >= 4 || (lvl >= 3 && Math.random() < 0.6)) {
      // Öpüşme: iki karakter birbirine döner, kamera yana kayar.
      g.player.vx = 0; g.player.vz = 0;
      g.player.yaw = Math.atan2(p.x - g.player.x, p.z - g.player.z);
      p.yaw = g.player.yaw + Math.PI;
      this.kissT = 3.4; this.heartT = 0;
      g.audio.cash(); g.toast(`Luna: ♥ (ilişki ${this.title})`);
      return true;
    }
    const lines: [string, string][] = lvl >= 3
      ? [['Luna', 'Bugün seninle sahilde yürümek istiyorum. Söz ver.'], ['Sen', 'Söz.']]
      : lvl >= 2
        ? [['Luna', 'Seninle konuşmak iyi geliyor. Bu adada az insan böyle dinliyor.'], ['Sen', 'Sen de iyi geliyorsun.']]
        : [['Luna', 'Kahve ısmarlarsan hikâyenin gerisini dinlerim.'], ['Sen', 'Anlaştık.']];
    g.startDialog(lines, false, () => [(g.player.x + p.x) / 2, (g.player.z + p.z) / 2]);
    return true;
  }
}

const _v = new THREE.Vector3();
