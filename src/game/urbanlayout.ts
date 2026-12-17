import { SEA_LEVEL, type MapData } from './mapgen';
import { styleOf } from './districtstyle';

export interface PlanPoint { x: number; z: number }
export type DistrictKind = 'center' | 'apartments' | 'houses' | 'coast' | 'industry' | 'village' | 'luxury';
export type StreetKind = 'boulevard' | 'collector' | 'lane' | 'close' | 'promenade' | 'service' | 'parkway' | 'circle';
export interface District extends PlanPoint { id: string; name: string; kind: DistrictKind; radius: number }
export interface CityStreet { a: number; b: number; kind: StreetKind; points: PlanPoint[] }
export interface CityPlan {
  districts: District[];
  anchors: PlanPoint[];
  streets: CityStreet[];
  gateway: number;
  roundabout: (PlanPoint & { radius: number }) | null;
}

export const dist = (a: PlanPoint, b: PlanPoint) => Math.hypot(a.x - b.x, a.z - b.z);
export function planRandom(seed: number) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Travel/parcel offsets are measured from asphalt, not from the road centerline.
export const streetWidths: Record<StreetKind, number> = { boulevard: 13, collector: 10, lane: 6.4, close: 6.4, promenade: 9, service: 9.5, parkway: 10, circle: 6.6 };
/**
 * Kaldırım genişliği: sokak tipi tabanı, semt kimliğiyle ölçeklenir (merkezde
 * geniş, sanayi ve kırsalda dar). Semt verilmezse taban değer döner.
 */
export const sidewalkWidth = (cls: number, street?: StreetKind, kind?: DistrictKind) => {
  if (cls === 0) return 0;
  const base = street === 'promenade' ? 4.2 : street === 'boulevard' || street === 'parkway' ? 3.2 :
    street === 'close' || street === 'service' ? 1.7 : 2.2;
  if (!kind) return base;
  return Math.max(1.1, Math.round(base * styleOf(kind).walk * 10) / 10);
};

export function districtAt(districts: readonly District[], x: number, z: number) {
  let best: District | undefined, score = Infinity;
  for (const d of districts) {
    const s = Math.hypot(x - d.x, z - d.z) / d.radius;
    if (s < score) { best = d; score = s; }
  }
  return best;
}

// Survey solid ground by walking from land toward the actual sea. A lake or
// river isn't an ocean frontage. Keep the carriageway behind the beach.
function shoreline(map: MapData, origin: PlanPoint, angle: number) {
  const dx = Math.cos(angle), dz = Math.sin(angle);
  for (let r = 44; r <= 1450; r += 8) {
    const x = origin.x + dx * r, z = origin.z + dz * r;
    if (!map.inBounds(x, z)) break;
    if (!map.isWater(x, z) || map.waterLevelAt(x, z) > SEA_LEVEL + 0.01) continue;
    return { x, z, r };
  }
  return null;
}

export function surveyCity(map: MapData, center: PlanPoint, seed: number): CityPlan {
  const rnd = planRandom(seed ^ map.seed ^ 0x5b6e17);
  const dry = (p: PlanPoint, clear = 11, maxSlope = 0.18) => {
    if (Math.abs(p.x) > map.half - 24 || Math.abs(p.z) > map.half - 24 || map.heightAt(p.x, p.z) < 1.55 || map.slopeAt(p.x, p.z) > maxSlope) return false;
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      if (map.isWater(p.x + Math.cos(a) * clear, p.z + Math.sin(a) * clear)) return false;
    }
    return !map.isWater(p.x, p.z);
  };
  // The bearing selects the waterfront; the civic axis differs from both map axes.
  let seaAngle = 0, best = Infinity;
  for (let i = 0; i < 48; i++) {
    const a = i * Math.PI / 24;
    const s = shoreline(map, center, a);
    if (!s) continue;
    const p = { x: s.x - 66 * Math.cos(a), z: s.z - 66 * Math.sin(a) };
    const cost = s.r + (dry(p, 20, 0.22) ? 0 : 240) + Math.max(0, map.heightAt(p.x, p.z) - 11) * 7;
    if (cost < best) { seaAngle = a; best = cost; }
  }
  const bearing = seaAngle + 0.21 + rnd() * 0.15;
  const world = (u: number, v: number): PlanPoint => ({ x: center.x + u * Math.cos(bearing) - v * Math.sin(bearing), z: center.z + u * Math.sin(bearing) + v * Math.cos(bearing) });
  const fit = (p: PlanPoint, occupied: PlanPoint[], relax: boolean) => {
    for (let r = 0; r <= 70; r += 10) for (let i = 0; i < (r ? 12 : 1); i++) {
      const a = bearing + i * Math.PI / 6;
      const q = { x: p.x + r * Math.cos(a), z: p.z + r * Math.sin(a) };
      if (dry(q, relax ? 10 : 15) && occupied.every((s) => dist(s, q) > 33)) return q;
    }
    return p;
  };
  // Designed hierarchy: a diagonal commercial spine, a broken civic ring,
  // apartment loops, then discontinuous residential crescents and service streets.
  const template = [
    [0, 0], [82, 20], [162, 65], [259, 38], [-98, -40], [-181, -66], [-294, -34],
    [28, -88], [112, -103], [217, -78], [-59, -135], [-150, -184],
    [-39, 82], [-132, 82], [-215, 128], [53, 117], [108, 153], [50, 240],
    [-67, 193], [-160, 240], [-245, 236], [178, 215], [245, 146],
    [-112, -279], [-228, -249], [-315, -207], [-370, -103], [-322, 87],
    [-265, 315], [-78, 310], [10, 329], [190, -190], [293, -162], [339, -76],
    [-367, 191], [-305, 278], [-20, -208], [77, -193],
  ];
  const anchors: PlanPoint[] = [];
  template.forEach(([u, v], i) => anchors.push(fit(world(u, v), anchors, i > 21)));
  const at = (i: number, id: string, name: string, kind: DistrictKind, radius: number): District => ({ ...anchors[i], id, name, kind, radius });
  const districts: District[] = [
    at(0, 'core', 'Neon Çarşı', 'center', 168), at(2, 'offices', 'Ofisler Bulvarı', 'center', 114),
    at(10, 'northbank', 'İstasyon Mahallesi', 'apartments', 157), at(18, 'orchard', 'Koru Mahallesi', 'apartments', 168),
    at(22, 'garden', 'Bahçelievler', 'houses', 136), at(28, 'terrace', 'Yamaç Evleri', 'houses', 156),
    at(6, 'works', 'Depolar Bölgesi', 'industry', 145), at(24, 'west', 'Çınarlı', 'houses', 155),
    // Lüks konut: geniş arsalar, villalar, sakin cadde ve özel bahçeler.
    at(20, 'marina', 'Marina Konakları', 'luxury', 126),
  ];

  const streets: CityStreet[] = [];
  const valid = (pts: PlanPoint[], street: StreetKind) => pts.every((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    const ds = dist(a, b) || 1;
    const width = streetWidths[street] * 0.5 + sidewalkWidth(1, street) + 2.8;
    const h = map.heightAt(p.x, p.z);
    if (!map.inBounds(p.x, p.z) || h < 1.5 || map.isWater(p.x, p.z)) return false;
    for (const side of [-1, 1]) if (map.isWater(p.x - side * (b.z - a.z) / ds * width, p.z + side * (b.x - a.x) / ds * width)) return false;
    return i === 0 || Math.abs(h - map.heightAt(a.x, a.z)) <= 0.125 * dist(a, p);
  });
  const add = (a: number, b: number, kind: StreetKind, bend: number, long = false) => {
    const p = anchors[a], q = anchors[b], len = dist(p, q);
    if (len < 24 || len > (long ? 620 : 215)) return false;
    const n = Math.ceil(len / 6);
    for (const f of [1, 0.55, -0.5, 0, 1.7, -1.7]) {
      const points = Array.from({ length: n + 1 }, (_, i) => {
        const t = i / n, off = 4 * t * (1 - t) * bend * f / len;
        return { x: p.x + (q.x - p.x) * t - (q.z - p.z) * off, z: p.z + (q.z - p.z) * t + (q.x - p.x) * off };
      });
      if (!valid(points, kind)) continue;
      const crossesCircle = roundabout && points.slice(1, -1).some((s) => dist(s, roundabout!) < roundabout!.radius - 0.15);
      if (crossesCircle) continue;
      streets.push({ a, b, kind, points });
      return true;
    }
    return false;
  };
  let roundabout: CityPlan['roundabout'] = null;
  // The circular roadway is a real graph cycle, not a marking painted at a junction.
  const ringCenter = anchors[1], ringRadius = 18;
  let ring: number[] = [];
  const arms = [0, 8, 2, 16];
  const bearings = arms.map((id) => Math.atan2(anchors[id].z - ringCenter.z, anchors[id].x - ringCenter.x));
  const sorted = bearings.map((a, i) => ({ a, i })).sort((p, q) => p.a - q.a);
  const arcPoint = (a: number) => ({ x: ringCenter.x + Math.cos(a) * ringRadius, z: ringCenter.z + Math.sin(a) * ringRadius });
  const arcs = sorted.map(({ a }, i) => {
    const b = sorted[(i + 1) % sorted.length].a + (i === sorted.length - 1 ? Math.PI * 2 : 0);
    return Array.from({ length: 11 }, (_, j) => arcPoint(a + (b - a) * j / 10));
  });
  if (sorted.every(({ a }, i) => dist(arcPoint(a), arcPoint(sorted[(i + 1) % sorted.length].a)) > 10) && arcs.every((arc) => valid(arc, 'circle'))) {
    roundabout = { ...ringCenter, radius: ringRadius };
    ring = bearings.map((a) => anchors.push(arcPoint(a)) - 1);
    arcs.forEach((points, i) => streets.push({ a: ring[sorted[i].i], b: ring[sorted[(i + 1) % sorted.length].i], kind: 'circle', points }));
  }
  arms.forEach((a, i) => add(a, ring[i] ?? 1, i % 2 === 0 ? 'boulevard' : 'collector', i % 2 === 0 ? 7 : -9));
  const line = (kind: StreetKind, ids: number[], bends: number[]) => ids.slice(1).forEach((b, i) => add(ids[i], b, kind, bends[i % bends.length]));
  line('boulevard', [6, 5, 4, 0], [11, -8, 10]);
  line('boulevard', [2, 3, 22], [-13, 18]);
  line('collector', [26, 6, 27, 14, 13, 12, 0, 7, 8, 9, 3], [12, -17, 9, -7, 9, -8]);
  line('parkway', [14, 20, 19, 18, 17, 21, 22], [11, 13, 22, -13, 12, 17]);
  line('collector', [5, 11, 10, 7, 2], [-12, 12, 10, -8]);
  line('lane', [4, 10, 36, 37, 8], [8, -5, 11, 11]);
  line('lane', [4, 13, 18, 12, 15, 16, 2], [14, -6, 10, 13, 7, -13]);
  line('lane', [15, 18, 29, 30, 17, 16, 21], [14, -14, 11, -8, 10, 8]);
  line('lane', [9, 31, 37], [15, -12]);
  line('lane', [11, 24, 23, 36], [11, -11, 13]);
  line('service', [5, 25, 26, 27], [19, -15, 12]);
  line('service', [25, 24], [8]);
  line('close', [20, 35, 28], [-8, 9]);
  line('close', [14, 34], [17]);
  line('close', [31, 32, 33], [-17, -10]);

  // Sample the coast on both sides of the chosen access and connect adjacent
  // stations along the shore; reject cliff segments rather than flattening them.
  const coast: number[] = [];
  for (let i = -3; i <= 3; i++) {
    const a = seaAngle + i * 0.155;
    const s = shoreline(map, center, a);
    if (!s) continue;
    for (const inset of [54, 66, 80, 96, 118]) {
      const p = { x: s.x - inset * Math.cos(a), z: s.z - inset * Math.sin(a) };
      if (!dry(p, 15, 0.20) || anchors.some((q) => dist(p, q) < 24) || (coast.length && dist(p, anchors[coast[coast.length - 1]]) < 40)) continue;
      coast.push(anchors.push(p) - 1); break;
    }
  }
  const coastRoads = streets.length;
  line('promenade', coast, [6, -5, 8, -5]);
  const coastFronts = streets.slice(coastRoads);
  const attached = new Set<number>();
  const accessCandidates = coast.map((a) => ({ a, choices: [3, 9, 22, 33, 31, 2, 21].sort((b, c) => dist(anchors[a], anchors[b]) - dist(anchors[a], anchors[c])) }));
  accessCandidates.sort((a, b) => dist(anchors[a.a], anchors[a.choices[0]]) - dist(anchors[b.a], anchors[b.choices[0]]));
  for (const { a, choices } of accessCandidates) {
    if (attached.size >= 3 || !coastFronts.some((s) => s.a === a || s.b === a)) continue;
    for (const b of choices.slice(0, 4)) if (!attached.has(b) && add(b, a, 'collector', 14, true)) { attached.add(b); break; }
  }
  coastFronts.forEach((s, i) => {
    const p = s.points[s.points.length >> 1];
    districts.push({ ...p, id: 'shore-' + i, name: 'Sahil Mahallesi', kind: 'coast', radius: 96 });
  });
  return { anchors, streets, districts, gateway: 0, roundabout };
}
