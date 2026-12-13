// Yaban hayatı: uçan kuş sürüsü ve çiçeklerin üstünde dolaşan arılar.
// Kuşlar: 2 InstancedMesh (gövde + kanat). Arılar: 1 InstancedMesh. Her karede
// yalnızca 3 matris güncellemesi yapılır → mobilde bedava.
import * as THREE from 'three';
import type { Game } from './Game';
import { groundHeight } from './physics';

const TMP = new THREE.Matrix4(), TMP2 = new THREE.Matrix4(), Q = new THREE.Quaternion(), V = new THREE.Vector3(), S = new THREE.Vector3(1, 1, 1);


function colored(g: THREE.BufferGeometry, hex: number, k = 1) {
  const c = new THREE.Color(hex).multiplyScalar(k);
  const n = g.attributes.position.count, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
function merge(list: THREE.BufferGeometry[]) {
  // küçük yardımcı: hepsini tek non-indexed geometride birleştir
  const verts: number[] = [], cols: number[] = [];
  for (const g of list) {
    const pos = g.attributes.position, col = g.attributes.color;
    if (!pos) continue;
    const idx = g.index;
    if (idx) {
      for (let i = 0; i < idx.count; i++) {
        const k = idx.getX(i);
        verts.push(pos.getX(k), pos.getY(k), pos.getZ(k));
        if (col) cols.push(col.getX(k), col.getY(k), col.getZ(k));
      }
    } else {
      for (let k = 0; k < pos.count; k++) {
        verts.push(pos.getX(k), pos.getY(k), pos.getZ(k));
        if (col) cols.push(col.getX(k), col.getY(k), col.getZ(k));
      }
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  out.computeVertexNormals();
  return out;
}

/** Kuş gövdesi: ince gövde + kuyruk. Kanatlar ayrı mesh. */
function birdBodyGeo() {
  const body = new THREE.CylinderGeometry(0.05, 0.09, 0.5, 5).rotateX(Math.PI / 2);
  const head = new THREE.SphereGeometry(0.075, 5, 4).translate(0, 0.03, 0.16);
  const tail = new THREE.ConeGeometry(0.1, 0.28, 4).rotateX(-Math.PI / 2).translate(0, 0, -0.32);
  return merge([colored(body, 0x2b2f36), colored(head, 0x353a42), colored(tail, 0x22262c)]);
}
function birdWingGeo() {
  // tek kanat: gövde ekseninden dışa doğru ince üçgen
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0.12, 0, 0, -0.1, 0.62, 0.04, -0.02,
    0, 0, -0.1, 0.62, 0.04, -0.02, 0.5, 0.02, -0.14,
  ], 3));
  g.computeVertexNormals();
  return colored(g, 0x3a4048);
}
function beeGeo() {
  const body = new THREE.SphereGeometry(0.075, 6, 5).scale(1, 0.85, 1.45);
  const stripes: THREE.BufferGeometry[] = [colored(body, 0xf2c12e)];
  for (const dz of [0.02, -0.05]) {
    const b = new THREE.SphereGeometry(0.076, 6, 3, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 0.88, 1.45).translate(0, 0, dz);
    stripes.push(colored(b, 0x1a1a1a));
  }
  const wingL = new THREE.BufferGeometry();
  wingL.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.06, 0.03, 0.12, 0.1, 0.1, 0.1, 0.06, -0.05], 3));
  wingL.computeVertexNormals();
  const wingR = wingL.clone(); wingR.scale(-1, 1, 1);
  return merge([...stripes, colored(wingL, 0xe8f0ff), colored(wingR, 0xe8f0ff)]);
}

interface Bird { a: number; r: number; y: number; sp: number; ph: number; cx: number; cz: number; dir: number }
interface Bee { hx: number; hz: number; a: number; r: number; y: number; sp: number; ph: number }

export class Wildlife {
  private bodies: THREE.InstancedMesh;
  private wl: THREE.InstancedMesh;
  private wr: THREE.InstancedMesh;
  private bees: THREE.InstancedMesh;
  private birds: Bird[] = [];
  private beeList: Bee[] = [];
  private t = 0;
  private mat: THREE.MeshStandardMaterial;

  constructor(private g: Game) {
    const scene = g.scene;
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0.05, side: THREE.DoubleSide });
    const NB = 22;
    const bodyGeo = birdBodyGeo();
    const wingGeo = birdWingGeo();
    this.bodies = new THREE.InstancedMesh(bodyGeo, this.mat, NB);
    this.wl = new THREE.InstancedMesh(wingGeo, this.mat, NB);
    this.wr = new THREE.InstancedMesh(wingGeo, this.mat, NB);
    for (const m of [this.bodies, this.wl, this.wr]) { m.frustumCulled = false; m.matrixAutoUpdate = false; }
    scene.add(this.bodies, this.wl, this.wr);
    const hx0 = g.pl?.x ?? 0, hz0 = g.pl?.z ?? 0;
    for (let i = 0; i < NB; i++) {
      this.birds.push({
        a: (i / NB) * 6.2832 + Math.random() * 0.4, r: 38 + Math.random() * 55,
        y: 26 + Math.random() * 34, sp: (0.1 + Math.random() * 0.09) * (Math.random() < 0.5 ? 1 : -1),
        ph: Math.random() * 6.2832, cx: hx0, cz: hz0, dir: 1,
      });
    }
    const NBEE = 18;
    this.bees = new THREE.InstancedMesh(beeGeo(), this.mat, NBEE);
    this.bees.frustumCulled = false; this.bees.matrixAutoUpdate = false;
    scene.add(this.bees);
    for (let i = 0; i < NBEE; i++) this.beeList.push({ hx: 0, hz: 0, a: Math.random() * 6.28, r: 0.6 + Math.random() * 1.6, y: 1.1 + Math.random() * 0.8, sp: 0.8 + Math.random() * 1.4, ph: Math.random() * 6.28 });
    this.assignBees();
  }

  /** Arılar park/bahçe çiçeklerine dağıtılır. */
  private assignBees() {
    const seats = this.g.world.open.seats.filter((s) => s.park);
    const homes: { x: number; z: number }[] = [];
    for (const s of seats) homes.push({ x: s.x, z: s.z });
    const spots = this.g.spots ?? [];
    for (const sp of spots) if (/cafe|restaurant|market/.test(sp.id)) homes.push({ x: sp.x, z: sp.z });
    if (!homes.length) homes.push({ x: this.g.pl?.x ?? 0, z: this.g.pl?.z ?? 0 });
    this.beeList.forEach((b, i) => { const h = homes[i % homes.length]; b.hx = h.x + (Math.random() - 0.5) * 6; b.hz = h.z + (Math.random() - 0.5) * 6; });
  }

  update(dt: number, night: number) {
    this.t += dt;
    const g = this.g, pl = g.pl;
    if (g.interior?.inside || g.cafe?.inside || g.venues?.inside) { this.bodies.visible = this.wl.visible = this.wr.visible = this.bees.visible = false; return; }
    // sürü merkezi oyuncuya yumuşak takip eder
    const nightHide = night > 0.72;
    this.bodies.visible = this.wl.visible = this.wr.visible = !nightHide;
    let w = 0;
    for (const b of this.birds) {
      b.cx += (pl.x - b.cx) * Math.min(1, dt * 0.06);
      b.cz += (pl.z - b.cz) * Math.min(1, dt * 0.06);
      b.a += b.sp * dt * b.dir;
      // sürü yönü değişince kanat çırpma hızlanır
      const x = b.cx + Math.cos(b.a) * b.r, z = b.cz + Math.sin(b.a) * b.r;
      const y = b.y + Math.sin(this.t * 0.7 + b.ph) * 1.6;
      const yaw = -b.a + (b.sp > 0 ? 0 : Math.PI);
      const bank = Math.sin(this.t * 0.8 + b.ph) * 0.18 + (b.sp > 0 ? -0.14 : 0.14);
      Q.setFromEuler(new THREE.Euler(0, yaw, bank, 'YXZ'));
      V.set(x, y, z);
      TMP.compose(V, Q, S.set(1, 1, 1));
      this.bodies.setMatrixAt(w, TMP);
      const flap = Math.sin(this.t * 9 + b.ph) * 0.8;
      for (const side of [0, 1]) {
        const sgn = side ? 1 : -1;
        const wm = side ? this.wr : this.wl;
        TMP2.makeRotationZ(sgn * flap);
        TMP2.scale(new THREE.Vector3(sgn, 1, 1));
        TMP2.premultiply(TMP);
        wm.setMatrixAt(w, TMP2);
      }
      w++;
    }
    this.bodies.instanceMatrix.needsUpdate = true;
    this.wl.instanceMatrix.needsUpdate = true;
    this.wr.instanceMatrix.needsUpdate = true;
    // ---- arılar: çiçeklerin üstünde küçük daireler, sadece yakında çizilir
    let nearBee = false;
    for (const b of this.beeList) if (Math.hypot(b.hx - pl.x, b.hz - pl.z) < 60) { nearBee = true; break; }
    this.bees.visible = nearBee && !nightHide;
    if (!this.bees.visible) return;
    let k = 0;
    for (const b of this.beeList) {
      b.a += b.sp * dt;
      const x = b.hx + Math.cos(b.a) * b.r, z = b.hz + Math.sin(b.a) * b.r;
      const y = groundHeight(x, z) + b.y + Math.sin(this.t * 3 + b.ph) * 0.18;
      const d = Math.hypot(x - pl.x, z - pl.z);
      const vis = d < 55;
      Q.setFromEuler(new THREE.Euler(Math.sin(this.t * 5 + b.ph) * 0.25, b.a + Math.PI / 2, 0, 'YXZ'));
      V.set(x, y, z);
      const k2 = vis ? 0.72 : 0;
      TMP.compose(V, Q, S.set(k2, k2, k2));
      this.bees.setMatrixAt(k++, TMP);
    }
    this.bees.instanceMatrix.needsUpdate = true;
  }
}
