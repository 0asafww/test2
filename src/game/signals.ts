import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { RoadNet } from './roadnet';
import { signalPhase, roadBands } from './roadnet';

interface Head { dead?: boolean; node: number; group: number; x: number; y: number; z: number; yaw: number; phase: number }

export class SignalSystem {
  private heads: Head[] = [];
  private poles: THREE.InstancedMesh | null = null;
  private lamps: THREE.InstancedMesh[] = [];
  private mats: THREE.Material[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private net: RoadNet | null = null;
  private acc = 0;

  constructor(private scene: THREE.Scene) {}

  build(net: RoadNet) {
    this.net = net;
    for (const s of net.signals.values()) {
      const nd = net.nodes[s.node];
      for (const a of s.approaches) {
        const e = net.edges[a.edge];
        const off = roadBands(e).half - 0.6;
        const px = nd.x + a.tx * (a.stop + 1.2) + a.tz * off;
        const pz = nd.z + a.tz * (a.stop + 1.2) - a.tx * off;
        const y = net.groundAt(px, pz);
        this.heads.push({ node: s.node, group: a.group, x: px, y, z: pz, yaw: Math.atan2(a.tx, a.tz), phase: -1 });
      }
    }
    const n = this.heads.length;
    if (!n) return;
    const pole = new THREE.CylinderGeometry(0.07, 0.1, 5.2, 6); pole.translate(0, 2.6, 0);
    const arm = new THREE.BoxGeometry(0.08, 0.08, 1.1); arm.translate(0, 5.1, 0.55);
    const box = new THREE.BoxGeometry(0.42, 1.1, 0.3); box.translate(0, 5.1, 1.1);
    const post = mergeGeometries([pole, arm, box].map((g) => g.index ? g.toNonIndexed() : g))!;
    for (const g of [pole, arm, box]) g.dispose();
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1d2025, roughness: 0.6, metalness: 0.4 });
    this.poles = new THREE.InstancedMesh(post, poleMat, n);
    this.geos.push(post); this.mats.push(poleMat);
    const lampGeo = new THREE.CircleGeometry(0.13, 10);
    this.geos.push(lampGeo);
    const cols = [0xff2a1c, 0xffb400, 0x22e06a];
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    this.heads.forEach((h, i) => {
      q.setFromAxisAngle(up, h.yaw); p.set(h.x, h.y, h.z);
      mat.compose(p, q, one); this.poles!.setMatrixAt(i, mat);
    });
    this.poles.frustumCulled = false; this.poles.matrixAutoUpdate = false;
    this.scene.add(this.poles);
    for (let k = 0; k < 3; k++) {
      const m = new THREE.MeshBasicMaterial({ color: cols[k], toneMapped: false });
      const im = new THREE.InstancedMesh(lampGeo, m, n);
      im.frustumCulled = false; im.matrixAutoUpdate = false;
      for (let i = 0; i < n; i++) im.setMatrixAt(i, this.zero);
      this.lamps.push(im); this.mats.push(m);
      this.scene.add(im);
    }
  }

  update(dt: number, time: number) {
    if (!this.net || !this.poles) return;
    this.acc += dt;
    if (this.acc < 0.25) return;
    this.acc = 0;
    const mat = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
    const ys = [5.45, 5.1, 4.75];
    for (let i = 0; i < this.heads.length; i++) {
      const h = this.heads[i];
      if (h.dead) continue;
      const ph = signalPhase(this.net.signals.get(h.node)!, h.group, time);
      if (ph === h.phase) continue;
      h.phase = ph;
      const on = ph === 0 ? 0 : ph === 1 ? 1 : 2;
      const sx = Math.sin(h.yaw), sz = Math.cos(h.yaw);
      for (let k = 0; k < 3; k++) {
        if (k !== on) { this.lamps[k].setMatrixAt(i, this.zero); continue; }
        q.setFromAxisAngle(up, h.yaw);
        p.set(h.x + sx * 1.26, h.y + ys[k] - 0 , h.z + sz * 1.26);
        mat.compose(p, q, one);
        this.lamps[k].setMatrixAt(i, mat);
      }
      for (const l of this.lamps) l.instanceMatrix.needsUpdate = true;
    }
  }

  breakNear(x: number, z: number, r: number): { x: number; y: number; z: number } | null {
    let bi = -1, bd = r * r;
    for (let i = 0; i < this.heads.length; i++) {
      const h = this.heads[i];
      if (h.dead) continue;
      const d = (h.x - x) ** 2 + (h.z - z) ** 2;
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi < 0 || !this.poles) return null;
    const h = this.heads[bi];
    h.dead = true;
    this.poles.setMatrixAt(bi, this.zero);
    this.poles.instanceMatrix.needsUpdate = true;
    for (const l of this.lamps) { l.setMatrixAt(bi, this.zero); l.instanceMatrix.needsUpdate = true; }
    return { x: h.x, y: h.y, z: h.z };
  }

  dispose() {
    if (this.poles) { this.scene.remove(this.poles); this.poles.dispose(); }
    for (const l of this.lamps) { this.scene.remove(l); l.dispose(); }
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
  }
}
