import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Game } from './Game';
import type { Car, Ped } from './types';
import { posePed } from './peds';
import { poseCar } from './vehicles';
import { setShadow } from './glbmodels';
import { setFrustum } from './renderBatches';
import { CAR_SPECS, type CarType } from './models';

function colored(parts: [THREE.BufferGeometry, number][]) {
  const geos = parts.map(([g, hex]) => {
    const c = new THREE.Color(hex), a = new Float32Array(g.getAttribute('position').count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = c.r; a[i + 1] = c.g; a[i + 2] = c.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
  });
  const geo = mergeGeometries(geos)!;
  for (const g of geos) g.dispose();
  return geo;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const UP = new THREE.Vector3(0, 1, 0);

/** Oyuncu ve yakın etkileşimler tam modelle; orta mesafe rastlantısal olmayan, toplu LOD ile. */
export class ActorView {
  private frustum = new THREE.Frustum();
  private pv = new THREE.Matrix4();
  private sphere = new THREE.Sphere();
  private part = new THREE.Object3D();
  private obj = new THREE.Object3D();
  private matrix = new THREE.Matrix4();
  private color = new THREE.Color();
  private material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.81 });
  private people: THREE.InstancedMesh;
  private cars = new Map<CarType, THREE.InstancedMesh>();
  private detailedPeds = new Set<Ped>();
  private detailedCars = new Set<Car>();
  private pedCandidates: { actor: Ped; d2: number }[] = [];
  private carCandidates: { actor: Car; d2: number }[] = [];

  constructor(private game: Game) {
    // Her yaya altı dönüşümlü küp; tüm LOD yayalar tek çizim çağrısı.
    this.people = this.batch(new THREE.BoxGeometry(1, 1, 1), 600, 'actors:npc-lod');
    this.people.material = new THREE.MeshStandardMaterial({ roughness: 0.86 });
    for (const type of ['sedan', 'suv', 'sport', 'taxi', 'van'] as const) {
      const { wid: w, len: l, wheelR: r } = CAR_SPECS[type];
      const taller = type === 'van' || type === 'suv';
      const shape: [THREE.BufferGeometry, number][] = [
        [box(w, taller ? 0.72 : 0.58, l, 0, 0.57, 0), 0xffffff],
        [box(w * 0.81, taller ? 0.67 : 0.42, l * (taller ? 0.64 : 0.53), 0, taller ? 1.17 : 0.99, -l * 0.08), 0x52707e],
        [box(w * 0.82, 0.09, l * (taller ? 0.64 : 0.52), 0, taller ? 1.54 : 1.23, -l * 0.08), 0xffffff],
      ];
      for (const x of [-w * 0.46, w * 0.46]) for (const z of [-l * 0.32, l * 0.32]) {
        shape.push([new THREE.CylinderGeometry(r, r, 0.22, 8).rotateZ(Math.PI / 2).translate(x, r, z), 0x26272b]);
      }
      if (type === 'taxi') shape.push([box(0.37, 0.13, 0.2, 0, 1.34, 0), 0xffe38a]);
      this.cars.set(type, this.batch(colored(shape), 64, `actors:${type}-lod`));
    }
  }

  private batch(geo: THREE.BufferGeometry, n: number, name: string) {
    const m = new THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>(geo, this.material, n);
    m.name = name;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    m.setColorAt(0, new THREE.Color(1, 1, 1));
    m.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    m.count = 0; m.visible = false; m.frustumCulled = false;
    this.game.scene.add(m); return m;
  }

  private instance(batch: THREE.InstancedMesh, matrix: THREE.Matrix4, color: THREE.Color) {
    const i = batch.count;
    batch.setMatrixAt(i, matrix); batch.setColorAt(i, color); batch.count++;
  }

  private person(p: Ped) {
    const batch = this.people;
    if (batch.count + 6 > batch.instanceMatrix.count) return false;
    const o = this.obj;
    o.position.set(p.x, p.y, p.z); o.rotation.set(0, p.yaw, 0); o.updateMatrix();
    const limb = (x: number, y: number, w: number, h: number, d: number, tilt: number, color: number) => {
      this.part.position.set(x, y, 0); this.part.scale.set(w, h, d); this.part.rotation.set(tilt, 0, 0); this.part.updateMatrix();
      this.instance(batch, this.matrix.multiplyMatrices(o.matrix, this.part.matrix), this.color.setHex(color));
    };
    const speed = Math.hypot(p.vx, p.vz), walk = Math.sin(p.phase * (speed > 3 ? 10 : 7)) * Math.min(0.63, speed * 0.27);
    limb(0, 1.03, 0.36, 0.57, 0.23, 0, p.renderShirt ?? 0x6d7a86);
    limb(0, 1.46, 0.22, 0.25, 0.21, 0, p.renderSkin ?? 0xd9a066);
    limb(-0.10, 0.34, 0.15, 0.66, 0.18, walk, p.renderPants ?? 0x283244);
    limb(0.10, 0.34, 0.15, 0.66, 0.18, -walk, p.renderPants ?? 0x283244);
    limb(-0.229, 0.99, 0.11, 0.47, 0.13, -walk, p.renderShirt ?? 0x6d7a86);
    limb(0.229, 0.99, 0.11, 0.47, 0.13, walk, p.renderShirt ?? 0x6d7a86);
    return true;
  }

  update(dt: number) {
    const g = this.game, cam = g.camera, sh = g.renderer.shadowMap.enabled && !g.world.indoor;
    setFrustum(cam, this.frustum, this.pv);
    this.people.count = 0;
    for (const b of this.cars.values()) b.count = 0;
    this.pedCandidates.length = this.carCandidates.length = 0;
    const low = g.gfx.dist < 720;
    const pedFar = g.isTouch ? 108 : low ? 123 : 150, carFar = g.isTouch ? 220 : low ? 240 : 310;
    const dist2 = (x: number, z: number) => (x - cam.position.x) ** 2 + (z - cam.position.z) ** 2;
    const visible = (x: number, y: number, z: number, r: number) => {
      this.sphere.center.set(x, y, z); this.sphere.radius = r;
      return this.frustum.intersectsSphere(this.sphere);
    };
    for (const p of g.peds) {
      const d2 = dist2(p.x, p.z), group = p.model.group;
      const old = group.visible;
      group.visible = false;
      if (p.renderHidden || p.riding || d2 > pedFar ** 2 || !visible(p.x, p.y + 0.8, p.z, 1.55)) continue;
      const ambient = p.kind === 'civ' && (p.state === 'walk' || p.state === 'chat') && !p.script && !p.dance;
      if (ambient) this.pedCandidates.push({ actor: p, d2 });
      else {
        group.visible = true;
        posePed(g, p, dt, d2, !old);
        setShadow(group, sh && d2 < (g.isTouch ? 18 : 33) ** 2);
      }
    }
    this.pedCandidates.sort((a, b) => a.d2 - b.d2);
    let n = 0;
    for (const { actor: p, d2 } of this.pedCandidates) {
      const near = d2 < ((low ? 30 : 47) + (this.detailedPeds.has(p) ? 4 : 0)) ** 2 && n < (low ? 4 : 8);
      if (!near && this.person(p)) { this.detailedPeds.delete(p); p.poseDebt = 0; continue; }
      n++;
      const entered = !this.detailedPeds.has(p);
      this.detailedPeds.add(p);
      p.model.group.visible = true;
      posePed(g, p, dt, d2, entered);
      setShadow(p.model.group, sh && d2 < (g.isTouch ? 18 : 33) ** 2);
    }
    for (const p of this.detailedPeds) if (!p.model.group.visible) this.detailedPeds.delete(p);
    for (const c of g.cars) {
      const d2 = dist2(c.x, c.z), group = c.model.group;
      group.visible = false;
      if (c !== g.inCar && (d2 > carFar ** 2 || !visible(c.x, c.y + 0.85, c.z, c.halfLen + 1.2))) continue;
      if (this.cars.has(c.type) && c !== g.inCar && !c.keep && !c.dead && c.driver !== 'cop' && c.mode !== 'dispatch') this.carCandidates.push({ actor: c, d2 });
      else { group.visible = true; poseCar(g, c, dt, d2); setShadow(group, sh && d2 < (g.isTouch ? 24 : 46) ** 2); }
    }
    this.carCandidates.sort((a, b) => a.d2 - b.d2);
    n = 0;
    for (const { actor: c, d2 } of this.carCandidates) {
      const b = this.cars.get(c.type)!;
      if ((d2 >= ((low ? 28 : 50) + (this.detailedCars.has(c) ? 5 : 0)) ** 2 || n >= (low ? 3 : 6)) && b.count < b.instanceMatrix.count) {
        this.detailedCars.delete(c);
        this.obj.position.set(c.x, c.y, c.z); this.obj.quaternion.setFromAxisAngle(UP, c.yaw); this.obj.updateMatrix();
        this.instance(b, this.obj.matrix, c.model.bodyMat.color); continue;
      }
      n++;
      this.detailedCars.add(c);
      c.model.group.visible = true; poseCar(g, c, dt, d2);
      setShadow(c.model.group, sh && d2 < (g.isTouch ? 24 : 46) ** 2);
    }
    for (const c of this.detailedCars) if (!c.model.group.visible) this.detailedCars.delete(c);
    this.flush(this.people);
    for (const b of this.cars.values()) this.flush(b);
  }

  private flush(m: THREE.InstancedMesh) {
    m.visible = m.count > 0;
    if (!m.visible) return;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  dispose() {
    for (const b of [this.people, ...this.cars.values()]) { b.removeFromParent(); b.geometry.dispose(); b.dispose(); }
    this.people.material.dispose(); this.material.dispose();
  }
}
