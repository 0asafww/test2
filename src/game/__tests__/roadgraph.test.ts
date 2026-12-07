import { describe, expect, it } from 'vitest';
import { ROADS, nodeId } from '../roadgraph';
import { NB, P } from '../physics';

describe('yol grafiği (GPS/rota)', () => {
  it('komşu düğümler arasında yol bulur', () => {
    const p = ROADS.path(nodeId(0, 0), nodeId(0, 1));
    expect(p).not.toBeNull();
    expect(p!.length).toBe(2);
  });

  it('uzak düğümlerde yol uzunluğu Manhattan mesafesi kadar', () => {
    const p = ROADS.path(nodeId(0, 0), nodeId(3, 4))!;
    expect(p.length - 1).toBe(7);
    expect(ROADS.edges.every((e) => e.len === P)).toBe(true);
  });

  it('kapalı kenar rotayı uzatır, rota yine bulunur', () => {
    const a = nodeId(0, 0), b = nodeId(0, 1);
    ROADS.setClosed(a, b, true);
    const p = ROADS.path(a, b)!;
    expect(p.length - 1).toBeGreaterThan(1);
    ROADS.setClosed(a, b, false);
    expect(ROADS.path(a, b)!.length).toBe(2);
  });

  it('rota dünya koordinatlarında başlar ve biter', () => {
    const r = ROADS.route(-200, -200, 200, 200)!;
    expect(r.length).toBeGreaterThan(3);
    expect(r[0]).toEqual([-200, -200]);
    expect(r[r.length - 1]).toEqual([200, 200]);
  });

  it('düğüm sayısı ızgara ile tutarlı', () => {
    expect(ROADS.nodes.length).toBe((NB + 1) * (NB + 1));
  });
});
