import type { Game } from './Game';
import type { Car, Ped, PedDoor } from './types';
import { ROADS } from './roadgraph';
import { WM } from './worldmap';
import type { Zebra } from './roadnet';
import { clamp, damp, angleDiff, resolveCircle, groundHeight, inBounds, lineBlocked, rand, WATER_Y, waterDepth } from './physics';
import { rayCar } from './vehicles';
import { setShadow, animLodStep } from './glbmodels';
import { gaitHuman } from './models';
import { styleOf } from './districtstyle';
import { routineGoal, stayUntil } from './life';

const hit = { nx: 0, nz: 0, pen: 0 };
const pt = { x: 0, z: 0 };
let DT = 1 / 60;
const mv = { x: 0, z: 0, s: 0 };

/** Araç görüş hattını keser mi? col sistemi araçları içermez: polis/çete aracın
 *  İÇİNDEN ateş edemez/göremez olmalı (mermi araçtan geçmesin). Oyuncunun KENDİ
 *  aracı hariç: oyuncu araçtaysa ateş araca gider (Game.castRay halleder). */
function carBlocked(g: Game, ax: number, az: number, bx: number, bz: number, skip?: Car) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 1, ux = dx / len, uz = dz / len;
  for (const c of g.cars) {
    if (c === skip || c.type === 'boat') continue;
    if (Math.abs(c.x - (ax + bx) / 2) > len / 2 + 7 || Math.abs(c.z - (az + bz) / 2) > len / 2 + 7) continue;
    if (rayCar(c, ax, 1.3, az, ux, 0, uz) < len - 1) return true;
  }
  return false;
}

function onAsphalt(x: number, z: number) {
  const p = WM.roads.profileAt(x, z, 30);
  return !!p && p.d <= p.lane - 0.1;
}
function nearestZebra(x: number, z: number, r: number) {
  let best: Zebra | null = null, bd = r * r;
  for (const zb of WM.roads.zebras) {
    const d = (zb.x - x) ** 2 + (zb.z - z) ** 2;
    if (d < bd) { bd = d; best = zb; }
  }
  return best;
}
function carDanger(g: Game, p: Ped) {
  for (const c of g.cars) {
    if (c.driver === 'none' || c.type === 'boat' || c.dead) continue;
    const sp = Math.hypot(c.vx, c.vz);
    if (sp < 1.5) continue;
    const dx = p.x - c.x, dz = p.z - c.z, dist = Math.hypot(dx, dz);
    if (dist > 8 + sp * 2.2) continue;
    if ((c.vx * dx + c.vz * dz) / (sp * (dist || 1)) > 0.55) return true;
  }
  return false;
}

export function pedPlace(p: Ped) {
  ROADS.place(p);
  p.side = ROADS.sideOf(p);
}

export function pickPedNext(p: Ped) {
  if (p.fear > 0) { ROADS.pickNext(p, undefined, [p.thx, p.thz]); return; }
  if (p.goalN !== undefined && Math.random() > 0.08) { ROADS.pickNext(p, p.goalN); return; }
  ROADS.pickNext(p);
}

export function pedTarget(p: Ped): [number, number, number] {
  if (!WM.roads.edges[p.edge] || p.nodeA < 0 || p.nodeA >= ROADS.nodes.length) { ROADS.place(p); if (!WM.roads.edges[p.edge]) return [p.x, p.z, 0]; }
  try { return ROADS.advanceOff(p, 5, ROADS.sidewalkOffset(p.edge, p.side)); } catch { ROADS.place(p); return [p.x, p.z, 0]; }
}

function navNext(p: Ped, tx: number, tz: number): [number, number] {
  const from = ROADS.nearest(p.x, p.z), to = ROADS.nearest(tx, tz);
  if (from < 0 || to < 0 || from === to) return [tx, tz];
  const path = ROADS.path(from, to);
  if (!path || path.length < 2) return [tx, tz];
  const n0 = ROADS.nodes[path[0]], n1 = ROADS.nodes[path[1]];
  if (!n0 || !n1) return [tx, tz];
  const next = Math.hypot(n0.x - p.x, n0.z - p.z) > 6 ? n0 : n1;
  return [next.x, next.z];
}

// ---------- hareket yardımcıları ----------
function rot(x: number, z: number, a: number): [number, number] { const c = Math.cos(a), s = Math.sin(a); return [x * c - z * s, x * s + z * c]; }
function blockedAt(g: Game, x: number, z: number) { pt.x = x; pt.z = z; return resolveCircle(g.col, pt, 0.5, hit); }

function goTo(g: Game, p: Ped, tx: number, tz: number, spd: number, path = false) {
  let wx = tx, wz = tz;
  const d = Math.hypot(tx - p.x, tz - p.z);
  if (path && d > 9 && (!p.los || d > 30)) {
    p.wpT -= DT;
    if (p.wpT <= 0 || Math.hypot(p.wpx - p.x, p.wpz - p.z) < 1.4) { p.wpT = 0.45; const w = navNext(p, tx, tz); p.wpx = w[0]; p.wpz = w[1]; }
    wx = p.wpx; wz = p.wpz;
  }
  const len = Math.hypot(wx - p.x, wz - p.z) || 1;
  let ax = (wx - p.x) / len, az = (wz - p.z) / len;
  if (p.avoidT > 0) { p.avoidT -= DT; [ax, az] = rot(ax, az, p.avoidDir * 1.35); }
  else if (blockedAt(g, p.x + ax * 1.1, p.z + az * 1.1)) {
    for (const ang of [0.7, -0.7, 1.4, -1.4]) {
      const [bx, bz] = rot(ax, az, ang);
      if (!blockedAt(g, p.x + bx * 1.1, p.z + bz * 1.1)) { ax = bx; az = bz; break; }
    }
  }
  mv.x = ax; mv.z = az; mv.s = spd;
  return d;
}

function bark(g: Game, p: Ped, text: string) {
  if (p.barkT > 0) return;
  p.barkT = 3.5;
  g.bark(p, text);
}

// ---------- civ tepkisi (dışarıdan çağrılır) ----------
export function civReact(_g: Game, p: Ped, x: number, z: number, kind: 'gun' | 'boom' | 'hit') {
  if (p.state === 'dead' || p.state === 'phone' && kind === 'gun') return;
  if (p.kind === 'sunbather' || p.kind === 'swimmer') { p.fear = 8; p.thx = x; p.thz = z; p.state = 'flee'; return; }
  if (p.kind !== 'civ') return;
  const r = Math.random();
  p.thx = x; p.thz = z;
  if (kind === 'boom' || kind === 'hit' || r < 0.5) { p.state = 'flee'; p.fear = 8 + Math.random() * 3; }
  else if (r < 0.75) { p.state = 'cower'; p.fear = 6 + Math.random() * 4; }
  else { p.state = 'phone'; p.callT = 3.5 + Math.random() * 2; p.witness = true; p.fear = 0; }
}

export function hearGun(g: Game, x: number, z: number, r: number) {
  for (const p of g.peds) {
    if (p.state === 'dead' || !p.hostile) continue;
    if (p.kind !== 'gang' && p.kind !== 'cop' && p.kind !== 'boss') continue;
    if (p.state !== 'idle' && p.state !== 'patrol' && p.state !== 'search' && p.state !== 'walk') continue;
    if (Math.hypot(p.x - x, p.z - z) > r) continue;
    p.state = 'search'; p.lkx = x; p.lkz = z; p.stateT = 0; p.reactT = rand(0.3, 0.9);
  }
}

// ---------- ana adım ----------
/**
 * Günlük rutin: hedef artık gerçek bina kapısıdır (ev/iş/uğrak). Hedefe varınca
 * NPC binaya girer (model gizlenir, listede kalır); süre dolunca aynı kapıdan
 * çıkıp rutine devam eder. Silinme yoktur.
 */
function updateRoutine(g: Game, p: Ped, dt: number) {
  const sc = p.sched; if (!sc) return;
  p.schedT = (p.schedT ?? 0) - dt; if (p.goalHold) p.goalHold = Math.max(0, p.goalHold - dt);
  if (p.schedT > 0) return;
  p.schedT = 1.2;
  // Yol üstündeki hedefi pencere kapansa da (iş/ev) varana kadar korunur.
  const cur = p.goalName === 'iş' || p.goalName === 'ziyaret' || p.goalName === 'ev' ? p.goalName : null;
  const goal = routineGoal(sc, g.hour, cur);
  if (!goal) { p.goalN = undefined; p.goalName = undefined; p.goalDoor = undefined; return; }
  p.goalN = goal.door.node; p.goalName = goal.name; p.goalDoor = goal.door;
}

/** NPC'yi binaya sokar: model gizlenir, listede kalır; çıkışta kapıya döner. */
function enterBuilding(g: Game, p: Ped, name: string, door: PedDoor) {
  const h = g.hour, until = stayUntil(name === 'ziyaret' ? 'ziyaret' : name === 'iş' ? 'iş' : 'ev');
  // Kalma süresi penceresi geçtiyse (ör. iş 17.5'i az önce geçtiyse) girme:
  // sakin bir sonraki rutinine yürür (24 saat binada kalmaz).
  const left = name === 'ziyaret' ? (until > h ? until - h : 0)
    : name === 'iş' ? (until > h ? until - h : 0)
      : (until > h ? until - h : 24 - h + until);
  if (left <= 0.06) return;
  p.inside = { from: h, until, doorX: door.x, doorZ: door.z, yaw: door.yaw };
  p.state = 'idle';
  p.vx = 0; p.vz = 0;
  p.x = door.x; p.z = door.z; p.y = groundHeight(door.x, door.z);
  p.goalN = undefined; p.goalName = undefined; p.goalDoor = undefined;
  p.model.group.visible = false;
  // Gölge/aksesuar güncellemesi de dursun: görünmeyen NPC çizim yapmasın.
  p.gearOn = false;
}

/**
 * Binadaki NPC: süre dolunca kapıdan çıkar, görünür olur ve rutine yeniden
 * başlar. `until`, `from`'dan küçükse gece yarısını aşmıştır (sarmalı aralık).
 */
function exitBuilding(g: Game, p: Ped) {
  const inn = p.inside!;
  const h = g.hour;
  const passed = inn.until > inn.from ? h >= inn.until : (h >= inn.until && h < inn.from);
  if (!passed) return;
  p.inside = undefined;
  p.x = inn.doorX; p.z = inn.doorZ; p.y = groundHeight(inn.doorX, inn.doorZ);
  if (inn.yaw !== undefined) p.yaw = inn.yaw;
  p.state = 'walk';
  p.schedT = 0;                 // rutini hemen yeniden değerlendir
  p.goalHold = 0;
  p.model.group.visible = true;
  p.gearOn = undefined;         // aksesuar görünürlüğü mesafeye göre yeniden ölçülür
}

export function stepPed(g: Game, p: Ped, dt: number) {
  DT = dt;
  const m = p.model;
  const pl = g.player;
  p.barkT = Math.max(0, p.barkT - dt);
  if (p.state === 'dead') {
    p.fallT = Math.min(1, p.fallT + dt * 2.2);
    p.vy -= 22 * dt;
    p.x += p.vx * dt; p.z += p.vz * dt; p.y += p.vy * dt;
    const gh = groundHeight(p.x, p.z);
    if (p.y <= gh) { p.y = gh; p.vy = 0; p.vx *= Math.exp(-6 * dt); p.vz *= Math.exp(-6 * dt); }
    pt.x = p.x; pt.z = p.z;
    if (resolveCircle(g.col, pt, 0.35, hit)) { p.x = pt.x; p.z = pt.z; }
    p.deadT += dt;
    m.rig.rotation.x = -Math.PI / 2 * p.fallT;
    m.rig.position.y = 0.2 * p.fallT;
    m.rig.position.z = -0.25 * p.fallT;
    m.group.position.set(p.x, p.y, p.z); m.group.rotation.y = p.yaw;
    return;
  }
  p.phase += dt;
  // Binada: model gizli, listede kalır. Süre dolunca kapıdan çıkıp rutine döner.
  // (Eskiden hedefe varan NPC silinirdi; şehirde kalıcı sakin kalmıyordu.)
  if (p.inside) { exitBuilding(g, p); return; }
  const dxp = pl.x - p.x, dzp = pl.z - p.z;
  const dp = Math.hypot(dxp, dzp) || 0.001;
  mv.x = 0; mv.z = 0; mv.s = 0;
  let aiming = false;
  let faceTarget: number | null = null;

  // ----------------------------------------------------------- ekip görevi (ambulans/polis/itfaiye)
  if (p.script) {
    const sc = p.script, d = goTo(g, p, sc.x, sc.z, sc.spd, true);
    sc.arrived = d < sc.r;
    if (sc.arrived) { mv.s = 0; if (sc.face !== undefined) faceTarget = sc.face; }
  }
  // ----------------------------------------------------------- müttefik
  else if (p.kind === 'ally') {
    if (g.inCar && p.follow) {
      if (!p.riding && dp < 16) p.riding = true;
      if (p.riding) {
        p.x = g.inCar.x; p.z = g.inCar.z; p.y = g.inCar.y; p.vx = p.vz = 0; m.group.visible = false;
        return;
      }
    } else if (p.riding) {
      p.riding = false; m.group.visible = true;
      p.x = pl.x + 1.6; p.z = pl.z + 1.2; p.y = groundHeight(p.x, p.z);
    }
    if (p.follow && !g.frozen) {
      const near = g.nearestEnemy(p, 24);
      if (near && p.los) {
        aiming = true; faceTarget = Math.atan2(near.x - p.x, near.z - p.z);
        p.shootCd -= dt;
        if (p.shootCd <= 0) { p.shootCd = rand(0.45, 0.9); g.allyShoot(p, near); }
        if (dp > 12) goTo(g, p, pl.x, pl.z, 4.6, true); else if (dp < 3) { mv.x = -dxp / dp; mv.z = -dzp / dp; mv.s = 1.8; }
      } else if (dp > 4.2) goTo(g, p, pl.x - Math.sin(pl.yaw) * 2.5, pl.z - Math.cos(pl.yaw) * 2.5, dp > 10 ? 7 : 4.4, dp > 14);
      p.losT -= dt;
      if (p.losT <= 0) { p.losT = 0.4; const t = g.nearestEnemy(p, 24); p.los = !!t && !lineBlocked(g.col, p.x, p.z, t.x, t.z, 1.4); }
      if (dp > 60 && !g.frozen) { p.x = pl.x - Math.sin(pl.yaw) * 3; p.z = pl.z - Math.cos(pl.yaw) * 3; }
    }
  }

  // ----------------------------------------------------------- doktor / rehine
  else if (p.kind === 'doc') {
    if (dp < 12) faceTarget = Math.atan2(dxp, dzp);
  } else if (p.kind === 'hostage') {
    p.state = 'cower';
  }

  // ----------------------------------------------------------- silahlı düşmanlar
  else if (p.kind === 'cop' && p.combatTarget !== undefined) {
    const target = g.peds.find((q) => q.id === p.combatTarget);
    const valid = target && target.state !== 'dead' && target.hostile
      && (target.kind === 'gang' || target.kind === 'boss')
      && (target.state === 'attack' || target.state === 'cover' || target.state === 'alert')
      && Math.hypot(target.x - pl.x, target.z - pl.z) < 75;
    if (!valid || !target) { p.combatTarget = undefined; p.hostile = false; p.state = 'walk'; }
    else {
      const dx = target.x - p.x, dz = target.z - p.z, d = Math.hypot(dx, dz) || 0.001;
      p.losT -= dt;
      if (p.losT <= 0) {
        p.losT = 0.28;
        p.los = d < 60 && !lineBlocked(g.col, p.x, p.z, target.x, target.z, 1.3)
          && !carBlocked(g, p.x, p.z, target.x, target.z);
      }
      p.shootCd -= dt;
      p.lkx = target.x; p.lkz = target.z;
      if (p.los) {
        p.state = 'attack'; aiming = true; faceTarget = Math.atan2(dx, dz);
        if (d > 13) goTo(g, p, target.x, target.z, 4.8, true);
        else if (d < 5) { mv.x = -dx / d; mv.z = -dz / d; mv.s = 2; }
        if (d < 48 && p.shootCd <= 0 && !g.frozen) {
          p.shootCd = rand(0.85, 1.35);
          g.enemyShootPed(p, target, d);
        }
      } else {
        p.state = 'search';
        if (d > 2.5) goTo(g, p, target.x, target.z, 4.2, true);
      }
    }
  }
  else if (p.kind === 'gang' || p.kind === 'boss' || (p.kind === 'cop' && p.hostile)) {
    const isCop = p.kind === 'cop';
    const lethal = !isCop || g.stars >= 3;
    // görüş (duvar/ARAÇ dahil: aracın içinden görüş yok)
    p.losT -= dt;
    if (p.losT <= 0) {
      p.losT = 0.28;
      const seeR = isCop ? 80 : p.kind === 'boss' ? 70 : (g.inCar ? 52 : 40);
      p.los = dp < seeR && !lineBlocked(g.col, p.x, p.z, pl.x, pl.z, 1.5)
        && !carBlocked(g, p.x, p.z, pl.x, pl.z, g.inCar ?? undefined);
    }
    const facing = Math.abs(angleDiff(p.yaw, Math.atan2(dxp, dzp))) < 1.9 || dp < 10 || p.state === 'attack' || p.state === 'cover';
    const seen = p.los && facing && !pl.dead;
    if (seen) { p.lkx = pl.x; p.lkz = pl.z; p.stateT = 0; }

    // dinlenme / devriye
    if (p.state === 'idle' || p.state === 'patrol' || p.state === 'walk') {
      if (seen && p.hostile && lethal) {
        p.state = 'alert'; p.reactT = rand(0.45, 1.0); p.stateT = 0;
        bark(g, p, isCop ? (g.stars >= 3 ? ['Merkez, takip ediyorum!', 'Takviye gönderin!', 'Şüpheli burada!'][Math.floor(Math.random() * 3)] : 'DUR! Polis!') : p.kind === 'boss' ? 'Kerem... bekliyordum.' : ['Orada biri var!', 'Hey! Sen!', 'Vurun onu!'][Math.floor(Math.random() * 3)]);
        for (const o of g.peds) if (o !== p && o.kind === p.kind && o.hostile && (o.state === 'idle' || o.state === 'patrol') && Math.hypot(o.x - p.x, o.z - p.z) < 26) { o.state = 'alert'; o.reactT = rand(0.7, 1.6); o.lkx = pl.x; o.lkz = pl.z; }
      } else {
        p.stateT -= dt;
        if (p.stateT <= 0) { p.stateT = rand(2.5, 6); p.lkx = p.homeX + rand(-7, 7); p.lkz = p.homeZ + rand(-7, 7); p.warned = Math.random() < 0.55; }
        if (!p.warned) { /* dur */ } else if (Math.hypot(p.lkx - p.x, p.lkz - p.z) > 1.2) goTo(g, p, p.lkx, p.lkz, 1.5);
      }
    } else if (p.state === 'alert') {
      faceTarget = Math.atan2(p.lkx - p.x, p.lkz - p.z);
      p.reactT -= dt;
      if (p.reactT <= 0) {
        p.state = 'attack'; p.stateT = 0; p.hasCover = false; p.coverT = 0; p.peekT = 0; p.burst = 0; p.stance = undefined;
        // rol: polis siperli savaşmayı sever; çete daha çok açıkta durur
        p.role = p.role || (isCop ? [1, 1, 0, 2][Math.floor(Math.random() * 4)] : [0, 0, 1, 2][Math.floor(Math.random() * 4)]);
      }
    } else if (p.state === 'search') {
      p.reactT -= dt;
      if (seen && lethal) { p.state = 'alert'; p.reactT = rand(0.3, 0.7); }
      else if (p.reactT <= 0) {
        const d = goTo(g, p, p.lkx, p.lkz, 3.6, true);
        if (d < 2.5) { p.stateT += dt; faceTarget = p.yaw + Math.sin(p.phase * 1.7) * 1.6; if (p.stateT > 4.5) { p.state = p.keep ? 'search' : 'patrol'; p.stateT = 0; if (p.keep) { p.lkx = pl.x; p.lkz = pl.z; } p.homeX = p.x; p.homeZ = p.z; } }
      }
    } else if (p.state === 'surrender') {
      faceTarget = Math.atan2(dxp, dzp);
    } else if (p.state === 'arrest') {
      // tutuklama: yaklaş, uyar
      if (g.stars >= 3) { p.state = 'attack'; }
      else {
        aiming = false; faceTarget = Math.atan2(dxp, dzp);
        if (dp > 2.0) goTo(g, p, pl.x, pl.z, g.inCar ? 5.5 : 4.8, !p.los);
        if (dp < 16) { if (!p.warned) { p.warned = true; } bark(g, p, ['Dur! Ellerini göster!', 'Polis! Kımıldama!', 'Teslim ol!'][Math.floor(Math.random() * 3)]); }
      }
    } else if (p.state === 'flee') {
      goTo(g, p, p.x - dxp * 3, p.z - dzp * 3, 5.5, false);
      p.stateT += dt; if (p.stateT > 6) { p.state = 'search'; p.stateT = 0; p.reactT = 0; p.lkx = pl.x; p.lkz = pl.z; }
    } else if (p.state === 'attack' || p.state === 'cover') {
      // ağır yaralı: çete yalnız kalmadıkça pes etmez
      if (!p.decided && p.hp < p.maxHp * 0.28 && p.kind === 'gang') {
        p.decided = true;
        const alone = !g.peds.some((o) => o !== p && o.kind === 'gang' && o.hostile && o.state !== 'dead' && Math.hypot(o.x - p.x, o.z - p.z) < 14);
        const r = Math.random();
        if (alone && r < 0.45) { p.state = 'surrender'; p.hostile = false; bark(g, p, 'Vurma! Pes ediyorum!'); }
        else if (r < 0.75) { p.state = 'flee'; p.stateT = 0; bark(g, p, 'Yeter! Ben çekiliyorum!'); }
      }
      if (p.state === 'attack' || p.state === 'cover') {
        if (isCop && !lethal) { p.state = 'arrest'; }
        else {
          aiming = true;
          if (p.los) faceTarget = Math.atan2(dxp, dzp); else faceTarget = Math.atan2(p.lkx - p.x, p.lkz - p.z);
          const range = p.weapon === 2 ? 55 : 45;
          p.coverT -= dt; p.peekT -= dt; p.shootCd -= dt;
          // siper bul: önce duvar/sokak eşyası, yoksa ARAÇ (arabın arkasından sıkma)
          if (!p.hasCover && p.coverT <= 0) {
            p.coverT = 3.5;
            let bestD = 1e9;
            for (let i = 0; i < 9; i++) {
              const a = Math.random() * 6.283, r = 3 + Math.random() * 9;
              const cx = p.x + Math.cos(a) * r, cz = p.z + Math.sin(a) * r;
              if (!inBounds(cx, cz) || waterDepth(cx, cz) > 0.2) continue;
              if (blockedAt(g, cx, cz)) continue;
              const cdp = Math.hypot(pl.x - cx, pl.z - cz);
              if (cdp < 7 || cdp > 40) continue;
              if (!lineBlocked(g.col, cx, cz, pl.x, pl.z, 1.2)) continue;
              if (r < bestD) { bestD = r; p.coverX = cx; p.coverZ = cz; p.hasCover = true; }
            }
            if (!p.hasCover) {
              // araç siperi: oyuncuya göre arka tarafı, oyuncuyu örten bir araç
              for (const c of g.cars) {
                if (c === g.inCar || c.type === 'boat' || c.dead) continue;
                if (Math.hypot(c.x - p.x, c.z - p.z) > 22) continue;
                const ux = c.x - pl.x, uz = c.z - pl.z, ul = Math.hypot(ux, uz) || 1;
                const cx = c.x + (ux / ul) * (c.halfLen + 1.0), cz = c.z + (uz / ul) * (c.halfLen + 1.0);
                if (!inBounds(cx, cz) || waterDepth(cx, cz) > 0.2 || blockedAt(g, cx, cz)) continue;
                if (Math.hypot(pl.x - cx, pl.z - cz) < 6) continue;
                if (!carBlocked(g, cx, cz, pl.x, pl.z, g.inCar ?? undefined)) continue;
                const dc = Math.hypot(cx - p.x, cz - p.z);
                if (dc < bestD) { bestD = dc; p.coverX = cx; p.coverZ = cz; p.hasCover = true; }
              }
            }
            if (!p.hasCover) p.role = 0;   // siper yok: açık alanda duruşta savaş
          }
          let wantMove = true;
          if (p.hasCover && p.role === 1) {
            const dc = Math.hypot(p.coverX - p.x, p.coverZ - p.z);
            if (p.state === 'cover' && p.peekT <= 0) { p.state = 'attack'; p.peekT = rand(1.4, 2.6); p.burst = 0; }
            if (p.state === 'attack' && p.peekT > 0 && dc < 1.4) { /* siperin yanına çıkıp ateş et */ }
            if (p.state === 'attack' && p.peekT <= 0) { p.state = 'cover'; p.peekT = rand(1.2, 2.6); }
            if (dc > 1.2 && (p.state === 'cover' || p.peekT <= 0)) { goTo(g, p, p.coverX, p.coverZ, 5.2); wantMove = false; }
            else if (p.state === 'cover') { wantMove = false; aiming = false; }
            if (p.state === 'attack' && dc < 1.4) { goTo(g, p, p.coverX + Math.sin(p.phase) * 1.2, p.coverZ, 1.2); wantMove = false; }
          }
          if (wantMove) {
            // SABİT KAL VE ATEŞ: görüş + tercih mesafesindaysa koşma/strafe yok — durur,
            // arada EĞİLip ateş eder (eğil-sık). Mesafe açılınca koşar, yaklaşırsa geri çekilir.
            const pref = p.weapon === 2 ? 15 : isCop ? 11 : 12;
            if (p.role === 2) { // yandan dolan
              const px = -dzp / dp, pz = dxp / dp, side = p.strafe;
              const fx = pl.x + px * 16 * side, fz = pl.z + pz * 16 * side;
              if (Math.hypot(fx - p.x, fz - p.z) > 3 && dp > 10) goTo(g, p, fx, fz, 4.8, !p.los);
              else { mv.x = (-dzp / dp) * p.strafe; mv.z = (dxp / dp) * p.strafe; mv.s = 2.0; }
            } else if (!p.los || dp > pref + 9) goTo(g, p, p.los ? pl.x : p.lkx, p.los ? pl.z : p.lkz, isCop ? 5.0 : 4.5, true);
            else if (dp < pref - 5) { mv.x = -dxp / dp; mv.z = -dzp / dp; mv.s = 2.6; }
            else {
              p.stanceT = (p.stanceT ?? 0) - dt;
              if (p.stanceT <= 0) { p.stance = p.stance === 'crouch' ? 'stand' : (Math.random() < 0.38 ? 'crouch' : 'stand'); p.stanceT = rand(1.6, 3.6); }
              mv.x = 0; mv.z = 0; mv.s = 0;
            }
          }
          // ateş: eğilmiş atış biraz daha yavaş ama isabetli hissi
          const crouched = p.stance === 'crouch';
          const canFire = p.los && dp < range && !g.frozen && !pl.dead && (p.state === 'attack') && lethal;
          if (canFire) {
            if (p.weapon === 2) {
              if (p.burst > 0 && p.shootCd <= 0) { p.shootCd = crouched ? 0.13 : 0.11; p.burst--; g.enemyShoot(p, dp); if (p.burst === 0) p.shootCd = rand(0.9, 1.7); }
              else if (p.burst === 0 && p.shootCd <= 0) p.burst = 3 + Math.floor(Math.random() * 4);
            } else if (p.shootCd <= 0) { p.shootCd = (p.kind === 'boss' ? rand(0.5, 0.9) : rand(0.8, 1.5)) * (crouched ? 1.15 : 1); g.enemyShoot(p, dp); }
          }
          // kayıp: ara
          if (!p.los) { p.stateT += dt; if (p.stateT > 3.5) { p.state = 'search'; p.stateT = 0; p.reactT = 0; p.stance = undefined; } }
          else p.stateT = 0;
          if (!p.los && dp > 120 && !p.keep) p.state = 'idle';
        }
      }
    }
  }

  // ----------------------------------------------------------- siviller & plaj
  else if (p.kind === 'civ' || p.kind === 'swimmer' || p.kind === 'sunbather' || p.kind === 'cop') {
    p.fear = Math.max(0, p.fear - dt);
    // silah doğrultuldu: eller havada / çömel / kaç
    if (p.kind === 'civ' && !g.inCar && pl.aiming && pl.weapon !== 0 && dp < 18 && (p.state === 'walk' || p.state === 'chat' || p.state === 'idle') && !g.frozen) {
      const dot = (dxp * Math.sin(pl.yaw) + dzp * Math.cos(pl.yaw)) / dp;
      if (dot > 0.9) {
        const r = Math.random(); p.thx = pl.x; p.thz = pl.z; p.witness = true;
        if (r < 0.5) { p.state = 'surrender'; p.fear = 4 + Math.random() * 3; bark(g, p, ['Vurma! Lütfen!', 'Tamam tamam, sakin!', 'Ne istiyorsun?!'][Math.floor(Math.random() * 3)]); }
        else if (r < 0.75) { p.state = 'cower'; p.fear = 5 + Math.random() * 3; }
        else { p.state = 'flee'; p.fear = 7 + Math.random() * 3; }
      }
    }
    // araçtan kaç
    p.dodgeT -= dt;
    if (p.dodgeT <= 0 && p.state !== 'cower' && p.state !== 'lie') {
      p.dodgeT = 0.25;
      for (const c of g.cars) {
        if (c.dead || c.driver === 'none') continue;
        const sp = Math.hypot(c.vx, c.vz); if (sp < 7) continue;
        const rx = p.x - c.x, rz = p.z - c.z; if (Math.abs(rx) > 14 || Math.abs(rz) > 14) continue;
        const fx = c.vx / sp, fz = c.vz / sp, lf = rx * fx + rz * fz, lr = rx * -fz + rz * fx;
        if (lf > 0 && lf < sp * 0.9 + 3 && Math.abs(lr) < 2.6) {
          const s = lr >= 0 ? 1 : -1; p.vx += -fz * s * 5; p.vz += fx * s * 5; p.dodgeT = 1.2;
          if (p.state === 'walk') { p.state = 'flee'; p.fear = 2.0; p.thx = c.x; p.thz = c.z; }
          break;
        }
      }
    }
    if (p.kind === 'sunbather') {
      if (p.state === 'flee') {
        goTo(g, p, p.x + (p.x - p.thx) * 2, p.z + (p.z - p.thz) * 2, 5.4);
        if (p.fear <= 0) { p.kind = 'civ'; p.state = 'walk'; pedPlace(p); }
      }
    } else if (p.kind === 'swimmer') {
      p.stateT -= dt;
      if (p.stateT <= 0) { p.stateT = rand(3, 7); p.lkx = p.homeX + rand(-14, 14); p.lkz = p.homeZ + rand(-30, 30); }
      if (p.state === 'flee') goTo(g, p, p.x + (p.x - p.thx) * 2, p.z + (p.z - p.thz) * 2, 2.6);
      else goTo(g, p, p.lkx, p.lkz, 1.1);
      if (p.state === 'flee' && p.fear <= 0) p.state = 'swim';
    } else {
      if (p.fear <= 0 && (p.state === 'flee' || p.state === 'cower' || p.state === 'surrender')) p.state = 'walk';
      if (p.state === 'phone') {
        faceTarget = Math.atan2(dxp, dzp);
        p.callT -= dt;
        if (p.callT <= 0) { p.state = 'walk'; g.reportCrime(p); }
      } else if (p.state === 'chat') {
        p.stateT -= dt; if (p.stateT <= 0) { p.state = 'walk'; p.idleKind = undefined; }
        // sohbet ederken yakından geçen oyuncuya döner (cansız durmasın)
        if (dp < 5) faceTarget = Math.atan2(dxp, dzp);
        if (p.idleKind === 'look' && p.lookYaw !== undefined) faceTarget = p.lookYaw + Math.sin(g.time * 0.5 + p.phase) * 0.6;
        // yağmurda: sığınma/koşuşturma hissi → konuşmayı bırak, yürümeye dön
        if (g.weather && g.weather.k > 0.5 && p.stateT > 0.5) p.stateT = 0.5;
      } else if (p.state === 'walk' || p.state === 'flee') {
        if (p.state === 'walk' && p.kind === 'civ') updateRoutine(g, p, dt);
        const gd = p.state === 'walk' && p.kind === 'civ' ? p.goalDoor : undefined;
        const gdd = gd ? Math.hypot(gd.x - p.x, gd.z - p.z) : Infinity;
        if (gd && gdd < 26) {
          // Gerçek bina kapısı: kaldırımdan kapıya doğrudan yürü, kapıda içeri gir.
          if (gdd < 1.7) {
            if (p.goalName !== 'iş') g.stats.venueVisits = (g.stats.venueVisits ?? 0) + 1;
            enterBuilding(g, p, p.goalName ?? 'ev', gd);
            if (p.inside) return;
          } else {
            const dx = gd.x - p.x, dz = gd.z - p.z, d = gdd || 0.001;
            mv.x = dx / d; mv.z = dz / d;
            mv.s = 1.5 * (g.weather && g.weather.k > 0.5 ? 1.6 : 1) * p.speedMul;
          }
        } else {
          const [tx, tz, de] = pedTarget(p);
          const dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz) || 1;
          if (de < 2.4) {
            // Sohbet molası semt kimliğine göre: kırsalda çok, merkezde az durup konuşur.
            if (p.state === 'walk' && !p.goalDoor && Math.random() < 0.16 * styleOf(p.district).chat) { p.state = 'chat'; p.stateT = rand(3, 9); const r = Math.random(); p.idleKind = r < 0.35 ? 'phone' : r < 0.6 ? 'look' : r < 0.8 ? 'stretch' : 'talk'; p.lookYaw = p.yaw + (Math.random() < 0.5 ? 1 : -1) * rand(0.6, 2.4); }
            pickPedNext(p);
          } else {
            mv.x = dx / d; mv.z = dz / d;
            // bazı yayalar koşuya çıkar (hızlı yürüyüş), yağmurda herkes acele eder
            const jog = p.kind === 'civ' && p.state === 'walk' && p.speedMul > 1.17;
            mv.s = p.state === 'flee' ? 5.8 : jog ? 3.5 : 1.45 * (g.weather && g.weather.k > 0.5 ? 1.7 : 1) * p.speedMul;
            if (p.state === 'walk' && p.zb) {
              const zb = p.zb, k = p.zs === 0 ? p.zk! : -p.zk!;
              const tx2 = zb.x + zb.nx * (zb.h + 0.9) * k, tz2 = zb.z + zb.nz * (zb.h + 0.9) * k;
              const ddx = tx2 - p.x, ddz = tz2 - p.z, dd = Math.hypot(ddx, ddz) || 1;
              mv.x = ddx / dd; mv.z = ddz / dd; mv.s = 1.6 * p.speedMul;
              if (dd < 0.9) { if (p.zs === 0) p.zs = 1; else { p.zb = undefined; pedPlace(p); } }
              p.rdT = (p.rdT ?? 0) - dt;
              if (p.rdT <= 0) { p.rdT = 0.2; p.rdHere = onAsphalt(p.x, p.z); p.rdDanger = carDanger(g, p); }
              if (p.rdDanger) { if (p.rdHere) mv.s = Math.max(mv.s, 3.4); else if (p.zs === 1) mv.s = 0; }
            } else if (p.state === 'walk') {
              p.rdT = (p.rdT ?? 0) - dt;
              if (p.rdT <= 0) {
                p.rdT = 0.2;
                p.rdHere = onAsphalt(p.x, p.z);
                p.rdAhead = onAsphalt(p.x + mv.x * 1.4, p.z + mv.z * 1.4);
                p.rdDanger = (p.rdHere || p.rdAhead) && carDanger(g, p);
                p.roadT = p.rdHere ? (p.roadT ?? 0) + 0.2 : 0;
                if (p.roadT > 10) {
                  p.roadT = 0;
                  const zb = nearestZebra(p.x, p.z, 45);
                  if (zb) {
                    const side = (p.x - zb.x) * zb.nx + (p.z - zb.z) * zb.nz;
                    p.zb = zb; p.zs = 0; p.zk = side >= 0 ? 1 : -1;
                  } else { pedPlace(p); pickPedNext(p); }
                }
              }
              if (p.rdAhead && !p.rdHere) {
                const zb = nearestZebra(p.x, p.z, 30);
                if (zb) {
                  const side = (p.x - zb.x) * zb.nx + (p.z - zb.z) * zb.nz;
                  p.zb = zb; p.zs = 0; p.zk = side >= 0 ? 1 : -1;
                }
              }
              if (p.rdDanger) {
                if (p.rdHere) mv.s = Math.max(mv.s, 3.4);
                else if (p.rdAhead) mv.s = 0;
              }
            }
            // yakın geçerken selamlaşma (semt kimliğine göre sıklık; 3,5 sn arayla)
            if (p.kind === 'civ' && dp < 6.5 && p.barkT <= 0 && Math.random() < 0.005 * styleOf(p.district).chat) bark(g, p, ['Selam!', 'İyi günler.', 'Merhaba.', 'Güzel gün, değil mi?'][Math.floor(Math.random() * 4)]);
          }
        }
      }
    }
  }

  // ----------------------------------------------------------- takılma çözümü
  p.checkT -= dt;
  if (p.checkT <= 0) {
    p.checkT = 0.7;
    const moved = Math.hypot(p.x - p.lastX, p.z - p.lastZ);
    if (mv.s > 1.2 && moved < 0.15 && p.avoidT <= 0 && p.state !== 'cover') { p.avoidT = 0.9; p.avoidDir = Math.random() < 0.5 ? -1 : 1; p.wpT = 0; }
    p.lastX = p.x; p.lastZ = p.z;
  }

  // ----------------------------------------------------------- hareket
  const frozenPose = p.state === 'cower' || p.state === 'phone' || p.state === 'surrender' || p.state === 'lie' || p.state === 'chat' || p.kind === 'hostage';
  if (frozenPose && p.kind !== 'swimmer') { mv.x = 0; mv.z = 0; mv.s = 0; }
  const target = faceTarget !== null ? faceTarget : (Math.hypot(mv.x, mv.z) > 0.01 && mv.s > 0 ? Math.atan2(mv.x, mv.z) : p.yaw);
  p.yaw += angleDiff(p.yaw, target) * Math.min(1, (faceTarget !== null ? 10 : 9) * dt);
  const cur = Math.hypot(p.vx, p.vz);
  const ns = damp(cur, mv.s, 8, dt);
  if (mv.s > 0) { p.vx = mv.x * ns; p.vz = mv.z * ns; } else { p.vx *= Math.exp(-10 * dt); p.vz *= Math.exp(-10 * dt); }
  const ox = p.x, oz = p.z;
  p.x += p.vx * dt; p.z += p.vz * dt;
  pt.x = p.x; pt.z = p.z;
  // Şezlongta yatanlar şezlong koltuğunun içinde durur: onlar için itme yok.
  if (p.state !== 'lie' && resolveCircle(g.col, pt, 0.36, hit)) { p.x = pt.x; p.z = pt.z; }
  // NPC-NPC çarpışması: birbirinin içinden geçmesin.
  for (const o of g.peds) {
    if (o === p || o.state === 'dead') continue;
    const ddx = p.x - o.x, ddz = p.z - o.z;
    if (Math.abs(ddx) > 0.8 || Math.abs(ddz) > 0.8) continue;
    const dd = Math.hypot(ddx, ddz);
    if (dd > 0.001 && dd < 0.72) {
      const push = (0.72 - dd) * 0.5;
      p.x += (ddx / dd) * push;
      p.z += (ddz / dd) * push;
    }
  }
  if (!inBounds(p.x, p.z)) { p.x = ox; p.z = oz; }
  // ceset: kara/su
  const depth = waterDepth(p.x, p.z);
  let swimming = depth > 1.0;
  if (p.kind === 'civ' || p.kind === 'gang' || p.kind === 'cop' || p.kind === 'boss' || p.kind === 'doc') {
    if (depth > 0.9) { p.x = ox; p.z = oz; swimming = false; } // sivil/silahlı denize girmesin
  }
  // Suya giren ama geri itilen NPC su yüzeyinde kalmasın: konum geri alındıktan
  // sonra yüzdme durumu yeniden ölçülür.
  p.y = swimming ? WATER_Y - 0.22 : groundHeight(p.x, p.z);

  // ----------------------------------------------------------- görünürlük + animasyon
  // Kamera mesafesi + frustum: görünmeyen NPC'nin iskeleti hiç güncellenmez.
  const cdx = p.x - g.camera.position.x, cdz = p.z - g.camera.position.z;
  const cd2 = cdx * cdx + cdz * cdz;
  const pedFar = Math.min(g.isTouch ? 105 : 150, 85 + g.gfx.dist * 0.08);
  const visible = cd2 < 400 || (cd2 < pedFar * pedFar && g.inView(p.x, p.y + 1.1, p.z, 1.6));
  p.model.group.visible = visible;
  // Uzak LOD: 36 m ötesinde ayrıntılı iskelet yerine tek mesh'li ucuz siluet çizilir
  // (histerezis: 30 m'ye yaklaşınca ayrıntılı modele dönülür). Görünmeyen NPC'de
  // iskelet/poz güncellemesi de tamamen durur.
  const lodMesh = m.lod;
  let cheap = false;
  if (lodMesh) {
    const enter = g.isTouch ? 28 * 28 : 36 * 36, exit = g.isTouch ? 22 * 22 : 30 * 30;
    cheap = lodMesh.visible ? cd2 > exit : cd2 > enter;
    if (cheap !== lodMesh.visible) { lodMesh.visible = cheap; m.rig.visible = !cheap; }
  }
  const sp = Math.hypot(p.vx, p.vz);
  if (cheap) {
    // Gölge yok, aksesuar yok, iskelet animasyonu yok. Konum/duruş aynı kalır.
    const cr = p.state === 'cover' || p.stance === 'crouch' ? 0.72 : 1;
    m.group.scale.y = (m.group.scale.y || 1) + (cr - (m.group.scale.y || 1)) * Math.min(1, dt * 6);
    m.group.position.set(p.x, p.y, p.z); m.group.rotation.y = p.yaw;
    // yakın NPC adım sesi (30 m'den uzakta zaten duyulmaz; atla)
    return;
  }
  const sw = Math.sin(p.phase * (3 + sp * 1.5)) * clamp(sp * 0.18, 0, 0.9);
  let rigX = 0, rigY = 0, rigZ = 0;
  m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
  m.armL.rotation.z = 0; m.armR.rotation.z = 0;
  m.guns.forEach((gn) => (gn.visible = false));
  // Prosedürel model: gerçek yürüyüş döngüsü (diz/bilek/dirsek; GLB'de iskelet animasyonu var)
  if (!m.anim) gaitHuman(m, p.phase * (3 + sp * 1.5), sp, sp > 4.6);
  if (swimming || p.kind === 'swimmer') {
    // Kurbağalama: gövde suya yatık, kollar birlikte açılıp toplanır, bacaklar yavaş çırpar;
    // gövde hafif yalpalar ve baş su üstünde kalır (eski düz "yürüme" pozu yerine).
    const ph = p.phase * 2.1, sweep = Math.sin(ph), kick = Math.sin(ph * 2 + 0.8);
    const stroke = sp > 0.4 ? 1 : 0.55;
    rigX = 1.22 + Math.sin(ph) * 0.05; rigY = 0; rigZ = Math.sin(ph * 0.5) * 0.1;
    m.armL.rotation.x = -2.35 + sweep * 0.85 * stroke; m.armR.rotation.x = m.armL.rotation.x;
    m.armL.rotation.z = -0.5 - sweep * 0.5 * stroke; m.armR.rotation.z = 0.5 + sweep * 0.5 * stroke;
    m.legL.rotation.x = 0.25 + kick * 0.45 * stroke; m.legR.rotation.x = 0.25 - kick * 0.45 * stroke;
    m.legL.rotation.z = 0.12; m.legR.rotation.z = -0.12;
    if (sp > 0.5 && Math.random() < 0.1) g.fx.smokePuff(p.x - Math.sin(p.yaw) * 0.6, WATER_Y + 0.06, p.z - Math.cos(p.yaw) * 0.6, 0, 0.5, 0, 0.35, 0.5, 0xeaf6ff, 0.4);
  } else if (p.dance) {
    // Parti/konser dansı: kollar yukarıda, kalça ve omuz salınımı, hafif zıplama.
    const d = Math.sin(p.phase * 6.2), d2 = Math.sin(p.phase * 3.1 + 1.2);
    m.armL.rotation.x = -2.25 + d * 0.7; m.armR.rotation.x = -2.25 - d * 0.7;
    m.armL.rotation.z = 0.45; m.armR.rotation.z = -0.45;
    m.legL.rotation.x = d * 0.28; m.legR.rotation.x = -d * 0.28;
    rigY = Math.abs(d2) * 0.07; rigZ = d2 * 0.14; rigX = 0.05;
  } else if (p.state === 'lie') {
    // Şezlongta uzanma: sırtüstü, bir dirsek başın altında, bacaklar hafif bükük; yavaş nefes.
    const br = Math.sin(g.time * 1.6 + p.phase) * 0.02;
    rigX = -Math.PI / 2 * 0.97; rigY = 0.16 + br; rigZ = -0.2;
    m.armL.rotation.x = -1.15; m.armL.rotation.z = 0.55;
    m.armR.rotation.x = -0.25 + br; m.armR.rotation.z = -0.28;
    m.legL.rotation.x = 0.16; m.legR.rotation.x = -0.22; m.legL.rotation.z = 0.1; m.legR.rotation.z = -0.05;
  } else if (p.state === 'surrender') {
    m.armL.rotation.x = -2.9; m.armR.rotation.x = -2.9; m.armL.rotation.z = 0.35; m.armR.rotation.z = -0.35; m.legL.rotation.x = 0; m.legR.rotation.x = 0;
  } else if (p.state === 'cower') {
    rigX = m.anim ? 0.25 : 0.55; rigY = m.anim ? 0 : -0.3; m.legL.rotation.x = -1.1; m.legR.rotation.x = -1.1;
    m.armL.rotation.x = -2.4; m.armR.rotation.x = -2.4; m.armL.rotation.z = 0.3; m.armR.rotation.z = -0.3;
  } else if (p.script?.arrived && p.script.pose === 'cower') {
    rigX = m.anim ? 0.25 : 0.5; rigY = m.anim ? 0 : -0.35; m.legL.rotation.x = -1.2; m.legR.rotation.x = -1.2;
    m.armL.rotation.x = -1.2 + Math.sin(p.phase * 2.4) * 0.25; m.armR.rotation.x = -1.2 - Math.sin(p.phase * 2.4) * 0.25;
  } else if (p.script?.arrived && (p.script.pose === 'phone' || p.script.pose === 'aim')) {
    m.armR.rotation.x = p.script.pose === 'aim' ? -1.5 : -2.3; m.armL.rotation.x = p.script.pose === 'aim' ? -1.4 : 0; m.legL.rotation.x = 0; m.legR.rotation.x = 0;
  } else if (p.state === 'phone') {
    m.armR.rotation.x = -2.3; m.armR.rotation.z = -0.25; m.armL.rotation.x = 0; m.legL.rotation.x = 0; m.legR.rotation.x = 0;
  } else if (p.state === 'chat' && p.idleKind === 'phone') {
    m.armR.rotation.x = -2.3; m.armR.rotation.z = -0.25; m.armL.rotation.x = 0; m.legL.rotation.x = 0; m.legR.rotation.x = 0;
  } else if (p.state === 'chat' && p.idleKind === 'stretch') {
    const s2 = Math.sin(g.time * 1.4 + p.phase); m.armL.rotation.x = -2.9 + s2 * 0.2; m.armR.rotation.x = -2.9 - s2 * 0.2; m.legL.rotation.x = 0; m.legR.rotation.x = 0;
  } else if (p.state === 'chat' && p.idleKind === 'look') {
    m.armL.rotation.x = 0.1; m.armR.rotation.x = -0.15; m.armR.rotation.z = -0.15; m.legL.rotation.x = 0; m.legR.rotation.x = 0;
  } else if (p.state === 'chat') {
    m.armL.rotation.x = -0.9 + Math.sin(p.phase * 3) * 0.3; m.armR.rotation.x = -0.6; m.legL.rotation.x = 0; m.legR.rotation.x = 0;
  } else if ((p.reachT ?? 0) > 0) {
    // Uzanma: otobüs kapısına/tezgâha doğru tek kol öne uzanır, omuz hafif döner.
    p.reachT = Math.max(0, (p.reachT ?? 0) - dt);
    const rr = Math.sin(p.phase * 3.4) * 0.05;
    m.armR.rotation.x = -1.5 + rr; m.armR.rotation.z = 0.12;
    m.armL.rotation.x = -0.35 + rr * 0.5; m.armL.rotation.z = -0.08;
    m.legL.rotation.x = 0; m.legR.rotation.x = 0;
    rigX = 0.05; rigZ = -0.04;
  } else if (aiming) {
    m.armR.rotation.x = -Math.PI / 2 - p.aimPitch; m.armL.rotation.x = -Math.PI / 2.4; m.armL.rotation.z = 0.25;
    m.guns.forEach((gn, i) => (gn.visible = i === p.weapon));
  } else if (m.anim) {
    m.armL.rotation.x = -sw * 0.9; m.armR.rotation.x = sw * 0.9;
    if ((p.kind === 'gang' || p.kind === 'boss' || (p.kind === 'cop' && p.state === 'arrest')) && p.state !== 'idle') m.guns.forEach((gn, i) => (gn.visible = i === p.weapon && p.kind !== 'cop'));
  }
  m.rig.position.y = (m.anim ? rigY : m.rig.position.y + rigY) + (p.state === 'flee' ? Math.abs(Math.sin(p.phase * 10)) * 0.05 : 0);
  m.rig.position.z = rigZ;
  m.rig.rotation.x = (m.anim ? rigX : m.rig.rotation.x + rigX) + (p.state === 'flee' && !swimming ? 0.18 : 0);
  m.group.position.set(p.x, p.y, p.z); m.group.rotation.y = p.yaw;
  if (m.anim && visible) {
    const an = m.anim;
    if (swimming || p.kind === 'swimmer') an.play('walk', 1.4);
    else if (p.state === 'lie') an.play('idle', 0.6);
    else if (sp > 3.6) an.play('run', clamp(sp / 4.6, 0.7, 1.6));
    else if (sp > 0.25) an.play('walk', clamp(sp / 1.6, 0.5, 1.9));
    else an.play('idle', 1);
    an.pose = p.script?.arrived && p.script.pose && p.script.pose !== 'none' ? p.script.pose : (p.reachT ?? 0) > 0 ? 'aim' : aiming ? 'aim' : p.state === 'surrender' ? 'up' : p.state === 'phone' ? 'phone' : p.state === 'cower' ? 'cower' : 'none';
    an.pitch = p.aimPitch;
    // animasyon LOD: mesafeye göre kademeli (glbmodels.animLodStep) — yakın her kare,
    // uzak biriken dt ile seyrek; zaman tabanlı olduğu için kare hızına takılmaz.
    const step = animLodStep(cd2);
    if (step <= 0) { p.lodT = 0; an.update(dt); }
    else {
      p.lodT = (p.lodT ?? 0) + dt;
      if (p.lodT >= step) { an.update(p.lodT); p.lodT = 0; }
    }
  }
  // yakın NPC adımları: 12 m içinde duyulur (ses motoru kategori tavanıyla sınırlar)
  if (sp > 0.6 && !swimming) {
    p.stepT = (p.stepT ?? Math.random()) + sp * dt;
    if (p.stepT > 1.7) {
      p.stepT = 0;
      const sdx = p.x - g.camera.position.x, sdz = p.z - g.camera.position.z;
      if (sdx * sdx + sdz * sdz < 144) g.audio.footstep(sp > 3.6, p.x < -338 ? 'sand' : 'stone', { x: p.x, y: p.y + 0.1, z: p.z });
    }
  }
  // mesafe LOD: 40 m ötede gölge atmaz (gölge geçişi üçte bire iner); görünürlük yukarıda
  // frustum + mesafeyle verildi.
  // Çömelme: siperdeyken VE eğil-duruşundayken model alçalır (crouch hissi).
  const crouch = p.state === 'cover' || p.stance === 'crouch' ? 0.72 : 1;
  p.model.group.scale.y = (p.model.group.scale.y || 1) + (crouch - (p.model.group.scale.y || 1)) * Math.min(1, dt * 6);
  setShadow(p.model.group, cd2 < 1600);
  // Aksesuar (şapka/gözlük/çanta) 50 m ötesinde gizlenir: ped başına ~3 çizim çağrısı kazanç
  p.gearT = (p.gearT ?? 0) - dt;
  if (p.gearT <= 0) {
    p.gearT = 0.5;
    const on = cd2 < 2500;
    if (p.gearOn !== on) {
      p.gearOn = on;
      m.group.traverse((o) => { if (o.userData.gear) o.visible = on; });
    }
  }
}
