import * as THREE from 'three';
import { makeHuman, type HumanModel } from './models';
import { makeHumanQ, glbReady } from './glbmodels';

/**
 * Sahil yaşamı: tahta yol üstünde satıcılar, bisikletli/scooterlı NPC'ler ve
 * kumsalda düzenli şezlonglar. Buradaki aktörler ped AI'sine girmez; sabit
 * rotada ucuz hareket eder. Amaç, sahil şeridini kalabalık ve gerçekçi göstermek.
 */

type Collider = { addBox(b: { minX: number; maxX: number; minZ: number; maxZ: number; h: number }): void };

const TOWEL_COLS = [0xff4f6d, 0xffd23f, 0x38e8ff, 0xf4f4f4, 0x9b5de5, 0x2ec4a6];

// Gerçekçi görünüm: soluk tenler, doğal saçlar, kirli/keten kıyafet renkleri.
const SKINS = [0xf3d6bc, 0xe6c4a2, 0xd6a97e, 0xc28f61, 0xa9744a, 0x8a5a36, 0x6b4426];
const HAIRS = [0x1a120c, 0x2b1d12, 0x3f2a18, 0x5c3f24, 0x8a6a3e, 0xb59a68, 0x6f6f6f];
const SHIRTS = [0x2f4257, 0x6d7a86, 0xdad3c2, 0x9e4a38, 0x3f6450, 0x22242a, 0xc0a57c, 0x6a5d76, 0xb2b7bd, 0x8b4049];
const PANTS = [0x2b3240, 0x3b3d42, 0x6d6353, 0x1f2126, 0x53606e, 0xa9a08b];
const SHOES = [0x161616, 0x3b2c22, 0xd6d6d6, 0x25303c];
const HELMETS = [0xf2f2f2, 0x23262c, 0xb03a3a, 0x2f5a8a, 0xd8c23a];

/** Rastgele ama tutarlı bir görünüm: koyu tende koyu saç, uyumlu kıyafet. */
type LookOpts = Partial<Parameters<typeof makeHuman>[0]>;
function look(extra: LookOpts = {}) {
  const si = Math.floor(Math.random() * SKINS.length);
  const skin = SKINS[si];
  const hair = HAIRS[Math.min(HAIRS.length - 1, Math.floor(si * 0.8 + Math.random() * 2))];
  const shirt = pick(SHIRTS), pants = pick(PANTS.filter((p) => p !== shirt));
  return makeHuman({ shirt, pants, skin, hair, shoe: pick(SHOES), ...extra });
}
const tmpQ = new THREE.Quaternion(), tmpV = new THREE.Vector3(), tmpS = new THREE.Vector3(1, 1, 1);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
function mat4(x: number, y: number, z: number, ry: number, sx = 1, sy = 1, sz = 1) {
  tmpQ.setFromAxisAngle(Y_AXIS, ry);
  return new THREE.Matrix4().compose(tmpV.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
}
function inst(geo: THREE.BufferGeometry, material: THREE.Material, mats: THREE.Matrix4[], colors?: number[]) {
  const m = new THREE.InstancedMesh(geo, material, mats.length);
  mats.forEach((mm, i) => m.setMatrixAt(i, mm));
  if (colors) { const c = new THREE.Color(); mats.forEach((_, i) => m.setColorAt(i, c.setHex(colors[i % colors.length]))); }
  m.instanceMatrix.needsUpdate = true;
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/** Kumsal + tahta yol üstündeki sabit eşyalar. */
export function buildBeachProps(scene: THREE.Scene, col: Collider, rnd: () => number) {
  /** Gece yakılan neon şerit. Materyal `neon` işaretlidir; BoardwalkLife gece açar. */
  const neon = (w: number, h: number, d: number, color: number) => {
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    m.userData.neon = true;
    return new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  };
  const woodM = new THREE.MeshStandardMaterial({ color: 0x9a7448, roughness: 0.85 });
  const slatM = new THREE.MeshStandardMaterial({ color: 0xd8b784, roughness: 0.75 });
  const metalM = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 0.8, roughness: 0.35 });
  const clothM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });

  // ---- şezlonglar: denize bakan ikili sıralar, şemsiye + havlu ----
  const bedGeo = new THREE.BoxGeometry(0.74, 0.1, 1.85);
  // Arka dayanağın eğimi geometriye pişirilir: örnek (instance) matrisi yalnız yaw taşır.
  const backGeo = new THREE.BoxGeometry(0.74, 0.72, 0.09).translate(0, 0.34, 0).rotateX(0.55);
  const legGeo = new THREE.BoxGeometry(0.07, 0.4, 0.07);
  const frameGeo = new THREE.BoxGeometry(0.82, 0.06, 0.09);
  const towelGeo = new THREE.BoxGeometry(0.62, 0.04, 1.25);
  const umbGeo = new THREE.ConeGeometry(1.85, 0.75, 10).translate(0, 2.42, 0);
  const poleGeo = new THREE.CylinderGeometry(0.05, 0.06, 2.4, 6).translate(0, 1.2, 0);
  const umbM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7 });

  const beds: THREE.Matrix4[] = [], backs: THREE.Matrix4[] = [], legs: THREE.Matrix4[] = [], frames: THREE.Matrix4[] = [];
  const towels: THREE.Matrix4[] = [], towelCols: number[] = [];
  const umbs: THREE.Matrix4[] = [], poles: THREE.Matrix4[] = [], umbCols: number[] = [];
  const UMB = [0xff4fa0, 0x30d0e8, 0xffb020, 0xf4f4f4, 0xa060ff];
  let ui = 0;
  const zones = [-250, -222, -194, -104, -76, -22, 6, 58, 92, 152, 186, 232, 260, 288];
  for (const z of zones) {
    for (const row of [-375.4, -380.6]) {
      umbs.push(mat4(row - 1.4, 0, z, 0)); poles.push(mat4(row - 1.4, 0, z, 0)); umbCols.push(UMB[ui++ % 5]);
      for (const dz of [-1.7, 1.7]) {
        const x = row, zz = z + dz, ry = -Math.PI / 2;
        beds.push(mat4(x, 0.38, zz, ry));
        // Şezlong artık katı: içinden geçilmiyor (alçak kutu).
        col.addBox({ minX: x - 0.45, maxX: x + 1.05, minZ: zz - 1.0, maxZ: zz + 1.0, h: 0.55 });
        backs.push(mat4(x + 0.78, 0.42, zz, ry));
        frames.push(mat4(x, 0.2, zz, ry));
        for (const sx of [-0.3, 0.3]) for (const sz of [-0.62, 0.62]) legs.push(mat4(x + sx, 0.2, zz + sz, ry));
        towels.push(mat4(x - 0.22, 0.45, zz, ry)); towelCols.push(TOWEL_COLS[Math.abs(beds.length * 3 + z) % TOWEL_COLS.length]);
      }
    }
  }
  scene.add(inst(bedGeo, slatM, beds), inst(backGeo, slatM, backs), inst(legGeo, metalM, legs), inst(frameGeo, metalM, frames));
  const tm = inst(towelGeo, clothM.clone(), towels, towelCols); tm.castShadow = false; scene.add(tm);
  scene.add(inst(umbGeo, umbM, umbs, umbCols), inst(poleGeo, metalM, poles));

  // Kumsala serilmiş havlular (şezlongsuz)
  const spread: THREE.Matrix4[] = [], spreadCols: number[] = [];
  for (let i = 0; i < 26; i++) {
    spread.push(mat4(-386 + rnd() * 9, 0.05, -320 + rnd() * 640, rnd() * 3.1));
    spreadCols.push(TOWEL_COLS[i % TOWEL_COLS.length]);
  }
  const sm = inst(new THREE.BoxGeometry(0.9, 0.03, 1.9), clothM.clone(), spread, spreadCols); sm.castShadow = false; scene.add(sm);

  // ---- duşlar (tahta direk + duş başlığı + tahliye ızgarası) ----
  const postM = new THREE.MeshStandardMaterial({ color: 0x6b5232, roughness: 0.9 });
  for (const z of [-186, -12, 112, 268]) {
    const g = new THREE.Group();
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, 2.5, 0.16), postM); post.position.y = 1.25;
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.12, 0.12), postM); arm.position.set(-0.27, 2.42, 0);
    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.1, 12), metalM); head.position.set(-0.52, 2.32, 0);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.05, 14), metalM); plate.position.set(-0.52, 0.06, 0);
    g.add(post, arm, head, plate); g.position.set(-366.5, 0, z); scene.add(g);
    col.addBox({ minX: -367, maxX: -366, minZ: z - 0.4, maxZ: z + 0.4, h: 2.6 });
  }

  // ---- soyunma kabinleri ----
  const cabM = new THREE.MeshStandardMaterial({ color: 0x4f7f9a, roughness: 0.75 });
  const cabRoofM = new THREE.MeshStandardMaterial({ color: 0xe8e0d0, roughness: 0.6 });
  for (const z of [-150, 40, 210]) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.1, 2.5, 2.1), cabM); body.position.y = 1.25;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.14, 2.35), cabRoofM); roof.position.y = 2.57;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.85, 2.05, 0.05), new THREE.MeshStandardMaterial({ color: 0x213645, roughness: 0.8 }));
    door.position.set(0, 1.05, 1.06);
    g.add(body, roof, door); g.position.set(-368.5, 0, z); scene.add(g);
    col.addBox({ minX: -369.6, maxX: -367.4, minZ: z - 1.1, maxZ: z + 1.1, h: 2.7 });
  }

  // ---- çöp bidonları (tahta fıçı) ----
  const binM = new THREE.MeshStandardMaterial({ color: 0x4a3a24, roughness: 0.9 });
  const bandM = new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.7, roughness: 0.4 });
  for (const z of [-300, -140, -40, 70, 190, 300]) {
    const g = new THREE.Group();
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.3, 0.9, 12), binM); b.position.y = 0.45;
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.08, 12), bandM); lid.position.y = 0.94;
    g.add(b, lid); g.position.set(-362.9, 0, z); scene.add(g);
  }

  // ---- plaj bayrakları (kıyı çizgisi boyunca) ----
  const flagM = new THREE.MeshStandardMaterial({ color: 0xff3f5a, roughness: 0.7, side: THREE.DoubleSide });
  const poleW = new THREE.MeshStandardMaterial({ color: 0xe8e8e8 });
  for (const z of [-280, -160, -40, 80, 200, 320]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 3.4, 6), poleW); p.position.set(-390, 1.7, z); scene.add(p);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7), flagM); f.position.set(-389.4, 3.1, z); f.rotation.y = Math.PI / 2; scene.add(f);
  }

  // ---- mısır arabası (sahil tahta yolu) ----
  {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 2.6), new THREE.MeshStandardMaterial({ color: 0xd8dde2, metalness: 0.7, roughness: 0.35 }));
    body.position.y = 0.85;
    const grill = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.16, 1.5), new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.6 }));
    grill.position.set(0, 1.34, 0.15);
    g.add(body, grill);
    const cornM = new THREE.MeshStandardMaterial({ color: 0xf2c641, roughness: 0.7 });
    for (let i = 0; i < 5; i++) {
      const c = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.42, 8), cornM);
      c.position.set(-0.36 + (i % 3) * 0.36, 1.5, -0.2 + Math.floor(i / 3) * 0.4); c.rotation.x = 0.3; g.add(c);
    }
    const umb = new THREE.Mesh(new THREE.ConeGeometry(1.7, 0.55, 10), new THREE.MeshStandardMaterial({ color: 0xff3f5a, roughness: 0.8 }));
    umb.position.set(0, 2.75, 0); g.add(umb);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.7, 6), metalM); pole.position.set(0, 1.95, 0); g.add(pole);
    for (const sz of [-0.9, 0.9]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.1, 12).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1a1a })); w.position.set(0, 0.34, sz); g.add(w); }
    for (const sx of [-0.78, 0.78]) { const s = neon(0.06, 0.05, 2.5, 0xff2f8a); s.position.set(sx, 1.26, 0); g.add(s); }
    g.position.set(-361.2, 0.25, 34); g.rotation.y = 0; scene.add(g);
    col.addBox({ minX: -362.2, maxX: -360.2, minZ: 32.6, maxZ: 35.4, h: 2.9 });
  }

  // ---- pamuk şeker arabası ----
  {
    const g = new THREE.Group();
    const cart = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.9, 1.6), new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.5 }));
    cart.position.y = 0.7; g.add(cart);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 1.4), new THREE.MeshPhysicalMaterial({ color: 0xcfe6ef, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0 }));
    glass.position.y = 1.55; g.add(glass);
    const floss = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8), new THREE.MeshStandardMaterial({ color: 0xff8fd0, roughness: 1 }));
    floss.position.set(0, 1.7, 0); g.add(floss);
    const top = new THREE.Mesh(new THREE.ConeGeometry(1.1, 0.45, 8), new THREE.MeshStandardMaterial({ color: 0xff8fd0, roughness: 0.8 }));
    top.position.y = 2.25; g.add(top);
    for (const sz of [-0.6, 0.6]) { const w = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.09, 12).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1a1a })); w.position.set(0, 0.28, sz); g.add(w); }
    { const s = neon(1.18, 0.05, 0.05, 0x38e8ff); s.position.set(0, 1.98, 0.72); g.add(s); }
    { const s = neon(1.18, 0.05, 0.05, 0x38e8ff); s.position.set(0, 1.98, -0.72); g.add(s); }
    g.position.set(-361.2, 0.25, -70); g.rotation.y = 0.15; scene.add(g);
    col.addBox({ minX: -362, maxX: -360.4, minZ: -71, maxZ: -69, h: 2.4 });
  }

  // ---- hediyelik tezgâh (tahta yol kenarı) ----
  {
    const g = new THREE.Group();
    const table = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.12, 3.0), woodM); table.position.y = 1.0; g.add(table);
    for (const sz of [-1.35, 1.35]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(1.1, 1.0, 0.1), woodM); leg.position.set(0, 0.5, sz); g.add(leg); }
    const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.08, 3.4), new THREE.MeshStandardMaterial({ color: 0x38e8ff, roughness: 0.7 }));
    canopy.position.set(0, 2.5, 0); g.add(canopy);
    for (const sx of [-1.1, 1.1]) for (const sz of [-1.55, 1.55]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.5, 6), metalM); p.position.set(sx, 1.25, sz); g.add(p); }
    const shirt = new THREE.MeshStandardMaterial({ color: 0xffd23f, roughness: 0.9 });
    for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.35, 0.3), shirt); b.position.set(0, 1.25, -1.05 + i * 0.7); g.add(b); }
    for (const sx of [-1.18, 1.18]) { const s = neon(0.05, 0.05, 3.3, 0x9b5de5); s.position.set(sx, 2.42, 0); g.add(s); }
    g.position.set(-361.2, 0.25, 170); g.rotation.y = -0.1; scene.add(g);
    col.addBox({ minX: -362.2, maxX: -360.2, minZ: 168.2, maxZ: 171.8, h: 2.6 });
  }
}

// ---------------------------------------------------------------- hareketli sahil aktörleri

type ActKind = 'bike' | 'scooter' | 'walk' | 'clean';

interface Actor {
  g: THREE.Group;
  human: HumanModel;
  wheels: THREE.Object3D[];
  kind: ActKind;
  z: number;
  x: number;
  dir: number;
  speed: number;
  phase: number;
  lane: number;
  waveT: number;
}

interface Vendor { g: THREE.Group; human: HumanModel; phase: number; waveT: number }

const WALK_FILES = ['m_Casual', 'm_Casual2', 'm_Beach', 'm_Worker', 'w_Casual', 'w_Formal', 'w_Punk'];

function pick<T>(a: T[]): T { return a[Math.floor(Math.random() * a.length)]; }

function makeBike(color: number) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.5, roughness: 0.36 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.85 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc4c8cd, metalness: 0.9, roughness: 0.3 });
  const R = 0.34;
  const wheels: THREE.Object3D[] = [];
  const spokeY = new THREE.BoxGeometry(0.012, R * 1.86, 0.012), spokeZ = new THREE.BoxGeometry(0.012, 0.012, R * 1.86);
  for (const z of [0.55, -0.55]) {
    const w = new THREE.Group(); w.position.set(0, R, z);
    const tire = new THREE.Mesh(new THREE.TorusGeometry(R, 0.042, 6, 18), dark); tire.rotation.y = Math.PI / 2;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R - 0.055, 0.013, 4, 18), chrome); rim.rotation.y = Math.PI / 2;
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.12, 8).rotateZ(Math.PI / 2), chrome);
    w.add(tire, rim, hub, new THREE.Mesh(spokeY, chrome), new THREE.Mesh(spokeZ, chrome));
    g.add(w); wheels.push(w);
  }
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.02), paint); frame.position.set(0, 0.6, 0); frame.rotation.x = 0.18;
  const down = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.55, 0.07), paint); down.position.set(0, 0.55, 0.3); down.rotation.x = -0.5;
  const seatTube = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.42, 0.055), paint); seatTube.position.set(0, 0.78, -0.24); seatTube.rotation.x = -0.16;
  const seatPost = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.2, 6), chrome); seatPost.position.set(0, 0.92, -0.31);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, 0.28), dark); seat.position.set(0, 1.02, -0.33);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.035, 0.035), chrome); bar.position.set(0, 1.06, 0.47);
  for (const sx of [-1, 1]) { const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.11, 8).rotateZ(Math.PI / 2), dark); grip.position.set(sx * 0.21, 1.06, 0.47); g.add(grip); }
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.36, 6), chrome); stem.position.set(0, 0.9, 0.51); stem.rotation.x = 0.32;
  const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.62, 6), chrome); fork.position.set(0, 0.56, 0.56); fork.rotation.x = 0.22;
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.24), chrome); basket.position.set(0, 0.92, 0.62);
  const crank = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 12).rotateZ(Math.PI / 2), chrome); crank.position.set(0, 0.36, 0.04);
  const chain = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.016, 0.62), dark); chain.position.set(0.05, 0.42, -0.16);
  const rearFender = new THREE.Mesh(new THREE.TorusGeometry(R + 0.045, 0.019, 4, 12, Math.PI * 0.72).rotateY(Math.PI / 2), paint);
  rearFender.position.set(0, R, -0.55); rearFender.rotation.x = 0.6;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshStandardMaterial({ color: 0xf6f0d8, roughness: 0.4, emissive: 0x332f1e }));
  head.position.set(0, 0.9, 0.63);
  const bell = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), chrome); bell.position.set(0.14, 1.07, 0.45);
  g.add(frame, down, seatTube, seatPost, seat, bar, stem, fork, basket, crank, chain, rearFender, head, bell);
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
  return { g, wheels };
}

function makeScooter(color: number) {
  const g = new THREE.Group();
  const paint = new THREE.MeshStandardMaterial({ color, metalness: 0.55, roughness: 0.34 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.85 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xc4c8cd, metalness: 0.9, roughness: 0.3 });
  const R = 0.26;
  const wheels: THREE.Object3D[] = [];
  for (const z of [0.64, -0.58]) {
    const w = new THREE.Group(); w.position.set(0, R, z);
    const tire = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 0.12, 14).rotateZ(Math.PI / 2), dark);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.13, 10).rotateZ(Math.PI / 2), chrome);
    w.add(tire, hub); g.add(w); wheels.push(w);
  }
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.98), paint); deck.position.set(0, 0.32, 0.02);
  const footMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2e, roughness: 0.95 });
  const foot = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.6), footMat); foot.position.set(0, 0.375, 0.14);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.66, 0.14), paint); shield.position.set(0, 0.72, 0.5); shield.rotation.x = 0.22;
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.82, 6), chrome); col.position.set(0, 0.7, 0.53); col.rotation.x = 0.22;
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.045, 0.045), chrome); bar.position.set(0, 1.06, 0.46);
  for (const sx of [-1, 1]) { const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.11, 8).rotateZ(Math.PI / 2), dark); grip.position.set(sx * 0.25, 1.06, 0.46); g.add(grip); }
  const seatPost = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), chrome); seatPost.position.set(0, 0.56, -0.3);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.11, 0.52), dark); seat.position.set(0, 0.72, -0.3);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.08, 0.06), new THREE.MeshStandardMaterial({ color: 0xcc2020, emissive: 0x551010, roughness: 0.5 }));
  tail.position.set(0, 0.9, -0.58);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.09, 0.02), new THREE.MeshStandardMaterial({ color: 0xe8e8e0, roughness: 0.7 }));
  plate.position.set(0, 0.8, -0.6);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.28), dark); box.position.set(0, 0.94, -0.6);
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.18, 0.2), chrome); basket.position.set(0, 0.96, 0.6);
  const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.42, 8).rotateX(Math.PI / 2), chrome); exhaust.position.set(0.16, 0.36, -0.42);
  for (const sx of [-1, 1]) {
    const mStem = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.16, 5), chrome); mStem.position.set(sx * 0.26, 1.14, 0.46); mStem.rotation.z = sx * 0.55;
    const mHead = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), dark); mHead.position.set(sx * 0.3, 1.22, 0.46); mHead.scale.set(1, 0.75, 0.4);
    g.add(mStem, mHead);
  }
  g.add(deck, foot, shield, col, bar, seatPost, seat, tail, plate, box, basket, exhaust);
  g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.castShadow = true; });
  return { g, wheels };
}

/** Bisiklet kaskı: ucuz, tek parça; sürücünün kafasına takılır. */
function addHelmet(h: HumanModel, color: number) {
  const shell = new THREE.Mesh(
    new THREE.SphereGeometry(0.15, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6),
    new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.08 }),
  );
  shell.position.set(0, 1.69, 0); shell.scale.set(1.04, 0.82, 1.12); shell.castShadow = true;
  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.025, 0.1), new THREE.MeshStandardMaterial({ color: 0x1a1a1e, roughness: 0.25 }));
  visor.position.set(0, 1.67, 0.12);
  h.rig.add(shell, visor);
}

function makeStanding(file: string) {
  const si = Math.floor(Math.random() * SKINS.length);
  try {
    if (glbReady()) return makeHumanQ(file, { skin: SKINS[si], hair: HAIRS[Math.min(HAIRS.length - 1, si)], scale: 0.95 });
  } catch { /* GLB yoksa prosedürel */ }
  return look();
}

/** Tahta yolda satıcılar, bisikletliler, scooterlılar; kumsalda gezenler. */
export class BoardwalkLife {
  private actors: Actor[] = [];
  private vendors: Vendor[] = [];
  private t = 0;
  private neon: THREE.MeshBasicMaterial[] = [];

  constructor(private scene: THREE.Scene) {
    // Gece neon şeritleri: sabit eşyalarda işaretlenen materyaller burada toplanır.
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (m && (m as THREE.Material & { userData?: { neon?: boolean } }).userData?.neon) this.neon.push(m);
    });
    // ---- bisikletliler ----
    for (let i = 0; i < 4; i++) {
      const bike = makeBike(pick([0x8a1f2a, 0x1f3a5a, 0x2b2b2e, 0x4a6b52, 0xb8bcc0]));
      const human = look({ hat: 'none', shades: i % 2 === 0 });
      human.group.position.set(0, 0.06, -0.05);   // kalça sele üstünde
      human.legL.scale.y = 0.72; human.legR.scale.y = 0.72;   // otururken bacak kısalır
      human.armL.scale.y = 0.85; human.armR.scale.y = 0.85;   // eller gidona yetişsin
      addHelmet(human, pick(HELMETS));
      bike.g.add(human.group);
      const dir = i % 2 ? -1 : 1;
      this.scene.add(bike.g);
      this.actors.push({ g: bike.g, human, wheels: bike.wheels, kind: 'bike', z: -300 + i * 150, x: dir > 0 ? -358.4 : -350.9, dir, speed: 5.2 + i * 0.6, phase: Math.random() * 6.28, lane: dir > 0 ? -358.4 : -350.9, waveT: 0 });
    }
    // ---- scooterlılar ----
    for (let i = 0; i < 3; i++) {
      const sc = makeScooter(pick([0x9a1f22, 0x243a5c, 0x2c6b46, 0x232326, 0xcfd2d6]));
      const human = look({ hat: 'none', shades: true });
      human.group.position.set(0, -0.21, -0.03);   // kalça sele üstünde
      human.legL.scale.y = 0.62; human.legR.scale.y = 0.62;
      human.armL.scale.y = 0.58; human.armR.scale.y = 0.58;
      addHelmet(human, pick(HELMETS));
      sc.g.add(human.group);
      const dir = i % 2 ? 1 : -1;
      this.scene.add(sc.g);
      this.actors.push({ g: sc.g, human, wheels: sc.wheels, kind: 'scooter', z: -220 + i * 190, x: dir > 0 ? -357.2 : -351.7, dir, speed: 7.5 + i, phase: Math.random() * 6.28, lane: dir > 0 ? -357.2 : -351.7, waveT: 0 });
    }
    // ---- belediye temizlik işçileri (süpürge + yelek) ----
    for (let i = 0; i < 2; i++) {
      const human = makeHuman({ shirt: 0xff7a1a, pants: 0x2a3a4a, skin: 0xd9a37e, hair: 0x1a1209, vest: true, hat: 'cap', hatColor: 0xffb020 });
      const broom = new THREE.Group();
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.5, 6), new THREE.MeshStandardMaterial({ color: 0xa07a48, roughness: 0.9 }));
      handle.position.y = -0.7;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.16), new THREE.MeshStandardMaterial({ color: 0xd8b060, roughness: 1 }));
      head.position.set(0, -1.45, 0.06);
      broom.add(handle, head); broom.position.set(0, -0.6, 0.05); broom.rotation.x = 0.25;
      human.armR.add(broom);
      this.scene.add(human.group);
      const dir = i % 2 ? -1 : 1;
      const lane = -352.9;
      this.actors.push({ g: human.group, human, wheels: [], kind: 'clean', z: -40 + i * 220, x: lane, dir, speed: 0.75, phase: Math.random() * 6.28, lane, waveT: 0 });
    }
    // ---- yürüyenler ----
    for (let i = 0; i < 5; i++) {
      const human = makeStanding(pick(WALK_FILES));
      this.scene.add(human.group);
      const dir = i % 2 ? -1 : 1;
      const lane = dir > 0 ? -355.6 : -353.4;
      this.actors.push({ g: human.group, human, wheels: [], kind: 'walk', z: -260 + i * 120, x: lane, dir, speed: 1.3 + Math.random() * 0.4, phase: Math.random() * 6.28, lane, waveT: 0 });
    }
    // ---- satıcılar ----
    const stalls: [number, number, number, string][] = [
      [-360.1, 34, 0.55, 'm_Worker'],
      [-360.1, -70, 0.6, 'w_Casual'],
      [-360.2, 170, 0.25, 'm_Casual2'],
      [-359.9, 100.7, 1.4, 'm_Casual'],
    ];
    for (const [x, z, ry, file] of stalls) {
      const human = makeStanding(file);
      human.group.position.set(x, 0.25, z); human.group.rotation.y = ry;
      human.anim?.play('idle', 1); human.anim?.update(0.1);
      this.scene.add(human.group);
      this.vendors.push({ g: human.group, human, phase: Math.random() * 6.28, waveT: 0 });
    }
  }

  update(dt: number, cx: number, cz: number, night = 0) {
    this.t += dt;
    for (const m of this.neon) { m.opacity = night * 0.95; m.visible = night > 0.2; }
    for (const a of this.actors) {
      a.z += a.dir * a.speed * dt;
      if (a.z > 330) { a.z = -330; }
      else if (a.z < -330) { a.z = 330; }
      if (Math.abs(a.z) > 330) a.z = -a.dir * 330;
      a.g.position.set(a.x, 0.25, a.z);
      a.g.rotation.y = a.dir > 0 ? 0 : Math.PI;
      const dx = a.x - cx, dz = a.z - cz, d2 = dx * dx + dz * dz;
      a.g.visible = d2 < 200 * 200;
      if (!a.g.visible) continue;
      const near = d2 < 70 * 70;
      a.phase += dt * a.speed * 1.9;
      for (const w of a.wheels) w.rotation.x += (a.speed * dt) / 0.32;
      if (a.kind === 'clean') {
        const sw = Math.sin(a.phase * 0.8) * 0.3;
        a.human.legL.rotation.x = sw; a.human.legR.rotation.x = -sw;
        a.human.armL.rotation.x = -0.55; a.human.armR.rotation.x = -0.85 + Math.sin(this.t * 5 + a.phase) * 0.3;
        a.human.rig.rotation.x = 0.12;
        a.human.rig.position.y = Math.abs(Math.sin(a.phase * 0.8)) * 0.03;
      } else if (a.kind === 'walk') {
        const sw = Math.sin(a.phase) * 0.55;
        a.human.legL.rotation.x = sw; a.human.legR.rotation.x = -sw;
        a.human.armL.rotation.x = -sw * 0.8; a.human.armR.rotation.x = sw * 0.8;
        a.human.rig.position.y = Math.abs(Math.sin(a.phase)) * 0.03;
        if (near && a.human.anim) { a.human.anim.play('walk', a.speed / 1.4); a.human.anim.update(dt); }
      } else if (a.kind === 'bike') {
        const p = Math.sin(a.phase);
        a.human.legL.rotation.x = -0.65 + p * 0.2; a.human.legR.rotation.x = -0.65 - p * 0.2;
        a.human.legL.rotation.z = 0.07; a.human.legR.rotation.z = -0.07;
        a.human.armL.rotation.x = -0.44; a.human.armR.rotation.x = -0.44;
        a.human.armL.rotation.z = -0.1; a.human.armR.rotation.z = 0.1;
        a.human.rig.rotation.x = 0.2 + Math.sin(a.phase * 0.5) * 0.015;
        a.human.rig.rotation.z = Math.sin(a.phase * 0.5) * 0.02;
      } else {
        const p = Math.sin(a.phase * 0.7) * 0.03;
        a.human.armL.rotation.x = -0.92; a.human.armR.rotation.x = -0.92;
        a.human.armL.rotation.z = -0.12; a.human.armR.rotation.z = 0.12;
        a.human.legL.rotation.x = -1.0; a.human.legR.rotation.x = -1.0;
        a.human.rig.rotation.x = 0.12 + p;
        a.human.rig.rotation.z = Math.sin(a.phase * 0.45) * 0.015;
      }
    }
    for (const v of this.vendors) {
      const dx = v.g.position.x - cx, dz = v.g.position.z - cz, d2 = dx * dx + dz * dz;
      v.g.visible = d2 < 170 * 170;
      if (!v.g.visible) continue;
      v.human.anim?.play('idle', 1);
      v.human.anim?.update(dt);
      if (v.human.anim) continue;
      const b = Math.sin(this.t * 1.3 + v.phase);
      v.human.rig.position.y = b * 0.01;
      v.human.armR.rotation.x = -0.35 + b * 0.1;
      v.human.armL.rotation.x = 0.1 + Math.sin(this.t * 0.9 + v.phase) * 0.08;
    }
  }
}
