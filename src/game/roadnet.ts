import { MinHeap } from './minheap';
import type { MapData } from './mapgen';
import { surveyCity, sidewalkWidth, streetWidths, type CityPlan, type District, type StreetKind } from './urbanlayout';
import { districtKindAt } from './districtstyle';

export const RC = { Highway: 0, Arterial: 1, Street: 2 } as const;
export const DECK = { None: 0, Bridge: 1, Overpass: 2 } as const;
export type HubKind = 'city' | 'coast' | 'lake' | 'mountain' | 'plain';

export interface Hub { id: number; kind: HubKind; x: number; z: number; radius: number; node: number }
export interface RNode { id: number; x: number; z: number; y: number; edges: number[] }
export interface REdge {
  id: number; a: number; b: number; cls: number; width: number; len: number; street?: StreetKind;
  xs: Float32Array; zs: Float32Array; ys: Float32Array; deck: Uint8Array;
}
export interface SignalApproach { edge: number; group: 0 | 1; tx: number; tz: number; stop: number }
export interface Signal { node: number; offset: number; approaches: SignalApproach[] }
export function signalPhase(s: Signal, group: number, time: number) {
  const t = (time + s.offset + (group ? 12 : 0)) % 24;
  return t < 9 ? 2 : t < 11 ? 1 : 0;
}
export interface Zebra { x: number; z: number; nx: number; nz: number; h: number }

export interface RoadHit { d: number; edge: number; i: number; x: number; z: number; y: number }
interface SegRec {
  ei: number; i: number; ax: number; az: number; bx: number; bz: number;
  lane: number; edge: number; half: number; ya: number; yb: number; deck: number;
  /** refineCells taraması için damga: her sorguda Set ayırmadan tekilleştirir. */
  st?: number;
}

/**
 * Yol profili sorgusunun sonucu. Görsel arazi örgüsü, görsel kaplama ve fizik
 * aynı değeri okur; 4 m ızgaranın enterpolasyon hatası oluşmaz.
 */
export interface RoadProfile {
  /** Yol merkez çizgisine yanal uzaklık (m). */
  d: number;
  /** Bu noktadaki yol merkez çizgisi yüksekliği (m). */
  y: number;
  /** Asfalt yarı genişliği (m). */
  lane: number;
  /** Asfalt + kaldırım yarı genişliği, yani bordür çizgisi (m). */
  edge: number;
}

const WIDTH = [14, 11, 8];
const SAMPLE = 8;
const GRADE = 0.13;
/**
 * Yol profili. Görsel kaplama (openworld), arazi örgüsü ve fizik (physics) bu
 * sabitleri okur: görünen asfalt ile yürünen zemin aynı yüzeyden gelir.
 */
/** Asfalt üst yüzeyi, yol merkez çizgisinin bu kadar üstünde (m). */
export const ROAD_LIFT = 0.05;
/** Kaldırım üst yüzeyi, yol merkez çizgisinin bu kadar üstünde (m). */
export const SIDEWALK_LIFT = 0.2;
/** Yol koridorunun altındaki arazi, asfalt üst yüzeyinin bu kadar altına çöker (m). */
export const ROAD_SINK = 0.26;
/** Yol koridoru altındaki arazi, yol merkez çizgisine göre (m, işaretli). */
export const TERRAIN_SHELF = ROAD_LIFT - ROAD_SINK;
/**
 * Bordürün dışındaki düz çimen omuz (m). Bir arazi üçgeninin köşesi asfalt
 * kenarından en fazla 4 m hücre köşegeni kadar (5,66 m) uzağa taşabildiği için
 * omuz bu mesafeden geniştir: çimen hiçbir LOD'da asfaltın üstüne çıkamaz.
 */
export const SHOULDER_FLAT = 6;
/** Omuzdan doğal araziye geçiş uzunluğu (m). */
export const SHOULDER_RAMP = 14;
/** Yol koridoru içeren hücrelerin en fazla arazi örgü çözünürlüğü (m). */
export const ROAD_MESH_RES = 4;
/** Yol profili sorgu yarıçapı: düz omuz ve rampa tamamlanır (m). */
export const PROFILE_REACH = 36;

/** Profilin düz omzunun bittiği uzaklık (m). */
const flatOf = (p: RoadProfile) => p.edge + SHOULDER_FLAT;

/**
 * Yürünen/sürülen yüzey: asfalt → kaldırım → düz çimen omuz → doğal arazi.
 * Görsel kaplama ile fizik aynı profili okur; yolda yokuş yürüme hissi bitmez.
 */
export function profileHeight(p: RoadProfile, natural: number) {
  if (p.d <= p.lane) return p.y + ROAD_LIFT;
  if (p.d <= p.edge) return p.y + SIDEWALK_LIFT;
  const flat = flatOf(p);
  if (p.d <= flat) return p.y + TERRAIN_SHELF;
  return lerp(p.y + TERRAIN_SHELF, natural, smooth(flat, flat + SHOULDER_RAMP, p.d));
}

/**
 * Arazi örgüsünün yüksekliği: yol koridorunun altı düz çöker, omuzdan sonra
 * yumuşakça doğal araziye döner. Fizik yüzeyi ile aynı profilden gelir; çimen
 * asfaltın üstüne taşamaz.
 */
export function terrainHeight(p: RoadProfile, natural: number) {
  const flat = flatOf(p);
  if (p.d <= flat) return p.y + TERRAIN_SHELF;
  return lerp(p.y + TERRAIN_SHELF, natural, smooth(flat, flat + SHOULDER_RAMP, p.d));
}

/** Bir yol kenarının asfalt ve kaldırım yarı genişlikleri (m). Semt kimliği kaldırımı ölçekler. */
export function roadBands(e: REdge, districts: readonly District[] = []) {
  const kind = districts.length ? districtKindAt(districts, e.xs[e.xs.length >> 1], e.zs[e.zs.length >> 1]) : null;
  return { lane: e.width * 0.5, half: e.width * 0.5 + Math.max(1.1, sidewalkWidth(e.cls, e.street, kind ?? undefined)) + 0.3 };
}

function rng(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function segPointDist(ax: number, az: number, bx: number, bz: number, px: number, pz: number) {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(ax + dx * t - px, az + dz * t - pz);
}

/** İki doğru parçası arasındaki en kısa mesafe (2B). */
function segSegDist(ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number) {
  const cross = (ox: number, oz: number, px: number, pz: number, qx: number, qz: number) => (px - ox) * (qz - oz) - (pz - oz) * (qx - ox);
  const d1 = cross(ax, az, bx, bz, cx, cz), d2 = cross(ax, az, bx, bz, dx, dz);
  const d3 = cross(cx, cz, dx, dz, ax, az), d4 = cross(cx, cz, dx, dz, bx, bz);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return 0;
  return Math.min(
    segPointDist(ax, az, bx, bz, cx, cz), segPointDist(ax, az, bx, bz, dx, dz),
    segPointDist(cx, cz, dx, dz, ax, az), segPointDist(cx, cz, dx, dz, bx, bz),
  );
}

/** Doğru parçası ile eksen hizalı dikdörtgen arasındaki en kısa mesafe (2B). */
function segRectDist(ax: number, az: number, bx: number, bz: number, x0: number, z0: number, x1: number, z1: number) {
  const inside = (x: number, z: number) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
  if (inside(ax, az) || inside(bx, bz)) return 0;
  return Math.min(
    segSegDist(ax, az, bx, bz, x0, z0, x1, z0), segSegDist(ax, az, bx, bz, x1, z0, x1, z1),
    segSegDist(ax, az, bx, bz, x1, z1, x0, z1), segSegDist(ax, az, bx, bz, x0, z1, x0, z0),
  );
}

export class RoadNet {
  nodes: RNode[] = [];
  edges: REdge[] = [];
  hubs: Hub[] = [];
  city: CityPlan | null = null;
  signals = new Map<number, Signal>();
  private grid = new Map<number, number[]>();
  private deckGrid = new Map<number, number[]>();
  /** En geniş segmentin koridor yarı genişliği: refineCells ızgara penceresi için. */
  private maxHalf = 0;
  /** refineCells tekilleştirme damgası (her çağrıda artar). */
  private refineStamp = 0;
  /**
   * Segment ızgarası (16 m hücre). Yol profili sorgusu buradan okur; arazi
   * örgüsü ve fizik aynı profili kullanır, 4 m ızgara enterpolasyonu yoktur.
   */
  private segIdx = new Map<number, SegRec[]>();
  private map: MapData;
  constructor(map: MapData) { this.map = map; }

  private key(cx: number, cz: number) { return (cx + 1024) * 2048 + (cz + 1024); }

  index() {
    this.grid.clear();
    this.deckGrid.clear();
    this.buildSegIndex();
    for (const e of this.edges) {
      for (let i = 0; i < e.xs.length; i++) {
        const k = this.key(Math.floor(e.xs[i] / 16), Math.floor(e.zs[i] / 16));
        let a = this.grid.get(k);
        if (!a) this.grid.set(k, (a = []));
        a.push(e.id * 4096 + i);
        if (e.deck[i]) {
          let d = this.deckGrid.get(k);
          if (!d) this.deckGrid.set(k, (d = []));
          d.push(e.id * 4096 + i);
        }
      }
    }
  }

  /** Yol profili sorguları için segment ızgarası (16 m hücre). */
  private buildSegIndex() {
    this.segIdx.clear();
    this.maxHalf = 0;
    for (const e of this.edges) {
      const { lane, half } = roadBands(e, this.city?.districts ?? []);
      if (half > this.maxHalf) this.maxHalf = half;
      // Bordür çizgisi: kaldırımın bittiği, çimen omzun başladığı yer.
      const edge = half - 0.3;
      for (let i = 0; i + 1 < e.xs.length; i++) {
        const r: SegRec = {
          ei: e.id, i, ax: e.xs[i], az: e.zs[i], bx: e.xs[i + 1], bz: e.zs[i + 1],
          lane, edge, half, ya: e.ys[i], yb: e.ys[i + 1], deck: e.deck[i],
        };
        for (let cx = Math.floor(Math.min(r.ax, r.bx) / 16); cx <= Math.floor(Math.max(r.ax, r.bx) / 16); cx++) {
          for (let cz = Math.floor(Math.min(r.az, r.bz) / 16); cz <= Math.floor(Math.max(r.az, r.bz) / 16); cz++) {
            const k = this.key(cx, cz);
            const a = this.segIdx.get(k);
            if (a) a.push(r); else this.segIdx.set(k, [r]);
          }
        }
      }
    }
  }

  /**
   * Bir baz arazi hücresinin yol koridoruna değip değmediği. Değiyorsa hücre
   * 4 m'lik alt hücrelere bölünür: kaba LOD üçgeni asfaltın üstüne köprü
   * kuramaz. `band`, koridora ek olarak 4 m'ye bölünecek omuz genişliğidir;
   * düz çimen omuz da bölününce LOD değişiminde bordürün dibinde çimen duvarı
   * oluşmaz.
   *
   * Aday parçalar 16 m'lik `segIdx` ızgarasından gelir: her chunk için bütün
   * segment listesini baştan taramak yerine yalnız chunk'ın (ve payın)
   * kapsadığı hücrelerdeki parçalar değerlendirilir.
   */
  refineCells(x0: number, z0: number, size: number, n: number, res: number, band = 0.5): Uint8Array {
    const out = new Uint8Array(n * n);
    if (res <= ROAD_MESH_RES) { out.fill(1); return out; }
    const x1 = x0 + size, z1 = z0 + size;
    // Kesme payı: segIdx bir parçayı kapsadığı hücrelere yazar, ama parçanın
    // yarı genişliği + band hücre sınırının dışına taşabilir. Bu yüzden ızgara
    // hücreleri `w` kadar genişletilmiş pencereden okunur.
    const maxHalf = this.maxHalf + band;
    const stamp = ++this.refineStamp;
    const near: SegRec[] = [];
    const ci0 = Math.floor((x0 - maxHalf) / 16), ci1 = Math.floor((x1 + maxHalf) / 16);
    const cj0 = Math.floor((z0 - maxHalf) / 16), cj1 = Math.floor((z1 + maxHalf) / 16);
    for (let cx = ci0; cx <= ci1; cx++) {
      for (let cz = cj0; cz <= cj1; cz++) {
        const list = this.segIdx.get(this.key(cx, cz));
        if (!list) continue;
        for (const r of list) {
          if (r.st === stamp) continue;   // aynı parça birden çok hücrede kayıtlı
          r.st = stamp;
          const w = r.half + band;
          const xa = Math.min(r.ax, r.bx) - w, xb = Math.max(r.ax, r.bx) + w;
          const za = Math.min(r.az, r.bz) - w, zb = Math.max(r.az, r.bz) + w;
          if (xb < x0 || xa > x1 || zb < z0 || za > z1) continue;
          near.push(r);
        }
      }
    }
    if (!near.length) return out;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const cx0 = x0 + i * res, cz0 = z0 + j * res, cx1 = cx0 + res, cz1 = cz0 + res;
        for (const r of near) {
          if (segRectDist(r.ax, r.az, r.bx, r.bz, cx0, cz0, cx1, cz1) <= r.half + band) { out[j * n + i] = 1; break; }
        }
      }
    }
    return out;
  }

  /**
   * Yol profili: en yakın asfalt parçasına kesin yanal uzaklık ve o noktadaki
   * yol yüksekliği. Görsel arazi örgüsü ve fizik bu tek sorguyu okur; 4 m
   * ızgaranın enterpolasyonu ve eğimli/kavşaklı yollarda yanlış segmente
   * sıçrayan yükseklik kalmaz. Köprü ve üst geçit güverteleri atlanır:
   * altındaki zemin doğal kalır.
   */
  private zebraList: Zebra[] | null = null;

  get zebras(): Zebra[] {
    if (this.zebraList) return this.zebraList;
    const out: Zebra[] = [];
    for (const nd of this.nodes) {
      if (nd.edges.length < 3) continue;
      for (const ei of nd.edges) {
        const e = this.edges[ei];
        if (e.cls === RC.Highway || e.street === 'circle') continue;
        const u = e.a === nd.id ? 0 : e.xs.length - 1;
        const v = e.a === nd.id ? Math.min(e.xs.length - 1, 2) : Math.max(0, e.xs.length - 3);
        let dx = e.xs[v] - e.xs[u], dz = e.zs[v] - e.zs[u];
        const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const half = e.width / 2, c = half + 2.3;
        out.push({ x: nd.x + dx * c, z: nd.z + dz * c, nx: dz, nz: -dx, h: half });
      }
    }
    this.zebraList = out;
    return out;
  }

  profileAt(x: number, z: number, maxR = PROFILE_REACH): RoadProfile | null {
    const ci = Math.floor(x / 16), cj = Math.floor(z / 16);
    const rings = Math.min(6, Math.ceil(maxR / 16));
    const hit: RoadProfile = { d: 0, y: 0, lane: 0, edge: 0 };
    let bd = maxR * maxR, found = false;
    for (let ring = 0; ring <= rings; ring++) {
      for (let i = ci - ring; i <= ci + ring; i++) {
        for (let j = cj - ring; j <= cj + ring; j++) {
          if (ring && Math.abs(i - ci) !== ring && Math.abs(j - cj) !== ring) continue;
          const list = this.segIdx.get(this.key(i, j));
          if (!list) continue;
          for (const r of list) {
            if (r.deck !== DECK.None) continue;
            const dx = r.bx - r.ax, dz = r.bz - r.az;
            const t = Math.max(0, Math.min(1, ((x - r.ax) * dx + (z - r.az) * dz) / (dx * dx + dz * dz || 1)));
            const ex = r.ax + dx * t - x, ez = r.az + dz * t - z;
            const d2 = ex * ex + ez * ez;
            if (d2 >= bd) continue;
            bd = d2;
            found = true;
            hit.y = r.ya + (r.yb - r.ya) * t;
            hit.lane = r.lane;
            hit.edge = r.edge;
          }
        }
      }
      // Taranmamış halkalar en az ring*16 m uzakta: daha yakın parça çıkamaz.
      if (found && bd <= ring * ring * 256) break;
    }
    if (!found) return null;
    hit.d = Math.sqrt(bd);
    return hit;
  }

  /** Kaplama kenarına (asfalt + kaldırım) kesin uzaklık: bitki ve mobilya yeri. */
  distAt(x: number, z: number, maxR = 40) {
    return this.profileAt(x, z, maxR);
  }

  /** Bu nokta yol koridorunun (asfalt + kaldırım) içinde mi? */
  roadHoleAt(x: number, z: number) {
    const p = this.profileAt(x, z, 24);
    return p !== null && p.d <= p.edge;
  }

  /**
   * Yolun gerçek üst yüzeyi (asfalt/kaldırım). Görsel kaplama ve fizik aynı
   * profilden gelir: görünen asfalt ile yürünen zemin ayrışmaz. Koridorun
   * (asfalt + kaldırım) dışında null döner; çimen omzun yüksekliğini groundAt
   * aynı profilden verir.
   */
  surfaceAt(x: number, z: number, refY?: number): number | null {
    if (refY !== undefined) {
      const deck = this.deckAt(x, z, refY);
      if (deck !== null) return deck;
    }
    const p = this.profileAt(x, z);
    if (!p || p.d > p.edge) return null;
    return profileHeight(p, this.map.heightAt(x, z));
  }

  deckAt(x: number, z: number, refY?: number): number | null {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    let best: number | null = null, bd = 1e9;
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cz - 1; j <= cz + 1; j++) {
        const list = this.deckGrid.get(this.key(i, j));
        if (!list) continue;
        for (const ref of list) {
          const e = this.edges[(ref / 4096) | 0], si = ref % 4096;
          for (let sj = si - 1; sj <= si; sj++) {
            if (sj < 0 || sj + 1 >= e.xs.length) continue;
            const ax = e.xs[sj], az = e.zs[sj], dx = e.xs[sj + 1] - ax, dz = e.zs[sj + 1] - az;
            const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
            const d = Math.hypot(ax + dx * t - x, az + dz * t - z);
            if (d > e.width * 0.5 + 1 || d >= bd) continue;
            const y = e.ys[sj] + (e.ys[sj + 1] - e.ys[sj]) * t;
            if (e.deck[si] === DECK.Overpass && (refY === undefined || Math.abs(refY - y) > 2.6)) continue;
            bd = d;
            best = y;
          }
        }
      }
    }
    return best;
  }

  nearest(x: number, z: number, maxR = 40, skipDeck = false): RoadHit | null {
    const r = Math.ceil(maxR / 16);
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    let best: RoadHit | null = null;
    let bd = maxR * maxR;
    for (let i = cx - r; i <= cx + r; i++) {
      for (let j = cz - r; j <= cz + r; j++) {
        const list = this.grid.get(this.key(i, j));
        if (!list) continue;
        for (const ref of list) {
          const ei = (ref / 4096) | 0, si = ref % 4096;
          const e = this.edges[ei];
          if (skipDeck && e.deck[si]) continue;
          const dx = e.xs[si] - x, dz = e.zs[si] - z;
          const d2 = dx * dx + dz * dz;
          if (d2 < bd) { bd = d2; best = { d: Math.sqrt(d2), edge: ei, i: si, x: e.xs[si], z: e.zs[si], y: e.ys[si] }; }
        }
      }
    }
    return best;
  }

  /**
   * Yürünebilir/sürülebilir yüzey: asfalt, kaldırım, çimen omuz ve arazi tek
   * profilden gelir. Oyuncu ve araçlar yolda tam düz yüzeyde kalır; koridor
   * dışında doğal arazi ve yokuş fiziği korunur.
   */
  groundAt(x: number, z: number) {
    const p = this.profileAt(x, z);
    if (!p) return this.map.heightAt(x, z);
    return profileHeight(p, this.map.heightAt(x, z));
  }

  /**
   * Arazi mesh'inin yüksekliği. Yol koridorunun altı asfaltın ROAD_SINK altına
   * düz çöker; omuzdan sonra doğal araziye döner. Fizik zemini ile aynı
   * profilden hesaplandığı için LOD değişse de çimen asfaltın üstüne çıkmaz.
   */
  terrainAt(x: number, z: number) {
    const p = this.profileAt(x, z);
    if (!p) return this.map.heightAt(x, z);
    return terrainHeight(p, this.map.heightAt(x, z));
  }

  nearestNode(x: number, z: number) {
    let best = -1, bd = 1e18;
    for (const n of this.nodes) {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bd) { bd = d; best = n.id; }
    }
    return best;
  }

  path(a: number, b: number): number[] | null {
    if (a === b) return [a];
    const g = new Float64Array(this.nodes.length).fill(Infinity);
    const prev = new Int32Array(this.nodes.length).fill(-1);
    const done = new Uint8Array(this.nodes.length);
    const heap = new MinHeap();
    const tb = this.nodes[b];
    g[a] = 0;
    heap.push(a, 0);
    while (heap.size) {
      const cur = heap.pop();
      if (done[cur]) continue;
      done[cur] = 1;
      if (cur === b) {
        const out: number[] = [];
        for (let c = b; c >= 0; c = prev[c]) out.push(c);
        return out.reverse();
      }
      for (const ei of this.nodes[cur].edges) {
        const e = this.edges[ei];
        const o = e.a === cur ? e.b : e.a;
        if (done[o]) continue;
        const ng = g[cur] + e.len;
        if (ng < g[o]) {
          g[o] = ng;
          prev[o] = cur;
          const n = this.nodes[o];
          heap.push(o, ng + Math.hypot(n.x - tb.x, n.z - tb.z));
        }
      }
    }
    return null;
  }
}

interface Poly { pts: { x: number; z: number }[]; cls: number; s: number[]; total: number; overs: number[]; street?: StreetKind }

function makePoly(pts: { x: number; z: number }[], cls: number, street?: StreetKind): Poly {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
  return { pts, cls, s, total: s[s.length - 1], overs: [], street };
}

function pointAt(p: Poly, d: number) {
  let lo = 0, hi = p.s.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (p.s[m] <= d) lo = m; else hi = m;
  }
  const seg = p.s[hi] - p.s[lo] || 1;
  const t = Math.min(1, Math.max(0, (d - p.s[lo]) / seg));
  return { x: lerp(p.pts[lo].x, p.pts[hi].x, t), z: lerp(p.pts[lo].z, p.pts[hi].z, t) };
}

function resample(pts: { x: number; z: number }[], step: number) {
  const p = makePoly(pts, 0);
  const n = Math.max(1, Math.round(p.total / step));
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i <= n; i++) out.push(pointAt(p, (p.total * i) / n));
  return out;
}

function chaikin(pts: { x: number; z: number }[], passes: number) {
  let cur = pts;
  for (let k = 0; k < passes; k++) {
    const out = [cur[0]];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i], b = cur[i + 1];
      out.push({ x: a.x * 0.75 + b.x * 0.25, z: a.z * 0.75 + b.z * 0.25 }, { x: a.x * 0.25 + b.x * 0.75, z: a.z * 0.25 + b.z * 0.75 });
    }
    out.push(cur[cur.length - 1]);
    cur = out;
  }
  return cur;
}

function simplify(pts: { x: number; z: number }[], tol: number): { x: number; z: number }[] {
  if (pts.length < 3) return pts;
  const a = pts[0], b = pts[pts.length - 1];
  const dx = b.x - a.x, dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  let md = 0, mi = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((pts[i].x - a.x) * dz - (pts[i].z - a.z) * dx) / l;
    if (d > md) { md = d; mi = i; }
  }
  if (md <= tol) return [a, b];
  const left = simplify(pts.slice(0, mi + 1), tol);
  const right = simplify(pts.slice(mi), tol);
  return left.slice(0, -1).concat(right);
}

export function generateRoads(map: MapData, seed = 1): RoadNet {
  const rand = rng(seed * 104729 + 7);
  const H = map.half;
  const net = new RoadNet(map);

  const GC = 16;
  const GN = Math.floor((H * 2) / GC) + 1;
  const gx = (i: number) => i * GC - H;
  const suit = new Float32Array(GN * GN);
  for (let j = 0; j < GN; j++) {
    for (let i = 0; i < GN; i++) {
      const x = gx(i), z = gx(j);
      const h = map.heightAt(x, z);
      const s = map.slopeAt(x, z);
      let ok = !map.isWater(x, z) && h >= 2 && h <= 100 && s < 0.2;
      if (ok) for (const [ox, oz] of [[24, 0], [-24, 0], [0, 24], [0, -24]]) if (map.isWater(x + ox, z + oz)) ok = false;
      suit[j * GN + i] = ok ? Math.max(0, 1 - s * 3.5) : 0;
    }
  }
  const integ = new Float64Array((GN + 1) * (GN + 1));
  for (let j = 0; j < GN; j++) {
    let row = 0;
    for (let i = 0; i < GN; i++) {
      row += suit[j * GN + i];
      integ[(j + 1) * (GN + 1) + i + 1] = integ[j * (GN + 1) + i + 1] + row;
    }
  }
  const window = (i: number, j: number, r: number) => {
    const i0 = Math.max(0, i - r), i1 = Math.min(GN - 1, i + r), j0 = Math.max(0, j - r), j1 = Math.min(GN - 1, j + r);
    const sum = integ[(j1 + 1) * (GN + 1) + i1 + 1] - integ[j0 * (GN + 1) + i1 + 1] - integ[(j1 + 1) * (GN + 1) + i0] + integ[j0 * (GN + 1) + i0];
    return sum / ((2 * r + 1) * (2 * r + 1));
  };

  const cityR = 15;
  let cb = -1, cs = -1;
  for (let j = cityR; j < GN - cityR; j++) {
    for (let i = cityR; i < GN - cityR; i++) {
      if (suit[j * GN + i] < 0.5) continue;
      const sc = window(i, j, cityR);
      if (sc > cs) { cs = sc; cb = j * GN + i; }
    }
  }
  const hubs: Hub[] = [];
  if (cb >= 0) hubs.push({ id: 0, kind: 'city', x: gx(cb % GN), z: gx((cb / GN) | 0), radius: 470, node: -1 });

  const kindAt = (x: number, z: number): HubKind => {
    const h = map.heightAt(x, z);
    if (h > 30) return 'mountain';
    if (map.lakes.some((l) => Math.hypot(l.x - x, l.z - z) < l.r + 170)) return 'lake';
    for (let a = 0; a < 12; a++) {
      if (map.surfaceAt(x + Math.cos((a / 12) * 6.283) * 120, z + Math.sin((a / 12) * 6.283) * 120) === 1) return 'coast';
    }
    return 'plain';
  };
  const far = (x: number, z: number, gap: number) => hubs.every((h) => Math.hypot(h.x - x, h.z - z) >= gap + (h.kind === 'city' ? 300 : 0));
  const cand: { i: number; j: number; sc: number }[] = [];
  for (let j = 8; j < GN - 8; j += 2) {
    for (let i = 8; i < GN - 8; i += 2) {
      if (suit[j * GN + i] < 0.4) continue;
      const sc = window(i, j, 5);
      if (sc > 0.38) cand.push({ i, j, sc: sc * (0.6 + 0.8 * rand()) });
    }
  }
  cand.sort((p, q) => q.sc - p.sc);
  for (const c of cand) {
    if (hubs.length >= 8) break;
    const x = gx(c.i), z = gx(c.j);
    if (!far(x, z, 400)) continue;
    hubs.push({ id: hubs.length, kind: kindAt(x, z), x, z, radius: 140 + rand() * 80, node: -1 });
  }
  const high: { x: number; z: number; h: number }[] = [];
  for (let j = 8; j < GN - 8; j += 2) {
    for (let i = 8; i < GN - 8; i += 2) {
      const x = gx(i), z = gx(j);
      const h = map.heightAt(x, z);
      if (h < 38 || h > 92 || map.slopeAt(x, z) > 0.2 || map.isWater(x, z)) continue;
      high.push({ x, z, h: h * (0.7 + 0.6 * rand()) });
    }
  }
  high.sort((p, q) => q.h - p.h);
  let villages = 0;
  for (const c of high) {
    if (villages >= 3) break;
    if (!far(c.x, c.z, 520)) continue;
    hubs.push({ id: hubs.length, kind: 'mountain', x: c.x, z: c.z, radius: 95, node: -1 });
    villages++;
  }

  const planned = hubs[0]?.kind === 'city' ? surveyCity(map, hubs[0], seed) : null;
  net.city = planned;

  const sx: number[] = [], sz: number[] = [], sh: number[] = [];
  const nodeGrid = new Map<number, number[]>();
  const NC = 48;
  const nk = (i: number, j: number) => (i + 256) * 512 + (j + 256);
  const addSNode = (x: number, z: number, hub: number) => {
    const id = sx.length;
    sx.push(x); sz.push(z); sh.push(hub);
    const k = nk(Math.floor(x / NC), Math.floor(z / NC));
    const a = nodeGrid.get(k);
    if (a) a.push(id); else nodeGrid.set(k, [id]);
    return id;
  };
  const near = (x: number, z: number, r: number) => {
    const out: number[] = [];
    const c = Math.ceil(r / NC);
    const cx = Math.floor(x / NC), cz = Math.floor(z / NC);
    for (let i = cx - c; i <= cx + c; i++) for (let j = cz - c; j <= cz + c; j++) {
      const a = nodeGrid.get(nk(i, j));
      if (a) for (const id of a) if ((sx[id] - x) ** 2 + (sz[id] - z) ** 2 <= r * r) out.push(id);
    }
    return out;
  };
  const suitable = (x: number, z: number) => {
    if (Math.abs(x) > H - 60 || Math.abs(z) > H - 60) return false;
    if (map.isWater(x, z) || map.heightAt(x, z) < 1.8 || map.slopeAt(x, z) > 0.22) return false;
    for (const [ox, oz] of [[9, 0], [-9, 0], [0, 9], [0, -9]]) if (map.isWater(x + ox, z + oz)) return false;
    return true;
  };
  const cityNodes = planned?.anchors.map((p) => addSNode(p.x, p.z, 0));
  for (const hub of hubs) {
    if (hub.kind === 'city' && planned) continue;
    const tries = hub.kind === 'city' ? 5000 : 1400;
    for (let t = 0; t < tries; t++) {
      const r = hub.radius * Math.sqrt(rand());
      const a = rand() * Math.PI * 2;
      const x = hub.x + Math.cos(a) * r, z = hub.z + Math.sin(a) * r;
      const f = r / hub.radius;
      const spacing = hub.kind === 'city' ? lerp(64, 120, Math.pow(f, 1.1)) : lerp(66, 104, f);
      if (!suitable(x, z)) continue;
      if (near(x, z, spacing).length) continue;
      addSNode(x + (rand() - 0.5) * 6, z + (rand() - 0.5) * 6, hub.id);
    }
  }

  const polys: Poly[] = [];
  const pairSeen = new Set<number>();
  if (planned && cityNodes) for (const s of planned.streets) {
    const a = cityNodes[s.a], b = cityNodes[s.b];
    pairSeen.add(Math.min(a, b) * 65536 + Math.max(a, b));
    polys.push(makePoly(s.points, ['boulevard', 'collector', 'promenade', 'parkway'].includes(s.kind) ? RC.Arterial : RC.Street, s.kind));
  }
  const checkPoly = (pts: { x: number; z: number }[], maxWaterRun: number, maxGrade: number) => {
    const n = pts.length;
    const wetA = new Array<boolean>(n), hh = new Array<number>(n);
    let wet = 0, run = 0, maxRun = 0;
    for (let i = 0; i < n; i++) {
      wetA[i] = map.isWater(pts[i].x, pts[i].z);
      hh[i] = map.heightAt(pts[i].x, pts[i].z);
      if (wetA[i]) {
        if (map.waterLevelAt(pts[i].x, pts[i].z) > 10) return false;
        wet++; run++;
        maxRun = Math.max(maxRun, run);
        if (hh[i] < -1.5) return false;
      } else run = 0;
    }
    const skip = new Array<boolean>(n).fill(false);
    for (let i = 0; i < n; i++) if (wetA[i]) for (let k = -6; k <= 6; k++) if (i + k >= 0 && i + k < n) skip[i + k] = true;
    for (let i = 1; i < n; i++) {
      if (skip[i] || skip[i - 1]) continue;
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z) || 1;
      if (Math.abs(hh[i] - hh[i - 1]) / d > maxGrade) return false;
    }
    let ext = 0, runs = 0;
    for (let i = 0; i < n; i++) {
      if (skip[i]) ext++;
      if (wetA[i] && (i === 0 || !wetA[i - 1])) runs++;
    }
    if (runs > 1) return false;
    return maxRun * SAMPLE <= maxWaterRun && wet <= n * 0.35 && ext <= (wet ? 17 : 0) + 0;
  };
  const bend = (a: number, b: number, amt: number) => {
    const ax = sx[a], az = sz[a], bx = sx[b], bz = sz[b];
    const len = Math.hypot(bx - ax, bz - az);
    const nx = -(bz - az) / len, nz = (bx - ax) / len;
    const off = (rand() - 0.5) * 2 * len * amt;
    const cx = (ax + bx) / 2 + nx * off, cz = (az + bz) / 2 + nz * off;
    const n = Math.max(2, Math.ceil(len / SAMPLE));
    const pts: { x: number; z: number }[] = [];
    for (let i = 0; i <= n; i++) {
      const t = i / n, u = 1 - t;
      pts.push({ x: u * u * ax + 2 * u * t * cx + t * t * bx, z: u * u * az + 2 * u * t * cz + t * t * bz });
    }
    return pts;
  };
  const uf = new Int32Array(sx.length).map((_, i) => i);
  const find = (i: number): number => { while (uf[i] !== i) { uf[i] = uf[uf[i]]; i = uf[i]; } return i; };
  const link = (a: number, b: number) => { uf[find(a)] = find(b); };
  const pairKey = (a: number, b: number) => (a < b ? a * 65536 + b : b * 65536 + a);

  const links: { a: number; b: number; len: number; rr: number }[] = [];
  for (let a = 0; a < sx.length; a++) {
    for (const b of near(sx[a], sz[a], 175)) {
      if (b <= a || (planned && (sh[a] === 0 || sh[b] === 0))) continue;
      const mx = (sx[a] + sx[b]) / 2, mz = (sz[a] + sz[b]) / 2;
      const rr = Math.hypot(sx[a] - sx[b], sz[a] - sz[b]) / 2;
      let blocked = false;
      for (const c of near(mx, mz, rr)) {
        if (c === a || c === b) continue;
        if ((sx[c] - mx) ** 2 + (sz[c] - mz) ** 2 < rr * rr * 0.96) { blocked = true; break; }
      }
      if (!blocked) links.push({ a, b, len: rr * 2, rr });
    }
  }
  links.sort((p, q) => p.len - q.len);
  const ends: { a: number; b: number }[] = [];
  const angles: number[][] = sx.map(() => []);
  const angDiff = (p: number, q: number) => { let d = Math.abs(p - q) % (Math.PI * 2); if (d > Math.PI) d = Math.PI * 2 - d; return d; };
  const chordHit = (a: number, b: number) => {
    for (const e of ends) {
      if (e.a === a || e.a === b || e.b === a || e.b === b) continue;
      const den = (sx[b] - sx[a]) * (sz[e.b] - sz[e.a]) - (sz[b] - sz[a]) * (sx[e.b] - sx[e.a]);
      if (Math.abs(den) < 1e-9) continue;
      const t = ((sx[e.a] - sx[a]) * (sz[e.b] - sz[e.a]) - (sz[e.a] - sz[a]) * (sx[e.b] - sx[e.a])) / den;
      const w = ((sx[e.a] - sx[a]) * (sz[b] - sz[a]) - (sz[e.a] - sz[a]) * (sx[b] - sx[a])) / den;
      if (t > 0.02 && t < 0.98 && w > 0.02 && w < 0.98) return true;
    }
    return false;
  };
  for (const c of links) {
    const { a, b, rr } = c;
    if (angles[a].length >= 4 || angles[b].length >= 4) continue;
    const ab = Math.atan2(sz[b] - sz[a], sx[b] - sx[a]), ba = ab + Math.PI;
    if (angles[a].some((q) => angDiff(q, ab) < 0.95) || angles[b].some((q) => angDiff(q, ba) < 0.95)) continue;
    if (chordHit(a, b)) continue;
    const pts = bend(a, b, 0.05);
    if (!checkPoly(pts, 64, 0.2)) continue;
    pairSeen.add(pairKey(a, b));
    link(a, b);
    angles[a].push(ab); angles[b].push(ba);
    ends.push({ a, b });
    polys.push(makePoly(pts, rr * 2 > 120 && (a + b) % 5 === 0 ? RC.Arterial : RC.Street));
  }

  if (planned && cityNodes) for (const st of planned.streets) link(cityNodes[st.a], cityNodes[st.b]);
  for (const hub of hubs) {
    if (hub.kind === 'city' && planned) continue;
    const ids: number[] = [];
    for (let n = 0; n < sx.length; n++) if (sh[n] === hub.id) ids.push(n);
    const groups = new Map<number, number[]>();
    for (const n of ids) { const r = find(n); const g = groups.get(r); if (g) g.push(n); else groups.set(r, [n]); }
    let big = -1, bs = 0;
    for (const [r, arr] of groups) if (arr.length > bs) { bs = arr.length; big = r; }
    const bigIds = groups.get(big) ?? [];
    for (const [r, arr] of groups) {
      if (r === big) continue;
      const opts: { a: number; b: number; l: number }[] = [];
      for (const a of arr) for (const b of bigIds) opts.push({ a, b, l: Math.hypot(sx[a] - sx[b], sz[a] - sz[b]) });
      opts.sort((p, q) => p.l - q.l);
      for (const o of opts.slice(0, 24)) {
        if (o.l > 260 || chordHit(o.a, o.b)) continue;
        const pts = bend(o.a, o.b, 0.05);
        if (!checkPoly(pts, 64, 0.2)) continue;
        link(o.a, o.b);
        ends.push({ a: o.a, b: o.b });
        angles[o.a].push(Math.atan2(sz[o.b] - sz[o.a], sx[o.b] - sx[o.a]));
        angles[o.b].push(Math.atan2(sz[o.a] - sz[o.b], sx[o.a] - sx[o.b]));
        polys.push(makePoly(pts, RC.Street));
        break;
      }
    }
  }

  const reach = new Float64Array(sx.length);
  for (const e of ends) { const l = Math.hypot(sx[e.a] - sx[e.b], sz[e.a] - sz[e.b]); reach[e.a] += l; reach[e.b] += l; }
  const hubNode = (hub: Hub) => {
    if (hub.kind === 'city' && cityNodes && planned) return cityNodes[planned.gateway];
    let best = -1, bd = 1e18;
    for (let i = 0; i < sx.length; i++) {
      if (sh[i] !== hub.id) continue;
      const d = (sx[i] - hub.x) ** 2 + (sz[i] - hub.z) ** 2 + ((angles[i]?.length ?? 0) < 2 ? 90000 : 0) + (reach[i] < 160 ? 160000 : 0);
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };
  const live = hubs.filter((h) => (h.node = hubNode(h)) >= 0);

  const hubEdges: [number, number][] = [];
  const inTree = new Set<number>([0]);
  while (inTree.size < live.length) {
    let bi = -1, bj = -1, bd = 1e18;
    for (const i of inTree) {
      for (let j = 0; j < live.length; j++) {
        if (inTree.has(j)) continue;
        const d = Math.hypot(live[i].x - live[j].x, live[i].z - live[j].z);
        if (d < bd) { bd = d; bi = i; bj = j; }
      }
    }
    inTree.add(bj);
    hubEdges.push([bi, bj]);
  }

  const treeKey = new Set(hubEdges.map(([i, j]) => (i < j ? i * 64 + j : j * 64 + i)));
  const loops: { i: number; j: number; d: number }[] = [];
  for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
    if (treeKey.has(i * 64 + j)) continue;
    const d = Math.hypot(live[i].x - live[j].x, live[i].z - live[j].z);
    if (d > 520 && d < 1250) loops.push({ i, j, d });
  }
  loops.sort((p, q) => p.d - q.d);
  for (const l of loops.slice(0, 2)) hubEdges.push([l.i, l.j]);

  const heap = new MinHeap();
  const routeGrid = (ax: number, az: number, bx: number, bz: number) => {
    const si = Math.round((ax + H) / GC), sj = Math.round((az + H) / GC);
    const ti = Math.round((bx + H) / GC), tj = Math.round((bz + H) / GC);
    const dist = new Float64Array(GN * GN).fill(1e12);
    const prev = new Int32Array(GN * GN).fill(-1);
    const closed = new Uint8Array(GN * GN);
    heap.clear();
    const s0 = sj * GN + si, t0 = tj * GN + ti;
    dist[s0] = 0;
    heap.push(s0, 0);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];
    while (heap.size) {
      const cur = heap.pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === t0) break;
      const ci = cur % GN, cj = (cur / GN) | 0;
      const ch = map.heights[(cj * GC / map.cell) * map.n + (ci * GC / map.cell)];
      for (const [di, dj] of dirs) {
        const ni = ci + di, nj = cj + dj;
        if (ni < 1 || nj < 1 || ni >= GN - 1 || nj >= GN - 1) continue;
        const nh = map.heights[(nj * GC / map.cell) * map.n + (ni * GC / map.cell)];
        if (nh < -1.2) continue;
        const wx = gx(ni), wz = gx(nj);
        const step = Math.hypot(di, dj) * GC;
        const g = Math.abs(nh - ch) / step;
        let cost = step * (1 + (g > 0.055 ? (g - 0.055) * 34 : 0));
        if (map.isWater(wx, wz)) {
          if (map.waterLevelAt(wx, wz) > 10) continue;
          cost = step * 9;
        }
        else if (map.isWater(wx + 16, wz) || map.isWater(wx - 16, wz) || map.isWater(wx, wz + 16) || map.isWater(wx, wz - 16)) cost += step * 1.2;
        else if (map.slopeAt(wx, wz) > 0.45) cost += step * 6;
        const nid = nj * GN + ni;
        const nd = dist[cur] + cost;
        if (nd < dist[nid]) { dist[nid] = nd; prev[nid] = cur; heap.push(nid, nd); }
      }
    }
    if (prev[t0] < 0 && t0 !== s0) return null;
    const out: { x: number; z: number }[] = [];
    for (let c = t0; c >= 0; c = prev[c]) out.push({ x: gx(c % GN), z: gx((c / GN) | 0) });
    return out.reverse();
  };

  const portUse = new Map<number, number>();
  if (planned && cityNodes) {
    for (const st of planned.streets) {
      const k = Math.min(3, st.points.length - 1);
      const p0 = st.points[0], p1 = st.points[k], q0 = st.points[st.points.length - 1], q1 = st.points[st.points.length - 1 - k];
      angles[cityNodes[st.a]]?.push(Math.atan2(p1.z - p0.z, p1.x - p0.x));
      angles[cityNodes[st.b]]?.push(Math.atan2(q1.z - q0.z, q1.x - q0.x));
    }
  }
  const portList = (h: Hub, other: Hub) => {
    const pool = h.kind === 'city' && cityNodes && planned ? planned.gates.map((g) => cityNodes[g]) : sh.map((q, n) => (q === h.id && find(n) === find(h.node) ? n : -1)).filter((n) => n >= 0);
    return pool
      .map((n) => ({ n, d: Math.hypot(sx[n] - other.x, sz[n] - other.z) + 140 * (portUse.get(n) ?? 0) + (angles[n]?.length >= 4 ? 400 : 0) }))
      .sort((p, q) => p.d - q.d)
      .slice(0, 4)
      .map((e) => e.n);
  };
  const highwayPts = (a: number, b: number) => {
    const raw = routeGrid(sx[a], sz[a], sx[b], sz[b]);
    if (!raw || raw.length < 2) return null;
    raw[0] = { x: sx[a], z: sz[a] };
    raw[raw.length - 1] = { x: sx[b], z: sz[b] };
    let pts = simplify(raw, 11);
    pts = chaikin(pts, 3);
    pts = resample(pts, SAMPLE);
    pts[0] = { x: sx[a], z: sz[a] };
    pts[pts.length - 1] = { x: sx[b], z: sz[b] };
    return pts;
  };
  const headAngle = (pts: { x: number; z: number }[], atStart: boolean) => {
    const k = Math.min(4, pts.length - 1);
    const o = atStart ? pts[0] : pts[pts.length - 1], q = atStart ? pts[k] : pts[pts.length - 1 - k];
    return Math.atan2(q.z - o.z, q.x - o.x);
  };
  const clashes = (n: number, ang: number) => (angles[n] ?? []).some((q) => angDiff(q, ang) < 0.9);
  for (const [i, j] of hubEdges) {
    const ca = portList(live[i], live[j]), cb = portList(live[j], live[i]);
    let pick: { a: number; b: number; pts: { x: number; z: number }[]; clash: boolean } | null = null;
    let tries = 0;
    search: for (const b of cb) for (const a of ca) {
      if (tries++ >= 10) break search;
      const pts = highwayPts(a, b);
      if (!pts) continue;
      const clash = clashes(a, headAngle(pts, true)) || clashes(b, headAngle(pts, false));
      if (!pick || (pick.clash && !clash)) pick = { a, b, pts, clash };
      if (!clash) break search;
    }
    if (!pick) continue;
    portUse.set(pick.a, (portUse.get(pick.a) ?? 0) + 1);
    portUse.set(pick.b, (portUse.get(pick.b) ?? 0) + 1);
    angles[pick.a]?.push(headAngle(pick.pts, true));
    angles[pick.b]?.push(headAngle(pick.pts, false));
    polys.push(makePoly(pick.pts, RC.Highway));
    link(pick.a, pick.b);
  }

  const activeCity = new Set(planned?.streets.flatMap((s) => [s.a, s.b]) ?? []);
  const comps = new Map<number, number[]>();
  for (let i = 0; i < sx.length; i++) {
    if (planned && sh[i] === 0 && !activeCity.has(i) && i !== planned.gateway) continue;
    if (!live.some((h) => h.id === sh[i])) continue;
    const r = find(i);
    const arr = comps.get(r);
    if (arr) arr.push(i); else comps.set(r, [i]);
  }
  let mainRoot = -1, mainSize = 0;
  for (const [r, arr] of comps) if (arr.length > mainSize) { mainSize = arr.length; mainRoot = r; }
  for (const [r, arr] of comps) {
    if (r === mainRoot) continue;
    let bp: { x: number; z: number }[] | null = null, bl = 1e18, ba = -1, bb = -1;
    for (const a of arr) {
      for (const b of near(sx[a], sz[a], 320)) {
        if (find(b) !== mainRoot) continue;
        const l = Math.hypot(sx[a] - sx[b], sz[a] - sz[b]);
        if (l >= bl) continue;
        const pts = bend(a, b, 0.07);
        if (!checkPoly(pts, 64, 0.2)) continue;
        bl = l; bp = pts; ba = a; bb = b;
      }
    }
    if (bp) { polys.push(makePoly(bp, RC.Arterial)); link(ba, bb); }
  }

  const SEG = 32;
  const segGrid = new Map<number, number[]>();
  const segs: { p: number; i: number }[] = [];
  const sk = (i: number, j: number) => (i + 512) * 1024 + (j + 512);
  polys.forEach((p, pi) => {
    for (let i = 0; i < p.pts.length - 1; i++) {
      const id = segs.length;
      segs.push({ p: pi, i });
      const a = p.pts[i], b = p.pts[i + 1];
      for (let ci = Math.floor(Math.min(a.x, b.x) / SEG); ci <= Math.floor(Math.max(a.x, b.x) / SEG); ci++) {
        for (let cj = Math.floor(Math.min(a.z, b.z) / SEG); cj <= Math.floor(Math.max(a.z, b.z) / SEG); cj++) {
          const k = sk(ci, cj);
          const arr = segGrid.get(k);
          if (arr) arr.push(id); else segGrid.set(k, [id]);
        }
      }
    }
  });
  const splits: number[][] = polys.map(() => []);
  const seenSeg = new Set<number>();
  const cross: { a: number; sa: number; b: number; sb: number; over: number; so: number }[] = [];
  const hashBit = (a: number, b: number) => (Math.imul(a * 31 + b, 2654435761) >>> 0) % 100;
  for (const arr of segGrid.values()) {
    for (let u = 0; u < arr.length; u++) {
      for (let v = u + 1; v < arr.length; v++) {
        const s1 = segs[arr[u]], s2 = segs[arr[v]];
        if (s1.p === s2.p) continue;
        const key = arr[u] < arr[v] ? arr[u] * 262144 + arr[v] : arr[v] * 262144 + arr[u];
        if (seenSeg.has(key)) continue;
        seenSeg.add(key);
        const p1 = polys[s1.p], p2 = polys[s2.p];
        const a = p1.pts[s1.i], b = p1.pts[s1.i + 1], c = p2.pts[s2.i], d = p2.pts[s2.i + 1];
        const r1x = b.x - a.x, r1z = b.z - a.z, r2x = d.x - c.x, r2z = d.z - c.z;
        const den = r1x * r2z - r1z * r2x;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((c.x - a.x) * r2z - (c.z - a.z) * r2x) / den;
        const w = ((c.x - a.x) * r1z - (c.z - a.z) * r1x) / den;
        if (t < -1e-6 || t > 1 + 1e-6 || w < -1e-6 || w > 1 + 1e-6) continue;
        const atEnd = (p: Poly, i: number, v: number) => (i === 0 && v < 0.001) || (i === p.pts.length - 2 && v > 0.999);
        if (atEnd(p1, s1.i, t) && atEnd(p2, s2.i, w)) continue;
        const x = a.x + r1x * t, z = a.z + r1z * t;
        if (map.isWater(x, z)) continue;
        const s1d = p1.s[s1.i] + t * (p1.s[s1.i + 1] - p1.s[s1.i]);
        const s2d = p2.s[s2.i] + w * (p2.s[s2.i + 1] - p2.s[s2.i]);
        const hi = p1.cls === RC.Highway || p2.cls === RC.Highway;
        const bothHi = p1.cls === RC.Highway && p2.cls === RC.Highway;
        if (p1.street === 'circle' || p2.street === 'circle' || atEnd(p1, s1.i, t) || atEnd(p2, s2.i, w)) {
          splits[s1.p].push(s1d); splits[s2.p].push(s2d); continue;
        }
        const angle = Math.abs(den) / (Math.hypot(r1x, r1z) * Math.hypot(r2x, r2z));
        if (bothHi || (hi && angle > 0.5 && hashBit(s1.p, s2.p) < 40)) {
          const over = p1.cls === RC.Highway ? s1.p : s2.p;
          cross.push({ a: s1.p, sa: s1d, b: s2.p, sb: s2d, over, so: over === s1.p ? s1d : s2d });
          continue;
        }
        splits[s1.p].push(s1d);
        splits[s2.p].push(s2d);
      }
    }
  }
  for (const c of cross) {
    const poly = polys[c.over];
    const stops = [0, poly.total, ...splits[c.over], ...poly.overs];
    const clear = stops.every((q) => Math.abs(q - c.so) > 82) && c.so > 82 && poly.total - c.so > 82;
    if (clear) poly.overs.push(c.so);
    else { splits[c.a].push(c.sa); splits[c.b].push(c.sb); }
  }

  const nodes: RNode[] = [];
  const ng = new Map<number, number[]>();
  const nodeAt = (x: number, z: number) => {
    const ci = Math.floor(x / 16), cj = Math.floor(z / 16);
    for (let i = ci - 1; i <= ci + 1; i++) for (let j = cj - 1; j <= cj + 1; j++) {
      const a = ng.get(sk(i, j));
      if (a) for (const id of a) if ((nodes[id].x - x) ** 2 + (nodes[id].z - z) ** 2 < 49) return id;
    }
    const id = nodes.length;
    nodes.push({ id, x, z, y: 0, edges: [] });
    const k = sk(ci, cj);
    const a = ng.get(k);
    if (a) a.push(id); else ng.set(k, [id]);
    return id;
  };

  interface Raw { a: number; b: number; cls: number; xs: number[]; zs: number[]; p: number; s0: number }
  const raws: Raw[] = [];
  const edgeSeen = new Set<string>();
  polys.forEach((p, pi) => {
    const cuts = [0, ...splits[pi].sort((m, n) => m - n), p.total];
    for (let k = 0; k < cuts.length - 1; k++) {
      const s0 = cuts[k], s1 = cuts[k + 1];
      if (s1 - s0 < 6) continue;
      const pa = pointAt(p, s0), pb = pointAt(p, s1);
      const a = nodeAt(pa.x, pa.z), b = nodeAt(pb.x, pb.z);
      if (a === b) continue;
      const mid: { x: number; z: number }[] = [];
      for (let i = 0; i < p.pts.length; i++) if (p.s[i] > s0 + 2 && p.s[i] < s1 - 2) mid.push(p.pts[i]);
      const pts = [{ x: nodes[a].x, z: nodes[a].z }, ...mid, { x: nodes[b].x, z: nodes[b].z }];
      const sig = `${Math.min(a, b)}_${Math.max(a, b)}_${Math.round((s1 - s0) / 12)}`;
      if (edgeSeen.has(sig)) continue;
      edgeSeen.add(sig);
      raws.push({ a, b, cls: p.cls, xs: pts.map((q) => q.x), zs: pts.map((q) => q.z), p: pi, s0 });
    }
  });

  const uf2 = new Int32Array(nodes.length).map((_, i) => i);
  const f2 = (i: number): number => { while (uf2[i] !== i) { uf2[i] = uf2[uf2[i]]; i = uf2[i]; } return i; };
  for (const r of raws) uf2[f2(r.a)] = f2(r.b);
  const csize = new Map<number, number>();
  for (const n of nodes) csize.set(f2(n.id), (csize.get(f2(n.id)) ?? 0) + 1);
  let keepRoot = -1, keepSize = 0;
  for (const [r, s] of csize) if (s > keepSize) { keepSize = s; keepRoot = r; }
  const remap = new Int32Array(nodes.length).fill(-1);
  for (const n of nodes) {
    if (f2(n.id) !== keepRoot) continue;
    remap[n.id] = net.nodes.length;
    net.nodes.push({ id: net.nodes.length, x: n.x, z: n.z, y: 0, edges: [] });
  }

  const groundProfile = (xs: number[], zs: number[]) => {
    const n = xs.length;
    const g = new Array<number>(n), wl = new Array<number>(n), wet = new Array<boolean>(n);
    for (let i = 0; i < n; i++) {
      g[i] = map.heightAt(xs[i], zs[i]);
      wl[i] = map.waterLevelAt(xs[i], zs[i]);
      wet[i] = g[i] < wl[i] + 0.4;
    }
    return { g, wl, wet };
  };

  for (const r of raws) {
    if (remap[r.a] < 0 || remap[r.b] < 0) continue;
    const a = remap[r.a], b = remap[r.b];
    const { g, wl, wet } = groundProfile(r.xs, r.zs);
    const n = r.xs.length;
    const deck = new Uint8Array(n);
    const y = new Array<number>(n);
    const sm = g.map((_, i) => {
      let s = 0, c = 0;
      for (let k = -3; k <= 3; k++) { const q = Math.min(n - 1, Math.max(0, i + k)); if (!wet[q]) { s += g[q]; c++; } }
      return c ? s / c : g[i];
    });
    for (let i = 0; i < n; i++) y[i] = sm[i];
    for (let i = 0; i < n; i++) {
      if (!wet[i]) continue;
      let j = i;
      while (j < n && wet[j]) j++;
      let peak = 0;
      for (let k = i; k < j; k++) peak = Math.max(peak, wl[k]);
      let lo = i, hi = j - 1;
      while (lo > 0 && i - lo < 6 && g[lo - 1] < peak + 2.5) lo--;
      while (hi < n - 1 && hi - (j - 1) < 6 && g[hi + 1] < peak + 2.5) hi++;
      lo = Math.max(1, lo - 1);
      hi = Math.min(n - 2, hi + 1);
      for (let k = lo; k <= hi; k++) {
        const t = hi === lo ? 0 : (k - lo) / (hi - lo);
        y[k] = Math.max(lerp(sm[lo], sm[hi], t), peak + 3.2);
        deck[k] = DECK.Bridge;
      }
      i = hi;
    }
    const poly = polys[r.p];
    let s = r.s0;
    for (let i = 0; i < n; i++) {
      if (i > 0) s += Math.hypot(r.xs[i] - r.xs[i - 1], r.zs[i] - r.zs[i - 1]);
      for (const sc of poly.overs) {
        const lift = 6.6 * smooth(70, 30, Math.abs(s - sc));
        if (lift > 0.01) { y[i] += lift; if (lift > 1.2) deck[i] = DECK.Overpass; }
      }
    }
    net.edges.push({
      id: net.edges.length, a, b, cls: r.cls, width: poly.street ? streetWidths[poly.street] : WIDTH[r.cls], len: 0, street: poly.street,
      xs: Float32Array.from(r.xs), zs: Float32Array.from(r.zs), ys: Float32Array.from(y), deck,
    });
  }

  for (const e of net.edges) {
    let l = 0;
    for (let i = 1; i < e.xs.length; i++) l += Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]);
    e.len = l;
    net.nodes[e.a].edges.push(e.id);
    net.nodes[e.b].edges.push(e.id);
  }

  for (const nd of net.nodes) nd.y = map.heightAt(nd.x, nd.z);
  const lowerBound = new Float64Array(net.nodes.length).fill(-1e9);
  for (const e of net.edges) {
    const n = e.xs.length;
    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]);
    const total = cum[n - 1];
    for (let i = 1; i < n - 1; i++) {
      if (e.deck[i] !== DECK.Bridge) continue;
      const f = map.waterLevelAt(e.xs[i], e.zs[i]) + 1.6;
      lowerBound[e.a] = Math.max(lowerBound[e.a], f - GRADE * 0.8 * cum[i]);
      lowerBound[e.b] = Math.max(lowerBound[e.b], f - GRADE * 0.8 * (total - cum[i]));
    }
  }
  for (let it = 0; it < 160; it++) {
    let moved = 0;
    for (const nd of net.nodes) if (nd.y < lowerBound[nd.id]) { nd.y = lowerBound[nd.id]; moved++; }
    for (const e of net.edges) {
      const na = net.nodes[e.a], nb = net.nodes[e.b];
      const lim = GRADE * 0.85 * e.len;
      const diff = na.y - nb.y;
      if (Math.abs(diff) > lim) {
        const ex = ((Math.abs(diff) - lim) / 2) * Math.sign(diff);
        na.y -= ex;
        nb.y += ex;
        moved++;
      }
    }
    if (!moved) break;
  }
  for (const e of net.edges) {
    const n = e.ys.length;
    const d0 = net.nodes[e.a].y - e.ys[0], d1 = net.nodes[e.b].y - e.ys[n - 1];
    let acc = 0;
    const cum = new Float64Array(n);
    for (let i = 1; i < n; i++) { acc += Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]); cum[i] = acc; }
    for (let i = 0; i < n; i++) {
      const t = acc > 0 ? cum[i] / acc : 0;
      e.ys[i] += d0 * (1 - t) + d1 * t;
    }
    const floor = new Float64Array(n).fill(-1e9);
    for (let i = 0; i < n; i++) if (e.deck[i] === DECK.Bridge) floor[i] = map.waterLevelAt(e.xs[i], e.zs[i]) + 1.6;
    for (let k = 0; k < 10; k++) {
      for (let i = 1; i < n - 1; i++) {
        const lim = GRADE * (cum[i] - cum[i - 1]);
        e.ys[i] = Math.min(e.ys[i - 1] + lim, Math.max(e.ys[i - 1] - lim, e.ys[i]));
      }
      for (let i = n - 2; i >= 1; i--) {
        const lim = GRADE * (cum[i + 1] - cum[i]);
        e.ys[i] = Math.min(e.ys[i + 1] + lim, Math.max(e.ys[i + 1] - lim, e.ys[i]));
      }
      for (let i = 1; i < n - 1; i++) if (e.ys[i] < floor[i]) e.ys[i] = floor[i];
    }
  }

  for (const h of live) {
    const nd = net.nearestNode(sx[h.node], sz[h.node]);
    if (nd >= 0 && Math.hypot(net.nodes[nd].x - sx[h.node], net.nodes[nd].z - sz[h.node]) < 12) {
      h.node = nd;
      net.hubs.push(h);
    }
  }
  // Only major, non-circular junctions get signals. Opposing approaches
  // share a phase based on their actual tangent, not the global X/Z axes.
  for (const nd of net.nodes) {
    if (nd.edges.length < 3 || nd.edges.some((id) => net.edges[id].street === 'circle')) continue;
    const main = nd.edges.find((id) => net.edges[id].cls === RC.Arterial && net.edges[id].street);
    if (main === undefined || !nd.edges.some((id) => id !== main && net.edges[id].cls === RC.Arterial && net.edges[id].len > 25)) continue;
    if (nd.edges.some((id) => net.edges[id].len < 24 || net.edges[id].deck.some(Boolean))) continue;
    if ([...net.signals.keys()].some((id) => Math.hypot(net.nodes[id].x - nd.x, net.nodes[id].z - nd.z) < 62)) continue;
    const tangent = (id: number) => {
      const e = net.edges[id], i = e.a === nd.id ? 1 : e.xs.length - 2;
      const dx = e.xs[i] - nd.x, dz = e.zs[i] - nd.z, length = Math.hypot(dx, dz) || 1;
      return [dx / length, dz / length];
    };
    const [mx, mz] = tangent(main);
    const approaches: SignalApproach[] = nd.edges.map((id) => {
      const e = net.edges[id], [tx, tz] = tangent(id);
      return { edge: id, tx, tz, group: Math.abs(mx * tx + mz * tz) > 0.72 ? 0 : 1, stop: Math.max(...nd.edges.map((k) => net.edges[k].width / 2)) + 3.9 + sidewalkWidth(e.cls, e.street) * 0.25 };
    });
    if (approaches.some((a) => a.group === 1)) net.signals.set(nd.id, { node: nd.id, offset: (nd.id * 7) % 24, approaches });
  }
  net.index();
  return net;
}
