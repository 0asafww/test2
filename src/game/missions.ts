import type { Game } from './Game';
import { LOC } from './world';
import { ROADS, type RoadSpot } from './roadgraph';
import { WM } from './worldmap';
import { rand } from './physics';
import type { Car, Ped } from './types';

export interface Step {
  text: string;
  start?: () => void;
  update: (dt: number) => boolean;
  markers?: () => [number, number][];
}
export interface Mission {
  title: string;
  reward: number;
  steps: Step[];
  setup?: (retry: boolean) => void;
  cleanup?: () => void;
}
type Lines = [string, string][];

export function buildMissions(g: Game): Mission[] {
  const dist = (p: [number, number]) => Math.hypot(g.player.x - p[0], g.player.z - p[1]);
  const goto = (text: string, pos0: [number, number], r: number, needCar = false, start?: () => void): Step => {
    let pos = pos0; // ilk kullanımda binadan/sudan serbest en yakın noktaya taşınır
    const fix = () => { if (pos === pos0) pos = g.snapFree(pos0[0], pos0[1], 1.8); return pos; };
    return { text, start: () => { fix(); start?.(); }, markers: () => [fix()], update: () => dist(fix()) < r && (!needCar || !!g.inCar) };
  };
  const dlg = (lines: Lines, focus?: () => [number, number]): Step => ({
    text: '', start: () => g.startDialog(lines, true, focus), update: () => !g.dialog.active,
  });

  let casePos0: [number, number] | null = null;
  const casePos = (): [number, number] => (casePos0 ??= g.snapFree(LOC.garage[0], LOC.garage[1] - 4, 1.8));
  const nodeXY = (id: number): [number, number] => [ROADS.nodes[id].x, ROADS.nodes[id].z];
  const laneAt = (id: number, k = 3): RoadSpot => {
    const n = WM.roads.nodes[id], eid = n.edges[0], e = WM.roads.edges[eid], dir = e.a === id ? 1 : -1;
    const i = Math.max(0, Math.min(e.xs.length - 1, (dir > 0 ? 0 : e.xs.length - 1) + dir * k));
    return ROADS.spotAt(eid, i, dir);
  };
  const raceTime = (pts: [number, number][]) => {
    let len = 0;
    for (let i = 1; i < pts.length; i++) { const r = ROADS.route(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); if (r) for (let j = 1; j < r.length; j++) len += Math.hypot(r[j][0] - r[j - 1][0], r[j][1] - r[j - 1][1]); }
    return Math.max(80, Math.round(len / 13) + 25);
  };
  const gunmen = (pts: [number, number][], wpn = 1) => pts.map(([x, z], i) => g.spawnPed('gang', x, z, { keep: true, weapon: i % 3 === 0 ? 2 : wpn }));
  /** ÇETEYİ DALGALAR HÂLİNDE UYANDIR: hepsi bir anda saldırmaz — ilk dalga en yakın 2 kişi,
   *  biri ölünce/devrilince yenisi uyanır (dengeli savaş). peds.ts gang AI'sı devriyedeyken
   *  oyuncuyu görünce zaten saldırır; biz yalnız aktif saldırgan sayısını sınırlarız. */
  const wakeNearest = (list: Ped[], n: number) => {
    const idle = list.filter((p) => p.state !== 'dead' && !p.hostile && (p.state === 'idle' || p.state === 'patrol' || p.state === 'walk'))
      .sort((a, b) => Math.hypot(a.x - g.player.x, a.z - g.player.z) - Math.hypot(b.x - g.player.x, b.z - g.player.z));
    for (const p of idle.slice(0, n)) {
      p.hostile = true; p.state = 'alert'; p.reactT = rand(0.4, 1.1);
      p.lkx = g.player.x; p.lkz = g.player.z;
    }
    return idle.length;
  };
  // Dalga: saldırganlar farklı yönlerden, aralıklı gelir (hepsi aynı anda değil)
  const trickleStart = (offs: [number, number][], gap: number, base = LOC.gunshop) => { (g.ms as any).q = offs.map(([ox, oz], i) => ({ p: [base[0] + ox, base[1] + oz] as [number, number], t: i * gap })); (g.ms as any).qT = 0; g.ms.gang = []; };
  const trickleUpdate = (dt: number) => { const m = g.ms as any, q = m.q as { p: [number, number]; t: number }[]; m.qT += dt; while (q.length && q[0].t <= m.qT) { const e = q.shift()!; g.ms.gang.push(...gunmen([e.p])); } return q.length === 0 && alive(g.ms.gang) === 0; };
  const alive = (a: { state: string }[]) => a.filter((p) => p.state !== 'dead').length;
  const dot = (a: { state: string; x: number; z: number }[]) => a.filter((p) => p.state !== 'dead').map((p) => [p.x, p.z] as [number, number]);
  let convoy: Car[] = [];
  const raceSteps = (pts: [number, number][], time: number): Step[] => [
    { text: 'Yarış arabasına bin', markers: () => (g.ms.car ? [[g.ms.car.x, g.ms.car.z]] : []), update: () => !!g.ms.car && g.inCar === g.ms.car },
    {
      text: 'Yarış: kontrol noktalarını sırayla geç', markers: () => [pts[Math.min(g.ms.cp, pts.length - 1)]],
      start: () => { g.ms.cp = 0; g.ms.timer = time; g.toast('Süre başladı!'); },
      update: (dt) => {
        g.ms.timer -= dt; g.hud.progress = `${g.ms.cp}/${pts.length}`;
        if (g.ms.car?.dead) { g.failMission('Araba yok edildi'); return false; }
        if (g.ms.timer <= 0) { g.failMission('Süre doldu'); return false; }
        if (g.inCar && dist(pts[g.ms.cp]) < 15) { g.ms.cp++; g.ms.timer += 6; g.toast(`Kontrol noktası ${g.ms.cp}/${pts.length}  +6 sn`); }
        if (g.ms.cp >= pts.length) { g.hud.progress = ''; g.ms.timer = -1; return true; }
        return false;
      },
    },
  ];

  return [
    {
      title: 'Gün Batımı', reward: 500,
      setup: () => {
        g.teleportPlayer(LOC.start[0], LOC.start[1], -Math.PI / 2);
        if (g.ms.lale) g.removePed(g.ms.lale);
        g.ms.lale = g.spawnPed('ally', LOC.lale[0], LOC.lale[1], { keep: true, yaw: Math.PI / 2 });
      },
      steps: [
        dlg([
          ['Kerem', 'Neon Coast... Altı yıl hapisten sonra bu şehir hâlâ aynı kokuyor. Tuz, benzin ve kötü kararlar.'],
          ['Lale', '(telefon) Kerem? Hâlâ sahilde misin? Kapıdan çıktığını gördüm, ben şehirdeyim.'],
          ['Kerem', 'Nefes alıyorum Lale. Altı yıl, sadece bir tuzağın yüzünden.'],
          ['Lale', '(telefon) O tuzağı kuran adam seni arıyor. Diego. Bulvarda, işaretli yerde buluş.'],
        ], () => [g.player.x, g.player.z]),
        goto('Lale ile buluşmak için işaretli noktaya git', LOC.lale, 3.5),
        {
          text: '', markers: () => [],
          start: () => {
            g.giveWeapon(2, 90);
            g.startDialog([
              ['Lale', 'Altı yıl geçti ama hâlâ geç kalıyorsun.'],
              ['Kerem', 'Beni içeri attıran adamın ismini söyle.'],
              ['Lale', 'Diego. Şimdi bana "son bir iş" teklif ediyor; yaparsak borcumuz silinecek. Ama ben ona güvenmiyorum.'],
              ['Kerem', 'Ben de. Ama önce neyin içinde olduğumuzu görelim.'],
              ['Lale', 'Al şunu. (Mikro SMG’yi uzatır) Önce şehirde bir paket var; hastaneye ulaştırman lazım.'],
            ], true, () => [(g.player.x + LOC.lale[0]) / 2, (g.player.z + LOC.lale[1]) / 2]);
          },
          update: () => !g.dialog.active,
        },
      ],
    },
    {
      title: 'İlk Teslimat', reward: 800,
      setup: () => { g.ms.caseGot = false; if (g.ms.lale) g.ms.lale.keep = false; if (g.ms.car) { g.removeCar(g.ms.car); } g.ms.car = g.spawnCar('sedan', 0x2a4a7a, LOC.garage[0] + 6, LOC.garage[1] - 2, 0, 'none', 'idle', true); },
      steps: [
        {
          text: 'Garajdaki Mert’ten paketi al', markers: () => [casePos()],
          start: () => { g.startDialog([['Lale', '(telefon) Mert, Pay’n’Spray garajında. Paketi ondan al, arabayı da kullan.']], false); const cp = casePos(); g.spawnPickup('case', cp[0], cp[1], 0, true); },
          update: () => g.ms.caseGot,
        },
        {
          text: 'Paketi Devlet Hastanesi’ne yetiştir (araçla)', markers: () => [LOC.hospital],
          start: () => { g.ms.timer = 110; g.startDialog([['Mert', 'Dikkatli ol, soğuk zincir. 110 saniyen var, sarsma!']], false); },
          update: (dt) => {
            g.ms.timer -= dt;
            if (g.ms.timer <= 0) { g.failMission('Süre doldu'); return false; }
            if (g.ms.car?.dead) { g.failMission('Araba yok edildi'); return false; }
            if (dist(LOC.hospital) < 9 && g.inCar) { g.ms.timer = -1; return true; }
            return false;
          },
        },
        dlg([
          ['Doktor', 'Doğru zamanda geldi. Diego’nun adamları son zamanlarda hep yaralı geliyor... Dikkat et.'],
          ['Kerem', 'Diego her yerde. Anlaşıldı.'],
        ], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Kırmızı Şimşek', reward: 1000,
      setup: (retry) => {
        if (retry && g.ms.car) { g.removeCar(g.ms.car); g.ms.car = null; }
        if (!g.ms.car || g.ms.car.dead) g.ms.car = g.spawnCar('sport', 0xd01830, LOC.car[0], LOC.car[1], 0, 'none', 'idle', true);
        if (retry) g.teleportPlayer(LOC.lale[0], LOC.lale[1], 0);
        g.ms.timer = -1;
      },
      steps: [
        {
          text: 'Diego’nun kırmızı spor arabasını çal', markers: () => (g.ms.car ? [[g.ms.car.x, g.ms.car.z]] : []),
          start: () => g.startDialog([['Lale', '(telefon) Diego’nun kırmızı spor arabası caddede park halde. Onu çalarsan elimizde koz olur.']], false),
          update: () => !!g.ms.car && g.inCar === g.ms.car,
        },
        {
          text: 'Limandaki Depo 7’ye git', markers: () => [LOC.dock],
          start: () => {
            g.ms.timer = 110;
            g.startDialog([
              ['Lale', '(telefon) Güzel araba. Depo 7’deki sevkiyatı Diego’nun yerine biz alacağız.'],
              ['Kerem', 'Yoldayım.'],
              ['Lale', '(telefon) 110 saniyen var, adamları dönmeden bitir!'],
            ], false);
          },
          update: (dt) => {
            g.ms.timer -= dt;
            if (g.ms.car?.dead) { g.failMission('Araba yok edildi'); return false; }
            if (g.ms.timer <= 0) { g.failMission('Süre doldu'); return false; }
            if (dist(LOC.dock) < 13 && g.inCar) { g.ms.timer = -1; return true; }
            return false;
          },
        },
      ],
    },
    {
      title: 'Depo 7', reward: 1500,
      setup: (retry) => {
        if (retry) g.teleportPlayer(LOC.dock[0], LOC.dock[1], 0);
        for (const p of g.ms.gang) g.removePed(p);
        const [cx, cz] = [LOC.yard[0], LOC.yard[1]];
        g.ms.gang = gunmen([[-14, 4], [0, 10], [14, 6], [-22, -2], [8, -2], [22, 10], [-8, 14]].map(([ox, oz]) => [cx + ox, cz + oz] as [number, number]));
        g.ms.caseGot = false;
      },
      steps: [
        {
          text: 'Limana vardın', markers: () => [],
          start: () => g.startDialog([
            ['Kerem', 'Depo 7... Avluda en az yedi silahlı adam var.'],
            ['Lale', '(telefon) Hepsi Diego’nun rakipleri. Temizle ve çantayı al.'],
          ], true, () => [LOC.yard[0], LOC.yard[1]]),
          update: () => !g.dialog.active,
        },
        {
          text: 'Depodaki çeteyi temizle', markers: () => dot(g.ms.gang),
          start: () => {
            g.hud.progress = '0/7';
            // DALGALAR: başta yalnız en yakın 2 saldırgan uyanır; biri düşerken yenisi
            // (eskiden 7'si bir anda saldırıyordu — dengesizdi)
            for (const p of g.ms.gang) { p.hostile = false; p.state = 'idle'; }
            wakeNearest(g.ms.gang, 2);
          },
          update: () => {
            g.hud.progress = `${g.ms.gang.length - alive(g.ms.gang)}/7`;
            const active = g.ms.gang.filter((p) => p.hostile && p.state !== 'dead').length;
            if (active < 2) wakeNearest(g.ms.gang, 2 - active);
            return alive(g.ms.gang) === 0;
          },
        },
        {
          text: 'Çantayı al', markers: () => [LOC.caseP],
          start: () => { g.hud.progress = ''; g.spawnPickup('case', LOC.caseP[0], LOC.caseP[1], 0, true); },
          update: () => {
            if (g.ms.caseGot) {
              g.addWanted(3);
              g.startDialog([['Lale', '(telefon) Alarm çalıyor, polis yolda! Kaç Kerem!']], false);
              return true;
            }
            return false;
          },
        },
      ],
    },
    {
      title: 'Kaçış', reward: 2000,
      steps: [{
        text: 'Polisten kaç: arananlar seviyesini sıfırla', markers: () => [],
        start: () => { g.ms.elapsed = 0; g.addWanted(3); },
        update: (dt) => { g.ms.elapsed += dt; return g.stars === 0 && g.ms.elapsed > 6; },
      }],
    },
    {
      title: 'Sokak Yarışı', reward: 3000,
      setup: (retry) => {
        if (g.ms.car) g.removeCar(g.ms.car);
        const sp = laneAt(WM.race.start, 4);
        g.ms.car = g.spawnCar('sport', 0x1f6fe0, sp.x, sp.z, sp.yaw, 'none', 'idle', true);
        if (retry) g.teleportPlayer(sp.x - Math.sin(sp.yaw) * 7 + Math.cos(sp.yaw) * 5, sp.z - Math.cos(sp.yaw) * 7 - Math.sin(sp.yaw) * 5, sp.yaw);
      },
      steps: [
        dlg([
          ['Rıza', '(telefon) Diego’nun sağ kolu benim. Bana yetişebilirsen bir isim veririm: Sinek, defteri taşıyan muhbir.'],
          ['Kerem', 'Yarış mı? Kaç tur?'],
          ['Rıza', 'Tek tur. Altı kontrol noktası. Kaybedersen hâlâ yaya.'],
        ], () => [g.player.x, g.player.z]),
        ...raceSteps(WM.race.points.map(nodeXY), raceTime(WM.race.points.map(nodeXY))),
        dlg([['Rıza', 'Fena değilsin. Sinek, Okyanus Bulvarı’nda siyah bir sedanla geziyor. Defter onda.']], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Sinek', reward: 3500,
      setup: () => {
        if (g.ms.target) g.removeCar(g.ms.target);
        const sp = laneAt(WM.race.chase, 3), pp = laneAt(WM.race.chase, 8);
        g.ms.target = g.spawnCar('sedan', 0x15151a, sp.x, sp.z, sp.yaw, 'ai', 'traffic', true);
        ROADS.adopt(g.ms.target, sp);
        g.ms.target.fleeing = true;
        if (!g.ms.car || g.ms.car.dead) g.ms.car = g.spawnCar('sport', 0xd01830, pp.x, pp.z, pp.yaw + Math.PI, 'none', 'idle', true);
      },
      steps: [
        {
          text: 'Siyah sedanı bul ve durdur (araçla kovala)', markers: () => (g.ms.target && !g.ms.target.dead ? [[g.ms.target.x, g.ms.target.z]] : []),
          start: () => g.startDialog([['Kerem', 'Siyah sedan. Defter o arabada, durdur şunu!']], false),
          update: () => {
            const t = g.ms.target;
            if (!t) return false;
            if (t.dead) return true;
            if (Math.hypot(t.x - g.player.x, t.z - g.player.z) > 300) { g.failMission('Muhbir kaçtı'); return false; }
            return false;
          },
        },
        dlg([
          ['Kerem', 'Defter... Küresel Banka’nın kasa kodları, Diego’nun kara parası. Hepsi burada.'],
          ['Lale', '(telefon) Banka dediysen kimse bunu eline almak istemez. Ama başka çıkış yok.'],
        ], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Silah Dükkanı Baskını', reward: 4000,
      setup: () => {
        for (const p of g.ms.gang) g.removePed(p);
        g.ms.gang = []; g.ms.wave = 0;
      },
      steps: [
        goto('Silah Mağazası’na git; Lale yeni silah ayarladı', LOC.gunshop, 6, false, () => g.startDialog([['Lale', '(telefon) Mağaza sahibi Kemal bize yardım edecek. Ama Diego’nun adamları da peşinde.']], false)),
        {
          text: 'Mağazayı koru: ilk dalga', markers: () => dot(g.ms.gang),
          start: () => {
            g.giveWeapon(3, 40);
            trickleStart([[-16, 8], [14, 6], [0, 18]], 5);
            g.startDialog([['Kemal', 'Geldiler! Arka kapıdan da giriyorlar, çabuk!']], false);
          },
          update: (dt) => trickleUpdate(dt),
        },
        {
          text: 'İkinci dalgayı püskürt', markers: () => dot(g.ms.gang),
          start: () => { trickleStart([[-18, -6], [6, 18], [18, -4], [-8, 16]], 4.5); g.hud.progress = ''; g.toast('Siper al — bu sefer farklı yönlerden geliyorlar'); },
          update: (dt) => trickleUpdate(dt),
        },
        {
          text: 'Son dalga: Diego’nun adamları', markers: () => dot(g.ms.gang),
          start: () => { trickleStart([[-22, 0], [22, 6], [0, -20], [-14, 20], [16, 18]], 4); g.toast('Son dalga!'); },
          update: (dt) => trickleUpdate(dt),
        },
        dlg([['Kemal', 'Borcum ödendi. Bankaya girmeden önce Polis Merkezi’ndeki kayıtları sil; seni orada arıyorlar.']], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Polis Dosyası', reward: 4500,
      setup: () => { g.ms.caseGot = false; },
      steps: [
        goto('Polis Merkezi’ne git', LOC.police, 8, false, () => g.startDialog([['Lale', '(telefon) Kerem’in dosyası arşivde. İçeri girmen gerekmez, ön cephedeki dosya çantasını kap ve kaç.']], false)),
        {
          text: 'Dosya çantasını kap', markers: () => [[LOC.police[0] + 6, LOC.police[1] + 3]],
          start: () => g.spawnPickup('case', LOC.police[0] + 6, LOC.police[1] + 3, 0, true),
          update: () => { if (g.ms.caseGot) { g.addWanted(2); return true; } return false; },
        },
        {
          text: 'Polisten kaç', markers: () => [],
          start: () => { g.ms.elapsed = 0; },
          update: (dt) => { g.ms.elapsed += dt; return g.stars === 0 && g.ms.elapsed > 6; },
        },
      ],
    },
    {
      title: 'Büyük Vurgun', reward: 10000,
      setup: () => { g.ms.bags = 0; },
      steps: [
        {
          text: 'Küresel Banka’ya git', markers: () => [LOC.bank],
          start: () => g.startDialog([
            ['Diego', '(telefon) Defteri bulduğunu duydum Kerem. Beni ele verirsen seni de kardeş gibi gömerim.'],
            ['Lale', 'Diego bizi satacak! Defterdeki kodlarla Küresel Banka’nın kasasını açıp parayı alırız.'],
            ['Kerem', 'Bu sefer mağdur olan biz olmayacağız. Bankaya!'],
          ], false),
          update: () => dist(LOC.bank) < 7,
        },
        {
          text: 'Para çantalarını topla', markers: () => g.pickups.filter((p) => p.kind === 'bag').map((p) => [p.x, p.z] as [number, number]),
          start: () => {
            g.ms.bags = 0;
            g.startDialog([['Lale', 'Kod çalıştı! Kasa açık. Çantaları doldur!'], ['Kerem', 'Alarm çalıyor... Çabuk ol!']], true, () => [LOC.bank[0], LOC.bank[1]]);
            for (const [x, z] of LOC.bags) g.spawnPickup('bag', x, z, 2500, true);
          },
          update: () => {
            g.hud.progress = `${g.ms.bags}/4`;
            if (g.dialog.active) return false;
            if (g.stars < 4) g.addWanted(4);
            if (g.ms.bags >= 4) { g.hud.progress = ''; return true; }
            return false;
          },
        },
        goto('Motel Palmiye’ye kaç', LOC.safe, 6, false, () => g.startDialog([['Lale', '(telefon) Biz buradayız! Polisi peşine takma, hızlı gel!']], false)),
        dlg([
          ['Lale', 'Başardık Kerem... Hepsi bizde.'],
          ['Kerem', 'Diego’nun işi bitmedi. Şimdi bizi arayacak.'],
        ], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Lale Kaçırıldı', reward: 4000,
      setup: () => {
        for (const p of g.ms.gang) g.removePed(p);
        if (g.ms.hostage) g.removePed(g.ms.hostage);
        g.ms.hostage = g.spawnPed('hostage', LOC.club[0], LOC.club[1] + 8, { keep: true, name: 'Lale' });
        g.ms.gang = gunmen([[-12, -6], [10, -4], [0, 4], [-18, 6], [16, 8]].map(([ox, oz]) => [LOC.club[0] + ox, LOC.club[1] + oz] as [number, number]));
      },
      steps: [
        dlg([
          ['Diego', '(telefon) Çantadaki parayı geri istiyorum Kerem. Lale bende, kulüpte. Yalnız gel.'],
          ['Kerem', 'Ona dokunursan seni gömerim Diego.'],
        ], () => [g.player.x, g.player.z]),
        { text: 'Neon Club’a git', markers: () => [LOC.club], update: () => dist(LOC.club) < 38 },
        {
          text: 'Kulüpteki adamları temizle', markers: () => dot(g.ms.gang),
          start: () => {
            g.hud.progress = '0/5';
            // DALGALAR: en yakın 2 ile başlar, biri düşerken yenisi uyanır
            for (const p of g.ms.gang) { p.hostile = false; p.state = 'idle'; }
            wakeNearest(g.ms.gang, 2);
          },
          update: () => {
            g.hud.progress = `${5 - alive(g.ms.gang)}/5`;
            const active = g.ms.gang.filter((p) => p.hostile && p.state !== 'dead').length;
            if (active < 2) wakeNearest(g.ms.gang, 2 - active);
            return alive(g.ms.gang) === 0;
          },
        },
        {
          text: 'Lale’yi kurtar (yanına git)', markers: () => (g.ms.hostage ? [[g.ms.hostage.x, g.ms.hostage.z]] : []),
          start: () => { g.hud.progress = ''; },
          update: () => !!g.ms.hostage && Math.hypot(g.ms.hostage.x - g.player.x, g.ms.hostage.z - g.player.z) < 3,
        },
        dlg([['Lale', 'Kerem! Kolum... yaralandım. Beni hastaneye götür.'], ['Kerem', 'Dayan. Seni buradan çıkarıyorum.']], () => [g.player.x, g.player.z]),
        {
          text: 'Lale’yi hastaneye götür (araçla)', markers: () => [LOC.hospital],
          start: () => { g.ms.timer = 130; },
          update: (dt) => {
            g.ms.timer -= dt;
            if (g.ms.timer <= 0) { g.failMission('Geç kaldın'); return false; }
            return dist(LOC.hospital) < 12 && !!g.inCar;
          },
        },
        dlg([
          ['Doktor', 'Durumu stabil. Hayati tehlikesi yok. Diego’yu bulacaksanız acele edin.'],
          ['Kerem', 'Bulacağım. Konvoyuyla limana gitmeye hazırlanıyormuş.'],
        ], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Diego’nun Konvoyu', reward: 6000,
      setup: () => {
        for (const c of convoy) g.removeCar(c);
        const sps = [laneAt(WM.race.convoy, 5), laneAt(WM.race.convoy, 3), laneAt(WM.race.convoy, 1)], pp = laneAt(WM.race.convoy, 12);
        convoy = [g.spawnCar('suv', 0x101014, sps[0].x, sps[0].z, sps[0].yaw, 'ai', 'traffic', true), g.spawnCar('suv', 0x101014, sps[1].x, sps[1].z, sps[1].yaw, 'ai', 'traffic', true), g.spawnCar('sedan', 0x202028, sps[2].x, sps[2].z, sps[2].yaw, 'ai', 'traffic', true)];
        convoy.forEach((c, i) => ROADS.adopt(c, sps[i]));
        for (const c of convoy) c.fleeing = true;
        if (!g.ms.car || g.ms.car.dead) g.ms.car = g.spawnCar('sport', 0xd01830, pp.x, pp.z, pp.yaw + Math.PI, 'none', 'idle', true);
      },
      steps: [
        {
          text: 'Diego’nun konvoyunu durdur (3 araç)', markers: () => convoy.filter((c) => !c.dead).map((c) => [c.x, c.z] as [number, number]),
          start: () => g.startDialog([['Lale', '(telsiz) Üç araç, hepsi Diego’nun. Kaçmadan hepsini indir!']], false),
          update: () => {
            const left = convoy.filter((c) => !c.dead).length;
            g.hud.progress = `${3 - left}/3`;
            if (left > 0 && convoy.every((c) => Math.hypot(c.x - g.player.x, c.z - g.player.z) > 320)) { g.failMission('Konvoy kaçtı'); return false; }
            if (left === 0) { g.hud.progress = ''; return true; }
            return false;
          },
        },
        dlg([['Kerem', 'Diego arabalarda yok. İskeleye gitmiş, teknesine biniyor!']], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Banka Soygunu', reward: 6000,
      setup: (retry) => {
        if (retry) g.teleportPlayer(LOC.bank[0], LOC.bank[1], 0);
        g.ms.gang = [];
      },
      steps: [
        dlg([
          ['Lale', '(telefon) Neon Bank kasasında Diego\'nın parası var. Soygun zamanı.'],
          ['Kerem', 'Polis alarmı verir. Hazırım.'],
        ], () => [g.player.x, g.player.z]),
        goto('Neon Bank\'a git', LOC.bank, 6),
        {
          text: 'Bankayı soy (ATM/nöbetçi)', markers: () => [LOC.bank],
          start: () => g.startDialog([['Lale', '(telefon) Nöbetçiyi etkisiz hale getir ve kasayı aç.']], false),
          update: () => dist(LOC.bank) < 6 && g.stars >= 2,
        },
        {
          text: 'Polisten kaç ve güvenli bölgeye ulaş', markers: () => [LOC.safe],
          start: () => { g.ms.timer = 90; },
          update: (dt) => {
            g.ms.timer -= dt;
            if (g.ms.timer <= 0) { g.failMission('Süre doldu'); return false; }
            if (dist(LOC.safe) < 12) { g.ms.timer = -1; return true; }
            return false;
          },
        },
        dlg([
          ['Lale', 'Parayı aldık. Diego çıldıracak.'],
          ['Kerem', 'Olsun.'],
        ], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Zırhlı Araç', reward: 5000,
      setup: () => {
        for (const p of g.ms.gang) g.removePed(p);
        g.ms.gang = []; g.ms.bags = 0; g.ms.elapsed = 0;
        if (g.ms.target) g.removeCar(g.ms.target);
        const [bx, bz] = LOC.bank;
        g.ms.target = g.spawnCar('van', 0x33404f, bx + 22, bz + 34, Math.PI, 'ai', 'traffic', true);
      },
      steps: [
        dlg([
          ['Lale', '(telefon) Diego’nun parasını taşıyan zırhlı araç bankadan çıktı. Peşine takıl.'],
          ['Kerem', 'Zırhlıyı durdurmak kolay değil. Lastikleri hedef alacağım.'],
        ], () => [g.player.x, g.player.z]),
        {
          text: 'Zırhlı aracı durdur (150 sn)',
          markers: () => (g.ms.target && !g.ms.target.dead ? [[g.ms.target.x, g.ms.target.z]] : []),
          start: () => { g.ms.elapsed = 0; g.ms.timer = 150; },
          update: (dt) => {
            g.ms.timer -= dt;
            const t = g.ms.target;
            if (t && t.dead) { g.ms.timer = -1; return true; }
            if (g.ms.timer <= 0) { g.failMission('Zırhlı araç kaçtı'); return false; }
            return false;
          },
        },
        {
          text: 'Düşen para çantasını al',
          markers: () => g.pickups.filter((p) => p.kind === 'bag').map((p) => [p.x, p.z] as [number, number]),
          start: () => {
            const t = g.ms.target;
            const px = t ? t.x : LOC.bank[0], pz = t ? t.z : LOC.bank[1];
            g.spawnPickup('bag', px + 2, pz, 3800, true);
            g.toast('Zırh delindi — para çantası yerde!');
          },
          update: () => g.ms.bags > 0,
        },
        {
          text: 'Polisten kaç',
          start: () => { g.addWanted(3); g.ms.elapsed = 0; },
          update: (dt) => { g.ms.elapsed += dt; return g.stars === 0 && g.ms.elapsed > 6; },
        },
        dlg([
          ['Lale', 'Zırhlıdan çıkan para Diego’nun kara kasası. Şimdi biraz nefes al.'],
          ['Kerem', 'Bu para bize yeni bir başlangıç alacak.'],
        ], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Kulüp Gecesi', reward: 5500,
      setup: () => {
        for (const p of g.ms.gang) g.removePed(p);
        g.ms.gang = [];
        if (g.ms.hostage) g.removePed(g.ms.hostage);
        g.ms.hostage = g.spawnPed('hostage', LOC.club[0] + 4, LOC.club[1] + 8, { keep: true, name: 'Selin' });
        g.ms.elapsed = 0;
      },
      steps: [
        dlg([
          ['Lale', '(telefon) Kulüpte bir şarkıcı var, Selin. Diego’nun adamları onu istiyor. Bu gece koruması sensin.'],
          ['Kerem', 'Kulübe gidiyorum. Kimse ona dokunmayacak.'],
        ], () => [g.player.x, g.player.z]),
        { text: 'Neon Club’a git', markers: () => [LOC.club], update: () => dist(LOC.club) < 12 },
        {
          text: 'Selin’i 45 saniye koru',
          markers: () => (g.ms.hostage ? [[g.ms.hostage.x, g.ms.hostage.z]] : []),
          start: () => {
            g.ms.elapsed = 0;
            trickleStart([[-14, -6], [12, -4], [-10, 10], [16, 6], [0, 16]], 6, LOC.club);
            g.startDialog([['Selin', 'Kapıda silahlı adamlar var! Lütfen bir şey yap!']], false);
          },
          update: (dt) => {
            g.ms.elapsed += dt;
            g.hud.progress = `${Math.max(0, Math.ceil(45 - g.ms.elapsed))} sn`;
            if (!g.ms.hostage || g.ms.hostage.state === 'dead') { g.hud.progress = ''; g.failMission('Selin’i koruyamadın'); return false; }
            if (g.ms.elapsed > 45 && alive(g.ms.gang) === 0) { g.hud.progress = ''; return true; }
            return false;
          },
        },
        dlg([
          ['Selin', 'Hayatımı kurtardın. Diego’nun adamları her yerde, dikkatli ol.'],
          ['Kerem', 'Bu şehirde kimseye dokunamayacaklar.'],
        ], () => [g.player.x, g.player.z]),
      ],
    },
    {
      title: 'Son Hesaplaşma', reward: 15000,
      setup: (retry) => {
        for (const p of g.ms.gang) g.removePed(p);
        g.ms.gang = [];
        if (g.ms.boss) g.removePed(g.ms.boss);
        if (retry) g.teleportPlayer(-380, -100, -Math.PI / 2);
        const b = g.spawnPed('boss', -440, -100, { keep: true, weapon: 3, name: 'Diego' });
        b.hp = 700; b.maxHp = 700; g.ms.boss = b;
        for (let i = 0; i < 4; i++) g.ms.gang.push(g.spawnPed('gang', -430 + (i % 2) * 8, -112 + i * 7, { keep: true, weapon: i % 2 ? 2 : 1 }));
        if (g.ms.boat) g.removeCar(g.ms.boat);
        g.ms.boat = g.spawnCar('boat', 0xffffff, LOC.boats[0][0], LOC.boats[0][1], LOC.boatYaw, 'none', 'idle', true);
      },
      steps: [
        dlg([
          ['Diego', '(telefon) Altı yıl önce seni ben sattım Kerem. Şimdi bitirmek için iskeleye gel.'],
          ['Kerem', 'Geliyorum.'],
        ], () => [g.player.x, g.player.z]),
        {
          text: 'İskeleye git', markers: () => [LOC.pier],
          update: () => dist(LOC.pier) < 55,
        },
        {
          text: 'Diego’yu ve adamlarını alt et', markers: () => (g.ms.boss && g.ms.boss.state !== 'dead' ? [[g.ms.boss.x, g.ms.boss.z]] : []),
          update: () => !!g.ms.boss && g.ms.boss.state === 'dead',
        },
        {
          text: 'Tekneye atla ve denize aç', markers: () => (g.inCar ? [LOC.seaGoal] : g.ms.boat ? [[g.ms.boat.x, g.ms.boat.z]] : []),
          update: () => !!g.inCar && g.inCar.type === 'boat' && dist(LOC.seaGoal) < 25,
        },
        dlg([
          ['Lale', '(telsiz) Kerem... bitti mi?'],
          ['Kerem', 'Bitti Lale. Neon Coast arkamızda kalıyor.'],
          ['Lale', 'O zaman güneşe doğru sür.'],
        ], () => [g.player.x, g.player.z]),
      ],
    },
  ];
}
