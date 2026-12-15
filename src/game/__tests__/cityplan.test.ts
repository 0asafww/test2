import { describe, expect, it } from 'vitest';
import { WM } from '../worldmap';
import { RC, signalPhase } from '../roadnet';
import { districtAt, sidewalkWidth, streetWidths } from '../urbanlayout';
import { insideParcel, polygonsOverlap, urbanColors, JOB_PARCEL_USES } from '../urbanparcels';

const city = WM.roads.city!;
const districts = city.districts;

describe('city plan', () => {
  it('is built from a designed street tree, not scattered nodes', () => {
    expect(city.streets.length).toBeGreaterThan(28);
    expect(city.anchors.length).toBeGreaterThanOrEqual(38);
    const kinds = new Set(city.streets.map((s) => s.kind));
    expect(kinds.has('boulevard')).toBe(true);
    expect(kinds.has('lane')).toBe(true);
    expect(kinds.has('promenade')).toBe(true);
    expect(city.roundabout).not.toBeNull();
  });

  it('organizes districts of several kinds around a center', () => {
    expect(districts.length).toBeGreaterThan(7);
    for (const k of ['center', 'apartments', 'houses', 'industry', 'coast'] as const) expect(districts.some((d) => d.kind === k)).toBe(true);
    const center = districts.find((d) => d.kind === 'center')!;
    for (const d of districts) if (d !== center) expect(Math.hypot(d.x - center.x, d.z - center.z)).toBeGreaterThan(120);
  });

  it('keeps every planned street open and aligned with the road network', () => {
    expect(city.streets.length).toBeGreaterThan(28);
    const net = WM.roads;
    const plannedEdges = net.edges.filter((e) => e.street);
    expect(plannedEdges.length).toBeGreaterThan(24);
    for (const e of plannedEdges) {
      expect(e.deck.every((d) => d === 0), `edge ${e.id}`).toBe(true);
      for (let i = 1; i < e.xs.length; i++) {
        const d = Math.hypot(e.xs[i] - e.xs[i - 1], e.zs[i] - e.zs[i - 1]);
        expect(Math.abs(e.ys[i] - e.ys[i - 1]) / d, `edge ${e.id} at ${i}`).toBeLessThan(0.22);
      }
      const mid = e.xs.length >> 1;
      const hit = net.nearest(e.xs[mid], e.zs[mid], 20);
      expect(hit && hit.d, `edge ${e.id}`).toBeLessThan(1.6);
    }
  });

  it('uses the street plan for the play network and keeps links drivable', () => {
    for (const s of city.streets) {
      const [a, b] = s.points.length < 2 ? [s.points[0], s.points[0]] : [s.points[0], s.points[s.points.length - 1]];
      for (const end of [a, b]) {
        const hit = WM.roads.nearest(end.x, end.z, 26, false);
        expect(hit, `street ${s.kind} endpoint`).not.toBeNull();
        expect(hit!.d, `street ${s.kind} endpoint`).toBeLessThan(7);
      }
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeLessThan(240);
    }
    expect(WM.roads.hubs.some((h) => h.kind === 'city' && h.node >= 0)).toBe(true);
  });

  it('favors district character over identical repetition', () => {
    const kind = (id: string) => districts.find((d) => d.id === id)!.kind;
    expect(kind('core')).toBe('center');
    expect(city.streets.filter((s) => s.kind === 'close').length).toBeGreaterThan(0);
    expect(city.streets.filter((s) => s.kind === 'service').length).toBeGreaterThan(0);
    expect(districts.filter((d) => d.kind === 'coast').length).toBeGreaterThan(0);
  });

  it('measures sidewalks against the street, not a global value', () => {
    expect(sidewalkWidth(RC.Arterial, 'promenade')).toBeGreaterThan(sidewalkWidth(RC.Street, 'close'));
    expect(sidewalkWidth(RC.Highway)).toBe(0);
    expect(streetWidths.promenade).toBeGreaterThan(streetWidths.lane);
  });

  it('exposes phases for both signal groups over one cycle', () => {
    const s = { node: 1, offset: 0, approaches: [{ edge: 0, group: 0 as const, tx: 0, tz: 1, stop: 9 }, { edge: 1, group: 1 as const, tx: 1, tz: 0, stop: 9 }] };
    expect(signalPhase(s, 0, 0)).toBe(2);
    expect(signalPhase(s, 1, 0)).toBe(0);
    expect(signalPhase(s, 0, 10)).toBe(1);
    expect(signalPhase(s, 0, 14)).toBe(0);
  });
});

describe('parcels and buildings', () => {
  it('sits every building on its own parcel, facing the road', () => {
    expect(WM.parcels.length).toBeGreaterThan(120);
    expect(WM.buildings.length).toBeGreaterThan(70);
    const poly = WM.parcels.map((p) => p.polygon);
    for (let i = 0; i < poly.length - 1; i++) for (let j = i + 1; j < poly.length; j++) expect(polygonsOverlap(poly[i], poly[j]), `parcel ${i}/${j}`).toBe(false);
    for (const b of WM.buildings) {
      expect(insideParcel(b.parcel.polygon, { x: b.x, z: b.z }), `building ${b.seed}`).toBe(true);
      expect(b.h).toBeGreaterThan(2.4);
      expect(b.color.every((c) => c >= -0.02 && c <= 1.05)).toBe(true);
      expect(b.roof).not.toBeFalsy();
    }
    for (const p of WM.parcels) {
      const d = districtAt(districts, p.center.x, p.center.z);
      expect(d).toBeTruthy();
      if (d!.kind !== 'coast' || p.use !== 'access') expect(p.depth).toBeGreaterThan(11);
      if (p.use === 'beach' || p.use === 'cafe') expect(d!.kind).toBe('coast');
      if (p.use === 'warehouse') expect(d!.kind).toBe('industry');
    }
  });

  it('reserves civic ground near the plan instead of packing it with lots', () => {
    const uses = new Set(WM.parcels.map((p) => p.use));
    for (const u of ['park', 'square', 'parking', 'school', 'access'] as const) expect(uses.has(u), u).toBe(true);
    for (const d of districts) {
      const civic = WM.parcels.filter((p) => p.district.id === d.id && ['park', 'square', 'parking', 'green', 'school', 'access'].includes(p.use));
      const total = WM.parcels.filter((p) => p.district.id === d.id).length;
      if (civic.length > 0 && total > 1) expect(civic.length).toBeLessThan(total);
    }
  });

  it('paints districts with their own palettes', () => {
    expect(urbanColors.office[2]).toBeGreaterThan(urbanColors.apartment[2]);
    expect(urbanColors.warehouse.every((c) => c > 0.2 && c < 0.7)).toBe(true);
  });

  it('spawns the player on a planned street', () => {
    const start = WM.locs.start;
    expect(WM.roads.nearest(start[0], start[1], 24, false)?.d).toBeLessThan(20);
  });

  it('keeps job buildings on their own parcels and off city lots', () => {
    const job = WM.parcels.filter((p) => JOB_PARCEL_USES.has(p.use));
    for (const u of ['cargo', 'tow', 'pizzeria', 'depot'] as const) expect(job.some((p) => p.use === u), u).toBe(true);
    for (let i = 0; i < job.length; i++) for (let j = i + 1; j < job.length; j++) expect(polygonsOverlap(job[i].polygon, job[j].polygon)).toBe(false);
    for (const b of WM.buildings) for (const p of job) expect(insideParcel(p.polygon, b)).toBe(false);
  });
});
