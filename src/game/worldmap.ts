import { generateMap, SEA_LEVEL, MAP_N, MAP_CELL, Surface, type MapData } from './mapgen';
import { generateRoads, RC, type RoadNet } from './roadnet';
import { districtAt, sidewalkWidth } from './urbanlayout';
import { makeBuildings, planParcels, type UrbanSite } from './urbanparcels';

export const WORLD_SEED = 1337;

const map: MapData = generateMap(WORLD_SEED);
const roads: RoadNet = generateRoads(map, 1);

function chamfer(fromLand: boolean) {
  const n = MAP_N;
  const d = new Float32Array(n * n);
  const INF = 1e6;
  for (let k = 0; k < n * n; k++) { const wet = map.heights[k] < map.waterLevels[k]; d[k] = (fromLand ? wet : !wet) ? INF : 0; }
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
}

const waterDist = chamfer(true);
const inlandDist = chamfer(false);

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

export function inlandDistAt(x: number, z: number) {
  const H = map.half, n = MAP_N;
  const fx = Math.max(0, Math.min(n - 1.001, (x + H) / MAP_CELL)), fz = Math.max(0, Math.min(n - 1.001, (z + H) / MAP_CELL));
  const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
  const a = inlandDist[j * n + i], b = inlandDist[j * n + i + 1], c = inlandDist[(j + 1) * n + i], d = inlandDist[(j + 1) * n + i + 1];
  return a + (b - a) * tx + (c - a) * tz + (a - b - c + d) * tx * tz;
}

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
  const district = districtAt(roads.city?.districts ?? [], x, z);
  if (district) return district.name;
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
  gas: [number, number];
  boats: [number, number][];
  boatYaw: number;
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
  /** İşletme binaları: kafe, restoran, berber, market (banka yukarıda). */
  cafe: [number, number];
  restaurant: [number, number];
  barber: [number, number];
  market: [number, number];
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
  const off = side * (e.width * 0.5 + Math.max(5, sidewalkWidth(e.cls, e.street) + 1.3));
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

function nearestLand(x: number, z: number): [number, number] {
  for (let r = 0; r < 400; r += 6) {
    for (let a = 0; a < 16; a++) {
      const px = x + Math.cos((a / 16) * Math.PI * 2) * r, pz = z + Math.sin((a / 16) * Math.PI * 2) * r;
      if (!map.isWater(px, pz) && map.inBounds(px, pz) && map.heightAt(px, pz) > 0.4 && shoreDistAt(px, pz) === 0 && inlandDistAt(px, pz) > 6) return [px, pz];
    }
  }
  return [x, z];
}

function findGas(avoid: [number, number][]): [number, number] {
  const city = roads.hubs[0];
  let best: [number, number] | null = null, bs = 1e9;
  for (const e of roads.edges) {
    if (e.cls === RC.Highway) continue;
    for (let i = 4; i < e.xs.length - 4; i += 2) {
      if (e.deck[i] !== 0) continue;
      const dx = e.xs[i + 1] - e.xs[i - 1], dz = e.zs[i + 1] - e.zs[i - 1], l = Math.hypot(dx, dz) || 1;
      for (const side of [1, -1]) {
        const off = side * (e.width * 0.5 + 13);
        const x = e.xs[i] - (dz / l) * off, z = e.zs[i] + (dx / l) * off;
        if (Math.hypot(x - city.x, z - city.z) > city.radius * 0.9) continue;
        if (map.isWater(x, z) || !map.inBounds(x, z)) continue;
        let lo = 1e9, hi = -1e9;
        for (const [ox, oz] of [[-9, -7], [9, -7], [-9, 7], [9, 7], [0, 0]]) { const h = roads.groundAt(x + ox, z + oz); lo = Math.min(lo, h); hi = Math.max(hi, h); }
        if (hi - lo > 1.6) continue;
        const hit = roads.nearest(x, z, 40, false);
        if (hit && hit.d < e.width * 0.5 + 9.5) continue;
        if (avoid.some(([ax, az]) => Math.hypot(ax - x, az - z) < 40)) continue;
        const sc = Math.hypot(x - city.x, z - city.z) * 0.2 + (hi - lo) * 40;
        if (sc < bs) { bs = sc; best = [x, z]; }
      }
    }
  }
  return best ?? roadside(roads.hubs[0].node, 40, 1);
}

export type BizId = 'bank' | 'cafe' | 'restaurant' | 'barber' | 'market';
export interface BizSite { x: number; z: number; yaw: number }
const bizSites = {} as Record<BizId, BizSite>;

/**
 * İşletme binası yeri: şehirde bir sokağa bakan, düz ve kuru zemin. Ön yüz
 * (yerel z=0) yolun kaldırımından 1,6 m içeride; ön saha (otopark/servis) ile
 * bina gövdesi bu noktanın gerisinde. Yerel +z binanın içine (yoldan uzağa),
 * -z caddeye bakar. Yol+su boşluğu ve eğim denetlenir; diğer mekânlardan uzak.
 */
function findBizSite(avoid: [number, number][]): BizSite {
  const city = roads.hubs[0];
  const W = 18, D = 12, fore = 6.0;
  let best: BizSite | null = null, bs = 1e9;
  for (const e of roads.edges) {
    if (!e.street || e.street === 'circle' || e.street === 'parkway' || e.street === 'service' || e.cls === RC.Highway || e.len < 60) continue;
    for (let i = 3; i < e.xs.length - 3; i += 4) {
      if (e.deck[i] || e.deck[i + 1]) continue;
      const mx = e.xs[i], mz = e.zs[i];
      const dc = Math.hypot(mx - city.x, mz - city.z);
      if (dc > city.radius * 0.94 || dc < 60) continue;
      const dx = e.xs[i + 1] - e.xs[i - 1], dz = e.zs[i + 1] - e.zs[i - 1], l = Math.hypot(dx, dz) || 1;
      const tx = dx / l, tz = dz / l;
      const dk = districtAt(roads.city?.districts ?? [], mx, mz);
      const sw = sidewalkWidth(e.cls, e.street, dk?.kind);
      const off = e.width * 0.5 + sw + 1.6 + fore;
      for (const side of [1, -1]) {
        const inx = -tz * side, inz = tx * side;          // yoldan içeri (binaya doğru)
        const ux = tx * side, uz = tz * side;              // cephe boyunca (yerel +x)
        const fx = mx + inx * off, fz = mz + inz * off;     // bina ön yüzü (harita işaretçisi burada)
        const bx = fx + inx * (D / 2), bz = fz + inz * (D / 2);
        if (!map.inBounds(fx, fz) || !map.inBounds(bx, bz)) continue;
        if (avoid.some(([ax, az]) => Math.hypot(ax - fx, az - fz) < 58 || Math.hypot(ax - bx, az - bz) < 50)) continue;
        let ok = true, lo = 1e9, hi = -1e9, hf = -1e9, clear = 1e9;
        const um = W / 2 + 1.2;
        for (const lx of [-um, -um / 2, -um / 4, 0, um / 4, um / 2, um]) {
          for (const lz of [-fore, -fore * 0.55, -2.1, 0, D * 0.5, D + 1.2]) {
            const px = fx + ux * lx + inx * lz, pz = fz + uz * lx + inz * lz;
            if (!map.inBounds(px, pz) || map.isWater(px, pz)) { ok = false; break; }
            const h = roads.groundAt(px, pz);
            lo = Math.min(lo, h); hi = Math.max(hi, h);
            if (lz <= -1.5 && Math.abs(lx) <= W / 2) hf = Math.max(hf, h);
          }
          if (!ok) break;
        }
        if (!ok || hi < 0.7 || hi - lo > 3.0 || hi - hf > 0.8) continue;
        // Yol boşluğu: baktığı yolun kaldırımı yakın olabilir; başka yollar en az 4 m uzakta.
        for (const lx of [-um, 0, um]) {
          for (const lz of [-fore, 0, D * 0.5, D + 1.2]) {
            const px = fx + ux * lx + inx * lz, pz = fz + uz * lx + inz * lz;
            const hit = roads.nearest(px, pz, 34);
            if (!hit) continue;
            const ee = roads.edges[hit.edge];
            const cl = hit.d - ee.width * 0.5 - (ee.deck[hit.i] ? 0.6 : 0);
            clear = Math.min(clear, cl);
            if (cl < (hit.edge === e.id ? 1.2 : 4.0)) { ok = false; break; }
          }
          if (!ok) break;
        }
        if (!ok) continue;
        // Merkeze yakın, düz zemin ve bol yol boşluğu tercih edilir.
        const score = dc * 0.3 + (hi - lo) * 12 + Math.max(0, 6 - clear) * 6;
        if (score < bs) { bs = score; best = { x: fx, z: fz, yaw: Math.atan2(inx, inz) }; }
      }
    }
  }
  if (best) return best;
  // Yedek: seçilen kavşak kenarlarında kuru, düz ve diğerlerinden uzak bir yer.
  const picked2: number[] = [];
  {
    const nodes = roads.nodes;
    const cityNodes = nodes.filter((n) => Math.hypot(n.x - city.x, n.z - city.z) < city.radius).sort((a, b) => Math.hypot(a.x - city.x, a.z - city.z) - Math.hypot(b.x - city.x, b.z - city.z));
    for (const n of cityNodes) {
      if (picked2.length >= 8) break;
      if (n.edges.length < 2) continue;
      if (picked2.every((p) => Math.hypot(nodes[p].x - n.x, nodes[p].z - n.z) > 85)) picked2.push(n.id);
    }
  }
  for (const ni of picked2) {
    for (const along of [22, 34, 48, 14]) for (const side of [1, -1]) {
      const p = roadside(ni, along, side);
      if (!map.inBounds(p[0], p[1]) || map.isWater(p[0], p[1])) continue;
      if (roads.groundAt(p[0], p[1]) < 0.7) continue;
      if (avoid.some(([ax, az]) => Math.hypot(ax - p[0], az - p[1]) < 38)) continue;
      const hit = roads.nearest(p[0], p[1], 80);
      if (!hit) continue;
      const hx = hit.x - p[0], hz = hit.z - p[1], hl = Math.hypot(hx, hz) || 1;
      return { x: p[0], z: p[1], yaw: Math.atan2(-hx / hl, -hz / hl) };
    }
  }
  // Son çare: şehir merkezine yakın bir yol kenarı; yön en yakın yola göre verilir.
  const p = roadside(city.node, 24, 1);
  const hit = roads.nearest(p[0], p[1], 80);
  let yaw = Math.PI;
  if (hit) { const hx = hit.x - p[0], hz = hit.z - p[1], hl = Math.hypot(hx, hz) || 1; yaw = Math.atan2(-hx / hl, -hz / hl); }
  return { x: p[0], z: p[1], yaw };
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
  const start = roadside(startNode, 20, 1);
  const lale = roadside(startNode, 95, -1);
  const car = roadside(startNode, 60, 1);
  const yardNode = otherHub(['plain', 'lake'], 1);
  const safeNode = otherHub(['coast', 'lake', 'mountain'], 2);
  const yard = roadside(yardNode, 18, 1);
  const caseP = roadside(yardNode, 18, -1);
  const safe = roadside(safeNode, 22, 1);
  const motelSave = roadside(safeNode, 22, -1);
  const dockPt: [number, number] = coast ? [coast.x - coast.dz * 90, coast.z + coast.dx * 90] : [pier[0] + 60, pier[1] + 60];
  const dockLand = findCoast(dockPt[0], dockPt[1]);
  const dock = nearestLand(dockLand ? dockLand.x : dockPt[0], dockLand ? dockLand.z : dockPt[1]);
  // İşletme binaları (banka, kafe, restoran, berber, market): şehirde gerçek
  // binalar; her işletme için tek yer. Banka hedef plazası da bu kapıdır.
  const bankSite = findBizSite([start, lale, car, dock, yard, caseP, safe, motelSave, pier, at(1), at(2), at(3), at(4), at(5), at(6), at(7)]);
  bizSites.bank = bankSite;
  const bank: [number, number] = [bankSite.x, bankSite.z];
  // Soygun çantaları bankanın ön sahasında (yürünebilir, bina içinde değil).
  const bca = Math.cos(bankSite.yaw), bsa = Math.sin(bankSite.yaw);
  const bP = (lx: number, lz: number): [number, number] => [bankSite.x + lx * bca + lz * bsa, bankSite.z - lx * bsa + lz * bca];
  const bags: [number, number][] = [bP(-7.4, -4.3), bP(7.4, -4.3), bP(-3.8, -4.6), bP(3.8, -4.6)];
  const gas = findGas([start, bank, at(1), at(2), at(3), at(4), at(5), at(6), yard, safe, dock]);
  const used: [number, number][] = [start, lale, car, bank, gas, dock, yard, caseP, safe, motelSave, pier, at(1), at(2), at(3), at(4), at(5), at(6), at(7)];
  for (const id of ['cafe', 'restaurant', 'barber', 'market'] as const) {
    const site = findBizSite(used);
    bizSites[id] = site;
    used.push([site.x, site.z]);
  }
  const boats: [number, number][] = [];
  const lat: [number, number] = [-seaDir[1], seaDir[0]];
  for (const off of [0, 24, -24]) {
    for (let r = 14; r < 260; r += 6) {
      const bx = pier[0] + seaDir[0] * r + lat[0] * off, bz = pier[1] + seaDir[1] * r + lat[1] * off;
      if (map.isWater(bx, bz) && map.waterDepthAt(bx, bz) > 1.8 && map.inBounds(bx, bz)) { boats.push([bx, bz]); break; }
    }
  }
  while (boats.length < 3) boats.push([sg[0] + boats.length * 20, sg[1]]);
  return {
    gas,
    boats,
    boatYaw: Math.atan2(seaDir[0], seaDir[1]),
    start,
    lale,
    car,
    dock,
    yard,
    caseP,
    bank,
    bags,
    safe,
    hospital: at(1),
    police: at(2),
    gunshop: at(3),
    clothes: at(4),
    garage: at(5),
    motelSave,
    club: at(6),
    cafe: [bizSites.cafe.x, bizSites.cafe.z],
    restaurant: [bizSites.restaurant.x, bizSites.restaurant.z],
    barber: [bizSites.barber.x, bizSites.barber.z],
    market: [bizSites.market.x, bizSites.market.z],
    pier,
    seaGoal: sg,
  };
}

const cityList = roads.nodes.filter((n) => Math.hypot(n.x - roads.hubs[0].x, n.z - roads.hubs[0].z) < roads.hubs[0].radius && n.edges.length >= 2).map((n) => n.id);

export function cityRoadside(k: number, along = 14, side = 1): [number, number] {
  return roadside(cityList[((k % cityList.length) + cityList.length) % cityList.length], along, side);
}

export function hubRoadside(i: number, along = 16, side = 1): [number, number] {
  const hubs = roads.hubs;
  return roadside(hubs[((i % hubs.length) + hubs.length) % hubs.length].node, along, side);
}

export interface RaceMap { start: number; points: number[]; chase: number; convoy: number }

function computeRace(): RaceMap {
  const city = roads.hubs[0], nodes = roads.nodes;
  const dist = (n: { x: number; z: number }) => Math.hypot(n.x - city.x, n.z - city.z);
  const inner = nodes.filter((n) => dist(n) < city.radius && n.edges.length >= 2).sort((a, b) => dist(a) - dist(b));
  const start = (inner.find((n) => n.edges.length >= 3) ?? inner[0]).id;
  const ring = inner.filter((n) => dist(n) > city.radius * 0.4);
  const ang = (n: { x: number; z: number }) => Math.atan2(n.z - city.z, n.x - city.x);
  const pickAt = (a: number, used: number[]) => {
    let best = ring[0], bd = 1e9;
    for (const n of ring) {
      if (used.includes(n.id)) continue;
      const d = Math.abs(Math.atan2(Math.sin(ang(n) - a), Math.cos(ang(n) - a)));
      if (d < bd) { bd = d; best = n; }
    }
    return best.id;
  };
  const a0 = ang(nodes[start]) + 0.8;
  const used: number[] = [];
  const points: number[] = [];
  for (let k = 0; k < 5; k++) { const id = pickAt(a0 + (k * Math.PI * 2) / 5, used); used.push(id); points.push(id); }
  points.push(start);
  const chase = pickAt(a0 + Math.PI, used);
  const convoy = pickAt(a0 + Math.PI * 0.5, [...used, chase]);
  return { start, points, chase, convoy };
}

const locs = computeLocs();
/** İşletme binalarının yeri ve yönü (bina ön yüzü + yerel +z yoldan uzağa). */
export const BIZ = bizSites;
const reserved: UrbanSite[] = [];
for (const key of Object.keys(locs) as (keyof LocMap)[]) {
  const value = locs[key];
  if (typeof value === 'number' || key === 'seaGoal') continue;
  const v = value as unknown[];
  if (typeof v[0] !== 'number' || typeof v[1] !== 'number') continue;
  const bizKey = key === 'bank' || key === 'cafe' || key === 'restaurant' || key === 'barber' || key === 'market';
  reserved.push({ x: v[0], z: v[1], radius: key === 'gas' ? 23 : key === 'yard' || key === 'hospital' || key === 'police' ? 22 : bizKey ? 21 : 14 });
}
for (const [x, z] of locs.bags) reserved.push({ x, z, radius: 5 });
const parcels = planParcels(map, roads, reserved, WORLD_SEED);
export const WM = { map, roads, locs, race: computeRace(), parcels, buildings: makeBuildings(parcels, roads), RC };
