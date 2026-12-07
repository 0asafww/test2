// Hava durumu: yağmur ve kar (prosedürel parçacıklar) + sis/ışık kısma.
// U tuşu açık → yağmur → kar sırasıyla geçer; rastgele döngü yalnız yağmur/açık arasında çalışır.
import * as THREE from 'three';
import type { Game } from './Game';

const N = 2200, BOX = 46;
export class Weather {
  thunderT = 20; k = 0; target = 0; nextT = 240 + Math.random() * 300; baseFar = 1100;
  /** 0 açık, 1 yağmur, 2 kar */
  mode: 0 | 1 | 2 = 0;
  private lines: THREE.LineSegments; private pos: Float32Array; private seed: Float32Array;
  private snowPlane: THREE.Mesh;
  constructor(private g: Game) {
    this.pos = new Float32Array(N * 6); this.seed = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { this.seed[i * 3] = Math.random(); this.seed[i * 3 + 1] = Math.random(); this.seed[i * 3 + 2] = Math.random(); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xaecbe6, transparent: true, opacity: 0.0, depthWrite: false, fog: false }));
    this.lines.frustumCulled = false; this.lines.visible = false; g.scene.add(this.lines);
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
    const m = this.lines.material as THREE.LineBasicMaterial;
    m.color.setHex(this.mode === 2 ? 0xffffff : 0xaecbe6);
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
    g.audio?.setRain?.(snow ? 0 : this.k, indoor);
    g.world.wet = snow ? 0 : this.k;
    if (!snow && this.k > 0.6 && !indoor) { this.thunderT -= dt; if (this.thunderT <= 0) { this.thunderT = 25 + Math.random() * 50; g.audio.fx2(Math.random() < 0.5 ? 'thunder-far' : 'thunder-crack', { volume: 0.6 }); } }
    (this.snowPlane.material as THREE.MeshBasicMaterial).opacity = 0.6 * this.k;
    if (this.k < 0.01) { this.lines.visible = false; if (!indoor) this.baseFar = fog.far; return; }
    if (!indoor) {
      fog.far = this.baseFar * (1 - (snow ? 0.5 : 0.65) * this.k);
      fog.near = Math.min(fog.near, 30);
      fog.color.lerp(new THREE.Color(snow ? 0x93a3b5 : 0x5b6572), 0.6 * this.k);
    }
    this.lines.visible = !indoor;
    (this.lines.material as THREE.LineBasicMaterial).opacity = (snow ? 0.95 : 0.45) * this.k;
    const c = g.camera.position, t = g.clockT, len = snow ? 0.18 : 0.9;
    for (let i = 0; i < N; i++) {
      const sx = this.seed[i * 3], sy = this.seed[i * 3 + 1], sz = this.seed[i * 3 + 2];
      const drift = snow ? Math.sin(t * 0.9 + i * 1.7) * 0.8 : 0;
      const x = c.x + ((sx * BOX * 2 - c.x * 0 + 0) % (BOX * 2)) - BOX + drift;
      const y = c.y + BOX * 0.6 - ((sy * 40 + t * (snow ? 5.5 : 22)) % 40) + 10 * (sy - 0.5);
      const z = c.z + sz * BOX * 2 - BOX;
      const i6 = i * 6; this.pos[i6] = x; this.pos[i6 + 1] = y; this.pos[i6 + 2] = z;
      this.pos[i6 + 3] = x - (snow ? 0.03 : 0.08); this.pos[i6 + 4] = y + len; this.pos[i6 + 5] = z - 0.05;
    }
    (this.lines.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }
}
