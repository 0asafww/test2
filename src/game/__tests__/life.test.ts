// NPC günlük yaşamı: ev/iş/uğrak kapıları gerçek bina kapılarıdır; günlük
// program (sabah evden çıkış → iş, akşam işten çıkış → uğrak → ev), bina içi
// kalma, görev merkezleri (polis/sağlık/itfaiye) ve meslek park noktaları.
import { describe, expect, it } from 'vitest';
import { CAFE, VENUES, type VenueId } from '../physics';
import { ROOMS } from '../venuedef';
import { WM } from '../worldmap';
import { houseDoor, houseSites } from '../housing';
import { BIZ_SPECS, bizDoor } from '../business';
import { buildSpots } from '../world';
import {
  doorSets, pickSched, routineGoal, stayUntil, insideAt, dutyCenter, jobPark, isDoorSpot,
  WORK_IDS, VISIT_IDS, type DoorSets,
} from '../life';

const land = (x: number, z: number) => !WM.map.isWater(x, z) && WM.map.inBounds(x, z);
const roadDist = (x: number, z: number) => WM.roads.nearest(x, z, 200, false)?.d ?? 999;
const bizIds = ['cafe', 'restaurant', 'barber', 'market', 'bank'] as const;

function realSpots() {
  return [
    ...bizIds.map((id) => { const p = bizDoor(id).spot; return { id, x: p[0], z: p[1] }; }),
    ...houseSites().map((s) => { const d = houseDoor(s.i); return { id: 'ev' + s.i, x: d.x, z: d.z }; }),
    ...buildSpots().map((s) => ({ id: s.id, x: s.x, z: s.z })),
  ];
}

describe('NPC günlük yaşamı', () => {
  it('ev, iş ve uğrak kapıları gerçek bina kapılarıdır', () => {
    const spots = realSpots();
    const sets: DoorSets = doorSets(spots);
    // Ev kapıları satılık evlerin gerçek kapılarıdır (hepsi haritada, kuru).
    expect(sets.homes.length).toBe(houseSites().length);
    for (const s of houseSites()) {
      const hd = houseDoor(s.i);
      const d = sets.homes.find((q) => q.id === 'ev' + s.i);
      expect(d, 'ev' + s.i).toBeTruthy();
      expect(d!.x).toBeCloseTo(hd.x, 6); expect(d!.z).toBeCloseTo(hd.z, 6);
      expect(d!.yaw).toBeCloseTo(hd.yaw, 6);
      expect(d!.node).toBeGreaterThanOrEqual(0);
    }
    // İşletme binalarının kapıları iş ve uğrak kapısı olarak bulunur (gerçek bina kapısı).
    for (const id of bizIds) {
      const door = bizDoor(id), sp = BIZ_SPECS[id];
      const wp = sets.works.find((q) => q.id === id && Math.abs(q.x - door.spot[0]) < 1e-6 && Math.abs(q.z - door.spot[1]) < 1e-6);
      expect(wp, id).toBeTruthy();
      expect(wp!.name).toBeTruthy();
      expect(sp.name.length).toBeGreaterThan(3);
      expect(wp!.yaw).toBeCloseTo(door.exit.yaw, 6);
      expect(sets.visits.some((q) => q.id === id && Math.abs(q.x - door.spot[0]) < 1e-6 && Math.abs(q.z - door.spot[1]) < 1e-6), id).toBe(true);
    }
    // Tüm kapılar kuru, haritada ve bir yola yakın; aynı kapı iki kez sayılmaz.
    const keys = new Set<string>();
    for (const d of [...sets.homes, ...sets.works]) {
      expect(land(d.x, d.z), d.id).toBe(true);
      expect(roadDist(d.x, d.z), d.id).toBeLessThan(60);
      expect(d.node).toBeGreaterThanOrEqual(0);
      const k = d.id + ':' + Math.round(d.x) + ',' + Math.round(d.z);
      expect(keys.has(k), k).toBe(false);
      keys.add(k);
    }
    for (const d of sets.visits) expect((VISIT_IDS as readonly string[]).includes(d.id), d.id).toBe(true);
    for (const d of sets.works) expect((WORK_IDS as readonly string[]).includes(d.id), d.id).toBe(true);
    // Kapı noktası tanıma: ev kapısı ve işletme kapısı; rastgele nokta değil.
    expect(isDoorSpot('ev3')).toBe(true);
    expect(isDoorSpot('bank')).toBe(true);
    expect(isDoorSpot('cafe')).toBe(true);
    expect(isDoorSpot('fuel')).toBe(false);
    expect(isDoorSpot('save')).toBe(false);
  });

  it('sakinin kapıları ev, iş ve uğrak yerinden seçilir', () => {
    const sets = doorSets(realSpots());
    expect(sets.homes.length).toBeGreaterThan(0);
    const sc = pickSched(sets, sets.homes[0].x, sets.homes[0].z, () => 0.5);
    expect(sc).not.toBeNull();
    expect(sets.homes).toContain(sc!.home);
    expect(sets.works).toContain(sc!.work);
    expect(sets.visits).toContain(sc!.visit);
    // Ev, iş ve uğrak ayrı kapılardır.
    expect(sc!.work.id).not.toBe(sc!.home.id);
    expect(sc!.visit.id).not.toBe(sc!.work.id);
    // Ev/iş/uğrak kapıları bir mekânın iç mekânıyla uyumludur (mekânlar tanımlı).
    for (const d of sets.works) {
      if ((bizIds as readonly string[]).includes(d.id)) {
        const venue = BIZ_SPECS[d.id as keyof typeof BIZ_SPECS].venue;
        if (venue === 'cafe') { expect(CAFE, d.id).toBeTruthy(); continue; }
        expect(VENUES[venue as VenueId], d.id).toBeTruthy();
        expect(ROOMS[venue as VenueId], d.id).toBeTruthy();
      }
    }
  });

  it('günlük program: sabah iş, akşam uğrak, gece ev', () => {
    const sets = doorSets(realSpots());
    const sc = { home: sets.homes[0], work: sets.works[0], visit: sets.visits[0] };
    const g7 = routineGoal(sc, 7)!;
    expect(g7.name).toBe('iş'); expect(g7.door).toBe(sc.work);
    const g18 = routineGoal(sc, 18)!;
    expect(g18.name).toBe('ziyaret'); expect(g18.door).toBe(sc.visit);
    const g22 = routineGoal(sc, 22)!;
    expect(g22.name).toBe('ev'); expect(g22.door).toBe(sc.home);
    expect(routineGoal(sc, 12)).toBeNull();
    expect(routineGoal(sc, 20)).toBeNull();
    // Saat negatif ya da 24+ olsa da normalize edilir.
    expect(routineGoal(sc, 31)!.name).toBe('iş');
    expect(routineGoal(sc, -2)!.name).toBe('ev');
    // Pencere kapansa da yol üstündeki sakin hedefini kaybetmez.
    expect(routineGoal(sc, 10, 'iş')!.name).toBe('iş');
    expect(routineGoal(sc, 5.7, 'ev')!.name).toBe('ev');
    expect(routineGoal(sc, 21, 'ziyaret')!.name).toBe('ziyaret');
    // İş bitince (17.5) yeni hedef akşam uğrağıdır; ziyaret bittiğinde (21.3) hedef yok.
    expect(routineGoal(sc, 17.6, 'iş')!.name).toBe('ziyaret');
    expect(routineGoal(sc, 12, 'ziyaret')).toBeNull();
    // Bina içi kalma: iş 17.5'e, ev 6.5'e kadar; akşam uğrak 21.3'e kadar.
    expect(stayUntil('iş')).toBe(17.5);
    expect(stayUntil('ziyaret')).toBe(21.3);
    expect(stayUntil('ev')).toBe(6.5);
    const inWork = insideAt(sc, 10)!;
    expect(inWork.name).toBe('iş'); expect(inWork.door).toBe(sc.work); expect(inWork.until).toBe(17.5);
    const inHome = insideAt(sc, 2)!;
    expect(inHome.name).toBe('ev'); expect(inHome.door).toBe(sc.home); expect(inHome.until).toBe(6.5);
    expect(insideAt(sc, 18)).toBeNull();
    expect(insideAt(sc, 21)).toBeNull();
  });

  it('görevli kendi merkezinde nöbet tutar (polis, sağlık, itfaiye)', () => {
    const spots = [
      { id: 'police', x: 10, z: 0 }, { id: 'hospital', x: 100, z: 0 },
      { id: 'firestation', x: 500, z: 0 }, { id: 'hospital', x: 90, z: 10 },
    ];
    const pol = dutyCenter('police', spots, 0, 0)!;
    expect(pol.kind).toBe('police'); expect([pol.x, pol.z]).toEqual([10, 0]);
    expect(pol.ped).toBe('cop'); expect(pol.stands.length).toBeGreaterThan(0);
    const med = dutyCenter('med', spots, 0, 0)!;
    expect(med.kind).toBe('med'); expect([med.x, med.z]).toEqual([90, 10]);
    expect(med.ped).toBe('doc'); expect(med.name).toBe('Sağlıkçı');
    // İtfaiye: en yakın merkez seçilir; şehirde istasyon uzaktaysa en yakın hastane.
    const fireStation = dutyCenter('fire', spots, 490, 0)!;
    expect([fireStation.x, fireStation.z]).toEqual([500, 0]);
    expect(fireStation.name).toBe('İtfaiyeci'); expect(fireStation.ped).toBe('doc');
    const fireHospital = dutyCenter('fire', spots, 5, 0)!;
    expect([fireHospital.x, fireHospital.z]).toEqual([90, 10]);
    expect(fireHospital.park).toEqual([90 - 14, 10 - 3]);
    expect(fireHospital.stands.length).toBeGreaterThan(0);
    // Karakol yoksa polis merkezi yoktur (rastgele yer açılmaz).
    expect(dutyCenter('police', [{ id: 'hospital', x: 0, z: 0 }], 0, 0)).toBeNull();
  });

  it('meslekler kendi park/merkez noktasından başlar ve oraya döner', () => {
    const taxi = jobPark('taxi'), garbage = jobPark('garbage');
    expect(taxi).not.toBeNull();
    expect(garbage).not.toBeNull();
    for (const p of [taxi!, garbage!]) {
      expect(land(p.x, p.z)).toBe(true);
      expect(roadDist(p.x, p.z)).toBeLessThan(30);
      expect(Number.isFinite(p.yaw)).toBe(true);
      expect(WM.roads.groundAt(p.x, p.z)).toBeGreaterThanOrEqual(0.5);
    }
    // Taksi durağı ile çöp toplama merkezi ayrı yerlerdedir.
    expect(Math.hypot(taxi!.x - garbage!.x, taxi!.z - garbage!.z)).toBeGreaterThan(40);
    // Çöp toplama noktası sanayi bölgesine (hedefe) taksi durağından yakındır.
    const ind = (WM.roads.city?.districts ?? []).find((d) => d.kind === 'industry');
    if (ind) {
      expect(Math.hypot(garbage!.x - ind.x, garbage!.z - ind.z))
        .toBeLessThan(Math.hypot(taxi!.x - ind.x, taxi!.z - ind.z));
    }
    // Kaçınılacak noktadan uzakta seçilir.
    const avoid: [number, number] = [taxi!.x, taxi!.z];
    const g2 = jobPark('garbage', [avoid]);
    expect(g2).not.toBeNull();
    expect(Math.hypot(g2!.x - avoid[0], g2!.z - avoid[1])).toBeGreaterThanOrEqual(70);
  });
});
