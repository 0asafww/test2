// Polis takibi: helikopter (arama ışığı) + yol barikatı.
// Görsel ve hafif: helikopter tek grup (birkaç düzine kutu/şekil), barikat 2 polis aracı + bariyer + koniler.
// PERFORMANS: arama lambası eskiyle birlikte GERÇEK SpotLight idi. Sahnedeki ışık sayısı her
// malzemenin shader'ına işler: tek spot, şehirdeki tüm piksel başına maliyet olarak karşılık
// çıkıyor ve helikopter sahneye gelince oyun kilitleniyordu. Lamba artık tamamen sahte
// (koni + zemin havuzu) — görüntü aynı, GPU maliyeti sıfır.
import * as THREE from 'three';
import type { Game } from './Game';
import { clamp, damp, groundHeight, angleDiff } from './physics';
import { WM } from './worldmap';

// Kare başına yeniden kullanılan tamponlar (her karede new Vector3 → GC takılması)
const _desired = new THREE.Vector3();
const _lamp = new THREE.Vector3();
const _dir = new THREE.Vector3();
const NAV_RED = new THREE.Color(0.9, 0.11, 0.11), NAV_RED_DIM = new THREE.Color(0.25, 0.03, 0.03);
const NAV_GREEN = new THREE.Color(0.15, 0.9, 0.3), NAV_GREEN_DIM = new THREE.Color(0.04, 0.25, 0.08);

function extrudeBody(pts: [number, number][], width: number) {
  const s = new THREE.Shape();
  pts.forEach(([z, y], i) => (i ? s.lineTo(z, y) : s.moveTo(z, y)));
  const geo = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 2, curveSegments: 3 });
  geo.rotateY(Math.PI / 2);           // profil X→−Z, genişlik Z→X
  geo.translate(-width / 2, 0, 0);
  geo.computeVertexNormals();
  return geo;
}

// Yol barikatı varlıkları: bir kez üretilir, tüm barikatlar paylaşır. Eskiden her
// barikat kendi CanvasTexture'ını ve geometrilerini üretiyor, temizlikte yalnız
// geometri serbest bırakılıyordu → her barikat bir doku sızıntısıydı.
let roadblockKit: {
  stripe: THREE.MeshBasicMaterial; barrier: THREE.BoxGeometry; legG: THREE.BoxGeometry;
  legs: THREE.MeshStandardMaterial; coneG: THREE.ConeGeometry; coneM: THREE.MeshStandardMaterial;
} | null = null;
function getRoadblockKit() {
  if (roadblockKit) return roadblockKit;
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const p = c.getContext('2d')!;
  for (let i = 0; i < 8; i++) { p.fillStyle = i % 2 ? '#f2efe6' : '#d02a35'; p.fillRect(i * 16, 0, 16, 32); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  roadblockKit = {
    stripe: new THREE.MeshBasicMaterial({ map: t, toneMapped: false }),
    barrier: new THREE.BoxGeometry(6.6, 0.62, 0.16),
    legG: new THREE.BoxGeometry(0.1, 1.15, 0.1),
    legs: new THREE.MeshStandardMaterial({ color: 0x2a2f36, roughness: 0.6, metalness: 0.4 }),
    coneG: new THREE.ConeGeometry(0.3, 0.85, 8),
    coneM: new THREE.MeshStandardMaterial({ color: 0xe8621f, roughness: 0.7 }),
  };
  return roadblockKit;
}

function policeDecal() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f2f5fa'; g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#16233c'; g.fillRect(0, 0, 256, 12); g.fillRect(0, 52, 256, 12);
  g.fillStyle = '#16233c'; g.font = 'bold 38px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('POLICE', 128, 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class Pursuit {
  heli: THREE.Group | null = null;
  heliHp = 600;
  heliDead = false;
  private heliExplodeT = 0;
  private rotor: THREE.Object3D | null = null;
  private tailRotor: THREE.Object3D | null = null;
  private rotorDisc: THREE.Mesh | null = null;
  private beacon: THREE.MeshBasicMaterial | null = null;
  private navs: THREE.MeshBasicMaterial[] = [];
  private cone: THREE.Mesh | null = null;
  private pool: THREE.Mesh | null = null;
  private orbit = Math.random() * Math.PI * 2;
  private vel = new THREE.Vector3();
  private aim = new THREE.Vector3();
  private bank = 0;
  private lastKnown = { x: 0, z: 0 };
  private block: THREE.Group | null = null;
  private blockCool = 9;
  private blockCars: ReturnType<Game['spawnCar']>[] = [];
  /** Barikat parçaları: araç çarpınca yerinden savrulur (sabit duvar değil). */
  private pieces: { m: THREE.Object3D; vx: number; vy: number; vz: number; wx: number; wz: number }[] = [];

  private warmed = false;
  constructor(private g: Game) {}

  private buildHeli() {
    const grp = new THREE.Group();
    const dark = new THREE.MeshStandardMaterial({ color: 0x18213a, roughness: 0.5, metalness: 0.45 });
    const white = new THREE.MeshStandardMaterial({ color: 0xeef2f8, roughness: 0.42, metalness: 0.15 });
    const glass = new THREE.MeshPhysicalMaterial({ color: 0x0a1420, roughness: 0.08, metalness: 0.85, clearcoat: 1 });
    const matte = new THREE.MeshStandardMaterial({ color: 0x0e1119, roughness: 0.8 });
    // Gövde: burun (artı Z) → kabin → ince kuyruk kökü
    const profile: [number, number][] = [
      [2.55, 0.52], [2.2, 0.95], [1.2, 1.22], [0.1, 1.3], [-1.0, 1.2],
      [-1.5, 0.95], [-1.5, 0.3], [0.9, 0.12], [2.0, 0.2], [2.55, 0.36],
    ];
    const fus = new THREE.Mesh(extrudeBody(profile, 1.9), dark);
    fus.castShadow = true; grp.add(fus);
    // Alt gövde bandı + kapı çizgisi
    const belly = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.16, 3.4), matte);
    belly.position.set(0, 0.16, 0.5); grp.add(belly);
    for (const sx of [-1, 1]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.44, 1.0), glass);
      win.position.set(sx * 0.95, 0.72, 0.55); grp.add(win);
      const win2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.55), glass);
      win2.position.set(sx * 0.95, 0.7, -0.2); grp.add(win2);
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.86, 0.06), matte);
      door.position.set(sx * 0.96, 0.62, 0.0); grp.add(door);
      // Kızak iniş takımı + payandalar
      const skid = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 2.9, 8).rotateX(Math.PI / 2), dark);
      skid.position.set(sx * 0.82, -0.55, 0.1); grp.add(skid);
      for (const z of [-0.55, 0.65]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 6).rotateZ(sx * 0.35), dark);
        leg.position.set(sx * 0.78, -0.24, z); grp.add(leg);
      }
      // Yan "POLICE" şeridi
      const decal = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.42), new THREE.MeshBasicMaterial({ map: policeDecal(), toneMapped: false }));
      decal.position.set(sx * 0.965, 0.52, -0.55); decal.rotation.y = sx * Math.PI / 2;
      decal.material.side = THREE.DoubleSide; grp.add(decal);
    }
    // Ön cam (eğik)
    const ws = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.62, 0.05), glass);
    ws.position.set(0, 0.92, 1.72); ws.rotation.x = -0.62; grp.add(ws);
    // Rotor direği
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.42, 10), dark);
    mast.position.set(0, 1.42, 0.05); grp.add(mast);
    // Ana rotor: 4 pala + hareket bulanıklığı diski
    const rotor = new THREE.Group(); rotor.position.set(0, 1.62, 0.05);
    const bladeGeo = new THREE.BoxGeometry(0.24, 0.045, 4.55);
    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(bladeGeo, matte);
      b.position.set(0, 0, 0); b.rotation.y = (i * Math.PI) / 2; b.translateZ(2.3);
      b.rotation.x = 0.035;
      rotor.add(b);
    }
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.22, 10), dark);
    rotor.add(hub); grp.add(rotor);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(4.65, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x9fb0c8, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    disc.position.y = 1.63; grp.add(disc);
    // Kuyruk kirişi, dikey dümen, yatay stabilizasyon
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.24, 3.2, 10).rotateX(Math.PI / 2), dark);
    boom.position.set(0, 0.78, -3.0); grp.add(boom);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.05, 0.72), dark);
    fin.position.set(0, 1.12, -4.35); fin.rotation.x = -0.16; grp.add(fin);
    const stab = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.07, 0.42), dark);
    stab.position.set(0, 0.8, -3.95); grp.add(stab);
    for (const sx of [-1, 1]) {
      const tip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.3, 0.4), white);
      tip.position.set(sx * 0.76, 0.92, -3.95); grp.add(tip);
    }
    // Kuyruk rotoru + diski
    const tr = new THREE.Group(); tr.position.set(0.14, 1.1, -4.5);
    for (let i = 0; i < 2; i++) {
      const tb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.35, 0.13), matte);
      tb.rotation.z = (i * Math.PI) / 2; tr.add(tb);
    }
    grp.add(tr);
    const tdisc = new THREE.Mesh(new THREE.CircleGeometry(0.68, 16),
      new THREE.MeshBasicMaterial({ color: 0x9fb0c8, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, fog: false }));
    tdisc.position.set(0.16, 1.1, -4.5); grp.add(tdisc);
    // Seyir fenerleri: sol kırmızı, sağ yeşil, kuyrukta beyaz flaşör
    const mkNav = (col: number, x: number, y: number, z: number) => {
      const m = new THREE.MeshBasicMaterial({ color: col, toneMapped: false });
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), m);
      s.position.set(x, y, z); grp.add(s); this.navs.push(m); return m;
    };
    this.navs = [];
    mkNav(0xff2020, -0.96, 0.62, -0.1);
    mkNav(0x20ff50, 0.96, 0.62, -0.1);
    const strobe = mkNav(0xffffff, 0, 1.45, -4.2);
    // Kuyruk ikaz ışığı (kırmızı, döner)
    const beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false });
    const bl = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 6), beaconMat);
    bl.position.set(0, 1.78, -0.85); grp.add(bl);
    // Arama lambası yuvası (burun altı)
    const housing = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 8), matte);
    housing.position.set(0, -0.06, 1.85); grp.add(housing);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.22, 14), new THREE.MeshBasicMaterial({ color: 0xfff6dc, toneMapped: false }));
    lens.position.set(0, -0.12, 2.13); lens.rotation.x = -1.25; grp.add(lens);
    grp.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.frustumCulled = true; } });
    grp.visible = false;
    this.g.scene.add(grp);
    this.heli = grp; this.rotor = rotor; this.tailRotor = tr; this.beacon = beaconMat; this.rotorDisc = disc;
    // Işık külahı: tepe noktası lambada, aşağı doğru açılan koni
    const coneGeo = new THREE.ConeGeometry(0.18, 1, 20, 1, true).translate(0, -0.5, 0);
    const coneMat = new THREE.MeshBasicMaterial({ color: 0xfff1cc, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.renderOrder = 6; cone.visible = false; this.g.scene.add(cone);
    this.cone = cone;
    // Zemindeki ışık havuzu
    const pool = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xfff0c8, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false }));
    pool.renderOrder = 5; pool.visible = false; this.g.scene.add(pool);
    this.pool = pool;
    void strobe;
    this.aim.set(this.g.pl.x, 0, this.g.pl.z);
    this.lastKnown.x = this.g.pl.x; this.lastKnown.z = this.g.pl.z;
  }

  /** Yol barikatı: polis araçları yolu kapatır, bariyer + koniler + iki memur. */
  private makeRoadblock() {
    const g = this.g, pl = g.pl;
    // Oyuncunun önünde, en yakın kavşak yoluna yerleş.
    const ahead = 23 + Math.random() * 9;
    const yaw = g.camYaw;
    const hit = WM.roads.nearest(pl.x + Math.sin(yaw) * ahead, pl.z + Math.cos(yaw) * ahead, 70, true);
    if (!hit) return;
    const re = WM.roads.edges[hit.edge], i0 = Math.max(0, hit.i - 1), i1 = Math.min(re.xs.length - 1, hit.i + 1);
    let tx = re.xs[i1] - re.xs[i0], tz = re.zs[i1] - re.zs[i0];
    const tl = Math.hypot(tx, tz) || 1;
    tx /= tl; tz /= tl;
    const ax = -tz, az = tx, x = hit.x, z = hit.z, theta = Math.atan2(-az, ax);
    if (Math.hypot(x - pl.x, z - pl.z) < 18) return;
    const grp = new THREE.Group();
    const { stripe, barrier, legG, legs, coneG, coneM } = getRoadblockKit();
    for (const off of [-3.2, 0, 3.2]) {
      const bx = x + tx * off, bz = z + tz * off;
      const bar = new THREE.Mesh(barrier, stripe); bar.position.set(bx, groundHeight(bx, bz) + 0.85, bz); bar.rotation.y = theta; grp.add(bar);
      this.pieces.push({ m: bar, vx: 0, vy: 0, vz: 0, wx: 0, wz: 0 });
      for (const s of [-2, 2]) {
        const lx = bx + ax * s, lz = bz + az * s;
        const leg = new THREE.Mesh(legG, legs); leg.position.set(lx, groundHeight(lx, lz) + 0.55, lz); grp.add(leg);
      }
      const cone = new THREE.Mesh(coneG, coneM); cone.position.set(bx + tx * 1.3, groundHeight(bx, bz) + 0.31, bz + tz * 1.3); grp.add(cone);
      this.pieces.push({ m: cone, vx: 0, vy: 0, vz: 0, wx: 0, wz: 0 });
    }
    grp.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
    g.scene.add(grp); this.block = grp;
    // İki polis aracı yolu kapatır, iki memur iner.
    for (const s of [-1, 1]) {
      const cx = x + ax * s * 4.6 + tx * s * 1.2, cz = z + az * s * 4.6 + tz * s * 1.2;
      if (Math.hypot(cx - pl.x, cz - pl.z) < 7) continue;
      const car = g.spawnCar('police', 0x15151a, cx, cz, Math.atan2(ax, az), 'none', 'dispatch', true);
      car.hand = true; car.brake = 1;
      this.blockCars.push(car);
      const px = cx - tx * s * 3, pz = cz - tz * s * 3;
      g.spawnPed('cop', px, pz, { keep: true, yaw: Math.atan2(pl.x - px, pl.z - pz) });
    }
    g.toast('Yol barikatı! Yolu kapatıyorlar', 'danger');
    this.blockCool = 25;
  }

  /** Barikat parçalarının fiziği: çarpınca savrulur, yuvarlanır, yere düşer. */
  private updateBarricade(dt: number) {
    const g = this.g, plCar = g.inCar;
    if (!this.pieces.length) return;
    for (const p of this.pieces) {
      const m = p.m;
      if (!m.parent) continue;
      for (const c of g.cars) {
        if (c.dead || c.type === 'boat') continue;
        const dx = m.position.x - c.x, dz = m.position.z - c.z;
        const reach = c.halfLen + 1.0;
        if (dx * dx + dz * dz > reach * reach) continue;
        const sp = Math.hypot(c.vx, c.vz);
        if (sp < 1.5) continue;
        const dd = Math.hypot(dx, dz) || 1, nx = dx / dd, nz = dz / dd;
        p.vx += nx * sp * 0.85; p.vz += nz * sp * 0.85;
        p.vy = Math.max(p.vy, Math.min(7, sp * 0.26));
        p.wx += (Math.random() - 0.5) * sp * 2.2;
        p.wz += (Math.random() - 0.5) * sp * 2.2;
        c.vx *= 0.93; c.vz *= 0.93;   // bariyer aracı yavaşlatır, durdurmaz
        if (c.driver === 'ai' || c.driver === 'cop') c.brake = Math.max(c.brake, 0.4);
        if (c === plCar) {
          g.carImpact(c, Math.min(7, sp * 0.22), m.position.x, m.position.z);
          g.shake = Math.max(g.shake, 0.1);
          g.fx.spark(m.position.x, m.position.y, m.position.z, 4);
        }
      }
      if (Math.abs(p.vx) + Math.abs(p.vz) + Math.abs(p.vy) < 0.05) continue;
      p.vy -= 20 * dt;
      m.position.x += p.vx * dt; m.position.y += p.vy * dt; m.position.z += p.vz * dt;
      m.rotation.x += p.wx * dt; m.rotation.z += p.wz * dt;
      const gy = groundHeight(m.position.x, m.position.z) + 0.7;
      if (m.position.y < gy) {
        m.position.y = gy; p.vy *= -0.22; p.vx *= 0.7; p.vz *= 0.7; p.wx *= 0.45; p.wz *= 0.45;
        if (Math.abs(p.vy) < 0.7) p.vy = 0;
        if (Math.abs(p.vx) + Math.abs(p.vz) < 0.4) { p.vx = 0; p.vz = 0; p.wx = 0; p.wz = 0; }
      }
    }
  }

  private clearBlock() {
    const g = this.g;
    this.pieces.length = 0;
    if (this.block) { g.scene.remove(this.block); this.block = null; }
    for (const c of this.blockCars) g.removeCar(c);
    this.blockCars.length = 0;
  }

  damageHeli(dmg: number, byPlayer: boolean) {
    if (!this.heli || !this.heli.visible || this.heliDead) return;
    this.heliHp -= dmg;
    if (this.heliHp <= 0) {
      this.heliDead = true;
      this.heliExplodeT = 0;
      if (byPlayer) this.g.addWanted(0);
      this.g.toast('Helikopter düşürüldü!', 'danger');
    }
  }
  update(dt: number) {
    const g = this.g, pl = g.pl;
    // Helikopteri ilk karede kur: 3 yıldızda kurmak yeni ışık yüzünden tüm
    // gölgelendiricileri derletiyor ve kareyi kilitliyordu.
    if (!this.warmed && pl) { this.warmed = true; if (!this.heli) this.buildHeli(); }
    const wanted = g.stars;
    // Helikopter patlama animasyonu
    if (this.heliDead && this.heli) {
      const h = this.heli;
      this.heliExplodeT += dt;
      if (this.heliExplodeT < 0.05 || Math.random() < 0.4) g.fx.fireBall(h.position.x, h.position.y, h.position.z, 0, 2, 0, 2.5, 0.4, 0xff6020, 1);
      h.position.y -= dt * 12;
      h.rotation.x += dt * 3;
      h.rotation.z += dt * 2;
      if (this.heliExplodeT > 2.2) {
        g.fx.fireBall(h.position.x, h.position.y, h.position.z, 0, 0, 0, 6, 0.6, 0xff4010, 1);
        g.scene.remove(h); this.heli = null;
        if (this.cone) { this.cone.visible = false; }
        if (this.pool) this.pool.visible = false;
        this.heliDead = false; this.heliHp = 600;
      }
      return;
    }
    // ---- helikopter
    if (wanted >= 3) {
      if (!this.heli) this.buildHeli();
      const h = this.heli!;
      if (!h.visible) {
        h.visible = true; this.heliHp = 600; this.heliDead = false;
        h.position.set(pl.x + 55, groundHeight(pl.x, pl.z) + 46, pl.z + 55);
        this.vel.set(0, 0, 0); this.lastKnown.x = pl.x; this.lastKnown.z = pl.z;
      }
      // --- hedef: oyuncu görünür mü? (iç mekânda görünmez; son bilinen noktaya gider)
      const indoor = !!(g.interior?.inside || g.cafe?.inside || g.venues?.inside);
      const visible = !indoor && !pl.dead && Math.hypot(pl.x - h.position.x, pl.z - h.position.z) < 190;
      if (visible) {
        this.lastKnown.x = pl.x + pl.vx * 0.7;
        this.lastKnown.z = pl.z + pl.vz * 0.7;
      }
      const cx = this.lastKnown.x, cz = this.lastKnown.z;
      // --- yörünge: motorda daha geniş, yayada daha sıkı; kaybedince genişleyerek ara
      const plSpeed = Math.hypot(pl.vx, pl.vz);
      const aggressive = g.inCar && plSpeed > 10;   // hızlı kaçışta helikopter daha yakın ve hızlı döner
      const radius = (g.inCar ? 33 : 25) - (aggressive ? 6 : 0) + (visible ? 0 : 10 + Math.sin(g.time * 0.4) * 6);
      const angSpeed = 0.26 + wanted * 0.02 + (visible ? 0 : 0.08) + (aggressive ? 0.12 : 0);
      this.orbit += dt * angSpeed;
      const tx = cx + Math.cos(this.orbit) * radius;
      const tz = cz + Math.sin(this.orbit) * radius;
      // Yavaşlayınca alçalır (üstünde asılı kalır); hızda yükselir.
      const ty = groundHeight(cx, cz) + (g.inCar ? 30 : 26) + wanted * 1.2 - (plSpeed < 2.5 ? 7 : 0) + Math.sin(g.time * 0.5) * 1.2;
      // --- gerçek atalet: istenen hıza yumuşak yaklaş, hızı sınırla (bank/pitch buradan gelir)
      const dx = tx - h.position.x, dy = ty - h.position.y, dz = tz - h.position.z;
      const maxV = 30, desired = _desired.set(dx, dy, dz).multiplyScalar(0.55);
      if (desired.length() > maxV) desired.setLength(maxV);
      this.vel.x = damp(this.vel.x, desired.x, 2.2, dt);
      this.vel.y = damp(this.vel.y, desired.y, 2.6, dt);
      this.vel.z = damp(this.vel.z, desired.z, 2.2, dt);
      h.position.addScaledVector(this.vel, dt);
      const floor = groundHeight(h.position.x, h.position.z) + 12;
      if (h.position.y < floor) { h.position.y = floor; this.vel.y = Math.max(0, this.vel.y); }
      // --- yön: hız varsa uçuş yönü, yoksa oyuncuya bak
      const speed = this.vel.length();
      const hdg = speed > 1.5 ? Math.atan2(this.vel.x, this.vel.z) : Math.atan2(pl.x - h.position.x, pl.z - h.position.z);
      const prevYaw = h.rotation.y;
      h.rotation.y += angleDiff(h.rotation.y, hdg) * Math.min(1, 2.6 * dt);
      const yawRate = angleDiff(prevYaw, h.rotation.y) / Math.max(dt, 1e-4);
      this.bank = damp(this.bank, clamp(-yawRate * 0.55 - clamp(speed * 0.004, 0, 0.12), -0.55, 0.55), 3.2, dt);
      h.rotation.z = this.bank;
      h.rotation.x = damp(h.rotation.x, clamp(-speed * 0.009, -0.16, 0.02), 3, dt);
      h.rotation.y += Math.sin(g.time * 0.7) * 0.0008;
      // --- rotorlar ve fenerler
      if (this.rotor) this.rotor.rotation.y += dt * 27;
      if (this.tailRotor) this.tailRotor.rotation.x += dt * 38;
      if (this.rotorDisc) this.rotorDisc.rotation.y = this.rotor ? this.rotor.rotation.y * 0.5 : 0;
      if (this.beacon) this.beacon.color.setScalar(Math.sin(g.time * 9) > 0.55 ? 1 : 0.03);
      // seyir fenerleri: sabit kırmızı/yeşil, kuyrukta tek flaş
      const strobeOn = (g.time % 1.4) < 0.08;
      if (this.navs[0]) this.navs[0].color.copy(g.world.night > 0.1 ? NAV_RED : NAV_RED_DIM);
      if (this.navs[1]) this.navs[1].color.copy(g.world.night > 0.1 ? NAV_GREEN : NAV_GREEN_DIM);
      if (this.navs[2]) this.navs[2].color.setScalar(strobeOn ? 1 : 0.04);
      // --- arama ışığı: oyuncuyu (kayıpsa son bilinen noktayı) yumuşak takip eder
      const lead = visible ? 0.55 : 0;
      const sweep = visible ? 0 : Math.sin(g.time * 0.9) * 12;
      const ax = this.lastKnown.x + pl.vx * lead + sweep;
      const az = this.lastKnown.z + pl.vz * lead + Math.cos(g.time * 1.1) * (visible ? 1.2 : 8);
      const ay = groundHeight(ax, az) + 0.12;
      this.aim.x = damp(this.aim.x, ax, visible ? 6 : 1.6, dt);
      this.aim.z = damp(this.aim.z, az, visible ? 6 : 1.6, dt);
      this.aim.y = damp(this.aim.y, ay, 5, dt);
      const lampLocal = _lamp.set(0, -0.2, 1.95);
      h.localToWorld(lampLocal);
      const dir = _dir.copy(this.aim).sub(lampLocal);
      const len = Math.max(4, dir.length());
      if (this.cone) {
        const c = this.cone;
        c.visible = true;
        c.position.copy(lampLocal);
        c.scale.set(len * 0.19, len, len * 0.19);
        c.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
        const m = c.material as THREE.MeshBasicMaterial;
        m.opacity = (0.05 + 0.1 * g.world.night) * (visible ? 1 : 0.75);
      }
      if (this.pool) {
        this.pool.visible = true;
        this.pool.position.set(this.aim.x, this.aim.y + 0.02, this.aim.z);
        const r = clamp(len * 0.2, 2.2, 7.5) * (0.94 + 0.06 * Math.sin(g.time * 3.1));
        this.pool.scale.set(r, 1, r);
        (this.pool.material as THREE.MeshBasicMaterial).opacity = (0.1 + 0.16 * g.world.night) * (visible ? 1 : 0.6);
      }
    } else if (this.heli && this.heli.visible) {
      // aranma bitti: helikopter yükselip uzaklaşır
      const h = this.heli;
      this.vel.y = Math.max(this.vel.y, 9);
      h.position.y += this.vel.y * dt;
      h.position.x += Math.sin(h.rotation.y) * dt * 22;
      h.position.z += Math.cos(h.rotation.y) * dt * 22;
      if (this.rotor) this.rotor.rotation.y += dt * 30;
      if (this.tailRotor) this.tailRotor.rotation.x += dt * 34;
      if (this.cone) this.cone.visible = false;
      if (this.pool) this.pool.visible = false;
      if (h.position.y > pl.y + 95) h.visible = false;
    }
    // ---- barikat (2+ yıldızda bir kez, sonra bekleme)
    this.updateBarricade(dt);
    this.blockCool = Math.max(0, this.blockCool - dt);
    if (wanted >= 2 && !this.block && this.blockCool <= 0) this.makeRoadblock();
    if (wanted === 0 && this.block) this.clearBlock();

  }

  dispose() {
    this.clearBlock();
    if (this.heli) { this.g.scene.remove(this.heli); this.heli = null; }
    const g = this.g.scene;
    if (this.cone) { g.remove(this.cone); this.cone = null; }
    if (this.pool) { g.remove(this.pool); this.pool = null; }
  }
}
