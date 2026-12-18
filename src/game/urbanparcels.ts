import { SEA_LEVEL, Surface, type MapData } from './mapgen';
import { RC, type REdge, type RoadNet } from './roadnet';
import { districtAt, dist, planRandom, sidewalkWidth, type District, type DistrictKind, type PlanPoint } from './urbanlayout';
import { districtKindAt } from './districtstyle';

export type LandUse = 'office' | 'retail' | 'apartment' | 'house' | 'hotel' | 'cafe' | 'beach' | 'warehouse' | 'school' | 'park' | 'square' | 'parking' | 'green' | 'court' | 'access' | 'cargo' | 'tow' | 'pizzeria' | 'depot' | 'forsale';
export type Color3 = [number, number, number];
export interface Parcel {
  id: number; district: District; use: LandUse; edge: number; side: number;
  polygon: PlanPoint[]; center: PlanPoint; face: PlanPoint; tangent: PlanPoint; inward: PlanPoint;
  frontage: number; depth: number; seed: number;
}
export interface Building extends PlanPoint {
  parcel: Parcel; w: number; d: number; h: number; ang: number; y0: number; front: number;
  color: Color3; roof: 'flat' | 'gable' | 'shed' | 'stepped'; seed: number;
}
export interface UrbanSite { x: number; z: number; radius: number }

const mix = (a: PlanPoint, b: PlanPoint, t: number): PlanPoint => ({ x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
export const offset = (p: PlanPoint, tx: PlanPoint, nx: PlanPoint, u: number, v: number): PlanPoint => ({ x: p.x + tx.x * u + nx.x * v, z: p.z + tx.z * u + nx.z * v });
const cross = (a: PlanPoint, b: PlanPoint, c: PlanPoint) => (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
export function insideParcel(poly: readonly PlanPoint[], p: PlanPoint) {
  let pos = false, neg = false;
  for (let i = 0; i < poly.length; i++) {
    const c = cross(poly[i], poly[(i + 1) % poly.length], p);
    if (c > 1e-4) pos = true;
    if (c < -1e-4) neg = true;
    if (pos && neg) return false;
  }
  return true;
}
export function polygonsOverlap(a: readonly PlanPoint[], b: readonly PlanPoint[]) {
  const separates = (poly: readonly PlanPoint[]) => poly.some((p, i) => {
    const q = poly[(i + 1) % poly.length], nx = q.z - p.z, nz = p.x - q.x;
    let amin = Infinity, amax = -Infinity, bmin = Infinity, bmax = -Infinity;
    for (const p of a) { const n = p.x * nx + p.z * nz; amin = Math.min(amin, n); amax = Math.max(amax, n); }
    for (const p of b) { const n = p.x * nx + p.z * nz; bmin = Math.min(bmin, n); bmax = Math.max(bmax, n); }
    return amax <= bmin + 1e-5 || bmax <= amin + 1e-5;
  });
  return !separates(a) && !separates(b);
}

const RULES: Record<DistrictKind, { w: [number, number]; d: [number, number]; court: number }> = {
  center: { w: [14, 25], d: [25, 40], court: 0.08 },
  apartments: { w: [21, 32], d: [30, 47], court: 0.19 },
  houses: { w: [20, 35], d: [27, 44], court: 0.16 },
  coast: { w: [20, 33], d: [21, 39], court: 0.18 },
  industry: { w: [33, 54], d: [32, 52], court: 0.13 },
  village: { w: [25, 39], d: [25, 37], court: 0.10 },
  // Lüks konut: geniş bahçeli parsele ayrılır, az sayıda büyük villa.
  luxury: { w: [28, 42], d: [34, 52], court: 0.25 },
};
export const urbanColors: Record<LandUse, Color3> = {
  office: [0.34, 0.50, 0.58], retail: [0.74, 0.55, 0.37], apartment: [0.68, 0.42, 0.31], house: [0.73, 0.65, 0.46],
  hotel: [0.68, 0.80, 0.76], cafe: [0.74, 0.76, 0.53], beach: [0.63, 0.78, 0.75], warehouse: [0.48, 0.53, 0.54],
  school: [0.80, 0.64, 0.42], park: [0.29, 0.47, 0.23], square: [0.72, 0.62, 0.49], parking: [0.27, 0.29, 0.30],
  green: [0.31, 0.46, 0.24], court: [0.33, 0.44, 0.28], access: [0.64, 0.56, 0.45],
  cargo: [0.40, 0.42, 0.40], tow: [0.44, 0.40, 0.33],
  pizzeria: [0.74, 0.48, 0.32], depot: [0.40, 0.44, 0.47], forsale: [0.74, 0.66, 0.48],
};

function profile(e: REdge) {
  const s = [0];
  for (let i = 1; i < e.xs.length; i++) s.push(s[i - 1] + Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]));
  return (d: number): PlanPoint => {
    let j = 1;
    while (j < s.length - 1 && s[j] < d) j++;
    const i = j - 1;
    return mix({ x: e.xs[i], z: e.zs[i] }, { x: e.xs[j], z: e.zs[j] }, Math.min(1, Math.max(0, (d - s[i]) / (s[j] - s[i] || 1))));
  };
}

// Exact segment clearance is a planning-time query. It deliberately doesn't
// change the sample-based nearest() used by movement, waypoints and bridges.
function corridorIndex(roads: RoadNet, districts: readonly District[]) {
  const cell = 24, key = (x: number, z: number) => x * 1024 + z;
  const bins = new Map<number, { x: number; z: number; dx: number; dz: number; l2: number; r: number }[]>();
  for (const e of roads.edges) for (let i = 1; i < e.xs.length; i++) {
    const x = e.xs[i - 1], z = e.zs[i - 1], xx = e.xs[i], zz = e.zs[i];
    // Koridor kaldırım dahil: semt kimliğine göre kaldırım genişliği değişir.
    const dk = districtKindAt(districts, (x + xx) / 2, (z + zz) / 2);
    const r = e.width / 2 + Math.max(1.1, sidewalkWidth(e.cls, e.street, dk ?? undefined)) + 0.18;
    const dx = xx - x, dz = zz - z, l2 = dx * dx + dz * dz;
    const segment = { x, z, dx, dz, l2, r };
    for (let a = Math.floor((Math.min(x, xx) - r) / cell); a <= Math.floor((Math.max(x, xx) + r) / cell); a++) {
      for (let b = Math.floor((Math.min(z, zz) - r) / cell); b <= Math.floor((Math.max(z, zz) + r) / cell); b++) {
        const k = key(a, b), list = bins.get(k);
        if (list) list.push(segment); else bins.set(k, [segment]);
      }
    }
  }
  return (p: PlanPoint) => {
    const list = bins.get(key(Math.floor(p.x / cell), Math.floor(p.z / cell)));
    return !list?.some((s) => {
      const t = Math.max(0, Math.min(1, ((p.x - s.x) * s.dx + (p.z - s.z) * s.dz) / (s.l2 || 1)));
      return (p.x - s.x - t * s.dx) ** 2 + (p.z - s.z - t * s.dz) ** 2 < s.r * s.r;
    });
  };
}

const civicUses = new Set<LandUse>(['park', 'square', 'school', 'parking', 'green', 'access', 'cargo', 'tow', 'pizzeria', 'depot']);
/** Meslek binalarının kendi parselini kullanan arazi türleri. */
export const JOB_PARCEL_USES = new Set<LandUse>(['cargo', 'tow', 'pizzeria', 'depot']);
/**
 * Satılık evlerin kendi parselini kullanan arazi türü: bu parsellere şehir
 * binası kurulmaz; evler (HOUSES) bu arsalara gerçek binalarını yerleştirir,
 * emlakçı aynı parselin kapısını satar.
 */
export const HOME_PARCEL_USES = new Set<LandUse>(['forsale']);
/** Noktanın çokgene en kısa uzaklığı (içindeyse 0). */
export function parcelDist(poly: readonly PlanPoint[], p: PlanPoint) {
  if (insideParcel(poly, p)) return 0;
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(p.x - a.x - t * dx, p.z - a.z - t * dz));
  }
  return best;
}
export function planParcels(map: MapData, roads: RoadNet, reserved: readonly UrbanSite[], seed: number) {
  const districts = [...(roads.city?.districts ?? [])];
  const villageNames = ['Dağ Köyü', 'Yayla Mahallesi', 'Tepe Köyü'];
  let villages = 0;
  for (const h of roads.hubs) if (h.kind !== 'city') districts.push({ ...h, id: `village-${h.id}`, name: villageNames[villages++ % villageNames.length], kind: 'village' });
  const parcels: Parcel[] = [];
  const occupied = new Map<number, Parcel[]>();
  const cells = (poly: PlanPoint[]) => {
    const xs = poly.map((p) => p.x), zs = poly.map((p) => p.z), out: number[] = [];
    for (let x = Math.floor(Math.min(...xs) / 40); x <= Math.floor(Math.max(...xs) / 40); x++)
      for (let z = Math.floor(Math.min(...zs) / 40); z <= Math.floor(Math.max(...zs) / 40); z++) out.push(x * 1024 + z);
    return out;
  };
  const clear = corridorIndex(roads, districts);
  const dry = (p: PlanPoint) => map.inBounds(p.x, p.z) && !map.isWater(p.x, p.z) && map.surfaceAt(p.x, p.z) !== Surface.Water && map.heightAt(p.x, p.z) > SEA_LEVEL + 0.8 && map.slopeAt(p.x, p.z) < 0.25;
  const safe = (p: PlanPoint) => dry(p) && clear(p) && !reserved.some((q) => (p.x - q.x) ** 2 + (p.z - q.z) ** 2 < q.radius ** 2);
  const available = (poly: PlanPoint[], keys: number[], use?: LandUse) => {
    for (const k of keys) if (occupied.get(k)?.some((p) => polygonsOverlap(p.polygon, poly))) return false;
    const center = mix(mix(poly[0], poly[1], 0.5), mix(poly[3], poly[2], 0.5), 0.5);
    for (const q of reserved) if (dist(center, q) < q.radius + 45) {
      if (insideParcel(poly, q)) return false;
      for (let i = 0; i < 4; i++) {
        const a = poly[i], b = poly[(i + 1) % 4], dx = b.x - a.x, dz = b.z - a.z;
        const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(q.x - a.x - t * dx, q.z - a.z - t * dz) < q.radius) return false;
      }
    }
    // Sweep the footprint, not only its centroid or corners. Bounded to the
    // map's sampling resolution; catches water and angled neighboring streets.
    const nu = Math.max(1, Math.ceil(Math.max(dist(poly[0], poly[1]), dist(poly[3], poly[2])) / 4));
    const nv = Math.max(1, Math.ceil(Math.max(dist(poly[0], poly[3]), dist(poly[1], poly[2])) / 4));
    if (use !== 'access') {
      for (let i = 0; i <= nu; i++) {
        const a = mix(poly[0], poly[1], i / nu), b = mix(poly[3], poly[2], i / nu);
        for (let j = 0; j <= nv; j++) if (!safe(mix(a, b, j / nv))) return false;
      }
    } else {
      // access: yalnız köşeler karada olsun; denize bakan taraf suya ulaşabilir.
      for (const pt of poly) if (!dry(pt)) return false;
      const center = mix(mix(poly[0], poly[1], 0.5), mix(poly[3], poly[2], 0.5), 0.5);
      if (!dry(center)) return false;
    }
    return true;
  };
  const hubCity = roads.hubs.find((h) => h.kind === 'city');
  const frontages = roads.edges.filter((e) => e.cls !== RC.Highway && e.street !== 'circle' && !e.deck.some(Boolean) && e.len >= 35).map((e) => ({ e, at: profile(e) }));
  // Satılık evler (HOUSES): şehir planında kendi parsellerine yerleşir. Semt
  // başına kota; toplam 12 ilanı geçmez (fazla arsa üretilmez).
  const HOME_TARGET = 12;
  const homeQuota: Partial<Record<DistrictKind, number>> = { apartments: 1, houses: 2, coast: 1, village: 1, luxury: 2 };
  let homes = 0;  const attempt = (e: REdge, at: (d: number) => PlanPoint, side: number, s: number, w: number, depth: number, d: District, use: LandUse, salt: number) => {
    if (use === 'forsale' && homes >= HOME_TARGET) return false;
    const a = at(s - w / 2), b = at(s + w / 2), len = dist(a, b);
    if (len < w * 0.92) return false;
    const tangent = { x: (b.x - a.x) / len, z: (b.z - a.z) / len }, inward = { x: -tangent.z * side, z: tangent.x * side };
    const set = e.width / 2 + sidewalkWidth(e.cls, e.street, d.kind) + 0.95 + dist(mix(a, b, 0.5), at(s));
    const a0 = offset(a, tangent, inward, 0, set), b0 = offset(b, tangent, inward, 0, set);
    const face = mix(a0, b0, 0.5);
    const local = planRandom(seed ^ salt);
    for (const f of [1, 0.79, 0.61]) {
      const pd = depth * f;
      if (pd < (civicUses.has(use) ? 16 : 13)) continue;
      const a1 = offset(a0, tangent, inward, len * (local() * 0.18 - 0.05), pd), b1 = offset(b0, tangent, inward, -len * (local() * 0.18 - 0.05), pd * (0.87 + local() * 0.23));
      const poly = [a0, b0, b1, a1], keys = cells(poly);
      if (!available(poly, keys, use)) continue;
      const center = mix(face, mix(a1, b1, 0.5), 0.5);
      if (d.kind !== 'coast' && d.kind !== 'village' && districtAt(districts, center.x, center.z)?.id !== d.id) continue;
      const parcel: Parcel = { id: parcels.length, district: d, use, edge: e.id, side, polygon: poly, center, face, tangent, inward, frontage: len, depth: pd, seed: salt ^ seed };
      parcels.push(parcel);
      if (use === 'forsale') homes++;
      for (const k of keys) { const list = occupied.get(k); if (list) list.push(parcel); else occupied.set(k, [parcel]); }
      return true;
    }
    return false;
  };

  // Anchor civic uses before offering land to building lots. Nearby roads are
  // ranked by district fit, access class and setback room, not by random slots.
  const priorities: Partial<Record<DistrictKind, [LandUse, number, number][]>> = {
    center: [['square', 30, 29], ['parking', 27, 27]],
    apartments: [['park', 39, 37], ['school', 34, 38]],
    houses: [['park', 32, 32], ['green', 25, 32]],
    industry: [['parking', 42, 36], ['green', 32, 37]],
    coast: [['square', 28, 27], ['access', 19, 31]],
    luxury: [['park', 42, 40], ['green', 28, 36]],
  };
  // Meslek binaları kendi parsellerine kurulur (kargo, çekici, pizzacı, soygun
  // deposu). Bu parsellere şehir binası kurulmaz; meslek sistemi yapıyı parselin
  // içine yerleştirir. Sayılar arsa genişliği/derinliği ve gereken adet.
  const jobUses: Partial<Record<DistrictKind, [LandUse, number, number, number][]>> = {
    center: [['pizzeria', 18, 18, 2]],
    industry: [['cargo', 29, 26, 1], ['tow', 24, 22, 1], ['depot', 22, 21, 4]],
    apartments: [['pizzeria', 18, 18, 3], ['depot', 22, 21, 2]],
  };
  const jobCount = new Map<LandUse, number>();
  for (const d of districts) {
    const jobList = (jobUses[d.kind] ?? []).filter(([u, , , n]) => (jobCount.get(u) ?? 0) < n).map(([u, w, dep]) => [u, w, dep] as [LandUse, number, number]);
    // Satılık ev parselleri: semt başına kota, toplam 12 ilan (HOME_TARGET).
    const homeList: [LandUse, number, number][] = [];
    for (let k = 0; k < (homeQuota[d.kind] ?? 0) && homes + k < HOME_TARGET; k++) homeList.push(['forsale', 20, 30]);
    const uses: [LandUse, number, number][] = [...jobList, ...homeList, ...(priorities[d.kind] ?? [])];
    for (const [use, w, depth] of uses) {
    const choices: { f: typeof frontages[number]; s: number; side: number; score: number }[] = [];
    for (const f of frontages) {
      if (d.kind === 'coast' && f.e.street !== 'promenade') continue;
      if (d.kind === 'village' && f.e.street) continue;
      for (let s = w / 2 + 14; s < f.e.len - w / 2 - 12; s += 13) {
        const p = f.at(s);
        if (dist(d, p) > d.radius) continue;
        if (d.kind !== 'coast' && districtAt(districts, p.x, p.z)?.id !== d.id) continue;
        for (const side of [1, -1]) {
          const a = f.at(s - 3), b = f.at(s + 3), len = dist(a, b) || 1;
          const probe = offset(p, { x: 0, z: 0 }, { x: (a.z - b.z) / len, z: (b.x - a.x) / len }, 0, side * (depth / 2 + 8));
          const towardSea = map.heightAt(probe.x, probe.z) < map.heightAt(p.x, p.z);
          // access (sahil erişim yolu) her durumda denensin; kıyıya bakan taraf tercih edilir
          if (use === 'access' && !towardSea && choices.length > 0) continue;
          choices.push({ f, s, side, score: dist(probe, d) + (f.e.cls === RC.Arterial && use === 'square' ? -18 : 0) + (use === 'school' && f.e.cls === RC.Arterial ? 15 : 0) });
        }
      }
    }
    choices.sort((a, b) => a.score - b.score);
    for (const c of choices) if (attempt(c.f.e, c.f.at, c.side, c.s, w, depth, d, use, 9127 + parcels.length * 61)) {
      if (JOB_PARCEL_USES.has(use)) jobCount.set(use, (jobCount.get(use) ?? 0) + 1);
      break;
    }
    }
  }
  const choose = (d: District, e: REdge, r: number, seaSide: boolean): LandUse => {
    if (e.street === 'parkway' && r < 0.28) return 'green';
    if (r < RULES[d.kind].court) return 'court';
    if (d.kind === 'center') return e.cls === RC.Arterial && r > 0.32 ? 'office' : r < 0.65 ? 'retail' : 'apartment';
    if (d.kind === 'apartments') return r < 0.32 ? 'retail' : 'apartment';
    if (d.kind === 'industry') return r > 0.86 ? 'parking' : 'warehouse';
    if (d.kind === 'coast') return seaSide ? (r < 0.56 ? 'beach' : 'cafe') : r < 0.44 ? 'hotel' : r < 0.66 ? 'cafe' : 'house';
    // Lüks konut: yalnız büyük ev/villa parselleri, dükkân ve depo yok.
    if (d.kind === 'luxury') return 'house';
    return 'house';
  };
  frontages.sort((a, b) => {
    const rank = (e: REdge) => e.street === 'promenade' ? 0 : e.cls === RC.Arterial ? 1 : 2;
    return rank(a.e) - rank(b.e) || a.e.id - b.e.id;
  });
  for (const { e, at } of frontages) for (const side of [-1, 1]) {
    const rnd = planRandom(seed ^ Math.imul(e.id + 1, 9187) ^ side);
    const inset = (node: number) => Math.max(...roads.nodes[node].edges.map((id) => roads.edges[id].width / 2)) + 5;
    let start = inset(e.a) + rnd() * 3;
    const end = e.len - inset(e.b);
    while (start + 12 < end) {
      const point = at(start + 9);
      const d = districtAt(districts, point.x, point.z);
      if (!d || (d.kind === 'village' && e.street) || (d.kind !== 'village' && !e.street && hubCity && dist(point, hubCity) > hubCity.radius)) { start += 16; continue; }
      const r = RULES[d.kind], w = r.w[0] + rnd() * (r.w[1] - r.w[0]), depth = r.d[0] + rnd() * (r.d[1] - r.d[0]);
      const usable = Math.min(w, end - start);
      if (usable < r.w[0] * 0.72) break;
      const s = start + usable / 2, a = at(s - 4), b = at(s + 4), length = dist(a, b) || 1;
      const probe = { x: point.x + (a.z - b.z) * side * 19 / length, z: point.z + (b.x - a.x) * side * 19 / length };
      const seaSide = map.heightAt(probe.x, probe.z) < map.heightAt(point.x, point.z) - 0.08;
      const use = choose(d, e, rnd(), seaSide);
      const ok = attempt(e, at, side, s, usable, depth, d, use, Math.imul(e.id + 1, 37591) + side * Math.round(s * 967));
      start += ok ? usable + (d.kind === 'center' ? 0.85 : 1.9) : Math.max(6, usable * 0.43);
    }
  }
  return parcels;
}

export function makeBuildings(parcels: readonly Parcel[], roads: RoadNet): Building[] {
  const out: Building[] = [];
  for (const p of parcels) {
    if (p.use === 'park' || p.use === 'square' || p.use === 'parking' || p.use === 'green' || p.use === 'court' || p.use === 'access' || JOB_PARCEL_USES.has(p.use) || HOME_PARCEL_USES.has(p.use)) continue;
    const rnd = planRandom(p.seed), r = rnd(), q = rnd();
    const heights: Record<LandUse, number> = { office: 32 + (r * r) * 52, retail: 7 + r * 12, apartment: 13 + r * 17, house: 4.5 + r * 4.5, hotel: 16 + r * 16, cafe: 4 + r * 3, beach: 3.3 + r * 2, warehouse: 7 + r * 6, school: 6.5 + r * 3, park: 0, square: 0, parking: 0, green: 0, court: 0, access: 0, cargo: 0, tow: 0, pizzeria: 0, depot: 0, forsale: 0 };
    const height = heights[p.use];
    const set = p.use === 'office' || p.use === 'retail' ? 1.45 : p.use === 'house' ? 4.3 : p.use === 'warehouse' ? 6.8 : p.use === 'cafe' || p.use === 'beach' ? 4.5 : 2.8;
    const roof = p.use === 'office' && r > 0.32 ? 'stepped' : p.use === 'warehouse' ? 'shed' : p.use === 'house' || (p.use === 'beach' && r > 0.35) || (p.use === 'apartment' && r < 0.22) ? 'gable' : 'flat';
    const w0 = p.frontage * (p.use === 'house' ? 0.53 + q * 0.14 : p.use === 'office' || p.use === 'retail' ? 0.84 + q * 0.11 : 0.71 + q * 0.14);
    const d0 = p.depth * (p.use === 'warehouse' ? 0.59 : p.use === 'school' ? 0.40 : 0.53 + r * 0.11);
    for (const f of [1, 0.87, 0.74]) {
      const w = w0 * f, d = Math.min(d0 * f, p.depth - set - 2.2);
      if (w < 5 || d < 5) break;
      const center = offset(p.face, p.tangent, p.inward, 0, set + d / 2);
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => offset(center, p.tangent, p.inward, x * w / 2, z * d / 2));
      if (!corners.every((x) => insideParcel(p.polygon, x))) continue;
      const hs = [...corners, center].map((x) => roads.groundAt(x.x, x.z));
      if (Math.max(...hs) - Math.min(...hs) > 3.5) continue;
      const tint = 0.8 + rnd() * 0.28, warm = (rnd() - 0.5) * 0.16, base = urbanColors[p.use];
      const color: Color3 = [base[0] * tint + warm, base[1] * tint + warm * 0.35, base[2] * tint - warm * 0.65];
      out.push({ ...center, parcel: p, w, d, h: height, ang: Math.atan2(p.tangent.x, p.tangent.z) - Math.PI / 2, front: -p.side, y0: Math.max(...hs), color, roof, seed: p.seed });
      break;
    }
  }
  return out;
}
