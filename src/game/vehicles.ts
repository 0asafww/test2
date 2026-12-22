import * as THREE from 'three';
import { ROADS } from './roadgraph';
import type { Game } from './Game';
import type { Car, Ped } from './types';
import { clamp, angleDiff, damp, resolveCircle, groundHeight, inBounds, lineBlocked, rayBox, waterDepth, WATER_Y, boatBounds } from './physics';
import { setShadow } from './glbmodels';
import { CAR_SPECS } from './carspecs';

const hit = { nx: 0, nz: 0, pen: 0 };
const pt = { x: 0, z: 0 };
const HEAD_ON = new THREE.Color(2.4, 2.1, 1.6), HEAD_OFF = new THREE.Color(0.12, 0.12, 0.13);
const TAIL_ON = new THREE.Color(3, 0.1, 0.1), TAIL_DIM = new THREE.Color(0.5, 0.03, 0.03), TAIL_OFF = new THREE.Color(0.15, 0.02, 0.02);
const RED = new THREE.Color(4, 0.1, 0.1), BLUE = new THREE.Color(0.1, 0.3, 4), DARK = new THREE.Color(0.05, 0.05, 0.08);

function aiDrive(g: Game, c: Car, dt: number) {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  const vF = c.vx * fx + c.vz * fz;
  const busMode = c.mode === 'bus' && !!c.dest;
  const disp = c.mode === 'dispatch' && !!c.dest;
  const chasing = !busMode && (c.mode === 'chase' || disp);
  let tx = 0, tz = 0, vt = 12;
  c.thinkT -= dt;
  const tg = disp || busMode ? c.dest! : g.targetPos;
  const tvel = disp || busMode ? { x: 0, z: 0 } : g.targetVel;
  if (busMode) {
    // NPC otobüsü: yol kenarını (şerit çizgisini) izleyerek durağa yaklaşır,
    // durur, sonra sıradaki durağa gider. Düz düğüm çizgisi kesilmez; viraj
    // ve kavşaklarda yol grafiğinin kenar noktaları takip edilir.
    const d = Math.hypot(tg.x - c.x, tg.z - c.z);
    let [ax, az, de] = ROADS.advance(c, 10 + Math.max(0, vF) * 0.7);
    if (de < 15) { ROADS.pickNext(c, ROADS.nearest(tg.x, tg.z)); [ax, az] = ROADS.advance(c, 10 + Math.max(0, vF) * 0.7); }
    tx = ax; tz = az;
    if (d < 18) { tx = tg.x; tz = tg.z; }
    vt = Math.min(9.5, Math.max(0.6, (d - 8) * 0.75));
    if (d < 9.5 || (c.dwell ?? 0) > 0) vt = 0;
    const stop = ROADS.stopDistance(c, g.time);
    if (stop !== null) { vt = Math.min(vt, Math.sqrt(8 * Math.max(0, stop - c.halfLen - 0.65))); c.waitRed = 1; }
  } else if (chasing) {
    const d = Math.hypot(tg.x - c.x, tg.z - c.z);
    if (c.thinkT <= 0) { c.thinkT = 0.35; c.clear = d < 110 && !lineBlocked(g.col, c.x, c.z, tg.x, tg.z, 0.8); }
    if (c.clear) {
      tx = tg.x + tvel.x * 0.5; tz = tg.z + tvel.z * 0.5; vt = disp ? 22 : 25 + g.stars * 2;
      if (disp) vt = Math.min(vt, Math.max(0, 1.2 + (d - 12) * 0.9));
      else if (d < 14 && !g.inCar) vt = 8;
      // Oyuncu araçtayken polis tampon yapmaz: güvenli mesafede izler.
      if (!disp && g.inCar && d < 26) {
        const ux = (tg.x - c.x) / (d || 1), uz = (tg.z - c.z) / (d || 1), keep = 10;
        tx = tg.x - ux * keep; tz = tg.z - uz * keep;
        vt = Math.min(vt, Math.max(0, Math.hypot(g.targetVel.x, g.targetVel.z) + 3));
        if (d < keep + 2) vt = 0;
      }
    } else {
      vt = 20;
      if (disp) {
        // Ortak yol grafiği (A*): hedefe en kısa kavşak dizisini izle
        const path = ROADS.path(ROADS.nearest(c.x, c.z), ROADS.nearest(tg.x, tg.z));
        if (path && path.length) {
          const n0 = ROADS.nodes[path[0]], n1 = ROADS.nodes[path[1] ?? path[0]];
          const ahead = (n0.x - c.x) * fx + (n0.z - c.z) * fz > 4 && Math.hypot(n0.x - c.x, n0.z - c.z) > 11;
          const nn = ahead ? n0 : n1; tx = nn.x; tz = nn.z;
        } else { tx = tg.x; tz = tg.z; }
      } else {
        let [ax, az, de] = ROADS.advance(c, 12);
        if (de < 11) { ROADS.pickNext(c, ROADS.nearest(tg.x, tg.z)); [ax, az] = ROADS.advance(c, 12); }
        tx = ax; tz = az;
      }
    }
  } else {
    let [ax, az, de] = ROADS.advance(c, 10 + Math.max(0, vF) * 0.6);
    const stop = c.fleeing ? null : ROADS.stopDistance(c, g.time);
    if (de < 9 && stop === null) { ROADS.pickNext(c); [ax, az] = ROADS.advance(c, 10); }
    tx = ax; tz = az;
    const e = ROADS.edges[c.edge];
    vt = e.lanes >= 4 ? 11.5 : 8.2;
    if (c.type === 'van') vt *= 0.86;
    if (c.fleeing) vt = 26;
    if (stop !== null) { c.waitRed = 1; vt = Math.min(vt, Math.sqrt(8 * Math.max(0, stop - c.halfLen - 0.65))); }
  }
  const ang = Math.atan2(tx - c.x, tz - c.z);
  const diff = angleDiff(c.yaw, ang);
  let steer = clamp(-diff * 2.2, -1, 1);
  if (!chasing) vt *= 1 - Math.min(0.65, Math.abs(diff) * 0.7);
  else vt *= 1 - Math.min(0.5, Math.abs(diff) * 0.45);

  // Engel algılama
  let block = false, playerBlock = false, swerve = 0, blocker: Ped | null = null;
  const look = 7 + Math.max(0, vF) * 0.9;
  const rx = -fz, rz = fx;
  const chk = (x: number, z: number, wid: number, isPlayer = false, ped?: Ped) => {
    const dx = x - c.x, dz = z - c.z;
    const lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
    if (lf > 1 && lf < look && Math.abs(lr) < wid) { block = true; if (isPlayer) playerBlock = true; if (ped) blocker = ped; }
  };
  for (const o of g.cars) {
    if (o === c || (chasing && c.clear && o.driver === 'player' && !g.inCar)) continue;
    if (o.driver === 'none' && o.type !== 'boat' && Math.abs(o.vx) + Math.abs(o.vz) < 0.6) {
      const dx = o.x - c.x, dz = o.z - c.z, lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
      if (lf > 1 && lf < look) {
        const wid = c.halfW + o.halfW + 0.35;
        if (Math.abs(lr) < wid) { block = true; if (Math.abs(lr) > 0.25) swerve = Math.max(swerve, 1) * (lr > 0 ? -1 : 1); }
        else if (Math.abs(lr) < wid + 1.2) swerve = lr > 0 ? -0.35 : 0.35;
      }
      continue;
    }
    chk(o.x, o.z, 2.4, o.driver === 'player');
  }
  if (!chasing || !c.clear || disp) {
    for (const p of g.peds) if (p.state !== 'dead') chk(p.x, p.z, 2.1, false, p);
    if (!g.inCar) chk(g.player.x, g.player.z, 1.9, true);
  }
  if (blocker && c.blocked > 2.2) {
    const bp = blocker as Ped;
    bp.state = 'flee'; bp.fear = 5; bp.thx = c.x; bp.thz = c.z;
  }
  if (swerve !== 0 && c.blocked > 1.5) steer = clamp(steer + swerve * 0.9, -1, 1);
  let thr = clamp((vt - vF) * 0.5, -1, 1), brake = 0;
  if (block && (playerBlock || !(chasing && c.clear && g.stars >= 2 && look > 12))) { thr = 0; brake = 1; c.blocked += dt; } else c.blocked = Math.max(0, c.blocked - dt);
  if (vF > vt + 4) brake = 0.5;
  if (c.waitRed && vF > vt + 0.4) { brake = Math.max(brake, clamp((vF - vt) * 0.4, 0.25, 1)); thr = 0; }
  if (c.waitRed && vt < 2 && vF > 0.3) { brake = Math.max(brake, 0.7); thr = 0; }
  c.waitRed = 0;
  // sıkışma
  if (Math.abs(vF) < 1 && thr > 0.2 && !block) c.stuck += dt; else c.stuck = Math.max(0, c.stuck - dt);
  if (c.blocked > 4.5 && !chasing) { c.blocked = 0; c.reverse = 1.2; c.revSteer = Math.random() < 0.5 ? -1 : 1; }
  if (c.stuck > 1.6) { c.stuck = 0; c.reverse = 1.3; c.revSteer = Math.random() < 0.5 ? -1 : 1; }
  c.jam = block && Math.abs(vF) < 0.5 ? (c.jam ?? 0) + dt : Math.max(0, (c.jam ?? 0) - dt * 2);
  if (c.jam > 9 && c.reverse <= 0) { c.jam = 5; c.reverse = 2; c.revSteer = Math.random() < 0.5 ? -1 : 1; }
  if (c.jam > 6 && !c.keep && !disp) {
    const cd = Math.hypot(c.x - g.camera.position.x, c.z - g.camera.position.z);
    if (cd > 70) { g.removeCar(c); return; }
  }
  if (c.reverse > 0) { c.reverse -= dt; thr = -0.8; brake = 0; steer = c.revSteer; }
  c.throttle = thr; c.steer = steer; c.brake = brake; c.hand = false;
}

export function circlesOf(c: Car): number[] {
  const l = c.halfLen - c.halfW;
  return c.type === 'van' ? [-l, 0, l] : [-l, l];
}

function stepBoat(g: Game, c: Car, dt: number) {
  if (c.driver === 'none') { c.throttle = 0; c.steer = 0; c.brake = 0.1; c.hand = false; }
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
  let vF = c.vx * fx + c.vz * fz, vR = c.vx * rx + c.vz * rz;
  const sp = Math.abs(vF);
  const inWater = waterDepth(c.x, c.z) > 0.7;
  let thr = c.throttle;
  if (c.dead || !inWater) thr = 0;
  if (thr > 0.01) vF += thr * c.accel * Math.max(0, 1 - sp / c.maxSpeed) * dt;
  else if (thr < -0.01) vF += thr * c.accel * 0.5 * Math.max(0, 1 - sp / (c.maxSpeed * 0.3)) * dt;
  if (c.brake > 0) vF *= Math.exp(-c.brake * 1.2 * dt);
  vF *= Math.exp((inWater ? -0.22 : -3.5) * dt);
  vR *= Math.exp(-(c.hand ? 0.7 : 1.5) * dt);
  c.vx = fx * vF + rx * vR; c.vz = fz * vF + rz * vR;
  c.steerCur = damp(c.steerCur, c.steer * 0.7, 6, dt);
  const yt = sp < 0.5 ? 0 : (-c.steerCur * vF) / 3.4;
  c.yawRate = damp(c.yawRate, yt, 4, dt);
  c.yaw += c.yawRate * dt;
  const ox = c.x, oz = c.z;
  c.x += c.vx * dt; c.z += c.vz * dt;
  if (waterDepth(c.x, c.z) < 0.35 || !boatBounds(c.x, c.z)) { c.x = ox; c.z = oz; c.vx *= -0.25; c.vz *= -0.25; if (sp > 4 && c.driver === 'player') g.carImpact(c, sp * 0.4, c.x, c.z); }
  // kara kolonları (iskele vb.)
  const fx2 = Math.sin(c.yaw), fz2 = Math.cos(c.yaw);
  for (const o of circlesOf(c)) {
    pt.x = c.x + fx2 * o; pt.z = c.z + fz2 * o;
    const px0 = pt.x, pz0 = pt.z;
    if (resolveCircle(g.col, pt, c.halfW - 0.05, hit, c.y)) { c.x += pt.x - px0; c.z += pt.z - pz0; c.vx *= 0.6; c.vz *= 0.6; }
  }
  const bob = Math.sin(g.time * 1.7 + c.id) * 0.06;
  c.y = WATER_Y - 0.12 + bob;
  c.skid = 0; c.lastVF = vF;
  const aF = (vF - c.lastVF);
  void aF;
  c.pitch = damp(c.pitch, clamp(-thr * 0.06 - (sp / c.maxSpeed) * 0.05, -0.12, 0.1), 3, dt);
  c.roll = damp(c.roll, clamp(c.yawRate * vF * 0.004, -0.2, 0.2), 4, dt);
  c.rollV = damp(c.rollV, 0, 2, dt);
  const m = c.model;
  m.group.position.set(c.x, c.y, c.z);
  m.group.rotation.set(0, c.yaw, 0);
  m.body.rotation.set(c.pitch + Math.sin(g.time * 1.3 + c.id) * 0.01, 0, c.roll + Math.sin(g.time * 1.1 + c.id) * 0.015);
  c.wakeT = (c.wakeT ?? 0) - dt;
  if (sp > 3 && inWater && c.wakeT <= 0) {
    c.wakeT = 0.05;
    const bx = c.x - fx2 * (c.halfLen - 0.4), bz = c.z - fz2 * (c.halfLen - 0.4);
    g.fx.smokePuff(bx + (Math.random() - 0.5), WATER_Y + 0.1, bz + (Math.random() - 0.5), -c.vx * 0.05, 0.5, -c.vz * 0.05, 0.9 + sp * 0.03, 0.9, 0xe8f4ff, 0.5);
  }
  if (c.hp < c.maxHp * 0.3 || c.dead) {
    c.smokeT -= dt;
    if (c.smokeT <= 0) { c.smokeT = c.dead ? 0.07 : 0.16; g.fx.smokePuff(c.x - fx2 * 2.5, c.y + 1.2, c.z - fz2 * 2.5, 0, 1.8, 0, c.dead ? 1.8 : 1.1, 2, c.dead ? 0x1c1c1c : 0x8a8a8a, c.dead ? 0.7 : 0.5); if (c.dead && !c.exploded) g.fx.fireBall(c.x, c.y + 1.0, c.z, 0, 1.6, 0, 1.0, 0.5); }
  }
  if (c.dead && !c.exploded) { c.burn += dt; if (c.burn > 3.2) g.explode(c.x, c.y + 0.8, c.z, 9.5, 120, c.lastHit > 0 ? 'player' : 'world', c); }
  if (c.exploded) { c.sink = (c.sink ?? 0) + dt; m.group.position.y -= Math.min(2.5, c.sink * 0.6); }
  {
    const dc = Math.hypot(c.x - g.camera.position.x, c.z - g.camera.position.z);
    const carFar = Math.min(320, 170 + g.gfx.dist * 0.17);
    m.group.visible = dc < 40 || c === g.inCar || (dc < carFar && g.inView(c.x, c.y + 1, c.z, 5));
  }
}

const GEAR_RATIOS = [3.35, 2.05, 1.42, 1.06, 0.84, 0.68];

function torqueAt(x: number) {
  const k = clamp((x - 0.1) / 0.86, 0, 1);
  return 0.62 + 0.38 * Math.sin(Math.PI * Math.pow(k, 0.8));
}

function tireCurve(a: number) {
  return Math.sin(1.42 * Math.atan(7.0 * a));
}

function initCarState(c: Car) {
  if (c.gear !== undefined) return;
  c.gear = 0; c.rpm = CAR_SPECS[c.type].rpmMax * 0.13; c.shiftT = 0; c.spin = 0; c.lock = 0;
  c.slipF = 0; c.slipR = 0; c.markT = 0; c.heave = 0; c.heaveV = 0; c.lastAx = 0; c.lodOn = false;
}

function applyCarLod(g: Game, c: Car, dt: number) {
  const m = c.model;
  if (!m.lod) return;
  const dc = Math.hypot(c.x - g.camera.position.x, c.z - g.camera.position.z);
  const far = dc > 75 && c !== g.inCar;
  if (c.lodOn === far) return;
  c.lodOn = far;
  m.lod.visible = far;
  m.body.visible = !far;
  if (m.detail) m.detail.visible = !far;
  void dt;
}

function stepMoto(g: Game, c: Car, dt: number) {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
  const vF = c.vx * fx + c.vz * fz;
  const sp = Math.abs(vF);
  let vR = c.vx * rx + c.vz * rz;
  const thr = c.throttle, brake = c.brake, hand = c.hand;
  const toZero = (v: number, a: number) => (v > 0 ? Math.max(0, v - a) : Math.min(0, v + a));
  let accel = 0;
  if (thr > 0.01) {
    if (vF < -0.5) accel = thr * c.accel * 1.8;
    else accel = thr * c.accel * Math.max(0, 1 - sp / c.maxSpeed);
  } else if (thr < -0.01) {
    if (vF > 0.5) accel = thr * c.accel * 1.8;
    else accel = thr * c.accel * 0.55 * Math.max(0, 1 - sp / (c.maxSpeed * 0.28));
  }
  let nvF = vF + accel * dt;
  const brakeF = 30 * brake * (1 - Math.min(0.35, Math.abs(c.steerCur) * Math.max(0, sp - 10) * 0.05));
  if (brake > 0) nvF = toZero(nvF, brakeF * dt);
  if (hand) nvF = toZero(nvF, 3.5 * dt);
  if (Math.abs(thr) < 0.01) nvF = toZero(nvF, 2.6 * dt);
  nvF -= Math.sign(nvF) * Math.min(Math.abs(nvF), 0.0016 * nvF * nvF) * dt;
  nvF *= Math.exp(-0.03 * dt);
  if (c.vy > -2 && c.y - (c.lastGh ?? c.y) < 0.35) nvF -= Math.sin(c.tp ?? 0) * 9.81 * 0.4 * dt;
  const wet = g.weather ? g.weather.k : 0;
  const mu = 1.12 - wet * 0.5;
  const maxS = 0.9 / (1 + sp * 0.115);
  c.steerCur = damp(c.steerCur, c.steer * maxS, 12, dt);
  let yt = sp < 0.25 ? 0 : (-c.steerCur * nvF) / 1.42;
  const aLat = Math.abs(yt * nvF), aMax = mu * 9.81;
  let skid = 0;
  if (aLat > aMax) {
    yt *= aMax / aLat;
    vR += Math.sign(yt) * Math.min(6, (aLat - aMax) * 0.5);
    skid = clamp((aLat - aMax) / 3, 0, 1);
  }
  if (brake > 0.5 && sp > 14 && Math.abs(c.steerCur) > 0.25) skid = Math.max(skid, 0.5);
  c.yawRate = damp(c.yawRate, yt, 13, dt);
  vR *= Math.exp(-6 * dt);
  c.roll = damp(c.roll, Math.atan2(-c.yawRate * nvF, 9.81), 9, dt);
  c.skid = skid;
  c.vx = fx * nvF + rx * vR; c.vz = fz * nvF + rz * vR;
  c.yaw += c.yawRate * dt;
  c.x += c.vx * dt; c.z += c.vz * dt;
  c.rpm = clamp((Math.abs(nvF) / 1.42) * 0.5 * 60, 1200, 11000);
  c.gear = Math.min(5, Math.floor(Math.abs(nvF) / 11));
  c.lastVF = nvF;
}

export function stepCar(g: Game, c: Car, dt: number) {
  if (c.type === 'boat') { stepBoat(g, c, dt); return; }
  if (c.driver === 'ai' || c.driver === 'cop') aiDrive(g, c, dt);
  else if (c.driver === 'none') { c.throttle = 0; c.steer = 0; c.brake = 0.1; c.hand = Math.hypot(c.vx, c.vz) < 12; }
  if (c.dead) { c.throttle = 0; c.brake = 0.1; c.hand = false; }
  initCarState(c);
  const spec = CAR_SPECS[c.type];
  const sdt = Math.min(dt, 1 / 30);
  c.skid = 0;
  let vF = 0;
  const fx0 = Math.sin(c.yaw), fz0 = Math.cos(c.yaw);
  if (c.type === 'moto') {
    stepMoto(g, c, sdt);
    vF = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
  } else {
    const fx = fx0, fz = fz0, rx = -fz, rz = fx;
    let u = c.vx * fx + c.vz * fz, v = c.vx * rx + c.vz * rz;
    const sp = Math.abs(u);
    const thr = c.throttle, brake = c.brake, hand = c.hand;
    const wet = g.weather ? g.weather.k : 0;
    const L = spec.wheelbase, R = spec.wheelR;
    const a = L * 0.48, b = L - a;
    const track = Math.max(0.5, spec.wid - 0.24);
    const halfTrack = track * 0.5;
    const mass = c.mass;
    const mu = spec.grip * (1 - wet * 0.16);
    const gearRatios = GEAR_RATIOS.slice(0, spec.gears);
    const topR = gearRatios[gearRatios.length - 1];
    const finalDrive = (spec.rpmMax * 0.86 * 2 * Math.PI * R) / (60 * spec.maxSpeed * topR);
    const tPeak = (c.accel * mass * R) / (gearRatios[0] * finalDrive * 0.95);
    const maxS = 0.58 / (1 + sp * 0.14);
    c.steerCur = damp(c.steerCur, c.steer * maxS, 10, sdt);
    const delta = c.steerCur;
    c.shiftT = Math.max(0, (c.shiftT ?? 0) - sdt);
    const reversing = u < -0.4 || (thr < -0.05 && u < 1.0);
    let gear = c.gear!;
    let rpmTarget = spec.rpmMax * 0.13;
    if (reversing) {
      rpmTarget = clamp(spec.rpmMax * (0.2 + Math.abs(u) / (spec.maxSpeed * 0.3) * 0.6), spec.rpmMax * 0.13, spec.rpmMax * 0.8);
    } else {
      const gr = gearRatios[gear] * finalDrive;
      rpmTarget = Math.max(spec.rpmMax * 0.13, (Math.abs(u) / R) * gr * (60 / (2 * Math.PI)));
      if (thr > 0.1 && sp < 7) rpmTarget = Math.max(rpmTarget, spec.rpmMax * (0.34 + 0.24 * thr) + c.spin! * spec.rpmMax * 0.3);
      if (c.shiftT > 0) rpmTarget *= 0.78;
      if (c.shiftT <= 0) {
        if (rpmTarget > spec.rpmMax * 0.87 && gear < gearRatios.length - 1) { gear++; c.shiftT = 0.2; rpmTarget *= 0.68; }
        else if (gear > 0 && rpmTarget < spec.rpmMax * 0.3 && (thr < 0.2 || brake > 0.1)) { gear--; c.shiftT = 0.14; }
      }
    }
    c.gear = gear;
    c.rpm = damp(c.rpm!, clamp(rpmTarget, spec.rpmMax * 0.1, spec.rpmMax * 1.02), 12, sdt);
    const rpmX = c.rpm! / spec.rpmMax;
    const limiter = gear === gearRatios.length - 1 && rpmX > 0.88 ? clamp(1 - (rpmX - 0.88) * 60, 0, 1) : 1;
    const shiftCut = (c.shiftT > 0 ? 0.15 : 1) * limiter;
    const g0 = 9.81;
    const hcg = spec.len > 7 ? 0.7 : c.type === 'suv' || c.type === 'van' || c.type === 'ambulance' ? 0.58 : 0.46;
    const transfer = mass * (c.lastAx ?? 0) * hcg / L;
    const Fzf = Math.max(mass * g0 * 0.12, mass * g0 * (b / L) - transfer);
    const Fzr = Math.max(mass * g0 * 0.12, mass * g0 * (a / L) + transfer);
    let Fdrive = 0;
    let spinTarget = 0;
    if (reversing) {
      if (thr < -0.05) Fdrive = thr * Math.max(0.3, 1 - Math.abs(u) / (spec.maxSpeed * 0.3)) * c.accel * mass * 0.55 * shiftCut;
    } else if (thr > 0.01) {
      const req = thr * tPeak * torqueAt(rpmX) * gearRatios[gear] * finalDrive / R * shiftCut;
      const driveLoad = spec.drive === 'FWD' ? Fzf : spec.drive === 'RWD' ? Fzr : Fzf * 0.42 + Fzr * 0.58;
      const maxTrac = mu * driveLoad;
      const excess = Math.abs(req) - maxTrac;
      spinTarget = excess > 0 ? clamp(excess / (Math.abs(req) + maxTrac + 0.5), 0, 0.85) : 0;
      if (excess > 0 && spec.drive === 'AWD') spinTarget *= 0.6;
      Fdrive = Math.sign(req) * Math.min(Math.abs(req), maxTrac);
    }
    c.spin = damp(c.spin!, spinTarget, 7, sdt);
    const lockTarget = (hand && sp > 2) || (brake > 0.94 && sp > 4 && spec.grip < 1.1) ? 1 : 0;
    c.lock = damp(c.lock!, lockTarget, 12, sdt);
    const nfx = fx, nfz = fz;
    const wF = Math.sin(c.yaw + c.yawRate * 0.5 * sdt), wFz = Math.cos(c.yaw + c.yawRate * 0.5 * sdt);
    const wrx = -wFz, wrz = wF;
    const hFL = groundHeight(c.x + nfx * a - wrx * halfTrack, c.z + nfz * a - wrz * halfTrack, c.y);
    const hFR = groundHeight(c.x + nfx * a + wrx * halfTrack, c.z + nfz * a + wrz * halfTrack, c.y);
    const hRL = groundHeight(c.x - nfx * b - wrx * halfTrack, c.z - nfz * b - wrz * halfTrack, c.y);
    const hRR = groundHeight(c.x - nfx * b + wrx * halfTrack, c.z - nfz * b + wrz * halfTrack, c.y);
    const ghF = (hFL + hFR) * 0.5, ghR = (hRL + hRR) * 0.5;
    const grade = Math.atan2(ghF - ghR, L);
    const brakeDecel = brake * spec.brakeG * g0;
    const handDecel = hand && sp > 0.25 ? 6 : 0;
    const engineBrake = Math.abs(thr) < 0.05 && !reversing ? (1.1 + 0.55 * gear) * clamp(sp / 6, 0, 1) : 0;
    const resist = brakeDecel + handDecel + engineBrake + 0.014 * g0;
    const signU = u > 0.05 ? 1 : u < -0.05 ? -1 : 0;
    const dragAcc = 0.00042 * u * Math.abs(u) * (spec.wid * spec.len / 9);
    const uSafe = Math.max(Math.abs(u), 1.0);
    const alphaF = Math.atan2(v - a * c.yawRate, uSafe) - delta * Math.sign(u || 1);
    const alphaR = Math.atan2(v + b * c.yawRate, uSafe);
    const fade = clamp(Math.hypot(u, v) / 0.85, 0, 1);
    const muF = mu * (1 - c.lock! * 0.3) * (spec.drive === 'FWD' ? 1 - c.spin! * 0.28 : 1);
    const muR = mu * (1 - c.lock! * 0.7) * (spec.drive === 'FWD' ? 1 : 1 - c.spin! * 0.5);
    const Fyf = -muF * Fzf * tireCurve(alphaF) * fade;
    const Fyr = -muR * Fzr * tireCurve(alphaR) * fade;
    const Fy = Fyf * Math.cos(delta) + Fyr;
    const Mz = -a * Fyf * Math.cos(delta) + b * Fyr;
    const izz = mass * (L * L + track * track) / 12 * 1.45;
    const ax = (Fdrive - signU * resist * mass) / mass - dragAcc - Math.sin(grade) * g0;
    const w0 = c.yawRate;
    let u2 = u + (ax - v * w0) * sdt;
    let v2 = v + (Fy / mass + u * w0) * sdt;
    c.yawRate = clamp(c.yawRate + (Mz / izz) * sdt, -2.8, 2.8);
    const totSp = Math.hypot(u, v);
    if (brake > 0.05 && totSp < 0.6 && Math.abs(thr) < 0.05) {
      const k = Math.exp(-20 * sdt);
      u2 *= k; v2 *= k; c.yawRate *= k;
    }
    if (hand && totSp < 0.8 && Math.abs(thr) < 0.05) { const k = Math.exp(-16 * sdt); u2 *= k; v2 *= k; }
    if (totSp < 0.15 && Math.abs(thr) < 0.05) { u2 = 0; v2 = 0; c.yawRate *= Math.exp(-14 * sdt); }
    if (!Number.isFinite(u2) || !Number.isFinite(v2)) { u2 = 0; v2 = 0; c.yawRate = 0; }
    c.vx = fx * u2 + rx * v2; c.vz = fz * u2 + rz * v2;
    c.yaw += c.yawRate * sdt;
    c.x += c.vx * sdt; c.z += c.vz * sdt;
    vF = u2;
    c.lastAx = ax;
    const latF = Math.abs(v - a * w0), latR = Math.abs(v + b * w0);
    c.slipF = damp(c.slipF!, clamp(latF / 6, 0, 1), 10, sdt);
    c.slipR = damp(c.slipR!, clamp(latR / 6, 0, 1), 10, sdt);
    const totalSp = Math.hypot(u2, v2);
    c.skid = clamp(Math.max(c.slipR!, c.slipF! * 0.75) + c.spin! * 0.75 + c.lock! * Math.min(1, totalSp / 10) * 0.45, 0, 1) * (totalSp > 2 && totalSp < 80 ? 1 : 0);
    c.lastVF = u2;
    c.tp = damp(c.tp ?? 0, clamp(Math.atan2(ghF - ghR, L), -0.5, 0.5), 12, sdt);
    c.tr = damp(c.tr ?? 0, clamp(Math.atan2((hFL + hRL) - (hFR + hRR), track * 2), -0.4, 0.4), 12, sdt);
  }
  const fx1 = Math.sin(c.yaw), fz1 = Math.cos(c.yaw);
  const gh = groundHeight(c.x, c.z, c.y);
  const wd = waterDepth(c.x, c.z);
  if (wd > 0.8 && c.y < 0.5) {
    c.sink = (c.sink ?? 0) + sdt;
    const k = Math.exp(-1.8 * sdt); c.vx *= k; c.vz *= k; c.vy = 0;
    c.y = damp(c.y, Math.max(gh + 0.2, WATER_Y - 0.5 - 0.5 * Math.min(1, c.sink / 3)), 2.5, sdt);
    c.roll = damp(c.roll, 0.25, 1.5, sdt);
    if (c.sink > 0.7 && c.driver === 'player') g.ejectToWater(c);
    if (c.sink > 2.2 && !c.dead) g.damageCar(c, 99999, false);
  } else {
    c.sink = 0;
    if (c.y - gh <= 0.65 && c.vy <= 2.5) {
      c.y += (gh - c.y) * Math.min(1, 18 * sdt);
      if (c.y < gh - 0.02) c.y = gh;
      c.vy = 0;
    } else {
      c.vy -= 26 * sdt; c.y += c.vy * sdt;
      if (c.y <= gh) {
        if (c.vy < -7) { c.rollV += (Math.random() - 0.5) * 2; g.carImpact(c, -c.vy * 0.35, c.x, c.z); }
        c.y = gh; c.vy = 0;
      }
    }
  }
  c.lastGh = gh;
  for (const o of circlesOf(c)) {
    pt.x = c.x + fx1 * o; pt.z = c.z + fz1 * o;
    const ox = pt.x, oz = pt.z;
    if (resolveCircle(g.col, pt, c.halfW - 0.05, hit, c.y)) {
      c.x += pt.x - ox; c.z += pt.z - oz;
      const vn = c.vx * hit.nx + c.vz * hit.nz;
      if (vn < 0) {
        const imp = -vn;
        const jn = imp * 1.18;
        c.vx += jn * hit.nx; c.vz += jn * hit.nz;
        const tx = -hit.nz, tz = hit.nx;
        const vt = c.vx * tx + c.vz * tz;
        const scrub = clamp(0.32 * imp, 0, 0.55);
        c.vx -= vt * scrub * tx; c.vz -= vt * scrub * tz;
        const arm = o * (fz1 * hit.nx - fx1 * hit.nz);
        c.yawRate += arm * imp * 0.55 / (c.halfLen * c.halfLen * 0.35 + 0.6);
        c.yawRate = clamp(c.yawRate, -3.2, 3.2);
        if (c.type !== 'moto') { c.vx *= 0.985; c.vz *= 0.985; }
        if (imp > 2.5) g.carImpact(c, imp, pt.x, pt.z);
      }
    }
  }
  const sp2 = c.vx * c.vx + c.vz * c.vz;
  if (sp2 > 25 && !c.dead) {
    c.lampT = (c.lampT ?? 0) - sdt;
    if (c.lampT <= 0) {
      c.lampT = 0.08;
      const spd = Math.sqrt(sp2), bx = c.x + fx1 * c.halfLen * 0.85, bz = c.z + fz1 * c.halfLen * 0.85;
      if (g.world.breakNear(bx, bz, 1.9, spd)) {
        c.vx *= 0.82; c.vz *= 0.82;
        g.carImpact(c, Math.min(spd * 0.45, 12), bx, bz);
      }
    }
  }
  if (!inBounds(c.x, c.z)) { c.x -= c.vx * sdt * 1.5; c.z -= c.vz * sdt * 1.5; c.vx *= -0.3; c.vz *= -0.3; }

  const m = c.model;
  const fx3 = Math.sin(c.yaw), fz3 = Math.cos(c.yaw), rx3 = -fz3, rz3 = fx3;
  const ghF2 = groundHeight(c.x + fx3 * c.halfLen * 0.8, c.z + fz3 * c.halfLen * 0.8, c.y);
  const ghR2 = groundHeight(c.x - fx3 * c.halfLen * 0.8, c.z - fz3 * c.halfLen * 0.8, c.y);
  const ghL2 = groundHeight(c.x - rx3 * c.halfW * 0.8, c.z - rz3 * c.halfW * 0.8, c.y);
  const ghRi2 = groundHeight(c.x + rx3 * c.halfW * 0.8, c.z + rz3 * c.halfW * 0.8, c.y);
  if (c.type !== 'moto') {
    c.tp = damp(c.tp ?? 0, clamp(Math.atan2(ghF2 - ghR2, c.halfLen * 1.6), -0.5, 0.5), 12, sdt);
    c.tr = damp(c.tr ?? 0, clamp(Math.atan2(ghL2 - ghRi2, c.halfW * 1.6), -0.4, 0.4), 12, sdt);
  }
  const heaveTarget = clamp((ghF2 + ghR2 + ghL2 + ghRi2) * 0.25 - c.y, -0.12, 0.12);
  c.heaveV = (c.heaveV ?? 0) + ((heaveTarget - (c.heave ?? 0)) * 160 - (c.heaveV ?? 0) * 18) * sdt;
  c.heave = clamp((c.heave ?? 0) + (c.heaveV ?? 0) * sdt, -0.14, 0.14);
  const accPitch = c.type === 'moto' ? 0 : clamp(-(c.lastAx ?? 0) * 0.006, -0.055, 0.055);
  c.pitch = damp(c.pitch, accPitch, 7, sdt);
  const latG = c.type === 'moto' ? 0 : clamp(c.yawRate * vF * 0.0032 + (c.slipR ?? 0) * 0.035, -0.1, 0.1);
  c.roll = damp(c.roll, latG, 7, sdt);
  c.rollV = damp(c.rollV, 0, 2, sdt);
  m.group.position.set(c.x, c.y, c.z);
  m.group.rotation.set(-(c.tp ?? 0), c.yaw, c.tr ?? 0, 'YXZ');
  m.body.position.y = c.heave ?? 0;
  m.body.rotation.set(c.pitch, 0, c.roll + c.rollV * 0.15);
  const wheelSpin = c.lock! > 0.5 && c.type !== 'moto' ? vF * 0.2 : vF;
  for (const s of m.spins) s.rotation.x += (wheelSpin * sdt) / m.spec.wheelR;
  for (const s of m.steers) s.rotation.y = -(c.steerCur * (c.type === 'moto' ? 1 : 1.35));
  const night = g.world.night;
  const occupied = c.driver !== 'none';
  const lights = occupied && night > 0.12 && !c.dead;
  (m.head.color as THREE.Color).copy(lights ? HEAD_ON : HEAD_OFF);
  const reversing = vF < -0.5 && c.throttle < 0;
  (m.tail.color as THREE.Color).copy(c.dead ? TAIL_OFF : c.brake > 0.2 || reversing || (c.driver === 'player' && g.keys.has('Space')) ? TAIL_ON : lights ? TAIL_DIM : TAIL_OFF);
  const dc = Math.hypot(c.x - g.camera.position.x, c.z - g.camera.position.z);
  const near = dc < 110;
  applyCarLod(g, c, sdt);
  setShadow(m.group, near && !c.lodOn);
  m.group.visible = dc < 40 || c === g.inCar || (dc < Math.min(320, 170 + g.gfx.dist * 0.17) && g.inView(c.x, c.y + 1, c.z, Math.max(c.halfLen, c.halfW) + 1.5));
  for (const bm of m.beams) bm.visible = lights && near;
  if (m.glow) (m.glow.material as THREE.MeshBasicMaterial).opacity = (c.dead ? 0 : 0.1 + 0.4 * night) * (occupied ? 1 : 0.5);
  if (m.bar) {
    const on = ((c.driver === 'cop' || c.driver === 'player') && g.stars > 0 || c.mode === 'dispatch') && !c.dead ? Math.floor(g.time * 7) % 2 : -1;
    m.bar.red.color.copy(on === 0 ? RED : DARK); m.bar.blue.color.copy(on === 1 ? BLUE : DARK);
  }
  if (c.skid > 0.28 && near && Math.abs(vF) > 2.5) {
    c.markT = (c.markT ?? 0) - sdt;
    if (c.markT <= 0) {
      c.markT = 0.028;
      const bw = c.halfW * 0.82;
      for (const side of [-1, 1]) {
        const wx = c.x - fx3 * c.halfLen * 0.62 + rx3 * side * bw, wz = c.z - fz3 * c.halfLen * 0.62 + rz3 * side * bw;
        const wy = groundHeight(wx, wz, c.y) + 0.035;
        if (g.fx.skidMark) g.fx.skidMark(wx, wy, wz, c.yaw, 0.21 + c.skid * 0.06, 0.62, c.skid);
        if (c.skid > 0.5 && Math.random() < 0.55) g.fx.smokePuff(wx, c.y + 0.28, wz, (Math.random() - 0.5) * 1.4, 0.7 + Math.random() * 0.8, (Math.random() - 0.5) * 1.4, 0.55 + Math.random() * 0.55, 0.95, 0xdddddd, 0.28 * c.skid);
      }
    }
  }
  if (c.hp < c.maxHp * 0.3 || c.dead) {
    c.smokeT -= sdt;
    if (c.smokeT <= 0) {
      c.smokeT = c.dead ? 0.07 : 0.16;
      const hx = c.x + fx1 * (c.halfLen - 0.8), hz = c.z + fz1 * (c.halfLen - 0.8);
      g.fx.smokePuff(hx, c.y + 1, hz, (Math.random() - 0.5) * 0.6, 1.8, (Math.random() - 0.5) * 0.6, c.dead ? 1.8 : 1.1, 2, c.dead ? 0x1c1c1c : 0x8a8a8a, c.dead ? 0.7 : 0.5);
      if (c.dead && !c.exploded) g.fx.fireBall(hx, c.y + 0.9, hz, 0, 1.6, 0, 1.0, 0.5);
    }
  }
  if (c.dead && !c.exploded) {
    c.burn += sdt;
    if (c.burn > 3.2) g.explode(c.x, c.y + 0.8, c.z, 9.5, 120, c.lastHit > 0 ? 'player' : 'world', c);
  }
}

export function carVsCar(g: Game, a: Car, b: Car) {
  const dx = b.x - a.x, dz = b.z - a.z;
  if (dx * dx + dz * dz > 40) return;
  const ca = circlesOf(a), cb = circlesOf(b);
  const fa = [Math.sin(a.yaw), Math.cos(a.yaw)], fb = [Math.sin(b.yaw), Math.cos(b.yaw)];
  for (const oa of ca) for (const ob of cb) {
    const ax = a.x + fa[0] * oa, az = a.z + fa[1] * oa, bx = b.x + fb[0] * ob, bz = b.z + fb[1] * ob;
    const ddx = bx - ax, ddz = bz - az, rr = a.halfW + b.halfW - 0.1;
    const d2 = ddx * ddx + ddz * ddz;
    if (d2 < rr * rr && d2 > 1e-6) {
      const d = Math.sqrt(d2), pen = rr - d, nx = ddx / d, nz = ddz / d;
      const wa = b.mass / (a.mass + b.mass), wb = a.mass / (a.mass + b.mass);
      a.x -= nx * pen * wa; a.z -= nz * pen * wa; b.x += nx * pen * wb; b.z += nz * pen * wb;
      const vrel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
      if (vrel < 0) {
        // kütle oranlı darbe + hafif esneklik (0.32) + sürtünme (0.28)
        const e = 0.32, j = (-(1 + e) * vrel) / (1 / a.mass + 1 / b.mass);
        a.vx -= (j / a.mass) * nx; a.vz -= (j / a.mass) * nz; b.vx += (j / b.mass) * nx; b.vz += (j / b.mass) * nz;
        // teğetsel sürtünme: çarpışan araçlar birbirine sürtünüp döner
        const tx = -nz, tz = nx, vt = (b.vx - a.vx) * tx + (b.vz - a.vz) * tz;
        const jt = (-vt * 0.28) / (1 / a.mass + 1 / b.mass);
        a.vx -= (jt / a.mass) * tx; a.vz -= (jt / a.mass) * tz; b.vx += (jt / b.mass) * tx; b.vz += (jt / b.mass) * tz;
        // açısal darbe: temas noktası ağırlık merkezinden uzaksa araç savrulur
        const la = oa, lb = ob;
        a.yawRate += (la * (nx * Math.cos(a.yaw) + nz * -Math.sin(a.yaw)) * -vrel * 0.06) / a.mass;
        b.yawRate -= (lb * (nx * Math.cos(b.yaw) + nz * -Math.sin(b.yaw)) * -vrel * 0.06) / b.mass;
        const imp = -vrel;
        if (imp > 2.0) {
          g.carImpact(a, imp * wa * 1.7, ax, az, b);
          g.carImpact(b, imp * wb * 1.7, bx, bz, a);
          // kıvılcım + toz: gerçek çarpışma hissi
          if (imp > 4) {
            g.fx.spark((ax + bx) / 2, a.y + 0.75, (az + bz) / 2, Math.min(14, Math.floor(imp * 0.7)));
            g.fx.smokePuff((ax + bx) / 2, a.y + 0.5, (az + bz) / 2, 0, 0.5, 0, 0.6 + imp * 0.05, 0.8, 0x9a9a9a, 0.35);
            if (imp > 9) g.shake = Math.max(g.shake, Math.min(0.8, imp * 0.045));
          }
        }
      }
      return;
    }
  }
}

/** İkinci geçiş: darbe çözüldükten sonra üst üste binen gövdeleri konumla ayır.
 *  Eskiden iki araç aynı yöne sıkışınca iç içe girip kilitleniyordu; bu geçiş
 *  her karede en fazla 2 tur çalışır ve araçları temas yüzeyinde tutar. */
export function resolveCarOverlaps(g: Game) {
  const cars = g.cars;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < cars.length; i++) {
      const a = cars[i];
      if (a.dead || a.type === 'boat') continue;
      for (let j = i + 1; j < cars.length; j++) {
        const b = cars[j];
        if (b.dead || b.type === 'boat') continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const reach = a.halfLen + b.halfLen;
        if (dx * dx + dz * dz > reach * reach) continue;
        const fa = [Math.sin(a.yaw), Math.cos(a.yaw)], fb = [Math.sin(b.yaw), Math.cos(b.yaw)];
        const wa = b.mass / (a.mass + b.mass), wb = 1 - wa;
        for (const oa of circlesOf(a)) for (const ob of circlesOf(b)) {
          const ax = a.x + fa[0] * oa, az = a.z + fa[1] * oa;
          const bx = b.x + fb[0] * ob, bz = b.z + fb[1] * ob;
          const ddx = bx - ax, ddz = bz - az;
          const rr = a.halfW + b.halfW;
          const d2 = ddx * ddx + ddz * ddz;
          if (d2 >= rr * rr || d2 < 1e-6) continue;
          const d = Math.sqrt(d2), pen = rr - d;
          const nx = ddx / d, nz = ddz / d;
          a.x -= nx * pen * wa * 0.85; a.z -= nz * pen * wa * 0.85;
          b.x += nx * pen * wb * 0.85; b.z += nz * pen * wb * 0.85;
          // Birbirine doğru kalan hızı sıfırla: araçlar titreyerek iç içe geçmez.
          const vrel = (b.vx - a.vx) * nx + (b.vz - a.vz) * nz;
          if (vrel < 0) {
            a.vx += nx * vrel * wa; a.vz += nz * vrel * wa;
            b.vx -= nx * vrel * wb; b.vz -= nz * vrel * wb;
          }
        }
      }
    }
  }
}

export function rayCar(c: Car, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
  const lx = ox - c.x, lz = oz - c.z;
  const bx = lx * rx + lz * rz, bz = lx * fx + lz * fz;
  const ddx = dx * rx + dz * rz, ddz = dx * fx + dz * fz;
  const height = c.type === 'bus' ? 3.4 : c.type === 'firetruck' ? 3 : c.type === 'van' || c.type === 'ambulance' ? 2.8 : c.type === 'suv' ? 2.2 : c.type === 'moto' ? 1.4 : 1.8;
  return rayBox(bx, oy - c.y, bz, ddx, dy, ddz, { minX: -c.halfW, maxX: c.halfW, minZ: -c.halfLen, maxZ: c.halfLen, h: height });
}
