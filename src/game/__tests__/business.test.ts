// İşletme binaları: kafe/restoran, berber, market ve banka şehirdeki gerçek
// binalardır; her işletme için tek mekân vardır (ikinci mekân açılmaz).
// Harita işaretçisi binanın kapısında, çıkış kapısı sokağa bakar; iç mekân
// (tezgâh, koltuk, raf, ATM) tanımlı ve hizmetler orada çalışır.
import { describe, expect, it } from 'vitest';
import { BIZ_SPECS, BIZ_INTERIOR, bizDoor, type BizSpec } from '../business';
import { BIZ, WM } from '../worldmap';
import { CAFE, VENUES } from '../physics';
import { ROOMS } from '../venuedef';
import { buildSpots } from '../world';
import { siteByVenue } from '../sitemap';

const ids = Object.keys(BIZ_SPECS) as (keyof typeof BIZ_SPECS)[];
const roadDist = (p: [number, number]) => WM.roads.nearest(p[0], p[1], 200, false)?.d ?? 999;
const land = (p: [number, number]) => !WM.map.isWater(p[0], p[1]) && WM.map.inBounds(p[0], p[1]);

describe('işletme binaları', () => {
  it('her işletme şehirde tek gerçek binaya sahiptir', () => {
    expect(ids).toHaveLength(5);
    for (const id of ['bank', 'cafe', 'restaurant', 'barber', 'market'] as const) expect(ids).toContain(id);
    // Eski yol kenarı işaretçileri kalktı: aynı işletme için ikinci mekân yok.
    const worldSpots = buildSpots();
    // Kafe kendi binasıdır; harita işaretçisi Businesses'tan gelir (Site'da yok).
    expect(worldSpots.filter((s) => s.id === 'cafe')).toHaveLength(0);
    // Bank/restoran/berber/market şehir planındaki Site yapısının kapısıdır:
    // harita işaretçisi tam bir kez, sitenin kapı noktasında ve çıkış yönü aynı.
    for (const id of ['bank', 'restaurant', 'barber', 'market'] as const) {
      const site = siteByVenue(id);
      expect(site, id).toBeTruthy();
      const sp = worldSpots.filter((s) => s.id === id);
      expect(sp, id).toHaveLength(1);
      expect(Math.hypot(sp[0].x - site!.x, sp[0].z - site!.z), id).toBe(0);
      expect(Math.hypot(site!.x - BIZ[id].x, site!.z - BIZ[id].z), id).toBe(0);
      const da = site!.doorYaw - bizDoor(id).exit.yaw;
      expect(Math.abs(Math.atan2(Math.sin(da), Math.cos(da))), id).toBeLessThan(1e-6);
    }
    // Bina yerleri şehir planındaki mekân kayıtlarıyla aynı (banka hedefi dahil).
    for (const id of ids) {
      const site = BIZ[id];
      expect(Math.hypot(WM.locs[id][0] - site.x, WM.locs[id][1] - site.z), id).toBe(0);
    }
  });

  it('binalar kuru, yola yakın ve birbirinden ayrı yerlerdedir', () => {
    const spots: [number, number][] = [];
    for (const id of ids) {
      const sp = BIZ_SPECS[id], site = BIZ[id];
      expect(land([site.x, site.z]), id).toBe(true);
      expect(roadDist([site.x, site.z]), id).toBeLessThan(40);
      // Harita işaretçisi binanın kapısında: ön yüzün hemen önünde (ön saha).
      const door = bizDoor(id);
      expect(land(door.spot), id).toBe(true);
      expect(roadDist(door.spot), id).toBeLessThan(40);
      const fx = Math.sin(site.yaw), fz = Math.cos(site.yaw);
      // Kutu merkezi yerel +z (yoldan uzağa) yönünde D/2 içeride.
      const bcx = site.x + fx * sp.d / 2, bcz = site.z + fz * sp.d / 2;
      const along = (door.spot[0] - bcx) * fx + (door.spot[1] - bcz) * fz;
      expect(along, id).toBeLessThan(-sp.d / 2);
      // Çıkış kapısı, kapı işaretçisinin sokağa bakan tarafında kalır.
      const back = (door.exit.x - door.spot[0]) * fx + (door.exit.z - door.spot[1]) * fz;
      expect(back, id).toBeLessThan(-0.2);
      expect(Math.hypot(door.exit.x - door.spot[0], door.exit.z - door.spot[1]), id).toBeLessThan(2.5);
      // Oyuncu çıkışta sokağa bakar: ileri yön yerel -z (yola doğru).
      const ex = Math.sin(door.exit.yaw), ez = Math.cos(door.exit.yaw);
      expect(ex * fx + ez * fz, id).toBeLessThan(-0.9);
      spots.push(door.spot);
    }
    // İkinci mekân yok: işaretçiler birbirinden uzak (farklı semtlerde).
    for (let i = 0; i < spots.length; i++) for (let j = i + 1; j < spots.length; j++) {
      expect(Math.hypot(spots[i][0] - spots[j][0], spots[i][1] - spots[j][1])).toBeGreaterThan(40);
    }
  });

  it('iç mekân (tezgâh, koltuk, raf, ATM) ve hizmetler tanımlıdır', () => {
    for (const id of ids) {
      const v = BIZ_INTERIOR(id), sp: BizSpec = BIZ_SPECS[id];
      expect(v, id).toBeTruthy();
      expect(v.hx, id).toBeGreaterThan(4);
      expect(v.hz, id).toBeGreaterThan(4);
      if (id === 'cafe') {
        expect(v).toBe(CAFE);
      } else {
        const venue = sp.venue as keyof typeof VENUES;
        expect(VENUES[venue], id).toBeTruthy();
        const room = ROOMS[venue];
        expect(room, id).toBeTruthy();
        // Oda boş kutu değil: tabela, tezgâh/raf/ATM/koltuk eşyaları var.
        expect(room!.items.length, id).toBeGreaterThan(10);
        expect(room!.items.some((i) => i.k === 'sign'), id).toBe(true);
      }
    }
    // Hizmet noktaları iç mekânda: banka (gişe/ATM), berber (koltuk), market (raf/kasa).
    expect(ROOMS.bank!.items.some((i) => i.k === 'box' && i.w <= 1.3 && i.h <= 1.7), 'atm').toBe(true);
    expect(ROOMS.barber!.items.some((i) => i.k === 'prop' && i.name === 'f_chairDesk'), 'berber koltuğu').toBe(true);
    expect(ROOMS.market!.items.some((i) => i.k === 'prop' && i.name === 'f_desk'), 'market kasası').toBe(true);
    expect(ROOMS.restaurant!.items.some((i) => i.k === 'prop' && i.name === 'f_tableRound'), 'restoran masası').toBe(true);
  });
});
