// Yol yüzeyi detayları: rögar kapağı, asfalt yaması ve yağmur ızgarası.
// Her chunk için tek seferde, asfaltın hemen üstünde (ROAD_LIFT + 8 mm) üretilir;
// renkler vertex başına pişirilir, ayrı doku/çizim çağrısı yoktur. Yerleşim
// kenar kimliği + parça indeksinden türetilir: aynı yol her seferinde aynı
// detayları alır (tekrarlanabilir), chunk sınırında bölünmez.
import type { REdge } from './roadnet';
import { ROAD_LIFT } from './roadnet';

export interface RoadDecalData { pos: number[]; nor: number[]; col: number[]; idx: number[]; count: number }
type C3 = [number, number, number];
const C_IRON: C3 = [0.075, 0.08, 0.09];
const C_IRON_HI: C3 = [0.13, 0.14, 0.155];
const C_PATCH: C3 = [0.07, 0.075, 0.085];
const C_PATCH_HI: C3 = [0.095, 0.1, 0.115];
const C_SLOT: C3 = [0.018, 0.02, 0.024];

function hash2(a: number, b: number) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Bir yolu parçası üzerinde, merkezden itibaren (along, right) dörtgeni. */
function quadAt(o: RoadDecalData, x: number, y: number, z: number, tx: number, tz: number, nx: number, nz: number, halfL: number, halfW: number, c: C3) {
  const p = (a: number, r: number): [number, number, number] => [x + tx * a + nx * r, y, z + tz * a + nz * r];
  // Köşeler: normal +y olacak sırada (gerekirse üçgen içinde çevrilir).
  tri(o, p(-halfL, -halfW), p(halfL, -halfW), p(halfL, halfW), c);
  tri(o, p(-halfL, -halfW), p(halfL, halfW), p(-halfL, halfW), c);
}
function tri(o: RoadDecalData, a: [number, number, number], b: [number, number, number], c: [number, number, number], col: C3) {
  const ux = b[0] - a[0], uz = b[2] - a[2], vx = c[0] - a[0], vz = c[2] - a[2];
  const ny = uz * vx - ux * vz;      // +y normal: (b-a) x (c-a)
  const q = ny >= 0 ? [a, b, c] : [a, c, b];
  const base = o.pos.length / 3;
  for (const p of q) { o.pos.push(p[0], p[1], p[2]); o.nor.push(0, 1, 0); o.col.push(col[0], col[1], col[2]); }
  o.idx.push(base, base + 1, base + 2);
}
function disc(o: RoadDecalData, x: number, y: number, z: number, r: number, n: number, c: C3) {
  const cy: [number, number, number] = [x, y, z];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * 6.2832, a1 = ((i + 1) / n) * 6.2832;
    tri(o, cy,
      [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r],
      [x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], c);
  }
}

/**
 * Bir chunk'a düşen yol detaylarını üretir. `x0,z0,size` chunk sınırıdır; detay
 * merkezi chunk'ın 2 m içinde değilse alınmaz (komşu chunk ile çift çizim yok).
 * `edges` yalnız chunk'a komşu kenarlardır (dünya taraması yok).
 */
export function buildRoadDecals(o: { x0: number; z0: number; size: number; edges: readonly REdge[] }): RoadDecalData | null {
  const { x0, z0, size, edges } = o;
  const out: RoadDecalData = { pos: [], nor: [], col: [], idx: [], count: 0 };
  const x1 = x0 + size, z1 = z0 + size, inset = 2.1;
  const yRoad = ROAD_LIFT + 0.008;
  for (const e of edges) {
    if (e.cls === 0) continue;
    const n = e.xs.length;
    for (let i = 2; i < n - 2; i++) {
      if (e.deck[i] || e.deck[i + 1]) continue;
      const xa = e.xs[i], za = e.zs[i], xb = e.xs[i + 1], zb = e.zs[i + 1];
      const mx = (xa + xb) / 2, mz = (za + zb) / 2;
      if (mx < x0 + inset || mx > x1 - inset || mz < z0 + inset || mz > z1 - inset) continue;
      const dx = xb - xa, dz = zb - za, l = Math.hypot(dx, dz) || 1;
      const tx = dx / l, tz = dz / l, nx = -tz, nz = tx;   // yol yönü ve sağ normali
      const y = e.ys[i] + (e.ys[i + 1] - e.ys[i]) * 0.5 + yRoad;
      const lane = e.width / 2;
      const h = hash2(e.id * 131 + i * 17, 19);
      // 1) Rögar kapağı: şerit içinde, hafif oturmuş döküm kapak.
      if (h < 0.055 && lane > 2.6) {
        const off = (hash2(e.id * 37 + i, 5) * 2 - 1) * lane * 0.42;
        const cx = mx + nx * off, cz = mz + nz * off;
        disc(out, cx, y, cz, 0.46, 14, C_IRON);
        disc(out, cx, y + 0.007, cz, 0.36, 14, C_IRON_HI);
        disc(out, cx, y + 0.012, cz, 0.12, 8, C_IRON);
        out.count++;
        continue;
      }
      // 2) Asfalt yaması: eski kazı/onarım izi, koyu ve hafif pürüzlü.
      const h2 = hash2(e.id * 73 + i * 29, 7);
      if (h2 < 0.045) {
        const off = (hash2(e.id * 53 + i * 11, 3) * 2 - 1) * lane * 0.34;
        const ang = Math.atan2(tx, tz) + (hash2(e.id * 19 + i, 11) - 0.5) * 0.18;
        const st = Math.sin(ang), ct = Math.cos(ang);
        const bl = 1.1 + hash2(e.id + i * 7, 13) * 0.9, bw = 0.75 + hash2(e.id * 5 + i, 17) * 0.65;
        const cx = mx + nx * off, cz = mz + nz * off;
        quadAt(out, cx, y, cz, st, ct, ct, -st, bl + 0.06, bw + 0.06, C_PATCH_HI);
        quadAt(out, cx, y + 0.005, cz, st, ct, ct, -st, bl, bw, C_PATCH);
        out.count++;
        continue;
      }
      // 3) Yağmur ızgarası: yol kenarında, mazgallı koyu ızgara.
      const h3 = hash2(e.id * 91 + i * 13, 23);
      if (h3 < 0.05) {
        const side = hash2(e.id * 7 + i, 29) < 0.5 ? 1 : -1;
        const off = side * (lane - 0.42);
        const cx = mx + nx * off, cz = mz + nz * off;
        quadAt(out, cx, y, cz, tx, tz, nx, nz, 0.55, 0.28, C_IRON);
        for (let k = -2; k <= 2; k++) quadAt(out, cx + tx * k * 0.18, y + 0.005, cz + tz * k * 0.18, tx, tz, nx, nz, 0.055, 0.22, C_SLOT);
        out.count++;
      }
    }
  }
  return out.count ? out : null;
}
