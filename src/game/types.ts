import type * as THREE from 'three';
import type { CarModel, CarType, HumanModel } from './models';
import type { DistrictKind } from './urbanlayout';

export interface Car {
  id: number; type: CarType; model: CarModel; color: number;
  lodT?: number;
  x: number; y: number; z: number; yaw: number; vx: number; vz: number; vy: number; yawRate: number;
  hp: number; maxHp: number; driver: 'none' | 'ai' | 'cop' | 'player';
  mode: 'traffic' | 'chase' | 'idle' | 'dispatch' | 'bus';
  throttle: number; steer: number; brake: number; hand: boolean; steerCur: number;
  pitch: number; roll: number; rollV: number; lastVF: number; lampT?: number; jam?: number; lastGh?: number;
  tp?: number; tr?: number;
  nodeA: number; prevA: number; edge: number; edgeDir: number; pi: number;
  burn: number; dead: boolean; exploded: boolean; halfLen: number; halfW: number; keep: boolean;
  stuck: number; reverse: number; revSteer: number; police: boolean; mass: number; accel: number; maxSpeed: number;
  smokeT: number; copsSpawned: boolean; shootCd: number; thinkT: number; skid: number; clear: boolean; blocked: number;
  lastHit: number;
  dest?: { x: number; z: number };
  /** NPC otobüsü: beklediği durak indeksi ve duraklama sayacı (sn). */
  busStop?: number; dwell?: number;
  fleeing?: boolean; sink?: number; wakeT?: number; waitRed?: number;
  /** 0..1 depo; yalnız oyuncunun sürdüğü araçta tükenir. */
  fuel?: number;
  gear?: number; rpm?: number; shiftT?: number; spin?: number; lock?: number; slipF?: number; slipR?: number; markT?: number; heave?: number; heaveV?: number; lastAx?: number; lodOn?: boolean;
}

export type PedKind = 'civ' | 'gang' | 'cop' | 'ally' | 'doc' | 'boss' | 'hostage' | 'swimmer' | 'sunbather';
export type PedState =
  | 'walk' | 'flee' | 'dead' | 'idle' | 'attack'
  | 'patrol' | 'alert' | 'search' | 'cover' | 'cower' | 'phone' | 'surrender' | 'arrest' | 'follow' | 'swim' | 'lie' | 'chat';
/** Görevli türü: polis, sağlık görevlisi, itfaiyeci (kendi merkezinde nöbet). */
export type DutyKind = 'police' | 'med' | 'fire';
/** Gerçek bina kapısı: konum, yön, en yakın sokak düğümü, ad. */
export interface PedDoor { x: number; z: number; yaw: number; node: number; name: string; id: string }

export interface Ped {
  id: number; kind: PedKind; model: HumanModel;
  lodT?: number;
  /** Ekip görevi: hedefe yürü, varınca pose ile çalış (IncidentManager yönetir) */
  script?: { x: number; z: number; spd: number; r: number; pose?: 'cower' | 'phone' | 'aim' | 'none'; face?: number; arrived: boolean };
  // günlük rutin: ev, iş ve uğradığı mekân gerçek binaların kapılarıdır
  sched?: { home: PedDoor; work: PedDoor; visit: PedDoor };
  goalN?: number; goalName?: string; goalDoor?: PedDoor; goalHold?: number; schedT?: number;
  x: number; y: number; z: number; yaw: number; vx: number; vz: number; vy: number;
  hp: number; maxHp: number; state: PedState;
  edge: number; edgeDir: number; pi: number; prevA: number; nodeA: number; side: number; fear: number; thx: number; thz: number;
  zb?: import('./roadnet').Zebra; zs?: number; roadT?: number; zk?: number; rdT?: number; rdHere?: boolean; rdAhead?: boolean; rdDanger?: boolean; shootCd: number; keep: boolean; phase: number; deadT: number; hostile: boolean; speedMul: number;
  weapon: number; dmg: number; strafe: number; strafeT: number; fallT: number; losT: number; los: boolean;
  tough: boolean; dropped: boolean; aimPitch: number;
  /** Civilian police responding to an armed attacker without making the player wanted. */
  combatTarget?: number;
  // yapay zekâ
  homeX: number; homeZ: number; lkx: number; lkz: number; reactT: number; stateT: number; role: number; lookYaw?: number; idleKind?: 'talk' | 'phone' | 'look' | 'stretch';
  coverX: number; coverZ: number; hasCover: boolean; coverT: number; peekT: number; burst: number;
  stuckT: number; avoidT: number; avoidDir: number; lastX: number; lastZ: number; checkT: number;
  callT: number; witness: boolean; name?: string; warned: boolean; waveId: number;
  wpx: number; wpz: number; wpT: number; riding: boolean; follow: boolean; decided: boolean; barkT: number; origKind?: PedKind; dodgeT: number;
  /** Açık alanda duruş: sabit kal + sık / eğil + sık döngüsü (peds.ts attack). */
  stance?: 'stand' | 'crouch'; stanceT?: number;
  /** aksesuar görünürlük durumu + sayacı (şapka/gözlük 50 m ötesinde gizli) */
  gearOn?: boolean; gearT?: number;
  /** adım sesi zamanlayıcısı (yakın NPC'ler duyulur) */
  stepT?: number;
  /** Konser/parti kalabalığı: yerinde dans eder. */
  dance?: boolean;
  /** Uzanma hareketi: kalan süre (otobüs kapısına uzanma, tezgâh vb.). */
  reachT?: number;
  /**
   * Binaya girmiş NPC: model gizlenir, listede kalır. `until` (oyun saati)
   * gelince kapıdan çıkıp rutine devam eder. Böylece şehir yaşamı kalıcıdır:
   * NPC hedefe varınca dünyadan silinmez.
   */
  inside?: { from: number; until: number; doorX: number; doorZ: number; yaw?: number };
  /** Görevli: polis/sağlık/itfaiye merkezinde nöbet tutar; çağrıda gider, dönünce merkeze döner. */
  duty?: { kind: DutyKind; x: number; z: number; yaw: number };
  /** Ölüm dışı nedenlerle kalıcı listeden çıkarılacak (temizlik). */
  retire?: boolean;
  /** Doğduğu semtin türü: yürüme hızı, koşu, sohbet ve selamlaşma buna göre. */
  district?: DistrictKind;
}

export interface Pickup {
  kind: 'cash' | 'health' | 'armor' | 'ammo' | 'weapon' | 'bag' | 'case' | 'package';
  x: number; z: number; value: number; weapon?: number; mesh: THREE.Object3D; t: number; keep: boolean; life: number;
}

export interface Rocket { mesh: THREE.Object3D; x: number; y: number; z: number; vx: number; vy: number; vz: number; life: number; own: boolean }

export interface ShopItem { id: string; label: string; price: number; note?: string; disabled?: boolean }
export interface ShopState { title: string; subtitle: string; items: ShopItem[] }

/** Bildirim türü: arayüz rengi/ikonu buna göre seçilir. */
export type ToastKind = 'info' | 'money' | 'danger' | 'mission';

/** Arayüz seçenekleri (dokunmatik buton boyutu/şeffaflığı, sol el, mini harita ölçeği). */
export interface UiOpts {
  autoGas: boolean; assist: boolean; tilt: boolean; dayRate: number; shake: boolean; sens: number;
  btnSize: number; btnAlpha: number; lefty: boolean; miniScale: number;
}

export interface HudState {
  mode: 'loading' | 'menu' | 'playing' | 'paused' | 'dead';
  hp: number; armor: number; money: number; stars: number; starsFlash: boolean;
  weapon: { id: number; name: string; mag: number; reserve: number; reloading: boolean };
  inCar: boolean; speed: number; gear: number; carHp: number; fuel: number; radio: string;
  clock: string; objective: string; mission: string; job: string; timer: number;
  subtitle: { speaker: string; text: string } | null; cine: boolean;
  banner: { title: string; sub: string; kind: 'pass' | 'fail' | 'info' } | null;
  toasts: { id: number; text: string; kind: ToastKind }[]; area: string; areaKey: number;
  prompt: string; aiming: boolean; armed: boolean; hit: boolean; hurt: number; speedFx: number; muted: boolean; night: number;
  wasted: boolean; progress: string;
  shop: ShopState | null; boss: { name: string; hp: number } | null; swimming: boolean; arrest: number; busted: boolean;
  hasSave: boolean; packages: string; side: string;
  /** Emlakçı ekranı açık mı; sahip olunan ev indeksi (-1 = yok). */
  housing: boolean; ownedHouse: number;
  map: boolean; gps: { dist: number; eta: number; wp: boolean } | null;
  phone: { open: boolean; unread: number; incidents: { id: number; label: string; status: string; eta: number }[]; msgs: { from: string; text: string; t: string }[]; people: { name: string; label: string; dist: number; x: number; z: number }[]; places: { name: string; dist: number; x: number; z: number }[] };
  mini: { title: string; text: string; meter: number; lo: number; hi: number; score: number; shots: number } | null;
  bank?: { balance: number; value: number; days: number };
  /** Dokunmatik cihaz: HUD ipuçları tuş adı yerine eylem gösterir, düzen kompaktlaşır. */
  touch: boolean;
  opts?: UiOpts; binds?: Record<string, string>; vol?: { music: number; sfx: number; amb: number }; perf: string; gfx: { preset: string; scale: number; shadows: number; bloom: boolean; tex: number; ao: boolean; ssr: boolean; clouds: boolean; godrays: boolean; wind: boolean; waterQ: number };
}
