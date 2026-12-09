import { describe, expect, it } from 'vitest';
import { groundHeight, waterDepth } from '../physics';
import { nearestCoastalRoad } from '../coastaldistrict';

describe('Coastal Heights', () => {
  it('has a traversable ridge above the existing flat city edge', () => {
    expect(groundHeight(405, -108)).toBeGreaterThan(20);
    expect(groundHeight(405, -108) - groundHeight(338.668, -108)).toBeGreaterThan(15);
    expect(waterDepth(405, -108)).toBe(0);
  });

  it('keeps the custom road grade aligned with collision ground height', () => {
    const road = nearestCoastalRoad(449, -48);
    expect(road).not.toBeNull();
    expect(groundHeight(road!.x, road!.z)).toBeCloseTo(road!.y, 1);
  });
});
