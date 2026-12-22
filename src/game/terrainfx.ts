import { FXU, INTERIOR_FRAG } from './shaderfx';
import * as THREE from 'three';

export function srgbToLinear(c: number) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export type Rgb = [number, number, number];

export function srgbHex(hex: number): Rgb {
  return [srgbToLinear(((hex >> 16) & 255) / 255), srgbToLinear(((hex >> 8) & 255) / 255), srgbToLinear((hex & 255) / 255)];
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.min(1, Math.max(0, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}

function lattice(ix: number, iz: number, seed: number) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iz | 0, 668265263) ^ Math.imul(seed | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function valueNoise(x: number, z: number, seed = 0) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = lattice(ix, iz, seed), b = lattice(ix + 1, iz, seed), c = lattice(ix, iz + 1, seed), d = lattice(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

export function fbm(x: number, z: number, seed = 0) {
  return (valueNoise(x, z, seed) * 0.5 + valueNoise(x * 2.03, z * 2.03, seed + 7) * 0.3 + valueNoise(x * 4.11, z * 4.11, seed + 19) * 0.2);
}

function periodic(u: number, v: number, cells: number, seed: number) {
  const x = u * cells, y = v * cells;
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const w = (n: number) => ((n % cells) + cells) % cells;
  const a = lattice(w(ix), w(iy), seed), b = lattice(w(ix + 1), w(iy), seed), c = lattice(w(ix), w(iy + 1), seed), d = lattice(w(ix + 1), w(iy + 1), seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

export function createNoiseTexture(size = 256) {
  const data = new Uint8Array(size * size * 4);
  const bases = [4, 8, 16, 32];
  const lo = [1, 1, 1, 1], hi = [0, 0, 0, 0];
  const raw = new Float32Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size, o = (y * size + x) * 4;
      for (let c = 0; c < 4; c++) {
        const b = bases[c];
        const val = periodic(u, v, b, c * 31 + 1) * 0.5 + periodic(u, v, b * 2, c * 31 + 2) * 0.3 + periodic(u, v, b * 4, c * 31 + 3) * 0.2;
        raw[o + c] = val;
        if (val < lo[c]) lo[c] = val;
        if (val > hi[c]) hi[c] = val;
      }
    }
  }
  for (let i = 0; i < raw.length; i += 4) {
    for (let c = 0; c < 4; c++) data[i + c] = Math.round(((raw[i + c] - lo[c]) / Math.max(1e-6, hi[c] - lo[c])) * 255);
  }
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

const DETAIL = `
{
  vec2 q = vWP.xz;
  float dv = length(vViewPosition);
  vec4 na = texture2D(uNoise, q * 0.0095);
  vec4 nb = texture2D(uNoise, q * 0.061 + 0.37);
  vec4 nc = texture2D(uNoise, q * 0.37 + 0.71);
  vec4 nd = texture2D(uNoise, q * 1.9 + 0.13);
  vec4 ne = texture2D(uNoise, q * 5.6 + 0.43);
  float nearK = 1.0 - smoothstep(18.0, 100.0, dv);
  float midK = 1.0 - smoothstep(70.0, 300.0, dv);
  float green = smoothstep(0.0, 0.08, diffuseColor.g - diffuseColor.r);
  // Gerçek çimen: geniş renk yamaları (toprak/çim geçişi) + orta ölçekli çayır damarı.
  float lum = 1.0 + (na.r - 0.5) * 0.20 + (nb.g - 0.5) * 0.30 * midK
    + ((nc.b - 0.5) * 0.30 + (nd.a - 0.5) * 0.24) * nearK
    + (ne.g - 0.5) * 0.30 * nearK * green;
  diffuseColor.rgb *= lum;
  vec3 tcG = texture2D(uGrass, q * 0.105).rgb;
  vec3 tcD = texture2D(uDirt, q * 0.125).rgb;
  vec3 tc = mix(tcD, tcG, green);
  float tl = dot(tc, vec3(0.333));
  float tMid = 1.0 - smoothstep(45.0, 260.0, dv);
  diffuseColor.rgb *= mix(1.0, mix(0.62, 1.55, smoothstep(0.10, 0.48, tl)), tMid);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * tc * 2.1, 0.42 * tMid);
  // Çim yaprağı damarları: ince, uzun, rüzgâr yönünde hafif çizgiler.
  float blade = smoothstep(0.58, 0.86, ne.b) * green * nearK;
  diffuseColor.rgb *= 1.0 + (blade - 0.3) * 0.32;
  // Koyu kök gölgeleri: çim dibinde hafif koyulaşma (ambient occlusion hissi).
  float root = smoothstep(0.55, 0.82, nd.r) * green * nearK;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.78, 0.88, 0.74), root * 0.32);
  // Taze çim adacıkları (yonca): doygun yeşil parlamalar.
  float clover = smoothstep(0.68, 0.90, nb.r) * green * nearK;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 1.18, 0.68), clover * 0.60);
  // Kurak/sarı alanlar: yumuşak, doğal geçiş (aşırı sarı değil, hafif altın).
  float dry = smoothstep(0.60, 0.84, na.g) * green;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.18, 1.06, 0.70), dry * 0.38 * midK);
  // Uzakta çim soluk ve hafif kahverengiye kayar (atmosferik perspektif).
  float farFade = smoothstep(60.0, 320.0, dv);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.85, 0.88, 0.78), farFade * 0.45);
  // Hafif nem/ıslaklık: yakın planda çim parlaklığı.
  diffuseColor.rgb *= 1.0 + (1.0 - farFade) * 0.05;
  // Eğim tabanlı kaya geçişi: dik yamaçlar çıplak kayaya döner; çim alanları
  // yalnız eğim arttıkça kaya rengine karışır (çimen duvarı oluşmaz).
  float slope = 1.0 - clamp(vWN.y, 0.0, 1.0);
  float rock = smoothstep(0.26, 0.58, slope) * (0.62 + 0.38 * smoothstep(0.3, 0.72, na.b));
  vec3 rockCol = vec3(0.225, 0.22, 0.205) * (0.78 + na.r * 0.55);
  diffuseColor.rgb = mix(diffuseColor.rgb, rockCol, rock * 0.74 * (0.75 + 0.25 * green));
  // Kaya çatlakları ve taş yamaları (yakın planda, yalnız kayada).
  float crack = smoothstep(0.54, 0.86, nc.r) * rock * nearK;
  diffuseColor.rgb *= 1.0 - crack * 0.3;
  // Kuru ot ve toprak lekeleri: çim alanlarında seyrek, doğal renk geçişi.
  float soil = smoothstep(0.63, 0.88, nd.b) * green * midK;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.62, 0.46) + vec3(0.02, 0.014, 0.006), soil * 0.26);
}
`;

let shared: THREE.DataTexture | null = null;
export function sharedNoise() {
  if (!shared) shared = createNoiseTexture(256);
  return shared;
}

const WALL = `
float wRough = 1.0;
{
  float dv = length(vViewPosition);
  float nearK = 1.0 - smoothstep(10.0, 60.0, dv);
  float midK = 1.0 - smoothstep(40.0, 220.0, dv);
  vec4 na = texture2D(uNoise, vWP.xz * 0.021 + vec2(vWP.y * 0.013, 0.17));
  vec4 nb = texture2D(uNoise, vec2((vWP.x + vWP.z) * 0.9, vWP.y * 0.07) + 0.31);
  vec4 nc = texture2D(uNoise, vec2(vWP.x + vWP.z, vWP.y) * 1.7 + 0.57);
  float streak = smoothstep(0.55, 0.9, nb.g) * smoothstep(0.35, 0.75, na.r);
  float lum = 1.0 + (na.b - 0.5) * 0.24 * midK + (nc.a - 0.5) * 0.2 * nearK;
  diffuseColor.rgb *= lum * (1.0 - streak * 0.2 * midK);
  wRough = 0.85 + 0.3 * nc.r;
}
`;

const WP_VERT = `
#ifdef USE_INSTANCING
vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
#else
vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
`;

export function patchWall(mat: THREE.MeshStandardMaterial) {
  const noise = sharedNoise();
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = { value: noise };
    sh.uniforms.uFx = FXU.uFx;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + WP_VERT);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nuniform sampler2D uNoise;\nuniform float uFx;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + WALL)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + INTERIOR_FRAG)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor * wRough, 0.04, 1.0);');
  };
  mat.customProgramCacheKey = () => 'wallfx2';
}

export function patchTerrain(mat: THREE.MeshStandardMaterial, noise: THREE.Texture, grass?: THREE.Texture | null, dirt?: THREE.Texture | null) {
  const fallback = new THREE.DataTexture(new Uint8Array([150, 150, 150, 255]), 1, 1, THREE.RGBAFormat);
  fallback.needsUpdate = true;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNoise = { value: noise };
    sh.uniforms.uGrass = { value: grass ?? fallback };
    sh.uniforms.uDirt = { value: dirt ?? fallback };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvWN = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz);')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vWN;\nuniform sampler2D uNoise;\nuniform sampler2D uGrass;\nuniform sampler2D uDirt;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + DETAIL);
  };
  mat.customProgramCacheKey = () => 'terrainfx4';
}
