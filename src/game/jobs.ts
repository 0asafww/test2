// Meslek sistemi: taksicilik, pizza dağıtımı, otobüs şoförlüğü ve soygun.
//
// Kural: her meslek telefonda "Mesaiye başla" ile başlar, haritada işaretlenen
// mantıklı bir hedefe yönlendirir, iş bitince para + tecrübe verir. Meslek
// seviyesi kalıcıdır (localStorage) ve kazancı büyütür. Otobüs sistemi oyuncu
// o mesleği yapmasa da çalışır: durakta bekleyen NPC'ler ve hat boyunca giden
// NPC otobüsü her zaman güncellenir.
import * as THREE from 'three';
import type { Game } from './Game';
import { WM } from './worldmap';
import { sidewalkWidth } from './urbanlayout';
import { districtKindAt } from './districtstyle';
import type { Parcel } from './urbanparcels';
import { groundHeight, rand, clamp } from './physics';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { propGeo, propMaterial } from './streetprops';
import type { Car, Ped } from './types';
import { ROADS } from './roadgraph';
import { jobPark, type JobPark } from './life';

export type JobId = 'taxi' | 'pizza' | 'bus' | 'heist' | 'cargo' | 'garbage' | 'tow';

export interface JobMeta { id: JobId; name: string; blurb: string }
export const JOBS: JobMeta[] = [
  { id: 'taxi', name: 'Taksicilik', blurb: 'Müşteriyi al, adrese götür. Mesafe ve bekleme ücreti belirler.' },
  { id: 'pizza', name: 'Pizza Dağıtımı', blurb: 'Şubeden sıcak pizzayı al, adrese yetiştir. Soğursa ücret düşer.' },
  { id: 'bus', name: 'Otobüs Şoförü', blurb: 'Duraklara uğra, yolcu indir bindir. Yolcu başına ücret.' },
  { id: 'cargo', name: 'Kargo Şoförü', blurb: 'Depodaki kolileri kamyonete yükle, 8 adrese kapıya teslim et.' },
  { id: 'garbage', name: 'Çöp Toplama', blurb: 'Sokaklardaki poşetleri topla. Mesai bitince kalanlar silinir.' },
  { id: 'tow', name: 'Çekici', blurb: 'Yolda kalan araçları kancayla bağla, garaja çek. Araç başına ücret.' },
  { id: 'heist', name: 'Soygun', blurb: 'Depoya gir, eşyaları kamyonete taşı, polise yakalanma.' },
];

export interface JobInfo extends JobMeta { level: number; xp: number; pay: number; active: boolean }

const STORE = 'neoncoast_jobs_v1';
/** Taşınabilir eşya sayısı (elle) ve kamyonet kapasitesi. */
export const CARRY_MAX = 3;
export const VAN_CAP = 8;
/** Durakta bekleyebilecek en fazla yolcu; bazen durak tamamen boş olur. */
export const STOP_MAX = 5;
export const BUS_CAP = 12;

// ---------------------------------------------------------------- saf hesap (test edilir)
export function levelOf(xp: number) {
  // Bozuk/eksik tecrübe değeri seviyeyi NaN yapmasın.
  if (!Number.isFinite(xp)) return 1;
  return Math.min(12, 1 + Math.floor(Math.sqrt(Math.max(0, xp) / 30)));
}
export function levelMult(level: number) {
  return 1 + (Math.max(1, level) - 1) * 0.16;
}
/** Meslek ücreti: taban + mesafe, seviye çarpanı ve kalite (sıcak pizza, hızlı teslim). */
export function jobPay(base: number, dist: number, level: number, quality = 1) {
  return Math.max(1, Math.round((base + Math.max(0, dist) * 1.35) * levelMult(level) * clamp(quality, 0.3, 1.3)));
}
/** Durakta bekleyen yolcu sayısı: 0 ile max arasında, bazen hiç kimse yok. */
export function stopQueue(rnd: () => number, max = STOP_MAX) {
  if (rnd() < 0.22) return 0;
  return 1 + Math.floor(rnd() * max);
}
/** Otobüs durağında iniş/biniş: inen yer açar, kapasite dolmadan binen alınır. */
export function busExchange(onboard: number, waiting: number, cap: number, rnd: () => number) {
  const alight = Math.min(Math.max(0, onboard), Math.floor(rnd() * (Math.max(0, onboard) + 1)));
  const room = Math.max(0, cap - (Math.max(0, onboard) - alight));
  const board = Math.min(Math.max(0, waiting), room);
  return { alight, board, onboard: onboard - alight + board };
}

interface Site { x: number; z: number; yaw: number }
interface Loot { mesh: THREE.Object3D; x: number; z: number; price: number; taken: boolean }
interface Depot extends Site { loot: Loot[]; group: THREE.Group; front: [number, number] }
interface StopSite {
  x: number; z: number; yaw: number; waiting: number; peds: Ped[]; t: number; noticeT?: number;
  /** Otobüsün yanaşacağı yol noktası, şerit yönü ve kaldırım normali. */
  road: [number, number]; tx: number; tz: number; nx: number; nz: number; dirYaw: number;
}

export class Jobs {
  /** Meslek seviyeleri: tecrübe ve tamamlanan iş sayısı. */
  readonly lv: Record<JobId, { xp: number; done: number }> = {
    taxi: { xp: 0, done: 0 }, pizza: { xp: 0, done: 0 }, bus: { xp: 0, done: 0 }, heist: { xp: 0, done: 0 },
    cargo: { xp: 0, done: 0 }, garbage: { xp: 0, done: 0 }, tow: { xp: 0, done: 0 },
  };
  active: JobId | null = null;

  private run: {
    id: JobId; phase: number;
    car: Car | null; ped: Ped | null;
    target: [number, number] | null; timer: number; heat: number;
    carried: Loot[]; van: Loot[]; depot: Depot | null; stop: number; onboard: number;
    /** Pizza mesaisi: sipariş alınan şube (hedef her zaman o şubenin kapısıdır). */
    shop: number;
    /** Taksi: müşterinin bekleme bahşişi (ücrete eklenir). */
    tip: number;
    /** Kargo/çöp/çekici: tamamlanan ve hedeflenen iş sayısı. */
    done: number; goal: number;
    watch: Ped[];
  } | null = null;

  /** Otobüs durakları (şehir içinde, kaldırımda, yola bakar) ve bekleyen yolcular. */
  private stops: StopSite[] = [];
  private buses: { car: Car; onboard: number; stopI: number; dwell: number }[] = [];
  private pizzerias: (Site & { door: [number, number] })[] = [];
  private depots: Depot[] = [];
  private group = new THREE.Group();
  private mats: THREE.Material[] = [];
  /** Durak/yolcu güncellemesi her karede değil, 0.4 sn'de bir yapılır. */
  private tick = 0;
  /** Meslek park noktaları: taksi durağı ve çöp toplama merkezi. */
  private taxiPark: JobPark | null = null;
  private garbagePark: JobPark | null = null;
  /** Mesai sonunda kendi park/merkez noktasına dönen araçlar. */
  private homeReturns: { car: Car; x: number; z: number; t: number; yaw: number; keep: boolean }[] = [];
  /** Meslek araçları: kendi merkez/park noktalarında durur, mesaide kullanılır. */
  private taxiCar: Car | null = null;
  private garbageCar: Car | null = null;
  private cargoCar: Car | null = null;
  private towTruck: Car | null = null;
  private busJob: Car | null = null;
  private busHomeYaw = 0;
  /** Taksi yolcusu: bindikten sonra listede kalır, modeli gizlidir; inince sakine döner. */
  private rider: Ped | null = null;
  /** Otobüse binen, araçta bekleyen (gizli) yolcular; indiklerinde silinmez. */
  private riders: { p: Ped; bus: Car }[] = [];
  /** Otobüs mesaisinin başladığı durak (mesai bitince araç oraya döner). */
  private busHome: [number, number] | null = null;

  constructor(private g: Game) {
    this.load();
    g.scene.add(this.group);
    this.buildStops();
    this.buildPizzerias();
    this.buildDepots();
    this.buildCargo();
    this.buildTowYard();
    this.mergeStatic();
    const stops: [number, number][] = this.stops.map((s) => [s.road[0], s.road[1]]);
    this.taxiPark = jobPark('taxi', stops);
    this.garbagePark = jobPark('garbage', this.taxiPark ? [...stops, [this.taxiPark.x, this.taxiPark.z]] : stops);
  }

  /**
   * Sabit meslek yapılarını (duraklar, pizza şubeleri, depolar, kargo, çekici)
   * materyal + öznitelik düzeni başına tek geometride birleştirir. Görünüm ve
   * çarpışmalar aynı kalır; yüzlerce küçük kutu yerine ~materyal sayısı kadar
   * çizim çağrısı yapılır. Çalışırken oluşan/silinebilen parçalar (ganimet,
   * koliler, çöp poşetleri, elde taşınan kutu) birleştirmenin dışında kalır.
   */
  private mergeStatic() {
    interface Grp { mat: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[]; meshes: THREE.Mesh[] }
    const grp = new Map<string, Grp>();
    for (const ch of this.group.children) {
      const m = ch as THREE.Mesh;
      if (!m.isMesh || m.userData.dyn) continue;
      const geo = m.geometry;
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
      const sig = Object.keys(geo.attributes).sort().join(',') + (geo.index ? ':i' : ':n');
      const key = mat.uuid + '|' + sig;
      let gr = grp.get(key);
      if (!gr) grp.set(key, (gr = { mat, cast: m.castShadow, receive: m.receiveShadow, geos: [], meshes: [] }));
      m.updateMatrix();
      gr.geos.push(geo.clone().applyMatrix4(m.matrix));
      gr.meshes.push(m);
    }
    for (const gr of grp.values()) {
      if (gr.meshes.length < 2) { for (const g of gr.geos) g.dispose(); continue; }
      const merged = mergeGeometries(gr.geos, false);
      for (const g of gr.geos) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      for (const m of gr.meshes) { this.group.remove(m); m.geometry.dispose(); }
      const mesh = new THREE.Mesh(merged, gr.mat);
      mesh.castShadow = gr.cast; mesh.receiveShadow = gr.receive; mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
  }

  // ---------------------------------------------------------------- kalıcı seviye
  private load() {
    try {
      const raw = localStorage.getItem(STORE);
      if (!raw) return;
      const d = JSON.parse(raw) as Record<string, { xp?: number; done?: number }>;
      for (const id of Object.keys(this.lv) as JobId[]) {
        const v = d[id];
        if (!v) continue;
        this.lv[id].xp = Math.max(0, Math.floor(Number(v.xp) || 0));
        this.lv[id].done = Math.max(0, Math.floor(Number(v.done) || 0));
      }
    } catch { /* depolama kapalı: seviye bu oturumda kalır */ }
  }
  private save() {
    try { localStorage.setItem(STORE, JSON.stringify(this.lv)); } catch { /* */ }
  }
  level(id: JobId) { return levelOf(this.lv[id].xp); }

  /** Aktif mesainin sıradaki hedefi ve araca binilmediyse araç konumu. */
  markerTargets(): [number, number][] {
    const r = this.run;
    if (!r) return [];
    const out: [number, number][] = [];
    const add = (p: [number, number]) => {
      if (out.every((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) > 3)) out.push(p);
    };
    if (r.target) add(r.target);
    if (r.id === 'bus' && r.phase > 0 && r.stop >= 0 && this.stops.length > 1) {
      for (let n = 1; n <= Math.min(2, this.stops.length - 1); n++) {
        const stop = this.stops[(r.stop + n) % this.stops.length];
        if (stop) add([stop.x, stop.z]);
      }
    }
    if (r.car && this.g.cars.includes(r.car) && this.g.inCar !== r.car) add([r.car.x, r.car.z]);
    return out.slice(0, 5);
  }

  info(): JobInfo[] {
    // Kayıt eksik/eski olsa da liste boş kalmaz: her meslek varsayılanla döner.
    return JOBS.map((j) => {
      const rec = this.lv[j.id] ?? { xp: 0, done: 0 };
      const level = levelOf(rec.xp);
      return {
        ...j, level, xp: rec.xp,
        pay: Math.round(jobPay(j.id === 'heist' ? 120 : 40, 300, level) * (j.id === 'heist' ? 4 : 1)),
        active: this.active === j.id,
      };
    });
  }

  // ---------------------------------------------------------------- yapılar
  private matCache = new Map<number, THREE.MeshStandardMaterial>();
  private mat(color: number, rough = 0.85) {
    const key = (color & 0xffffff) * 8 + Math.round(rough * 7);
    let m = this.matCache.get(key);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05 });
      this.matCache.set(key, m);
      this.mats.push(m);
    }
    return m;
  }
  /** Parselin yol kenarına kurulan yapı için yerel çerçeve: +z içeri, -z yol. */
  private site(par: Parcel, set: number) {
    const x = par.face.x + par.inward.x * set, z = par.face.z + par.inward.z * set;
    const yaw = Math.atan2(par.inward.x, par.inward.z);
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    const P = (lx: number, lz: number): [number, number] => [x + lx * ca + lz * sa, z - lx * sa + lz * ca];
    return { x, z, yaw, ca, sa, P };
  }
  /** Döndürülmüş bina çarpışma kutusu (görsel gövdeyle aynı yön). */
  private colRot(cx: number, cz: number, ca: number, sa: number, w: number, d: number, y: number, h: number) {
    const hx = Math.abs((w / 2) * ca) + Math.abs((d / 2) * sa) + 0.1;
    const hz = Math.abs((w / 2) * sa) + Math.abs((d / 2) * ca) + 0.1;
    this.g.col.addBox({ minX: cx - hx, maxX: cx + hx, minZ: cz - hz, maxZ: cz + hz, h: y + h, rotation: { x: cx, z: cz, c: ca, s: sa, w: w / 2, d: d / 2, base: y } });
  }
  /** Yapı alanının en yüksek zemin kotu: eğimde çimen/toprak zemini delmesin. */
  private groundMax(s: { P: (lx: number, lz: number) => [number, number] }, hw: number, hd: number, cz = 0) {
    let m = -Infinity;
    for (const lx of [-hw, 0, hw]) for (const lz of [cz - hd, cz, cz + hd]) {
      const [x, z] = s.P(lx, lz);
      m = Math.max(m, groundHeight(x, z));
    }
    return m;
  }
  /** Yerel noktadaki döndürülmüş kutu: hem görsel hem çarpışma. */
  private lbox(s: { ca: number; sa: number; P: (lx: number, lz: number) => [number, number] }, lx: number, lz: number, w: number, h: number, d: number, y0: number, yaw: number, color: number, col = false) {
    const [x, z] = s.P(lx, lz);
    const m = this.box(w, h, d, x, y0 + h / 2, z, yaw, color);
    if (col) this.colRot(x, z, Math.cos(yaw), Math.sin(yaw), w, d, y0, h);
    return m;
  }
  private box(w: number, h: number, d: number, x: number, y: number, z: number, ry: number, color: number) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat(color));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true; m.matrixAutoUpdate = false;
    m.updateMatrix();
    this.group.add(m);
    return m;
  }

  /** Yola çizilen OTOBÜS durağı işareti (tüm duraklarda aynı doku). */
  private busMarkMat: THREE.MeshBasicMaterial | null = null;
  private roadMark() {
    if (this.busMarkMat) return this.busMarkMat;
    const c = document.createElement('canvas');
    c.width = 128; c.height = 256;
    const g2 = c.getContext('2d')!;
    g2.clearRect(0, 0, 128, 256);
    g2.strokeStyle = 'rgba(245,200,50,0.9)'; g2.lineWidth = 6; g2.setLineDash([20, 12]);
    g2.strokeRect(6, 6, 116, 244);
    g2.setLineDash([]);
    g2.save(); g2.translate(64, 128); g2.rotate(-Math.PI / 2);
    g2.fillStyle = 'rgba(245,200,50,0.95)'; g2.font = 'bold 54px system-ui, sans-serif';
    g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillText('OTOBÜS', 0, 4);
    g2.restore();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.mats.push(m);
    this.busMarkMat = m;
    return m;
  }

  /** Duraklar: şehir içi sokakların kaldırımında, yola bakar; yolcular burada bekler. */
  private buildStops() {
    const city = WM.roads.hubs[0];
    if (!city) return;
    const cand: { e: typeof WM.roads.edges[number]; i: number; d: number }[] = [];
    for (const e of WM.roads.edges) {
      if (!e.street || e.street === 'circle' || e.street === 'parkway' || e.len < 70) continue;
      const i = e.xs.length >> 1;
      if (e.deck[i] || e.deck[i + 1]) continue;
      const mx = (e.xs[i] + e.xs[i + 1]) / 2, mz = (e.zs[i] + e.zs[i + 1]) / 2;
      const d = Math.hypot(mx - city.x, mz - city.z);
      if (d < city.radius * 1.02) cand.push({ e, i, d });
    }
    cand.sort((a, b) => a.d - b.d);
    for (const { e, i } of cand) {
      if (this.stops.length >= 12) break;
      const x0 = e.xs[i], z0 = e.zs[i], dx = e.xs[i + 1] - e.xs[i], dz = e.zs[i + 1] - e.zs[i];
      const l = Math.hypot(dx, dz) || 1;
      const tx = dx / l, tz = dz / l, nx = -tz, nz = tx;
      const side = this.stops.length % 2 ? 1 : -1;
      // Durak kaldırımın ortasında: semt kimliği kaldırım genişliğini ölçekler.
      const kind = districtKindAt(WM.roads.city?.districts ?? [], x0, z0);
      const sw = Math.max(1.1, sidewalkWidth(e.cls, e.street, kind ?? undefined));
      const half = e.width / 2;
      const px = x0 + nx * side * (half + sw * 0.55);
      const pz = z0 + nz * side * (half + sw * 0.55);
      if (this.stops.some((st) => Math.hypot(st.x - px, st.z - pz) < 70)) continue;
      if (WM.map.isWater(px, pz) || groundHeight(px, pz) < 0.4) continue;
      const road: [number, number] = [x0 + nx * side * (half - 1.9), z0 + nz * side * (half - 1.9)];
      const yaw = Math.atan2(-nx * side, -nz * side);      // yüzü yola dönük
      const dirYaw = side > 0 ? Math.atan2(tx, tz) : Math.atan2(-tx, -tz); // sağdan trafik: durak sağda
      const y = groundHeight(px, pz), ry = Math.atan2(tx, tz);
      // ---- barınak: çatı, arka cam, yan camlar, bank ve direkler
      const ox = -nx * side, oz = -nz * side;               // kaldırımın iç tarafı
      this.box(2.0, 0.12, 3.8, px + ox * 0.25, y + 2.6, pz + oz * 0.25, ry, 0x263545);
      this.box(0.08, 1.75, 3.5, px + ox * 0.95, y + 1.5, pz + oz * 0.95, ry, 0x6f8ea3);
      for (const sg of [-1, 1]) {
        this.box(1.7, 1.7, 0.07, px + tx * sg * 1.78 + ox * 0.52, y + 1.5, pz + tz * sg * 1.78 + oz * 0.52, ry, 0x6f8ea3);
        this.box(0.12, 2.6, 0.12, px + tx * sg * 1.72 + ox * 0.95, y + 1.3, pz + tz * sg * 1.72 + oz * 0.95, ry, 0x3a4756);
      }
      this.box(1.2, 0.09, 2.8, px + ox * 0.72, y + 0.48, pz + oz * 0.72, ry, 0x8a6a44);
      this.box(0.1, 0.44, 0.12, px + ox * 0.72, y + 0.24, pz + oz * 0.72, ry, 0x4a4f55);
      // ---- durak direği + tabela (direk çarpışmalı)
      const sx = px + tx * 2.35 + ox * 0.55, sz = pz + tz * 2.35 + oz * 0.55;
      this.box(0.16, 3.4, 0.16, sx, y + 1.7, sz, 0, 0x9aa4ae);
      this.box(2.2, 0.82, 0.12, sx, y + 3.05, sz, ry, 0x173b66);
      this.box(1.6, 0.12, 0.13, sx, y + 3.05, sz, ry, 0xffd23f);
      this.g.col.addCirc({ x: sx, z: sz, r: 0.2, h: y + 3.5 });
      // ---- yol kenarında sarı durak çizgisi ve OTOBÜS yazısı
      const [bx, bz] = [x0 + nx * side * (half - 0.32), z0 + nz * side * (half - 0.32)];
      this.box(0.22, 0.035, 8.0, bx, groundHeight(bx, bz) + 0.075, bz, ry, 0xf2c230);
      const mkx = road[0] - tx * 5.5, mkz = road[1] - tz * 5.5;
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 4.4).rotateX(-Math.PI / 2), this.roadMark());
      mark.position.set(mkx, groundHeight(mkx, mkz) + 0.095, mkz);
      mark.rotation.y = ry;
      this.group.add(mark);
      this.stops.push({ x: px, z: pz, yaw, waiting: stopQueue(Math.random), peds: [], t: 0, road, tx, tz, nx: nx * side, nz: nz * side, dirYaw });
    }
  }

  /**
   * Pizza şubeleri: planlayıcının pizzacı için ayırdığı parsellere kurulur.
   * Bina yola bakar; taş ocağı, tente, pencere, tabela ve dış oturma alanı vardır.
   */
  private buildPizzerias() {
    for (const par of WM.parcels.filter((p) => p.use === 'pizzeria')) {
      const W = Math.min(12, Math.max(9, Math.round(par.frontage * 0.62))), D = 8, H = 4.8;
      const s = this.site(par, 5.2);
      const y0 = this.groundMax(s, W / 2 + 2.1, 7.5, 1.75);
      if (y0 < 0.4) continue;
      const P = s.P, yaw = s.yaw;
      // ---- ön avlu: açık renk taş zemin
      this.lbox(s, 0, D / 2 - 2.2, W + 4.2, 0.14, D + 6.6, y0, yaw, 0x8b857a);
      // ---- gövde: tuğla kaide + krem sıva, köşe pilastrları
      this.lbox(s, 0, D / 2, W, 1.05, D, y0, yaw, 0x8a4a36, true);
      this.lbox(s, 0, D / 2, W, H - 1.05, D, y0 + 1.05, yaw, 0xf2e2c8, true);
      this.lbox(s, 0, D / 2, W + 0.5, 0.3, D + 0.5, y0 + H, yaw, 0x8a3a28);
      for (const sx of [-1, 1]) this.lbox(s, sx * (W / 2 - 0.2), D / 2, 0.4, H, D + 0.12, y0, yaw, 0xd9c4a2);
      // ---- cephe: vitrin camı, kayıtlar (mullion), kapı
      this.lbox(s, 0, -0.06, W - 1.4, 2.45, 0.12, y0 + 1.1, yaw, 0x223844);
      for (let i = 0; i <= 4; i++) {
        const lx = -W / 2 + 0.7 + (W - 1.4) * i / 4;
        this.lbox(s, lx, -0.11, 0.14, 2.45, 0.16, y0 + 1.1, yaw, 0x6a7078);
      }
      this.lbox(s, 0, -0.12, W - 1.4, 0.14, 0.17, y0 + 1.1, yaw, 0x6a7078);
      const doorLx = Math.min(W / 2 - 1.7, 2.4);
      this.lbox(s, doorLx, -0.16, 1.35, 2.5, 0.16, y0, yaw, 0x1f2a30);
      this.lbox(s, doorLx + 0.45, -0.25, 0.08, 0.34, 0.08, y0 + 1.15, yaw, 0xd8c07a);
      // ---- tente: kırmızı gölgelik + yeşil saçak
      this.lbox(s, 0, -D / 2 - 0.85, W - 0.6, 0.26, 2.0, y0 + 3.35, yaw, 0xc23a2a);
      this.lbox(s, 0, -D / 2 - 1.92, W - 0.6, 0.18, 0.4, y0 + 3.22, yaw, 0x2f7a48);
      for (const sx of [-1, 1]) this.lbox(s, sx * (W / 2 - 0.75), -D / 2 - 1.55, 0.16, 3.4, 0.16, y0, yaw, 0x3a3f46);
      // ---- tabela
      const [gx0, gz0] = P(0, -D / 2 - 0.16);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(8.2, W - 2), 1.35), this.plate('PIZZA NAPOLI', '#2a1208', '#ffd28a'));
      sign.position.set(gx0, y0 + H - 0.55, gz0);
      sign.rotation.y = yaw + Math.PI;
      this.group.add(sign);
      // ---- çatı: baca, havalandırma ve yan pencereler
      this.lbox(s, -W / 2 + 2.0, D / 2 + 0.5, 1.0, 2.2, 1.0, y0 + H, yaw, 0x9aa0a6);
      this.lbox(s, -W / 2 + 2.0, D / 2 + 0.5, 1.4, 0.24, 1.4, y0 + H + 2.2, yaw, 0x6a7078);
      this.lbox(s, W / 2 - 2.4, D / 2 - 0.6, 1.6, 0.9, 1.3, y0 + H, yaw, 0x868c92);
      for (const sx of [-1, 1]) for (const lz of [D * 0.32, D * 0.68]) {
        this.lbox(s, sx * (W / 2 + 0.03), lz, 1.5, 1.4, 0.1, y0 + 1.9, yaw, 0x223844);
        this.lbox(s, sx * (W / 2 + 0.06), lz, 1.7, 0.12, 0.14, y0 + 1.8, yaw, 0x6a7078);
      }
      // ---- dış oturma: iki masa, sandalye, saksı
      for (const lx of [-W * 0.26, W * 0.18]) {
        const lz = -D / 2 - 1.7;
        this.lbox(s, lx, lz, 1.1, 0.08, 1.1, y0 + 0.72, yaw, 0x8a5a34);
        this.lbox(s, lx, lz, 0.14, 0.72, 0.14, y0, yaw, 0x3a3a40);
        for (const sx of [-0.95, 0.95]) {
          this.lbox(s, lx + sx, lz, 0.5, 0.06, 0.5, y0 + 0.4, yaw, 0x9a6b3c);
          this.lbox(s, lx + sx, lz + 0.24, 0.5, 0.5, 0.08, y0 + 0.42, yaw, 0x9a6b3c);
        }
      }
      for (const lx of [-W / 2 - 0.5, W / 2 + 0.5]) this.lbox(s, lx, -D / 2 - 0.9, 0.7, 1.0, 0.7, y0, yaw, 0x2f6b3a);
      // ---- sıcak ampuller: tente altında küçük ışıklar
      for (let i = 0; i < 5; i++) this.lbox(s, -W / 2 + 1.5 + i * ((W - 3) / 4), -D / 2 - 1.4, 0.16, 0.16, 0.16, y0 + 3.0, yaw, 0xffe2a0);
      // ---- kapı noktası: E ile içeri gir
      const [doorX, doorZ] = P(doorLx, -D / 2 - 1.3);
      this.g.spots.push({ id: 'pizzeria', x: doorX, z: doorZ, r: 2.4, label: 'Pizza Napoli — içeri gir', color: '#ffb347', icon: '▣' });
      this.pizzerias.push({ x: s.x, z: s.z, yaw, door: [doorX, doorZ] });
    }
  }

  /** Soygun depoları: sanayi parsellerine kurulu, önü açık, içine girilen depolar. */
  private buildDepots() {
    for (const par of WM.parcels.filter((p) => p.use === 'depot')) {
      const s = this.site(par, 3.6);
      const W = 14, D = 9.5, H = 4.4;
      const y = this.groundMax(s, W / 2 + 2.0, 8, 5);
      if (y < 0.5) continue;
      const P = s.P, yaw = s.yaw;
      // ---- beton saha (parsel sınırları içinde)
      this.lbox(s, 0, 5.0, W + 4.0, 0.14, 16.0, y, yaw, 0x676b70);
      // ---- arka ve yan duvarlar (ön açık: içeri yürünür)
      this.lbox(s, 0, D - 0.25, W, H, 0.5, y, yaw, 0x8a929b, true);
      for (const sx of [-1, 1]) this.lbox(s, sx * (W / 2 - 0.25), D / 2, 0.5, H, D, y, yaw, 0x8a929b, true);
      // ---- ön giriş: iki köşe dikmesi + üst kiriş (giriş boş kalır)
      for (const sx of [-1, 1]) this.lbox(s, sx * (W / 2 - 0.55), 0.35, 0.75, H, 0.75, y, yaw, 0x626a72, true);
      this.lbox(s, 0, 0.35, W, 0.95, 0.7, y + H - 0.95, yaw, 0x626a72);
      // ---- çatı: sac çatı, kenar lentosu, aydınlatma şeritleri
      this.lbox(s, 0, D / 2, W + 0.8, 0.3, D + 0.8, y + H, yaw, 0x3d4a55);
      for (let i = 0; i < 3; i++) this.lbox(s, -W / 3 + i * (W / 3), D / 2, 1.8, 0.08, D * 0.55, y + H + 0.3, yaw, 0x9fd8ff);
      // ---- arka duvarda kepenk ve iç raflar
      this.lbox(s, 0, D - 0.52, W - 3.2, 2.9, 0.12, y + 0.1, yaw, 0x2d343c);
      for (let i = 1; i <= 4; i++) this.lbox(s, 0, D - 0.59, W - 3.3, 0.06, 0.05, y + 0.1 + i * 0.58, yaw, 0x4a525c);
      const loot: Loot[] = [];
      for (let i = 0; i < 5; i++) {
        const lx = -W / 2 + 1.5 + i * 2.75;
        this.lbox(s, lx, D - 1.35, 2.0, 2.1, 0.8, y + 0.1, yaw, 0x4a5058, true);
        this.lbox(s, lx, D - 1.3, 2.0, 0.13, 0.85, y + 1.15, yaw, 0x5c646c);
        const [cx2, cz2] = P(lx, D - 2.2);
        const mesh = this.box(0.8, 0.8, 0.8, cx2, y + 0.5, cz2, yaw + i * 0.35, i % 2 ? 0xb08a4a : 0x8a6a3a);
        mesh.userData.dyn = true;   // ganimet: alınınca gizlenir, birleştirmeye girmez
        loot.push({ mesh, x: cx2, z: cz2, price: 45 + Math.floor(Math.random() * 1255), taken: false });
      }
      // ---- ön köşede güvenlik kulübesi ve variller
      this.lbox(s, W / 2 + 0.9, -0.3, 1.4, 2.3, 1.4, y, yaw, 0x35414d);
      this.lbox(s, W / 2 + 0.15, -0.3, 0.08, 1.1, 1.0, y + 0.95, yaw, 0x9fd8ff);
      for (const [bx, bz] of [[-W / 2 - 0.8, 0.4], [-W / 2 - 1.5, 1.1]] as [number, number][]) this.lbox(s, bx, bz, 0.7, 0.9, 0.7, y, yaw, 0x3f5a6a);
      const group = new THREE.Group();
      this.group.add(group);
      const [fx2, fz2] = P(0, -1.6);
      this.depots.push({ x: s.x, z: s.z, yaw, loot, group, front: [fx2, fz2] });
    }
  }

  // ---------------------------------------------------------------- başlat / bitir
  /** Mesleğe başla (telefondan). Zaten bir meslek/etkinlik varsa reddeder. */
  start(id: JobId): boolean {
    if (this.active) { this.g.toast('Zaten bir mesai içindesin'); return false; }
    // Kapalı mekânda başlatılan mesai aracı duvarın içinde doğar: dışarı çık.
    if (this.g.world.indoor) { this.g.toast('Kapalı mekânda mesai başlamaz — dışarı çık'); return false; }
    if (!this.pizzerias.length && id === 'pizza') { this.g.toast('Pizza şubesi bulunamadı'); return false; }
    if (!this.cargo && id === 'cargo') { this.g.toast('Kargo deposu bulunamadı'); return false; }
    if (!this.towYard && id === 'tow') { this.g.toast('Çekici garajı bulunamadı'); return false; }
    if (!this.depots.length && id === 'heist') { this.g.toast('Soygun yeri bulunamadı'); return false; }
    this.active = id;
    this.run = {
      id, phase: 0, car: null, ped: null, target: null, timer: 0, heat: 1,
      carried: [], van: [], depot: null, stop: -1, onboard: 0, shop: 0, tip: 0, done: 0, goal: 0, watch: [],
    };
    this.g.setBanner(JOBS.find((j) => j.id === id)!.name, `Mesai · Seviye ${this.level(id)}`, 'info', 3);
    if (id === 'taxi') this.startTaxi();
    else if (id === 'pizza') this.startPizza();
    else if (id === 'bus') this.startBus();
    else if (id === 'cargo') this.startCargo();
    else if (id === 'garbage') this.startGarbage();
    else if (id === 'tow') this.startTow();
    else this.startHeist();
    return true;
  }

  /** Meslek noktaları: kargo kolisi, kargo bırakma, çöp, kanca, garaj. */
  use(sid: string): boolean {
    const r = this.run;
    if (!r) return false;
    if (r.id === 'cargo') return this.cargoUse(sid);
    if (r.id === 'garbage') return this.garbageUse(sid);
    if (r.id === 'tow') return this.towUse(sid);
    return false;
  }

  /** Mesaiyi bitir (iptal). Kazanılmamış ganimet kaybolur; araç merkezine döner. */
  stop(reason = 'Mesai bitti') {
    if (!this.active || !this.run) return;
    const r = this.run, g = this.g;
    // Araç kendi merkez/park noktasına döner (oyuncu içindeyse kendi bırakır).
    const sent = this.sendCarHome(r);
    if (r.car && !sent && r.id !== 'heist') r.car.keep = false;
    // Hedefe varan / işi biten NPC silinmez: sakine döner (görünür, rutini sürer).
    for (const p of r.watch) g.adoptPed(p);
    if (r.ped) { g.adoptPed(r.ped); r.ped = null; }
    if (r.depot) for (const l of r.depot.loot) if (l.taken) l.mesh.visible = false;
    // Kargo/çöp/çekici kalıntıları: noktalar, koliler, poşetler, çekilen araç.
    this.clearExtra();
    this.clearTrash();
    this.clearBroken();
    this.holdBox(false);
    if (this.towed) { if (g.cars.includes(this.towed)) g.removeCar(this.towed); this.towed = null; }
    for (const pl of this.piles) this.group.remove(pl.mesh);
    this.piles.length = 0; this.drops.length = 0;
    g.toast(reason);
    this.active = null; this.run = null;
    g.hud.objective = ''; g.hud.progress = ''; g.hud.timer = -1; g.hud.mission = 'Serbest Dolaşım';
    g.markers = [];
  }

  /** Meslek aracını kendi merkez/park noktasına yollar; oyuncu içindeyse dokunmaz. */
  private sendCarHome(r: { id: JobId; car: Car | null; ped: Ped | null }): boolean {
    const g = this.g;
    if (r.id === 'taxi') {
      if (r.ped) { g.adoptPed(r.ped); r.ped = null; }
      this.alightRider();
      const p = this.taxiPark;
      return this.homeReturn(r.car, p ? [p.x, p.z] : null, true, p ? p.yaw : 0);
    }
    if (r.id === 'garbage') {
      const p = this.garbagePark;
      return this.homeReturn(r.car, p ? [p.x, p.z] : null, true, p ? p.yaw : 0);
    }
    if (r.id === 'cargo') return this.homeReturn(r.car, this.cargo ? this.cargo.van : null, true, this.cargo ? this.cargo.yaw + Math.PI / 2 : 0);
    if (r.id === 'tow') {
      const y = this.towYard;
      return this.homeReturn(this.towTruck ?? r.car, y ? y.park : null, true, y ? y.yaw + Math.PI / 2 : 0);
    }
    if (r.id === 'bus') {
      this.dropRiders();
      return this.homeReturn(r.car, this.busHome, false, this.busHomeYaw);
    }
    if (r.id === 'pizza') {
      if (r.ped) { g.adoptPed(r.ped); r.ped = null; }
    }
    return false;
  }
  /** Meslek aracı kendi park/merkez noktasına döner (oyuncu kullanmıyorsa). */
  private homeReturn(car: Car | null | undefined, home: [number, number] | null, keep: boolean, yaw: number): boolean {
    const g = this.g;
    if (!car || !g.cars.includes(car) || car.dead) return false;
    if (g.inCar === car) { car.keep = false; return true; }
    if (!home) { car.keep = false; return false; }
    car.keep = true; car.driver = 'ai'; car.mode = 'dispatch'; car.dest = { x: home[0], z: home[1] };
    car.hand = false; car.vx = 0; car.vz = 0;
    ROADS.place(car);
    this.homeReturns.push({ car, x: home[0], z: home[1], t: 0, yaw, keep });
    return true;
  }
  /** Park noktasına dönen araçlar: varınca park eder (kendi yerinde kalır). */
  private updateReturns(dt: number) {
    const g = this.g;
    for (let i = this.homeReturns.length - 1; i >= 0; i--) {
      const r = this.homeReturns[i], c = r.car;
      if (!c || !g.cars.includes(c) || c.dead || g.inCar === c) { this.homeReturns.splice(i, 1); continue; }
      r.t += dt;
      if (Math.hypot(c.x - r.x, c.z - r.z) < 12 || r.t > 150) {
        const [px, pz] = g.snapFree(r.x, r.z, 2.4);
        c.x = px; c.z = pz; c.y = groundHeight(px, pz); c.yaw = r.yaw;
        c.vx = 0; c.vz = 0; c.driver = 'none'; c.mode = 'idle'; c.dest = undefined; c.hand = true; c.keep = r.keep;
        this.homeReturns.splice(i, 1);
      }
    }
  }
  /** Araçtan inen yolcu: yanında yere basar, sakine döner (listede kalır, silinmez). */
  private placeAlighter(p: Ped, bus: Car) {
    const g = this.g;
    const fx = Math.sin(bus.yaw), fz = Math.cos(bus.yaw);
    const side = Math.random() < 0.5 ? 1 : -1;
    const back = rand(-bus.halfLen * 0.55, bus.halfLen * 0.55);
    const px = bus.x + fx * back - fz * side * (bus.halfW + 0.8);
    const pz = bus.z + fz * back + fx * side * (bus.halfW + 0.8);
    const [x, z] = g.snapFree(px, pz, 0.9);
    p.x = x; p.z = z; p.y = groundHeight(x, z); p.vx = 0; p.vz = 0;
    p.model.group.visible = true; p.gearOn = undefined;
    p.state = 'walk'; p.script = undefined; p.reachT = 0; p.keep = true;
    g.adoptPed(p);
  }
  /** Taksi yolcusu araçtan iner (sakine döner; dünyadan silinmez). */
  private alightRider() {
    const p = this.rider, car = this.run?.car;
    this.rider = null;
    if (!p) return;
    if (p.state === 'dead') { p.model.group.visible = true; return; }
    if (car && this.g.cars.includes(car)) this.placeAlighter(p, car);
    else { p.model.group.visible = true; p.gearOn = undefined; this.g.adoptPed(p); }
  }
  /** Otobüsteki yolcular araç kaybolursa/hat biterse iner; silinmez, sakine döner. */
  private dropRiders() {
    const g = this.g;
    for (let i = this.riders.length - 1; i >= 0; i--) {
      const r = this.riders[i], p = r.p;
      this.riders.splice(i, 1);
      if (!g.peds.includes(p) || p.state === 'dead') { p.model.group.visible = true; continue; }
      if (g.cars.includes(r.bus) && !r.bus.dead) this.placeAlighter(p, r.bus);
      else { p.model.group.visible = true; p.gearOn = undefined; g.adoptPed(p); }
    }
  }
  /** Otobüse binen yolcular araçta gizli bekler; araç giderse iner, sakine döner. */
  private updateRiders() {
    const g = this.g;
    for (let i = this.riders.length - 1; i >= 0; i--) {
      const r = this.riders[i], p = r.p, b = r.bus;
      if (!g.peds.includes(p) || p.state === 'dead') { p.model.group.visible = true; this.riders.splice(i, 1); continue; }
      if (!g.cars.includes(b) || b.dead) {
        this.riders.splice(i, 1);
        p.model.group.visible = true; p.gearOn = undefined;
        g.adoptPed(p);
        continue;
      }
      p.x = b.x; p.z = b.z; p.y = groundHeight(b.x, b.z); p.vx = 0; p.vz = 0;
    }
  }

  private payRun(amount: number, reason: string, xp: number) {
    if (!this.run) return;
    const id = this.run.id;
    this.g.earn(amount, reason);
    this.lv[id].xp += Math.max(0, Math.round(xp));
    this.lv[id].done++;
    this.save();
    this.g.audio.cash();
    this.g.setBanner('MESAİ TAMAM', `+$${amount.toLocaleString('tr-TR')} · ${JOBS.find((j) => j.id === id)!.name} Sv.${this.level(id)}`, 'pass', 4);
  }

  // ---------------------------------------------------------------- hedefler
  /**
   * Mantıklı hedef: yolda, su ve uçurum olmayan, köprü güvertesine düşmeyen,
   * verilen uzaklık aralığında bir kavşak. Dağ yamacına/uçuruma müşteri konmaz.
   */
  private pickTarget(minD: number, maxD: number): [number, number] {
    const map = WM.map, pl = this.g.pl;
    for (let t = 0; t < 260; t++) {
      const n = WM.roads.nodes[Math.floor(Math.random() * WM.roads.nodes.length)];
      if (!n || n.edges.length < 2) continue;
      const d = Math.hypot(n.x - pl.x, n.z - pl.z);
      if (d < minD || d > maxD) continue;
      if (map.isWater(n.x, n.z) || map.slopeAt(n.x, n.z) > 0.14) continue;
      // Köprü/üst geçit güvertesi hedef olmaz: müşteri havada beklemesin.
      if (WM.roads.deckAt(n.x, n.z) !== null) continue;
      const [x, z] = this.g.snapFree(n.x, n.z, 2.2);
      if (groundHeight(x, z) < 0.5) continue;
      return [x, z];
    }
    return [pl.x + rand(-60, 60), pl.z + rand(-60, 60)];
  }

  private setObj(text: string) { this.g.hud.objective = text; }

  // ---------------------------------------------------------------- taksicilik
  private taxiAt: [number, number] = [0, 0];
  private startTaxi() {
    const g = this.g, pl = g.pl, park = this.taxiPark;
    // Taksi kendi durağından (taksi parkından) başlar; durak yoksa yanında doğar.
    let car = this.taxiCar;
    if (!car || !g.cars.includes(car) || car.dead || car.driver !== 'none' || g.inCar === car) {
      if (park) car = g.spawnCar('taxi', 0xf0b020, park.x, park.z, park.yaw, 'none', 'idle', true);
      else {
        const [x, z] = g.snapFree(pl.x + Math.sin(pl.yaw) * 7, pl.z + Math.cos(pl.yaw) * 7, 2.2);
        car = g.spawnCar('taxi', 0xf0b020, x, z, pl.yaw, 'none', 'idle', true);
      }
    }
    this.taxiCar = car;
    car.keep = true; car.hand = true;
    this.taxiAt = [car.x, car.z];
    if (this.run) { this.run.car = car; this.run.target = [car.x, car.z]; }
    this.setObj('İşaretli taksiye git ve F ile sürücü koltuğuna bin');
  }
  private updateTaxi(dt: number) {
    const r = this.run!, g = this.g, pl = g.pl, car = r.car;
    if (!car || !g.cars.includes(car)) { this.stop('Taksi kayboldu'); return; }
    if (r.phase === 0) {
      if (g.inCar === car) {
        r.phase = 1;
        r.target = this.pickTarget(90, 420);
        this.setObj('Müşteriyi almak için işarete git');
      }
      return;
    }
    if (!r.target) return;
    const tgt = r.target;
    const d = Math.hypot(pl.x - tgt[0], pl.z - tgt[1]);
    if (r.phase === 1) {
      // Müşteri durakta bekler: işarete yaklaşınca yaya olarak görünür.
      if (!r.ped && d < 70) r.ped = g.spawnPed('civ', tgt[0] + 1.2, tgt[1] + 1.2, { yaw: Math.atan2(pl.x - tgt[0], pl.z - tgt[1]) });
      if (d < 10 && Math.hypot(car.vx, car.vz) < 7) {
        // Bekleme ücreti: müşteriyi ne kadar beklettiysen o kadar bahşiş.
        // Yolcu silinmez: araçta gizli bekler, varınca adresinde iner.
        if (r.ped) {
          const p = r.ped; r.ped = null; this.rider = p;
          p.model.group.visible = false; p.gearOn = false; p.state = 'idle'; p.keep = true;
          p.script = undefined; p.vx = 0; p.vz = 0; p.x = car.x; p.z = car.z; p.y = groundHeight(car.x, car.z);
        }
        r.phase = 2; r.timer = rand(3, 8);
        r.tip = Math.round(r.timer * 4 * levelMult(this.level('taxi')));
        g.toast(`Yolcu bindi · bahşiş $${r.tip} · ${r.timer.toFixed(1)} sn bekliyor`);
      }
      return;
    }
    if (r.phase === 2) {
      r.timer -= dt;
      // Yolcu araçta gizli: modeli kapalı, konumu araçla taşınır.
      if (this.rider) {
        const p = this.rider;
        if (p.state === 'dead') { p.model.group.visible = true; this.rider = null; }
        else { p.x = car.x; p.z = car.z; p.y = groundHeight(car.x, car.z); }
      }
      g.hud.progress = `Yolcu ${Math.max(0, r.timer).toFixed(1)} sn sonra inecek`;
      if (r.timer > 0) return;
      r.phase = 3;
      r.target = this.pickTarget(180, 820);
      g.hud.progress = '';
      this.setObj('Yolcuyu adrese götür');
      return;
    }
    if (r.phase === 3) {
      if (this.rider) { const p = this.rider; p.x = car.x; p.z = car.z; p.y = groundHeight(car.x, car.z); }
      if (d < 12 && Math.hypot(car.vx, car.vz) < 9) {
        // Yolcu adreste iner: silinmez, sakin olarak yaşamına devam eder.
        this.alightRider();
        const level = this.level('taxi');
        const pay = jobPay(30, distance(tgt, this.taxiAt), level) + r.tip;
        this.payRun(pay, 'job:taxi', 6 + Math.round(pay / 10));
        r.tip = 0;
        r.phase = 1; r.target = this.pickTarget(120, 500);
        this.setObj('Yeni müşteri için işarete git');
      }
    }
  }

  // ---------------------------------------------------------------- pizza
  private startPizza() {
    const r = this.run!, g = this.g, pl = g.pl;
    if (!this.pizzerias.length) { this.stop('Pizza şubesi yok'); return; }
    // Önce işaretli kurye motoruna bin; şube rotası motora geçince başlar.
    const [x, z] = g.snapFree(pl.x + Math.sin(pl.yaw) * 6, pl.z + Math.cos(pl.yaw) * 6, 1.8);
    r.car = g.spawnCar('moto', 0x2fa860, x, z, pl.yaw, 'none', 'idle', true);
    r.phase = -1;
    r.target = [x, z];
    this.setObj('İşaretli kurye motoruna git ve F ile bin');
  }

  /** Sıradaki sipariş: en yakın şube (dönüşte rastgele bir şube) kapısı hedef. */
  private orderShop(r: NonNullable<Jobs['run']>, anywhere = false) {
    const pl = this.g.pl;
    let best = 0, bd = 1e9;
    this.pizzerias.forEach((p, i) => {
      const d = Math.hypot(p.door[0] - pl.x, p.door[1] - pl.z);
      if (d < bd) { bd = d; best = i; }
    });
    if (anywhere && this.pizzerias.length > 1) {
      let pick = best;
      while (pick === best) pick = Math.floor(Math.random() * this.pizzerias.length);
      best = pick;
    }
    r.shop = best;
    r.phase = 0; r.timer = 1; r.heat = 1;
    const door = this.pizzerias[best].door;
    r.target = [door[0], door[1]];
  }

  /**
   * Tezgâhtan sipariş al (şube içindeki tezgâh noktasından çağrılır).
   * Pizza sıcak başlar; müşteri adreste bekler.
   */
  collectPizza() {
    const r = this.run;
    if (!r || r.id !== 'pizza') return false;
    if (r.phase !== 0) { this.g.toast('Sipariş zaten elinde — müşteriye yetiştir'); return true; }
    r.phase = 1; r.heat = 1; r.timer = 90;
    r.target = this.pickTarget(150, 780);
    // Önceki müşteri varsa sakine döner; yeni müşteri adreste bekler.
    if (r.ped) this.g.adoptPed(r.ped);
    r.ped = this.g.spawnPed('civ', r.target[0] + 1.5, r.target[1] + 1.5, { yaw: Math.PI });
    this.g.audio.cash();
    this.g.toast('Sipariş alındı · pizza sıcak — müşteriye yetiştir');
    this.setObj('Pizzayı sıcak yetiştir');
    this.g.hud.progress = '100% sıcak';
    return true;
  }

  private updatePizza(dt: number) {
    const r = this.run!, g = this.g, pl = g.pl;
    if (r.car && !g.cars.includes(r.car)) r.car = null;
    if (r.phase === -1) {
      if (!r.car) { this.stop('Kurye motoru kayboldu'); return; }
      if (g.inCar === r.car) {
        this.orderShop(r);
        this.setObj('Pizza şubesine git · kapıda F ile içeri gir');
      }
      return;
    }
    const tgt = r.target;
    if (!tgt) return;
    const d = Math.hypot(pl.x - tgt[0], pl.z - tgt[1]);
    if (r.phase === 0) {
      // Şube: kapıda E ile içeri gir, sipariş tezgahtan alınır.
      if (g.venues.current === 'pizzeria') { this.collectPizza(); return; }
      this.setObj(d < 10 ? 'Şubeye gir (kapıda E) · tezgahtan siparişi al' : 'Pizza şubesine git');
      return;
    }
    if (r.phase === 1) {
      r.timer -= dt;
      r.heat = clamp(r.timer / 90, 0.25, 1);
      g.hud.progress = `${Math.round(r.heat * 100)}% sıcak`;
      if (r.timer <= 0) this.setObj('Pizza soğudu — yine de yetiştir');
      if (d < 8) {
        const level = this.level('pizza');
        const shop = this.pizzerias[r.shop];
        const pay = jobPay(45, shop ? distance(tgt, shop.door) : 300, level, r.heat);
        // Müşteri pizza ulaşınca silinmez: yemek alır, yaşamına (rutinine) döner.
        if (r.ped) { g.adoptPed(r.ped); r.ped = null; }
        this.payRun(pay, 'job:pizza', 8 + Math.round(pay / 12));
        const cold = r.heat < 0.7;
        g.hud.progress = '';
        g.toast(cold ? 'Pizza soğuk gitti · ücret düştü' : 'Pizza sıcak teslim · tam ücret');
        // Mesai sürer: yeni sipariş için bir şubeye dön.
        this.orderShop(r, true);
        this.setObj('Yeni sipariş için şubeye dön · kapıda E');
      }
    }
  }

  // ---------------------------------------------------------------- otobüs
  /**
   * Durakta binen/inen yolcuların yürüyüşü. Kaç kişinin bindiği anında
   * hesaplanır; görünen NPC kapıya yürür ya da otobüsten uzaklaşıp kaybolur.
   */
  private walkers: { p: Ped; bus: Car; away: boolean; t: number }[] = [];
  private boardFrom(stop: { peds: Ped[] }, n: number, bus: Car) {
    for (let i = 0; i < n; i++) {
      const p = stop.peds.pop();
      if (!p) break;
      // Yolcu yürüme yapay zekâsıyla kapıya yürür (script), kapıda uzanır, sonra biner.
      p.state = 'walk'; p.keep = true;
      p.script = { x: bus.x, z: bus.z, spd: 2.9, r: 1.8, arrived: false };
      p.reachT = 0;
      this.walkers.push({ p, bus, away: false, t: 0 });
    }
  }
  private alightFrom(bus: Car, n: number) {
    const g = this.g;
    const fx = Math.sin(bus.yaw), fz = Math.cos(bus.yaw);
    let left = n;
    // Önce otobüse gerçekten binmiş yolcular iner (silinmez, sakine döner).
    for (let i = this.riders.length - 1; i >= 0 && left > 0; i--) {
      const r = this.riders[i];
      if (r.bus !== bus) continue;
      this.riders.splice(i, 1);
      left--;
      const p = r.p;
      if (!g.peds.includes(p) || p.state === 'dead') { p.model.group.visible = true; continue; }
      const side = Math.random() < 0.5 ? 1 : -1;
      const back = rand(-bus.halfLen * 0.55, bus.halfLen * 0.55);
      const px = bus.x + fx * back - fz * side * (bus.halfW + 0.8);
      const pz = bus.z + fz * back + fx * side * (bus.halfW + 0.8);
      const a = Math.atan2(-fz * side, fx * side) + rand(-0.5, 0.5);
      p.x = px; p.z = pz; p.y = groundHeight(px, pz); p.vx = 0; p.vz = 0;
      p.model.group.visible = true; p.gearOn = undefined;
      p.state = 'walk'; p.keep = true;
      p.script = { x: px + Math.sin(a) * 18 + rand(-3, 3), z: pz + Math.cos(a) * 18 + rand(-3, 3), spd: 3.0, r: 2.2, arrived: false };
      this.walkers.push({ p, bus, away: true, t: 0 });
    }
    for (let i = 0; i < left; i++) {
      const side = Math.random() < 0.5 ? 1 : -1;
      const back = rand(-bus.halfLen * 0.55, bus.halfLen * 0.55);
      const px = bus.x + fx * back - fz * side * (bus.halfW + 0.8);
      const pz = bus.z + fz * back + fx * side * (bus.halfW + 0.8);
      const a = Math.atan2(-fz * side, fx * side) + rand(-0.5, 0.5);
      const p = g.spawnPed('civ', px, pz, { yaw: a });
      if (!p) continue;
      p.state = 'walk';
      p.script = { x: px + Math.sin(a) * 18 + rand(-3, 3), z: pz + Math.cos(a) * 18 + rand(-3, 3), spd: 3.0, r: 2.2, arrived: false };
      this.walkers.push({ p, bus, away: true, t: 0 });
    }
  }
  private updateWalkers(dt: number) {
    const g = this.g;
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      if (!g.peds.includes(w.p) || w.p.state === 'dead') { this.walkers.splice(i, 1); continue; }
      w.t += dt;
      if (w.away) {
        const d = Math.hypot(w.p.x - w.bus.x, w.p.z - w.bus.z);
        // Uzaklaşan yolcu hedefe varınca silinmez: sakine döner (rutini sürer).
        if (d > 18 || w.t > 9) { g.adoptPed(w.p); this.walkers.splice(i, 1); }
        continue;
      }
      // Binen yolcu: otobüsün kapısına yürür; otobüs durunca uzanıp biner.
      const bus = w.bus;
      if (g.cars.includes(bus) && w.p.script) {
        const rx = -Math.cos(bus.yaw), rz = Math.sin(bus.yaw);
        const doorX = bus.x + rx * (bus.halfW + 0.6), doorZ = bus.z + rz * (bus.halfW + 0.6);
        w.p.script.x = doorX; w.p.script.z = doorZ;
        const dd = Math.hypot(w.p.x - doorX, w.p.z - doorZ);
        const sp = Math.hypot(bus.vx, bus.vz);
        if (dd < 2.4 || w.p.script.arrived) w.p.reachT = Math.max(w.p.reachT ?? 0, 0.5);
        if ((w.p.script.arrived || dd < 1.6) && sp < 3 && w.t > 0.6) {
          // Yolcu otobüse biner: silinmez, araçta gizli bekler (listede kalır).
          const p = w.p;
          p.state = 'idle'; p.keep = true; p.script = undefined; p.reachT = 0; p.vx = 0; p.vz = 0;
          p.x = bus.x; p.z = bus.z; p.y = groundHeight(bus.x, bus.z);
          p.model.group.visible = false; p.gearOn = false;
          this.riders.push({ p, bus });
          this.walkers.splice(i, 1); continue;
        }
      }
      // Binemeden otobüs gittiyse silinmez: sakine döner.
      if (w.t > 14) { g.adoptPed(w.p); this.walkers.splice(i, 1); }
    }
  }

  private startBus() {
    const r = this.run!, g = this.g, pl = g.pl;
    if (!this.stops.length) { this.stop('Durak yok'); return; }
    let start = 0, best = Infinity;
    this.stops.forEach((st, i) => {
      const d = Math.hypot(st.x - pl.x, st.z - pl.z);
      if (d < best) { best = d; start = i; }
    });
    const st = this.stops[start];
    // Otobüs kendi durağından (hat başı) başlar; mesai bitince oraya döner.
    this.busHome = [st.road[0], st.road[1]]; this.busHomeYaw = st.dirYaw;
    let bus = this.busJob;
    if (!bus || !g.cars.includes(bus) || bus.dead || bus.driver !== 'none' || g.inCar === bus) {
      bus = g.spawnCar('bus', 0x2a5aa8, st.road[0], st.road[1], st.dirYaw, 'none', 'idle', true);
    }
    this.busJob = bus; bus.keep = true; bus.hand = true;
    r.car = bus; r.phase = 0; r.onboard = 0; r.stop = (start - 1 + this.stops.length) % this.stops.length;
    r.target = [bus.x, bus.z];
    st.waiting = Math.max(1, st.waiting);
    this.setObj('İşaretli otobüse git ve F ile sürücü koltuğuna bin');
  }
  private updateBusJob(dt: number) {
    const r = this.run!, g = this.g, bus = r.car;
    if (!bus || !g.cars.includes(bus)) { this.stop('Otobüs yok oldu'); return; }
    if (r.phase === 0) {
      if (g.inCar === bus) { r.phase = 1; this.nextStop(); }
      return;
    }
    if (!this.stops.length) { this.stop('Durak bulunamadı'); return; }
    if (!r.target) return;
    const tgt = r.target;
    const d = Math.hypot(bus.x - tgt[0], bus.z - tgt[1]);
    const sp = Math.hypot(bus.vx, bus.vz);
    g.hud.progress = `${r.onboard} yolcu · durak ${r.stop + 1}/${this.stops.length}`;
    if (d < 12 && sp < 3.5 && r.stop >= 0) {
      const stop = this.stops[r.stop];
      if (stop) {
        const ex = busExchange(r.onboard, stop.waiting, BUS_CAP, Math.random);
        r.onboard = ex.onboard;
        stop.waiting = Math.max(0, stop.waiting - ex.board);
        if (ex.alight) this.alightFrom(bus, ex.alight);
        if (ex.board) this.boardFrom(stop, ex.board, bus);
        if (ex.board) {
          const fare = Math.round(12 * levelMult(this.level('bus')));
          this.g.earn(fare * ex.board, 'job:bus');
          this.lv.bus.xp += 2 * ex.board; this.save();
          g.audio.cash();
          g.toast(`${ex.board} yolcu bindi · +$${(fare * ex.board).toLocaleString('tr-TR')}`);
        } else if (ex.alight) g.toast(`${ex.alight} yolcu indi`);
        this.nextStop();
      }
    }
    void dt;
  }
  private nextStop() {
    const r = this.run!;
    r.stop = (r.stop + 1) % Math.max(1, this.stops.length);
    const st = this.stops[r.stop];
    if (!st) return;
    r.target = [st.road[0], st.road[1]];
    // Tahmini varış süresi her durakta güncellenir (yol/uzaklık değişir).
    const px = this.g.inCar?.x ?? this.g.pl.x, pz = this.g.inCar?.z ?? this.g.pl.z;
    const sec = Math.round(Math.hypot(px - st.road[0], pz - st.road[1]) / 9);
    this.setObj(`Durağa yanaş · ${r.stop + 1}/${this.stops.length} · tahmini ${Math.max(8, sec)} sn`);
  }

  // ---------------------------------------------------------------- soygun
  private startHeist() {
    const r = this.run!, g = this.g, pl = g.pl;
    let best = 0, bd = 1e9;
    this.depots.forEach((p, i) => { const d = Math.hypot(p.x - pl.x, p.z - pl.z); if (d < bd) { bd = d; best = i; } });
    const depot = this.depots[best];
    r.depot = depot; r.phase = 0; r.target = [depot.front[0], depot.front[1]]; r.heat = 0;
    // Kamyonet: deponun yol tarafındaki sahasında, bina duvarına girmeden durur.
    const tX = Math.cos(depot.yaw), tZ = -Math.sin(depot.yaw);
    const [x, z] = g.snapFree(depot.front[0] + tX * 5.5, depot.front[1] + tZ * 5.5, 2.8);
    r.car = g.spawnCar('van', 0x30363c, x, z, depot.yaw + Math.PI / 2, 'none', 'idle', true);
    this.setObj('Soygun deposuna git');
    for (const l of depot.loot) { l.taken = false; l.mesh.visible = true; }
  }
  private updateHeist(dt: number) {
    const r = this.run!, g = this.g, pl = g.pl, depot = r.depot;
    if (!depot) { this.stop('Depo yok'); return; }
    const van = r.car;
    if (g.bustedT > 0 || pl.dead) { this.stop('Yakalandın — ganimet gitti'); return; }
    if (r.phase === 0) {
      if (Math.hypot(pl.x - depot.front[0], pl.z - depot.front[1]) < 11) {
        r.phase = 1;
        this.setObj(`Eşyaları topla (${CARRY_MAX} taşınır) · işaretli kamyonete yükle`);
      }
      return;
    }
    if (r.phase === 1) {
      let near: Loot | null = null, nd = 2.2;
      for (const l of depot.loot) {
        if (l.taken) continue;
        const d = Math.hypot(pl.x - l.x, pl.z - l.z);
        if (d < nd) { nd = d; near = l; }
      }
      if (near && r.carried.length < CARRY_MAX) {
        near.taken = true; near.mesh.visible = false;
        r.carried.push(near);
        g.toast(`Eşya alındı · $${near.price.toLocaleString('tr-TR')} · ${r.carried.length}/${CARRY_MAX}`);
        if (r.heat === 0) {
          r.heat = 1;
          g.addWanted(2);
          g.setBanner('ALARM!', 'Depo alarmı çaldı — polis geliyor', 'fail', 3.5);
        } else if (Math.random() < 0.25) {
          g.addWanted(1);
          g.toast('Biri seni gördü — aranma seviyesi arttı');
        }
      }
      if (van && r.carried.length && Math.hypot(pl.x - van.x, pl.z - van.z) < 6.5) {
        while (r.carried.length) {
          if (r.van.length >= VAN_CAP) { g.toast('Kamyonet dolu'); break; }
          r.van.push(r.carried.pop()!);
        }
        if (r.van.length >= 3 && Math.random() < 0.3) g.addWanted(1);
      }
      const remaining = depot.loot.filter((l) => !l.taken);
      if (r.carried.length >= CARRY_MAX || !remaining.length) {
        r.target = van ? [van.x, van.z] : null;
        this.setObj(r.carried.length ? 'Eşyaları kamyonete götür ve yükle' : 'İşaretli kamyonete git');
      } else {
        let next = remaining[0], bd = Infinity;
        for (const l of remaining) {
          const d = Math.hypot(pl.x - l.x, pl.z - l.z);
          if (d < bd) { bd = d; next = l; }
        }
        r.target = [next.x, next.z];
        this.setObj(`Kutu topla (${r.carried.length}/${CARRY_MAX} elde)`);
      }
      g.hud.progress = `${r.van.length}/${VAN_CAP} kamyonette · ${r.carried.length}/${CARRY_MAX} elde`;
      if (!remaining.length && r.carried.length === 0 && r.van.length) {
        r.phase = 2;
        r.target = this.pickTarget(240, 500);
        this.setObj('Kamyonete bin ve işaretli kaçış noktasına sür');
      }
      return;
    }
    if (r.phase === 2) {
      g.hud.progress = `${r.van.length}/${VAN_CAP} kamyonette`;
      const away = van ? Math.hypot(van.x - depot.x, van.z - depot.z) : 0;
      const inside = van && g.inCar === van;
      if (away > 150 && inside) {
        const total = r.van.reduce((s, l) => s + l.price, 0);
        const level = this.level('heist');
        this.payRun(Math.round(total * levelMult(level) * 0.55), 'job:heist', 20 + Math.round(total / 40));
        this.stop('Ganimet güvende');
      }
    }
    void dt;
  }

  /** Tabela dokusu: kargo/çekici/pizza cephelerinde kullanılır. */
  private plate(text: string, bg: string, fg: string, w = 512) {
    const c = document.createElement('canvas');
    c.width = w; c.height = 128;
    const g2 = c.getContext('2d')!;
    g2.fillStyle = bg; g2.fillRect(0, 0, w, 128);
    g2.strokeStyle = fg; g2.lineWidth = 7; g2.strokeRect(9, 9, w - 18, 110);
    let fs = 62;
    g2.textAlign = 'center'; g2.textBaseline = 'middle'; g2.fillStyle = fg;
    g2.font = `bold ${fs}px system-ui, sans-serif`;
    while (g2.measureText(text).width > w - 60 && fs > 22) { fs -= 4; g2.font = `bold ${fs}px system-ui, sans-serif`; }
    g2.fillText(text, w / 2, 66);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
    this.mats.push(m);
    return m;
  }

  // ---------------------------------------------------------------- kargo / çöp / çekici
  /** Mesai sırasında eklenen noktalar (mesai bitince hepsi kaldırılır). */
  private extra: { id: string; x: number; z: number; r: number; label: string; color: string; icon: string }[] = [];
  private cargo: { x: number; z: number; yaw: number; ca: number; sa: number; D: number; van: [number, number] } | null = null;
  private towYard: { x: number; z: number; yaw: number; drop: [number, number]; park: [number, number] } | null = null;
  /** Depodaki koliler, sokaktaki çöp poşetleri ve yolda kalan araçlar. */
  private piles: Loot[] = [];
  private trash: Loot[] = [];
  private broken: Car[] = [];
  /** Kuryenin belinde taşıdığı koli (görünür mesh). */
  private held: THREE.Mesh | null = null;
  /** Kargo teslimat adresleri ve arkasına bağlanan araç. */
  private drops: [number, number][] = [];
  private towed: Car | null = null;

  private addSpot(id: string, x: number, z: number, label: string, color: string, icon: string, r = 2.2) {
    const sp = { id, x, z, r, label, color, icon };
    this.g.spots.push(sp);
    this.extra.push(sp);
    return sp;
  }
  private dropSpot(id: string) {
    const i = this.extra.findIndex((s) => s.id === id);
    if (i < 0) return;
    const sp = this.extra[i];
    this.extra.splice(i, 1);
    const k = this.g.spots.indexOf(sp);
    if (k >= 0) this.g.spots.splice(k, 1);
  }
  private clearExtra() {
    for (const sp of this.extra) {
      const i = this.g.spots.indexOf(sp);
      if (i >= 0) this.g.spots.splice(i, 1);
    }
    this.extra.length = 0;
  }
  private clearTrash() {
    for (const t of this.trash) this.group.remove(t.mesh);
    this.trash.length = 0;
    for (const sp of [...this.extra]) if (sp.id.startsWith('cop_')) this.dropSpot(sp.id);
  }
  private clearBroken() {
    for (const c of this.broken) if (this.g.cars.includes(c)) this.g.removeCar(c);
    this.broken.length = 0;
    for (const sp of [...this.extra]) if (sp.id.startsWith('cekilen_')) this.dropSpot(sp.id);
  }
  /** Koli belde taşınır: göğüs hizasında görünür, yoksa serbest bırakılır. */
  private holdBox(on: boolean) {
    if (!on) {
      if (!this.held) return;
      this.group.remove(this.held);
      this.held.geometry.dispose();
      (this.held.material as THREE.Material).dispose();
      this.held = null;
      return;
    }
    if (this.held) return;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.55, 0.62), new THREE.MeshStandardMaterial({ color: 0xb08a5a, roughness: 0.85 }));
    m.castShadow = true;
    this.held = m;
    this.group.add(m);
  }

  /** Planlayıcının kargo/çekici için ayırdığı parsel. */
  private depotParcel(use: 'cargo' | 'tow') {
    return WM.parcels.find((p) => p.use === use) ?? null;
  }

  /** Kargo deposu: kendi parseline kurulur; rampa ve yükleme alanı yola bakar. */
  private buildCargo() {
    const par = this.depotParcel('cargo');
    if (!par) return;
    const W = 20, D = 12, H = 6.2, set = 5.5;
    const s = this.site(par, set);
    const y0 = this.groundMax(s, W / 2 + 2.2, 11.5, 5.75);
    if (y0 < 0.5) return;
    const P = s.P, yaw = s.yaw;
    // ---- yükleme sahası: beton zemin + sarı rampa çizgileri
    this.lbox(s, 0, D / 2 - 0.4, W + 4.4, 0.16, D + 11, y0, yaw, 0x646970);
    for (let i = 0; i < 4; i++) this.lbox(s, -7.2 + i * 3.6, -4.2, 0.16, 0.035, 5.2, y0 + 0.16, yaw, 0xe8c23a);
    this.lbox(s, 0, -1.2, W - 2, 0.035, 0.16, y0 + 0.16, yaw, 0xe8c23a);
    // ---- duvarlar: arka + yanlar (ön açık), üstte tam genişlik lento
    this.lbox(s, 0, D - 0.35, W, H, 0.7, y0, yaw, 0x9aa3ac, true);
    for (const sx of [-1, 1]) this.lbox(s, sx * (W / 2 - 0.35), D / 2, 0.7, H, D, y0, yaw, 0x9aa3ac, true);
    this.lbox(s, 0, 0.35, W, 1.4, 0.7, y0 + H - 1.4, yaw, 0x757e88);
    // duvar bantları: bina gövdesini şehir yapıları gibi katmanlı gösterir
    for (const sx of [-1, 1]) for (let i = 0; i < 3; i++) this.lbox(s, sx * (W / 2 - 0.02), 2.4 + i * 3.0, 0.1, 1.5, 1.9, y0 + 2.2, yaw, 0x223844);
    this.lbox(s, 0, D - 0.02, W - 4, 1.0, 0.1, y0 + 4.6, yaw, 0xd6dde4);
    // ---- sağ önde camlı ofis (duvarlı) ve kapısı
    const offL = W / 2 - 2.6;
    this.lbox(s, offL, 2.4, 4.4, 4.5, 3.8, y0, yaw, 0x515a66, true);
    this.lbox(s, offL, 0.48, 3.4, 1.9, 0.1, y0 + 2.1, yaw, 0x9fd8ff);
    this.lbox(s, offL, 0.42, 0.18, 1.9, 0.14, y0 + 2.1, yaw, 0x2b3138);
    this.lbox(s, offL - 0.8, 0.45, 1.05, 2.25, 0.12, y0 + 0.05, yaw, 0x222a32);
    this.lbox(s, offL, 3.8, 4.6, 0.25, 4.0, y0 + 4.5, yaw, 0x3d4650);
    // ---- açık yük alanının solunda kolon
    this.lbox(s, -W / 2 + 0.9, 0.6, 0.5, H, 0.6, y0, yaw, 0x757e88, true);
    // ---- iç: raflar, paletler, forklift, tavan lambaları
    for (let i = 0; i < 4; i++) this.lbox(s, -W / 2 + 2.6 + i * 4.2, D - 1.6, 3.4, 3.6, 0.9, y0, yaw, 0x4a5058, true);
    for (let i = 0; i < 3; i++) {
      this.lbox(s, -6.6 + i * 3.2, D - 4.6, 2.0, 0.16, 1.3, y0 + 0.16, yaw, 0x9a7a4a);
      this.lbox(s, -6.6 + i * 3.2, D - 4.6, 1.7, 0.45, 1.1, y0 + 0.32, yaw, 0xc8b48a);
    }
    this.lbox(s, -7.2, 3.2, 1.7, 1.3, 2.8, y0 + 0.14, yaw, 0xd8a020);
    this.lbox(s, -7.2, 3.2, 0.95, 0.95, 0.95, y0 + 1.44, yaw, 0x2a2f36);
    for (const sd of [-1, 1]) this.lbox(s, -7.2 + sd * 0.72, 3.2, 0.45, 0.5, 2.9, y0 + 0.14, yaw, 0x1a1d22);
    for (let i = 0; i < 5; i++) this.lbox(s, -7.2 + i * 3.6, D / 2 - 0.2, 2.2, 0.1, 0.5, y0 + H - 0.35, yaw, 0xfff4dc);
    // ---- çatı: kenar parapeti, klima üniteleri, havalandırma
    this.lbox(s, 0, D / 2, W + 0.7, 0.32, D + 0.7, y0 + H, yaw, 0x5b626a);
    for (const sx of [-1, 1]) this.lbox(s, sx * (W / 2 - 0.2), D / 2, 0.4, 0.6, D + 0.7, y0 + H + 0.3, yaw, 0x6d757d);
    this.lbox(s, 0, 0.2, W + 0.7, 0.6, 0.4, y0 + H + 0.3, yaw, 0x6d757d);
    for (const lx of [-5.4, 4.6]) {
      this.lbox(s, lx, D / 2 + 1.6, 2.6, 1.1, 2.0, y0 + H + 0.32, yaw, 0x8d959d);
      this.lbox(s, lx, D / 2 + 1.6, 1.6, 0.9, 0.12, y0 + H + 0.5, yaw, 0x2b333b);
    }
    this.lbox(s, 0.6, D / 2 - 2.4, 1.0, 1.6, 1.0, y0 + H + 0.32, yaw, 0x7f878f);
    // ---- tabela: ön lento üzerinde, yola bakar
    const [sgx, sgz] = P(0, -0.04);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.9), this.plate('NEON KARGO', '#141a24', '#7dd3fc'));
    sign.position.set(sgx, y0 + H - 0.72, sgz);
    sign.rotation.y = yaw + Math.PI;
    this.group.add(sign);
    // ---- kamyonetin duracağı ön saha
    const [vx, vz] = P(0, -3.0);
    this.cargo = { x: s.x, z: s.z, yaw, ca: s.ca, sa: s.sa, D, van: [vx, vz] };
  }

  /** Çekici garajı: ofis, çelik kanopi, park cepleri ve çekici tabelası. */
  private buildTowYard() {
    const g = this.g;
    const par = this.depotParcel('tow');
    if (!par) return;
    const s = this.site(par, 4.2);
    const y0 = this.groundMax(s, 10.25, 7, 7);
    if (y0 < 0.5) return;
    const P = s.P, yaw = s.yaw;
    const WY = 20.5, DY = 14;
    // ---- saha: beton zemin + park cebi çizgileri
    this.lbox(s, 0, DY / 2, WY, 0.16, DY, y0, yaw, 0x5f646a);
    for (const lx of [-0.6, 3.4, 7.4]) this.lbox(s, lx, 8.6, 0.16, 0.035, 7.0, y0 + 0.16, yaw, 0xf2f2ee);
    this.lbox(s, 3.4, 12.15, 8.0, 0.035, 0.16, y0 + 0.16, yaw, 0xf2f2ee);
    // ---- ofis: iki tonlu cephe, vitrin, kapı, parapet
    const OX = -6.6, OZ = 3.6, OW = 7.4, OD = 6.2, OH = 4.9;
    this.lbox(s, OX, OZ, OW, 1.1, OD, y0, yaw, 0x3a4048, true);
    this.lbox(s, OX, OZ, OW, OH - 1.1, OD, y0 + 1.1, yaw, 0xe4dccb, true);
    this.lbox(s, OX, OZ, OW + 0.5, 0.3, OD + 0.5, y0 + OH, yaw, 0x2f3740);
    const fz = OZ - OD / 2;
    this.lbox(s, OX, fz - 0.06, OW - 1.8, 2.35, 0.12, y0 + 1.15, yaw, 0x223844);
    for (let i = 0; i <= 3; i++) this.lbox(s, OX - (OW - 1.8) / 2 + i * (OW - 1.8) / 3, fz - 0.11, 0.14, 2.35, 0.16, y0 + 1.15, yaw, 0x6a7078);
    const dl = OX + OW / 2 - 1.15;
    this.lbox(s, dl, fz - 0.16, 1.3, 2.45, 0.16, y0, yaw, 0x1f2a30);
    this.lbox(s, dl + 0.42, fz - 0.25, 0.08, 0.32, 0.08, y0 + 1.15, yaw, 0xd8c07a);
    this.lbox(s, OX, fz - 0.9, OW - 1.2, 0.24, 1.7, y0 + 3.35, yaw, 0xd88a1e);
    const [gx, gz] = P(OX, fz - 0.16);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.0, 1.25), this.plate('ÇEKİCİ 7/24', '#1a1408', '#ffb347'));
    sign.position.set(gx, y0 + OH - 0.55, gz);
    sign.rotation.y = yaw + Math.PI;
    this.group.add(sign);
    // ofis yan pencereleri + çatı ünitesi
    for (const lz of [OZ - 1.2, OZ + 1.2]) this.lbox(s, OX - OW / 2 - 0.03, lz, 0.1, 1.3, 1.5, y0 + 1.9, yaw, 0x223844);
    this.lbox(s, OX - 1.6, OZ + 1.4, 2.0, 0.9, 1.3, y0 + OH + 0.3, yaw, 0x8d959d);
    // ---- kanopi: 4 çelik direk + çatı
    const CX = 3.4, CZ = 8.6;
    for (const [px, pz] of [[CX - 4.6, CZ - 3.0], [CX - 4.6, CZ + 3.0], [CX + 4.6, CZ - 3.0], [CX + 4.6, CZ + 3.0]] as [number, number][]) {
      this.lbox(s, px, pz, 0.34, 4.2, 0.34, y0, yaw, 0x4a5560);
      const [wx, wz] = P(px, pz);
      g.col.addCirc({ x: wx, z: wz, r: 0.3, h: y0 + 4.2 });
    }
    this.lbox(s, CX, CZ, 10.4, 0.32, 7.2, y0 + 4.2, yaw, 0x5b6a78);
    this.lbox(s, CX, CZ - 3.4, 10.6, 0.5, 0.3, y0 + 4.15, yaw, 0xd88a1e);
    for (const lx of [CX - 2.4, CX + 2.4]) this.lbox(s, lx, CZ, 1.6, 0.09, 0.5, y0 + 4.04, yaw, 0xfff4dc);
    // ---- alet dolabı, lastik kuleleri, variller
    this.lbox(s, OX - 3.9, OZ + 2.0, 0.7, 1.7, 2.4, y0, yaw, 0x3f4852);
    for (const [tx2, tz2] of [[OX - 3.6, OZ - 2.0], [OX - 3.6, OZ - 2.9]] as [number, number][]) {
      this.lbox(s, tx2, tz2, 0.95, 1.0, 0.95, y0, yaw, 0x1f2226);
      this.lbox(s, tx2, tz2, 0.7, 0.14, 0.7, y0 + 1.0, yaw, 0x3a3d42);
    }
    for (const [bx, bz] of [[-WY / 2 + 0.8, 0.8], [-WY / 2 + 1.5, 1.4]] as [number, number][]) this.lbox(s, bx, bz, 0.7, 0.9, 0.7, y0, yaw, 0x3f5a3a);
    const [tx, tz] = P(CX, CZ);
    this.towYard = { x: s.x, z: s.z, yaw, drop: P(3.4, -1.6), park: [tx, tz] };
    // Garajda park hâlinde bir çekici durur; mesai çekicisi de bu araçtır.
    const truck = g.spawnCar('van', 0xd8a020, tx, tz, yaw + Math.PI / 2, 'none', 'idle', true);
    truck.keep = true; truck.hand = true;
    this.towTruck = truck;
  }

  /** Kargo: kolileri belde taşı, kamyonetin arkasına yükle, adreslere bırak. */
  private startCargo() {
    const r = this.run!, g = this.g, c = this.cargo;
    if (!c) { this.stop('Kargo deposu yok'); return; }
    // Kamyonet kargo deposundan başlar; mesai bitince depoya döner.
    let van = this.cargoCar;
    if (!van || !g.cars.includes(van) || van.dead || van.driver !== 'none' || g.inCar === van) {
      van = g.spawnCar('van', 0x2f6f9a, c.van[0], c.van[1], c.yaw + Math.PI / 2, 'none', 'idle', true);
    }
    this.cargoCar = van; van.keep = true; van.hand = true;
    r.car = van;
    this.piles = [];
    const ca = c.ca, sa = c.sa;
    for (let i = 0; i < 8; i++) {
      const lx = -7.4 + (i % 4) * 3.8, lz = i < 4 ? 3.2 : 6.6;
      const px = c.x + lx * ca + lz * sa, pz = c.z - lx * sa + lz * ca;
      const py = groundHeight(px, pz) + 0.42;
      const mesh = this.box(0.9, 0.8, 0.9, px, py, pz, c.yaw + i * 0.3, i % 2 ? 0xb08a5a : 0xa07c4c);
      this.piles.push({ mesh, x: px, z: pz, price: 110 + Math.floor(Math.random() * 90), taken: false });
      this.addSpot(`koli_${i}`, px, pz, 'Koli al (belinde taşınır)', '#c8a05a', '▣', 1.9);
    }
    r.phase = 0; r.done = 0; r.goal = 8; r.target = null;
    this.setObj('Kolileri kamyonete yükle (0/8)');
    g.hud.progress = '0/8 kolide';
  }
  private cargoUse(sid: string) {
    const r = this.run!;
    if (sid.startsWith('koli_')) {
      if (this.held) { this.g.toast('Elinde koli var — kamyonetin arkasına götür'); return true; }
      const pile = this.piles[Number(sid.slice(5))];
      if (!pile || pile.taken) return true;
      pile.taken = true; pile.mesh.visible = false;
      this.holdBox(true);
      this.dropSpot(sid);
      this.g.toast('Koli belinde · kamyonetin arkasına götür');
      return true;
    }
    if (sid === 'kargo_birak') {
      if (r.phase === 0) { this.g.toast('Önce kolileri kamyonete yükle'); return true; }
      const pay = 90 + Math.floor(Math.random() * 40);
      this.g.earn(pay, 'job:cargo');
      this.g.audio.cash();
      this.g.toast(`Koli kapıya bırakıldı · +$${pay}`);
      this.nextDrop();
      return true;
    }
    return false;
  }
  private updateCargo(dt: number) {
    const r = this.run!, g = this.g, pl = g.pl;
    // Beldeki koli göğüs hizasında taşınır (görünür).
    if (this.held) {
      this.held.position.set(pl.x + Math.sin(pl.yaw) * 0.42, pl.y + 0.98, pl.z + Math.cos(pl.yaw) * 0.42);
      this.held.rotation.y = pl.yaw;
    }
    const van = r.car;
    if (!van || !g.cars.includes(van)) { this.stop('Kargo kamyoneti kayboldu'); return; }
    if (r.phase === 0) {
      // Üstüne yürüdüğün koli eline geçer (E beklemek gerekmez).
      if (!this.held) {
        for (let i = 0; i < this.piles.length; i++) {
          const pile = this.piles[i];
          if (pile.taken || Math.hypot(pl.x - pile.x, pl.z - pile.z) > 1.9) continue;
          pile.taken = true; pile.mesh.visible = false;
          this.holdBox(true);
          this.dropSpot(`koli_${i}`);
          g.toast('Koli belinde · kamyonetin arkasına götür');
          break;
        }
      }
      if (this.held) {
        const rx = van.x - Math.sin(van.yaw) * 2.8, rz = van.z - Math.cos(van.yaw) * 2.8;
        r.target = [rx, rz];
        this.setObj(`Koli kamyonetin arkasına taşı (${r.done}/${r.goal})`);
        if (Math.hypot(pl.x - rx, pl.z - rz) < 4.4 && Math.hypot(van.vx, van.vz) < 3) {
          this.holdBox(false);
          r.done++;
          g.audio.cash();
          g.toast(`Koli kamyonete yüklendi · ${r.done}/${r.goal}`);
          g.hud.progress = `${r.done}/${r.goal} kolide`;
          if (r.done >= r.goal) {
            this.drops = [];
            for (let i = 0; i < 8; i++) this.drops.push(this.pickTarget(60, 700));
            this.addSpot('kargo_birak', this.drops[0][0], this.drops[0][1], 'Koli bırak (kapıya)', '#c8a05a', '▼', 6.0);
            this.nextDrop(true);
          }
        }
      } else {
        let nearest: Loot | null = null, bd = Infinity;
        for (const pile of this.piles) {
          if (pile.taken) continue;
          const d = Math.hypot(pl.x - pile.x, pl.z - pile.z);
          if (d < bd) { bd = d; nearest = pile; }
        }
        r.target = nearest ? [nearest.x, nearest.z] : [van.x, van.z];
        this.setObj(nearest ? `İşaretli koliyi al (${r.done}/${r.goal})` : `Kamyonete yükle (${r.done}/${r.goal})`);
      }
      if (r.done >= r.goal) {
        r.phase = 1;
        this.setObj('İşaretli adrese git · koliyi kapıya bırak');
      }
      return;
    }
    // Teslimat: kapıya varınca koli kendiliğinden bırakılır.
    const t = r.target;
    if (t && Math.hypot(pl.x - t[0], pl.z - t[1]) < 6) this.cargoUse('kargo_birak');
    if (r.target) this.setObj(Math.hypot(pl.x - r.target[0], pl.z - r.target[1]) < 12 ? 'Kapıya bırak' : `Adrese git · kalan ${this.drops.length + 1}`);
    void dt;
  }
  /** Sıradaki teslimat: kalan adres yoksa mesai ödemeyle biter. */
  private nextDrop(silent = false) {
    const r = this.run;
    if (!r) return;
    if (!this.drops.length) {
      this.dropSpot('kargo_birak');
      this.payRun(760, 'job:cargo', 40);
      this.stop('Kargo teslim edildi');
      return;
    }
    const d = this.drops.shift()!;
    r.target = d;
    const sp = this.extra.find((s) => s.id === 'kargo_birak');
    if (sp) { sp.x = d[0]; sp.z = d[1]; }
    if (!silent) this.setObj(`Adrese git · kalan ${this.drops.length + 1}`);
    this.g.hud.progress = `kalan ${this.drops.length + 1} adres`;
  }

  /** Çöp: mesai sırasında sokaklara poşet serilir; bitince hepsi silinir. */
  private startGarbage() {
    const r = this.run!, g = this.g, pl = g.pl, park = this.garbagePark;
    this.clearTrash();
    // Çöp aracı kendi (toplama merkezi) park noktasından başlar; oraya döner.
    let truck = this.garbageCar;
    if (!truck || !g.cars.includes(truck) || truck.dead || truck.driver !== 'none' || g.inCar === truck) {
      if (park) truck = g.spawnCar('van', 0x71834a, park.x, park.z, park.yaw, 'none', 'idle', true);
      else {
        const [x, z] = g.snapFree(pl.x + Math.sin(pl.yaw) * 7, pl.z + Math.cos(pl.yaw) * 7, 2.6);
        truck = g.spawnCar('van', 0x71834a, x, z, pl.yaw, 'none', 'idle', true);
      }
    }
    this.garbageCar = truck; truck.keep = true; truck.hand = true;
    r.car = truck;
    for (let i = 0; i < 14; i++) {
      const [tx, tz] = this.pickTarget(25, 220);
      const mesh = new THREE.Mesh(propGeo('bag'), propMaterial);
      mesh.position.set(tx, groundHeight(tx, tz) + 0.02, tz);
      mesh.rotation.y = Math.random() * 6.28;
      mesh.scale.setScalar(0.9 + Math.random() * 0.5);
      mesh.castShadow = true;
      this.group.add(mesh);
      this.trash.push({ mesh, x: tx, z: tz, price: 18 + Math.floor(Math.random() * 24), taken: false });
      this.addSpot(`cop_${i}`, tx, tz, 'Çöp poşetini al', '#6f7a5a', '▢', 2.0);
    }
    r.phase = 0; r.done = 0; r.goal = this.trash.length; r.target = [truck.x, truck.z];
    this.setObj('İşaretli çöp aracına git ve F ile bin');
    g.hud.progress = `0/${r.goal} poşet`;
  }
  private garbageUse(sid: string) {
    const r = this.run!;
    if (!sid.startsWith('cop_')) return false;
    const t = this.trash[Number(sid.slice(4))];
    if (!t || t.taken) return true;
    t.taken = true;
    this.group.remove(t.mesh);
    this.dropSpot(sid);
    r.done++;
    this.g.earn(t.price, 'job:garbage');
    this.g.audio.cash();
    this.g.toast(`Poşet toplandı · +$${t.price} · ${r.done}/${r.goal}`);
    this.g.hud.progress = `${r.done}/${r.goal} poşet`;
    if (r.done >= r.goal) { this.payRun(420, 'job:garbage', 30); this.stop('Sokaklar temiz'); }
    return true;
  }
  private updateGarbage() {
    const r = this.run!, g = this.g, pl = g.pl;
    if (!r.car || !g.cars.includes(r.car)) { this.stop('Çöp aracı kayboldu'); return; }
    if (r.phase === 0) {
      if (g.inCar !== r.car) return;
      r.phase = 1;
      this.setObj('İşaretli poşete git · yavaşlayınca araçla topla, yaya da alabilirsin');
    }
    const truck = g.inCar === r.car ? r.car : null;
    const px = truck ? truck.x : pl.x, pz = truck ? truck.z : pl.z;
    let best: Loot | null = null, bd = Infinity;
    for (const t of this.trash) {
      if (t.taken) continue;
      const d = Math.hypot(px - t.x, pz - t.z);
      if (d < bd) { bd = d; best = t; }
    }
    r.target = best ? [best.x, best.z] : null;
    if (best && truck && bd < 4.5 && Math.hypot(truck.vx, truck.vz) < 8) this.garbageUse(`cop_${this.trash.indexOf(best)}`);
    else if (best && !truck && bd < 2.1) this.garbageUse(`cop_${this.trash.indexOf(best)}`);
  }

  /** Çekici: yolda kalan araçları bağla, garaja çek. */
  private startTow() {
    const r = this.run!, g = this.g, yard = this.towYard;
    if (!yard) { this.stop('Çekici garajı yok'); return; }
    // Çekici kendi garajından (park ettiği yerden) başlar; mesai bitince oraya döner.
    let truck = this.towTruck;
    if (!truck || !g.cars.includes(truck) || truck.dead || truck.driver !== 'none' || g.inCar === truck) {
      truck = g.spawnCar('van', 0xd8a020, yard.park[0], yard.park[1], yard.yaw + Math.PI / 2, 'none', 'idle', true);
    }
    this.towTruck = truck; truck.keep = true; truck.hand = true;
    r.car = truck;
    this.clearBroken();
    this.towed = null;
    for (let i = 0; i < 3; i++) {
      const [bx, bz] = this.pickTarget(80, 420);
      const c = g.spawnCar('sedan', 0x3a3d46, bx, bz, Math.random() * 6.28, 'none', 'idle', true);
      c.keep = true;
      c.hp = Math.max(1, Math.round(c.maxHp * 0.22));
      c.hand = true;
      this.broken.push(c);
      this.addSpot(`cekilen_${i}`, bx, bz, 'Kancayı tak (çekiciyle yanaş)', '#d8a020', '⌁', 5.5);
    }
    this.addSpot('cekici_birak', yard.drop[0], yard.drop[1], 'Garaja bırak (E)', '#ffd28a', '▤', 6.5);
    r.phase = 0; r.done = 0; r.goal = 3; r.target = [truck.x, truck.z];
    this.setObj('İşaretli çekiciye git ve F ile bin');
    g.hud.progress = `0/${r.goal} araç`;
  }
  private towUse(sid: string) {
    const r = this.run!, g = this.g;
    if (sid.startsWith('cekilen_')) {
      if (g.inCar !== r.car) { g.toast('Çekicinin direksiyonuna geç'); return true; }
      if (this.towed) { g.toast('Arkanda zaten bir araç var — garaja bırak'); return true; }
      const c = this.broken[Number(sid.slice(8))];
      if (!c || !g.cars.includes(c)) return true;
      this.towed = c;
      c.driver = 'none'; c.mode = 'idle'; c.hand = true; c.vx = 0; c.vz = 0;
      this.dropSpot(sid);
      g.audio.cash();
      g.toast('Araç bağlandı · garaja çek');
      this.setObj('Aracı garaja çek');
      return true;
    }
    if (sid === 'cekici_birak') {
      if (!this.towed) { g.toast('Arkanda araç yok — yolda kalan bir aracı bağla'); return true; }
      const t = this.towed; this.towed = null;
      if (g.cars.includes(t)) g.removeCar(t);
      const pay = 260 + Math.floor(Math.random() * 160);
      g.earn(pay, 'job:tow');
      g.audio.cash();
      r.done++;
      g.hud.progress = `${r.done}/${r.goal} araç`;
      g.toast(`Araç garaja çekildi · +$${pay}`);
      if (r.done >= r.goal) { this.payRun(620, 'job:tow', 45); this.stop('Çekici mesaisi tamam'); }
      else this.setObj('Sıradaki bozuk aracı bağla');
      return true;
    }
    return false;
  }
  private updateTow() {
    const r = this.run!, g = this.g, pl = g.pl, yard = this.towYard;
    if (!yard) return;
    if (!r.car || !g.cars.includes(r.car)) { this.stop('Çekici kayboldu'); return; }
    if (r.phase === 0) {
      r.target = [r.car.x, r.car.z];
      if (g.inCar !== r.car) return;
      r.phase = 1;
      this.setObj('İşaretli araca yanaş · çekiciyle otomatik bağlanır');
    }
    if (this.towed) {
      r.target = [yard.drop[0], yard.drop[1]];
      const t = this.towed;
      if (!g.cars.includes(t)) { this.towed = null; return; }
      // Çekilen araç çekicinin arkasında kalır (kanca).
      const bx = r.car.x - Math.sin(r.car.yaw) * 6.4;
      const bz = r.car.z - Math.cos(r.car.yaw) * 6.4;
      t.x = bx; t.z = bz; t.y = groundHeight(bx, bz);
      t.yaw = r.car.yaw;
      t.vx = 0; t.vz = 0;
      if (Math.hypot(r.car.x - yard.drop[0], r.car.z - yard.drop[1]) < 13 && Math.hypot(r.car.vx, r.car.vz) < 4) this.towUse('cekici_birak');
      return;
    }
    let best: Car | null = null, bd = Infinity;
    for (const c of this.broken) {
      if (!g.cars.includes(c)) continue;
      const d = Math.hypot(pl.x - c.x, pl.z - c.z);
      if (d < bd) { bd = d; best = c; }
    }
    r.target = best ? [best.x, best.z] : [yard.drop[0], yard.drop[1]];
    // Çekiciyle bozuk aracın yanına yanaşınca kanca kendiliğinden takılır.
    if (best && g.inCar === r.car && bd < 7) this.towUse(`cekilen_${this.broken.indexOf(best)}`);
  }


  /** Oyuncu otobüsçü olmasa da hat çalışır: durak yolcuları + NPC otobüsleri. */
  private updateAmbient(dt: number) {
    this.tick += dt;
    const g = this.g, pl = g.pl;
    const tickNow = this.tick > 0.4;
    if (tickNow) this.tick = 0;
    for (const st of this.stops) {
      const d = Math.hypot(st.x - pl.x, st.z - pl.z);
      if (tickNow) {
        st.t += 0.4;
        // Yolcu sayısı zamanla değişir: bazen durak boşalır.
        if (Math.random() < 0.05) st.waiting = stopQueue(Math.random);
        // Yakındaki durakta bekleyen NPC'ler görünür (uzakta kaldırılır: CPU).
        if (d > 200) { for (const p of st.peds) g.removePed(p); st.peds.length = 0; }
        while (st.peds.length < st.waiting && st.peds.length < STOP_MAX) {
          if (d > 200) break;
          // Yolcular barınak içinde, kaldırımda bekler; yola taşmaz.
          const along = rand(-1.3, 1.3), out = rand(0.1, 0.45);
          const px = st.x + st.tx * along - st.nx * out, pz = st.z + st.tz * along - st.nz * out;
          const p = g.spawnPed('civ', px, pz, { yaw: st.yaw + rand(-0.4, 0.4) });
          if (!p) break;
          p.state = 'idle';
          st.peds.push(p);
        }
        // Fazla bekleyen: yakında görünüyorsa ANİDEN SİLİNMEZ, sakine döner (rutini sürer).
        while (st.peds.length > st.waiting) {
          const p = st.peds.pop();
          if (!p) break;
          const near = Math.hypot(p.x - pl.x, p.z - pl.z) < 45;
          if (near) g.adoptPed(p);
          else g.removePed(p);
        }
      }
    }
    // ---- NPC otobüsleri: durak sırasıyla sefer yapar; durur, indirir/bindirir.
    for (let i = this.buses.length - 1; i >= 0; i--) {
      const u = this.buses[i], b = u.car;
      if (!g.cars.includes(b) || b.dead) { this.buses.splice(i, 1); continue; }
      if (!this.stops.length) continue;
      if (u.stopI < 0 || u.stopI >= this.stops.length) u.stopI = 0;
      const st = this.stops[u.stopI];
      b.mode = 'bus'; b.driver = 'ai';
      if (u.dwell > 0) {
        u.dwell -= dt;
        b.dwell = u.dwell;
        b.dest = { x: st.road[0], z: st.road[1] };
        if (u.dwell <= 0) {
          b.dwell = 0;
          u.stopI = (u.stopI + 1) % this.stops.length;
          b.busStop = u.stopI;
          const nx2 = this.stops[u.stopI];
          b.dest = { x: nx2.road[0], z: nx2.road[1] };
        }
        continue;
      }
      b.dwell = 0;
      b.dest = { x: st.road[0], z: st.road[1] };
      const dStop = Math.hypot(b.x - st.road[0], b.z - st.road[1]);
      const sp = Math.hypot(b.vx, b.vz);
      if (dStop < 9 && sp < 2.2) {
        if (st.waiting > 0 || u.onboard > 0) {
          const ex = busExchange(u.onboard, st.waiting, BUS_CAP, Math.random);
          u.onboard = ex.onboard;
          st.waiting = Math.max(0, st.waiting - ex.board);
          if (ex.alight) this.alightFrom(b, ex.alight);
          if (ex.board) this.boardFrom(st, ex.board, b);
        }
        u.dwell = Math.hypot(b.x - pl.x, b.z - pl.z) < 300 ? 5.0 : 1.4;
        b.dwell = u.dwell;
      }
    }
    // Hat her zaman işler: en fazla 3 otobüs, farklı renklerde, sırayla duraklara uğrar.
    const BUS_COLORS = [0x2a5aa8, 0xc23a3a, 0x2f8a5a, 0xd4a017];
    if (this.buses.length < 3 && this.stops.length >= 2 && Math.random() < dt * 0.25) {
      const si = Math.floor(Math.random() * this.stops.length);
      const st = this.stops[si];
      if (Math.hypot(st.road[0] - pl.x, st.road[1] - pl.z) < 290 && !g.cars.some((c) => Math.hypot(c.x - st.road[0], c.z - st.road[1]) < 22)) {
        const b = g.spawnCar('bus', BUS_COLORS[this.buses.length % BUS_COLORS.length], st.road[0], st.road[1], st.dirYaw, 'ai', 'bus', false);
        b.vx = Math.sin(st.dirYaw) * 4; b.vz = Math.cos(st.dirYaw) * 4;
        const nextI = (si + 1) % this.stops.length;
        const nx2 = this.stops[nextI];
        b.dest = { x: nx2.road[0], z: nx2.road[1] };
        b.busStop = nextI;
        this.buses.push({ car: b, onboard: 3 + Math.floor(Math.random() * 4), stopI: nextI, dwell: 0 });
      }
    }
    // Durak bekçisi: yakındaki durakta tahmini varış süresini ara sıra bildir.
    if (tickNow) for (const st of this.stops) {
      const d = Math.hypot(st.x - pl.x, st.z - pl.z);
      if (d > 10) continue;
      st.noticeT = Math.max(0, (st.noticeT ?? 0) - 0.4);
      if (st.noticeT <= 0) {
        st.noticeT = 12;
        g.toast(`Durak · ${st.waiting} yolcu · otobüs ~${this.busEta(st)} sn`);
      }
    }
  }

  /** Durağa en yakın otobüsün tahmini varış süresi (saniye). */
  busEta(st: { x: number; z: number }): number {
    let best = 1e9;
    const pp = this.run?.id === 'bus' && this.run.car ? [this.run.car] : [];
    for (const b of [...this.buses.map((u) => u.car), ...pp]) {
      const d = Math.hypot(b.x - st.x, b.z - st.z);
      const sp = Math.hypot(b.vx, b.vz);
      best = Math.min(best, d / Math.max(5, sp));
    }
    if (!this.buses.length || best === 1e9) return 60;
    return Math.max(8, Math.min(240, Math.round(best)));
  }

  /** Durak listesi (telefon/teşhis için). */
  stopList() { return this.stops.map((s, i) => ({ i, x: s.x, z: s.z, waiting: s.waiting, eta: this.busEta(s) })); }

  // ---------------------------------------------------------------- ana güncelleme
  update(dt: number) {
    this.updateAmbient(dt);
    this.updateReturns(dt);
    this.updateRiders();
    this.updateWalkers(dt);
    const r = this.run;
    if (!r) return;
    if (r.id === 'taxi') this.updateTaxi(dt);
    else if (r.id === 'pizza') this.updatePizza(dt);
    else if (r.id === 'bus') this.updateBusJob(dt);
    else if (r.id === 'cargo') this.updateCargo(dt);
    else if (r.id === 'garbage') this.updateGarbage();
    else if (r.id === 'tow') this.updateTow();
    else this.updateHeist(dt);
    // Görev/etkinlik sürerken HUD'daki görev adı onlarda kalır (çakışmaz).
    if (!this.g.mActive && !this.g.side) this.g.hud.mission = JOBS.find((j) => j.id === r.id)!.name;
  }

  dispose() {
    for (const st of this.stops) for (const p of st.peds) this.g.removePed(p);
    for (const w of this.walkers) this.g.removePed(w.p);
    this.walkers.length = 0;
    for (const m of this.mats) m.dispose();
    this.matCache.clear();
    this.g.scene.remove(this.group);
  }
}

function distance(a: [number, number], b: [number, number]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
