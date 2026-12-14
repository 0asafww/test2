import { describe, expect, it, vi } from 'vitest';
import type { Car } from '../types';

vi.mock('../glbmodels', () => ({ setShadow: () => {} }));

import { rayCar } from '../vehicles';

const car = (type: Car['type']) => ({
  type, x: 0, y: 0, z: 0, yaw: 0, halfW: 1, halfLen: 2,
}) as unknown as Car;

describe('vehicle bullet collision', () => {
  it('blocks rays through the vehicle body', () => {
    expect(rayCar(car('sedan'), 0, 1, -5, 0, 0, 1)).toBeCloseTo(3);
  });

  it('covers the taller cargo-van body', () => {
    expect(rayCar(car('van'), 0, 2.2, -5, 0, 0, 1)).toBeCloseTo(3);
    expect(rayCar(car('sedan'), 0, 2.2, -5, 0, 0, 1)).toBe(Infinity);
  });
});
