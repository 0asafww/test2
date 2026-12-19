// Gerçek arazi örgüsünün testi: matematiksel yükseklik testlerinin (roadterrain.test.ts)
// yanında, ÜRETİLEN üçgenlerin asfaltın üstüne çıkıp çıkmadığını doğrular.
// Kaba LOD üçgeni asfaltın üzerine köprü kurarsa köşe testleri bunu göremez:
// sorun köşede değil, köşeler arasındaki üçgen yüzeyindedir.
import { describe, it, expect } from 'vitest';
import { WM } from '../worldmap';
import { CH, LOD_RES, buildTerrainData, type TerrainMeshData } from '../openworld';
import { DECK, ROAD_MESH_RES, ROAD_LIFT, SHOULDER_FLAT } from '../roadnet';

const net = WM.roads;
const HALF = WM.map.half;
const NCH = Math.round((HALF * 2) / CH);

function chunkOf(x: number, z: number) {
  const ci = Math.min(NCH - 1, Math.max(0, Math.floor((x + HALF) / CH)));
  const cj = Math.min(NCH - 1, Math.max(0, Math.floor((z + HALF) / CH)));
  return { ci, cj, x0: -HALF + ci * CH, z0: -HALF + cj * CH };
}

/** Üretim fonksiyonunu üretimdeki ayarlarla çağırır (renk sabit: test rengi önemsiz). */
function build(x0: number, z0: number, lod: number): TerrainMeshData {
  const res = LOD_RES[lod];
  return buildTerrainData({
    x0, z0, size: CH, res,
    roads: net,
    heightAt: (x, z) => WM.map.heightAt(x, z),
    color: (_x, _z, _y, out) => { out[0] = 0.5; out[1] = 0.5; out[2] = 0.5; },
    band: lod <= 1 ? SHOULDER_FLAT : 0.5,
    roadRes: ROAD_MESH_RES,
  });
}

/** Bir üçgenin (x,z) noktasındaki yüksekliği (düzlem enterpolasyonu). */
function triY(d: TerrainMeshData, a: number, b: number, c: number, x: number, z: number) {
  const ax = d.pos[a * 3], ay = d.pos[a * 3 + 1], az = d.pos[a * 3 + 2];
  const bx = d.pos[b * 3], by = d.pos[b * 3 + 1], bz = d.pos[b * 3 + 2];
  const cx = d.pos[c * 3], cy = d.pos[c * 3 + 1], cz = d.pos[c * 3 + 2];
  const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
  if (Math.abs(det) < 1e-9) return (ay + by + cy) / 3;
  const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
  const l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
  const l3 = 1 - l1 - l2;
  return ay * l1 + by * l2 + cy * l3;
}

/** Asfalt yüzeyi: profilden (segment projeksiyonu) asfaltın üst kotu. */
function surfaceOf(x: number, z: number) {
  const p = net.profileAt(x, z);
  return p ? p.y + ROAD_LIFT : 0;
}

/** Üçgenin tamamı bir yolun asfalt şeridinin içinde mi? */
function insideAsphalt(x: number, z: number, margin = 0.2) {
  const p = net.profileAt(x, z);
  return !!p && p.d <= p.lane - margin;
}

describe('arazi örgüsü (gerçek üçgenler)', () => {
  it('köşe ve diziler tutarlı, indeksler aralık içinde', () => {
    for (const lod of [0, 1, 2, 3]) {
      const c = chunkOf(0, 0);
      const d = build(c.x0, c.z0, lod);
      expect(d.pos.length).toBe(d.nor.length);
      expect(d.pos.length / 3 * 2).toBe(d.uv.length);
      expect(d.idx.length % 3).toBe(0);
      const nv = d.pos.length / 3;
      for (const i of d.idx) expect(i).toBeGreaterThanOrEqual(0), expect(i).toBeLessThan(nv);
      for (let i = 0; i < nv; i++) {
        expect(Number.isFinite(d.pos[i * 3])).toBe(true);
        expect(Number.isFinite(d.pos[i * 3 + 1])).toBe(true);
        expect(Number.isFinite(d.pos[i * 3 + 2])).toBe(true);
      }
    }
  });

  it('hiçbir üçgen asfaltın üstüne çıkmaz (tüm LOD seviyeleri)', () => {
    // Yolların geçtiği chunk'lar: rastgele örneklemek yerine gerçek yol
    // noktalarından chunk topla (sorun yalnız yol koridorunda doğabilir).
    const seen = new Set<string>();
    const chunks: { ci: number; cj: number; x0: number; z0: number }[] = [];
    for (const e of net.edges) {
      if (e.deck.some((d) => d !== DECK.None)) continue;
      for (let i = 0; i + 1 < e.xs.length; i += 4) {
        const c = chunkOf(e.xs[i], e.zs[i]);
        const k = `${c.ci},${c.cj}`;
        if (seen.has(k)) continue;
        seen.add(k); chunks.push(c);
        if (chunks.length >= 14) break;
      }
      if (chunks.length >= 14) break;
    }
    expect(chunks.length).toBeGreaterThan(4);

    let checked = 0;
    for (const c of chunks) {
      for (const lod of [1, 2, 3]) {         // LOD 0 zaten 4 m: kaplama hizasında
        const d = build(c.x0, c.z0, lod);
        for (let t = 0; t + 2 < d.idx.length; t += 3) {
          const a = d.idx[t], b = d.idx[t + 1], cc = d.idx[t + 2];
          // Üçgenin ağırlık merkezi ve kenar orta noktaları: yüzeyin gerçek örnekleri.
          const gx = (d.pos[a * 3] + d.pos[b * 3] + d.pos[cc * 3]) / 3;
          const gz = (d.pos[a * 3 + 2] + d.pos[b * 3 + 2] + d.pos[cc * 3 + 2]) / 3;
          if (!insideAsphalt(gx, gz)) continue;
          const y = triY(d, a, b, cc, gx, gz);
          const surf = surfaceOf(gx, gz);
          // Asfalt üst yüzeyinin altında kalmalı (üstüne çıkmak = çimen duvarı).
          expect(y).toBeLessThan(surf);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('kaba LOD yolda 4 m alt hücrelere bölünür (asfalt köprüsü kurulamaz)', () => {
    // Kör bir chunk seç: yol içeren bir chunk bulunana kadar yol noktalarını gez.
    let found = 0;
    for (const e of net.edges) {
      if (e.deck.some((d) => d !== DECK.None)) continue;
      const c = chunkOf(e.xs[e.xs.length >> 1], e.zs[e.xs.length >> 1]);
      for (const lod of [2, 3]) {
        const res = LOD_RES[lod];
        const n = CH / res;
        const refine = net.refineCells(c.x0, c.z0, CH, n, res, 0.5);
        let any = 0;
        for (let i = 0; i < refine.length; i++) any += refine[i];
        expect(res).toBeGreaterThan(ROAD_MESH_RES);
        expect(any).toBeGreaterThan(0);
        found++;
      }
      if (found >= 6) break;
    }
    expect(found).toBeGreaterThan(0);
  });

  it('komşu chunk sınırında yükseklik ve normaller aynı (çatlak/basamak yok)', () => {
    const c = chunkOf(0, 0);
    // Kenar çizgisi: sol chunk'ın x = x0+CH sınırı = sağ chunk'ın x = x0 sınırı.
    const bx = c.x0 + CH;
    for (const lod of [1, 2, 3]) {
      const a = build(c.x0, c.z0, lod), b = build(bx, c.z0, lod);
      // Aynı (x,z) köşesi eteğin altına (y-6) ve asfalt altına indirilen kopyalarla
      // birden çok kez geçebilir: yüzey yüksekliği en büyük y'dir.
      const edge = (d: TerrainMeshData) => {
        const m = new Map<number, { y: number; nx: number; ny: number; nz: number }>();
        for (let i = 0; i < d.pos.length / 3; i++) {
          const x = d.pos[i * 3], y = d.pos[i * 3 + 1], z = d.pos[i * 3 + 2];
          if (Math.abs(x - bx) > 1e-3 || z < c.z0 - 1e-3 || z > c.z0 + CH + 1e-3) continue;
          const k = Math.round(z * 100);
          const old = m.get(k);
          if (!old || y > old.y) m.set(k, { y, nx: d.nor[i * 3], ny: d.nor[i * 3 + 1], nz: d.nor[i * 3 + 2] });
        }
        return m;
      };
      const ea = edge(a), eb = edge(b);
      expect(ea.size).toBeGreaterThan(3);
      let shared = 0;
      for (const [k, va] of ea) {
        const vb = eb.get(k);
        // Yol yakınında bir taraf 4 m'ye bölünüp diğer taraf bölünmeyebilir:
        // ortak köşelerin yükseklik ve normalleri birebir aynı olmalı.
        if (!vb) continue;
        shared++;
        expect(Math.abs(va.y - vb.y), `lod ${lod} y z ${k / 100}`).toBeLessThan(1e-5);
        expect(Math.abs(va.nx - vb.nx) + Math.abs(va.ny - vb.ny) + Math.abs(va.nz - vb.nz), `lod ${lod} normal z ${k / 100}`).toBeLessThan(1e-5);
      }
      expect(shared, `lod ${lod}`).toBeGreaterThan(3);
    }
  });
});