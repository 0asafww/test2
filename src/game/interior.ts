import * as THREE from 'three';
import type { Game } from './Game';
import { INT } from './physics';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { makeExitDoor } from './exitdoor';

type GameId = 'bowl' | 'hoop' | 'dart';
export interface MiniView { title: string; text: string; meter: number; lo: number; hi: number; score: number; shots: number }

function tex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, rep: [number, number] = [1, 1]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 4; return t;
}
const lathe = (pts: [number, number][], seg = 12) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

/** Eğlence merkezi: haritadan ayrı oda (INT), 3 mini oyun: bowling, basketbol, dart. Zamanlama ölçeri + ödül. */
export class Interior {
  group = new THREE.Group();
  inside = false;
  /** Çıkış karartması sürerken ikinci çıkış başlamasın. */
  private leaving = false;
  private ret = { x: 0, z: 0 };
  private cur: { id: GameId; shots: number; score: number; meter: number; dir: number; phase: 'aim' | 'fly'; t: number; total: number } | null = null;
  private anim: ((dt: number) => boolean) | null = null;
  private pins: THREE.Mesh[] = []; private pinHome: THREE.Vector3[] = [];
  private ball!: THREE.Mesh; private hoopBall!: THREE.Mesh; private dart!: THREE.Mesh;
  private light1: THREE.PointLight; private light2: THREE.PointLight;
  private rings: { x: number; z: number }[] = [];
  readonly cx = INT.x; readonly cz = INT.z;

  constructor(private g: Game) {
    this.light1 = new THREE.PointLight(0xff4fb0, 0, 40, 1.6); this.light1.position.set(INT.x - 10, 4.6, INT.z);
    this.light2 = new THREE.PointLight(0x4fd8ff, 0, 40, 1.6); this.light2.position.set(INT.x + 10, 4.6, INT.z);
    this.group.add(this.light1, this.light2);
    this.build();
    g.scene.add(this.group);
  }

  get busy() { return !!this.cur; }
  view(): MiniView | null {
    const c = this.cur; if (!c) return null;
    const names = { bowl: 'BOWLING', hoop: 'BASKETBOL', dart: 'DART' };
    return { title: names[c.id], text: c.phase === 'aim' ? `Atış ${c.shots + 1}/5 · [E] ile durdur — yeşil bölge = tam isabet` : 'Atış...', meter: c.meter, lo: 0.42, hi: 0.58, score: c.score, shots: c.shots };
  }

  // ------------------------------------------------------------ giriş / çıkış
  enter() {
    const g = this.g;
    this.leaving = false;
    this.ret = { x: g.player.x, z: g.player.z };
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity 0.22s ease;z-index:99999;pointer-events:none;';
    document.body.appendChild(overlay);
    requestAnimationFrame(() => { overlay.style.opacity = '1'; });
    setTimeout(() => {
      g.teleportPlayer(INT.x, INT.z + INT.hz - 6.5, Math.PI);
      this.inside = true; g.world.indoor = true; g.scene.environmentIntensity = 0.3; g.world.updateEnv(true); this.light1.intensity = 12; this.light2.intensity = 12;
      g.toast('Neon Arcade — bowling, basketbol ve dart. Para kazanabilirsin.');
      requestAnimationFrame(() => { overlay.style.opacity = '0'; });
      setTimeout(() => overlay.remove(), 260);
    }, 220);
  }
  /** Işınlama ile mekândan çıkıldı: iç mekan durumunu kapat (fade yok). */
  forceExit() {
    if (!this.inside) return;
    this.cancel();
    this.inside = false; this.g.world.indoor = false; this.g.scene.environmentIntensity = 1; this.g.world.updateEnv(true); this.light1.intensity = 0; this.light2.intensity = 0;
  }
  exit() {
    if (this.leaving) return;
    this.leaving = true;
    this.cancel();
    const g = this.g;
    // Çıkışta kısa kararma/açılma efekti (diğer mekanlarla aynı).
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity 0.22s ease;z-index:99999;pointer-events:none;';
    document.body.appendChild(overlay);
    requestAnimationFrame(() => { overlay.style.opacity = '1'; });
    setTimeout(() => {
      try {
        const [sx, sz] = g.snapFree(this.ret.x, this.ret.z + 3, 1.0);
        g.teleportPlayer(sx, sz, 0);
        this.inside = false; g.world.indoor = false; g.scene.environmentIntensity = 1; g.world.updateEnv(true); this.light1.intensity = 0; this.light2.intensity = 0;
        g.snapCamera();
      } catch {
        try {
          this.forceExit();
          const [sx, sz] = g.snapFree(this.ret.x, this.ret.z + 3, 1.0);
          g.teleportPlayer(sx, sz, 0);
          g.snapCamera();
        } catch { /* */ }
      } finally {
        this.leaving = false;
        requestAnimationFrame(() => { overlay.style.opacity = '0'; });
        setTimeout(() => overlay.remove(), 260);
        setTimeout(() => overlay.remove(), 900);
      }
    }, 220);
  }
  cancel() { this.cur = null; this.anim = null; this.resetPins(); this.ball.visible = false; this.hoopBall.visible = false; this.dart.visible = false; }

  // ------------------------------------------------------------ oyun akışı
  start(id: GameId) {
    if (this.cur) return;
    this.cur = { id, shots: 0, score: 0, meter: 0, dir: 1, phase: 'aim', t: 0, total: 0 };
    this.resetPins();
    this.g.toast(id === 'bowl' ? 'Bowling: 5 atış' : id === 'hoop' ? 'Basketbol: 5 şut' : 'Dart: 5 atış');
  }
  /** E tuşu: ölçeri durdur ve atışı yap */
  press() {
    const c = this.cur; if (!c || c.phase !== 'aim') return;
    c.phase = 'fly';
    const acc = 1 - Math.min(1, Math.abs(c.meter - 0.5) * 2); // 1 = tam orta
    const side = (c.meter - 0.5) * 2; // -1..1 sapma yönü
    if (c.id === 'bowl') this.throwBall(acc, side);
    else if (c.id === 'hoop') this.shootHoop(acc, side);
    else this.throwDart(acc, side);
  }

  update(dt: number) {
    const c = this.cur;
    if (!c) return;
    if (c.phase === 'aim') {
      c.meter += c.dir * dt * (0.9 + c.shots * 0.12);
      if (c.meter > 1) { c.meter = 1; c.dir = -1; } else if (c.meter < 0) { c.meter = 0; c.dir = 1; }
    } else if (this.anim && !this.anim(dt)) {
      this.anim = null; c.shots++; c.meter = 0; c.dir = 1;
      if (c.shots >= 5) this.finish(); else { c.phase = 'aim'; this.resetPins(); }
    }
  }

  private finish() {
    const c = this.cur!, g = this.g;
    const reward = c.id === 'bowl' ? c.score * 6 : c.id === 'hoop' ? c.score * 15 : c.score * 2;
    g.earn(reward); g.audio.cash();
    g.setBanner(c.id === 'bowl' ? 'BOWLING BİTTİ' : c.id === 'hoop' ? 'BASKETBOL BİTTİ' : 'DART BİTTİ', `Skor ${c.score} · +$${reward}`, 'pass', 3.5);
    this.cur = null; this.resetPins(); this.ball.visible = false; this.hoopBall.visible = false; this.dart.visible = false;
  }

  // ------------------------------------------------------------ bowling
  private throwBall(acc: number, side: number) {
    const c = this.cur!, x0 = INT.x, z0 = INT.z + 3, z1 = INT.z - 12;
    const dev = side * (1 - acc) * 1.1 + (Math.random() - 0.5) * 0.15;
    let t = 0; this.ball.visible = true; this.ball.position.set(x0, 0.22, z0);
    let hit = false;
    this.anim = (dt) => {
      t += dt; const k = Math.min(1, t / 1.5);
      this.ball.position.set(x0 + dev * k, 0.22, z0 + (z1 - z0) * k);
      this.ball.rotation.x -= dt * 12;
      if (k >= 1 && !hit) {
        hit = true;
        // devrilen kuka sayısı: orta isabet = çok, kenar = az
        const down = Math.max(0, Math.min(10, Math.round(10 * Math.max(0, 1 - Math.abs(dev) * 0.75) + (Math.random() - 0.5) * 2)));
        const order = [...this.pins.keys()].sort(() => Math.random() - 0.5).slice(0, down);
        order.forEach((i) => { this.pins[i].userData.fall = { vx: (Math.random() - 0.5) * 3, vz: -1.5 - Math.random() * 3, rz: (Math.random() - 0.5) * 6, t: 0 }; });
        c.score += down; this.g.toast(down === 10 ? 'STRIKE!' : `${down} kukla`);
        t = 0;
      }
      if (hit) {
        for (const p of this.pins) { const f = p.userData.fall; if (!f) continue; f.t += dt; p.position.x += f.vx * dt; p.position.z += f.vz * dt * Math.max(0, 1 - f.t); p.rotation.z += f.rz * dt; p.position.y = Math.max(0.08, p.position.y - dt * 0.5); }
        if (t > 1.1) { this.ball.visible = false; return false; }
      }
      return true;
    };
  }
  private resetPins() { this.pins.forEach((p, i) => { p.position.copy(this.pinHome[i]); p.rotation.set(0, 0, 0); p.userData.fall = undefined; }); }

  // ------------------------------------------------------------ basketbol
  private shootHoop(acc: number, side: number) {
    const c = this.cur!, sx = INT.x - 12, sz = INT.z, hx = INT.x - 21.2, hy = 3.05, hz = INT.z;
    const make = acc > 0.72 || (acc > 0.5 && Math.random() < 0.35);
    const ex = make ? hx : hx + 0.5 + (1 - acc) * 1.2, ez = make ? hz : hz + side * (0.6 + (1 - acc));
    let t = 0, done = false; this.hoopBall.visible = true;
    this.anim = (dt) => {
      t += dt; const k = Math.min(1, t / 0.95);
      this.hoopBall.position.set(sx + (ex - sx) * k, 1.6 + (hy - 1.6) * k + Math.sin(k * Math.PI) * 2.2 - (k > 0.9 && make ? (k - 0.9) * 8 : 0), sz + (ez - sz) * k);
      if (t > 1.05 && !done) { done = true; if (make) { c.score++; this.g.toast('Pota!'); } else this.g.toast('Kaçtı'); }
      if (t > 1.3) { this.hoopBall.visible = false; return false; }
      return true;
    };
  }

  // ------------------------------------------------------------ dart
  private throwDart(acc: number, side: number) {
    const c = this.cur!, bx = INT.x + 22.7, by = 1.75, bz = INT.z, sx = INT.x + 16, sz = INT.z;
    const miss = (1 - acc) * 0.42;
    const ex = bz + side * miss + (Math.random() - 0.5) * 0.06, ey = by + (Math.random() - 0.5) * miss * 0.9;
    const dist = Math.hypot(ex - bz, ey - by);
    const pts = dist < 0.025 ? 50 : dist < 0.07 ? 25 : dist < 0.14 ? 15 : dist < 0.22 ? 8 : dist < 0.3 ? 3 : 0;
    let t = 0; this.dart.visible = true;
    this.anim = (dt) => {
      t += dt; const k = Math.min(1, t / 0.45);
      this.dart.position.set(sx + (bx - sx) * k, 1.5 + (ey - 1.5) * k + Math.sin(k * Math.PI) * 0.25, sz + (ex - sz) * k);
      if (t > 0.5 && t - dt <= 0.5) { c.score += pts; this.g.toast(pts === 50 ? 'ORTA NOKTA! +50' : pts ? `+${pts}` : 'Iskaladı'); }
      if (t > 1.4) { this.dart.visible = false; return false; }
      return true;
    };
  }

  // ------------------------------------------------------------ oda modeli
  private build() {
    const g = this.g, G = this.group, X = INT.x, Z = INT.z, hx = INT.hx, hz = INT.hz, H = 5.6;
    const floorT = tex(512, 512, (c) => { c.fillStyle = '#2a2040'; c.fillRect(0, 0, 512, 512); c.strokeStyle = '#4a3a6e'; c.lineWidth = 3; for (let i = 0; i <= 512; i += 128) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 512); c.moveTo(0, i); c.lineTo(512, i); c.stroke(); } c.fillStyle = '#ff3fa4'; c.fillRect(250, 0, 12, 512); }, [hx / 4, hz / 4]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.35, metalness: 0.2 }));
    floor.position.set(X, 0.02, Z); floor.receiveShadow = true; G.add(floor);
    const wallT = tex(512, 256, (c) => { const gr = c.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, '#4a2f8f'); gr.addColorStop(1, '#6a3aa8'); c.fillStyle = gr; c.fillRect(0, 0, 512, 256); c.fillStyle = '#ff3fa4'; c.fillRect(0, 200, 512, 6); c.fillStyle = '#38e8ff'; c.fillRect(0, 212, 512, 3); c.fillStyle = 'rgba(255,255,255,0.05)'; for (let i = 0; i < 512; i += 64) c.fillRect(i, 0, 3, 256); }, [hx / 3, 1]);
    const wm = new THREE.MeshStandardMaterial({ map: wallT, roughness: 0.8, side: THREE.DoubleSide });
    const wall = (w: number, x: number, z: number, ry: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wm); m.position.set(x, H / 2, z); m.rotation.y = ry; G.add(m); };
    wall(hx * 2, X, Z - hz, 0); wall(hx * 2, X, Z + hz, Math.PI); wall(hz * 2, X - hx, Z, Math.PI / 2); wall(hz * 2, X + hx, Z, -Math.PI / 2);
    // Güney duvarında görünür çıkış kapısı (çıkış noktasının arkasında).
    G.add(makeExitDoor(X, Z + hz - 0.04));
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a2d66, roughness: 1 }));
    ceil.position.set(X, H, Z); G.add(ceil);
    // neon çizgiler (tavan)
    const neon = (col: number, x: number, z: number, w: number, d: number, y = H - 0.05) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.06, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(2.4), toneMapped: false })); m.position.set(x, y, z); G.add(m); };
    for (let i = -2; i <= 2; i++) neon(i % 2 ? 0x38e8ff : 0xff3fa4, X + i * 8, Z, 0.25, hz * 2 - 2);
    // duvar kolayları (çarpışma)
    const col = g.col, T = 0.6;
    col.addBox({ minX: X - hx - T, maxX: X - hx, minZ: Z - hz - T, maxZ: Z + hz + T, h: H }); col.addBox({ minX: X + hx, maxX: X + hx + T, minZ: Z - hz - T, maxZ: Z + hz + T, h: H });
    col.addBox({ minX: X - hx, maxX: X + hx, minZ: Z - hz - T, maxZ: Z - hz, h: H }); col.addBox({ minX: X - hx, maxX: X + hx, minZ: Z + hz, maxZ: Z + hz + T, h: H });
    // --- bowling pisti (orta) ---
    const laneT = tex(128, 512, (c) => { c.fillStyle = '#c99a5a'; c.fillRect(0, 0, 128, 512); c.strokeStyle = 'rgba(90,50,20,0.35)'; c.lineWidth = 2; for (let i = 0; i < 128; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i, 512); c.stroke(); } c.fillStyle = '#7a4a22'; for (let i = 0; i < 7; i++) c.fillRect(20 + i * 14, 120, 4, 6); }, [1, 1]);
    for (const dx of [-4.5, 0, 4.5]) {
      const lane = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 17), new THREE.MeshStandardMaterial({ map: laneT, roughness: 0.25, metalness: 0.1 }));
      lane.position.set(X + dx, 0.06, Z - 5); lane.receiveShadow = true; G.add(lane);
      for (const s of [-0.85, 0.85]) { const gt = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.05, 17), new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.6 })); gt.position.set(X + dx + s, 0.03, Z - 5); G.add(gt); }
    }
    // kuka (oynanan pist: orta) — Lathe
    const pinGeo = lathe([[0, 0], [0.06, 0], [0.065, 0.08], [0.045, 0.2], [0.04, 0.26], [0.055, 0.34], [0.06, 0.4], [0.045, 0.45], [0, 0.46]], 12);
    const pinMat = new THREE.MeshStandardMaterial({ color: 0xf2f2ee, roughness: 0.3 });
    const rows = [[0], [-0.5, 0.5], [-1, 0, 1], [-1.5, -0.5, 0.5, 1.5]];
    rows.forEach((r, ri) => r.forEach((o) => { const p = new THREE.Mesh(pinGeo.clone().scale(1.2, 1.2, 1.2), pinMat); p.position.set(X + o * 0.3, 0.1, Z - 12.5 - ri * 0.26); p.castShadow = true; G.add(p); this.pins.push(p); this.pinHome.push(p.position.clone()); }));
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), new THREE.MeshStandardMaterial({ color: 0x1b3aa0, roughness: 0.15, metalness: 0.3 })); this.ball.visible = false; G.add(this.ball);
    // --- basket potası (batı duvarı) ---
    const hxp = X - 21.8;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.05, 1.8), new THREE.MeshStandardMaterial({ color: 0xf4f4f6, roughness: 0.3 })); board.position.set(hxp, 3.4, Z); G.add(board);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.02, 8, 24).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xff6a2a, roughness: 0.4 })); rim.position.set(hxp + 0.6, 3.05, Z); G.add(rim);
    const net = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.13, 0.4, 12, 3, true), new THREE.MeshBasicMaterial({ color: 0xffffff, wireframe: true, transparent: true, opacity: 0.6 })); net.position.set(hxp + 0.6, 2.85, Z); G.add(net);
    this.hoopBall = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 10), new THREE.MeshStandardMaterial({ color: 0xd9692a, roughness: 0.7 })); this.hoopBall.visible = false; G.add(this.hoopBall);
    // --- dart tahtası (doğu duvarı) ---
    const dbT = tex(256, 256, (c) => { const cx = 128; const cols = ['#111', '#e8e2c8']; for (let r = 6; r >= 1; r--) { c.fillStyle = r % 2 ? '#c4222a' : '#1f8a3c'; c.beginPath(); c.arc(cx, cx, r * 20, 0, 7); c.fill(); } c.fillStyle = cols[0]; c.beginPath(); c.arc(cx, cx, 8, 0, 7); c.fill(); c.fillStyle = '#c4222a'; c.beginPath(); c.arc(cx, cx, 4, 0, 7); c.fill(); });
    const db = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.05, 28).rotateZ(Math.PI / 2), [new THREE.MeshStandardMaterial({ color: 0x1a1a1a }), new THREE.MeshStandardMaterial({ map: dbT, roughness: 0.8 }), new THREE.MeshStandardMaterial({ color: 0x1a1a1a })]);
    db.position.set(X + hx - 0.4, 1.75, Z); G.add(db);
    this.dart = new THREE.Mesh(lathe([[0, 0], [0.012, 0], [0.012, 0.12], [0.004, 0.2], [0, 0.2]], 6).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xd8d8e0, metalness: 0.8, roughness: 0.3 })); this.dart.visible = false; G.add(this.dart);
    // --- dekor: arcade kabinleri, tabela ---
    const cab: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 8; i++) { const b = new THREE.BoxGeometry(0.9, 1.8, 0.8); b.translate(X - 17 + i * 1.3, 0.9, Z + hz - 1.2); cab.push(b); }
    const cabM = new THREE.Mesh(mergeGeometries(cab)!, new THREE.MeshStandardMaterial({ color: 0x2a1a55, roughness: 0.5, metalness: 0.2 })); cabM.castShadow = true; G.add(cabM);
    for (let i = 0; i < 8; i++) { const sc = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color([0xff3fa4, 0x38e8ff, 0xffd23f, 0x50ff90][i % 4]).multiplyScalar(2), toneMapped: false })); sc.position.set(X - 17 + i * 1.3, 1.35, Z + hz - 1.2 - 0.41); sc.rotation.y = Math.PI; G.add(sc); }
    col.addBox({ minX: X - 17.6, maxX: X - 17 + 7 * 1.3 + 0.6, minZ: Z + hz - 1.7, maxZ: Z + hz - 0.7, h: 1.8 });
    const signT = tex(512, 128, (c) => { c.fillStyle = '#0b0614'; c.fillRect(0, 0, 512, 128); c.font = 'bold 64px Impact, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#ff3fa4'; c.shadowColor = '#ff3fa4'; c.shadowBlur = 24; c.fillText('NEON ARCADE', 256, 82); });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8, 2), new THREE.MeshBasicMaterial({ map: signT, toneMapped: false })); sign.position.set(X, 4.0, Z - hz + 0.05); G.add(sign);
    // --- ek detay: ayakkabı rafı, top rafı, bar ve oturma
    {
      const shelf = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.7 });
      const shelfBox = (w: number, h: number, d: number, x: number, y: number, z: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), shelf); m.position.set(x, y, z); m.castShadow = true; G.add(m); };
      shelfBox(0.5, 1.8, 4.4, X - hx + 0.3, 0.9, Z + 3.0);
      for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) {
        const s = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.3), new THREE.MeshStandardMaterial({ color: [0xf2f2f2, 0x2a2a32, 0xc23a3a][(r + k) % 3], roughness: 0.8 }));
        s.position.set(X - hx + 0.32, 0.45 + r * 0.52, Z + 1.2 + k * 0.62); G.add(s);
      }
      // top dönüş rafı
      const rack = new THREE.Group();
      for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), new THREE.MeshStandardMaterial({ color: [0x1b3aa0, 0xc23a3a, 0x2a8a4a, 0xd8a020][(i + j) % 4], roughness: 0.25, metalness: 0.25 }));
        b.position.set(X + 6.0 + j * 0.26, 0.15 + i * 0.24, Z - 13.4); rack.add(b);
      }
      G.add(rack);
      // bar + tabureler
      const bar = new THREE.Mesh(new THREE.BoxGeometry(7.5, 1.05, 1.0), new THREE.MeshStandardMaterial({ color: 0x2a1a3a, roughness: 0.5, metalness: 0.2 }));
      bar.position.set(X + 14, 0.52, Z + hz - 3.2); bar.castShadow = true; G.add(bar);
      col.addBox({ minX: X + 10.25, maxX: X + 17.75, minZ: Z + hz - 3.7, maxZ: Z + hz - 2.7, h: 1.1 });
      for (let i = 0; i < 4; i++) {
        const st = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.62, 10), new THREE.MeshStandardMaterial({ color: 0x14141c, roughness: 0.6 }));
        st.position.set(X + 11.4 + i * 1.6, 0.31, Z + hz - 4.6); G.add(st);
      }
      // neon afiş
      const pT = tex(256, 384, (c) => { const gr = c.createLinearGradient(0, 0, 0, 384); gr.addColorStop(0, '#12002a'); gr.addColorStop(1, '#5a1060'); c.fillStyle = gr; c.fillRect(0, 0, 256, 384); c.fillStyle = '#ff3fa4'; c.font = 'bold 52px Impact, sans-serif'; c.textAlign = 'center'; c.fillText('ARCADE', 128, 150); c.fillStyle = '#38e8ff'; c.font = 'bold 30px Impact, sans-serif'; c.fillText('OPEN', 128, 220); });
      const poster = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.4), new THREE.MeshBasicMaterial({ map: pT, toneMapped: false }));
      poster.position.set(X - hx + 0.07, 2.2, Z - 8); poster.rotation.y = Math.PI / 2; G.add(poster);
    }
    G.position.y = 0;
    // etkileşim noktaları
    g.spots.push(
      { id: 'bowl', x: X, z: Z + 3.6, r: 1.7, label: 'Bowling oyna (5 atış)', color: '#ff3fa4', icon: '●' },
      { id: 'hoop', x: X - 12, z: Z, r: 1.7, label: 'Basketbol (5 şut)', color: '#ff9a3a', icon: '●' },
      { id: 'dart', x: X + 16, z: Z, r: 1.7, label: 'Dart (5 atış)', color: '#38e8ff', icon: '●' },
      { id: 'exit', x: X, z: Z + hz - 3, r: 2.2, label: 'Çıkış', color: '#ffffff', icon: '⮌' },
    );
    void this.rings;
  }
}
