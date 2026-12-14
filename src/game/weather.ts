// Hava durumu: yağmur (rüzgârla eğik, değişken uzunlukta çizgiler) ve kar (yumuşak, salınan taneler).
// U tuşu açık → yağmur → kar sırasıyla geçer; rastgele döngü yalnız yağmur/açık arasında çalışır.
import * as THREE from 'three';
import { softTexture } from './fx';
import type { Game } from './Game';
import { waterDepth } from './physics';

const N = 750, BOX = 46;

export function weatherFogAmount(k: number, nearWater: boolean) {
  const intensity = Number.isFinite(k) ? Math.max(0, Math.min(1, k)) : 0;
  return intensity * (nearWater ? 0.35 : 1);
}

export function weatherFogFar(baseFar: number, gfxDist: number, snow: boolean, amount: number) {
  const far = Math.max(80, Math.min(baseFar, gfxDist));
  return far * (1 - (snow ? 0.55 : 0.75) * amount);
}
export class Weather {
  thunderT = 20; k = 0; target = 0; nextT = 240 + Math.random() * 300; baseFar = 1100;
  /** 0 açık, 1 yağmur, 2 kar */
  mode: 0 | 1 | 2 = 0;
  private lines: THREE.LineSegments; private pos: Float32Array; private seed: Float32Array;
  private flakes: THREE.Points; private fpos: Float32Array;
  private snowPlane: THREE.Mesh;
  private windX = 2.2; private windZ = -1.1;
  private fogCol = new THREE.Color();
  constructor(private g: Game) {
    this.pos = new Float32Array(N * 6); this.fpos = new Float32Array(N * 3);
    this.seed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { this.seed[i * 3] = Math.random(); this.seed[i * 3 + 1] = Math.random(); this.seed[i * 3 + 2] = Math.random(); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xaecbe6, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.lines.frustumCulled = false; this.lines.visible = false; g.scene.add(this.lines);
    // kar taneleri: çizgi değil yuvarlak yumuşak nokta (gerçek kar gibi salınır)
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.BufferAttribute(this.fpos, 3));
    this.flakes = new THREE.Points(fg, new THREE.PointsMaterial({ color: 0xffffff, size: 0.17, map: softTexture(), transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true, fog: false }));
    this.flakes.frustumCulled = false; this.flakes.visible = false; g.scene.add(this.flakes);
    // kar örtüsü: ada üzerinde ince beyaz düzlem (yolların hemen üstünde)
    this.snowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(780, 740).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }),
    );
    this.snowPlane.position.set(0, 0.09, 0); this.snowPlane.renderOrder = 1; this.snowPlane.visible = false;
    g.scene.add(this.snowPlane);
  }
  /** Açık → yağmur → kar → açık. */
  toggle() {
    this.mode = ((this.mode + 1) % 3) as 0 | 1 | 2;
    this.target = this.mode ? 1 : 0;
    this.nextT = this.mode ? 150 + Math.random() * 200 : 240 + Math.random() * 320;
    this.snowPlane.visible = this.mode === 2;
    this.g.toast(this.mode === 2 ? 'Kar yağışı başladı' : this.mode === 1 ? 'Yağmur başladı' : 'Hava açtı');
  }
  update(dt: number) {
    const g = this.g, fog = g.scene.fog as THREE.Fog;
    const snow = this.mode === 2;
    if (!snow) {
      this.nextT -= dt;
      if (this.nextT <= 0) {
        this.target = this.target > 0.5 ? 0 : (Math.random() < 0.6 ? 1 : 0);
        this.mode = this.target > 0.5 ? 1 : 0;
        this.nextT = this.target ? 100 + Math.random() * 120 : 240 + Math.random() * 320;
      }
    }
    this.k += Math.sign(this.target - this.k) * Math.min(Math.abs(this.target - this.k), dt / 12);
    const indoor = !!(g.interior?.inside || g.cafe?.inside || g.venues?.inside);
    // Şezlong kanalı gibi su kenarlarında yağmur/sis azalsın (yanlış yerde görünmesin).
    const nearWater = waterDepth(g.player.x, g.player.z) > 0.4;
    const amount = weatherFogAmount(this.k, nearWater);
    g.audio?.setRain?.(snow ? 0 : amount, indoor);
    g.world.wet = snow ? 0 : amount;
    if (!snow && this.k > 0.6 && !indoor) { this.thunderT -= dt; if (this.thunderT <= 0) { this.thunderT = 25 + Math.random() * 50; g.audio.fx2(Math.random() < 0.5 ? 'thunder-far' : 'thunder-crack', { volume: 0.6 }); } }
    (this.snowPlane.material as THREE.MeshBasicMaterial).opacity = 0.62 * this.k;
    // Hava sisi her karede saat ve hava durumundan yeniden kurulur; yağmur durunca
    // sis de gökyüzünün o anki rengine/kalite mesafesine tamamen geri döner.
    if (!indoor) {
      fog.far = weatherFogFar(this.baseFar, g.gfx.dist, snow, amount);
      fog.color.copy(g.world.fogBaseColor).lerp(this.fogCol.setHex(snow ? 0x93a3b5 : 0x5b6572), 0.6 * amount);
    }
    if (this.k < 0.01) { this.lines.visible = false; this.flakes.visible = false; return; }
    // rüzgâr yavaşça değişir: yağmur eğik yağar, kar yana sürüklenir
    const t = g.clockT;
    this.windX = 1.4 + Math.sin(t * 0.13) * 1.6;
    this.windZ = -0.8 + Math.cos(t * 0.11) * 1.2;
    const c = g.camera.position;
    if (snow) {
      this.lines.visible = false;
      this.flakes.visible = !indoor;
      (this.flakes.material as THREE.PointsMaterial).opacity = 0.92 * this.k;
      for (let i = 0; i < N; i++) {
        const sx = this.seed[i * 3], sy = this.seed[i * 3 + 1], sz = this.seed[i * 3 + 2];
        const fall = 1.3 + sy * 1.6;                       // taneler farklı hızda düşer
        const sway = Math.sin(t * 1.7 + i * 0.9) * (0.35 + sx * 0.75);
        const h = (sy * 44 + t * fall) % 44;
        const y = c.y + BOX * 0.75 - h + 6 * (sx - 0.5);
        const drift = (1 - h / 44) * 6;                     // yere yakınken rüzgârdan az etkilenir
        this.fpos[i * 3] = c.x + (sx * BOX * 2 - BOX) + sway + this.windX * drift;
        this.fpos[i * 3 + 1] = y;
        this.fpos[i * 3 + 2] = c.z + (sz * BOX * 2 - BOX) + this.windZ * drift + sway * 0.4;
      }
      (this.flakes.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
      return;
    }
    this.flakes.visible = false;
    this.lines.visible = !indoor;
    (this.lines.material as THREE.LineBasicMaterial).opacity = 0.5 * amount;
    for (let i = 0; i < N; i++) {
      const sx = this.seed[i * 3], sy = this.seed[i * 3 + 1], sz = this.seed[i * 3 + 2];
      const spd = 24 + sy * 12, len = 0.45 + sy * 0.9;      // damla boyu ve hızı değişir
      const h = (sy * 40 + t * spd) % 40;
      const x = c.x + (sx * BOX * 2 - BOX) + (1 - h / 40) * this.windX * 2;
      const y = c.y + BOX * 0.65 - h + 10 * (sx - 0.5);
      const z = c.z + (sz * BOX * 2 - BOX) + (1 - h / 40) * this.windZ * 2;
      const i6 = i * 6;
      this.pos[i6] = x; this.pos[i6 + 1] = y; this.pos[i6 + 2] = z;
      // üst ucu rüzgârda geride: eğik damla (düz perde değil)
      this.pos[i6 + 3] = x - this.windX * len * 0.09;
      this.pos[i6 + 4] = y + len;
      this.pos[i6 + 5] = z - this.windZ * len * 0.09;
    }
    (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
