// Dükkân/ev iç mekanları: Silah dükkânı, Butik, Oyuncunun evi. Mobilya: Kenney Furniture Kit (CC0, GLB). Silah/giysi sergisi prosedürel (kutu geometri).
import { WM } from './worldmap';
import * as THREE from 'three';
import type { Game } from './Game';
import { VENUES, type VenueId } from './physics';
import { buildCivicExterior } from './architecture';
import { SITES, siteByVenue } from './sitemap';
import { ROOMS } from './venuedef';
import { cloneProp, makeHumanQ } from './glbmodels';
import type { HumanModel } from './models';
import { HOUSES } from './housing';
import { makeExitDoor } from './exitdoor';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, rep: [number, number]) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...rep); t.anisotropy = 4; return t;
}
const std = (color: number, rough = 0.7, metal = 0) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

export class Venues {
  group = new THREE.Group();
  current: VenueId | null = null;
  /** İç mekân grupları: yalnız oyuncu içerideyken görünür (dışarıdayken boşuna çizilmesin). */
  private interiors = new Map<VenueId, THREE.Group>();
  private setCurrent(id: VenueId | null) {
    this.current = id;
    for (const [k, grp] of this.interiors) grp.visible = k === id;
  }
  /** Çıkış karartması sürerken ikinci kez çıkış başlamasın (karartma takılmasın). */
  private leaving = false;
  private ret = { x: 0, z: 0, yaw: 0 };
  /** Evden çıkışta gerçek ev kapısı; diğer mekânlarda binanın kendi kapısı kullanılır. */
  private retFor(id: VenueId) {
    if (id === 'home') {
      const hd = this.g.currentHouseDoor();
      return { x: hd.x, z: hd.z, yaw: hd.yaw };
    }
    const s = siteByVenue(id);
    if (s) return { x: s.x, z: s.z, yaw: s.doorYaw };
    const ps = this.g.spotById(id);
    return ps ? { x: ps.x, z: ps.z, yaw: 0 } : { x: this.g.player.x, z: this.g.player.z, yaw: 0 };
  }
  private lights: Record<string, THREE.PointLight[]> = {};
  private mannequins: HumanModel[] = [];
  private posterMat: THREE.MeshBasicMaterial | null = null;
  /** Ev iç mekânı: sahip olunan evin paletine boyanır (duvar, bölme, zemin). */
  private homeWall: THREE.MeshStandardMaterial | null = null;
  private homePaint: THREE.MeshStandardMaterial | null = null;
  private homeFloor: THREE.MeshStandardMaterial | null = null;
  constructor(private g: Game) {
    (Object.keys(VENUES) as VenueId[]).forEach((id) => this.build(id));
    this.buildExteriors();
    g.scene.add(this.group);
  }

  /** Şehir plandaki her yapının dış cephesi, otoparkı ve gerçek giriş kapısı.
   *  Nokta, bina ve iç mekân aynı Site kaydından gelir; haritada işaretsiz bina kalmaz. */
  private buildExteriors() {
    const mats = this.g.world.open.archMats;
    const asphalt = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.92, metalness: 0.02 });
    const paintM = new THREE.MeshBasicMaterial({ color: 0xd8d5c8, toneMapped: false });
    const lampM = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffe2b0).multiplyScalar(1.3), toneMapped: false });
    for (const sp of SITES) {
      try {
        const grp = buildCivicExterior({ kind: sp.kind, x: sp.cx, z: sp.cz, w: sp.w, d: sp.d, h: sp.floors * 3.4, ang: sp.ang, y0: sp.y0, title: sp.title, color: sp.color }, mats);
        this.group.add(grp);
        const ca = Math.cos(sp.ang), sa = Math.sin(sp.ang);
        const hx = Math.abs((sp.w / 2) * ca) + Math.abs((sp.d / 2) * sa);
        const hz = Math.abs((sp.w / 2) * sa) + Math.abs((sp.d / 2) * ca);
        this.g.col.addBox({
          minX: sp.cx - hx, maxX: sp.cx + hx, minZ: sp.cz - hz, maxZ: sp.cz + hz, h: sp.top,
          rotation: { x: sp.cx, z: sp.cz, c: ca, s: sa, w: sp.w / 2, d: sp.d / 2, base: sp.y0 },
        });
        // Otopark / araç girişi: kapı önünde asfalt apron ve park çizgileri.
        const pz = sp.d / 2 + 1.9;
        const apron = new THREE.Mesh(new THREE.PlaneGeometry(sp.w * 0.96, 4.0).rotateX(-Math.PI / 2), asphalt);
        apron.position.set(sp.cx + sa * pz, sp.y0 + 0.05, sp.cz + ca * pz); apron.rotation.y = sp.ang; apron.receiveShadow = true; this.group.add(apron);
        for (const b of sp.bays) {
          const line = new THREE.Mesh(new THREE.PlaneGeometry(0.14, 3.4).rotateX(-Math.PI / 2), paintM);
          const gx = b.x - sp.cx, gz = b.z - sp.cz;
          line.position.set(b.x + 1.4 * Math.sin(b.yaw), WM.roads.groundAt(b.x, b.z) + 0.08, b.z + 1.4 * Math.cos(b.yaw));
          line.rotation.y = b.yaw; this.group.add(line); void gx; void gz;
        }
        // Kapı önü lambası: gündüz de kapının yerini belli eder.
        const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.22), lampM);
        lamp.position.set(sp.x, sp.y0 + 3.9, sp.z); this.group.add(lamp);
      } catch { /* dış cephe hatası oyunu düşürmesin */ }
    }
    this.mergeExteriors();
  }
  /** Dış cepheler (bina kabukları, otopark apronu, çizgiler, kapı lambaları) sabittir:
   *  materyal başına tek geometride birleştirilir. Görünüm aynı kalır, çizim çağrısı
   *  yüzlerce küçük mesh yerine ~materyal sayısına iner. İç mekân grupları ayrı kalır. */
  private mergeExteriors() {
    const inner = new Set<THREE.Object3D>(this.interiors.values());
    const roots = this.group.children.filter((ch) => !inner.has(ch));
    if (!roots.length) return;
    this.group.updateMatrixWorld(true);
    interface Grp { mat: THREE.Material; cast: boolean; receive: boolean; geos: THREE.BufferGeometry[] }
    const grp = new Map<string, Grp>();
    for (const root of roots) {
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const geo = m.geometry as THREE.BufferGeometry;
        const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.Material;
        const sig = Object.keys(geo.attributes).sort().join(',') + (geo.index ? ':i' : ':n');
        const key = mat.uuid + '|' + sig;
        let g = grp.get(key);
        if (!g) grp.set(key, (g = { mat, cast: m.castShadow, receive: m.receiveShadow, geos: [] }));
        g.geos.push(geo.clone().applyMatrix4(m.matrixWorld));
      });
    }
    for (const root of roots) this.group.remove(root);
    for (const g of grp.values()) {
      const merged = g.geos.length === 1 ? g.geos[0] : mergeGeometries(g.geos, false);
      if (merged !== g.geos[0]) for (const q of g.geos) q.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const mesh = new THREE.Mesh(merged, g.mat);
      mesh.castShadow = g.cast; mesh.receiveShadow = g.receive; mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
    }
  }
  get inside() { return this.current !== null; }
  update(dt: number) {
    if (this.current === 'clothes') for (const m of this.mannequins) m.anim?.update(dt);
    for (const s of this.staff) if (s.id === this.current) s.m.anim?.update(dt);
    for (const d of this.dancers) {
      const on = this.current === 'club';
      d.m.group.visible = on;
      if (!on) continue;
      const t = this.g.time * d.sp + d.ph;
      d.m.group.position.set(d.x + Math.sin(t * 1.7) * 0.22, 0.04 + Math.abs(Math.sin(t * 3.1)) * 0.06, d.z + Math.cos(t * 1.3) * 0.22);
      d.m.group.rotation.y = Math.sin(t) * 0.7;
      d.m.anim?.update(dt);
    }
    // İç mekan aydınlatması hafifçe nefes alır (floresan hissi); yalnız bulunduğun odada.
    const cur = this.current;
    if (cur) {
      const ls = this.lights[cur] ?? [];
      const f = 0.93 + 0.07 * Math.sin(this.g.clockT * 9.0 + cur.length);
      const base = cur === 'home' ? 2.6 : cur === 'club' ? 14 : 3.4;
      for (const l of ls) l.intensity = base * f;
    }
  }
  /** Odadaki görevli: resepsiyonist, veznedar, aşçı, kasiyer, berber, antrenör (idle animasyonlu). */
  private staff: { id: VenueId; m: HumanModel }[] = [];
  /** Kulüp pistindeki dansçılar (yalnız kulüpteyken görünür ve oynar). */
  private dancers: { m: HumanModel; x: number; z: number; ph: number; sp: number }[] = [];
  private spawnDancers(X: number, Z: number) {
    const spots: [number, number, number][] = [[-1.6, 0.2, 0], [0.4, 1.6, 1], [2.6, -0.4, 2], [4.6, 1.2, 3], [1.2, 3.4, 4], [3.4, 3.0, 5]];
    spots.forEach(([dx, dz, i], k) => {
      try {
        const m = makeHumanQ(k % 2 ? 'w_Casual' : 'w_Punk', { skin: k % 3 === 0 ? 0x7a4a2a : 0xd9a066, hair: k % 2 ? 0x2a1c12 : 0x111111 });
        m.group.position.set(X + dx, 0.04, Z + dz);
        m.group.rotation.y = Math.atan2(-dx, -dz) + Math.PI;
        m.anim?.play('idle', 1); m.anim?.update(0.1);
        m.group.visible = false;
        (this.interiors.get('club') ?? this.group).add(m.group);
        this.dancers.push({ m, x: X + dx, z: Z + dz, ph: k * 1.3 + i * 0.2, sp: 0.85 + (k % 3) * 0.12 });
      } catch { /* model yoksa pist boş kalır */ }
    });
  }
  private spawnStaff(id: VenueId, X: number, Z: number) {
    const spec: Partial<Record<VenueId, { file: string; at: [number, number] }>> = {
      hospital: { file: 'w_Suit', at: [0, -6.4] },
      firestation: { file: 'm_Worker', at: [2, -5.6] },
      cityhall: { file: 'w_Suit', at: [-2.4, -5.6] },
      school: { file: 'w_Formal', at: [0, -5.8] },
      mall: { file: 'w_Casual', at: [-5, -5.4] },
      busstation: { file: 'm_Suit', at: [-3, -5.6] },
      tow: { file: 'm_Worker', at: [1.6, -5.4] },
      bank: { file: 'm_Suit', at: [-5, -5.6] },
      restaurant: { file: 'm_Worker', at: [-2, -7.6] },
      market: { file: 'w_Worker', at: [5, 6.8] },
      barber: { file: 'm_Casual', at: [-4, -4.4] },
      gym: { file: 'm_Casual2', at: [-6.4, -4.0] },
      club: { file: 'm_Suit', at: [0, -7.0] },
      pizzeria: { file: 'm_Worker', at: [-1.6, -6.6] },
    };
    const s = spec[id]; if (!s) return;
    try {
      const m = makeHumanQ(s.file, { skin: 0xc89870, hair: 0x1a1209 });
      m.group.position.set(X + s.at[0], 0.04, Z + s.at[1]);
      m.group.rotation.y = 0;
      m.anim!.play('idle', 1); m.anim!.update(0.05);
      (this.interiors.get(id) ?? this.group).add(m.group);
      this.staff.push({ id, m });
    } catch { /* model yoksa mekan boş kalsın */ }
  }

  /** Tutuklanma: oyuncuyu karakolun gözaltı hücresine koyar; çıkış kapısı karakolun önüne açar. */
  jail() {
    const g = this.g, V = VENUES.police, ps = g.spotById('police');
    this.forceExit();                       // eski mekânın ışığı ve iç mekan bayrağı kapanır
    this.g.cafe?.forceExit();
    this.g.interior?.forceExit();
    this.ret = ps ? { x: ps.x, z: ps.z, yaw: 0 } : { x: V.x, z: V.z + V.hz + 2.6, yaw: 0 };
    // Hücrenin ortası: ranza (10.6/-3.4), tuvalet (5.6/-7.6) ve parmaklıklardan uzak.
    g.teleportPlayer(V.x + 7.0, V.z - 5.0, -Math.PI / 2);
    g.pl.vx = 0; g.pl.vz = 0; g.pl.vy = 0;
    this.setCurrent('police'); g.world.indoor = true; g.scene.environmentIntensity = 0.38; g.world.updateEnv(true);
    for (const l of this.lights.police ?? []) l.intensity = 3.4;
  }
  /** Işınlama ile mekândan çıkıldı: çıkış noktasına dokunmadan yalnız iç mekan durumunu kapat. */
  forceExit() {
    const id = this.current; if (!id) return;
    this.setCurrent(null); this.g.world.indoor = false; this.g.scene.environmentIntensity = 1; this.g.world.updateEnv(true);
    for (const l of this.lights[id] ?? []) l.intensity = 0;
  }
  /** Ev iç mekânını evin paletine boyar (duvar/bölme/zemin); eski evin rengi kalmaz. */
  private styleHome(pal: { wall: string; floor: string } | null) {
    const wall = new THREE.Color(pal ? pal.wall : 0xd9cdb8);
    this.homeWall?.color.copy(wall);
    this.homePaint?.color.copy(wall);
    if (this.homeFloor) this.homeFloor.color.copy(pal ? new THREE.Color(pal.floor) : new THREE.Color(1, 1, 1));
  }
  enter(id: VenueId) {
    const g = this.g, V = VENUES[id];
    if (this.current && this.current !== id) this.forceExit();
    this.leaving = false;
    this.ret = this.retFor(id);
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity 0.22s ease;z-index:99999;pointer-events:none;';
    document.body.appendChild(overlay);
    requestAnimationFrame(() => { overlay.style.opacity = '1'; });
    setTimeout(() => {
      g.teleportPlayer(V.x, V.z + V.hz - 2.6, Math.PI);
      this.setCurrent(id); g.world.indoor = true; g.scene.environmentIntensity = id === 'club' ? 0.6 : 0.38; g.world.updateEnv(true);
      for (const l of this.lights[id]) l.intensity = id === 'home' ? 2.6 : id === 'club' ? 14 : 3.4;
      if (id === 'home') {
        // Ev içi, sahip olunan evin paletiyle boyanır (dış görünüşle aynı ev).
        const hi = g.ownedHouse;
        this.styleHome(hi >= 0 ? HOUSES[hi].palette : null);
        g.toast(hi >= 0 ? `${HOUSES[hi].name} — evin, yatağında uyuyabilirsin` : V.title);
      } else g.toast(V.title);
      requestAnimationFrame(() => { overlay.style.opacity = '0'; });
      setTimeout(() => overlay.remove(), 260);
    }, 220);
  }
  /** Oyuncuyu mekânın içine yerleştirir (yeni oyun evde başlar). */
  spawnInside(id: VenueId) {
    const g = this.g, V = VENUES[id];
    // Dışarı çıkış noktası: şehirdeki mekân giriş kapısı (su/derin araziye ışınlanmayı önler).
    // Yeni oyunda çıkış noktası şehir merkezine (deniz/derin arazi değil).
    this.leaving = false;
    this.ret = this.retFor(id);
    g.teleportPlayer(V.x - 2.0, V.z + V.hz - 4.2, Math.PI);
    this.setCurrent(id); g.world.indoor = true; g.scene.environmentIntensity = 0.38; g.world.updateEnv(true);
    for (const l of this.lights[id]) l.intensity = id === 'home' ? 2.6 : 3.4;
    if (id === 'home') this.styleHome(g.ownedHouse >= 0 ? HOUSES[g.ownedHouse].palette : null);
  }
  exit() {
    const id = this.current; if (!id || this.leaving) return;
    this.leaving = true;
    const g = this.g;
    // Çıkışta kısa kararma/açılma efekti.
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;background:#000;opacity:0;transition:opacity 0.22s ease;z-index:99999;pointer-events:none;';
    document.body.appendChild(overlay);
    requestAnimationFrame(() => { overlay.style.opacity = '1'; });
    setTimeout(() => {
      try {
        // Çıkış girilen yapının kendi kapısına olur. Evden çıkışta kapının önünde
        // 3,2 m sokağa doğru yürünür: bahçe çiti/hedge arkasında kilitli kalınmaz,
        // kamera evin/çitin içine girip ekranı karartmaz.
        const rx = this.ret.x, rz = this.ret.z, ryaw = this.ret.yaw;
        const out = id === 'home' ? 3.2 : 1.6;
        const tx = rx + Math.sin(ryaw) * out, tz = rz + Math.cos(ryaw) * out;
        const [sx, sz] = g.snapFree(tx, tz, 1.0);
        g.teleportPlayer(sx, sz, ryaw);
        this.setCurrent(null); g.world.indoor = false; g.scene.environmentIntensity = 1; g.world.updateEnv(true);
        for (const l of this.lights[id] ?? []) l.intensity = 0;
        g.snapCamera();
      } catch {
        // Hata olsa bile karartma/iç mekân takılı kalmasın: oyuncu güvenli
        // sokağa bırakılır, iç mekân bayrağı kapanır.
        try {
          this.forceExit();
          this.setCurrent(null);
          const [fx, fz] = g.snapFree(WM.locs.start[0], WM.locs.start[1], 1.2);
          g.teleportPlayer(fx, fz, 0);
          g.snapCamera();
        } catch { /* */ }
      } finally {
        this.leaving = false;
        requestAnimationFrame(() => { overlay.style.opacity = '0'; });
        setTimeout(() => overlay.remove(), 260);
        // Karartma her durumda kalkar (RAF gecikse bile ekran siyah kalmaz).
        setTimeout(() => overlay.remove(), 900);
      }
    }, 220);
  }

  /** E ile kullanılan noktalar. true = işlendi. */
  use(sid: string): boolean {
    const g = this.g;
    const enterIds: VenueId[] = ['gun', 'clothes', 'home', 'hospital', 'bank', 'restaurant', 'market', 'barber', 'gym', 'police', 'club', 'pizzeria', 'firestation', 'cityhall', 'school', 'mall', 'busstation', 'tow'];
    const vid = enterIds.find((v) => v === sid);
    if (vid) { this.enter(vid); return true; }
    if (sid === 'pizza_counter') {
      // Tezgâhtan sipariş: pizza mesaisi sürüyorsa sıcak pizza eline geçer.
      if (g.jobs?.collectPizza()) return true;
      g.toast('Tezgâh yalnız kuryeye pizza verir — telefondan "Pizza Dağıtımı" mesaisi başlat');
      return true;
    }
    if (sid === 'pizzeria_menu') {
      g.toast('Menü: Margarita $45 · Pepperoni $55 · Napoliten $60 · sıcak teslim, tam ücret');
      return true;
    }
    if (sid.endsWith('_exit')) { if (this.current) this.exit(); return true; }
    if (sid === 'gun_counter') { g.openShop('gun'); return true; }
    if (sid === 'police_counter') { g.openShop('police'); return true; }
    if (sid === 'police_cell') {
      // Hücre kapısından çıkar: nöbetçi masasının önüne geç (karakol içinde kalırsın).
      const V = VENUES.police;
      g.teleportPlayer(V.x - 3.5, V.z - 4.2, Math.PI / 2);
      g.toast('Hücre kapısı açıldı — çıkış kapısı güneyde');
      return true;
    }
    if (sid === 'clothes_counter' || sid === 'clothes_mirror' || sid === 'home_wardrobe') { g.openShop('clothes'); return true; }
    if (sid === 'home_bed') { g.sleepAtHome(); return true; }
    if (sid === 'home_fridge') {
      if (g.pl.hp >= 100) { g.toast('Canın zaten dolu'); return true; }
      g.pl.hp = Math.min(100, g.pl.hp + 25); g.audio.cash(); g.toast('Buzdolabından bir şeyler atıştırdın (+25 can)'); return true;
    }
    if (sid === 'home_tv') { g.hour += 1; g.world.setHour(g.hour); g.toast('Bir saat TV izledin'); return true; }
    if (sid === 'home_shower') {
      if (g.pl.hp >= 100) { g.toast('Zaten temizsin'); return true; }
      g.pl.hp = Math.min(100, g.pl.hp + 15); g.hour += 0.33; g.world.setHour(g.hour);
      g.toast('Sıcak duş (+15 can, 20 dk)'); return true;
    }
    if (sid === 'home_cook') {
      if (g.pl.hp >= 100) { g.toast('Karnın tok'); return true; }
      g.pl.hp = Math.min(100, g.pl.hp + 20); g.hour += 0.5; g.world.setHour(g.hour);
      g.audio.cash(); g.toast('Ev yemeği (+20 can, 30 dk)'); return true;
    }
    // ---- yeni mekanlar
    if (sid === 'club_bar') {
      if (!g.charge(15, 'club-drink')) { g.toast('Yetersiz para!'); g.audio.empty(); return true; }
      g.pl.hp = Math.min(100, g.pl.hp + 25); g.hour += 0.2; g.world.setHour(g.hour);
      g.audio.cash(); g.toast('Barmenden bir kokteyl (+25 can) · -$15'); return true;
    }
    if (sid === 'club_dance') {
      g.pl.hp = Math.min(100, g.pl.hp + 20); g.hour += 0.5; g.world.setHour(g.hour);
      g.toast('Pistte dans ettin · +20 can, 30 dk geçti'); return true;
    }
    if (sid === 'club_dj') { g.toast('DJ parçayı değiştirdi. Bas biraz daha yükseldi.'); return true; }
    if (sid === 'hospital_reception' || sid === 'hospital_bed') { g.openShop('hospital'); return true; }
    if (sid === 'bank_teller' || sid === 'bank_atm') { g.openShop('bank'); return true; }
    if (sid === 'bank_atm_rob') {
      if (g.stars > 0) { g.toast('Zaten aranıyorsun'); return true; }
      if (g.pl.weapon === 0) { g.toast('Soygun için silah gerek'); g.audio.empty(); return true; }
      g.earn(800); g.addWanted(3); g.toast('ATM soygunu: +$800 · alarm!'); g.audio.cash();
      // polis spawn
      for (let i = 0; i < 3; i++) g.spawnPed('cop', g.player.x + (Math.random()-0.5)*4, g.player.z + (Math.random()-0.5)*4, { keep: true });
      return true;
    }
    if (sid === 'bank_vault') { g.toast(`Kasada $${g.bankBalance.toLocaleString('tr-TR')} var · ${g.bankDays().toFixed(1)} gündür işliyor`); return true; }
    if (sid === 'restaurant_order') {
      if (!g.charge(25, 'restaurant')) { g.toast('Yetersiz para!'); g.audio.empty(); return true; }
      g.pl.hp = Math.min(100, g.pl.hp + 40); g.audio.cash(); g.toast('Deniz ürünleri makarnası (+40 can) · -$25'); return true;
    }
    if (sid === 'restaurant_table') {
      g.pl.hp = Math.min(100, g.pl.hp + 10); g.hour += 0.5; g.world.setHour(g.hour);
      g.toast('Bir masa, bir manzara (+10 can, 30 dk)'); return true;
    }
    if (sid === 'market_shelf') {
      if (!g.charge(12, 'market')) { g.toast('Yetersiz para!'); g.audio.empty(); return true; }
      g.pl.hp = Math.min(100, g.pl.hp + 20); g.audio.cash(); g.toast('Atıştırmalık aldın (+20 can) · -$12'); return true;
    }
    if (sid === 'market_checkout') {
      if (!g.charge(35, 'market-bag')) { g.toast('Yetersiz para!'); g.audio.empty(); return true; }
      g.pl.hp = Math.min(100, g.pl.hp + 30); g.pl.armor = Math.min(100, g.pl.armor + 20);
      if (g.pl.owned[1]) g.pl.reserve[1] = Math.min(240, g.pl.reserve[1] + 24);
      g.audio.cash(); g.toast('Market çantası: can +30, zırh +20, 24 mermi · -$35'); return true;
    }
    if (sid === 'barber_chair') { g.cutHair(); return true; }
    if (sid === 'barber_wash') {
      if (!g.charge(15, 'barber-wash')) { g.toast('Yetersiz para!'); g.audio.empty(); return true; }
      g.pl.hp = Math.min(100, g.pl.hp + 10); g.audio.cash(); g.toast('Yıkama + masaj (+10 can) · -$15'); return true;
    }
    if (sid === 'gym_bench') {
      if (g.pl.armor >= 100) { g.toast('Zırhın dolu — ağırlık bir şey katmaz'); return true; }
      if (!g.charge(30, 'gym')) { g.toast('Yetersiz para!'); g.audio.empty(); return true; }
      g.pl.armor = Math.min(100, g.pl.armor + 50); g.audio.cash(); g.toast('Ağırlık çalıştın: kondisyon zırhı +50 · -$30'); return true;
    }
    if (sid === 'gym_treadmill') {
      if (g.fitness >= 5) { g.toast('Formun zirvede (5/5)'); return true; }
      if (!g.charge(20, 'gym-run')) { g.toast('Yetersiz para!'); g.audio.empty(); return true; }
      g.fitness += 1; g.audio.cash(); g.toast(`Koşu bandı: koşu hızı +%${g.fitness * 4} · -$20`); return true;
    }
    if (sid === 'gym_mirror') { g.toast(`Form ${g.fitness}/5 · koşu hızı +%${g.fitness * 4} · zırh ${Math.round(g.pl.armor)}`); return true; }
    return false;
  }

  /** Yeni mekanların etkileşim noktaları (veri güdümlü odalar). */
  private addSpots(id: VenueId, X: number, Z: number) {
    const s = this.g.spots;
    const push = (sid: string, x: number, z: number, label: string, color: string, icon: string, r = 1.8) => s.push({ id: sid, x, z, r, label, color, icon });
    if (id === 'hospital') {
      push('hospital_reception', X, Z - 6.4, 'Kayıt & tedavi', '#ff3040', '✚', 2.0);
      push('hospital_bed', X - 8.6, Z + 1.0, 'Yatağa uzan · tedavi', '#ff8a9a', '●');
    } else if (id === 'bank') {
      push('bank_teller', X, Z - 6.4, 'Gişe · para yatır / çek', '#3a9bff', '$', 2.0);
      push('bank_atm', X + 9.0, Z + 3.1, 'ATM', '#7dd3fc', '$');
      push('bank_atm_rob', X + 9.0, Z + 5.1, 'ATM soygunu', '#ff3b3b', ' ');
      push('bank_vault', X, Z - 6.6, 'Kasayı kontrol et', '#93c5fd', '▣');
    } else if (id === 'restaurant') {
      push('restaurant_order', X - 2.0, Z - 6.0, 'Sipariş ver (+40 can)', '#ff6a4a', '●', 2.0);
      push('restaurant_table', X - 6, Z + 3.0, 'Masaya otur (+10 can, 30 dk)', '#ffd9a0', '◐');
    } else if (id === 'market') {
      push('market_shelf', X - 7.5, Z - 1.0, 'Raftan atıştırmalık (+20 can)', '#50ffb0', '▣', 2.2);
      push('market_checkout', X + 5.0, Z + 4.4, 'Kasa · market çantası', '#b8ffd8', '$', 2.0);
    } else if (id === 'barber') {
      push('barber_chair', X - 4, Z - 3.0, 'Saç kestir & tarzını değiştir', '#9ec7ff', '✂', 2.0);
      push('barber_wash', X + 4, Z - 4.6, 'Yıkama + masaj (+10 can)', '#bfe0ff', '●');
    } else if (id === 'police') {
      push('police_counter', X - 5.0, Z - 7.1, 'Nöbetçi masası · ifade ve eşya', '#3a7bff', '★', 2.2);
      push('police_cell', X + 8.0, Z - 6.0, 'Gözaltı hücresi', '#9ec7ff', '▯');
    } else if (id === 'gym') {
      push('gym_bench', X - 6.4, Z - 3.0, 'Ağırlık · kondisyon zırhı', '#ffcf6a', '✚', 2.0);
      push('gym_treadmill', X + 1.6, Z - 5.0, 'Koşu bandı · hız geliştir', '#c9a0ff', '▶', 2.0);
      push('gym_mirror', X + 8.4, Z - 0.2, 'Aynada formunu gör', '#c9a0ff', '✦');
    } else if (id === 'club') {
      push('club_bar', X, Z - 7.2, 'Bardan içki al (+25 can)', '#ff3fa4', '●', 2.2);
      push('club_dance', X + 2.0, Z + 1.0, 'Pistte dans et (+20 can, 30 dk)', '#38e8ff', '♪', 2.4);
      push('club_dj', X - 11.0, Z - 1.2, 'DJ’e parça iste', '#ffd23f', '♫', 2.0);
    } else if (id === 'pizzeria') {
      // Tezgâhın önü: kurye siparişi buradan alır (mesai sürüyorsa).
      push('pizza_counter', X - 2.4, Z - 5.2, 'Siparişi tezgahtan al', '#ffb347', '▣', 2.4);
      push('pizzeria_menu', X + 9.2, Z - 5.6, 'Menüyü oku', '#ffd9a0', '▤', 1.8);
    }
  }

  private build(id: VenueId) {
    const g = this.g, V = VENUES[id], G = new THREE.Group(); G.visible = false; this.interiors.set(id, G); this.group.add(G);
    const { x: X, z: Z, hx, hz } = V, H = 3.6, col = g.col;
    const def = ROOMS[id];
    const floorT = def
      ? canvasTex(256, 256, (c) => { c.fillStyle = def.floor[0]; c.fillRect(0, 0, 256, 256); c.fillStyle = def.floor[1]; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) c.fillRect(i * 64, j * 64, 64, 64); }, [hx / 2, hz / 2])
      : id === 'gun'
      ? canvasTex(256, 256, (c) => { c.fillStyle = '#8a8d92'; c.fillRect(0, 0, 256, 256); c.strokeStyle = '#6a6d72'; c.lineWidth = 3; for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, 256); c.moveTo(0, i * 64); c.lineTo(256, i * 64); c.stroke(); } }, [hx / 2, hz / 2])
      : id === 'clothes'
        ? canvasTex(256, 256, (c) => { c.fillStyle = '#e9e4da'; c.fillRect(0, 0, 256, 256); c.fillStyle = '#cfc7b8'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2) c.fillRect(i * 64, j * 64, 64, 64); }, [hx / 2, hz / 2])
        : canvasTex(256, 256, (c) => { c.fillStyle = '#a9764a'; c.fillRect(0, 0, 256, 256); for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? '#ad7b50' : '#a0704a'; c.fillRect(0, i * 32, 256, 30); } }, [hx / 2, hz / 2]);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(hx * 2, hz * 2).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorT, roughness: 0.6 }));
    floor.position.set(X, 0.02, Z); floor.receiveShadow = true; G.add(floor);
    const wallCol = def ? def.wall : id === 'gun' ? 0x5b5f66 : id === 'clothes' ? 0xf0e6e8 : 0xd8cdb8;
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
    // Güney duvarında görünür çıkış kapısı (çıkış noktasının arkasında).
    G.add(makeExitDoor(X, Z + hz - 0.04));

    // ---- her odada ortak detay: süpürgelik, tavan paneli, duvar afişi, saat
    {
      const skirt = std(0x2a2a2e, 0.8);
      box(hx * 2 - 0.2, 0.16, 0.06, 0, 0.08, -hz + 0.05, skirt);
      box(hx * 2 - 0.2, 0.16, 0.06, 0, 0.08, hz - 0.05, skirt);
      box(0.06, 0.16, hz * 2 - 0.2, -hx + 0.05, 0.08, 0, skirt);
      box(0.06, 0.16, hz * 2 - 0.2, hx - 0.05, 0.08, 0, skirt);
      const panelM = new THREE.MeshBasicMaterial({ color: 0xfff4e0, toneMapped: false });
      for (const px of [-hx / 2, hx / 2]) for (const pz of [-hz / 3, hz / 3]) box(1.8, 0.05, 0.7, px, H - 0.07, pz, panelM);
      if (!this.posterMat) {
        const t = canvasTex(256, 384, (c) => {
          const gr = c.createLinearGradient(0, 0, 256, 384);
          gr.addColorStop(0, '#1a1040'); gr.addColorStop(0.55, '#6a2a8c'); gr.addColorStop(1, '#ff5fa8');
          c.fillStyle = gr; c.fillRect(0, 0, 256, 384);
          c.strokeStyle = 'rgba(255,255,255,0.6)'; c.lineWidth = 5;
          for (let i = 0; i < 5; i++) { c.beginPath(); c.arc(128, 150, 24 + i * 20, 0, 7); c.stroke(); }
          c.fillStyle = '#8ff4ff'; c.font = 'bold 34px system-ui, sans-serif'; c.textAlign = 'center'; c.fillText('NEON', 128, 310); c.fillText('COAST', 128, 348);
        }, [1, 1]);
        this.posterMat = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
      }
      for (const [px, pz, ry] of [[-hx + 0.06, hz / 2, Math.PI / 2], [hx - 0.06, -hz / 2, -Math.PI / 2]] as [number, number, number][]) {
        const p = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 2.2), this.posterMat);
        p.position.set(X + px, 1.95, Z + pz); p.rotation.y = ry; G.add(p);
      }
      const clock = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 0.06, 20).rotateX(Math.PI / 2), std(0xf2f2f2, 0.5));
      clock.position.set(X, 2.9, Z + hz - 0.09); clock.rotation.y = Math.PI; G.add(clock);
    }

    if (def) {
      for (const it of def.items) {
        if (it.k === 'sign') { sign(it.text, it.bg, it.fg, it.w); continue; }
        if (it.k === 'box') {
          box(it.w, it.h, it.d, it.x, it.y, it.z, std(it.color, it.rough ?? 0.7, it.metal ?? 0), it.ry ?? 0);
          if (it.solid) solid(it.x - it.w / 2 - 0.05, it.x + it.w / 2 + 0.05, it.z - it.d / 2 - 0.05, it.z + it.d / 2 + 0.05, it.y + it.h);
          continue;
        }
        put(it.name, it.h, it.x, it.z, it.ry ?? 0, it.y ?? 0);
        if (it.solid) solid(it.x - 0.6, it.x + 0.6, it.z - 0.6, it.z + 0.6, it.h);
      }
      // ---- oda tipine özel ek mobilya ve detay
      if (id === 'hospital') {
        for (let i = -2; i <= 2; i++) put('f_chairModernCushion', 0.85, i * 1.4, hz - 2.6, Math.PI);
        for (let r = 0; r < 3; r++) for (let k = 0; k < 4; k++) box(0.6, 0.5, 0.4, hx - 0.9, 0.6 + r * 0.55, -2 + k * 0.9, std(0xdbe6ee, 0.6));
        for (const bz of [-4, 0, 4]) { box(0.08, 2.1, 0.08, -6.2, 1.05, bz, std(0xaab8c6, 0.5, 0.5)); box(0.5, 0.06, 0.3, -6.2, 2.1, bz, std(0xdfe8f0, 0.5)); }
        box(2.2, 0.9, 0.6, 2.2, 0.45, hz - 1.2, std(0xd7e2ea, 0.6), 0);
        put('f_pottedPlant', 1.3, 9.2, -6.8);
      } else if (id === 'bank') {
        for (let k = 0; k < 6; k++) { box(0.08, 0.95, 0.08, -3 + k * 1.4, 0.48, 2.4, std(0x9aa3b2, 0.4, 0.8)); box(0.08, 0.95, 0.08, -3 + k * 1.4, 0.48, 4.0, std(0x9aa3b2, 0.4, 0.8)); }
        box(5.4, 0.05, 0.05, 0.5, 0.8, 2.4, std(0x2b3442, 0.5)); box(5.4, 0.05, 0.05, 0.5, 0.8, 4.0, std(0x2b3442, 0.5));
        for (let r = 0; r < 4; r++) for (let k = 0; k < 8; k++) box(0.42, 0.3, 0.12, -hx + 0.1, 1.1 + r * 0.36, -2 + k * 0.52, std(0x455160, 0.4, 0.5));
        box(1.1, 0.9, 0.5, 7.6, 0.45, 6.6, std(0x1f2937, 0.6), 0); put('f_pottedPlant', 1.4, -9.2, -7.6);
      } else if (id === 'restaurant') {
        box(0.8, 1.05, 8.0, hx - 1.0, 0.52, 1.0, std(0x4a2c18, 0.7), 0); solid(hx - 1.5, hx - 0.5, -3.2, 5.2, 1.1);
        for (let k = 0; k < 6; k++) put('f_chairModernCushion', 0.85, hx - 1.9, -2.6 + k * 1.4, -Math.PI / 2);
        for (let k = 0; k < 9; k++) box(0.16, 0.34, 0.16, hx - 0.6, 1.25 + (k % 3) * 0.36, -2.4 + Math.floor(k / 3) * 1.6, std([0x2f6b3a, 0x6b2030, 0xc2a24a][k % 3], 0.3, 0.1));
        box(0.55, 0.05, 3.2, hx - 0.6, 2.42, -1.0, std(0x3a2416, 0.7));
        put('f_pottedPlant', 1.4, -9.2, -7.6); put('f_lampRoundFloor', 1.6, 8.6, -3.4);
      } else if (id === 'market') {
        box(2.6, 1.0, 1.2, -7.0, 0.5, 4.6, std(0x9aa3ad, 0.5, 0.3)); box(2.6, 0.45, 1.1, -7.0, 1.28, 4.6, std(0xbfe8ff, 0.15, 0.1));
        box(2.0, 0.9, 1.0, 4.6, 0.45, 6.6, std(0x5b6472, 0.7), 0); solid(3.6, 5.6, 6.1, 7.1, 1.0);
        for (let k = 0; k < 3; k++) box(0.55, 0.4, 0.55, 3.6 + k * 0.6, 0.2, 5.0, std([0x2f8a4a, 0xc23a3a, 0x2f5ac2][k], 0.8));
        for (let s = 0; s < 4; s++) for (let r = 0; r < 3; r++) for (let k = 0; k < 5; k++) box(0.3, 0.26, 0.3, -7.5 + s * 5, 0.62 + r * 0.42, -4.0 + k * 1.6, std([0xd8dde2, 0xe0c05a, 0x8fd8a0, 0xd88a6a][(r + k) % 4], 0.85));
        put('f_pottedPlant', 1.3, -9.4, -7.4);
      } else if (id === 'barber') {
        for (let r = 0; r < 3; r++) for (let k = 0; k < 6; k++) box(0.22, 0.3, 0.16, -hx + 0.35, 1.3 + r * 0.42, -3.0 + k * 0.36, std([0x2f6bb0, 0xb0304a, 0x50d8a0, 0xd8b050][(r + k) % 4], 0.4, 0.2));
        box(0.35, 0.05, 2.4, -hx + 0.35, 1.1, -2.1, std(0x2a2a30, 0.6));
        put('f_tableCoffee', 0.42, 1.2, 3.6); put('f_chairModernCushion', 0.85, 0, 3.6, Math.PI); put('f_chairModernCushion', 0.85, 2.4, 3.6, 0); put('f_radio', 0.28, 1.2, 3.6, 0, 0.42);
        put('f_pottedPlant', 1.3, 9.2, -7.2);
      } else if (id === 'club') {
        // renkli kulüp ışıkları, dans pistesi karoları ve pilli tavanda küre
        for (const [lx, lz, c] of [[-5, 0, 0xff3fa4], [5, 0, 0x38e8ff], [1, 6, 0xffb340], [0, -8.0, 0xfff0d8]] as [number, number, number][]) {
          const l = new THREE.PointLight(c, 0, 28, 1.4); l.position.set(X + lx, H - 0.5, Z + lz); G.add(l); (this.lights[id] ||= []).push(l);
          const pan = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.05, 0.5), new THREE.MeshBasicMaterial({ color: c, toneMapped: false })); pan.position.set(X + lx, H - 0.05, Z + lz); G.add(pan);
        }
        const tiles = [0xff3fa4, 0x38e8ff, 0xffd23f, 0xa96bff];
        for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) box(1.55, 0.03, 1.45, -1.2 + i * 1.6, 0.06, -1.4 + j * 1.5, new THREE.MeshBasicMaterial({ color: tiles[(i + j) % 4], toneMapped: false }));
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), new THREE.MeshStandardMaterial({ color: 0xbfc8d6, metalness: 0.9, roughness: 0.3 }));
        ball.position.set(X + 2, H - 0.5, Z + 1); G.add(ball);
        box(0.04, H - 0.5, 0.04, 2, (H - 0.5) / 2 + 0.55, 1, std(0x2a2a30, 0.6));
        // bar rafındaki renkli şişeler
        for (let k = 0; k < 18; k++) box(0.18, 0.42, 0.18, -6.0 + k * 0.7, 1.1 + (k % 2) * 0.5, -11.05, std([0x2f8a4a, 0xd83a6a, 0x3a7bd8, 0xe0c05a][k % 4], 0.25, 0.2));
        put('f_pottedPlant', 1.4, 14.6, -10.4);
      } else if (id === 'gym') {
        for (let k = 0; k < 4; k++) box(0.22, 0.22, 1.9, -8.4 + k * 0.5, 0.11, 1.2, std(0x1c1f24, 0.5, 0.4));
        box(1.9, 0.9, 0.5, 8.4, 0.45, 6.6, std(0x2a2f36, 0.5, 0.3)); for (let k = 0; k < 3; k++) box(0.5, 0.55, 0.4, 7.7 + k * 0.6, 1.05, 6.6, std(0x3aa0c8, 0.3, 0.1));
        box(1.6, 0.02, 3.2, 5.0, 0.02, 2.4, std(0x2a4a3a, 0.9)); box(1.6, 0.02, 3.2, -5.4, 0.02, 2.4, std(0x4a2a3a, 0.9));
        box(1.4, 0.7, 0.1, 0, 2.6, -hz + 0.12, std(0x101216, 0.5)); put('f_pottedPlant', 1.3, 9.2, 7.4);
      }
      if (id === 'police') {
        // parmaklıklar: yalnız hücre kapısı boşluğu (z -4.0 … -2.4) açık kalır
        solid(4.3, 4.5, -8.9, -4.0, 2.8);
        solid(4.3, 4.5, -2.4, -1.0, 2.8);
        solid(4.3, 12.9, -9.0, -8.8, 2.8);
      }
      this.addSpots(id, X, Z);
      this.spawnStaff(id, X, Z);
      if (id === 'club') this.spawnDancers(X, Z);
      exitSpot(id + '_exit');
      return;
    }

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
      // ---- OYUNCUNUN EVİ: dört bölmeli daire (yatak odası · banyo · mutfak · salon)
      sign('EV', '#2b2118', '#ffd9a0', 3);
      const paint = std(0xd9cdb8, 0.92), tileM = std(0xdfe6ea, 0.5), trim = std(0xf2ece2, 0.7);
      // Ev içi malzemeleri: sahip olunan evin paleti enter'da buraya uygulanır.
      this.homeWall = wm; this.homePaint = paint; this.homeFloor = floor.material as THREE.MeshStandardMaterial;
      const part = (w: number, h: number, d: number, x: number, y: number, z: number) => box(w, h, d, x, y, z, paint);
      // yatak odası | salon (kuzeyde, kapı boşluğu z=0..3)
      part(0.16, H, 9.0, 0.5, H / 2, -4.5); solid(0.42, 0.58, -9, 0.0, H);
      // mutfak | salon (kapı boşluğu x=4..6.5)
      part(3.5, H, 0.16, 2.25, H / 2, -3.5); solid(0.5, 4.0, -3.58, -3.42, H);
      part(4.5, H, 0.16, 8.75, H / 2, -3.5); solid(6.5, 11, -3.58, -3.42, H);
      // banyo duvarları (kapı x=-4, z=-7.4..-6.5)
      part(6.9, H, 0.16, -7.55, H / 2, -6.5); solid(-11, -4.1, -6.58, -6.42, H);
      part(0.16, H, 1.6, -4.0, H / 2, -8.2); solid(-4.08, -3.92, -9, -7.4, H);
      box(6.8, 0.02, 2.3, -7.5, 0.035, -7.7, tileM);
      // kapı söveleri
      for (const [z, h] of [[-6.7, 2.1], [-3.4, 2.1]] as [number, number][]) box(0.22, h, 0.22, 0.5, h / 2, z, trim);
      box(0.22, 2.1, 0.22, 4.0, 1.05, -3.5, trim); box(0.22, 2.1, 0.22, 6.5, 1.05, -3.5, trim);
      lamp(-7.6, -7.7, 0xffe6c8); lamp(7.0, 1.6, 0xfff0d8);

      // --- yatak odası
      put('f_bedDouble', 0.7, -9.4, 5.2, Math.PI / 2); solid(-11, -7.4, 3.4, 7.0, 0.9);
      put('f_cabinetBedDrawerTable', 0.6, -9.6, 1.6, Math.PI / 2); put('f_lampRoundTable', 0.5, -9.6, 1.6, 0, 0.6);
      put('f_cabinetBedDrawerTable', 0.6, -9.6, 8.4, Math.PI / 2); put('f_lampRoundTable', 0.5, -9.6, 8.4, 0, 0.6);
      put('f_rugRectangle', 0.03, -5.2, 5.0, 0, 0.03);
      box(0.7, 2.15, 2.8, -10.4, 1.08, -0.6, std(0x5a3d26, 0.7));
      for (const dz of [-0.7, 0.7]) box(0.04, 1.9, 1.25, -10.03, 1.1, -0.6 + dz, std(0x3a2618, 0.6));
      box(0.06, 0.1, 0.5, -10.0, 1.1, -0.05, std(0xb8a078, 0.4, 0.8)); box(0.06, 0.1, 0.5, -10.0, 1.1, -1.15, std(0xb8a078, 0.4, 0.8));
      solid(-11, -10.0, -2.0, 0.8, 2.2);
      put('f_pottedPlant', 1.3, -1.4, 7.9);
      put('f_chairModernCushion', 0.85, -6.4, 1.2, -Math.PI / 2);

      // --- banyo
      put('f_shower', 1.2, -9.8, -8.2, Math.PI / 2); solid(-11, -9.0, -9, -7.4, 1.3);
      put('f_bathroomSink', 0.85, -6.4, -8.6, 0); put('f_bathroomMirror', 1.1, -6.4, -8.94, 0, 1.2);
      box(0.62, 0.42, 0.78, -4.9, 0.21, -8.3, std(0xf4f6f8, 0.35)); box(0.6, 0.36, 0.1, -4.9, 0.6, -8.66, std(0xe8ecef, 0.35));
      solid(-5.25, -4.55, -8.7, -7.9, 0.8);
      box(0.06, 0.06, 1.1, -8.9, 1.75, -8.9, std(0xb8bec6, 0.3, 0.9));
      for (let k = 0; k < 3; k++) box(0.02, 0.42, 0.34, -8.93, 1.55, -8.5 + k * 0.36, std([0xdfe8f0, 0xcfe0ec, 0xe8eef4][k], 0.9));

      // --- mutfak (kuzey duvar + ada)
      for (let i = 0; i < 5; i++) put(i === 2 ? 'f_kitchenSink' : 'f_kitchenCabinet', 0.92, 6.0 + i * 1.02, -8.45, Math.PI);
      put('f_kitchenStove', 0.92, 3.6, -8.45, Math.PI); put('f_hoodModern', 0.7, 3.6, -8.75, Math.PI, 1.75);
      put('f_kitchenFridgeBuiltIn', 1.9, 1.4, -8.4, Math.PI);
      for (const ux of [1.4, 3.6, 6.2, 7.2, 8.2, 9.2]) box(0.92, 0.62, 0.38, ux, 2.15, -8.75, std(0xcfc4b0, 0.8));
      solid(0.6, 10.6, -9, -7.75, 1.9);
      box(2.8, 0.92, 1.15, 7.4, 0.46, -5.7, std(0xe4dccc, 0.7)); box(2.9, 0.06, 1.25, 7.4, 0.95, -5.7, std(0x3a3028, 0.4, 0.2));
      solid(6.0, 8.8, -6.3, -5.1, 1.0);
      for (const sx of [-0.85, 0, 0.85]) put('f_chairModernCushion', 0.85, 7.4 + sx, -4.6, Math.PI);
      put('f_kitchenCoffeeMachine', 0.45, 8.6, -5.7, 0, 1.0);
      box(0.55, 0.32, 0.4, 6.3, 1.12, -5.7, std(0x2a2a30, 0.5));

      // --- salon (yemek masası, kanepe, TV duvarı, kitaplık)
      put('f_table', 0.75, 7.6, 3.4); put('f_rugRound', 0.02, 7.6, 3.4, 0, 0.02);
      for (const [cx, cz, ry] of [[7.6, 1.9, Math.PI], [7.6, 4.9, 0], [6.1, 3.4, Math.PI / 2], [9.1, 3.4, -Math.PI / 2]] as [number, number, number][]) put('f_chairModernCushion', 0.85, cx, cz, ry);
      put('f_loungeSofa', 0.85, 9.7, 6.4, -Math.PI / 2); solid(8.9, 11, 5.0, 7.8, 0.9);
      put('f_tableCoffee', 0.4, 5.3, 6.4); put('f_rugRectangle', 0.03, 5.4, 6.4, Math.PI / 2, 0.03);
      put('f_lampRoundFloor', 1.6, 8.8, 8.2); put('f_pottedPlant', 1.35, 10.0, 8.4);
      put('f_cabinetTelevisionDoors', 0.6, 3.0, 8.5, Math.PI); put('f_televisionModern', 0.7, 3.0, 8.5, Math.PI, 0.6); solid(1.9, 4.1, 7.9, 9, 1.3);
      put('f_speaker', 0.9, 4.4, 8.6, Math.PI); put('f_speaker', 0.9, 1.6, 8.6, Math.PI);
      put('f_bookcaseClosedWide', 1.9, 10.3, -1.6, -Math.PI / 2); solid(9.7, 11, -3.2, 0.0, 2);
      put('f_bookcaseOpen', 1.9, 10.3, 0.6, -Math.PI / 2);
      put('f_plantSmall2', 0.6, 1.2, -0.4);

      // --- giriş holü
      box(1.3, 0.55, 0.45, -2.6, 0.28, 8.2, std(0x5a4530, 0.7)); solid(-3.25, -1.95, 7.95, 8.45, 0.6);
      for (let k = 0; k < 3; k++) box(0.28, 0.12, 0.36, -3.1 + k * 0.5, 0.62, 8.2, std([0x2a2a30, 0x8a2a2a, 0x2a4a6a][k], 0.8));
      box(0.06, 0.06, 0.9, -4.6, 1.75, 8.85, std(0xb8a078, 0.4, 0.8));
      for (const hx2 of [-4.9, -4.6, -4.3]) box(0.1, 0.26, 0.06, hx2, 1.62, 8.85, std(0x8a6a4a, 0.7));
      put('f_rugRectangle', 0.02, -1.6, 7.2, 0, 0.02);
      // evdeki oyuncak ayı ve kişisel eşyalar
      put('f_bear', 0.4, -9.4, 6.6, 0.6, 0.75);
      box(0.4, 0.5, 0.25, 1.0, 0.25, -1.2, std(0x6a4a2a, 0.7));
      spots.push(
        { id: 'home_bed', x: X - 8.0, z: Z + 5.2, r: 2.0, label: 'Yat · sabaha kadar uyu, kaydet', color: '#9ad7ff', icon: '◐' },
        { id: 'home_wardrobe', x: X - 9.2, z: Z - 0.6, r: 1.6, label: 'Gardırop · kıyafet değiştir', color: '#ffd9a0', icon: '✦' },
        { id: 'home_fridge', x: X + 1.4, z: Z - 7.3, r: 1.6, label: 'Buzdolabı · atıştır (+25 can)', color: '#b8ffb8', icon: '●' },
        { id: 'home_tv', x: X + 3.0, z: Z + 7.0, r: 1.6, label: 'TV izle (1 saat)', color: '#9ad7ff', icon: '▶' },
        { id: 'home_shower', x: X - 9.2, z: Z - 7.9, r: 1.5, label: 'Duş al (+15 can, 20 dk)', color: '#bfe8ff', icon: '●' },
        { id: 'home_cook', x: X + 7.4, z: Z - 4.5, r: 1.6, label: 'Mutfak · yemek pişir (+20 can)', color: '#ffd9a0', icon: '●' },
      );
      exitSpot('home_exit');
    }
  }
}
