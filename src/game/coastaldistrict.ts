export type CoastRoadPoint = { x: number; z: number; y: number };
type XY = readonly [number, number];

export const COASTAL_BOUNDS = { minX: 340, maxX: 525, minZ: -245, maxZ: 225 };
export const COASTAL_HILLS = [
  { x: 405, z: -108, radius: 82, height: 24 },
  { x: 460, z: 116, radius: 72, height: 23 },
  { x: 455, z: 38, radius: 70, height: 20 },
  { x: 397, z: 166, radius: 58, height: 14 },
] as const;

// One switchback boulevard and two connected hillside branches. The first and
// last points meet existing east-side intersections in the city street graph.
export const COASTAL_ROADS: { id: string; points: readonly XY[] }[] = [
  {
    id: 'ridge-boulevard',
    points: [
      [338.668, -169.334], [352, -168], [366, -158], [378, -140], [390, -120],
      [405, -109], [424, -96], [442, -75], [450, -51], [444, -30], [429, -12],
      [419, -8], [405, 8], [401, 28], [412, 48], [430, 68], [449, 88], [460, 113],
      [455, 138], [435, 157], [414, 169], [390, 169], [367, 170], [338.668, 169.334],
    ],
  },
  {
    id: 'canyon-lane',
    points: [[419, -8], [400, -4], [385, 12], [379, 34], [386, 54], [405, 68], [430, 68]],
  },
  {
    id: 'lookout-road',
    points: [[444, -30], [460, -24], [476, -8], [487, 13], [487, 36], [477, 55], [459, 65]],
  },
];

export const COASTAL_HOMES: { x: number; z: number; rotation: number; model: string; scale: number }[] = [
  { x: 357, z: -195, rotation: 0.1, model: 'k_building_a', scale: 0.92 },
  { x: 374, z: -187, rotation: 0.35, model: 'k_building_c', scale: 0.88 },
  { x: 383, z: -166, rotation: 0.8, model: 'k_building_e', scale: 0.95 },
  { x: 405, z: -151, rotation: 0.25, model: 'k_building_b', scale: 0.9 },
  { x: 436, z: -126, rotation: 0.7, model: 'k_building_g', scale: 0.92 },
  { x: 465, z: -91, rotation: 1.1, model: 'k_building_d', scale: 0.86 },
  { x: 471, z: -58, rotation: 1.4, model: 'k_building_h', scale: 0.9 },
  { x: 364, z: -35, rotation: 0.2, model: 'k_building_f', scale: 0.9 },
  { x: 367, z: 7, rotation: 0.6, model: 'k_building_c', scale: 0.94 },
  { x: 366, z: 48, rotation: 0.1, model: 'k_building_a', scale: 0.88 },
  { x: 369, z: 91, rotation: 0.8, model: 'k_building_e', scale: 0.9 },
  { x: 398, z: 91, rotation: 1.2, model: 'k_building_b', scale: 0.96 },
  { x: 459, z: 76, rotation: 0.4, model: 'k_building_g', scale: 0.88 },
  { x: 481, z: 103, rotation: 1.05, model: 'k_building_d', scale: 0.9 },
  { x: 480, z: 158, rotation: 0.3, model: 'k_building_h', scale: 0.88 },
  { x: 451, z: 184, rotation: 0.9, model: 'k_building_f', scale: 0.92 },
  { x: 380, z: 196, rotation: 0.1, model: 'k_building_c', scale: 0.9 },
];

export const COASTAL_STAIRS: readonly [XY, XY][] = [
  [[378, -151], [398, -128]],
  [[455, 72], [475, 99]],
];

export function isCoastalDistrict(x: number, z: number) {
  return x >= COASTAL_BOUNDS.minX && x <= COASTAL_BOUNDS.maxX && z >= COASTAL_BOUNDS.minZ && z <= COASTAL_BOUNDS.maxZ;
}

export function coastalRelief(x: number, z: number) {
  let h = 0;
  for (const hill of COASTAL_HILLS) {
    const d = Math.hypot(x - hill.x, z - hill.z);
    if (d >= hill.radius) continue;
    const t = 1 - d / hill.radius;
    h = Math.max(h, hill.height * t * t * (3 - 2 * t));
  }
  const edge = Math.max(0, Math.min(1, (x - 338) / 28));
  return h * edge * edge * (3 - 2 * edge);
}

function catmull(a: number, b: number, c: number, d: number, t: number) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
}

export function sampleCoastalRoad(points: readonly XY[], spacing = 5): CoastRoadPoint[] {
  const out: CoastRoadPoint[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[Math.min(points.length - 1, i + 2)];
    const length = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
    const steps = Math.max(1, Math.ceil(length / spacing));
    for (let j = 0; j < steps; j++) {
      const t = j / steps;
      const x = catmull(p0[0], p1[0], p2[0], p3[0], t);
      const z = catmull(p0[1], p1[1], p2[1], p3[1], t);
      out.push({ x, z, y: coastalRelief(x, z) });
    }
  }
  const last = points[points.length - 1];
  out.push({ x: last[0], z: last[1], y: coastalRelief(last[0], last[1]) });
  return out;
}

export const COASTAL_ROAD_SAMPLES = COASTAL_ROADS.map((road) => ({ id: road.id, points: sampleCoastalRoad(road.points, 5) }));

type RoadSegment = { a: CoastRoadPoint; b: CoastRoadPoint; minX: number; maxX: number; minZ: number; maxZ: number };
const ROAD_CELL = 24;
const ROAD_MARGIN = 48;
const roadCells = new Map<string, RoadSegment[]>();
const cellKey = (x: number, z: number) => `${x},${z}`;
for (const road of COASTAL_ROAD_SAMPLES) for (let i = 1; i < road.points.length; i++) {
  const a = road.points[i - 1], b = road.points[i];
  const segment: RoadSegment = {
    a, b,
    minX: Math.min(a.x, b.x) - ROAD_MARGIN, maxX: Math.max(a.x, b.x) + ROAD_MARGIN,
    minZ: Math.min(a.z, b.z) - ROAD_MARGIN, maxZ: Math.max(a.z, b.z) + ROAD_MARGIN,
  };
  for (let cx = Math.floor(segment.minX / ROAD_CELL); cx <= Math.floor(segment.maxX / ROAD_CELL); cx++)
    for (let cz = Math.floor(segment.minZ / ROAD_CELL); cz <= Math.floor(segment.maxZ / ROAD_CELL); cz++) {
      const key = cellKey(cx, cz), list = roadCells.get(key) ?? [];
      list.push(segment); roadCells.set(key, list);
    }
}

export function nearestCoastalRoad(x: number, z: number) {
  const candidates = roadCells.get(cellKey(Math.floor(x / ROAD_CELL), Math.floor(z / ROAD_CELL)));
  if (!candidates) return null;
  let best: { x: number; z: number; y: number; distance: number; dx: number; dz: number } | null = null;
  for (const s of candidates) {
    if (x < s.minX || x > s.maxX || z < s.minZ || z > s.maxZ) continue;
    const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
    const den = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / den));
    const px = s.a.x + dx * t, pz = s.a.z + dz * t;
    const distance = Math.hypot(x - px, z - pz);
    if (!best || distance < best.distance) best = { x: px, z: pz, y: s.a.y + (s.b.y - s.a.y) * t, distance, dx, dz };
  }
  return best;
}
