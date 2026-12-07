import type { Game } from './Game';
import type { Mission } from './missions';
import type { Ped } from './types';

const CARS = ['sedan', 'sport', 'taxi'] as const;

export function buildActivity(g: Game, id: string): Mission {
  const dist = (p: [number, number]) => Math.hypot(g.player.x - p[0], g.player.z - p[1]);
  if (id === 'courier') return courier(g, dist);
  if (id === 'race') return race(g, dist);
  return vigilante(g);
}

function courier(g: Game, dist: (p: [number, number]) => number): Mission {
  const A: [number, number] = [-170, 30], B: [number, number] = [150, 110], C: [number, number] = [30, -130];
  const legs = [A, B, C].map((q) => g.snapFree(q[0], q[1], 1.8));
  let leg = 0, t = 0;
  return {
    title: 'Kurye Teslimatı', reward: 1800,
    setup: () => { leg = 0; t = 0; },
    steps: [{
      text: 'Paketleri sırayla teslim et (süre var!)',
      start: () => { g.ms.timer = 150; g.hud.progress = '0/3'; },
      markers: () => [legs[Math.min(leg, 2)]],
      update: (dt) => {
        t += dt; g.ms.timer -= dt;
        if (g.ms.timer <= 0) { g.failSide('Süre doldu'); return false; }
        if (dist(legs[leg]) < 6) { leg++; g.audio.cash(); g.toast(`Teslim edildi ${leg}/3`); g.hud.progress = `${leg}/3`; g.ms.timer += 20; }
        if (leg >= 3) { g.hud.progress = ''; return true; }
        return false;
      },
    }],
  };
}

function race(g: Game, dist: (p: [number, number]) => number): Mission {
  const cps: [number, number][] = ([[-170, -10], [-170, 150], [-10, 150], [150, 150], [150, 10], [150, -150], [-10, -150], [-170, -150], [-170, -10]] as [number, number][]).map((q) => g.snapFree(q[0], q[1], 2));
  let i = 0, rivals: Ped[] = [];
  return {
    title: 'Sokak Yarışı', reward: 3000,
    setup: () => { i = 0; },
    cleanup: () => { rivals = []; },
    steps: [{
      text: 'Kontrol noktalarından geç — araçla!',
      start: () => { g.ms.timer = 110; g.hud.progress = `0/${cps.length}`; if (!g.inCar) g.toast('Bir araca bin!'); },
      markers: () => [cps[Math.min(i, cps.length - 1)]],
      update: (dt) => {
        g.ms.timer -= dt;
        if (g.ms.timer <= 0) { g.failSide('Yarışı kaybettin'); return false; }
        if (g.inCar && dist(cps[i]) < 16) { i++; g.hud.progress = `${i}/${cps.length}`; g.audio.cash(); g.ms.timer += 4; }
        if (i >= cps.length) { g.hud.progress = ''; return true; }
        void rivals; return false;
      },
    }],
  };
}

function vigilante(g: Game): Mission {
  let foes: Ped[] = [];
  const dead = () => foes.filter((p) => p.state === 'dead' || p.state === 'surrender').length;
  return {
    title: 'Mahalle Temizliği', reward: 2200,
    setup: () => {
      foes = [];
      const [cx, cz] = [-10, 110];
      for (let k = 0; k < 6; k++) foes.push(g.spawnPed('gang', cx + (k - 3) * 6, cz + (k % 2) * 8, { keep: true, weapon: k % 3 === 0 ? 2 : 1 }));
    },
    cleanup: () => { for (const p of foes) if (p.state !== 'dead') g.removePed(p); foes = []; },
    steps: [{
      text: 'Sokak çetesini etkisiz hale getir',
      markers: () => foes.filter((p) => p.state !== 'dead').map((p) => [p.x, p.z] as [number, number]),
      start: () => { g.hud.progress = `0/${foes.length}`; },
      update: () => { g.hud.progress = `${dead()}/${foes.length}`; if (dead() >= foes.length) { g.hud.progress = ''; return true; } return false; },
    }],
  };
}
void CARS;
