// Mobil dokunmatik kontroller: sanal joystick + kamera sürükleme + eylem butonları.
// Oyunun mevcut girdi modelini (keys / mouse / handleKeyDown) kullanır; ayrı bir oynanış yolu yoktur.
import type { Game } from './Game';

export function isTouchDevice(): boolean {
  try {
    return ('ontouchstart' in window || navigator.maxTouchPoints > 0) && window.matchMedia('(pointer: coarse)').matches;
  } catch { return false; }
}

const CSS = `
#tc{position:fixed;inset:0;z-index:30;pointer-events:none;touch-action:none;-webkit-user-select:none;user-select:none;font-family:Rajdhani,system-ui,sans-serif}
#tc *{-webkit-tap-highlight-color:transparent;touch-action:none}
#tc .zone{position:absolute;pointer-events:auto}
#tc .zl{left:0;bottom:0;width:46%;height:58%}
#tc .zr{right:0;top:0;width:52%;height:100%}
#tc .stick{position:absolute;width:128px;height:128px;margin:-64px 0 0 -64px;border-radius:50%;border:2px solid rgba(255,255,255,.35);background:rgba(20,10,40,.28);display:none}
#tc .knob{position:absolute;left:50%;top:50%;width:58px;height:58px;margin:-29px 0 0 -29px;border-radius:50%;background:rgba(255,80,170,.55);border:2px solid rgba(255,255,255,.7)}
#tc .btn{position:absolute;pointer-events:auto;width:var(--b,62px);height:var(--b,62px);border-radius:50%;display:flex;align-items:center;justify-content:center;
 color:#fff;font-weight:700;font-size:13px;letter-spacing:.04em;background:rgba(20,10,40,.5);border:2px solid rgba(255,255,255,.45);box-shadow:0 0 14px rgba(255,60,160,.25)}
#tc .btn.on{background:rgba(255,60,160,.6);border-color:#fff}
#tc .btn.big{--b:86px;background:rgba(255,40,100,.45)}
#tc .btn.sm{--b:46px;font-size:10px}
/* Dikeyde üst bar sağ kenara iner: görev başlığı ve para ile çakışmaz. */
#tc .top{position:absolute;pointer-events:auto;top:calc(140px + env(safe-area-inset-top));right:calc(8px + env(safe-area-inset-right));left:auto;display:flex;flex-direction:column;align-items:flex-end;gap:6px}
@media (orientation:landscape){#tc .top{top:max(8px,env(safe-area-inset-top));left:50%;right:auto;transform:translateX(-50%);flex-direction:row;align-items:center}}
#tc .top .btn{position:static}
#tc .zs{left:0;bottom:0;width:52%;height:62%;display:none}
#tc .wheel{position:absolute;left:12px;bottom:18px;width:150px;height:56px;border-radius:28px;border:2px solid rgba(255,255,255,.4);background:rgba(20,10,40,.35);pointer-events:none;display:none}
#tc .wheel i{position:absolute;top:50%;left:50%;width:56px;height:56px;margin:-28px 0 0 -28px;border-radius:50%;background:rgba(255,80,170,.6);border:2px solid #fff}
#tc .btn.gas{--b:96px;background:rgba(40,200,120,.45)}
#tc .btn.brk{--b:74px;background:rgba(255,60,60,.45)}
#tc .hint{position:absolute;left:50%;bottom:6px;transform:translateX(-50%);color:#fff9;font-size:11px;pointer-events:none}
`;

export class TouchControls {
  private root: HTMLDivElement;
  private style: HTMLStyleElement;
  private stickEl!: HTMLDivElement; private knob!: HTMLDivElement;
  private movId = -1; private lookId = -1;
  private ox = 0; private oy = 0; private lx = 0; private ly = 0;
  private held = new Set<string>();
  private aimOn = false;
  private btns: Record<string, HTMLDivElement> = {};
  private raf = 0;

  constructor(private g: Game) {
    this.style = document.createElement('style'); this.style.textContent = CSS; document.head.appendChild(this.style);
    const r = (this.root = document.createElement('div')); r.id = 'tc';
    r.innerHTML = `
      <div class="zone zl"></div><div class="zone zs"></div><div class="wheel"><i></i></div><div class="zone zr"></div>
      <div class="stick"><div class="knob"></div></div>
      <div class="top"><div class="btn sm" data-a="pause">II</div><div class="btn sm" data-a="cam">KAM</div><div class="btn sm" data-a="radio">♪</div><div class="btn sm" data-a="phone">TEL</div><div class="btn sm" data-a="map">HRT</div></div>`;
    document.body.appendChild(r);
    this.stickEl = r.querySelector('.stick') as HTMLDivElement; this.knob = r.querySelector('.knob') as HTMLDivElement;
    const mk = (label: string, act: string, cls = '') => {
      const b = document.createElement('div'); b.className = 'btn ' + cls; b.textContent = label; b.dataset.a = act; r.appendChild(b); this.btns[act] = b; return b;
    };
    mk('ATEŞ', 'fire', 'big'); mk('NİŞAN', 'aim'); mk('ZIPLA', 'jump'); mk('E', 'act'); mk('ŞARJ', 'reload', 'sm'); mk('SİLAH', 'weapon', 'sm'); mk('BIÇAK', 'knife', 'sm'); mk('KORNA', 'horn', 'sm'); mk('KOŞ', 'sprint', 'sm'); mk('GAZ', 'gas', 'gas'); mk('FREN', 'brake', 'brk');
    this.layout();
    window.addEventListener('resize', this.layout); window.addEventListener('orientationchange', this.layout);
    this.bind();
    const loop = () => { this.refresh(); this.raf = requestAnimationFrame(loop); }; loop();
  }

  private layout = () => this.place(this.g.isInCar());
  /** Butonları iki ayrı kümede (ateş/aksiyon ve araç) üst üste binmeden yerleştirir. */
  private place(car: boolean) {
    const portrait = window.innerHeight > window.innerWidth;
    // Çentik ve ev çubuğu payı: butonlar iPhone kenarına yapışmasın.
    const pos = (act: string, right: number, bottom: number) => { const b = this.btns[act]; if (b) { b.style.right = `calc(${right}px + env(safe-area-inset-right))`; b.style.bottom = `calc(${bottom}px + env(safe-area-inset-bottom))`; } };
    if (portrait) {
      if (car) {
        pos('gas', 16, 30); pos('brake', 128, 30); pos('act', 16, 146); pos('jump', 128, 146); pos('horn', 16, 246);
      } else {
        pos('fire', 16, 108); pos('act', 16, 20); pos('jump', 112, 24); pos('aim', 112, 122);
        pos('sprint', 16, 204); pos('reload', 112, 210); pos('weapon', 206, 154); pos('knife', 206, 216); pos('horn', 206, 86);
      }
    } else if (car) {
      pos('gas', 22, 34); pos('brake', 140, 34); pos('act', 22, 148); pos('jump', 140, 148); pos('horn', 258, 34);
    } else {
      pos('fire', 24, 44); pos('act', 24, 146); pos('jump', 122, 26); pos('aim', 122, 104);
      pos('sprint', 220, 26); pos('reload', 220, 104); pos('weapon', 318, 60); pos('knife', 318, 214); pos('horn', 318, 140);
    }
    const zl = this.root.querySelector('.zl') as HTMLDivElement, zr = this.root.querySelector('.zr') as HTMLDivElement;
    const zs = this.root.querySelector('.zs') as HTMLDivElement, wh = this.root.querySelector('.wheel') as HTMLDivElement;
    zl.style.height = portrait ? '38%' : '58%'; zr.style.height = portrait ? '60%' : '100%'; zr.style.width = portrait ? '100%' : '52%';
    // Araçta direksiyon alanı: sol yarı, tam yükseklik (gaz/fren sağ altta kalır).
    zs.style.left = '0'; zs.style.bottom = '0'; zs.style.width = portrait ? '100%' : '55%'; zs.style.height = portrait ? '52%' : '72%';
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
    this.btns[a]?.classList.toggle('on', down);
  }

  private refresh() {
    const show = this.g.hudMode() === 'playing' && !this.g.phoneOpen && !this.g.mapOpen;
    this.root.style.display = show ? 'block' : 'none';
    if (this.btns.aim) this.btns.aim.classList.toggle('on', this.aimOn);
    // araçtayken silah/nişan/yürü butonları anlamsız: gizle
    const car = this.g.isInCar();
    for (const k of ['aim', 'reload', 'weapon', 'knife', 'fire']) this.btns[k].style.display = car ? 'none' : 'flex';
    if (car !== this.wasCar) { this.wasCar = car; this.place(car); }
    this.btns.horn.style.display = car ? 'flex' : 'none';
    const zl = this.root.querySelector('.zl') as HTMLElement, zs = this.root.querySelector('.zs') as HTMLElement, wh = this.root.querySelector('.wheel') as HTMLElement;
    const useWheel = car && !this.g.opts.tilt;
    zl.style.display = car ? 'none' : 'block'; zs.style.display = useWheel ? 'block' : 'none'; wh.style.display = useWheel ? 'block' : 'none';
    this.btns.gas.style.display = car && !this.g.opts.autoGas ? 'flex' : 'none'; this.btns.brake.style.display = car ? 'flex' : 'none';
    if (car && this.g.opts.tilt) this.ensureTilt(); if (!car) { this.g.touchGas = false; this.g.touchBrake = false; this.g.touchSteer = null; }
    this.btns.sprint.style.display = car ? 'none' : 'flex';
    this.btns.jump.textContent = car ? 'EL FRENİ' : 'ZIPLA';
    this.btns.act.textContent = car ? 'İN' : 'E';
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
