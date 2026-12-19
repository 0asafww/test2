import * as THREE from 'three';
import { offset, urbanColors, type Building, type Color3, type Parcel } from './urbanparcels';
import type { PlanPoint } from './urbanlayout';
import type { RoadNet } from './roadnet';

export class UrbanBatch {
  private p: number[] = [];
  private c: number[] = [];
  private uv: number[] = [];
  private ix: number[] = [];
  face(pts: number[][], color: Color3, u = 1, v = 1, shift = 0, v0 = 0) {
    const base = this.p.length / 3;
    const cr = color[0], cg = color[1], cb = color[2];
    // Döngü + doğrudan push: nokta başına kapanış/yayılım (spread) yok — chunk kurulumu hızlı.
    for (let i = 0; i < pts.length; i++) {
      const q = pts[i];
      this.p.push(q[0], q[1], q[2]);
      this.c.push(cr, cg, cb);
      this.uv.push(shift + (i === 1 || i === 2 ? u : 0), v0 + (i >= 2 ? v : 0));
    }
    for (let i = 1; i < pts.length - 1; i++) this.ix.push(base, base + i, base + i + 1);
  }
  mesh(mat: THREE.Material) {
    if (!this.ix.length) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    geo.setIndex(this.ix);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, mat);
    m.matrixAutoUpdate = false;
    return m;
  }
}
const shade = (c: Color3, f: number): Color3 => [c[0] * f, c[1] * f, c[2] * f];

export function drawBuilding(b: Building, walls: UrbanBatch, trim: UrbanBatch, close: boolean) {
  const ca = Math.cos(b.ang), sa = Math.sin(b.ang);
  const pt = (x: number, y: number, z: number) => [b.x + x * ca + z * sa, b.y0 + y, b.z - x * sa + z * ca];
  const box = (w: number, d: number, lo: number, hi: number, batch: UrbanBatch, color: Color3, z0 = 0, roof = true) => {
    const h = w / 2, j = d / 2;
    const corners = [[-h, -j + z0], [h, -j + z0], [h, j + z0], [-h, j + z0]];
    for (let i = 0; i < 4; i++) {
      const [x, z] = corners[i], [X, Z] = corners[(i + 1) % 4];
      const width = i % 2 === 0 ? w : d;
      const grid = b.parcel.use === 'office' || b.parcel.use === 'hotel' ? 3.9 : b.parcel.use === 'warehouse' ? 7 : 3.25;
      batch.face([pt(X, lo, Z), pt(x, lo, z), pt(x, hi, z), pt(X, hi, Z)], color, width / grid, (hi - lo) / 3.3, (b.seed & 127) / 128, lo / 3.3);
    }
    if (roof) trim.face(corners.slice().reverse().map(([x, z]) => pt(x, hi, z)), shade(color, 0.55));
  };
  const h = b.h, w = b.w, d = b.d, c = b.color, use = b.parcel.use;
  const mid = b.roof === 'stepped' ? h * 0.76 : h;
  box(w, d, -3.7, mid, close ? walls : trim, c, 0, b.roof === 'stepped' || b.roof === 'flat' || !close);
  if (b.roof === 'stepped') box(w * 0.76, d * 0.77, mid - 0.04, h, close ? walls : trim, shade(c, 1.09));
  if (b.roof === 'gable' || b.roof === 'shed') {
    const rise = Math.min(w, d) * (b.roof === 'shed' ? 0.14 : 0.28), x = w / 2, z = d / 2;
    const roofCol: Color3 = b.roof === 'shed' ? [0.25, 0.31, 0.34] : [0.44 + (b.seed & 3) * 0.043, 0.20, 0.13];
    const A = pt(-x, h, -z), B = pt(x, h, -z), C = pt(x, h, z), D = pt(-x, h, z);
    if (b.roof === 'shed') {
      const E = pt(x, h + rise, z), F = pt(-x, h + rise, z);
      trim.face([F, E, B, A], roofCol); trim.face([D, C, E, F], shade(c, 0.7));
      trim.face([B, E, C], c); trim.face([D, F, A], c);
    } else {
      const E = pt(x, h + rise, 0), F = pt(-x, h + rise, 0);
      trim.face([F, E, B, A], roofCol); trim.face([D, C, E, F], shade(roofCol, 0.78));
      trim.face([B, E, C], c); trim.face([D, F, A], c);
    }
  }
  if (!close) return;
  const z = b.front * (d / 2 + 0.025);
  const windows = (w0: number, hi: number, zz: number) => {
    const lo = Math.max(4.0, hi - 5.2), rows = Math.max(1, Math.floor((hi - lo) / 3.35)), cols = Math.max(1, Math.round(w0 / 3.4));
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const cw = (w0 - 0.9) / cols - 0.5;
      if (cw < 0.55) continue;
      trim.face([pt(-w0 / 2 + 0.45 + k * (w0 / cols), lo + r * 3.35, zz), pt(-w0 / 2 + 0.45 + k * (w0 / cols) + cw, lo + r * 3.35, zz), pt(-w0 / 2 + 0.45 + k * (w0 / cols) + cw, lo + r * 3.35 + 1.95, zz), pt(-w0 / 2 + 0.45 + k * (w0 / cols), lo + r * 3.35 + 1.95, zz)], [0.09, 0.16, 0.20]);
    }
  };
  const panel = (lo: number, hi: number, x0: number, x1: number, color: Color3, zz = z) => {
    const pts = [pt(x0, lo, zz), pt(x1, lo, zz), pt(x1, hi, zz), pt(x0, hi, zz)];
    trim.face(b.front > 0 ? pts : pts.reverse(), color);
  };
  if (['retail', 'office', 'hotel', 'cafe', 'beach', 'school'].includes(use)) {
    const panes = Math.max(2, Math.round(w / 3));
    panel(0.1, Math.min(3.2, h * 0.85), -w / 2 + 0.15, w / 2 - 0.15, shade(c, 0.65));
    for (let i = 0; i < panes; i++) panel(0.45, Math.min(2.65, h * 0.73), -w / 2 + w * i / panes + 0.22, -w / 2 + w * (i + 1) / panes - 0.22, [0.09, 0.23, 0.29], z + b.front * 0.03);
    const cap: Color3 = use === 'cafe' || use === 'beach' ? [0.15, 0.47, 0.43] : shade(c, 1.15);
    box(w * 0.92, 1.4, Math.min(2.85, h * 0.82), Math.min(2.85, h * 0.82) + 0.27, trim, cap, b.front * (d / 2 + 0.52));
    windows(w, h, b.front * (d / 2 - 0.02));
  } else if (use === 'warehouse') {
    for (const x of [-w * 0.24, w * 0.24]) {
      panel(0.06, h * 0.61, x - w * 0.16, x + w * 0.16, [0.11, 0.18, 0.22]);
      for (let i = 1; i <= 3; i++) panel(i * h * 0.14, i * h * 0.14 + 0.06, x - w * 0.15, x + w * 0.15, [0.37, 0.41, 0.42], z + b.front * 0.01);
    }
  } else {
    // kapı + ön pencere çifti
    panel(0, 2.4, -0.6, 0.6, shade(c, 0.38));
    panel(0.75, 2.15, -w * 0.36, -w * 0.16, [0.1, 0.17, 0.21]);
    panel(0.75, 2.15, w * 0.16, w * 0.36, [0.1, 0.17, 0.21]);
    // kapı önü saçak
    box(1.9, 0.9, 2.4, 2.52, trim, shade(c, 0.9), b.front * (d / 2 + 0.55));
    if (b.roof === 'gable' || b.roof === 'shed') box(0.6, 0.6, h - 0.35, h + Math.min(w, d) * 0.3 + 0.9, trim, [0.4, 0.26, 0.2], -d * 0.24);
    // yan cephelerde pencereler
    for (const sx of [-1, 1]) for (let zz = -d / 2 + 1.6; zz < d / 2 - 1.6; zz += 2.7) {
      const x = sx * (w / 2 + 0.02);
      const pts = [pt(x, 0.95, zz), pt(x, 0.95, zz + 1.3), pt(x, 2.35, zz + 1.3), pt(x, 2.35, zz)];
      trim.face(sx > 0 ? pts : pts.reverse(), [0.11, 0.18, 0.22]);
    }
    if (use === 'apartment') for (let y = 3.3; y < h - 1.3; y += 3.3) {
      box(w * 0.57, 1.05, y, y + 0.22, trim, shade(c, 1.29), b.front * (d / 2 + 0.35));
      panel(y + 0.20, y + 0.74, -w * 0.285, w * 0.285, [0.26, 0.28, 0.31], b.front * (d / 2 + 0.87));
    }
    windows(w, h, b.front * (d / 2 - 0.02));
  }
}

export function drawParcel(p: Parcel, roads: RoadNet, batch: UrbanBatch, near: boolean) {
  const use = p.use;
  const quad = (points: PlanPoint[], color: Color3, lift = 0.055) => {
    const [a, b, c] = points;
    const ordered = (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x) > 0 ? points.slice().reverse() : points;
    batch.face(ordered.map((s) => [s.x, roads.groundAt(s.x, s.z) + lift, s.z]), color);
  };
  const local = (x: number, z: number) => offset(p.face, p.tangent, p.inward, x, z);
  const strip = (x: number, z: number, w: number, l: number, color: Color3, lift?: number) => quad([local(x - w / 2, z), local(x + w / 2, z), local(x + w / 2, z + l), local(x - w / 2, z + l)], color, lift);
  const civic = ['park', 'square', 'parking', 'green', 'court', 'access', 'school', 'beach', 'cafe', 'warehouse', 'hotel', 'cargo', 'tow', 'pizzeria', 'depot'].includes(use);
  if (!civic && !(near && use === 'house')) return;
  const c: Color3 = use === 'school' || use === 'house' ? [0.36, 0.51, 0.27] : use === 'warehouse' ? [0.38, 0.39, 0.38] : use === 'hotel' || use === 'cafe' ? urbanColors.square : urbanColors[use];
  const [a, b, r, l] = p.polygon;
  const step = (x: PlanPoint, y: PlanPoint, t: number) => ({ x: x.x + (y.x - x.x) * t, z: x.z + (y.z - x.z) * t });
  const n = near ? 4 : 2;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const at = (i: number, j: number) => step(step(a, b, i / n), step(l, r, i / n), j / n);
    quad([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], shade(c, 0.94 + ((i + j) % 3) * 0.05));
  }
  if (!near) return;
  if (['park', 'green', 'court', 'access', 'house'].includes(use)) {
    for (let v = 0; v < p.depth * (use === 'house' ? 0.29 : 0.75); v += 3.1) strip(0, v, use === 'access' ? 3.4 : 1.85, 3.12, [0.67, 0.57, 0.43], 0.15);
  } else if (use === 'parking' || use === 'warehouse') {
    for (let x = -p.frontage * 0.34; x < p.frontage * 0.36; x += 2.8) strip(x, p.depth * (use === 'warehouse' ? 0.055 : 0.39), 0.11, 4.7, [0.86, 0.86, 0.79], 0.17);
  } else if (use === 'school') {
    strip(0, p.depth * 0.63, p.frontage * 0.55, p.depth * 0.19, [0.30, 0.47, 0.48], 0.20);
    strip(0, p.depth * 0.63, 0.13, p.depth * 0.19, [0.9, 0.86, 0.73], 0.24);
  } else if (use === 'square') {
    for (const side of [-1, 1]) strip(p.frontage * 0.29 * side, p.depth * 0.16, 1.7, p.depth * 0.53, [0.39, 0.48, 0.30], 0.12);
  }
}
