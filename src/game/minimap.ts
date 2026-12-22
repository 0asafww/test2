// Harita: keşif sisi, tam harita, waypoint/GPS rotası ve minimap çizimi.
// Game.ts'den çıkarıldı; Game metotları buradaki işlevlere ince sarmalayıcıyla devreder.
import type { Game } from './Game';
import * as THREE from 'three';
import { clamp, inBounds, groundHeight, VENUES, INT, CAFE } from './physics';
import { WM, hubNameOf } from './worldmap';
import { MAP_HALF, MAP_N, Surface, SEA_LEVEL } from './mapgen';
import { RC, DECK } from './roadnet';
import { ROADS } from './roadgraph';
import { NEIGHBOURS, whereAt } from './npcdata';
import { emitHud } from './hudstate';

export const DISC_KEY = 'neoncoast_disc_v2';
const MIN = -MAP_HALF;
export const REGIONS: [string, number, number][] = WM.roads.hubs.map((h, i) => [hubNameOf(i).toUpperCase(), h.x, h.z]);
export const PLACE_LABEL: Record<string, string> = {
  gun: 'Silah Mağazası', clothes: 'Moda Butik', home: 'Evin', hospital: 'Devlet Hastanesi', bank: 'Neon Bank',
  restaurant: 'Ristorante Costa', market: 'Neon Market', barber: 'Berber Salih', gym: 'Iron Coast Gym',
  cafe: 'Café Luna', arcade: 'Neon Arcade', police: 'Neon Karakol', club: 'Neon Club',
};
export const VENUE_NAME: Record<string, string> = {
  gun: 'SİLAH DÜKKÂNI', clothes: 'MODA BUTİK', home: 'EV', hospital: 'HASTANE', bank: 'NEON BANK',
  restaurant: 'RESTORAN', market: 'MARKET', barber: 'BERBER', gym: 'SPOR SALONU', police: 'KARAKOL', club: 'NEON CLUB',
};

export function cellOf(gm: Game, x: number, z: number) { void gm; return Math.floor((x - MIN + 200) / 50) + 100 * Math.floor((z - MIN + 200) / 50); }
export function isDisc(gm: Game, x: number, z: number) { return gm.disc.has(cellOf(gm, x, z)); }
export function loadDisc(gm: Game) { try { const r = localStorage.getItem(DISC_KEY); if (r) (JSON.parse(r) as number[]).forEach((n) => gm.disc.add(n)); } catch { /* */ } }
export function updateDisc(gm: Game, dt: number) {
  gm.discT -= dt; if (gm.discT > 0) return; gm.discT = 0.5;
  const R = 110, px = gm.targetPos.x, pz = gm.targetPos.z; let add = false;
  for (let dx = -R; dx <= R; dx += 40) for (let dz = -R; dz <= R; dz += 40) if (dx * dx + dz * dz <= R * R) { const k = cellOf(gm, px + dx, pz + dz); if (!gm.disc.has(k)) { gm.disc.add(k); add = true; } }
  gm.discSaveT += add ? 1 : 0;
  if (add && gm.discSaveT > 6) { gm.discSaveT = 0; try { localStorage.setItem(DISC_KEY, JSON.stringify([...gm.disc])); } catch { /* */ } }
}
export interface MapGroup { k: string; label: string; color: string; icon: string }
export const MAP_GROUPS: MapGroup[] = [
  { k: 'police', label: 'Polis', color: '#3f8cff', icon: '★' },
  { k: 'fire', label: 'İtfaiye', color: '#ff5a3a', icon: '▲' },
  { k: 'health', label: 'Hastane', color: '#ff4d6d', icon: '✚' },
  { k: 'bank', label: 'Banka ve devlet', color: '#2ecc71', icon: '$' },
  { k: 'shop', label: 'Mağaza ve yemek', color: '#ffb02e', icon: '▣' },
  { k: 'transport', label: 'Ulaşım ve araç', color: '#27c5e6', icon: '⚙' },
  { k: 'fun', label: 'Eğlence ve spor', color: '#b45cff', icon: '♪' },
  { k: 'mission', label: 'Aktivite', color: '#ffd23f', icon: '►' },
  { k: 'home', label: 'Evler', color: '#e8eaf0', icon: '⌂' },
  { k: 'pins', label: 'Pinler', color: '#c77dff', icon: '●' },
];
const GROUP_OF: [RegExp, string][] = [
  [/^(police)/, 'police'], [/^(firestation|fire)/, 'fire'], [/^(hospital)/, 'health'],
  [/^(bank|cityhall)/, 'bank'], [/^(market|mall|clothes|gun|barber|pizzeria|restaurant|cafe_|clothes_|gun_)/, 'shop'],
  [/^(busstation|tow|garage)/, 'transport'], [/^(club|gym|school|arcade|cafe)/, 'fun'],
  [/^(courier|race|vigilante)$/, 'mission'], [/^(ev\d|realtor|home)/, 'home'],
];
export function spotCat(gm: Game, id: string): string { void gm; for (const [re, k] of GROUP_OF) if (re.test(id)) return k; return 'shop'; }
export function groupOf(k: string): MapGroup { return MAP_GROUPS.find((g) => g.k === k) ?? MAP_GROUPS[4]; }
export function mapToggleFilter(gm: Game, k: string) { gm.mapFilter[k] = !gm.mapFilter[k]; }
export function mapAddPin(gm: Game) { if (gm.pins.length >= 8) gm.pins.shift(); gm.pins.push([gm.mapView.x, gm.mapView.z]); gm.toast('Pin eklendi (dokunup silebilirsin)'); }
const lastOut = { x: 0, z: 0, set: false };
export function toggleMap(gm: Game, open = !gm.mapOpen) {
  if (gm.mode !== 'playing' || gm.paused || gm.shop || gm.pl.dead) return;
  if (open) { gm.phoneOpen = false; const at = gm.world.indoor && lastOut.set ? lastOut : gm.targetPos; gm.mapView.x = at.x; gm.mapView.z = at.z; gm.mapView.z0 = 1.2; try { document.exitPointerLock(); } catch { /* */ } gm.keys.clear(); gm.mouse.clear(); }
  else gm.requestLock();
  gm.mapOpen = open; emitHud(gm, true);
}
export function mapCenterOnMission(gm: Game) { const m = gm.markers[0]; if (m) { gm.mapView.x = m[0]; gm.mapView.z = m[1]; } }
export function mapCenterOnPlayer(gm: Game) { gm.mapView.x = gm.targetPos.x; gm.mapView.z = gm.targetPos.z; }
export function mapPan(gm: Game, dxPx: number, dyPx: number) { gm.mapView.x -= dxPx / gm.mapView.z0; gm.mapView.z -= dyPx / gm.mapView.z0; }
export function mapZoom(gm: Game, f: number, c: HTMLCanvasElement) {
  const min = Math.min(c.width / gm.mapCanvas.width, c.height / gm.mapCanvas.height) * gm.mapS * gm.mapR * 0.95;
  gm.mapView.z0 = clamp(gm.mapView.z0 * f, min, 4);
}
export function mapTap(gm: Game, px: number, py: number, c: HTMLCanvasElement) {
  const v = gm.mapView; const wx = v.x + (px - c.width / 2) / v.z0, wz = v.z + (py - c.height / 2) / v.z0;
  const hit = gm.pins.findIndex((q) => Math.hypot(q[0] - wx, q[1] - wz) * v.z0 < 24); if (hit >= 0) { gm.pins.splice(hit, 1); gm.toast('Pin silindi'); return; }
  if (!inBounds(wx, wz)) { gm.toast('Buraya waypoint konamaz'); return; }
  gm.waypoint = [wx, wz]; gm.gpsT = 0; updateGps(gm, 0); gm.toast('Waypoint konuldu'); emitHud(gm, true);
}
export function clearWaypoint(gm: Game) { gm.waypoint = null; gm.gpsT = 0; gm.gpsRoute = null; gm.gpsSummary = null; emitHud(gm, true); }
/** Haritadan/telefondan waypoint koy (geçersiz noktayı reddeder). */
export function setWaypoint(gm: Game, x: number, z: number): boolean {
  if (!inBounds(x, z)) { gm.toast('Buraya waypoint konamaz'); return false; }
  gm.waypoint = [x, z]; gm.gpsT = 0; updateGps(gm, 0); gm.toast('Waypoint konuldu'); emitHud(gm, true);
  return true;
}
/** Telefon rehberi: sakinlerin saatlik programına göre nerede olduğu. */
export function peopleNearby(gm: Game) {
  return NEIGHBOURS.map((n) => {
    const w = whereAt(n, gm.hour);
    return { name: n.name, label: w.label, dist: Math.round(Math.hypot(w.x - gm.pl.x, w.z - gm.pl.z)), x: Math.round(w.x), z: Math.round(w.z) };
  }).sort((a, b) => a.dist - b.dist);
}
/** Telefon "Mekanlar": kapısı olan iş yerleri, mesafeye göre sıralı. */
export function placesNearby(gm: Game) {
  const out: { name: string; dist: number; x: number; z: number }[] = [];
  for (const id of Object.keys(PLACE_LABEL)) {
    const sp = gm.spotById(id);
    if (!sp) continue;
    out.push({ name: PLACE_LABEL[id], dist: Math.round(Math.hypot(sp.x - gm.pl.x, sp.z - gm.pl.z)), x: Math.round(sp.x), z: Math.round(sp.z) });
  }
  return out.sort((a, b) => a.dist - b.dist);
}
export function gpsTarget(gm: Game): [number, number] | null { return gm.waypoint ?? gm.markers[0] ?? null; }
export function drawRoute(gm: Game, g: CanvasRenderingContext2D, pts: [number, number][], tr: (x: number, z: number) => [number, number], w: number) {
  void gm;
  g.lineJoin = 'round'; g.lineCap = 'round';
  for (const [col, lw] of [['#14151a', w + 3], ['#ffa51f', w]] as const) {
    g.strokeStyle = col; g.lineWidth = lw; g.beginPath();
    pts.forEach(([rx, rz], i) => { const [x, y] = tr(rx, rz); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
  }
}
export function pin(gm: Game, g: CanvasRenderingContext2D, x: number, y: number, col: string, r: number) {
  void gm;
  g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y - r * 1.4, r, Math.PI * 0.8, Math.PI * 0.2); g.lineTo(x, y); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y - r * 1.4, r * 0.38, 0, 7); g.fill();
}
export function marker(g: CanvasRenderingContext2D, x: number, y: number, r: number, group: MapGroup, glyph: string, known: boolean) {
  const diamond = group.k === 'mission' || group.k === 'police' || group.k === 'fire' || group.k === 'transport';
  g.save();
  g.translate(x, y);
  g.fillStyle = known ? group.color : '#4a4d58';
  g.strokeStyle = '#0b0c10'; g.lineWidth = Math.max(1.2, r * 0.28);
  g.beginPath();
  if (diamond) { g.moveTo(0, -r * 1.3); g.lineTo(r * 1.3, 0); g.lineTo(0, r * 1.3); g.lineTo(-r * 1.3, 0); g.closePath(); }
  else g.arc(0, 0, r, 0, Math.PI * 2);
  g.fill(); g.stroke();
  g.fillStyle = known && group.k !== 'home' && group.k !== 'mission' ? '#fff' : '#14151a';
  g.font = `700 ${Math.round(r * 1.25)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(known ? glyph : '?', 0, r * 0.08);
  g.restore();
}
export function playerArrow(g: CanvasRenderingContext2D, r: number) {
  g.fillStyle = '#ffa51f'; g.strokeStyle = '#14151a'; g.lineWidth = Math.max(1.5, r * 0.22);
  g.beginPath(); g.moveTo(0, -r); g.lineTo(r * 0.72, r * 0.8); g.lineTo(0, r * 0.38); g.lineTo(-r * 0.72, r * 0.8); g.closePath(); g.fill(); g.stroke();
}
export function drawFullMap(gm: Game, c: HTMLCanvasElement) {
  const g = c.getContext('2d'); if (!g) return; const W = c.width, H = c.height, v = gm.mapView;
  g.fillStyle = MAP_BG; g.fillRect(0, 0, W, H);
  const ox = MIN - 60, oz = MIN, s = gm.mapS;
  g.save(); g.translate(W / 2, H / 2); g.scale(v.z0 / s, v.z0 / s); g.translate(-(v.x - ox) * s, -(v.z - oz) * s);
  g.imageSmoothingEnabled = true; g.drawImage(gm.mapCanvas, 0, 0, gm.mapCanvas.width / gm.mapR, gm.mapCanvas.height / gm.mapR); g.restore();
  const tr = (x: number, z: number): [number, number] => [W / 2 + (x - v.x) * v.z0, H / 2 + (z - v.z) * v.z0];
  const dpr = Math.max(1, W / Math.max(1, c.clientWidth));
  // keşif sisi: gezilmemiş 50 m'lik hücreler. Hücre hücre blur pahalı:
  // katman bir kez üretilir (keşif değişince), sonra tek drawImage çizilir.
  if (!gm.fogCanvas || gm.fogCount !== gm.disc.size) {
    gm.fogCount = gm.disc.size;
    const fc = gm.fogCanvas ?? (gm.fogCanvas = document.createElement('canvas'));
    fc.width = 53; fc.height = 53;
    const fg = fc.getContext('2d')!;
    fg.clearRect(0, 0, 53, 53);
    fg.fillStyle = '#000';
    for (let cx2 = 0; cx2 <= 52; cx2++) for (let cz2 = 0; cz2 <= 52; cz2++) {
      if (gm.disc.has(cx2 + 100 * cz2)) continue;
      fg.fillRect(cx2, cz2, 1, 1);
    }
  }
  g.save();
  g.translate(W / 2, H / 2); g.scale(v.z0 / s, v.z0 / s); g.translate(-(v.x - ox) * s, -(v.z - oz) * s);
  try { g.filter = `blur(${Math.round(9 * v.z0)}px)`; } catch { /* */ }
  g.globalAlpha = 0.5;
  g.drawImage(gm.fogCanvas, MIN - 200, MIN - 200, 53 * 50, 53 * 50);
  g.restore();
  // bölge isimleri
  if (v.z0 < 2.4) { g.font = `700 ${13 * dpr}px Rajdhani, sans-serif`; g.textAlign = 'center'; g.fillStyle = 'rgba(215,220,232,0.4)'; for (const [n, rx, rz] of REGIONS) { const [x, y] = tr(rx, rz); g.fillText(n.split('').join(' '), x, y); } }
  if (gm.gpsRoute && gm.gpsRoute.length > 1) drawRoute(gm, g, gm.gpsRoute, tr, 5 * dpr);
  for (const sp of gm.spots) {
    const k = spotCat(gm, sp.id);
    if (!gm.mapFilter[k]) continue;
    const [x, y] = tr(sp.x, sp.z); if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
    const known = isDisc(gm, sp.x, sp.z);
    const small = k === 'home';
    marker(g, x, y, (small ? 6 : 9) * dpr, groupOf(k), sp.icon, known);
    if (known && v.z0 >= 1.5) {
      g.font = `600 ${11 * dpr}px Rajdhani, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
      g.fillStyle = '#e8eaf0'; g.strokeStyle = 'rgba(8,9,12,0.9)'; g.lineWidth = 3 * dpr;
      const lb = sp.label.split(/[·\[]/)[0].trim();
      g.strokeText(lb, x, y + 22 * dpr); g.fillText(lb, x, y + 22 * dpr);
    }
  }
  if (gm.mapFilter.pins) for (const q of gm.pins) { const [x, y] = tr(q[0], q[1]); pin(gm, g, x, y, '#8e44ad', 8 * dpr); }
  for (const m of gm.markers) { const [x, y] = tr(m[0], m[1]); pin(gm, g, x, y, '#ffb300', 9 * dpr); }
  if (gm.waypoint) { const [x, y] = tr(gm.waypoint[0], gm.waypoint[1]); pin(gm, g, x, y, '#ea4335', 10 * dpr); }
  const me = gm.world.indoor && lastOut.set ? lastOut : gm.targetPos;
  const [px, py] = tr(me.x, me.z);
  g.save(); g.translate(px, py); g.rotate(-gm.pl.yaw + Math.PI);
  playerArrow(g, 13 * dpr);
  g.restore();
}
const SURF_COL: Record<number, [number, number, number]> = {
  [Surface.Sand]: [44, 42, 38], [Surface.Rock]: [40, 41, 46], [Surface.Grass]: [30, 32, 36], [Surface.Forest]: [25, 29, 29], [Surface.Alpine]: [52, 55, 62],
};
export const MAP_BG = '#08090c';
export function buildMapCanvas(gm: Game) {
  const R = gm.mapR, s = gm.mapS * R, c = gm.mapCanvas, g = c.getContext('2d')!;
  const ox = MIN - 60, oz = MIN;
  const X = (x: number) => (x - ox) * s, Z = (z: number) => (z - oz) * s;
  const map = WM.map, n = (MAP_N - 1) * 2 + 1, half = map.half, cell = (2 * half) / (n - 1);
  const sea = g.createLinearGradient(0, 0, c.width, 0); sea.addColorStop(0, '#07080b'); sea.addColorStop(0.5, '#0a0b0f'); sea.addColorStop(1, '#07080b');
  g.fillStyle = sea; g.fillRect(0, 0, c.width, c.height);
  const tex = document.createElement('canvas'); tex.width = n; tex.height = n;
  const tg = tex.getContext('2d')!, img = tg.createImageData(n, n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = -half + i * cell, z = -half + j * cell, k = (j * n + i) * 4;
    let r: number, gg: number, b: number;
    if (map.isWater(x, z)) {
      const d = Math.min(1, map.waterDepthAt(x, z) / 14), lake = map.waterLevelAt(x, z) > SEA_LEVEL + 0.5;
      r = lake ? 12 - d * 4 : 9 - d * 3; gg = lake ? 14 - d * 4 : 10 - d * 3; b = lake ? 20 - d * 5 : 14 - d * 4;
    } else {
      const col = SURF_COL[map.surfaceAt(x, z)] ?? SURF_COL[Surface.Grass];
      const sh = 1 + (map.heightAt(x - cell, z - cell) - map.heightAt(x + cell, z + cell)) * 0.03 + map.heightAt(x, z) * 0.0016;
      const f = Math.max(0.55, Math.min(1.9, sh));
      r = col[0] * f; gg = col[1] * f; b = col[2] * f;
    }
    img.data[k] = r; img.data[k + 1] = gg; img.data[k + 2] = b; img.data[k + 3] = 255;
  }
  tg.putImageData(img, 0, 0);
  g.imageSmoothingEnabled = true;
  g.drawImage(tex, X(-half - cell / 2), Z(-half - cell / 2), (n * cell) * s, (n * cell) * s);
  g.lineCap = 'round'; g.lineJoin = 'round';
  const curve = (pts: [number, number][]) => {
    g.moveTo(X(pts[0][0]), Z(pts[0][1]));
    for (let i = 1; i < pts.length - 1; i++) g.quadraticCurveTo(X(pts[i][0]), Z(pts[i][1]), X((pts[i][0] + pts[i + 1][0]) / 2), Z((pts[i][1] + pts[i + 1][1]) / 2));
    const last = pts[pts.length - 1];
    g.lineTo(X(last[0]), Z(last[1]));
  };
  const stroke = (col: string, w: number, filter: (cls: number, deck: number) => boolean) => {
    g.strokeStyle = col; g.lineWidth = w * s;
    for (const e of WM.roads.edges) {
      g.beginPath();
      let run: [number, number][] = [];
      for (let i = 0; i <= e.xs.length; i++) {
        if (i < e.xs.length && filter(e.cls, e.deck[i])) { run.push([e.xs[i], e.zs[i]]); continue; }
        if (run.length > 1) curve(run);
        run = [];
      }
      g.stroke();
    }
  };
  const corners = (col: string, grow: number, widths: Record<number, number>) => {
    g.fillStyle = col;
    for (const n of WM.roads.nodes) {
      if (n.edges.length < 2) continue;
      const arms = n.edges.map((id) => {
        const e = WM.roads.edges[id], fromA = e.a === n.id, last = e.xs.length - 1;
        let j = fromA ? 0 : last;
        const dirj = fromA ? 1 : -1;
        while (j + dirj >= 0 && j + dirj <= last && Math.hypot(e.xs[j] - n.x, e.zs[j] - n.z) < 14) j += dirj;
        const a2 = Math.atan2(e.zs[j] - n.z, e.xs[j] - n.x);
        return { a: a2, h: widths[e.cls] / 2 + grow };
      }).sort((p, q) => p.a - q.a);
      for (let k = 0; k < arms.length; k++) {
        const p = arms[k], q = arms[(k + 1) % arms.length];
        let gap = q.a - p.a;
        if (gap <= 0) gap += Math.PI * 2;
        if (gap < 0.5 || gap > Math.PI - 0.15) continue;
        const ux = Math.cos(p.a), uz = Math.sin(p.a), vx = Math.cos(q.a), vz = Math.sin(q.a);
        const sn = Math.sin(gap);
        const alongP = (q.h + p.h * Math.cos(gap)) / sn, alongQ = (p.h + q.h * Math.cos(gap)) / sn;
        const cx = n.x + ux * alongP - uz * p.h, cz = n.z + uz * alongP + ux * p.h;
        const r = 9;
        g.beginPath();
        g.moveTo(X(n.x), Z(n.z));
        g.lineTo(X(cx + ux * r), Z(cz + uz * r));
        g.quadraticCurveTo(X(cx), Z(cz), X(n.x + vx * (alongQ + r) + vz * q.h), Z(n.z + vz * (alongQ + r) - vx * q.h));
        g.closePath();
        g.fill();
      }
    }
  };
  g.fillStyle = '#2a2c34'; g.strokeStyle = '#363944'; g.lineWidth = 0.6 * s;
  for (const bd of WM.buildings) {
    const t = bd.parcel.tangent, nn = bd.parcel.inward, hw = bd.w / 2, hd = bd.d / 2;
    g.beginPath();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([u, v], i) => {
      const px = bd.x + t.x * u * hw + nn.x * v * hd, pz = bd.z + t.z * u * hw + nn.z * v * hd;
      if (i) g.lineTo(X(px), Z(pz)); else g.moveTo(X(px), Z(pz));
    });
    g.closePath(); g.fill(); g.stroke();
  }
  const W: Record<number, number> = { [RC.Highway]: 14, [RC.Arterial]: 11, [RC.Street]: 8 };
  for (const cls of [RC.Street, RC.Arterial, RC.Highway]) stroke('#0b0c10', W[cls] + 4, (k) => k === cls);
  corners('#0b0c10', 2, W);
  const ROAD_COL: Record<number, string> = { [RC.Highway]: '#b4b7c2', [RC.Arterial]: '#8e919c', [RC.Street]: '#6a6d78' };
  corners(ROAD_COL[RC.Street], 0, W);
  for (const cls of [RC.Street, RC.Arterial, RC.Highway]) stroke(ROAD_COL[cls], W[cls], (k) => k === cls);
  stroke('#0b0c10', 8, (_k, d) => d === DECK.Bridge);
  stroke('#d5d8e2', 4.4, (_k, d) => d === DECK.Bridge);
  g.fillStyle = 'rgba(205,210,222,0.34)'; g.font = `bold ${14 * s}px Rajdhani, sans-serif`; g.textAlign = 'center';
  WM.roads.hubs.forEach((h, i) => g.fillText(hubNameOf(i).toUpperCase().split('').join(' '), X(h.x), Z(h.z - h.radius * 0.7)));
  gm.miniCanvas = c;
}
export function toMini(gm: Game, x: number, z: number, cx: number, cy: number, zoom: number, th: number): [number, number] {
  const dx = (x - gm.targetPos.x) * gm.mapS * zoom, dz = (z - gm.targetPos.z) * gm.mapS * zoom;
  return [cx + dx * Math.cos(th) - dz * Math.sin(th), cy + dx * Math.sin(th) + dz * Math.cos(th)];
}
/** GPS: aktif görev işaretine ortak yol grafiğinden rota (1 sn'de bir; işaret değişince yenilenir). */
export function updateGps(gm: Game, dtS: number) {
  gm.gpsT -= dtS; const m = gpsTarget(gm);
  if (!m || gm.mode !== 'playing') { gm.gpsRoute = null; gm.gpsKey = ''; gm.gpsSummary = null; return; }
  const key = m[0].toFixed(0) + ',' + m[1].toFixed(0);
  if (gm.gpsT > 0 && key === gm.gpsKey) return;
  gm.gpsT = 1; gm.gpsKey = key;
  const from = gm.world.indoor && lastOut.set ? lastOut : gm.targetPos;
  const d = Math.hypot(m[0] - from.x, m[1] - from.z);
  if (gm.waypoint && d < 12) { gm.waypoint = null; gm.toast('Waypoint\'e ulaştın'); gm.gpsRoute = null; gm.gpsSummary = null; return; }
  gm.gpsRoute = d < 45 ? null : ROADS.route(from.x, from.z, m[0], m[1]);
  if (!gm.gpsRoute) { gm.gpsSummary = null; return; }
  let len = 0; for (let i = 1; i < gm.gpsRoute.length; i++) len += Math.hypot(gm.gpsRoute[i][0] - gm.gpsRoute[i - 1][0], gm.gpsRoute[i][1] - gm.gpsRoute[i - 1][1]);
  const v = gm.inCar ? 16 : 5.5; gm.gpsSummary = { dist: Math.round(len), eta: Math.max(1, Math.round(len / v / 60)), wp: !!gm.waypoint };
}
/** İç mekan minimap: oda planı, noktalar, oyuncu oku (dönmez). */
export function drawRoomMap(gm: Game, g: CanvasRenderingContext2D, W: number, H: number) {
  const px = gm.pl.x, pz = gm.pl.z;
  let room: { x: number; z: number; hx: number; hz: number; name: string } | null = null;
  if (Math.abs(px - INT.x) < INT.hx + 2 && Math.abs(pz - INT.z) < INT.hz + 2) room = { ...INT, name: 'ARCADE' };
  else if (Math.abs(px - CAFE.x) < CAFE.hx + 2 && Math.abs(pz - CAFE.z) < CAFE.hz + 2) room = { ...CAFE, name: 'CAFÉ LUNA' };
  else for (const [k, v] of Object.entries(VENUES)) if (Math.abs(px - v.x) < v.hx + 2 && Math.abs(pz - v.z) < v.hz + 2) room = { x: v.x, z: v.z, hx: v.hx, hz: v.hz, name: VENUE_NAME[k] ?? k.toUpperCase() };
  g.clearRect(0, 0, W, H); g.fillStyle = '#1b2230'; g.fillRect(0, 0, W, H);
  if (!room) return;
  const sc = Math.min((W - 24) / (room.hx * 2), (H - 30) / (room.hz * 2)), X = (x: number) => W / 2 + (x - room!.x) * sc, Z = (z: number) => H / 2 + 6 + (z - room!.z) * sc;
  g.fillStyle = '#e9e5da'; g.fillRect(X(room.x - room.hx), Z(room.z - room.hz), room.hx * 2 * sc, room.hz * 2 * sc);
  g.strokeStyle = '#5d6678'; g.lineWidth = 3; g.strokeRect(X(room.x - room.hx), Z(room.z - room.hz), room.hx * 2 * sc, room.hz * 2 * sc);
  for (const sp of gm.spots) { if (Math.abs(sp.x - room.x) > room.hx || Math.abs(sp.z - room.z) > room.hz) continue; g.fillStyle = sp.color; g.strokeStyle = '#000'; g.lineWidth = 1.2; g.beginPath(); g.arc(X(sp.x), Z(sp.z), 4, 0, 7); g.fill(); g.stroke(); }
  g.font = '700 10px Rajdhani, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#9aa7c0'; g.fillText(room.name, W / 2, 11);
  g.save(); g.translate(X(px), Z(pz)); g.rotate(-gm.pl.yaw + Math.PI); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill(); g.stroke(); g.restore();
}
let miniTick = 0;
export function drawMinimap(gm: Game) {
  // Her karede 2000²'lik haritayı yeniden ölçekleyip çizmek pahalı: 30 fps'e indir.
  if ((miniTick++ & 1) === 1) return;
  const el = gm.getMini();
  if (!el) return;
  if (el !== gm.miniEl) { gm.miniEl = el; gm.mapCtx = el.getContext('2d'); }
  const g = gm.mapCtx;
  if (!g) return;
  const W = el.width, H = el.height, cx = W / 2, cy = H / 2;
  if (gm.world.indoor) { drawRoomMap(gm, g, W, H); return; }
  lastOut.x = gm.targetPos.x; lastOut.z = gm.targetPos.z; lastOut.set = true;
  const out = (x: number, y: number, k: number) => x < k || y < k || x > W - k || y > H - k;
  const car = gm.inCar;
  const speed = car ? Math.hypot(car.vx, car.vz) : 0;
  const zoom = 1.5 - clamp(speed / 60, 0, 0.55);
  const th = gm.camYaw + Math.PI;
  g.clearRect(0, 0, W, H);
  g.save();
  g.beginPath(); g.rect(0, 0, W, H); g.clip();
  g.fillStyle = MAP_BG; g.fillRect(0, 0, W, H);
  g.translate(cx, cy); g.rotate(th); g.scale(zoom, zoom);
  g.translate(-(gm.targetPos.x - (MIN - 60)) * gm.mapS, -(gm.targetPos.z - MIN) * gm.mapS);
  g.drawImage(gm.miniCanvas, 0, 0, gm.mapCanvas.width / gm.mapR, gm.mapCanvas.height / gm.mapR);
  g.restore();
  g.save();
  g.beginPath(); g.rect(0, 0, W, H); g.clip();
  // mavi ışık: polis
  const blink = Math.floor(gm.time * 4) % 2;
  for (const c of gm.cars) {
    if (!c.police || c.dead || c.driver === 'player' || gm.stars === 0) continue;
    const [x, y] = toMini(gm, c.x, c.z, cx, cy, zoom, th);
    g.fillStyle = blink ? '#ff3040' : '#3060ff'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill();
  }
  for (const p of gm.peds) {
    if (p.state === 'dead') continue;
    if (p.kind === 'cop' && gm.stars > 0) { const [x, y] = toMini(gm, p.x, p.z, cx, cy, zoom, th); g.fillStyle = blink ? '#ff3040' : '#3060ff'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    else if (p.kind === 'gang' && p.state === 'attack') { const [x, y] = toMini(gm, p.x, p.z, cx, cy, zoom, th); g.fillStyle = '#ff2030'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
  }
  for (const p of gm.pickups) {
    if (p.kind === 'cash') continue;
    const [x, y] = toMini(gm, p.x, p.z, cx, cy, zoom, th);
    if (out(x, y, 4)) continue;
    g.fillStyle = p.kind === 'health' ? '#ff5a6a' : p.kind === 'armor' ? '#4a90ff' : p.kind === 'weapon' ? '#ffffff' : p.kind === 'ammo' ? '#d8b040' : '#ffd23f';
    g.fillRect(x - 2.5, y - 2.5, 5, 5);
  }
  for (const sp of gm.spots) {
    const k = spotCat(gm, sp.id);
    if (!gm.mapFilter[k]) continue;
    const [x, y] = toMini(gm, sp.x, sp.z, cx, cy, zoom, th);
    if (out(x, y, 7)) continue;
    marker(g, x, y, k === 'home' ? 4 : 6.5, groupOf(k), sp.icon, true);
  }
  g.restore();
  // GPS rotası (Google tarzı: beyaz çerçeveli mavi çizgi)
  if (gm.gpsRoute && gm.gpsRoute.length > 1) { g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip(); drawRoute(gm, g, gm.gpsRoute, (x, z) => toMini(gm, x, z, cx, cy, zoom, th), 3.5); g.restore(); }
  if (gm.waypoint) {
    const [x, y] = toMini(gm, gm.waypoint[0], gm.waypoint[1], cx, cy, zoom, th);
    if (!out(x, y, 6)) pin(gm, g, x, y, '#ea4335', 6);
    // hedef oku: waypoint ekran dışındaysa kenarda yön gösterir
    const dx = x - cx, dy = y - cy;
    if (out(x, y, 12) && (dx || dy)) {
      const sc = Math.min((cx - 14) / Math.abs(dx || 1e-6), (cy - 14) / Math.abs(dy || 1e-6));
      g.save(); g.translate(cx + dx * sc, cy + dy * sc); g.rotate(Math.atan2(dy, dx) + Math.PI / 2);
      g.fillStyle = '#ffd23f'; g.strokeStyle = '#000'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(0, -10); g.lineTo(7, 7); g.lineTo(0, 3.5); g.lineTo(-7, 7); g.closePath(); g.fill(); g.stroke();
      g.restore();
    }
  }
  // görev işaretleri
  for (const [mx, mz] of gm.markers) {
    let [x, y] = toMini(gm, mx, mz, cx, cy, zoom, th);
    const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
    const edge = out(x, y, 8);
    if (edge) { const sc = Math.min((cx - 8) / Math.abs(dx || 1e-6), (cy - 8) / Math.abs(dy || 1e-6)); x = cx + dx * sc; y = cy + dy * sc; }
    g.fillStyle = '#ffd23f'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); if (edge) { g.moveTo(x + (dx / d) * 6, y + (dy / d) * 6); g.lineTo(x - (dy / d) * 5 - (dx / d) * 4, y + (dx / d) * 5 - (dy / d) * 4); g.lineTo(x + (dy / d) * 5 - (dx / d) * 4, y - (dx / d) * 5 - (dy / d) * 4); g.closePath(); }
    else g.arc(x, y, 6, 0, 7);
    g.fill(); g.stroke();
  }
  // oyuncu oku
  const yaw = gm.pl.yaw;
  const dirX = Math.sin(yaw) * Math.cos(th) - Math.cos(yaw) * Math.sin(th), dirY = Math.sin(yaw) * Math.sin(th) + Math.cos(yaw) * Math.cos(th);
  g.save(); g.translate(cx, cy); g.rotate(Math.atan2(dirY, dirX) + Math.PI / 2);
  playerArrow(g, 10);
  g.restore();
}
// sahneye eklenen işaret ışınlarını güncelle (her kare)
export function updateBeams(gm: Game) {
  // Işın yükseklikleri Game.ts'teki MARK_BEAM_H / WP_BEAM_H ile aynı: 18 m ve 26 m.
  if (gm.waypoint) {
    const [wx, wz] = gm.waypoint; gm.wpBeam.visible = true;
    gm.wpBeam.position.set(wx, groundHeight(wx, wz) + 13, wz);
    const w = 1 + Math.sin(gm.time * 3 + 1) * 0.07; gm.wpBeam.scale.set(w, 1, w);
    const um = (gm.wpBeam.material as THREE.ShaderMaterial).uniforms; if (um?.uTime) um.uTime.value = gm.time;
  } else gm.wpBeam.visible = false;
  gm.beams.forEach((b, i) => {
    const m = gm.markers[i];
    if (!m || Math.hypot(m[0] - gm.pl.x, m[1] - gm.pl.z) > 650) { b.visible = false; return; }
    b.visible = true; b.position.set(m[0], groundHeight(m[0], m[1]) + 9, m[1]);
    const s = 1 + Math.sin(gm.time * 3 + i) * 0.07; b.scale.set(s, 1, s);
    const um = (b.material as THREE.ShaderMaterial).uniforms; if (um?.uTime) um.uTime.value = gm.time;
  });
}
