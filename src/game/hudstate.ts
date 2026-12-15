// HUD durumu: silah/kıyafet verisi, saat/bildirim ve React HUD senkronu (emitHud).
// Game.ts'den çıkarıldı; Game metotları buradaki işlevlere ince sarmalayıcıyla devreder.
import type { Game } from './Game';
import { STATIONS } from './audio';
import { clamp } from './physics';
import { makeHuman } from './models';
import type { HudState, ToastKind } from './types';
import { promptText } from '../ui/format';

export const WEAPONS = [
  { id: 0, name: 'Yumruk', mag: 0, rate: 0.42, dmg: 24, pellets: 1, spread: 0, reload: 0, auto: false, range: 1.9, recoil: 0 },
  { id: 1, name: 'M1911 Tabanca', mag: 12, rate: 0.2, dmg: 34, pellets: 1, spread: 0.008, reload: 1.3, auto: false, range: 140, recoil: 0.025 },
  { id: 2, name: 'Mikro SMG', mag: 30, rate: 0.075, dmg: 15, pellets: 1, spread: 0.026, reload: 1.8, auto: true, range: 120, recoil: 0.011 },
  { id: 3, name: 'Pompalı Tüfek', mag: 6, rate: 0.85, dmg: 13, pellets: 9, spread: 0.075, reload: 2.3, auto: false, range: 55, recoil: 0.09 },
  { id: 4, name: 'Roketatar', mag: 1, rate: 1.3, dmg: 0, pellets: 1, spread: 0, reload: 2.2, auto: false, range: 200, recoil: 0.1 },
];

export const OUTFITS: { name: string; file: string; o: Parameters<typeof makeHuman>[0] }[] = [
  { name: 'Sahil Ceketi', file: 'm_Casual2', o: { shirt: 0x1b7a96, pants: 0x25252f, skin: 0xc89870, hair: 0x1a1209 } },
  { name: 'Siyah Deri', file: 'm_Punk', o: { shirt: 0x151515, pants: 0x1a1a22, skin: 0xc89870, hair: 0x1a1209, jacket: 0x2a1c14, shades: true } },
  { name: 'Neon Gömlek', file: 'm_Beach', o: { shirt: 0xff4f9a, pants: 0xf0e8d0, skin: 0xc89870, hair: 0x1a1209, shades: true } },
  { name: 'Sokak Kapüşon', file: 'm_Worker', o: { shirt: 0x444a5a, pants: 0x2a2a34, skin: 0xc89870, hair: 0x1a1209, jacket: 0x6a2a8a, hat: 'beanie', hatColor: 0x16161a } },
  { name: 'Beyaz Takım', file: 'm_Suit', o: { shirt: 0xf2f2f2, pants: 0xe8e8ec, skin: 0xc89870, hair: 0x1a1209, shades: true } },
];

export function clock(g: Game) {
  const h = Math.floor(g.hour % 24), m = Math.floor((g.hour % 1) * 60);
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
}
export function toast(g: Game, text: string, kind: ToastKind = 'info') { g.toasts.push({ id: g.nextId++, text, kind, t: 3.2 }); if (g.toasts.length > 4) g.toasts.shift(); emitHud(g, true); }
export function setBanner(g: Game, title: string, sub: string, kind: 'pass' | 'fail' | 'info', t = 4) { g.banner = { title, sub, kind, t }; emitHud(g, true); }
const EMPTY_PHONE: HudState['phone'] = { open: false, unread: 0, incidents: [], msgs: [], people: [], places: [] };
/** Telefon kapalıyken aynı nesne kimliği korunur (rozet değişmedikçe React boşa çizmesin). */
let closedPhoneCache: { unread: number; p: HudState['phone'] } = { unread: -1, p: EMPTY_PHONE };
function closedPhone(unread: number): HudState['phone'] {
  if (unread !== closedPhoneCache.unread) closedPhoneCache = { unread, p: unread === 0 ? EMPTY_PHONE : { ...EMPTY_PHONE, unread } };
  return closedPhoneCache.p;
}

export function makeHud(): HudState {
  return {
    mode: 'loading', hp: 100, armor: 0, money: 0, stars: 0, starsFlash: false,
    weapon: { id: 1, name: '', mag: 0, reserve: 0, reloading: false }, inCar: false, speed: 0, gear: 1, carHp: 100, fuel: 100, radio: STATIONS[0],
    clock: '09:00', objective: '', mission: '', job: '', timer: -1, subtitle: null, cine: false, banner: null, toasts: [], area: '', areaKey: 0,
    prompt: '', aiming: false, armed: true, hit: false, hurt: 0, speedFx: 0, muted: false, night: 0, wasted: false, progress: '',
    shop: null, boss: null, swimming: false, arrest: 0, busted: false, hasSave: false, packages: '', side: '', housing: false, ownedHouse: -1, perf: '', phone: EMPTY_PHONE, map: false, gps: null, mini: null,
    touch: false,
    gfx: { preset: 'high', scale: 1, shadows: 2, bloom: true, tex: 512, ao: true, ssr: true, clouds: true, godrays: true, wind: true, waterQ: 2 },
  };
}
export function emitHud(g: Game, force = false) {
  void force;
  const pl = g.pl, h = g.hud, c = g.inCar;
  const w = WEAPONS[pl.weapon];
  h.money = g.money; h.hp = Math.max(0, Math.round(pl.hp)); h.armor = Math.round(pl.armor);
  h.stars = g.stars; h.starsFlash = g.stars > 0 && g.unseenT > 0.5;
  h.weapon = { id: w.id, name: w.name, mag: pl.mag[w.id], reserve: pl.reserve[w.id], reloading: pl.reloadT > 0 };
  h.inCar = !!c;
  if (c) {
    const vF = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
    h.speed = Math.round(Math.abs(vF) * 3.6);
    const gears = [0, 9, 17, 26, 36, 50, 80]; let gear = 0; while (gear < 5 && Math.abs(vF) > gears[gear + 1]) gear++;
    h.gear = vF < -0.5 ? -1 : Math.abs(vF) < 0.5 ? 0 : gear + 1;
    h.carHp = Math.round(clamp(c.hp / c.maxHp, 0, 1) * 100);
    h.fuel = Math.round(clamp(c.fuel ?? 1, 0, 1) * 100);
  }
  h.radio = STATIONS[g.audio.station];
  h.clock = clock(g);
  h.job = g.jobActive ? g.jobList().find((j) => j.id === g.jobActive)?.name ?? 'Mesai' : '';
  h.subtitle = g.subtitle;
  h.cine = g.dialog.active && g.dialog.blocking && g.mode === 'playing';
  h.banner = g.banner ? { title: g.banner.title, sub: g.banner.sub, kind: g.banner.kind } : null;
  h.toasts = g.toasts.map((t) => ({ id: t.id, text: t.text, kind: t.kind }));
  h.touch = g.isTouch;
  h.area = g.lastArea; h.areaKey = g.areaKey;
  h.aiming = pl.aiming; h.armed = pl.weapon !== 0 && !c; h.hit = g.hitT > 0; h.hurt = g.hurt; h.speedFx = g.speedFx();
  h.night = g.world.night; h.timer = g.ms.timer > 0 && (g.mActive || !!g.side) ? g.ms.timer : -1;
  // etkileşim ipucu: masaüstünde tuş, dokunmatikte yalnız eylem adı (tuşlar ekranda).
  const touch = g.isTouch;
  let prompt = '';
  if (g.mode === 'playing' && !pl.dead && !h.cine && !g.shop && g.bustedT <= 0) {
    const sp = g.nearSpot();
    if (c) prompt = sp ? promptText(sp.label, 'F', touch) : promptText(c.type === 'boat' ? 'Tekneden in' : 'Araçtan in', 'F', touch);
    else {
      for (const o of g.cars) {
        if (o.dead) continue;
        if (Math.hypot(o.x - pl.x, o.z - pl.z) - o.halfLen * 0.5 < 4.6) {
          prompt = promptText(o.type === 'boat' ? 'Tekneye bin' : o.driver === 'none' ? 'Araca bin' : 'Aracı çal', 'F', touch);
          break;
        }
      }
      if (sp && (!prompt || Math.hypot(sp.x - pl.x, sp.z - pl.z) < 3)) prompt = promptText(sp.label, 'F', touch);
    }
  }
  h.prompt = prompt;
  h.shop = g.shop?.state ?? null; h.swimming = g.swimming; h.arrest = clamp(g.arrestT / 2.4, 0, 1); h.busted = g.bustedT > 0;
  h.hasSave = g.saveExists; h.packages = `${g.packagesFound.size}/${g.pkgPos.length}`; h.side = g.side?.name ?? '';
  h.housing = g.housingOpen; h.ownedHouse = g.ownedHouse;
  h.perf = g.perfOn ? g.perfText : '';
  h.mini = g.interior ? g.interior.view() : null;
  h.map = g.mapOpen; h.gps = g.gpsSummary; h.opts = { ...g.opts }; h.vol = { ...g.audio.vol }; h.binds = { ...g.binds };
  // Okunmamış mesaj sayısı: telefon kapalıyken de hafif hesaplanır (rozet için).
  const unread = Math.max(0, g.phoneMsgs.length - g.phoneSeen);
  // Telefon kapalıyken rehber/mekan listelerini HESAPLAMA: bu listeler 11 kez/sn
  // tüm NPC'leri ve mekanları geziyordu. Aynı boş nesne kimliği React'in boşa
  // yeniden çizmesini de engeller.
  if (g.phoneOpen) {
    h.phone = { open: true, unread, incidents: g.incidents ? g.incidents.views() : [], msgs: g.phoneMsgs, people: g.peopleNearby(), places: g.placesNearby() };
    h.bank = { balance: g.bankBalance, value: g.bankValue(), days: g.bankDays() };
  } else {
    h.phone = closedPhone(unread);
  }
  const bs = g.ms.boss; h.boss = bs && bs.state !== 'dead' && g.mActive ? { name: 'DIEGO', hp: Math.max(0, bs.hp / bs.maxHp) } : null;
  if (g.mode === 'playing') h.mode = pl.dead ? 'dead' : g.paused ? 'paused' : 'playing';
  g.onHud({ ...h });
}
