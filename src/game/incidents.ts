import * as THREE from 'three';
import type { Game } from './Game';
import type { Car, DutyKind, Ped } from './types';
import { ROADS } from './roadgraph';
import { groundHeight } from './physics';
import { dutyCenter, type DutyCenter } from './life';
import { nearestSite } from './sitemap';

// Hortum uçları: her ecza için yeni vektör ayrılmaz (kare başına GC baskısı olmasın).
const _nozzle = new THREE.Vector3(), _target = new THREE.Vector3();

export type IncidentKind = 'police' | 'ambulance' | 'taxi' | 'fire' | 'fuel';
export interface Incident {
  id: number; kind: IncidentKind; label: string; status: 'yolda' | 'olay yerinde' | 'bitti' | 'iptal';
  x: number; z: number; car: Car | null; t: number; stage: number; crew: number[]; fireId?: number;
  tgt?: number | 'pl' | null; w?: number; idle?: number; ret?: boolean; rt?: number; called?: boolean; hostile?: boolean; calm?: number;
  stretcher?: THREE.Group; carryT?: number; bodyId?: number; suspect?: number; cuffT?: number;
  /** Ekibin kendi merkezi (nöbet yeri + otopark): iş bitince buraya dönülür. */
  home?: DutyCenter | null;
}
export interface IncidentView { id: number; label: string; status: string; eta: number }

/** Ortak olay yöneticisi: telefondan gelen çağrı -> gerçek araç + ekip, olay yerinde davranış, ayrılış. */
export class IncidentManager {
  list: Incident[] = [];
  private nid = 1;
  /** İptal edilen çağrıların merkezine dönen araçları. */
  private returns: { car: Car; x: number; z: number; t: number }[] = [];
  constructor(private g: Game) {}

  // ------------------------------------------------------------ görevli nöbeti
  /** Polis, sağlık görevlisi ve itfaiye kendi merkezlerinde nöbette bekler. */
  initDuty() {
    const g = this.g;
    for (const kind of ['police', 'med', 'fire'] as DutyKind[]) {
      const c = dutyCenter(kind, g.spots, g.pl.x, g.pl.z);
      if (c) this.ensureDuty(c, 2);
    }
  }
  private centerFor(kind: IncidentKind, x: number, z: number): DutyCenter | null {
    if (kind !== 'police' && kind !== 'ambulance' && kind !== 'fire') return null;
    const dk: DutyKind = kind === 'police' ? 'police' : kind === 'ambulance' ? 'med' : 'fire';
    return dutyCenter(dk, this.g.spots, x, z);
  }
  /** Merkezdeki görevli sayısı (mesaideki ekip dahil) en az `want` olsun. */
  private dutyAt(c: DutyCenter) {
    return this.g.peds.filter((p) => p.duty && p.duty.kind === c.kind && p.state !== 'dead' && Math.hypot(p.duty.x - c.x, p.duty.z - c.z) < 45);
  }
  private busyIds() {
    const out = new Set<number>();
    for (const i of this.list) if (i.status === 'yolda' || i.status === 'olay yerinde') for (const id of i.crew) out.add(id);
    return out;
  }
  private spawnDutyAt(c: DutyCenter, idx: number): Ped | null {
    const g = this.g, st = c.stands[idx % c.stands.length];
    const p = g.spawnPed(c.ped, st[0], st[1], { keep: true, name: c.name, yaw: c.yaw });
    if (!p) return null;
    p.state = 'idle'; p.hostile = false; p.script = undefined;
    p.duty = { kind: c.kind, x: p.x, z: p.z, yaw: p.yaw };
    return p;
  }
  private ensureDuty(c: DutyCenter, want: number) {
    const have = this.dutyAt(c).length;
    for (let k = have; k < want; k++) this.spawnDutyAt(c, k);
  }
  private freeDuty(c: DutyCenter): Ped[] {
    const busy = this.busyIds();
    return this.dutyAt(c).filter((p) => !busy.has(p.id));
  }
  /** Çağrıya ekip atar: merkezdeki görevliler araca biner, listede kalır (model gizli). */
  private assignCrew(i: Incident, home: DutyCenter, car: Car) {
    this.ensureDuty(home, 2);
    const crew = this.freeDuty(home).slice(0, 2);
    for (let k = crew.length; k < 2; k++) { const p = this.spawnDutyAt(home, k + 4); if (p) crew.push(p); }
    for (const p of crew) {
      p.keep = true; p.hostile = false; p.script = undefined; p.state = 'idle'; p.vx = 0; p.vz = 0;
      p.model.group.visible = false; p.gearOn = false;
      p.x = car.x; p.z = car.z; p.y = groundHeight(car.x, car.z);
      i.crew.push(p.id);
    }
  }
  private crewPeds(ids: number[]): Ped[] {
    const out: Ped[] = [];
    for (const id of ids) { const p = this.g.peds.find((q) => q.id === id); if (p) out.push(p); }
    return out;
  }
  private hideCrew(ids: number[], c: Car) {
    for (const p of this.crewPeds(ids)) {
      if (p.state === 'dead') continue;
      p.model.group.visible = false; p.gearOn = false;
      p.x = c.x; p.z = c.z; p.y = groundHeight(c.x, c.z); p.vx = 0; p.vz = 0;
    }
  }
  private parkCar(c: Car | null) {
    if (!c || !this.g.cars.includes(c) || this.g.inCar === c) return;
    c.driver = 'none'; c.mode = 'idle'; c.dest = undefined; c.keep = false; c.hand = true; c.vx = 0; c.vz = 0;
  }
  /** Ekibi merkezdeki nöbet yerine yerleştirir (silinmez; göreve döner). */
  private dutyBack(crew: Ped[], home: DutyCenter) {
    const g = this.g;
    let k = 0;
    for (const p of crew) {
      if (p.state === 'dead') continue;
      const st = home.stands[k++ % home.stands.length];
      const [x, z] = g.snapFree(st[0], st[1], 0.8);
      p.x = x; p.z = z; p.y = groundHeight(x, z); p.vx = 0; p.vz = 0;
      p.state = 'idle'; p.hostile = false; p.script = undefined; p.keep = true;
      p.model.group.visible = true; p.gearOn = undefined;
      p.duty = { kind: home.kind, x, z, yaw: p.yaw };
    }
  }

  views(): IncidentView[] {
    return this.list.filter((i) => i.status !== 'bitti' && i.status !== 'iptal').slice(-4).map((i) => ({
      id: i.id, label: i.label, status: i.status, eta: i.car && i.status === 'yolda' ? Math.max(1, Math.round(Math.hypot(i.car.x - i.x, i.car.z - i.z) / 20)) : 0,
    }));
  }

  /** Aktif aynı tür çağrı var mı? */
  active(kind: IncidentKind) { return this.list.some((i) => i.kind === kind && (i.status === 'yolda' || i.status === 'olay yerinde')); }

  call(kind: IncidentKind, at?: { x: number; z: number }): string {
    const g = this.g, pl = at ?? g.player;
    if (g.pl.dead && !at) return 'Şu an arama yapamazsın.';
    if (kind === 'fire') {
      const f = g.fires.nearest(pl.x, pl.z, 420); if (!f) return 'Yakında bildirilecek bir yangın yok.';
      if (this.list.some((q) => q.kind === 'fire' && q.fireId === f.id && (q.status === 'yolda' || q.status === 'olay yerinde'))) return 'İtfaiye zaten yolda.';
      f.reported = true; return this.dispatchFire(f.x, f.z, f.id);
    }
    if (kind === 'fuel') {
      // Yol yardımı: benzinliğe gidemeyecek durumdaysan gerekli — bizzat geldiğinde dolar.
      if (!g.inCar) return 'Yol yardımı için araçta olmalısın.';
      if ((g.inCar.fuel ?? 1) > 0.95) return 'Depo zaten dolu.';
    }
    if (this.list.some((q) => q.kind === kind && (q.status === 'yolda' || q.status === 'olay yerinde') && Math.hypot(q.x - pl.x, q.z - pl.z) < 40)) return 'Ekip zaten yolda.';
    const home = this.centerFor(kind, pl.x, pl.z);
    const siteId = kind === 'ambulance' ? 'hospital' : kind === 'police' ? 'police' : 'firestation';
    const site = nearestSite(siteId, pl.x, pl.z);
    const bay = site?.bays[0];
    let sx = bay ? bay.x : home ? home.park[0] : pl.x + 120, sz = bay ? bay.z : home ? home.park[1] : pl.z;
    let syaw = bay ? bay.yaw : 0;
    const type: Car['type'] = kind === 'police' ? 'police' : kind === 'ambulance' ? 'ambulance' : kind === 'fuel' ? 'van' : 'taxi';
    let car: Car | null = null;
    if (kind === 'ambulance' || kind === 'police') {
      const ct = kind === 'ambulance' ? 'ambulance' : 'police';
      car = g.cars.find((c) => c.type === ct && c.mode === 'idle' && c.driver === 'none' && !c.dead && Math.hypot(c.x - sx, c.z - sz) < 30) ?? null;
      if (car) { car.keep = true; car.hand = false; car.vx = 0; car.vz = 0; }
    }
    if (kind === 'taxi') { sx = pl.x + (Math.random() < 0.5 ? -1 : 1) * 130; sz = pl.z + 40; syaw = 0; }
    if (!car) car = g.spawnCar(type, kind === 'taxi' ? 0xf2c230 : kind === 'police' ? 0x15151a : kind === 'fuel' ? 0xe8e8ec : 0xf4f6f8, sx, sz, syaw, 'ai', 'dispatch', true);
    const inc: Incident = { id: this.nid++, kind, label: kind === 'police' ? 'Polis' : kind === 'ambulance' ? 'Ambulans' : kind === 'fuel' ? 'Yol Yardımı' : 'Taksi', status: 'yolda', x: pl.x, z: pl.z, car, t: 0, stage: 0, crew: [], home };
    car.driver = 'ai'; car.mode = 'dispatch'; car.dest = { x: pl.x, z: pl.z }; car.keep = true;
    ROADS.place(car);
    if (home) this.assignCrew(inc, home, car);
    this.list.push(inc);
    return kind === 'police' ? 'Polis merkezden yola çıktı.' : kind === 'ambulance' ? 'Ambulans yola çıktı.' : kind === 'fuel' ? 'Yol yardımı yola çıktı (60 sn içinde benzin: -$60).' : 'Taksi yola çıktı.';
  }

  private dispatchFire(x: number, z: number, fireId: number): string {
    const g = this.g, home = dutyCenter('fire', g.spots, x, z);
    const site = nearestSite('firestation', x, z) ?? nearestSite('hospital', x, z);
    const bay = site?.bays[0];
    const sx = bay ? bay.x : home ? home.park[0] : x + 160, sz = bay ? bay.z : home ? home.park[1] : z;
    let car = g.cars.find((c) => c.type === 'firetruck' && c.mode === 'idle' && c.driver === 'none' && !c.dead && Math.hypot(c.x - sx, c.z - sz) < 30) ?? null;
    if (car) { car.keep = true; car.hand = false; car.vx = 0; car.vz = 0; }
    else car = g.spawnCar('firetruck', 0xd8262c, sx, sz, bay ? bay.yaw : 0, 'ai', 'dispatch', true);
    car.dest = { x, z }; car.driver = 'ai'; car.mode = 'dispatch'; car.keep = true;
    ROADS.place(car);
    const inc: Incident = { id: this.nid++, kind: 'fire', label: 'İtfaiye', status: 'yolda', x, z, car, t: 0, stage: 0, crew: [], fireId, home };
    if (home) this.assignCrew(inc, home, car);
    this.list.push(inc);
    return 'İtfaiye yola çıktı.';
  }

  cancel(id: number) {
    const i = this.list.find((q) => q.id === id); if (!i || i.status !== 'yolda') return;
    i.status = 'iptal';
    const c = i.car, home = i.home, g = this.g;
    if (home) {
      // Ekip merkezdeki nöbet yerine döner; araç otoparka geri gider.
      this.dutyBack(this.crewPeds(i.crew), home);
      i.crew = [];
      if (c && g.cars.includes(c) && !c.dead && g.inCar !== c) {
        c.dest = { x: home.park[0], z: home.park[1] }; c.driver = 'ai'; c.mode = 'dispatch'; c.keep = true; c.hand = false;
        ROADS.place(c);
        this.returns.push({ car: c, x: home.park[0], z: home.park[1], t: 0 });
      }
      return;
    }
    this.release(i);
  }

  private release(i: Incident) {
    const c = i.car; if (!c || c.dead) return;
    c.dest = undefined; c.mode = 'traffic'; c.driver = 'ai';
    ROADS.place(c);
    c.keep = false;
  }

  update(dt: number) {
    const g = this.g, pl = g.player;
    // İptal edilen çağrıların araçları merkez otoparkına döner.
    for (let k = this.returns.length - 1; k >= 0; k--) {
      const r = this.returns[k], c = r.car;
      r.t += dt;
      if (!c || c.dead || !g.cars.includes(c)) { this.returns.splice(k, 1); continue; }
      if (Math.hypot(c.x - r.x, c.z - r.z) < 16 || r.t > 120) { this.parkCar(c); this.returns.splice(k, 1); }
    }
    for (const i of this.list) {
      if (i.status === 'bitti' || i.status === 'iptal') continue;
      const c = i.car;
      if (!c || c.dead || !g.cars.includes(c)) { i.status = 'iptal'; continue; }
      i.t += dt;
      if (i.status === 'yolda') {
        if (i.kind === 'taxi') { c.dest = { x: pl.x, z: pl.z }; }
        // Ekip araçtadır: listede kalır, model gizli; araçla olay yerine gider.
        if (i.crew.length) this.hideCrew(i.crew, c);
        const d = Math.hypot(c.x - (c.dest?.x ?? i.x), c.z - (c.dest?.z ?? i.z));
        if (d < 17 || i.t > 150) {
          if (i.t > 150 && d >= 17) { c.x = (c.dest?.x ?? i.x) - 10; c.z = (c.dest?.z ?? i.z); }
          i.x = c.dest?.x ?? pl.x; i.z = c.dest?.z ?? pl.z;
          i.status = 'olay yerinde'; i.t = 0; c.driver = 'none'; c.mode = 'idle'; c.dest = undefined; c.keep = true; c.vx = 0; c.vz = 0; c.hand = true;
          this.arrive(i, c);
        }
      } else if (i.status === 'olay yerinde') {
        this.onScene(i, c, dt);
      }
    }
    if (this.list.length > 20) this.list = this.list.filter((i) => i.status === 'yolda' || i.status === 'olay yerinde');
  }

  private crewOf(i: Incident): Ped[] { return i.crew.map((id) => this.g.peds.find((q) => q.id === id)).filter((p): p is Ped => !!p); }
  private script(p: Ped, x: number, z: number, pose: 'cower' | 'phone' | 'aim' | 'none', r = 1.4, spd = 3.8, face?: number) {
    const o = p.script; if (o && Math.hypot(o.x - x, o.z - z) < 0.05 && o.pose === pose) { o.face = face; return; }
    p.script = { x, z, spd, r, pose, face, arrived: false };
  }
  private bodiesNear(x: number, z: number, r: number) {
    return this.g.peds.filter((p) => p.state === 'dead' && p.kind !== 'cop' && Math.hypot(p.x - x, p.z - z) < r).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  }

  /** Sedye: tekerlekli şasi + beyaz örtü; ceset örtünün altında taşınır. */
  private makeStretcher(x: number, z: number): THREE.Group {
    const g = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0xc3ccd2, metalness: 0.65, roughness: 0.35 });
    const sheet = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.85 });
    const bed = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.1, 1.95), sheet);
    bed.position.y = 0.66; bed.castShadow = true; g.add(bed);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.08, 2.2), steel);
    bar.position.y = 0.52; g.add(bar);
    const wheelG = new THREE.CylinderGeometry(0.1, 0.1, 0.07, 8).rotateZ(Math.PI / 2);
    const tyre = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.9 });
    for (const sx of [-1, 1]) for (const sz of [-0.78, 0.78]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.44, 6), steel);
      leg.position.set(sx * 0.38, 0.3, sz); g.add(leg);
      const wheel = new THREE.Mesh(wheelG, tyre); wheel.position.set(sx * 0.44, 0.1, sz); g.add(wheel);
    }
    for (const sx of [-0.46, 0.46]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.1, 2.2), steel);
      rail.position.set(sx, 0.82, 0); g.add(rail);
    }
    g.position.set(x, groundHeight(x, z) + 0.02, z);
    g.userData.sx = x; g.userData.sz = z;
    this.g.scene.add(g);
    return g;
  }

  private clearStretcher(i: Incident) {
    const s = i.stretcher; if (!s) return;
    this.g.scene.remove(s);
    s.traverse((o) => { const m = o as THREE.Mesh; if (!m.isMesh) return; m.geometry.dispose(); (m.material as THREE.Material).dispose(); });
    i.stretcher = undefined; i.carryT = 0;
  }
  private startReturn(i: Incident, c: Car) {
    i.ret = true; i.rt = 0;
    for (const p of this.crewOf(i)) {
      p.hostile = false;
      if (p.state === 'dead') continue;
      p.script = undefined; p.state = 'idle'; p.vx = 0; p.vz = 0; p.keep = true;
      p.model.group.visible = false; p.gearOn = false;
      p.x = c.x; p.z = c.z; p.y = groundHeight(c.x, c.z);
    }
    // Görev aracı ve ekibi merkeze döner.
    const home = i.home;
    if (home && this.g.cars.includes(c) && !c.dead) {
      c.dest = { x: home.park[0], z: home.park[1] };
      c.driver = 'ai'; c.mode = 'dispatch'; c.keep = true; c.hand = false;
      ROADS.place(c);
    }
  }
  private finish(i: Incident, c: Car) {
    i.status = 'bitti';
    this.clearStretcher(i);
    const g = this.g, crew = this.crewPeds(i.crew), home = i.home;
    i.crew = [];
    if (i.kind === 'taxi') { for (const p of crew) g.adoptPed(p); g.removeCar(c); return; }
    if (home) {
      // Ekip merkezdeki nöbet yerine döner (silinmez); araç merkez otoparkında park eder.
      this.dutyBack(crew, home);
      if (c && g.cars.includes(c)) {
        if (g.inCar !== c && Math.hypot(c.x - home.park[0], c.z - home.park[1]) > 30) {
          const [px, pz] = g.snapFree(home.park[0], home.park[1], 2.4);
          c.x = px; c.z = pz; c.y = groundHeight(px, pz); c.yaw = home.yaw; c.vx = 0; c.vz = 0;
        }
        this.parkCar(c);
      }
      return;
    }
    for (const p of crew) g.adoptPed(p);
    this.release(i);
  }

  private arrive(i: Incident, c: Car) {
    const g = this.g;
    if (i.kind === 'taxi') { g.toast('Taksi geldi — bin ve sür (60 sn bekler)'); return; }
    if (i.kind === 'fuel') { g.toast('Yol yardımı geldi — depo dolduruluyor'); return; }
    const side = (k: number) => ({ x: c.x + Math.cos(c.yaw) * 2.6 * k, z: c.z - Math.sin(c.yaw) * 2.6 * k });
    const crew = this.crewOf(i);
    crew.forEach((p, n) => {
      if (p.state === 'dead') return;
      const a = side(n ? 1 : -1);
      p.x = a.x; p.z = a.z; p.y = groundHeight(a.x, a.z);
      p.state = 'idle'; p.hostile = false; p.script = undefined; p.vx = 0; p.vz = 0; p.keep = true;
      p.model.group.visible = true; p.gearOn = undefined;
    });
    if (!crew.length) { i.status = 'bitti'; this.parkCar(c); return; }
    i.tgt = undefined; i.w = 0; i.idle = 0;
    if (i.kind === 'fire') g.toast('İtfaiye olay yerinde — söndürüyor');
    else if (i.kind === 'police') {
      const bodies = this.bodiesNear(i.x, i.z, 60).length;
      if (g.stars > 0) g.toast('Polis olay yerinde — aranıyorsun!', 'danger');
      else g.toast(bodies ? `Polis olay yerini inceliyor (${bodies} ceset)` : 'Polis olay yerinde, tutanak tutuyor');
    } else g.toast('Ambulans olay yerinde');
  }

  private onScene(i: Incident, c: Car, dt: number) {
    const g = this.g, pl = g.player;
    const crew = this.crewOf(i).filter((p) => p.state !== 'dead');
    if (g.inCar === c) {
      // Oyuncu ekip aracını aldı: görev biter; ekip silinmez, merkezdeki nöbete döner.
      this.clearStretcher(i);
      if (i.kind === 'police' || i.kind === 'ambulance' || i.kind === 'fire') this.finish(i, c);
      else { i.status = 'bitti'; c.keep = false; }
      return;
    }
    if (i.kind === 'taxi') { if (i.t > 60) this.finish(i, c); return; }
    if (i.kind === 'fuel') {
      // Oyuncunun aracı yakındaysa depoyu doldur, ücreti al, git. Uzaktaysa bir süre bekle.
      const car = g.inCar;
      if (car && Math.hypot(car.x - c.x, car.z - c.z) < 15 && (car.fuel ?? 1) <= 0.95) {
        if (g.money < 60) { g.toast('Yol yardımı için $60 gerekli', 'danger'); this.startReturn(i, c); return; }
        car.fuel = 1; g.spend(60); g.toast('Depo dolduruldu · yol yardımı -$60', 'money');
        this.startReturn(i, c);
        return;
      }
      i.idle = (i.idle ?? 0) + dt;
      if (i.idle > 30) this.startReturn(i, c);
      return;
    }
    if (!crew.length) { this.finish(i, c); return; }   // ekip öldü: araç gider
    if (i.ret) {
      i.rt = (i.rt ?? 0) + dt;
      this.hideCrew(i.crew, c);
      const home = i.home;
      const d = home ? Math.hypot(c.x - home.park[0], c.z - home.park[1]) : 0;
      const ok = home ? d < 16 : crew.every((p) => p.script?.arrived);
      if (ok || i.rt > 120) this.finish(i, c);
      return;
    }
    const a = crew[0], b = crew[1] ?? crew[0];

    if (i.kind === 'ambulance') {
      // Sedye ambulansa doğru ilerler; ceset örtü altında, sedyeyle taşınır.
      if (i.stage >= 2 && i.stretcher) {
        const s = i.stretcher;
        const body = g.peds.find((q) => q.id === i.bodyId);
        if (!body) { this.clearStretcher(i); i.tgt = null; i.stage = 3; return; }
        i.carryT = (i.carryT ?? 0) + dt;
        const k = Math.min(1, i.carryT / 3);
        const e = k * k * (3 - 2 * k);
        const sx0 = s.userData.sx as number, sz0 = s.userData.sz as number;
        const tx = c.x - Math.sin(c.yaw) * (c.halfLen + 1.1), tz = c.z - Math.cos(c.yaw) * (c.halfLen + 1.1);
        const px = sx0 + (tx - sx0) * e, pz = sz0 + (tz - sz0) * e;
        s.position.set(px, groundHeight(px, pz) + 0.02, pz); s.rotation.y = c.yaw;
        this.script(a, px - 1.1, pz, 'cower', 1.2, 4.6, Math.atan2(px - a.x, pz - a.z));
        if (b !== a) this.script(b, px + 1.1, pz, 'cower', 1.2, 4.6, Math.atan2(px - b.x, pz - b.z));
        if (k >= 1) {
          g.removePed(body); this.clearStretcher(i);
          i.bodyId = undefined; i.tgt = null; i.stage = 3; i.w = 0;
          g.toast('Yaralı sedyeyle ambulansa alındı');
        }
        return;
      }
      if (i.tgt === undefined || i.tgt === null) {
        const body = this.bodiesNear(i.x, i.z, 55)[0];
        if (body) { i.tgt = body.id; i.w = 0; i.stage = 0; }
        else if (pl.hp < 100 && !pl.dead && Math.hypot(pl.x - c.x, pl.z - c.z) < 70) { i.tgt = 'pl'; i.w = 0; }
        else { i.idle = (i.idle ?? 0) + dt; if (i.idle > (i.stage ? 1.5 : 6)) this.startReturn(i, c); return; }
      }
      const t = i.tgt === 'pl' ? pl : g.peds.find((q) => q.id === i.tgt);
      if (!t || (i.tgt === 'pl' && pl.dead)) { i.tgt = null; return; }
      this.script(a, t.x - 0.9, t.z, 'cower', 1.3, 4.6, Math.atan2(t.x - a.x, t.z - a.z));
      if (b !== a) this.script(b, t.x + 0.9, t.z + 0.5, 'cower', 1.3, 4.6, Math.atan2(t.x - b.x, t.z - b.z));
      if (a.script?.arrived && (b === a || b.script?.arrived)) {
        i.w = (i.w ?? 0) + dt;
        if (i.w > (i.tgt === 'pl' ? 4 : 5)) {
          if (i.tgt === 'pl') { pl.hp = 100; const fee = Math.min(g.money, 100); g.spend(fee); g.toast(fee ? `Tedavi tamam · -$${fee}` : 'Tedavi tamam (ücretsiz)'); i.tgt = null; i.w = 0; i.stage = 1; }
          else {
            const body = t as Ped;
            i.bodyId = body.id;
            body.state = 'dead'; body.script = undefined; body.model.group.visible = false;
            i.stretcher = this.makeStretcher(body.x, body.z);
            i.carryT = 0; i.stage = 2; i.w = 0;
            g.toast('Sağlıkçılar sedyeyi açtı');
          }
        }
      } else i.w = 0;
      return;
    }

    if (i.kind === 'police') {
      if (g.stars > 0) {
        if (!i.hostile) {
          i.hostile = true; g.toast('Memurlar seni gördü!');
          for (const p of crew) { p.script = undefined; p.hostile = true; p.warned = false; p.state = g.stars >= 3 ? 'attack' : 'arrest'; p.lkx = pl.x; p.lkz = pl.z; }
        }
        i.calm = 0; return;
      }
      if (i.hostile) {   // aranma bitti: sakinleş
        i.calm = (i.calm ?? 0) + dt;
        if (i.calm > 6) { this.startReturn(i, c); }
        return;
      }
      // Çete tutuklama: memurlar en yakın çete üyesine gider, silahını indirtir ve kelepçeler.
      let suspect = i.suspect ? g.peds.find((q) => q.id === i.suspect && q.state !== 'dead') : undefined;
      if (!suspect) {
        let bd = 48;
        for (const q of g.peds) {
          if (q.kind !== 'gang' || q.state === 'dead') continue;
          const d = Math.hypot(q.x - i.x, q.z - i.z);
          if (d < bd) { bd = d; suspect = q; }
        }
        if (suspect) { i.suspect = suspect.id; i.cuffT = 0; }
      }
      if (suspect) {
        suspect.hostile = false; suspect.script = undefined; suspect.fear = 30;
        if (suspect.state !== 'surrender') { suspect.state = 'surrender'; suspect.vx = suspect.vz = 0; g.toast('Çete üyesi teslim oldu'); }
        this.script(a, suspect.x - 1.4, suspect.z, 'phone', 1.1, 4.4, Math.atan2(suspect.x - a.x, suspect.z - a.z));
        if (b !== a) this.script(b, suspect.x + 1.4, suspect.z, 'phone', 1.1, 4.4, Math.atan2(suspect.x - b.x, suspect.z - b.z));
        const close = crew.some((p) => Math.hypot(p.x - suspect!.x, p.z - suspect!.z) < 2.4);
        if (close) {
          i.cuffT = (i.cuffT ?? 0) + dt;
          if (i.cuffT > 2.4) {
            g.removePed(suspect); i.suspect = undefined; i.cuffT = 0;
            g.toast('Çete üyesi tutuklandı');
          }
        }
        return;
      }
      const body = this.bodiesNear(i.x, i.z, 60)[0];
      const tx = body ? body.x : i.x, tz = body ? body.z : i.z;
      this.script(a, tx - 1.5, tz, 'phone', 1.4, 3.8, Math.atan2(tx - a.x, tz - a.z));
      if (b !== a) this.script(b, tx + 2, tz + 1.5, 'phone', 1.6, 3.8, Math.atan2(tx - b.x, tz - b.z));
      if (a.script?.arrived && (b === a || b.script?.arrived)) {
        i.w = (i.w ?? 0) + dt;
        if (i.w > 7) {
          if (body && !i.called && !g.incidents.active('ambulance')) { i.called = true; this.call('ambulance', { x: body.x, z: body.z }); g.toast('Polis ambulans çağırdı'); }
          if (body && this.g.incidents.active('ambulance') && i.w < 20) return;   // ambulans gelene kadar bekle
          this.startReturn(i, c);
        }
      }
      return;
    }

    if (i.kind === 'fire') {
      const f = g.fires.list.find((q) => q.id === i.fireId);
      if (!f || f.hp <= 0) { if (f) g.toast('Yangın söndürüldü'); this.startReturn(i, c); return; }
      const dx = c.x - f.x, dz = c.z - f.z, dl = Math.hypot(dx, dz) || 1, hx = f.x + (dx / dl) * 8, hz = f.z + (dz / dl) * 8;
      this.script(a, hx, hz, 'aim', 1.2, 4.2, Math.atan2(f.x - hx, f.z - hz));
      if (b !== a) this.script(b, hx + 1.6, hz + 1, 'aim', 1.2, 4.2, Math.atan2(f.x - hx, f.z - hz));
      const spraying = crew.filter((p) => p.script?.arrived);
      if (spraying.length) {
        g.fires.douse(f, dt * (f.maxHp / 9) * spraying.length / crew.length);
        // Hortum: nozuldan yangına gerçek bir su şeridi uzanır (parçacık yerine geometri).
        const t = g.time;
        spraying.forEach((p, n) => {
          const dx = f.x - p.x, dz = f.z - p.z, dl = Math.hypot(dx, dz) || 1;
          const nx = p.x + (dx / dl) * 0.5, nz = p.z + (dz / dl) * 0.5;
          g.water.set(f.id * 8 + n, _nozzle.set(nx, 1.25, nz), _target.set(f.x, f.y + 0.35, f.z), t);
        });
      }
      if (i.t > 110) this.startReturn(i, c);
    }
  }
}
