// Café Luna: ikinci bina içi (haritadan ayrı oda). Mobilya/yiyecek: Kenney Furniture Kit + Food Kit (CC0, GLB).
// Duvar/zemin/tavan prosedüreldir (geçici bloklama; ASSETS.md'de işaretli).
import * as THREE from 'three';
import type { Game } from './Game';
import { CAFE } from './physics';
import { cloneProp, makeHumanQ } from './glbmodels';
import { makeExitDoor } from './exitdoor';
import type { HumanModel } from './models';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, rep: [number, number]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 4; return t;
}
const MENU = { cafe_coffee: { name: 'Kahve', price: 6, hp: 10 }, cafe_burger: { name: 'Burger', price: 15, hp: 40 }, cafe_pizza: { name: 'Pizza dilimi', price: 20, hp: 60 } } as const;

export class Cafe {
  group = new THREE.Group(); inside = false;
  /** Çıkış karartması sürerken ikinci çıkış başlamasın. */
  private leaving = false;
  private sitters: HumanModel[] = [];
  private ret = { x: 0, z: 0 }; private l1: THREE.PointLight; private l2: THREE.PointLight;
  private door: { x: number; z: number; yaw: number } | null = null;
  /** Kafe binasının dış kapısı: çıkış oyuncuyu buraya bırakır. */
  setDoor(x: number, z: number, yaw: number) { this.door = { x, z, yaw }; }
  constructor(private g: Game) {
    this.l1 = new THREE.PointLight(0xffe6c8, 0, 30, 1.5); this.l1.position.set(CAFE.x - 5, 3.3, CAFE.z);
    this.l2 = new THREE.PointLight(0xffe0b8, 0, 30, 1.5); this.l2.position.set(CAFE.x + 5, 3.3, CAFE.z);
    this.group.add(this.l1, this.l2); this.build(); g.scene.add(this.group);
    this.seatCustomers();
  }
  private seatCustomers() {
    const X = CAFE.x, Z = CAFE.z, files = ['m_Casual', 'w_Casual', 'm_Suit', 'w_Formal', 'm_Casual2', 'w_Worker'], seats: [number, number, number][] = [[-7.6, -1, Math.PI / 2], [-5.4, 3.5, -Math.PI / 2], [1.1, 2, -Math.PI / 2], [7.6, -1, -Math.PI / 2], [5.4, 3.5, Math.PI / 2]];
    seats.forEach(([sx, sz, ry], i) => {
      try {
        const m = makeHumanQ(files[i % files.length], { skin: [0xd9a37e, 0xc68a62, 0xf0c8a0, 0x8d5a3c][i % 4], hair: [0x2a1c12, 0x15110e, 0x6b4a2a, 0x9a7a3a][i % 4], scale: 0.95 });
        m.group.position.set(X + sx, 0.06, Z + sz); m.group.rotation.y = ry; m.anim!.pose = 'sit'; m.anim!.play('idle', 1); m.anim!.update(0.05); this.group.add(m.group); this.sitters.push(m);
      } catch { /* model yoksa masa boş kalır */ }
    });
  }
  update(dt: number) { if (!this.inside) return; for (const m of this.sitters) m.anim?.update(dt); }
  enter() {
    const g = this.g; this.leaving = false; this.ret = { x: g.player.x, z: g.player.z };
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity 0.22s ease;z-index:99999;pointer-events:none;';
    document.body.appendChild(overlay);
    requestAnimationFrame(() => { overlay.style.opacity = '1'; });
    setTimeout(() => {
      g.teleportPlayer(CAFE.x, CAFE.z + CAFE.hz - 3, Math.PI);
      this.inside = true; g.world.indoor = true; g.scene.environmentIntensity = 0.35; g.world.updateEnv(true); this.l1.intensity = 3.2; this.l2.intensity = 3.2;
      g.toast('Café Luna — tezgâhtan bir şey al, masaya otur.');
      requestAnimationFrame(() => { overlay.style.opacity = '0'; });
      setTimeout(() => overlay.remove(), 260);
    }, 220);
  }
  /** Işınlama ile mekândan çıkıldı: iç mekan durumunu kapat (fade yok). */
  forceExit() {
    if (!this.inside) return;
    this.inside = false; this.g.world.indoor = false; this.g.scene.environmentIntensity = 1; this.g.world.updateEnv(true); this.l1.intensity = 0; this.l2.intensity = 0;
  }
  exit() {
    if (this.leaving) return;
    this.leaving = true;
    const g = this.g;
    // Çıkışta kısa kararma/açılma efekti (diğer mekanlarla aynı).
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity 0.22s ease;z-index:99999;pointer-events:none;';
    document.body.appendChild(overlay);
    requestAnimationFrame(() => { overlay.style.opacity = '1'; });
    setTimeout(() => {
      try {
        const d = this.door;
        if (d) {
          const [sx, sz] = g.snapFree(d.x + Math.sin(d.yaw) * 1.0, d.z + Math.cos(d.yaw) * 1.0, 1.0);
          g.teleportPlayer(sx, sz, d.yaw);
        } else {
          const [sx, sz] = g.snapFree(this.ret.x, this.ret.z + 3, 1.0);
          g.teleportPlayer(sx, sz, 0);
        }
        this.inside = false; g.world.indoor = false; g.scene.environmentIntensity = 1; g.world.updateEnv(true); this.l1.intensity = 0; this.l2.intensity = 0;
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
  /** E ile kullanılan iç noktalar. true = bu sınıf işledi. */
  use(id: string): boolean {
    const g = this.g;
    if (id === 'cafe') { this.enter(); return true; }
    if (id === 'cafe_exit') { this.exit(); return true; }
    if (id === 'cafe_sit') {
      g.hour = (g.hour + 1) % 24; g.pl.hp = Math.min(100, g.pl.hp + 15); g.toast('Bir saat dinlendin (+15 can)'); return true;
    }
    const m = (MENU as Record<string, { name: string; price: number; hp: number }>)[id];
    if (m) {
      if (g.money < m.price) { g.toast('Yetersiz bakiye'); return true; }
      if (g.pl.hp >= 100) { g.toast('Canın zaten dolu'); return true; }
      g.spend(m.price); g.pl.hp = Math.min(100, g.pl.hp + m.hp); g.audio.cash(); g.toast(`${m.name} · -$${m.price} · +${m.hp} can`); return true;
    }
    return false;
  }

  private build() {
    const g = this.g, G = this.group, X = CAFE.x, Z = CAFE.z, hx = CAFE.hx, hz = CAFE.hz, H = 3.8;
    const floorT = canvasTex(256, 256, (c) => { for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { c.fillStyle = (i + j) % 2 ? '#d8c7a6' : '#6b4a35'; c.fillRect(i * 64, j * 64, 64, 64); } }, [hx / 2, hz / 2]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.55 }));
    floor.position.set(X, 0.02, Z); floor.receiveShadow = true; G.add(floor);
    const wm = new THREE.MeshStandardMaterial({ color: 0xd9c9b2, roughness: 0.9, side: THREE.DoubleSide });
    const wall = (w: number, x: number, z: number, ry: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wm); m.position.set(x, H / 2, z); m.rotation.y = ry; G.add(m); };
    wall(hx * 2, X, Z - hz, 0); wall(hx * 2, X, Z + hz, Math.PI); wall(hz * 2, X - hx, Z, Math.PI / 2); wall(hz * 2, X + hx, Z, -Math.PI / 2);
    // Güney duvarında görünür çıkış kapısı (çıkış noktasının arkasında).
    G.add(makeExitDoor(X, Z + hz - 0.04));
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xcdc2b0, roughness: 1 })); ceil.position.set(X, H, Z); G.add(ceil);
    const T = 0.6, col = g.col;
    col.addBox({ minX: X - hx - T, maxX: X - hx, minZ: Z - hz - T, maxZ: Z + hz + T, h: H }); col.addBox({ minX: X + hx, maxX: X + hx + T, minZ: Z - hz - T, maxZ: Z + hz + T, h: H });
    col.addBox({ minX: X - hx, maxX: X + hx, minZ: Z - hz - T, maxZ: Z - hz, h: H }); col.addBox({ minX: X - hx, maxX: X + hx, minZ: Z + hz, maxZ: Z + hz + T, h: H });
    // tabela
    const signT = canvasTex(512, 128, (c) => { c.fillStyle = '#3a2418'; c.fillRect(0, 0, 512, 128); c.font = 'bold 70px Georgia, serif'; c.textAlign = 'center'; c.fillStyle = '#ffd9a0'; c.fillText('Café Luna', 256, 88); }, [1, 1]);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5, 1.25), new THREE.MeshBasicMaterial({ map: signT, toneMapped: false })); sign.position.set(X, 2.9, Z - hz + 0.05); G.add(sign);
    const put = (name: string, h: number, x: number, z: number, ry = 0, y = 0) => { const o = cloneProp(name, h); if (!o) return null; o.position.set(X + x, y, Z + z); o.rotation.y = ry; G.add(o); return o; };
    // tezgâh (kuzey duvarı): dolap sırası + makine
    for (let i = -4; i <= 4; i++) put(i === -3 ? 'f_kitchenSink' : 'f_kitchenCabinet', 0.95, i * 1.05, -hz + 1.0, Math.PI);
    col.addBox({ minX: X - 5.4, maxX: X + 5.4, minZ: Z - hz + 0.4, maxZ: Z - hz + 1.7, h: 1 });
    put('f_kitchenCoffeeMachine', 0.5, -1.05, -hz + 1.0, Math.PI, 0.95); put('f_kitchenStove', 0.95, 4.2, -hz + 0.5, Math.PI); put('f_kitchenFridgeBuiltIn', 1.9, 5.7, -hz + 0.5, Math.PI);
    // tezgâh önü yemek vitrini (kullanılabilir)
    put('k_burger', 0.22, 1.05, -hz + 1.0, 0.4, 0.95); put('k_pizza', 0.12, 2.1, -hz + 1.0, 0.2, 0.95); put('k_cake', 0.25, 3.1, -hz + 1.0, 0, 0.95); put('k_donut', 0.12, -2.1, -hz + 1.0, 0, 0.95);
    // masalar + sandalyeler
    const tables: [number, number][] = [[-6.5, -1], [-6.5, 3.5], [0, 2], [6.5, -1], [6.5, 3.5]];
    for (const [tx, tz] of tables) {
      put('f_tableRound', 0.75, tx, tz); col.addBox({ minX: X + tx - 0.65, maxX: X + tx + 0.65, minZ: Z + tz - 0.65, maxZ: Z + tz + 0.65, h: 0.8 });
      put('f_chairModernCushion', 0.9, tx - 1.1, tz, Math.PI / 2); put('f_chairModernCushion', 0.9, tx + 1.1, tz, -Math.PI / 2);
      put('k_cupcake', 0.1, tx, tz, 0, 0.75);
    }
    // dekor
    put('f_pottedPlant', 1.3, -hx + 1, hz - 1.2); put('f_pottedPlant', 1.3, hx - 1, hz - 1.2); put('f_plantSmall1', 0.6, 3.3, -hz + 1.0, 0, 0.95);
    put('f_bookcaseOpen', 2.0, -hx + 0.5, -2, Math.PI / 2); put('f_loungeSofa', 0.85, hx - 1.3, 7.5 - 4, -Math.PI / 2);
    put('f_rugRectangle', 0.03, 0, 2, 0, 0.03); put('f_lampRoundFloor', 1.5, -hx + 0.9, hz - 3); put('f_radio', 0.3, -4.1, -hz + 1.0, Math.PI, 0.95);
    col.addBox({ minX: X - hx, maxX: X - hx + 1.0, minZ: Z - 3.2, maxZ: Z - 0.8, h: 2 });
    // bar tabureleri, menü panosu, pasta vitrini
    for (let i = 0; i < 4; i++) put('f_chairModernCushion', 0.85, -3.6 + i * 2.4, -hz + 2.5, Math.PI);
    {
      const menuT = canvasTex(256, 384, (c) => {
        c.fillStyle = '#241a12'; c.fillRect(0, 0, 256, 384);
        c.fillStyle = '#ffd9a0'; c.font = 'bold 30px Georgia, serif'; c.textAlign = 'center'; c.fillText('MENÜ', 128, 52);
        c.font = '20px Georgia, serif'; c.fillStyle = '#f2e6d0';
        ['Kahve   $6', 'Burger  $15', 'Pizza   $20', 'Kek     $8'].forEach((s, i) => c.fillText(s, 128, 120 + i * 46));
        c.strokeStyle = '#ffd9a0'; c.lineWidth = 4; c.strokeRect(12, 12, 232, 360);
      }, [1, 1]);
      const menu = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.65), new THREE.MeshBasicMaterial({ map: menuT, toneMapped: false }));
      menu.position.set(X - hx + 0.06, 2.05, Z - 0.5); menu.rotation.y = Math.PI / 2; G.add(menu);
      const caseM = new THREE.MeshStandardMaterial({ color: 0xcfd8de, transparent: true, opacity: 0.28, roughness: 0.08 });
      const glassCase = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 0.7), caseM);
      glassCase.position.set(X, 1.24, Z - hz + 2.05); G.add(glassCase);
      for (let i = 0; i < 3; i++) put(i % 2 ? 'k_cupcake' : 'k_donut', 0.14, -0.8 + i * 0.8, -hz + 2.05, 0, 1.02);
    }
    // etkileşim
    g.spots.push(
      { id: 'cafe_coffee', x: X - 1.05, z: Z - hz + 2.4, r: 1.3, label: 'Kahve · $6 (+10 can)', color: '#ffd9a0', icon: '☕' },
      { id: 'cafe_burger', x: X + 1.05, z: Z - hz + 2.4, r: 1.3, label: 'Burger · $15 (+40 can)', color: '#ffb35c', icon: '●' },
      { id: 'cafe_pizza', x: X + 2.1, z: Z - hz + 2.4, r: 1.3, label: 'Pizza · $20 (+60 can)', color: '#ff8a5c', icon: '●' },
      { id: 'cafe_sit', x: X, z: Z + 2, r: 2.2, label: 'Otur ve dinlen (1 saat)', color: '#9ad7ff', icon: '◐' },
      { id: 'cafe_exit', x: X, z: Z + hz - 1.8, r: 2.0, label: 'Çıkış', color: '#ffffff', icon: '⮌' },
    );
  }
}
