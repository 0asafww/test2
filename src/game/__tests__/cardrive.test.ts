import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import type { Car } from '../types';
import type { Game } from '../Game';

vi.mock('../glbmodels', () => ({ setShadow: () => {} }));

import { stepCar } from '../vehicles';
import { CAR_SPECS, type CarType } from '../carspecs';

function makeCar(type: CarType): Car {
  const spec = CAR_SPECS[type];
  const mk = () => { const o = new THREE.Object3D(); return o; };
  const model = {
    group: mk(), body: mk(), spins: [mk(), mk(), mk(), mk()], steers: [mk(), mk()],
    head: new THREE.MeshBasicMaterial(), tail: new THREE.MeshBasicMaterial(),
    bodyMat: new THREE.MeshPhysicalMaterial(), beams: [], spec,
  };
  return {
    id: 1, type, model: model as unknown as Car['model'], color: 0xff0000, x: 2200, y: 0, z: 2000, yaw: 0,
    vx: 0, vz: 0, vy: 0, yawRate: 0, hp: spec.hp, maxHp: spec.hp, driver: 'player', mode: 'idle',
    throttle: 0, steer: 0, brake: 0, hand: false, steerCur: 0, pitch: 0, roll: 0, rollV: 0, lastVF: 0,
    nodeA: 0, prevA: 0, edge: 0, edgeDir: 1, pi: 0, burn: 0, dead: false, exploded: false,
    halfLen: spec.len / 2, halfW: spec.wid / 2, keep: true, stuck: 0, reverse: 0, revSteer: 1,
    police: false, mass: spec.mass, accel: spec.accel, maxSpeed: spec.maxSpeed,
    smokeT: 0, copsSpawned: false, shootCd: 0, thinkT: 0, skid: 0, clear: false, blocked: 0, lastHit: 0,
  } as Car;
}

function makeGame(cars: Car[]) {
  return {
    weather: { k: 0 }, world: { night: 0, breakNear: () => false },
    col: { nearBoxes: () => [], nearCircs: () => [], boxes: [], circs: [] },
    camera: { position: { x: 2200, y: 3, z: 1990 } }, inCar: cars[0] ?? null, keys: new Set<string>(),
    time: 0, gfx: { dist: 500 }, stars: 0, peds: [], cars, targetPos: { x: 0, z: 0 }, targetVel: { x: 0, z: 0 },
    fx: { smokePuff: () => {}, fireBall: () => {}, skidMark: () => {}, spark: () => {} },
    carImpact: () => {}, damageCar: () => {}, explode: () => {}, ejectToWater: () => {}, removeCar: () => {},
    inView: () => true,
  } as unknown as Game;
}

function run(g: Game, c: Car, sec: number) {
  const n = Math.round(sec * 60);
  for (let i = 0; i < n; i++) stepCar(g, c, 1 / 60);
}

describe('four wheel vehicle dynamics', () => {
  it('accelerates through gears with a torque-limited drivetrain', () => {
    const c = makeCar('sport');
    const g = makeGame([c]);
    c.throttle = 1;
    run(g, c, 5);
    const sp = Math.hypot(c.vx, c.vz);
    expect(sp).toBeGreaterThan(20);
    expect(sp).toBeLessThan(70);
    expect(c.gear!).toBeGreaterThanOrEqual(2);
    expect(c.rpm!).toBeGreaterThan(1500);
    expect(c.rpm!).toBeLessThanOrEqual(CAR_SPECS.sport.rpmMax * 1.03);
    expect(Number.isFinite(c.x) && Number.isFinite(c.z)).toBe(true);
  });

  it('does not exceed the spec top speed', () => {
    const c = makeCar('sedan');
    const g = makeGame([c]);
    c.throttle = 1;
    run(g, c, 15);
    const sp = Math.hypot(c.vx, c.vz);
    expect(sp).toBeGreaterThan(25);
    expect(sp).toBeLessThanOrEqual(CAR_SPECS.sedan.maxSpeed * 1.06);
  });

  it('brakes hard from speed', () => {
    const c = makeCar('sedan');
    const g = makeGame([c]);
    c.throttle = 1;
    run(g, c, 4);
    const before = Math.hypot(c.vx, c.vz);
    c.throttle = 0; c.brake = 1;
    run(g, c, 2.5);
    const after = Math.hypot(c.vx, c.vz);
    expect(after).toBeLessThan(before * 0.45);
  });

  it('reverses when throttle is held back at standstill', () => {
    const c = makeCar('van');
    const g = makeGame([c]);
    c.throttle = -1;
    run(g, c, 2);
    expect(c.vz).toBeLessThan(-1);
  });

  it('turns in and builds more slip with the handbrake', () => {
    const c = makeCar('sport');
    const g = makeGame([c]);
    c.throttle = 1;
    run(g, c, 3);
    c.throttle = 0; c.steer = 1;
    run(g, c, 0.6);
    const normalSlip = c.slipR ?? 0;
    expect(c.yaw).toBeLessThan(-0.08);
    c.hand = true;
    run(g, c, 0.7);
    expect(c.skid).toBeGreaterThan(0.2);
    expect(c.slipR ?? 0).toBeGreaterThanOrEqual(normalSlip * 0.8);
    expect(Math.abs(c.yawRate)).toBeGreaterThan(0.15);
    expect(Number.isFinite(c.yawRate)).toBe(true);
  });

  it('spins the rear wheels harder in the sports car than in the sedan', () => {
    const rwd = makeCar('sport');
    const gr = makeGame([rwd]);
    rwd.throttle = 1;
    run(gr, rwd, 0.4);
    const fwd = makeCar('sedan');
    const gf = makeGame([fwd]);
    fwd.throttle = 1;
    run(gf, fwd, 0.4);
    expect(rwd.spin ?? 0).toBeGreaterThan(0.05);
    expect(fwd.spin ?? 0).toBeLessThan(rwd.spin ?? 0);
  });

  it('keeps heavy vehicles slower to accelerate than sports cars', () => {
    const bus = makeCar('bus');
    const gb = makeGame([bus]);
    bus.throttle = 1;
    run(gb, bus, 4);
    const sport = makeCar('sport');
    const gs = makeGame([sport]);
    sport.throttle = 1;
    run(gs, sport, 4);
    expect(Math.hypot(bus.vx, bus.vz)).toBeLessThan(Math.hypot(sport.vx, sport.vz));
    expect(Math.hypot(bus.vx, bus.vz)).toBeGreaterThan(2);
  });
});
