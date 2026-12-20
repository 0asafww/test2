// Girdi: tuş atamaları/seçenekler, klavye-fare olayları ve mobil kontrol köprüsü.
// Game.ts'den çıkarıldı; Game metotları buradaki işlevlere ince sarmalayıcıyla devreder.
import type { Game } from './Game';
import { clamp } from './physics';
import { applyGfx } from './gfx';
import { emitHud } from './hudstate';
import { DAY_RATE_DEFAULT, migrateDayRate, normalizeDayRate } from './daycycle';

// Varsayılan tuş atamaları burada tutulur: input.ts Game'i değer olarak import etmez
// (döngüsel bağımlılık olmasın); Game.DEFAULT_BINDS bu sabite bağlanır.
export const DEFAULT_BINDS: Record<string, string> = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', sprint: 'ShiftLeft', jump: 'Space', interact: 'KeyF', reload: 'KeyR', radio: 'KeyQ', horn: 'KeyH', cam: 'KeyV', timeskip: 'KeyT', mute: 'KeyM', map: 'KeyN' };
/** Tuş adlarının panelde görünen etiketleri (Game sınıfından bağımsız: arayüz paketi oyunu yüklemez). */
export const BIND_LABELS: Record<string, string> = { forward: 'İleri / Gaz', back: 'Geri / Fren', left: 'Sol', right: 'Sağ', sprint: 'Koş', jump: 'Zıpla / El freni', interact: 'Araca bin / Etkileş', reload: 'Şarjör', radio: 'Radyo', horn: 'Korna', cam: 'Araç kamerası', timeskip: 'Zamanı ileri al', mute: 'Sesi kapat', map: 'Harita' };

export function rebuildRemap(g: Game) {
  g.remap = {};
  for (const [a, d] of Object.entries(DEFAULT_BINDS)) if (g.binds[a] !== d) g.remap[d] = '_off';
  for (const [a, d] of Object.entries(DEFAULT_BINDS)) if (g.binds[a] !== d) g.remap[g.binds[a]] = d;
}
export function setBind(g: Game, action: string, code: string) { g.binds[action] = code; rebuildRemap(g); saveOpts(g); emitHud(g, true); }
export function resetBinds(g: Game) { g.binds = { ...DEFAULT_BINDS }; rebuildRemap(g); saveOpts(g); emitHud(g, true); }
const OPTS_VERSION = 2;
export function setOpt(g: Game, k: string, v: never) {
  (g.opts as Record<string, unknown>)[k] = k === 'dayRate' ? normalizeDayRate(v) : v;
  saveOpts(g); emitHud(g, true);
}
export function saveOpts(g: Game) { try { localStorage.setItem('neoncoast_opts_v1', JSON.stringify({ version: OPTS_VERSION, o: g.opts, b: g.binds })); } catch { /* */ } }
export function loadOpts(g: Game) {
  try {
    const r = JSON.parse(localStorage.getItem('neoncoast_opts_v1') || 'null');
    if (!r || typeof r !== 'object') return;
    const legacy = r.version !== OPTS_VERSION;
    Object.assign(g.opts, r.o && typeof r.o === 'object' ? r.o : {});
    g.opts.dayRate = migrateDayRate(g.opts.dayRate, legacy);
    Object.assign(g.binds, r.b && typeof r.b === 'object' ? r.b : {});
    rebuildRemap(g);
    if (legacy) saveOpts(g);
  } catch { g.opts.dayRate = DAY_RATE_DEFAULT; }
}
export function rm(g: Game, code: string) { return g.remap[code] ?? code; }

export function on(g: Game, t: EventTarget, n: string, f: (e: never) => void) {
  t.addEventListener(n, f as unknown as EventListener);
  g.handlers.push([t, n, f as unknown as EventListener]);
}

export function touchLook(g: Game, dx: number, dy: number) {
  if (g.paused || g.mode !== 'playing') return;
  const s = 0.0055 * g.opts.sens * (g.pl.aiming ? 0.6 : 1);
  g.camYaw -= dx * s; g.camPitch = clamp(g.camPitch - dy * s, -1.15, 1.1); g.mouseIdle = 0;
}
export function touchFire(g: Game, down: boolean) { if (down) { g.mouse.add(0); g.fireEdge = true; } else g.mouse.delete(0); }
export function touchAim(g: Game, onOff: boolean) { if (onOff) g.mouse.add(2); else g.mouse.delete(2); }
export function skipDialog(g: Game) { g.dialogSkip = true; }
export function audioResume(g: Game) { g.audio.resume(); }
export function hornOff(g: Game) { g.audio.honk(false); }
export function hudMode(g: Game) { return g.mode === 'playing' && !g.paused && !g.shop ? 'playing' : 'other'; }
export function isInCar(g: Game) { return !!g.inCar; }
export function nextWeapon(g: Game) {
  let w = g.pl.weapon;
  for (let i = 0; i < 5; i++) { w = (w + 1) % 5; if (g.pl.owned[w]) break; }
  g.selectWeapon(w);
}

export function handleKeyDown(g: Game, code: string) {
  g.keys.add(code);
  if (g.mode !== 'playing') return;
  if (g.shop) {
    if (code === 'Escape' || code === 'KeyF') g.closeShop();
    else if (code.startsWith('Digit')) g.shopBuyIndex(parseInt(code.slice(5), 10) - 1);
    return;
  }
  if (g.interior?.busy && code === 'Escape') { g.interior.cancel(); return; }
  if (g.mapOpen && (code === 'Escape' || code === 'KeyN')) { g.toggleMap(false); return; }
  if (code === 'KeyN' && !g.paused) { g.toggleMap(true); return; }
  if (g.phoneOpen && (code === 'Escape' || code === 'ArrowUp' || code === 'KeyP')) { g.togglePhone(false); return; }
  if ((code === 'ArrowUp' || code === 'KeyP') && !g.paused) { g.togglePhone(true); return; }
  if (code === 'Escape' || code === 'KeyP') { g.setPaused(!g.paused); return; }
  if (g.paused) return;
  if (code === 'Enter') g.dialogSkip = true;
  if (g.frozen) return;
  if (code === 'KeyF' || code === 'KeyE') g.interact();
  if (code === 'KeyR') g.reload();
  if (code === 'KeyX') g.knife();
  if (code === 'KeyQ') { const n = g.audio.nextStation(); g.toast('📻 ' + n); }
  if (code === 'KeyV') {
    // Dokunmatikte yalnız omuz/yakın arasında geçiş: kokpit ve birinci şahıs modları
    // telefonda kafa karıştırıp "karakter yok" sanılıyor. Masaüstünde 4 mod döner.
    if (g.isTouch) {
      g.camMode = g.camMode === 1 ? 0 : 1;
      g.toast(['Kamera: omuz', 'Kamera: yakın'][g.camMode]);
    } else {
      g.camMode = (g.camMode + 1) % 4;
      if (!g.inCar && g.camMode === 2) g.camMode = 3;
      g.toast(['Kamera: omuz', 'Kamera: yakın', 'Kamera: kokpit', 'Kamera: birinci şahıs'][g.camMode]);
    }
  }
  if (code === 'KeyC') { g.camSide = -g.camSide; g.toast(g.camSide > 0 ? 'Kamera: sağ omuz' : 'Kamera: sol omuz'); }
  if (code === 'KeyU') { g.weather.toggle(); return; }
  if (code === 'KeyT') { g.hour += 1; g.world.setHour(g.hour); g.world.updateEnv(true); g.toast('Saat: ' + g.clock()); }
  if (code === 'KeyM') g.setMuted(!g.audio.muted);
  if (code === 'KeyH') g.audio.honk(true);
  if (code.startsWith('Digit')) { const n = parseInt(code.slice(5), 10); if (n >= 1 && n <= 5) g.selectWeapon(n - 1); }
}

export function bindInput(g: Game) {
  on(g, window, 'resize', () => {
    // Dönüş/boyut değişimi: kamera en-boyu ucuzdur, hemen güncelle (görüntü ezilmesin).
    // Ağır iş (render hedefi) 350 ms ertelenir; dönüş olayları üst üste binerken
    // art arda yeniden kurma telefonda/PC'de bağlamı düşürüp oyunu çökertiyordu.
    try { const a = window.innerWidth / Math.max(1, window.innerHeight); if (Math.abs(a - g.camera.aspect) > 0.001) { g.camera.aspect = a; g.camera.updateProjectionMatrix(); } } catch { /* */ }
    if (g.resizeT) clearTimeout(g.resizeT);
    g.resizeT = window.setTimeout(() => {
      g.resizeT = 0;
      try { applyGfx(g); }
      catch (e) { console.warn('[gfx] boyutlandırma hatası, sade mod', e); g.composerOk = false; try { g.renderer.setSize(window.innerWidth, window.innerHeight, false); } catch { /* */ } }
    }, 350);
  });
  // iOS'ta döndürmede resize gecikebilir; orientationchange aynı yolu tetikler.
  on(g, window, 'orientationchange', () => { window.dispatchEvent(new Event('resize')); });
  on(g, window, 'blur', () => { g.keys.clear(); g.mouse.clear(); });
  on(g, window, 'keydown', (e: KeyboardEvent) => {
    if (e.code === 'F3') { g.perfOn = !g.perfOn; e.preventDefault(); return; }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (g.captureBind) { e.preventDefault(); const cb = g.captureBind; g.captureBind = null; cb(e.code); return; }
    handleKeyDown(g, rm(g, e.code));
  });
  on(g, window, 'keyup', (e: KeyboardEvent) => { const kc = rm(g, e.code); g.keys.delete(kc); if (kc === 'KeyH') g.audio.honk(false); });
  on(g, g.canvas, 'mousedown', (e: MouseEvent) => {
    if (g.mode !== 'playing' || g.paused) return;
    g.audio.resume();
    if (!g.pointerLocked) g.requestLock();
    g.mouse.add(e.button);
    if (e.button === 0) g.fireEdge = true;
  });
  on(g, window, 'mouseup', (e: MouseEvent) => { g.mouse.delete(e.button); });
  on(g, g.canvas, 'contextmenu', (e: Event) => e.preventDefault());
  on(g, document, 'pointerlockchange', () => {
    g.pointerLocked = document.pointerLockElement === g.canvas;
    if (!g.pointerLocked && g.mode === 'playing' && !g.paused && !g.shop && !g.phoneOpen && !g.mapOpen) g.setPaused(true);
  });
  on(g, document, 'mousemove', (e: MouseEvent) => {
    g.mxn = (e.clientX / window.innerWidth - 0.5) * 2; g.myn = (e.clientY / window.innerHeight - 0.5) * 2;
    if (!g.pointerLocked || g.paused || g.mode !== 'playing') return;
    const s = 0.0022 * (g.pl.aiming ? 0.6 : 1);
    g.camYaw -= e.movementX * s;
    g.camPitch = clamp(g.camPitch - e.movementY * s, -1.15, 1.1);
    g.mouseIdle = 0;
  });
  on(g, g.canvas, 'wheel', (e: WheelEvent) => {
    if (g.mode !== 'playing' || g.paused || g.inCar || g.frozen) return;
    const dir = e.deltaY > 0 ? 1 : -1;
    nextWeaponWheel(g, dir);
  });
  on(g, document, 'visibilitychange', () => { if (document.hidden && g.mode === 'playing') g.setPaused(true); });
}
function nextWeaponWheel(g: Game, dir: number) {
  let w = g.pl.weapon;
  for (let i = 0; i < 5; i++) { w = (w + dir + 5) % 5; if (g.pl.owned[w]) break; }
  g.selectWeapon(w);
}
