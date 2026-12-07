// Dükkân/ev iç mekanları: Silah dükkânı, Butik, Oyuncunun evi. Mobilya: Kenney Furniture Kit (CC0, GLB). Silah/giysi sergisi prosedürel (kutu geometri).
import * as THREE from 'three';
import type { Game } from './Game';
import { VENUES, type VenueId } from './physics';
import { cloneProp, makeHumanQ } from './glbmodels';
import type { HumanModel } from './models';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, rep: [number, number]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 4; return t;
}
const std = (color: number, rough = 0.7, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

export class Venues {
  group = new THREE.Group();
  current: VenueId | null = null;
  private ret = { x: 0, z: 0 };
  private lights: Record<string, THREE.PointLight[]> = {};
  private mannequins: HumanModel[] = [];

  constructor(private g: Game) {
    (Object.keys(VENUES) as VenueId[]).forEach((id) => this.build(id));
    g.scene.add(this.group);
  }
  get inside() { return this.current !== null; }
  update(dt: number) { if (this.current === 'clothes') for (const m of this.mannequins) m.anim?.update(dt); }

  enter(id: VenueId) {
    const g = this.g, V = VENUES[id]; this.ret = { x: g.player.x, z: g.player.z };
    g.teleportPlayer(V.x, V.z + V.hz - 2.6, Math.PI);
    this.current = id; g.world.indoor = true; g.scene.environmentIntensity = 0.38; g.world.updateEnv(true);
    for (const l of this.lights[id]) l.intensity = id === 'home' ? 2.6 : 3.4;
    g.toast(V.title);
  }
  exit() {
    const id = this.current; if (!id) return;
    this.g.teleportPlayer(this.ret.x, this.ret.z + 3, 0);
    this.current = null; this.g.world.indoor = false; this.g.scene.environmentIntensity = 1; this.g.world.updateEnv(true);
    for (const l of this.lights[id]) l.intensity = 0;
  }

  /** E ile kullanılan noktalar. true = işlendi. */
  use(sid: string): boolean {
    const g = this.g;
    if (sid === 'gun') { this.enter('gun'); return true; }
    if (sid === 'clothes') { this.enter('clothes'); return true; }
    if (sid === 'home') { this.enter('home'); return true; }
    if (sid === 'gun_exit' || sid === 'clothes_exit' || sid === 'home_exit') { this.exit(); return true; }
    if (sid === 'gun_counter') { g.openShop('gun'); return true; }
    if (sid === 'clothes_counter' || sid === 'clothes_mirror' || sid === 'home_wardrobe') { g.openShop('clothes'); return true; }
    if (sid === 'home_bed') { g.sleepAtHome(); return true; }
    if (sid === 'home_fridge') {
      if (g.pl.hp >= 100) { g.toast('Canın zaten dolu'); return true; }
      g.pl.hp = Math.min(100, g.pl.hp + 25); g.audio.cash(); g.toast('Buzdolabından bir şeyler atıştırdın (+25 can)'); return true;
    }
    if (sid === 'home_tv') { g.hour += 1; g.world.setHour(g.hour); g.toast('Bir saat TV izledin'); return true; }
    return false;
  }

  private build(id: VenueId) {
    const g = this.g, V = VENUES[id], G = new THREE.Group(); this.group.add(G);
    const { x: X, z: Z, hx, hz } = V, H = 3.6, col = g.col;
    const floorT = id === 'gun'
      ? canvasTex(256, 256, (c) => { c.fillStyle = '#8a8d92'; c.fillRect(0, 0, 256, 256); c.strokeStyle = '#6a6d72'; c.lineWidth = 3; for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, 256); c.moveTo(0, i * 64); c.lineTo(256, i * 64); c.stroke(); } }, [hx / 2, hz / 2])
      : id === 'clothes'
        ? canvasTex(256, 256, (c) => { c.fillStyle = '#e9e4da'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#cfc7b8'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) c.fillRect(i * 64, j * 64, 64, 64); }, [hx / 2, hz / 2])
        : canvasTex(256, 256, (c) => { c.fillStyle = '#a9764a'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#ad7b50' : '#a0704a'; c.fillRect(0, i * 32, 256, 30); } }, [hx / 2, hz / 2]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.6 }));
    floor.position.set(X, 0.02, Z); floor.receiveShadow = true; G.add(floor);
    const wallCol = id === 'gun' ? 0x5b5f66 : id === 'clothes' ? 0xf0e6e8 : 0xd8cdb8;
    const wm = new THREE.MeshStandardMaterial({ color: wallCol, roughness: 0.9, side: THREE.DoubleSide });
    const wall = (w: number, x: number, z: number, ry: number) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), wm); m.position.set(x, H / 2, z); m.rotation.y = ry; G.add(m); };
    wall(hx * 2, X, Z - hz, 0); wall(hx * 2, X, Z + hz, Math.PI); wall(hz * 2, X - hx, Z, Math.PI / 2); wall(hz * 2, X + hx, Z, -Math.PI / 2);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(Math.PI / 2), std(0xcfcac0, 1)); ceil.position.set(X, H, Z); G.add(ceil);
    const T = 0.6;
    col.addBox({ minX: X - hx - T, maxX: X - hx, minZ: Z - hz - T, maxZ: Z + hz + T, h: H }); col.addBox({ minX: X + hx, maxX: X + hx + T, minZ: Z - hz - T, maxZ: Z + hz + T, h: H });
    col.addBox({ minX: X - hx, maxX: X + hx, minZ: Z - hz - T, maxZ: Z - hz, h: H }); col.addBox({ minX: X - hx, maxX: X + hx, minZ: Z + hz, maxZ: Z + hz + T, h: H });
    // lambalar
    const lamp = (lx: number, lz: number, c: number) => { const l = new THREE.PointLight(c, 0, 26, 1.5); l.position.set(X + lx, H - 0.5, Z + lz); G.add(l); (this.lights[id] ||= []).push(l);
      const pan = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.5), new THREE.MeshBasicMaterial({ color: 0xfff4dc, toneMapped: false })); pan.position.set(X + lx, H - 0.04, Z + lz); G.add(pan); };
    lamp(-hx / 2, 0, 0xfff0d8); lamp(hx / 2, 0, 0xfff0d8);
    const put = (name: string, h: number, x: number, z: number, ry = 0, y = 0) => { const o = cloneProp(name, h); if (!o) return null; o.position.set(X + x, y, Z + z); o.rotation.y = ry; G.add(o); return o; };
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, ry = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(X + x, y, Z + z); b.rotation.y = ry; b.castShadow = true; b.receiveShadow = true; G.add(b); return b; };
    const solid = (x0: number, x1: number, z0: number, z1: number, h: number) => col.addBox({ minX: X + x0, maxX: X + x1, minZ: Z + z0, maxZ: Z + z1, h });
    const sign = (txt: string, bg: string, fg: string, w = 5) => {
      const t = canvasTex(512, 128, (c) => { c.fillStyle = bg; c.fillRect(0, 0, 512, 128); let fs = 66; c.font = `bold ${fs}px system-ui, sans-serif`; while (c.measureText(txt).width > 470 && fs > 20) { fs -= 3; c.font = `bold ${fs}px system-ui, sans-serif`; } c.textAlign = 'center'; c.fillStyle = fg; c.fillText(txt, 256, 64 + fs * 0.35); }, [1, 1]);
      const s = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.8, w / 5), new THREE.MeshBasicMaterial({ map: t, toneMapped: false })); s.position.set(X, 3.12, Z - hz + 0.05); G.add(s);
    };
    const spots = g.spots;
    const exitSpot = (sid: string) => spots.push({ id: sid, x: X, z: Z + hz - 1.8, r: 2.0, label: 'Çıkış', color: '#ffffff', icon: '⮌' });

    if (id === 'gun') {
      sign('SİLAH & MÜHİMMAT', '#1a1c20', '#ffb347', 7);
      const metal = std(0x1b1d21, 0.35, 0.8), steel = std(0x6b7078, 0.3, 0.9), wood = std(0x6b4423, 0.7);
      // arka duvarda silah panosu (3 sıra tabanca/tüfek silüeti)
      box(hx * 2 - 2, 2.1, 0.08, 0, 1.6, -hz + 0.06, std(0x2b2d31, 0.9));
      for (let r = 0; r < 3; r++) for (let i = -7; i <= 7; i++) {
        const k = (i + r * 3) % 3, x = i * 1.25;
        if (k === 0) { box(0.9, 0.09, 0.07, x, 1.0 + r * 0.7, -hz + 0.14, metal); box(0.2, 0.28, 0.07, x - 0.3, 0.88 + r * 0.7, -hz + 0.14, wood); }
        else if (k === 1) { box(1.0, 0.07, 0.06, x, 1.0 + r * 0.7, -hz + 0.14, steel); box(0.3, 0.17, 0.06, x - 0.38, 0.97 + r * 0.7, -hz + 0.14, wood); }
        else { box(0.55, 0.1, 0.06, x, 1.02 + r * 0.7, -hz + 0.14, metal); box(0.12, 0.25, 0.06, x - 0.15, 0.88 + r * 0.7, -hz + 0.14, metal); }
      }
      // tezgâh (cam vitrin) + kasa
      box(hx * 2 - 6, 1.0, 1.1, 0, 0.5, -hz + 4.2, std(0x3a2a1c, 0.6)); box(hx * 2 - 6, 0.04, 1.1, 0, 1.02, -hz + 4.2, std(0x1b1d21, 0.3, 0.2));
      const glass = new THREE.MeshStandardMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.22, roughness: 0.05 });
      box(hx * 2 - 6, 0.5, 1.0, 0, 1.28, -hz + 4.2, glass);
      for (let i = -5; i <= 5; i++) box(0.5, 0.07, 0.07, i * 1.4, 1.06, -hz + 4.2, i % 2 ? metal : steel);
      solid(-hx + 3, hx - 3, -hz + 3.5, -hz + 4.9, 1.2);
      put('f_computerScreen', 0.45, hx - 5, -hz + 4.2, Math.PI, 1.03); put('f_radio', 0.3, -hx + 4.5, -hz + 4.2, Math.PI, 1.03);
      // yan raflar: mühimmat kutuları
      for (const sx of [-1, 1]) for (let r = 0; r < 3; r++) { box(0.5, 0.25, 0.4, sx * (hx - 0.7), 0.4 + r * 0.7, -2 + r * 0.1, std(r % 2 ? 0xb8872f : 0x3e5a2f)); }
      for (const sx of [-1, 1]) { box(0.7, 2.0, 5.5, sx * (hx - 0.6), 1.0, 1.5, std(0x2b2d31, 0.8)); solid(sx * (hx - 0.6) - 0.35, sx * (hx - 0.6) + 0.35, -1.25, 4.25, 2); for (let r = 0; r < 4; r++) for (let k = 0; k < 6; k++) box(0.4, 0.22, 0.28, sx * (hx - 0.9), 0.35 + r * 0.45, -0.9 + k * 0.85, std([0xc9a43a, 0x4a6b3a, 0x8a8f96][(r + k) % 3]), 0); }
      put('f_pottedPlant', 1.2, -hx + 1.5, hz - 1.5); put('f_rugRectangle', 0.03, 0, 4, 0, 0.03);
      spots.push({ id: 'gun_counter', x: X, z: Z - hz + 6.0, r: 1.8, label: 'Silah & mühimmat satın al', color: '#ffb347', icon: '✚' });
      exitSpot('gun_exit');
    } else if (id === 'clothes') {
      sign('MODA BUTİK', '#f4e3ea', '#9b2d5b', 6);
      const rackM = std(0xb9bec6, 0.3, 0.9);
      // giysi askıları (renkli blok giysiler)
      const cols = [0xe94a7a, 0x3b82f6, 0x22c55e, 0xf59e0b, 0x8b5cf6, 0x111827, 0xf3f4f6, 0xef4444];
      const rack = (rx: number, rz: number, ry: number) => {
        box(0.06, 1.5, 0.06, rx - 1.1 * Math.cos(ry), 0.75, rz + 1.1 * Math.sin(ry), rackM); box(0.06, 1.5, 0.06, rx + 1.1 * Math.cos(ry), 0.75, rz - 1.1 * Math.sin(ry), rackM);
        box(2.3, 0.05, 0.05, rx, 1.5, rz, rackM, ry);
        for (let i = -4; i <= 4; i++) { const c = cols[(i + 4 + Math.round(rx * 3)) % cols.length]; box(0.22, 0.7, 0.35, rx + i * 0.24 * Math.cos(ry), 1.1, rz - i * 0.24 * Math.sin(ry), std(c, 0.9), ry); }
        col.addBox({ minX: X + rx - 1.3, maxX: X + rx + 1.3, minZ: Z + rz - 0.5, maxZ: Z + rz + 0.5, h: 1.6 });
      };
      rack(-6, -0.5, 0); rack(-6, 3, 0); rack(6, -0.5, 0); rack(6, 3, 0);
      // duvar rafı: katlı kıyafetler
      for (let r = 0; r < 4; r++) { box(hx * 2 - 2, 0.05, 0.6, 0, 0.6 + r * 0.65, -hz + 0.4, std(0xdcd3c4, 0.8)); for (let i = -6; i <= 6; i++) box(0.7, 0.2, 0.5, i * 1.4, 0.72 + r * 0.65, -hz + 0.4, std(cols[(i + r + 8) % cols.length], 0.95)); }
      // manken: oyunun kıyafet modelleri ayakta
      ['m_Casual2', 'm_Punk', 'm_Beach', 'm_Worker', 'm_Suit'].forEach((f, i) => { try {
        const m = makeHumanQ(f, { skin: 0xd9a37e, hair: 0x2a1c12, scale: 0.98 }); m.group.position.set(X - 8 + i * 4, 0.04, Z - hz + 2.4); m.group.rotation.y = 0; m.anim!.play('idle', 1); m.anim!.update(0.05); G.add(m.group); this.mannequins.push(m);
        box(1.2, 0.08, 1.2, -8 + i * 4, 0.05, -hz + 2.4, std(0xdcd3c4, 0.5)); solid(-8 + i * 4 - 0.6, -8 + i * 4 + 0.6, -hz + 1.8, -hz + 3.0, 1.0);
      } catch { /* */ } });
      // kasa + ayna
      box(2.6, 1.0, 0.9, 0, 0.5, 3.8, std(0xf2eee8, 0.5)); solid(-1.3, 1.3, 3.35, 4.25, 1.0); put('f_computerScreen', 0.45, 0.6, 3.8, Math.PI, 1.0);
      put('f_bathroomMirror', 1.6, hx - 0.4, 0, -Math.PI / 2, 0.6); put('f_bathroomMirror', 1.6, -hx + 0.4, 0, Math.PI / 2, 0.6);
      put('f_loungeSofa', 0.85, 0, -1.5, 0); put('f_plantSmall1', 0.6, 3, 3.8, 0, 1.0); put('f_pottedPlant', 1.3, hx - 1.2, hz - 1.5);
      spots.push({ id: 'clothes_counter', x: X, z: Z + 2.3, r: 1.9, label: 'Kıyafet seç / satın al', color: '#ff5fa8', icon: '✦' });
      spots.push({ id: 'clothes_mirror', x: X + hx - 1.5, z: Z, r: 1.4, label: 'Aynada dene', color: '#ff5fa8', icon: '✦' });
      exitSpot('clothes_exit');
    } else {
      sign('EV', '#2b2118', '#ffd9a0', 3);
      // yatak odası (sol), oturma (orta), mutfak (kuzey)
      put('f_bedDouble', 0.7, -hx + 2.4, -hz + 3.0, Math.PI / 2); solid(-hx, -hx + 3.8, -hz + 1.2, -hz + 4.8, 0.8);
      put('f_cabinetBedDrawerTable', 0.6, -hx + 0.9, -hz + 5.6, Math.PI / 2); put('f_lampRoundTable', 0.5, -hx + 0.9, -hz + 5.6, 0, 0.6);
      put('f_bookcaseClosedWide', 1.9, -hx + 0.6, -hz + 8, Math.PI / 2); solid(-hx, -hx + 1.0, -hz + 6.6, -hz + 9.4, 2);
      put('f_loungeSofa', 0.85, 0, 1.5, 0); solid(-1.3, 1.3, 1.0, 2.0, 0.85); put('f_tableCoffee', 0.4, 0, -0.5); put('f_rugRectangle', 0.03, 0, -0.3, 0, 0.03);
      put('f_cabinetTelevisionDoors', 0.6, 0, -hz + 7.5, 0); put('f_televisionModern', 0.7, 0, -hz + 7.5, 0, 0.6); solid(-1.1, 1.1, -hz + 6.9, -hz + 8.1, 1.3);
      for (let i = 0; i < 4; i++) put(i === 1 ? 'f_kitchenSink' : 'f_kitchenCabinet', 0.95, hx - 1.0 - i * 1.05, -hz + 0.7, Math.PI); put('f_kitchenFridgeBuiltIn', 1.9, hx - 5.4, -hz + 0.6, Math.PI); put('f_kitchenStove', 0.95, hx - 6.5, -hz + 0.6, Math.PI);
      solid(hx - 7.3, hx, -hz, -hz + 1.4, 1.9);
      put('f_desk', 0.75, hx - 2.2, 3, -Math.PI / 2); put('f_chairDesk', 0.95, hx - 3.4, 3, Math.PI / 2); put('f_computerScreen', 0.45, hx - 1.9, 3, -Math.PI / 2, 0.75); put('f_computerKeyboard', 0.04, hx - 2.6, 3, -Math.PI / 2, 0.76); solid(hx - 3.0, hx - 0.8, 2.0, 4.0, 0.8);
      put('f_pottedPlant', 1.3, hx - 1, hz - 1.4); put('f_plantSmall2', 0.6, -hx + 1, hz - 1.4); put('f_bear', 0.4, -hx + 2.6, -hz + 3.6, 0.5, 0.7);
      // gardırop: duvara dayalı dolap
      box(2.4, 2.1, 0.7, -hx + 2.4, 1.05, hz - 0.5, std(0x5a3d26, 0.7)); box(0.04, 1.9, 0.02, -hx + 2.4, 1.05, hz - 0.84, std(0x2a1c10)); solid(-hx + 1.1, -hx + 3.7, hz - 0.9, hz, 2.1);
      spots.push(
        { id: 'home_bed', x: X - hx + 3.4, z: Z - hz + 3.0, r: 1.9, label: 'Yat · sabaha kadar uyu, kaydet', color: '#9ad7ff', icon: '◐' },
        { id: 'home_wardrobe', x: X - hx + 2.4, z: Z + hz - 2.0, r: 1.5, label: 'Gardırop · kıyafet değiştir', color: '#ffd9a0', icon: '✦' },
        { id: 'home_fridge', x: X + hx - 5.4, z: Z - hz + 2.0, r: 1.5, label: 'Buzdolabı · atıştır (+25 can)', color: '#b8ffb8', icon: '●' },
        { id: 'home_tv', x: X, z: Z - hz + 9.3, r: 1.5, label: 'TV izle (1 saat)', color: '#9ad7ff', icon: '▶' },
      );
      exitSpot('home_exit');
    }
  }
}
