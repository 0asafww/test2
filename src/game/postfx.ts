// Post-process geçişleri. Yalnız masaüstünde, HalfFloat hedef desteklendiğinde kurulur
// (bkz. Game.composerOk); telefonda doğrudan çizim yapılır.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';

const QUAD_VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }';

/** Işın örnekleme adımı. 48 → 24: yarı yarıya doku okuması, görünüm aynı. */
const STEPS = 24;

/**
 * Işık huzmeleri (godrays), yarım çözünürlükte.
 *
 * Huzme yönünde ışın izleme piksel başına çok sayıda doku okuması yapar; tam
 * çözünürlükte yüksek ayarın en pahalı geçişiydi. Etki zaten yumuşak ve toplamalı
 * olduğu için ışınlar yarım çözünürlüklü bir hedefe yazılır, sonra tam çözünürlüklü
 * kareye eklenir: dörtte bir piksel, yarısı kadar örnek, fark edilir kayıp yok.
 */
export class GodraysPass extends Pass {
  readonly rayUniforms = {
    tDiffuse: { value: null as THREE.Texture | null },
    lightPos: { value: new THREE.Vector2(0.5, 0.5) },
    density: { value: 0.9 },
    weight: { value: 0.25 },
    decay: { value: 0.96 },
    samples: { value: STEPS },
  };
  private rt: THREE.WebGLRenderTarget;
  private rayMat: THREE.ShaderMaterial;
  private compMat: THREE.ShaderMaterial;
  private quad: FullScreenQuad;
  /** Işın hedefinin tam çözünürlüğe oranı. */
  private scale: number;

  constructor(scale = 0.4) {
    super();
    this.scale = scale;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, stencilBuffer: false });
    this.rt.texture.minFilter = THREE.LinearFilter;
    this.rt.texture.magFilter = THREE.LinearFilter;
    this.rt.texture.generateMipmaps = false;
    this.rayMat = new THREE.ShaderMaterial({
      uniforms: this.rayUniforms,
      vertexShader: QUAD_VERT,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tDiffuse; uniform vec2 lightPos;
        uniform float density, weight, decay, samples;
        void main(){
          vec2 delta=(vUv-lightPos)/samples*density;
          vec2 uv=vUv;
          float decayAcc=1.0;
          vec3 rays=vec3(0.0);
          for(int i=0;i<${STEPS};i++){
            uv-=delta;
            vec3 s=texture2D(tDiffuse,clamp(uv,0.0,1.0)).rgb;
            s*=max(0.0,dot(s,vec3(0.299,0.587,0.114))-0.35);
            s*=decayAcc*weight;
            rays+=s;
            decayAcc*=decay;
          }
          gl_FragColor=vec4(rays,1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        tRays: { value: null as THREE.Texture | null },
        exposure: { value: 0.45 },
      },
      vertexShader: QUAD_VERT,
      fragmentShader: `
        varying vec2 vUv;
        uniform sampler2D tDiffuse, tRays;
        uniform float exposure;
        void main(){
          vec3 base=texture2D(tDiffuse,vUv).rgb;
          vec3 rays=texture2D(tRays,vUv).rgb;
          gl_FragColor=vec4(base+rays*exposure,1.0);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.rayMat);
  }

  get lightPos() { return this.rayUniforms.lightPos.value; }
  set exposure(v: number) { this.compMat.uniforms.exposure.value = v; }

  setSize(width: number, height: number) {
    this.rt.setSize(
      Math.max(1, Math.round(width * this.scale)),
      Math.max(1, Math.round(height * this.scale)),
    );
  }

  render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget) {
    // 1) Işınlar: girdi tam çözünürlüklü kare, çıktı düşük çözünürlüklü hedef.
    // Tam ekran dörtgen hedefin her pikselini yazar; ayrıca clear gerekmez.
    this.rayUniforms.tDiffuse.value = readBuffer.texture;
    this.quad.material = this.rayMat;
    renderer.setRenderTarget(this.rt);
    this.quad.render(renderer);
    // 2) Birleştir: taban + ışınlar, tam çözünürlükte.
    this.compMat.uniforms.tDiffuse.value = readBuffer.texture;
    this.compMat.uniforms.tRays.value = this.rt.texture;
    this.quad.material = this.compMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (this.clear) renderer.clear();
    this.quad.render(renderer);
  }

  dispose() {
    this.rt.dispose();
    this.rayMat.dispose();
    this.compMat.dispose();
    // quad.dispose() çağrılmaz: FullScreenQuad modül düzeyinde PAYLAŞILAN geometriyi
    // serbest bırakır ve diğer geçişleri de bozar.
  }
}