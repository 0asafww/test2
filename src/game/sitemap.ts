// Şehir planı kayıtları: haritadaki her önemli nokta tek bir fiziksel yapıya bağlanır.
// Bina gövdesi, kapı önü noktası, araç/otopark alanı ve iç mekân aynı kayıttan türetilir.
import { WM, BIZ, cityRoadside, hubRoadside } from './worldmap';
import { houseSites } from './housing';
import type { CivicKind } from './architecture';
import type { VenueId } from './physics';

export interface SiteBay { x: number; z: number; yaw: number }
export interface Site {
  /** Harita noktası ve iç mekân kimliği (police, hospital, firestation, ...). */
  id: string;
  venue?: VenueId;
  title: string;
  sub?: string;
  kind: CivicKind;
  hub: number;
  /** Kapı önündeki etkileşim noktası (oyuncu buraya yürür). */
  x: number; z: number;
  /** Yapının merkezi, ölçüsü ve dönüşü (yerel +z ön cephedir). */
  cx: number; cz: number; w: number; d: number; floors: number; color: number; ang: number; y0: number; top: number;
  /** Dış kapıdan içeri giriş yönü (yaw) ve çıkış noktası. */
  doorYaw: number;
  /** Park / acil müdahale araç alanları. */
  bays: SiteBay[];
  /** Çarpışma ve imar temizliği için yaklaşık yarıçap. */
  radius: number;
  label: string;
  accent: string;
  icon: string;
}

interface SiteSeed {
  id: string; venue?: VenueId; title: string; sub: string; kind: CivicKind;
  x: number; z: number; w: number; d: number; floors: number; color: number;
  label: string; accent: string; icon: string;
  /** İşletme binası şehir planındaki gerçek yerinde sabitse (worldmap BIZ). */
  at?: [number, number];
}

const OUT = { x: 0, z: -1 };

function siteAngles(seed: SiteSeed) {
  let dx = 0, dz = -1;
  const hit = WM.roads.nearest(seed.x, seed.z, 50);
  if (hit) {
    const l = Math.hypot(seed.x - hit.x, seed.z - hit.z);
    if (l > 0.8) { dx = (seed.x - hit.x) / l; dz = (seed.z - hit.z) / l; }
  } else { dx = OUT.x; dz = OUT.z; }
  return { dx, dz };
}

const corridorGap = (x: number, z: number) => {
  const p = WM.roads.profileAt(x, z, 60);
  return p ? p.d - p.edge : 99;
};

function footprintGap(cx: number, cz: number, w: number, d: number, ang: number) {
  const ca = Math.cos(ang), sa = Math.sin(ang);
  let m = 99;
  for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, -1], [0, 1], [-1, 0], [1, 0], [0, 0]]) {
    const lx = u * w / 2, lz = v * d / 2;
    m = Math.min(m, corridorGap(cx + lx * ca + lz * sa, cz - lx * sa + lz * ca));
  }
  return m;
}

export function roadsideSpot(bx: number, bz: number, taken: { x: number; z: number }[] = []): SiteBay | null {
  const hit = WM.roads.nearest(bx, bz, 60, true);
  if (!hit) return null;
  const e = WM.roads.edges[hit.edge];
  const i = Math.min(hit.i, e.xs.length - 2);
  let tx = e.xs[i + 1] - e.xs[i], tz = e.zs[i + 1] - e.zs[i];
  const tl = Math.hypot(tx, tz) || 1;
  tx /= tl; tz /= tl;
  const side = ((bx - hit.x) * -tz + (bz - hit.z) * tx) >= 0 ? 1 : -1;
  const off = side * Math.max(2.2, e.width * 0.5 - 1.3);
  let x = hit.x - tz * off, z = hit.z + tx * off;
  for (let k = 0; k < 6 && taken.some((t) => Math.hypot(t.x - x, t.z - z) < 5.2); k++) {
    x += tx * 5.4; z += tz * 5.4;
  }
  if (taken.some((t) => Math.hypot(t.x - x, t.z - z) < 4.6)) return null;
  return { x, z, yaw: Math.atan2(tx, tz) };
}

function siteFits(sd: SiteSeed, ax: number, az: number) {
  const probe = { ...sd, x: ax, z: az };
  const { dx, dz } = siteAngles(probe);
  const front = Math.max(3.2, sd.d / 2 + 4.4);
  const cx = ax + dx * front, cz = az + dz * front;
  const ang = Math.atan2(-dx, -dz);
  if (footprintGap(cx, cz, sd.w + 2, sd.d + 2, ang) < 2) return false;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  let lo = 1e9, hi = -1e9;
  for (const [lx, lz] of [[0, 0], [sd.w / 2, sd.d / 2], [-sd.w / 2, sd.d / 2], [sd.w / 2, -sd.d / 2], [-sd.w / 2, -sd.d / 2]]) {
    const px = cx + lx * ca + lz * sa, pz = cz - lx * sa + lz * ca;
    if (WM.map.isWater(px, pz)) return false;
    const h = WM.roads.groundAt(px, pz);
    if (h < 1.6) return false;
    lo = Math.min(lo, h); hi = Math.max(hi, h);
  }
  if (hi - lo > 3.6) return false;
  const half = Math.hypot(sd.w, sd.d) / 2;
  for (const b of WM.buildings) if (Math.hypot(b.x - cx, b.z - cz) < Math.hypot(b.w, b.d) / 2 + half + 1) return false;
  for (const o of sites) if (Math.hypot(o.cx - cx, o.cz - cz) < Math.hypot(o.w, o.d) / 2 + half + 2) return false;
  for (const h of houseSites()) if (Math.hypot(h.x - cx, h.z - cz) < h.r + half + 1) return false;
  const door = WM.roads.nearest(ax, az, 30);
  return !!door && door.d < 18;
}

function makeSite(rawSeed: SiteSeed, hub: number, optional = false, fixed = false): Site | null {
  let seed = rawSeed;
  let found = fixed;
  search: if (!fixed) for (let r = 0; r <= 64; r += 2) {
    const n = r === 0 ? 1 : 20;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const ax = rawSeed.x + Math.cos(a) * r, az = rawSeed.z + Math.sin(a) * r;
      if (siteFits(rawSeed, ax, az)) { seed = { ...rawSeed, x: ax, z: az }; found = true; break search; }
    }
  }
  if (!found && optional) return null;
  const { dx, dz } = siteAngles(seed);
  const front = Math.max(3.2, seed.d / 2 + 4.4);
  const cx = seed.x + dx * front, cz = seed.z + dz * front;
  const ang = Math.atan2(-dx, -dz);
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const hw = seed.w / 2, hd = seed.d / 2;
  let hi = -1e9;
  for (const [lx, lz] of [[0, 0], [hw, hd], [-hw, hd], [hw, -hd], [-hw, -hd]]) {
    const px = cx + lx * ca + lz * sa, pz = cz - lx * sa + lz * ca;
    hi = Math.max(hi, WM.roads.groundAt(px, pz));
  }
  const y0 = hi - 0.3;
  const top = y0 + seed.floors * 3.4;
  const doorYaw = ang;
  const rx = ca, rz = -sa;
  const bays: SiteBay[] = [];
  const bayYaw = Math.atan2(dx, dz);
  const lateral = Math.min(seed.w * 0.32, 6.5);
  for (const side of [-1, 1]) for (let i = 0; i < 2; i++) {
    const off = side > 0 ? lateral + 1.6 + i * 3.1 : -(lateral + 1.6 + i * 3.1);
    const bx = seed.x + rx * off + dx * (1.2 + i * 0.2);
    const bz = seed.z + rz * off + dz * (1.2 + i * 0.2);
    bays.push(roadsideSpot(bx, bz, bays) ?? { x: bx, z: bz, yaw: bayYaw });
  }
  return {
    id: seed.id, venue: seed.venue, title: seed.title, sub: seed.sub, kind: seed.kind, hub,
    x: seed.x, z: seed.z, cx, cz, w: seed.w, d: seed.d, floors: seed.floors, color: seed.color, ang, y0, top,
    doorYaw, bays, radius: Math.hypot(hw, hd) + 5.5,
    label: seed.label, accent: seed.accent, icon: seed.icon,
  };
}

function farEnough(list: Site[], x: number, z: number, r: number) {
  return list.every((s) => Math.hypot(s.x - x, s.z - z) > r + s.radius);
}

const L = WM.locs;
const city = WM.roads.hubs[0];
const sites: Site[] = [];
let hubCursor = 1;

// ---- Şehir merkezi: tüm işletmeler ve hizmet yapıları tek plana bağlı.
const core: SiteSeed[] = [
  { id: 'police', venue: 'police', title: 'Neon Polis Merkezi', sub: 'Karakol · gözaltı · ifade', kind: 'police', x: L.police[0], z: L.police[1], w: 21, d: 12, floors: 4, color: 0x2f6bbf, label: 'Polis Merkezi', accent: '#4da3ff', icon: '★' },
  { id: 'hospital', venue: 'hospital', title: 'Neon Devlet Hastanesi', sub: 'Acil servis · yataklı tedavi', kind: 'hospital', x: L.hospital[0], z: L.hospital[1], w: 25, d: 13, floors: 5, color: 0xd94a57, label: 'Hastane', accent: '#ff4d6d', icon: '✚' },
  { id: 'bank', venue: 'bank', title: 'Neon Bank', sub: 'Gişe · ATM · kasa', kind: 'bank', x: L.bank[0], z: L.bank[1], w: 19, d: 12, floors: 3, color: 0xb99a52, label: 'Banka', accent: '#5ef2a5', icon: '$' },
  { id: 'gun', venue: 'gun', title: 'Silah & Mühimmat', sub: 'Tabanca · tüfek · zırh', kind: 'gun', x: L.gunshop[0], z: L.gunshop[1], w: 15, d: 10, floors: 2, color: 0xb07a3a, label: 'Silah Dükkanı', accent: '#ff9f43', icon: '⌖' },
  { id: 'clothes', venue: 'clothes', title: 'Moda Butik', sub: 'Giyim · aksesuar', kind: 'clothes', x: L.clothes[0], z: L.clothes[1], w: 16, d: 10, floors: 2, color: 0xa8557f, label: 'Giyim Mağazası', accent: '#c77dff', icon: '♦' },
  { id: 'club', venue: 'club', title: 'Neon Club', sub: 'Müzik · dans · bar', kind: 'club', x: L.club[0], z: L.club[1], w: 19, d: 13, floors: 2, color: 0x7a3f8a, label: 'Gece Kulübü', accent: '#ff3fa4', icon: '♪' },
  { id: 'garage', title: 'Neon Oto Tamir & Çekici', sub: 'Bakım · tamir · yol yardımı', kind: 'garage', x: L.garage[0], z: L.garage[1], w: 20, d: 12, floors: 2, color: 0x7f8a94, label: 'Oto Tamir & Çekici', accent: '#ffd23f', icon: '⚙' },
];
for (const s of core) { const m = makeSite(s, 0); if (m) sites.push(m); }

// Yeni şehir yapıları: mevcut noktalardan uzak, yola bağlı parsellerde sabitlenir.
const extraSpecs: Omit<SiteSeed, 'x' | 'z'>[] = [
  { id: 'firestation', venue: 'firestation', title: 'Neon İtfaiye Merkezi', sub: 'Acil müdahale · yangın söndürme', kind: 'firestation', w: 22, d: 14, floors: 2, color: 0xc62828, label: 'İtfaiye', accent: '#ff7a3a', icon: '▲' },
  { id: 'restaurant', venue: 'restaurant', title: 'Ristorante Costa', sub: 'Akşam yemeği · deniz ürünleri', kind: 'restaurant', w: 18, d: 12, floors: 2, color: 0x9a4a2a, label: 'Restoran', accent: '#ff6a4a', icon: '●', at: L.restaurant },
  { id: 'market', venue: 'market', title: 'Neon Market', sub: 'Market · günlük ihtiyaç', kind: 'market', w: 18, d: 12, floors: 1, color: 0x2f7a4a, label: 'Market', accent: '#50ffb0', icon: '▣', at: L.market },
  { id: 'barber', venue: 'barber', title: 'Berber Salih', sub: 'Saç · sakal · bakım', kind: 'barber', w: 13, d: 9, floors: 1, color: 0x4a5a8a, label: 'Berber', accent: '#9ec7ff', icon: '✂', at: L.barber },
  { id: 'gym', venue: 'gym', title: 'Iron Coast Gym', sub: 'Spor salonu · antrenman', kind: 'gym', w: 19, d: 12, floors: 2, color: 0x3a4a5a, label: 'Spor Salonu', accent: '#ffcf6a', icon: '✚' },
  { id: 'pizzeria', venue: 'pizzeria', title: 'Pizza Napoli', sub: 'Pizzacı · sıcak teslim', kind: 'pizzeria', w: 16, d: 11, floors: 1, color: 0xb8552a, label: 'Pizza Napoli', accent: '#ffb347', icon: '▣' },
  { id: 'cityhall', venue: 'cityhall', title: 'Neon Belediyesi', sub: 'Belediye · hizmet masası', kind: 'cityhall', w: 24, d: 14, floors: 3, color: 0xc9b382, label: 'Belediye', accent: '#ffd88a', icon: '◈' },
  { id: 'school', venue: 'school', title: 'Neon İlköğretim Okulu', sub: 'Okul · kütüphane', kind: 'school', w: 24, d: 12, floors: 2, color: 0xd9a04a, label: 'Okul', accent: '#ffd23f', icon: '▤' },
  { id: 'mall', venue: 'mall', title: 'Coast Plaza', sub: 'Alışveriş merkezi', kind: 'mall', w: 28, d: 16, floors: 3, color: 0x6a7a9a, label: 'Alışveriş Merkezi', accent: '#7dd3fc', icon: '▦' },
  { id: 'busstation', venue: 'busstation', title: 'Neon Otogar', sub: 'Otobüs terminali · şehirler arası', kind: 'busstation', w: 26, d: 13, floors: 2, color: 0x2f6a8a, label: 'Otobüs Terminali', accent: '#38e8ff', icon: '▬' },
  { id: 'tow', venue: 'tow', title: 'Kıyı Çekici & Otopark', sub: 'Çekici · otopark · yol yardımı', kind: 'tow', w: 16, d: 11, floors: 1, color: 0xc49a2f, label: 'Çekici Merkezi', accent: '#ffd23f', icon: '⛭' },
];
// Aday noktalar: şehir merkezinde yola yakın, diğer yapılarla çakışmayan parseller.
const candidates: [number, number][] = [];
for (let k = 1; k < 24; k++) for (const along of [26, 36, 46]) for (const side of [1, -1]) {
  const p = cityRoadside(k, along, side);
  if (Math.hypot(p[0] - city.x, p[1] - city.z) < city.radius * 0.95) candidates.push(p);
}
let ci = 0;
const bizSpots = Object.values(BIZ);
for (const sp of extraSpecs) {
  // İşletme binası (restoran/market/berber) kendi şehir planı yerinde sabit:
  // BIZ ile aynı nokta olduğundan harita işaretçisi, bina ve kapı üst üste binmez.
  if (sp.at) { const m = makeSite({ ...sp, x: sp.at[0], z: sp.at[1] }, 0, false, true); if (m) sites.push(m); continue; }
  let placed: [number, number] | null = null;
  for (let n = 0; n < candidates.length; n++) {
    const p = candidates[(ci + n * 7) % candidates.length];
    const hit = WM.roads.nearest(p[0], p[1], 55);
    if (!hit) continue;
    if (WM.map.isWater(p[0], p[1]) || WM.map.heightAt(p[0], p[1]) < 2.2) continue;
    // Bina gövdesinin oturacağı araziyi de kontrol et (eğim + su).
    const dir = Math.hypot(p[0] - hit.x, p[1] - hit.z) || 1;
    const ux = (p[0] - hit.x) / dir, uz = (p[1] - hit.z) / dir;
    const bx = p[0] + ux * (sp.d / 2 + 4.4), bz = p[1] + uz * (sp.d / 2 + 4.4);
    if (WM.map.isWater(bx, bz) || WM.map.heightAt(bx, bz) < 2.2) continue;
    let lo = 1e9, hi = -1e9, ok = true;
    for (const [ox, oz] of [[0, 0], [sp.w / 2, sp.d / 2], [-sp.w / 2, sp.d / 2], [sp.w / 2, -sp.d / 2], [-sp.w / 2, -sp.d / 2], [0, sp.d / 2 + 4]]) {
      const h = WM.roads.groundAt(bx + ox, bz + oz);
      if (h < 1.8) { ok = false; break; }
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (!ok || hi - lo > 3.5) continue;
    const rh = Math.hypot(sp.w, sp.d) / 2 + 6;
    if (!farEnough(sites, p[0], p[1], rh + 9)) continue;
    if (!farEnough(sites, bx, bz, rh + 7)) continue;
    if (bizSpots.some((b) => Math.hypot(b.x - p[0], b.z - p[1]) < rh + 8)) continue;
    if (bizSpots.some((b) => Math.hypot(b.x - bx, b.z - bz) < rh + 6)) continue;
    if (houseSites().some((h) => Math.hypot(h.x - p[0], h.z - p[1]) < h.r + rh + 6)) continue;
    if (houseSites().some((h) => Math.hypot(h.x - bx, h.z - bz) < h.r + rh + 4)) continue;
    const m = makeSite({ ...sp, x: p[0], z: p[1] }, 0, true);
    if (!m) continue;
    sites.push(m); ci += n + 1; placed = p; break;
  }
  void placed;
}

// ---- Diğer kasabaların kendi karakolu, sağlık ocağı, itfaiyesi ve tamircisi.
WM.roads.hubs.forEach((hb, i) => {
  if (i === 0) return;
  if (Math.hypot(hb.x - city.x, hb.z - city.z) < 220) return;
  const list: { id: string; title: string; kind: CivicKind; along: number; side: number; w: number; d: number; floors: number; color: number; label: string; accent: string; icon: string; venue?: VenueId }[] = [
    { id: 'hospital', title: 'Sağlık Ocağı', kind: 'hospital', along: 12, side: 1, w: 16, d: 10, floors: 2, color: 0xd94a57, label: 'Sağlık Ocağı', accent: '#ff4d6d', icon: '✚' },
    { id: 'police', title: 'Karakol', kind: 'police', along: 15, side: -1, w: 15, d: 10, floors: 2, color: 0x2f6bbf, label: 'Karakol', accent: '#4da3ff', icon: '★' },
    { id: 'firestation', title: 'İtfaiye', kind: 'firestation', along: 19, side: 1, w: 16, d: 11, floors: 1, color: 0xc62828, label: 'İtfaiye', accent: '#ff7a3a', icon: '▲' },
    { id: 'garage', title: 'Tamirci', kind: 'garage', along: 22, side: -1, w: 15, d: 10, floors: 1, color: 0x7f8a94, label: 'Tamirci', accent: '#ffd23f', icon: '⚙' },
  ];
  for (const q of list) {
    let placed: [number, number] | null = null;
    spots: for (const along of [q.along, q.along + 10, q.along + 20, q.along + 32, q.along + 46, q.along + 62, q.along + 82, q.along + 105, q.along + 130, q.along + 160, q.along + 195]) for (const side of [q.side, -q.side]) {
      const [x, z] = hubRoadside(i, along, side);
      if (WM.map.isWater(x, z) || WM.map.heightAt(x, z) < 1.8) continue;
      if (!farEnough(sites, x, z, 6)) continue;
      const m = makeSite({ ...q, sub: 'Mahalle hizmet noktası', x, z }, i, true);
      if (!m) continue;
      sites.push(m); placed = [x, z]; break spots;
    }
    void placed;
  }
});
void hubCursor;

export const SITES: Site[] = sites;
export const CITY_SITES: Site[] = sites.filter((s) => s.hub === 0);

export function siteByVenue(id: VenueId): Site | undefined {
  return CITY_SITES.find((s) => s.venue === id);
}
export function nearestSite(id: string, x: number, z: number): Site | undefined {
  let best: Site | undefined, bd = Infinity;
  for (const s of SITES) {
    if (s.id !== id) continue;
    const d = Math.hypot(s.x - x, s.z - z);
    if (d < bd) { bd = d; best = s; }
  }
  return best;
}
/** Şehir planındaki yapı kutusuyla çakışan prosedürel binaları engeller. */
export function siteBlocks(x: number, z: number, r: number): boolean {
  for (const s of SITES) if (Math.hypot(s.cx - x, s.cz - z) < s.radius + r) return true;
  return false;
}
