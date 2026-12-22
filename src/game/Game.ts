import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { SSRPass } from 'three/examples/jsm/postprocessing/SSRPass.js';
import { FXAAPass } from 'three/examples/jsm/postprocessing/FXAAPass.js';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { LightBudget } from './lightbudget';
import { GodraysPass } from './postfx';
import { GFX_VER } from './gfxpresets';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { AudioEngine } from './audio';
import { WM, inlandDistAt, cityRoadside, hubRoadside } from './worldmap';
import { MAP_HALF } from './mapgen';
import { World, LOC, type Prop, type Spot } from './world';
import {
  Colliders, boxContains, clamp, damp, rand, pick, angleDiff, resolveCircle, groundHeight, inBounds, rayWorld, raySphere, areaName, shoreDist,
  WATER_Y, waterDepth, mulberry32, lineBlocked, VENUES, INT, CAFE,
} from './physics';
import { makeCar, makeHuman, makeGun, CAR_SPECS, beamMat, gaitHuman, type CarType, type HumanModel } from './models';
import { TouchControls, isTouchDevice } from './touch';
import { makeHumanA, loadAraAssets, araCount, araPlayerReady } from './aranpc';
import { makeHumanQ, glbReady, setShadow, skinMergeInfo, addNpcGear } from './glbmodels';
import { Pursuit } from './pursuit';
import { Particles, Tracers, softTexture, WaterStreams } from './fx';
import { stepCar, carVsCar, resolveCarOverlaps, rayCar, circlesOf } from './vehicles';
import { stepPed, pedPlace, civReact, hearGun } from './peds';
import { buildActivity } from './activities';
import { Jobs, JOBS, type JobId, type JobInfo } from './jobs';
import { Village } from './village';
import { IncidentManager } from './incidents';
import { CityEvents } from './events';
import { Interior } from './interior';
import { Romance } from './romance';
import { BoardwalkLife } from './beachlife';
import { Wildlife } from './wildlife';
import { buildGasStation, type GasStation } from './gasstation';
import { buildMissions, type Mission } from './missions';
import type { Car, Ped, Pickup, Rocket, HudState, ShopState, ShopItem, ToastKind } from './types';

// Bölünmüş modüller: HUD durumu, grafik ayarları, harita/minimap ve girdi.
// Game sınıfı artık çekirdek; ayrıntılar bu dosyalarda, metotlar ince sarmalayıcılar.
import { WEAPONS, OUTFITS, clock as hudClock, toast as hudToast, setBanner as hudSetBanner, makeHud as hudMakeHud, emitHud as hudEmit } from './hudstate';
import { loadGfx as gfxLoadGfx, setPreset as gfxSetPreset, setGfx as gfxSetGfx, applyGfx as gfxApplyGfx, perfTick as gfxPerfTick, GFX_PRESETS, type Gfx, type QualityPreset } from './gfx';
import { loadDisc as mmLoadDisc, updateDisc as mmUpdateDisc, mapToggleFilter as mmMapToggleFilter, mapAddPin as mmMapAddPin, toggleMap as mmToggleMap, mapCenterOnMission as mmMapCenterOnMission, mapCenterOnPlayer as mmMapCenterOnPlayer, mapPan as mmMapPan, mapZoom as mmMapZoom, mapTap as mmMapTap, clearWaypoint as mmClearWaypoint, setWaypoint as mmSetWaypoint, peopleNearby as mmPeopleNearby, placesNearby as mmPlacesNearby, drawFullMap as mmDrawFullMap, buildMapCanvas as mmBuildMapCanvas, updateGps as mmUpdateGps, drawMinimap as mmDrawMinimap, updateBeams as mmUpdateBeams } from './minimap';
import { DEFAULT_BINDS, setBind as inSetBind, resetBinds as inResetBinds, setOpt as inSetOpt, loadOpts as inLoadOpts, rm as inRm, touchLook as inTouchLook, touchFire as inTouchFire, touchAim as inTouchAim, skipDialog as inSkipDialog, audioResume as inAudioResume, hornOff as inHornOff, hudMode as inHudMode, isInCar as inIsInCar, nextWeapon as inNextWeapon, handleKeyDown as inHandleKeyDown, bindInput as inBindInput } from './input';
export { WEAPONS, GFX_PRESETS, type Gfx, type QualityPreset };

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, speed: { value: 0 }, hurt: { value: 0 }, dead: { value: 0 }, lite: { value: 0 },
    // Piksel boyutu uniform olarak gelir: textureSize(tDiffuse,0) bazı GLSL
    // sürümlerinde derlenmez ve composer'ı (bloom/AO/SSR dahil) düşürürdü.
    uPx: { value: new THREE.Vector2(1 / 1920, 1 / 1080) },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
  fragmentShader: `
    varying vec2 vUv; uniform sampler2D tDiffuse; uniform float time,speed,hurt,dead,lite; uniform vec2 uPx;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
    void main(){
      vec2 uv=vUv; vec2 c=uv-0.5; float r2=dot(c,c);
      // Hız efekti: renk kayması çok hafif; kopya örnekleme (hayalet iz) kaldırıldı.
      float ca=0.0012+speed*0.0016*r2*4.0;
      vec3 col;
      if(lite>0.5){ col=texture2D(tDiffuse,uv).rgb; }
      else { col.r=texture2D(tDiffuse,uv+c*ca).r; col.g=texture2D(tDiffuse,uv).g; col.b=texture2D(tDiffuse,uv-c*ca).b; }
      // keskinleştirme (CAS benzeri): komşu ortalamasından fark
      vec2 px=uPx;
      vec3 nb=(texture2D(tDiffuse,uv+vec2(px.x,0.)).rgb+texture2D(tDiffuse,uv-vec2(px.x,0.)).rgb+texture2D(tDiffuse,uv+vec2(0.,px.y)).rgb+texture2D(tDiffuse,uv-vec2(0.,px.y)).rgb)*0.25;
      col+=clamp(col-nb,-0.12,0.12)*0.55;
      float l=dot(col,vec3(0.299,0.587,0.114));
      float mxc=max(col.r,max(col.g,col.b)), mnc=min(col.r,min(col.g,col.b));
      col=mix(vec3(l),col,1.0+0.05*(1.0-(mxc-mnc)));
      col=clamp(col,0.0,1.0);
      col=col/(1.0+max(col-0.88,0.0)*0.2);
      col=(col-0.5)*1.05+0.5;
      col=mix(col,col*col*(3.0-2.0*col),0.1);
      col*=mix(vec3(0.99,0.98,1.03),vec3(1.03,1.0,0.96),smoothstep(0.2,0.8,l));
      col*=1.0-smoothstep(0.12,0.75,r2)*(0.24+speed*0.12);
      col+=(h(uv*vec2(1000.0,700.0)+time)-0.5)*0.014;
      col=mix(col,col*vec3(1.25,0.55,0.55),hurt*0.55);
      col=mix(col,vec3(l)*vec3(1.0,0.82,0.8),dead*0.92);
      gl_FragColor=vec4(col,1.0);
    }`,
};

const CAR_COLORS = [0xd01830, 0x1a6fd8, 0xf2f2f2, 0xf0b020, 0x20a870, 0xa040d0, 0xe8e8ec, 0xff6a2a, 0x6a7a8a, 0xff4fa0, 0x2ad0d8];
/** Aynı anda binada bekleyebilecek en fazla NPC (görünmezler; bellek tavanı). */
const INSIDE_MAX = 90;
// Kamera sıcak yolunda yeniden kullanılan vektörler (dönüşte GC baskısını azaltır)
const _camF = new THREE.Vector3(), _camR = new THREE.Vector3(), _camDv = new THREE.Vector3(), _camLook = new THREE.Vector3(), _camPivot = new THREE.Vector3(), _camDesired = new THREE.Vector3();
const HAIRC = [0x1a1209, 0x6b4423, 0xd9b26a, 0xb8b8c0, 0x8a2be2, 0xd24a2a];
const HAIRN = ['siyah', 'kahve', 'sarı', 'gri', 'mor', 'kızıl'];
const SPEAKER = ['Kerem', 'Lale', 'Diego'];
void SPEAKER;

import { ROADS } from './roadgraph';
import { Weather } from './weather';
import { advanceDayHour, DAY_RATE_DEFAULT, NEW_GAME_START_HOUR } from './daycycle';
import { PerfMeter } from './perf';
import { probe } from './probe';
import { unlockAudio as plinkUnlock } from 'plinkfx';
import { AnimalManager } from './animals';
import { Ambience } from './ambience';
import { FireManager } from './fires';
import { BeachCrowd } from './beachcrowd';
import { Cafe } from './cafe';
import { Venues } from './venues';
import { SAVE_VERSION, migrate, readSave, writeSave, readSlot, writeSlot, slotInfo, slotKey, type SaveData, type SlotInfo } from './save';
import { HOUSES, houseDoor, houseSite, houseSites, houseSpotLabel, houseSpotColor } from './housing';
import { Houses } from './houses';
import { Businesses } from './business';
import { doorSets, pickSched, insideAt, isDoorSpot, type DoorSets } from './life';
import { districtKindAt, styleOf, trafficType, pedTrait } from './districtstyle';
import { SITES, siteByVenue, roadsideSpot } from './sitemap';
import { Ledger } from './economy';
import { money as fmtMoney } from '../ui/format';
import { nextWantedLevel } from './wanted';
export const SAVE_KEY = 'neoncoast_save_v3', GFX_KEY = 'neoncoast_gfx_v1';
function disposeTree(o: THREE.Object3D, geo = true) {
  o.traverse((c) => {
    const m = c as THREE.Mesh & { isSprite?: boolean };
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (!mat) return;
    if (m.isSprite || geo) { if (geo && m.geometry) m.geometry.dispose(); for (const mm of Array.isArray(mat) ? mat : [mat]) mm.dispose(); }
  });
}

// ---- Etkileşim halkası + işaret ışını: tek quad/tek silindir, shader animasyonu (ek çizim çağrısı yok).
const SPOT_RING_GEO = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
const MARK_BEAM_H = 18, WP_BEAM_H = 26;
function spotRingMaterial(color: THREE.Color) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: color }, uTime: { value: 0 }, uPhase: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
    fragmentShader: `
      uniform vec3 uColor; uniform float uTime, uPhase; varying vec2 vUv;
      void main(){
        vec2 p=(vUv-0.5)*2.0; float r=length(p); float a=atan(p.y,p.x);
        float ang=a+uTime*0.55+uPhase;
        // dönen kesikli dış halka
        float dash=smoothstep(0.25,0.75,0.5+0.5*sin(ang*8.0));
        float outer=smoothstep(0.86,0.90,r)*smoothstep(0.97,0.93,r);
        float inner=smoothstep(0.68,0.72,r)*smoothstep(0.77,0.73,r);
        // dışa doğru genişleyen nabız
        float ph=fract(uTime*0.5+uPhase*0.37);
        float pr=0.66+ph*0.30; float pulse=smoothstep(pr-0.035,pr,r)*smoothstep(pr+0.035,pr,r)*(1.0-ph);
        float alpha=outer*(0.35+0.65*dash)*0.95 + inner*0.6 + pulse*0.55;
        if(alpha<0.01) discard;
        gl_FragColor=vec4(uColor*(1.0+alpha*0.7), alpha);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
}
function beamFxMaterial(hex: number) {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(hex) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv=uv; vec4 m=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*m; }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        float ends=smoothstep(0.0,0.10,vUv.y)*(1.0-smoothstep(0.72,1.0,vUv.y));
        float fade=1.0-0.55*vUv.y;
        float flow=0.72+0.28*sin(vUv.y*26.0-uTime*4.0);
        float a=ends*fade*flow*0.6;
        if(a<0.005) discard;
        gl_FragColor=vec4(uColor*(1.15+0.5*ends), a);
      }`,
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
  });
}

export interface Dialog { active: boolean; lines: [string, string][]; i: number; t: number; blocking: boolean; focus?: () => [number, number]; blipT: number }

export class Game {
  canvas: HTMLCanvasElement;
  getMini: () => HTMLCanvasElement | null;
  miniEl: HTMLCanvasElement | null = null;
  onHud: (h: HudState) => void;
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  /** Effect composer yalnız post-process kullanılabilen cihazlarda oluşturulur (bkz. composerOk). */
  composer: EffectComposer | null = null;
  /** Post-process yolu kapatılırsa oyun doğrudan çizilir (telefon/iOS'ta siyah ekran + kasma burada doğuyordu). */
  composerOk = true;
  private frameErr = 0;
  private lastErrHud = 0;
  bloom: UnrealBloomPass | null = null;
  grade: ShaderPass | null = null;
  smaa: SMAAPass | null = null;
  gtao: GTAOPass | null = null;
  ssr: SSRPass | null = null;
  fxaa: FXAAPass | null = null;
  godraysPass: GodraysPass | null = null;
  csm: CSM | null = null;
  useComposer = true;
  lightBudget!: LightBudget;
  col = new Colliders();
  world: World;
  audio = new AudioEngine();
  stats: { venueVisits?: number } = {};
  fx: Particles;
  /** İtfaiye hortumu şeritleri (yangın söndürme etkisi). */
  water: WaterStreams;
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
  hour = NEW_GAME_START_HOUR;
  inCar: Car | null = null;
  targetPos = { x: 0, z: 0 };
  targetVel = { x: 0, z: 0 };
  stars = 0;
  private wantedTarget = 0;
  private wantedRiseT = 0;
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
    this.toast(`${fmtMoney(n)} yatırdın · günde %5 işliyor`, 'money');
    return true;
  }
  bankWithdraw() {
    if (this.bankBalance <= 0) { this.toast('Kasada para yok'); return false; }
    const total = this.bankValue(); this.bankBalance = 0; this.bankHour = this.hour;
    this.earn(total, 'bank-withdraw'); this.audio.cash();
    this.toast(`${fmtMoney(total)} çektin (faiz dahil)`, 'money');
    return true;
  }
  cutHair() {
    if (!this.charge(40, 'barber')) { this.toast('Yetersiz para!'); this.audio.empty(); return; }
    this.hairIdx = (this.hairIdx + 1) % HAIRC.length;
    this.hairColor = HAIRC[this.hairIdx];
    this.applyOutfit(this.outfit);
    this.audio.cash();
    this.toast(`Berber Salih: yeni tarz — ${HAIRN[this.hairIdx]} · ${fmtMoney(-40)}`, 'money');
  }
  ms = { lale: null as Ped | null, car: null as Car | null, gang: [] as Ped[], caseGot: false, timer: -1, elapsed: 0, bags: 0, bagMoney: 0, boss: null as Ped | null, target: null as Car | null, boat: null as Car | null, hostage: null as Ped | null, wave: 0, flag: 0, cp: 0, extra: [] as Ped[] };
  gfx: Gfx = { preset: 'high', gv: GFX_VER, scale: 1, shadows: 2, bloom: true, msaa: 0, smaa: true, dpr: 1.5, lights: 6, dist: 1100, traffic: 28, peds: 42, tex: 512, detail: 520, trees: 1, ao: true, ssr: true, clouds: true, godrays: true, wind: true, waterQ: 2 };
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
  perfOn = false; perfT = 0; perfText = ''; ftAcc = 0; ftN = 0; perfWinT = 0; rCalls = 0; rTris = 0;
  private lastBark = 0; private autoReloadT = 0;
  dialog: Dialog = { active: false, lines: [], i: 0, t: 0, blocking: true, blipT: 0 };
  hud: HudState;
  pl: {
    x: number; y: number; z: number; vx: number; vz: number; vy: number; yaw: number; hp: number; armor: number; dead: boolean; deadT: number;
    phase: number; weapon: number; owned: boolean[]; mag: number[]; reserve: number[]; fireCd: number; reloadT: number; aiming: boolean;
    fireT: number; footT: number; punchT: number; model: ReturnType<typeof makeHuman>;
  };
  get player() { return this.pl; }
  get frozen() { return this.phoneOpen || this.mapOpen || this.housingOpen || !!this.interior?.busy || !!this.romance?.busy || (this.dialog.active && this.dialog.blocking) || this.mode !== 'playing' || this.bustedT > 0 || this.downT > 0; }

  // kamera
  camYaw = -Math.PI / 2; camPitch = -0.12; camKick = 0; shake = 0; camMode = 0; mouseIdle = 0; camRoll = 0;
  /** Omuz kamerası hangi tarafta (1 = sağ, -1 = sol). C tuşu değiştirir. */
  camSide = 1;
  private camPos = new THREE.Vector3();
  private worldTarget = new THREE.Vector3();
  private cineA = Math.PI / 2;
  private cineFocus = new THREE.Vector3();
  private raf = 0;
  private last = 0;
  private acc = 0;
  private hudT = 0;
  private hourT = 0;
  nextId = 1;
  private steerIn = 0;
  fireEdge = false;
  dialogSkip = false;
  hitT = 0; hurt = 0; private flashT = 0;
  toasts: { id: number; text: string; kind: ToastKind; t: number }[] = [];
  /** Hata ayıklama: zıplama nedenleri (tuş mu, dış kuvvet mi). window.__game.jumpLog */
  jumpLog: { t: number; src: string; x: number; z: number; vy: number }[] = [];
  private prevVy = 0;
  incidents!: IncidentManager;
  cityEvents!: CityEvents;
  interior!: Interior;
  /** Meslekler: taksicilik, pizza, otobüs, soygun (telefondan başlar). */
  jobs!: Jobs;
  /** Mini köy: dört ev, kuyu ve sohbet edilen yaşlı adam. */
  village!: Village;
  phoneOpen = false;
  romance: Romance | null = null;
  phoneMsgs: { from: string; text: string; t: string }[] = [{ from: 'Lale', text: 'Hoş geldin. Hazır olunca ara.', t: '18:00' }];
  phoneAddMsg(from: string, text: string) { this.phoneMsgs.unshift({ from, text, t: this.clock() }); if (this.phoneMsgs.length > 30) this.phoneMsgs.pop(); this.toast(`✉ ${from}: ${text.slice(0, 38)}`); }
  /** Okunan mesaj sayısı: "Mesajlar" açılınca güncellenir, rozet bununla hesaplanır. */
  phoneSeen = 1;
  markPhoneRead() { if (this.phoneSeen !== this.phoneMsgs.length) { this.phoneSeen = this.phoneMsgs.length; this.emitHud(true); } }
  // ---------------------------------------------------------------- tam harita + waypoint
  mapOpen = false; waypoint: [number, number] | null = null;
  // ---- Seçenekler / tuş atama / mobil sürüş girdisi
  static DEFAULT_BINDS: Record<string, string> = DEFAULT_BINDS;
  static BIND_LABELS: Record<string, string> = { forward: 'İleri / Gaz', back: 'Geri / Fren', left: 'Sol', right: 'Sağ', sprint: 'Koş', jump: 'Zıpla / El freni', interact: 'Araca bin / Etkileş', reload: 'Şarjör', radio: 'Radyo', horn: 'Korna', cam: 'Araç kamerası', timeskip: 'Zamanı ileri al', mute: 'Sesi kapat', map: 'Harita' };
  binds: Record<string, string> = { ...Game.DEFAULT_BINDS };
  remap: Record<string, string> = {};
  captureBind: ((code: string) => void) | null = null;
  opts = { autoGas: false, assist: true, tilt: false, dayRate: DAY_RATE_DEFAULT, shake: true, sens: 1, btnSize: 1, btnAlpha: 0.85, lefty: false, miniScale: 1 };
  touchSteer: number | null = null; touchGas = false; touchBrake = false; tiltV = 0;
  setBind(action: string, code: string) { inSetBind(this, action, code); }
  resetBinds() { inResetBinds(this); }
  setOpt<K extends keyof Game['opts']>(k: K, v: Game['opts'][K]) { inSetOpt(this, k, v as never); }
  private loadOpts() { inLoadOpts(this); }
  rm(code: string) { return inRm(this, code); }
  mapView = { x: 0, z: 0, z0: 1.2 };
  mapFilter: Record<string, boolean> = { police: true, fire: true, health: true, bank: true, shop: true, transport: true, fun: true, mission: true, home: true, pins: true };
  pins: [number, number][] = [];
  disc = new Set<number>(); discT = 0; discSaveT = 0;
  private loadDisc() { mmLoadDisc(this); }
  private updateDisc(dt: number) { mmUpdateDisc(this, dt); }
  mapToggleFilter(k: string) { mmMapToggleFilter(this, k); }
  mapAddPin() { mmMapAddPin(this); }
  gpsSummary: { dist: number; eta: number; wp: boolean } | null = null;
  toggleMap(open = !this.mapOpen) { mmToggleMap(this, open); }
  mapCenterOnMission() { mmMapCenterOnMission(this); }
  mapCenterOnPlayer() { mmMapCenterOnPlayer(this); }
  mapPan(dxPx: number, dyPx: number) { mmMapPan(this, dxPx, dyPx); }
  mapZoom(f: number, c: HTMLCanvasElement) { mmMapZoom(this, f, c); }
  mapTap(px: number, py: number, c: HTMLCanvasElement) { mmMapTap(this, px, py, c); }
  clearWaypoint() { mmClearWaypoint(this); }
  /** Haritadan/telefondan waypoint koy (geçersiz noktayı reddeder). */
  setWaypoint(x: number, z: number): boolean { return mmSetWaypoint(this, x, z); }
  /** Telefon rehberi: sakinlerin saatlik programına göre nerede olduğu. */
  peopleNearby() { return mmPeopleNearby(this); }
  /** Telefon "Mekanlar": kapısı olan iş yerleri, mesafeye göre sıralı. */
  placesNearby() { return mmPlacesNearby(this); }
  drawFullMap(c: HTMLCanvasElement) { mmDrawFullMap(this, c); }
  togglePhone(open = !this.phoneOpen) {
    if (this.mode !== 'playing' || this.paused || this.shop || this.pl.dead) return;
    this.phoneOpen = open;
    if (open) { try { document.exitPointerLock(); } catch { /* */ } this.keys.clear(); this.mouse.clear(); }
    else this.requestLock();
    this.emitHud(true);
  }
  phoneCall(kind: 'police' | 'ambulance' | 'taxi' | 'fire' | 'fuel') { const m = this.incidents.call(kind); this.toast(m); this.emitHud(true); return m; }
  phoneCancel(id: number) { this.incidents.cancel(id); this.emitHud(true); }
  banner: { title: string; sub: string; kind: 'pass' | 'fail' | 'info'; t: number } | null = null;
  subtitle: { speaker: string; text: string } | null = null;
  lastArea = ''; areaKey = 0;
  private spawnT = 0; private pedSpawnT = 0; private copSpawnT = 0; unseenT = 0;
  private respawnT = 0; private slow = 1;
  private lastCrash = 0;
  private shadowT = 0;
  private shadowCullT = 0;
  /** NPC listesinin kopyası için kalıcı tampon: her karede yeni dizi → GC takılması. */
  private pedScratch: Ped[] = [];
  updAcc = 0; updN = 0; updWin: number[] = [];
  updP95 = 0;
  private gotShotgun = false;
  missions: Mission[] = [];
  private mIdx = 0; private sIdx = 0; private stepStarted = false; mActive = false; private mDelay = 0; private retryT = 0;
  storyDone = false;
  markers: [number, number][] = [];
  beams: THREE.Mesh[] = [];
  wpBeam!: THREE.Mesh;
  private boomLight: THREE.PointLight; private muzzleLight: THREE.PointLight;
  private copLights: THREE.PointLight[] = [];
  private headSpots: THREE.SpotLight[] = [];
  mapCanvas: HTMLCanvasElement;
  /** Minimap için yarı çözünürlüklü kopya: her tick büyük haritayı çekmek pahalı. */
  miniCanvas: HTMLCanvasElement = document.createElement('canvas');
  /** Keşif sisi katmanı (53×53): açılışta/keşif değişince yenilenir. */
  fogCanvas: HTMLCanvasElement | null = null;
  fogCount = -1;
  mapCtx: CanvasRenderingContext2D | null = null;
  mapS = 0.6; mapR = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches ? 1.1 : 1.6;
  pointerLocked = false;
  private disposed = false;
  private raycasterDir = new THREE.Vector3();
  mxn = 0; myn = 0;
  handlers: [EventTarget, string, EventListener][] = [];
  /** Kamera ileri yönü (birim vektör): frustum konisi görünürlük testleri için. */
  camDir = new THREE.Vector3(0, 0, 1);
  /** Kare başına bir kez güncellenen kamera frustum'u (araç/NPC görünürlüğü). */
  readonly viewFrustum = new THREE.Frustum();
  private _projView = new THREE.Matrix4();
  /** Küre kameranın görüş piramidinde mi? r = küre yarıçapı (kenarda erken eleme olmasın). */
  inView(x: number, y: number, z: number, r = 0): boolean {
    const pl = this.viewFrustum.planes;
    for (let i = 0; i < 6; i++) {
      const p = pl[i];
      if (p.normal.x * x + p.normal.y * y + p.normal.z * z + p.constant < -r) return false;
    }
    return true;
  }
  /** Hayvan sevme/besleme animasyonu: t kalan süre, feed = mama verme. */
  petAct: { t: number; feed: boolean } | null = null;

  constructor(canvas: HTMLCanvasElement, getMini: () => HTMLCanvasElement | null, onHud: (h: HudState) => void) {
    this.canvas = canvas; this.getMini = getMini; this.onHud = onHud;
    const pr = isTouchDevice() ? 1 : Math.min(window.devicePixelRatio || 1, GFX_PRESETS.medium.dpr);
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h, false);
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.4, 2800);
    this.camera.position.set(-340, 4, 10);
    this.scene.add(this.camera);

    // Post-process yalnız masaüstünde ve HalfFloat render hedefi destekleniyorsa açık.
    // Telefonda (iOS/touch) doğrudan çizim: hem siyah ekran riski yok hem kare daha ucuz.
    // ÖNEMLİ SIRALAMA: composerOk ÖNCE belirlenir. Composer ve pahalı geçişler
    // (GTAO/SSR/godrays/FXAA) yalnız GERÇEKTEN kullanılacaksa kurulur — telefonda
    // hiç oluşturulmadıkları için tam ekran HalfFloat hedefleri bellekte kalmaz.
    { const gl = this.renderer.getContext(); const halfFloat = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'); this.composerOk = !this.isTouch && !!halfFloat; }
    if (this.composerOk) {
      // MSAA'lı HalfFloat hedefi iOS'ta eksik framebuffer → siyah ekran olabiliyor;
      // dokunmatikte bu yol hiç açılmaz.
      const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: 0 });
      this.composer = new EffectComposer(this.renderer, rt);
      this.composer.setPixelRatio(pr);
      this.composer.setSize(w, h);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(w, h), 0.3, 0.55, 1.35);
      this.composer.addPass(this.bloom);
      this.grade = new ShaderPass(GradeShader);
      this.smaa = new SMAAPass();
      this.smaa.enabled = false;
      this.composer.addPass(this.smaa);
      this.composer.addPass(this.grade);
      this.composer.addPass(new OutputPass());
      // Renk yönetimi en sonda: OutputPass tone mapping + sRGB dönüşümünü
      // yapar; sonrasındaki geçişler çıktı dönüşümünden sonra çalışmaz.
      this.orderPasses();
      // GTAO/SSR/godrays/FXAA burada KURULMAZ: kullanıcının gerçek ayarı
      // loadGfx → applyGfx → ensurePasses'ta okunur. Ön ayar düşükse pahalı
      // geçiş hiç oluşturulmaz (bellek + sürücü); sonradan açılırsa eklenir.
    }

    this.world = new World(this.scene, this.renderer, this.col);
    this.csm = new CSM({
      camera: this.camera, parent: this.scene, cascades: 3, shadowMapSize: 1024,
      lightDirection: new THREE.Vector3(0, -1, 0), lightNear: 1, lightFar: 2000, lightMargin: 200,
      maxFar: 1000, mode: 'practical',
    });
    // Yapıcıda sahnede olan her şey bağlanır. Bundan sonra doğan nesneler
    // (oyuncu, araçlar, NPC'ler, toplanabilirler) kendi doğdukları yerde
    // applyCSM ile bağlanır; kalite değişiminde applyGfx sahneyi yeniden tarar.
    this.applyCSM(this.scene);
    this.lightBudget = new LightBudget(this.scene);
    this.incidents = new IncidentManager(this);
    this.cityEvents = new CityEvents(this);
    this.fires = new FireManager(this);
    this.weather = new Weather(this);
    this.animals = new AnimalManager(this);
    this.beachLife = new BoardwalkLife(this);
    this.wildlife = new Wildlife(this);
    this.ambience = new Ambience(this);
    this.fx = new Particles(this.scene);
    this.water = new WaterStreams(this.scene);
    this.gasStations = buildGasStation(this);
    this.tracers = new Tracers(this.scene);
    this.pursuit = new Pursuit(this);

    // ışıklar
    this.boomLight = new THREE.PointLight(0xff9040, 0, 90, 1.6); this.scene.add(this.boomLight);
    this.muzzleLight = new THREE.PointLight(0xffc880, 0, 22, 1.8); this.scene.add(this.muzzleLight);
    for (const c of [0xff2030, 0x2040ff]) { const l = new THREE.PointLight(c, 0, 32, 1.6); this.scene.add(l); this.copLights.push(l); }
    for (let i = 0; i < 2; i++) {
      const s = new THREE.SpotLight(0xffe2b0, 0, 72, 0.62, 0.85, 1.15);
      this.scene.add(s, s.target); this.headSpots.push(s);
    }

    // oyuncu — HATAYA DAYANIKLI: GLB model bozuk/eksikse prosedürel yedeğe düş
    // (yoksa yapıcı çöküyor ya da görünmez karakter kalıyor).
    let model: ReturnType<typeof makeHuman>;
    try {
      model = glbReady() ? makeHumanQ(OUTFITS[0].file, { skin: 0xd9a37e, hair: this.hairColor }) : makeHuman({ shirt: 0x1b7a96, pants: 0x25252f, skin: 0xc89870, hair: 0x1a1209 });
    } catch (e) {
      console.warn('[player] GLB model yüklenemedi, prosedürel yedek', e);
      model = makeHuman({ shirt: 0x1b7a96, pants: 0x25252f, skin: 0xc89870, hair: 0x1a1209 });
    }
    this.scene.add(model.group);
    this.applyCSM(model.group);   // oyuncu CSM'den SONRA doğar: burada bağlanmazsa gölgesi düşmez
    this.pl = {
      x: LOC.start[0], y: 0, z: LOC.start[1], vx: 0, vz: 0, vy: 0, yaw: -Math.PI / 2, hp: 100, armor: 0, dead: false, deadT: 0, phase: 0,
      weapon: 1, owned: [true, true, false, false, false], mag: [0, 12, 0, 0, 0], reserve: [0, 48, 0, 0, 0],
      fireCd: 0, reloadT: 0, aiming: false, fireT: 9, footT: 0, punchT: 0, model,
    };
    this.hud = this.makeHud();

    // görev işaretleri: kısa, yere oturan, yukarı doğru sönümlenen ışınlar
    const bgMark = new THREE.CylinderGeometry(0.55, 0.85, MARK_BEAM_H, 12, 1, true);
    const markMat = beamFxMaterial(0xffc040);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(bgMark, markMat);
      m.visible = false; m.frustumCulled = false; this.scene.add(m); this.beams.push(m);
    }
    this.wpBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.95, WP_BEAM_H, 14, 1, true), beamFxMaterial(0xff4a40));
    this.wpBeam.visible = false; this.wpBeam.frustumCulled = false; this.scene.add(this.wpBeam);

    // minimap harita
    this.mapCanvas = document.createElement('canvas');
    this.mapCanvas.width = Math.ceil((MAP_HALF * 2 + 120) * this.mapS * this.mapR);
    this.mapCanvas.height = Math.ceil(MAP_HALF * 2 * this.mapS * this.mapR);
    this.buildMapCanvas(); this.loadDisc(); this.loadOpts(); this.audio.loadVol();
    this.fx.prewarm(this.renderer, this.scene, this.camera);
    loadAraAssets().catch(() => {});

    this.missions = buildMissions(this);
    this.loadGfx();
    this.initWorldEntities();
    this.jobs = new Jobs(this);
    this.village = new Village(this);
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
      return { meshes, skinned, npc: this.peds.length, cars: this.cars.length, updP95: this.updP95, scene: this.scene.children.length, ply: this.pl.model.group.visible ? 'OK' : 'GIZLI', cam: this.camMode, px: Math.round(this.pl.x), pz: Math.round(this.pl.z) };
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
        this.hideFrameError();
      } catch (e) {
        // Kare hatası döngüyü ve açılış perdesini kilitlemesin (siyah ekranda takılma buydu).
        this.frameErr++;
        if (this.frameErr <= 3) console.error('[frame]', e);
        if (this.composerOk && this.frameErr >= 3) { this.composerOk = false; this.frameErr = 0; try { this.toast('Grafik sade moda alındı'); } catch { /* */ } }
        // Tekrarlayan kare hatası EKRANDA görünür olsun: eskiden hata sessizce yutuluyor,
        // oyun "donmuş" görünüyordu ve neden hiçbir yerde görünmüyordu.
        if (this.frameErr === 8 || (this.frameErr > 8 && this.frameErr % 40 === 0)) this.showFrameError(e);
        const nowMs = performance.now();
        if (nowMs - this.lastErrHud > 1000) { this.lastErrHud = nowMs; try { this.emitHud(true); } catch { /* */ } }
      }
    };
    this.raf = requestAnimationFrame(loop);
  }

  private showFrameError(e: unknown) {
    let el = document.getElementById('nc-frame-err');
    if (!el) {
      el = document.createElement('div'); el.id = 'nc-frame-err';
      el.style.cssText = 'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:99998;max-width:92vw;background:rgba(30,4,14,.92);border:1.5px solid #c2506a;color:#ffb9c8;padding:10px 14px;border-radius:12px;font:12px/1.45 monospace;white-space:pre-wrap;pointer-events:none';
      document.body.appendChild(el);
    }
    const msg = e instanceof Error ? `${e.message}\n${(e.stack || '').split('\n').slice(1, 3).join('\n')}` : String(e);
    el.textContent = `⚠ Kare hatası (oyun kismen donuk çalışıyor):\n${msg.slice(0, 400)}`;
    el.style.display = 'block';
  }
  private hideFrameError() {
    const el = document.getElementById('nc-frame-err');
    if (el && el.style.display !== 'none') { el.style.display = 'none'; el.remove(); }
  }

  /** Yükleme ekranında çağrılır: gölge geçişi dahil bütün shader'ları ve dokuları önceden
   *  hazırlar. Böylece oyun sırasında ilk kez görünen nesne kareyi kilitlemez.
   *  TELEFONDA hafif mod: tüm bölgeleri görünür yapıp tam kare çizmek belleği patlatıyor
   *  ve açılışı dakikalarca kilitliyordu — bu yüzden orada yalnız görünür nesneler derlenir.
   *  Her durumda zaman bütçesi vardır; asla açılışı kilitlemez. */
  async prepare(onProgress?: (p: number) => void): Promise<void> {
    const r = this.renderer;
    const light = this.isTouch;
    const budget = light ? 1500 : 6000;
    this.renderer.info.autoReset = false;
    try {
      onProgress?.(0.1);
      if (light) {
        // Telefon: yalnız GÖRÜNÜR nesnelerin shader'larını derle. Arka planda süren
        // async derleme bırakma (bellek ve sonradan takılma riski).
        try { r.compile(this.scene, this.camera); } catch { /* */ }
        onProgress?.(1);
        return;
      }
      this.world.allVisibleForCompile(true);
      const compile = r.compileAsync(this.scene, this.camera).catch(() => undefined);
      await Promise.race([compile, new Promise((res) => setTimeout(res, budget))]);
      // Async derleme bütçesi dolduysa kalan programları şimdi tamamla. Aksi halde
      // oyuncu şehre ilk baktığında (özellikle hızlı sürüşte) derleme kareyi kilitliyordu.
      try { r.compile(this.scene, this.camera); } catch { /* */ }
      onProgress?.(0.55);
      // Gölge (derinlik) programları ayrı varyanttır: bir kez tam kare çizerek derle.
      this.renderer.shadowMap.needsUpdate = true;
      try { r.render(this.scene, this.camera); } catch { /* */ }
      // Dokuları her durumda GPU'ya yükle: ilk görünümde texSubImage2D takılmasın.
      onProgress?.(0.8);
      this.world.initTextures(r);
      onProgress?.(1);
    } finally {
      this.world.allVisibleForCompile(false);
      this.renderer.shadowMap.needsUpdate = true;
      this.renderer.info.reset();
    }
  }

  beginStory() {
    this.audio.init(); this.audio.resume(); plinkUnlock();
    this.mode = 'playing'; this.paused = false; this.bustedT = 0; this.arrestT = 0;
    this.hour = NEW_GAME_START_HOUR; this.world.setHour(this.hour); this.world.updateEnv(true);
    this.camYaw = -Math.PI / 2; this.camPitch = -0.1;
    this.camSnap = true;
    this.cam0 = null;
    this.startMission(0);
    this.startAtHome();
    this.snapCamera();
    this.requestLock();
    this.hud.mode = 'playing';
    this.emitHud(true);
  }

  /** Satın alınan (ya da başlangıç) evin gerçek şehir binasındaki kapısı. */
  currentHouseDoor(): { x: number; z: number; yaw: number } {
    return this.houseDoorFor(this.ownedHouse >= 0 ? this.ownedHouse : 0);
  }
  houseDoorFor(i: number): { x: number; z: number; yaw: number } {
    return houseDoor(i);
  }
  startAtHome() {
    if (this.ownedHouse >= 0) {
      const d = houseDoor(this.ownedHouse);
      // Kapı önü (avlu içi) zaten boş: snapFree evin duvarına itmesin.
      this.teleportPlayer(d.x, d.z, d.yaw);
      this.toast(`${HOUSES[this.ownedHouse].name} — kendi evinin kapısındasın`);
      return;
    }
    try {
      this.venues.spawnInside('home');
      this.toast('Evin — kapıdan çıkıp şehre karış (P: telefon, C: omuz değiştir)');
    } catch { /* iç mekan kurulamazsa açıkta başla */ }
  }

  // ---------------------------------------------------------------- emlakçı
  openHousing() { this.housingOpen = true; this.emitHud(true); }
  closeHousing() { this.housingOpen = false; this.emitHud(true); }
  /** Satın alma: para düşer, ev kayda yazılır ve oyuncu evin kapısına taşınır. */
  buyHouse(i: number) {
    const h = HOUSES[i]; if (!h) return false;
    if (this.ownedHouse === i) { this.toast('Bu ev zaten senin'); return false; }
    if (!this.charge(h.price, 'emlak')) { this.toast('Yeterli para yok', 'danger'); return false; }
    this.ownedHouse = i;
    this.housingOpen = false;
    this.saveGame(true);
    this.applyHouseState();
    const d = houseDoor(i);
    this.camSnap = true;
    this.teleportPlayer(d.x, d.z, d.yaw);
    this.setBanner('EV SATIN ALINDI', `${h.name} · ${houseSite(i)?.district ?? h.district}`, 'pass', 4);
    this.toast('Anahtar sende — kapıdan gir, yatağında uyu; oyun her açılışta burada başlar');
    this.emitHud(true);
    return true;
  }
  /** Satın alma/kayıt sonrası: kapı noktaları (harita etiketi) ve ev tabelaları. */
  private applyHouseState() {
    for (let k = 0; k < this.spots.length; k++) {
      const sp = this.spots[k];
      const m = /^ev(\d+)$/.exec(sp.id);
      if (!m) continue;
      const i = parseInt(m[1], 10);
      if (!HOUSES[i]) continue;
      const owned = this.ownedHouse === i;
      sp.label = houseSpotLabel(i, owned);
      sp.color = houseSpotColor(owned);
      // Haritadaki halka da sahibe göre renk değiştirir (satılık yeşil ↔ altın).
      const mesh = this.spotMeshes[k];
      if (mesh) {
        const col = new THREE.Color(sp.color).multiplyScalar(2.2);
        mesh.traverse((o) => {
          const mm = o as THREE.Mesh;
          const mat = (Array.isArray(mm.material) ? mm.material[0] : mm.material) as THREE.Material & { color?: THREE.Color; uniforms?: { uColor?: { value: THREE.Color } } };
          if (mat?.uniforms?.uColor) mat.uniforms.uColor.value.copy(col);
          else if (mat?.color) mat.color.copy(col);
        });
      }
    }
    this.houses?.refresh();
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
    this.pursuit.dispose();
    this.touch?.dispose();
    cancelAnimationFrame(this.raf);
    for (const [t, n, f] of this.handlers) t.removeEventListener(n, f);
    try { document.exitPointerLock(); } catch { /* */ }
    this.world.dispose();
    this.houses?.dispose();
    this.businesses?.dispose();
    for (const m of this.spotMeshes) disposeTree(m);
    this.composer?.dispose();
    this.godraysPass?.dispose();
    this.renderer.dispose();
    this.audio.setEngine(0, 0, false);
    this.audio.setSiren(0); this.audio.setSkid(0);
    if (this.audio.started) void this.audio.ctx.close();
  }

  // ---- mobil kontrol arayüzü
  isTouch = isTouchDevice();
  private touch: TouchControls | null = null;
  touchLook(dx: number, dy: number) { inTouchLook(this, dx, dy); }
  touchFire(down: boolean) { inTouchFire(this, down); }
  touchAim(on: boolean) { inTouchAim(this, on); }
  skipDialog() { inSkipDialog(this); }
  audioResume() { inAudioResume(this); }
  hornOff() { inHornOff(this); }
  hudMode() { return inHudMode(this); }
  isInCar() { return inIsInCar(this); }
  nextWeapon() { inNextWeapon(this); }

  handleKeyDown(code: string) { inHandleKeyDown(this, code); }

  // ---------------------------------------------------------------- girdi
  private bindInput() { inBindInput(this); }

  // ---------------------------------------------------------------- yardımcılar
  clock() { return hudClock(this); }
  toast(text: string, kind: ToastKind = 'info') { hudToast(this, text, kind); }
  setBanner(title: string, sub: string, kind: 'pass' | 'fail' | 'info', t = 4) { hudSetBanner(this, title, sub, kind, t); }
  private makeHud(): HudState { return hudMakeHud(); }

  // ---------------------------------------------------------------- varlık oluşturma
  spawnCar(type: CarType, color: number, x: number, z: number, yaw: number, driver: Car['driver'], mode: Car['mode'], keep = false): Car {
    const model = makeCar(type, color);
    const spec = CAR_SPECS[type];
    this.scene.add(model.group);
    this.setupCSMFor(model.group);
    const c: Car = {
      id: this.nextId++, type, model, color, x, y: type === 'boat' ? WATER_Y - 0.12 : groundHeight(x, z), z, yaw, vx: 0, vz: 0, vy: 0, yawRate: 0,
      hp: spec.hp, maxHp: spec.hp, driver, mode, throttle: 0, steer: 0, brake: 0, hand: false, steerCur: 0, pitch: 0, roll: 0, rollV: 0, lastVF: 0,
      nodeA: 0, prevA: 0, edge: 0, edgeDir: 1, pi: 0, burn: 0, dead: false, exploded: false, halfLen: spec.len / 2, halfW: spec.wid / 2, keep,
      stuck: 0, reverse: 0, revSteer: 1, police: type === 'police', mass: spec.mass, accel: spec.accel * rand(0.9, 1.05), maxSpeed: spec.maxSpeed * rand(0.92, 1.05),
      smokeT: 0, copsSpawned: false, shootCd: 1, thinkT: 0, skid: 0, clear: false, blocked: 0, lastHit: 0,
      fuel: keep ? 1 : rand(0.35, 1),
    };
    this.cars.push(c);
    // AI/polis araçları yola bağlanmalı: edge/pi varsayılan 0 kalırsa takip ve trafik
    // yapay zekâsı rastgele bir yola doğru sürüyordu (araçlar yoldan çıkıyordu).
    if (driver === 'ai' || driver === 'cop') ROADS.place(c);
    return c;
  }
  private setupCSMFor(o: THREE.Object3D) {
    this.applyCSM(o);
  }
  /**
   * Gölge materyallerini CSM'e bağlar. Nesne ağacındaki her materyal zaten
   * bağlıysa hiçbir şey yapmaz (traverse + Set bakışı ucuz; asıl maliyet
   * setupMaterial'ın gölgelendiriciyi yeniden derlemesidir).
   *
   * Kalite değişiminde applyGfx bunu TÜM sahne için çağırır: gölge düzeyi
   * sonradan değiştiğinde eski nesneler bağsız, yenileri bağlı kalmasın.
   */
  applyCSM(root: THREE.Object3D) {
    const csm = this.csm;
    if (!csm) return;
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat) continue;
        if (this.csmMats.has(mat)) continue;
        this.csmMats.add(mat);
        try { csm.setupMaterial(mat as THREE.Material); } catch { /* materyal CSM'e uygun değil */ }
      }
    });
  }
  /** CSM'e bağlanmış materyaller: aynı materyal ikinci kez bağlanmaz. */
  private csmMats = new Set<THREE.Material>();
  removeCar(c: Car) {
    this.scene.remove(c.model.group);
    // araç başına üretilen materyaller serbest bırakılır (paylaşılan geometri ve beamMat değil)
    try { c.model.bodyMat.dispose(); c.model.head.dispose(); c.model.tail.dispose(); c.model.bar?.red.dispose(); c.model.bar?.blue.dispose(); } catch { /* */ }
    const i = this.cars.indexOf(c); if (i >= 0) this.cars.splice(i, 1);
    if (this.ms.car === c) this.ms.car = null;
  }

  /** Verilen noktayı bina çarpışma kutularının ve suyun dışındaki en yakın serbest noktaya taşır. */
  snapFree(x: number, z: number, r = 1.2): [number, number] {
    const blocked = (px: number, pz: number) => !inBounds(px, pz) || waterDepth(px, pz) > 0.05 || this.col.nearBoxes(px, pz, r + 1).some((b) => boxContains(b, px, pz, r));
    if (!blocked(x, z)) return [x, z];
    for (let rad = 2; rad <= 48; rad += 2) for (let a = 0; a < 16; a++) { const px = x + Math.cos((a / 16) * 6.2832) * rad, pz = z + Math.sin((a / 16) * 6.2832) * rad; if (!blocked(px, pz)) return [px, pz]; }
    return [x, z];
  }
  spawnPed(kind: Ped['kind'], x: number, z: number, o: { keep?: boolean; weapon?: number; yaw?: number; ambient?: boolean; name?: string; female?: boolean } = {}): Ped {
    if (o.keep) [x, z] = this.snapFree(x, z);
    const female = o.female ?? (kind === 'ally' || kind === 'hostage' || ((kind === 'civ' || kind === 'sunbather' || kind === 'swimmer') && Math.random() < 0.4));
    const SK = [0xf1c9a5, 0xd9a066, 0xa86b3c, 0x7a4a2a, 0x5a3825, 0xffdbac];
    let opts: Parameters<typeof makeHuman>[0];
    if (kind === 'gang') opts = { shirt: pick([0x8a1a22, 0x151515, 0x6a1a8a, 0x2a4a2a]), pants: 0x1a1a22, skin: pick(SK), hair: 0x111111, jacket: Math.random() < 0.5 ? pick([0x15151a, 0x3a1a1a, 0x1a2a3a]) : undefined, hat: Math.random() < 0.4 ? 'beanie' : 'none', shades: Math.random() < 0.35 };
    else if (kind === 'boss') opts = { shirt: 0xf2f2f2, pants: 0x0c0c10, skin: 0xd9a066, hair: 0x15110e, jacket: 0x0c0c10, shades: true };
    else if (kind === 'cop') opts = { shirt: 0xbfd0e6, pants: 0x1b2436, skin: pick(SK), hair: pick([0x2a1c12, 0x111111, 0x6b4a2a]), hat: 'police', vest: false, shades: false };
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
    const qo = { skin: pick(SKINS), hair: pick(HAIRS), tint: pick(TINTS), scale: rand(0.91, 0.98) };
    let model: HumanModel;
    // HATAYA DAYANIKLI: telefonda tek GLB dosyası indirilemediyse makeHumanQ fırlatır —
    // prosedürel yedeğe düş (NPC spawn'ı açılışı/kareyi çökertmesin).
    try {
      if (glbReady()) {
        if (kind === 'ally' || kind === 'hostage' || kind === 'doc') model = makeHumanQ(kind === 'doc' ? 'w_Suit' : kind === 'ally' ? 'w_Casual' : 'w_Formal', { skin: kind === 'ally' ? 0xe0b08c : 0xd9a37e, hair: kind === 'ally' ? 0x3a1a10 : 0x2a1c12, tint: kind === 'doc' ? 0xf4f4f4 : undefined, scale: 0.96 });
        else if (kind === 'cop') model = (araCount() > 0 ? makeHumanA(false, this.stars >= 4 ? 'swat' : 'cop') : null) ?? (this.stars >= 4
          ? makeHumanQ('m_Swat', { skin: qo.skin, hair: qo.hair, tint: 0x33405c, scale: 0.98 })
          : makeHumanQ('m_Suit', { skin: qo.skin, hair: qo.hair, tint: 0xaec0d8, scale: 0.97 }));
        else if (kind === 'boss') model = (araCount() > 0 ? makeHumanA(false, 'boss') : null) ?? makeHumanQ('m_Suit', { skin: 0xd9a37e, hair: 0x15110e, tint: 0x3a3a44, scale: 1.04 });
        else if (kind === 'gang') model = (araCount() > 0 ? makeHumanA(false, 'gang') : null) ?? makeHumanQ(pick(['m_Punk', 'm_Casual', 'm_Worker']), { ...qo, tint: pick([0xc05a5a, 0x555560, 0x8a6aaa, 0x6a8a6a, 0x303036]), scale: rand(0.94, 1.0) });
        else if (female) model = (kind === 'civ' && araCount() > 0 ? makeHumanA(true) : null) ?? makeHumanQ(pick(['w_Casual', 'w_Formal', 'w_Worker', 'w_Suit', 'w_Punk']), { ...qo, scale: rand(0.9, 0.96) });
        else if (kind === 'sunbather' || kind === 'swimmer') model = makeHumanQ('m_Beach', qo);
        else model = (kind === 'civ' && araCount() > 0 ? makeHumanA(female) : null) ?? makeHumanQ(pick(['m_Casual', 'm_Casual2', 'm_Suit', 'm_Beach', 'm_Worker']), qo);
      } else model = makeHuman({ ...opts, female });
    } catch (e) {
      console.warn('[ped] GLB model eksik, prosedürel yedek', kind, e);
      model = makeHuman({ ...opts, female });
    }
    if (kind === 'boss' && !model.anim) model.group.scale.setScalar(1.06);
    // GLB gövdeye yüz/kıyafet çeşitliliği: şapka, gözlük, sırt çantası.
    if (glbReady() && model.anim && !model.skinned) {
      const hat: 'cap' | 'beanie' | 'police' | 'none' = kind === 'cop' ? 'police'
        : kind === 'gang' ? (Math.random() < 0.4 ? 'beanie' : 'none')
        : kind === 'civ' ? (Math.random() < 0.3 ? (Math.random() < 0.6 ? 'cap' : 'beanie') : 'none')
        : 'none';
      addNpcGear(model, {
        hat,
        shades: kind === 'cop' ? this.stars >= 4 && Math.random() < 0.7 : kind === 'gang' || kind === 'boss' ? Math.random() < 0.4 : Math.random() < 0.18,
        bag: kind === 'civ' && Math.random() < 0.22,
      });
    }
    this.scene.add(model.group);
    this.setupCSMFor(model.group);
    const maxHp = kind === 'civ' || kind === 'swimmer' || kind === 'sunbather' ? 60 : kind === 'ally' || kind === 'doc' || kind === 'hostage' ? 9999 : kind === 'boss' ? 700 : 100;
    const ambientCop = kind === 'cop' && !!o.ambient;
    const startState: Ped['state'] = kind === 'civ' || ambientCop ? 'walk' : kind === 'cop' ? 'attack' : kind === 'swimmer' ? 'swim' : kind === 'sunbather' ? 'lie' : kind === 'hostage' ? 'cower' : 'idle';
    const p: Ped = {
      id: this.nextId++, kind, model, x, y: groundHeight(x, z), z, yaw: o.yaw ?? Math.random() * 6.28, vx: 0, vz: 0, vy: 0, hp: maxHp, maxHp,
      state: startState, edge: 0, edgeDir: 1, pi: 0, prevA: 0, nodeA: 0, side: 1, fear: 0, thx: 0, thz: 0,
      shootCd: rand(0.5, 1.5), keep: !!o.keep, phase: Math.random() * 10, deadT: 0, hostile: kind === 'gang' || kind === 'boss' || (kind === 'cop' && !ambientCop), speedMul: rand(0.8, 1.25),
      weapon: o.weapon ?? 1, dmg: kind === 'cop' ? 6 : kind === 'boss' ? 9 : 7, strafe: Math.random() < 0.5 ? -1 : 1, strafeT: 1, fallT: 0, losT: 0, los: false, tough: false, dropped: false, aimPitch: 0,
      homeX: x, homeZ: z, lkx: x, lkz: z, reactT: 0, stateT: rand(0, 3), role: kind === 'boss' ? 1 : Math.floor(Math.random() * 3),
      coverX: x, coverZ: z, hasCover: false, coverT: 0, peekT: 0, burst: 0,
      stuckT: 0, avoidT: 0, avoidDir: 1, lastX: x, lastZ: z, checkT: Math.random(),
      callT: 0, witness: false, name: o.name, warned: false, waveId: 0,
      wpx: x, wpz: z, wpT: 0, riding: false, follow: kind === 'ally', decided: false, barkT: 0, dodgeT: Math.random(),
    };
    if (kind === 'civ' || ambientCop) pedPlace(p);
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
    this.setupCSMFor(g);
    this.pickups.push({ kind, x, z, value, weapon, mesh: m, t: Math.random() * 6, keep, life: keep ? 1e9 : 90 });
    (this.pickups[this.pickups.length - 1] as Pickup & { group: THREE.Group }).group = g;
  }
  private removePickup(p: Pickup) {
    const g = (p as Pickup & { group?: THREE.Group }).group;
    if (g) { this.scene.remove(g); disposeTree(g, p.kind !== 'weapon'); }
    const i = this.pickups.indexOf(p); if (i >= 0) this.pickups.splice(i, 1);
  }

  /** Noktayı ara: aynı id'den en yakınını verir (her mahallenin kendi karakolu). */
  spotById(id: string) {
    let best: Spot | null = null, bd = Infinity;
    for (const q of this.spots) {
      if (q.id !== id) continue;
      const d = Math.hypot(q.x - this.pl.x, q.z - this.pl.z);
      if (d < bd) { bd = d; best = q; }
    }
    return best;
  }
  private initWorldEntities() {
    this.spots = [
      ...this.world.spots,
      { id: 'save', x: LOC.motelSave[0], z: LOC.motelSave[1], r: 3, label: 'Motel Palmiye · Kaydet & Dinlen', color: '#38e8ff', icon: '⌂' },
      { id: 'courier', x: cityRoadside(3, 26, 1)[0], z: cityRoadside(3, 26, 1)[1], r: 2.8, label: 'Kurye İşi', color: '#ffd23f', icon: '▣' },
      { id: 'race', x: cityRoadside(6, 28, -1)[0], z: cityRoadside(6, 28, -1)[1], r: 2.8, label: 'Sokak Yarışı', color: '#ff3fa4', icon: '⚑' },
      { id: 'vigilante', x: cityRoadside(12, 28, 1)[0], z: cityRoadside(12, 28, 1)[1], r: 2.8, label: 'Mahalle Temizliği', color: '#ff5050', icon: '✖' },
      ...this.gasStations.map((s, i) => ({ id: 'fuel', x: s.spotX, z: s.spotZ, r: 3.6, label: i ? 'Yakıt doldur ($30)' : 'Yakıt doldur ($30)', color: '#5ef2a5', icon: '⛽' })),
    ];
    this.interior = new Interior(this); this.cafe = new Cafe(this); this.venues = new Venues(this);
    // Satılık evlerin gerçek binaları (parsel, duvar, kapı, çit, bahçe, tabela).
    this.houses = new Houses(this);
    // Kafe kendi binasıdır; bank/restoran/berber/market binası şehir planındaki
    // Site kaydından (Venues.buildExteriors) gelir — her işletme için tek bina.
    this.businesses = new Businesses(this);
    // Her evin dış kapısı bir etkileşim noktasıdır: sahip olunan evin içine
    // girilir, satılık evler ilanda kalır (satın alma emlakçıdan).
    for (const s of houseSites()) {
      const owned = this.ownedHouse === s.i;
      this.spots.push({ id: 'ev' + s.i, x: s.doorX, z: s.doorZ, r: 2.4, label: houseSpotLabel(s.i, owned), color: houseSpotColor(owned), icon: '⌂' });
    }
    // Emlakçı: başlangıç sokağında, kapı önünde duran danışman.
    this.spots.push({ id: 'realtor', x: LOC.safe[0] + 11, z: LOC.safe[1] + 4, r: 2.6, label: 'Neon Emlak · ev satın al', color: '#5ef2a5', icon: '⌂' });
    this.applyHouseState();
    for (const sp of this.spots) {
      // İç mekân/etkinlik noktaları dışarıda halka çizmez; dünya noktaları tek shader'lı halkayla işaretlenir.
      if (['bowl', 'hoop', 'dart', 'exit'].includes(sp.id) || sp.id.includes('_')) continue;
      const col = new THREE.Color(sp.color).lerp(new THREE.Color(0xffffff), 0.25);
      const mat = spotRingMaterial(col);
      mat.uniforms.uPhase.value = (this.spotMeshes.length * 1.37) % 6.283;
      const g = new THREE.Mesh(SPOT_RING_GEO, mat);
      const R = sp.r * 0.86; // eski halkadan biraz daha küçük
      g.scale.set(R * 2, 1, R * 2);
      g.position.set(sp.x, groundHeight(sp.x, sp.z) + 0.06, sp.z);
      g.renderOrder = 3;
      this.scene.add(g); this.spotMeshes.push(g);
    }
    for (let i = 0; i < Math.min(12, this.gfx.traffic); i++) this.spawnTraffic(90, 320);
    for (let i = 0; i < Math.min(20, this.gfx.peds); i++) this.spawnAmbientPed(45, 220);
    for (let i = 0; i < 2; i++) this.spawnAmbientCop(60, 200);
    // park halinde motosikletler (binilebilir)
    const bikeSpots: [number, number][] = [roadsideSpot(LOC.safe[0] + 12, LOC.safe[1] + 6, [])].map((q, i) => q ? [q.x, q.z] as [number, number] : [LOC.safe[0] + 12, LOC.safe[1] + 6 + i] as [number, number]);
    for (const [bx, bz] of bikeSpots) { const c = this.spawnCar('moto', pick([0xc0392b, 0x1f2937, 0x0e7490, 0xd4a017]), bx, bz, rand(0, 6.28), 'none', 'idle', true); c.hand = true; c.brake = 0.6; }
    this.romance = new Romance(this); this.romance.init();
    const hp: [number, number][] = [cityRoadside(2, 30, 1), cityRoadside(9, 30, -1), cityRoadside(15, 30, 1), hubRoadside(1, 20, 1), hubRoadside(2, 20, -1), hubRoadside(3, 20, 1), hubRoadside(4, 20, -1)];
    hp.forEach(([x, z], i) => this.spawnPickup(i % 3 === 0 ? 'armor' : 'health', x, z, 0, true));
    [[...cityRoadside(5, 34, 1), 3], [...hubRoadside(5, 24, 1), 4], [...hubRoadside(6, 24, -1), 2]].forEach(([x, z, w]) => this.spawnPickup('weapon', x, z, w === 3 ? 24 : w === 4 ? 5 : 90, true, w));
    [cityRoadside(11, 34, -1), cityRoadside(18, 34, 1), hubRoadside(1, 30, -1), hubRoadside(2, 30, 1)].forEach(([x, z]) => this.spawnPickup('ammo', x, z, 0, true));
    // gizli paketler (24 adet)
    const rnd = mulberry32(4242);
    this.pkgPos = [];
    for (let i = 0; i < 16; i++) { const e = WM.roads.edges[Math.floor(rnd() * WM.roads.edges.length)]; const k = Math.floor(rnd() * e.xs.length); this.pkgPos.push([e.xs[k] + 5, e.zs[k] + 5]); }
    this.pkgPos.forEach(([x, z], i) => { if (!this.packagesFound.has(i)) this.spawnPickup('package', x, z, i, true); });
    // hizmet binaları çevresi
    // Hizmet araçları ve görevliler gerçek yapıların otopark/kapı noktalarında bekler.
    const hs = siteByVenue('hospital'), ps = siteByVenue('police'), fs = siteByVenue('firestation');
    if (hs) hs.bays.slice(0, 2).forEach((b) => this.spawnCar('ambulance', 0xf4f6f8, b.x, b.z, b.yaw, 'none', 'idle', true));
    if (ps) ps.bays.slice(0, 2).forEach((b) => this.spawnCar('police', 0x15151a, b.x, b.z, b.yaw, 'none', 'idle', true));
    if (fs) fs.bays.slice(0, 2).forEach((b) => this.spawnCar('firetruck', 0xd8262c, b.x, b.z, b.yaw, 'none', 'idle', true));
    // Polis, sağlık görevlisi ve itfaiyeci kendi merkezlerinde nöbette bekler.
    this.incidents.initDuty();
    // Diğer mahalle/kasabaların karakol / sağlık ocağı / itfaiye noktaları da
    // gerçek birer yapıya sahip: kendi otoparkında bir araç nöbette durur.
    for (const s of SITES) {
      if (s.hub === 0) continue;
      if (s.id === 'police') this.spawnCar('police', 0x15151a, s.bays[0].x, s.bays[0].z, s.bays[0].yaw, 'none', 'idle', true);
      if (s.id === 'firestation') this.spawnCar('firetruck', 0xd8262c, s.bays[0].x, s.bays[0].z, s.bays[0].yaw, 'none', 'idle', true);
      if (s.id === 'hospital') this.spawnCar('ambulance', 0xf4f6f8, s.bays[0].x, s.bays[0].z, s.bays[0].yaw, 'none', 'idle', true);
    }
    // iskele tekneleri
    this.spawnCar('boat', 0xf4f6fa, LOC.boats[1][0], LOC.boats[1][1], LOC.boatYaw, 'none', 'idle', true);
    this.spawnCar('boat', 0xd22030, LOC.boats[2][0], LOC.boats[2][1], LOC.boatYaw, 'none', 'idle', true);
    // motosikletler: merkez yol ve sahil kenarında park halinde
    const parkedMotos: [number, number, number, number][] = [[7.5, 24, 0xff3fa4, Math.PI / 2], [7.5, 34, 0x38e8ff, Math.PI / 2], [-8.5, 62, 0xffd23f, -Math.PI / 2]];
    const motoTaken: { x: number; z: number }[] = [];
    for (const [mx, mz, mc, my] of parkedMotos) {
      const sp = roadsideSpot(mx, mz, motoTaken);
      if (sp) motoTaken.push(sp);
      this.spawnCar('moto', mc, sp ? sp.x : mx, sp ? sp.z : mz, sp ? sp.yaw : my, 'none', 'idle', true);
    }
    // plaj yaşamı (dokunmatikte azaltılmış: her biri ~8 iskeletli çizim)
    for (let i = 0; i < (this.isTouch ? 4 : 8); i++) { const z = -250 + rnd() * 330 + (rnd() < 0.5 ? 0 : 0); this.spawnPed('sunbather', -382 + rnd() * 14, i % 2 ? z : z + 170, { keep: true }); }
    for (let i = 0; i < (this.isTouch ? 3 : 6); i++) this.spawnPed('swimmer', -412 + rnd() * 4, -200 + rnd() * 400, { keep: true });
    // serbest dolaşım çeteleri
    for (let i = 0; i < 4; i++) this.spawnPed('gang', 60 + i * 4, 40 + (i % 2) * 6, { keep: true, weapon: i % 2 ? 2 : 1 });
  }
  pkgPos: [number, number][] = [];
  private splashT = 0;
  private sprayT = 0;
  /** Yağmurda tekerleklerden su spreyi: yalnız görünen, hızlı araçlardan;
   *  10 Hz'de tek parçacık (partikül havuzu sınırlı, aşırı yük olmaz). */
  private updateWetSpray(dt: number) {
    const wet = this.weather ? this.weather.k : 0;
    if (wet < 0.25) return;
    this.sprayT -= dt;
    if (this.sprayT > 0) return;
    this.sprayT = 0.1;
    const pl = this.pl;
    for (const c of this.cars) {
      if (c.dead || c.type === 'boat' || c.type === 'moto') continue;
      const sp = Math.hypot(c.vx, c.vz);
      if (sp < 9) continue;
      if (c !== this.inCar && !c.model.group.visible) continue;
      if (Math.hypot(c.x - pl.x, c.z - pl.z) > 55) continue;
      const fx = c.vx / sp, fz = c.vz / sp, nx = -fz, nz = fx;
      const side = Math.random() < 0.5 ? 1 : -1;
      const wx = c.x - fx * c.halfLen * 0.7 + nx * side * c.halfW * 0.75;
      const wz = c.z - fz * c.halfLen * 0.7 + nz * side * c.halfW * 0.75;
      this.fx.smokePuff(wx, c.y + 0.16, wz,
        -fx * 1.2 + nx * side * 0.4, 0.5, -fz * 1.2 + nz * side * 0.4,
        0.5 + Math.min(0.5, sp * 0.012), 0.4 + Math.random() * 0.25, 0xdde8f2,
        Math.min(0.38, 0.16 + sp * 0.006) * wet);
    }
  }
  private sidewalkSpot(minD: number, maxD: number) {
    for (let t = 0; t < 6; t++) {
      const r = ROADS.randomSpot(this.pl.x, this.pl.z, minD, maxD, 30, false);
      if (!r) return null;
      const q = ROADS.spotOff(r.edge, r.i, r.dir, ROADS.sidewalkOffset(r.edge, Math.random() < 0.5 ? 1 : -1));
      const x = q.x, z = q.z;
      if (waterDepth(x, z) > 0 || !inBounds(x, z)) continue;
      return { x, z, node: r.dir > 0 ? WM.roads.edges[r.edge].b : WM.roads.edges[r.edge].a };
    }
    return null;
  }
  private doorsCache: DoorSets | null = null;
  private doorsKey = '';
  /** Şehirdeki gerçek bina kapıları (ev/iş/uğrak): sakinlerin rutini buradan seçilir. */
  private doors(): DoorSets {
    const key = this.spots.filter((s) => isDoorSpot(s.id)).map((s) => s.id + Math.round(s.x) + ',' + Math.round(s.z)).join('|');
    if (!this.doorsCache || this.doorsKey !== key) { this.doorsCache = doorSets(this.spots); this.doorsKey = key; }
    return this.doorsCache;
  }
  /** Hedefe varan / araçtan inen yaya sıradan sakine döner: silinmez, kapı rutinine bağlanır. */
  adoptPed(p: Ped) {
    if (p.state === 'dead') return;
    p.script = undefined; p.inside = undefined; p.riding = false;
    p.hostile = false; p.fear = 0; p.vx = 0; p.vz = 0;
    p.state = 'walk'; p.keep = false;
    p.model.group.visible = true;
    p.y = groundHeight(p.x, p.z);
    if (!p.sched) {
      const sc = pickSched(this.doors(), p.x, p.z, Math.random);
      if (sc) { p.sched = sc; p.schedT = 0; }
    }
    p.goalN = undefined; p.goalName = undefined; p.goalDoor = undefined; p.goalHold = 0;
    p.gearOn = undefined;
  }
  spawnAmbientCop(minD = 70, maxD = 180) {
    const s = this.sidewalkSpot(minD, maxD);
    return s ? this.spawnPed('cop', s.x, s.z, { ambient: true }) : null;
  }

  private roadPoint(minD: number, maxD: number) {
    for (let t = 0; t < 8; t++) {
      const r = ROADS.randomSpot(this.pl.x, this.pl.z, minD, maxD);
      if (!r) return null;
      if (waterDepth(r.x, r.z) > 0) continue;
      // Araçlar üst üste doğmasın: aynı kavşak/sokakta yığılmayı engelle.
      if (this.cars.some((c) => Math.hypot(c.x - r.x, c.z - r.z) < 22)) continue;
      if (this.peds.some((p) => p.kind !== 'civ' && Math.hypot(p.x - r.x, p.z - r.z) < 6)) continue;
      return r;
    }
    return null;
  }
  spawnTraffic(minD = 110, maxD = 260) {
    const r = this.roadPoint(minD, maxD);
    if (!r) return null;
    // Trafik türü semt kimliğine göre: merkezde taksi, sanayide van/kamyonet,
    // lüks konutta spor/SUV, kırsalda daha çok sedan.
    const dk = districtKindAt(WM.roads.city?.districts ?? [], r.x, r.z);
    const type: CarType = trafficType(dk, Math.random());
    const color = type === 'taxi' ? 0xf0b020 : type === 'police' ? 0x15151a : pick(CAR_COLORS);
    if (Math.random() < 0.2 && type !== 'police') {
      const e = WM.roads.edges[r.edge];
      const q = ROADS.spotOff(r.edge, r.i, r.dir, Math.max(2.2, e.width * 0.5 - 1.3));
      return this.spawnCar(type, color, q.x, q.z, q.yaw, 'none', 'idle');
    }
    const c = this.spawnCar(type, color, r.x, r.z, r.yaw, 'ai', 'traffic');
    ROADS.adopt(c, r);
    const sp = rand(5, 10); c.vx = Math.sin(r.yaw) * sp; c.vz = Math.cos(r.yaw) * sp;
    return c;
  }
  spawnAmbientPed(minD = 55, maxD = 150) {
    const s = this.sidewalkSpot(minD, maxD);
    if (!s) return null;
    const p = this.spawnPed('civ', s.x, s.z);
    if (p) {
      // Sakinin evi, işi ve uğradığı mekân gerçek bina kapılarıdır.
      const sc = pickSched(this.doors(), s.x, s.z, Math.random);
      if (sc) {
        p.sched = sc; p.schedT = 0;
        // Sakin hedefe varınca silinmez: bina içindeyken listede kalır (model
        // gizli), süresi dolunca kapıdan çıkar; yalnız ölünce/çok uzaklaşınca düşer.
        const inn = insideAt(sc, this.hour);
        if (inn) {
          p.inside = { from: this.hour, until: inn.until, doorX: inn.door.x, doorZ: inn.door.z, yaw: inn.door.yaw };
          p.x = inn.door.x; p.z = inn.door.z; p.y = groundHeight(p.x, p.z);
          p.state = 'idle'; p.vx = 0; p.vz = 0;
          p.model.group.visible = false; p.gearOn = false;
        }
      }
      // Semt davranışı: merkezde hızlı yaya, kırsalda yavaş; lüks konutta koşucu
      // çok, sanayide işçi temposu (hızlı yürüyüş, koşu yok).
      const dk = districtKindAt(WM.roads.city?.districts ?? [], p.x, p.z);
      p.district = dk ?? undefined;
      const tr = pedTrait(dk, Math.random(), Math.random());
      p.speedMul = tr.speedMul;
    }
    return p;
  }

  // ---------------------------------------------------------------- ana döngü
  private frame(dt: number) {
    const probeOn = probe.on;
    const tFrame0 = probeOn ? performance.now() : 0;
    this.renderer.info.reset();
    // Gölge haritası zamana bağlı 12 Hz güncellenir. Eskiden "her 3. kare" idi:
    // 60 FPS'te saniyede 20 ağır geçiş ve her 3. karede düzenli takılma demekti.
    this.shadowT -= dt;
    const doShadow = this.shadowT <= 0;
    if (doShadow) { this.shadowT = 1 / 12; this.renderer.shadowMap.needsUpdate = true; }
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
      const menuPeds = this.pedScratch;
      menuPeds.length = 0; for (const p of this.peds) menuPeds.push(p);
      for (const p of menuPeds) stepPed(this, p, dt);
    }
    if (!this.paused) {
      this.fx.update(dt * this.slow); this.tracers.update(dt);
      if (!this.crowd && this.mode === 'playing') this.crowd = new BeachCrowd(this);
      this.crowd?.update(dt);
    }
    this.updateCamera(dt);
    // Kamera yönü + frustum: ped/araç görünürlüğü mesafe ve görüş piramidiyle birlikte karar verir
    this.camDir.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    this.camera.updateMatrixWorld();
    this._projView.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    this.viewFrustum.setFromProjectionMatrix(this._projView);
    this.updateLights(dt);
    this.updateBeams();
    // Etkileşim halkaları: tek ortak zaman değeri (shader animasyonu, CPU'da ek iş yok).
    for (const sm of this.spotMeshes) {
      const m = (sm as THREE.Mesh).material as THREE.ShaderMaterial | undefined;
      if (m && m.uniforms?.uTime) m.uniforms.uTime.value = this.clockT;
    }
    this.world.update(dt, this.clockT, this.camera, this.worldTarget.set(this.pl.x, 0, this.pl.z));
    if (this.csm) {
      this.csm.lightDirection.copy(this.world.sunDir).negate();
      if (this.gfx.shadows >= 2) {
        this.world.sun.intensity = 0;
        const sunI = this.world.sunBase * (1 - 0.55 * this.world.wet);
        for (const l of this.csm.lights) { l.color.copy(this.world.sun.color); l.intensity = sunI / this.csm.lights.length; }
      }
      this.csm.update();
    }
    // post
    this.weather.update(dt);
    // Post-process geçişleri yalnız masaüstünde ve gerçekten gerektiğinde kurulur;
    // telefonda grade/bloom/godrays hiç yoktur (doğrudan çizim yapılır).
    if (this.grade) {
      this.grade.uniforms.time.value = this.clockT;
      this.grade.uniforms.speed.value = damp(this.grade.uniforms.speed.value, this.speedFx(), 4, dt);
      this.grade.uniforms.hurt.value = this.hurt;
      this.grade.uniforms.dead.value = damp(this.grade.uniforms.dead.value, this.pl.dead ? 1 : 0, 3, dt);
    }
    if (this.godraysPass) {
      // Işık huzmesi yalnız güneş gündüz, dışarıda ve kadrajdayken çizilir; gece,
      // iç mekânda veya güneş ekran dışındayken iki tam ekran geçişi atlanır.
      const sun = this.world.sun.position;
      const facing = (sun.x - this.camera.position.x) * this.camDir.x + (sun.z - this.camera.position.z) * this.camDir.z > 0;
      const want = !!this.gfx.godrays && this.composerOk && !this.wasInside && this.world.night < 0.55 && facing;
      let on = false;
      if (want) {
        _camF.copy(sun).project(this.camera);
        on = _camF.z < 1 && Math.abs(_camF.x) < 1.15 && Math.abs(_camF.y) < 1.15;
        if (on) this.godraysPass.lightPos.set(_camF.x * 0.5 + 0.5, -_camF.y * 0.5 + 0.5);
      }
      this.godraysPass.enabled = on;
    }
    // Night street estetiği: gece bloom ve haze güçlenir, gündüz nötr.
    if (this.bloom) {
      this.bloom.strength = 0.3 + this.world.night * 0.24;
      this.bloom.radius = 0.5 + this.world.night * 0.12;
      this.bloom.threshold = 0.9 - this.world.night * 0.18;
    }
    { const f = this.scene.fog as THREE.Fog, inside = !!(this.interior?.inside || this.cafe?.inside || this.venues?.inside); if (inside !== this.wasInside) { this.wasInside = inside; if (!inside) this.applyGfx(); }     if (inside) { f.near = 80; f.far = 120; } else { f.near = 70 + (1 - this.world.night) * 50; }
    }
    const tRender0 = probeOn ? performance.now() : 0;
    try {
      this.lightBudget.update(this.scene, this.camera.position, this.gfx.lights);
      if (this.composerOk && this.useComposer && this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
    } catch (e) {
      if (this.composerOk && this.composer) { this.composerOk = false; this.renderer.render(this.scene, this.camera); } else throw e;
    }
    this.rCalls = this.renderer.info.render.calls; this.rTris = this.renderer.info.render.triangles;
    if (probeOn) { const tEnd = performance.now(); probe.record(dt, tRender0 - tFrame0, tEnd - tRender0, this.renderer, doShadow); }
    this.hudT += dt;
    if (this.hudT > 0.12) { this.hudT = 0; this.emitHud(); }
    this.updateGps(dt);
    this.mmT += dt;
    if (this.mode === 'playing' && this.mmT > 0.05) { this.mmT = 0; this.drawMinimap(); }
  }
  private mmT = 0;
  private wasInside = false;
  resizeT = 0;
  clockT = 0;

  speedFx() {
    if (!this.inCar || this.paused) return 0;
    const v = Math.hypot(this.inCar.vx, this.inCar.vz);
    return clamp((v - 28) / 30, 0, 1);
  }

  private update(dt: number) {
    this.time += dt;
    const pl = this.pl;
    this.hour = advanceDayHour(this.hour, dt, this.opts.dayRate);
    this.hourT += dt;
    if (this.hourT > 0.25) { this.hourT = 0; this.world.setHour(this.hour); this.world.updateEnv(); if (!this.araPlayer) this.trySwapPlayerAra(); }
    this.hitT = Math.max(0, this.hitT - dt); this.hurt = Math.max(0, this.hurt - dt * 0.9); this.flashT = Math.max(0, this.flashT - dt);
    if (!this.opts.shake) this.shake = 0;
    this.shake = Math.max(0, this.shake - dt * 2.2); this.camKick = damp(this.camKick, 0, 9, dt);
    this.mouseIdle += dt;
    for (const t of this.toasts) t.t -= dt;
    this.toasts = this.toasts.filter((t) => t.t > 0);
    if (this.banner) { this.banner.t -= dt; if (this.banner.t <= 0) this.banner = null; }
    this.world.signalT = this.time;
    // Hortum şeritleri kare başına bir kez yazılır: itfaiye ekibi set() çağırır,
    // çağırmayan yuvalar endFrame'de gizlenir.
    this.water.beginFrame();
    this.incidents.update(dt);
    this.pursuit.update(dt);
    this.cityEvents.update(dt);
    this.fires.update(dt);
    this.water.endFrame();
    this.animals.update(dt);
    this.beachLife.update(dt, this.pl.x, this.pl.z, this.world.night);
    this.wildlife.update(dt, this.world.night);
    this.ambience.update(dt);
    this.cafe.update(dt); this.venues.update(dt); this.updateDisc(dt);
    this.interior.update(dt);
    this.jobs.update(dt);
    // İÇ MEKÂN BAYRAĞI ONARIMI: inside bayrağı takılı kaldıysa (kapıdan çıkıp bayrak
    // kalmış) oyuncu odada sanılıyor — tavan kısması, iç mekan sisi, kamera bozuk. Oda
    // sınırlarının 3 m dışına çıkıldıysa bayrak zorla kapatılır.
    {
      const V = this.venues?.inside && this.venues.current ? VENUES[this.venues.current] : null;
      if (V && (Math.abs(pl.x - V.x) > V.hx + 3 || Math.abs(pl.z - V.z) > V.hz + 3)) this.venues.exit();
      if (this.cafe?.inside && (Math.abs(pl.x - CAFE.x) > CAFE.hx + 3 || Math.abs(pl.z - CAFE.z) > CAFE.hz + 3)) this.cafe.exit();
      if (this.interior?.inside && (Math.abs(pl.x - INT.x) > INT.hx + 3 || Math.abs(pl.z - INT.z) > INT.hz + 3)) this.interior.exit();
    }
    if (this.autoReloadT > 0) { this.autoReloadT -= dt; if (this.autoReloadT <= 0) this.reload(); }
    this.updateDialog(dt);
    this.updateMissions(dt);
    this.updateSide(dt);
    this.updateArrest(dt);
    // Mesai hedeflerini görev/yan etkinlik işaretçilerinden sonra birleştir; aksi hâlde
    // updateMissions aynı karede mesai işaretini siler. İlk ana görev hedefi korunur.
    const jobMarkers = this.jobs.markerTargets();
    if (jobMarkers.length) {
      this.markers = [...jobMarkers, ...this.markers.slice(0, Math.max(0, 6 - jobMarkers.length))];
    }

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

    // HAYALET ARAÇ KORUMASI: içinde olduğumuz araç listeden silindiyse (görev temizliği,
    // patlama sonrası kaldırma) inCar işaretçisi hayalet araca bağlı kalıyordu — kamera
    // gökte süzülüyor, karakter görünmüyor, tüm girdiler sürüşe kilitliyordu ("havadayım").
    if (this.inCar && !this.cars.includes(this.inCar)) {
      const ghost = this.inCar;
      this.inCar = null; ghost.driver = 'none';
      pl.model.group.visible = true;
      pl.x = ghost.x; pl.z = ghost.z; pl.y = groundHeight(ghost.x, ghost.z); pl.vx = pl.vz = pl.vy = 0;
      this.toast('Araç yok oldu — yere indirildin');
    }
    if (this.inCar) this.driveInput(dt); else this.updatePlayerFoot(dt);
    if (this.mouse.has(0) && !this.frozen && !this.inCar && !pl.dead) {
      if (WEAPONS[pl.weapon].auto || this.fireEdge) this.firePlayer();
    }
    this.fireEdge = false;

    // araçlar
    probe.begin('cars');
    // Uzak trafik her 3. karede güncellenir (CPU); kovalayan/sevk araçları her kare.
    this.carTick = (this.carTick + 1) % 3;
    for (const c of this.cars) {
      if (this.carTick !== 0 && c.mode === 'traffic' && c.driver === 'ai' && Math.abs(c.x - pl.x) > 220 && Math.abs(c.z - pl.z) > 220) continue;
      stepCar(this, c, dt);
    }
    probe.end('cars');
    this.updateWetSpray(dt);
    // motosiklet: virajda GERÇEK yatış (vehicles.ts: yanal ivme → atan(ivme/g)),
    // gazda ön kaldırır, hızda süspansiyon hafifçe çöker
    for (const c of this.cars) if (c.type === 'moto') {
      const sp = Math.hypot(c.vx, c.vz);
      c.model.body.rotation.z = c.roll;
      const wheelie = c.driver === 'player' && c.throttle > 0.55 && sp > 1.5 && sp < 16 ? Math.min(0.3, (c.throttle - 0.45) * 0.45) : 0;
      c.model.body.rotation.x = -wheelie;
      c.model.body.position.y = -0.018 * Math.min(1, sp / 30) + Math.sin(this.time * 21) * 0.004 * Math.min(1, sp / 18);
    }
    // derin suya giren araç yüzemez: yavaşlar, sonra batar (tekneler hariç)
    for (const c of this.cars) {
      if (c.type === 'boat' || c.dead) continue;
      const wd = waterDepth(c.x, c.z);
      if (wd > 0.3) {
        c.vx *= 0.9; c.vz *= 0.9;
        if (wd > 1.0) { c.burn += dt; if (c.burn > 2.5) this.damageCar(c, 9999, false); }
      }
    }
    probe.begin('carVsCar');
    for (let i = 0; i < this.cars.length; i++) for (let j = i + 1; j < this.cars.length; j++) carVsCar(this, this.cars[i], this.cars[j]);
    // Sıkışma çözümü: darbeden sonra üst üste binen gövdeleri ayır (iç içe girme yok).
    resolveCarOverlaps(this);
    probe.end('carVsCar');
    this.carInteractions(dt);
    this.carSolidTick = (this.carSolidTick + 1) % 2;
    if (this.carSolidTick === 0) this.carSolids();
    // kopya: NPC rutini (peds.ts) bir pedi listeden çıkarabilir; canlı diziyi değiştirmek sıradakini atlatırdı
    probe.begin('peds');
    const pedList = this.pedScratch;
    pedList.length = 0; for (const p of this.peds) pedList.push(p);
    this.pedTick ^= 1;
    for (const p of pedList) {
      // Uzaktaki sıradan yayalar iki karede bir (görünmez mesafe)
      if (this.pedTick && p.kind === 'civ' && Math.abs(p.x - pl.x) > 100 && Math.abs(p.z - pl.z) > 100) continue;
      stepPed(this, p, dt);
    }
    probe.end('peds');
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
  private pursuit: Pursuit;
  private coyote = 0; private jumpBuf = 0; private landDip = 0; private stamina = 1; private carTick = 0; private pedTick = 0; private policeResetDone = false; private carSolidTick = 0;
  /** havada takılma sayacı (updatePlayerFoot): yerden 8 m+ yukarıda 1.5 sn → zemine bırak */
  private floatT = 0;
  private updatePlayerFoot(dt: number) {
    const pl = this.pl, k = this.keys;
    // NaN konum koruması: bozuk bir hesap konumu NaN yaparsa karakter ÇİZİLMEZ ve
    // kamera kırılır — başlangıç noktasına toparla.
    if (!Number.isFinite(pl.x) || !Number.isFinite(pl.y) || !Number.isFinite(pl.z)) {
      pl.x = LOC.start[0]; pl.z = LOC.start[1]; pl.y = groundHeight(pl.x, pl.z);
      pl.vx = pl.vz = pl.vy = 0;
      if (!pl.model.group.parent) this.scene.add(pl.model.group);
      this.toast('Konum onarıldı');
    }
    // Bankta oturma: hareket kilidi; bir yön tuşu kaldırır.
    if (this.seat && !pl.dead) {
      const kk = this.keys;
      if (kk.has('KeyW') || kk.has('KeyS') || kk.has('KeyA') || kk.has('KeyD') || kk.has('Space')) this.standUp();
      else {
        pl.x = this.seat.x; pl.z = this.seat.z; pl.y = this.seat.y;
        pl.vx = pl.vz = pl.vy = 0; pl.yaw = this.seat.yaw; this.swimming = false;
      }
    }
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
    const wantSprint = (k.has('ShiftLeft') || k.has('ShiftRight')) && !pl.aiming && pl.fireT > 0.8;
    // Koşu kondisyonu: sürekli koşamazsın; durunca dolar.
    this.stamina = clamp(this.stamina + (wantSprint && ml > 0.1 ? -dt * 0.09 : dt * 0.16), 0, 1);
    const sprint = wantSprint && this.stamina > 0.04;
    let speed = pl.aiming ? 2.8 : sprint ? 7.6 : 4.2;
    speed *= 1 + this.fitness * 0.04; if (sprint) speed *= 0.72 + this.stamina * 0.28;
    if (this.swimming) speed = sprint ? 4.6 : 2.9; else if (wading) speed *= 0.72;
    if (ml > 0.01) { pl.vx = damp(pl.vx, mx * speed, 10, dt); pl.vz = damp(pl.vz, mz * speed, 10, dt); }
    else { pl.vx = damp(pl.vx, 0, 12, dt); pl.vz = damp(pl.vz, 0, 12, dt); }
    const ox = pl.x, oz = pl.z;
    pl.x += pl.vx * dt; pl.z += pl.vz * dt;
    const pt = { x: pl.x, z: pl.z }; const hit = { nx: 0, nz: 0, pen: 0 };
    if (resolveCircle(this.col, pt, 0.4, hit, pl.y)) { pl.x = pt.x; pl.z = pt.z; }
    // Yaya NPC'lerin içinden geçme: hafif itme (kare başına tek, ucuz döngü).
    for (const p of this.peds) {
      if (p.state === 'dead' || p.riding) continue;
      const dx = pl.x - p.x, dz = pl.z - p.z, d = Math.hypot(dx, dz), rr = 0.72;
      if (d > 0.001 && d < rr) { const f = (rr - d) / d; pl.x += dx * f * 0.6; pl.z += dz * f * 0.6; }
    }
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
    }
    // dikey: coyote time + zıplama tamponu + değişken zıplama yüksekliği
    const gh = this.swimming ? WATER_Y - 0.22 : groundHeight(pl.x, pl.z, pl.y);
    // HAVADA TAKILMA KURTARMASI: yaya modunda yerden 8 m+ yukarıda 1.5 sn takılı kalırsan
    // (bozuk durum / fırlatma / yüklenmeyen zemin) zemine bırakılır — "havadayım" kilitmesi.
    this.floatT = pl.y > gh + 8 ? this.floatT + dt : 0;
    if (this.floatT > 1.5) { pl.y = gh; pl.vy = 0; this.floatT = 0; this.toast('Yere bırakıldın'); }
    const onGround = pl.y <= gh + 0.07 && pl.vy <= 0.01;
    this.coyote = onGround ? 0.13 : Math.max(0, this.coyote - dt);
    this.jumpBuf = !frozen && k.has('Space') ? 0.16 : Math.max(0, this.jumpBuf - dt);
    if (this.swimming) { pl.y = damp(pl.y, gh, 8, dt); pl.vy = 0; this.landDip = 0; }
    else {
      if (this.jumpBuf > 0 && this.coyote > 0) {
        pl.vy = 5.4; this.jumpBuf = 0; this.coyote = 0; this.audio.footstep(false, 'stone');
      }
      // tuş bırakılınca yükseliş erken kesilir (kısa zıplama kontrolü)
      if (!k.has('Space') && pl.vy > 2.0) pl.vy -= 24 * dt;
      if (pl.vy > 0.5 && this.prevVy <= 0.5 && this.jumpLog.length < 40) this.jumpLog.push({ t: +this.time.toFixed(1), src: k.has('Space') ? 'tus' : 'dis-kuvvet', x: Math.round(pl.x), z: Math.round(pl.z), vy: +pl.vy.toFixed(1) });
      this.prevVy = pl.vy;
      pl.vy -= 16 * dt; pl.y += pl.vy * dt;
      if (pl.y <= gh) {
        if (this.prevVy < -5) this.landDip = Math.min(0.18, (-this.prevVy - 5) * 0.013);
        pl.y = gh; pl.vy = 0;
      }
      // İç mekânda tavana takılma: tavanı geçip dışarısı (deniz) görünmesin.
      // Tüm iç mekanlar (venues, cafe, arcade) için geçerli; her birinin tavan yüksekliği farklı.
      let indoorCeil = Infinity;
      if (this.venues?.inside) indoorCeil = Math.min(indoorCeil, this.venues.current === 'police' ? 7.0 : 3.4);
      if (this.cafe?.inside) indoorCeil = Math.min(indoorCeil, 3.6);
      if (this.interior?.inside) indoorCeil = Math.min(indoorCeil, 5.4);
      if (indoorCeil < Infinity && pl.y > indoorCeil) { pl.y = indoorCeil; pl.vy = Math.min(pl.vy, 0); }
      this.landDip = damp(this.landDip, 0, 7, dt);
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
    // Karakter NEDEN OLURSA OLSUN kaybolmasın: animatePlayer içinde bir hata olsa bile
    // model doğru konumda ve görünür force'lanır (asla kaybolmayan karakter sözü).
    try { this.animatePlayer(dt, sp); } catch (e) {
      console.error('[player] animatePlayer hatası', e);
      const m = pl.model;
      if (!m.group.parent) this.scene.add(m.group);
      m.group.visible = true; m.group.position.set(pl.x, pl.y, pl.z); m.group.rotation.y = pl.yaw;
    }
  }

  private animatePlayer(dt: number, sp: number) {
    const pl = this.pl, m = pl.model;
    pl.phase += dt * (3 + sp * 1.5);
    m.group.visible = (!this.inCar || this.inCar.type === 'moto') && this.camMode !== 3;   // birinci şahısta gövde kapalı
    // Otururken konum sabit: zıplama/yerçekimi/kayma konumu oynatmasın.
    if (this.seat && !pl.dead) {
      pl.x = this.seat.x; pl.z = this.seat.z; pl.y = this.seat.y;
      pl.vx = pl.vz = pl.vy = 0;
    }
    // ---- bankta oturma pozu: kalça oturak yüksekliğinde, uyluklar öne kıvrık, sırt dik
    if (this.seat && !pl.dead && !this.inCar) {
      m.guns.forEach((gn) => (gn.visible = false));
      m.group.position.set(pl.x, pl.y, pl.z); m.group.rotation.set(0, pl.yaw, 0); m.group.visible = this.camMode !== 3;
      if (m.anim) {
        // GLB iskeleti: hazır 'sit' pozu kalçayı oturak yüksekliğine indirir ve dizleri kırar.
        m.anim.pose = 'sit'; m.anim.play('idle', 1); m.anim.update(dt);
      } else {
        // Prosedürel model: kalça oturakta, uyluklar önde, dizler 90°, eller diz üstünde.
        m.rig.position.y = -0.44; m.rig.position.z = 0; m.rig.rotation.x = 0.06; m.rig.rotation.z = 0;
        m.legL.rotation.x = m.legR.rotation.x = -1.45;
        m.legL.rotation.z = 0.05; m.legR.rotation.z = -0.05;
        if (m.kneeL && m.kneeR) { m.kneeL.rotation.x = m.kneeR.rotation.x = 1.4; }
        if (m.footL && m.footR) { m.footL.rotation.x = m.footR.rotation.x = -0.15; }
        m.armL.rotation.x = -0.32; m.armR.rotation.x = -0.32;
        m.armL.rotation.z = 0.12; m.armR.rotation.z = -0.12;
      }
      return;
    }
    // hayvan sevme / besleme: çömel, elini uzat, sıvazla (prosedürel modelde tam el animasyonu)
    if (this.petAct && !pl.dead && !this.swimming) {
      this.petAct.t -= dt;
      if (this.petAct.t <= 0) this.petAct = null;
      else {
        const feed = this.petAct.feed;
        m.guns.forEach((gn) => (gn.visible = false));
        m.group.position.set(pl.x, pl.y, pl.z); m.group.rotation.y = pl.yaw;
        m.legL.rotation.x = m.legR.rotation.x = -0.55;
        if (m.kneeL && m.kneeR && m.footL && m.footR) { m.kneeL.rotation.x = m.kneeR.rotation.x = 0.8; m.footL.rotation.x = m.footR.rotation.x = 0.45; }
        m.rig.rotation.x = feed ? 0.38 : 0.6;
        m.armR.rotation.x = feed ? -1.1 : -0.65 + Math.sin(this.clockT * 9) * 0.32;   // sıvazlama / mama verme
        m.armR.rotation.z = 0;
        m.armL.rotation.x = -0.2;
        if (m.anim) { m.anim.pose = 'cower'; m.anim.play('idle', 1); m.anim.update(dt); }
        return;
      }
    }
    if (this.inCar?.type === 'moto' && !pl.dead) {
      // Motosiklet sürüş pozu: gövde öne eğik, bacaklar bükük, kollar gidonda; virajda motorla BİRLİKTE yatar.
      const c = this.inCar;
      m.rig.rotation.x = 0.16; m.rig.position.y = 0.04; m.rig.position.z = 0.02;
      m.legL.rotation.x = -1.2; m.legR.rotation.x = -1.2;
      m.legL.rotation.z = 0.2; m.legR.rotation.z = -0.2;
      m.armL.rotation.x = -1.3; m.armR.rotation.x = -1.3;
      m.armL.rotation.z = -0.22; m.armR.rotation.z = 0.22;
      m.guns.forEach((g) => (g.visible = false));
      m.group.position.set(c.x, c.y + 0.05, c.z);
      m.group.rotation.set(0, c.yaw, c.roll);
      if (m.anim) { m.anim.pose = 'sit'; m.anim.play('idle', 1); m.anim.update(dt); }
      return;
    }
    if (this.swimming && !pl.dead) {
      // Serbest stil: gövde suya yatık, kollar sırayla, bacaklar hızlı çırpma, gövde hafif yatar.
      const ph = pl.phase * 1.6, s2 = Math.sin(ph), c2 = Math.cos(ph), k = Math.min(1, sp / 2.6);
      m.rig.rotation.x = 1.28 - k * 0.06; m.rig.rotation.z = s2 * 0.12 * k;
      m.rig.position.y = 0.02 + Math.sin(ph * 2) * 0.035; m.rig.position.z = 0;
      m.legL.rotation.x = s2 * 0.5 * k; m.legR.rotation.x = -s2 * 0.5 * k;
      m.legL.rotation.z = 0.08; m.legR.rotation.z = -0.08;
      m.armL.rotation.x = -2.5 + s2 * 1.15 * k; m.armR.rotation.x = -2.5 - s2 * 1.15 * k;
      m.armL.rotation.z = -0.35 - c2 * 0.25 * k; m.armR.rotation.z = 0.35 + c2 * 0.25 * k;
      m.guns.forEach((g) => (g.visible = false));
      m.group.position.set(pl.x, pl.y, pl.z); m.group.rotation.y = pl.yaw;
      // kol çekişinde su sıçraması
      if (sp > 1.2 && Math.random() < 0.35) this.fx.smokePuff(pl.x + Math.sin(pl.yaw) * 0.9, WATER_Y + 0.08, pl.z + Math.cos(pl.yaw) * 0.9, 0, 0.9, 0, 0.35, 0.55, 0xeaf6ff, 0.45);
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
      // Prosedürel model (GLB hazır olmadığında): gerçek yürüyüş döngüsü — diz/bilek/dirsek
      if (!m.anim) gaitHuman(m, pl.phase, sp, sp > 5.4);
      m.armL.rotation.z = 0; m.armR.rotation.z = 0;
      m.rig.rotation.x = m.anim ? 0 : m.rig.rotation.x; m.rig.position.y = -this.landDip * 0.8 + (m.anim ? 0 : m.rig.position.y); m.rig.position.z = 0;
      const sw = Math.sin(pl.phase) * clamp(sp * 0.17, 0, 0.95);
      if (m.anim) { m.legL.rotation.x = sw; m.legR.rotation.x = -sw; }
      const w = pl.weapon;
      // Bıçak savurması: elde bıçak modeli (guns[5]) görünür, kol öne uzanır.
      const knifeSwing = this.knifeT > 0;
      const armed = (w !== 0 && (pl.aiming || pl.fireT < 1.2)) || knifeSwing;
      m.guns.forEach((g, i) => (g.visible = i === w && w !== 0 && !this.inCar));
      if (knifeSwing) m.guns.forEach((g, i) => (g.visible = i === 5));
      if (armed) {
        m.armR.rotation.x = -Math.PI / 2 - this.camPitch * 0.9 + (this.flashT > 0 ? 0.12 : 0); m.armR.rotation.z = 0;
        m.armL.rotation.x = -1.28 - this.camPitch * 0.7; m.armL.rotation.z = 0.56;   // sol el silahı alttan destekler
      } else if (w !== 0) {
        m.armR.rotation.x = -0.5; m.armR.rotation.z = 0; m.armL.rotation.x = -sw * 0.8; m.armL.rotation.z = 0;
      } else if (m.anim) {
        m.armL.rotation.x = -sw * 0.9; m.armL.rotation.z = 0;
        m.armR.rotation.x = pl.punchT > 0 ? -Math.PI / 2 : sw * 0.9; m.armR.rotation.z = 0;
      } else if (pl.punchT > 0) {
        m.armR.rotation.x = -Math.PI / 2;   // yumruk: gait zaten kolları verir
      }
      pl.punchT = Math.max(0, pl.punchT - dt);
      this.knifeCd = Math.max(0, this.knifeCd - dt);
      this.knifeT = Math.max(0, this.knifeT - dt);
    }
    m.group.position.set(pl.x, pl.y, pl.z); m.group.rotation.y = pl.yaw;
    if (m.anim && !pl.dead) {
      const a = m.anim, w = pl.weapon;
      const armedPose = ((w !== 0 && (pl.aiming || pl.fireT < 1.2)) || this.knifeT > 0) && !this.swimming;
      try {
        if (this.swimming) a.play('walk', 1.5); else if (sp > 5.2) a.play('run', clamp(sp / 5.2, 0.8, 1.5)); else if (sp > 0.3) a.play('walk', clamp(sp / 1.6, 0.6, 2)); else a.play('idle', 1);
        a.pose = armedPose ? 'aim' : 'none'; a.pitch = this.camPitch * 0.9;
        a.air = !this.swimming && pl.y > groundHeight(pl.x, pl.z) + 0.2;
        a.update(dt);
      } catch (e) {
        // GLB iskelet animasyonu bozuksa KALICI olarak kapat: karakter pozda donuk kalır
        // ama ASLA kaybolmaz (konsol: neden görünsün).
        console.error('[player] iskelet animasyonu bozuk, prosedürel poza geçildi', e);
        m.anim = undefined;
      }
    }
  }

  // ---------------------------------------------------------------- araç sürüşü
  private driveInput(dt: number) {
    const c = this.inCar!, k = this.keys, pl = this.pl;
    const frozen = this.frozen || pl.dead;
    const autoG = this.isTouch && this.opts.autoGas && !this.touchBrake;
    const w = !frozen && (k.has('KeyW') || this.touchGas || autoG), s = !frozen && (k.has('KeyS') || this.touchBrake);
    // yakıt: dolum sürerken araç kilitli, depo dolarsa para düşer
    if (this.refuelT > 0) {
      this.refuelT -= dt; c.vx *= 0.85; c.vz *= 0.85;
      this.hud.progress = `Yakıt %${Math.min(100, Math.round((1 - this.refuelT / 3.5) * 100))}`;
      const gs = this.nearestGas();
      if (Math.random() < 0.35 && gs) this.fx.spark(gs.x + 0.55, groundHeight(gs.x, gs.z) + 0.6, gs.z + 1.25, 1, 0x7bd88f);
      if (this.refuelT <= 0) {
        c.fuel = 1; this.spend(30); this.audio.cash(); this.hud.progress = '';
        this.toast(`Depo doldu (${fmtMoney(-30)})`, 'money');
      }
    }
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    const vF = c.vx * fx + c.vz * fz;
    if ((c.fuel ?? 1) <= 0) {
      c.throttle = 0; c.brake = 0;
      if (!this.fuelWarn) { this.fuelWarn = true; this.toast('Yakıt bitti! Benzinliğe git ya da telefondan yol yardımı çağır', 'danger'); }
    } else {
      this.fuelWarn = false;
      if ((c.fuel ?? 1) < 0.2 && !this.fuelLowWarn) { this.fuelLowWarn = true; this.toast('Depo %20 — benzinliğe yol ver', 'danger'); }
      if ((c.fuel ?? 1) > 0.3) this.fuelLowWarn = false;
      if (this.refuelT <= 0) c.throttle = (w ? 1 : 0) - (s ? 1 : 0);
      if (w) c.fuel = Math.max(0, (c.fuel ?? 1) - dt * 0.0014 * (0.35 + Math.abs(c.throttle)));
    }
    c.brake = 0;
    if (s && vF > 1.5) { c.throttle = 0; c.brake = 1; }
    if (frozen && !pl.dead) { c.brake = 0.6; c.throttle = 0; }
    c.hand = !frozen && k.has('Space');
    let tgt = frozen ? 0 : this.touchSteer !== null ? this.touchSteer : (this.isTouch && this.opts.tilt) ? this.tiltV : (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    if (this.isTouch && this.opts.assist) tgt *= 1 / (1 + Math.max(0, vF) / 28); // hız arttıkça direksiyon duyarlılığı azalır
    this.steerIn = damp(this.steerIn, tgt, tgt === 0 ? 12 : (this.touchSteer !== null ? 14 : 8), dt);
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
      if (sp.id === 'fuel') { if (!this.inCar) continue; }
      else if (sp.id === 'garage' ? !this.inCar : !!this.inCar) continue;
      return sp;
    }
    return null;
  }
  /** Bankta otur: konum sabitlenir, kamera serbest kalır. */
  sitAt(s: { x: number; z: number; y: number; yaw: number }) {
    const pl = this.pl;
    pl.x = s.x; pl.z = s.z; pl.y = s.y; pl.vx = pl.vz = pl.vy = 0; pl.yaw = s.yaw;
    this.camYaw = s.yaw; this.camPitch = -0.06;
    this.seat = s;
    this.toast('Oturdun — kalkmak için E veya hareket');
  }
  standUp() {
    const s = this.seat; this.seat = null;
    if (!s) return;
    const pl = this.pl;
    pl.x = s.x + Math.sin(s.yaw) * 0.9; pl.z = s.z + Math.cos(s.yaw) * 0.9;
    pl.y = groundHeight(pl.x, pl.z);
  }
  interact() {
    if (this.pl.dead || this.bustedT > 0) return;
    if (this.seat) { this.standUp(); return; }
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
    const seat = this.world.open.nearestSeat(this.pl.x, this.pl.z, 1.8);
    if (seat) { this.sitAt(seat); return; }
    this.animals.petNearest();
  }
  private useSpot(sp: Spot) {
    if (sp.id === 'sohbet' && this.village?.talk()) return;
    if (this.romance?.use(sp.id)) return;
    if (sp.id === 'realtor') { this.openHousing(); return; }
    // Ev kapıları: sahip olunan evin içine girilir; satılık evler ilanda kalır.
    { const m = /^ev(\d+)$/.exec(sp.id);
      if (m) {
        const i = parseInt(m[1], 10);
        if (this.ownedHouse === i) this.venues.enter('home');
        else this.toast(`${HOUSES[i]?.name ?? 'Ev'} satılık — Neon Emlak'tan satın al`);
        return;
      }
    }
    if (this.cafe.use(sp.id) || this.venues.use(sp.id)) return;
    if (this.jobs?.use(sp.id)) return;
    if (sp.id === 'fuel') { this.startRefuel(); return; }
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
    else if (id === 'wanted') { this.clearWanted(); this.toast('Araç kimliği değişti: aranma sıfırlandı'); }
    else if (id === 'restore' && this.confiscated) { pl.owned = [...this.confiscated.owned]; pl.mag = [...this.confiscated.mag]; pl.reserve = [...this.confiscated.reserve]; this.confiscated = null; }
    else if (id === 'save') { this.saveGame(false); }
    else if (id === 'bank_deposit') { this.bankDeposit(this.money); }
    else if (id === 'bank_withdraw') { this.bankWithdraw(); }
    else if (id === 'bank_info') { /* yalnız bilgi satırı */ }
    else if (id === 'rest') {
      const day = Math.floor(this.hour / 24); this.hour = (this.hour % 24 >= 8 ? day + 1 : day) * 24 + 8;
      this.world.setHour(this.hour); this.world.updateEnv(true); pl.hp = 100; this.clearWanted(); this.saveGame(true);
    } else ok = false;
    if (ok) { this.charge(it.price, 'shop:' + it.id); this.audio.cash(); if (it.price > 0) this.toast(`${fmtMoney(-it.price)} · ${it.label}`, 'money'); }
    this.shop.state = this.buildShop(this.shop.kind);
    this.emitHud(true);
  }
  sleepAtHome() {
    const pl = this.pl, day = Math.floor(this.hour / 24); this.hour = (this.hour % 24 >= 8 ? day + 1 : day) * 24 + 8;
    this.world.setHour(this.hour); this.world.updateEnv(true); pl.hp = 100; this.clearWanted(); this.saveGame(true); this.toast('İyi uyudun · can doldu · oyun kaydedildi');
  }
  private araPlayer = false;
  private trySwapPlayerAra(i = this.outfit) {
    if (!araPlayerReady()) return false;
    const m = makeHumanA(false, 'civ', i);
    if (!m) return false;
    this.scene.remove(this.pl.model.group);
    this.scene.add(m.group); this.applyCSM(m.group); this.pl.model = m; this.outfit = i; this.araPlayer = true;
    return true;
  }
  applyOutfit(i: number) {
    if (this.araPlayer && this.trySwapPlayerAra(i)) return;
    this.scene.remove(this.pl.model.group);
    const m = glbReady() ? makeHumanQ(OUTFITS[i].file, { skin: 0xd9a37e, hair: this.hairColor }) : makeHuman(OUTFITS[i].o); this.scene.add(m.group); this.applyCSM(m.group); this.pl.model = m; this.outfit = i;
  }

  // ---------------------------------------------------------------- kayıt
  saveExists = false;
  hasSave() { return this.saveExists; }
  ctxLost = false;
  readonly roads = ROADS;
  /** Oturulan bank (null = ayakta). */
  seat: { x: number; z: number; y: number; yaw: number } | null = null;
  /** Emlakçı ekranı ve sahip olunan ev (kayıtta saklanır). */
  housingOpen = false;
  ownedHouse = -1;
  /** Satılık evlerin gerçek binaları (kapı, çit, bahçe, tabela) ve çarpışmaları. */
  houses!: Houses;
  /** İşletme binaları (kafe/restoran, berber, market, banka): gerçek binalar. */
  businesses!: Businesses;
  fires!: FireManager; cafe!: Cafe; venues!: Venues; weather!: Weather; animals!: AnimalManager; perf!: PerfMeter; ambience!: Ambience; beachLife!: BoardwalkLife; wildlife!: Wildlife;
  gpsInfo() { return this.gpsRoute ? this.gpsRoute.length : 0; }
  /** QA: iskeletli gövde birleştirme sayıları (kaç model, kaç parça, kaç başarısız). */
  skinInfo() { return skinMergeInfo(); }
  private saveN = 0;
  private snapshot(): SaveData {
    const pl = this.pl;
    return { v: SAVE_VERSION, money: this.money, mIdx: this.mIdx, storyDone: this.storyDone, owned: pl.owned.slice(), mag: pl.mag.slice(), reserve: pl.reserve.slice(), hour: this.hour, outfit: this.outfit, ownedOutfits: this.ownedOutfits.slice(), packages: [...this.packagesFound], t: Date.now(), n: ++this.saveN, bankBalance: this.bankBalance, bankHour: this.bankHour, hairColor: this.hairColor, fitness: this.fitness, house: this.ownedHouse };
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
  /** Slotu siler (ana kayıt ve yedeği). Geri alınamaz: arayüz iki adım onay ister. */
  deleteSlot(i: number): boolean {
    try {
      localStorage.removeItem(slotKey(i));
      localStorage.removeItem(slotKey(i) + '_bak');
    } catch { this.toast(`Slot ${i} silinemedi`, 'danger'); return false; }
    this.toast(`Slot ${i} silindi`, 'info');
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
    this.ownedHouse = Number.isInteger(d.house) && d.house >= 0 && d.house < HOUSES.length ? d.house : -1;
    // Kayıttaki ev: kapı noktası (harita etiketi) ve tabela sahibe göre güncellenir.
    this.applyHouseState();
    this.ownedOutfits = OUTFITS.map((_, i) => !!d.ownedOutfits[i] || i === 0);
    if (this.ownedOutfits[d.outfit]) this.applyOutfit(d.outfit);
    for (const n of d.packages) this.packagesFound.add(n);
    for (const pk of [...this.pickups]) if (pk.kind === 'package' && this.packagesFound.has(pk.value)) this.removePickup(pk);
    pl.weapon = pl.owned[1] ? 1 : 0;
  }
  continueGame() {
    this.audio.init(); this.audio.resume(); plinkUnlock();
    this.mode = 'playing'; this.paused = false; this.bustedT = 0; this.arrestT = 0;
    if (!this.loadGame()) { this.beginStory(); return; }
    this.world.setHour(this.hour); this.world.updateEnv(true);
    this.camYaw = -Math.PI / 2; this.camPitch = -0.1;
    if (this.storyDone) {
      const sv = this.spotById('save');
      this.teleportPlayer(sv ? sv.x : LOC.safe[0], sv ? sv.z : LOC.safe[1], 0);
      this.hud.mission = 'Serbest Dolaşım'; this.hud.objective = 'Şehir senin! Araç çal, tekne sür, görevlere katıl.';
    } else this.startMission(this.mIdx, true);
    this.startAtHome(); // kayıttan devam da evinden başlar
    this.snapCamera();
    this.requestLock(); this.hud.mode = 'playing'; this.emitHud(true);
  }

  /** Kamerayı oyuncunun yanına çak: açılışta uzaktan süzülme animasyonu yok. */
  snapCamera() {
    const pl = this.pl;
    this.camPos.set(pl.x, pl.y + 1.75, pl.z);
    this.camera.position.copy(this.camPos);
    this.camFarT = 0;
  }

  // ---------------------------------------------------------------- grafik ayarları
  private loadGfx() { gfxLoadGfx(this); }
  setPreset(p: 'lowest' | 'low' | 'medium' | 'high') { gfxSetPreset(this, p); }
  setGfx(part: Partial<Gfx>) { gfxSetGfx(this, part); }
  private applyGfx() { gfxApplyGfx(this); }
  lastPr = -1; lastW = -1; lastH = -1;

  private perfTick(dt: number) { gfxPerfTick(this, dt); }
  lastAvg = 0;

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

  // ---------------------------------------------------------------- meslekler
  /** Telefon "Meslekler": seviye, kazanç ve aktif mesai. */
  jobList(): JobInfo[] { return this.jobs ? this.jobs.info() : JOBS.map((j) => ({ ...j, level: 1, xp: 0, pay: 0, active: false })); }
  /** Mesaiye başla: süren görev/etkinlik engel değil (ikisi birlikte yürür). */
  startJob(id: JobId) {
    return this.jobs?.start(id) ?? false;
  }
  stopJob() { this.jobs?.stop('Mesai bırakıldı'); }
  get jobActive(): JobId | null { return this.jobs?.active ?? null; }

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
  private lastReport = -99;
  private defensiveGunfireUntil = 0;
  private defensiveGunfireAt = { x: 0, z: 0 };
  reportCrime(p: Ped) {
    if (this.pl.dead || this.stars >= 1) return;
    if (this.time < this.defensiveGunfireUntil && Math.hypot(p.x - this.defensiveGunfireAt.x, p.z - this.defensiveGunfireAt.z) < 50) return;
    // Tanık her atışta hemen polisi aramaz: aramalar arasında 8 sn geçer,
    // böylece iki el ateş etmek aranma seviyesini zıplatıp polis getirmez.
    if (this.time - this.lastReport < 8) return;
    this.lastReport = this.time;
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
    if (this.stars > 0 && this.stars < 3 && !pl.dead && this.bustedT <= 0) for (const p of this.peds) if (p.kind === 'cop' && p.state === 'arrest' && Math.hypot(p.x - pl.x, p.z - pl.z) < 3.2) adj++;
    const speed = this.inCar ? Math.hypot(this.inCar.vx, this.inCar.vz) : Math.hypot(pl.vx, pl.vz);
    // Araç içinde tutuklama yok: polis ancak yaya yakalayınca tutuklar.
    if (!this.inCar && adj > 0 && speed < 4.5 && !this.swimming) this.arrestT += dt * (adj > 1 ? 1.4 : 1); else this.arrestT = Math.max(0, this.arrestT - dt * 1.5);
    if (this.arrestT > 2.4) this.bust();
  }
  bust() {
    if (this.bustedT > 0 || this.pl.dead) return;
    const pl = this.pl;
    this.bustedT = 3.2; this.arrestT = 0; this.audio.missionFail();
    // Açık kalan diyalog/telefon/harita oyunu dondurmasın (hücrede kilitli kalma).
    this.dialog.active = false; this.subtitle = null; this.dialogSkip = false;
    this.phoneOpen = false; this.mapOpen = false; this.shop = null;
    if (this.inCar) this.exitCar();
    this.confiscated = { owned: [...pl.owned], mag: [...pl.mag], reserve: [...pl.reserve] };
    pl.owned = [true, false, false, false, false]; pl.mag = [0, 0, 0, 0, 0]; pl.reserve = [0, 0, 0, 0, 0]; pl.weapon = 0;
    const fee = Math.min(this.money, 200 + Math.floor(this.money * 0.08)); this.spend(fee);
    this.clearWanted();
    this.toast(`Para cezası: -$${fee}`); this.toast('Silahlara el konuldu · karakoldaki nöbetçiden $500 ile geri al');
    this.venues.jail();
    if (this.mActive) { this.failMission('Tutuklandın'); this.retryT = 0; }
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
      else { p.state = 'flee'; p.fear = 8; p.thx = this.pl.x; p.thz = this.pl.z; if (this.copNear(12) && this.stars === 0 && Math.random() < 0.5) this.addWanted(1); }
      p.vx = lx * 3; p.vz = lz * 3;
      this.alertPeds(c.x, c.z, 25);
    }
    c.driver = 'player'; c.mode = 'idle'; c.hand = false;
    c.model.group.visible = true;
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
    // Mekândan dışarı ışınlandık: iç mekan bayrağı ("karakolda" durumu) takılı kalmasın.
    const vid = this.venues?.current;
    if (vid) {
      const V = VENUES[vid];
      if (Math.abs(x - V.x) > V.hx || Math.abs(z - V.z) > V.hz) this.venues.forceExit();
    }
    if (this.cafe?.inside) {
      if (Math.abs(x - CAFE.x) > CAFE.hx || Math.abs(z - CAFE.z) > CAFE.hz) this.cafe.forceExit();
    }
    if (this.interior?.inside) {
      if (Math.abs(x - INT.x) > INT.hx || Math.abs(z - INT.z) > INT.hz) this.interior.forceExit();
    }
    const pl = this.pl;
    this.swimming = false;
    this.seat = null;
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

  /** Kamera bakış yönü (metot): firePlayer nişan ışını için. ALAN camDir (vektör) ile
   *  AYNI ADI TAŞIMAMALI — alan, prototip metodunu gölgeliyor ve çağrı kırılıyordu. */
  private cameraDir(out: THREE.Vector3) { return this.camera.getWorldDirection(out); }

  private castRay(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, range: number, ignoreCar: Car | null) {
    let best = rayWorld(this.col, ox, oy, oz, dx, dy, dz, range);
    let kind: 'none' | 'world' | 'ped' | 'car' | 'prop' | 'heli' = best < range ? 'world' : 'none';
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
    const heli = this.pursuit?.heli;
    if (heli && heli.visible && !this.pursuit.heliDead) {
      const t = raySphere(ox, oy, oz, dx, dy, dz, heli.position.x, heli.position.y, heli.position.z, 3.5);
      if (t < best) { best = t; kind = 'heli'; }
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
    // Namlu ağzı: EL hizasında (eskiden y+1.4 = boyun/omuz hizasıydı → mermi kafadan
    // çıkıyormuş gibi görünüyordu). Omuz-gömlek hizası: öne 0.62, sağa küçük ofset.
    return out.set(pl.x + fx * 0.62 - rx * 0.26, pl.y + 1.12, pl.z + fz * 0.62 - rz * 0.26);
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
    const dir = this.cameraDir(this.raycasterDir).clone();
    const pivotDist = this.camera.position.distanceTo(new THREE.Vector3(pl.x, pl.y + 1.5, pl.z));
    const o = this.camera.position.clone().addScaledVector(dir, pivotDist);
    const muzzle = this.muzzlePos(new THREE.Vector3());
    const moving = Math.hypot(pl.vx, pl.vz) > 1.5;
    const spread = w.spread * (pl.aiming ? 0.55 : 1) * (moving ? 1.5 : 1);
    this.audio.gun(w.id, 1, { x: muzzle.x, y: muzzle.y, z: muzzle.z });
    const defending = this.peds.some((p) => p.hostile && (p.kind === 'gang' || p.kind === 'boss')
      && (p.state === 'attack' || p.state === 'cover' || p.state === 'alert')
      && Math.hypot(p.x - pl.x, p.z - pl.z) < 48);
    if (defending) {
      this.defensiveGunfireUntil = this.time + 7;
      this.defensiveGunfireAt.x = pl.x; this.defensiveGunfireAt.z = pl.z;
    }
    this.alertPeds(pl.x, pl.z, 55);
    hearGun(this, pl.x, pl.z, 75);
    // Namlu ağzı alevi + kor kıvılcımları (ışık hafif: sahne çakması olmasın)
    this.muzzleLight.position.copy(muzzle); this.muzzleLight.intensity = 22;
    this.fx.muzzleFlash(muzzle.x, muzzle.y, muzzle.z, dir.x, dir.y, dir.z);
    this.camKick += w.recoil; this.camPitch = clamp(this.camPitch + w.recoil * 0.5, -1.15, 1.1);
    this.shake = Math.max(this.shake, w.id === 3 ? 0.5 : w.id === 4 ? 0.8 : 0.12);
    if (w.id === 4) { this.fireRocket(muzzle, dir, o); return; }
    // MERMİ ZİNCİRİ: nişangâh hedefini kamera ışını bulur; MERMİ NAMLUDAN çıkar ve
    // namlu→hedef doğrultusunda tekrar ışınlanır (eskiden her şey kamera/kafadan geliyordu).
    const _aim = new THREE.Vector3(), _d2 = new THREE.Vector3();
    for (let i = 0; i < w.pellets; i++) {
      const d = dir.clone();
      d.x += (Math.random() - 0.5) * spread * 2; d.y += (Math.random() - 0.5) * spread * 2; d.z += (Math.random() - 0.5) * spread * 2;
      d.normalize();
      const r0 = this.castRay(o.x, o.y, o.z, d.x, d.y, d.z, w.range, null);
      _aim.set(o.x + d.x * r0.t, o.y + d.y * r0.t, o.z + d.z * r0.t);
      _d2.copy(_aim).sub(muzzle);
      if (_d2.lengthSq() < 1e-4) _d2.copy(d); else _d2.normalize();
      const r = this.castRay(muzzle.x, muzzle.y, muzzle.z, _d2.x, _d2.y, _d2.z, w.range, null);
      const end = new THREE.Vector3(muzzle.x + _d2.x * r.t, muzzle.y + _d2.y * r.t, muzzle.z + _d2.z * r.t);
      if (i < 4 || w.pellets === 1) this.tracers.add(muzzle, end);
      this.bulletImpact(r, end, _d2, w.dmg);
    }
    if (pl.mag[w.id] === 0 && pl.reserve[w.id] > 0) this.autoReloadT = 0.25;
  }

  private bulletImpact(r: ReturnType<Game['castRay']>, end: THREE.Vector3, d: THREE.Vector3, dmg: number) {
    if (r.kind === 'ped' && r.ped) {
      this.damagePed(r.ped, dmg * (r.head ? 2.6 : 1), d, true);
      this.fx.smokePuff(end.x, end.y, end.z, 0, 0.5, 0, 0.5, 0.5, 0x8a1a1a, 0.6);
      this.audio.bodyHit(0.6, { x: end.x, y: end.y, z: end.z }); this.hitT = 0.25; if (r.head) this.audio.hitmark();
    } else if (r.kind === 'heli') {
      this.pursuit?.damageHeli(dmg, true);
      this.fx.spark(end.x, end.y, end.z, 8);
      this.audio.impact(0.8, { x: end.x, y: end.y, z: end.z });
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
      if (!boom && this.pursuit?.heli && this.pursuit.heli.visible && !this.pursuit.heliDead && Math.hypot(this.pursuit.heli.position.x - nx, this.pursuit.heli.position.z - nz) < 4 && Math.abs(this.pursuit.heli.position.y - ny) < 4) { boom = true; this.pursuit.damageHeli(200, true); }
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
    // namlu ağzı: el hizası (kafa değil), biraz önde
    const mz = new THREE.Vector3(p.x + Math.sin(p.yaw) * 0.8, p.y + 1.2, p.z + Math.cos(p.yaw) * 0.8);
    this.shootAtPlayer(mz, d, p.dmg, p.weapon);
  }
  enemyShootPed(p: Ped, target: Ped, d: number) {
    const from = new THREE.Vector3(p.x + Math.sin(p.yaw) * 0.8, p.y + 1.2, p.z + Math.cos(p.yaw) * 0.8);
    const aim = new THREE.Vector3(target.x, target.y + 1.1, target.z);
    const dv = aim.clone().sub(from), len = dv.length() || 1; dv.divideScalar(len);
    const hit = this.castRay(from.x, from.y, from.z, dv.x, dv.y, dv.z, len, null);
    const playerT = raySphere(from.x, from.y, from.z, dv.x, dv.y, dv.z, this.pl.x, this.pl.y + 1.1, this.pl.z, 0.42);
    const playerBlocks = playerT < hit.t && playerT < len;
    const t = playerBlocks ? playerT : hit.t;
    const end = from.clone().addScaledVector(dv, t);
    this.tracers.add(from, end, new THREE.Color(3, 0.9, 0.5));
    this.audio.gun(p.weapon, clamp(1 - d / 90, 0.15, 0.8), { x: from.x, y: from.y, z: from.z });
    this.fx.fireBall(from.x, from.y, from.z, 0, 0, 0, 0.4, 0.06, 0xffc070, 1);
    if (playerBlocks) return;
    if (hit.kind === 'ped' && hit.ped) this.damagePed(hit.ped, p.dmg, dv, false);
    else if (hit.kind === 'car' && hit.car) { this.damageCar(hit.car, p.dmg * 0.6, false); this.fx.spark(end.x, end.y, end.z, 4); }
    else if (hit.kind === 'world') this.fx.spark(end.x, end.y, end.z, 3);
  }
  private shootAtPlayer(from: THREE.Vector3, d: number, dmg: number, weapon: number) {
    const pl = this.pl;
    const moving = Math.hypot(pl.vx, pl.vz) > 2;
    const spd = Math.hypot(pl.vx, pl.vz);
    const acc = clamp(0.5 - d * 0.012, 0.06, 0.4) * (moving ? 0.8 : 1) * (spd > 6 ? 0.72 : 1) * (this.inCar ? 0.6 : 1);
    const hitIt = Math.random() < acc;
    const ty = pl.y + (this.inCar ? 1.0 : 1.2);
    const to = new THREE.Vector3(pl.x + (hitIt ? 0 : rand(-1.6, 1.6)), ty + (hitIt ? 0 : rand(-0.8, 0.8)), pl.z + (hitIt ? 0 : rand(-1.6, 1.6)));
    // mermi engel tanır: duvar/araç/prop arada ise oraya çarpar, oyuncuya değmez
    const dv = to.clone().sub(from), dl = dv.length() || 1; dv.divideScalar(dl);
    const rr = this.castRay(from.x, from.y, from.z, dv.x, dv.y, dv.z, dl, null);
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
      if (byPlayer) this.addWanted(Math.min(5, Math.max(3, this.stars + 1)));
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
    const broke = this.world.breakNear(x, z, 12, imp);
    if (broke && d < 55) this.toast(broke === 'signal' ? 'Trafik ışığı devrildi' : 'Sokak lambası kırıldı');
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
    this.world.breakNear(x, z, 16, 30);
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
    if (this.mActive) { this.mActive = false; this.retryT = 2.5; this.dialog.active = false; this.subtitle = null; this.hud.objective = ''; this.hud.timer = -1; this.ms.timer = -1; }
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
    this.clearWanted();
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
    // Kademeli aranma: hedefe birer birer yükselir, tek suçta beş yıldıza fırlamaz.
    if (!Number.isFinite(n)) return;
    const target = Math.max(0, Math.min(5, Math.ceil(n)));
    if (target <= this.stars) return;
    this.wantedTarget = Math.max(this.wantedTarget, target);
    if (this.stars === 0) { this.promoteWanted(); this.wantedRiseT = 10; }
    else if (this.wantedRiseT <= 0) this.wantedRiseT = 10;
  }
  private clearWanted() {
    this.stars = 0; this.wantedTarget = 0; this.wantedRiseT = 0; this.unseenT = 0;
  }
  private promoteWanted() {
    const next = nextWantedLevel(this.stars, this.wantedTarget);
    if (next === this.stars) return;
    this.stars = next; this.unseenT = 0;
    this.copSpawnT = this.stars <= 2 ? 7 : 4; // ilk ekip gecikmeli gelir (aşamalı yaklaşma)
    this.audio.star(); this.toast(`★ Arananlar seviyesi: ${this.stars}`);
  }
  /**
   * İstenen efekt geçişlerini tembel olarak kurar. Yapıcıda yalnız açık olan
   * ayarlar kurulur; kullanıcı sonradan AO/SSR/godrays/FXAA açarsa geçiş burada
   * eklenir. Geçiş sırası korunur (bloom/Output'tan sonra, grade'den önce).
   */
  /**
   * Geçiş sırası: RenderPass → GTAO/SSR → Bloom → Godrays → SMAA/FXAA →
   * Grade → OutputPass. Renk dönüşümü (OutputPass) en sonda kalır.
   */
  private orderPasses() {
    const c = this.composer; if (!c) return;
    const rank = (p: import('three/examples/jsm/postprocessing/Pass.js').Pass) => {
      if (p instanceof RenderPass) return 0;
      if (p === this.gtao) return 1;
      if (p === this.ssr) return 2;
      if (p === this.godraysPass) return 3;
      if (p === this.bloom) return 4;
      if (p === this.smaa || p === this.fxaa) return 5;
      if (p === this.grade) return 6;
      if (p instanceof OutputPass) return 7;
      return 8;
    };
    c.passes.sort((a, b) => rank(a) - rank(b));
  }
  ensurePasses() {
    const c = this.composer;
    if (!this.composerOk || !c || !this.grade) return;
    const pw = Math.max(1, Math.round(this.composerSize.w)), ph = Math.max(1, Math.round(this.composerSize.h));
    if (this.gfx.godrays && !this.godraysPass) {
      this.godraysPass = new GodraysPass(); this.godraysPass.enabled = false;
      c.addPass(this.godraysPass); this.godraysPass.setSize(pw, ph);
    }
    if (this.gfx.ao && !this.gtao) {
      this.gtao = new GTAOPass(this.scene, this.camera, pw, ph); this.gtao.enabled = false;
      c.addPass(this.gtao);
    }
    if (this.gfx.ssr && !this.ssr) {
      this.ssr = new SSRPass({ renderer: this.renderer, scene: this.scene, camera: this.camera, width: pw, height: ph, selects: null, groundReflector: null });
      this.ssr.enabled = false;
      c.addPass(this.ssr);
    }
    if (this.gfx.msaa === 0 && !this.gfx.smaa && !this.fxaa) { this.fxaa = new FXAAPass(); this.fxaa.enabled = false; c.addPass(this.fxaa); this.fxaa.setSize(pw, ph); }
    this.orderPasses();
  }
  /** Composer'ın piksel boyutu (ensurePasses boyutlandırma için okur). */
  composerSize = { w: 1, h: 1 };
  private responseT = 0;
  private updateThreatResponse(dt: number) {
    if (this.stars > 0) {
      for (const p of this.peds) if (p.kind === 'cop' && p.combatTarget !== undefined) p.combatTarget = undefined;
      return;
    }
    this.responseT -= dt;
    if (this.responseT > 0) return;
    this.responseT = 0.85;
    let target: Ped | null = null, best = 52;
    for (const p of this.peds) {
      if ((p.kind !== 'gang' && p.kind !== 'boss') || !p.hostile || !p.los || p.state === 'dead') continue;
      if (p.state !== 'attack' && p.state !== 'cover' && p.state !== 'alert') continue;
      const d = Math.hypot(p.x - this.pl.x, p.z - this.pl.z);
      if (d < best) { best = d; target = p; }
    }
    if (!target) return;
    let assigned = 0;
    for (const p of this.peds) if (p.kind === 'cop' && p.combatTarget === target.id) assigned++;
    if (assigned >= 2) return;
    let officer: Ped | null = null, officerD = 95;
    for (const p of this.peds) {
      if (p.kind !== 'cop' || p.hostile || p.combatTarget !== undefined || p.state === 'dead' || p.script) continue;
      const d = Math.hypot(p.x - this.pl.x, p.z - this.pl.z);
      if (d < officerD) { officer = p; officerD = d; }
    }
    if (!officer) officer = this.spawnAmbientCop(20, 45);
    if (!officer) return;
    officer.combatTarget = target.id;
    officer.state = 'attack'; officer.los = false; officer.losT = 0;
    officer.shootCd = rand(0.5, 1.1);
    if (assigned === 0) this.toast('Polis saldırganlara müdahale ediyor!');
  }
  private copScratch: Car[] = [];
  private updatePolice(dt: number) {
    this.updateThreatResponse(dt);
    const pl = this.pl;
    // GC: filter() her karede yeni dizi üretiyordu (60/sn × 2 → çöp toplayıcı FPS'i yiyordu);
    // kalıcı tampon + tek geçiş sayım.
    const cops = this.copScratch;
    cops.length = 0;
    for (const c of this.cars) if (c.police && !c.dead && c.driver === 'cop') cops.push(c);
    this.policeResetDone = false;
    if (this.stars > 0 && !pl.dead) {
      // AŞAMALI TAKVİYE: yıldız bir anda 4 araç doğurmaz. Sayaç her seferinde tek
      // ekip çağırır; ekip oyuncunun görüş menzilinin dışında (120-190 m) yola girer.
      const desired = [0, 1, 1, 2, 3, 4][this.stars];
      this.copSpawnT -= dt;
      if (cops.length < desired && this.copSpawnT <= 0) {
        this.copSpawnT = rand(3.4, 5.6);
        const r = this.roadPoint(120, 190);
        if (r) {
          const c = this.spawnCar('police', 0x15151a, r.x, r.z, r.yaw, 'cop', 'chase');
          ROADS.adopt(c, r); c.accel *= 1.1;
          c.vx = Math.sin(r.yaw) * 12; c.vz = Math.cos(r.yaw) * 12;
          if (Math.random() < 0.6) this.toast('Takviye ekip yolda — telsiz anonsu');
        }
      }
      let seen = false;
      let copPedCount = 0;
      for (const q of this.peds) if (q.kind === 'cop' && q.state !== 'dead') copPedCount++;
      for (const c of cops) {
        const d = Math.hypot(c.x - this.targetPos.x, c.z - this.targetPos.z);
        if (d < 30 || (d < 85 && !lineBlocked(this.col, c.x, c.z, this.targetPos.x, this.targetPos.z, 0.8))) seen = true; // görüş hattı kesilince gözden kaybolursun
        if (d > 340) { this.removeCar(c); continue; }
        // Yaya polis çıkarma: oyuncu yavaşsa ekip araçtan iner.
        const playerSlow = !this.inCar || Math.hypot(this.inCar.vx, this.inCar.vz) < 3;
        if (playerSlow && d < 30 && Math.hypot(c.vx, c.vz) < 10 && !c.copsSpawned && copPedCount < 2 + this.stars * 2) {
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
      if (seen) {
        this.unseenT = 0; this.lastSeen.x = this.targetPos.x; this.lastSeen.z = this.targetPos.z;
        // Kademeli aranma: polis görüşü sürdükçe yıldız hedefe doğru birer birer artar.
        if (this.stars < this.wantedTarget) {
          this.wantedRiseT -= dt;
          if (this.wantedRiseT <= 0) { this.promoteWanted(); this.wantedRiseT = 10; }
        }
      } else this.unseenT += dt;
      // Görüş kaybolunca polis son görülen noktayı araştırır; 3+ yıldızda öne barikat kurulur.
      this.roadblockT -= dt;
      if (this.stars >= 3 && this.unseenT > 1.5 && this.roadblockT <= 0) { this.roadblockT = 20; this.spawnRoadblock(); }
      if (this.unseenT > 12) {
        this.unseenT = 0; this.stars--;
        this.wantedTarget = this.stars; this.wantedRiseT = 10;
        if (this.stars <= 0) { this.clearWanted(); this.toast('Polisten kurtuldun!'); }
      }
    } else if (this.stars === 0 && !this.policeResetDone) {
      for (const c of cops) { c.driver = 'ai'; c.mode = 'traffic'; ROADS.place(c); }
      for (const p of this.peds) {
        if (p.kind === 'cop' && p.state !== 'dead' && p.hostile) {
          p.hostile = false; p.state = 'walk'; pedPlace(p);
        }
      }
      this.policeResetDone = true;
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

  crowd: BeachCrowd | null = null;
  knifeCd = 0;
  /** Bıçak savurma görseli: kalan süre (sn). Elde bıçak modeli (guns[5]) bu süre boyunca görünür. */
  knifeT = 0;
  /** Benzinlikte dolum: kalan süre (sn). */
  refuelT = 0;
  private fuelWarn = false;
  private fuelLowWarn = false;
  gasStations: GasStation[] = [];
  /** Oyuncuya en yakın benzinlik (dolum kıvılcımı ve hedef gösterimi için). */
  nearestGas(): GasStation | null {
    let best: GasStation | null = null, bd = 1e9;
    for (const s of this.gasStations) { const d = Math.hypot(s.x - this.pl.x, s.z - this.pl.z); if (d < bd) { bd = d; best = s; } }
    return best;
  }
  startRefuel() {
    const c = this.inCar;
    if (!c) { this.toast('Dolum için araçla pompaya yanaş'); return; }
    if ((c.fuel ?? 1) > 0.98) { this.toast('Depo zaten dolu'); return; }
    if (this.money < 30) { this.toast('Benzin için $30 gerekli'); return; }
    this.refuelT = 3.5; this.fuelWarn = false;
    c.vx = 0; c.vz = 0; c.throttle = 0;
    this.hud.progress = 'Yakıt %0';
    this.audio.impact(0.3, { x: this.player.x, y: 1, z: this.player.z });
    this.toast('Depo dolduruluyor...');
  }
  /** Bıçak: yakındaki hedefe saplar; arkadan gelirse sırtına girer ve ağır yaralar. */
  knife() {
    if (this.pl.dead || this.inCar || this.frozen || this.knifeCd > 0) return;
    this.knifeCd = 0.6;
    // Savurma: kısa metalik ıslık + elde bıçak modeli (CC0 GLB, guns[5]).
    this.knifeT = 0.32;
    this.audio.blade(1, { x: this.pl.x, y: this.pl.y + 1.2, z: this.pl.z });
    const pl = this.pl, fx = Math.sin(pl.yaw), fz = Math.cos(pl.yaw);
    let best: Ped | null = null, bd = 2.4;
    for (const p of this.peds) {
      if (p.state === 'dead' || p.kind === 'ally' || p.kind === 'hostage' || p.kind === 'doc') continue;
      const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz);
      if (d < bd && (dx * fx + dz * fz) / (d || 1) > 0.35) { bd = d; best = p; }
    }
    if (!best) return;
    const p = best;
    const dx = p.x - pl.x, dz = p.z - pl.z, d = Math.hypot(dx, dz) || 1;
    const from = new THREE.Vector3(dx / d, 0, dz / d);
    // Oyuncu hedefin arkasındaysa: hedefin baktığı yön ile oyuncuya vektör zıt yönde.
    const behind = (Math.sin(p.yaw) * dx + Math.cos(p.yaw) * dz) / d > 0.25;
    if (behind) {
      this.fx.spark(p.x, p.y + 1.3, p.z, 9, new THREE.Color(1.8, 0.1, 0.1));
      this.audio.bodyHit(1, { x: p.x, y: 1.2, z: p.z });
      this.damagePed(p, 140, from, true);
      if (p.state !== 'dead') { p.state = 'flee'; p.fear = 8; p.speedMul = 0.4; p.thx = pl.x; p.thz = pl.z; }
      this.toast('Sırttan bıçak! Hedef kaçmaya çalışıyor.');
    } else {
      this.fx.spark(p.x, p.y + 1.2, p.z, 4, new THREE.Color(1.8, 0.1, 0.1));
      this.audio.bodyHit(0.7, { x: p.x, y: 1.2, z: p.z });
      this.damagePed(p, 55, from, true);
    }
    this.shake = Math.max(this.shake, 0.18);
  }

  private updateSpawns(dt: number) {
    const pl = this.pl;
    // Gölge atanlar mesafeyle sınırlı: uzak araçlar gölge geçişinden çıkar (0.25 s'de bir).
    // Pedlerin gölgesi peds.ts'te (40 m) yönetiliyor; burada tekrar edilmez.
    this.shadowCullT -= dt;
    if (this.shadowCullT <= 0) {
      this.shadowCullT = 0.4;
      for (const c of this.cars) setShadow(c.model.group, !c.dead && Math.hypot(c.x - pl.x, c.z - pl.z) < 70);
      // Not: araç görünürlüğü artık her karede vehicles.ts'te (mesafe + kamera frustum'u)
      // belirlenir; burada 0.4 sn'lik uzaklık yazımı frustum sonucunu eziyordu.
      // Etkileşim halkaları/ışık sütunları: uzaktaki spotlar çizilmez (~26 spot × 2-3 mesh)
      for (const sm of this.spotMeshes) sm.visible = Math.hypot(sm.position.x - pl.x, sm.position.z - pl.z) < 95;
    }
    this.spawnT -= dt; this.pedSpawnT -= dt;
    // filter() her karede yeni dizi üretiyordu (GC): tek geçişte say.
    let normal = 0, civs = 0, idleCops = 0;
    for (const c of this.cars) if (!c.keep && !c.police) normal++;
    for (const p of this.peds) {
      if (p.kind === 'civ') civs++;
      else if (p.kind === 'cop' && !p.hostile && p.state !== 'dead' && !p.duty) idleCops++;
    }
    // Semt kimliği yoğunluğu: merkezde kalabalık trafik ve yaya, kırsalda seyrek.
    const dst = styleOf(districtKindAt(WM.roads.city?.districts ?? [], pl.x, pl.z));
    if (this.spawnT <= 0 && normal < Math.round(this.gfx.traffic * dst.traffic)) { this.spawnT = 0.7; this.spawnTraffic(110, 260); }
    if (this.stars === 0 && this.spawnT <= 0 && normal < this.gfx.traffic && Math.random() < 0.02) { this.spawnT = 0.7; this.spawnTraffic(120, 260); }
    if (this.pedSpawnT <= 0 && civs < Math.round(this.gfx.peds * dst.peds * ((this.hour >= 23 || this.hour < 5) ? 0.4 : (this.hour >= 21.5 || this.hour < 6.5) ? 0.65 : 1))) { this.pedSpawnT = 0.5; this.spawnAmbientPed(55, 160); }
    if (this.stars === 0 && Math.random() < 0.004 && idleCops < 2) this.spawnAmbientCop(90, 170);
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const c = this.cars[i];
      if (c.keep || c === this.inCar) continue;
      // Çağrılan ekip (itfaiye/ambulans/taksi/yol yardımı) silinmesin: istasyon oyuncudan
      // 330 m+ uzakta olabildiğinden araç doğdugu gibi despawn edilip olay 'iptal' oluyordu.
      if (c.mode === 'dispatch' && c.driver === 'ai') continue;
      const d = Math.hypot(c.x - pl.x, c.z - pl.z);
      if (d > 330 || (c.dead && c.exploded && d > 90 && c.burn > 12) || (c.dead && d > 150)) this.removeCar(c);
      else if (c.driver === 'none' && !c.dead && d > 190) this.removeCar(c);
    }
    for (let i = this.peds.length - 1; i >= 0; i--) {
      const p = this.peds[i];
      // Binadaki NPC oyuncudan uzak olabilir: görünmediği için mesafeyle silinmez,
      // listeye yük getirmesin diye yalnız SAYIYLA sınırlanır (aşağıda).
      if (p.inside) continue;
      const d = Math.hypot(p.x - pl.x, p.z - pl.z);
      if (p.state === 'dead' && p.deadT > (this.incidents.active('ambulance') || this.incidents.active('police') ? 150 : 40)) this.removePed(p);
      else if (p.retire) this.removePed(p);
      else if (!p.keep && p.kind !== 'cop' && d > 190) this.removePed(p);
      else if (p.kind === 'cop' && !p.keep && d > 280) this.removePed(p);
    }
    // Binada bekleyenlerin üst sınırı: liste şişerse en eski giren çıkarılır
    // (görünmezler; rutin kalıcılığı korunur, bellek sınırsız büyümez).
    { let hidden = 0;
      for (const p of this.peds) if (p.inside) hidden++;
      if (hidden > INSIDE_MAX) {
        let over = hidden - INSIDE_MAX;
        for (const p of this.peds) {
          if (over <= 0) break;
          if (!p.inside || p.keep) continue;
          p.retire = true; over--;
        }
      }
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
    if (retry) { this.clearWanted(); this.dialog.active = false; this.subtitle = null; for (const p of [...this.pickups]) if (p.kind === 'bag' || p.kind === 'case') this.removePickup(p); }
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
  /** ASILI KAMERA BEKÇİSİ sayacı: kamera oyuncudan kopmussa 2 sn sonra oyuncuya çakılır. */
  private camFarT = 0;
  /** Kamera bir sonraki karede ışınlanmalı (oyun başı/teleport): uzaktan uçma animasyonu yok. */
  private camSnap = false;
  private updateCamera(dt: number) {
    const cam = this.camera, pl = this.pl;
    const t = this.clockT;
    // KAMERA KURTARMASI: camPos bir kez bozuk/NaN değere düşerse lerp asla kurtulamaz —
    // kamera SONSUZ dek havada başka bir yerde asılı kalırdı ("kameram karakterimi görmüyor").
    if (!Number.isFinite(this.camPos.x + this.camPos.y + this.camPos.z) || !Number.isFinite(cam.position.x + cam.position.y + cam.position.z)) {
      this.camPos.set(pl.x, pl.y + 1.75, pl.z);
      cam.position.copy(this.camPos);
      if (!Number.isFinite(this.camYaw)) this.camYaw = pl.yaw;
      if (!Number.isFinite(this.camPitch)) this.camPitch = -0.12;
      this.camFarT = 0;
    }
    let fov = 62;
    if (this.mode === 'menu') {
      const x = -338 + Math.sin(t * 0.07) * 8, z = 14 + Math.sin(t * 0.05) * 10;
      cam.position.set(x, 3.6 + Math.sin(t * 0.11) * 0.5, z);
      cam.lookAt(-470, 14 + Math.sin(t * 0.09) * 4, -40 + Math.sin(t * 0.06) * 45);
      cam.fov = 58; cam.updateProjectionMatrix();
      this.camPos.copy(cam.position);
      return;
    }
    if (this.romance && this.romance.camera(cam, dt)) return;
    const dlg = this.dialog.active && this.dialog.blocking;
    const k = this.keys;
    if (dlg) {
      const f = this.dialog.focus ? this.dialog.focus() : [pl.x, pl.z];
      _camLook.set(f[0], pl.y + 1.4, f[1]);
      if (this.cineFocus.distanceToSquared(_camLook) > 60 * 60) this.cineFocus.copy(_camLook);
      this.cineFocus.lerp(_camLook, Math.min(1, 3 * dt));
      this.cineA += dt * 0.1;
      const r = 4.6, desired = new THREE.Vector3(this.cineFocus.x + Math.sin(this.cineA) * r, this.cineFocus.y + 0.4 + Math.sin(this.cineA * 0.7) * 0.4, this.cineFocus.z + Math.cos(this.cineA) * r);
      if (this.cam0) { this.cam0.lerp(desired, Math.min(1, 2.5 * dt)); } else this.cam0 = desired.clone();
      cam.position.copy(this.cam0);
      cam.lookAt(this.cineFocus);
      cam.fov = 62; cam.updateProjectionMatrix();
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
    this.camRoll = damp(this.camRoll, 0, 5, dt);
    if (car) {
      const speed = Math.hypot(car.vx, car.vz);
      // yanal kayma (savrulma): kamera gövdenin kaydığı yöne hafifçe yaslanır
      const vLat = car.vx * -Math.cos(car.yaw) + car.vz * Math.sin(car.yaw);
      shoulder += clamp(vLat * 0.022, -0.55, 0.55);
      this.camRoll = damp(this.camRoll, clamp(-car.yawRate * Math.min(speed, 40) * 0.004 - car.roll * 0.3, -0.055, 0.055), 4, dt);
      if (this.mouseIdle > 1.2 && !k.has('ArrowLeft') && !k.has('ArrowRight')) {
        // Kamera aracın BAKTIĞI yöne döner (hız vektörüne değil): geri viteste ve
        // yan kaymada kendi kendine arkaya dönme/titreme biter.
        this.camYaw += angleDiff(this.camYaw, car.yaw) * Math.min(1, 6.2 * dt);
        this.camPitch = damp(this.camPitch, -0.15, 2.4, dt);
      }
      yaw = this.camYaw;
      // Öngörü: pivot aracın birkaç santim ilerisinde; kamera gecikmesi azalır.
      pivot = _camPivot.set(car.x + car.vx * 0.05, car.y + (car.type === 'moto' ? 1.05 : 1.3), car.z + car.vz * 0.05);
      // motosiklette kamera daha yakın: motor hissi. Hızda yalnız çok az açılır (titreme yok).
      dist = (car.type === 'moto' ? (this.camMode === 1 ? 3.7 : 4.6) : (this.camMode === 1 ? 4.8 : 5.8)) + Math.min(speed, 55) * 0.028;
      fov = 61 + Math.min(speed, 60) * 0.3;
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
        dist = pl.aiming ? 2.15 : 3.9; shoulder = (pl.aiming ? 0.8 : 0.5) * this.camSide;
        fov = pl.aiming ? 48 : 62;
      }
    }
    // İç mekânda kamera tavanın üstüne çıkmasın (dışarısı/deniz görünmesin).
    // Ayrıca İÇ MEKÂNDA kamera mesafesi kısaltılır: odanın duvarı küçük, 3.9 m gerideki
    // kamera duvarın DIŞINA taşıyor — ekranın yarısı dışarısı, yarısı karanlık oda
    // görünüyordu ve karakter duvar arkasında "kayboluyordu".
    let indoorCeilCam = Infinity;
    if (this.venues?.inside) indoorCeilCam = Math.min(indoorCeilCam, 3.6);
    if (this.cafe?.inside) indoorCeilCam = Math.min(indoorCeilCam, 3.8);
    if (this.interior?.inside) indoorCeilCam = Math.min(indoorCeilCam, 5.6);
    const indoor = indoorCeilCam < Infinity;
    if (indoor) pivot.y = Math.min(pivot.y, indoorCeilCam - 0.3);
    if (indoor && this.camMode !== 3) { dist = Math.min(dist, 2.0); shoulder *= 0.35; }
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
    if (indoor) desired.y = Math.min(desired.y, indoorCeilCam - 0.2);
    if (this.camSnap || this.camPos.distanceToSquared(desired) > 40 * 40) {
      this.camSnap = false;
      this.camPos.copy(desired);
      this.camFarT = 0;
    }
    // ASILI KAMERA BEKÇİSİ: normal kamera modunda (kesme sahne/romans/ölüm/ açılış
    // animasyonu yokken) kamera oyuncudan yatay 18 m+ / dikey 14 m+ kopmussa 2 sn
    // sonra oyuncuya çakılır — kamera hangi bozuk durumda olursa olsun kurtulur.
    if (this.dialog.active || this.romance?.busy || pl.dead) this.camFarT = 0;
    else if (Math.abs(this.camPos.x - pivot.x) > 18 || Math.abs(this.camPos.z - pivot.z) > 18 || Math.abs(this.camPos.y - pivot.y) > 14) {
      this.camFarT += dt;
      if (this.camFarT > 2) { this.camPos.copy(desired); this.camFarT = 0; }
    } else this.camFarT = 0;
    // Araçta kamera gövdeye sıkı bağlı: yüksek lerp = gecikme ve sallanma yok.
    if (car) this.camPos.lerp(desired, Math.min(1, 22 * dt)); else this.camPos.lerp(desired, Math.min(1, 24 * dt));
    if (this.camMode === 2 && car) this.camPos.copy(desired);
    cam.position.copy(this.camPos);
    // yürüyüş sallanması (head bob): hıza bağlı, çok küçük
    if (!car && !this.swimming && this.camMode !== 3) {
      const spd = Math.hypot(pl.vx, pl.vz);
      if (spd > 0.7) {
        const a = Math.min(spd / 7.6, 1) * 0.03;
        cam.position.y += Math.sin(pl.phase * 2) * a;
        cam.position.x += Math.cos(pl.phase) * a * 0.35 * Math.cos(this.camYaw);
        cam.position.z -= Math.cos(pl.phase) * a * 0.35 * Math.sin(this.camYaw);
      }
    }
    if (this.shake > 0) {
      const s = this.shake * this.shake * 0.16;
      cam.position.x += (Math.random() - 0.5) * s; cam.position.y += (Math.random() - 0.5) * s; cam.position.z += (Math.random() - 0.5) * s;
    }
    const look = _camLook.copy(pivot).addScaledVector(R, shoulder).addScaledVector(F, 30);
    cam.lookAt(look);
    if (Math.abs(this.camRoll) > 0.0004) cam.rotateZ(this.camRoll);   // virajda hafif yatış: gerçek araç kamerası hissi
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
        s.intensity = 200 * this.world.night;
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
    const pl = this.pl;
    a.setRadioLevel(!!c);
    if (c && !c.dead) {
      const vF = Math.abs(c.vx * Math.sin(c.yaw) + c.vz * Math.cos(c.yaw));
      a.setEngine(vF, Math.max(0, c.throttle), true, 1, c.type === 'moto' ? 'moto' : 'car');
      a.setSkid(c.skid);
    } else { a.setEngine(0, 0, false); a.setSkid(0); }
    // SOLUNUM: koşarken kondisyon azalınca nefes sesi (eskiyorken kaba, dinlenince sakin)
    {
      const runSpd = Math.hypot(pl.vx, pl.vz);
      const lvl = !this.inCar && !pl.dead && runSpd > 4.2 ? Math.max(0, Math.min(1, (0.8 - this.stamina) * 2.4)) : this.stamina < 0.3 && !pl.dead ? 0.25 : 0;
      a.setBreath(lvl);
    }
    // DÜŞÜK CAN: kalp atışı (hp < 35)
    a.setHeart(this.mode === 'playing' && !pl.dead && pl.hp < 35 ? 1 - pl.hp / 35 : 0);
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
    const near: { x: number; z: number; speed: number; throttle: number; yaw: number; moto: boolean }[] = [];
    for (const idx of [n1, n2, n3]) {
      if (idx < 0) continue;
      const o = this.cars[idx];
      near.push({ x: o.x, z: o.z, speed: Math.hypot(o.vx, o.vz), throttle: Math.max(0, o.throttle), yaw: o.yaw, moto: o.type === 'moto' });
    }
    a.setTraffic(near);
    const px = this.pl.x, pz = this.pl.z;
    // deniz sesi yalnız kıyıya yakınken duyulsun: içerde (ada içinde) en yakın kıyı kenarına
    // uzaklık, dışarda ise shoreDist kullanılır. Böylece şehir merkezinde deniz sesi çalmaz.
    let coastD = shoreDist(px, pz);
    if (coastD === 0) coastD = inlandDistAt(px, pz);
    const water = clamp(1 - coastD / 95, 0, 1);
    let nCars = 0, nPeds = 0;
    for (const o of this.cars) if (Math.abs(o.x - cam.position.x) < 60 && Math.abs(o.z - cam.position.z) < 60) nCars++;
    for (const p of this.peds) if (Math.abs(p.x - cam.position.x) < 30 && Math.abs(p.z - cam.position.z) < 30 && p.state !== 'dead') nPeds++;
    const indoor = !!(this.interior?.inside || this.cafe?.inside || this.venues?.inside);
    a.updateAmbient(0.1, { night: this.world.night, water, speed: c ? Math.hypot(c.vx, c.vz) : 0, indoors: indoor, nearCars: nCars, nearPeds: nPeds });
  }
  private audT = 0;

  // ---------------------------------------------------------------- HUD
  private emitHud(force = false) { hudEmit(this, force); }

  // ---------------------------------------------------------------- minimap
  private buildMapCanvas() { mmBuildMapCanvas(this); }
  gpsRoute: [number, number][] | null = null; gpsT = 0; gpsKey = '';
  /** GPS: aktif görev işaretine ortak yol grafiğinden rota (1 sn'de bir; işaret değişince yenilenir). */
  private updateGps(dtS: number) { mmUpdateGps(this, dtS); }
  private drawMinimap() { mmDrawMinimap(this); }

  // sahneye eklenen işaret ışınlarını güncelle (her kare)
  private updateBeams() { mmUpdateBeams(this); }
}
