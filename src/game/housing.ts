// Ev satın alma: ilanlar, ön izleme sayfaları ve evin şehirdeki kapı konumu.
// İç mekân görselleri veri olarak tutulur; arayüz bunları sayfa sayfa çizer.
import { WM } from './worldmap';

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

/** Evin şehirdeki kapı noktası: hub çevresinde sabit, tekrar üretilebilir konum. */
export function houseDoor(i: number): { x: number; z: number; yaw: number } {
  const hubs = WM.roads.hubs;
  if (!hubs.length) return { x: WM.locs.start[0], z: WM.locs.start[1], yaw: 0 };
  const h = hubs[i % hubs.length];
  const a = i * 2.399 + 0.7;
  const r = Math.min(h.radius * 0.62, 240) + 18;
  return { x: h.x + Math.cos(a) * r, z: h.z + Math.sin(a) * r, yaw: a + Math.PI };
}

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
