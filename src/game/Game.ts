import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { AudioEngine, STATIONS } from './audio';
import { World, LOC, type Prop, type Spot } from './world';
import {
  Colliders, clamp, damp, rand, pick, angleDiff, resolveCircle, groundHeight, inBounds, rayWorld, raySphere, areaName, lightState, shoreDist,
  roadC, sideX, ISLAND, CITY_HALF, P, NB, VENUES, INT, CAFE, WATER_Y, waterDepth, mulberry32, lineBlocked,
} from './physics';
import { makeCar, makeHuman, makeGun, CAR_SPECS, beamMat, type CarType, type HumanModel } from './models';
import { TouchControls, isTouchDevice } from './touch';
import { makeHumanQ, glbReady, setShadow, skinMergeInfo } from './glbmodels';
import { Particles, Tracers, softTexture } from './fx';
import { stepCar, carVsCar, rayCar, circlesOf, nearestNode, pickNext } from './vehicles';
import { stepPed, nearestSide, pickPedNext, civReact, hearGun } from './peds';
import { buildActivity } from './activities';
import { IncidentManager } from './incidents';
import { CityEvents } from './events';
import { Interior } from './interior';
import { buildMissions, type Mission } from './missions';
import type { Car, Ped, Pickup, Rocket, HudState, ShopState, ShopItem } from './types';

export const WEAPONS = [
  { id: 0, name: 'Yumruk', mag: 0, rate: 0.42, dmg: 24, pellets: 1, spread: 0, reload: 0, auto: false, range: 1.9, recoil: 0 },
  { id: 1, name: 'M1911 Tabanca', mag: 12, rate: 0.2, dmg: 34, pellets: 1, spread: 0.008, reload: 1.3, auto: false, range: 140, recoil: 0.025 },
  { id: 2, name: 'Mikro SMG', mag: 30, rate: 0.075, dmg: 15, pellets: 1, spread: 0.026, reload: 1.8, auto: true, range: 120, recoil: 0.011 },
  { id: 3, name: 'Pompalı Tüfek', mag: 6, rate: 0.85, dmg: 13, pellets: 9, spread: 0.075, reload: 2.3, auto: false, range: 55, recoil: 0.09 },
  { id: 4, name: 'Roketatar', mag: 1, rate: 1.3, dmg: 0, pellets: 1, spread: 0, reload: 2.2, auto: false, range: 200, recoil: 0.1 },
];

const GradeShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, speed: { value: 0 }, hurt: { value: 0 }, dead: { value: 0 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float time,speed,hurt,dead;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 uv=vUv; vec2 c=uv-0.5; float r2=dot(c,c);
      float ca=0.0012+speed*0.004*r2*4.0;
      vec3 col; col.r=texture2D(tDiffuse,uv+c*ca).r; col.g=texture2D(tDiffuse,uv).g; col.b=texture2D(tDiffuse,uv-c*ca).b;
      if(speed>0.05){ vec3 acc=col; for(int i=1;i<5;i++){ acc+=texture2D(tDiffuse,uv-c*float(i)*0.013*speed).rgb; } col=acc/5.0; }
      // keskinleştirme (CAS benzeri): komşu ortalamasından fark
      vec2 px=vec2(1.0)/vec2(textureSize(tDiffuse,0));
      vec3 nb=(texture2D(tDiffuse,uv+vec2(px.x,0.)).rgb+texture2D(tDiffuse,uv-vec2(px.x,0.)).rgb+texture2D(tDiffuse,uv+vec2(0.,px.y)).rgb+texture2D(tDiffuse,uv-vec2(0.,px.y)).rgb)*0.25;
      col+=clamp(col-nb,-0.12,0.12)*0.55;
      float l=dot(col,vec3(0.299,0.587,0.114));
      col=mix(vec3(l),col,0.93);
      col=col/(1.0+max(col-0.85,0.0)*0.25);
      col=(col-0.5)*1.1+0.5;
      col=mix(col,col*col*(3.0-2.0*col),0.22);
      col*=mix(vec3(0.99,0.97,1.04),vec3(1.04,1.0,0.95),smoothstep(0.2,0.8,l));
      col*=1.0-smoothstep(0.12,0.6,r2)*0.5;
      col+=(h(uv*vec2(1000.0,700.0)+time)-0.5)*0.03;
      col=mix(col,col*vec3(1.25,0.55,0.55),hurt*0.55);
      col=mix(col,vec3(l)*vec3(1.0,0.82,0.8),dead*0.92);
      gl_FragColor=vec4(col,1.0);
    }`,
};

const CAR_COLORS = [0xd01830, 0x1a6fd8, 0xf2f2f2, 0x161616, 0xf0b020, 0x20a870, 0xa040d0, 0xe8e8ec, 0xff6a2a, 0x6a7a8a, 0xff4fa0, 0x2ad0d8];
// Kamera sıcak yolunda yeniden kullanılan vektörler (dönüşte GC baskısını azaltır)
const _camF = new THREE.Vector3(), _camR = new THREE.Vector3(), _camDv = new THREE.Vector3(), _camLook = new THREE.Vector3(), _camPivot = new THREE.Vector3(), _camDesired = new THREE.Vector3();
const HAIRC = [0x1a1209, 0x6b4423, 0xd9b26a, 0xb8b8c0, 0x8a2be2, 0xd24a2a];
const HAIRN = ['siyah', 'kahve', 'sarı', 'gri', 'mor', 'kızıl'];
const PLACE_LABEL: Record<string, string> = {
  gun: 'Silah Mağazası', clothes: 'Moda Butik', home: 'Evin', hospital: 'Devlet Hastanesi', bank: 'Neon Bank',
  restaurant: 'Ristorante Costa', market: 'Neon Market', barber: 'Berber Salih', gym: 'Iron Coast Gym',
  cafe: 'Café Luna', arcade: 'Neon Arcade',
};
const SPEAKER = ['Kerem', 'Lale', 'Diego'];
void SPEAKER;

export type QualityPreset = 'low' | 'medium' | 'high' | 'custom';
export interface Gfx { preset: QualityPreset; auto: boolean; scale: number; shadows: number; bloom: boolean; msaa: number; dist: number; traffic: number; peds: number }
export const GFX_PRESETS: Record<'low' | 'medium' | 'high', Omit<Gfx, 'preset' | 'auto'>> = {
  low: { scale: 0.62, shadows: 0, bloom: false, msaa: 0, dist: 520, traffic: 9, peds: 14 },
  medium: { scale: 0.85, shadows: 1, bloom: true, msaa: 0, dist: 800, traffic: 18, peds: 28 },
  high: { scale: 1, shadows: 2, bloom: true, msaa: 4, dist: 1100, traffic: 28, peds: 42 },
};
const OUTFITS: { name: string; file: string; o: Parameters<typeof makeHuman>[0] }[] = [
  { name: 'Sahil Ceketi', file: 'm_Casual2', o: { shirt: 0x1b7a96, pants: 0x25252f, skin: 0xc89870, hair: 0x1a1209 } },
  { name: 'Siyah Deri', file: 'm_Punk', o: { shirt: 0x151515, pants: 0x1a1a22, skin: 0xc89870, hair: 0x1a1209, jacket: 0x2a1c14, shades: true } },
  { name: 'Neon Gömlek', file: 'm_Beach', o: { shirt: 0xff4f9a, pants: 0xf0e8d0, skin: 0xc89870, hair: 0x1a1209, shades: true } },
  { name: 'Sokak Kapüşon', file: 'm_Worker', o: { shirt: 0x444a5a, pants: 0x2a2a34, skin: 0xc89870, hair: 0x1a1209, jacket: 0x6a2a8a, hat: 'beanie', hatColor: 0x16161a } },
  { name: 'Beyaz Takım', file: 'm_Suit', o: { shirt: 0xf2f2f2, pants: 0xe8e8ec, skin: 0xc89870, hair: 0x1a1209, jacket: 0xe8e4dc } },
];
import { ROADS } from './roadgraph';
import { Weather } from './weather';
import { PerfMeter } from './perf';
import { unlockAudio as plinkUnlock } from 'plinkfx';
import { AnimalManager } from './animals';
import { Ambience } from './ambience';
import { FireManager } from './fires';
import { Cafe } from './cafe';
import { Venues } from './venues';
import { SAVE_VERSION, migrate, readSave, writeSave, readSlot, writeSlot, slotInfo, type SaveData, type SlotInfo } from './save';
import { Ledger } from './economy';
import { NEIGHBOURS, whereAt } from './npcdata';
import { COASTAL_HILLS, COASTAL_ROAD_SAMPLES } from './coastaldistrict';
const SAVE_KEY = 'neoncoast_save_v2', GFX_KEY = 'neoncoast_gfx_v1';
function disposeTree(o: THREE.Object3D, geo = true) {
  o.traverse((c) => {
    const m = c as THREE.Mesh & { isSprite?: boolean };
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    if (m.isSprite || geo) { if (geo && m.geometry) m.geometry.dispose(); for (const mm of Array.isArray(mat) ? mat : [mat]) mm.dispose(); }
  });
}

export interface Dialog { active: boolean; lines: [string, string][]; i: number; t: number; blocking: boolean; focus?: () => [number, number]; blipT: number }

export class Game {
  canvas: HTMLCanvasElement;
  getMini: () => HTMLCanvasElement | null;
  private miniEl: HTMLCanvasElement | null = null;
  onHud: (h: HudState) => void;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  composer: EffectComposer;
  /** Post-process yolu kapatılırsa oyun doğrudan çizilir (telefon/iOS'ta siyah ekran + kasma burada doğuyordu). */
  composerOk = true;
  private frameErr = 0;
  private lastErrHud = 0;
  bloom: UnrealBloomPass;
  grade: ShaderPass;
  col = new Colliders();
  world: World;
  audio = new AudioEngine();
  stats: { venueVisits?: number } = {};
  fx: Particles;
  tracers: Tracers;
  cars: Car[] = [];
  peds: Ped[] = [];
  pickups: Pickup[] = [];
  rockets: Rocket[] = [];
  keys = new Set<string>();
  mouse = new Set<number>();
  mode: 'menu' | 'playing' = 'menu';
  paused = false;
  time = 0;
  hour = 17.6;
  inCar: Car | null = null;
  targetPos = { x: 0, z: 0 };
  targetVel = { x: 0, z: 0 };
  stars = 0;
  private ledger = new Ledger(250);
  get money() { return this.ledger.balance; }
  set money(v: number) { this.ledger.balance = v; }
  /** Berberde değişen saç rengi (görünür) ve spor salonu formu (koşu hızı). */
  hairColor = 0x1a1209;
  private hairIdx = 0;
  fitness = 0;
  bankBalance = 0;
  private bankHour = 0;
  bankDays() { return Math.max(0, (this.hour - this.bankHour) / 24); }
  bankValue() { return Math.floor(this.bankBalance * Math.pow(1.05, this.bankDays())); }
  bankDeposit(n: number) {
    if (!Number.isFinite(n) || n <= 0) { this.toast('Yatıracak paran yok'); return false; }
    if (!this.charge(n, 'bank-deposit')) { this.toast('Yetersiz para!'); this.audio.empty(); return false; }
    if (this.bankBalance === 0) this.bankHour = this.hour;
    this.bankBalance += n; this.audio.cash();
    this.toast(`$${n.toLocaleString('tr-TR')} yatırdın · günde %5 işliyor`);
    return true;
  }
  bankWithdraw() {
    if (this.bankBalance <= 0) { this.toast('Kasada para yok'); return false; }
    const total = this.bankValue(); this.bankBalance = 0; this.bankHour = this.hour;
    this.earn(total, 'bank-withdraw'); this.audio.cash();
    this.toast(`$${total.toLocaleString('tr-TR')} çektin (faiz dahil)`);
    return true;
  }
  cutHair() {
    if (!this.charge(40, 'barber')) { this.toast('Yetersiz para!'); this.audio.empty(); return; }
    this.hairIdx = (this.hairIdx + 1) % HAIRC.length;
    this.hairColor = HAIRC[this.hairIdx];
    this.applyOutfit(this.outfit);
    this.audio.cash();
    this.toast(`Berber Salih: yeni tarz — ${HAIRN[this.hairIdx]} · -$40`);
  }
  ms = { lale: null as Ped | null, car: null as Car | null, gang: [] as Ped[], caseGot: false, timer: -1, elapsed: 0, bags: 0, bagMoney: 0, boss: null as Ped | null, target: null as Car | null, boat: null as Car | null, hostage: null as Ped | null, wave: 0, flag: 0, cp: 0, extra: [] as Ped[] };
  gfx: Gfx = { preset: 'high', auto: true, scale: 1, shadows: 2, bloom: true, msaa: 4, dist: 1100, traffic: 28, peds: 42 };
  spots: Spot[] = [];
  private spotMeshes: THREE.Object3D[] = [];
  shop: { kind: string; state: ShopState } | null = null;
  swimming = false;
  arrestT = 0; bustedT = 0; downT = 0; downMax = 1; carHitT = -9;
  confiscated: { owned: boolean[]; mag: number[]; reserve: number[] } | null = null;
  side: { id: string; m: Mission; sIdx: number; started: boolean; name: string } | null = null;
  packagesFound = new Set<number>();
  ownedOutfits = [true, false, false, false, false];
  outfit = 0;
  perfOn = false; private perfT = 0; private perfText = ''; private ftAcc = 0; private ftN = 0; private adaptT = 0; private goodT = 0;
  private lastBark = 0; private autoReloadT = 0; private lastWarn = 0;
  dialog: Dialog = { active: false, lines: [], i: 0, t: 0, blocking: true, blipT: 0 };
  hud: HudState;
  pl: {
    x: number; y: number; z: number; vx: number; vz: number; vy: number; yaw: number; hp: number; armor: number; dead: boolean; deadT: number;
    phase: number; weapon: number; owned: boolean[]; mag: number[]; reserve: number[]; fireCd: number; reloadT: number; aiming: boolean;
    fireT: number; footT: number; punchT: number; model: ReturnType<typeof makeHuman>;
  };
  get player() { return this.pl; }
  get frozen() { return this.phoneOpen || this.mapOpen || !!this.interior?.busy || (this.dialog.active && this.dialog.blocking) || this.mode !== 'playing' || this.bustedT > 0 || this.downT > 0; }

  // kamera
  camYaw = -Math.PI / 2; camPitch = -0.12; camKick = 0; shake = 0; camMode = 0; mouseIdle = 0;
  private camPos = new THREE.Vector3();
  private worldTarget = new THREE.Vector3();
  private introT = 0;
  private cineA = Math.PI / 2;
  private cineFocus = new THREE.Vector3();
  private raf = 0;
  private last = 0;
  private acc = 0;
  private hudT = 0;
  private hourT = 0;
  private nextId = 1;
  private steerIn = 0;
  private fireEdge = false;
  private dialogSkip = false;
  private hitT = 0; private hurt = 0; private flashT = 0;
  private toasts: { id: number; text: string; t: number }[] = [];
  /** Hata ayıklama: zıplama nedenleri (tuş mu, dış kuvvet mi). window.__game.jumpLog */
  jumpLog: { t: number; src: string; x: number; z: number; vy: number }[] = [];
  private prevVy = 0;
  incidents!: IncidentManager;
  cityEvents!: CityEvents;
  interior!: Interior;
  phoneOpen = false;
  phoneMsgs: { from: string; text: string; t: string }[] = [{ from: 'Lale', text: 'Hoş geldin. Hazır olunca ara.', t: '18:00' }];
  phoneAddMsg(from: string, text: string) { this.phoneMsgs.unshift({ from, text, t: this.clock() }); if (this.phoneMsgs.length > 30) this.phoneMsgs.pop(); this.toast(`✉ ${from}: ${text.slice(0, 38)}`); }
  // ---------------------------------------------------------------- tam harita + waypoint
  mapOpen = false; waypoint: [number, number] | null = null;
  // ---- Seçenekler / tuş atama / mobil sürüş girdisi
  static DEFAULT_BINDS: Record<string, string> = { forward: 'KeyW', back: 'KeyS', left: 'KeyA', right: 'KeyD', sprint: 'ShiftLeft', jump: 'Space', interact: 'KeyF', reload: 'KeyR', radio: 'KeyQ', horn: 'KeyH', cam: 'KeyV', timeskip: 'KeyT', mute: 'KeyM', map: 'KeyN' };
  static BIND_LABELS: Record<string, string> = { forward: 'İleri / Gaz', back: 'Geri / Fren', left: 'Sol', right: 'Sağ', sprint: 'Koş', jump: 'Zıpla / El freni', interact: 'Araca bin / Etkileş', reload: 'Şarjör', radio: 'Radyo', horn: 'Korna', cam: 'Araç kamerası', timeskip: 'Zamanı ileri al', mute: 'Sesi kapat', map: 'Harita' };
  binds: Record<string, string> = { ...Game.DEFAULT_BINDS };
  private remap: Record<string, string> = {};
  captureBind: ((code: string) => void) | null = null;
  opts = { autoGas: false, assist: true, tilt: false, dayRate: 1, shake: true, sens: 1 };
  touchSteer: number | null = null; touchGas = false; touchBrake = false; tiltV = 0;
  private rebuildRemap() {
    this.remap = {};
    for (const [a, d] of Object.entries(Game.DEFAULT_BINDS)) if (this.binds[a] !== d) this.remap[d] = '_off';
    for (const [a, d] of Object.entries(Game.DEFAULT_BINDS)) if (this.binds[a] !== d) this.remap[this.binds[a]] = d;
  }
  setBind(action: string, code: string) { this.binds[action] = code; this.rebuildRemap(); this.saveOpts(); this.emitHud(true); }
  resetBinds() { this.binds = { ...Game.DEFAULT_BINDS }; this.rebuildRemap(); this.saveOpts(); this.emitHud(true); }
  setOpt<K extends keyof Game['opts']>(k: K, v: Game['opts'][K]) { this.opts[k] = v; this.saveOpts(); this.emitHud(true); }
  private saveOpts() { try { localStorage.setItem('neoncoast_opts_v1', JSON.stringify({ o: this.opts, b: this.binds })); } catch { /* */ } }
  private loadOpts() { try { const r = JSON.parse(localStorage.getItem('neoncoast_opts_v1') || 'null'); if (r) { Object.assign(this.opts, r.o); Object.assign(this.binds, r.b); this.rebuildRemap(); } } catch { /* */ } }
  rm(code: string) { return this.remap[code] ?? code; }
  mapView = { x: 0, z: 0, z0: 1.2 };
  mapFilter: Record<string, boolean> = { service: true, mission: true, fun: true, pins: true };
  pins: [number, number][] = [];
  private disc = new Set<number>(); private discT = 0; private discSaveT = 0;
  private static DISC_KEY = 'neoncoast_disc_v1';
  private cellOf(x: number, z: number) { return Math.floor((x - ISLAND.minX + 200) / 50) + 100 * Math.floor((z - ISLAND.minZ + 200) / 50); }
  private isDisc(x: number, z: number) { return this.disc.has(this.cellOf(x, z)); }
  private loadDisc() { try { const r = localStorage.getItem(Game.DISC_KEY); if (r) (JSON.parse(r) as number[]).forEach((n) => this.disc.add(n)); } catch { /* */ } }
  private updateDisc(dt: number) {
    this.discT -= dt; if (this.discT > 0) return; this.discT = 0.5;
    const R = 110, px = this.targetPos.x, pz = this.targetPos.z; let add = false;
    for (let dx = -R; dx <= R; dx += 40) for (let dz = -R; dz <= R; dz += 40) if (dx * dx + dz * dz <= R * R) { const k = this.cellOf(px + dx, pz + dz); if (!this.disc.has(k)) { this.disc.add(k); add = true; } }
    this.discSaveT += add ? 1 : 0;
    if (add && this.discSaveT > 6) { this.discSaveT = 0; try { localStorage.setItem(Game.DISC_KEY, JSON.stringify([...this.disc])); } catch { /* */ } }
  }
  private spotCat(id: string): string { return /^(courier|race|vigilante)$/.test(id) ? 'mission' : /^(arcade|cafe)$/.test(id) ? 'fun' : 'service'; }
  mapToggleFilter(k: string) { this.mapFilter[k] = !this.mapFilter[k]; }
  mapAddPin() { if (this.pins.length >= 8) this.pins.shift(); this.pins.push([this.mapView.x, this.mapView.z]); this.toast('Pin eklendi (dokunup silebilirsin)'); }
  private static REGIONS: [string, number, number][] = [['MERKEZ', 0, 0], ['SANAYİ', -250, 250], ['SAHİL', -352, -90], ['KUZEY MAHALLE', 0, -270], ['DOĞU MAHALLE', 250, -60], ['GÜNEY MAHALLE', 90, 270], ['BANLİYÖ', 385, 80], ['LİMAN', -455, -100]];
  gpsSummary: { dist: number; eta: number; wp: boolean } | null = null;
  toggleMap(open = !this.mapOpen) {
    if (this.mode !== 'playing' || this.paused || this.shop || this.pl.dead) return;
    if (open) { this.phoneOpen = false; this.mapView.x = this.targetPos.x; this.mapView.z = this.targetPos.z; this.mapView.z0 = 1.2; try { document.exitPointerLock(); } catch { /* */ } this.keys.clear(); this.mouse.clear(); }
    else this.requestLock();
    this.mapOpen = open; this.emitHud(true);
  }
  mapCenterOnMission() { const m = this.markers[0]; if (m) { this.mapView.x = m[0]; this.mapView.z = m[1]; } }
  mapCenterOnPlayer() { this.mapView.x = this.targetPos.x; this.mapView.z = this.targetPos.z; }
  mapPan(dxPx: number, dyPx: number) { this.mapView.x -= dxPx / this.mapView.z0; this.mapView.z -= dyPx / this.mapView.z0; }
  mapZoom(f: number, c: HTMLCanvasElement) {
    const min = Math.min(c.width / this.mapCanvas.width, c.height / this.mapCanvas.height) * this.mapS * this.mapR * 0.95;
    this.mapView.z0 = clamp(this.mapView.z0 * f, min, 4);
  }
  mapTap(px: number, py: number, c: HTMLCanvasElement) {
    const v = this.mapView; const wx = v.x + (px - c.width / 2) / v.z0, wz = v.z + (py - c.height / 2) / v.z0;
    const hit = this.pins.findIndex((q) => Math.hypot(q[0] - wx, q[1] - wz) * v.z0 < 24); if (hit >= 0) { this.pins.splice(hit, 1); this.toast('Pin silindi'); return; }
    if (!inBounds(wx, wz)) { this.toast('Buraya waypoint konamaz'); return; }
    this.waypoint = [wx, wz]; this.gpsT = 0; this.updateGps(0); this.toast('Waypoint konuldu'); this.emitHud(true);
  }
  clearWaypoint() { this.waypoint = null; this.gpsT = 0; this.gpsRoute = null; this.gpsSummary = null; this.emitHud(true); }
  /** Haritadan/telefondan waypoint koy (geçersiz noktayı reddeder). */
  setWaypoint(x: number, z: number): boolean {
    if (!inBounds(x, z)) { this.toast('Buraya waypoint konamaz'); return false; }
    this.waypoint = [x, z]; this.gpsT = 0; this.updateGps(0); this.toast('Waypoint konuldu'); this.emitHud(true);
    return true;
  }
  /** Telefon rehberi: sakinlerin saatlik programına göre nerede olduğu. */
  peopleNearby() {
    return NEIGHBOURS.map((n) => {
      const w = whereAt(n, this.hour);
      return { name: n.name, label: w.label, dist: Math.round(Math.hypot(w.x - this.pl.x, w.z - this.pl.z)), x: Math.round(w.x), z: Math.round(w.z) };
    }).sort((a, b) => a.dist - b.dist);
  }
  /** Telefon "Mekanlar": kapısı olan iş yerleri, mesafeye göre sıralı. */
  placesNearby() {
    const out: { name: string; dist: number; x: number; z: number }[] = [];
    for (const id of Object.keys(PLACE_LABEL)) {
      const sp = this.spotById(id);
      if (!sp) continue;
      out.push({ name: PLACE_LABEL[id], dist: Math.round(Math.hypot(sp.x - this.pl.x, sp.z - this.pl.z)), x: Math.round(sp.x), z: Math.round(sp.z) });
    }
    return out.sort((a, b) => a.dist - b.dist);
  }
  private gpsTarget(): [number, number] | null { return this.waypoint ?? this.markers[0] ?? null; }
  private drawRoute(g: CanvasRenderingContext2D, pts: [number, number][], tr: (x: number, z: number) => [number, number], w: number) {
    g.lineJoin = 'round'; g.lineCap = 'round';
    for (const [col, lw] of [['#ffffff', w + 3], ['#4285f4', w]] as const) {
      g.strokeStyle = col; g.lineWidth = lw; g.beginPath();
      pts.forEach(([rx, rz], i) => { const [x, y] = tr(rx, rz); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.stroke();
    }
  }
  private pin(g: CanvasRenderingContext2D, x: number, y: number, col: string, r: number) {
    g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.arc(x, y - r * 1.4, r, Math.PI * 0.8, Math.PI * 0.2); g.lineTo(x, y); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y - r * 1.4, r * 0.38, 0, 7); g.fill();
  }
  drawFullMap(c: HTMLCanvasElement) {
    const g = c.getContext('2d'); if (!g) return; const W = c.width, H = c.height, v = this.mapView;
    g.fillStyle = '#0a2a44'; g.fillRect(0, 0, W, H);
    const ox = ISLAND.minX - 60, oz = ISLAND.minZ, s = this.mapS;
    g.save(); g.translate(W / 2, H / 2); g.scale(v.z0 / s, v.z0 / s); g.translate(-(v.x - ox) * s, -(v.z - oz) * s);
    g.imageSmoothingEnabled = true; g.drawImage(this.mapCanvas, 0, 0, this.mapCanvas.width / this.mapR, this.mapCanvas.height / this.mapR); g.restore();
    const tr = (x: number, z: number): [number, number] => [W / 2 + (x - v.x) * v.z0, H / 2 + (z - v.z) * v.z0];
    const dpr = Math.max(1, W / Math.max(1, c.clientWidth));
    // keşif sisi: gezilmemiş 50 m'lik hücreler gölgeli
    g.fillStyle = 'rgba(70,84,110,0.42)'; g.save(); try { g.filter = `blur(${Math.round(9 * v.z0)}px)`; } catch { /* */ }
    const c0 = Math.floor((v.x - W / 2 / v.z0 + 200 - ISLAND.minX) / 50) - 1, c1 = Math.ceil((v.x + W / 2 / v.z0 + 200 - ISLAND.minX) / 50) + 1, r0 = Math.floor((v.z - H / 2 / v.z0 + 200 - ISLAND.minZ) / 50) - 1, r1 = Math.ceil((v.z + H / 2 / v.z0 + 200 - ISLAND.minZ) / 50) + 1;
    for (let cx2 = Math.max(0, c0); cx2 <= Math.min(40, c1); cx2++) for (let cz2 = Math.max(0, r0); cz2 <= Math.min(32, r1); cz2++) {
      if (this.disc.has(cx2 + 100 * cz2)) continue;
      const [x, y] = tr(ISLAND.minX - 200 + cx2 * 50, ISLAND.minZ - 200 + cz2 * 50); g.fillRect(x - 0.5, y - 0.5, 50 * v.z0 + 1, 50 * v.z0 + 1);
    }
    g.restore();
    // bölge isimleri
    if (v.z0 < 2.4) { g.font = `700 ${13 * dpr}px Rajdhani, sans-serif`; g.textAlign = 'center'; g.fillStyle = 'rgba(40,50,70,0.55)'; for (const [n, rx, rz] of Game.REGIONS) { const [x, y] = tr(rx, rz); g.fillText(n.split('').join(' '), x, y); } }
    if (this.gpsRoute && this.gpsRoute.length > 1) this.drawRoute(g, this.gpsRoute, tr, 5 * dpr);
    g.font = `${12 * dpr}px Rajdhani, sans-serif`; g.textAlign = 'center';
    for (const sp of this.spots) {
      if (/^(cafe|gun|clothes|home)_/.test(sp.id) || ['bowl', 'hoop', 'dart', 'exit', 'save'].includes(sp.id) && false) continue;
      if (!this.mapFilter[this.spotCat(sp.id)]) continue;
      const [x, y] = tr(sp.x, sp.z); if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      const known = this.isDisc(sp.x, sp.z);
      g.fillStyle = known ? sp.color : '#9aa3b5'; g.strokeStyle = '#fff'; g.lineWidth = 2.5 * dpr; g.beginPath(); g.arc(x, y, 6 * dpr, 0, 7); g.stroke(); g.fill();
      g.fillStyle = known ? '#1a1a22' : '#fff'; g.font = `700 ${9 * dpr}px sans-serif`; g.fillText(known ? sp.icon : '?', x, y + 3.2 * dpr);
      if (known && v.z0 >= 1.5) { g.font = `600 ${11 * dpr}px Rajdhani, sans-serif`; g.fillStyle = '#243044'; g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 3 * dpr; const lb = sp.label.split(/[·\[]/)[0].trim(); g.strokeText(lb, x, y + 18 * dpr); g.fillText(lb, x, y + 18 * dpr); }
    }
    if (this.mapFilter.pins) for (const q of this.pins) { const [x, y] = tr(q[0], q[1]); this.pin(g, x, y, '#8e44ad', 8 * dpr); }
    for (const m of this.markers) { const [x, y] = tr(m[0], m[1]); this.pin(g, x, y, '#ffb300', 9 * dpr); }
    if (this.waypoint) { const [x, y] = tr(this.waypoint[0], this.waypoint[1]); this.pin(g, x, y, '#ea4335', 10 * dpr); }
    const [px, py] = tr(this.targetPos.x, this.targetPos.z);
    g.save(); g.translate(px, py); g.rotate(-this.pl.yaw + Math.PI);
    g.fillStyle = 'rgba(66,133,244,0.25)'; g.beginPath(); g.arc(0, 0, 14 * dpr, 0, 7); g.fill();
    g.fillStyle = '#4285f4'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 7 * dpr, 0, 7); g.fill(); g.stroke();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(0, -12 * dpr); g.lineTo(5 * dpr, -6 * dpr); g.lineTo(-5 * dpr, -6 * dpr); g.closePath(); g.fill();
    g.restore();
  }
  togglePhone(open = !this.phoneOpen) {
    if (this.mode !== 'playing' || this.paused || this.shop || this.pl.dead) return;
    this.phoneOpen = open;
    if (open) { try { document.exitPointerLock(); } catch { /* */ } this.keys.clear(); this.mouse.clear(); }
    else this.requestLock();
    this.emitHud(true);
  }
  phoneCall(kind: 'police' | 'ambulance' | 'taxi' | 'fire') { const m = this.incidents.call(kind); this.toast(m); this.emitHud(true); return m; }
  phoneCancel(id: number) { this.incidents.cancel(id); this.emitHud(true); }
  private banner: { title: string; sub: string; kind: 'pass' | 'fail' | 'info'; t: number } | null = null;
  private subtitle: { speaker: string; text: string } | null = null;
  private lastArea = ''; private areaKey = 0;
  private spawnT = 0; private pedSpawnT = 0; private copSpawnT = 0; unseenT = 0;
  private respawnT = 0; private slow = 1;
  private lastCrash = 0;
  private shadowFrame = 0;
  private shadowCullT = 0;
  private tlPrev = '';
  private updAcc = 0; private updN = 0; private updWin: number[] = [];
  private updP95 = 0;
  private gotShotgun = false;
  missions: Mission[] = [];
  private mIdx = 0; private sIdx = 0; private stepStarted = false; private mActive = false; private mDelay = 0; private retryT = 0;
  storyDone = false;
  private markers: [number, number][] = [];
  private beams: THREE.Mesh[] = [];
  private wpBeam!: THREE.Mesh;
  private boomLight: THREE.PointLight; private muzzleLight: THREE.PointLight;
  private copLights: THREE.PointLight[] = [];
  private headSpots: THREE.SpotLight[] = [];
  private mapCanvas: HTMLCanvasElement;
  private mapCtx: CanvasRenderingContext2D | null = null;
  private mapS = 0.6; private mapR = 2;
  private pointerLocked = false;
  private disposed = false;
  private raycasterDir = new THREE.Vector3();
  private mxn = 0; private myn = 0;
  private handlers: [EventTarget, string, EventListener][] = [];

  constructor(canvas: HTMLCanvasElement, getMini: () => HTMLCanvasElement | null, onHud: (h: HudState) => void) {
    this.canvas = canvas; this.getMini = getMini; this.onHud = onHud;
    const pr = isTouchDevice() ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.4, 2800);
    this.camera.position.set(-340, 4, 10);
    this.scene.add(this.camera);

    // Telefonda MSAA'lı HalfFloat hedefi iOS'ta eksik framebuffer → siyah ekran olabiliyor; dokunmatikte MSAA yok.
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: this.isTouch ? 0 : 4 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.3, 0.55, 1.35);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    this.composer.addPass(this.grade);
    // Post-process yalnız masaüstünde ve HalfFloat render hedefi destekleniyorsa açık.
    // Telefonda (iOS/touch) doğrudan çizim: hem siyah ekran riski yok hem kare daha ucuz.
    { const gl = this.renderer.getContext(); const halfFloat = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'); this.composerOk = !this.isTouch && !!halfFloat; }

    this.world = new World(this.scene, this.renderer, this.col);
    this.incidents = new IncidentManager(this);
    this.cityEvents = new CityEvents(this);
    this.fires = new FireManager(this);
    this.weather = new Weather(this);
    this.animals = new AnimalManager(this);
    this.ambience = new Ambience(this);
    this.fx = new Particles(this.scene);
    this.tracers = new Tracers(this.scene);

    // ışıklar
    this.boomLight = new THREE.PointLight(0xff9040, 0, 90, 1.6); this.scene.add(this.boomLight);
    this.muzzleLight = new THREE.PointLight(0xffc880, 0, 22, 1.8); this.scene.add(this.muzzleLight);
    for (const c of [0xff2030, 0x2040ff]) { const l = new THREE.PointLight(c, 0, 32, 1.6); this.scene.add(l); this.copLights.push(l); }
    for (let i = 0; i < 2; i++) {
      const s = new THREE.SpotLight(0xfff0d0, 0, 80, 0.55, 0.7, 1.4);
      this.scene.add(s, s.target); this.headSpots.push(s);
    }

    // oyuncu
    const model = glbReady() ? makeHumanQ(OUTFITS[0].file, { skin: 0xd9a37e, hair: this.hairColor }) : makeHuman({ shirt: 0x1b7a96, pants: 0x25252f, skin: 0xc89870, hair: 0x1a1209 });
    this.scene.add(model.group);
    this.pl = {
      x: LOC.start[0], y: 0, z: LOC.start[1], vx: 0, vz: 0, vy: 0, yaw: -Math.PI / 2, hp: 100, armor: 0, dead: false, deadT: 0, phase: 0,
      weapon: 1, owned: [true, true, false, false, false], mag: [0, 12, 0, 0, 0], reserve: [0, 48, 0, 0, 0],
      fireCd: 0, reloadT: 0, aiming: false, fireT: 9, footT: 0, punchT: 0, model,
    };
    this.hud = this.makeHud();

    // görev işaretleri
    const bg = new THREE.CylinderGeometry(1.1, 1.1, 90, 20, 1, true);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.7, 0.2), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
      m.visible = false; this.scene.add(m); this.beams.push(m);
    }
    this.wpBeam = new THREE.Mesh(bg, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 0.35, 0.3), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    this.wpBeam.visible = false; this.scene.add(this.wpBeam);

    // minimap harita
    this.mapCanvas = document.createElement('canvas');
    this.mapCanvas.width = Math.ceil((ISLAND.maxX - ISLAND.minX + 120) * this.mapS * this.mapR);
    this.mapCanvas.height = Math.ceil((ISLAND.maxZ - ISLAND.minZ) * this.mapS * this.mapR);
    this.buildMapCanvas(); this.loadDisc(); this.loadOpts(); this.audio.loadVol();

    this.missions = buildMissions(this);
    this.loadGfx();
    this.initWorldEntities();
    this.bindInput();
    if (this.isTouch) this.touch = new TouchControls(this);
    this.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.ctxLost = true; try { this.saveGame(true); } catch { /* */ } this.toast('Grafik bağlamı kayboldu, toparlanıyor...'); });
    this.canvas.addEventListener('webglcontextrestored', () => { this.ctxLost = false; this.applyGfx(); this.world.updateEnv(true); this.toast('Grafik bağlamı geri yüklendi'); });
    this.perf = new PerfMeter(this.renderer);
    this.audio.occl = (x, z) => this.occluded(x, z);
    this.perf.extra = () => {
      let meshes = 0, skinned = 0;
      this.scene.traverse((o) => {
        const m = o as THREE.Mesh & { isSkinnedMesh?: boolean };
        if (!(m as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) return;
        meshes++;
        if (m.isSkinnedMesh) skinned++;
      });
      return { meshes, skinned, npc: this.peds.length, cars: this.cars.length, updP95: this.updP95, scene: this.scene.children.length };
    };
    this.last = performance.now() / 1000;
    this.hud.mode = 'menu';
    this.emitHud(true);
  }

  // ---------------------------------------------------------------- başlatma
  start() {
    const loop = (t: number) => {
      if (this.disposed) return;
      this.raf = requestAnimationFrame(loop);
      const now = t / 1000;
      const dt = Math.min(0.05, Math.max(0.0001, now - this.last));
      this.last = now;
      try {
        this.perf.tick(dt);
        if (!this.ctxLost) this.frame(dt);
        this.frameErr = 0;
      } catch (e) {
        // Kare hatası döngüyü ve açılış perdesini kilitlemesin (siyah ekranda takılma buydu).
        this.frameErr++;
        if (this.frameErr <= 3) console.error('[frame]', e);
        this.introT = Math.max(0, this.introT - dt);
        if (this.composerOk && this.frameErr >= 3) { this.composerOk = false; this.frameErr = 0; try { this.toast('Grafik sade moda alındı'); } catch { /* */ } }
        const nowMs = performance.now();
        if (nowMs - this.lastErrHud > 1000) { this.lastErrHud = nowMs; try { this.emitHud(true); } catch { /* */ } }
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  beginStory() {
    this.audio.init(); this.audio.resume(); plinkUnlock();
    this.mode = 'playing'; this.paused = false;
    this.hour = 17.6; this.world.setHour(this.hour);
    this.camYaw = -Math.PI / 2; this.camPitch = -0.1;
    this.introT = 1.6; // açılış: yüksekten oyuncuya inen kamera + siyahtan geçiş
    this.startMission(0);
    this.requestLock();
    this.hud.mode = 'playing';
    this.emitHud(true);
  }

  requestLock() {
    if (this.isTouch) {
      try { void document.documentElement.requestFullscreen?.().catch(() => undefined); } catch { /* */ }
      return;
    }
    try {
      const r = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      if (r && typeof r.catch === 'function') r.catch(() => undefined);
    } catch { /* yoksay */ }
  }

  setPaused(p: boolean) {
    if (this.mode !== 'playing' || this.paused === p) return;
    this.paused = p;
    if (p) { try { document.exitPointerLock(); } catch { /* */ } this.audio.setEngine(0, 0, false); this.audio.setSkid(0); this.audio.setSiren(0); this.audio.honk(false); }
    this.hud.mode = p ? 'paused' : 'playing';
    this.emitHud(true);
  }
  resume() { this.setPaused(false); this.audio.resume(); this.requestLock(); }
  setVol(k: 'music' | 'sfx' | 'amb', v: number) { this.audio.setVol(k, v); this.emitHud(true); }
  setMuted(m: boolean) { this.audio.setMuted(m); this.hud.muted = m; this.emitHud(true); }

  dispose() {
    this.disposed = true;
    this.touch?.dispose();
    cancelAnimationFrame(this.raf);
    for (const [t, n, f] of this.handlers) t.removeEventListener(n, f);
    try { document.exitPointerLock(); } catch { /* */ }
    this.world.dispose();
    for (const m of this.spotMeshes) disposeTree(m);
    this.composer.dispose();
    this.renderer.dispose();
    this.audio.setEngine(0, 0, false);
    this.audio.setSiren(0); this.audio.setSkid(0);
    if (this.audio.started) void this.audio.ctx.close();
  }

  private on(t: EventTarget, n: string, f: (e: never) => void) {
    t.addEventListener(n, f as unknown as EventListener);
    this.handlers.push([t, n, f as unknown as EventListener]);
  }

  // ---- mobil kontrol arayüzü
  isTouch = isTouchDevice();
  private touch: TouchControls | null = null;
  touchLook(dx: number, dy: number) {
    if (this.paused || this.mode !== 'playing') return;
    const s = 0.0055 * this.opts.sens * (this.pl.aiming ? 0.6 : 1);
    this.camYaw -= dx * s; this.camPitch = clamp(this.camPitch - dy * s, -1.15, 1.1); this.mouseIdle = 0;
  }
  touchFire(down: boolean) { if (down) { this.mouse.add(0); this.fireEdge = true; } else this.mouse.delete(0); }
  touchAim(on: boolean) { if (on) this.mouse.add(2); else this.mouse.delete(2); }
  skipDialog() { this.dialogSkip = true; }
  audioResume() { this.audio.resume(); }
  hornOff() { this.audio.honk(false); }
  hudMode() { return this.mode === 'playing' && !this.paused && !this.shop ? 'playing' : 'other'; }
  isInCar() { return !!this.inCar; }
  nextWeapon() {
    let w = this.pl.weapon;
    for (let i = 0; i < 5; i++) { w = (w + 1) % 5; if (this.pl.owned[w]) break; }
    this.selectWeapon(w);
  }

  handleKeyDown(code: string) {
    this.keys.add(code);
    if (this.mode !== 'playing') return;
    if (this.shop) {
      if (code === 'Escape' || code === 'KeyF') this.closeShop();
      else if (code.startsWith('Digit')) this.shopBuyIndex(parseInt(code.slice(5), 10) - 1);
      return;
    }
    if (this.interior?.busy && code === 'Escape') { this.interior.cancel(); return; }
    if (this.mapOpen && (code === 'Escape' || code === 'KeyN')) { this.toggleMap(false); return; }
    if (code === 'KeyN' && !this.paused) { this.toggleMap(true); return; }
    if (this.phoneOpen && (code === 'Escape' || code === 'ArrowUp' || code === 'KeyP')) { this.togglePhone(false); return; }
    if (code === 'ArrowUp' && !this.paused) { this.togglePhone(true); return; }
    if (code === 'Escape' || code === 'KeyP') { this.setPaused(!this.paused); return; }
    if (this.paused) return;
    if (code === 'Enter') this.dialogSkip = true;
    if (this.frozen) return;
    if (code === 'KeyF' || code === 'KeyE') this.interact();
    if (code === 'KeyR') this.reload();
    if (code === 'KeyQ') { const n = this.audio.nextStation(); this.toast('📻 ' + n); }
    if (code === 'KeyV') { this.camMode = (this.camMode + 1) % 4; this.toast(['Kamera: omuz', 'Kamera: yakın', 'Kamera: kokpit', 'Kamera: birinci şahıs'][this.camMode]); }
    if (code === 'KeyU') { this.weather.toggle(); return; }
    if (code === 'KeyT') { this.hour += 1; this.world.setHour(this.hour); this.world.updateEnv(true); this.toast('Saat: ' + this.clock()); }
    if (code === 'KeyM') this.setMuted(!this.audio.muted);
    if (code === 'KeyH') this.audio.honk(true);
    if (code.startsWith('Digit')) { const n = parseInt(code.slice(5), 10); if (n >= 1 && n <= 5) this.selectWeapon(n - 1); }
  }

  // ---------------------------------------------------------------- girdi
  private bindInput() {
    this.on(window, 'resize', () => {
      // Dönüş/boyut değişimi: kamera en-boyu ucuzdur, hemen güncelle (görüntü ezilmesin).
      // Ağır iş (render hedefi) 350 ms ertelenir; dönüş olayları üst üste binerken
      // art arda yeniden kurma telefonda/PC'de bağlamı düşürüp oyunu çökertiyordu.
      try { const a = window.innerWidth / Math.max(1, window.innerHeight); if (Math.abs(a - this.camera.aspect) > 0.001) { this.camera.aspect = a; this.camera.updateProjectionMatrix(); } } catch { /* */ }
      if (this.resizeT) clearTimeout(this.resizeT);
      this.resizeT = window.setTimeout(() => {
        this.resizeT = 0;
        try { this.applyGfx(); }
        catch (e) { console.warn('[gfx] boyutlandırma hatası, sade mod', e); this.composerOk = false; try { this.renderer.setSize(window.innerWidth, window.innerHeight, false); } catch { /* */ } }
      }, 350);
    });
    // iOS'ta döndürmede resize gecikebilir; orientationchange aynı yolu tetikler.
    this.on(window, 'orientationchange', () => { window.dispatchEvent(new Event('resize')); });
    this.on(window, 'blur', () => { this.keys.clear(); this.mouse.clear(); });
    this.on(window, 'keydown', (e: KeyboardEvent) => {
      if (e.code === 'F3') { this.perfOn = !this.perfOn; e.preventDefault(); return; }
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      if (e.repeat) return;
      if (this.captureBind) { e.preventDefault(); const cb = this.captureBind; this.captureBind = null; cb(e.code); return; }
    this.handleKeyDown(this.rm(e.code));
    });
    this.on(window, 'keyup', (e: KeyboardEvent) => { const kc = this.rm(e.code); this.keys.delete(kc); if (kc === 'KeyH') this.audio.honk(false); });
    this.on(this.canvas, 'mousedown', (e: MouseEvent) => {
      if (this.mode !== 'playing' || this.paused) return;
      this.audio.resume();
      if (!this.pointerLocked) this.requestLock();
      this.mouse.add(e.button);
      if (e.button === 0) this.fireEdge = true;
    });
    this.on(window, 'mouseup', (e: MouseEvent) => { this.mouse.delete(e.button); });
    this.on(this.canvas, 'contextmenu', (e: Event) => e.preventDefault());
    this.on(document, 'pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.canvas;
      if (!this.pointerLocked && this.mode === 'playing' && !this.paused && !this.shop && !this.phoneOpen && !this.mapOpen) this.setPaused(true);
    });
    this.on(document, 'mousemove', (e: MouseEvent) => {
      this.mxn = (e.clientX / window.innerWidth - 0.5) * 2; this.myn = (e.clientY / window.innerHeight - 0.5) * 2;
      if (!this.pointerLocked || this.paused || this.mode !== 'playing') return;
      const s = 0.0022 * (this.pl.aiming ? 0.6 : 1);
      this.camYaw -= e.movementX * s;
      this.camPitch = clamp(this.camPitch - e.movementY * s, -1.15, 1.1);
      this.mouseIdle = 0;
    });
    this.on(this.canvas, 'wheel', (e: WheelEvent) => {
      if (this.mode !== 'playing' || this.paused || this.inCar || this.frozen) return;
      const dir = e.deltaY > 0 ? 1 : -1;
      let w = this.pl.weapon;
      for (let i = 0; i < 5; i++) { w = (w + dir + 5) % 5; if (this.pl.owned[w]) break; }
      this.selectWeapon(w);
    });
    this.on(document, 'visibilitychange', () => { if (document.hidden && this.mode === 'playing') this.setPaused(true); });
  }

  // ---------------------------------------------------------------- yardımcılar
  clock() {
    const h = Math.floor(this.hour % 24), m = Math.floor((this.hour % 1) * 60);
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
  }
  toast(text: string) { this.toasts.push({ id: this.nextId++, text, t: 3.2 }); if (this.toasts.length > 4) this.toasts.shift(); this.emitHud(true); }
  setBanner(title: string, sub: string, kind: 'pass' | 'fail' | 'info', t = 4) { this.banner = { title, sub, kind, t }; this.emitHud(true); }
  private makeHud(): HudState {
    return {
      mode: 'loading', hp: 100, armor: 0, money: 0, stars: 0, starsFlash: false,
      weapon: { id: 1, name: '', mag: 0, reserve: 0, reloading: false }, inCar: false, speed: 0, gear: 1, carHp: 100, radio: STATIONS[0],
      clock: '18:00', objective: '', mission: '', timer: -1, subtitle: null, cine: false, banner: null, toasts: [], area: '', areaKey: 0,
      prompt: '', aiming: false, armed: true, hit: false, hurt: 0, speedFx: 0, muted: false, night: 0, wasted: false, progress: '', intro: 0,
      shop: null, boss: null, swimming: false, arrest: 0, busted: false, hasSave: false, packages: '', side: '', perf: '', phone: { open: false, incidents: [], msgs: [], people: [], places: [] }, map: false, gps: null, mini: null,
      gfx: { preset: 'high', auto: true, scale: 1, shadows: 2, bloom: true },
    };
  }

  // ---------------------------------------------------------------- varlık oluşturma
  spawnCar(type: CarType, color: number, x: number, z: number, yaw: number, driver: Car['driver'], mode: Car['mode'], keep = false): Car {
    const model = makeCar(type, color);
    const spec = CAR_SPECS[type];
    this.scene.add(model.group);
    const c: Car = {
      id: this.nextId++, type, model, color, x, y: type === 'boat' ? WATER_Y - 0.12 : groundHeight(x, z), z, yaw, vx: 0, vz: 0, vy: 0, yawRate: 0,
      hp: spec.hp, maxHp: spec.hp, driver, mode, throttle: 0, steer: 0, brake: 0, hand: false, steerCur: 0, pitch: 0, roll: 0, rollV: 0, lastVF: 0,
      nodeA: 0, nodeB: 0, prevA: 0, prevB: 0, burn: 0, dead: false, exploded: false, halfLen: spec.len / 2, halfW: spec.wid / 2, keep,
      stuck: 0, reverse: 0, revSteer: 1, police: type === 'police', mass: spec.mass, accel: spec.accel * rand(0.9, 1.05), maxSpeed: spec.maxSpeed * rand(0.92, 1.05),
      smokeT: 0, copsSpawned: false, shootCd: 1, thinkT: 0, skid: 0, clear: false, blocked: 0, lastHit: 0,
    };
    this.cars.push(c);
    return c;
  }
  removeCar(c: Car) {
    this.scene.remove(c.model.group);
    // araç başına üretilen materyaller serbest bırakılır (paylaşılan geometri ve beamMat değil)
    try { c.model.bodyMat.dispose(); c.model.head.dispose(); c.model.tail.dispose(); c.model.bar?.red.dispose(); c.model.bar?.blue.dispose(); } catch { /* */ }
    const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1);
    if (this.ms.car === c) this.ms.car = null;
  }

  /** Verilen noktayı bina çarpışma kutularının ve suyun dışındaki en yakın serbest noktaya taşır. */
  snapFree(x: number, z: number, r = 1.2): [number, number] {
    const blocked = (px: number, pz: number) => !inBounds(px, pz) || waterDepth(px, pz) > 0.05 || this.col.nearBoxes(px, pz, r + 1).some((b) => px > b.minX - r && px < b.maxX + r && pz > b.minZ - r && pz < b.maxZ + r);
    if (!blocked(x, z)) return [x, z];
    for (let rad = 2; rad <= 48; rad += 2) for (let a = 0; a < 16; a++) { const px = x + Math.cos((a / 16) * 6.2832) * rad, pz = z + Math.sin((a / 16) * 6.2832) * rad; if (!blocked(px, pz)) return [px, pz]; }
    return [x, z];
  }
  spawnPed(kind: Ped['kind'], x: number, z: number, o: { keep?: boolean; weapon?: number; yaw?: number; ambient?: boolean; name?: string } = {}): Ped {
    if (o.keep) [x, z] = this.snapFree(x, z);
    const female = kind === 'ally' || kind === 'hostage' || ((kind === 'civ' || kind === 'sunbather' || kind === 'swimmer') && Math.random() < 0.4);
    const SK = [0xf1c9a5, 0xd9a066, 0xa86b3c, 0x7a4a2a, 0x5a3825, 0xffdbac];
    let opts: Parameters<typeof makeHuman>[0];
    if (kind === 'gang') opts = { shirt: pick([0x8a1a22, 0x151515, 0x6a1a8a, 0x2a4a2a]), pants: 0x1a1a22, skin: pick(SK), hair: 0x111111, jacket: Math.random() < 0.5 ? pick([0x15151a, 0x3a1a1a, 0x1a2a3a]) : undefined, hat: Math.random() < 0.4 ? 'beanie' : 'none', shades: Math.random() < 0.35 };
    else if (kind === 'boss') opts = { shirt: 0xf2f2f2, pants: 0x0c0c10, skin: 0xd9a066, hair: 0x15110e, jacket: 0x0c0c10, shades: true };
    else if (kind === 'cop') opts = { shirt: 0x1c3a7a, pants: 0x111a33, skin: pick(SK), hair: 0x222222, hat: 'police', vest: true, shades: Math.random() < 0.4 };
    else if (kind === 'ally' || kind === 'hostage') opts = { shirt: 0xe0407a, pants: 0xf2f2f2, skin: 0xd9a066, hair: 0x1a0e08, female: true, jacket: kind === 'ally' ? 0x2a2a34 : undefined };
    else if (kind === 'doc') opts = { shirt: 0x3a9a8a, pants: 0x2a3a4a, skin: pick(SK), hair: 0x222222, jacket: 0xf4f6f8 };
    else if (kind === 'swimmer' || kind === 'sunbather') opts = { shirt: pick([0xe8505b, 0x3fa7d6, 0xf9c74f, 0xb5179e]), pants: pick([0x1a1a40, 0xe8505b, 0x2aa8c8, 0xf3722c]), skin: pick(SK), hair: pick([0x111111, 0x3a2412, 0xc9a14a]), bare: !female, skirt: false };
    else opts = {
      shirt: pick([0xe8505b, 0x3fa7d6, 0xf9c74f, 0x90be6d, 0xf3722c, 0xb5179e, 0xffffff, 0x277da1, 0xf2e9e4, 0xff8fab]),
      pants: pick([0x22223b, 0x4a4e69, 0x1d3557, 0xc9ada7, 0x6c757d, 0xe9c46a, 0xf4a261]),
      skin: pick(SK), hair: pick([0x111111, 0x3a2412, 0x6b4a2a, 0xc9a14a, 0x7a2a1a, 0x888888]), female,
      jacket: Math.random() < 0.28 ? pick([0x2a2f3a, 0x6a3a2a, 0x3a5a4a, 0xb0b4c0]) : undefined,
      hat: Math.random() < 0.22 ? pick(['cap', 'beanie'] as const) : 'none', hatColor: pick([0xc03030, 0x2a5aa8, 0x222222, 0xe8e0d0]),
      shades: Math.random() < 0.2, skirt: female && Math.random() < 0.35,
    };
    const SKINS = [0xf0c8a4, 0xd9a37e, 0xb97a50, 0x8a5a3a, 0x5e3a24, 0xe8b894], HAIRS = [0x15110e, 0x2a1c12, 0x4a3020, 0x8a6a3a, 0xc9a14a, 0x7a2a1a, 0x777777];
    const TINTS = [0xffffff, 0xffffff, 0xffd8d8, 0xd8e4ff, 0xdcffdc, 0xffeab8, 0xc8c8d8];
    let model: HumanModel;
    const qo = { skin: pick(SKINS), hair: pick(HAIRS), tint: pick(TINTS), scale: rand(0.91, 0.98) };
    if (glbReady()) {
      if (kind === 'ally' || kind === 'hostage' || kind === 'doc') model = makeHumanQ(kind === 'doc' ? 'w_Suit' : kind === 'ally' ? 'w_Casual' : 'w_Formal', { skin: kind === 'ally' ? 0xe0b08c : 0xd9a37e, hair: kind === 'ally' ? 0x3a1a10 : 0x2a1c12, tint: kind === 'doc' ? 0xf4f4f4 : undefined, scale: 0.96 });
      else if (kind === 'cop') model = makeHumanQ('m_Swat', { skin: qo.skin, hair: qo.hair, tint: 0x6c86c8, scale: 0.96 });
      else if (kind === 'boss') model = makeHumanQ('m_Suit', { skin: 0xd9a37e, hair: 0x15110e, tint: 0x3a3a44, scale: 1.04 });
      else if (kind === 'gang') model = makeHumanQ(pick(['m_Punk', 'm_Casual', 'm_Worker']), { ...qo, tint: pick([0xc05a5a, 0x555560, 0x8a6aaa, 0x6a8a6a, 0x303036]), scale: rand(0.94, 1.0) });
      else if (female) model = makeHumanQ(pick(['w_Casual', 'w_Formal', 'w_Worker', 'w_Suit', 'w_Punk']), { ...qo, scale: rand(0.9, 0.96) });
      else if (kind === 'sunbather' || kind === 'swimmer') model = makeHumanQ('m_Beach', qo);
      else model = makeHumanQ(pick(['m_Casual', 'm_Casual2', 'm_Suit', 'm_Beach', 'm_Worker']), qo);
    } else model = makeHuman({ ...opts, female });
    if (kind === 'boss' && !model.anim) model.group.scale.setScalar(1.06);
    this.scene.add(model.group);
    const maxHp = kind === 'civ' || kind === 'swimmer' || kind === 'sunbather' ? 60 : kind === 'ally' || kind === 'doc' || kind === 'hostage' ? 9999 : kind === 'boss' ? 700 : 100;
    const ambientCop = kind === 'cop' && !!o.ambient;
    const startState: Ped['state'] = kind === 'civ' || ambientCop ? 'walk' : kind === 'cop' ? 'attack' : kind === 'swimmer' ? 'swim' : kind === 'sunbather' ? 'lie' : kind === 'hostage' ? 'cower' : 'idle';
    const p: Ped = {
      id: this.nextId++, kind, model, x, y: groundHeight(x, z), z, yaw: o.yaw ?? Math.random() * 6.28, vx: 0, vz: 0, vy: 0, hp: maxHp, maxHp,
      state: startState, tu: 0, tv: 0, pu: 0, pv: 0, fear: 0, thx: 0, thz: 0,
      shootCd: rand(0.5, 1.5), keep: !!o.keep, phase: Math.random() * 10, deadT: 0, hostile: kind === 'gang' || kind === 'boss' || (kind === 'cop' && !ambientCop), speedMul: rand(0.8, 1.25),
      weapon: o.weapon ?? 1, dmg: kind === 'cop' ? 6 : kind === 'boss' ? 9 : 7, strafe: Math.random() < 0.5 ? -1 : 1, strafeT: 1, fallT: 0, losT: 0, los: false, tough: false, dropped: false, aimPitch: 0,
      homeX: x, homeZ: z, lkx: x, lkz: z, reactT: 0, stateT: rand(0, 3), role: kind === 'boss' ? 1 : Math.floor(Math.random() * 3),
      coverX: x, coverZ: z, hasCover: false, coverT: 0, peekT: 0, burst: 0,
      stuckT: 0, avoidT: 0, avoidDir: 1, lastX: x, lastZ: z, checkT: Math.random(),
      callT: 0, witness: false, name: o.name, warned: false, waveId: 0,
      wpx: x, wpz: z, wpT: 0, riding: false, follow: false, decided: false, barkT: 0, dodgeT: Math.random(),
    };
    if (kind === 'civ' || ambientCop) { p.tu = nearestSide(x); p.tv = nearestSide(z); p.pu = p.tu; p.pv = p.tv; pickPedNext(p); }
    this.peds.push(p);
    return p;
  }
  removePed(p: Ped) {
    this.scene.remove(p.model.group);
    const i = this.peds.indexOf(p); if (i >= 0) this.peds.splice(i, 1);
  }

  spawnPickup(kind: Pickup['kind'], x: number, z: number, value: number, keep = false, weapon?: number) {
    const g = new THREE.Group();
    const colors: Record<string, THREE.Color> = {
      cash: new THREE.Color(0.3, 2, 0.5), health: new THREE.Color(2, 0.3, 0.4), armor: new THREE.Color(0.3, 0.8, 2.2), ammo: new THREE.Color(2, 1.5, 0.3),
      weapon: new THREE.Color(1.8, 1.8, 2), bag: new THREE.Color(2.6, 1.9, 0.2), case: new THREE.Color(2.6, 1.9, 0.2), package: new THREE.Color(0.2, 1.8, 2.4),
    };
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTexture(), color: colors[kind], transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    glow.scale.set(2.2, 2.2, 1); glow.position.y = 0.2;
    g.add(glow);
    const std = (c: number, m = 0.4) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.5, metalness: m });
    let m: THREE.Object3D;
    if (kind === 'cash') m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 0.28), std(0x3cb371, 0));
    else if (kind === 'health') { const a = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), std(0xf4f4f4, 0)); const b = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.14), std(0xd22030, 0)); const c = b.clone(); c.rotation.z = Math.PI / 2; a.add(b, c); m = a; }
    else if (kind === 'armor') m = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.2, 0.5, 6), std(0x2a6ad0, 0.5));
    else if (kind === 'ammo') m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.34), std(0x4a5a30, 0.2));
    else if (kind === 'weapon') { const gun = makeGun(weapon || 1); gun.visible = true; gun.scale.setScalar(1.8); gun.rotation.y = 0; m = gun; }
    else if (kind === 'bag') { m = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 10), std(0xe8b020, 0.3)); (m as THREE.Mesh).scale.y = 0.8; }
    else if (kind === 'package') m = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), std(0x38e8ff, 0.5));
    else m = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.4, 0.15), std(0x9aa0a8, 0.8));
    m.castShadow = true;
    g.add(m);
    if (kind === 'bag' || kind === 'case') {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 40, 10, 1, true), new THREE.MeshBasicMaterial({ color: colors[kind], transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      b.position.y = 20; g.add(b);
    }
    g.position.set(x, groundHeight(x, z) + 0.8, z);
    this.scene.add(g);
    this.pickups.push({ kind, x, z, value, weapon, mesh: m, t: Math.random() * 6, keep, life: keep ? 1e9 : 90 });
    (this.pickups[this.pickups.length - 1] as Pickup & { group: THREE.Group }).group = g;
  }
  private removePickup(p: Pickup) {
    const g = (p as Pickup & { group?: THREE.Group }).group;
    if (g) { this.scene.remove(g); disposeTree(g, p.kind !== 'weapon'); }
    const i = this.pickups.indexOf(p); if (i >= 0) this.pickups.splice(i, 1);
  }

  spotById(id: string) { return this.spots.find((q) => q.id === id) ?? null; }
  private initWorldEntities() {
    this.spots = [
      ...this.world.spots,
      { id: 'save', x: LOC.motelSave[0], z: LOC.motelSave[1], r: 3, label: 'Motel Palmiye · Kaydet & Dinlen', color: '#38e8ff', icon: '⌂' },
      { id: 'courier', x: 10, z: -50, r: 2.8, label: 'Kurye İşi', color: '#ffd23f', icon: '▣' },
      { id: 'race', x: -10, z: 110, r: 2.8, label: 'Sokak Yarışı', color: '#ff3fa4', icon: '⚑' },
      { id: 'vigilante', x: -170, z: -10, r: 2.8, label: 'Mahalle Temizliği', color: '#ff5050', icon: '✖' },
    ];
    this.interior = new Interior(this); this.cafe = new Cafe(this); this.venues = new Venues(this);
    this.spots.push({ id: 'home', x: LOC.safe[0] + 6, z: LOC.safe[1], r: 2.6, label: 'Evin · içeri gir', color: '#ffd9a0', icon: '⌂' });
    for (const sp of this.spots) {
      const col = new THREE.Color(sp.color).multiplyScalar(2.2);
      const g = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.RingGeometry(sp.r - 0.35, sp.r, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, toneMapped: false, depthWrite: false, side: THREE.DoubleSide }));
      ring.position.y = 0.35;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(sp.r * 0.8, sp.r * 0.8, 14, 20, 1, true), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, fog: false }));
      beam.position.y = 7;
      if (['bowl', 'hoop', 'dart', 'exit'].includes(sp.id) || sp.id.includes('_')) beam.visible = false;
      g.add(ring, beam); g.position.set(sp.x, 0.15, sp.z);
      this.scene.add(g); this.spotMeshes.push(g);
    }
    for (let i = 0; i < Math.min(16, this.gfx.traffic); i++) this.spawnTraffic(60, 300);
    for (let i = 0; i < Math.min(24, this.gfx.peds); i++) this.spawnAmbientPed(30, 200);
    for (let i = 0; i < 2; i++) this.spawnAmbientCop(60, 200);
    const hp: [number, number][] = [[-10, 10], [150, 10], [-250, -150], [250, 250], [-90, 150], [90, -230], [250, -90]];
    hp.forEach(([x, z], i) => this.spawnPickup(i % 3 === 0 ? 'armor' : 'health', x, z, 0, true));
    [[-30, 40, 3], [-362, 140, 4], [30, 250, 2]].forEach(([x, z, w]) => this.spawnPickup('weapon', x, z, w === 3 ? 24 : w === 4 ? 5 : 90, true, w));
    [[-100, -250], [180, 90], [-300, 90], [120, 300]].forEach(([x, z]) => this.spawnPickup('ammo', x, z, 0, true));
    // gizli paketler (24 adet)
    const rnd = mulberry32(4242);
    this.pkgPos = [];
    for (let i = 0; i < 16; i++) this.pkgPos.push([sideX(Math.floor(rnd() * 18)), sideX(Math.floor(rnd() * 18))]);
    for (let i = 0; i < 5; i++) this.pkgPos.push([-380 + rnd() * 30, -240 + rnd() * 480]);
    for (let i = 0; i < 3; i++) this.pkgPos.push([-474 + rnd() * 40, -100]);
    this.pkgPos.forEach(([x, z], i) => { if (!this.packagesFound.has(i)) this.spawnPickup('package', x, z, i, true); });
    // hizmet binaları çevresi
    const hs = this.spotById('hospital'), ps = this.spotById('police');
    if (hs) {
      this.spawnPed('doc', hs.x + 4.8, hs.z - 1.5, { keep: true, yaw: 0, name: 'Doktor' });
      this.spawnCar('ambulance', 0xf4f6f8, hs.x - 15, hs.z - 3, 0, 'none', 'idle', true);
      this.spawnCar('ambulance', 0xf4f6f8, hs.x + 15, hs.z - 3, 0, 'none', 'idle', true);
    }
    if (ps) { this.spawnCar('police', 0x15151a, ps.x - 15, ps.z - 3, 0, 'none', 'idle', true); this.spawnCar('police', 0x15151a, ps.x + 15, ps.z - 3, 0, 'none', 'idle', true); }
    // iskele tekneleri
    this.spawnCar('boat', 0xf4f6fa, -455, -89, -Math.PI / 2, 'none', 'idle', true);
    this.spawnCar('boat', 0xd22030, -455, -111, -Math.PI / 2, 'none', 'idle', true);
    // motosikletler: merkez yol ve sahil kenarında park halinde
    this.spawnCar('moto', 0xff3fa4, 7.5, 24, Math.PI / 2, 'none', 'idle', true);
    this.spawnCar('moto', 0x38e8ff, 7.5, 34, Math.PI / 2, 'none', 'idle', true);
    this.spawnCar('moto', 0xffd23f, -8.5, 62, -Math.PI / 2, 'none', 'idle', true);
    // plaj yaşamı
    for (let i = 0; i < 8; i++) { const z = -250 + rnd() * 330 + (rnd() < 0.5 ? 0 : 0); this.spawnPed('sunbather', -374 + rnd() * 18, i % 2 ? z : z + 170, { keep: true }); }
    for (let i = 0; i < 6; i++) this.spawnPed('swimmer', -412 + rnd() * 4, -200 + rnd() * 400, { keep: true });
  }
  private pkgPos: [number, number][] = [];
  private splashT = 0;
  spawnAmbientCop(minD = 70, maxD = 180) {
    for (let i = 0; i < 20; i++) {
      const u = Math.floor(Math.random() * 18), v = Math.floor(Math.random() * 18);
      const x = sideX(u), z = sideX(v), d = Math.hypot(x - this.pl.x, z - this.pl.z);
      if (d < minD || d > maxD) continue;
      return this.spawnPed('cop', x, z, { ambient: true });
    }
    return null;
  }

  private roadPoint(minD: number, maxD: number) {
    const px = this.pl.x, pz = this.pl.z;
    for (let tries = 0; tries < 14; tries++) {
      const horiz = Math.random() < 0.5, k = Math.floor(Math.random() * 9), a = Math.floor(Math.random() * 8);
      const fwd = Math.random() < 0.5;
      let a0 = horiz ? a : k, b0 = horiz ? k : a, a1 = horiz ? a + 1 : k, b1 = horiz ? k : a + 1;
      if (!fwd) { [a0, a1] = [a1, a0]; [b0, b1] = [b1, b0]; }
      const t = rand(0.15, 0.85);
      const x0 = roadC(a0), z0 = roadC(b0), x1 = roadC(a1), z1 = roadC(b1);
      const dx = Math.sign(x1 - x0), dz = Math.sign(z1 - z0);
      const x = x0 + (x1 - x0) * t + -dz * 4, z = z0 + (z1 - z0) * t + dx * 4;
      const d = Math.hypot(x - px, z - pz);
      if (d < minD || d > maxD) continue;
      if (this.cars.some((c) => Math.hypot(c.x - x, c.z - z) < 9)) continue;
      return { x, z, yaw: Math.atan2(dx, dz), a0, b0, a1, b1, dx, dz };
    }
    return null;
  }
  spawnTraffic(minD = 110, maxD = 260) {
    const r = this.roadPoint(minD, maxD);
    if (!r) return null;
    const roll = Math.random();
    const type: CarType = roll < 0.4 ? 'sedan' : roll < 0.6 ? 'suv' : roll < 0.72 ? 'taxi' : roll < 0.8 ? 'van' : roll < 0.9 ? 'sport' : 'police';
    const color = type === 'taxi' ? 0xf0b020 : type === 'police' ? 0x15151a : pick(CAR_COLORS);
    if (Math.random() < 0.2 && type !== 'police') { // park halindeki araç (sağ şeritin dışında)
      const c = this.spawnCar(type, color, r.x - r.dz * 2.7, r.z + r.dx * 2.7, r.yaw, 'none', 'idle');
      return c;
    }
    const c = this.spawnCar(type, color, r.x, r.z, r.yaw, 'ai', 'traffic');
    c.prevA = r.a0; c.prevB = r.b0; c.nodeA = r.a1; c.nodeB = r.b1;
    const sp = rand(5, 10); c.vx = Math.sin(r.yaw) * sp; c.vz = Math.cos(r.yaw) * sp;
    return c;
  }
  spawnAmbientPed(minD = 55, maxD = 150) {
    for (let i = 0; i < 20; i++) {
      const u = Math.floor(Math.random() * 18), v = Math.floor(Math.random() * 18);
      const x = sideX(u), z = sideX(v), d = Math.hypot(x - this.pl.x, z - this.pl.z);
      if (d < minD || d > maxD) continue;
      const p = this.spawnPed('civ', x, z);
      if (p) {
        const r = () => Math.floor(Math.random() * 18);
        p.sched = { homeU: r(), homeV: r(), workU: r(), workV: r(), lunch: Math.random() < 0.55, night: Math.random() < 0.3 };
      }
      return p;
    }
    return null;
  }

  // ---------------------------------------------------------------- ana döngü
  private frame(dt: number) {
    // Açılış perdesi her şeyden önce azalır: karede hata olsa bile siyah perde kalıcı olamaz.
    this.introT = Math.max(0, this.introT - dt);
    this.renderer.info.reset();
    // gölge haritası her 3. karede bir güncellenir (çağrı/üçgen üçte bire iner)
    this.shadowFrame = (this.shadowFrame + 1) % 3;
    if (this.shadowFrame === 0) this.renderer.shadowMap.needsUpdate = true;
    this.perfTick(dt);
    this.clockT += dt;
    if (this.mode === 'playing' && !this.paused) {
      this.acc += dt * this.slow;
      let n = 0;
      const t0 = performance.now();
      while (this.acc >= 1 / 60 && n < 4) { this.update(1 / 60); this.acc -= 1 / 60; n++; }
      if (n === 4) this.acc = 0;
      this.updAcc += performance.now() - t0; this.updN += n;
    } else if (this.mode === 'menu') {
      this.time += dt;
      this.hour += dt / 400; this.hourT += dt;
      if (this.hourT > 0.3) { this.hourT = 0; this.world.setHour(this.hour); this.world.updateEnv(); }
      for (const c of this.cars) stepCar(this, c, dt);
      for (const p of [...this.peds]) stepPed(this, p, dt);
    }
    if (!this.paused) {
      this.fx.update(dt * this.slow); this.tracers.update(dt);
    }
    this.updateCamera(dt);
    this.updateLights(dt);
    this.updateBeams();
    this.world.update(dt, this.clockT, this.camera, this.worldTarget.set(this.pl.x, 0, this.pl.z));
    // post
    this.weather.update(dt);
    this.grade.uniforms.time.value = this.clockT;
    this.grade.uniforms.speed.value = damp(this.grade.uniforms.speed.value, this.speedFx(), 4, dt);
    this.grade.uniforms.hurt.value = this.hurt;
    this.grade.uniforms.dead.value = damp(this.grade.uniforms.dead.value, this.pl.dead ? 1 : 0, 3, dt);
    this.bloom.strength = 0.26 + this.world.night * 0.2;
    { const f = this.scene.fog as THREE.Fog, inside = !!(this.interior?.inside || this.cafe?.inside || this.venues?.inside); if (inside !== this.wasInside) { this.wasInside = inside; if (!inside) this.applyGfx(); } if (inside) { f.near = 900; f.far = 5000; } else { f.near = 60; } }
    try {
      if (this.composerOk) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    } catch (e) {
      if (this.composerOk) { this.composerOk = false; this.renderer.render(this.scene, this.camera); } else throw e;
    }
    this.hudT += dt;
    if (this.hudT > 0.09) { this.hudT = 0; this.emitHud(); }
    this.updateGps(dt);
    this.mmT += dt;
    if (this.mode === 'playing' && this.mmT > 0.12) { this.mmT = 0; this.drawMinimap(); }
  }
  private mmT = 0;
  private wasInside = false;
  private resizeT = 0;
  clockT = 0;

  private speedFx() {
    if (!this.inCar || this.paused) return 0;
    const v = Math.hypot(this.inCar.vx, this.inCar.vz);
    return clamp((v - 28) / 30, 0, 1);
  }

  private update(dt: number) {
    this.time += dt;
    const pl = this.pl;
    this.hour += dt / 90 * this.opts.dayRate;
    this.hourT += dt;
    if (this.hourT > 0.25) { this.hourT = 0; this.world.setHour(this.hour); this.world.updateEnv(); }
    this.hitT = Math.max(0, this.hitT - dt); this.hurt = Math.max(0, this.hurt - dt * 0.9); this.flashT = Math.max(0, this.flashT - dt);
    if (!this.opts.shake) this.shake = 0;
    this.shake = Math.max(0, this.shake - dt * 2.2); this.camKick = damp(this.camKick, 0, 9, dt);
    this.mouseIdle += dt;
    for (const t of this.toasts) t.t -= dt;
    this.toasts = this.toasts.filter((t) => t.t > 0);
    if (this.banner) { this.banner.t -= dt; if (this.banner.t <= 0) this.banner = null; }
    this.world.signalT = this.time;
    // trafik ışığı değişimi: yakındaki kavşakta röle tıkırtısı (konumlu ses)
    {
      const lt = lightState('z', this.time) + lightState('x', this.time);
      if (lt !== this.tlPrev) {
        this.tlPrev = lt;
        const px = this.pl.x, pz = this.pl.z;
        const nx = Math.round(px / P) * P, nz = Math.round(pz / P) * P;
        const ax = nx + 11 * (px >= nx ? 1 : -1), az = nz + 11 * (pz >= nz ? 1 : -1);
        if (Math.hypot(ax - px, az - pz) < 42) this.audio.relay({ x: ax, y: 6.7, z: az });
      }
    }
    this.incidents.update(dt);
    this.cityEvents.update(dt);
    this.fires.update(dt);
    this.animals.update(dt);
    this.ambience.update(dt);
    this.cafe.update(dt); this.venues.update(dt); this.updateDisc(dt);
    this.interior.update(dt);
    if (this.autoReloadT > 0) { this.autoReloadT -= dt; if (this.autoReloadT <= 0) this.reload(); }
    this.updateDialog(dt);
    this.updateMissions(dt);
    this.updateSide(dt);
    this.updateArrest(dt);

    // klavye ok tuşlarıyla kamera
    const k = this.keys;
    if (!this.frozen) {
      if (!this.pointerLocked && !this.paused && !this.isTouch) {
        const dz = 0.35;
        if (Math.abs(this.mxn) > dz) { this.camYaw -= Math.sign(this.mxn) * (Math.abs(this.mxn) - dz) / (1 - dz) * 2.4 * dt; this.mouseIdle = 0; }
        if (Math.abs(this.myn) > 0.5) this.camPitch = clamp(this.camPitch - Math.sign(this.myn) * (Math.abs(this.myn) - 0.5) * 1.6 * dt, -1.15, 1.1);
      }
      if (k.has('ArrowLeft')) this.camYaw += 2 * dt;
      if (k.has('ArrowRight')) this.camYaw -= 2 * dt;
      if (k.has('ArrowUp')) this.camPitch = clamp(this.camPitch + 1.2 * dt, -1.15, 1.1);
      if (k.has('ArrowDown')) this.camPitch = clamp(this.camPitch - 1.2 * dt, -1.15, 1.1);
    }
    pl.fireCd = Math.max(0, pl.fireCd - dt);
    pl.fireT += dt;
    if (pl.reloadT > 0) { pl.reloadT -= dt; if (pl.reloadT <= 0) this.finishReload(); }
    for (const c of this.cars) if (c.lastHit > 0) c.lastHit -= dt;
    if (this.bustedT > 0) this.bustedT -= dt;
    if (this.downT > 0) this.downT = Math.max(0, this.downT - dt);

    if (this.inCar) this.driveInput(dt); else this.updatePlayerFoot(dt);
    if (this.mouse.has(0) && !this.frozen && !this.inCar && !pl.dead) {
      if (WEAPONS[pl.weapon].auto || this.fireEdge) this.firePlayer();
    }
    this.fireEdge = false;

    // araçlar
    for (const c of this.cars) stepCar(this, c, dt);
    // motosiklet virajda yatar (gövde eğimi hıza bağlı)
    for (const c of this.cars) if (c.type === 'moto') c.model.body.rotation.z = -c.steerCur * Math.min(0.42, Math.hypot(c.vx, c.vz) * 0.02);
    // derin suya giren araç yüzemez: yavaşlar, sonra batar (tekneler hariç)
    for (const c of this.cars) {
      if (c.type === 'boat' || c.dead) continue;
      const wd = waterDepth(c.x, c.z);
      if (wd > 0.3) {
        c.vx *= 0.9; c.vz *= 0.9;
        if (wd > 1.0) { c.burn += dt; if (c.burn > 2.5) this.damageCar(c, 9999, false); }
      }
    }
    for (let i = 0; i < this.cars.length; i++) for (let j = i + 1; j < this.cars.length; j++) carVsCar(this, this.cars[i], this.cars[j]);
    this.carInteractions(dt);
    this.carSolids();
    // kopya: NPC rutini (peds.ts) bir pedi listeden çıkarabilir; canlı diziyi değiştirmek sıradakini atlatırdı
    for (const p of [...this.peds]) stepPed(this, p, dt);
    this.updateProps(dt);
    this.updatePickups(dt);
    this.updateRockets(dt);
    this.updatePolice(dt);
    this.updateSpawns(dt);

    // hedef bilgisi
    if (this.inCar) { this.targetPos.x = this.inCar.x; this.targetPos.z = this.inCar.z; this.targetVel.x = this.inCar.vx; this.targetVel.z = this.inCar.vz; }
    else { this.targetPos.x = pl.x; this.targetPos.z = pl.z; this.targetVel.x = pl.vx; this.targetVel.z = pl.vz; }

    this.updateAudio(dt);
    // alan adı
    const an = areaName(pl.x, pl.z);
    if (an !== this.lastArea) { this.lastArea = an; this.areaKey++; }
  }

  // ---------------------------------------------------------------- oyuncu (yaya)
  private updatePlayerFoot(dt: number) {
    const pl = this.pl, k = this.keys;
    const frozen = this.frozen || pl.dead;
    let fw = 0, st = 0;
    if (!frozen) { fw = (k.has('KeyW') ? 1 : 0) - (k.has('KeyS') ? 1 : 0); st = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0); }
    const cy = this.camYaw;
    let mx = Math.sin(cy) * fw - Math.cos(cy) * st, mz = Math.cos(cy) * fw + Math.sin(cy) * st;
    const ml = Math.hypot(mx, mz);
    if (ml > 1) { mx /= ml; mz /= ml; }
    const depth = waterDepth(pl.x, pl.z);
    this.swimming = depth > 1.0 && !pl.dead;
    const wading = depth > 0.3 && !this.swimming;
    pl.aiming = !frozen && this.mouse.has(2) && pl.weapon !== 0 && !this.swimming;
    const sprint = (k.has('ShiftLeft') || k.has('ShiftRight')) && !pl.aiming && pl.fireT > 0.8;
    let speed = pl.aiming ? 2.8 : sprint ? 7.6 : 4.2;
    speed *= 1 + this.fitness * 0.04;
    if (this.swimming) speed = sprint ? 4.6 : 2.9; else if (wading) speed *= 0.72;
    if (ml > 0.01) { pl.vx = damp(pl.vx, mx * speed, 10, dt); pl.vz = damp(pl.vz, mz * speed, 10, dt); }
    else { pl.vx = damp(pl.vx, 0, 12, dt); pl.vz = damp(pl.vz, 0, 12, dt); }
    const ox = pl.x, oz = pl.z;
    pl.x += pl.vx * dt; pl.z += pl.vz * dt;
    const pt = { x: pl.x, z: pl.z }; const hit = { nx: 0, nz: 0, pen: 0 };
    if (resolveCircle(this.col, pt, 0.4, hit)) { pl.x = pt.x; pl.z = pt.z; }
    for (const c of this.cars) {
      if (Math.abs(c.x - pl.x) > 5 || Math.abs(c.z - pl.z) > 5 || c.type === 'boat') continue;
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
      for (const o of circlesOf(c)) {
        const cx = c.x + fx * o, cz = c.z + fz * o, dx = pl.x - cx, dz = pl.z - cz, d = Math.hypot(dx, dz), rr = c.halfW + 0.35;
        if (d < rr && d > 0.001 && pl.y < c.y + 1.0) { pl.x = cx + (dx / d) * rr; pl.z = cz + (dz / d) * rr; }
      }
    }
    if (!inBounds(pl.x, pl.z)) {
      pl.x = ox; pl.z = oz;
      if (this.time - this.lastWarn > 4) { this.lastWarn = this.time; this.toast('Çok derin, daha ileri yüzemezsin'); }
    }
    // dikey
    const gh = this.swimming ? WATER_Y - 0.22 : groundHeight(pl.x, pl.z);
    if (this.swimming) { pl.y = damp(pl.y, gh, 8, dt); pl.vy = 0; }
    else {
      if (!frozen && k.has('Space') && pl.y <= gh + 0.05 && pl.vy <= 0) pl.vy = 5.4;
      if (pl.vy > 0.5 && this.prevVy <= 0.5 && this.jumpLog.length < 40) this.jumpLog.push({ t: +this.time.toFixed(1), src: k.has('Space') ? 'tus' : 'dis-kuvvet', x: Math.round(pl.x), z: Math.round(pl.z), vy: +pl.vy.toFixed(1) });
      this.prevVy = pl.vy;
      pl.vy -= 16 * dt; pl.y += pl.vy * dt;
      if (pl.y <= gh) { pl.y = gh; pl.vy = 0; }
    }
    // yön
    const sp = Math.hypot(pl.vx, pl.vz);
    if (pl.aiming || pl.fireT < 0.8) pl.yaw += angleDiff(pl.yaw, cy) * Math.min(1, 14 * dt);
    else if (ml > 0.1) pl.yaw += angleDiff(pl.yaw, Math.atan2(mx, mz)) * Math.min(1, 12 * dt);
    if (sp > 1 && pl.y <= gh + 0.05 && !frozen && !this.swimming) {
      pl.footT += dt * sp;
      if (pl.footT > 2.0) { pl.footT = 0; this.audio.footstep(sp > 6, pl.x < -338 ? 'sand' : 'stone'); }
    }
    if ((this.swimming || wading) && sp > 0.8) {
      this.splashT -= dt;
      if (this.splashT <= 0) { this.splashT = 0.22; this.fx.smokePuff(pl.x, WATER_Y + 0.05, pl.z, 0, 0.4, 0, 0.55, 0.7, 0xe8f4ff, 0.5); }
    }
    this.animatePlayer(dt, sp);
  }

  private animatePlayer(dt: number, sp: number) {
    const pl = this.pl, m = pl.model;
    pl.phase += dt * (3 + sp * 1.5);
    m.group.visible = (!this.inCar || this.inCar.type === 'moto') && this.camMode !== 3;   // birinci şahısta gövde kapalı
    if (this.inCar?.type === 'moto' && !pl.dead) {
      // Motosiklet sürüş pozu: gövde öne eğik, bacaklar bükük, kollar gidonda; virajda yatma.
      const c = this.inCar;
      m.rig.rotation.x = 0.16; m.rig.position.y = 0.04; m.rig.position.z = 0.02;
      m.legL.rotation.x = -1.2; m.legR.rotation.x = -1.2;
      m.legL.rotation.z = 0.2; m.legR.rotation.z = -0.2;
      m.armL.rotation.x = -1.3; m.armR.rotation.x = -1.3;
      m.armL.rotation.z = -0.22; m.armR.rotation.z = 0.22;
      m.guns.forEach((g) => (g.visible = false));
      m.group.position.set(c.x, c.y + 0.05, c.z);
      m.group.rotation.set(0, c.yaw, -c.steerCur * Math.min(0.42, Math.hypot(c.vx, c.vz) * 0.02));
      if (m.anim) { m.anim.pose = 'sit'; m.anim.play('idle', 1); m.anim.update(dt); }
      return;
    }
    if (this.swimming && !pl.dead) {
      const s2 = Math.sin(pl.phase * 1.3);
      m.rig.rotation.x = 1.3; m.rig.position.y = 0; m.rig.position.z = 0;
      m.legL.rotation.x = s2 * 0.4; m.legR.rotation.x = -s2 * 0.4;
      m.armL.rotation.x = -2.4 + s2 * 0.9 * Math.min(1, sp); m.armR.rotation.x = -2.4 - s2 * 0.9 * Math.min(1, sp);
      m.guns.forEach((g) => (g.visible = false));
      m.group.position.set(pl.x, pl.y, pl.z); m.group.rotation.y = pl.yaw;
      return;
    }
    if (pl.dead) {
      pl.deadT += dt;
      const f = Math.min(1, pl.deadT * 2.2);
      m.rig.rotation.x = -Math.PI / 2 * f; m.rig.position.y = 0.2 * f; m.rig.position.z = -0.25 * f;
    } else if (this.downT > 0) {
      // yere düşme (ragdoll benzeri): hızlı düş, kollar açık, sonunda doğrul
      const el = this.downMax - this.downT, f = Math.min(1, el * 5, this.downT * 2.2);
      m.rig.rotation.x = -Math.PI / 2 * 0.96 * f; m.rig.position.y = 0.16 * f; m.rig.position.z = -0.22 * f;
      m.armL.rotation.x = -0.4 * f; m.armR.rotation.x = -0.4 * f; m.armL.rotation.z = 0.9 * f; m.armR.rotation.z = -0.9 * f;
      m.legL.rotation.x = -0.5 * f; m.legR.rotation.x = 0.1 * f;
      m.guns.forEach((g) => (g.visible = false));
      m.group.position.set(pl.x, pl.y, pl.z); m.group.rotation.y = pl.yaw; return;
    } else {
      m.armL.rotation.z = 0; m.armR.rotation.z = 0;
      m.rig.rotation.x = 0; m.rig.position.y = 0; m.rig.position.z = 0;
      const sw = Math.sin(pl.phase) * clamp(sp * 0.17, 0, 0.95);
      m.legL.rotation.x = sw; m.legR.rotation.x = -sw;
      const w = pl.weapon;
      const armed = w !== 0 && (pl.aiming || pl.fireT < 1.2);
      m.guns.forEach((g, i) => (g.visible = i === w && w !== 0 && !this.inCar));
      if (armed) {
        m.armR.rotation.x = -Math.PI / 2 - this.camPitch * 0.9 + (this.flashT > 0 ? 0.12 : 0); m.armR.rotation.z = 0;
        m.armL.rotation.x = -Math.PI / 2.3 - this.camPitch * 0.7; m.armL.rotation.z = 0.3;
      } else if (w !== 0) {
        m.armR.rotation.x = -0.5; m.armR.rotation.z = 0; m.armL.rotation.x = -sw * 0.8; m.armL.rotation.z = 0;
      } else {
        m.armL.rotation.x = -sw * 0.9; m.armL.rotation.z = 0;
        m.armR.rotation.x = pl.punchT > 0 ? -Math.PI / 2 : sw * 0.9; m.armR.rotation.z = 0;
      }
      pl.punchT = Math.max(0, pl.punchT - dt);
    }
    m.group.position.set(pl.x, pl.y, pl.z); m.group.rotation.y = pl.yaw;
    if (m.anim && !pl.dead) {
      const a = m.anim, w = pl.weapon;
      const armedPose = w !== 0 && (pl.aiming || pl.fireT < 1.2) && !this.swimming;
      if (this.swimming) a.play('walk', 1.5); else if (sp > 5.2) a.play('run', clamp(sp / 5.2, 0.8, 1.5)); else if (sp > 0.3) a.play('walk', clamp(sp / 1.6, 0.6, 2)); else a.play('idle', 1);
      a.pose = armedPose ? 'aim' : 'none'; a.pitch = this.camPitch * 0.9;
      a.air = !this.swimming && pl.y > groundHeight(pl.x, pl.z) + 0.2;
      a.update(dt);
    }
  }

  // ---------------------------------------------------------------- araç sürüşü
  private driveInput(dt: number) {
    const c = this.inCar!, k = this.keys, pl = this.pl;
    const frozen = this.frozen || pl.dead;
    const autoG = this.isTouch && this.opts.autoGas && !this.touchBrake;
    const w = !frozen && (k.has('KeyW') || this.touchGas || autoG), s = !frozen && (k.has('KeyS') || this.touchBrake);
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const vF = c.vx * fx + c.vz * fz;
    c.throttle = (w ? 1 : 0) - (s ? 1 : 0); c.brake = 0;
    if (s && vF > 1.5) { c.throttle = 0; c.brake = 1; }
    if (frozen && !pl.dead) { c.brake = 0.6; c.throttle = 0; }
    c.hand = !frozen && k.has('Space');
    let tgt = frozen ? 0 : this.touchSteer !== null ? this.touchSteer : (this.isTouch && this.opts.tilt) ? this.tiltV : (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    if (this.isTouch && this.opts.assist) tgt *= 1 / (1 + Math.max(0, vF) / 28); // hız arttıkça direksiyon duyarlılığı azalır
    this.steerIn = damp(this.steerIn, tgt, tgt === 0 ? 10 : (this.touchSteer !== null ? 14 : 6), dt);
    c.steer = this.steerIn;
    c.mode = 'idle';
    pl.x = c.x; pl.y = c.y; pl.z = c.z; pl.vx = c.vx; pl.vz = c.vz; pl.yaw = c.yaw;
    pl.model.group.visible = false;
    pl.aiming = false;
  }

  nearSpot(): Spot | null {
    const pl = this.pl;
    for (const sp of this.spots) {
      if (Math.hypot(pl.x - sp.x, pl.z - sp.z) > sp.r + 1.2) continue;
      if (sp.id === 'garage' ? !this.inCar : !!this.inCar) continue;
      return sp;
    }
    return null;
  }
  interact() {
    if (this.pl.dead || this.bustedT > 0) return;
    if (this.interior?.busy) { this.interior.press(); return; }
    const sp = this.nearSpot();
    if (this.inCar) { if (sp) { this.useSpot(sp); return; } this.exitCar(); return; }
    let best: Car | null = null, bd = 4.6;
    for (const c of this.cars) {
      if (c.dead) continue;
      const d = Math.hypot(c.x - this.pl.x, c.z - this.pl.z) - c.halfLen * 0.5;
      if (d < bd) { bd = d; best = c; }
    }
    if (best && (!sp || bd < 3.2)) { this.enterCar(best); return; }
    if (sp) { this.useSpot(sp); return; }
    this.animals.petNearest();
  }
  private useSpot(sp: Spot) {
    if (this.cafe.use(sp.id) || this.venues.use(sp.id)) return;
    if (sp.id === 'arcade') { this.interior.enter(); return; }
    if (sp.id === 'exit') { this.interior.exit(); return; }
    if (sp.id === 'bowl' || sp.id === 'hoop' || sp.id === 'dart') { this.interior.start(sp.id); return; }
    if (sp.id === 'courier' || sp.id === 'race' || sp.id === 'vigilante') { this.startSide(sp.id); return; }
    this.openShop(sp.id);
  }

  // ---------------------------------------------------------------- dükkânlar
  openShop(kind: string) {
    this.shop = { kind, state: this.buildShop(kind) };
    this.paused = true;
    try { document.exitPointerLock(); } catch { /* */ }
    this.audio.setEngine(0, 0, false);
    this.hud.mode = 'paused';
    this.emitHud(true);
  }
  closeShop() {
    this.shop = null; this.paused = false; this.requestLock();
    this.hud.mode = 'playing'; this.emitHud(true);
  }
  shopBuyIndex(i: number) { const it = this.shop?.state.items[i]; if (it) this.shopBuy(it.id); }
  private buildShop(kind: string): ShopState {
    const pl = this.pl, items: ShopItem[] = [];
    const sub = `Cüzdan: $${this.money.toLocaleString('tr-TR')}`;
    let title = '';
    if (kind === 'gun') {
      title = 'SİLAH & MÜHİMMAT';
      items.push({ id: 'ammo1', label: 'Tabanca mermisi +36', price: 70 });
      items.push(pl.owned[2] ? { id: 'ammo2', label: 'SMG mermisi +90', price: 180 } : { id: 'w2', label: 'Mikro SMG + 90 mermi', price: 1200 });
      items.push(pl.owned[3] ? { id: 'ammo3', label: 'Pompalı mermisi +24', price: 150 } : { id: 'w3', label: 'Pompalı Tüfek + 24 mermi', price: 1800 });
      items.push(pl.owned[4] ? { id: 'ammo4', label: 'Roket +4', price: 700 } : { id: 'w4', label: 'Roketatar + 5 roket', price: 5000 });
      items.push({ id: 'armor', label: 'Zırh yeleği', price: 400, disabled: pl.armor >= 100 });
    } else if (kind === 'hospital') {
      title = 'DEVLET HASTANESİ'; items.push({ id: 'heal', label: 'Tedavi (can %100)', price: 150, disabled: pl.hp >= 100 });
      items.push({ id: 'heal2', label: 'Tam bakım (can + zırh)', price: 320, disabled: pl.hp >= 100 && pl.armor >= 100 });
    } else if (kind === 'clothes') {
      title = 'MODA BUTİK';
      OUTFITS.forEach((o, i) => items.push({ id: `outfit:${i}`, label: o.name, price: this.ownedOutfits[i] ? 0 : 300, note: this.outfit === i ? 'giyili' : this.ownedOutfits[i] ? 'ücretsiz giy' : undefined, disabled: this.outfit === i }));
    } else if (kind === 'garage') {
      title = "PAY'N'SPRAY"; const c = this.inCar;
      items.push({ id: 'repair', label: 'Onarım + yeni boya', price: 150, disabled: !c || c.hp >= c.maxHp });
      items.push({ id: 'wanted', label: 'Aranma seviyesini sıfırla', price: 1000, disabled: this.stars === 0 });
    } else if (kind === 'police') {
      title = 'POLİS MERKEZİ';
      items.push({ id: 'restore', label: 'El konulan silahları geri al', price: 500, disabled: !this.confiscated });
    } else if (kind === 'save') {
      title = 'MOTEL PALMİYE';
      items.push({ id: 'save', label: 'Oyunu kaydet', price: 0 });
      items.push({ id: 'rest', label: 'Dinlen (sabaha kadar, can + aranma sıfır)', price: 40 });
    } else if (kind === 'bank') {
      title = 'NEON BANK';
      items.push({ id: 'bank_deposit', label: 'Tüm paranı yatır · günde %5', price: 0, disabled: this.money <= 0 });
      items.push({ id: 'bank_withdraw', label: `Faiziyle çek: $${this.bankValue().toLocaleString('tr-TR')}`, price: 0, disabled: this.bankBalance <= 0 });
      items.push({ id: 'bank_info', label: `Kasada $${this.bankBalance.toLocaleString('tr-TR')} · ${this.bankDays().toFixed(1)} gün`, price: 0, disabled: true });
    }
    return { title, subtitle: sub, items };
  }
  shopBuy(id: string) {
    if (!this.shop) return;
    const it = this.shop.state.items.find((i) => i.id === id);
    if (!it || it.disabled) return;
    if (this.money < it.price) { this.toast('Yetersiz para!'); this.audio.empty(); return; }
    const pl = this.pl;
    let ok = true;
    if (id === 'ammo1') pl.reserve[1] = Math.min(240, pl.reserve[1] + 36);
    else if (id === 'ammo2') pl.reserve[2] = Math.min(240, pl.reserve[2] + 90);
    else if (id === 'ammo3') pl.reserve[3] = Math.min(240, pl.reserve[3] + 24);
    else if (id === 'ammo4') pl.reserve[4] = Math.min(240, pl.reserve[4] + 4);
    else if (id === 'w2') this.giveWeapon(2, 90);
    else if (id === 'w3') this.giveWeapon(3, 24);
    else if (id === 'w4') this.giveWeapon(4, 5);
    else if (id === 'armor') pl.armor = 100;
    else if (id === 'heal') pl.hp = 100;
    else if (id === 'heal2') { pl.hp = 100; pl.armor = 100; }
    else if (id.startsWith('outfit:')) { const i = parseInt(id.slice(7), 10); this.ownedOutfits[i] = true; this.applyOutfit(i); }
    else if (id === 'repair' && this.inCar) { const c = this.inCar; c.hp = c.maxHp; c.dead = false; c.model.bodyMat.color.set(pick(CAR_COLORS)); c.model.bodyMat.metalness = 0.75; c.model.bodyMat.roughness = 0.28; c.model.bodyMat.clearcoat = 1; }
    else if (id === 'wanted') { this.stars = 0; this.unseenT = 0; this.toast('Araç kimliği değişti: aranma sıfırlandı'); }
    else if (id === 'restore' && this.confiscated) { pl.owned = [...this.confiscated.owned]; pl.mag = [...this.confiscated.mag]; pl.reserve = [...this.confiscated.reserve]; this.confiscated = null; }
    else if (id === 'save') { this.saveGame(false); }
    else if (id === 'bank_deposit') { this.bankDeposit(this.money); }
    else if (id === 'bank_withdraw') { this.bankWithdraw(); }
    else if (id === 'bank_info') { /* yalnız bilgi satırı */ }
    else if (id === 'rest') {
      const day = Math.floor(this.hour / 24); this.hour = (this.hour % 24 >= 8 ? day + 1 : day) * 24 + 8;
      this.world.setHour(this.hour); this.world.updateEnv(true); pl.hp = 100; this.stars = 0; this.unseenT = 0; this.saveGame(true);
    } else ok = false;
    if (ok) { this.charge(it.price, 'shop:' + it.id); this.audio.cash(); if (it.price > 0) this.toast(`-$${it.price} · ${it.label}`); }
    this.shop.state = this.buildShop(this.shop.kind);
    this.emitHud(true);
  }
  sleepAtHome() {
    const pl = this.pl, day = Math.floor(this.hour / 24); this.hour = (this.hour % 24 >= 8 ? day + 1 : day) * 24 + 8;
    this.world.setHour(this.hour); this.world.updateEnv(true); pl.hp = 100; this.stars = 0; this.unseenT = 0; this.saveGame(true); this.toast('İyi uyudun · can doldu · oyun kaydedildi');
  }
  applyOutfit(i: number) {
    this.scene.remove(this.pl.model.group);
    const m = glbReady() ? makeHumanQ(OUTFITS[i].file, { skin: 0xd9a37e, hair: this.hairColor }) : makeHuman(OUTFITS[i].o); this.scene.add(m.group); this.pl.model = m; this.outfit = i;
  }

  // ---------------------------------------------------------------- kayıt
  private saveExists = false;
  hasSave() { return this.saveExists; }
  ctxLost = false;
  readonly roads = ROADS;
  fires!: FireManager; cafe!: Cafe; venues!: Venues; weather!: Weather; animals!: AnimalManager; perf!: PerfMeter; ambience!: Ambience;
  gpsInfo() { return this.gpsRoute ? this.gpsRoute.length : 0; }
  /** QA: iskeletli gövde birleştirme sayıları (kaç model, kaç parça, kaç başarısız). */
  skinInfo() { return skinMergeInfo(); }
  private saveN = 0;
  private snapshot(): SaveData {
    const pl = this.pl;
    return { v: SAVE_VERSION, money: this.money, mIdx: this.mIdx, storyDone: this.storyDone, owned: pl.owned.slice(), mag: pl.mag.slice(), reserve: pl.reserve.slice(), hour: this.hour, outfit: this.outfit, ownedOutfits: this.ownedOutfits.slice(), packages: [...this.packagesFound], t: Date.now(), n: ++this.saveN, bankBalance: this.bankBalance, bankHour: this.bankHour, hairColor: this.hairColor, fitness: this.fitness };
  }
  saveGame(silent: boolean) {
    if (writeSave(SAVE_KEY, this.snapshot(), OUTFITS.length)) { this.saveExists = true; this.toast(silent ? 'Otomatik kayıt' : 'Oyun kaydedildi'); }
    else this.toast('Kayıt yapılamadı');
  }
  slots(): (SlotInfo | null)[] { return [1, 2, 3].map((i) => slotInfo(i, OUTFITS.length)); }
  saveSlot(i: number): boolean {
    const ok = writeSlot(i, this.snapshot(), OUTFITS.length);
    this.toast(ok ? `Slot ${i} kaydedildi` : `Slot ${i} kaydedilemedi`);
    return ok;
  }
  loadSlot(i: number): boolean {
    const r = readSlot(i, OUTFITS.length);
    if (!r) { this.toast(`Slot ${i} boş`); return false; }
    this.applySave(r.data, r.from);
    this.world.setHour(this.hour); this.world.updateEnv(true);
    this.toast(r.from === 'backup' ? `Slot ${i} yedekten yüklendi` : `Slot ${i} yüklendi`);
    this.emitHud(true);
    return true;
  }
  /** Tek ekonomi giriş noktası: para yalnızca earn/charge/spend ile değişir (NaN/negatif reddedilir, bakiye < 0 olamaz). */
  get moneyLog() { return this.ledger.log; }
  earn(n: number, reason = 'earn') { return this.ledger.earn(n, reason); }
  /** Tam tutar düşer; yetersizse düşmez ve false döner. */
  charge(n: number, reason = 'charge', once?: string) { return this.ledger.charge(n, reason, once); }
  /** Bakiyenin elverdiği kadarını düşer (zorunlu ücretler). */
  spend(n: number, reason = 'spend') { return this.ledger.chargeUpTo(n, reason); }
  exportSave(): string | null { const r = readSave(SAVE_KEY, OUTFITS.length); return r ? JSON.stringify(r.data) : null; }
  importSave(text: string): boolean {
    try {
      const d = migrate(JSON.parse(text), OUTFITS.length); if (!d || !writeSave(SAVE_KEY, d, OUTFITS.length)) return false;
      this.saveExists = true; this.hud.hasSave = true; this.emitHud(true); return true;
    } catch { return false; }
  }
  private loadGame(): boolean {
    const r = readSave(SAVE_KEY, OUTFITS.length); if (!r) return false;
    this.applySave(r.data, r.from);
    return true;
  }
  private applySave(d: SaveData, from: 'main' | 'backup') {
    const pl = this.pl; this.saveN = d.n;
    if (from === 'backup') this.toast('Kayıt bozuktu, yedekten yüklendi');
    this.money = d.money;
    this.mIdx = clamp(d.mIdx, 0, this.missions.length - 1); this.storyDone = d.storyDone;
    pl.owned = d.owned.slice(); pl.mag = d.mag.slice(); pl.reserve = d.reserve.slice();
    this.hour = d.hour;
    this.bankBalance = d.bankBalance; this.bankHour = d.bankHour;
    this.hairColor = d.hairColor; this.fitness = d.fitness;
    this.ownedOutfits = OUTFITS.map((_, i) => !!d.ownedOutfits[i] || i === 0);
    if (this.ownedOutfits[d.outfit]) this.applyOutfit(d.outfit);
    for (const n of d.packages) this.packagesFound.add(n);
    for (const pk of [...this.pickups]) if (pk.kind === 'package' && this.packagesFound.has(pk.value)) this.removePickup(pk);
    pl.weapon = pl.owned[1] ? 1 : 0;
  }
  continueGame() {
    this.audio.init(); this.audio.resume(); plinkUnlock();
    this.mode = 'playing'; this.paused = false;
    if (!this.loadGame()) { this.beginStory(); return; }
    this.world.setHour(this.hour); this.world.updateEnv(true);
    this.camYaw = -Math.PI / 2; this.camPitch = -0.1;
    if (this.storyDone) {
      const sv = this.spotById('save');
      this.teleportPlayer(sv ? sv.x : LOC.safe[0], sv ? sv.z : LOC.safe[1], 0);
      this.hud.mission = 'Serbest Dolaşım'; this.hud.objective = 'Şehir senin! Araç çal, tekne sür, görevlere katıl.';
    } else this.startMission(this.mIdx, true);
    this.requestLock(); this.hud.mode = 'playing'; this.emitHud(true);
  }

  // ---------------------------------------------------------------- grafik ayarları
  private baseScale = 1;
  private viewK = 1;
  private loadGfx() {
    try {
      const raw = localStorage.getItem(GFX_KEY);
      if (raw) { const g = JSON.parse(raw); if (g && g.preset) { this.gfx = { ...this.gfx, ...g }; this.baseScale = this.gfx.scale; } this.applyGfx(); this.saveExists = !!readSave(SAVE_KEY, OUTFITS.length); return; }
      this.saveExists = !!readSave(SAVE_KEY, OUTFITS.length);
    } catch { /* */ }
    // ilk açılış: donanım tahmini
    let preset: 'low' | 'medium' | 'high' = 'high';
    try {
      const nav = navigator as Navigator & { deviceMemory?: number };
      const mem = nav.deviceMemory ?? 8, cores = navigator.hardwareConcurrency || 4;
      const gl = this.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
      const weakGpu = /Intel|HD Graphics|UHD|Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Basic Render/i.test(gpu);
      if (/SwiftShader|llvmpipe|Basic Render/i.test(gpu) || mem <= 4 || cores <= 2 || this.isTouch) preset = 'low';
      else if (weakGpu || mem <= 8 || cores <= 4) preset = 'medium';
    } catch { /* */ }
    this.setPreset(preset, true);
  }
  setPreset(p: 'low' | 'medium' | 'high', keepAuto = false) {
    const pr = GFX_PRESETS[p];
    this.gfx = { ...this.gfx, ...pr, preset: p, auto: keepAuto ? this.gfx.auto : this.gfx.auto };
    this.baseScale = pr.scale; this.applyGfx(); this.saveGfx();
  }
  setGfx(part: Partial<Gfx>) {
    this.gfx = { ...this.gfx, ...part, preset: part.auto !== undefined && Object.keys(part).length === 1 ? this.gfx.preset : 'custom' };
    if (part.scale !== undefined) this.baseScale = part.scale;
    this.applyGfx(); this.saveGfx(); this.emitHud(true);
  }
  private saveGfx() { try { localStorage.setItem(GFX_KEY, JSON.stringify({ ...this.gfx, scale: this.baseScale })); } catch { /* */ } }
  private applyGfx() {
    const g = this.gfx, w = window.innerWidth, h = window.innerHeight;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    const pr = (this.isTouch ? 1 : Math.min(window.devicePixelRatio || 1, 1.5)) * g.scale;
    // Yalnız gerçekten değişen boyut/oran için render hedeflerini yeniden kur (ucuz yol: sık çağrılar atlanır)
    if (pr !== this.lastPr || w !== this.lastW || h !== this.lastH) {
      this.lastPr = pr; this.lastW = w; this.lastH = h;
      this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false);
      // Post-process kapalıysa (telefon/iOS) hedefleri HİÇ yeniden kurma: dönüşte
      // HalfFloat/MSAA hedeflerini söküp takmak iOS'ta GPU bağlamını öldürüyordu (çökme).
      if (this.composerOk) {
        try { this.composer.setPixelRatio(pr); this.composer.setSize(w, h); }
        catch (e) { console.warn('[gfx] composer boyutlandıramadı, sade moda geçildi', e); this.composerOk = false; }
      }
    }
    if (this.composerOk) for (const rt of [this.composer.renderTarget1, this.composer.renderTarget2]) if (rt.samples !== g.msaa) { try { rt.samples = g.msaa; rt.dispose(); } catch { this.composerOk = false; break; } }
    this.bloom.enabled = g.bloom;
    const sun = this.world.sun;
    sun.castShadow = g.shadows > 0;
    const ms = g.shadows >= 3 ? 4096 : g.shadows === 2 ? 2048 : 1024;
    if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); sun.shadow.map?.dispose(); (sun.shadow as unknown as { map: unknown }).map = null; }
    // Bina/yol görünürlüğü sisin içinde bitmeli: kesim (viewFar·1.12) sis bitiminden önce kalmalı.
    // Aksi halde adaptif kalite viewK'yı düşürdüğünde binalar sisin dışında aniden kaybolur.
    { const far = Math.max(300, g.dist * 0.92) * this.viewK; this.world.viewFar = far; this.world.viewNear = far * 0.45; (this.scene.fog as THREE.Fog).far = Math.min(g.dist, far * 1.12); }
    const cf = Math.max(g.dist * 1.15, 700);
    if (this.camera.far !== cf) { this.camera.far = cf; this.camera.updateProjectionMatrix(); }
    this.hud.gfx = { preset: g.preset, auto: g.auto, scale: Math.round(g.scale * 100) / 100, shadows: g.shadows, bloom: g.bloom };
  }
  private lastPr = -1; private lastW = -1; private lastH = -1;

  private perfTick(dt: number) {
    this.ftAcc += dt; this.ftN++; this.adaptT += dt;
    if (this.adaptT >= 2) {
      const avg = (this.ftAcc / this.ftN) * 1000;
      this.ftAcc = 0; this.ftN = 0; this.adaptT = 0;
      if (this.updN) {
        this.updWin.push(this.updAcc / this.updN);
        if (this.updWin.length > 60) this.updWin.shift();
        this.updAcc = 0; this.updN = 0;
        const sorted = [...this.updWin].sort((a, b) => a - b);
        this.updP95 = +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2);
      }
      if (this.gfx.auto && !this.paused && this.mode === 'playing') {
        if (avg > 26 && this.gfx.scale <= 0.5 && this.viewK > 0.6) { this.viewK -= 0.1; this.goodT = 0; this.applyGfx(); }
        else if (avg > 26 && this.gfx.scale > 0.5) { this.gfx.scale = Math.max(0.5, this.gfx.scale - 0.08); this.goodT = 0; this.applyGfx(); }
        else if (avg > 40 && this.gfx.shadows > 0) { this.gfx.shadows = 0; this.goodT = 0; this.applyGfx(); }
        else if (avg > 30 && this.gfx.bloom) { this.gfx.bloom = false; this.goodT = 0; this.applyGfx(); }
        else if (avg < 15) { this.goodT += 2; if (this.goodT >= 8 && this.gfx.scale < this.baseScale) { this.gfx.scale = Math.min(this.baseScale, this.gfx.scale + 0.06); this.goodT = 0; this.applyGfx(); } }
        else this.goodT = 0;
      }
      this.lastAvg = avg;
    }
    this.perfT += dt;
    if (this.perfOn && this.perfT > 0.4) {
      this.perfT = 0;
      const inf = this.renderer.info, mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
      this.perfText = `${Math.round(1000 / Math.max(1, this.lastAvg || 16))} FPS · ${(this.lastAvg || 0).toFixed(1)} ms | çizim ${inf.render.calls} · üçgen ${(inf.render.triangles / 1000).toFixed(0)}k | geo ${inf.memory.geometries} · doku ${inf.memory.textures} | ${mem ? `JS ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB | ` : ''}NPC ${this.peds.length} · araç ${this.cars.length} | ölçek ${this.gfx.scale.toFixed(2)} ${this.gfx.preset}`;
    }
  }
  private lastAvg = 0;

  // ---------------------------------------------------------------- yan etkinlikler
  startSide(id: string) {
    if (this.side || this.mActive || this.mDelay > 0) { this.toast(this.side ? 'Zaten bir etkinlikte' : 'Önce ana görevi bitir'); return; }
    const m = buildActivity(this, id);
    this.side = { id, m, sIdx: 0, started: false, name: m.title };
    m.setup?.(false);
    this.hud.mission = m.title; this.setBanner(m.title, 'Yan Etkinlik', 'info', 3);
  }
  private updateSide(dt: number) {
    const sd = this.side; if (!sd) return;
    const step = sd.m.steps[sd.sIdx];
    if (!step) { this.completeSide(); return; }
    if (!sd.started) { sd.started = true; this.hud.objective = step.text; step.start?.(); }
    this.markers = step.markers ? step.markers() : [];
    if (!this.side) return;
    if (step.update(dt)) { sd.sIdx++; sd.started = false; if (sd.sIdx >= sd.m.steps.length) this.completeSide(); }
  }
  private sideCleanup() {
    this.side?.m.cleanup?.();
    this.side = null; this.markers = []; this.hud.objective = ''; this.hud.timer = -1; this.ms.timer = -1; this.hud.progress = '';
    this.hud.mission = this.storyDone ? 'Serbest Dolaşım' : (this.missions[this.mIdx]?.title ?? '');
  }
  private completeSide() {
    const sd = this.side!; this.earn(sd.m.reward); this.audio.missionPass();
    this.setBanner('TAMAMLANDI', `${sd.m.title}  ·  +$${sd.m.reward.toLocaleString('tr-TR')}`, 'pass', 4);
    this.sideCleanup(); this.saveGame(true);
  }
  failSide(reason: string) {
    if (!this.side) return;
    this.audio.missionFail(); this.setBanner('BAŞARISIZ', reason, 'fail', 3.5); this.sideCleanup();
  }
  endSide(reason = 'İptal edildi') { if (this.side) this.failSide(reason); }

  // ---------------------------------------------------------------- yardımcılar (AI)
  bark(p: Ped, text: string) {
    if (this.time - this.lastBark < 1.1) return;
    if (Math.hypot(p.x - this.pl.x, p.z - this.pl.z) > 50) return;
    this.lastBark = this.time;
    const who = p.name ?? (p.kind === 'cop' ? 'Polis' : p.kind === 'boss' ? 'Diego' : p.kind === 'gang' ? 'Haydut' : 'Biri');
    this.toast(`🗨 ${who}: ${text}`);
  }
  nearestEnemy(p: Ped, r: number): Ped | null {
    let best: Ped | null = null, bd = r;
    for (const q of this.peds) {
      if (q.state === 'dead' || q.state === 'surrender' || !q.hostile) continue;
      if (q.kind !== 'gang' && q.kind !== 'boss' && q.kind !== 'cop') continue;
      const d = Math.hypot(q.x - p.x, q.z - p.z);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }
  allyShoot(p: Ped, t: Ped) {
    const from = new THREE.Vector3(p.x + Math.sin(p.yaw) * 0.7, p.y + 1.4, p.z + Math.cos(p.yaw) * 0.7);
    const to = new THREE.Vector3(t.x, t.y + 1.2, t.z);
    this.tracers.add(from, to, new THREE.Color(0.8, 2.2, 3));
    this.audio.gun(1, 0.45);
    if (Math.random() < 0.55) this.damagePed(t, 10, new THREE.Vector3(Math.sin(p.yaw), 0, Math.cos(p.yaw)), false);
  }
  reportCrime(_p: Ped) {
    if (this.pl.dead || this.stars >= 1) return;
    this.addWanted(1); this.toast('Biri polisi aradı!');
  }
  private witnessKill(v: Ped) {
    const pl = this.pl; let cop = false;
    for (const q of this.peds) {
      if (q === v || q.state === 'dead') continue;
      const d = Math.hypot(q.x - v.x, q.z - v.z);
      if (q.kind === 'cop' && d < 70 && !lineBlocked(this.col, q.x, q.z, v.x, v.z, 1.4)) cop = true;
      else if (q.kind === 'civ' && d < 35 && q.state !== 'phone' && !lineBlocked(this.col, q.x, q.z, pl.x, pl.z, 1.4)) { q.state = 'phone'; q.callT = rand(3, 5); q.witness = true; q.fear = 0; }
    }
    if (cop) this.addWanted(1);
  }
  private updateArrest(dt: number) {
    const pl = this.pl;
    let adj = 0;
    if (this.stars > 0 && this.stars < 3 && !pl.dead && this.bustedT <= 0) for (const p of this.peds) if (p.kind === 'cop' && p.state === 'arrest' && Math.hypot(p.x - pl.x, p.z - pl.z) < 2.8) adj++;
    const speed = this.inCar ? Math.hypot(this.inCar.vx, this.inCar.vz) : Math.hypot(pl.vx, pl.vz);
    if (adj > 0 && speed < 4.5 && !this.swimming) this.arrestT += dt * (adj > 1 ? 1.4 : 1); else this.arrestT = Math.max(0, this.arrestT - dt * 1.5);
    if (this.arrestT > 2.4) this.bust();
  }
  bust() {
    if (this.bustedT > 0 || this.pl.dead) return;
    const pl = this.pl;
    this.bustedT = 3.2; this.arrestT = 0; this.audio.missionFail();
    if (this.inCar) this.exitCar();
    this.confiscated = { owned: [...pl.owned], mag: [...pl.mag], reserve: [...pl.reserve] };
    pl.owned = [true, false, false, false, false]; pl.mag = [0, 0, 0, 0, 0]; pl.reserve = [0, 0, 0, 0, 0]; pl.weapon = 0;
    const fee = Math.min(this.money, 200 + Math.floor(this.money * 0.08)); this.spend(fee);
    this.stars = 0; this.unseenT = 0;
    this.toast(`Para cezası: -$${fee}`); this.toast('Silahlara el konuldu · karakoldan $500 ile geri al');
    const ps = this.spotById('police');
    this.teleportPlayer(ps ? ps.x : -10, ps ? ps.z + 2.5 : 10, Math.PI);
    if (this.mActive) this.failMission('Tutuklandın');
    this.endSide('Tutuklandın');
  }
  private enterCar(c: Car) {
    // Yolda giden araca E ile atlanmaz: önce yavaşlaması/yakalanması gerekir.
    const sp = Math.hypot(c.vx, c.vz);
    if (c.driver !== 'none' && sp > 2.5) { this.toast('Araç hareket ediyor — durunca bin'); this.audio.empty(); return; }
    if (sp > 4 && c.driver === 'none') { this.toast('Araç kayıyor — durmasını bekle'); return; }
    if (c.driver === 'ai' || c.driver === 'cop') {
      const lx = Math.cos(c.yaw), lz = -Math.sin(c.yaw);
      const p = this.spawnPed(c.driver === 'cop' ? 'cop' : 'civ', c.x + lx * 2.4, c.z + lz * 2.4);
      if (c.driver === 'cop') { p.hostile = true; p.state = 'attack'; this.addWanted(1); }
      else { p.state = 'flee'; p.fear = 8; p.thx = this.pl.x; p.thz = this.pl.z; if (this.copNear(22)) this.addWanted(1); }
      p.vx = lx * 3; p.vz = lz * 3;
      this.alertPeds(c.x, c.z, 25);
    }
    c.driver = 'player'; c.mode = 'idle'; c.hand = false;
    this.inCar = c; this.camMode = this.camMode === 2 ? 0 : this.camMode;
    this.audio.door({ x: c.x, y: c.y + 0.8, z: c.z });
    this.mouse.delete(2);
    if (c.police) this.toast('Polis aracı çalındı!');
  }
  exitCar(eject = false) {
    const c = this.inCar; if (!c) return;
    const lx = Math.cos(c.yaw), lz = -Math.sin(c.yaw), off = c.type === 'boat' ? 2.7 : 2.3;
    this.pl.x = c.x + lx * off; this.pl.z = c.z + lz * off; this.pl.y = c.y;
    const pt = { x: this.pl.x, z: this.pl.z }; const hit = { nx: 0, nz: 0, pen: 0 };
    if (resolveCircle(this.col, pt, 0.45, hit)) { this.pl.x = pt.x; this.pl.z = pt.z; }
    if (!inBounds(this.pl.x, this.pl.z)) { this.pl.x = c.x; this.pl.z = c.z; }
    this.pl.vx = eject ? c.vx * 0.6 : 0; this.pl.vz = eject ? c.vz * 0.6 : 0; this.pl.vy = eject ? 4 : 0;
    this.pl.yaw = c.yaw;
    c.driver = 'none'; c.throttle = 0; c.steer = 0; c.hand = c.type !== 'boat'; c.brake = 0.3;
    this.inCar = null;
    this.camYaw = c.yaw; this.camPitch = -0.1;
    this.audio.honk(false); this.audio.door({ x: c.x, y: c.y + 0.8, z: c.z });
    this.pl.model.group.visible = true;
  }
  ejectToWater(c: Car) { if (this.inCar === c) { this.exitCar(true); this.toast('Araç suya battı!'); } }
  private copNear(r: number) {
    for (const c of this.cars) if (c.police && !c.dead && c.driver !== 'player' && Math.hypot(c.x - this.pl.x, c.z - this.pl.z) < r) return true;
    for (const p of this.peds) if (p.kind === 'cop' && p.state !== 'dead' && Math.hypot(p.x - this.pl.x, p.z - this.pl.z) < r) return true;
    return false;
  }
  teleportPlayer(x: number, z: number, yaw: number) {
    if (this.inCar) { this.inCar.driver = 'none'; this.inCar = null; }
    const pl = this.pl;
    this.swimming = false;
    pl.x = x; pl.z = z; pl.y = groundHeight(x, z); pl.vx = pl.vz = pl.vy = 0; pl.yaw = yaw; this.camYaw = yaw; this.camPitch = -0.1;
    pl.model.group.visible = true;
  }

  // ---------------------------------------------------------------- silahlar
  selectWeapon(i: number) {
    const pl = this.pl;
    if (!pl.owned[i] || pl.weapon === i || this.inCar) return;
    pl.weapon = i; pl.reloadT = 0; pl.fireCd = 0.2;
    this.toast(WEAPONS[i].name);
  }
  giveWeapon(id: number, ammo: number) {
    const pl = this.pl, w = WEAPONS[id];
    const had = pl.owned[id];
    pl.owned[id] = true; pl.reserve[id] += ammo;
    if (pl.mag[id] === 0 && w.mag) { const n = Math.min(w.mag, pl.reserve[id]); pl.mag[id] = n; pl.reserve[id] -= n; }
    this.toast(had ? `${w.name} cephanesi +${ammo}` : `${w.name} alındı`);
    this.audio.pickup();
    if (!had) { pl.weapon = id; }
  }
  reload() {
    const pl = this.pl, w = WEAPONS[pl.weapon];
    if (!w.mag || pl.reloadT > 0 || pl.mag[pl.weapon] >= w.mag || pl.reserve[pl.weapon] <= 0 || this.inCar) return;
    pl.reloadT = w.reload; this.audio.reload();
  }
  private finishReload() {
    const pl = this.pl, w = WEAPONS[pl.weapon];
    const n = Math.min(w.mag - pl.mag[pl.weapon], pl.reserve[pl.weapon]);
    pl.mag[pl.weapon] += n; pl.reserve[pl.weapon] -= n;
  }

  private camDir(out: THREE.Vector3) { return this.camera.getWorldDirection(out); }

  private castRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, range: number, ignoreCar: Car | null) {
    let best = rayWorld(this.col, ox, oy, oz, dx, dy, dz, range);
    let kind: 'none' | 'world' | 'ped' | 'car' | 'prop' = best < range ? 'world' : 'none';
    let ped: Ped | undefined, car: Car | undefined, head = false, prop: Prop | undefined;
    for (const p of this.peds) {
      if (p.state === 'dead' || p.kind === 'ally') continue;
      if (Math.abs(p.x - ox) > range + 2 || Math.abs(p.z - oz) > range + 2) continue;
      let t = raySphere(ox, oy, oz, dx, dy, dz, p.x, p.y + 1.66, p.z, 0.21);
      if (t < best) { best = t; kind = 'ped'; ped = p; head = true; }
      t = Math.min(raySphere(ox, oy, oz, dx, dy, dz, p.x, p.y + 1.2, p.z, 0.36), raySphere(ox, oy, oz, dx, dy, dz, p.x, p.y + 0.6, p.z, 0.34));
      if (t < best) { best = t; kind = 'ped'; ped = p; head = false; }
    }
    for (const c of this.cars) {
      if (c === ignoreCar) continue;
      if (Math.hypot(c.x - ox, c.z - oz) > range + 6) continue;
      const t = rayCar(c, ox, oy, oz, dx, dy, dz);
      if (t < best) { best = t; kind = 'car'; car = c; }
    }
    for (const pr of this.world.props) {
      const t = raySphere(ox, oy, oz, dx, dy, dz, pr.x, pr.y + 0.45, pr.z, 0.45);
      if (t < best) { best = t; kind = 'prop'; prop = pr; }
    }
    return { t: best, kind, ped, car, head, prop };
  }

  private muzzlePos(out: THREE.Vector3) {
    const pl = this.pl;
    const fx = Math.sin(pl.yaw), fz = Math.cos(pl.yaw), rx = -fz, rz = fx;
    return out.set(pl.x + fx * 0.75 - rx * 0.28, pl.y + 1.4, pl.z + fz * 0.75 - rz * 0.28);
  }

  private firePlayer() {
    const pl = this.pl;
    if (this.inCar || pl.dead || this.frozen || this.swimming || pl.fireCd > 0 || pl.reloadT > 0) return;
    const w = WEAPONS[pl.weapon];
    if (w.id === 0) { this.punch(); return; }
    if (pl.mag[w.id] <= 0) {
      if (pl.reserve[w.id] > 0) this.reload(); else this.audio.empty();
      pl.fireCd = 0.3; return;
    }
    pl.mag[w.id]--; pl.fireCd = w.rate; pl.fireT = 0; this.flashT = 0.08;
    const dir = this.camDir(this.raycasterDir).clone();
    const pivotDist = this.camera.position.distanceTo(new THREE.Vector3(pl.x, pl.y + 1.5, pl.z));
    const o = this.camera.position.clone().addScaledVector(dir, pivotDist);
    const muzzle = this.muzzlePos(new THREE.Vector3());
    const moving = Math.hypot(pl.vx, pl.vz) > 1.5;
    const spread = w.spread * (pl.aiming ? 0.55 : 1) * (moving ? 1.5 : 1);
    this.audio.gun(w.id, 1, { x: pl.x, y: pl.y + 1.4, z: pl.z });
    this.alertPeds(pl.x, pl.z, 55);
    hearGun(this, pl.x, pl.z, 75);
    if (this.copNear(26) && w.id !== 0) this.addWanted(1);   // yalnız gerçekten gören polis (60 m → 26 m)
    this.muzzleLight.position.copy(muzzle); this.muzzleLight.intensity = 55;
    this.fx.fireBall(muzzle.x, muzzle.y, muzzle.z, 0, 0, 0, 0.5, 0.06, 0xffd080, 1);
    this.camKick += w.recoil; this.camPitch = clamp(this.camPitch + w.recoil * 0.5, -1.15, 1.1);
    this.shake = Math.max(this.shake, w.id === 3 ? 0.5 : w.id === 4 ? 0.8 : 0.12);
    if (w.id === 4) { this.fireRocket(muzzle, dir, o); return; }
    for (let i = 0; i < w.pellets; i++) {
      const d = dir.clone();
      d.x += (Math.random() - 0.5) * spread * 2; d.y += (Math.random() - 0.5) * spread * 2; d.z += (Math.random() - 0.5) * spread * 2;
      d.normalize();
      const r = this.castRay(o.x, o.y, o.z, d.x, d.y, d.z, w.range, null);
      const end = new THREE.Vector3(o.x + d.x * r.t, o.y + d.y * r.t, o.z + d.z * r.t);
      if (i < 4 || w.pellets === 1) this.tracers.add(muzzle, end);
      this.bulletImpact(r, end, d, w.dmg);
    }
    if (pl.mag[w.id] === 0 && pl.reserve[w.id] > 0) this.autoReloadT = 0.25;
  }

  private bulletImpact(r: ReturnType<Game['castRay']>, end: THREE.Vector3, d: THREE.Vector3, dmg: number) {
    if (r.kind === 'ped' && r.ped) {
      this.damagePed(r.ped, dmg * (r.head ? 2.6 : 1), d, true);
      this.fx.smokePuff(end.x, end.y, end.z, 0, 0.5, 0, 0.5, 0.5, 0x8a1a1a, 0.6);
      this.audio.bodyHit(0.6, { x: end.x, y: end.y, z: end.z }); this.hitT = 0.25; if (r.head) this.audio.hitmark();
    } else if (r.kind === 'car' && r.car) {
      this.damageCar(r.car, dmg * 0.8, true);
      this.fx.spark(end.x, end.y, end.z, 5);
      this.audio.impact(0.7, { x: end.x, y: end.y, z: end.z });
      if (r.car.police && r.car.driver === 'cop') this.addWanted(2);
    } else if (r.kind === 'prop' && r.prop) {
      const p = r.prop; p.awake = true; p.vx += d.x * 5; p.vz += d.z * 5; p.vy = 3; p.wx = rand(-8, 8); p.wz = rand(-8, 8);
    } else if (r.kind === 'world') {
      this.fx.spark(end.x, end.y, end.z, 4);
      this.fx.smokePuff(end.x, end.y, end.z, 0, 0.4, 0, 0.5, 0.7, 0x9a9a9a, 0.35);
      if (Math.random() < 0.4) this.audio.impact(0.35, { x: end.x, y: end.y, z: end.z });
    }
  }

  private punch() {
    const pl = this.pl;
    pl.fireCd = WEAPONS[0].rate; pl.punchT = 0.25; pl.fireT = 0;
    this.audio.gun(0, 1, { x: pl.x, y: pl.y + 1.2, z: pl.z });
    const fx = Math.sin(pl.yaw), fz = Math.cos(pl.yaw);
    for (const p of this.peds) {
      if (p.state === 'dead' || p.kind === 'ally') continue;
      const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz);
      if (d < 1.9 && (dx * fx + dz * fz) / (d || 1) > 0.4) {
        this.damagePed(p, 24, new THREE.Vector3(fx, 0, fz), true); this.audio.bodyHit(1); this.hitT = 0.25; break;
      }
    }
  }

  private fireRocket(muzzle: THREE.Vector3, dir: THREE.Vector3, o: THREE.Vector3) {
    const r = this.castRay(o.x, o.y, o.z, dir.x, dir.y, dir.z, 200, null);
    const aim = new THREE.Vector3(o.x + dir.x * r.t, o.y + dir.y * r.t, o.z + dir.z * r.t);
    const d = aim.sub(muzzle).normalize();
    const m = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.8, 8).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6a7a50 }));
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTexture(), color: new THREE.Color(3, 1.4, 0.4), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    glow.scale.set(1.4, 1.4, 1); glow.position.z = -0.5;
    m.add(body, glow); m.position.copy(muzzle); m.lookAt(muzzle.clone().add(d));
    this.scene.add(m);
    this.rockets.push({ mesh: m, x: muzzle.x, y: muzzle.y, z: muzzle.z, vx: d.x * 70, vy: d.y * 70, vz: d.z * 70, life: 5, own: true });
  }

  private updateRockets(dt: number) {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      const nx = r.x + r.vx * dt, ny = r.y + r.vy * dt, nz = r.z + r.vz * dt;
      r.life -= dt;
      let boom = r.life <= 0 || ny < 0.2;
      const len = Math.hypot(r.vx, r.vy, r.vz) * dt;
      if (!boom && rayWorld(this.col, r.x, r.y, r.z, r.vx / (len / dt), r.vy / (len / dt), r.vz / (len / dt), len + 0.3) < len + 0.3) boom = true;
      if (!boom) for (const c of this.cars) if (Math.hypot(c.x - nx, c.z - nz) < c.halfLen && Math.abs(c.y + 0.8 - ny) < 1.8) { boom = true; break; }
      if (!boom) for (const p of this.peds) if (p.state !== 'dead' && p.kind !== 'ally' && Math.hypot(p.x - nx, p.z - nz) < 0.8 && Math.abs(p.y + 1 - ny) < 1.2) { boom = true; break; }
      r.x = nx; r.y = ny; r.z = nz;
      r.mesh.position.set(nx, ny, nz);
      this.fx.smokePuff(nx, ny, nz, 0, 0.2, 0, 0.7, 1.2, 0xbbbbbb, 0.45);
      this.fx.fireBall(nx, ny, nz, 0, 0, 0, 0.5, 0.15);
      if (boom) {
        this.explode(nx, Math.max(0.3, ny), nz, 12, 190, 'player');
        this.scene.remove(r.mesh); disposeTree(r.mesh); this.rockets.splice(i, 1);
      }
    }
  }

  enemyShoot(p: Ped, d: number) {
    const pl = this.pl;
    const mz = new THREE.Vector3(p.x + Math.sin(p.yaw) * 0.7, p.y + 1.4, p.z + Math.cos(p.yaw) * 0.7);
    this.shootAtPlayer(mz, d, p.dmg, p.weapon);
    void pl;
  }
  private shootAtPlayer(from: THREE.Vector3, d: number, dmg: number, weapon: number) {
    const pl = this.pl;
    const moving = Math.hypot(pl.vx, pl.vz) > 2;
    const acc = clamp(0.62 - d * 0.013, 0.1, 0.5) * (moving ? 0.8 : 1) * (this.inCar ? 0.6 : 1);
    const hitIt = Math.random() < acc;
    const ty = pl.y + (this.inCar ? 1.0 : 1.2);
    const to = new THREE.Vector3(pl.x + (hitIt ? 0 : rand(-1.6, 1.6)), ty + (hitIt ? 0 : rand(-0.8, 0.8)), pl.z + (hitIt ? 0 : rand(-1.6, 1.6)));
    // mermi engel tanır: duvar/araç/prop arada ise oraya çarpar, oyuncuya değmez
    const dv = to.clone().sub(from), dl = dv.length() || 1; dv.divideScalar(dl);
    const rr = this.castRay(from.x, from.y, from.z, dv.x, dv.y, dv.z, dl, this.inCar);
    let blocked = false;
    if ((rr.kind === 'world' || rr.kind === 'car') && rr.t < dl - 0.4) {
      blocked = true; to.copy(from).addScaledVector(dv, rr.t);
      if (rr.kind === 'car' && rr.car) { this.damageCar(rr.car, dmg * 0.6, false); this.fx.spark(to.x, to.y, to.z, 4); }
      else this.fx.spark(to.x, to.y, to.z, 3);
    }
    this.tracers.add(from, to, new THREE.Color(3, 0.9, 0.5));
    this.audio.gun(weapon, clamp(1 - d / 90, 0.15, 0.8), { x: from.x, y: from.y, z: from.z });
    this.fx.fireBall(from.x, from.y, from.z, 0, 0, 0, 0.4, 0.06, 0xffc070, 1);
    if (hitIt && !blocked) { this.hurtPlayer(dmg); }
    else if (d < 25) this.audio.impact(0.3, { x: to.x, y: to.y, z: to.z });
  }

  // ---------------------------------------------------------------- hasar sistemi
  damagePed(p: Ped, dmg: number, dir: THREE.Vector3, byPlayer: boolean) {
    if (p.state === 'dead' || p.kind === 'ally' || p.kind === 'doc' || p.kind === 'hostage') return;
    p.hp -= dmg;
    const pl = this.pl;
    if (p.kind === 'civ' || p.kind === 'sunbather' || p.kind === 'swimmer') civReact(this, p, pl.x, pl.z, 'hit');
    else if (p.kind === 'cop' && !p.hostile) { if (byPlayer) this.addWanted(3); p.hostile = true; p.state = 'attack'; p.los = true; p.lkx = pl.x; p.lkz = pl.z; }
    else {
      if (p.state !== 'surrender' && p.state !== 'attack' && p.state !== 'cover') { p.state = 'attack'; p.reactT = 0; }
      p.los = true; p.lkx = pl.x; p.lkz = pl.z;
      if (p.kind === 'cop' && byPlayer) this.addWanted(3);
    }
    if (p.hp <= 0) this.killPed(p, dir, byPlayer);
  }
  private killPed(p: Ped, dir: THREE.Vector3, byPlayer: boolean) {
    p.state = 'dead'; p.fallT = 0; p.vx = dir.x * 3.5; p.vz = dir.z * 3.5; p.vy = 2.6;
    if (p.model.guns) p.model.guns.forEach((g) => (g.visible = false));
    if (p.kind === 'civ' || p.kind === 'sunbather' || p.kind === 'swimmer') {
      if (byPlayer) this.witnessKill(p);
      if (Math.random() < 0.7) this.spawnPickup('cash', p.x, p.z, Math.floor(rand(40, 220)));
    } else if (p.kind === 'cop') {
      if (byPlayer) { this.addWanted(Math.min(5, Math.max(3, this.stars))); if (Math.random() < 0.3 && this.stars < 5) this.stars++; }
      this.spawnPickup(Math.random() < 0.5 ? 'health' : 'ammo', p.x, p.z, 0);
      if (!this.gotShotgun) { this.gotShotgun = true; this.spawnPickup('weapon', p.x + 0.6, p.z, 24, false, 3); }
    } else if (p.kind === 'boss') {
      this.spawnPickup('cash', p.x, p.z, 5000); this.spawnPickup('health', p.x + 0.8, p.z, 0);
    } else if (p.kind === 'gang') {
      this.spawnPickup('cash', p.x, p.z, Math.floor(rand(100, 350)));
      if (Math.random() < 0.5) this.spawnPickup('ammo', p.x + 0.5, p.z + 0.5, 0);
    }
  }
  hurtPlayer(dmg: number) {
    const pl = this.pl;
    if (pl.dead || this.mode !== 'playing') return;
    const a = Math.min(pl.armor, dmg * 0.6); pl.armor -= a; dmg -= a;
    pl.hp -= dmg; this.hurt = Math.min(1, this.hurt + 0.25 + dmg * 0.01);
    this.shake = Math.max(this.shake, 0.3);
    if (pl.hp <= 0) this.die();
  }
  damageCar(c: Car, dmg: number, byPlayer: boolean) {
    if (c.dead) return;
    c.hp -= dmg;
    if (byPlayer) c.lastHit = 6;
    if (c.hp <= 0) {
      c.dead = true; c.burn = 0;
      c.model.bodyMat.color.set(0x151515); c.model.bodyMat.metalness = 0.2; c.model.bodyMat.roughness = 0.9; c.model.bodyMat.clearcoat = 0;
      if (c.driver === 'ai' || c.driver === 'cop') { c.driver = 'none'; }
      c.mode = 'idle';
      if (byPlayer || c.lastHit > 0) { if (c.police) this.addWanted(Math.max(3, this.stars)); else if (c !== this.ms.car) this.addWanted(Math.max(1, this.stars)); }
    }
  }
  carImpact(c: Car, imp: number, x: number, z: number, other?: Car) {
    const mine = c.driver === 'player';
    const fromPlayer = other?.driver === 'player';
    this.damageCar(c, imp * imp * 0.5 * (mine ? 0.85 : 1), fromPlayer);
    if (fromPlayer && c.police && c.driver === 'cop') this.addWanted(Math.max(2, this.stars));
    this.fx.spark(x, c.y + 0.6, z, Math.min(10, Math.floor(imp)));
    const d = Math.hypot(c.x - this.camera.position.x, c.z - this.camera.position.z);
    if (this.time - this.lastCrash > 0.12 && d < 70) { this.lastCrash = this.time; this.audio.crash(clamp(imp / 14, 0.15, 1) * (1 - d / 90), { x: c.x, y: c.y + 0.8, z: c.z }); }
    if (mine) {
      this.shake = Math.max(this.shake, clamp(imp * 0.04, 0.1, 1));
      if (imp > 14) this.hurtPlayer((imp - 12) * 1.2);
    }
  }
  explode(x: number, y: number, z: number, radius: number, dmg: number, src: 'player' | 'world' | 'enemy', car?: Car) {
    const byPlayer = src === 'player';
    if (car) { car.exploded = true; car.vy = 9; car.rollV = rand(-8, 8); car.vx += rand(-3, 3); car.vz += rand(-3, 3); }
    this.fx.explosion(x, y, z, radius / 11);
    if (car) this.fires.add(x, z, Math.max(groundHeight(x, z), y - 0.8), 70, 0.9);
    this.boomLight.position.set(x, y + 2, z); this.boomLight.intensity = 600;
    const cd = Math.hypot(x - this.camera.position.x, z - this.camera.position.z);
    this.audio.explosion(clamp(1.2 - cd / 220, 0.15, 1.2), { x, y, z });
    if (cd < 90) this.shake = Math.max(this.shake, 1.3 * (1 - cd / 90));
    const from = new THREE.Vector3();
    for (const o of this.cars) {
      if (o === car) continue;
      const d = Math.hypot(o.x - x, o.z - z);
      if (d < radius + 3) {
        const f = 1 - d / (radius + 3);
        this.damageCar(o, dmg * f * 1.4, byPlayer);
        o.vx += ((o.x - x) / (d || 1)) * f * 14; o.vz += ((o.z - z) / (d || 1)) * f * 14; o.vy = Math.max(o.vy, f * 6); o.rollV += rand(-4, 4) * f;
      }
    }
    for (const p of this.peds) {
      if (p.state === 'dead') continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < radius) {
        const f = 1 - d / radius;
        from.set((p.x - x) / (d || 1), 0, (p.z - z) / (d || 1));
        this.damagePed(p, dmg * f * 1.3, from, byPlayer);
        if ((p.state as Ped['state']) === 'dead') { p.vx = from.x * 9 * f + from.x * 3; p.vz = from.z * 9 * f; p.vy = 6 + f * 4; }
      } else if (d < radius * 3 && p.kind === 'civ') { p.state = 'flee'; p.fear = 8; p.thx = x; p.thz = z; }
    }
    const pd = Math.hypot(this.pl.x - x, this.pl.z - z);
    if (pd < radius + 1 && !this.pl.dead) {
      this.hurtPlayer(dmg * (1 - pd / (radius + 1)) * (this.inCar && this.inCar !== car ? 0.5 : 0.8));
      if (!this.inCar) { this.pl.vx += ((this.pl.x - x) / (pd || 1)) * 8; this.pl.vz += ((this.pl.z - z) / (pd || 1)) * 8; this.pl.vy = 4; }
    }
    if (car && car === this.inCar && !this.pl.dead) { this.hurtPlayer(70); if (!this.pl.dead) this.exitCar(true); }
    for (const pr of this.world.props) {
      const d = Math.hypot(pr.x - x, pr.z - z);
      if (d < radius * 1.5) { const f = 1 - d / (radius * 1.5); pr.awake = true; pr.vx += ((pr.x - x) / (d || 1)) * 14 * f; pr.vz += ((pr.z - z) / (d || 1)) * 14 * f; pr.vy = 8 * f; pr.wx = rand(-10, 10); pr.wz = rand(-10, 10); }
    }
    this.alertPeds(x, z, 80, 'boom');
    hearGun(this, x, z, 120);
  }
  alertPeds(x: number, z: number, r: number, kind: 'gun' | 'boom' = 'gun') {
    for (const p of this.peds) {
      if (p.state === 'dead') continue;
      if (p.kind !== 'civ' && p.kind !== 'sunbather' && p.kind !== 'swimmer') continue;
      if (Math.hypot(p.x - x, p.z - z) < r) civReact(this, p, x, z, kind);
    }
  }

  private die() {
    const pl = this.pl;
    pl.dead = true; pl.deadT = 0; this.slow = 0.35;
    this.audio.wasted(); this.audio.honk(false);
    if (this.inCar) this.exitCar();
    this.endSide('Öldün');
    this.respawnT = 4.2;
    if (this.mActive) { this.mActive = false; this.retryT = 7.5; this.dialog.active = false; this.subtitle = null; this.hud.objective = ''; this.hud.timer = -1; this.ms.timer = -1; }
    this.hud.wasted = true; this.hud.mode = 'dead';
    this.emitHud(true);
  }
  private respawn() {
    const pl = this.pl;
    pl.dead = false; pl.hp = 100; pl.armor = 0; this.slow = 1; this.hurt = 0;
    const fee = Math.min(this.money, Math.floor(100 + this.money * 0.1));
    this.spend(fee);
    pl.model.rig.rotation.x = 0; pl.model.rig.position.set(0, 0, 0);
    const hs = this.spotById('hospital');
    if (hs) this.teleportPlayer(hs.x, hs.z + 2.5, Math.PI); else this.teleportPlayer(-10, 10, 0);
    this.stars = 0; this.unseenT = 0;
    this.hud.wasted = false; this.hud.mode = 'playing';
    this.toast(`Hastane masrafı: -$${fee}`);
    this.startDialog([['Doktor', pick(['Şanslısın, zor kurtardık. Faturayı kasaya bırak.', 'Bir daha bu kadar şanslı olmayabilirsin dostum.', 'Seni sedyede getirdiler. Biraz yavaşla, olur mu?'])]], false);
    this.emitHud(true);
  }

  // ---------------------------------------------------------------- polis & arananlar
  private lastSeen = { x: 0, z: 0 };
  private roadblockT = 0;
  /** 3+ yıldızda oyuncunun ilerlediği yönde, ilerideki kavşağa park etmiş barikat aracı. */
  private spawnRoadblock() {
    const v = this.targetVel;
    const sp = Math.hypot(v.x, v.z);
    const fx = sp > 0.5 ? v.x / sp : Math.sin(this.camYaw), fz = sp > 0.5 ? v.z / sp : Math.cos(this.camYaw);
    const [sx, sz] = ROADS.snap(this.targetPos.x + fx * 65, this.targetPos.z + fz * 65);
    const yaw = Math.atan2(fx, fz) + Math.PI / 2;
    const c = this.spawnCar('police', 0x15151a, sx, sz, yaw, 'none', 'idle', true);
    c.hand = true; c.brake = 1; c.throttle = 0; c.accel = 0;
    this.toast('Önünde yol kesme: polis barikatı!');
    this.phoneAddMsg('Polis', 'Takipteki araç için yol kesme kuruldu.');
  }
  addWanted(n: number) {
    if (n > this.stars) {
      this.stars = Math.min(5, n);
      this.unseenT = 0; this.copSpawnT = this.stars <= 2 ? 7 : 4; // ilk ekip gecikmeli gelir (aşamalı yaklaşma)
      this.audio.star();
      this.toast(`★ Arananlar seviyesi: ${this.stars}`);
    }
  }
  private updatePolice(dt: number) {
    const pl = this.pl;
    const cops = this.cars.filter((c) => c.police && !c.dead && c.driver === 'cop');
    if (this.stars > 0 && !pl.dead) {
      const desired = [0, 1, 2, 3, 4, 6][this.stars];
      this.copSpawnT -= dt;
      if (cops.length < desired && this.copSpawnT <= 0) {
        this.copSpawnT = 7 - this.stars * 0.8; // aynı anda yığılma yok: araçlar arka arkaya, uzaktan gelir
        const r = this.roadPoint(170, 260);
        if (r) {
          const c = this.spawnCar('police', 0x15151a, r.x, r.z, r.yaw, 'cop', 'chase');
          c.prevA = r.a0; c.prevB = r.b0; c.nodeA = r.a1; c.nodeB = r.b1; c.accel *= 1.1;
          c.vx = Math.sin(r.yaw) * 12; c.vz = Math.cos(r.yaw) * 12;
        }
      }
      let seen = false;
      for (const c of cops) {
        const d = Math.hypot(c.x - this.targetPos.x, c.z - this.targetPos.z);
        if (d < 30 || (d < 85 && !lineBlocked(this.col, c.x, c.z, this.targetPos.x, this.targetPos.z, 0.8))) seen = true; // görüş hattı kesilince gözden kaybolursun
        if (d > 340) { this.removeCar(c); continue; }
        // yaya polis çıkarma
        if (!this.inCar && d < 24 && Math.hypot(c.vx, c.vz) < 9 && !c.copsSpawned && this.peds.filter((q) => q.kind === 'cop' && q.state !== 'dead').length < 2 + this.stars * 2) {
          c.copsSpawned = true; c.mode = 'idle'; c.driver = 'none'; c.hand = true;
          const n = this.stars >= 3 ? 3 : 2;
          for (let i = 0; i < n; i++) {
            const lx = Math.cos(c.yaw), lz = -Math.sin(c.yaw);
            const p = this.spawnPed('cop', c.x + lx * (2.2 + i * 0.8), c.z + lz * (2.2 + i * 0.8), { weapon: this.stars >= 4 && i === 0 ? 2 : 1 });
            p.state = this.stars >= 3 ? 'attack' : 'arrest'; p.hostile = true; p.hp = this.stars >= 4 ? 130 : 100; p.maxHp = p.hp;
          }
        }
        // araçtan ateş
        if (this.stars >= 3 && d < 38 && c.driver === 'cop' && this.inCar) {
          c.shootCd -= dt;
          if (c.shootCd <= 0 && !pl.dead) {
            c.shootCd = rand(0.9, 1.6);
            const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
            this.shootAtPlayer(new THREE.Vector3(c.x + fx * 1.5, c.y + 1.2, c.z + fz * 1.5), d, 5, 1);
          }
        }
      }
      for (const p of this.peds) {
        if (p.kind === 'cop' && p.state !== 'dead') {
          if (!p.hostile) { p.hostile = true; p.warned = false; p.state = this.stars >= 3 ? 'attack' : 'arrest'; }
          { const dd = Math.hypot(p.x - pl.x, p.z - pl.z); if (dd < 25 || (dd < 70 && !lineBlocked(this.col, p.x, p.z, pl.x, pl.z, 0.8))) seen = true; }
        }
      }
      if (seen) { this.unseenT = 0; this.lastSeen.x = this.targetPos.x; this.lastSeen.z = this.targetPos.z; }
      else this.unseenT += dt;
      // Görüş kaybolunca polis son görülen noktayı araştırır; 3+ yıldızda öne barikat kurulur.
      this.roadblockT -= dt;
      if (this.stars >= 3 && this.unseenT > 1.5 && this.roadblockT <= 0) { this.roadblockT = 16; this.spawnRoadblock(); }
      if (this.unseenT > 9) {
        this.unseenT = 0; this.stars--;
        if (this.stars <= 0) { this.stars = 0; this.toast('Polisten kurtuldun!'); }
      }
    } else if (this.stars === 0) {
      for (const c of cops) { c.driver = 'ai'; c.mode = 'traffic'; const na = nearestNode(c.x), nb = nearestNode(c.z); c.prevA = na; c.prevB = nb; c.nodeA = na; c.nodeB = nb; pickNext(c); }
      for (const p of this.peds) {
        if (p.kind === 'cop' && p.state !== 'dead' && p.hostile) {
          p.hostile = false; p.state = 'walk'; p.tu = nearestSide(p.x); p.tv = nearestSide(p.z); p.pu = p.tu; p.pv = p.tv; pickPedNext(p);
        }
      }
    }
  }

  // ---------------------------------------------------------------- etkileşimler
  private carInteractions(dt: number) {
    const pl = this.pl;
    for (const c of this.cars) {
      const sp = Math.hypot(c.vx, c.vz);
      if (sp < 3 || c.dead && sp < 5) continue;
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
      const hl = c.halfLen + 0.25, hw = c.halfW + 0.3;
      for (const p of this.peds) {
        if (p.state === 'dead' || p.kind === 'ally') continue;
        const dx = p.x - c.x, dz = p.z - c.z;
        if (Math.abs(dx) > 5 || Math.abs(dz) > 5) continue;
        const lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
        if (Math.abs(lf) < hl && Math.abs(lr) < hw) {
          const dir = new THREE.Vector3(c.vx / sp, 0, c.vz / sp);
          this.damagePed(p, sp * 8, dir, c.driver === 'player');
          if ((p.state as Ped['state']) === 'dead') { p.vx = c.vx * 0.9; p.vz = c.vz * 0.9; p.vy = 3 + sp * 0.12; }
          else { p.vx = dir.x * 3; p.vz = dir.z * 3; }
          c.vx *= 0.985; c.vz *= 0.985;
          this.audio.bodyHit(clamp(sp / 20, 0.3, 1));
          if (c.driver === 'player') this.shake = Math.max(this.shake, 0.25);
        }
      }
      if (!this.inCar && !pl.dead && c.driver !== 'player') {
        const dx = pl.x - c.x, dz = pl.z - c.z;
        const lf = dx * fx + dz * fz, lr = dx * rx + dz * rz;
        if (Math.abs(lf) < hl && Math.abs(lr) < hw && pl.y < c.y + 1.2 && sp > 4 && this.time - this.carHitT > 1.2) {
          this.carHitT = this.time; this.hurtPlayer(Math.min(sp * 1.1, 32)); if (!pl.dead && sp > 5) { this.downMax = this.downT = clamp(sp * 0.06, 0.5, 1.3); } pl.vx = (c.vx / sp) * 3.5; pl.vz = (c.vz / sp) * 3.5; pl.vy = 1.2; c.vx *= 0.9; c.vz *= 0.9;
          this.audio.bodyHit(1); this.shake = Math.max(this.shake, 0.5);
        }
      }
    }
    void dt;
  }

  /** Duran/yavaş araçlar katıdır: oyuncu ve NPC içinden geçemez (hızlı araç zaten çarpar). */
  private carSolids() {
    const pl = this.pl;
    for (const c of this.cars) {
      if (c.type === 'boat' || (c.driver !== 'none' && Math.hypot(c.vx, c.vz) > 3)) continue;
      const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), r = c.halfW * 0.92, ext = c.halfLen - r, n = Math.max(2, Math.ceil(ext * 2 / (r * 1.3)) + 1);
      const reach = c.halfLen + 2;
      const push = (obj: { x: number; z: number }, rad: number) => {
        if (Math.abs(obj.x - c.x) > reach || Math.abs(obj.z - c.z) > reach) return;
        for (let k = 0; k < n; k++) {
          const o = -ext + (2 * ext * k) / (n - 1), cx = c.x + fx * o, cz = c.z + fz * o;
          const dx = obj.x - cx, dz = obj.z - cz, d = Math.hypot(dx, dz), min = r + rad;
          if (d < min) { const s2 = d > 0.001 ? (min - d) / d : 0; obj.x += (d > 0.001 ? dx : 1) * (d > 0.001 ? s2 : min); obj.z += dz * s2; }
        }
      };
      if (!this.inCar && !pl.dead && pl.y < c.y + 1.4) push(pl, 0.35);
      for (const p of this.peds) { if (p.state === 'dead' || p.kind === 'ally' || p.kind === 'swimmer' || p.y > c.y + 1.4) continue; push(p, 0.35); }
    }
  }

  private updateProps(dt: number) {
    for (const pr of this.world.props) {
      if (!pr.awake) {
        // araç/oyuncu temasını kontrol et
        for (const c of this.cars) {
          if (Math.abs(c.x - pr.x) > 4 || Math.abs(c.z - pr.z) > 4) continue;
          const sp = Math.hypot(c.vx, c.vz);
          if (sp < 1.5) continue;
          const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
          for (const o of circlesOf(c)) {
            const cx = c.x + fx * o, cz = c.z + fz * o;
            if (Math.hypot(pr.x - cx, pr.z - cz) < c.halfW + pr.r) {
              pr.awake = true; pr.vx = c.vx * 1.1 + rand(-1, 1); pr.vz = c.vz * 1.1 + rand(-1, 1); pr.vy = 2 + sp * 0.15; pr.wx = rand(-9, 9); pr.wz = rand(-9, 9);
              this.audio.impact(0.5);
            }
          }
        }
        if (Math.hypot(pr.x - this.pl.x, pr.z - this.pl.z) < 0.8 && Math.hypot(this.pl.vx, this.pl.vz) > 3) { pr.awake = true; pr.vx = this.pl.vx * 0.8; pr.vz = this.pl.vz * 0.8; pr.vy = 2; pr.wx = rand(-6, 6); pr.wz = rand(-6, 6); }
        continue;
      }
      pr.vy -= 22 * dt;
      pr.x += pr.vx * dt; pr.y += pr.vy * dt; pr.z += pr.vz * dt;
      const gh = groundHeight(pr.x, pr.z);
      if (pr.y < gh) { pr.y = gh; if (pr.vy < -2) pr.vy = -pr.vy * 0.35; else pr.vy = 0; pr.vx *= 0.8; pr.vz *= 0.8; pr.wx *= 0.7; pr.wz *= 0.7; }
      const pt = { x: pr.x, z: pr.z }; const hit = { nx: 0, nz: 0, pen: 0 };
      if (resolveCircle(this.col, pt, pr.r, hit)) { pr.x = pt.x; pr.z = pt.z; const d = pr.vx * hit.nx + pr.vz * hit.nz; if (d < 0) { pr.vx -= 1.6 * d * hit.nx; pr.vz -= 1.6 * d * hit.nz; } }
      pr.mesh.rotation.x += pr.wx * dt; pr.mesh.rotation.z += pr.wz * dt;
      pr.mesh.position.set(pr.x, pr.y, pr.z);
      if (pr.y <= gh + 0.01 && Math.hypot(pr.vx, pr.vz) < 0.3) {
        pr.awake = false; pr.vx = pr.vz = 0;
        pr.mesh.rotation.x = Math.round(pr.mesh.rotation.x / (Math.PI / 2)) * (Math.PI / 2); pr.mesh.rotation.z = Math.round(pr.mesh.rotation.z / (Math.PI / 2)) * (Math.PI / 2);
        if (Math.abs(Math.sin(pr.mesh.rotation.x)) > 0.5 || Math.abs(Math.sin(pr.mesh.rotation.z)) > 0.5) pr.y += 0.3;
        pr.mesh.position.y = pr.y;
      }
    }
  }

  private updatePickups(dt: number) {
    const pl = this.pl;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const p = this.pickups[i];
      p.t += dt; p.life -= dt;
      const g = (p as Pickup & { group: THREE.Group }).group;
      p.mesh.rotation.y += dt * 2;
      g.position.y = groundHeight(p.x, p.z) + 0.8 + Math.sin(p.t * 2.5) * 0.12;
      const d = Math.hypot(pl.x - p.x, pl.z - p.z);
      if (p.life <= 0 || (!p.keep && d > 250)) { this.removePickup(p); continue; }
      const r = this.inCar ? 3.2 : 1.7;
      if (d < r && !pl.dead) this.collect(p);
    }
  }
  private collect(p: Pickup) {
    const pl = this.pl;
    switch (p.kind) {
      case 'cash': this.earn(p.value); this.audio.cash(); this.toast(`+$${p.value}`); break;
      case 'health': if (pl.hp >= 100) return; pl.hp = Math.min(100, pl.hp + 50); this.audio.pickup(); this.toast('Can +50'); break;
      case 'armor': if (pl.armor >= 100) return; pl.armor = 100; this.audio.pickup(); this.toast('Zırh'); break;
      case 'ammo': for (let i = 1; i < 5; i++) if (pl.owned[i]) pl.reserve[i] = Math.min(240, pl.reserve[i] + Math.max(1, WEAPONS[i].mag) * (i === 4 ? 1 : 2)); this.audio.pickup(); this.toast('Cephane'); break;
      case 'weapon': this.giveWeapon(p.weapon || 1, p.value); break;
      case 'bag': this.earn(p.value); this.ms.bagMoney += p.value; this.ms.bags++; this.audio.cash(); this.toast(`Para çantası +$${p.value}`); break;
      case 'package': { if (this.packagesFound.has(p.value)) break; this.packagesFound.add(p.value); this.earn(500); this.audio.cash(); const n = this.packagesFound.size; this.toast(`Gizli paket ${n}/${this.pkgPos.length} · +$500`); if (n === 10) { this.earn(5000); this.toast('10 paket bonusu: +$5.000'); } if (n === this.pkgPos.length) { this.earn(25000); this.toast('Tüm paketler! +$25.000'); } break; }
      case 'case': this.ms.caseGot = true; this.audio.pickup(); this.toast('Çantayı aldın!'); break;
    }
    this.removePickup(p);
  }

  private updateSpawns(dt: number) {
    const pl = this.pl;
    // Gölge atanlar mesafeyle sınırlı: uzak araçlar gölge geçişinden çıkar (0.25 s'de bir).
    // Pedlerin gölgesi peds.ts'te (40 m) yönetiliyor; burada tekrar edilmez.
    this.shadowCullT -= dt;
    if (this.shadowCullT <= 0) {
      this.shadowCullT = 0.25;
      for (const c of this.cars) setShadow(c.model.group, !c.dead && Math.hypot(c.x - pl.x, c.z - pl.z) < 70);
    }
    this.spawnT -= dt; this.pedSpawnT -= dt;
    const normal = this.cars.filter((c) => !c.keep && !c.police);
    if (this.spawnT <= 0 && normal.length < this.gfx.traffic) { this.spawnT = 0.7; this.spawnTraffic(110, 260); }
    if (this.stars === 0 && this.spawnT <= 0 && Math.random() < 0.02) this.spawnTraffic(120, 260);
    if (this.pedSpawnT <= 0 && this.peds.filter((p) => p.kind === 'civ').length < Math.round(this.gfx.peds * ((this.hour >= 23 || this.hour < 5) ? 0.4 : (this.hour >= 21.5 || this.hour < 6.5) ? 0.65 : 1))) { this.pedSpawnT = 0.5; this.spawnAmbientPed(55, 160); }
    if (this.stars === 0 && Math.random() < 0.004 && this.peds.filter((p) => p.kind === 'cop' && !p.hostile && p.state !== 'dead').length < 2) this.spawnAmbientCop(90, 170);
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (c.keep || c === this.inCar) continue;
      const d = Math.hypot(c.x - pl.x, c.z - pl.z);
      if (d > 330 || (c.dead && c.exploded && d > 90 && c.burn > 12) || (c.dead && d > 150)) this.removeCar(c);
      else if (c.driver === 'none' && !c.dead && d > 190) this.removeCar(c);
    }
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i];
      const d = Math.hypot(p.x - pl.x, p.z - pl.z);
      if (p.state === 'dead' && p.deadT > (this.incidents.active('ambulance') || this.incidents.active('police') ? 150 : 40)) this.removePed(p);
      else if (!p.keep && p.kind !== 'cop' && d > 190) this.removePed(p);
      else if (p.kind === 'cop' && d > 280) this.removePed(p);
    }
    if (this.mode === 'playing' && !this.pl.dead && this.respawnT > 0) {
      // (ölü sayaç aşağıda)
    }
    if (pl.dead) {
      this.respawnT -= dt / this.slow;
      if (this.respawnT <= 0) this.respawn();
    }
    if (this.retryT > 0 && !pl.dead) {
      this.retryT -= dt;
      if (this.retryT <= 0) this.startMission(this.mIdx, true);
    }
  }

  // ---------------------------------------------------------------- diyalog & görevler
  startDialog(lines: [string, string][], blocking = true, focus?: () => [number, number]) {
    this.dialog = { active: true, lines, i: 0, t: 0, blocking, focus, blipT: 0 };
    this.subtitle = { speaker: lines[0][0], text: lines[0][1] };
    this.dialogSkip = false;
    this.emitHud(true);
  }
  private updateDialog(dt: number) {
    const d = this.dialog;
    if (!d.active) return;
    d.t += dt; d.blipT -= dt;
    const text = d.lines[d.i][1];
    const dur = 1.9 + text.length * 0.052;
    if (d.blipT <= 0 && d.t < dur - 0.3) { d.blipT = 0.08; this.audio.blip(Math.random() * (d.lines[d.i][0] === 'Lale' ? 1.4 : 0.8) + (d.lines[d.i][0] === 'Lale' ? 0.4 : 0)); }
    if (d.t > dur || (this.dialogSkip && d.blocking && d.t > 0.4)) {
      d.i++; d.t = 0; this.dialogSkip = false;
      if (d.i >= d.lines.length) { d.active = false; this.subtitle = null; }
      else this.subtitle = { speaker: d.lines[d.i][0], text: d.lines[d.i][1] };
      this.emitHud(true);
    }
  }

  startMission(i: number, retry = false) {
    if (i >= this.missions.length) return;
    this.mIdx = i; this.sIdx = 0; this.stepStarted = false; this.mActive = true; this.storyDone = false;
    const m = this.missions[i];
    if (retry && !this.pl.owned.slice(1).some(Boolean)) this.giveWeapon(1, 48);
    if (retry) { this.stars = 0; this.dialog.active = false; this.subtitle = null; for (const p of [...this.pickups]) if (p.kind === 'bag' || p.kind === 'case') this.removePickup(p); }
    m.setup?.(retry);
    this.hud.mission = m.title;
    if (this.incidents) this.phoneAddMsg('Lale', `Yeni iş: ${m.title}`);
    this.hud.progress = '';
    this.setBanner(m.title, `Görev ${i + 1} / ${this.missions.length}`, 'info', 3.5);
  }
  private updateMissions(dt: number) {
    if (this.mDelay > 0) { this.mDelay -= dt; if (this.mDelay <= 0) this.startMission(this.mIdx); }
    if (!this.mActive) { this.markers = []; return; }
    const m = this.missions[this.mIdx];
    const step = m.steps[this.sIdx];
    if (!step) return;
    if (!this.stepStarted) { this.stepStarted = true; this.hud.objective = step.text; step.start?.(); }
    this.markers = step.markers ? step.markers() : [];
    if (!this.mActive) return;
    if (step.update(dt)) {
      this.sIdx++; this.stepStarted = false;
      if (this.sIdx >= m.steps.length) this.completeMission();
    }
  }
  private completeMission() {
    const m = this.missions[this.mIdx];
    this.mActive = false; this.markers = [];
    this.earn(m.reward); this.ms.bagMoney = 0;
    this.audio.missionPass();
    this.hud.objective = ''; this.hud.timer = -1; this.hud.progress = '';
    this.mIdx++;
    if (this.mIdx < this.missions.length) {
      this.saveGame(true);
      this.setBanner('GÖREV TAMAMLANDI', `${m.title}  ·  +$${m.reward.toLocaleString('tr-TR')}`, 'pass', 5);
      this.mDelay = 7;
      this.hud.objective = 'Bir sonraki görev hazırlanıyor...';
    } else {
      this.storyDone = true; this.saveGame(true);
      this.setBanner('HİKAYE TAMAMLANDI', `${m.title}  ·  +$${m.reward.toLocaleString('tr-TR')}`, 'pass', 7);
      this.hud.mission = 'Serbest Dolaşım';
      this.hud.objective = 'Şehir senin! Araç çal, silah topla, polisten kaç.';
    }
  }
  failMission(reason: string) {
    if (!this.mActive) return;
    this.mActive = false; this.markers = [];
    this.audio.missionFail();
    this.setBanner('GÖREV BAŞARISIZ', reason, 'fail', 4.5);
    this.hud.objective = ''; this.hud.timer = -1; this.ms.timer = -1;
    this.dialog.active = false; this.subtitle = null;
    this.retryT = 5.5;
  }

  // ---------------------------------------------------------------- kamera
  private updateCamera(dt: number) {
    const cam = this.camera, pl = this.pl;
    const t = this.clockT;
    let fov = 62;
    if (this.mode === 'menu') {
      const x = -338 + Math.sin(t * 0.07) * 8, z = 14 + Math.sin(t * 0.05) * 10;
      cam.position.set(x, 3.6 + Math.sin(t * 0.11) * 0.5, z);
      cam.lookAt(-470, 14 + Math.sin(t * 0.09) * 4, -40 + Math.sin(t * 0.06) * 45);
      cam.fov = 58; cam.updateProjectionMatrix();
      this.camPos.copy(cam.position);
      return;
    }
    const dlg = this.dialog.active && this.dialog.blocking;
    const k = this.keys;
    if (dlg) {
      const f = this.dialog.focus ? this.dialog.focus() : [pl.x, pl.z];
      this.cineFocus.lerp(_camLook.set(f[0], pl.y + 1.4, f[1]), Math.min(1, 3 * dt));
      this.cineA += dt * 0.1;
      const r = 4.6, desired = new THREE.Vector3(this.cineFocus.x + Math.sin(this.cineA) * r, this.cineFocus.y + 0.4 + Math.sin(this.cineA * 0.7) * 0.4, this.cineFocus.z + Math.cos(this.cineA) * r);
      if (this.cam0) { this.cam0.lerp(desired, Math.min(1, 2.5 * dt)); } else this.cam0 = desired.clone();
      cam.position.copy(this.cam0);
      cam.lookAt(this.cineFocus);
      cam.fov = 48; cam.updateProjectionMatrix();
      return;
    } else {
      if (this.cam0) { this.cineA = Math.atan2(cam.position.x - pl.x, cam.position.z - pl.z); }
      this.cam0 = null;
      this.cineFocus.set(pl.x, pl.y + 1.4, pl.z);
    }
    if (pl.dead) {
      this.cineA += dt * 0.25;
      cam.position.set(pl.x + Math.sin(this.cineA) * 5, pl.y + 6 + pl.deadT, pl.z + Math.cos(this.cineA) * 5);
      cam.lookAt(pl.x, pl.y + 0.5, pl.z);
      return;
    }
    const kp = this.camKick;
    const cp = clamp(this.camPitch + kp, -1.2, 1.15);
    let pivot: THREE.Vector3, dist: number, shoulder = 0;
    let yaw = this.camYaw;
    const car = this.inCar;
    if (car) {
      const vF = car.vx * Math.sin(car.yaw) + car.vz * Math.cos(car.yaw);
      const speed = Math.hypot(car.vx, car.vz);
      if (this.mouseIdle > 1.2 && !k.has('ArrowLeft') && !k.has('ArrowRight')) {
        const tgt = vF > 4 ? Math.atan2(car.vx, car.vz) * 0.55 + car.yaw * 0.45 : car.yaw;
        this.camYaw += angleDiff(this.camYaw, tgt) * Math.min(1, 3.2 * dt);
        this.camPitch = damp(this.camPitch, -0.16, 2, dt);
      }
      yaw = this.camYaw;
      pivot = _camPivot.set(car.x, car.y + (car.type === 'moto' ? 1.05 : 1.3), car.z);
      // motosiklette kamera daha yakın: motor hissi
      dist = (car.type === 'moto' ? (this.camMode === 1 ? 4.2 : 5.4) : (this.camMode === 1 ? 5.6 : 7.6)) + Math.min(speed, 55) * 0.05;
      fov = 62 + Math.min(speed, 60) * 0.32;
      if (this.camMode === 2) {
        pivot.set(car.x + Math.sin(car.yaw) * 0.4, car.y + 1.2, car.z + Math.cos(car.yaw) * 0.4); dist = 0.01; fov = 74 + Math.min(speed, 60) * 0.2;
        yaw = car.yaw + (this.camYaw - car.yaw) * 0.0; this.camYaw = damp(this.camYaw, car.yaw, 4, dt);
      }
    } else {
      pivot = _camPivot.set(pl.x, pl.y + (this.swimming ? 1.9 : 1.75), pl.z);
      if (this.camMode === 3) {
        // birinci şahıs: göz hizasından; gövde kapalı (animatePlayer)
        pivot.set(pl.x, pl.y + (this.swimming ? 1.42 : 1.62), pl.z);
        dist = 0.01; shoulder = 0; fov = pl.aiming ? 56 : 74;
      } else {
        dist = pl.aiming ? 2.4 : 4.6; shoulder = pl.aiming ? 0.85 : 0.55;
        fov = pl.aiming ? 48 : 62;
      }
    }
    const F = _camF.set(Math.sin(yaw) * Math.cos(cp), Math.sin(cp), Math.cos(yaw) * Math.cos(cp));
    const R = _camR.set(-Math.cos(yaw), 0, Math.sin(yaw));
    const desired = _camDesired.copy(pivot).addScaledVector(F, -dist).addScaledVector(R, shoulder);
    // çarpışma
    const dv = _camDv.copy(desired).sub(pivot);
    const len = dv.length();
    if (len > 0.1) {
      dv.divideScalar(len);
      const tHit = rayWorld(this.col, pivot.x, pivot.y, pivot.z, dv.x, dv.y, dv.z, len + 0.4);
      if (tHit < len + 0.4) desired.copy(pivot).addScaledVector(dv, Math.max(1.0, tHit - 0.4));
    }
    desired.y = Math.max(desired.y, 0.5 + groundHeight(desired.x, desired.z), WATER_Y + 0.55);
    if (this.introT > 0) {
      const k = clamp(1 - this.introT / 1.6, 0, 1), e = k * k * (3 - 2 * k);
      desired.set(this.pl.x + 55 * (1 - e), desired.y + 26 * (1 - e), this.pl.z + 55 * (1 - e));
    }
    if (car) this.camPos.lerp(desired, Math.min(1, 14 * dt)); else this.camPos.lerp(desired, Math.min(1, 24 * dt));
    if (this.camMode === 2 && car) this.camPos.copy(desired);
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.35;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
    }
    const look = _camLook.copy(pivot).addScaledVector(R, shoulder).addScaledVector(F, 30);
    cam.lookAt(look);
    if (cam.aspect < 1) fov *= 1 + Math.min(0.55, (1 - cam.aspect) * 0.9); // dikey ekranda görüş alanını genişlet
    cam.fov = damp(cam.fov, Math.min(fov, 100), 6, dt); cam.updateProjectionMatrix();
  }
  private cam0: THREE.Vector3 | null = null;

  private updateLights(dt: number) {
    this.muzzleLight.intensity = Math.max(0, this.muzzleLight.intensity - dt * 900);
    this.boomLight.intensity = Math.max(0, this.boomLight.intensity - dt * 450);
    beamMat.opacity = 0.012 + 0.03 * this.world.night;
    // polis ışıkları
    let near: Car | null = null, nd = 90;
    if (this.stars > 0) for (const c of this.cars) if (c.police && !c.dead && (c.driver === 'cop' || c.driver === 'player')) {
      const d = Math.hypot(c.x - this.camera.position.x, c.z - this.camera.position.z);
      if (d < nd) { nd = d; near = c; }
    }
    const f = Math.floor(this.time * 7) % 2;
    this.copLights.forEach((l, i) => {
      if (near) { l.position.set(near.x + (i ? 0.5 : -0.5), near.y + 2.4, near.z); l.intensity = (f === i ? 120 : 8) * (0.5 + this.world.night); }
      else l.intensity = 0;
    });
    // far
    const c = this.inCar;
    this.headSpots.forEach((s, i) => {
      if (c && this.world.night > 0.15 && !c.dead) {
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw), rx = -fz, rz = fx;
        const side = i ? 1 : -1;
        s.position.set(c.x + fx * 2 + rx * 0.6 * side, c.y + 0.7, c.z + fz * 2 + rz * 0.6 * side);
        s.target.position.set(c.x + fx * 25 + rx * 0.6 * side, c.y, c.z + fz * 25 + rz * 0.6 * side);
        s.target.updateMatrixWorld();
        s.intensity = 140 * this.world.night;
      } else s.intensity = 0;
    });
  }

  // ---------------------------------------------------------------- ses
  private camFwd = new THREE.Vector3();
  private occlCache = new Map<string, { t: number; v: boolean }>();
  /** Dünya sesi için oklüzyon: kamera→kaynak ışını (0.3 s önbellek, sınırlı sayıda). */
  private occluded(x: number, z: number): boolean {
    const key = ((x * 0.25) | 0) + ':' + ((z * 0.25) | 0);
    const c = this.occlCache.get(key);
    if (c && this.time - c.t < 0.3) return c.v;
    if (this.occlCache.size > 48) this.occlCache.clear();
    const cam = this.camera.position;
    const v = lineBlocked(this.col, cam.x, cam.z, x, z, Math.max(1.2, cam.y));
    this.occlCache.set(key, { t: this.time, v });
    return v;
  }
  private updateAudio(dt: number) {
    const a = this.audio;
    if (!a.started) return;
    const cam = this.camera;
    this.camFwd.set(0, 0, -1).applyQuaternion(cam.quaternion);
    a.setListener(
      { x: cam.position.x, y: cam.position.y, z: cam.position.z },
      { x: this.camFwd.x, y: this.camFwd.y, z: this.camFwd.z },
    );
    const c = this.inCar;
    a.setRadioLevel(!!c);
    if (c && !c.dead) {
      const vF = Math.abs(c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw));
      a.setEngine(vF, Math.max(0, c.throttle), true);
      a.setSkid(c.skid);
    } else { a.setEngine(0, 0, false); a.setSkid(0); }
    // Ağır kısım (araç/ped taraması, sıralama) 10 Hz'de bir; motor sesi her adımda güncel kalır.
    this.audT -= dt;
    if (this.audT > 0) return;
    this.audT = 0.1;
    // en yakın ekip aracı → konumsal siren
    let sd = 1e9, sp: { x: number; z: number } | null = null;
    for (const o of this.cars) if ((o.police || o.type === 'ambulance' || o.type === 'firetruck') && !o.dead && (o.mode === 'dispatch' || (this.stars > 0 && o.driver === 'cop'))) {
      const d = Math.hypot(o.x - cam.position.x, o.z - cam.position.z);
      if (d < sd) { sd = d; sp = { x: o.x, z: o.z }; }
    }
    a.setSiren(clamp(1 - sd / 150, 0, 1), sp ? { x: sp.x, y: 1.5, z: sp.z } : undefined);
    // yakın araç motorları (kendi aracı hariç, en yakın 3) — kopyasız seçim
    let n1 = -1, n2 = -1, n3 = -1, d1 = 1e9, d2 = 1e9, d3 = 1e9;
    for (let i = 0; i < this.cars.length; i++) {
      const o = this.cars[i];
      if (o === c || o.dead) continue;
      if (Math.abs(o.x - cam.position.x) > 90 || Math.abs(o.z - cam.position.z) > 90) continue;
      const d = Math.hypot(o.x - cam.position.x, o.z - cam.position.z);
      if (d < d1) { d3 = d2; n3 = n2; d2 = d1; n2 = n1; d1 = d; n1 = i; }
      else if (d < d2) { d3 = d2; n3 = n2; d2 = d; n2 = i; }
      else if (d < d3) { d3 = d; n3 = i; }
    }
    const near: { x: number; z: number; speed: number; throttle: number; yaw: number }[] = [];
    for (const idx of [n1, n2, n3]) {
      if (idx < 0) continue;
      const o = this.cars[idx];
      near.push({ x: o.x, z: o.z, speed: Math.hypot(o.vx, o.vz), throttle: Math.max(0, o.throttle), yaw: o.yaw });
    }
    a.setTraffic(near);
    const px = this.pl.x;
    // deniz sesi gerçek kıyı uzaklığından (eskiden yalnız x'e bakıyordu: şehirde bile deniz sesi vardı)
    const water = clamp(1 - shoreDist(px, this.pl.z) / 95, 0, 1);
    let nCars = 0, nPeds = 0;
    for (const o of this.cars) if (Math.abs(o.x - cam.position.x) < 60 && Math.abs(o.z - cam.position.z) < 60) nCars++;
    for (const p of this.peds) if (Math.abs(p.x - cam.position.x) < 30 && Math.abs(p.z - cam.position.z) < 30 && p.state !== 'dead') nPeds++;
    const indoor = !!(this.interior?.inside || this.cafe?.inside || this.venues?.inside);
    a.updateAmbient(0.1, { night: this.world.night, water, speed: c ? Math.hypot(c.vx, c.vz) : 0, indoors: indoor, nearCars: nCars, nearPeds: nPeds });
  }
  private audT = 0;

  // ---------------------------------------------------------------- HUD
  private emitHud(force = false) {
    void force;
    const pl = this.pl, h = this.hud, c = this.inCar;
    const w = WEAPONS[pl.weapon];
    h.money = this.money; h.hp = Math.max(0, Math.round(pl.hp)); h.armor = Math.round(pl.armor);
    h.stars = this.stars; h.starsFlash = this.stars > 0 && this.unseenT > 0.5;
    h.weapon = { id: w.id, name: w.name, mag: pl.mag[w.id], reserve: pl.reserve[w.id], reloading: pl.reloadT > 0 };
    h.inCar = !!c;
    if (c) {
      const vF = c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw);
      h.speed = Math.round(Math.abs(vF) * 3.6);
      const gears = [0, 9, 17, 26, 36, 50, 80]; let g = 0; while (g < 5 && Math.abs(vF) > gears[g + 1]) g++;
      h.gear = vF < -0.5 ? -1 : Math.abs(vF) < 0.5 ? 0 : g + 1;
      h.carHp = Math.round(clamp(c.hp / c.maxHp, 0, 1) * 100);
    }
    h.radio = STATIONS[this.audio.station];
    h.clock = this.clock();
    h.subtitle = this.subtitle;
    h.cine = this.dialog.active && this.dialog.blocking && this.mode === 'playing';
    h.intro = Math.min(1, Math.max(0, this.introT / 1.6));
    h.banner = this.banner ? { title: this.banner.title, sub: this.banner.sub, kind: this.banner.kind } : null;
    h.toasts = this.toasts.map((t) => ({ id: t.id, text: t.text }));
    h.area = this.lastArea; h.areaKey = this.areaKey;
    h.aiming = pl.aiming; h.armed = pl.weapon !== 0 && !c; h.hit = this.hitT > 0; h.hurt = this.hurt; h.speedFx = this.speedFx();
    h.night = this.world.night; h.timer = this.ms.timer > 0 && (this.mActive || !!this.side) ? this.ms.timer : -1;
    // etkileşim ipucu
    let prompt = '';
    if (this.mode === 'playing' && !pl.dead && !h.cine && !this.shop && this.bustedT <= 0) {
      const sp = this.nearSpot();
      if (c) prompt = sp ? `[F] ${sp.label}` : c.type === 'boat' ? '[F] Tekneden in' : '[F] Araçtan in';
      else {
        for (const o of this.cars) {
          if (o.dead) continue;
          if (Math.hypot(o.x - pl.x, o.z - pl.z) - o.halfLen * 0.5 < 4.6) { prompt = o.type === 'boat' ? '[F] Tekneye bin' : o.driver === 'none' ? '[F] Araca bin' : '[F] Aracı çal'; break; }
        }
        if (sp && (!prompt || Math.hypot(sp.x - pl.x, sp.z - pl.z) < 3)) prompt = `[F] ${sp.label}`;
      }
    }
    h.prompt = prompt;
    h.shop = this.shop?.state ?? null; h.swimming = this.swimming; h.arrest = clamp(this.arrestT / 2.4, 0, 1); h.busted = this.bustedT > 0;
    h.hasSave = this.saveExists; h.packages = `${this.packagesFound.size}/${this.pkgPos.length}`; h.side = this.side?.name ?? '';
    h.perf = this.perfOn ? this.perfText : '';
    h.mini = this.interior ? this.interior.view() : null;
    h.map = this.mapOpen; h.gps = this.gpsSummary; h.opts = { ...this.opts }; h.vol = { ...this.audio.vol }; h.binds = { ...this.binds };
    h.phone = { open: this.phoneOpen, incidents: this.incidents ? this.incidents.views() : [], msgs: this.phoneMsgs, people: this.peopleNearby(), places: this.placesNearby() };
    const bs = this.ms.boss; h.boss = bs && bs.state !== 'dead' && this.mActive ? { name: 'DIEGO', hp: Math.max(0, bs.hp / bs.maxHp) } : null;
    if (this.mode === 'playing') h.mode = pl.dead ? 'dead' : this.paused ? 'paused' : 'playing';
    this.onHud({ ...h });
  }

  // ---------------------------------------------------------------- minimap
  private buildMapCanvas() {
    const R = this.mapR, s = this.mapS * R, c = this.mapCanvas, g = c.getContext('2d')!;
    const ox = ISLAND.minX - 60, oz = ISLAND.minZ;
    const X = (x: number) => (x - ox) * s, Z = (z: number) => (z - oz) * s;
    const rr = (x: number, z: number, w: number, h: number, r: number) => { g.beginPath(); g.roundRect(X(x), Z(z), w * s, h * s, r * s); };
    // deniz: derin → sığ gradyan
    const sea = g.createLinearGradient(0, 0, c.width, 0); sea.addColorStop(0, '#5aa3d6'); sea.addColorStop(0.5, '#86c1e8'); sea.addColorStop(1, '#6db4e0');
    g.fillStyle = sea; g.fillRect(0, 0, c.width, c.height);
    // sığ su halkası + kıyı
    g.fillStyle = '#a8d8f0'; rr(ISLAND.minX - 18, ISLAND.minZ - 18, ISLAND.maxX - ISLAND.minX + 36, ISLAND.maxZ - ISLAND.minZ + 36, 40); g.fill();
    g.fillStyle = '#f1e6c3'; rr(ISLAND.minX, ISLAND.minZ, ISLAND.maxX - ISLAND.minX, ISLAND.maxZ - ISLAND.minZ, 30); g.fill();
    g.strokeStyle = '#d9c892'; g.lineWidth = 2 * R; g.stroke();
    // kara ve doğudaki Coastal Heights sırtı
    g.fillStyle = '#e4e1d4'; rr(-CITY_HALF - 40, -CITY_HALF - 40, CITY_HALF * 2 + 80, CITY_HALF * 2 + 80, 14); g.fill();
    g.fillStyle = '#d8d8c5'; g.beginPath();
    g.moveTo(X(322), Z(-193)); g.quadraticCurveTo(X(350), Z(-235), X(398), Z(-226));
    g.quadraticCurveTo(X(475), Z(-232), X(521), Z(-186)); g.quadraticCurveTo(X(540), Z(-122), X(518), Z(-48));
    g.quadraticCurveTo(X(541), Z(48), X(516), Z(169)); g.quadraticCurveTo(X(490), Z(228), X(420), Z(218));
    g.quadraticCurveTo(X(352), Z(231), X(322), Z(188)); g.closePath(); g.fill();
    g.strokeStyle = '#c0c1ad'; g.lineWidth = 2 * s; g.stroke();
    for (const hill of COASTAL_HILLS) {
      g.strokeStyle = '#a7b293'; g.lineWidth = 1.2 * s;
      for (const f of [0.42, 0.68, 0.9]) { g.beginPath(); g.arc(X(hill.x), Z(hill.z), hill.radius * f * s, 0, Math.PI * 2); g.stroke(); }
    }
    // bloklar
    for (let i = 0; i < 8; i++) for (let j = 0; j < 8; j++) {
      const bx = (i - 3.5) * P, bz = (j - 3.5) * P, w = P - 18;
      const park = (i === 3 && j === 4) || (i === 6 && j === 2) || (i === 1 && j === 1);
      const ind = (i <= 1 && j >= 6) || (i === 2 && j === 7) || (i === 0 && j === 5);
      const dt = i >= 2 && i <= 5 && j >= 2 && j <= 5;
      g.fillStyle = park ? '#bfe0a8' : ind ? '#d8d0c0' : dt ? '#cdd2de' : '#dedacb';
      rr(bx - w / 2, bz - w / 2, w, w, 4); g.fill();
      if (!park) { // bina kümeleri: ince açık gri kutular
        g.fillStyle = dt ? '#b9c0d0' : ind ? '#c4bba8' : '#cfc9b6';
        for (let k = 0; k < 5; k++) { const bw = w * 0.2, bh = w * 0.22, px = bx - w / 2 + 4 + ((k * 37 + i * 11 + j * 7) % 5) * (w - bw - 8) / 4, pz = bz - w / 2 + 4 + ((k * 53 + i * 5 + j * 13) % 4) * (w - bh - 8) / 3; g.fillRect(X(px), Z(pz), bw * s, bh * s); }
      } else { g.fillStyle = '#9ccd86'; for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(X(bx - w / 2 + 8 + ((k * 31) % 7) * (w - 16) / 6), Z(bz - w / 2 + 8 + ((k * 17) % 5) * (w - 16) / 4), 3 * s, 0, 7); g.fill(); } }
    }
    // yollar: ince çizgi (kenar çizgisi + beyaz iç)
    const roadsAt = (fn: (c: number) => void) => { for (let k = 0; k <= NB; k++) fn(roadC(k)); };
    const len = CITY_HALF + 18;
    for (const [col, wd] of [['#bdb8a8', 10.5], ['#ffffff', 8]] as const) {
      g.strokeStyle = col; g.lineWidth = wd * s; g.lineCap = 'butt';
      roadsAt((cc) => { g.beginPath(); g.moveTo(X(cc), Z(-len)); g.lineTo(X(cc), Z(len)); g.stroke(); g.beginPath(); g.moveTo(X(-len), Z(cc)); g.lineTo(X(len), Z(cc)); g.stroke(); });
    }
    // ana arterler: sarı-turuncu çizgi (merkez eksenler)
    g.strokeStyle = '#f6c667'; g.lineWidth = 3 * s;
    for (const cc of [roadC(NB / 2), roadC(2), roadC(6)]) { g.beginPath(); g.moveTo(X(cc), Z(-len)); g.lineTo(X(cc), Z(len)); g.stroke(); g.beginPath(); g.moveTo(X(-len), Z(cc)); g.lineTo(X(len), Z(cc)); g.stroke(); }
    // Coastal Heights'in kıvrımlı switchback yolları
    for (const [color, width] of [['#aaa99e', 10.5], ['#4b5154', 7.4]] as const) {
      g.strokeStyle = color; g.lineWidth = width * s; g.lineCap = 'round'; g.lineJoin = 'round';
      for (const road of COASTAL_ROAD_SAMPLES) {
        g.beginPath(); road.points.forEach((p, i) => i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))); g.stroke();
      }
    }
    g.strokeStyle = '#e9c96c'; g.lineWidth = 1.5 * s; g.setLineDash([3 * s, 3 * s]);
    for (const road of COASTAL_ROAD_SAMPLES) { g.beginPath(); road.points.forEach((p, i) => i ? g.lineTo(X(p.x), Z(p.z)) : g.moveTo(X(p.x), Z(p.z))); g.stroke(); }
    g.setLineDash([]); g.fillStyle = '#4c6455'; g.font = `bold ${10 * s}px Rajdhani, sans-serif`; g.textAlign = 'center';
    g.fillText('COASTAL HEIGHTS', X(431), Z(-204));
    // sahil yürüyüşü + iskele
    g.fillStyle = '#c9a477'; g.fillRect(X(-346), Z(-330), 14 * s, 660 * s); g.fillRect(X(-486), Z(-103), 60 * s, 7 * s);
    g.fillStyle = '#d9c892'; g.fillRect(X(-486), Z(-103), 60 * s, 7 * s);
  }
  private toMini(x: number, z: number, cx: number, cy: number, zoom: number, th: number): [number, number] {
    const dx = (x - this.targetPos.x) * this.mapS * zoom, dz = (z - this.targetPos.z) * this.mapS * zoom;
    return [cx + dx * Math.cos(th) - dz * Math.sin(th), cy + dx * Math.sin(th) + dz * Math.cos(th)];
  }
  private gpsRoute: [number, number][] | null = null; private gpsT = 0; private gpsKey = '';
  /** GPS: aktif görev işaretine ortak yol grafiğinden rota (1 sn'de bir; işaret değişince yenilenir). */
  private updateGps(dtS: number) {
    this.gpsT -= dtS; const m = this.gpsTarget();
    if (!m || this.mode !== 'playing') { this.gpsRoute = null; this.gpsKey = ''; this.gpsSummary = null; return; }
    const key = m[0].toFixed(0) + ',' + m[1].toFixed(0);
    if (this.gpsT > 0 && key === this.gpsKey) return;
    this.gpsT = 1; this.gpsKey = key;
    const d = Math.hypot(m[0] - this.targetPos.x, m[1] - this.targetPos.z);
    if (this.waypoint && d < 12) { this.waypoint = null; this.toast('Waypoint\'e ulaştın'); this.gpsRoute = null; this.gpsSummary = null; return; }
    this.gpsRoute = d < 45 ? null : ROADS.route(this.targetPos.x, this.targetPos.z, m[0], m[1]);
    if (!this.gpsRoute) { this.gpsSummary = null; return; }
    let len = 0; for (let i = 1; i < this.gpsRoute.length; i++) len += Math.hypot(this.gpsRoute[i][0] - this.gpsRoute[i - 1][0], this.gpsRoute[i][1] - this.gpsRoute[i - 1][1]);
    const v = this.inCar ? 16 : 5.5; this.gpsSummary = { dist: Math.round(len), eta: Math.max(1, Math.round(len / v / 60)), wp: !!this.waypoint };
  }
  /** İç mekan minimap: oda planı, noktalar, oyuncu oku (dönmez). */
  private drawRoomMap(g: CanvasRenderingContext2D, W: number, H: number) {
    const px = this.pl.x, pz = this.pl.z;
    let room: { x: number; z: number; hx: number; hz: number; name: string } | null = null;
    if (Math.abs(px - INT.x) < INT.hx + 2 && Math.abs(pz - INT.z) < INT.hz + 2) room = { ...INT, name: 'ARCADE' };
    else if (Math.abs(px - CAFE.x) < CAFE.hx + 2 && Math.abs(pz - CAFE.z) < CAFE.hz + 2) room = { ...CAFE, name: 'CAFÉ LUNA' };
    else for (const [k, v] of Object.entries(VENUES)) if (Math.abs(px - v.x) < v.hx + 2 && Math.abs(pz - v.z) < v.hz + 2) room = { x: v.x, z: v.z, hx: v.hx, hz: v.hz, name: k === 'gun' ? 'SİLAH DÜKKÂNI' : k === 'clothes' ? 'MODA BUTİK' : 'EV' };
    g.clearRect(0, 0, W, H); g.fillStyle = '#1b2230'; g.fillRect(0, 0, W, H);
    if (!room) return;
    const sc = Math.min((W - 24) / (room.hx * 2), (H - 30) / (room.hz * 2)), X = (x: number) => W / 2 + (x - room!.x) * sc, Z = (z: number) => H / 2 + 6 + (z - room!.z) * sc;
    g.fillStyle = '#e9e5da'; g.fillRect(X(room.x - room.hx), Z(room.z - room.hz), room.hx * 2 * sc, room.hz * 2 * sc);
    g.strokeStyle = '#5d6678'; g.lineWidth = 3; g.strokeRect(X(room.x - room.hx), Z(room.z - room.hz), room.hx * 2 * sc, room.hz * 2 * sc);
    for (const sp of this.spots) { if (Math.abs(sp.x - room.x) > room.hx || Math.abs(sp.z - room.z) > room.hz) continue; g.fillStyle = sp.color; g.strokeStyle = '#000'; g.lineWidth = 1.2; g.beginPath(); g.arc(X(sp.x), Z(sp.z), 4, 0, 7); g.fill(); g.stroke(); }
    g.font = '700 10px Rajdhani, sans-serif'; g.textAlign = 'center'; g.fillStyle = '#9aa7c0'; g.fillText(room.name, W / 2, 11);
    g.save(); g.translate(X(px), Z(pz)); g.rotate(-this.pl.yaw + Math.PI); g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -8); g.lineTo(5, 6); g.lineTo(0, 3); g.lineTo(-5, 6); g.closePath(); g.fill(); g.stroke(); g.restore();
  }
  private drawMinimap() {
    const el = this.getMini();
    if (!el) return;
    if (el !== this.miniEl) { this.miniEl = el; this.mapCtx = el.getContext('2d'); }
    const g = this.mapCtx;
    if (!g) return;
    const W = el.width, H = el.height, cx = W / 2, cy = H / 2;
    if (this.world.indoor) { this.drawRoomMap(g, W, H); return; }
    const out = (x: number, y: number, k: number) => x < k || y < k || x > W - k || y > H - k;
    const car = this.inCar;
    const speed = car ? Math.hypot(car.vx, car.vz) : 0;
    const zoom = 1.5 - clamp(speed / 60, 0, 0.55);
    const th = this.camYaw + Math.PI;
    g.clearRect(0, 0, W, H);
    g.save();
    g.beginPath(); g.rect(0, 0, W, H); g.clip();
    g.fillStyle = '#0a2a44'; g.fillRect(0, 0, W, H);
    g.translate(cx, cy); g.rotate(th); g.scale(zoom, zoom);
    g.translate(-(this.targetPos.x - (ISLAND.minX - 60)) * this.mapS, -(this.targetPos.z - ISLAND.minZ) * this.mapS);
    g.drawImage(this.mapCanvas, 0, 0, this.mapCanvas.width / this.mapR, this.mapCanvas.height / this.mapR);
    g.restore();
    g.save();
    g.beginPath(); g.rect(0, 0, W, H); g.clip();
    // mavi ışık: polis
    const blink = Math.floor(this.time * 4) % 2;
    for (const c of this.cars) {
      if (!c.police || c.dead || c.driver === 'player' || this.stars === 0) continue;
      const [x, y] = this.toMini(c.x, c.z, cx, cy, zoom, th);
      g.fillStyle = blink ? '#ff3040' : '#3060ff'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill();
    }
    for (const p of this.peds) {
      if (p.state === 'dead') continue;
      if (p.kind === 'cop' && this.stars > 0) { const [x, y] = this.toMini(p.x, p.z, cx, cy, zoom, th); g.fillStyle = blink ? '#ff3040' : '#3060ff'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
      else if (p.kind === 'gang' && p.state === 'attack') { const [x, y] = this.toMini(p.x, p.z, cx, cy, zoom, th); g.fillStyle = '#ff2030'; g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); }
    }
    for (const p of this.pickups) {
      if (p.kind === 'cash') continue;
      const [x, y] = this.toMini(p.x, p.z, cx, cy, zoom, th);
      if (out(x, y, 4)) continue;
      g.fillStyle = p.kind === 'health' ? '#ff5a6a' : p.kind === 'armor' ? '#4a90ff' : p.kind === 'weapon' ? '#ffffff' : p.kind === 'ammo' ? '#d8b040' : '#ffd23f';
      g.fillRect(x - 2.5, y - 2.5, 5, 5);
    }
    for (const sp of this.spots) {
      const [x, y] = this.toMini(sp.x, sp.z, cx, cy, zoom, th);
      if (out(x, y, 5)) continue;
      g.fillStyle = sp.color; g.strokeStyle = '#000'; g.lineWidth = 1.5; g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); g.stroke();
    }
    g.restore();
    // GPS rotası (Google tarzı: beyaz çerçeveli mavi çizgi)
    if (this.gpsRoute && this.gpsRoute.length > 1) { g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip(); this.drawRoute(g, this.gpsRoute, (x, z) => this.toMini(x, z, cx, cy, zoom, th), 3.5); g.restore(); }
    if (this.waypoint) { const [x, y] = this.toMini(this.waypoint[0], this.waypoint[1], cx, cy, zoom, th); if (!out(x, y, 6)) this.pin(g, x, y, '#ea4335', 6); }
    // görev işaretleri
    for (const [mx, mz] of this.markers) {
      let [x, y] = this.toMini(mx, mz, cx, cy, zoom, th);
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy) || 1;
      const edge = out(x, y, 8);
      if (edge) { const sc = Math.min((cx - 8) / Math.abs(dx || 1e-6), (cy - 8) / Math.abs(dy || 1e-6)); x = cx + dx * sc; y = cy + dy * sc; }
      g.fillStyle = '#ffd23f'; g.strokeStyle = '#000'; g.lineWidth = 2;
      g.beginPath(); if (edge) { g.moveTo(x + (dx / d) * 6, y + (dy / d) * 6); g.lineTo(x - (dy / d) * 5 - (dx / d) * 4, y + (dx / d) * 5 - (dy / d) * 4); g.lineTo(x + (dy / d) * 5 - (dx / d) * 4, y - (dx / d) * 5 - (dy / d) * 4); g.closePath(); }
      else g.arc(x, y, 6, 0, 7);
      g.fill(); g.stroke();
    }
    // oyuncu oku
    const yaw = this.pl.yaw;
    const dirX = Math.sin(yaw) * Math.cos(th) - Math.cos(yaw) * Math.sin(th), dirY = Math.sin(yaw) * Math.sin(th) + Math.cos(yaw) * Math.cos(th);
    g.save(); g.translate(cx, cy); g.rotate(Math.atan2(dirY, dirX) + Math.PI / 2);
    g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, -9); g.lineTo(6, 7); g.lineTo(0, 3); g.lineTo(-6, 7); g.closePath(); g.fill(); g.stroke();
    g.restore();
  }

  // sahneye eklenen işaret ışınlarını güncelle (her kare)
  private updateBeams() {
    if (this.waypoint) { this.wpBeam.visible = true; this.wpBeam.position.set(this.waypoint[0], 45, this.waypoint[1]); const w = 1 + Math.sin(this.time * 3 + 1) * 0.08; this.wpBeam.scale.set(w, 1, w); } else this.wpBeam.visible = false;
    this.beams.forEach((b, i) => {
      const m = this.markers[i];
      if (!m) { b.visible = false; return; }
      b.visible = true; b.position.set(m[0], 45, m[1]);
      const s = 1 + Math.sin(this.time * 3) * 0.08; b.scale.set(s, 1, s);
    });
  }
}
void CITY_HALF; void roadC;
