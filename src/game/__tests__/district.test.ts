// Mahalle kimlikleri: her semt türü kaldırım, aydınlatma, bitki örtüsü, tabela,
// trafik ve yaya davranışı bakımından ayrışır. Bu test kimlik tablosunu,
// semt-duyarlı türetimi ve sokak boşluklarının doldurulmasını doğrular.
import { describe, expect, it } from 'vitest';
import { WM } from '../worldmap';
import {
  DISTRICT_STYLE, EMPTY_PARCEL_USES, districtKindAt, emptyParcels, pedTrait,
  roadEnds, sidewalkCorners, styleOf, trafficType,
} from '../districtstyle';
import { sidewalkWidth, type DistrictKind } from '../urbanlayout';
import { RC } from '../roadnet';

const kinds = Object.keys(DISTRICT_STYLE) as DistrictKind[];
const city = WM.roads.city!;
const districts = city.districts;

describe('mahalle kimlikleri', () => {
  it('her semt türü kendi sokak kimliğine sahiptir', () => {
    expect(kinds).toHaveLength(7);
    const seen = new Set<string>();
    for (const k of kinds) {
      const st = DISTRICT_STYLE[k];
      // Sokak kimliği: kaldırım, lamba sıklığı, ağaç, bank, çit, trafik ve yaya.
      const sig = `${st.walk}|${st.lampEvery}|${st.trees}|${st.benchEvery}|${st.fence}|${st.fenceH}|${st.traffic}|${st.peds}`;
      expect(seen.has(sig), k).toBe(false);
      seen.add(sig);
      const sum = Object.values(st.mix).reduce((a, b) => a + b, 0);
      expect(sum, k).toBeCloseTo(1, 5);
      expect(st.signBg.startsWith('#')).toBe(true);
      expect(st.signInk.startsWith('#')).toBe(true);
    }
    // Merkez sık lamba, kırsal seyrek; sanayi neredeyse ağaçsız.
    expect(DISTRICT_STYLE.center.lampEvery).toBeLessThan(DISTRICT_STYLE.village.lampEvery);
    expect(DISTRICT_STYLE.industry.trees).toBeLessThan(DISTRICT_STYLE.village.trees);
    // Bank yalnız yaşam semtlerinde: sanayi ve kırsalda yok.
    expect(DISTRICT_STYLE.industry.benchEvery).toBe(0);
    expect(DISTRICT_STYLE.village.benchEvery).toBe(0);
    // Çit de semt kimliğiyle değişir: sanayi sac, lüks yüksek çalı, ev semti ahşap çit.
    expect(styleOf('industry').fence).toBe('metal');
    expect(styleOf('luxury').fence).toBe('hedge');
    expect(styleOf('houses').fence).toBe('picket');
    expect(styleOf('luxury').fenceH).toBeGreaterThan(styleOf('houses').fenceH);
    expect(styleOf('industry').fenceH).toBeGreaterThan(styleOf('village').fenceH);
  });

  it('kaldırım genişliği semt kimliğiyle ölçeklenir', () => {
    const w = (k: DistrictKind) => sidewalkWidth(RC.Arterial, 'collector', k);
    expect(w('center')).toBeGreaterThan(w('houses'));
    expect(w('houses')).toBeGreaterThan(w('village'));
    expect(w('luxury')).toBeGreaterThan(w('industry'));
    // En dar kaldırım bile yaya için kalır; otobanın kaldırımı yoktur.
    for (const k of kinds) expect(w(k)).toBeGreaterThanOrEqual(1.1);
    expect(sidewalkWidth(RC.Highway, 'collector', 'center')).toBe(0);
  });

  it('semt merkezleri şehir planında lüks konutla birlikte durur', () => {
    expect(districts.some((d) => d.kind === 'luxury')).toBe(true);
    const center = districts.find((d) => d.kind === 'center')!;
    for (const d of districts) {
      // Semt merkezi kendi türünü verir (en yakın semt kendisidir).
      expect(districtKindAt(districts, d.x, d.z), d.id).toBe(d.kind);
      if (d !== center) expect(Math.hypot(d.x - center.x, d.z - center.z)).toBeGreaterThan(120);
    }
    // Şehir dışında semt yok: kırsal varsayılan kimliğe düşer.
    expect(districtKindAt(districts, 1e5, 1e5)).toBeNull();
    expect(styleOf(null).walk).toBe(DISTRICT_STYLE.village.walk);
  });

  it('trafik türü semt karışımından seçilir', () => {
    const share = (k: DistrictKind, type: string) => {
      let n = 0;
      for (let i = 0; i < 200; i++) if (trafficType(k, (i + 0.5) / 200) === type) n++;
      return n / 200;
    };
    // Merkezde taksi ağırlığı ev semtinden, sanayide van/pickup ağırlığı merkezden fazla.
    expect(share('center', 'taxi')).toBeGreaterThan(share('houses', 'taxi'));
    expect(share('center', 'taxi')).toBeGreaterThan(share('village', 'taxi'));
    expect(share('industry', 'van')).toBeGreaterThan(share('center', 'van'));
    // Lüks konutta spor araç payı yüksek, sanayide neredeyse hiç yok.
    expect(share('luxury', 'sport')).toBeGreaterThan(share('industry', 'sport'));
    // Her tür her semtte bulunur ve toplam pay 1'dir.
    for (const k of kinds) {
      let total = 0;
      for (const t of ['sedan', 'suv', 'taxi', 'van', 'sport', 'police'] as const) {
        const s = share(k, t);
        expect(s, `${k}/${t}`).toBeGreaterThan(0);
        total += s;
      }
      expect(total, k).toBeCloseTo(1, 5);
    }
  });

  it('yaya davranışı semte göre değişir', () => {
    // Aynı rastgele değerde (koşu yok) merkez yayası kırsaldan hızlıdır.
    const hizli = pedTrait('center', 0.5, 0.99);
    const yavas = pedTrait('village', 0.5, 0.99);
    expect(hizli.speedMul).toBeGreaterThan(yavas.speedMul);
    expect(hizli.jog).toBe(false);
    // Lüks konutta koşucu oranı yüksek; kırsal ve sanayide koşucu yok.
    expect(pedTrait('luxury', 0.5, 0.1).jog).toBe(true);
    expect(pedTrait('village', 0.5, 0.1).jog).toBe(false);
    expect(pedTrait('industry', 0.5, 0.1).jog).toBe(false);
    // Koşan yaya aynı hızda yürüyenden hızlıdır (×1,45).
    expect(pedTrait('luxury', 0.5, 0.1).speedMul).toBeCloseTo(pedTrait('luxury', 0.5, 0.99).speedMul * 1.45, 5);
  });
});

describe('sokak boşlukları', () => {
  it('boş kalan parseller belirlenir ve zeminle doldurulur', () => {
    const empty = emptyParcels(WM.parcels);
    expect(empty.length).toBeGreaterThan(0);
    for (const p of empty) {
      expect(EMPTY_PARCEL_USES.has(p.use)).toBe(true);
      // Bu parsellere bina kurulmaz; boş arsa çıplak kalmaz (zemin kaplaması çizilir).
      expect(WM.buildings.some((b) => b.parcel === p)).toBe(false);
    }
  });

  it('boşta biten yollar dönüş başıyla kapatılır', () => {
    // Tek kenara bağlı ve çıkmaz sokak olmayan düğümler yol ucu sayılır.
    const nodes = [{ id: 0, x: 0, z: 0, edges: [0] }, { id: 1, x: 10, z: 0, edges: [0, 1] }, { id: 2, x: 20, z: 0, edges: [1] }];
    const edges = [{ id: 0, street: 'lane' }, { id: 1, street: 'close' }];
    expect(roadEnds(nodes, edges).map((n) => n.id)).toEqual([0]);
    const net = WM.roads;
    for (const nd of roadEnds(net.nodes, net.edges)) {
      expect(nd.edges).toHaveLength(1);
      expect(net.edges[nd.edges[0]].street).not.toBe('close');
    }
  });

  it('kopuk kaldırım köşeleri doldurulur', () => {
    // Dik kesişen iki yolun köşesi doldurulur; düz devam eden yol köşe değildir.
    const corner = sidewalkCorners(
      [{ id: 0, x: 0, z: 0, edges: [0, 1] }],
      [
        { id: 0, a: 0, b: 1, xs: [0, 20], zs: [0, 0], cls: RC.Street, deck: [0, 0] },
        { id: 1, a: 0, b: 2, xs: [0, 0], zs: [0, 20], cls: RC.Street, deck: [0, 0] },
      ],
    );
    expect(corner).toHaveLength(1);
    expect(corner[0].node).toBe(0);
    expect(corner[0].a).not.toBe(corner[0].b);
    const straight = sidewalkCorners(
      [{ id: 0, x: 0, z: 0, edges: [0, 1] }],
      [
        { id: 0, a: 0, b: 1, xs: [0, 20], zs: [0, 0], cls: RC.Street, deck: [0, 0] },
        { id: 1, a: 0, b: 2, xs: [0, -20], zs: [0, 0], cls: RC.Street, deck: [0, 0] },
      ],
    );
    expect(straight).toHaveLength(0);
    // Şehirdeki her kavşak köşesi iki farklı yaya yoluna aittir.
    const net = WM.roads;
    const corners = sidewalkCorners(net.nodes, net.edges);
    expect(corners.length).toBeGreaterThan(0);
    for (const c of corners) {
      expect(c.a).not.toBe(c.b);
      expect(net.edges[c.a].cls).not.toBe(RC.Highway);
      expect(net.edges[c.b].cls).not.toBe(RC.Highway);
      expect(net.nodes[c.node].edges.length).toBeGreaterThanOrEqual(2);
    }
  });
});
