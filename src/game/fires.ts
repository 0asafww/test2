// Yangın sistemi: araç patlaması ve rastgele şehir olayı yangın bırakır; itfaiye hortumla söndürür.
// Etki (parçacık) prosedüreldir; itfaiye aracı Kenney Car Kit (CC0) GLB'dir.
import * as THREE from 'three';
import type { Game } from './Game';

export interface Fire { id: number; x: number; y: number; z: number; hp: number; maxHp: number; t: number; size: number; reported: boolean }

export class FireManager {
  list: Fire[] = [];
  private nid = 1; private emitT = 0;
  private light: THREE.PointLight;
  constructor(private g: Game) {
    this.light = new THREE.PointLight(0xff7a30, 0, 38, 1.6); this.light.visible = false; g.scene.add(this.light);
  }
  add(x: number, z: number, y: number, life = 90, size = 1): Fire {
    const f: Fire = { id: this.nid++, x, y, z, hp: life, maxHp: life, t: 0, size, reported: false };
    this.list.push(f); return f;
  }
  nearest(x: number, z: number, r: number): Fire | null {
    let b: Fire | null = null, bd = r;
    for (const f of this.list) { const d = Math.hypot(f.x - x, f.z - z); if (d < bd) { bd = d; b = f; } }
    return b;
  }
  /** Hortum: yangının dayanıklılığını düşürür; hedef 0 olunca söner. */
  douse(f: Fire, amount: number) { f.hp -= amount; }
  update(dt: number) {
    const g = this.g, pl = g.player;
    this.emitT -= dt;
    let near: Fire | null = null, nd = 1e9;
    for (const f of this.list) {
      f.t += dt; f.hp -= dt * 0.4;                       // kendiliğinden yavaşça azalır (90 sn ≈ 0.4/sn * 90 = 36 → itfaiyesiz yaklaşık 4 dk)
      const d = Math.hypot(f.x - pl.x, f.z - pl.z);
      if (d < nd) { nd = d; near = f; }
      if (d < 3.2 && !g.pl.dead) g.hurtPlayer(7 * dt);
      if (this.emitT <= 0 && d < 140) {
        const k = Math.max(0.25, f.hp / f.maxHp) * f.size;
        for (let i = 0; i < 3; i++) g.fx.fireBall(f.x + (Math.random() - 0.5) * 2.2 * k, f.y + 0.2, f.z + (Math.random() - 0.5) * 2.2 * k, (Math.random() - 0.5) * 0.6, 2.2 + Math.random() * 1.5, (Math.random() - 0.5) * 0.6, 0.9 * k + 0.3, 0.55 + Math.random() * 0.4);
        g.fx.smokePuff(f.x, f.y + 2, f.z, 0.5, 2.5, 0.2, 1.8 * k + 0.5, 3, 0x2a2a2a, 0.45);
      }
    }
    if (this.emitT <= 0) this.emitT = 0.09;
    if (near && nd < 90) { this.light.visible = true; this.light.position.set(near.x, near.y + 2.2, near.z); this.light.intensity = (60 + Math.random() * 30) * Math.max(0.2, near.hp / near.maxHp); }
    else this.light.visible = false;
    for (let i = this.list.length - 1; i >= 0; i--) if (this.list[i].hp <= 0) { this.list.splice(i, 1); }
  }
}
