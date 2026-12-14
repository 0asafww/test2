import * as THREE from 'three';

export const LIGHT_SLOTS = 8;

interface Scored { l: THREE.PointLight; s: number }

export class LightBudget {
  private pool: THREE.PointLight[] = [];
  private filler: THREE.PointLight[] = [];
  private scored: Scored[] = [];
  private nextScan = 0;
  private readonly pos = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < LIGHT_SLOTS; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 1, 2);
      l.position.set(0, -4000, 0);
      l.visible = false;
      scene.add(l);
      this.filler.push(l);
    }
  }

  private scan(scene: THREE.Scene) {
    this.pool.length = 0;
    scene.traverse((o) => {
      const l = o as THREE.PointLight;
      if (l.isPointLight && !this.filler.includes(l)) this.pool.push(l);
    });
  }

  private parentsVisible(l: THREE.Object3D) {
    for (let p = l.parent; p; p = p.parent) if (!p.visible) return false;
    return true;
  }

  update(scene: THREE.Scene, camPos: THREE.Vector3, keep: number) {
    const slots = Math.max(1, Math.min(LIGHT_SLOTS, Math.round(keep)));
    const now = performance.now();
    if (now >= this.nextScan) { this.nextScan = now + 1000; this.scan(scene); }
    this.scored.length = 0;
    for (const l of this.pool) {
      l.visible = false;
      if (l.intensity <= 0.01 || !this.parentsVisible(l)) continue;
      l.getWorldPosition(this.pos);
      const d2 = this.pos.distanceToSquared(camPos);
      const range = l.distance > 0 ? l.distance + 20 : 400;
      if (d2 > range * range) continue;
      this.scored.push({ l, s: l.intensity / (1 + d2) });
    }
    this.scored.sort((a, b) => b.s - a.s);
    const used = Math.min(slots, this.scored.length);
    for (let i = 0; i < used; i++) this.scored[i].l.visible = true;
    for (let i = 0; i < LIGHT_SLOTS; i++) this.filler[i].visible = i < slots - used;
  }
}
