import * as THREE from 'three';
import type { Game } from './Game';
import type { Car, Ped } from './types';
import { nearestNode, pickNext } from './vehicles';
import { groundHeight } from './physics';

export type IncidentKind = 'police' | 'ambulance' | 'taxi' | 'fire' | 'fuel';
export interface Incident {
  id: number; kind: IncidentKind; label: string; status: 'yolda' | 'olay yerinde' | 'bitti' | 'iptal';
  x: number; z: number; car: Car | null; t: number; stage: number; crew: number[]; fireId?: number;
  tgt?: number | 'pl' | null; w?: number; idle?: number; ret?: boolean; rt?: number; called?: boolean; hostile?: boolean; calm?: number;
  stretcher?: THREE.Group; carryT?: number; bodyId?: number; suspect?: number; cuffT?: number;
}
export interface IncidentView { id: number; label: string; status: string; eta: number }

/** Ortak olay yöneticisi: telefondan gelen çağrı -> gerçek araç + ekip, olay yerinde davranış, ayrılış. */
export class IncidentManager {
  list: Incident[] = [];
  private nid = 1;
  constructor(private g: Game) {}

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
    const spot = g.world.spots.find((s) => s.id === (kind === 'ambulance' ? 'hospital' : 'police'));
    let sx = spot ? spot.x + 12 : pl.x + 120, sz = spot ? spot.z - 3 : pl.z;
    let type: Car['type'] = kind === 'police' ? 'police' : kind === 'ambulance' ? 'ambulance' : kind === 'fuel' ? 'van' : 'taxi';
    let car: Car | null = null;
    if (kind === 'ambulance') car = g.cars.find((c) => c.type === 'ambulance' && c.mode === 'idle' && c.driver === 'none' && !c.dead) ?? null;
    if (kind === 'taxi') { sx = pl.x + (Math.random() < 0.5 ? -1 : 1) * 130; sz = pl.z + 40; }
    if (!car) car = g.spawnCar(type, kind === 'taxi' ? 0xf2c230 : kind === 'police' ? 0x15151a : kind === 'fuel' ? 0xe8e8ec : 0xf4f6f8, sx, sz, 0, 'ai', 'dispatch');
    const inc: Incident = { id: this.nid++, kind, label: kind === 'police' ? 'Polis' : kind === 'ambulance' ? 'Ambulans' : kind === 'fuel' ? 'Yol Yardımı' : 'Taksi', status: 'yolda', x: pl.x, z: pl.z, car, t: 0, stage: 0, crew: [] };
    car.driver = 'ai'; car.mode = 'dispatch'; car.dest = { x: pl.x, z: pl.z };
    const na = nearestNode(car.x), nb = nearestNode(car.z); car.prevA = na; car.prevB = nb; car.nodeA = na; car.nodeB = nb; pickNext(car);
    this.list.push(inc);
    return kind === 'police' ? 'Polis yönlendirildi.' : kind === 'ambulance' ? 'Ambulans yola çıktı.' : kind === 'fuel' ? 'Yol yardımı yola çıktı (60 sn içinde benzin: -$60).' : 'Taksi yola çıktı.';
  }

  private dispatchFire(x: number, z: number, fireId: number): string {
    const g = this.g, spot = g.world.spots.find((s) => s.id === 'firestation') ?? g.world.spots.find((s) => s.id === 'hospital');
    const sx = spot ? spot.x - 14 : x + 160, sz = spot ? spot.z - 3 : z;
    const car = g.spawnCar('firetruck', 0xd8262c, sx, sz, 0, 'ai', 'dispatch');
    car.dest = { x, z }; car.driver = 'ai'; car.mode = 'dispatch';
    const na = nearestNode(car.x), nb = nearestNode(car.z); car.prevA = na; car.prevB = nb; car.nodeA = na; car.nodeB = nb; pickNext(car);
    this.list.push({ id: this.nid++, kind: 'fire', label: 'İtfaiye', status: 'yolda', x, z, car, t: 0, stage: 0, crew: [], fireId });
    return 'İtfaiye yola çıktı.';
  }

  cancel(id: number) {
    const i = this.list.find((q) => q.id === id); if (!i || i.status !== 'yolda') return;
    i.status = 'iptal'; this.release(i);
  }

  private release(i: Incident) {
    const c = i.car; if (!c || c.dead) return;
    c.dest = undefined; c.mode = 'traffic'; c.driver = 'ai';
    const na = nearestNode(c.x), nb = nearestNode(c.z); c.prevA = na; c.prevB = nb; c.nodeA = na; c.nodeB = nb; pickNext(c);
    c.keep = false;
  }

  update(dt: number) {
    const g = this.g, pl = g.player;
    for (const i of this.list) {
      if (i.status === 'bitti' || i.status === 'iptal') continue;
      const c = i.car;
      if (!c || c.dead || !g.cars.includes(c)) { i.status = 'iptal'; continue; }
      i.t += dt;
      if (i.status === 'yolda') {
        if (i.kind === 'taxi') { c.dest = { x: pl.x, z: pl.z }; }
        const d = Math.hypot(c.x - (c.dest?.x ?? i.x), c.z - (c.dest?.z ?? i.z));
        if (d < 17 || i.t > 150) {
          if (i.t > 150 && d >= 17) { c.x = (c.dest?.x ?? i.x) - 10; c.z = (c.dest?.z ?? i.z); }
          i.x = c.dest?.x ?? pl.x; i.z = c.dest?.z ?? pl.z;
          i.status = 'olay yerinde'; i.t = 0; c.driver = 'none'; c.mode = 'idle'; c.dest = undefined; c.keep = true;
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
    const crew = this.crewOf(i);
    crew.forEach((p, n) => { p.hostile = false; if (p.state !== 'dead') p.state = 'walk'; this.script(p, c.x + Math.cos(c.yaw) * 2.6 * (n ? 1 : -1), c.z - Math.sin(c.yaw) * 2.6 * (n ? 1 : -1), 'none', 1.3, 4.2); });
  }
  private finish(i: Incident, c: Car) {
    i.status = 'bitti';
    this.clearStretcher(i);
    for (const p of this.crewOf(i)) this.g.removePed(p);
    if (i.kind === 'taxi') { this.g.removeCar(c); return; }
    this.release(i);
  }

  private arrive(i: Incident, c: Car) {
    const g = this.g;
    if (i.kind === 'taxi') { g.toast('Taksi geldi — bin ve sür (60 sn bekler)'); return; }
    if (i.kind === 'fuel') { g.toast('Yol yardımı geldi — depo dolduruluyor'); return; }
    const side = (k: number) => ({ x: c.x + Math.cos(c.yaw) * 2.6 * k, z: c.z - Math.sin(c.yaw) * 2.6 * k });
    const kinds = i.kind === 'police' ? (['cop', 'cop'] as const) : (['doc', 'doc'] as const);
    kinds.forEach((k, n) => {
      const a = side(n ? 1 : -1);
      const p = g.spawnPed(k, a.x, a.z, { keep: true, name: k === 'cop' ? 'Memur' : i.kind === 'fire' ? 'İtfaiyeci' : 'Sağlıkçı' });
      p.state = 'idle'; p.hostile = false; i.crew.push(p.id);
    });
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
    if (g.inCar === c) { i.status = 'bitti'; c.keep = false; this.clearStretcher(i); for (const p of this.crewOf(i)) g.removePed(p); return; }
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
      if (crew.every((p) => p.script?.arrived) || i.rt > 22) this.finish(i, c);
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
        for (const p of spraying) for (let k = 0; k < 2; k++) g.fx.smokePuff(p.x + (f.x - p.x) * Math.random() * 0.8, 1.3 + Math.random(), p.z + (f.z - p.z) * Math.random() * 0.8, (f.x - p.x) * 0.3, 0.5, (f.z - p.z) * 0.3, 0.5, 0.6, 0xbfe4ff, 0.5);
      }
      if (i.t > 110) this.startReturn(i, c);
    }
  }
}
