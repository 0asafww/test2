// Ev satın alma: ilanlar, ön izleme sayfaları ve evlerin şehirdeki gerçek yeri.
// Her ilan şehir planındaki kendi parseline (use 'forsale') kurulur; dış görünüş,
// kapı, çit/bahçe, iç mekân ve harita işaretçisi aynı yerden türetilir.
import { WM } from './worldmap';
import { HOME_PARCEL_USES, insideParcel, type Parcel } from './urbanparcels';
import type { DistrictKind } from './urbanlayout';

export type HouseStyle = 'modern' | 'sahil' | 'klasik' | 'endustriyel' | 'bahce' | 'cati';

export interface HousePage { title: string; text: string }

export interface House {
  name: string;
  city: string;
  district: string;
  price: number;
  m2: number;
  beds: number;
  style: HouseStyle;
  /** Ön izleme renkleri: duvar, zemin, vurgu. */
  palette: { wall: string; floor: string; accent: string };
  pages: HousePage[];
}

const page = (title: string, text: string): HousePage => ({ title, text });

export const HOUSES: House[] = [
  {
    name: 'Neon Loft 3B', city: 'Neon Coast', district: 'Merkez', price: 185000, m2: 96, beds: 2, style: 'modern',
    palette: { wall: '#2b2f3a', floor: '#8a6a4a', accent: '#ff3fa4' },
    pages: [page('Salon', 'Açık plan salon, cam cephe ve neon şerit aydınlatma. Köşede çalışma masası var.'),
      page('Yatak odası', 'İki kişilik yatak, gömme dolap ve deniz manzaralı pencere.'),
      page('Mutfak', 'Ada tezgâh, metal davlumbaz ve bar taburesi. Buzdolabı dahil.')],
  },
  {
    name: 'Sahil Evi', city: 'Neon Coast', district: 'Plaj', price: 240000, m2: 118, beds: 3, style: 'sahil',
    palette: { wall: '#e8dfcf', floor: '#c9a87a', accent: '#3fa7d6' },
    pages: [page('Teras', 'Ahşap teras, hamak ve mangal. Kum yolun hemen üstünde.'),
      page('Salon', 'Beyaz koltuklar, hasır halı ve büyük sürme kapı.'),
      page('Yatak odası', 'Üç yataklı aile odası; pencereden deniz görünüyor.')],
  },
  {
    name: 'Lale Apartman 4', city: 'Lale', district: 'Çarşı', price: 96000, m2: 62, beds: 1, style: 'klasik',
    palette: { wall: '#d8cfc0', floor: '#7a5a3a', accent: '#c23a3a' },
    pages: [page('Salon', 'Yüksek tavan, parke zemin ve eski radyo köşesi.'),
      page('Yatak odası', 'Tek kişilik yatak, kitaplık ve sokak penceresi.'),
      page('Banyo', 'Fayans duş, çamaşır makinesi ve aynalı dolap.')],
  },
  {
    name: 'Vadi Çiftlik Evi', city: 'Vadi', district: 'Kuzey', price: 132000, m2: 104, beds: 3, style: 'bahce',
    palette: { wall: '#cfd8bf', floor: '#9a7a52', accent: '#2f8a5a' },
    pages: [page('Salon', 'Taş şömine, ahşap kirişler ve geniş yemek masası.'),
      page('Mutfak', 'Kırsal mutfak; bakır tencere rafı ve kiler kapısı.'),
      page('Bahçe', 'Sebze tarhı, kümes ve meyve ağaçları.')],
  },
  {
    name: 'Rıhtım Dairesi', city: 'Neon Coast', district: 'Rıhtım', price: 158000, m2: 78, beds: 2, style: 'endustriyel',
    palette: { wall: '#3a3d42', floor: '#6a5a4a', accent: '#38e8ff' },
    pages: [page('Salon', 'Beton duvar, boru raf ve liman manzaralı pencere.'),
      page('Yatak odası', 'Metal karyola ve endüstriyel abajur.'),
      page('Balkon', 'Dar balkon; iki sandalye ve kahve masası.')],
  },
  {
    name: 'Çatı Katı 7', city: 'Lale', district: 'Tepe', price: 210000, m2: 88, beds: 2, style: 'cati',
    palette: { wall: '#2f2a3f', floor: '#8a6a52', accent: '#ffb830' },
    pages: [page('Salon', 'Eğimli tavan, çatı penceresi ve şehir silueti.'),
      page('Yatak odası', 'Sessiz iç oda; gardırop duvar boyunca.'),
      page('Teras', 'Özel çatı terası: şezlong, saksılar ve ışık zinciri.')],
  },
  {
    name: 'Kuzey Sitesi B2', city: 'Vadi', district: 'Kuzey', price: 112000, m2: 74, beds: 2, style: 'modern',
    palette: { wall: '#d9dde2', floor: '#b0a898', accent: '#2a5aa8' },
    pages: [page('Salon', 'Kompakt salon; duvara gömme televizyon ve kitaplık.'),
      page('Mutfak', 'L şeklinde tezgâh ve bulaşık makinesi.'),
      page('Otopark', 'Kapalı otoparkta bir araçlık yer dahil.')],
  },
  {
    name: 'Plaj Kulübesi', city: 'Neon Coast', district: 'Kumsal', price: 88000, m2: 48, beds: 1, style: 'sahil',
    palette: { wall: '#f0e6d2', floor: '#c9b08a', accent: '#f3722c' },
    pages: [page('Oda', 'Tek odalı kulübe; yatak, masa ve mini buzdolabı.'),
      page('Duş', 'Açık hava duşu ve ahşap askılık.'),
      page('Veranda', 'Salıncak ve deniz manzarası.')],
  },
  {
    name: 'Çarşı Stüdyo', city: 'Lale', district: 'Çarşı', price: 72000, m2: 42, beds: 1, style: 'endustriyel',
    palette: { wall: '#4a4a52', floor: '#5a5048', accent: '#ff5050' },
    pages: [page('Stüdyo', 'Yatak ve çalışma alanı tek hacimde; tezgâh mutfak.'),
      page('Vitrin', 'Sokağa açılan vitrin; dükkân olarak da kullanılır.'),
      page('Banyo', 'Duşakabin ve raf.')],
  },
  {
    name: 'Vadi Bağ Evi', city: 'Vadi', district: 'Güney', price: 265000, m2: 140, beds: 4, style: 'bahce',
    palette: { wall: '#e2d8c2', floor: '#a0805a', accent: '#6a3a8a' },
    pages: [page('Salon', 'Geniş salon, piyano ve şömine.'),
      page('Mutfak', 'Ada, kiler ve arka bahçeye açılan kapı.'),
      page('Üst kat', 'Dört yatak odası ve iki banyo.')],
  },
  {
    name: 'Marina Dubleks', city: 'Neon Coast', district: 'Marina', price: 320000, m2: 156, beds: 3, style: 'modern',
    palette: { wall: '#1f2630', floor: '#8a7458', accent: '#5ef2a5' },
    pages: [page('Alt kat', 'Cam cephe, açık mutfak ve tekne bağlama manzarası.'),
      page('Üst kat', 'Ana yatak odası ve giyinme odası.'),
      page('Teras', 'Jakuzi ve barbekü alanı.')],
  },
  {
    name: 'Eski Kasaba Evi', city: 'Lale', district: 'Sokak', price: 148000, m2: 92, beds: 2, style: 'klasik',
    palette: { wall: '#d8c8b0', floor: '#6a4a32', accent: '#c9a14a' },
    pages: [page('Salon', 'Ahşap merdiven, soba ve sedir.'),
      page('Mutfak', 'Eski usul ocak ve kiler.'),
      page('Avlu', 'Taş avlu ve asma.')],
  },
];

/** Mimari aile (architecture.ArchKind ile uyumlu) ve kat sayısı stile göre. */
export type HouseArch = 'house' | 'villa' | 'duplex' | 'apartment';
const STYLE_KIND: Record<HouseStyle, HouseArch> = { modern: 'duplex', sahil: 'villa', klasik: 'house', endustriyel: 'house', bahce: 'villa', cati: 'apartment' };
const STYLE_FLOORS: Record<HouseStyle, number> = { modern: 2, sahil: 1, klasik: 1, endustriyel: 1, bahce: 2, cati: 3 };
/** Stil ↔ semt uyumu: sahil evi kıyıya, bağ evi kırsala, çatı katı merkeze. */
const AFFINITY: Record<HouseStyle, Partial<Record<DistrictKind, number>>> = {
  modern: { apartments: 3, houses: 2, center: 1 },
  sahil: { coast: 4, houses: 1 },
  klasik: { houses: 3, apartments: 2, village: 2 },
  bahce: { village: 4, houses: 3, coast: 2 },
  endustriyel: { houses: 2, apartments: 2, coast: 1 },
  cati: { apartments: 4, center: 2, houses: 1 },
};

export interface HouseSite {
  i: number;
  /** Arsa çerçevesi: x,z = parselin yol tarafındaki yüzü (yerel z=0); yaw ile dönülür. */
  x: number; z: number; yaw: number; ca: number; sa: number;
  kind: HouseArch; style: HouseStyle;
  w: number; d: number; h: number; floors: number;
  /** Gövde merkezi (dünya) ve zemin kotu (en yüksek köşe). */
  cx: number; cz: number; y0: number;
  /** Ön avlu (kapıdan ön duvara), çit çizgisi (arka) ve arsa genişliği. */
  frontZ: number; backZ: number; plotW: number;
  /** Dış kapı noktası (avlu içi, sokağa bakan yön) ve evin gerçek semti. */
  doorX: number; doorZ: number; doorYaw: number;
  district: string;
  /** Semt kimliği: çit türü/boyu, tabela ve bahçe detayını belirler. */
  districtKind: DistrictKind;
  /** Çarpışma/bitki kaçınması için arsa yarıçapı. */
  r: number;
  parcel: number;
}

const frameOf = (par: Parcel) => {
  const x = par.face.x, z = par.face.z, yaw = Math.atan2(par.inward.x, par.inward.z);
  const ca = Math.cos(yaw), sa = Math.sin(yaw);
  return { x, z, yaw, ca, sa, P: (lx: number, lz: number): [number, number] => [x + lx * ca + lz * sa, z - lx * sa + lz * ca] };
};

function siteOf(i: number, h: House, par: Parcel): HouseSite {
  const F = frameOf(par);
  const floors = STYLE_FLOORS[h.style];
  const hgt = floors * 3.05 + 0.5;
  let w = Math.min(15, Math.max(8.4, Math.sqrt(h.m2) * 1.3));
  let d = Math.min(11, Math.max(7.2, (h.m2 / w) * 1.15));
  let plotW = Math.min(par.frontage - 2.0, w + 3.2);
  let backZ = 4.0 + d + 2.8;
  // Çit ve gövde arsa çokgeninin içinde kalır (komşu parsele taşmaz): köşeler
  // dışarıdaysa arsa biraz küçültülür.
  for (let k = 0; k < 10; k++) {
    const corners: [number, number][] = [[-plotW / 2, 0.35], [plotW / 2, 0.35], [plotW / 2, backZ], [-plotW / 2, backZ]];
    if (corners.every(([lx, lz]) => { const [x, z] = F.P(lx, lz); return insideParcel(par.polygon, { x, z }); })) break;
    plotW *= 0.92; backZ *= 0.92;
  }
  // gövde çitin içine sığsın (yan ve arka bahçe kalır)
  w = Math.max(5.6, Math.min(w, plotW - 2.2));
  d = Math.max(5.4, Math.min(d, backZ - 6.4));
  const frontZ = 4.0;                         // parsel ön yüzünden ön duvara (ön bahçe)
  const czL = frontZ + d / 2;
  const [cx, cz] = F.P(0, czL);
  let y0 = -Infinity;
  for (const lx of [-w / 2, 0, w / 2]) for (const lz of [frontZ, czL, frontZ + d]) {
    const [x, z] = F.P(lx, lz);
    y0 = Math.max(y0, WM.roads.groundAt(x, z));
  }
  const [doorX, doorZ] = F.P(0, frontZ - 1.4);   // kapı önü basamağı, avlu içinde
  return {
    i, x: F.x, z: F.z, yaw: F.yaw, ca: F.ca, sa: F.sa,
    kind: STYLE_KIND[h.style], style: h.style,
    w, d, h: hgt, floors,
    cx, cz, y0,
    frontZ, backZ, plotW,
    doorX, doorZ, doorYaw: F.yaw + Math.PI,       // sokağa bakar
    district: par.district.name,
    districtKind: par.district.kind,
    r: Math.hypot(plotW / 2, backZ),
    parcel: par.id,
  };
}

let siteCache: HouseSite[] | null = null;
/**
 * Satılık evlerin şehirdeki gerçek yerleri: HOUSES ile aynı sırada, şehir
 * planının 'forsale' parsellerine yerleşir. Aynı semt türünden ilanlar komşu
 * olur (sahil evleri kıyıda, bağ evleri kırsalda). Sonuç tekrar üretilebilir.
 */
export function houseSites(): HouseSite[] {
  if (siteCache) return siteCache;
  const parcels = WM.parcels.filter((p) => HOME_PARCEL_USES.has(p.use));
  const sites: HouseSite[] = [];
  const used = new Set<number>();
  for (let i = 0; i < HOUSES.length; i++) {
    const h = HOUSES[i];
    let best: Parcel | null = null, bs = -Infinity;
    for (const par of parcels) {
      if (used.has(par.id)) continue;
      const sc = (AFFINITY[h.style][par.district.kind] ?? 0) * 1000 - par.id * 0.001;
      if (sc > bs) { bs = sc; best = par; }
    }
    if (!best) continue;
    used.add(best.id);
    sites.push(siteOf(i, h, best));
  }
  siteCache = sites;
  return sites;
}
export const houseSite = (i: number): HouseSite | null => houseSites().find((s) => s.i === i) ?? null;

/** Evin gerçek dış kapısı: avluda, sokağa bakan yön. */
export function houseDoor(i: number): { x: number; z: number; yaw: number } {
  const s = houseSite(i);
  if (!s) return { x: WM.locs.start[0], z: WM.locs.start[1], yaw: 0 };
  return { x: s.doorX, z: s.doorZ, yaw: s.doorYaw };
}

/** Kapıdaki/haritadaki etiket: satılık ev yeşil, sahip olunan ev altın. */
export const houseSpotLabel = (i: number, owned: boolean) => owned ? `Evin · ${HOUSES[i].name}` : `Satılık · ${HOUSES[i].name}`;
export const houseSpotColor = (owned: boolean) => owned ? '#ffd9a0' : '#5ef2a5';

export const houseName = (i: number) => HOUSES[i]?.name ?? 'Ev';

/** Fiziksel şehirdeki gerçek ev binasından kapı noktası üretir.
 *  Dış cephe, kapı, iç mekân ve harita işareti aynı binayı gösterir. */
export interface HouseBuildingLike { x: number; z: number; w: number; d: number; ang: number; kind: string; seed: number }
export function houseDoorFrom(blds: readonly HouseBuildingLike[], roads: { nearest(x: number, z: number, r: number): { x: number; z: number; d: number } | null }, i: number): { x: number; z: number; yaw: number } | null {
  const pool = blds.filter((b) => b.kind === 'house' || b.kind === 'villa' || b.kind === 'duplex');
  if (!pool.length) return null;
  // Evler karıştırılmadan sabit bir sırayla seçilir: her ilan farklı bir binaya düşer.
  const ordered = pool.slice().sort((a, b) => a.seed - b.seed || a.x - b.x || a.z - b.z);
  const b = ordered[((i % ordered.length) + ordered.length) % ordered.length];
  const hit = roads.nearest(b.x, b.z, 40);
  let dx = 0, dz = 1;
  if (hit) {
    const l = Math.hypot(hit.x - b.x, hit.z - b.z);
    if (l > 0.6) { dx = (hit.x - b.x) / l; dz = (hit.z - b.z) / l; }
  }
  const off = Math.max(b.w, b.d) * 0.5 + 1.9;
  return { x: b.x + dx * off, z: b.z + dz * off, yaw: Math.atan2(-dx, -dz) };
}
