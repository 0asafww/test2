// Satılık evler: ilanlar (HOUSES) şehir planındaki kendi parsellerine kurulur.
// Evin dış görünüşü, kapısı, çiti/bahçesi ve harita işaretçisi aynı yerden
// (houseSites) türer; bu test bu bağı doğrular.
import { describe, expect, it } from 'vitest';
import { WM } from '../worldmap';
import { HOUSES, houseSites, houseSite, houseDoor, houseSpotLabel, houseSpotColor } from '../housing';
import { HOME_PARCEL_USES, insideParcel } from '../urbanparcels';

const sites = houseSites();
const parcels = WM.parcels.filter((p) => HOME_PARCEL_USES.has(p.use));

describe('satılık evler', () => {
  it('her ilan şehir planındaki kendi parsline (forsale) kurulur', () => {
    expect(sites).toHaveLength(HOUSES.length);
    expect(parcels.length).toBeGreaterThanOrEqual(HOUSES.length);
    const used = new Set<number>();
    for (const s of sites) {
      const par = WM.parcels[s.parcel];
      expect(par.use).toBe('forsale');
      expect(used.has(par.id)).toBe(false);
      used.add(par.id);
      // semt adı parselin gerçek semti
      expect(s.district).toBe(par.district.name);
      // gövde köşeleri ve çit köşeleri arsa çokgeninin içinde (komşuya taşmaz)
      const pts: [number, number][] = [
        [-s.w / 2, s.frontZ], [s.w / 2, s.frontZ], [s.w / 2, s.frontZ + s.d], [-s.w / 2, s.frontZ + s.d],
        [-s.plotW / 2, 0.35], [s.plotW / 2, 0.35], [s.plotW / 2, s.backZ], [-s.plotW / 2, s.backZ],
      ];
      for (const [lx, lz] of pts) {
        const x = s.x + lx * s.ca + lz * s.sa, z = s.z - lx * s.sa + lz * s.ca;
        expect(insideParcel(par.polygon, { x, z }), `ev ${s.i} köşe ${lx},${lz}`).toBe(true);
      }
    }
    // kullanılmayan satılık arsa kalmaz
    for (const p of parcels) expect(used.has(p.id), `arsa ${p.id}`).toBe(true);
  });

  it('kapı evin önünde, avlunun içinde ve sokağa bakar', () => {
    for (const s of sites) {
      const par = WM.parcels[s.parcel];
      const door = houseDoor(s.i);
      expect(door.x).toBeCloseTo(s.doorX, 6);
      expect(door.z).toBeCloseTo(s.doorZ, 6);
      // yerel konum: kapı ön duvarın yol tarafında, çitin içinde, ortada
      const dx = door.x - s.x, dz = door.z - s.z;
      const lx = dx * s.ca - dz * s.sa, lz = dx * s.sa + dz * s.ca;
      expect(Math.abs(lx)).toBeLessThan(0.2);
      expect(lz).toBeLessThan(s.frontZ);
      expect(lz).toBeGreaterThan(0.6);
      // gövde merkezinden kapıya yön, parselin içe bakan yönünün tersidir (yol tarafı)
      const cx = door.x - s.cx, cz = door.z - s.cz;
      expect(-(cx * par.inward.x + cz * par.inward.z)).toBeGreaterThan(s.d / 2);
      // oyuncu yönü sokağa bakar
      expect(Math.sin(door.yaw) * par.inward.x + Math.cos(door.yaw) * par.inward.z).toBeLessThan(-0.9);
      // harita/etkileşim noktası kapıyı gösterir
      const site = houseSite(s.i)!;
      expect(site.doorX).toBeCloseTo(door.x, 6);
      expect(site.doorZ).toBeCloseTo(door.z, 6);
      expect(houseSpotLabel(s.i, false)).toContain('Satılık');
      expect(houseSpotLabel(s.i, true)).toContain('Evin');
      expect(houseSpotColor(true)).not.toBe(houseSpotColor(false));
    }
  });

  it('evler karada, birbirinden ayrı ve yola yürüme mesafesinde', () => {
    for (let i = 0; i < sites.length; i++) {
      const s = sites[i];
      expect(WM.map.isWater(s.cx, s.cz), `ev ${s.i}`).toBe(false);
      expect(s.y0).toBeGreaterThan(0.9);
      expect(s.w).toBeGreaterThan(5.5);
      expect(s.d).toBeGreaterThan(5.5);
      // kapı bir yol ağzına komşu: yaya olarak ulaşılabilir
      const hit = WM.roads.nearest(s.doorX, s.doorZ, 70, true);
      expect(hit, `ev ${s.i} yol`).not.toBeNull();
      for (let j = i + 1; j < sites.length; j++) {
        expect(Math.hypot(s.cx - sites[j].cx, s.cz - sites[j].cz), `ev ${s.i}/${sites[j].i}`).toBeGreaterThan(20);
      }
    }
  });
});
