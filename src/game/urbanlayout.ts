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
  gates: number[];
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
  const STEP = 104, SPAN = 4, REACH = 436;
  const anchors: PlanPoint[] = [];
  const cell = new Map<number, number>();
  const ck = (iu: number, iv: number) => (iu + 16) * 64 + (iv + 16);
  const uvOf: [number, number][] = [];
  for (let r = 0; r <= SPAN; r++) {
    for (let iu = -r; iu <= r; iu++) {
      for (let iv = -r; iv <= r; iv++) {
        if (Math.max(Math.abs(iu), Math.abs(iv)) !== r || cell.has(ck(iu, iv))) continue;
        if (Math.hypot(iu, iv) * STEP > REACH) continue;
        const q = world(iu * STEP, iv * STEP);
        if (!dry(q, 12, 0.16)) continue;
        cell.set(ck(iu, iv), anchors.push(q) - 1);
        uvOf.push([iu, iv]);
      }
    }
  }
  const spot = (u: number, v: number) => fit(world(u, v), [], true);
  const centers: [string, string, DistrictKind, number, number, number][] = [
    ['core', 'Neon Çarşı', 'center', 168, 0, 0], ['offices', 'Ofisler Bulvarı', 'center', 114, 162, 65],
    ['northbank', 'İstasyon Mahallesi', 'apartments', 157, -59, -135], ['orchard', 'Koru Mahallesi', 'apartments', 168, -67, 193],
    ['garden', 'Bahçelievler', 'houses', 136, 245, 146], ['terrace', 'Yamaç Evleri', 'houses', 156, -265, 315],
    ['works', 'Depolar Bölgesi', 'industry', 145, -294, -34], ['west', 'Çınarlı', 'houses', 155, -228, -249],
    ['marina', 'Marina Konakları', 'luxury', 126, -245, 236],
  ];
  const districts: District[] = centers.map(([id, name, kind, radius, u, v]) => ({ ...spot(u, v), id, name, kind, radius }));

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
  const crosses = (pts: PlanPoint[], a: number, b: number) => {
    for (const st of streets) {
      if (st.a === a || st.a === b || st.b === a || st.b === b) continue;
      for (let i = 1; i < st.points.length; i++) {
        const c = st.points[i - 1], d = st.points[i];
        for (let k = 1; k < pts.length; k++) {
          const e = pts[k - 1], f = pts[k];
          const den = (f.x - e.x) * (d.z - c.z) - (f.z - e.z) * (d.x - c.x);
          if (Math.abs(den) < 1e-9) continue;
          const t = ((c.x - e.x) * (d.z - c.z) - (c.z - e.z) * (d.x - c.x)) / den;
          const w = ((c.x - e.x) * (f.z - e.z) - (c.z - e.z) * (f.x - e.x)) / den;
          if (t >= 0 && t <= 1 && w >= 0 && w <= 1) return true;
        }
      }
    }
    return false;
  };
  const tight = (pts: PlanPoint[], a: number, b: number) => {
    const ang = (o: PlanPoint, q: PlanPoint) => Math.atan2(q.z - o.z, q.x - o.x);
    const diff = (x: number, y: number) => { const d = Math.abs(x - y) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
    const k = Math.min(3, pts.length - 1);
    const heads: [number, number][] = [[a, ang(pts[0], pts[k])], [b, ang(pts[pts.length - 1], pts[pts.length - 1 - k])]];
    for (const [n, an] of heads) for (const st of streets) {
      if (st.a !== n && st.b !== n) continue;
      const m = Math.min(3, st.points.length - 1);
      const sa = st.a === n ? ang(st.points[0], st.points[m]) : ang(st.points[st.points.length - 1], st.points[st.points.length - 1 - m]);
      if (diff(sa, an) < 0.7) return true;
    }
    return false;
  };
  const add = (a: number, b: number, kind: StreetKind, bend: number, long = false) => {
    const p = anchors[a], q = anchors[b], len = dist(p, q);
    if (len < 24 || len > (long ? 620 : 215)) return false;
    const n = Math.ceil(len / 6);
    for (const f of bend === 0 ? [0] : [1, 0.55, -0.5, 0]) {
      const points = Array.from({ length: n + 1 }, (_, i) => {
        const t = i / n, off = 4 * t * (1 - t) * bend * f / len;
        return { x: p.x + (q.x - p.x) * t - (q.z - p.z) * off, z: p.z + (q.z - p.z) * t + (q.x - p.x) * off };
      });
      if (!valid(points, kind) || crosses(points, a, b) || tight(points, a, b)) continue;
      const crossesCircle = roundabout && points.slice(1, -1).some((s) => dist(s, roundabout!) < roundabout!.radius - 0.15);
      if (crossesCircle) continue;
      streets.push({ a, b, kind, points });
      return true;
    }
    return false;
  };
  let roundabout: CityPlan['roundabout'] = null;
  const centerId = cell.get(ck(0, 0));
  const armIds = [ck(1, 0), ck(0, 1), ck(-1, 0), ck(0, -1)].map((k) => cell.get(k));
  const skip = new Set<string>();
  if (centerId !== undefined && armIds.every((x) => x !== undefined)) {
    const ringCenter = anchors[centerId], ringRadius = 18;
    const bearings = armIds.map((id) => Math.atan2(anchors[id!].z - ringCenter.z, anchors[id!].x - ringCenter.x));
    const sorted = bearings.map((a, i) => ({ a, i })).sort((p, q) => p.a - q.a);
    const arcPoint = (a: number) => ({ x: ringCenter.x + Math.cos(a) * ringRadius, z: ringCenter.z + Math.sin(a) * ringRadius });
    const arcs = sorted.map(({ a }, i) => {
      const b = sorted[(i + 1) % sorted.length].a + (i === sorted.length - 1 ? Math.PI * 2 : 0);
      return Array.from({ length: 11 }, (_, j) => arcPoint(a + (b - a) * j / 10));
    });
    if (arcs.every((arc) => valid(arc, 'circle'))) {
      roundabout = { ...ringCenter, radius: ringRadius };
      const ring = bearings.map((a) => anchors.push(arcPoint(a)) - 1);
      arcs.forEach((points, i) => streets.push({ a: ring[sorted[i].i], b: ring[sorted[(i + 1) % sorted.length].i], kind: 'circle', points }));
      armIds.forEach((id, i) => add(id!, ring[i], 'boulevard', 0));
      for (const k of [ck(1, 0), ck(0, 1), ck(-1, 0), ck(0, -1)]) skip.add(k + '|' + ck(0, 0));
    }
  }
  const line = (kind: StreetKind, ids: number[], bends: number[]) => ids.slice(1).forEach((b, i) => add(ids[i], b, kind, bends[i % bends.length]));
  const lineKind = (k: number): StreetKind => (k % 4 === 0 ? 'boulevard' : k % 2 === 0 ? 'collector' : 'lane');
  const dsq = (iu: number, iv: number, ju: number, jv: number) => {
    const m = anchors[cell.get(ck(iu, iv))!], n = anchors[cell.get(ck(ju, jv))!];
    return { x: (m.x + n.x) / 2, z: (m.z + n.z) / 2 };
  };
  const linked: [number, number][] = [];
  for (const [iu, iv] of uvOf) for (const [ju, jv] of [[iu + 1, iv], [iu, iv + 1]]) {
    const a = cell.get(ck(iu, iv)), b = cell.get(ck(ju, jv));
    if (a === undefined || b === undefined) continue;
    if (skip.has(ck(iu, iv) + '|' + ck(ju, jv)) || skip.has(ck(ju, jv) + '|' + ck(iu, iv))) continue;
    let kind = lineKind(ju === iu ? iu : iv);
    const mid = dsq(iu, iv, ju, jv), dk = districtAt(districts, mid.x, mid.z)?.kind;
    if (dk === 'industry' && kind !== 'boulevard') kind = 'service';
    else if (dk === 'houses' && kind === 'lane' && ((iu + iv) & 1)) kind = 'close';
    if (add(a, b, kind, 0)) linked.push([a, b]);
  }
  const uf = anchors.map((_, i) => i);
  const root = (i: number): number => { while (uf[i] !== i) { uf[i] = uf[uf[i]]; i = uf[i]; } return i; };
  for (const st of streets) uf[root(st.a)] = root(st.b);
  const sizes = new Map<number, number>();
  for (const st of streets) { sizes.set(root(st.a), (sizes.get(root(st.a)) ?? 0) + 1); }
  let keep = -1, keepN = 0;
  for (const [r, n] of sizes) if (n > keepN) { keep = r; keepN = n; }
  for (let i = streets.length - 1; i >= 0; i--) if (root(streets[i].a) !== keep) streets.splice(i, 1);
  const inKept = new Set(streets.flatMap((st) => [st.a, st.b]));
  const gridCount = uvOf.length;
  const degree = new Map<number, number>();
  for (const st of streets) for (const n of [st.a, st.b]) degree.set(n, (degree.get(n) ?? 0) + 1);
  const gates = [...inKept].filter((id) => id < gridCount && (degree.get(id) ?? 0) <= 3 && Math.hypot(uvOf[id][0], uvOf[id][1]) >= 2.4);

  // Sample the coast on both sides of the chosen access and connect adjacent
  // stations along the shore; reject cliff segments rather than flattening them.
  const coast: number[] = [];
  let prefInset = -1;
  for (let i = -3; i <= 3; i++) {
    const a = seaAngle + i * 0.155;
    const s = shoreline(map, center, a);
    if (!s) continue;
    for (const inset of prefInset > 0 ? [prefInset, 54, 66, 80, 96, 118] : [66, 80, 96, 118, 54]) {
      const p = { x: s.x - inset * Math.cos(a), z: s.z - inset * Math.sin(a) };
      if (!dry(p, 15, 0.20) || anchors.some((q) => dist(p, q) < 24) || (coast.length && dist(p, anchors[coast[coast.length - 1]]) < 40)) continue;
      coast.push(anchors.push(p) - 1); if (prefInset < 0) prefInset = inset; break;
    }
  }
  const coastRoads = streets.length;
  line('promenade', coast, [3, -3, 4, -3]);
  const coastFronts = streets.slice(coastRoads);
  const attached = new Set<number>();
  const gridKept = [...inKept].filter((id) => id < gridCount);
  const accessCandidates = coast.map((a) => ({ a, choices: [...gridKept].sort((b, c) => dist(anchors[a], anchors[b]) - dist(anchors[a], anchors[c])).slice(0, 6) }));
  accessCandidates.sort((a, b) => dist(anchors[a.a], anchors[a.choices[0]]) - dist(anchors[b.a], anchors[b.choices[0]]));
  for (const { a, choices } of accessCandidates) {
    if (attached.size >= 2 || !coastFronts.some((s) => s.a === a || s.b === a)) continue;
    for (const b of choices) if (!attached.has(b) && add(b, a, 'collector', 0, true)) { attached.add(b); break; }
  }
  coastFronts.forEach((s, i) => {
    const p = s.points[s.points.length >> 1];
    districts.push({ ...p, id: 'shore-' + i, name: 'Sahil Mahallesi', kind: 'coast', radius: 96 });
  });
  let gateway = 0, gd = Infinity;
  for (const id of inKept) { const d = dist(anchors[id], center); if (d < gd) { gd = d; gateway = id; } }
  return { anchors, streets, districts, gateway, gates, roundabout };
}
