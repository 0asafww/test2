import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchBody } from './shaderfx';

import { CAR_SPECS, type CarSpec, type CarType, type DriveKind } from './carspecs';
export { CAR_SPECS };
export type { CarSpec, CarType, DriveKind };

export interface CarModel {
  group: THREE.Group;
  body: THREE.Group;
  spins: THREE.Object3D[];
  steers: THREE.Object3D[];
  head: THREE.MeshBasicMaterial;
  tail: THREE.MeshBasicMaterial;
  bar?: { red: THREE.MeshBasicMaterial; blue: THREE.MeshBasicMaterial };
  bodyMat: THREE.MeshPhysicalMaterial;
  beams: THREE.Mesh[];
  glow?: THREE.Mesh;
  lod?: THREE.Object3D;
  detail?: THREE.Group;
  spec: CarSpec;
}

const lodMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.22 });
const lodGeo = new Map<string, THREE.BufferGeometry>();
function buildCarLodGeo(type: CarType, color: number): THREE.BufferGeometry {
  const spec = CAR_SPECS[type];
  const len = spec.len, wid = spec.wid, R = spec.wheelR;
  const tall = type === 'bus' ? 2.95 : type === 'firetruck' ? 2.85 : type === 'van' || type === 'ambulance' ? 2.25 : type === 'suv' ? 1.78 : type === 'moto' ? 1.1 : 1.46;
  const belt = type === 'moto' ? 0.82 : R + (tall - R) * 0.48;
  const parts: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();
  const add = (w: number, h: number, d: number, hex: number, x: number, y: number, z: number) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.translate(x, y, z);
    g.deleteAttribute('uv');
    col.setHex(hex);
    const n = g.getAttribute('position').count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    parts.push(g);
  };
  const dark = 0x14171c, glass = 0x1b2a38, tire = 0x0b0b0d, lampF = 0xf2e8cf, lampR = 0x8a1212;
  if (type === 'moto') {
    add(wid, 0.34, len * 0.62, color, 0, belt, 0);
    add(wid * 0.78, 0.2, len * 0.42, dark, 0, belt - 0.28, 0);
    for (const z of [len * 0.36, -len * 0.36]) add(0.14, R * 2, R * 2, tire, 0, R, z);
    add(0.2, 0.14, 0.08, lampF, 0, belt + 0.05, len * 0.45);
    return finishLod(parts);
  }
  const long = type === 'van' || type === 'bus' || type === 'ambulance' || type === 'firetruck';
  add(wid, belt - R * 0.55, len, color, 0, (belt + R * 0.55) / 2, 0);
  add(wid * 0.9, 0.16, len * 0.96, dark, 0, R * 0.55, 0);
  if (long) {
    add(wid * 0.94, tall - belt, len * 0.94, color, 0, (tall + belt) / 2, -len * 0.02);
    const wn = type === 'bus' ? 0.66 : 0.56;
    add(wid * 0.955, (tall - belt) * 0.42, len * wn, glass, 0, belt + (tall - belt) * 0.52, len * 0.22);
    if (type === 'bus' || type === 'firetruck') add(wid * 0.96, (tall - belt) * 0.3, len * 0.5, glass, 0, belt + (tall - belt) * 0.55, -len * 0.18);
  } else {
    const cabLen = len * 0.5, cabW = wid * 0.84, top = tall - belt;
    add(cabW, top, cabLen, glass, 0, (tall + belt) / 2, len * 0.03);
    add(cabW * 1.02, 0.09, cabLen * 0.72, color, 0, tall - 0.02, len * 0.02);
    add(wid * 0.98, 0.07, len * 0.2, color, 0, belt + 0.02, -len * 0.36);
  }
  for (const sx of [-1, 1]) {
    add(0.2, 0.12, 0.1, lampF, sx * (wid / 2 - 0.36), belt - 0.11, len / 2 + 0.02);
    add(0.22, 0.11, 0.1, lampR, sx * (wid / 2 - 0.34), belt - 0.06, -len / 2 - 0.02);
  }
  const zW = len * (long ? 0.31 : 0.3);
  for (const z of [zW, -zW]) for (const sx of [-1, 1]) add(0.26, R * 2, R * 2, tire, sx * (wid / 2 - 0.12), R, z);
  return finishLod(parts);
}
function finishLod(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(parts, false);
  for (const q of parts) if (q !== g) q.dispose();
  if (!g) return new THREE.BufferGeometry();
  g.computeBoundingSphere();
  return g;
}
export function makeCarLod(type: CarType, color: number): THREE.Mesh {
  const key = `${type}|${color}`;
  let geo = lodGeo.get(key);
  if (!geo) {
    if (lodGeo.size >= 64) { for (const q of lodGeo.values()) q.dispose(); lodGeo.clear(); }
    geo = buildCarLodGeo(type, color);
    lodGeo.set(key, geo);
  }
  const m = new THREE.Mesh(geo, lodMat);
  m.castShadow = true; m.receiveShadow = false; m.frustumCulled = true;
  m.visible = false; m.name = 'car-lod';
  return m;
}

export const beamMat = new THREE.MeshBasicMaterial({
  color: 0xffe4b8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false,
});
export const beamGeo = (() => {
  const g = new THREE.ConeGeometry(1.5, 11, 12, 1, true);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, 5.5);
  return g;
})();
const radTex = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,248,228,1)'); gr.addColorStop(0.1, 'rgba(255,240,205,0.72)');
  gr.addColorStop(0.32, 'rgba(255,232,180,0.26)'); gr.addColorStop(0.62, 'rgba(255,226,168,0.08)'); gr.addColorStop(1, 'rgba(255,226,168,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
// Uzun, yumuşak far havuzu (yol üstünde elips) — ayrı doku
const poolTex = (() => {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256; const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(64, 128, 0, 64, 128, 128);
  gr.addColorStop(0, 'rgba(255,242,214,0.95)'); gr.addColorStop(0.25, 'rgba(255,234,196,0.5)'); gr.addColorStop(0.6, 'rgba(255,228,180,0.16)'); gr.addColorStop(1, 'rgba(255,228,180,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 128, 256); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();
const glareMat = new THREE.MeshBasicMaterial({ map: radTex, color: new THREE.Color(1.9, 1.62, 1.15), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: new THREE.Color(0.62, 0.52, 0.36), transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
const glareGeo = new THREE.PlaneGeometry(0.9, 0.9), poolGeo = new THREE.PlaneGeometry(4.6, 12).rotateX(-Math.PI / 2);
/** Far parlaması (lamba çevresi) + yola düşen ışık havuzu. beams listesine eklenir (gece/yakınlıkta görünür). */
export function addHeadlightFX(body: THREE.Object3D, xs: number[], hy: number, fz: number, beams: THREE.Mesh[]) {
  for (const x of xs) {
    const gl = new THREE.Mesh(glareGeo, glareMat); gl.position.set(x, hy, fz + 0.04); gl.visible = false; gl.renderOrder = 5; body.add(gl); beams.push(gl);
    const po = new THREE.Mesh(poolGeo, poolMat); po.position.set(x * 0.55, 0.06, fz + 5.6); po.visible = false; po.renderOrder = 4; body.add(po); beams.push(po);
  }
}
const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x0a1118, metalness: 0.9, roughness: 0.05, clearcoat: 1 });
const blackMat = new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.8 });
const tireMat = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.95 });
const rimMat = new THREE.MeshStandardMaterial({ color: 0xcfd3d8, metalness: 1, roughness: 0.25 });
const wheelGeo = new THREE.CylinderGeometry(1, 1, 1, 22).rotateZ(Math.PI / 2);

function extrude(pts: [number, number][], width: number, bevel = 0.07) {
  const s = new THREE.Shape();
  pts.forEach((p, i) => (i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])));
  const g = new THREE.ExtrudeGeometry(s, { depth: width, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 1 });
  g.rotateY(-Math.PI / 2);
  g.computeBoundingBox();
  const bb = g.boundingBox!;
  g.translate(-(bb.min.x + bb.max.x) / 2, 0, 0);
  return g;
}

const PROFILES: Record<string, { body: [number, number][]; cabin: [number, number][]; roof?: [number, number, number] }> = {
  sport: {
    body: [[-2.2, 0.3], [2.2, 0.3], [2.28, 0.6], [1.75, 0.78], [0.95, 0.88], [-1.5, 0.95], [-2.2, 0.88]],
    cabin: [[-1.3, 0.9], [-0.75, 1.3], [0.25, 1.32], [1.0, 0.88]],
    roof: [-0.75, 0.25, 1.32],
  },
  sedan: {
    body: [[-2.35, 0.34], [2.35, 0.34], [2.42, 0.68], [1.8, 0.86], [1.0, 0.93], [-1.9, 0.97], [-2.4, 0.9]],
    cabin: [[-1.65, 0.93], [-1.1, 1.46], [0.55, 1.46], [1.25, 0.93]],
    roof: [-1.1, 0.55, 1.46],
  },
  suv: {
    body: [[-2.4, 0.42], [2.4, 0.42], [2.48, 0.85], [1.9, 1.0], [-2.4, 1.05]],
    cabin: [[-2.3, 1.0], [-2.15, 1.72], [0.6, 1.72], [1.45, 1.0]],
    roof: [-2.15, 0.6, 1.72],
  },
  van: {
    body: [[-2.65, 0.42], [1.3, 0.42], [1.3, 2.35], [-2.65, 2.35]],
    cabin: [[1.3, 0.42], [2.7, 0.42], [2.75, 1.05], [2.1, 1.95], [1.3, 1.95]],
  },
  // Otobüs gövdesi: düz uzun kutu + tam boy kabin + düz çatı (10 m, ayakta yolcu).
  bus: {
    body: [[-5.0, 0.38], [5.0, 0.38], [5.05, 2.95], [-5.05, 2.95]],
    cabin: [[-4.85, 0.95], [4.85, 0.95], [4.85, 2.9], [-4.85, 2.9]],
    roof: [-4.85, 4.85, 2.95],
  },
};

function makeBoat(color: number): CarModel {
  const spec = CAR_SPECS.boat;
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const bodyMat = new THREE.MeshPhysicalMaterial({ color, metalness: 0.3, roughness: 0.25, clearcoat: 1 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf4f6fa, roughness: 0.3 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x181a20, roughness: 0.7 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.95, roughness: 0.2 });
  // V-kaburga: her iki yana eğik dilimlerle düz kutu değil, su kesen gövde
  const hull = new THREE.Mesh(extrude([[-3.2, 0.0], [1.4, 0.0], [2.4, 0.42], [3.0, 0.92], [3.2, 1.05], [-3.2, 0.95]], spec.wid - 0.24), bodyMat); hull.castShadow = true; body.add(hull);
  const keel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 6.2), white); keel.position.set(0, 0.02, 0.1); body.add(keel);
  const bow = new THREE.Mesh(new THREE.ConeGeometry(1.75, 3.4, 4).rotateX(Math.PI / 2).rotateY(Math.PI / 4), bodyMat);
  bow.position.set(0, 0.5, 4.2); bow.scale.set(0.64, 0.5, 1); body.add(bow);
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(spec.wid - 0.1, 0.1, 5.8), white); stripe.position.set(0, 0.98, -0.2); body.add(stripe);
  // su hattı şeridi + güverte
  const rub = new THREE.Mesh(new THREE.BoxGeometry(spec.wid + 0.04, 0.09, 6.6), dark); rub.position.set(0, 0.55, 0.1); body.add(rub);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(spec.wid - 0.3, 0.12, 6.2), new THREE.MeshStandardMaterial({ color: 0xb59a6a, roughness: 0.8 })); deck.position.set(0, 1.0, -0.2); body.add(deck);
  // güverte korkuluğu (ince borular)
  const railG = new THREE.CylinderGeometry(0.022, 0.022, 0.42, 5);
  for (const sx of [-1, 1]) {
    for (let z = -3.4; z <= 2.6; z += 1.5) { const p = new THREE.Mesh(railG, chrome); p.position.set(sx * (spec.wid / 2 - 0.22), 1.2, z); body.add(p); }
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 6.4), chrome); bar.position.set(sx * (spec.wid / 2 - 0.22), 1.4, -0.4); body.add(bar);
  }
  const ws = new THREE.Mesh(new THREE.BoxGeometry(spec.wid - 0.5, 0.75, 0.08), glassMat); ws.position.set(0, 1.5, 0.9); ws.rotation.x = -0.45; body.add(ws);
  const wsF = new THREE.Mesh(new THREE.BoxGeometry(spec.wid - 0.46, 0.05, 0.06), chrome); wsF.position.set(0, 1.88, 0.72); wsF.rotation.x = -0.45; body.add(wsF);
  const console_ = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.7, 0.8), white); console_.position.set(0, 1.4, 0.4); body.add(console_);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.028, 6, 14).rotateY(Math.PI / 2), dark); wheel.position.set(0, 1.72, 0.42); body.add(wheel);
  for (const sx of [-0.55, 0.55]) { const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.5, 0.7), dark); seat.position.set(sx, 1.35, -0.9); body.add(seat); }
  // dıştan takma motor: kaportalı blok + şaft + pervane
  const eng = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.5, 0.5), dark); eng.position.set(0, 1.0, -3.45); body.add(eng);
  const engTop = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.16, 0.34), white); engTop.position.set(0, 1.3, -3.45); body.add(engTop);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.5, 8).rotateX(0.5), chrome); shaft.position.set(0, 0.62, -3.85); body.add(shaft);
  const prop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 0.08), chrome); prop.position.set(0, 0.42, -4.02); body.add(prop);
  const head = new THREE.MeshBasicMaterial({ color: 0x222222 }), tail = new THREE.MeshBasicMaterial({ color: 0x330000 });
  const bl = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), head); bl.position.set(0, 1.5, 0.5); body.add(bl);
  return { group, body, spins: [], steers: [], head, tail, bodyMat, beams: [], spec };
}

let qCarFactory: ((t: CarType, c: number) => CarModel | null) | null = null;
export function setQCarFactory(f: (t: CarType, c: number) => CarModel | null) { qCarFactory = f; }
export function setFerrariFactory(_f: (c: number) => CarModel | null) { /* eski API */ }

/** Motosiklet varyantları (prosedürel; GLB motosikletin yanına 2 model daha):
 *  1 = naked/sport (temel), 2 = cruiser (uzun dingil, alçak sele, geniş arka lastik, çanta),
 *  3 = enduro/adventure (yüksek ön çamurluk, gözlük camı, yüksek sele).
 *  Şasi, tank, sele, çatal, gidon, egzoz, ön/arka teker (ön teker yön verir). */
function makeMoto(color: number, variant = 1): CarModel {
  const spec = CAR_SPECS.moto;
  const group = new THREE.Group(), body = new THREE.Group();
  group.add(body);
  const bodyMat = new THREE.MeshPhysicalMaterial({ color, metalness: 0.7, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.08 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, metalness: 0.95, roughness: 0.22 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.7 });
  const long = variant === 2, enduro = variant === 3;
  const frameZ = long ? 1.6 : 1.42;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.2, frameZ), bodyMat); frame.position.set(0, 0.64, 0); frame.castShadow = true; body.add(frame);
  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.38, enduro ? 0.32 : 0.28, long ? 0.5 : 0.58), bodyMat); tank.position.set(0, enduro ? 0.9 : 0.84, 0.14); tank.castShadow = true; body.add(tank);
  const engine = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.34, 0.46), dark); engine.position.set(0, 0.52, -0.06); engine.castShadow = true; body.add(engine);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.32, enduro ? 0.12 : 0.11, long ? 0.74 : 0.62), dark); seat.position.set(0, enduro ? 0.98 : long ? 0.82 : 0.9, long ? -0.52 : -0.44); body.add(seat);
  const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, enduro ? 1.0 : 0.86, 8), chrome); fork.position.set(0, 0.62, long ? 0.78 : 0.66); fork.rotation.x = enduro ? 0.42 : 0.34; body.add(fork);
  const bars = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.045, 0.045), chrome); bars.position.set(0, enduro ? 1.1 : 0.99, long ? 0.36 : 0.46); body.add(bars);
  for (const sx of [-1, 1]) {
    const ex = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.92, 8).rotateX(Math.PI / 2), chrome);
    ex.position.set(sx * 0.19, 0.44, -0.58); body.add(ex);
  }
  if (long) {
    // cruiser detayları: ön çamurluk, deri yan çantalar, geniş arka teker
    const fender = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.5), bodyMat); fender.position.set(0, 0.72, 0.66); fender.rotation.x = 0.3; body.add(fender);
    for (const sx of [-1, 1]) { const bag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.42), dark); bag.position.set(sx * 0.26, 0.62, -0.5); body.add(bag); }
  }
  if (enduro) {
    // enduro detayları: yüksek ön çamurluk, küçük rüzgar camı, arka çamurluk
    const fender = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.62), bodyMat); fender.position.set(0, 0.92, 0.62); fender.rotation.x = 0.16; body.add(fender);
    const rfender = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.4), bodyMat); rfender.position.set(0, 0.74, -0.66); rfender.rotation.x = -0.5; body.add(rfender);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.03), new THREE.MeshPhysicalMaterial({ color: 0x0a1118, metalness: 0.9, roughness: 0.08, clearcoat: 1 })); screen.position.set(0, 1.18, 0.32); screen.rotation.x = -0.28; body.add(screen);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.24, 0.02), bodyMat); plate.position.set(0, 1.06, -0.72); body.add(plate);
  }
  const head = new THREE.MeshBasicMaterial({ color: 0x222222 }), tail = new THREE.MeshBasicMaterial({ color: 0x330000 });
  const hl = new THREE.Mesh(long ? new THREE.CylinderGeometry(0.11, 0.13, 0.1, 12).rotateX(Math.PI / 2) : new THREE.BoxGeometry(0.2, 0.15, 0.08), head); hl.position.set(0, 0.86, 0.7); body.add(hl);
  const tl = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.1, 0.06), tail); tl.position.set(0, 0.74, -0.76); body.add(tl);
  const beams: THREE.Mesh[] = [];
  const beam = new THREE.Mesh(beamGeo, beamMat); beam.position.set(0, 0.86, 0.72); beam.rotation.x = 0.07; beam.visible = false; body.add(beam);
  beams.push(beam);
  addHeadlightFX(body, [0], 0.86, 0.72, beams);
  const spins: THREE.Object3D[] = [], steers: THREE.Object3D[] = [];
  const R = spec.wheelR, ww = long ? 0.2 : enduro ? 0.13 : 0.15;
  for (const [z, front] of [[(long ? frameZ * 0.38 : spec.len * 0.36), true], [-(long ? frameZ * 0.38 : spec.len * 0.36), false]] as [number, boolean][]) {
    const steer = new THREE.Group(); steer.position.set(0, R, z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, tireMat); tire.scale.set(front ? ww * 0.85 : ww, R, R); tire.castShadow = true;
    const rim = new THREE.Mesh(wheelGeo, rimMat); rim.scale.set((front ? ww * 0.85 : ww) + 0.02, R * 0.6, R * 0.6);
    spin.add(tire, rim); steer.add(spin); group.add(steer);
    spins.push(spin); if (front) steers.push(steer);
  }
  return { group, body, spins, steers, head, tail, bodyMat, beams, spec };
}

export function makeCar(type: CarType, color: number): CarModel {
  if (type === 'boat') return makeBoat(color);
  if (type === 'moto') {
    // GLB motosiklet + 2 prosedürel varyant: çeşitlilik (cruiser / enduro) üç model toplam.
    const roll = Math.random();
    if (roll < 0.4 && qCarFactory) { const f = qCarFactory('moto', color); if (f) return f; }
    return makeMoto(color, roll < 0.72 ? 2 : 3);
  }
  if (qCarFactory) { const f = qCarFactory(type, color); if (f) return f; }
  const spec = CAR_SPECS[type];
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  const prof = PROFILES[type === 'police' || type === 'taxi' ? 'sedan' : type === 'ambulance' || type === 'firetruck' ? 'van' : type];  const bodyMat = new THREE.MeshPhysicalMaterial({ color, metalness: 0.75, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06 });
  const w = spec.wid;
  const lower = new THREE.Mesh(extrude(prof.body, w - 0.16), bodyMat);
  lower.castShadow = true;
  body.add(lower);
  if (type === 'van' || type === 'ambulance') {
    const cab = new THREE.Mesh(extrude(prof.cabin, w - 0.2), bodyMat);
    cab.castShadow = true; body.add(cab);
    const gl = new THREE.Mesh(extrude([[1.45, 1.1], [2.45, 1.1], [2.12, 1.85], [1.45, 1.85]], w - 0.1, 0.02), glassMat);
    body.add(gl);
  } else {
    const cabin = new THREE.Mesh(extrude(prof.cabin, w - 0.34, 0.04), glassMat);
    body.add(cabin);
    const r = prof.roof!;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w - 0.4, 0.07, r[1] - r[0] + 0.1), bodyMat);
    roof.position.set(0, r[2] + 0.02, (r[0] + r[1]) / 2);
    roof.castShadow = true; body.add(roof);
  }
  // tamponlar / alt
  const under = new THREE.Mesh(new THREE.BoxGeometry(w - 0.1, 0.12, spec.len - 0.1), blackMat);
  under.position.y = 0.3; body.add(under);
  // ışıklar
  const head = new THREE.MeshBasicMaterial({ color: 0x222222 });
  const tail = new THREE.MeshBasicMaterial({ color: 0x330000 });
  const fz = spec.len / 2 + 0.06;
  const hy = type === 'van' || type === 'ambulance' ? 0.78 : type === 'suv' ? 0.78 : 0.66;
  for (const sx of [-1, 1]) {
    const h = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.13, 0.1), head);
    h.position.set(sx * (w / 2 - 0.4), hy, fz); body.add(h);
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.08), tail);
    t.position.set(sx * (w / 2 - 0.38), hy + (type === 'van' || type === 'ambulance' ? 0.1 : 0.05), -fz); body.add(t);
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(sx * (w / 2 - 0.4), hy, fz); beam.rotation.x = 0.07; beam.visible = false;
    body.add(beam);
    (body.userData.beams ||= []).push(beam);
  }
  addHeadlightFX(body, [-(w / 2 - 0.4), w / 2 - 0.4], hy, fz, (body.userData.beams ||= []) as THREE.Mesh[]);
  // plaka / ızgara
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.18, 0.05), blackMat);
  grille.position.set(0, hy - 0.05, fz - 0.02); body.add(grille);
  // ---- OTOBÜS DETAYI: cam bölmeleri, kapı, hedef tabelası, aynalar, tekerlek davlumbazı.
  // Prosedürel otobüste gövde tek parça koyu camdı; bölmeler ve kapı eklenince
  // gerçek otobüs gibi okunuyor (kargo minibüsüyle karışmıyor).
  if (type === 'bus') {
    const L = spec.len;
    const frame = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.6, metalness: 0.3 });
    for (const sx of [-1, 1]) {
      for (let k = -3; k <= 3; k++) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.55, 0.12), frame);
        post.position.set(sx * (w / 2 - 0.01), 1.95, k * 1.25); body.add(post);
      }
      // alt bant + cam altı gövde çizgisi
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.26, L - 0.5), frame);
      band.position.set(sx * (w / 2 + 0.01), 1.06, 0); body.add(band);
      // ön kapı (sağ taraf) ve arka kapı
      const door = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.9, 0.92), frame);
      door.position.set(sx * (w / 2 + 0.02), 1.35, sx > 0 ? 2.9 : -3.1); body.add(door);
      // ayna
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.05), frame);
      arm.position.set(sx * (w / 2 + 0.22), 2.35, L / 2 - 0.7); body.add(arm);
      const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 0.2), glassMat);
      mirror.position.set(sx * (w / 2 + 0.42), 2.25, L / 2 - 0.7); body.add(mirror);
    }
    // hedef tabelası (ön cam üstü)
    const sign = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.26, 0.05), new THREE.MeshBasicMaterial({ color: 0xffb830, toneMapped: false }));
    sign.position.set(0, 2.64, L / 2 + 0.03); body.add(sign);
    // tekerlek davlumbazı
    for (const z of [L * 0.3, -L * 0.3]) for (const sx of [-1, 1]) {
      const arch = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 1.5), blackMat);
      arch.position.set(sx * (w / 2 - 0.02), 0.62, z); body.add(arch);
    }
  }
  // Gövde parçalarının yanlış kuşaklama yüzünden kaybolmasını engelle (yalnız birkaç mesh).
  group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).frustumCulled = false; });

  let bar: CarModel['bar'];
  if (type === 'sport') {
    const sp = new THREE.Mesh(new THREE.BoxGeometry(w - 0.2, 0.05, 0.4), blackMat);
    sp.position.set(0, 1.08, -spec.len / 2 + 0.25); body.add(sp);
    for (const sx of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, 0.2), blackMat);
      st.position.set(sx * 0.6, 0.97, -spec.len / 2 + 0.3); body.add(st);
    }
  }
  if (type === 'police') {
    const stripe = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.4 });
    for (const sx of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.42, 1.9), stripe);
      d.position.set(sx * (w / 2 - 0.08), 0.65, -0.1); body.add(d);
    }
    const red = new THREE.MeshBasicMaterial({ color: 0x300000 });
    const blue = new THREE.MeshBasicMaterial({ color: 0x000030 });
    const base = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.06, 0.34), blackMat);
    base.position.set(0, 1.54, 0.0); body.add(base);
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.3), red); a.position.set(-0.33, 1.62, 0);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.12, 0.3), blue); b.position.set(0.33, 1.62, 0);
    body.add(a, b);
    bar = { red, blue };
  }
  if (type === 'ambulance') {
    const redM = new THREE.MeshStandardMaterial({ color: 0xd22030, roughness: 0.5 });
    for (const sx of [-1, 1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.34, 3.6), redM); st.position.set(sx * (w / 2 + 0.02), 1.2, -1.0); body.add(st);
      const cr1 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.8, 0.24), redM); cr1.position.set(sx * (w / 2 + 0.02), 1.55, -1.0); body.add(cr1);
      const cr2 = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.24, 0.8), redM); cr2.position.set(sx * (w / 2 + 0.02), 1.55, -1.0); body.add(cr2);
    }
    const red = new THREE.MeshBasicMaterial({ color: 0x300000 }), blue = new THREE.MeshBasicMaterial({ color: 0x000030 });
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.3), red); a.position.set(-0.4, 2.45, 1.3);
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.14, 0.3), blue); b.position.set(0.4, 2.45, 1.3);
    body.add(a, b); bar = { red, blue };
  }
  if (type === 'taxi') {
    const sign = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.25), new THREE.MeshBasicMaterial({ color: 0xffe9a0 }));
    sign.position.set(0, 1.62, 0); body.add(sign);
  }
  // neon alt ışık (spor araç)
  let glow: THREE.Mesh | undefined;
  if (type === 'sport') {
    glow = new THREE.Mesh(
      new THREE.PlaneGeometry(w + 1.2, spec.len + 1.2).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.2, 1.4), transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    glow.position.y = 0.06; group.add(glow);
  }
  // tekerlekler
  const detail = new THREE.Group();
  group.add(detail);
  const spins: THREE.Object3D[] = [], steers: THREE.Object3D[] = [];
  const R = spec.wheelR, ww = 0.26;
  const zF = spec.len * 0.3, zR = -spec.len * 0.3;
  for (const [sx, z, front] of [[-1, zF, true], [1, zF, true], [-1, zR, false], [1, zR, false]] as [number, number, boolean][]) {
    const steer = new THREE.Group();
    steer.position.set(sx * (w / 2 - 0.12), R, z);
    const spin = new THREE.Group();
    const tire = new THREE.Mesh(wheelGeo, tireMat); tire.scale.set(ww, R, R); tire.castShadow = true;
    const rim = new THREE.Mesh(wheelGeo, rimMat); rim.scale.set(ww + 0.02, R * 0.62, R * 0.62);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.04, R * 1.1, 0.06), blackMat);
    const spoke2 = spoke.clone(); spoke2.rotation.x = Math.PI / 2;
    spin.add(tire, rim, spoke, spoke2);
    steer.add(spin); detail.add(steer);
    spins.push(spin); if (front) steers.push(steer);
  }
  const lod = makeCarLod(type, color);
  group.add(lod);
  return { group, body, spins, steers, head, tail, bar, bodyMat, beams: body.userData.beams as THREE.Mesh[], glow, spec, lod, detail };
}

// ---------------- İnsanlar ----------------
const matCache = new Map<number, THREE.MeshStandardMaterial>();
function mat(c: number, rough = 0.8) {
  const k = c * 10 + Math.round(rough * 9);
  let m = matCache.get(k);
  if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: rough }); patchBody(m); matCache.set(k, m); }
  return m;
}
const capGeo = new THREE.CapsuleGeometry(1, 1, 3, 8);
const sphGeo = new THREE.SphereGeometry(1, 14, 10);
const boxGeo = new THREE.BoxGeometry(1, 1, 1);
const metal = new THREE.MeshStandardMaterial({ color: 0x1c1c1f, roughness: 0.35, metalness: 0.8 });
const wood = new THREE.MeshStandardMaterial({ color: 0x5a3820, roughness: 0.7 });
const olive = new THREE.MeshStandardMaterial({ color: 0x4a5a38, roughness: 0.6, metalness: 0.3 });

export interface HumanModel {
  group: THREE.Group; rig: THREE.Group;
  legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group;
  /** Eklem grupları: yalnız PROSEDÜREL modelde dolu (GLB iskelet animasyonu kendi yolunda). */
  kneeL?: THREE.Group; kneeR?: THREE.Group; footL?: THREE.Group; footR?: THREE.Group;
  elbowL?: THREE.Group; elbowR?: THREE.Group;
  guns: THREE.Group[];
  anim?: import('./glbmodels').GlbAnim;
  skinned?: boolean;
  /** Uzak mesafe LOD'u: tek mesh'li ucuz insan silueti (ayrıntılı iskelet gizlenir). */
  lod?: THREE.Mesh;
}

// ---- Uzak NPC LOD'u: tek çizim çağrısı, ~100 üçgen, renkler köşeye pişer.
const cheapMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02 });
const cheapGeo = new Map<string, THREE.BufferGeometry>();
const CHEAP_CACHE_MAX = 96;
function buildCheapGeo(shirt: number, pants: number, skin: number, hair: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();
  const add = (w: number, h: number, d: number, hex: number, x: number, y: number, z: number, rx = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    if (rx) g.rotateX(rx);
    g.translate(x, y, z);
    g.deleteAttribute('uv');
    col.setHex(hex);
    const n = g.getAttribute('position').count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    parts.push(g);
  };
  // Yürüyüş duruşu: kollar/bacaklar zıt fazda; uzaktan siluet canlı okunur.
  add(0.15, 0.86, 0.18, pants, -0.1, 0.45, 0.08, 0.26);
  add(0.15, 0.86, 0.18, pants, 0.1, 0.45, -0.08, -0.26);
  add(0.16, 0.1, 0.25, 0x151515, -0.1, 0.05, 0.2);
  add(0.16, 0.1, 0.25, 0x151515, 0.1, 0.05, -0.2);
  add(0.42, 0.62, 0.24, shirt, 0, 1.2, 0);
  add(0.12, 0.6, 0.13, shirt, -0.27, 1.18, -0.1, -0.3);
  add(0.12, 0.6, 0.13, shirt, 0.27, 1.18, 0.1, 0.3);
  add(0.1, 0.08, 0.1, skin, 0, 1.52, 0);
  add(0.24, 0.27, 0.24, skin, 0, 1.66, 0);
  add(0.27, 0.1, 0.27, hair, 0, 1.81, -0.01);
  const g = mergeGeometries(parts, false);
  for (const q of parts) if (q !== g) q.dispose();
  if (!g) return new THREE.BufferGeometry();
  g.computeBoundingSphere();
  return g;
}
/** Tek mesh'li ucuz insan (uzak NPC LOD). Geometri renk kümesine göre önbellekte paylaşılır. */
export function makeCheapHuman(shirt: number, pants: number, skin: number, hair: number): THREE.Mesh {
  const key = `${shirt}|${pants}|${skin}|${hair}`;
  let geo = cheapGeo.get(key);
  if (!geo) {
    if (cheapGeo.size >= CHEAP_CACHE_MAX) { for (const q of cheapGeo.values()) q.dispose(); cheapGeo.clear(); }
    geo = buildCheapGeo(shirt, pants, skin, hair);
    cheapGeo.set(key, geo);
  }
  const m = new THREE.Mesh(geo, cheapMat);
  m.castShadow = false; m.receiveShadow = false; m.frustumCulled = true;
  m.visible = false; m.userData.noShadow = true; m.userData.cheap = true;
  return m;
}
function part(geo: THREE.BufferGeometry, m: THREE.Material, sx: number, sy: number, sz: number, x = 0, y = 0, z = 0, shadow = true) {
  const me = new THREE.Mesh(geo, m);
  me.scale.set(sx, sy, sz); me.position.set(x, y, z); me.castShadow = shadow;
  return me;
}
export function makeGun(id: number) {
  const g = new THREE.Group();
  const steel = mat(0x33373d, 0.3);
  const dark = mat(0x14161a, 0.45);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, rz = 0) => {
    const o = part(geo, m, sx, sy, sz, x, y, z); o.rotation.z = rz; g.add(o); return o;
  };
  if (id === 1) {
    // M1911: sürgü, namlu, eğik kabza, tetik korkuluğu, arpacık
    add(boxGeo, metal, 0.05, 0.075, 0.27, 0, 0.055, 0.08);
    add(boxGeo, steel, 0.03, 0.03, 0.04, 0, 0.055, 0.235);
    add(boxGeo, dark, 0.045, 0.145, 0.075, 0, -0.06, -0.025, 0.26);
    add(boxGeo, metal, 0.018, 0.035, 0.075, 0, -0.02, 0.035);
    add(boxGeo, steel, 0.052, 0.012, 0.17, 0, 0.092, 0.08);
  } else if (id === 2) {
    // SMG: gövde, dipçik, namlu, şarjör, gez ve arpacık
    add(boxGeo, metal, 0.055, 0.1, 0.36, 0, 0.01, 0.11);
    add(boxGeo, dark, 0.04, 0.12, 0.05, 0, -0.1, 0.02, 0.18);
    add(boxGeo, dark, 0.035, 0.16, 0.06, 0, -0.11, 0.13, -0.1);
    add(boxGeo, steel, 0.026, 0.026, 0.18, 0, 0.02, 0.37);
    add(boxGeo, dark, 0.045, 0.14, 0.05, 0, -0.02, -0.1);
    add(boxGeo, steel, 0.02, 0.045, 0.02, 0, 0.09, 0.2);
  } else if (id === 3) {
    // Pompalı: çift namlu, pompa, ahşap dipçik ve el kundağı
    add(boxGeo, metal, 0.055, 0.065, 0.72, 0, 0.03, 0.3);
    add(boxGeo, steel, 0.03, 0.03, 0.6, 0, 0.075, 0.34);
    add(boxGeo, wood, 0.07, 0.1, 0.28, 0, -0.03, -0.2, -0.12);
    add(boxGeo, wood, 0.075, 0.06, 0.24, 0, -0.02, 0.2);
    add(boxGeo, wood, 0.06, 0.09, 0.12, 0, -0.04, 0.02, 0.2);
  } else if (id === 4) {
    // Roketatar: kalın tüp, arka ağız, kabza ve gez
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.09, 1.1, 12).rotateX(Math.PI / 2), olive);
    t.position.set(0, 0.05, 0.25); t.castShadow = true;
    add(boxGeo, dark, 0.04, 0.14, 0.055, 0, -0.09, 0.1, 0.2);
    add(boxGeo, steel, 0.03, 0.05, 0.02, 0, 0.12, 0.42);
    g.add(t);
  }
  g.visible = false;
  return g;
}
export function makeHuman(o: { shirt: number; pants: number; skin: number; hair: number; shoe?: number; female?: boolean; hat?: 'cap' | 'police' | 'beanie' | 'none'; jacket?: number; vest?: boolean; shades?: boolean; skirt?: boolean; bare?: boolean; hatColor?: number }): HumanModel {
  const group = new THREE.Group();
  const rig = new THREE.Group();
  group.add(rig);
  const skin = mat(o.skin, 0.6), shirt = mat(o.bare ? o.skin : o.shirt, 0.75), jacketM = o.jacket !== undefined ? mat(o.jacket, 0.7) : shirt, pants = mat(o.pants, 0.8), hair = mat(o.hair, 0.5), shoe = mat(o.shoe ?? 0x151515, 0.6);
  // Eklemli bacak: kalça → diz → ayak bileği (yürüyüş döngüsü gerçek bükülme yapabilsin;
  // eskiden tek kapsül bacak vardı — diz bükülmediği için "çöp adam" görünüyordu).
  let kneeL: THREE.Group | undefined, kneeR: THREE.Group | undefined, footL: THREE.Group | undefined, footR: THREE.Group | undefined;
  const legs: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(sx * 0.1, 0.93, 0);
    leg.add(part(capGeo, pants, 0.098, 0.21, 0.1, 0, -0.2, 0));      // uyluk
    const knee = new THREE.Group(); knee.position.set(0, -0.42, 0);
    knee.add(part(capGeo, pants, 0.082, 0.19, 0.088, 0, -0.22, 0));  // alt bacak (incik)
    const ankle = new THREE.Group(); ankle.position.set(0, -0.46, 0);
    ankle.add(part(boxGeo, shoe, 0.11, 0.07, 0.24, 0, 0.0, 0.05));   // ayak
    knee.add(ankle); leg.add(knee); rig.add(leg); legs.push(leg);
    if (sx < 0) { kneeL = knee; footL = ankle; } else { kneeR = knee; footR = ankle; }
  }
  rig.add(part(capGeo, o.jacket !== undefined ? jacketM : shirt, 0.2, 0.2, 0.13, 0, 1.28, 0));
  if (o.jacket !== undefined) rig.add(part(boxGeo, shirt, 0.1, 0.3, 0.02, 0, 1.3, 0.125));
  if (o.vest) rig.add(part(boxGeo, mat(0x1a1d26, 0.6), 0.34, 0.4, 0.26, 0, 1.3, 0));
  if (o.skirt) rig.add(part(new THREE.CylinderGeometry(0.2, 0.28, 1, 12), pants, 1, 0.38, 0.8, 0, 0.82, 0));
  rig.add(part(boxGeo, mat(0x16161a, 0.5), 0.37, 0.04, 0.24, 0, 1.03, 0));
  rig.add(part(new THREE.CylinderGeometry(0.05, 0.06, 1, 8), skin, 1, 0.1, 1, 0, 1.52, 0));
  rig.add(part(boxGeo, pants, 0.36, 0.14, 0.23, 0, 0.97, 0));
  rig.add(part(sphGeo, skin, 0.115, 0.14, 0.125, 0, 1.64, 0));
  rig.add(part(sphGeo, hair, 0.125, 0.1, 0.135, 0, 1.69, -0.01));
  if (o.female) rig.add(part(boxGeo, hair, 0.08, 0.3, 0.07, 0, 1.52, -0.14));
  { const eye = mat(o.shades ? 0x050505 : 0x15110e, 0.4);
    if (o.shades) rig.add(part(boxGeo, eye, 0.2, 0.04, 0.04, 0, 1.66, 0.115));
    else for (const sx of [-1, 1]) rig.add(part(sphGeo, eye, 0.018, 0.018, 0.018, sx * 0.045, 1.66, 0.118)); }
  if (o.hat === 'cap' || o.hat === 'police') {
    const hc = mat(o.hatColor ?? (o.hat === 'police' ? 0x131a3a : 0xc03030), 0.7);
    rig.add(part(sphGeo, hc, 0.13, 0.085, 0.14, 0, 1.73, 0), part(boxGeo, hc, 0.2, 0.02, 0.12, 0, 1.7, 0.13));
    if (o.hat === 'police') rig.add(part(boxGeo, mat(0xd8b040, 0.3), 0.04, 0.04, 0.02, 0, 1.74, 0.15));
  } else if (o.hat === 'beanie') rig.add(part(sphGeo, mat(o.hatColor ?? 0x2a2a30, 0.9), 0.13, 0.1, 0.14, 0, 1.72, 0));
  // Eklemli kol: omuz → dirsek → el
  let elbowL: THREE.Group | undefined, elbowR: THREE.Group | undefined;
  const arms: THREE.Group[] = [];
  for (const sx of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(sx * 0.27, 1.48, 0);
    arm.add(part(capGeo, jacketM, 0.065, 0.21, 0.065, 0, -0.19, 0));   // üst kol
    const elbow = new THREE.Group(); elbow.position.set(0, -0.41, 0);
    elbow.add(part(capGeo, o.jacket !== undefined ? jacketM : skin, 0.055, 0.15, 0.055, 0, -0.16, 0), part(sphGeo, skin, 0.06, 0.06, 0.06, 0, -0.33, 0));
    arm.add(elbow); rig.add(arm); arms.push(arm);
    if (sx < 0) elbowL = elbow; else elbowR = elbow;
  }
  const guns = [new THREE.Group(), makeGun(1), makeGun(2), makeGun(3), makeGun(4)];
  for (let i = 1; i < guns.length; i++) {
    guns[i].rotation.x = Math.PI / 2;
    guns[i].position.set(0.02, -0.74, 0.12);   // el: dirsekten itibaren
    arms[1].add(guns[i]);
  }
  return { group, rig, legL: legs[0], legR: legs[1], armL: arms[0], armR: arms[1], kneeL, kneeR, footL, footR, elbowL, elbowR, guns };
}

/** PROSEDÜREL yürüyüş/koşu döngüsü (Gait determinants; Wikipedia: pelvis dönüşü/yatışı,
 *  duruş fazında diz bükülmesi ~15°, topuk vuruşu → parmak itmesi, karşıt kol sallanması,
 *  koşuda havada kalma fazı + öne eğim). Yalnız eklemli (prosedürel) modellerde çalışır;
 *  GLB modeller iskelet animasyonunu kendi yolunda alır. */
export function gaitHuman(m: HumanModel, phase: number, sp: number, run: boolean) {
  if (!m.kneeL || !m.kneeR) return;
  const s = Math.sin(phase), c = Math.cos(phase);
  const amp = run ? 0.92 : Math.min(0.6, 0.18 + sp * 0.085);
  const kSwing = run ? 1.15 : 0.62;   // salınım fazında diz bükülmesi
  const kStance = 0.16;               // duruş fazında hafif bükülme (enerji yayı)
  // bacaklar: kalça → diz → bilek (topuk vuruşu: ayak yukarı; parmak itmesi: ayak aşağı)
  for (const [side, sg] of [[m.legL, 1], [m.legR, -1]] as [THREE.Group, number][]) {
    const th = amp * s * sg;
    side.rotation.x = th;
    const knee = side === m.legL ? m.kneeL! : m.kneeR!;
    const foot = side === m.legL ? m.footL! : m.footR!;
    const swing = Math.max(0, -s * sg);            // bacak yerden kalkıp öne geçerken
    knee.rotation.x = kStance + kSwing * swing * (run ? 1.05 : 0.9) * (1 - 0.4 * Math.abs(th) / amp);
    foot.rotation.x = 0.3 * Math.max(0, s * sg) - 0.22 * swing;   // itme: parmak aşağı; öne alma: topuk
  }
  // kollar: bacaklara KARŞIT sallanır (denge), dirsek hafif bükük; koşuda 90° pompa
  const armA = run ? 0.95 : amp * 0.75;
  for (const [arm, elbow, sg] of [[m.armL, m.elbowL, -1], [m.armR, m.elbowR, 1]] as [THREE.Group, THREE.Group | undefined, number][]) {
    arm.rotation.x = armA * s * sg;
    if (elbow) elbow.rotation.x = -(run ? 1.5 + 0.35 * s * sg : 0.28);
  }
  // gövde: COM dikey salınımı (topuk vuruşunda en alçak), pelvis yanal kayma, koşuda öne eğim + havada kalma
  m.rig.position.y = -(run ? 0.05 : 0.018) * Math.abs(s) + (run ? Math.max(0, c) * 0.05 : 0);
  m.rig.rotation.z = s * (run ? 0.04 : 0.035);   // pelvis yan salınım (lateral displacement)
}
