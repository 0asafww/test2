// Mobil dokunmatik kontroller: sanal joystick + kamera sürükleme + eylem butonları.
// Oyunun mevcut girdi modelini (keys / mouse / handleKeyDown) kullanır; ayrı bir oynanış yolu yoktur.
// Butonlar ikonludur (emoji/metin karışımı yok), boyut/şeffaflık/sol el ayarları `opts`tan gelir.
import type { Game } from './Game';

export function isTouchDevice(): boolean {
  try {
    // Sınama kancası: ?touch=1 / ?touch=0 (masaüstü tarayıcıda mobil arayüzü denemek için).
    const q = location.search;
    if (/[?&]touch=1(&|$)/.test(q)) return true;
    if (/[?&]touch=0(&|$)/.test(q)) return false;
    return ('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.matchMedia('(pointer: coarse)').matches;
  } catch { return false; }
}

// Buton ikonları: 24x24 kutu, tek çizgi (ui/icons.tsx ile aynı dil).
const SVG = {
  fire: 'M12 4.4a7.6 7.6 0 1 0 0 15.2 7.6 7.6 0 0 0 0-15.2z M12 9.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6z',
  aim: 'M3.6 8V3.6H8 M20.4 8V3.6H16 M3.6 16v4.4H8 M20.4 16v4.4H16 M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z',
  up: 'M12 19.4V5.4 M6.4 11 12 5.4l5.6 5.6',
  down: 'M12 4.6v14 M6.4 13l5.6 5.6L17.6 13',
  hand: 'M9 12.4V6.6a1.6 1.6 0 0 1 3.2 0v4.6 M12.2 11.2V5.4a1.6 1.6 0 0 1 3.2 0v5.8 M15.4 11.4V7.8a1.6 1.6 0 0 1 3.2 0v6.2a6 6 0 0 1-6 6h-1.2a6 6 0 0 1-6-6v-3.6a1.6 1.6 0 0 1 3.2 0v2',
  door: 'M15.4 3.2v17.6 M15.4 3.2 5.2 5.4v13.2l10.2 2.2 M11.4 12h.01',
  reload: 'M20 12.4a8 8 0 1 1-2.6-5.9 M20 4.2v5.2h-5.2',
  gun: 'M3.4 8.6h11.2l1.6 3.2h4.2 M8.8 11.8v4.6h4v-4.6 M5.2 8.6V6.4',
  knife: 'M5.6 18.4 18.4 5.6l2 2L7.6 20.4z M3.4 20.6l3-3',
  horn: 'M3.6 10v4h3.8l6.2 4V6l-6.2 4z M17 9.2a4.2 4.2 0 0 1 0 5.6',
  run: 'M13.6 4.4a1.8 1.8 0 1 0 0 .1 M9.2 20.6l3.2-5.2-2.2-3 4.2-2.2 2.8 4 3.2-1 M6.8 11.6l3.2-3.2 3 1',
  pause: 'M8.4 5v14 M15.6 5v14',
  cam: 'M3.6 8.4h4.2l2-2.4h4.4l2 2.4h4.2v9.2H3.6z M12 16.4a3.4 3.4 0 1 0 0-6.8 3.4 3.4 0 0 0 0 6.8z',
  radio: 'M3.6 9.2h16.8v10.4H3.6z M7.8 15.4a2 2 0 1 0 0-4 2 2 0 0 0 0 4z M14 12h4 M14 15h4 M7 5.4l10-1.4',
  phone: 'M6.4 3.6h3.1l1.5 4-2 1.4a11.2 11.2 0 0 0 6 6l1.4-2 4 1.5v3.1a1.9 1.9 0 0 1-2.1 1.9A17.2 17.2 0 0 1 4.5 5.7a1.9 1.9 0 0 1 1.9-2.1z',
  map: 'M3 6.6 9 4l6 2.6L21 4v13.4L15 20l-6-2.6L3 20z M9 4v13.4 M15 6.6V20',
} as const;

const CSS = `
#tc{position:fixed;inset:0;z-index:30;pointer-events:none;touch-action:none;-webkit-user-select:none;user-select:none;font-family:Rajdhani,system-ui,sans-serif}
#tc *{-webkit-tap-highlight-color:transparent;touch-action:none}
#tc .zone{position:absolute;pointer-events:auto}
#tc .zl{left:0;bottom:0;width:46%;height:58%}
#tc .zr{right:0;top:0;width:52%;height:100%}
#tc .stick{position:absolute;width:128px;height:128px;margin:-64px 0 0 -64px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(20,10,40,.28);display:none}
#tc .knob{position:absolute;left:50%;top:50%;width:58px;height:58px;margin:-29px 0 0 -29px;border-radius:50%;background:rgba(255,80,170,.55);border:2px solid rgba(255,255,255,.7)}
#tc .btn{position:absolute;pointer-events:auto;width:calc(var(--b,62px) * var(--bs,1));height:calc(var(--b,62px) * var(--bs,1));
  border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;
  color:#fff;background:rgba(18,9,36,var(--ba,.78));border:2px solid rgba(255,255,255,.45);
  box-shadow:0 0 14px rgba(255,60,160,.22), inset 0 0 12px rgba(255,255,255,.06);
  transition:transform .09s ease, background .09s ease, border-color .09s ease, box-shadow .09s ease}
#tc .btn:active{transform:scale(.93)}
#tc .btn svg{width:46%;height:46%;fill:none;stroke:#fff;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;opacity:.95}
#tc .btn i{font-style:normal;font-weight:700;font-size:calc(9px * var(--bs,1));letter-spacing:.06em;line-height:1;opacity:.85}
#tc .btn.on{background:rgba(255,60,160,.62);border-color:#fff;transform:scale(.96);box-shadow:0 0 18px rgba(255,60,160,.55)}
#tc .btn.big{--b:86px;background:rgba(255,40,100,calc(var(--ba,.78) * .85))}
#tc .btn.sm{--b:46px}
#tc .btn.sm i{display:none}
#tc .btn.gas{--b:96px;background:rgba(40,200,120,calc(var(--ba,.78) * .85))}
#tc .btn.brk{--b:74px;background:rgba(255,60,60,calc(var(--ba,.78) * .85))}
#tc .top{position:absolute;pointer-events:auto;top:calc(140px + env(safe-area-inset-top));right:calc(8px + env(safe-area-inset-right));left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:6px}
@media (orientation:landscape){#tc .top{top:max(8px,env(safe-area-inset-top));left:50%;right:auto;transform:translateX(-50%);flex-direction:row;align-items:center}}
#tc .top .btn{position:static}
#tc .zs{left:0;bottom:0;width:52%;height:62%;display:none}
#tc .wheel{position:absolute;left:12px;bottom:18px;width:150px;height:56px;border-radius:28px;border:2px solid rgba(255,255,255,.4);background:rgba(20,10,40,.35);pointer-events:none;display:none}
#tc .wheel i{position:absolute;top:50%;left:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;background:rgba(255,80,170,.6);border:2px solid #fff}
/* Sol el: aksiyon kümesi sola, joystick/direksiyon sağa geçer. */
#tc.lefty .zl{left:auto;right:0}
#tc.lefty .zr{right:auto;left:0}
#tc.lefty .zs{left:auto;right:0}
#tc.lefty .wheel{left:auto;right:12px}
`;

type Act = 'fire' | 'aim' | 'jump' | 'act' | 'reload' | 'weapon' | 'knife' | 'horn' | 'sprint' | 'gas' | 'brake';
type TopAct = 'pause' | 'cam' | 'radio' | 'phone' | 'map';
const TOP: { a: TopAct; label: string; icon: keyof typeof SVG }[] = [
  { a: 'pause', label: 'DURAKLAT', icon: 'pause' },
  { a: 'cam', label: 'KAMERA', icon: 'cam' },
  { a: 'radio', label: 'RADYO', icon: 'radio' },
  { a: 'phone', label: 'TELEFON', icon: 'phone' },
  { a: 'map', label: 'HARİTA', icon: 'map' },
];

export class TouchControls {
  private root: HTMLDivElement;
  private style: HTMLStyleElement;
  private stickEl!: HTMLDivElement; private knob!: HTMLDivElement;
  private movId = -1; private lookId = -1;
  private ox = 0; private oy = 0; private lx = 0; private ly = 0;
  private held = new Set<string>();
  private aimOn = false;
  private btns: Partial<Record<Act | TopAct, HTMLDivElement>> = {};
  private labels: Partial<Record<Act, HTMLElement | null>> = {};
  private raf = 0;
  private lastPref = '';

  constructor(private g: Game) {
    this.style = document.createElement('style'); this.style.textContent = CSS; document.head.appendChild(this.style);
    const r = (this.root = document.createElement('div')); r.id = 'tc';
    r.innerHTML = `
      <div class="zone zl"></div><div class="zone zs"></div><div class="wheel"><i></i></div><div class="zone zr"></div>
      <div class="stick"><div class="knob"></div></div>
      <div class="top">${TOP.map((t) => `<div class="btn sm" data-a="${t.a}" role="button" aria-label="${t.label}" tabindex="-1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SVG[t.icon]}"/></svg><i>${t.label.slice(0, 3)}</i></div>`).join('')}</div>`;
    document.body.appendChild(r);
    this.stickEl = r.querySelector('.stick') as HTMLDivElement; this.knob = r.querySelector('.knob') as HTMLDivElement;
    const mk = (label: string, act: Act, icon: keyof typeof SVG, cls = '') => {
      const b = document.createElement('div'); b.className = 'btn ' + cls; b.dataset.a = act; b.setAttribute('role', 'button'); b.setAttribute('aria-label', label); b.tabIndex = -1;
      b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${SVG[icon]}"/></svg><i>${label}</i>`;
      r.appendChild(b); this.btns[act] = b; this.labels[act] = b.querySelector('i');
    };
    mk('ATEŞ', 'fire', 'fire', 'big'); mk('NİŞAN', 'aim', 'aim'); mk('ZIPLA', 'jump', 'up'); mk('E', 'act', 'hand');
    mk('ŞARJ', 'reload', 'reload', 'sm'); mk('SİLAH', 'weapon', 'gun', 'sm'); mk('BIÇAK', 'knife', 'knife', 'sm'); mk('KORNA', 'horn', 'horn', 'sm');
    mk('KOŞ', 'sprint', 'run'); mk('GAZ', 'gas', 'up', 'gas'); mk('FREN', 'brake', 'down', 'brk');
    for (const t of TOP) {
      const el = r.querySelector(`[data-a="${t.a}"]`) as HTMLDivElement | null;
      if (el) this.btns[t.a] = el;
    }
    this.applyPrefs();
    this.layout();
    window.addEventListener('resize', this.layout); window.addEventListener('orientationchange', this.layout);
    this.bind();
    const loop = () => { this.refresh(); this.raf = requestAnimationFrame(loop); }; loop();
  }

  /** Buton boyutu/şeffaflık/sol el: ayarlardan anında uygulanır. */
  private applyPrefs() {
    const o = this.g.opts;
    const size = Math.max(0.8, Math.min(1.35, o.btnSize || 1));
    const alpha = Math.max(0.35, Math.min(1, o.btnAlpha ?? 0.78));
    this.root.style.setProperty('--bs', size.toFixed(2));
    this.root.style.setProperty('--ba', alpha.toFixed(2));
    this.root.classList.toggle('lefty', !!o.lefty);
    this.lastPref = `${size}|${alpha}|${!!o.lefty}`;
  }

  private layout = () => this.place(this.g.isInCar());
  /** Butonları iki ayrı kümede (ateş/aksiyon ve araç) üst üste binmeden yerleştirir. */
  private place(car: boolean) {
    const portrait = window.innerHeight > window.innerWidth;
    const lefty = !!this.g.opts.lefty;
    const s = Math.max(0.8, Math.min(1.35, this.g.opts.btnSize || 1));
    // Çentik ve ev çubuğu payı: butonlar ekran kenarına yapışmasın.
    const pos = (act: Act, right: number, bottom: number) => {
      const b = this.btns[act]; if (!b) return;
      const px = `calc(${right * s}px + env(safe-area-inset-${lefty ? 'left' : 'right'}))`;
      if (lefty) { b.style.left = px; b.style.right = 'auto'; } else { b.style.right = px; b.style.left = 'auto'; }
      b.style.bottom = `calc(${bottom * s}px + env(safe-area-inset-bottom))`;
    };
    if (portrait) {
      if (car) {
        // dikey araç: gaz/fren sol-sağ altta, in/e el freni üstlerinde, korna solda
        pos('gas', 16, 30); pos('brake', 128, 30); pos('act', 16, 146); pos('jump', 128, 146); pos('horn', 16, 246);
      } else {
        // dikey yaya: 3 sütun × 3 satır ızgara — eskiden rastgele yığılıp üst üste biniyordu.
        // sütun aralığı 104 px, satır aralığı 104 px: 76 px'lik butonlar asla değmez.
        pos('fire', 16, 24); pos('act', 16, 128); pos('knife', 16, 232);
        pos('jump', 120, 24); pos('aim', 120, 128); pos('reload', 120, 232);
        pos('horn', 224, 24); pos('sprint', 224, 128); pos('weapon', 224, 232);
      }
    } else if (car) {
      pos('gas', 22, 34); pos('brake', 140, 34); pos('act', 22, 148); pos('jump', 140, 148); pos('horn', 258, 34);
    } else {
      pos('fire', 24, 44); pos('act', 24, 146); pos('jump', 122, 26); pos('aim', 122, 104);
      pos('sprint', 220, 26); pos('reload', 220, 104); pos('weapon', 318, 60); pos('knife', 318, 214); pos('horn', 318, 140);
    }
    const q = (sel: string) => this.root.querySelector(sel) as HTMLDivElement;
    const zl = q('.zl'), zr = q('.zr'), zs = q('.zs'), wh = q('.wheel');
    zl.style.height = portrait ? '38%' : '58%'; zr.style.height = portrait ? '60%' : '100%'; zr.style.width = portrait ? '100%' : '52%';
    // Araçta direksiyon alanı: ekranın yarısı (gaz/fren öbür yanda kalır).
    zs.style.left = lefty ? 'auto' : '0'; zs.style.right = lefty ? '0' : 'auto';
    zs.style.width = portrait ? '100%' : '55%'; zs.style.height = portrait ? '52%' : '72%';
    wh.style.left = portrait ? '12px' : '26%';
  }

  private setKey(code: string, down: boolean) {
    if (down) { if (!this.held.has(code)) { this.held.add(code); this.g.keys.add(code); } }
    else if (this.held.delete(code)) this.g.keys.delete(code);
  }

  private bind() {
    const zl = this.root.querySelector('.zl') as HTMLElement, zr = this.root.querySelector('.zr') as HTMLElement;
    zl.addEventListener('pointerdown', (e) => {
      if (this.movId >= 0) return; this.movId = e.pointerId; zl.setPointerCapture(e.pointerId);
      this.ox = e.clientX; this.oy = e.clientY; this.stickEl.style.display = 'block'; this.stickEl.style.left = this.ox + 'px'; this.stickEl.style.top = this.oy + 'px';
      this.knob.style.transform = 'translate(0,0)';
    });
    zl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.movId) return;
      let dx = e.clientX - this.ox, dy = e.clientY - this.oy; const R = 56, m = Math.hypot(dx, dy);
      if (m > R) { dx = dx / m * R; dy = dy / m * R; }
      this.knob.style.transform = `translate(${dx}px,${dy}px)`;
      const nx = dx / R, ny = dy / R, T = 0.28;
      this.setKey('KeyW', ny < -T); this.setKey('KeyS', ny > T); this.setKey('KeyA', nx < -T); this.setKey('KeyD', nx > T);
      this.setKey('ShiftLeft', m > R * 0.97 && ny < -0.5);
    });
    const endMove = (e: PointerEvent) => {
      if (e.pointerId !== this.movId) return; this.movId = -1; this.stickEl.style.display = 'none';
      for (const k of ['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ShiftLeft']) this.setKey(k, false);
    };
    zl.addEventListener('pointerup', endMove); zl.addEventListener('pointercancel', endMove);

    const zs = this.root.querySelector('.zs') as HTMLElement, wheel = this.root.querySelector('.wheel i') as HTMLElement;
    let sid = -1, sx = 0;
    zs.addEventListener('pointerdown', (e) => { if (sid >= 0) return; sid = e.pointerId; zs.setPointerCapture(e.pointerId); sx = e.clientX; this.g.touchSteer = 0; this.g.audioResume(); });
    zs.addEventListener('pointermove', (e) => { if (e.pointerId !== sid) return; const v = Math.max(-1, Math.min(1, (e.clientX - sx) / 90)); this.g.touchSteer = v; wheel.style.transform = `translateX(${v * 40}px)`; });
    const endS = (e: PointerEvent) => { if (e.pointerId !== sid) return; sid = -1; this.g.touchSteer = null; wheel.style.transform = 'translateX(0)'; };
    zs.addEventListener('pointerup', endS); zs.addEventListener('pointercancel', endS);

    zr.addEventListener('pointerdown', (e) => { if (this.lookId >= 0) return; this.lookId = e.pointerId; zr.setPointerCapture(e.pointerId); this.lx = e.clientX; this.ly = e.clientY; });
    zr.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.lookId) return;
      this.g.touchLook(e.clientX - this.lx, e.clientY - this.ly); this.lx = e.clientX; this.ly = e.clientY;
    });
    const endLook = (e: PointerEvent) => { if (e.pointerId === this.lookId) this.lookId = -1; };
    zr.addEventListener('pointerup', endLook); zr.addEventListener('pointercancel', endLook);

    for (const el of Array.from(this.root.querySelectorAll<HTMLElement>('[data-a]'))) {
      const a = el.dataset.a!;
      el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); this.press(a, true); });
      const up = (e: PointerEvent) => { e.preventDefault(); this.press(a, false); };
      el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    }
  }

  private press(a: string, down: boolean) {
    const g = this.g;
    g.audioResume();
    switch (a) {
      case 'fire': g.touchFire(down); break;
      case 'aim': if (down) { this.aimOn = !this.aimOn; g.touchAim(this.aimOn); } break;
      case 'jump': this.setKey('Space', down); break;
      case 'sprint': this.setKey('ShiftLeft', down); break;
      case 'gas': g.touchGas = down; break;
      case 'brake': g.touchBrake = down; break;
      case 'horn': g.handleKeyDown(down ? 'KeyH' : '__none'); if (!down) g.hornOff(); break;
      case 'act': if (down) { if (g.dialog.active) g.skipDialog(); else g.handleKeyDown('KeyE'); } break;
      case 'reload': if (down) g.handleKeyDown('KeyR'); break;
      case 'weapon': if (down) g.nextWeapon(); break;
      case 'knife': if (down) g.knife(); break;
      case 'cam': if (down) g.handleKeyDown('KeyV'); break;
      case 'radio': if (down) g.handleKeyDown('KeyQ'); break;
      case 'phone': if (down) g.handleKeyDown('ArrowUp'); break;
      case 'map': if (down) g.handleKeyDown('KeyN'); break;
      case 'pause': if (down) g.handleKeyDown('Escape'); break;
    }
    this.btns[a as Act]?.classList.toggle('on', down);
  }

  private refresh() {
    const g = this.g;
    const show = g.hudMode() === 'playing' && !g.phoneOpen && !g.mapOpen;
    this.root.style.display = show ? 'block' : 'none';
    // Ayar değiştiyse ölçüyü ve yerleşimi hemen yenile.
    const pref = `${g.opts.btnSize}|${g.opts.btnAlpha}|${!!g.opts.lefty}`;
    if (pref !== this.lastPref) { this.applyPrefs(); this.layout(); }
    if (this.btns.aim) this.btns.aim.classList.toggle('on', this.aimOn);
    // Araçtayken silah/nişan butonları anlamsız: gizle.
    const car = g.isInCar();
    for (const k of ['aim', 'reload', 'weapon', 'knife', 'fire'] as Act[]) { const b = this.btns[k]; if (b) b.style.display = car ? 'none' : 'flex'; }
    if (car !== this.wasCar) { this.wasCar = car; this.place(car); }
    if (this.btns.horn) this.btns.horn.style.display = car ? 'flex' : 'none';
    const q = (sel: string) => this.root.querySelector(sel) as HTMLElement;
    const zl = q('.zl'), zs = q('.zs'), wh = q('.wheel');
    const useWheel = car && !g.opts.tilt;
    zl.style.display = car ? 'none' : 'block'; zs.style.display = useWheel ? 'block' : 'none'; wh.style.display = useWheel ? 'block' : 'none';
    if (this.btns.gas) this.btns.gas.style.display = car && !g.opts.autoGas ? 'flex' : 'none';
    if (this.btns.brake) this.btns.brake.style.display = car ? 'flex' : 'none';
    if (car && g.opts.tilt) this.ensureTilt(); if (!car) { g.touchGas = false; g.touchBrake = false; g.touchSteer = null; }
    if (this.btns.sprint) this.btns.sprint.style.display = car ? 'none' : 'flex';
    const jump = this.labels.jump; if (jump) jump.textContent = car ? 'EL FRENİ' : 'ZIPLA';
    // Araçtaki eylem butonu "İN" olur, ikonu kapıya döner.
    const act = this.labels.act; if (act) act.textContent = car ? 'İN' : 'E';
    const actEl = this.btns.act;
    if (actEl) {
      const path = actEl.querySelector('path');
      if (path) path.setAttribute('d', car ? SVG.door : SVG.hand);
      actEl.setAttribute('aria-label', car ? 'Araçtan in' : 'Etkileşim');
    }
  }

  private tiltOn = false; private wasCar = false;
  private ensureTilt() {
    if (this.tiltOn) return; this.tiltOn = true;
    const on = (e: DeviceOrientationEvent) => { const portrait = window.innerHeight > window.innerWidth; const v = portrait ? (e.gamma ?? 0) : ((e.beta ?? 0) * (window.orientation === -90 ? -1 : 1)); this.g.tiltV = Math.max(-1, Math.min(1, v / 30)); };
    const DO = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> };
    if (DO.requestPermission) DO.requestPermission().then((r) => { if (r === 'granted') window.addEventListener('deviceorientation', on); }).catch(() => { /* */ });
    else window.addEventListener('deviceorientation', on);
  }
  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.layout); window.removeEventListener('orientationchange', this.layout);
    this.root.remove(); this.style.remove();
  }
}
