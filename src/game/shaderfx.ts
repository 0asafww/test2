import * as THREE from 'three';

export const FXU = {
  uFx: { value: 0 },
  uFxT: { value: 0 },
  uFxDay: { value: 1 },
  uFxSun: { value: new THREE.Vector3(0, 1, 0) },
};

const VEG_VERT = `
float lw = clamp((color.g - color.r * 0.75) * 3.2, 0.0, 1.0) * uFx * 0.5;
float ph = uFxT * 1.6 + position.x * 0.31 + position.z * 0.23;
transformed.x += (sin(ph) * 0.5 + sin(ph * 2.3 + position.y) * 0.25) * 0.09 * lw;
transformed.z += cos(ph * 0.9 + position.y * 0.4) * 0.06 * lw;
transformed.y += sin(ph * 1.7) * 0.012 * lw;
`;

const VEG_FRAG = `
{
  float leaf = clamp((vColor.g - vColor.r * 0.75) * 3.2, 0.0, 1.0);
  vec3 Lv = normalize((viewMatrix * vec4(uFxSun, 0.0)).xyz);
  float al = max(dot(-normalize(vViewPosition), Lv), 0.0);
  totalEmissiveRadiance += diffuseColor.rgb * pow(al, 3.0) * leaf * 0.35 * min(uFx, 2.0) * uFxDay;
  float vari = fract(sin(dot(floor(vWPv.xz * 0.5), vec2(12.9898, 78.233))) * 43758.5453);
  diffuseColor.rgb *= 1.0 + (vari - 0.5) * 0.12 * leaf * min(uFx, 1.0);
}
`;

export function patchVeg(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFx = FXU.uFx;
    sh.uniforms.uFxT = FXU.uFxT;
    sh.uniforms.uFxDay = FXU.uFxDay;
    sh.uniforms.uFxSun = FXU.uFxSun;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFx;\nuniform float uFxT;\nvarying vec3 vWPv;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VEG_VERT + '\nvWPv = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFx;\nuniform float uFxDay;\nuniform vec3 uFxSun;\nvarying vec3 vWPv;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + VEG_FRAG);
  };
  mat.customProgramCacheKey = () => 'vegfx1';
}

export const INTERIOR_FRAG = `
{
  float cw = 2.6;
  float ch = 3.2;
  float along = vWP.x + vWP.z;
  vec2 cell = vec2(floor(along / cw), floor(vWP.y / ch));
  float h1 = fract(sin(dot(cell, vec2(127.1, 311.7))) * 43758.5453);
  float h2 = fract(sin(dot(cell, vec2(269.5, 183.3))) * 43758.5453);
  vec2 f = vec2(fract(along / cw), fract(vWP.y / ch));
  vec3 vdir = normalize(cameraPosition - vWP);
  vec2 par = vec2((vdir.x + vdir.z) * 0.35, vdir.y * 0.6);
  vec2 q = f - 0.5 + par * 0.45;
  float back = 1.0 - smoothstep(0.1, 0.55, max(abs(q.x), abs(q.y)));
  float floorG = smoothstep(0.0, 0.5, 0.5 - q.y);
  vec3 warm = mix(vec3(1.0, 0.72, 0.4), vec3(1.0, 0.9, 0.7), h2);
  vec3 cool = vec3(0.62, 0.78, 1.0);
  vec3 tint = mix(warm, cool, step(0.82, h1));
  float lvl = mix(0.35, 1.0, step(0.22, h1));
  float shade = 0.55 + 0.45 * back + 0.18 * floorG;
  float mixK = clamp(uFx, 0.0, 1.0);
  totalEmissiveRadiance *= mix(vec3(1.0), tint * lvl * shade * 1.15, mixK);
}
`;

const BODY_COLOR = `
{
  float nearK = 1.0 - smoothstep(4.0, 18.0, length(vViewPosition));
  float weave = 0.5 + 0.5 * sin(vWPb.y * 220.0) * sin((vWPb.x + vWPb.z) * 220.0);
  diffuseColor.rgb *= 1.0 + (weave - 0.5) * 0.09 * min(uFx, 1.0) * nearK;
}
`;

const BODY_EMIT = `
{
  vec3 Nb = normalize(vNormal);
  float fr = pow(1.0 - max(dot(Nb, normalize(vViewPosition)), 0.0), 3.0);
  totalEmissiveRadiance += diffuseColor.rgb * fr * 0.22 * min(uFx, 2.0) * uFxDay;
}
`;

export function patchBody(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uFx = FXU.uFx;
    sh.uniforms.uFxDay = FXU.uFxDay;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPb;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPb = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uFx;\nuniform float uFxDay;\nvarying vec3 vWPb;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + BODY_COLOR)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + BODY_EMIT);
  };
  mat.customProgramCacheKey = () => 'bodyfx1';
}
