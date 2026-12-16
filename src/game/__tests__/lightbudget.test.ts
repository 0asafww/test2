import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { LightBudget } from '../lightbudget';

function makeScene(n: number) {
  const scene = new THREE.Scene();
  const lights: THREE.PointLight[] = [];
  for (let i = 0; i < n; i++) {
    const l = new THREE.PointLight(0xffffff, 0, 30, 1.5);
    l.position.set(i * 5, 2, 0);
    scene.add(l);
    lights.push(l);
  }
  scene.updateMatrixWorld(true);
  return { scene, lights };
}

function visibleCount(scene: THREE.Scene) {
  let c = 0;
  scene.traverse((o) => { if ((o as THREE.PointLight).isPointLight && o.visible) c++; });
  return c;
}

describe('LightBudget', () => {
  it('keeps the visible point light count constant', () => {
    const { scene, lights } = makeScene(20);
    const lb = new LightBudget(scene);
    const cam = new THREE.Vector3(0, 2, 0);
    for (const k of [2, 4, 6]) {
      lb.update(scene, cam, k);
      expect(visibleCount(scene)).toBe(k);
      lights[3].intensity = 50;
      lights[7].intensity = 80;
      lb.update(scene, cam, k);
      expect(visibleCount(scene)).toBe(k);
      lights[3].intensity = 0;
      lights[7].intensity = 0;
      lb.update(scene, cam, k);
      expect(visibleCount(scene)).toBe(k);
    }
  });

  it('prefers the strongest nearby lights and hides idle ones', () => {
    const { scene, lights } = makeScene(12);
    const lb = new LightBudget(scene);
    for (const l of lights) l.intensity = 40;
    lights[0].intensity = 400;
    const cam = new THREE.Vector3(0, 2, 0);
    lb.update(scene, cam, 2);
    expect(lights[0].visible).toBe(true);
    expect(lights[1].visible).toBe(true);
    expect(lights[2].visible).toBe(false);
    expect(lights[11].visible).toBe(false);
    expect(visibleCount(scene)).toBe(2);
  });

  it('ignores lights inside hidden groups and lights out of range', () => {
    const scene = new THREE.Scene();
    const hidden = new THREE.Group();
    hidden.visible = false;
    const inside = new THREE.PointLight(0xffffff, 100, 30, 1.5);
    hidden.add(inside);
    const far = new THREE.PointLight(0xffffff, 100, 30, 1.5);
    far.position.set(900, 0, 0);
    scene.add(hidden, far);
    scene.updateMatrixWorld(true);
    const lb = new LightBudget(scene);
    lb.update(scene, new THREE.Vector3(), 3);
    expect(inside.visible).toBe(false);
    expect(far.visible).toBe(false);
    expect(visibleCount(scene)).toBe(3);
  });
});
