import * as THREE from 'three';
import { ROADS } from './roadgraph';
import type { Game } from './Game';
import type { Car } from './types';
import { P, roadC, clamp, angleDiff, damp, resolveCircle, groundHeight, inBounds, lineBlocked, rayBox, lightState, waterDepth, WATER_Y, boatBounds } from './physics';
import { setShadow } from './glbmodels';

const hit = { nx: 0, nz: 0, pen: 0 };
const pt = { x: 0, z: 0 };
export const nearestNode = (v: number) => clamp(Math.round(v / P + 4), 0, 8);
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const HEAD_ON = new THREE.Color(2.4, 2.1, 1.6), HEAD_OFF = new THREE.Color(0.12, 0.12, 0.13);
const TAIL_ON = new THREE.Color(3, 0.1, 0.1), TAIL_DIM = new THREE.Color(0.5, 0.03, 0.03), TAIL_OFF = new THREE.Color(0.15, 0.02, 0.02);
const RED = new THREE.Color(4, 0.1, 0.1), BLUE = new THREE.Color(0.1, 0.3, 4), DARK = new THREE.Color(0.05, 0.05, 0.08);

export function pickNext(c: Car, tA?: number, tB?: number) {
  const opts: { a: number; b: number; w: number }[] = [];
  const dA = c.nodeA - c.prevA, dB = c.nodeB - c.prevB;
  for (const [da, db] of DIRS) {
    const a = c.nodeA + da, b = c.nodeB + db;
    if (a < 0 || a > 8 || b < 0 || b > 8) continue;
    if (a === c.prevA && b === c.prevB) continue;
    let w = da === dA && db === dB ? 3 : 1;
    if (tA !== undefined && tB !== undefined) w = 100 / (1 + Math.abs(a - tA) + Math.abs(b - tB)) ** 3 + Math.random() * 0.01;
    opts.push({ a, b, w });
  }
  if (!opts.length) { const t = c.prevA; c.prevA = c.nodeA; c.prevB = c.nodeB; c.nodeA = t; return; }
  let sum = 0; for (const o of opts) sum += o.w;
  let r = Math.random() * sum, ch = opts[0];
  for (const o of opts) { r -= o.w; if (r <= 0) { ch = o; break; } }
  c.prevA = c.nodeA; c.prevB = c.nodeB; c.nodeA = ch.a; c.nodeB = ch.b;
}

function aiDrive(g: Game, c: Car, dt: number) {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
  const vF = c.vx * fx + c.vz * fz;
  const disp = c.mode === 'dispatch' && !!c.dest;
  const chasing = c.mode === 'chase' || disp;
  let tx = 0, tz = 0, vt = 12;
  c.thinkT -= dt;
  const tg = disp ? c.dest! : g.targetPos;
  const tvel = disp ? { x: 0, z: 0 } : g.targetVel;
  if (chasing) {
    const d = Math.hypot(tg.x - c.x, tg.z - c.z);
    if (c.thinkT <= 0) { c.thinkT = 0.35; c.clear = d < 110 && !lineBlocked(g.col, c.x, c.z, tg.x, tg.z, 0.8); }
    if (c.clear) {
      tx = tg.x + tvel.x * 0.5; tz = tg.z + tvel.z * 0.5; vt = disp ? 22 : 25 + g.stars * 2;
      if (disp) vt = Math.min(vt, Math.max(0, 1.2 + (d - 12) * 0.9));
      else if (d < 14 && !g.inCar) vt = 8;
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
        const na = nearestNode(tg.x), nb = nearestNode(tg.z);
        tx = roadC(c.nodeA); tz = roadC(c.nodeB);
        if (Math.hypot(tx - c.x, tz - c.z) < 11) { pickNext(c, na, nb); tx = roadC(c.nodeA); tz = roadC(c.nodeB); }
      }
    }
  } else {
    const nx = roadC(c.nodeA), nz = roadC(c.nodeB), px = roadC(c.prevA), pz = roadC(c.prevB);
    let dx = Math.sign(nx - px), dz = Math.sign(nz - pz);
    if (dx === 0 && dz === 0) dz = 1;
    tx = nx + -dz * 4.5; tz = nz + dx * 4.5;
    if (Math.hypot(tx - c.x, tz - c.z) < 7) {
      pickNext(c);
      const nx2 = roadC(c.nodeA), nz2 = roadC(c.nodeB), px2 = roadC(c.prevA), pz2 = roadC(c.prevB);
      dx = Math.sign(nx2 - px2); dz = Math.sign(nz2 - pz2);
      tx = nx2 + -dz * 4.5; tz = nz2 + dx * 4.5;
    }
    // Şehir içi hız limiti: trafik 40+ km/h ile uçmasın (kavşakta daha da yavaşlar)
    vt = c.type === 'van' ? 8 : 9.5;
    if (c.fleeing) vt = 26;
    else {
      // trafik ışığı
      const cnx = roadC(c.nodeA), cnz = roadC(c.nodeB), cpx = roadC(c.prevA), cpz = roadC(c.prevB);
      const ddx = Math.sign(cnx - cpx), ddz = Math.sign(cnz - cpz);
      const dn = (cnx - c.x) * ddx + (cnz - c.z) * ddz;
      if (dn > 11 && dn < 70) {
        const ax = ddz !== 0 ? 'z' : 'x', st = lightState(ax, g.time), v0 = Math.hypot(c.vx, c.vz);
        // sarıda: duracak mesafe varsa dur, yoksa geç. Kırmızıda: a=5 m/s² profiliyle dur çizgisine (dn=12) in.
        const canStop = dn > 10 + v0 * v0 / 10;
        const nextRed = lightState(ax, g.time + dn / Math.max(4, v0)) === 'r' && st !== 'r';
        if (st === 'r' || (st === 'y' && canStop) || (st === 'g' && nextRed && canStop && dn < 45)) { vt = Math.min(vt, Math.sqrt(Math.max(0, 2 * 5 * (dn - 12)))); c.waitRed = 1; }
      }
    }
  }
  const ang = Math.atan2(tx - c.x, tz - c.z);
  const diff = angleDiff(c.yaw, ang);
  let steer = clamp(-diff * 2.2, -1, 1);
  if (!chasing) vt *= 1 - Math.min(0.65, Math.abs(diff) * 0.7);
  else vt *= 1 - Math.min(0.5, Math.abs(diff) * 0.45);

  // Engel algılama
  let block = false;
  const look = 7 + Math.max(0, vF) * 0.9;
  const rx = -fz, rz = fx;
  const chk = (x: number, z: number, wid: number) => {
    const dx = x - c.x, dz = z - c.z;
    const lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
    if (lf > 1 && lf < look && Math.abs(lr) < wid) block = true;
  };
  for (const o of g.cars) if (o !== c && !(chasing && c.clear && o.driver === 'player')) chk(o.x, o.z, 2.4);
  if (!chasing || !c.clear || disp) {
    for (const p of g.peds) if (p.state !== 'dead') chk(p.x, p.z, 2.1);
    if (!g.inCar) chk(g.player.x, g.player.z, 1.9);
  }
  let thr = clamp((vt - vF) * 0.5, -1, 1), brake = 0;
  if (block && !(chasing && c.clear && g.stars >= 2 && look > 12)) { thr = 0; brake = 1; c.blocked += dt; } else c.blocked = Math.max(0, c.blocked - dt);
  if (vF > vt + 4) brake = 0.5;
  if (c.waitRed && vF > vt + 0.4) { brake = Math.max(brake, clamp((vF - vt) * 0.4, 0.25, 1)); thr = 0; }
  if (c.waitRed && vt < 2 && vF > 0.3) { brake = Math.max(brake, 0.7); thr = 0; }
  c.waitRed = 0;
  // sıkışma
  if (Math.abs(vF) < 1 && thr > 0.2 && !block) c.stuck += dt; else c.stuck = Math.max(0, c.stuck - dt);
  if (c.blocked > 4.5 && !chasing) { c.blocked = 0; c.reverse = 1.2; c.revSteer = Math.random() < 0.5 ? -1 : 1; }
  if (c.stuck > 1.6) { c.stuck = 0; c.reverse = 1.3; c.revSteer = Math.random() < 0.5 ? -1 : 1; }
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
    if (resolveCircle(g.col, pt, c.halfW - 0.05, hit)) { c.x += pt.x - px0; c.z += pt.z - pz0; c.vx *= 0.6; c.vz *= 0.6; }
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
}

export function stepCar(g: Game, c: Car, dt: number) {
  if (c.type === 'boat') { stepBoat(g, c, dt); return; }
  if (c.driver === 'ai' || c.driver === 'cop') aiDrive(g, c, dt);
  else if (c.driver === 'none') { c.throttle = 0; c.steer = 0; c.brake = 0.1; c.hand = Math.hypot(c.vx, c.vz) < 12; }
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
  let vF = c.vx * fx + c.vz * fz, vR = c.vx * rx + c.vz * rz;
  const sp = Math.abs(vF);
  let thr = c.throttle, brake = c.brake, hand = c.hand;
  if (c.dead) { thr = 0; brake = 0.1; hand = false; }
  if (thr > 0.01) {
    if (vF < -0.5) vF += thr * c.accel * 1.8 * dt;
    else vF += thr * c.accel * Math.max(0, 1 - sp / c.maxSpeed) * dt;
  } else if (thr < -0.01) {
    if (vF > 0.5) vF += thr * c.accel * 1.8 * dt;
    else vF += thr * c.accel * 0.55 * Math.max(0, 1 - sp / (c.maxSpeed * 0.28)) * dt;
  }
  const toZero = (v: number, a: number) => (v > 0 ? Math.max(0, v - a) : Math.min(0, v + a));
  // Fren: motosiklette ön fren ağırlıklı ve daha güçlü; sert direksiyonda ABS hissi (güç düşer).
  const brakeF = (c.type === 'moto' ? 30 : 22) * brake * (1 - Math.min(0.35, Math.abs(c.steerCur) * Math.max(0, sp - 10) * 0.05));
  if (brake > 0) vF = toZero(vF, brakeF * dt);
  if (hand) vF = toZero(vF, (c.type === 'moto' ? 3.5 : 5) * dt);            // el freni = arka teker (zayıf)
  if (Math.abs(thr) < 0.01) vF = toZero(vF, (c.type === 'moto' ? 2.6 : 1.6) * dt);   // motor freni: motosiklet çabuk yavaşlar
  // Hava direnci hızın karesiyle artar; yüksek hızda gaz kesince araç kendi kendine yavaşlar.
  vF -= Math.sign(vF) * Math.min(Math.abs(vF), 0.0016 * vF * vF) * dt;
  vF *= Math.exp(-0.03 * dt);
  // Islak asfalt tutuşu düşürür: yağmurda araç daha kolay kayar.
  const wet = g.weather ? g.weather.k : 0;
  let skid = 0;
  if (c.type === 'moto') {
    // ---- MOTOSİKLET: gerçek sürüş dinamiği ----
    // 1) Viraj = yatma: motosiklet virajı tekerleği çevirerek değil eğilerek döner.
    //    Yatış açısı = atan(yanal ivme / g); tutuş sınırı ≈ 1.1 g (yol lastiği), yağmurda düşer.
    // 2) Düşük hızda denge: gidon işler, yüksek hızda gidon açısı küçülür
    //    (hız arttıkça aynı yön değişimi için daha az gidon, daha çok yatış gerekir).
    // 3) Fren: ön fren ağırlıklı; sert fren + direksiyon = ön teker kayması.
    // 4) Motor freni: gaza basmayınca motosiklet arabadan çabuk yavaşlar.
    const mu = 1.12 - wet * 0.5;
    const maxS = 0.9 / (1 + sp * 0.115);
    c.steerCur = damp(c.steerCur, c.steer * maxS, 12, dt);
    let yt = sp < 0.25 ? 0 : (-c.steerCur * vF) / 1.42;   // dingil mesafesi ≈ 1.42 m
    const aLat = Math.abs(yt * vF), aMax = mu * 9.81;
    if (aLat > aMax) {
      // Tutuş bitti: motosiklet düzelmeye çalışır (understeer) ve viraj dışına savrulur.
      yt *= aMax / aLat;
      vR += Math.sign(yt) * Math.min(6, (aLat - aMax) * 0.5);
      skid = clamp((aLat - aMax) / 3, 0, 1);
    }
    if (brake > 0.5 && sp > 14 && Math.abs(c.steerCur) > 0.25) skid = Math.max(skid, 0.5);
    c.yawRate = damp(c.yawRate, yt, 13, dt);
    vR *= Math.exp(-6 * dt);   // lastik tutuşu geri kazanır: kayma kalıcı olmaz
    // Viraja yatış (gövdeye uygulanır; sağa dönüşte sağa yatar — kamera/oyuncu bu değeri alır).
    c.roll = damp(c.roll, Math.atan2(-c.yawRate * vF, 9.81), 9, dt);
    c.skid = skid;
  } else {
    const grip = Math.max(1.2, (hand ? 1.1 : 7.9 - wet * 2.4) - Math.abs(c.steerCur) * sp * (0.12 + wet * 0.04));
    vR *= Math.exp(-grip * dt);
    c.skid = clamp((Math.abs(vR) - 2.5) / 5, 0, 1) * (sp > 4 ? 1 : 0);
  }
  c.vx = fx * vF + rx * vR; c.vz = fz * vF + rz * vR;
  // direksiyon (araba)
  if (c.type !== 'moto') {
    const maxS = 0.62 / (1 + sp * 0.075);
    c.steerCur = damp(c.steerCur, c.steer * maxS, 9, dt);
    let yt = sp < 0.3 ? 0 : (-c.steerCur * vF) / 2.7;
    if (hand && sp > 3) yt *= 1.45;
    c.yawRate = damp(c.yawRate, yt, hand ? 5 : 9, dt);
  }
  c.yaw += c.yawRate * dt;
  c.x += c.vx * dt; c.z += c.vz * dt;
  // dikey
  const gh = groundHeight(c.x, c.z);
  const wd = waterDepth(c.x, c.z);
  if (wd > 0.8 && c.y < 0.5) {
    c.sink = (c.sink ?? 0) + dt;
    const k = Math.exp(-1.8 * dt); c.vx *= k; c.vz *= k; c.vy = 0;
    c.y = damp(c.y, Math.max(gh + 0.2, WATER_Y - 0.5 - 0.5 * Math.min(1, c.sink / 3)), 2.5, dt);
    c.roll = damp(c.roll, 0.25, 1.5, dt);
    if (c.sink > 0.7 && c.driver === 'player') g.ejectToWater(c);
    if (c.sink > 2.2 && !c.dead) g.damageCar(c, 99999, false);
  } else {
    c.sink = 0;
    c.vy -= 26 * dt; c.y += c.vy * dt;
    if (c.y <= gh) { if (c.vy < -6) c.rollV += (Math.random() - 0.5) * 2; c.y += (gh - c.y) * Math.min(1, 20 * dt); c.vy = 0; if (c.y < gh - 0.01) c.y = gh; }
  }
  // çarpışmalar
  const fx2 = Math.sin(c.yaw), fz2 = Math.cos(c.yaw), rx2 = -fz2, rz2 = fx2;
  for (const o of circlesOf(c)) {
    pt.x = c.x + fx2 * o; pt.z = c.z + fz2 * o;
    const ox = pt.x, oz = pt.z;
    if (resolveCircle(g.col, pt, c.halfW - 0.05, hit)) {
      c.x += pt.x - ox; c.z += pt.z - oz;
      const imp = -(c.vx * hit.nx + c.vz * hit.nz);
      if (imp > 0) {
        c.vx += 1.3 * imp * hit.nx; c.vz += 1.3 * imp * hit.nz;
        const nr = hit.nx * rx2 + hit.nz * rz2;
        c.yawRate -= Math.sign(o || 1) * nr * imp * 0.1;
        if (imp > 2.5) g.carImpact(c, imp, pt.x, pt.z);
      }
    }
  }
  if (!inBounds(c.x, c.z)) { c.x -= c.vx * dt * 1.5; c.z -= c.vz * dt * 1.5; c.vx *= -0.3; c.vz *= -0.3; }

  // görsel
  const m = c.model;
  const aF = (vF - c.lastVF) / Math.max(dt, 0.001);
  c.lastVF = vF;
  c.pitch = damp(c.pitch, clamp(-aF * 0.0028, -0.07, 0.07), 6, dt);
  c.roll = damp(c.roll, clamp(c.yawRate * vF * 0.0022 + vR * 0.012, -0.1, 0.1) + (c.skid > 0.2 ? 0.02 : 0), 6, dt);
  c.rollV = damp(c.rollV, 0, 2, dt);
  m.group.position.set(c.x, c.y, c.z);
  const fx3 = Math.sin(c.yaw), fz3 = Math.cos(c.yaw), rx3 = -fz3, rz3 = fx3;
  const halfLen = c.halfLen * 0.82, halfW = c.halfW * 0.82;
  const frontH = groundHeight(c.x + fx3 * halfLen, c.z + fz3 * halfLen), rearH = groundHeight(c.x - fx3 * halfLen, c.z - fz3 * halfLen);
  const leftH = groundHeight(c.x - rx3 * halfW, c.z - rz3 * halfW), rightH = groundHeight(c.x + rx3 * halfW, c.z + rz3 * halfW);
  const terrainPitch = Math.atan2(frontH - rearH, halfLen * 2), terrainRoll = Math.atan2(leftH - rightH, halfW * 2);
  m.group.rotation.set(-terrainPitch, c.yaw, terrainRoll, 'YXZ');
  m.body.rotation.set(c.pitch, 0, c.roll + c.rollV * 0.15);
  for (const s of m.spins) s.rotation.x += (vF * dt) / m.spec.wheelR;
  for (const s of m.steers) s.rotation.y = -c.steerCur;
  // ışıklar
  const night = g.world.night;
  const occupied = c.driver !== 'none';
  const lights = occupied && night > 0.12 && !c.dead;
  (m.head.color as THREE.Color).copy(lights ? HEAD_ON : HEAD_OFF);
  const reversing = vF < -0.5 && thr < 0;
  (m.tail.color as THREE.Color).copy(c.dead ? TAIL_OFF : brake > 0.2 || reversing || (c.driver === 'player' && g.keys.has('Space')) ? TAIL_ON : lights ? TAIL_DIM : TAIL_OFF);
  const near = Math.hypot(c.x - g.camera.position.x, c.z - g.camera.position.z) < 110;
  setShadow(m.group, near);
  // Akıllı görünürlük: mesafe (kaliteye göre) + frustum konisi — kamera arkasındaki uzak araç çizilmez
  {
    const dcx = c.x - g.camera.position.x, dcz = c.z - g.camera.position.z, dc = Math.hypot(dcx, dcz) || 1;
    const dot = (dcx * g.camDir.x + dcz * g.camDir.z) / dc;
    const carFar = Math.min(320, 170 + g.gfx.dist * 0.17);
    m.group.visible = dc < 40 || (dc < carFar && dot > 0.26);
  }
  for (const b of m.beams) b.visible = lights && near;
  if (m.glow) (m.glow.material as THREE.MeshBasicMaterial).opacity = (c.dead ? 0 : 0.1 + 0.4 * night) * (occupied ? 1 : 0.5);
  if (m.bar) {
    const on = ((c.driver === 'cop' || c.driver === 'player') && g.stars > 0 || c.mode === 'dispatch') && !c.dead ? Math.floor(g.time * 7) % 2 : -1;
    m.bar.red.color.copy(on === 0 ? RED : DARK); m.bar.blue.color.copy(on === 1 ? BLUE : DARK);
  }
  // hasar efektleri
  if (c.hp < c.maxHp * 0.3 || c.dead) {
    c.smokeT -= dt;
    if (c.smokeT <= 0) {
      c.smokeT = c.dead ? 0.07 : 0.16;
      const hx = c.x + fx2 * (c.halfLen - 0.8), hz = c.z + fz2 * (c.halfLen - 0.8);
      g.fx.smokePuff(hx, c.y + 1, hz, (Math.random() - 0.5) * 0.6, 1.8, (Math.random() - 0.5) * 0.6, c.dead ? 1.8 : 1.1, 2, c.dead ? 0x1c1c1c : 0x8a8a8a, c.dead ? 0.7 : 0.5);
      if (c.dead && !c.exploded) g.fx.fireBall(hx, c.y + 0.9, hz, 0, 1.6, 0, 1.0, 0.5);
    }
  }
  if (c.dead && !c.exploded) {
    c.burn += dt;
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

export function rayCar(c: Car, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number): number {
  const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
  const lx = ox - c.x, lz = oz - c.z;
  const bx = lx * rx + lz * rz, bz = lx * fx + lz * fz;
  const ddx = dx * rx + dz * rz, ddz = dx * fx + dz * fz;
  return rayBox(bx, oy - c.y, bz, ddx, dy, ddz, { minX: -c.halfW, maxX: c.halfW, minZ: -c.halfLen, maxZ: c.halfLen, h: 1.5 });
}
