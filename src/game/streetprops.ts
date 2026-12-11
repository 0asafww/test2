import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Sokak mobilyası: kit'te olmayan çöp kutusu, bank, hidrant, konteyner, çöp, kutu, gazete kutusu, bisiklet askısı.
 *  Lathe/Extrude(bevelli) ile modellenir, tek vertex-renkli geometriye birleştirilir (blok başına 1 çizim). */
type Part = { g: THREE.BufferGeometry; c: number };
const mat = (x = 0, y = 0, z = 0, ry = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));

function rbox(w: number, h: number, d: number, r = 0.03): THREE.BufferGeometry {
  const s = new THREE.Shape(); const hw = w / 2 - r, hd = d / 2 - r;
  s.moveTo(-hw, -hd); s.lineTo(hw, -hd); s.lineTo(hw, hd); s.lineTo(-hw, hd); s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.001, h - 2 * r), bevelEnabled: true, bevelThickness: r, bevelSize: r, bevelSegments: 2, curveSegments: 2 });
  g.rotateX(-Math.PI / 2); g.translate(0, r, 0); // y: 0..h
  return g;
}
const lathe = (pts: [number, number][], seg = 14) => new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

function finish(parts: Part[], m?: THREE.Matrix4): THREE.BufferGeometry {
  const gs = parts.map(({ g, c }) => {
    let q = g.index ? g.toNonIndexed() : g.clone();
    for (const k of Object.keys(q.attributes)) if (k !== 'position' && k !== 'normal') q.deleteAttribute(k);
    q.computeVertexNormals();
    const n = q.attributes.position.count, col = new Float32Array(n * 3), cc = new THREE.Color(c);
    for (let i = 0; i < n; i++) { col[i * 3] = cc.r; col[i * 3 + 1] = cc.g; col[i * 3 + 2] = cc.b; }
    q.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (m) q.applyMatrix4(m);
    return q;
  });
  return mergeGeometries(gs, false)!;
}
const at = (g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0) => g.applyMatrix4(mat(x, y, z, ry));

export type PropKind = 'bin' | 'bench' | 'hydrant' | 'dumpster' | 'crate' | 'news' | 'rack' | 'can' | 'paper' | 'bag' | 'awning' | 'ac' | 'balcony';
const cache = new Map<PropKind, THREE.BufferGeometry>();

function build(k: PropKind): THREE.BufferGeometry {
  const P: Part[] = [];
  switch (k) {
    case 'bin':
      P.push({ g: lathe([[0, 0], [0.26, 0], [0.29, 0.04], [0.33, 0.85], [0.35, 0.9], [0.3, 0.93], [0.1, 0.99], [0, 1.0]]), c: 0x2f4a3a });
      P.push({ g: lathe([[0.335, 0.5], [0.345, 0.5], [0.345, 0.56], [0.335, 0.56]]), c: 0x1b1f22 });
      break;
    case 'bench': {
      for (let i = 0; i < 4; i++) P.push({ g: at(rbox(1.7, 0.05, 0.1, 0.015), 0, 0.44, -0.2 + i * 0.13), c: 0x8a5a34 });
      for (let i = 0; i < 2; i++) P.push({ g: at(rbox(1.7, 0.1, 0.045, 0.012), 0, 0.72 + i * 0.14, -0.27), c: 0x8a5a34 });
      for (const sx of [-0.75, 0.75]) { P.push({ g: at(rbox(0.06, 0.45, 0.5, 0.01), sx, 0, 0), c: 0x24272b }); P.push({ g: at(rbox(0.06, 0.5, 0.05, 0.01), sx, 0.42, -0.27), c: 0x24272b }); }
      break; }
    case 'hydrant':
      P.push({ g: lathe([[0, 0], [0.16, 0], [0.16, 0.05], [0.12, 0.12], [0.11, 0.55], [0.15, 0.58], [0.15, 0.64], [0.1, 0.7], [0.04, 0.76], [0, 0.78]], 12), c: 0xc4222a });
      P.push({ g: at(lathe([[0, 0], [0.06, 0], [0.06, 0.2], [0.04, 0.22], [0, 0.22]], 8).rotateZ(Math.PI / 2), 0.08, 0.38, 0), c: 0x9aa0a6 });
      P.push({ g: at(lathe([[0, 0], [0.06, 0], [0.06, 0.2], [0.04, 0.22], [0, 0.22]], 8).rotateZ(-Math.PI / 2), -0.08, 0.38, 0), c: 0x9aa0a6 });
      break;
    case 'dumpster':
      P.push({ g: rbox(1.9, 1.15, 1.0, 0.04), c: 0x2d5a3d });
      P.push({ g: at(rbox(1.95, 0.08, 1.05, 0.03), 0, 1.12, 0), c: 0x1b2a22 });
      P.push({ g: at(rbox(0.12, 0.12, 1.02, 0.02), -0.8, 0.05, 0), c: 0x202428 }); P.push({ g: at(rbox(0.12, 0.12, 1.02, 0.02), 0.8, 0.05, 0), c: 0x202428 });
      break;
    case 'crate':
      P.push({ g: rbox(0.6, 0.45, 0.5, 0.02), c: 0xa88a5e }); P.push({ g: at(rbox(0.42, 0.35, 0.38, 0.02), 0.04, 0.45, 0.02), c: 0xb59869 });
      break;
    case 'news':
      P.push({ g: rbox(0.42, 0.95, 0.4, 0.03), c: 0x2a4f9a }); P.push({ g: at(rbox(0.34, 0.3, 0.02, 0.01), 0, 0.5, 0.2), c: 0xd8dde2 });
      P.push({ g: at(rbox(0.08, 0.05, 0.06, 0.01), 0.1, 0.35, 0.22), c: 0xc9ccd0 });
      break;
    case 'rack': {
      for (let i = 0; i < 3; i++) { const t = new THREE.TorusGeometry(0.3, 0.025, 6, 12, Math.PI); P.push({ g: at(t, i * 0.35 - 0.35, 0.3, 0), c: 0x9aa0a6 }); }
      break; }
    case 'can':
      P.push({ g: lathe([[0, 0], [0.03, 0], [0.033, 0.03], [0.033, 0.11], [0.028, 0.12], [0, 0.12]], 8).rotateZ(Math.PI / 2 - 0.1).translate(0, 0.035, 0), c: 0xb83a3a });
      break;
    case 'paper': {
      const s = new THREE.Shape(); s.moveTo(-0.1, -0.07); s.lineTo(0.1, -0.06); s.lineTo(0.09, 0.08); s.lineTo(-0.08, 0.07); s.closePath();
      P.push({ g: new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2).translate(0, 0.008, 0), c: 0xdadad2 });
      P.push({ g: new THREE.IcosahedronGeometry(0.06, 0).translate(0.22, 0.05, 0.05), c: 0xcfcfc6 });
      break; }
    case 'bag':
      P.push({ g: new THREE.SphereGeometry(0.22, 8, 6).scale(1, 0.85, 0.9).translate(0, 0.18, 0), c: 0x15181a });
      P.push({ g: new THREE.SphereGeometry(0.16, 7, 5).scale(1, 0.8, 1).translate(0.24, 0.12, 0.08), c: 0x232a30 });
      break;
    // ---- cephe detayı: tente, klima, balkon (her biri blok başına aynı mesh'e birleşir)
    case 'awning': {
      P.push({ g: at(rbox(2.6, 0.07, 1.15, 0.02).rotateX(0.22), 0, 3.05, 0.45), c: 0xa83232 });
      P.push({ g: at(rbox(2.6, 0.06, 0.08, 0.01), 0, 2.95, 1.02), c: 0x6e1f1f });
      for (const sx of [-1, 1]) P.push({ g: at(rbox(0.05, 0.72, 0.05, 0.005), sx * 1.16, 2.5, 0.08), c: 0x4a4a50 });
      break;
    }
    case 'ac': {
      P.push({ g: at(rbox(0.72, 0.46, 0.5, 0.03), 0, 0, 0), c: 0xbfc4c8 });
      for (let i = 0; i < 5; i++) P.push({ g: at(rbox(0.6, 0.02, 0.02, 0.004), 0, 0.08 + i * 0.075, 0.26), c: 0x3a4046 });
      P.push({ g: at(rbox(0.6, 0.06, 0.5, 0.01), 0, -0.05, 0), c: 0x555b60 });
      break;
    }
    case 'balcony': {
      P.push({ g: at(rbox(1.8, 0.09, 0.85, 0.015), 0, 0, 0.35), c: 0xd0c8ba });
      for (let i = -2; i <= 2; i++) P.push({ g: at(rbox(0.05, 0.75, 0.05, 0.008), i * 0.4, 0.09, 0.75), c: 0x5a6068 });
      P.push({ g: at(rbox(1.8, 0.05, 0.06, 0.008), 0, 0.84, 0.75), c: 0x777f88 });
      break;
    }
  }
  return finish(P);
}
export const propGeo = (k: PropKind) => { let g = cache.get(k); if (!g) { g = build(k); cache.set(k, g); } return g; };

export const propMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15 });

export interface PropPlace { k: PropKind; x: number; z: number; ry: number; s?: number; y?: number }
/** Bir bloğun tüm mobilyasını tek mesh olarak birleştirir. */
export function mergeProps(list: PropPlace[], cast = true): THREE.Mesh | null {
  if (!list.length) return null;
  const gs = list.map((p) => { const g = propGeo(p.k).clone(); const m = mat(p.x, p.y ?? 0, p.z, p.ry); if (p.s) m.scale(new THREE.Vector3(p.s, p.s, p.s)); g.applyMatrix4(m); return g; });
  const geo = mergeGeometries(gs, false); if (!geo) return null;
  const me = new THREE.Mesh(geo, propMaterial); me.castShadow = cast; me.receiveShadow = true; me.matrixAutoUpdate = false;
  return me;
}
