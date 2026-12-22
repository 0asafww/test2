import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';

export interface TexSet {
  color: THREE.Texture | null;
  normal: THREE.Texture | null;
  rough: THREE.Texture | null;
}

export interface PbrPack {
  sets: Record<string, TexSet>;
  hdr: THREE.Texture | null;
}

const SET_NAMES = ['asphalt', 'concrete', 'paving', 'grass', 'dirt', 'plaster', 'bricks', 'roof'] as const;

let currentPack: PbrPack | null = null;
export function getPbrPack(): PbrPack | null { return currentPack; }

function setUrl(name: string, kind: string) {
  return new URL(`../assets/pbr/${name}_${kind}.jpg`, import.meta.url).href;
}

const HDR_URL = new URL('../assets/hdri/sky_clear_1k.hdr', import.meta.url).href;

function prepare(t: THREE.Texture, srgb: boolean, maxAniso: number) {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Math.min(8, maxAniso);
  t.needsUpdate = true;
  return t;
}

export function cloneTex(t: THREE.Texture | null, rx: number, ry = rx): THREE.Texture | null {
  if (!t) return null;
  const c = t.clone();
  c.wrapS = c.wrapT = THREE.RepeatWrapping;
  c.repeat.set(rx, ry);
  c.needsUpdate = true;
  return c;
}

export async function loadPbrPack(onProgress?: (done: number, total: number) => void): Promise<PbrPack> {
  const loader = new THREE.TextureLoader();
  const maxAniso = 8;
  const total = SET_NAMES.length * 3 + 1;
  let done = 0;
  const tick = () => { done++; onProgress?.(done, total); };
  const loadTex = async (url: string): Promise<THREE.Texture | null> => {
    try {
      return await loader.loadAsync(url);
    } catch {
      return null;
    } finally {
      tick();
    }
  };
  const sets: Record<string, TexSet> = {};
  await Promise.all(SET_NAMES.map(async (name) => {
    const [color, normal, rough] = await Promise.all([
      loadTex(setUrl(name, 'color')),
      loadTex(setUrl(name, 'normal')),
      loadTex(setUrl(name, 'rough')),
    ]);
    sets[name] = {
      color: color ? prepare(color, true, maxAniso) : null,
      normal: normal ? prepare(normal, false, maxAniso) : null,
      rough: rough ? prepare(rough, false, maxAniso) : null,
    };
  }));
  let hdr: THREE.Texture | null = null;
  try {
    const rl = new RGBELoader();
    hdr = await rl.loadAsync(HDR_URL);
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    hdr.colorSpace = THREE.LinearSRGBColorSpace;
  } catch {
    hdr = null;
  } finally {
    tick();
  }
  const pack: PbrPack = { sets, hdr };
  currentPack = pack;
  return pack;
}
