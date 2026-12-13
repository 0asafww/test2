import { describe, it, expect } from 'vitest';
import { CH, LOD_RES } from '../openworld';
import { GFX_PRESETS } from '../gfxpresets';

describe('openworld terrain lods', () => {
  it('every lod resolution divides the chunk size exactly', () => {
    for (const r of LOD_RES) {
      expect(CH % r).toBe(0);
      expect(Number.isInteger(CH / r)).toBe(true);
    }
  });

  it('lod resolutions are strictly coarser with distance', () => {
    for (let i = 1; i < LOD_RES.length; i++) expect(LOD_RES[i]).toBeGreaterThan(LOD_RES[i - 1]);
  });
});

describe('graphics profiles', () => {
  it('profiles scale monotonically from low to high', () => {
    const { low, medium, high } = GFX_PRESETS;
    for (const k of ['scale', 'dist', 'traffic', 'peds', 'detail', 'trees', 'shadows', 'msaa'] as const) {
      expect(low[k]).toBeLessThanOrEqual(medium[k]);
      expect(medium[k]).toBeLessThanOrEqual(high[k]);
    }
  });

  it('profiles carry no automatic quality field', () => {
    for (const p of Object.values(GFX_PRESETS)) expect('auto' in p).toBe(false);
  });
});
