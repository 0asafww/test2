// Satılık evler: şehir planının 'forsale' parsellerine kurulan gerçek evler.
// Dış görünüş (duvar, çatı, kapı, çit, bahçe, tabela) HOUSES paleti ve stiliyle
// üretilir; oyuncu kapıdan içeri girer (iç mekân: Venues 'home'), aynı kapıdan
// sokağa çıkar. Satın alma tabelayı ve harita işaretini değiştirir.
import * as THREE from 'three';
import type { Game } from './Game';
import { HOUSES, houseSites, type HouseSite, type HouseStyle } from './housing';
import { styleOf } from './districtstyle';
import { cloneTex, getPbrPack } from './pbrtex';

type C3 = [number, number, number];
const lin = (css: string, k = 1): C3 => { const c = new THREE.Color(css); return [c.r * k, c.g * k, c.b * k]; };
const mix = (a: readonly number[], b: readonly number[], t: number): C3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const shade = (a: readonly number[], k: number): C3 => [a[0] * k, a[1] * k, a[2] * k];

/** Ev çatısı rengi (stil): modern/cati membran, sahil kiremit, sanayi sac. */
const ROOF: Record<HouseStyle, number> = { modern: 0x2a2d31, cati: 0x34383d, sahil: 0x9a4a30, bahce: 0x5a3a2c, klasik: 0x3c3430, endustriyel: 0x4a5158 };
const GLASS: C3 = [0.05, 0.09, 0.12];
const HEDGE: C3 = [0.14, 0.28, 0.12];

/** Tek malzemeli, renkleri köşeye pişmiş geometri tamponu (ev başına tek çizim). */
class Geo {
  p: number[] = []; n: number[] = []; c: number[] = [];
  tri(a: number[], b: number[], c: number[], col: readonly number[]) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const q of [a, b, c]) { this.p.push(q[0], q[1], q[2]); this.n.push(nx, ny, nz); this.c.push(col[0], col[1], col[2]); }
  }
  quad(a: number[], b: number[], c: number[], d: number[], col: readonly number[]) { this.tri(a, b, c, col); this.tri(a, c, d, col); }
  box(w: number, h: number, d: number, x: number, y: number, z: number, col: readonly number[]) {
    const x0 = x - w / 2, x1 = x + w / 2, y0 = y - h / 2, y1 = y + h / 2, z0 = z - d / 2, z1 = z + d / 2;
    this.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x1, y0, z1], [x1, y0, z0], col);
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], col);
    this.quad([x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [x1, y0, z0], col);
    this.quad([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], col);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], col);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere();
    return g;
  }
}

/** Ev çizimi: yerel z içeri (parselin arkası), -z sokak; x = parsel genişliği. */
function emitHouse(g: Geo, s: HouseSite) {
  const pal = HOUSES[s.i].palette;
  const wall = lin(pal.wall), accent = lin(pal.accent), floorC = lin(pal.floor);
  const trim = mix(wall, [0.93, 0.92, 0.89], 0.62);
  const dark = shade(wall, 0.62);
  const roofC = lin('#' + ROOF[s.style].toString(16).padStart(6, '0'));
  const pathC = mix(floorC, [0.62, 0.6, 0.54], 0.55);
  const w = s.w, d = s.d, H = s.floors * 3.05;
  const fz = s.frontZ, z1 = fz + d, zc = fz + d / 2;

  // ---- kaide (eğimde taban açıkta kalmasın) ve gövde
  g.box(w + 0.4, 2.2, d + 0.4, 0, -1.0, zc, dark);
  g.box(w, H, d, 0, H / 2, zc, wall);
  g.box(w + 0.12, 0.38, d + 0.12, 0, 0.19, zc, trim);
  g.box(w + 0.2, 0.22, d + 0.2, 0, H - 0.1, zc, trim);
  for (const sx of [-1, 1]) for (const sz of [fz, z1]) g.box(0.24, H, 0.24, sx * (w / 2), H / 2, sz, trim);

  // ---- dış kapı: söve, kanat, tokmak, basamak, sundurma
  for (const sx of [-1, 1]) g.box(0.16, 2.3, 0.16, sx * 0.74, 1.15, fz - 0.02, trim);
  g.box(1.64, 0.18, 0.2, 0, 2.3, fz - 0.02, trim);
  g.box(1.28, 2.16, 1.0, 0, 1.08, fz - 0.04, accent);
  g.box(0.09, 0.09, 0.1, 0.42, 1.06, fz - 0.12, trim);
  g.box(1.95, 0.14, 0.7, 0, 0.07, fz - 0.45, pathC);
  g.box(2.7, 0.14, 1.3, 0, 2.55, fz - 0.6, roofC);
  for (const sx of [-1, 1]) g.box(0.12, 2.5, 0.12, sx * 1.22, 1.25, fz - 1.12, trim);

  const garage = (s.style === 'modern' || s.style === 'cati' || s.style === 'endustriyel' || s.style === 'bahce') && w >= 9.2;
  // ---- pencereler: ön (her kat), yanlar ve arka
  for (let fl = 0; fl < s.floors; fl++) {
    const y = fl * 3.05 + 1.62;
    for (const sx of [-1, 1]) {
      const wx = sx * w * 0.3;
      if (garage && fl === 0 && sx > 0) {
        const gy0 = 0.08, gh = 2.16, gw = 2.5;
        g.box(gw + 0.24, gh + 0.24, 0.1, wx, gy0 + gh / 2 + 0.04, fz - 0.02, trim);
        g.box(gw, gh, 0.12, wx, gy0 + gh / 2, fz - 0.06, shade(accent, 0.62));
        for (let k = 1; k < 5; k++) g.box(gw - 0.1, 0.05, 0.14, wx, gy0 + (gh * k) / 5, fz - 0.08, shade(accent, 0.42));
        g.box(0.12, gh, 0.14, wx, gy0 + gh / 2, fz - 0.08, trim);
        g.box(gw + 0.3, 0.1, 0.9, wx, 2.46, fz - 0.42, roofC);
        continue;
      }
      g.box(1.26, 1.3, 0.09, wx, y, fz - 0.03, GLASS);
      g.box(1.5, 0.12, 0.14, wx, y + 0.74, fz - 0.04, trim);
      g.box(1.5, 0.12, 0.14, wx, y - 0.74, fz - 0.04, trim);
      g.box(0.08, 1.4, 0.14, wx, y, fz - 0.05, trim);
      g.box(0.06, 1.3, 0.1, wx - 0.32, y, fz - 0.06, trim);
      g.box(0.06, 1.3, 0.1, wx + 0.32, y, fz - 0.06, trim);
      g.box(1.3, 0.06, 0.1, wx, y + 0.16, fz - 0.06, trim);
    }
    // yan cephe
    const zs = d >= 9.4 ? [zc - d * 0.24, zc + d * 0.24] : [zc];
    for (const sx of [-1, 1]) for (const wz of zs) {
      g.box(0.09, 1.3, 1.26, sx * (w / 2 + 0.03), y, wz, GLASS);
      g.box(0.14, 0.12, 1.5, sx * (w / 2 + 0.04), y + 0.74, wz, trim);
      g.box(0.14, 0.12, 1.5, sx * (w / 2 + 0.04), y - 0.74, wz, trim);
    }
    // arka cephe
    g.box(1.26, 1.3, 0.09, 0, y, z1 + 0.03, GLASS);
    g.box(1.5, 0.12, 0.14, 0, y + 0.74, z1 + 0.04, trim);
    g.box(1.5, 0.12, 0.14, 0, y - 0.74, z1 + 0.04, trim);
  }

  // ---- çatı: stile göre (düz/teras, beşik, kırma, testere dişi)
  const eaveY = H + 0.02;
  if (s.style === 'modern' || s.style === 'cati') {
    g.box(w + 0.5, 0.3, d + 0.5, 0, H + 0.15, zc, roofC);
    const ph = s.style === 'cati' ? 1.05 : 0.5;
    for (const sx of [-1, 1]) g.box(0.2, ph, d + 0.5, sx * (w / 2 + 0.15), H + 0.3 + ph / 2, zc, trim);
    for (const sz of [fz - 0.25, z1 + 0.25]) g.box(w + 0.5, ph, 0.2, 0, H + 0.3 + ph / 2, sz, trim);
    if (s.style === 'cati') {
      // çatı terası: korkuluk + pergola
      for (const sx of [-1, 1]) for (let k = 1; k < 6; k++) g.box(0.07, 0.9, 0.07, sx * (w / 2 - 0.3), H + 1.3, fz + (d * k) / 6, trim);
      for (const sz of [fz + 0.5, z1 - 0.5]) g.box(w - 0.5, 0.08, 0.08, 0, H + 1.75, sz, trim);
      for (const [px, pz] of [[-w * 0.36, zc - 0.4], [-w * 0.36, zc + 0.4], [w * 0.04, zc - 0.4], [w * 0.04, zc + 0.4]]) g.box(0.1, 2.1, 0.1, px, H + 1.6, pz, trim);
      g.box(w * 0.48, 0.09, 0.9, -w * 0.16, H + 2.7, zc, roofC);
    } else {
      // çatı ekipmanı: klima + baca
      g.box(1.2, 0.8, 0.9, -w * 0.24, H + 0.7, zc + d * 0.2, trim);
      g.box(0.6, 1.2, 0.6, w * 0.26, H + 0.9, zc - d * 0.15, dark);
    }
  } else if (s.style === 'endustriyel') {
    // tek eğimli sac çatı (önden arkaya yükselir)
    const lo = H + 0.08, hi = H + Math.min(1.3, d * 0.16), ex = w / 2 + 0.35, zf = fz - 0.35, zb = z1 + 0.35;
    g.quad([-ex, lo, zf], [ex, lo, zf], [ex, hi, zb], [-ex, hi, zb], roofC);
    for (const sx of [-1, 1]) g.tri([sx * ex, H, zf], [sx * ex, H, zb], [sx * ex, hi, zb], shade(wall, 0.8));
    g.box(w + 0.5, 0.16, 0.2, 0, lo, zf, trim);
    g.box(w + 0.5, 0.16, 0.2, 0, hi, zb, trim);
    g.box(0.8, 1.1, 0.8, -w * 0.22, hi + 0.6, zc + d * 0.1, trim);
  } else {
    // eğimli çatı: klasik kırma, sahil/bahce beşik
    const hip = s.style === 'klasik';
    const along = w >= d;
    const span = along ? d : w, len = along ? w : d;
    const ov = 0.4, rise = span * (hip ? 0.33 : 0.36), hs = span / 2 + ov, hl = len / 2 + ov;
    const rl = hip ? Math.max(0, hl * 0.34) : hl;
    const A = (u: number, y: number, v: number): number[] => (along ? [u, y, zc + v] : [v, y, zc + u]);
    const y0 = eaveY, y1 = eaveY + rise;
    g.quad(A(-hl, y0, -hs), A(hl, y0, -hs), A(rl, y1, 0), A(-rl, y1, 0), roofC);
    g.quad(A(-hl, y0, hs), A(hl, y0, hs), A(rl, y1, 0), A(-rl, y1, 0), roofC);
    g.tri(A(-hl, y0, -hs), A(-hl, y0, hs), A(-rl, y1, 0), trim);
    g.tri(A(hl, y0, -hs), A(hl, y0, hs), A(rl, y1, 0), trim);
    g.box(along ? len + ov * 2 : span + ov * 2, 0.14, along ? span + ov * 2 : len + ov * 2, 0, eaveY - 0.05, zc, trim);
    g.box(0.6, hip ? 1.8 : 1.5, 0.6, -w * 0.22, H + rise * 0.75, zc - d * 0.16, shade(wall, 0.7));
  }

  // ---- veranda korkuluğu, duvar lambaları, oluk ve yağmur borusu
  for (const sx of [-1, 1]) {
    for (const pz of [fz - 0.32, fz - 0.72, fz - 1.1]) g.box(0.07, 0.95, 0.07, sx * 1.28, 0.56, pz, trim);
    g.box(0.09, 0.07, 0.92, sx * 1.28, 1.02, fz - 0.71, trim);
    g.box(0.09, 0.05, 0.86, sx * 1.28, 0.62, fz - 0.71, trim);
    g.box(0.14, 0.24, 0.12, sx * (w / 2 - 0.3), 2.15, fz - 0.1, shade(wall, 0.35));
    g.box(0.1, 0.16, 0.08, sx * (w / 2 - 0.3), 2.15, fz - 0.17, mix(trim, [1.0, 0.86, 0.56], 0.7));
    g.box(0.11, H + 0.1, 0.1, sx * (w / 2 + 0.03), (H + 0.1) / 2, fz - 0.08, shade(trim, 0.78));
    g.box(0.11, 0.11, d + 0.44, sx * (w / 2 + 0.03), eaveY + 0.12, zc, shade(trim, 0.78));
  }
  // ---- çit: önde kapı boşluğu, yanlar ve arka — türü ve boyu semt kimliğinden
  const fst = styleOf(s.districtKind);
  const gz = 0.38, fw = 0.34, fh = fst.fenceH;
  const leaf = s.plotW / 2 - 1.15;
  const fenceC: C3 = fst.fence === 'hedge' ? HEDGE
    : fst.fence === 'wall' ? mix(trim, [0.62, 0.6, 0.55], 0.55)
    : fst.fence === 'metal' ? [0.36, 0.39, 0.42]
    : mix(trim, [0.74, 0.6, 0.4], 0.62);
  for (const sx of [-1, 1]) {
    g.box(leaf, fh, fw, sx * (1.15 + leaf / 2), fh / 2, gz, fenceC);
    g.box(fw, fh, s.backZ - gz, sx * (s.plotW / 2), fh / 2, (gz + s.backZ) / 2, fenceC);
    g.box(0.26, fh + 0.2, 0.26, sx * 1.15, (fh + 0.2) / 2, gz, trim);
    g.box(0.34, 0.12, 0.34, sx * 1.15, fh + 0.26, gz, trim);
  }
  g.box(s.plotW + fw, fh, fw, 0, fh / 2, s.backZ, fenceC);

  // ---- bahçe: patika, çalılar, posta kutusu, tabela direği
  g.box(1.45, 0.1, fz - gz - 0.4, 0, 0.05, (gz + 0.4 + fz - 0.7) / 2, pathC);
  for (const sx of [-1, 1]) {
    g.box(0.9, 0.55, 0.9, sx * (s.plotW / 2 - 0.95), 0.28, fz - 2.6, HEDGE);
    g.box(0.8, 0.45, 0.8, sx * (w / 2 + 0.95), 0.23, z1 + 1.05, HEDGE);
  }
  g.box(0.8, 0.35, 0.8, 0, 0.18, z1 + 1.3, mix(accent, HEDGE, 0.35));
  g.box(0.09, 1.0, 0.09, 1.95, 0.5, gz + 0.42, trim);
  g.box(0.24, 0.2, 0.42, 1.95, 1.02, gz + 0.42, accent);
  g.box(0.1, 1.2, 0.1, s.plotW / 2 - 1.3, 0.6, 0.75, trim);
}

export class Houses {
  readonly group = new THREE.Group();
  private signs: { mesh: THREE.Mesh; i: number }[] = [];
  private geos: THREE.BufferGeometry[] = [];
  private saleMat: THREE.MeshBasicMaterial;
  private ownedMat: THREE.MeshBasicMaterial;
  private mat: THREE.MeshStandardMaterial;
  private signGeo = new THREE.PlaneGeometry(1.5, 0.75);

  constructor(private g: Game) {
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.03, side: THREE.DoubleSide });
    const pk = getPbrPack();
    const plC = cloneTex(pk?.sets.plaster.color ?? null, 1), brC = cloneTex(pk?.sets.bricks.color ?? null, 1), plR = cloneTex(pk?.sets.plaster.rough ?? null, 1);
    if (plC && brC && plR) {
      this.mat.roughness = 1;
      this.mat.onBeforeCompile = (sh) => {
        sh.uniforms.uPlC = { value: plC };
        sh.uniforms.uBrC = { value: brC };
        sh.uniforms.uPlR = { value: plR };
        sh.vertexShader = sh.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vHouseW;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHouseW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        sh.fragmentShader = sh.fragmentShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vHouseW;\nuniform sampler2D uPlC;\nuniform sampler2D uBrC;\nuniform sampler2D uPlR;')
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec3 hp = texture2D(uPlC, vec2((vHouseW.x + vHouseW.z) * 0.21, vHouseW.y * 0.21)).rgb;
            vec3 hb = texture2D(uBrC, vec2((vHouseW.x - vHouseW.z) * 0.19 + vHouseW.y * 0.07, vHouseW.y * 0.19 + (vHouseW.x + vHouseW.z) * 0.12)).rgb;
            vec3 ht = mix(hp, hb, 0.18);
            diffuseColor.rgb *= mix(0.62, 1.56, dot(ht, vec3(0.333)));`)
          .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
            roughnessFactor = clamp(roughnessFactor * mix(0.82, 1.12, texture2D(uPlR, vec2((vHouseW.x + vHouseW.z) * 0.21, vHouseW.y * 0.21)).r), 0.05, 1.0);`);
      };
      this.mat.customProgramCacheKey = () => 'housepbr1';
    }
    this.saleMat = this.signMat('SATILIK', '#0e3a24', '#8effc0', '#20c470');
    this.ownedMat = this.signMat('SİZİN EVİN', '#3e2206', '#ffe2a0', '#ffb340');
    for (const s of houseSites()) this.build(s);
    g.scene.add(this.group);
  }

  /** Tabela dokusu (satılık / sizin evin): iki ortak malzeme, ev başına doku yok. */
  private signMat(title: string, bg: string, fg: string, frame: string) {
    const c = document.createElement('canvas'); c.width = 256; c.height = 128;
    const x = c.getContext('2d')!;
    x.fillStyle = bg; x.fillRect(0, 0, 256, 128);
    x.strokeStyle = frame; x.lineWidth = 10; x.strokeRect(5, 5, 246, 118);
    x.fillStyle = fg; x.font = 'bold 44px system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(title, 128, 68);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: t, toneMapped: false, side: THREE.DoubleSide });
  }

  /** Yerel noktanın dünya karşılığı (evin çerçevesi). */
  private P(s: HouseSite, lx: number, lz: number): [number, number] { return [s.x + lx * s.ca + lz * s.sa, s.z - lx * s.sa + lz * s.ca]; }

  /** Yerel dikdörtgenin döndürülmüş çarpışma kutusu (görsel gövdeyle aynı yön). */
  private colLocal(s: HouseSite, lx: number, lz: number, w: number, d: number, h: number) {
    const [x, z] = this.P(s, lx, lz);
    const hx = Math.abs((w / 2) * s.ca) + Math.abs((d / 2) * s.sa) + 0.06;
    const hz = Math.abs((w / 2) * s.sa) + Math.abs((d / 2) * s.ca) + 0.06;
    this.g.col.addBox({ minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz, h: s.y0 + h, rotation: { x, z, c: s.ca, s: s.sa, w: w / 2, d: d / 2, base: s.y0 } });
  }

  private build(s: HouseSite) {
    const gb = new Geo();
    emitHouse(gb, s);
    const geo = gb.build();
    this.geos.push(geo);
    const mesh = new THREE.Mesh(geo, this.mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    const grp = new THREE.Group();
    grp.position.set(s.x, s.y0, s.z); grp.rotation.y = s.yaw;
    grp.add(mesh);
    // ---- tabela: kapı önünde, sokağa bakar (yerel -z)
    const sign = new THREE.Mesh(this.signGeo, this.g.ownedHouse === s.i ? this.ownedMat : this.saleMat);
    sign.position.set(s.plotW / 2 - 1.3, 1.5, 0.7); sign.rotation.y = Math.PI;
    grp.add(sign);
    this.signs.push({ mesh: sign, i: s.i });
    grp.matrixAutoUpdate = false; grp.updateMatrix();
    this.group.add(grp);
    // ---- çarpışma: gövde ve çit (kapı boşluğu açık kalır)
    const H = s.floors * 3.05;
    this.colLocal(s, 0, s.frontZ + s.d / 2, s.w + 0.2, s.d + 0.2, H + 0.6);
    const leaf = s.plotW / 2 - 1.15, gz = 0.38, fh = styleOf(s.districtKind).fenceH + 0.15;
    for (const sx of [-1, 1]) {
      this.colLocal(s, sx * (1.15 + leaf / 2), gz, leaf, 0.34, fh);
      this.colLocal(s, sx * (s.plotW / 2), (gz + s.backZ) / 2, 0.34, s.backZ - gz, fh);
    }
    this.colLocal(s, 0, s.backZ, s.plotW + 0.34, 0.34, fh);
  }

  /** Satın alma / kayıt: kapıdaki tabela SATILIK ↔ SİZİN EVİN olur. */
  refresh() {
    for (const sg of this.signs) sg.mesh.material = this.g.ownedHouse === sg.i ? this.ownedMat : this.saleMat;
  }

  dispose() {
    this.g.scene.remove(this.group);
    for (const g of this.geos) g.dispose();
    for (const m of [this.mat, this.saleMat, this.ownedMat]) { m.map?.dispose(); m.dispose(); }
    this.signGeo.dispose();
    this.geos.length = 0; this.signs.length = 0;
  }
}
