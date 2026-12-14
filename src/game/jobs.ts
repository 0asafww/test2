// Meslek sistemi: taksicilik, pizza dağıtımı, otobüs şoförlüğü ve soygun.
//
// Kural: her meslek telefonda "Mesaiye başla" ile başlar, haritada işaretlenen
// mantıklı bir hedefe yönlendirir, iş bitince para + tecrübe verir. Meslek
// seviyesi kalıcıdır (localStorage) ve kazancı büyütür. Otobüs sistemi oyuncu
// o mesleği yapmasa da çalışır: durakta bekleyen NPC'ler ve hat boyunca giden
// NPC otobüsü her zaman güncellenir.
import * as THREE from 'three';
import type { Game } from './Game';
import { WM, cityRoadside } from './worldmap';
import { groundHeight, rand, clamp } from './physics';
import { propGeo, propMaterial } from './streetprops';
import type { Car, Ped } from './types';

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
interface Depot extends Site { loot: Loot[]; group: THREE.Group }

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

  /** Otobüs durakları (şehir içinde, yola bakar) ve bekleyen yolcular. */
  private stops: (Site & { waiting: number; peds: Ped[]; t: number; noticeT?: number })[] = [];
  private buses: Car[] = [];
  private pizzerias: (Site & { door: [number, number] })[] = [];
  private depots: Depot[] = [];
  private group = new THREE.Group();
  private mats: THREE.Material[] = [];
  /** Durak/yolcu güncellemesi her karede değil, 0.4 sn'de bir yapılır. */
  private tick = 0;

  constructor(private g: Game) {
    this.load();
    g.scene.add(this.group);
    this.buildStops();
    this.buildPizzerias();
    this.buildDepots();
    this.buildCargo();
    this.buildTowYard();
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
  private mat(color: number, rough = 0.85) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0.05 });
    this.mats.push(m);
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

  /** Duraklar: ana yollar üzerinde, kaldırım dışında; yolcular burada bekler. */
  private buildStops() {
    const nodes = WM.roads.nodes;
    const city = WM.roads.hubs[0];
    const cand = nodes
      .filter((n) => n.edges.length >= 2 && Math.hypot(n.x - city.x, n.z - city.z) < city.radius * 0.95)
      .map((n) => ({ n, d: Math.hypot(n.x - city.x, n.z - city.z) }))
      .sort((a, b) => a.d - b.d);
    for (const { n } of cand) {
      if (this.stops.length >= 12) break;
      if (this.stops.some((s) => Math.hypot(s.x - n.x, s.z - n.z) < 95)) continue;
      const e = WM.roads.edges[n.edges[0]];
      const dx = e.xs[e.xs.length - 1] - e.xs[0], dz = e.zs[e.zs.length - 1] - e.zs[0];
      const l = Math.hypot(dx, dz) || 1;
      const side = this.stops.length % 2 ? 1 : -1;
      const off = e.width * 0.5 + 2.6;
      const [x, z] = this.g.snapFree(n.x - (dz / l) * off * side, n.z + (dx / l) * off * side, 1.6);
      const y = groundHeight(x, z);
      if (y < 0.4) continue;
      // Durak: direk + tabela + bank (yolcular burada bekler).
      const yaw = Math.atan2(dx, dz);
      // Durak: direk + hat tabelası + camlı barınak + bank.
      this.box(0.16, 3.2, 0.16, x, y + 1.6, z, 0, 0x9aa4ae);
      this.box(2.6, 0.95, 0.1, x, y + 3.0, z, yaw, 0x1f4f8a);
      this.box(0.5, 0.5, 0.9, x + 0.9, y + 0.52, z, yaw, 0x2b3a4a);
      // barınak: çatı + arka cam + iki yan
      const bx = x - Math.sin(yaw) * 1.6, bz = z - Math.cos(yaw) * 1.6;
      this.box(3.4, 0.1, 1.8, bx, y + 2.55, bz, yaw, 0x2a3a4a);
      this.box(3.4, 1.3, 0.06, bx - Math.cos(yaw) * 0.85, y + 1.9, bz + Math.sin(yaw) * 0.85, yaw, 0x7fa8c8);
      this.box(3.2, 0.08, 0.5, bx, y + 0.48, bz, yaw, 0x8a6a44);
      this.g.col.addBox({ minX: x - 0.2, maxX: x + 0.2, minZ: z - 0.2, maxZ: z + 0.2, h: y + 3.4 });
      this.stops.push({ x, z, yaw, waiting: stopQueue(Math.random), peds: [], t: 0 });
    }
  }

  /** Pizza tabelası: kendi dokusu (sipariş alınan şubelerin cephesinde). */
  private pizzaSign() {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 128;
    const g2 = c.getContext('2d')!;
    g2.fillStyle = '#2a1208'; g2.fillRect(0, 0, 512, 128);
    g2.strokeStyle = '#ffb347'; g2.lineWidth = 7; g2.strokeRect(9, 9, 494, 110);
    g2.font = 'bold 62px system-ui, sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillStyle = '#ffd28a'; g2.fillText('PIZZA NAPOLI', 256, 66);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
    this.mats.push(m);
    return m;
  }

  /**
   * Pizza şubeleri: haritanın rastgele, mantıklı noktalarında (yol kenarı, düz
   * zemin). Bina yola bakar; kapıda E ile girilir, sipariş tezgahtan alınır.
   */
  private buildPizzerias() {
    const g = this.g;
    // Rastgele noktalar çakışabilir: 3 şube kurulana kadar denenir.
    for (let k = 0; k < 14 && this.pizzerias.length < 3; k++) {
      const [sx, sz] = cityRoadside(Math.floor(Math.random() * 900) + k * 37, 18 + Math.random() * 22, Math.random() < 0.5 ? 1 : -1);
      const hit = WM.roads.nearest(sx, sz, 60);
      if (!hit) continue;
      const e = WM.roads.edges[hit.edge];
      // Cephe yolu gösterir: bina, yolun gerisinde ve kapısı yola bakar.
      let ox = sx - hit.x, oz = sz - hit.z;
      const ol = Math.hypot(ox, oz);
      if (ol < 1) continue;
      ox /= ol; oz /= ol;
      const half = e.width * 0.5 + Math.max(1.8, 3.2);
      const W = 11, D = 8, H = 4.6;
      const [x, z] = g.snapFree(hit.x + ox * (half + 1.8 + D / 2), hit.z + oz * (half + 1.8 + D / 2), 3.2);
      const y = groundHeight(x, z);
      if (y < 0.5 || WM.map.slopeAt(x, z) > 0.18 || WM.map.isWater(x, z)) continue;
      if (this.pizzerias.some((p) => Math.hypot(p.x - x, p.z - z) < 90)) continue;
      // Yerel +z yolu gösterir: kapı cephesi yerel -z tarafında.
      const yaw = Math.atan2(-ox, -oz);
      const ca = Math.cos(yaw), sa = Math.sin(yaw);
      const P = (lx: number, lz: number): [number, number] => [x + lx * ca + lz * sa, z - lx * sa + lz * ca];
      // ---- gövde, çatı ve cephe
      this.box(W, H, D, x, y + H / 2, z, yaw, 0xf2e6d0);
      this.box(W + 0.5, 0.35, D + 0.5, x, y + H + 0.1, z, yaw, 0x8a3a28);
      const [fx0, fz0] = P(-0.4, -D / 2 - 0.06);
      this.box(7.0, 2.4, 0.14, fx0, y + 1.45, fz0, yaw, 0x2f3f4a);
      const [dx0, dz0] = P(3.9, -D / 2 - 0.1);
      this.box(1.7, 2.6, 0.16, dx0, y + 1.3, dz0, yaw, 0x1f2a30);
      this.box(1.5, 0.12, 0.16, dx0, y + 2.66, dz0, yaw, 0xffd28a);
      // tente: kırmızı-yeşil çizgili, kapının üstünde
      const [aw0, aw1] = P(0, -D / 2 - 0.9);
      this.box(8.6, 0.26, 2.0, aw0, y + 3.4, aw1, yaw, 0xc23a2a);
      const [sw0, sw1] = P(0, -D / 2 - 1.9);
      this.box(8.6, 0.16, 0.4, sw0, y + 3.3, sw1, yaw, 0x2f7a48);
      // ---- tabela (cephede, ışıklı)
      const [gx0, gz0] = P(0, -D / 2 - 0.14);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(7.4, 1.5), this.pizzaSign());
      sign.position.set(gx0, y + H - 0.55, gz0);
      sign.rotation.y = yaw;
      this.group.add(sign);
      // ---- fırın bacası ve çatı detayı
      const [ch0, ch1] = P(-4.2, 0.6);
      this.box(0.8, 2.4, 0.8, ch0, y + H + 1.2, ch1, yaw, 0x9aa0a6);
      const [cc0, cc1] = P(-4.2, 0.6);
      this.box(1.2, 0.22, 1.2, cc0, y + H + 2.4, cc1, yaw, 0x6a7078);
      // ---- dış oturma: iki masa, sandalye ve saksılar (yaya yolunda)
      for (const lx of [-3.2, 0.6]) {
        const [tx0, tz0] = P(lx, -D / 2 - 2.2);
        this.box(1.1, 0.08, 1.1, tx0, y + 0.76, tz0, yaw, 0x8a5a34);
        this.box(0.14, 0.74, 0.14, tx0, y + 0.37, tz0, yaw, 0x3a3a40);
        for (const [cx2, cz2] of [[-0.9, 0], [0.9, 0]]) {
          const [qx, qz] = P(lx + cx2, -D / 2 - 2.2 + cz2);
          this.box(0.5, 0.06, 0.5, qx, y + 0.44, qz, yaw, 0x9a6b3c);
          this.box(0.5, 0.5, 0.08, qx, y + 0.7, qz + 0.24, yaw, 0x9a6b3c);
        }
      }
      for (const lx of [-5.0, 4.6]) {
        const [px0, pz0] = P(lx, -D / 2 - 0.9);
        this.box(0.7, 1.0, 0.7, px0, y + 0.5, pz0, yaw, 0x2f6b3a);
      }
      // ---- çarpışma: gövde (döndürülmüş, üç daire) ve tente sütunları yok
      for (const off of [-3.6, 0, 3.6]) this.g.col.addCirc({ x: x + off * ca, z: z - off * sa, r: 3.8, h: y + H });
      // ---- kapı noktası: E ile içeri gir (menü/sipariş odası ayrı mekân)
      const [doorX, doorZ] = P(0.6, -D / 2 - 1.3);
      g.spots.push({ id: 'pizzeria', x: doorX, z: doorZ, r: 2.4, label: 'Pizza Napoli — içeri gir', color: '#ffb347', icon: '▣' });
      this.pizzerias.push({ x, z, yaw, door: [doorX, doorZ] });
    }
  }

  /** Soygun depoları: haritanın 6 ayrı yerinde, içine girilebilen açık cepheli yapı. */
  private buildDepots() {
    // Rastgele noktalar çakışabilir: 6 depo kurulana kadar denenir.
    for (let k = 0; k < 30 && this.depots.length < 6; k++) {
      // Depo: rastgele yol kenarı; eğimli/sulu yer reddedilir (mantıklı konum).
      const [sx, sz] = cityRoadside(Math.floor(Math.random() * 900) + k * 53, 22 + Math.random() * 16, Math.random() < 0.5 ? 1 : -1);
      const [x, z] = this.g.snapFree(sx, sz, 3);
      const y = groundHeight(x, z);
      if (y < 0.4) continue;
      if (WM.map.slopeAt(x, z) > 0.18 || WM.map.isWater(x, z)) continue;
      if (this.depots.some((d) => Math.hypot(d.x - x, d.z - z) < 150)) continue;
      if (this.pizzerias.some((p) => Math.hypot(p.x - x, p.z - z) < 45)) continue;
      const yaw = Math.atan2(-x, -z);
      const W = 11, D = 9, H = 3.6;
      const ca = Math.cos(yaw), sa = Math.sin(yaw);
      // Köşe yardımcısı: yerel (lx,lz) → dünya (kepenk yönüne göre döner).
      const P = (lx: number, lz: number) => [x + lx * ca + lz * sa, z - lx * sa + lz * ca] as [number, number];
      this.box(W, 0.12, D, x, y + 0.06, z, yaw, 0x55585c);
      // Arka duvar + iki yan duvar (ön açık: içeri yürüyerek girilir), çatı kirişleri.
      const walls: [number, number, number, number][] = [[W, 0.5, 0, -(D / 2)], [0.5, D, -(W / 2), 0], [0.5, D, W / 2, 0]];
      for (const [w, d, lx, lz] of walls) {
        const [wx, wz] = P(lx, lz);
        this.box(w, d === 0.5 ? H : H, d === 0.5 ? 0.5 : D, wx, y + H / 2, wz, yaw, 0x8a8f96);
        const hx = w / 2, hz = d === 0.5 ? 0.25 : d / 2;
        this.g.col.addBox({ minX: wx - Math.max(hx, 0.4), maxX: wx + Math.max(hx, 0.4), minZ: wz - Math.max(hz, 0.4), maxZ: wz + Math.max(hz, 0.4), h: y + H });
      }
      for (let i = 0; i < 5; i++) {
        const lx = -W / 2 + 1.6 + i * 2.1;
        const [bx, bz] = P(lx, -(D / 2) + 1.4);
        this.box(2.0, H, 0.3, bx, y + H / 2, bz, yaw, 0x5a6068);
      }
      for (let i = 0; i < 4; i++) {
        const lx = -W / 2 + 1.2 + i * 2.6;
        const [rx, rz] = P(lx, 0);
        this.box(W, 0.22, 0.3, rx, y + H, rz, yaw, 0x3f4348);
      }
      // Depo içi raflar: üzerinde çalınacak kutular.
      const loot: Loot[] = [];
      for (let i = 0; i < 5; i++) {
        const [sx, sz] = P(-W / 2 + 1.1 + i * 2.0, D / 2 - 1.5);
        this.box(1.7, 2.1, 0.8, sx, y + 1.05, sz, yaw, 0x4a4f55);
        const [cx2, cz2] = P(-W / 2 + 1.1 + i * 2.0, D / 2 - 2.3);
        const mesh = this.box(0.8, 0.8, 0.8, cx2, y + 0.5, cz2, yaw + i * 0.4, i % 2 ? 0xb08a4a : 0x8a6a3a);
        // Ganimet fiyatı rastgele: ucuz kutu da var, çok pahalı kasa da.
        loot.push({ mesh, x: cx2, z: cz2, price: 45 + Math.floor(Math.random() * 1255), taken: false });
      }
      const group = new THREE.Group();
      this.group.add(group);
      this.depots.push({ x, z, yaw, loot, group });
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

  /** Mesaiyi bitir (iptal). Kazanılmamış ganimet kaybolur. */
  stop(reason = 'Mesai bitti') {
    if (!this.active || !this.run) return;
    const r = this.run;
    if (r.car && this.g.inCar === r.car) { /* araçta kalabilir */ }
    if (r.car && r.id !== 'heist') { r.car.keep = false; }
    for (const p of r.watch) this.g.removePed(p);
    if (r.ped) this.g.removePed(r.ped);
    if (r.depot) for (const l of r.depot.loot) if (l.taken) l.mesh.visible = false;
    // Kargo/çöp/çekici kalıntıları: noktalar, koliler, poşetler, çekilen araç.
    this.clearExtra();
    this.clearTrash();
    this.clearBroken();
    this.holdBox(false);
    if (this.towed) { if (this.g.cars.includes(this.towed)) this.g.removeCar(this.towed); this.towed = null; }
    this.piles.length = 0; this.drops.length = 0;
    this.g.toast(reason);
    this.active = null; this.run = null;
    this.g.hud.objective = ''; this.g.hud.progress = ''; this.g.hud.timer = -1; this.g.hud.mission = 'Serbest Dolaşım';
    this.g.markers = [];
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
    const pl = this.g.pl;
    const [x, z] = this.g.snapFree(pl.x + Math.sin(pl.yaw) * 7, pl.z + Math.cos(pl.yaw) * 7, 2.2);
    this.taxiAt = [x, z];
    const car = this.g.spawnCar('taxi', 0xf0b020, x, z, pl.yaw, 'none', 'idle', true);
    if (this.run) { this.run.car = car; this.run.target = [x, z]; }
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
        if (r.ped) { g.removePed(r.ped); r.ped = null; }
        r.phase = 2; r.timer = rand(3, 8);
        r.tip = Math.round(r.timer * 4 * levelMult(this.level('taxi')));
        g.toast(`Yolcu bindi · bahşiş $${r.tip} · ${r.timer.toFixed(1)} sn bekliyor`);
      }
      return;
    }
    if (r.phase === 2) {
      r.timer -= dt;
      g.hud.progress = `Yolcu ${Math.max(0, r.timer).toFixed(1)} sn sonra inecek`;
      if (r.timer > 0) return;
      r.phase = 3;
      r.target = this.pickTarget(180, 820);
      g.hud.progress = '';
      this.setObj('Yolcuyu adrese götür');
      return;
    }
    if (r.phase === 3) {
      if (d < 12 && Math.hypot(car.vx, car.vz) < 9) {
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
    // Müşteri adreste bekler (teslimde kaybolur).
    if (r.ped) this.g.removePed(r.ped);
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
        if (r.ped) { g.removePed(r.ped); r.ped = null; }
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
      p.state = 'walk';
      p.keep = true;   // binen yolcu, kalabalık temizliğinde silinmesin
      p.reachT = 0.9;
      this.walkers.push({ p, bus, away: false, t: 0 });
    }
  }
  private alightFrom(bus: Car, n: number) {
    const g = this.g;
    for (let i = 0; i < n; i++) {
      const a = rand(0, 6.283);
      const p = g.spawnPed('civ', bus.x + Math.cos(a) * 2.2, bus.z + Math.sin(a) * 2.2, { yaw: a });
      p.state = 'walk';
      this.walkers.push({ p, bus, away: true, t: 0 });
    }
  }
  private updateWalkers(dt: number) {
    const g = this.g;
    for (let i = this.walkers.length - 1; i >= 0; i--) {
      const w = this.walkers[i];
      if (!g.peds.includes(w.p)) { this.walkers.splice(i, 1); continue; }
      w.t += dt;
      const dx = w.p.x - w.bus.x, dz = w.p.z - w.bus.z;
      const d = Math.hypot(dx, dz) || 1;
      const sp = 2.7 * dt;
      if (w.away) {
        // İnen yolcu otobüsten uzaklaşır; 17 m sonra kalabalığa karışır.
        w.p.x += (dx / d) * sp; w.p.z += (dz / d) * sp;
        w.p.yaw = Math.atan2(dx, dz);
        if (d > 17 || w.t > 9) { g.removePed(w.p); this.walkers.splice(i, 1); continue; }
      } else {
        // Binen yolcu kapıya yürür, kapıda UZANIR, sonra biner (binmiş sayılır).
        if (d > 2.6) { w.p.x -= (dx / d) * sp; w.p.z -= (dz / d) * sp; }
        else w.p.reachT = Math.max(w.p.reachT ?? 0, 0.05);
        w.p.yaw = Math.atan2(-dx, -dz);
        if ((d < 2.6 && (w.p.reachT ?? 0) <= 0 && w.t > 1.2) || d < 1.2 || w.t > 9) { g.removePed(w.p); this.walkers.splice(i, 1); continue; }
      }
      w.p.y = groundHeight(w.p.x, w.p.z);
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
    const [x, z] = g.snapFree(st.x, st.z, 2.8);
    const bus = g.spawnCar('bus', 0x2a5aa8, x, z, st.yaw, 'none', 'idle', true);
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
    if (d < 18 && sp < 4 && r.stop >= 0) {
      const stop = this.stops[r.stop];
      if (stop) {
        const ex = busExchange(r.onboard, stop.waiting, BUS_CAP, Math.random);
        r.onboard = ex.onboard;
        stop.waiting = Math.max(0, stop.waiting - ex.board);
        // İnenler otobüsten uzağa yürür; binenler kapıya yürüyüp kaybolur.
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
    r.target = [st.x, st.z];
    // Tahmini varış süresi her durakta güncellenir (yol/uzaklık değişir).
    const px = this.g.inCar?.x ?? this.g.pl.x, pz = this.g.inCar?.z ?? this.g.pl.z;
    const sec = Math.round(Math.hypot(px - st.x, pz - st.z) / 9);
    this.setObj(`Durağa yanaş · ${r.stop + 1}/${this.stops.length} · tahmini ${Math.max(8, sec)} sn`);
  }

  // ---------------------------------------------------------------- soygun
  private startHeist() {
    const r = this.run!, g = this.g, pl = g.pl;
    let best = 0, bd = 1e9;
    this.depots.forEach((p, i) => { const d = Math.hypot(p.x - pl.x, p.z - pl.z); if (d < bd) { bd = d; best = i; } });
    const depot = this.depots[best];
    r.depot = depot; r.phase = 0; r.target = [depot.x, depot.z]; r.heat = 0;
    // Kamyonet: depo yakınında, ganimeti taşımak için.
    const [x, z] = g.snapFree(depot.x + Math.cos(depot.yaw) * 12, depot.z + Math.sin(depot.yaw) * 12, 2.6);
    r.car = g.spawnCar('van', 0x30363c, x, z, depot.yaw, 'none', 'idle', true);
    this.setObj('Soygun deposuna git');
    for (const l of depot.loot) { l.taken = false; l.mesh.visible = true; }
  }
  private updateHeist(dt: number) {
    const r = this.run!, g = this.g, pl = g.pl, depot = r.depot;
    if (!depot) { this.stop('Depo yok'); return; }
    const van = r.car;
    if (g.bustedT > 0 || pl.dead) { this.stop('Yakalandın — ganimet gitti'); return; }
    if (r.phase === 0) {
      if (Math.hypot(pl.x - depot.x, pl.z - depot.z) < 9) {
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
  private cargo: { x: number; z: number; yaw: number; van: [number, number] } | null = null;
  private towYard: { x: number; z: number; yaw: number } | null = null;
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

  /** Kargo deposu: parselin içine kurulur; rampa yola bakar. */
  private buildCargo() {
    const g = this.g;
    const par = this.depotParcel('cargo');
    if (!par) return;
    const W = 20, D = 13, H = 6, set = 2.6;
    const x = par.face.x + par.inward.x * (set + D / 2);
    const z = par.face.z + par.inward.z * (set + D / 2);
    const y = groundHeight(x, z);
    if (y < 0.5) return;
    const yaw = Math.atan2(-par.inward.x, -par.inward.z);
    const ca = Math.cos(yaw), sa = Math.sin(yaw);
    {
      const P = (lx: number, lz: number): [number, number] => [x + lx * ca + lz * sa, z - lx * sa + lz * ca];
      // ---- beton zemin, arka ve yan duvarlar (ön açık: içeri yürünür)
      this.box(W, 0.4, D, x, y + 0.2, z, yaw, 0x70767e);
      const [bw0, bw1] = P(0, D / 2 - 0.4);
      this.box(W, H, 0.8, bw0, y + H / 2, bw1, yaw, 0x8f959d);
      for (const sd of [-1, 1]) {
        const [sw0, sw1] = P(sd * (W / 2 - 0.4), 0);
        this.box(0.8, H, D, sw0, y + H / 2, sw1, yaw, 0x8f959d);
      }
      // ---- çatı, kepenk rulosu ve yükleme rampası
      this.box(W + 0.6, 0.3, D + 0.6, x, y + H, z, yaw, 0x6f767e);
      const [rr0, rr1] = P(0, -D / 2 + 0.2);
      this.box(W - 1.4, 1.0, 0.7, rr0, y + H - 0.55, rr1, yaw, 0x5a6068);
      const [dk0, dk1] = P(0, -D / 2 - 1.7);
      this.box(W - 2, 1.0, 2.8, dk0, y + 0.5, dk1, yaw, 0x9aa0a8);
      // ---- raflar (arkada) + ofis (sağ önde cam bölme)
      for (let i = 0; i < 4; i++) {
        const [sh0, sh1] = P(-W / 2 + 2.4 + i * 4.4, D / 2 - 2.2);
        this.box(3.8, 3.4, 0.9, sh0, y + 1.7, sh1, yaw, 0x4a5058);
      }
      const [of0, of1] = P(W / 2 - 3.4, -D / 2 + 3.4);
      this.box(3.8, 3.3, 3.4, of0, y + 1.65, of1, yaw, 0x3f4650);
      const [wd0, wd1] = P(W / 2 - 3.4, -D / 2 + 1.65);
      this.box(2.6, 1.6, 0.1, wd0, y + 2.2, wd1, yaw, 0x9fd8ff);
      // ---- forklift, paletler ve tavan floresanları (depo içi detay)
      const [fk0, fk1] = P(6.2, 2.6);
      this.box(1.7, 1.3, 2.8, fk0, y + 0.75, fk1, yaw, 0xd8a020);
      this.box(0.95, 0.95, 0.95, fk0, y + 1.75, fk1 - 0.6, yaw, 0x2a2f36);
      for (const sd of [-1, 1]) {
        const [w0, w1] = P(6.2 + sd * 0.72, 2.6);
        this.box(0.45, 0.5, 0.5, w0, y + 0.3, w1, yaw, 0x1a1d22);
      }
      for (let i = 0; i < 3; i++) {
        const [p0, p1] = P(-6.4 + i * 3.2, 4.2);
        this.box(2.0, 0.16, 1.3, p0, y + 0.26, p1, yaw, 0x9a7a4a);
        this.box(1.7, 0.42, 1.1, p0, y + 0.56, p1, yaw, 0xc8b48a);
      }
      for (let i = 0; i < 6; i++) {
        const [l0, l1] = P(-7 + i * 2.8, 0);
        this.box(2.0, 0.09, 0.5, l0, y + H - 0.12, l1, yaw, 0xfff4dc);
      }
      // ---- tabela (arka duvarda, cepheye bakar)
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.8), this.plate('NEON KARGO', '#141a24', '#7dd3fc'));
      const [sg0, sg1] = P(0, D / 2 - 0.92);
      sign.position.set(sg0, y + H - 1.5, sg1);
      sign.rotation.y = yaw + Math.PI;
      this.group.add(sign);
      // ---- çarpışma: yalnız duvarlar (ön açık kalır)
      const walls: [number, number, number, number][] = [[0, D / 2 - 0.4, W, 0.9], [-(W / 2 - 0.4), 0, 0.9, D], [W / 2 - 0.4, 0, 0.9, D]];
      for (const [lx, lz, w2, d2] of walls) {
        const [bx0, bz0] = P(lx, lz);
        const hx2 = Math.abs((w2 / 2) * ca) + Math.abs((d2 / 2) * sa) + 0.2;
        const hz2 = Math.abs((w2 / 2) * sa) + Math.abs((d2 / 2) * ca) + 0.2;
        g.col.addBox({ minX: bx0 - hx2, maxX: bx0 + hx2, minZ: bz0 - hz2, maxZ: bz0 + hz2, h: y + H });
      }
      const [vx, vz] = P(0, -D / 2 - 2.4);
      this.cargo = { x, z, yaw, van: [vx, vz] };
    }
  }

  /** Çekici garajı: ofis, kanopi, iki arızalı araç ve çekici tabelası. */
  private buildTowYard() {
    const g = this.g;
    const par = this.depotParcel('tow');
    if (!par) return;
    const W = 13, D = 10, H = 4.2, set = 2.2;
    const x = par.face.x + par.inward.x * (set + D / 2);
    const z = par.face.z + par.inward.z * (set + D / 2);
    const y = groundHeight(x, z);
    if (y < 0.5) return;
    const yaw = Math.atan2(-par.inward.x, -par.inward.z);
    {
      const ca = Math.cos(yaw), sa = Math.sin(yaw);
      const P = (lx: number, lz: number): [number, number] => [x + lx * ca + lz * sa, z - lx * sa + lz * ca];
      // ---- ofis (küçük bina, cam cephe) + garaj kanopisi
      const [of0, of1] = P(-3.2, 1.6);
      this.box(6.4, H, 5.2, of0, y + H / 2, of1, yaw, 0xd8d2c4);
      const [ofw0, ofw1] = P(-3.2, -1.05);
      this.box(4.6, 1.6, 0.1, ofw0, y + 2.2, ofw1, yaw, 0x2f4a5a);
      // kanopi: 4 direk + çatı (iki çekici yeri)
      for (const [px, pz] of [[2.6, -2.6], [2.6, 2.6], [7.4, -2.6], [7.4, 2.6]] as [number, number][]) {
        const [cx2, cz2] = P(px, pz);
        this.box(0.3, 4.0, 0.3, cx2, y + 2.0, cz2, yaw, 0x6a7078);
      }
      const [cn0, cn1] = P(5.0, 0);
      this.box(W / 2, 0.25, 7.2, cn0, y + 4.1, cn1, yaw, 0x7a828a);
      // ---- tabela + varil ve alet rafı
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.4), this.plate('ÇEKİCİ 7/24', '#1a1408', '#ffb347'));
      const [sg0, sg1] = P(-3.2, -1.12);
      sign.position.set(sg0, y + 3.35, sg1);
      sign.rotation.y = yaw;
      this.group.add(sign);
      for (const [bx, bz] of [[-5.6, -2.6], [-5.0, -3.4]] as [number, number][]) {
        const [ox2, oz2] = P(bx, bz);
        this.box(0.7, 0.9, 0.7, ox2, y + 0.45, oz2, yaw, 0x3f5a3a);
      }
      const [tl0, tl1] = P(6.4, 4.2);
      this.box(3.2, 1.6, 0.5, tl0, y + 0.8, tl1, yaw, 0x4a4a52);
      // ---- çarpışma: ofis gövdesi + kanopi direkleri
      const hx2 = Math.abs(3.2 * ca) + Math.abs(2.6 * sa), hz2 = Math.abs(3.2 * sa) + Math.abs(2.6 * ca);
      g.col.addBox({ minX: of0 - hx2, maxX: of0 + hx2, minZ: of1 - hz2, maxZ: of1 + hz2, h: y + 3.6 });
      this.towYard = { x, z, yaw };
      // Garajda park hâlinde bir çekici durur (mesai başında kullanılır).
      const [tx, tz] = P(5.0, 0);
      const truck = g.spawnCar('van', 0xd8a020, tx, tz, yaw + Math.PI / 2, 'none', 'idle', true);
      truck.keep = true;
    }
  }

  /** Kargo: kolileri belde taşı, kamyonetin arkasına yükle, adreslere bırak. */
  private startCargo() {
    const r = this.run!, g = this.g, c = this.cargo;
    if (!c) { this.stop('Kargo deposu yok'); return; }
    r.car = g.spawnCar('van', 0x2f6f9a, c.van[0], c.van[1], c.yaw + Math.PI / 2, 'none', 'idle', true);
    this.piles = [];
    const ca = Math.cos(c.yaw), sa = Math.sin(c.yaw);
    for (let i = 0; i < 8; i++) {
      const lx = -7.2 + (i % 4) * 4.0, lz = i < 4 ? -1.4 : 1.6;
      const px = c.x + lx * ca + lz * sa, pz = c.z - lx * sa + lz * ca;
      const py = groundHeight(px, pz) + 0.4;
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
    const r = this.run!, g = this.g, pl = g.pl;
    this.clearTrash();
    const [x, z] = g.snapFree(pl.x + Math.sin(pl.yaw) * 7, pl.z + Math.cos(pl.yaw) * 7, 2.6);
    r.car = g.spawnCar('van', 0x71834a, x, z, pl.yaw, 'none', 'idle', true);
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
    r.phase = 0; r.done = 0; r.goal = this.trash.length; r.target = [x, z];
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
    const r = this.run!, g = this.g, pl = g.pl, yard = this.towYard;
    if (!yard) { this.stop('Çekici garajı yok'); return; }
    const [x, z] = g.snapFree(pl.x + Math.sin(pl.yaw) * 7, pl.z + Math.cos(pl.yaw) * 7, 2.4);
    r.car = g.spawnCar('van', 0xd8a020, x, z, pl.yaw, 'none', 'idle', true);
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
    this.addSpot('cekici_birak', yard.x, yard.z, 'Garaja bırak (E)', '#ffd28a', '▤', 6.0);
    r.phase = 0; r.done = 0; r.goal = 3; r.target = [x, z];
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
      r.target = [yard.x, yard.z];
      const t = this.towed;
      if (!g.cars.includes(t)) { this.towed = null; return; }
      // Çekilen araç çekicinin arkasında kalır (kanca).
      const bx = r.car.x - Math.sin(r.car.yaw) * 6.4;
      const bz = r.car.z - Math.cos(r.car.yaw) * 6.4;
      t.x = bx; t.z = bz; t.y = groundHeight(bx, bz);
      t.yaw = r.car.yaw;
      t.vx = 0; t.vz = 0;
      if (Math.hypot(r.car.x - yard.x, r.car.z - yard.z) < 12 && Math.hypot(r.car.vx, r.car.vz) < 4) this.towUse('cekici_birak');
      return;
    }
    let best: Car | null = null, bd = Infinity;
    for (const c of this.broken) {
      if (!g.cars.includes(c)) continue;
      const d = Math.hypot(pl.x - c.x, pl.z - c.z);
      if (d < bd) { bd = d; best = c; }
    }
    r.target = best ? [best.x, best.z] : [yard.x, yard.z];
    // Çekiciyle bozuk aracın yanına yanaşınca kanca kendiliğinden takılır.
    if (best && g.inCar === r.car && bd < 7) this.towUse(`cekilen_${this.broken.indexOf(best)}`);
  }


  /** Oyuncu otobüsçü olmasa da hat çalışır: durak yolcuları + NPC otobüsü. */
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
          const p = g.spawnPed('civ', st.x + rand(-1.6, 1.6), st.z + rand(-1.6, 1.6), { yaw: st.yaw + Math.PI / 2 });
          p.state = 'idle';
          st.peds.push(p);
        }
        // Fazla bekleyen: yakında görünüyorsa ANİDEN SİLİNMEZ (eski hata: binen
        // yolcularla birlikte duraktaki NPC'ler bir anda kayboluyordu). Yürüyerek
        // uzaklaşır; yalnız oyuncudan uzaktakiler kaldırılır.
        while (st.peds.length > st.waiting) {
          const p = st.peds.pop();
          if (!p) break;
          const near = Math.hypot(p.x - pl.x, p.z - pl.z) < 45;
          if (near) { p.state = 'walk'; p.fear = 0; p.lkx = p.x + rand(-12, 12); p.lkz = p.z + rand(-12, 12); }
          else g.removePed(p);
        }
      }
    }
    // NPC otobüsü: hat boyunca kendi gider; durakta inen/binen sayılır.
    for (let i = this.buses.length - 1; i >= 0; i--) {
      const b = this.buses[i];
      if (!g.cars.includes(b) || b.dead) { this.buses.splice(i, 1); continue; }
      if (Math.hypot(b.x - pl.x, b.z - pl.z) > 320) continue;
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 3) continue;
      for (const st of this.stops) {
        if (Math.hypot(b.x - st.x, b.z - st.z) > 16) continue;
        if (st.t < 3) continue;
        st.t = 0;
        const ex = busExchange(0, st.waiting, BUS_CAP, Math.random);
        st.waiting = Math.max(0, st.waiting - ex.board);
        // NPC otobüsü de yolcu alır/indirir: binen kapıya yürür, inen uzaklaşır.
        if (ex.board) this.boardFrom(st, ex.board, b);
        if (Math.random() < 0.5) this.alightFrom(b, 1 + Math.floor(Math.random() * 2));
      }
    }
    // Hat her zaman işler: aynı anda 3 otobüs, farklı renklerde. Oyuncu uzaktayken de
    // trafik yapay zekâsı sürer; durakta bekleme hesabı yalnız 320 m içinde yapılır.
    const BUS_COLORS = [0x2a5aa8, 0xc23a3a, 0x2f8a5a, 0xd4a017];
    if (this.buses.length < 3 && this.stops.length && Math.random() < dt * 0.12) {
      const st = this.stops[Math.floor(Math.random() * this.stops.length)];
      if (Math.hypot(st.x - pl.x, st.z - pl.z) < 300) {
        const b = g.spawnCar('bus', BUS_COLORS[this.buses.length % BUS_COLORS.length], st.x, st.z, st.yaw, 'ai', 'traffic', false);
        this.buses.push(b);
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
    for (const b of this.buses) {
      const d = Math.hypot(b.x - st.x, b.z - st.z);
      const sp = Math.hypot(b.vx, b.vz);
      best = Math.min(best, d / Math.max(5, sp) + (sp < 1.5 ? 10 : 0));
    }
    if (!this.buses.length || best === 1e9) return 60;
    return Math.max(8, Math.min(240, Math.round(best)));
  }

  /** Durak listesi (telefon/teşhis için). */
  stopList() { return this.stops.map((s, i) => ({ i, x: s.x, z: s.z, waiting: s.waiting, eta: this.busEta(s) })); }

  // ---------------------------------------------------------------- ana güncelleme
  update(dt: number) {
    this.updateAmbient(dt);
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
    this.g.scene.remove(this.group);
  }
}

function distance(a: [number, number], b: [number, number]) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
