import * as THREE from 'three';
import type { Game } from './Game';
import type { Ped } from './types';

/**
 * Sahil kalabalığı ve gece after-party.
 * - Gündüz: şezlongların bir kısmı dolu (uzananlar), bir kısmı boş.
 * - Akşam/gece: şezlonglar boşalır; sahilde konser alanı ve dans eden kalabalık açılır.
 * Pedler yalnız saat değişince bir kez kurulur/silinir; kare başına iş yok.
 */
const ZONES = [-250, -222, -194, -104, -76, -22, 6, 58, 92, 152, 186, 232, 260, 288];
const STAGE = { x: -386, z: -42 };

export class BeachCrowd {
  private bathers: Ped[] = [];
  private dancers: Ped[] = [];
  private lights: THREE.PointLight[] = [];
  private stage: THREE.Group | null = null;
  private hourKey = -1;
  private t = 0;

  constructor(private g: Game) {
    this.buildStage();
    this.apply(true);
  }

  private buildStage() {
    const g = this.g, sc = g.scene;
    const grp = new THREE.Group();
    const deck = new THREE.Mesh(new THREE.BoxGeometry(9, 0.55, 6), new THREE.MeshStandardMaterial({ color: 0x1c1a24, roughness: 0.8 }));
    deck.position.y = 0.3;
    grp.add(deck);
    for (const sx of [-4.1, 4.1]) for (const sz of [-2.6, 2.6]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 5.2, 6), new THREE.MeshStandardMaterial({ color: 0x2a2c34, metalness: 0.6, roughness: 0.4 }));
      post.position.set(sx, 2.6, sz); grp.add(post);
    }
    const truss = new THREE.Mesh(new THREE.BoxGeometry(9, 0.2, 0.2), new THREE.MeshStandardMaterial({ color: 0x3a3d46, metalness: 0.7, roughness: 0.35 }));
    truss.position.set(0, 5.1, -2.6); grp.add(truss);
    const signMat = new THREE.MeshBasicMaterial({ color: 0xff3fa4, toneMapped: false });
    const sign = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.2, 0.12), signMat);
    sign.position.set(0, 4.3, -2.5); grp.add(sign);
    const back = new THREE.Mesh(new THREE.BoxGeometry(9, 5, 0.4), new THREE.MeshStandardMaterial({ color: 0x14121a, roughness: 0.9 }));
    back.position.set(0, 2.5, -3.0); grp.add(back);
    // hoparlör kasaları
    for (const sx of [-3.6, 3.6]) {
      const sp = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.8, 1.0), new THREE.MeshStandardMaterial({ color: 0x0e0e12, roughness: 0.7 }));
      sp.position.set(sx, 1.5, -1.9); grp.add(sp);
    }
    // konser ışıkları (gündüz kapalı)
    for (const [lx, lz, c] of [[-3.5, -1.5, 0xff3fa4], [3.5, -1.5, 0x38e8ff], [0, 1.5, 0xffb340]] as [number, number, number][]) {
      const l = new THREE.PointLight(c, 0, 30, 1.5);
      l.position.set(STAGE.x + lx, 4.4, STAGE.z + lz);
      sc.add(l); this.lights.push(l);
    }
    grp.position.set(STAGE.x, 0, STAGE.z);
    sc.add(grp);
    this.stage = grp;
    g.col.addBox({ minX: STAGE.x - 4.6, maxX: STAGE.x + 4.6, minZ: STAGE.z - 3.2, maxZ: STAGE.z + 3.2, h: 5.2 });
  }

  /** Saat değişince kalabalığı ayarla. */
  private apply(force = false) {
    const h = this.g.hour % 24;
    const key = h < 4 ? 0 : h < 8 ? 1 : h < 19 ? 2 : h < 22 ? 3 : 4;
    if (!force && key === this.hourKey) return;
    this.hourKey = key;
    const day = key === 2 || key === 1 || key === 3;
    const party = key === 0 || key === 4;
    this.setBathers(key === 2 ? 0.5 : key === 3 ? 0.22 : key === 1 ? 0.3 : 0);
    this.setParty(party);
    for (const l of this.lights) l.intensity = party ? 9 : 0;
    if (this.stage) this.stage.visible = true;
  }

  private setBathers(frac: number) {
    const g = this.g;
    const want = Math.max(0, Math.min(26, Math.round(28 * frac)));
    while (this.bathers.length > want) { const p = this.bathers.pop()!; g.removePed(p); }
    if (this.bathers.length >= want) return;
    let n = this.bathers.length;
    for (const z of ZONES) {
      if (n >= want) break;
      for (const row of [-375.4, -380.6]) {
        if (n >= want) break;
        const p = g.spawnPed('sunbather', row, z + (n % 2 ? 1.7 : -1.7), { keep: true });
        if (!p) continue;
        p.x = row + 0.28; p.z = z + (n % 2 ? 1.7 : -1.7); p.y = 0.52;
        p.yaw = Math.PI / 2; p.state = 'lie'; p.stateT = 9999; p.keep = true;
        this.bathers.push(p); n++;
      }
    }
  }

  private setParty(on: boolean) {
    const g = this.g;
    if (!on) {
      for (const p of this.dancers) g.removePed(p);
      this.dancers = [];
      return;
    }
    if (this.dancers.length) return;
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const r = 3 + (i % 4) * 1.6;
      const x = STAGE.x + 7.5 + Math.cos(a) * r * 0.7;
      const z = STAGE.z + Math.sin(a) * r;
      const p = g.spawnPed('civ', x, z, { keep: true, female: i % 2 === 0 });
      if (!p) continue;
      p.state = 'chat'; p.stateT = 9999; p.dance = true; p.keep = true;
      p.yaw = Math.atan2(STAGE.x - x, STAGE.z - z);
      p.idleKind = 'talk';
      this.dancers.push(p);
    }
  }

  update(dt: number) {
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.6;
    this.apply();
    // Uzaktaki kalabalığı çizme: dansçılar oyuncudan çok uzaksa görünmez.
    for (const p of this.dancers) {
      const far = Math.hypot(p.x - this.g.pl.x, p.z - this.g.pl.z) > 120;
      p.model.group.visible = !far;
    }
  }
}
