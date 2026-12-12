import { generateMap, SEA_LEVEL, MAP_N, MAP_CELL, Surface, type MapData } from './mapgen';
import { generateRoads, RC, type RoadNet } from './roadnet';

export const WORLD_SEED = 1337;

const map: MapData = generateMap(WORLD_SEED);
const roads: RoadNet = generateRoads(map, 1);

const waterDist = (() => {
  const n = MAP_N;
  const d = new Float32Array(n * n);
  const INF = 1e6;
  for (let k = 0; k < n * n; k++) d[k] = map.heights[k] < map.waterLevels[k] ? INF : 0;
  const a = MAP_CELL, b = MAP_CELL * 1.4142;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * n + i;
      if (d[k] === 0) continue;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + a);
      if (j > 0) v = Math.min(v, d[k - n] + a);
      if (i > 0 && j > 0) v = Math.min(v, d[k - n - 1] + b);
      if (i < n - 1 && j > 0) v = Math.min(v, d[k - n + 1] + b);
      d[k] = v;
    }
  }
  for (let j = n - 1; j >= 0; j--) {
    for (let i = n - 1; i >= 0; i--) {
      const k = j * n + i;
      if (d[k] === 0) continue;
      let v = d[k];
      if (i < n - 1) v = Math.min(v, d[k + 1] + a);
      if (j < n - 1) v = Math.min(v, d[k + n] + a);
      if (i < n - 1 && j < n - 1) v = Math.min(v, d[k + n + 1] + b);
      if (i > 0 && j < n - 1) v = Math.min(v, d[k + n - 1] + b);
      d[k] = v;
    }
  }
  for (let k = 0; k < n * n; k++) if (d[k] >= INF) d[k] = 4000;
  return d;
})();

export function shoreDistAt(x: number, z: number) {
  const H = map.half, n = MAP_N;
  const fx = Math.max(0, Math.min(n - 1.001, (x + H) / MAP_CELL)), fz = Math.max(0, Math.min(n - 1.001, (z + H) / MAP_CELL));
  const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
  const a = waterDist[j * n + i], b = waterDist[j * n + i + 1], c = waterDist[(j + 1) * n + i], d = waterDist[(j + 1) * n + i + 1];
  const v = a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
  const outside = Math.max(Math.abs(x) - H, Math.abs(z) - H, 0);
  return v + outside;
}

export const waterDistGrid = waterDist;

const HUB_NAMES: Record<string, string[]> = {
  city: ['Neon Merkez'],
  coast: ['Sahil Mahallesi', 'Liman Bölgesi'],
  lake: ['Göl Mahallesi'],
  mountain: ['Dağ Köyü', 'Yayla Mahallesi', 'Tepe Köyü'],
  plain: ['Doğu Mahallesi', 'Vadi Mahallesi', 'Yeni Mahalle', 'Çarşı Mahallesi', 'Park Mahallesi'],
};
const hubCounts: Record<string, number> = {};
const hubNames = roads.hubs.map((h) => {
  const list = HUB_NAMES[h.kind] ?? HUB_NAMES.plain;
  const c = (hubCounts[h.kind] = (hubCounts[h.kind] ?? 0) + 1);
  return list[(c - 1) % list.length];
});

export function hubNameOf(i: number) { return hubNames[i]; }

export function areaNameAt(x: number, z: number): string {
  if (!map.inBounds(x, z)) return 'Açık Deniz';
  if (map.isWater(x, z)) return map.waterLevelAt(x, z) > SEA_LEVEL + 0.5 ? 'Göl' : shoreDistAt(x, z) > 40 ? 'Açık Deniz' : 'Kıyı Suları';
  let best = -1, bd = 1e9;
  roads.hubs.forEach((h, i) => {
    const d = Math.hypot(h.x - x, h.z - z) / (h.radius * 1.25);
    if (d < 1 && d < bd) { bd = d; best = i; }
  });
  if (best >= 0) return hubNames[best];
  const s = map.surfaceAt(x, z);
  if (s === Surface.Sand) return 'Sahil';
  if (s === Surface.Alpine || map.heightAt(x, z) > 70) return 'Yüksek Dağlar';
  if (s === Surface.Rock) return 'Kayalıklar';
  if (s === Surface.Forest) return 'Orman';
  return 'Kırsal Bölge';
}

export interface LocMap {
  start: [number, number];
  lale: [number, number];
  car: [number, number];
  dock: [number, number];
  yard: [number, number];
  caseP: [number, number];
  bank: [number, number];
  bags: [number, number][];
  safe: [number, number];
  hospital: [number, number];
  police: [number, number];
  gunshop: [number, number];
  clothes: [number, number];
  garage: [number, number];
  motelSave: [number, number];
  club: [number, number];
  pier: [number, number];
  seaGoal: [number, number];
}

function roadside(nodeId: number, along: number, side: number): [number, number] {
  const nd = roads.nodes[nodeId];
  const e = roads.edges[nd.edges[0]];
  const fromA = e.a === nodeId;
  const n = e.xs.length;
  let acc = 0, idx = fromA ? 0 : n - 1;
  const step = fromA ? 1 : -1;
  while (idx + step >= 0 && idx + step < n && acc < along) {
    acc += Math.hypot(e.xs[idx + step] - e.xs[idx], e.zs[idx + step] - e.zs[idx]);
    idx += step;
  }
  const j = Math.max(0, Math.min(n - 1, idx + step)), i = Math.max(0, Math.min(n - 1, idx - step));
  const tx = e.xs[j] - e.xs[i], tz = e.zs[j] - e.zs[i];
  const l = Math.hypot(tx, tz) || 1;
  const off = side * (e.width * 0.5 + 5);
  return [e.xs[idx] - (tz / l) * off, e.zs[idx] + (tx / l) * off];
}

function findCoast(x: number, z: number) {
  let best: { x: number; z: number; dx: number; dz: number } | null = null, bd = 1e9;
  for (let a = 0; a < 48; a++) {
    const ang = (a / 48) * Math.PI * 2;
    const dx = Math.cos(ang), dz = Math.sin(ang);
    let lx = x, lz = z;
    for (let r = 0; r < 2200; r += 8) {
      const px = x + dx * r, pz = z + dz * r;
      if (map.isWater(px, pz) && map.waterLevelAt(px, pz) <= SEA_LEVEL + 0.01 && map.heightAt(px, pz) < SEA_LEVEL - 0.3) {
        if (r < bd && map.surfaceAt(lx, lz) === Surface.Sand) { bd = r; best = { x: lx, z: lz, dx, dz }; }
        break;
      }
      if (!map.isWater(px, pz)) { lx = px; lz = pz; }
    }
  }
  return best;
}

function computeLocs(): LocMap {
  const city = roads.hubs[0];
  const nodes = roads.nodes;
  const cityNodes = nodes.filter((n) => Math.hypot(n.x - city.x, n.z - city.z) < city.radius).sort((a, b) => Math.hypot(a.x - city.x, a.z - city.z) - Math.hypot(b.x - city.x, b.z - city.z));
  const picked: number[] = [];
  for (const n of cityNodes) {
    if (picked.length >= 8) break;
    if (n.edges.length < 2) continue;
    if (picked.every((p) => Math.hypot(nodes[p].x - n.x, nodes[p].z - n.z) > 85)) picked.push(n.id);
  }
  while (picked.length < 8) picked.push(cityNodes[picked.length % cityNodes.length].id);
  const at = (i: number, along = 14, side = 1) => roadside(picked[i], along, side);
  const outer = cityNodes.filter((n) => n.edges.length >= 2 && Math.hypot(n.x - city.x, n.z - city.z) > city.radius * 0.55);
  const startNode = (outer[0] ?? cityNodes[cityNodes.length - 1]).id;
  const farHubs = roads.hubs.slice(1);
  const otherHub = (kinds: string[], i: number) => {
    const h = farHubs.find((q) => kinds.includes(q.kind)) ?? farHubs[i % Math.max(1, farHubs.length)] ?? city;
    return h.node;
  };
  const coastHub = farHubs.find((h) => h.kind === 'coast') ?? farHubs[0] ?? city;
  const coast = findCoast(coastHub.x, coastHub.z) ?? findCoast(city.x, city.z);
  const pier: [number, number] = coast ? [coast.x, coast.z] : [city.x, city.z];
  const seaDir = coast ? [coast.dx, coast.dz] : [-1, 0];
  let sg: [number, number] = [pier[0] + seaDir[0] * 200, pier[1] + seaDir[1] * 200];
  for (let r = 120; r < 900; r += 20) {
    const px = pier[0] + seaDir[0] * r, pz = pier[1] + seaDir[1] * r;
    if (map.isWater(px, pz) && map.heightAt(px, pz) < SEA_LEVEL - 3 && map.inBounds(px, pz)) { sg = [px, pz]; break; }
  }
  const bank = at(0, 16, 1);
  const bags: [number, number][] = [[bank[0] - 14, bank[1] - 8], [bank[0] + 14, bank[1] - 8], [bank[0] - 14, bank[1] + 8], [bank[0] + 14, bank[1] + 8]];
  const start = roadside(startNode, 20, 1);
  const yardNode = otherHub(['plain', 'lake'], 1);
  const safeNode = otherHub(['coast', 'lake', 'mountain'], 2);
  const dockPt: [number, number] = coast ? [coast.x - coast.dz * 90, coast.z + coast.dx * 90] : [pier[0] + 60, pier[1] + 60];
  const dockLand = findCoast(dockPt[0], dockPt[1]);
  return {
    start,
    lale: roadside(startNode, 95, -1),
    car: roadside(startNode, 60, 1),
    dock: dockLand ? [dockLand.x, dockLand.z] : dockPt,
    yard: roadside(yardNode, 18, 1),
    caseP: roadside(yardNode, 18, -1),
    bank,
    bags,
    safe: roadside(safeNode, 22, 1),
    hospital: at(1),
    police: at(2),
    gunshop: at(3),
    clothes: at(4),
    garage: at(5),
    motelSave: roadside(safeNode, 22, -1),
    club: at(6),
    pier,
    seaGoal: sg,
  };
}

export const WM = { map, roads, locs: computeLocs(), RC };
