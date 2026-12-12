import * as THREE from 'three';
import { ROADS } from './roadgraph';
import { WM } from './worldmap';

/**
 * Yerdeki çöp: kaldırımda duran teneke kutu, kâğıt ve poşet.
 * Tek çizim için üç InstancedMesh kullanır (can/paper/bag). [E] ile toplanır;
 * toplanan çöp bir süre sonra başka bir kaldırımda yeniden belirir.
 */
export type LitterKind = 'can' | 'paper' | 'bag';

export interface LitterItem { kind: LitterKind; x: number; z: number; value: number; taken: boolean; t: number; slot: number }

const VALUES: Record<LitterKind, number> = { can: 4, paper: 2, bag: 14 };
const TOTAL = 84;

export class Litter {
  readonly items: LitterItem[] = [];
  private meshes: Record<LitterKind, THREE.InstancedMesh>;
  private dummy = new THREE.Object3D();

  constructor(scene: THREE.Scene) {
    const canGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.13, 6).rotateZ(Math.PI / 2);
    const paperGeo = new THREE.BoxGeometry(0.22, 0.008, 0.17);
    const bagGeo = new THREE.SphereGeometry(0.17, 6, 4).scale(1, 0.7, 0.9);
    const mk = (geo: THREE.BufferGeometry, color: number) => {
      const m = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.85 }), TOTAL);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.castShadow = false; m.receiveShadow = false;
      m.count = 0;
      scene.add(m);
      return m;
    };
    this.meshes = { can: mk(canGeo, 0xb83a3a), paper: mk(paperGeo, 0xdadad2), bag: mk(bagGeo, 0x2a2d33) };
    const used: Record<LitterKind, number> = { can: 0, paper: 0, bag: 0 };
    for (let i = 0; i < TOTAL; i++) {
      const kind: LitterKind = i % 7 === 0 ? 'bag' : i % 3 === 0 ? 'paper' : 'can';
      const slot = used[kind]++;
      this.items.push({ kind, x: 0, z: 0, value: VALUES[kind], taken: true, t: 0, slot });
      this.meshes[kind].count = slot + 1;
      this.place(i);
    }
  }

  private place(i: number) {
    const it = this.items[i];
    const c = WM.roads.hubs[0];
    for (let tries = 0; tries < 8; tries++) {
      const r = ROADS.randomSpot(c.x, c.z, 0, c.radius * 1.2, 20, false);
      if (!r) break;
      const q = ROADS.spotOff(r.edge, r.i, r.dir, ROADS.sidewalkOffset(r.edge, Math.random() < 0.5 ? 1 : -1) + (Math.random() - 0.5));
      it.x = q.x; it.z = q.z; it.taken = false; it.t = 0;
      this.setMatrix(it);
      return;
    }
    const n = WM.roads.nodes[Math.floor(Math.random() * WM.roads.nodes.length)];
    it.x = n.x + (Math.random() - 0.5) * 30; it.z = n.z + (Math.random() - 0.5) * 30;
    it.taken = false; it.t = 0; this.setMatrix(it);
  }

  private setMatrix(it: LitterItem) {
    const m = this.meshes[it.kind];
    this.dummy.position.set(it.x, it.kind === 'paper' ? 0.012 : it.kind === 'bag' ? 0.14 : 0.05, it.z);
    this.dummy.rotation.set(0, (it.x * 13.7 + it.z * 7.3) % Math.PI, it.kind === 'paper' ? 0 : Math.PI / 2);
    this.dummy.scale.setScalar(1);
    this.dummy.updateMatrix();
    m.setMatrixAt(it.slot, this.dummy.matrix);
    m.instanceMatrix.needsUpdate = true;
  }

  /** En yakın toplanabilir çöp (yoksa null). */
  nearest(x: number, z: number, r: number) {
    let best: LitterItem | null = null, bd = r;
    for (const it of this.items) {
      if (it.taken) continue;
      const d = Math.hypot(it.x - x, it.z - z);
      if (d < bd) { bd = d; best = it; }
    }
    return best ? { item: best, d: bd } : null;
  }

  /** Çöpü topla: ödeme değerini döndürür (alınamadıysa 0). */
  take(it: LitterItem): number {
    if (it.taken) return 0;
    it.taken = true; it.t = 0;
    const m = this.meshes[it.kind];
    this.dummy.position.set(0, -10, 0); this.dummy.rotation.set(0, 0, 0); this.dummy.scale.setScalar(0.001);
    this.dummy.updateMatrix(); m.setMatrixAt(it.slot, this.dummy.matrix); m.instanceMatrix.needsUpdate = true;
    return it.value;
  }

  update(dt: number) {
    for (const it of this.items) {
      if (!it.taken) continue;
      it.t += dt;
      if (it.t > 60) this.place(this.items.indexOf(it));
    }
  }
}
