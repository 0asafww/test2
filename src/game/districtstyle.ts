// Mahalle kimliği: her semt türü kaldırım genişliği, sokak lambası (sıklık ve
// ışık tonu), semt tabelası, ağaç/çalı yoğunluğu, bank/çöp kutusu, trafik ve
// yaya yoğunluğu ile NPC davranışı (yürüme hızı, koşu, sohbet) bakımından
// ayrışır. Saf veri + saf fonksiyon: render/DOM yok, test edilebilir.
import type { District, DistrictKind } from './urbanlayout';

/** Trafik araç türü karışımı (toplam 1). */
export interface TrafficMix { sedan: number; suv: number; taxi: number; van: number; sport: number; police: number }
export type TrafficType = keyof TrafficMix;
/** Çit türü: çalı, ahşap çit, taş duvar, sac/tel örgü. */
export type FenceKind = 'hedge' | 'picket' | 'wall' | 'metal';

export interface DistrictStyle {
  /** Kaldırım genişliği çarpanı (yol tipi tabanına uygulanır). */
  walk: number;
  /** Sokak lambası: kaç örnek (8 m) aralıkla dikilir (küçük = sık). */
  lampEvery: number;
  /** Lamba ışığının tonu (0xRRGGBB; ortak lamba rengine çarpılır). */
  lamp: number;
  /** Ağaç / çalı yoğunluğu çarpanı (1 = normal). */
  trees: number;
  /** Kaldırım bankı / çöp kutusu: kaç örnekte bir (0 = yok). */
  benchEvery: number;
  binEvery: number;
  /** Çit türü ve boyu (m): çalı, ahşap çit, taş duvar, sac. */
  fence: FenceKind; fenceH: number;
  /** Semt adı tabelası: kavşaklarda dikilme olasılığı (0..1); zemin ve yazı. */
  sign: number; signBg: string; signInk: string;
  /** Trafik ve yaya yoğunluğu çarpanı (sürükleme tavanı). */
  traffic: number; peds: number;
  /** Yaya yürüme hızı çarpanı, koşu ve sohbet olasılığı çarpanı. */
  walkSpeed: number; jog: number; chat: number;
  /** Baskın araç karışımı (trafik türü ağırlıkları). */
  mix: TrafficMix;
}

export const DISTRICT_STYLE: Record<DistrictKind, DistrictStyle> = {
  center: {
    walk: 1.3, lampEvery: 3, lamp: 0xfff0cc, trees: 0.55, benchEvery: 3, binEvery: 2, fence: 'wall', fenceH: 0.85,
    sign: 1, signBg: '#12304a', signInk: '#dff2ff', traffic: 1.45, peds: 1.6, walkSpeed: 1.12, jog: 0.1, chat: 0.65,
    mix: { sedan: 0.36, suv: 0.16, taxi: 0.24, van: 0.08, sport: 0.1, police: 0.06 },
  },
  apartments: {
    walk: 1.05, lampEvery: 5, lamp: 0xf3efe2, trees: 0.8, benchEvery: 5, binEvery: 4, fence: 'hedge', fenceH: 0.95,
    sign: 0.7, signBg: '#1d3a2a', signInk: '#e8ffe8', traffic: 1, peds: 1, walkSpeed: 1, jog: 0.18, chat: 1,
    mix: { sedan: 0.42, suv: 0.2, taxi: 0.12, van: 0.1, sport: 0.12, police: 0.04 },
  },
  houses: {
    walk: 0.85, lampEvery: 6, lamp: 0xffe6b8, trees: 1.15, benchEvery: 0, binEvery: 7, fence: 'picket', fenceH: 0.95,
    sign: 0.5, signBg: '#2a2f1a', signInk: '#f2f2d8', traffic: 0.6, peds: 0.8, walkSpeed: 0.9, jog: 0.26, chat: 1.35,
    mix: { sedan: 0.46, suv: 0.26, taxi: 0.04, van: 0.08, sport: 0.15, police: 0.01 },
  },
  coast: {
    walk: 1.15, lampEvery: 4, lamp: 0xdfeeff, trees: 1.3, benchEvery: 3, binEvery: 3, fence: 'picket', fenceH: 0.85,
    sign: 0.8, signBg: '#1a4450', signInk: '#e6fbff', traffic: 0.55, peds: 1.3, walkSpeed: 0.86, jog: 0.2, chat: 1.2,
    mix: { sedan: 0.36, suv: 0.22, taxi: 0.16, van: 0.06, sport: 0.18, police: 0.02 },
  },
  industry: {
    walk: 0.7, lampEvery: 8, lamp: 0xd8e8e0, trees: 0.25, benchEvery: 0, binEvery: 5, fence: 'metal', fenceH: 1.15,
    sign: 0.5, signBg: '#3a3a2a', signInk: '#f4f4d8', traffic: 1.1, peds: 0.55, walkSpeed: 1.05, jog: 0.05, chat: 0.6,
    mix: { sedan: 0.3, suv: 0.14, taxi: 0.06, van: 0.32, sport: 0.06, police: 0.12 },
  },
  village: {
    walk: 0.6, lampEvery: 10, lamp: 0xffe0a8, trees: 1.4, benchEvery: 0, binEvery: 9, fence: 'picket', fenceH: 0.9,
    sign: 0.6, signBg: '#2f331f', signInk: '#f0f0d8', traffic: 0.35, peds: 0.55, walkSpeed: 0.82, jog: 0.06, chat: 1.5,
    mix: { sedan: 0.44, suv: 0.2, taxi: 0.02, van: 0.28, sport: 0.04, police: 0.02 },
  },
  luxury: {
    walk: 1.2, lampEvery: 6, lamp: 0xffe2b0, trees: 1.25, benchEvery: 4, binEvery: 6, fence: 'hedge', fenceH: 1.25,
    sign: 0.9, signBg: '#1f2412', signInk: '#ffe2a0', traffic: 0.35, peds: 0.6, walkSpeed: 0.94, jog: 0.36, chat: 0.75,
    mix: { sedan: 0.3, suv: 0.3, taxi: 0.04, van: 0.06, sport: 0.29, police: 0.01 },
  },
};

/** Noktanın semt türü: şehir planındaki en yakın semt (yarıçapının 1,35 katı içinde). */
export function districtKindAt(districts: readonly District[], x: number, z: number): DistrictKind | null {
  let best: District | null = null, bs = Infinity;
  for (const d of districts) {
    const s = Math.hypot(x - d.x, z - d.z) / d.radius;
    if (s < bs) { bs = s; best = d; }
  }
  if (!best || bs > 1.35) return null;
  return best.kind;
}

/** Semt stili: şehir dışı (kırsal) varsayılan köy/kırsal kimliğidir. */
export function styleOf(kind: DistrictKind | null | undefined): DistrictStyle {
  return DISTRICT_STYLE[kind ?? 'village'];
}

const ORDER: TrafficType[] = ['sedan', 'suv', 'taxi', 'van', 'sport', 'police'];
/** Rastgele 0..1 değerine göre trafik türü (semt karışımına dağıtılmış). */
export function trafficRoll(mix: TrafficMix, roll: number): TrafficType {
  let acc = 0;
  for (const k of ORDER) { acc += mix[k]; if (roll < acc) return k; }
  return 'sedan';
}
export function trafficType(kind: DistrictKind | null | undefined, roll: number): TrafficType {
  return trafficRoll(styleOf(kind).mix, Math.max(0, Math.min(0.9999, roll)));
}

/** Yaya davranışı: semte göre yürüme hızı ve koşucu olup olmadığı. */
export function pedTrait(kind: DistrictKind | null | undefined, speedRoll: number, jogRoll: number): { speedMul: number; jog: boolean } {
  const st = styleOf(kind);
  const speedMul = st.walkSpeed * (0.9 + Math.max(0, Math.min(1, speedRoll)) * 0.18);
  return { speedMul: jogRoll < st.jog ? speedMul * 1.45 : speedMul, jog: jogRoll < st.jog };
}

// ---------------------------------------------------------------- boşluk tespiti
/** Doldurulacak boş arsa türleri: bina kurulmayan, yalnız zemin kaplaması olan. */
export const EMPTY_PARCEL_USES = new Set(['park', 'square', 'parking', 'green', 'court', 'access']);

/** Şehir planında boş kalan (bina kurulmayan) parseller: zemin kaplamasıyla doldurulur. */
export function emptyParcels<T extends { use: string }>(parcels: readonly T[]): T[] {
  return parcels.filter((p) => EMPTY_PARCEL_USES.has(p.use));
}

/**
 * Anlamsız yol uçları: tek kenara bağlı, çıkmaz sokak (close) olmayan düğümler.
 * Bunlar boşta biten yollardır; dönüş başı (bulb) eklenerek tamamlanır.
 */
export function roadEnds<N extends { id: number; x: number; z: number; edges: number[] }>(nodes: readonly N[], edges: readonly { id: number; street?: string }[]) {
  const out: N[] = [];
  for (const n of nodes) {
    if (n.edges.length !== 1) continue;
    const e = edges[n.edges[0]];
    if (!e || e.street === 'close') continue;
    out.push(n);
  }
  return out;
}

export interface SidewalkCorner { node: number; a: number; b: number; x: number; z: number; yaw: number }
/**
 * Kopuk kaldırım köşeleri: bir kavşakta iki komşu (düz devam olmayan) yaya
 * yolu kenarı kaldırımları arasında kalan, kaldırımla doldurulmamış köşe.
 * Her köşe için doldurma noktası (düğümden içe doğru) döner.
 */
export function sidewalkCorners(
  nodes: readonly { id: number; x: number; z: number; edges: number[] }[],
  edges: readonly { id: number; a: number; b: number; xs: ArrayLike<number>; zs: ArrayLike<number>; cls: number; street?: string; deck: ArrayLike<number> }[],
) {
  const out: SidewalkCorner[] = [];
  for (const nd of nodes) {
    const es = nd.edges.map((id) => edges[id]).filter((e) => e && e.cls !== 0);
    if (es.length < 2) continue;
    const dir = es.map((e) => {
      const i1 = e.a === nd.id ? Math.min(1, e.xs.length - 1) : Math.max(0, e.xs.length - 2), i0 = e.a === nd.id ? 0 : e.xs.length - 1;
      const dx = e.xs[i1] - e.xs[i0], dz = e.zs[i1] - e.zs[i0], l = Math.hypot(dx, dz) || 1;
      return { e, tx: dx / l, tz: dz / l, ang: Math.atan2(dx, dz) };
    });
    dir.sort((p, q) => p.ang - q.ang);
    // İki kenarlı düğümde tek çift vardır; üç ve daha fazlada her komşu çifti.
    const pairs = dir.length === 2 ? 1 : dir.length;
    for (let i = 0; i < pairs; i++) {
      const a = dir[i], b = dir[(i + 1) % dir.length];
      // Düz devam (karşıt yön) köşe değildir: kaldırım zaten düz gider.
      if (a.tx * b.tx + a.tz * b.tz < -0.86) continue;
      out.push({ node: nd.id, a: a.e.id, b: b.e.id, x: nd.x, z: nd.z, yaw: Math.atan2(a.tx + b.tx, a.tz + b.tz) });
    }
  }
  return out;
}
