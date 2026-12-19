// Yol yüzeyi detayları: rögar kapağı, asfalt yaması ve yağmur ızgarası
// asfaltın hemen üstünde, chunk içinde ve tekrarlanabilir olmalı.
import { describe, expect, it } from 'vitest';
import { buildRoadDecals } from '../roaddetail';
import { ROAD_LIFT, type REdge } from '../roadnet';

function straightEdge(id: number, len: number, width = 12): REdge {
  const xs: number[] = [], zs: number[] = [], ys: number[] = [], deck: number[] = [];
  for (let x = -len / 2; x <= len / 2 + 1e-6; x += 8) { xs.push(x); zs.push(0); ys.push(5); deck.push(0); }
  return {
    id, a: 0, b: 1, cls: 2, width, len, street: 'collector',
    xs: Float32Array.from(xs), zs: Float32Array.from(zs), ys: Float32Array.from(ys), deck: Uint8Array.from(deck),
  } as unknown as REdge;
}

describe('yol yüzeyi detayları', () => {
  it('asfaltın üstünde, geçerli üçgenlerle ve chunk içinde üretilir', () => {
    const edges = [straightEdge(1, 1000), straightEdge(2, 1000, 9), straightEdge(3, 1000, 14)];
    const d = buildRoadDecals({ x0: -300, z0: -300, size: 600, edges });
    expect(d).toBeTruthy();
    expect(d!.count).toBeGreaterThan(5);
    expect(d!.pos.length).toBe(d!.nor.length);
    expect(d!.pos.length).toBe(d!.col.length);
    expect(d!.idx.length % 3).toBe(0);
    const nv = d!.pos.length / 3;
    for (let i = 0; i < nv; i++) {
      const x = d!.pos[i * 3], y = d!.pos[i * 3 + 1], z = d!.pos[i * 3 + 2];
      expect(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)).toBe(true);
      // Asfaltın üstünde (yol merkez yüksekliği 5 + ROAD_LIFT + 8 mm'den aşağı değil).
      expect(y).toBeGreaterThanOrEqual(5 + ROAD_LIFT + 0.007);
      // Detay chunk sınırının içinde kalır (komşu chunk'ta çift çizilmez).
      expect(x).toBeGreaterThanOrEqual(-300);
      expect(x).toBeLessThanOrEqual(300);
    }
    for (const i of d!.idx) { expect(i).toBeGreaterThanOrEqual(0); expect(i).toBeLessThan(nv); }
    // Normaller yukarı bakar (üçgen sıralaması doğru).
    for (let i = 0; i < nv; i++) expect(d!.nor[i * 3 + 1]).toBeCloseTo(1, 6);
  });

  it('aynı chunk ve kenarlar için her seferinde aynı detaylar (tekrarlanabilir)', () => {
    const edges = [straightEdge(4, 1000, 11)];
    const a = buildRoadDecals({ x0: -300, z0: -300, size: 600, edges });
    const b = buildRoadDecals({ x0: -300, z0: -300, size: 600, edges });
    expect(a).toBeTruthy();
    expect(a!.count).toBeGreaterThan(5);
    expect(a!.count).toBe(b!.count);
    expect(a!.pos).toEqual(b!.pos);
    expect(a!.idx).toEqual(b!.idx);
  });

  it('yol kenarı yoksa ya da yalnız otoban varsa detay üretilmez', () => {
    expect(buildRoadDecals({ x0: 0, z0: 0, size: 200, edges: [] })).toBeNull();
    const e = straightEdge(5, 400);
    e.cls = 0;
    expect(buildRoadDecals({ x0: -100, z0: -100, size: 200, edges: [e] })).toBeNull();
  });
});
