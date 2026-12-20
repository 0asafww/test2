import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { makeGun, type HumanModel } from './models';
import type { GlbAnim } from './glbmodels';

export type AraRole = 'civ' | 'cop' | 'swat' | 'gang' | 'boss';
type Entry = { scene: THREE.Group; clips: Map<string, THREE.AnimationClip>; female: boolean; height: number; role: AraRole };

const URLS = (import.meta as unknown as { glob: (p: string, o: object) => Record<string, () => Promise<string>> }).glob('../assets/models/ara/*.glb', { query: '?url', import: 'default' });
const FEMALE = new Set(['athletic_woman', 'businesswoman', 'female_executive', 'beach_girl', 'party_girl', 'garden_party_guest', 'power_lawyer']);
const ROLES: Record<string, AraRole> = {
  detective: 'cop', american_sheriff: 'cop', police_officer_usa: 'cop', security_guard: 'cop',
  soldier: 'swat', bodyguard: 'swat',
  gangster: 'gang', miami_dealer: 'gang', prison_escapee: 'gang', masked_robber: 'gang',
  mob_boss: 'boss',
};
const LOADED: Entry[] = [];
let started = false;

export const araCount = () => LOADED.length;

function interleave(keys: string[]) {
  const f = keys.filter((k) => FEMALE.has(k.split('/').pop()!.replace('.glb', '')));
  const armed = keys.filter((k) => ROLES[k.split('/').pop()!.replace('.glb', '')]);
  const m = keys.filter((k) => !f.includes(k) && !armed.includes(k));
  const out: string[] = [];
  for (let i = 0; i < Math.max(f.length, m.length); i++) { if (m[i]) out.push(m[i]); if (f[i]) out.push(f[i]); }
  return [...out.slice(0, 6), ...armed, ...out.slice(6)];
}

// MakeHuman varsayılan pozu hafif öne çökmüş (kambur) duruyor: baş önde, kollar öne/dışa
// açık. Klip karelerine kemiğin ebeveyn uzayında sabit düzeltme uygulanır — gövde ve
// baş dik, kollar yanda düz durur (tüm animasyonlarda geçerli, kare başına maliyet yok).
const UPRIGHT: Record<string, [number, number, number]> = {
  Spine: [-0.03, 0, 0], Spine2: [-0.05, 0, 0], Neck: [-0.14, 0, 0], Head: [0.18, 0, 0],
  LeftArm: [0, 0, -0.10], RightArm: [0, 0, 0.10], LeftForeArm: [0.40, 0, 0], RightForeArm: [0.40, 0, 0],
};
function fixPosture(scene: THREE.Object3D, clips: THREE.AnimationClip[]) {
  scene.updateMatrixWorld(true);
  const dq = new Map<string, THREE.Quaternion>();
  const parentW = new THREE.Quaternion(), dw = new THREE.Quaternion(), e = new THREE.Euler();
  for (const [name, [x, y, z]] of Object.entries(UPRIGHT)) {
    const b = scene.getObjectByName(name); if (!b || !b.parent) continue;
    b.parent.getWorldQuaternion(parentW);
    dw.setFromEuler(e.set(x, y, z, 'XYZ'));
    dq.set(name, parentW.clone().invert().multiply(dw).multiply(parentW));
  }
  const t = new THREE.Quaternion();
  for (const clip of clips) for (const tr of clip.tracks) {
    const m = /^([^.]+)\.quaternion$/.exec(tr.name); if (!m) continue;
    const q = dq.get(m[1]); if (!q) continue;
    const v = tr.values;
    for (let i = 0; i < v.length; i += 4) { t.set(v[i], v[i + 1], v[i + 2], v[i + 3]).premultiply(q).normalize(); v[i] = t.x; v[i + 1] = t.y; v[i + 2] = t.z; v[i + 3] = t.w; }
  }
}

export async function loadAraAssets() {
  if (started) return;
  started = true;
  const loader = new GLTFLoader();
  for (const key of interleave(Object.keys(URLS))) {
    try {
      const url = await URLS[key]();
      const gltf = await loader.loadAsync(url);
      const name = key.split('/').pop()!.replace('.glb', '');
      fixPosture(gltf.scene, gltf.animations);
      const clips = new Map<string, THREE.AnimationClip>();
      for (const c of gltf.animations) {
        const n = c.name.toLowerCase();
        const am = /^(pistol|rifle) (idle|aim|walk|run)/.exec(n);
        if (am) {
          clips.set('a_' + am[2], c);
          if (am[1] === 'rifle') clips.set('r_' + am[2], c);
        } else clips.set(n, c);
      }
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const height = Math.max(0.5, box.max.y - box.min.y);
      LOADED.push({ scene: gltf.scene, clips, female: FEMALE.has(name), height, role: ROLES[name] ?? 'civ' });
    } catch (e) {
      console.warn('[ara] model yuklenemedi', key, e);
    }
  }
}

const MALE_NAMES = (e: Entry) => !e.female && e.role === 'civ';

export function araPlayerReady() {
  return LOADED.some(MALE_NAMES) && LOADED.some((e) => e.role === 'cop' && e.clips.has('a_idle')) && LOADED.some((e) => e.role === 'swat' && e.clips.has('r_idle'));
}

export function makeHumanA(female: boolean, role: AraRole = 'civ', playerIndex = -1): HumanModel | null {
  const player = playerIndex >= 0;
  const byRole = LOADED.filter((e) => e.role === role);
  const pool = role === 'civ' ? byRole.filter((e) => e.female === female) : byRole;
  const list = pool.length ? pool : role === 'civ' ? byRole : [];
  if (!list.length) return null;
  const males = LOADED.filter(MALE_NAMES);
  const e = player ? males[playerIndex % males.length] : list[Math.floor(Math.random() * list.length)];
  const armed = role !== 'civ';
  const root = SkeletonUtils.clone(e.scene) as THREE.Group;
  const target = player ? 1.78 : (armed ? (role === 'boss' ? 1.84 : 1.8) : female ? 1.66 : 1.78) * (0.96 + Math.random() * 0.08);
  const holder = new THREE.Group();
  holder.scale.setScalar(target / e.height);
  holder.add(root);
  const rig = new THREE.Group(), group = new THREE.Group();
  rig.add(holder); group.add(rig);
  root.traverse((n) => {
    const me = n as THREE.Mesh;
    if (me.isMesh) { me.castShadow = true; me.receiveShadow = false; me.frustumCulled = false; }
  });
  const mixer = new THREE.AnimationMixer(root);
  const act = new Map<string, THREE.AnimationAction>();
  for (const [name, clip] of e.clips) act.set(name, mixer.clipAction(clip));
  if (player) {
    const cop = LOADED.find((x) => x.role === 'cop' && x.clips.has('a_idle'));
    const swat = LOADED.find((x) => x.role === 'swat' && x.clips.has('r_idle'));
    for (const k of ['a_idle', 'a_aim', 'a_walk', 'a_run']) { const c = cop?.clips.get(k); if (c) act.set(k, mixer.clipAction(c)); }
    for (const k of ['r_idle', 'r_aim', 'r_walk', 'r_run']) { const c = swat?.clips.get(k); if (c) act.set(k, mixer.clipAction(c)); }
  }
  const guns: THREE.Group[] = [new THREE.Group(), new THREE.Group(), new THREE.Group(), new THREE.Group(), new THREE.Group()];
  if (player) {
    const hand = root.getObjectByName('RightHand');
    if (hand) {
      for (let i = 1; i < 5; i++) {
        const sock = new THREE.Group();
        sock.scale.setScalar(e.height / target);
        sock.rotation.set(-Math.PI / 2, 0, 0);
        sock.position.set(0, 0.06, 0);
        sock.add(makeGun(i));
        sock.visible = false;
        hand.add(sock);
        guns[i] = sock;
      }
    }
  }
  let cur: THREE.AnimationAction | null = null, want = 'idle', ts = 1;
  const anim: GlbAnim = {
    pose: 'none', pitch: 0, air: false,
    play(c, s) { want = c === 'dance' ? 'idle' : c; ts = s; },
    update(dt) {
      let name = anim.pose === 'cower' || anim.pose === 'sit' ? 'crouch idle' : anim.pose === 'phone' && !armed ? 'phone call' : want;
      if (player) {
        const w = guns.findIndex((gn, i) => i > 0 && gn.visible);
        if (w > 0 && name === want) name = (w >= 2 ? 'r_' : 'a_') + (anim.pose === 'aim' ? 'aim' : want);
      } else if (armed && name === want) name = anim.pose === 'aim' ? 'a_aim' : anim.pose === 'up' ? 'idle' : 'a_' + want;
      const next = act.get(name) ?? act.get(want) ?? act.get('idle');
      if (!next) return;
      if (next !== cur) {
        next.reset().fadeIn(0.2).play();
        if (cur) cur.fadeOut(0.2);
        cur = next;
      }
      cur.timeScale = name.endsWith('walk') || name.endsWith('run') ? Math.max(0.5, ts) : 1;
      mixer.update(dt);
    },
  };
  const g = () => new THREE.Group();
  return { group, rig, legL: g(), legR: g(), armL: g(), armR: g(), guns: player ? guns : [g(), g(), g(), g(), g()], anim, skinned: true };
}
