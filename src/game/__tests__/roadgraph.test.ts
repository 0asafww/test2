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
    expect(ROADS.edges.filter((e) => e.lanes === 4).every((e) => e.len === P)).toBe(true);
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

  it('şehir ızgarasını korur ve tepe yollarını aynı grafiğe bağlar', () => {
    expect(ROADS.nodes.filter((n) => n.k >= 0).length).toBe((NB + 1) * (NB + 1));
    const from = nodeId(NB, 2), to = ROADS.nearest(459, 65), path = ROADS.path(from, to);
    expect(path).not.toBeNull();
    expect(path!.some((id) => ROADS.nodes[id].k < 0)).toBe(true);
  });
});
