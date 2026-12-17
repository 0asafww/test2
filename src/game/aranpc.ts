import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { HumanModel } from './models';
import type { GlbAnim } from './glbmodels';

type Entry = { scene: THREE.Group; clips: Map<string, THREE.AnimationClip>; female: boolean; height: number };

const URLS = (import.meta as unknown as { glob: (p: string, o: object) => Record<string, () => Promise<string>> }).glob('../assets/models/ara/*.glb', { query: '?url', import: 'default' });
const FEMALE = new Set(['athletic_woman', 'businesswoman', 'female_executive', 'beach_girl', 'party_girl', 'garden_party_guest', 'power_lawyer']);
const LOADED: Entry[] = [];
let started = false;

export const araCount = () => LOADED.length;

function interleave(keys: string[]) {
  const f = keys.filter((k) => FEMALE.has(k.split('/').pop()!.replace('.glb', '')));
  const m = keys.filter((k) => !f.includes(k));
  const out: string[] = [];
  for (let i = 0; i < Math.max(f.length, m.length); i++) { if (m[i]) out.push(m[i]); if (f[i]) out.push(f[i]); }
  return out;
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
      const clips = new Map<string, THREE.AnimationClip>();
      for (const c of gltf.animations) clips.set(c.name.toLowerCase(), c);
      const box = new THREE.Box3().setFromObject(gltf.scene);
      const height = Math.max(0.5, box.max.y - box.min.y);
      LOADED.push({ scene: gltf.scene, clips, female: FEMALE.has(name), height });
    } catch (e) {
      console.warn('[ara] model yuklenemedi', key, e);
    }
  }
}

export function makeHumanA(female: boolean): HumanModel | null {
  const pool = LOADED.filter((e) => e.female === female);
  const e = pool.length ? pool[Math.floor(Math.random() * pool.length)] : LOADED.length ? LOADED[Math.floor(Math.random() * LOADED.length)] : null;
  if (!e) return null;
  const root = SkeletonUtils.clone(e.scene) as THREE.Group;
  const target = (female ? 1.66 : 1.78) * (0.95 + Math.random() * 0.1);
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
  let cur: THREE.AnimationAction | null = null, want = 'idle', ts = 1;
  const anim: GlbAnim = {
    pose: 'none', pitch: 0, air: false,
    play(c, s) { want = c === 'dance' ? 'idle' : c; ts = s; },
    update(dt) {
      const name = anim.pose === 'cower' || anim.pose === 'sit' ? 'crouch idle' : anim.pose === 'phone' ? 'phone call' : want;
      const next = act.get(name) ?? act.get('idle');
      if (!next) return;
      if (next !== cur) {
        next.reset().fadeIn(0.2).play();
        if (cur) cur.fadeOut(0.2);
        cur = next;
      }
      cur.timeScale = name === 'walk' || name === 'run' ? Math.max(0.5, ts) : 1;
      mixer.update(dt);
    },
  };
  const g = () => new THREE.Group();
  return { group, rig, legL: g(), legR: g(), armL: g(), armR: g(), guns: [g(), g(), g(), g(), g()], anim, skinned: true };
}
