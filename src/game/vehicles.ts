import * as THREE from 'three';
import { ROADS } from './roadgraph';
import type { Game } from './Game';
import type { Car, Ped } from './types';
import { clamp, angleDiff, damp, resolveCircle, groundHeight, inBounds, lineBlocked, rayBox, waterDepth, WATER_Y, boatBounds } from './physics';
import { setShadow } from './glbmodels';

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
  if (c.vy > -2 && c.y - (c.lastGh ?? c.y) < 0.35) vF -= Math.sin(c.tp ?? 0) * 9.81 * 0.4 * dt;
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
  // direksiyon (araba): düşük hızda çevik, yüksek hızda oturaklı. Yanal ivme
  // lastik tutuşuyla sınırlanır; hızlı virajda ön teker kayar (understeer),
  // direksiyon kırmak aracı aniden savurmaz.
  if (c.type !== 'moto') {
    const maxS = 0.58 / (1 + sp * 0.095);
    c.steerCur = damp(c.steerCur, c.steer * maxS, 10, dt);
    let yt = sp < 0.3 ? 0 : (-c.steerCur * vF) / 2.7;
    if (hand && sp > 3) yt *= 1.45;
    const aMax = hand ? 5.2 : 7.0 - wet * 2.2;
    const aLat = Math.abs(yt * vF);
    if (aLat > aMax) {
      yt *= aMax / aLat;
      c.skid = Math.max(c.skid, clamp((aLat - aMax) / 6, 0, 0.6) * (sp > 6 ? 1 : 0));
    }
    c.yawRate = damp(c.yawRate, yt, hand ? 5 : 8.5, dt);
  }
  c.yaw += c.yawRate * dt;
  c.x += c.vx * dt; c.z += c.vz * dt;
  // dikey
  const gh = groundHeight(c.x, c.z, c.y);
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
    const prevGh = c.lastGh ?? gh;
    const grounded = c.y - gh <= 0.5 && c.vy <= 2 && Math.abs(gh - prevGh) < 1.6;
    if (grounded) {
      c.y += gh - prevGh;
      c.y += (gh - c.y) * Math.min(1, 14 * dt);
      if (c.y < gh - 0.01) c.y = gh;
      c.vy = 0;
    } else {
      c.vy -= 26 * dt; c.y += c.vy * dt;
      if (c.y <= gh) { if (c.vy < -6) c.rollV += (Math.random() - 0.5) * 2; c.y += (gh - c.y) * Math.min(1, 20 * dt); c.vy = 0; if (c.y < gh - 0.01) c.y = gh; }
    }
  }
  c.lastGh = gh;
  // çarpışmalar
  const fx2 = Math.sin(c.yaw), fz2 = Math.cos(c.yaw), rx2 = -fz2, rz2 = fx2;
  for (const o of circlesOf(c)) {
    pt.x = c.x + fx2 * o; pt.z = c.z + fz2 * o;
    const ox = pt.x, oz = pt.z;
    if (resolveCircle(g.col, pt, c.halfW - 0.05, hit, c.y)) {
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
  const sp2 = c.vx * c.vx + c.vz * c.vz;
  if (sp2 > 25 && !c.dead) {
    c.lampT = (c.lampT ?? 0) - dt;
    if (c.lampT <= 0) {
      c.lampT = 0.08;
      const spd = Math.sqrt(sp2), bx = c.x + fx2 * c.halfLen * 0.85, bz = c.z + fz2 * c.halfLen * 0.85;
      if (g.world.breakNear(bx, bz, 1.9, spd)) {
        c.vx *= 0.82; c.vz *= 0.82;
        g.carImpact(c, Math.min(spd * 0.45, 12), bx, bz);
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
  const frontH = groundHeight(c.x + fx3 * halfLen, c.z + fz3 * halfLen, c.y), rearH = groundHeight(c.x - fx3 * halfLen, c.z - fz3 * halfLen, c.y);
  const leftH = groundHeight(c.x - rx3 * halfW, c.z - rz3 * halfW, c.y), rightH = groundHeight(c.x + rx3 * halfW, c.z + rz3 * halfW, c.y);
  c.tp = damp(c.tp ?? 0, clamp(Math.atan2(frontH - rearH, halfLen * 2), -0.5, 0.5), 9, dt);
  c.tr = damp(c.tr ?? 0, clamp(Math.atan2(leftH - rightH, halfW * 2), -0.4, 0.4), 9, dt);
  m.group.rotation.set(-c.tp, c.yaw, c.tr, 'YXZ');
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
  // Akıllı görünürlük: yakınlık + kaliteye göre mesafe + kamera frustum'u birlikte.
  // Araç kadraj dışındayken (kamera arkası/yanı) veya çok uzaktayken hiç çizilmez.
  {
    const dc = Math.hypot(c.x - g.camera.position.x, c.z - g.camera.position.z);
    const carFar = Math.min(320, 170 + g.gfx.dist * 0.17);
    m.group.visible = dc < 40 || c === g.inCar || (dc < carFar && g.inView(c.x, c.y + 1, c.z, Math.max(c.halfLen, c.halfW) + 1.5));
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
