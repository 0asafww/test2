import type { Game } from './Game';
import type { Car, Ped } from './types';
import { roadC, groundHeight } from './physics';
import { P } from './physics';
import { nearestNode } from './vehicles';

interface Ev { kind: 'kaza'; x: number; z: number; t: number; cars: Car[]; peds: Ped[]; called: boolean }

/** Şehir olayları: oyuncudan bağımsız çıkar; yeterince yakında ise ihbar edilir ve IncidentManager ekip yollar. */
export class CityEvents {
  private evs: Ev[] = [];
  private nextT = 25;
  private fireT = 150;
  private gawkT = 0;
  private seen = new WeakSet<Ped>();
  constructor(private g: Game) {}

  update(dt: number) {
    const g = this.g, pl = g.player;
    this.nextT -= dt;
    if (this.nextT <= 0) {
      this.nextT = 70 + Math.random() * 80;
      if (this.evs.length < 2 && !g.pl.dead) this.accident();
    }
    this.fireT -= dt;
    if (this.fireT <= 0) { this.fireT = 240 + Math.random() * 180; if (!g.pl.dead && g.fires.list.length < 2) this.startFire(); }
    for (const f of g.fires.list) {
      if (!f.reported && (f.t > 14 || Math.hypot(f.x - pl.x, f.z - pl.z) < 35)) { g.incidents.call('fire', f); g.phoneAddMsg('110', 'Yangın ihbarı alındı, itfaiye yönlendirildi.'); }
    }
    this.gawkT -= dt;
    if (this.gawkT <= 0) {
      this.gawkT = 1.5;
      // merak eden yayalar: yakındaki yürüyen sivil durur, olay yerine döner
      for (const e of this.evs) for (const p of g.peds) {
        if (p.kind !== 'civ' || p.state !== 'walk' || this.seen.has(p)) continue;
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d > 55 || d < 4) continue;
        this.seen.add(p);
        if (Math.random() < 0.75) { p.state = 'chat'; p.stateT = 12 + Math.random() * 15; p.yaw = Math.atan2(e.x - p.x, e.z - p.z); }
      }
    }
    for (const e of this.evs) {
      e.t += dt;
      const d = Math.hypot(e.x - pl.x, e.z - pl.z);
      // tanık ihbarı: oyuncu yaklaşırsa veya 12 sn geçerse biri arar
      if (!e.called && (e.t > 12 || d < 40)) {
        e.called = true;
        g.incidents.call('police', e); g.incidents.call('ambulance', e);
        if (d < 260) g.phoneAddMsg('112', 'Kaza ihbarı alındı, ekipler yönlendirildi.');
      }
    }
    // temizlik: çok uzakta ve 3+ dk geçmişse kaldır
    for (const e of [...this.evs]) {
      if (e.t > 180 && Math.hypot(e.x - pl.x, e.z - pl.z) > 150) {
        for (const c of e.cars) if (g.cars.includes(c)) g.removeCar(c);
        for (const p of e.peds) if (g.peds.includes(p)) g.removePed(p);
        this.evs.splice(this.evs.indexOf(e), 1);
      }
    }
  }

  private startFire() {
    const g = this.g, pl = g.player;
    for (let t = 0; t < 12; t++) {
      const a = nearestNode(pl.x) + Math.floor((Math.random() - 0.5) * 5), b = nearestNode(pl.z) + Math.floor((Math.random() - 0.5) * 5);
      const x = roadC(a) + (Math.random() < 0.5 ? 1 : -1) * 12, z = roadC(b) + (Math.random() - 0.5) * 50;
      const d = Math.hypot(x - pl.x, z - pl.z); if (d < 90 || d > 220) continue;
      g.fires.add(x, z, groundHeight(x, z), 120, 1.3);
      return;
    }
  }
  private accident() {
    const g = this.g, pl = g.player;
    // oyuncuya 90–200 m uzaklıkta, bir yol parçasında
    for (let tries = 0; tries < 12; tries++) {
      const a = nearestNode(pl.x) + Math.floor((Math.random() - 0.5) * 5), b = nearestNode(pl.z) + Math.floor((Math.random() - 0.5) * 5);
      if (a < 0 || a > 7 || b < 0 || b > 7) continue;
      const ns = Math.random() < 0.5;
      const x = ns ? roadC(a) + 4.5 : roadC(a) + P / 2, z = ns ? roadC(b) + P / 2 : roadC(b) - 4.5;
      const d = Math.hypot(x - pl.x, z - pl.z);
      if (d < 90 || d > 220) continue;
      const yaw = ns ? 0 : Math.PI / 2;
      const c1 = g.spawnCar('sedan', 0x8a2a2a, x, z - (ns ? 2.4 : 0) - (ns ? 0 : 0), yaw + 0.25, 'none', 'idle');
      const c2 = g.spawnCar('suv', 0x2a3a6a, x + (ns ? 0.8 : 2.6), z + (ns ? 3.0 : 0.8), yaw + Math.PI - 0.3, 'none', 'idle');
      c1.hp = c1.maxHp * 0.12; c2.hp = c2.maxHp * 0.2;
      const peds = [g.spawnPed('civ', x + 3.2, z + 1.2, {}), g.spawnPed('civ', x - 2.8, z - 1.5, {})];
      for (const p of peds) { p.state = 'cower'; p.stateT = 40; }
      this.evs.push({ kind: 'kaza', x, z, t: 0, cars: [c1, c2], peds, called: false });
      return;
    }
  }
}
