// Harita: keşif sisi, tam harita, waypoint/GPS rotası ve minimap çizimi.
// Game.ts'den çıkarıldı; Game metotları buradaki işlevlere ince sarmalayıcıyla devreder.
import type { Game } from './Game';
import { clamp, inBounds, ISLAND, CITY_HALF, P, NB, roadC, VENUES, INT, CAFE } from './physics';
import { COASTAL_HILLS, COASTAL_ROAD_SAMPLES } from './coastaldistrict';
import { ROADS } from './roadgraph';
import { NEIGHBOURS, whereAt } from './npcdata';
import { emitHud } from './hudstate';

export const DISC_KEY = 'neoncoast_disc_v1';
export const REGIONS: [string, number, number][] = [['MERKEZ', 0, 0], ['SANAYİ', -250, 250], ['SAHİL', -352, -90], ['KUZEY MAHALLE', 0, -270], ['DOĞU MAHALLE', 250, -60], ['GÜNEY MAHALLE', 90, 270], ['BANLİYÖ', 385, 80], ['LİMAN', -455, -100]];
export const PLACE_LABEL: Record<string, string> = {
  gun: 'Silah Mağazası', clothes: 'Moda Butik', home: 'Evin', hospital: 'Devlet Hastanesi', bank: 'Neon Bank',
  restaurant: 'Ristorante Costa', market: 'Neon Market', barber: 'Berber Salih', gym: 'Iron Coast Gym',
  cafe: 'Café Luna', arcade: 'Neon Arcade', police: 'Neon Karakol', club: 'Neon Club',
};
export const VENUE_NAME: Record<string, string> = {
  gun: 'SİLAH DÜKKÂNI', clothes: 'MODA BUTİK', home: 'EV', hospital: 'HASTANE', bank: 'NEON BANK',
  restaurant: 'RESTORAN', market: 'MARKET', barber: 'BERBER', gym: 'SPOR SALONU', police: 'KARAKOL', club: 'NEON CLUB',
};

export function cellOf(gm: Game, x: number, z: number) { void gm; return Math.floor((x - ISLAND.minX + 200) / 50) + 100 * Math.floor((z - ISLAND.minZ + 200) / 50); }
export function isDisc(gm: Game, x: number, z: number) { return gm.disc.has(cellOf(gm, x, z)); }
export function loadDisc(gm: Game) { try { const r = localStorage.getItem(DISC_KEY); if (r) (JSON.parse(r) as number[]).forEach((n) => gm.disc.add(n)); } catch { /* */ } }
export function updateDisc(gm: Game, dt: number) {
  gm.discT -= dt; if (gm.discT > 0) return; gm.discT = 0.5;
  const R = 110, px = gm.targetPos.x, pz = gm.targetPos.z; let add = false;
  for (let dx = -R; dx <= R; dx += 40) for (let dz = -R; dz <= R; dz += 40) if (dx * dx + dz * dz <= R * R) { const k = cellOf(gm, px + dx, pz + dz); if (!gm.disc.has(k)) { gm.disc.add(k); add = true; } }
  gm.discSaveT += add ? 1 : 0;
  if (add && gm.discSaveT > 6) { gm.discSaveT = 0; try { localStorage.setItem(DISC_KEY, JSON.stringify([...gm.disc])); } catch { /* */ } }
}
export function spotCat(gm: Game, id: string): string { void gm; return /^(courier|race|vigilante)$/.test(id) ? 'mission' : /^(arcade|cafe)$/.test(id) ? 'fun' : 'service'; }
export function mapToggleFilter(gm: Game, k: string) { gm.mapFilter[k] = !gm.mapFilter[k]; }
export function mapAddPin(gm: Game) { if (gm.pins.length >= 8) gm.pins.shift(); gm.pins.push([gm.mapView.x, gm.mapView.z]); gm.toast('Pin eklendi (dokunup silebilirsin)'); }
export function toggleMap(gm: Game, open = !gm.mapOpen) {
  if (gm.mode !== 'playing' || gm.paused || gm.shop || gm.pl.dead) return;
  if (open) { gm.phoneOpen = false; gm.mapView.x = gm.targetPos.x; gm.mapView.z = gm.targetPos.z; gm.mapView.z0 = 1.2; try { document.exitPointerLock(); } catch { /* */ } gm.keys.clear(); gm.mouse.clear(); }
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
  for (const [col, lw] of [['#ffffff', w + 3], ['#4285f4', w]] as const) {
    g.strokeStyle = col; g.lineWidth = lw; g.beginPath();
    pts.forEach(([rx, rz], i) => { const [x, y] = tr(rx, rz); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
  }
}
export function pin(gm: Game, g: CanvasRenderingContext2D, x: number, y: number, col: string, r: number) {
  void gm;
  g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y - r * 1.4, r, Math.PI * 0.8, Math.PI * 0.2); g.lineTo(x, y); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y - r * 1.4, r * 0.38, 0, 7); g.fill();
}
export function drawFullMap(gm: Game, c: HTMLCanvasElement) {
  const g = c.getContext('2d'); if (!g) return; const W = c.width, H = c.height, v = gm.mapView;
  g.fillStyle = '#0a2a44'; g.fillRect(0, 0, W, H);
  const ox = ISLAND.minX - 60, oz = ISLAND.minZ, s = gm.mapS;
  g.save(); g.translate(W / 2, H / 2); g.scale(v.z0 / s, v.z0 / s); g.translate(-(v.x - ox) * s, -(v.z - oz) * s);
  g.imageSmoothingEnabled = true; g.drawImage(gm.mapCanvas, 0, 0, gm.mapCanvas.width / gm.mapR, gm.mapCanvas.height / gm.mapR); g.restore();
  const tr = (x: number, z: number): [number, number] => [W / 2 + (x - v.x) * v.z0, H / 2 + (z - v.z) * v.z0];
  const dpr = Math.max(1, W / Math.max(1, c.clientWidth));
  // keşif sisi: gezilmemiş 50 m'lik hücreler gölgeli
  g.fillStyle = 'rgba(70,84,110,0.42)'; g.save(); try { g.filter = `blur(${Math.round(9 * v.z0)}px)`; } catch { /* */ }
  const c0 = Math.floor((v.x - W / 2 / v.z0 + 200 - ISLAND.minX) / 50) - 1, c1 = Math.ceil((v.x + W / 2 / v.z0 + 200 - ISLAND.minX) / 50) + 1, r0 = Math.floor((v.z - H / 2 / v.z0 + 200 - ISLAND.minZ) / 50) - 1, r1 = Math.ceil((v.z + H / 2 / v.z0 + 200 - ISLAND.minZ) / 50) + 1;
  for (let cx2 = Math.max(0, c0); cx2 <= Math.min(40, c1); cx2++) for (let cz2 = Math.max(0, r0); cz2 <= Math.min(32, r1); cz2++) {
    if (gm.disc.has(cx2 + 100 * cz2)) continue;
    const [x, y] = tr(ISLAND.minX - 200 + cx2 * 50, ISLAND.minZ - 200 + cz2 * 50); g.fillRect(x - 0.5, y - 0.5, 50 * v.z0 + 1, 50 * v.z0 + 1);
  }
  g.restore();
  // bölge isimleri
  if (v.z0 < 2.4) { g.font = `700 ${13 * dpr}px Rajdhani, sans-serif`; g.textAlign = 'center'; g.fillStyle = 'rgba(40,50,70,0.55)'; for (const [n, rx, rz] of REGIONS) { const [x, y] = tr(rx, rz); g.fillText(n.split('').join(' '), x, y); } }
  if (gm.gpsRoute && gm.gpsRoute.length > 1) drawRoute(gm, g, gm.gpsRoute, tr, 5 * dpr);
  g.font = `${12 * dpr}px Rajdhani, sans-serif`; g.textAlign = 'center';
  for (const sp of gm.spots) {
    if (/^(cafe|gun|clothes|home)_/.test(sp.id) || ['bowl', 'hoop', 'dart', 'exit', 'save'].includes(sp.id) && false) continue;
    if (!gm.mapFilter[spotCat(gm, sp.id)]) continue;
    const [x, y] = tr(sp.x, sp.z); if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
    const known = isDisc(gm, sp.x, sp.z);
    g.fillStyle = known ? sp.color : '#9aa3b5'; g.strokeStyle = '#fff'; g.lineWidth = 2.5 * dpr; g.beginPath(); g.arc(x, y, 6 * dpr, 0, 7); g.stroke(); g.fill();
    g.fillStyle = known ? '#1a1a22' : '#fff'; g.font = `700 ${9 * dpr}px sans-serif`; g.fillText(known ? sp.icon : '?', x, y + 3.2 * dpr);
    if (known && v.z0 >= 1.5) { g.font = `600 ${11 * dpr}px Rajdhani, sans-serif`; g.fillStyle = '#243044'; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 3 * dpr; const lb = sp.label.split(/[·\[]/)[0].trim(); g.strokeText(lb, x, y + 18 * dpr); g.fillText(lb, x, y + 18 * dpr); }
  }
  if (gm.mapFilter.pins) for (const q of gm.pins) { const [x, y] = tr(q[0], q[1]); pin(gm, g, x, y, '#8e44ad', 8 * dpr); }
  for (const m of gm.markers) { const [x, y] = tr(m[0], m[1]); pin(gm, g, x, y, '#ffb300', 9 * dpr); }
  if (gm.waypoint) { const [x, y] = tr(gm.waypoint[0], gm.waypoint[1]); pin(gm, g, x, y, '#ea4335', 10 * dpr); }
  const [px, py] = tr(gm.targetPos.x, gm.targetPos.z);
  g.save(); g.translate(px, py); g.rotate(-gm.pl.yaw + Math.PI);
  g.fillStyle = 'rgba(66,133,244,0.25)'; g.beginPath(); g.arc(0, 0, 14 * dpr, 0, 7); g.fill();
  g.fillStyle = '#4285f4'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 7 * dpr, 0, 7); g.fill(); g.stroke();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -12 * dpr); g.lineTo(5 * dpr, -6 * dpr); g.lineTo(-5 * dpr, -6 * dpr); g.closePath(); g.fill();
  g.restore();
}
export function buildMapCanvas(gm: Game) {
  const R = gm.mapR, s = gm.mapS * R, c = gm.mapCanvas, g = c.getContext('2d')!;
  const ox = ISLAND.minX - 60, oz = ISLAND.minZ;
  const X = (x: number) => (x - ox) * s, Z = (z: number) => (z - oz) * s;
  const rr = (x: number, z: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(X(x), Z(z), w * s, h * s, r * s); };
  // deniz: derin → sığ gradyan
  const sea = g.createLinearGradient(0, 0, c.width, 0); sea.addColorStop(0, '#5aa3d6'); sea.addColorStop(0.5, '#86c1e8'); sea.addColorStop(1, '#6db4e0');
  g.fillStyle = sea; g.fillRect(0, 0, c.width, c.height);
  // sığ su halkası + kıyı
  g.fillStyle = '#a8d8f0'; rr(ISLAND.minX - 18, ISLAND.minZ - 18, ISLAND.maxX - ISLAND.minX + 36, ISLAND.maxZ - ISLAND.minZ + 36, 40); g.fill();
  g.fillStyle = '#f1e6c3'; rr(ISLAND.minX, ISLAND.minZ, ISLAND.maxX - ISLAND.minX, ISLAND.maxZ - ISLAND.minZ, 30); g.fill();
  g.strokeStyle = '#d9c892'; g.lineWidth = 2 * R; g.stroke();
  // kara ve doğudaki Coastal Heights sırtı
  g.fillStyle = '#e4e1d4'; rr(-CITY_HALF - 40, -CITY_HALF - 40, CITY_HALF * 2 + 80, CITY_HALF * 2 + 80, 14); g.fill();
  g.fillStyle = '#d8d8c5'; g.beginPath();
  g.moveTo(X(322), Z(-193)); g.quadraticCurveTo(X(350), Z(-235), X(398), Z(-226));
  g.quadraticCurveTo(X(475), Z(-232), X(521), Z(-186)); g.quadraticCurveTo(X(540), Z(-122), X(518), Z(-48));
  g.quadraticCurveTo(X(541), Z(48), X(516), Z(169)); g.quadraticCurveTo(X(490), Z(228), X(420), Z(218));
  g.quadraticCurveTo(X(352), Z(231), X(322), Z(188)); g.closePath(); g.fill();
  g.strokeStyle = '#c0c1ad'; g.lineWidth = 2 * s; g.stroke();
  for (const hill of COASTAL_HILLS) {
    g.strokeStyle = '#a7b293'; g.lineWidth = 1.2 * s;
    for (const f of [0.42, 0.68, 0.9]) { g.beginPath(); g.arc(X(hill.x), Z(hill.z), hill.radius * f * s, 0, Math.PI * 2); g.stroke(); }
  }
  // bloklar
  for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
    const bx = (i - 3.5) * P, bz = (j - 3.5) * P, w = P - 18;
    const park = (i === 3 && j === 4) || (i === 6 && j === 2) || (i === 1 && j === 1);
    const ind = (i <= 1 && j >= 6) || (i === 2 && j === 7) || (i === 0 && j === 5);
    const dt = i >= 2 && i <= 5 && j >= 2 && j <= 5;
    g.fillStyle = park ? '#bfe0a8' : ind ? '#d8d0c0' : dt ? '#cdd2de' : '#dedacb';
    rr(bx - w / 2, bz - w / 2, w, w, 4); g.fill();
    if (!park) { // bina kümeleri: ince açık gri kutular
      g.fillStyle = dt ? '#b9c0d0' : ind ? '#c4bba8' : '#cfc9b6';
      for (let k = 0; k < 5; k++) { const bw = w * 0.2, bh = w * 0.22, px = bx - w / 2 + 4 + ((k * 37 + i * 11 + j * 7) % 5) * (w - bw - 8) / 4, pz = bz - w / 2 + 4 + ((k * 53 + i * 5 + j * 13) % 4) * (w - bh - 8) / 3; g.fillRect(X(px), Z(pz), bw * s, bh * s); }
    } else { g.fillStyle = '#9ccd86'; for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(X(bx - w / 2 + 8 + ((k * 31) % 7) * (w - 16) / 6), Z(bz - w / 2 + 8 + ((k * 17) % 5) * (w - 16) / 4), 3 * s, 0, 7); g.fill(); } }
  }
  // yollar: ince çizgi (kenar çizgisi + beyaz iç)
  const roadsAt = (fn: (c: number) => void) => { for (let k = 0; k <= NB; k++) fn(roadC(k)); };
  const len = CITY_HALF + 18;
  for (const [col, wd] of [['#bdb8a8', 10.5], ['#ffffff', 8]] as const) {
    g.strokeStyle = col; g.lineWidth = wd * s; g.lineCap = 'butt';
    roadsAt((cc) => { g.beginPath(); g.moveTo(X(cc), Z(-len)); g.lineTo(X(cc), Z(len)); g.stroke(); g.beginPath(); g.moveTo(X(-len), Z(cc)); g.lineTo(X(len), Z(cc)); g.stroke(); });
  }
  // ana arterler: sarı-turuncu çizgi (merkez eksenler)
  g.strokeStyle = '#f6c667'; g.lineWidth = 3 * s;
  for (const cc of [roadC(NB / 2), roadC(2), roadC(6)]) { g.beginPath(); g.moveTo(X(cc), Z(-len)); g.lineTo(X(cc), Z(len)); g.stroke(); g.beginPath(); g.moveTo(X(-len), Z(cc)); g.lineTo(X(len), Z(cc)); g.stroke(); }
  // Coastal Heights'in kıvrımlı switchback yolları
  for (const [color, width] of [['#aaa99e', 10.5], ['#4b5154', 7.4]] as const) {
    g.strokeStyle = color; g.lineWidth = width * s; g.lineCap = 'round'; g.lineJoin = 'round';
    for (const road of COASTAL_ROAD_SAMPLES) {
      g.beginPath(); road.points.forEach((p, i) => i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))); g.stroke();
    }
  }
  g.strokeStyle = '#e9c96c'; g.lineWidth = 1.5 * s; g.setLineDash([3 * s, 3 * s]);
  for (const road of COASTAL_ROAD_SAMPLES) { g.beginPath(); road.points.forEach((p, i) => i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))); g.stroke(); }
  g.setLineDash([]); g.fillStyle = '#4c6455'; g.font = `bold ${10 * s}px Rajdhani, sans-serif`; g.textAlign = 'center';
  g.fillText('COASTAL HEIGHTS', X(431), Z(-204));
  // sahil yürüyüşü + iskele
  g.fillStyle = '#c9a477'; g.fillRect(X(-346), Z(-330), 14 * s, 660 * s); g.fillRect(X(-486), Z(-103), 60 * s, 7 * s);
  g.fillStyle = '#d9c892'; g.fillRect(X(-486), Z(-103), 60 * s, 7 * s);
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
  const d = Math.hypot(m[0] - gm.targetPos.x, m[1] - gm.targetPos.z);
  if (gm.waypoint && d < 12) { gm.waypoint = null; gm.toast('Waypoint\'e ulaştın'); gm.gpsRoute = null; gm.gpsSummary = null; return; }
  gm.gpsRoute = d < 45 ? null : ROADS.route(gm.targetPos.x, gm.targetPos.z, m[0], m[1]);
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
export function drawMinimap(gm: Game) {
  const el = gm.getMini();
  if (!el) return;
  if (el !== gm.miniEl) { gm.miniEl = el; gm.mapCtx = el.getContext('2d'); }
  const g = gm.mapCtx;
  if (!g) return;
  const W = el.width, H = el.height, cx = W / 2, cy = H / 2;
  if (gm.world.indoor) { drawRoomMap(gm, g, W, H); return; }
  const out = (x: number, y: number, k: number) => x < k || y < k || x > W - k || y > H - k;
  const car = gm.inCar;
  const speed = car ? Math.hypot(car.vx, car.vz) : 0;
  const zoom = 1.5 - clamp(speed / 60, 0, 0.55);
  const th = gm.camYaw + Math.PI;
  g.clearRect(0, 0, W, H);
  g.save();
  g.beginPath(); g.rect(0, 0, W, H); g.clip();
  g.fillStyle = '#0a2a44'; g.fillRect(0, 0, W, H);
  g.translate(cx, cy); g.rotate(th); g.scale(zoom, zoom);
  g.translate(-(gm.targetPos.x - (ISLAND.minX - 60)) * gm.mapS, -(gm.targetPos.z - ISLAND.minZ) * gm.mapS);
  g.drawImage(gm.mapCanvas, 0, 0, gm.mapCanvas.width / gm.mapR, gm.mapCanvas.height / gm.mapR);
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
    const [x, y] = toMini(gm, sp.x, sp.z, cx, cy, zoom, th);
    if (out(x, y, 5)) continue;
    g.fillStyle = sp.color; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); g.stroke();
  }
  g.restore();
  // GPS rotası (Google tarzı: beyaz çerçeveli mavi çizgi)
  if (gm.gpsRoute && gm.gpsRoute.length > 1) { g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip(); drawRoute(gm, g, gm.gpsRoute, (x, z) => toMini(gm, x, z, cx, cy, zoom, th), 3.5); g.restore(); }
  if (gm.waypoint) { const [x, y] = toMini(gm, gm.waypoint[0], gm.waypoint[1], cx, cy, zoom, th); if (!out(x, y, 6)) pin(gm, g, x, y, '#ea4335', 6); }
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
  g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2;
  g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
  g.restore();
}
// sahneye eklenen işaret ışınlarını güncelle (her kare)
export function updateBeams(gm: Game) {
  if (gm.waypoint) { gm.wpBeam.visible = true; gm.wpBeam.position.set(gm.waypoint[0], 45, gm.waypoint[1]); const w = 1 + Math.sin(gm.time * 3 + 1) * 0.08; gm.wpBeam.scale.set(w, 1, w); } else gm.wpBeam.visible = false;
  gm.beams.forEach((b, i) => {
    const m = gm.markers[i];
    if (!m) { b.visible = false; return; }
    b.visible = true; b.position.set(m[0], 45, m[1]);
    const s = 1 + Math.sin(gm.time * 3) * 0.08; b.scale.set(s, 1, s);
  });
}
