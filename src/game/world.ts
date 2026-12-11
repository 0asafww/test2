import * as THREE from 'three';
import { mergeProps, type PropPlace, type PropKind } from './streetprops';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Colliders, type Circ, NB, P, CITY_INT, blockC, roadC, CITY_HALF, mulberry32, clamp, ISLAND, shoreDist, WATER_Y, lightState, RIVER, ROAD_HALF, onBridge, inRiver, groundHeight, onBoulevard } from './physics';
import { softTexture } from './fx';
import { kit, kitBox, instProp, glbReady } from './glbmodels';
import { isCoastalDistrict } from './coastaldistrict';
import { buildCoastalDistrict } from './coastalworld';
import { buildBeachProps } from './beachlife';

// Önemli konumlar (x, z)
export const LOC = {
  start: [-352, 4] as [number, number],
  lale: [-261.5, 10] as [number, number],
  car: [-166.5, -40] as [number, number],
  dock: [-254, 200] as [number, number],
  yard: [blockC(1), blockC(6) + 6] as [number, number],
  caseP: [blockC(1), blockC(6) - 6] as [number, number],
  bank: [blockC(4), blockC(3) + 36] as [number, number],
  bags: [[blockC(4) - 14, blockC(3) - 8], [blockC(4) + 14, blockC(3) - 8], [blockC(4) - 14, blockC(3) + 8], [blockC(4) + 14, blockC(3) + 8]] as [number, number][],
  safe: [-352, -240] as [number, number],
  hospital: [blockC(5), blockC(4) + 36] as [number, number],
  police: [blockC(2), blockC(3) + 36] as [number, number],
  gunshop: [blockC(6), blockC(4) + 36] as [number, number],
  clothes: [blockC(5), blockC(2) + 36] as [number, number],
  garage: [blockC(2), blockC(5) + 36] as [number, number],
  motelSave: [-358, -240] as [number, number],
  club: [blockC(6), blockC(1) - 4] as [number, number],
  pier: [-452, -100] as [number, number],
  seaGoal: [-640, -100] as [number, number],
};

export interface Spot { id: string; x: number; z: number; r: number; label: string; color: string; icon: string }

export interface Prop {
  mesh: THREE.Object3D; x: number; y: number; z: number; vx: number; vy: number; vz: number;
  wx: number; wz: number; r: number; awake: boolean; h: number;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, rep?: [number, number], srgb = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); }
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function noise(g: CanvasRenderingContext2D, w: number, h: number, n: number, a: number, light = false) {
  for (let i = 0; i < n; i++) {
    const v = Math.floor(Math.random() * 255);
    g.fillStyle = light ? `rgba(255,255,255,${a * Math.random()})` : `rgba(${v},${v},${v},${a})`;
    g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

const SKY_KEYS: { h: number; top: THREE.Color; mid: THREE.Color; bot: THREE.Color }[] = ([
  [0, 0x04061a, 0x0a1032, 0x151a45], [5, 0x0a1030, 0x2a2a6a, 0x7a4a7a], [6.2, 0x2a3a8a, 0xb06a9a, 0xffa060],
  [8, 0x3a78d0, 0x7ab4ea, 0xd5e8f5], [12, 0x1c66cc, 0x5aa8ea, 0xbfe0f5], [16.5, 0x2a6ac4, 0x84b0e0, 0xffe0b0],
  [18, 0x3a4aa0, 0xe0788a, 0xffa850], [19, 0x2a2468, 0xc04a7c, 0xff6a50], [20, 0x14123e, 0x5a2a74, 0xff5a70],
  [21, 0x080a28, 0x241a52, 0x6a2f6a], [22.5, 0x04061a, 0x0a1032, 0x151a45], [24, 0x04061a, 0x0a1032, 0x151a45],
] as [number, number, number, number][]).map(([h, a, b, c]) => ({ h, top: new THREE.Color(a), mid: new THREE.Color(b), bot: new THREE.Color(c) }));


const BEACON_TINT = new THREE.Color(1, 0.12, 0.1);

// Semt bazlı bina renk paleti. Önce bütün binalar tek gri-kum tonundaydı; şehir
// "hepsi aynı" görünüyordu. Her semtin kendi renk ailesi var.
const DISTRICT_PALETTE: [number, number, number][][] = [
  [[0.98, 0.95, 0.86], [0.88, 0.94, 0.90], [0.99, 0.87, 0.76], [0.92, 0.90, 0.96]], // Art Deco: krem, mint, somon
  [[0.86, 0.68, 0.52], [0.79, 0.60, 0.46], [0.92, 0.78, 0.60], [0.72, 0.66, 0.60]], // Liman: tuğla, pas, ahşap
  [[0.60, 0.70, 0.80], [0.72, 0.78, 0.86], [0.54, 0.60, 0.70], [0.84, 0.86, 0.90]], // Finans: cam, çelik, mavi-gri
  [[0.98, 0.84, 0.88], [0.82, 0.92, 0.96], [0.99, 0.92, 0.78], [0.90, 0.86, 0.98]], // Palmiye: pastel
  [[0.94, 0.90, 0.84], [0.88, 0.84, 0.78], [0.96, 0.88, 0.80], [0.86, 0.90, 0.88]], // Dış mahalle: sıcak bej
];
function districtColor(i: number, j: number, rnd: () => number): THREE.Color {
  let d = 4;
  if (j <= 1) d = 0;
  else if (i <= 1 && j >= 5) d = 1;
  else if (i >= 6) d = 3;
  else if (i >= 2 && i <= 5 && j >= 2 && j <= 5) d = 2;
  const pal = DISTRICT_PALETTE[d];
  const c = pal[Math.floor(rnd() * pal.length)];
  const k = 0.9 + rnd() * 0.2;
  return new THREE.Color(c[0] * k, c[1] * k, c[2] * k);
}

export class World {
  col: Colliders;
  props: Prop[] = [];
  spots: Spot[] = [];
  signalT = 0;
  private tlZ: THREE.MeshBasicMaterial[] = [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: 0x141414, toneMapped: false }));
  private tlX: THREE.MeshBasicMaterial[] = [0, 1, 2].map(() => new THREE.MeshBasicMaterial({ color: 0x141414, toneMapped: false }));
  private tlLast = '';
  hour = 17.6;
  night = 0;
  sunDir = new THREE.Vector3(0, 1, 0);
  sun: THREE.DirectionalLight;
  hemi: THREE.HemisphereLight;
  wet = 0; sunBase = 1; hemiBase = 1;
  private skyMat: THREE.ShaderMaterial;
  private sky: THREE.Mesh;
  private waterMat: THREE.ShaderMaterial;
  private winMats: THREE.MeshStandardMaterial[] = [];
  private haloMat = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!;
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,225,170,1)'); gr.addColorStop(0.2, 'rgba(255,205,140,0.45)'); gr.addColorStop(1, 'rgba(255,190,110,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  })();
  private lampMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });
  private poolMat: THREE.MeshBasicMaterial;
  private neonMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  private signMats: THREE.MeshBasicMaterial[] = [];
  private beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false });
  private clouds: THREE.Sprite[] = [];
  private boats: { g: THREE.Group; y: number; ph: number }[] = [];
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private rt?: THREE.WebGLRenderTarget;
  private lastEnv = -99;
  private scene: THREE.Scene;
  private rnd = mulberry32(777);
  private lowGpu = false;
  private oakList: [number, number, number][] = [];
  private palms: [number, number, number][] = [];
  indoor = false;
  private roadGroups: { g: THREE.Object3D; x: number; z: number; r: number; on?: boolean }[] = [];
  private loMats = new Map<string, THREE.Material>();
  private signMeshes: THREE.Mesh[] = [];
  private cullT = 0;
  viewNear = 150; viewFar = 300;
  private lamps: { x: number; z: number; ang: number }[] = [];
  /** Çarpınca devrilen sokak lambaları ve trafik ışıkları (örnek indeksi + çarpışma dairesi). */
  private breakables: { kind: 'lamp' | 'signal'; i: number; x: number; z: number; c: Circ; dead: boolean }[] = [];
  private lampMeshes: THREE.InstancedMesh[] = [];
  private signalMeshes: THREE.InstancedMesh[] = [];
  /** Devrilen direkler hazır havuzdan gelir: oyun sırasında geometri/materyal üretilmez. */
  private debrisFree: Record<'lamp' | 'signal', THREE.Group[]> = { lamp: [], signal: [] };
  private debrisActive: { g: THREE.Group; kind: 'lamp' | 'signal'; t: number }[] = [];
  private debrisPool: THREE.Group[] = [];
  private fogCol = new THREE.Color();
  private tmpA = new THREE.Color();
  private renderer: THREE.WebGLRenderer;

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer, col: Colliders) {
    this.scene = scene; this.col = col; this.renderer = renderer;
    // Zayıf GPU (telefon): ağaç gölgeleri kapalı, uzak LOD sıkı — FPS için.
    this.lowGpu = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || ('ontouchstart' in window && window.matchMedia('(pointer: coarse)').matches);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    scene.fog = new THREE.Fog(0x888888, 60, 1100);

    // Gökyüzü
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color() }, mid: { value: new THREE.Color() }, bot: { value: new THREE.Color() },
        sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color(1, 0.7, 0.4) }, night: { value: 0 },
        uTime: { value: 0 }, uCover: { value: 0.4 }, uOver: { value: 0 },
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir=normalize(position); vec4 p=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*p; gl_Position.z=gl_Position.w; }`,
      fragmentShader: `
        varying vec3 vDir; uniform vec3 top,mid,bot,sunDir,sunCol; uniform float night,uTime,uCover,uOver;
        float hash(vec3 p){ p=fract(p*0.3183099+.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float h2(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
        // PERFORMANS: fbm 5 → 3 oktav. Gökyüzü TAM EKRAN çizilir: 5 oktav × 2 çağrı = piksel
        // başına ~40 gürültü örneği, telefonda en büyük GPU kalemlerinden biriydi.
        float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<3;i++){ s+=a*vn(p); p=p*2.03+vec2(17.3,9.1); a*=0.5; } return s; }
        void main(){
          vec3 d=normalize(vDir); float t=clamp(d.y,0.0,1.0);
          vec3 col=mix(bot,mid,smoothstep(0.0,0.22,t)); col=mix(col,top,smoothstep(0.18,0.85,t));
          if(d.y<0.0) col=mix(bot,bot*0.5,clamp(-d.y*4.0,0.0,1.0));
          float sd=max(dot(d,sunDir),0.0);
          // güneş: sert disk + yumuşak hale + ufukta saçılma
          col+=sunCol*(smoothstep(0.9995,0.9998,sd)*5.0+pow(sd,200.0)*1.2+pow(sd,24.0)*0.35+pow(sd,6.0)*0.14);
          col+=sunCol*pow(sd,3.0)*0.2*(1.0-t)*(1.0-uOver*0.6);
          vec3 md=-sunDir; float mm=max(dot(d,md),0.0);
          col+=vec3(0.85,0.92,1.0)*smoothstep(0.9993,0.9996,mm)*night*3.0+vec3(0.3,0.4,0.7)*pow(mm,60.0)*night*0.25;
          vec3 sp=floor(d*260.0); float s=hash(sp);
          float tw=0.65+0.35*sin(uTime*2.0+s*40.0);
          float star=step(0.9965,s)*smoothstep(0.02,0.25,d.y)*night*(1.0-uOver); col+=vec3(1.0)*star*(0.6+0.4*hash(sp+7.0))*1.4*tw;
          // bulutlar: ufka yansıtılmış düzlemde fbm, güneş yönüne göre kenar aydınlatması
          if(d.y>0.0){
            vec2 uv=d.xz/(d.y+0.18)*0.9+vec2(uTime*0.006,uTime*0.002);
            float n=fbm(uv*1.3);
            // ikinci fbm yerine tek gürültü örneği: kenar aydınlatması ucuz vn ile
            float n2=n+(vn(uv*9.0+sunDir.xz*3.0)-0.5)*0.35;
            float dens=smoothstep(0.62-uCover*0.34,0.95-uCover*0.2,n);
            float lit=clamp(0.55+(n-n2)*3.2,0.0,1.0);
            vec3 base=mix(vec3(0.32,0.34,0.42),vec3(1.0),lit)*(1.0-night*0.92);
            vec3 cc=mix(base,vec3(0.42,0.44,0.5)*(1.0-night*0.85),uOver*0.8);
            cc=mix(cc,sunCol*1.2,pow(sd,6.0)*0.35*(1.0-uOver)*lit)+mid*0.12;
            col=mix(col,cc,dens*smoothstep(0.0,0.14,d.y)*0.92);
          }
          col=mix(col,vec3(dot(col,vec3(0.33)))*vec3(0.78,0.82,0.9),uOver*0.55);
          gl_FragColor=vec4(col,1.0);
        }`,
    });
    const skyGeo = new THREE.SphereGeometry(500, 32, 16);
    this.sky = new THREE.Mesh(skyGeo, this.skyMat);
    this.sky.frustumCulled = false; this.sky.renderOrder = -1000;
    scene.add(this.sky);
    const es = new THREE.Mesh(skyGeo, this.skyMat); es.frustumCulled = false;
    this.envScene.add(es);

    // Işıklar
    this.sun = new THREE.DirectionalLight(0xffaa66, 3);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 20; sc.far = 360;
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.06;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444466, 0.6);
    scene.add(this.hemi);

    // Okyanus
    // Okyanus: çok katmanlı dalga normalleri, derinliğe göre renk/şeffaflık,
    // kıyıda iki bant köpük, geniş parıltı + ince pırıltı, ufuk sisine yumuşak geçiş.
    this.waterMat = new THREE.ShaderMaterial({
      fog: false, transparent: true,
      uniforms: {
        uTime: { value: 0 }, uDeep: { value: new THREE.Color(0x06324a) }, uShallow: { value: new THREE.Color(0x1aa8a8) },
        uSkyTop: { value: new THREE.Color() }, uSkyHor: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uNight: { value: 0 },
      },
      vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `
        varying vec3 vW; uniform float uTime,uNight; uniform vec3 uDeep,uShallow,uSkyTop,uSkyHor,uSunDir,uSunCol,uFog;
        float wave(vec2 p, vec2 d, float k, float sp){ return dot(p,d)*k+uTime*sp; }
        void main(){
          vec2 p=vW.xz;
          float camd=length(cameraPosition-vW);
          // Yönleri farklı ana dalgalar + yüksek frekanslı ince dalgalar
          vec2 g=vec2(0.0);
          float fade=1.0-smoothstep(40.0,320.0,camd);
          g+=vec2(0.91,0.41)*cos(wave(p,vec2(0.91,0.41),0.22,1.0))*0.055;
          g+=vec2(-0.55,0.83)*cos(wave(p,vec2(-0.55,0.83),0.37,1.35))*0.04;
          g+=vec2(0.28,-0.96)*cos(wave(p,vec2(0.28,-0.96),0.83,2.1))*0.03*(1.0-smoothstep(25.0,140.0,camd));
          g+=vec2(-0.72,-0.69)*cos(wave(p,vec2(-0.72,-0.69),1.45,2.6))*0.018*(1.0-smoothstep(12.0,70.0,camd));
          g+=vec2(0.83,0.55)*cos(wave(p,vec2(0.83,0.55),2.7,3.4))*0.009*(1.0-smoothstep(6.0,36.0,camd));
          g*=mix(1.0,0.08,smoothstep(40.0,260.0,camd));
          vec3 n=normalize(vec3(-g.x,1.0,-g.y));
          vec3 V=normalize(cameraPosition-vW);
          vec3 R=reflect(-V,n);
          float fres=pow(1.0-max(dot(n,V),0.0),4.0);
          // Kıyıdaki dikdörtgen kara mesafesi (physics.ts SHORE ile aynı)
          vec2 q=abs(vW.xz-vec2(62.5,0.0))-vec2(447.5,360.0); float dist=max(q.x,q.y);
          vec3 shallow=mix(uShallow*(0.4+0.6*(1.0-uNight)),uDeep,smoothstep(0.0,70.0,dist));
          vec3 col=mix(shallow,uDeep,smoothstep(10.0,120.0,dist));
          vec3 refl=mix(uSkyHor,uSkyTop,clamp(R.y,0.0,1.0));
          col=mix(col,refl,0.10+0.90*fres);
          // Güneş: geniş parıltı + dar spesüler + su yüzeyi pırıltısı
          vec3 H=normalize(uSunDir+V);
          float ndh=max(dot(n,H),0.0);
          float wide=pow(ndh,40.0)*0.55;
          float tight=pow(ndh,600.0)*3.4;
          float twinkle=pow(max(0.0,sin(p.x*7.0+p.y*5.0+uTime*2.3)+sin(p.x*13.0-p.y*11.0-uTime*1.7)),16.0)*0.05;
          col+=uSunCol*(wide+tight+twinkle*ndh)*step(0.0,uSunDir.y+0.05);
          // Kıyı köpüğü: iki hareketli bant + kum üzerindeki ince köpük
          float w1=0.5+0.5*sin(dist*1.1-uTime*1.5+sin(p.y*0.07)*3.0);
          float w2=0.5+0.5*sin(dist*0.42+uTime*0.6+2.0);
          float foam=smoothstep(11.0,6.2,dist)*(0.45+0.55*w1)*smoothstep(1.0,4.0,dist);
          foam+=smoothstep(3.4,0.3,dist)*w2*0.55;
          foam*=0.55+0.45*sin(p.x*0.8+p.y*0.5+uTime*0.4);
          col=mix(col,vec3(0.9,0.96,1.0)*(0.32+0.68*(1.0-uNight)),clamp(foam,0.0,0.9));
          float al=mix(0.42,1.0,smoothstep(3.0,34.0,dist));
          col=mix(col,uFog,smoothstep(90.0,1100.0,camd));
          gl_FragColor=vec4(col,al);
        }`,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2), this.waterMat);
    water.position.y = WATER_Y; water.renderOrder = -1;
    scene.add(water);

    // Sokak lambası ışık havuzu: geniş, sıcak ve asfaltta net görünür (gece ambiyansı).
    this.poolMat = new THREE.MeshBasicMaterial({
      map: softTexture('rgba(255,214,158,1)', 'rgba(255,190,120,0)'), color: 0xffc47a, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, fog: false, toneMapped: false,
    });

    this.buildGround();
    this.buildCity();
    this.buildBoulevard();
    this.buildStreetDetail();
    this.buildRoadsMarkings();
    this.buildLampsAndPalms();
    this.buildTrafficLights();
    this.buildDebrisPool();
    this.buildRiver();
    this.buildSuburbHouses();
    this.buildNewDistrict();
    buildCoastalDistrict(this.scene, this.col, this.rnd, this.lampMat);
    this.buildLitter();
    this.buildBeach();
    buildBeachProps(this.scene, this.col, this.rnd);
    this.buildProps();
    this.buildClouds();
    this.buildFar();
    this.setHour(this.hour);
    this.updateEnv(true);
    this.freezeStatic();
  }

  /** CPU İYİLEŞTİRMESİ: three.js her karede SAHNEDEKİ HER Object3D'nin matrisini yeniden
   *  kurar — bu şehirde ~7000 statik nesne demek; her karede binlerce gereksiz matrix
   *  compose. Statik dünya nesnelerinde matrixAutoUpdate kapatılır (matrisler zaten
   *  pişirilmiş). Hareket edenler (prop fiziği, devrik direk havuzu, bulut, tekne, gökyüzü
   *  kamera takibi) hariç tutulur; Game'in sonradan eklediği dinamik nesneler (oyuncu,
   *  NPC, araç...) bu turdan sonra eklendiği için etkilenmez. */
  freezeStatic() {
    if (this.staticFrozen) return;
    this.staticFrozen = true;
    const skip = new Set<THREE.Object3D>();
    for (const p of this.props) skip.add(p.mesh);
    for (const g2 of this.debrisPool) skip.add(g2);
    for (const c of this.clouds) skip.add(c);
    for (const b of this.boats) skip.add(b.g);
    if (this.sky) skip.add(this.sky);
    skip.add(this.sun); skip.add(this.sun.target);   // güneş her karede oyuncuyu takip eder
    const walk = (o: THREE.Object3D, under: boolean) => {
      const dyn = under || skip.has(o);
      if (dyn) o.matrixAutoUpdate = true;
      else { o.updateMatrix(); o.matrixAutoUpdate = false; }
      for (const c of o.children) walk(c, dyn);
    };
    for (const c of this.scene.children) walk(c, skip.has(c));
  }
  private staticFrozen = false;

  // ---------- Zemin ----------
  private buildGround() {
    const sand = canvasTex(256, 256, (g) => { g.fillStyle = '#e2cc98'; g.fillRect(0, 0, 256, 256); noise(g, 256, 256, 5000, 0.12); noise(g, 256, 256, 800, 0.2, true); }, [1, 1]);
    sand.wrapS = sand.wrapT = THREE.RepeatWrapping;
    {
      const x0 = -620, x1 = 580, z0 = -540, z1 = 540, st = 5;
      const nx = Math.round((x1 - x0) / st), nz = Math.round((z1 - z0) / st);
      const pos = new Float32Array((nx + 1) * (nz + 1) * 3), cl = new Float32Array((nx + 1) * (nz + 1) * 3), uv = new Float32Array((nx + 1) * (nz + 1) * 2);
      const idx: number[] = [];
      for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
        const x = x0 + i * st, z = z0 + j * st;
        const flat = Math.abs(x) < CITY_HALF + 30 && Math.abs(z) < CITY_HALF + 30 && !isCoastalDistrict(x, z) && !(z > RIVER.z0 - 4 && z < RIVER.z1 + 4);
        const h = flat ? -0.5 : groundHeight(x, z);
        const d = shoreDist(x, z), k = j * (nx + 1) + i;
        pos[k * 3] = x; pos[k * 3 + 1] = h; pos[k * 3 + 2] = z;
        uv[k * 2] = x / 7; uv[k * 2 + 1] = z / 7;
        let r = 1, g = 1, bl = 1;
        if (d > 3) { const w = clamp((d - 3) / 6, 0, 1); r = g = bl = 1 - 0.32 * w; }       // ıslak kum
        if (h < WATER_Y - 0.15) { const w = clamp((WATER_Y - 0.15 - h) / 1.2, 0, 1); r = 0.62 - 0.3 * w; g = 0.74 - 0.2 * w; bl = 0.72 - 0.1 * w; } // deniz tabanı
        cl[k * 3] = r; cl[k * 3 + 1] = g; cl[k * 3 + 2] = bl;
      }
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
        const a0 = j * (nx + 1) + i, b0 = a0 + 1, c0 = a0 + nx + 1, d0 = c0 + 1;
        idx.push(a0, c0, b0, b0, c0, d0);
      }
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); tg.setAttribute('color', new THREE.BufferAttribute(cl, 3)); tg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      tg.setIndex(idx); tg.computeVertexNormals();
      const grain = canvasTex(256, 256, (g) => {
        g.fillStyle = '#808080'; g.fillRect(0, 0, 256, 256);
        for (let i = 0; i < 14000; i++) {
          const v = Math.floor(96 + Math.random() * 64);
          g.fillStyle = `rgb(${v},${v},${v})`;
          g.fillRect(Math.floor(Math.random() * 256), Math.floor(Math.random() * 256), 1, 1);
        }
      });
      grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
      const groundMat = new THREE.MeshStandardMaterial({ map: sand, vertexColors: true, roughness: 0.95, bumpMap: grain, bumpScale: 0.05 });
      const ground = new THREE.Mesh(tg, groundMat);
      ground.receiveShadow = true;
      this.scene.add(ground);
    }

  }

  private buildRoadsMarkings() { /* yol işaretleri paket parçalarının dokularında */ }

  private signTex(text: string, color: string) {
    return canvasTex(512, 128, (g) => {
      g.fillStyle = 'rgba(12,6,24,0.92)'; g.fillRect(0, 0, 512, 128);
      g.strokeStyle = color; g.lineWidth = 6; g.shadowColor = color; g.shadowBlur = 18; g.strokeRect(10, 10, 492, 108);
      g.fillStyle = '#fff'; g.font = 'bold 58px Impact, "Arial Black", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      let fs = 58; while (g.measureText(text).width > 450 && fs > 20) { fs -= 2; g.font = `bold ${fs}px Impact, "Arial Black", sans-serif`; }
      g.shadowBlur = 24; g.fillStyle = color; g.fillText(text, 256, 68); g.shadowBlur = 6; g.fillStyle = '#fff'; g.fillText(text, 256, 68);
    });
  }

  // ---------- Paket parçalarıyla şehir (Quaternius Downtown City MegaKit, CC0) ----------
  /** Bir kit parçasının örneklerini (matris listesi) sahneye ekler; her alt-mesh için bir InstancedMesh. */
  private kitInstances(name: string, mats: THREE.Matrix4[], opt: { cast?: boolean; colors?: THREE.Color[]; parent?: THREE.Object3D } = {}) {
    const g = new THREE.Group();
    for (const p of kit(name)) {
      const im = new THREE.InstancedMesh(p.geo, p.mat, mats.length);
      mats.forEach((m, i) => im.setMatrixAt(i, m));
      if (opt.colors) opt.colors.forEach((c, i) => im.setColorAt(i, c));
      im.castShadow = opt.cast ?? false; im.receiveShadow = true;
      im.computeBoundingSphere();
      g.add(im);
    }
    (opt.parent ?? this.scene).add(g);
    return g;
  }

  /** Uzak LOD: bir bloktaki tüm bina kopyalarını materyal başına tek statik mesh olarak birleştirir (tint = vertex rengi). */
  private kitMerged(names: string[], mats: THREE.Matrix4[][], colors: THREE.Color[][], parent: THREE.Object3D, receiveOnly = false) {
    const by = new Map<string, { mat: THREE.Material; geos: THREE.BufferGeometry[] }>();
    const WHITE = new THREE.Color(1, 1, 1);
    names.forEach((nm, n) => {
      for (const part of kit(nm)) {
        let e = by.get(part.mat.uuid); if (!e) { e = { mat: part.mat, geos: [] }; by.set(part.mat.uuid, e); }
        mats[n].forEach((m, i) => {
          const g = part.geo.clone(); g.applyMatrix4(m);
          // Savunma: renk dizisi matrislerden kısaysa beyaz kullan (açılış çökmesin)
          const c = colors[n]?.[i] ?? WHITE, cnt = g.attributes.position.count, arr = new Float32Array(cnt * 3);
          for (let v = 0; v < cnt; v++) { arr[v * 3] = c.r; arr[v * 3 + 1] = c.g; arr[v * 3 + 2] = c.b; }
          g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
          for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
          if (!g.index) g.setIndex([...Array(cnt).keys()]);
          e!.geos.push(g);
        });
      }
    });
    for (const e of by.values()) {
      if (!e.geos.length) continue;
      const geo = mergeGeometries(e.geos, false); if (!geo) continue;
      let lm = this.loMats.get(e.mat.uuid);
      if (!lm) { lm = e.mat.clone(); (lm as THREE.MeshStandardMaterial).vertexColors = true; this.loMats.set(e.mat.uuid, lm); }
      const mesh = new THREE.Mesh(geo, lm); mesh.receiveShadow = true; mesh.castShadow = false; mesh.matrixAutoUpdate = false; void receiveOnly;
      parent.add(mesh);
    }
  }

  /** Yol ağı: kavşak (24.667 m) + 6 m'lik düz parçalar; ızgara paketin ölçüsüne göre. Kaynak: Street_4WayIntersection, Street_4Lane.
   *  PERFORMANS: eskiden hücre başına ayrı grup vardı — ~7 çizim × 81 hücre ≈ 570 çizim çağrısı
   *  CPU bütçesini yiyordu (iOS'ta çağrı başına maliyet yüksek). Yol üçgen sayısı düşük olduğu
   *  için TÜM şehrin yolları materyal başına TEK mesh'te birleşir (~8 çizim, culling kapalı). */
  private buildRoadsKit() {
    const hi = CITY_INT / 2;
    const m4 = (x: number, z: number, ry: number) => new THREE.Matrix4().compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry), new THREE.Vector3(1, 1, 1));
    const segs = Math.round((P - CITY_INT) / 6);
    const one = [new THREE.Color(1, 1, 1)];
    // Çeyrek sektörlü birleştirme: 2×2 quadrant başına tek grup. Tüm şehir TEK mesh
    // olsaydı her karede tüm yol üçgenleri çizilecekti; quadrant frustum culling ile
    // bakmayan yarısı atlanır (GPU üçgen kazancı) — çizim çağrısı hâlâ düşük (~28).
    const Q = 4;
    const inter: THREE.Matrix4[][] = [[], [], [], []];
    const lane: THREE.Matrix4[][] = [[], [], [], []];
    for (let a = 0; a <= NB; a++) for (let b = 0; b <= NB; b++) {
      const q = (a < Q ? 0 : 1) * 2 + (b < Q ? 0 : 1);
      inter[q].push(m4(roadC(a), roadC(b), 0));
      if (a < NB) for (let t = 0; t < segs; t++) lane[q].push(m4(roadC(a) + hi + 3 + t * 6, roadC(b), 0));
      if (b < NB) for (let t = 0; t < segs; t++) lane[q].push(m4(roadC(a), roadC(b) + hi + 3 + t * 6, Math.PI / 2));
    }
    for (let q = 0; q < 4; q++) {
      if (!inter[q].length && !lane[q].length) continue;
      const qa = q < 2 ? 0 : 1, qb = q % 2;
      const grp = new THREE.Group();
      const cols = (n: number) => Array.from({ length: n }, () => one[0]);
      // RENK DİZİSİ BOYUTU MATRİS DİZİSİYLE EŞLEŞMELİ
      this.kitMerged(['Street_4WayIntersection', 'Street_4Lane'], [inter[q], lane[q]], [cols(inter[q].length), cols(lane[q].length)], grp, true);
      this.scene.add(grp);
      this.roadGroups.push({ g: grp, x: roadC(qa * 4 + 2), z: roadC(qb * 4 + 2), r: 120 });
    }
  }

  /** Kuzey bulvarında kısa bir tünel: iki portal, beton duvar/tavan, üstünde çim tepesi
   *  ve iç aydınlatma. Yol, yaya ve trafik aynı yerden geçmeye devam eder. */
  private buildTunnel() {
    const zc = roadC(2), x0 = -158, x1 = -96, inner = 9.6, len = x1 - x0, cx = (x0 + x1) / 2;
    const wallM = new THREE.MeshStandardMaterial({ color: 0x7d7f7a, roughness: 0.95 });
    const darkM = new THREE.MeshStandardMaterial({ color: 0x4b4d4b, roughness: 0.96 });
    const grass = new THREE.MeshStandardMaterial({ color: 0x55703f, roughness: 1 });
    const g = new THREE.Group();
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(len, 6.6, 0.9), wallM);
      w.position.set(cx, 2.9, zc + s * (inner + 0.45)); w.castShadow = true; w.receiveShadow = true; g.add(w);
      this.col.addBox({ minX: x0, maxX: x1, minZ: zc + s * inner - 0.45, maxZ: zc + s * inner + 0.45, h: 6.6 });
    }
    const ceil = new THREE.Mesh(new THREE.BoxGeometry(len, 1.2, inner * 2 + 1.2), darkM);
    ceil.position.set(cx, 6.6, zc); ceil.castShadow = true; ceil.receiveShadow = true; g.add(ceil);
    const berm = new THREE.Mesh(new THREE.BoxGeometry(len + 5, 4, inner * 2 + 1.2), grass);
    berm.position.set(cx, 9.2, zc); berm.castShadow = true; berm.receiveShadow = true; g.add(berm);
    // portaller: iki yanda payanda, üstte kiriş ve tabela
    const signMat = new THREE.MeshBasicMaterial({ map: this.signTex('TÜNEL', '#ffb040'), toneMapped: false, side: THREE.DoubleSide });
    for (const px of [x0 - 0.6, x1 + 0.6]) {
      for (const s of [-1, 1]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(1.6, 8.4, 2.0), wallM);
        p.position.set(px, 3.8, zc + s * (inner + 1.1)); p.castShadow = true; p.receiveShadow = true; g.add(p);
        this.col.addBox({ minX: px - 0.8, maxX: px + 0.8, minZ: zc + s * (inner + 1.1) - 1, maxZ: zc + s * (inner + 1.1) + 1, h: 8.4 });
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.8, inner * 2 + 5), wallM);
      lintel.position.set(px, 8.6, zc); lintel.castShadow = true; lintel.receiveShadow = true; g.add(lintel);
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(7, 1.75), signMat);
      sign.position.set(px + (px < cx ? -0.85 : 0.85), 7.5, zc); sign.rotation.y = px < cx ? -Math.PI / 2 : Math.PI / 2; g.add(sign);
    }
    // tavan lambaları: tek örnekli mesh + iki nokta ışığı
    const n = Math.max(2, Math.floor(len / 8));
    const lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, 0.12, 2.2), new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false }), n);
    const d = new THREE.Object3D();
    for (let i = 0; i < n; i++) { d.position.set(x0 + 4 + i * 8, 5.93, zc); d.updateMatrix(); lamps.setMatrixAt(i, d.matrix); }
    lamps.computeBoundingSphere(); g.add(lamps);
    for (const k of [1, 2]) { const l = new THREE.PointLight(0xffd6a0, 9, 30, 1.4); l.position.set(x0 + (len * k) / 3, 5.2, zc); g.add(l); }
    this.scene.add(g);
  }

  private wetMats: { m: THREE.MeshStandardMaterial; rough: number; metal: number; col: THREE.Color }[] = [];
  private lastWet = -1;
  private collectWet() {
    const seen = new Set<THREE.Material>();
    for (const rg of this.roadGroups) rg.g.traverse((o) => {
      const me = o as THREE.Mesh; if (!me.isMesh) return;
      for (const m of Array.isArray(me.material) ? me.material : [me.material]) {
        const sm = m as THREE.MeshStandardMaterial; if (seen.has(m) || !sm.isMeshStandardMaterial) continue; seen.add(m);
        sm.polygonOffset = true; sm.polygonOffsetFactor = -2; sm.polygonOffsetUnits = -2;   // zeminle z-çakışmasını (kum yoldan geçiyor) önle
        this.wetMats.push({ m: sm, rough: sm.roughness, metal: sm.metalness, col: sm.color.clone() });
      }
    });
  }
  /** Yağmurda yollar/kaldırımlar: koyulaşır, parlaklaşır (kaldırım+asfalt) */
  private applyWet() {
    if (Math.abs(this.wet - this.lastWet) < 0.01) return; this.lastWet = this.wet;
    for (const w of this.wetMats) { w.m.roughness = w.rough + (0.16 - w.rough) * this.wet; w.m.metalness = w.metal + (0.3 - w.metal) * this.wet; w.m.color.copy(w.col).multiplyScalar(1 - 0.38 * this.wet); }
  }

  /** Şehrin ortasından geçen çapraz bulvar: asfalt + kaldırım + orta refüj (palmiye/lamba).
   *  Düz 8×8 ızgara tekrarını kırar; binalar buildCity içinde bu koridordan çekilir. */
  private buildBoulevard() {
    const g = new THREE.Group();
    g.rotation.y = Math.PI / 4; // x = z doğrusu boyunca uzanır
    const len = 960;
    const road = new THREE.Mesh(new THREE.PlaneGeometry(22, len).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x2a2c31, roughness: 0.93, metalness: 0.02 }));
    road.position.y = 0.04; road.receiveShadow = true; g.add(road);
    const walk = new THREE.MeshStandardMaterial({ color: 0xb9b2a6, roughness: 0.85 });
    for (const sx of [-12.4, 12.4]) {
      const sw = new THREE.Mesh(new THREE.PlaneGeometry(2.6, len).rotateX(-Math.PI / 2), walk);
      sw.position.set(sx, 0.05, 0); sw.receiveShadow = true; g.add(sw);
    }
    const curb = new THREE.MeshStandardMaterial({ color: 0xdedad0, roughness: 0.8 });
    for (const sx of [-10.9, 10.9]) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.18, len), curb);
      c.position.set(sx, 0.09, 0); c.receiveShadow = true; g.add(c);
    }
    const med = new THREE.Mesh(new THREE.PlaneGeometry(3.6, len).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x3f6b32, roughness: 1 }));
    med.position.y = 0.06; med.receiveShadow = true; g.add(med);
    // kesikli şerit çizgileri
    const dash: THREE.Matrix4[] = [];
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(0.28, 1, 2.4);
    for (let t = -460; t <= 460; t += 9) for (const lx of [-5.6, 5.6]) { p.set(lx, 0.055, t); q.identity(); dash.push(new THREE.Matrix4().compose(p, q, s)); }
    const dm = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xd9d4c4, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), dash.length);
    dash.forEach((m, i) => dm.setMatrixAt(i, m));
    dm.receiveShadow = true; dm.frustumCulled = false; g.add(dm);
    this.scene.add(g);
    // refüj palmiyeleri ve yol kenarı lambaları mevcut örnekli sistemlere eklenir
    for (let t = -450; t <= 450; t += 24) this.palms.push([Math.cos(Math.PI / 4) * t, Math.sin(Math.PI / 4) * t, 1 + (Math.abs(t) % 5) * 0.03]);
    for (let t = -440; t <= 440; t += 44) for (const sd of [-1, 1]) {
      const ox = Math.cos(Math.PI / 4) * t + Math.sin(Math.PI / 4) * sd * 11.8;
      const oz = Math.sin(Math.PI / 4) * t - Math.cos(Math.PI / 4) * sd * 11.8;
      this.lamps.push({ x: ox, z: oz, ang: sd > 0 ? -3 * Math.PI / 4 : Math.PI / 4 });
    }
  }

  private buildCity() {
    this.buildRoadsKit();
    this.buildTunnel();
    this.collectWet();
    const rnd = this.rnd;
    const col = this.col;
    const H = (P - 18) / 2; // blok yarı kenarı (33.33)
    const signs: { x: number; y: number; z: number; face: number; text: string; color: string; w: number }[] = [];
    const SIGNS = ['HOTEL FLAMINGO', 'OCEAN DRIVE', 'LA PLAYA', 'TACOS & BEER', 'PALM CASINO', '24H MARKET', 'BURGER SHACK', 'CAFÉ MIAMI', 'SUNSET BAR'];
    const SCOL = ['#ff3fa4', '#38e8ff', '#ffa020', '#b060ff', '#50ff90'];
    const NAMES = ['Building_Large_2', 'Building_Medium_2_001', 'Building_Small_1'] as const;
    const boxes = NAMES.map((n) => kitBox(n));
    const up = new THREE.Vector3(0, 1, 0);

    // Her blok için ayrı grup => mesafeye göre görünürlük
    interface Place { n: number; x: number; z: number; rot: number }
    // Bir binayı kenara değdirerek yerleştir: side 0=+x (rot π/2), 1=-x (rot -π/2), 2=+z (rot 0), 3=-z (rot π); along = kenar boyunca merkez
    const rotOf = [Math.PI / 2, -Math.PI / 2, 0, Math.PI];
    const placeAt = (bx: number, bz: number, side: number, n: number, along: number): Place & { w: number; d: number; box: { minX: number; maxX: number; minZ: number; maxZ: number } } => {
      const b = boxes[n], rot = rotOf[side];
      const q = new THREE.Quaternion().setFromAxisAngle(up, rot);
      let mnx = 1e9, mxx = -1e9, mnz = 1e9, mxz = -1e9;
      for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) {
        const v = new THREE.Vector3(x, 0, z).applyQuaternion(q);
        mnx = Math.min(mnx, v.x); mxx = Math.max(mxx, v.x); mnz = Math.min(mnz, v.z); mxz = Math.max(mxz, v.z);
      }
      let px = 0, pz = 0;
      if (side === 2) { pz = bz + H - mxz; px = bx + along - (mnx + mxx) / 2; }
      else if (side === 3) { pz = bz - H - mnz; px = bx + along - (mnx + mxx) / 2; }
      else if (side === 0) { px = bx + H - mxx; pz = bz + along - (mnz + mxz) / 2; }
      else { px = bx - H - mnx; pz = bz + along - (mnz + mxz) / 2; }
      return { n, x: px, z: pz, rot, w: side < 2 ? mxz - mnz : mxx - mnx, d: side < 2 ? mxx - mnx : mxz - mnz, box: { minX: px + mnx, maxX: px + mxx, minZ: pz + mnz, maxZ: pz + mxz } };
    };

    const tile = (P - 18 - 0.01) / 16 / 4; // 16×16 Floor_4x4
    const sanity = new THREE.Matrix4();
    void sanity;
    const SERVICE: Record<string, { text: string; sc: string; label: string; icon: string; tint: number }> = {
      '5,4': { text: 'DEVLET HASTANESİ', sc: '#ff3040', label: 'Hastane · Doktor', icon: '✚', tint: 1.18 },
      '2,3': { text: 'POLİS MERKEZİ', sc: '#3a7bff', label: 'Polis Merkezi', icon: '★', tint: 0.8 },
      '6,4': { text: 'SİLAH & MÜHİMMAT', sc: '#ffa020', label: 'Silah Mağazası', icon: '⌖', tint: 0.7 },
      '5,2': { text: 'MODA BUTİK', sc: '#ff3fa4', label: 'Giyim Mağazası', icon: '♦', tint: 1.1 },
      '2,5': { text: "PAY'N'SPRAY", sc: '#50ff90', label: "Pay'n'Spray Garaj", icon: '⚙', tint: 0.75 },
      '6,1': { text: 'NEON CLUB', sc: '#ff3fa4', label: 'Neon Club · içeri gir', icon: '♪', tint: 0.55 },
      '3,5': { text: 'NEON BANK', sc: '#3a9bff', label: 'Banka · içeri gir', icon: '$', tint: 1.0 },
      '0,3': { text: 'RISTORANTE COSTA', sc: '#ff6a4a', label: 'Restoran · içeri gir', icon: '●', tint: 1.15 },
      '0,5': { text: 'NEON MARKET', sc: '#50ffb0', label: 'Market · içeri gir', icon: '▣', tint: 1.05 },
      '1,2': { text: 'BERBER SALİH', sc: '#7a9bff', label: 'Berber · içeri gir', icon: '✂', tint: 0.9 },
      '7,5': { text: 'IRON COAST GYM', sc: '#c9a0ff', label: 'Spor salonu · içeri gir', icon: '✚', tint: 0.85 },
      '7,2': { text: 'İTFAİYE', sc: '#ff6a3d', label: 'İtfaiye · İtfaiyeci', icon: '✚', tint: 0.9 },
      '4,3': { text: 'KÜRESEL BANKA', sc: '#ffd23f', label: '', icon: '', tint: 1.0 },
      '3,6': { text: 'CAFÉ LUNA', sc: '#ffb35c', label: 'Café Luna (kahve · yemek)', icon: '☕', tint: 1.05 },
      '4,5': { text: 'NEON ARCADE · BOWLING', sc: '#ff3fa4', label: 'Eğlence Merkezi (Bowling · Basket · Dart)', icon: '★', tint: 0.95 },
    };
    const blocks: THREE.Group[] = [];
    void blocks;
    for (let i = 0; i < NB; i++) for (let j = 0; j < NB; j++) {      const bx = blockC(i), bz = blockC(j);
      const dist = Math.hypot(i - 3.5, j - 3.5);
      const key = `${i},${j}`;
      // Düzenli ızgara hissini kıran açık alanlar: park, meydan ve pazar avlusu.
      const isPark = (i === 3 && j === 4) || (i === 6 && j === 2) || (i === 1 && j === 1) || (i === 1 && j === 3) || (i === 5 && j === 6);
      const yardBlock = i === 1 && j === 6;
      const svc = SERVICE[key];
      // blok zemini (Floor_4x4)
      const fm: THREE.Matrix4[] = [];
      for (let a = 0; a < 16; a++) for (let b = 0; b < 16; b++) fm.push(new THREE.Matrix4().compose(new THREE.Vector3(bx - H + (a + 0.5) * tile * 4, 0, bz - H + (b + 0.5) * tile * 4), new THREE.Quaternion(), new THREE.Vector3(tile, 1, tile)));
      if (isPark) { this.buildPark(bx, bz); continue; }

      const places: (Place & { w: number; d: number; box: { minX: number; maxX: number; minZ: number; maxZ: number } })[] = [];
      const zone = dist < 2.7 ? 0 : dist < 4.3 ? 1 : 2;
      const pickN = () => (zone === 0 ? [0, 0, 1, 1, 2][Math.floor(rnd() * 5)] : zone === 1 ? [0, 1, 1, 2, 2][Math.floor(rnd() * 5)] : [1, 2, 2, 2, 0][Math.floor(rnd() * 5)]);
      const fillSide = (side: number, maxLen: number, maxCount: number) => {
        const picks: number[] = [];
        let tot = 0;
        for (let k = 0; k < maxCount; k++) {
          const n = pickN(), w = boxes[n].max.x - boxes[n].min.x;
          if (tot + w + (picks.length ? 1.5 : 0) > maxLen) { // sığmıyorsa küçüğü dene
            const ns = 2, ws = boxes[ns].max.x - boxes[ns].min.x;
            if (tot + ws + (picks.length ? 1.5 : 0) > maxLen) break;
            picks.push(ns); tot += ws + (picks.length > 1 ? 1.5 : 0); continue;
          }
          picks.push(n); tot += w + (picks.length > 1 ? 1.5 : 0);
        }
        let cur = -tot / 2;
        for (const n of picks) {
          const w = boxes[n].max.x - boxes[n].min.x;
          // Boş parsel: bazı arsalar bina yerine avlu/otopark olarak kalır (tek tip sıra olmasın).
          const gap = !svc && rnd() < 0.14 && places.length > 0;
          if (!gap) {
            const p = placeAt(bx, bz, side, n, cur + w / 2);
            // Çapraz bulvar koridoru: bina yolu kapatmasın.
            if (!boxOnBoulevard(p.box)) places.push(p);
          }
          cur += w + 1.5;
        }
      };
      if (svc) {
        // hizmet binası: güney cephe, tek büyük bina
        const spb = placeAt(bx, bz, 2, 0, 0);
        if (!boxOnBoulevard(spb.box)) places.push(spb);
        fillSide(3, 58, zone === 0 ? 3 : 2);
      } else if (yardBlock) {
        fillSide(3, 58, 2); // avlu açık kalır (görev alanı)
      } else {
        fillSide(2, 58, zone === 0 ? 3 : 2);
        fillSide(3, 58, zone === 0 ? 3 : 2);
        fillSide(0, 30, zone === 0 ? 2 : 1);
        fillSide(1, 30, zone === 0 ? 2 : 1);
      }
      const grp = new THREE.Group(); grp.userData.c = [bx, bz];
      const grpHi = new THREE.Group(), grpLo = new THREE.Group(); grp.add(grpHi, grpLo); grp.userData.hi = grpHi; grp.userData.lo = grpLo;
      // zemin ve binalar global örneklemeye toplanır (blok başına mesh yok)
      for (const m of fm) this.floorMats.push(m);
      const byN: THREE.Matrix4[][] = [[], [], []]; const cols: THREE.Color[][] = [[], [], []];
      const facades: PropPlace[] = [];
      for (const p of places) {
        byN[p.n].push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(up, p.rot), new THREE.Vector3(1, 1, 1)));
        const c = districtColor(i, j, rnd);
        if (svc) c.multiplyScalar(svc.tint);
        cols[p.n].push(c);
        if (rnd() < 0.92) this.roofSpots.push([(p.box.minX + p.box.maxX) / 2, (p.box.minZ + p.box.maxZ) / 2, boxes[p.n].max.y, p.box.maxX - p.box.minX, p.box.maxZ - p.box.minZ]);
        col.addBox({ minX: p.box.minX, maxX: p.box.maxX, minZ: p.box.minZ, maxZ: p.box.maxZ, h: boxes[p.n].max.y });
        // Cephe: giriş tentesi + kat arası klima/balkon. Blok başına tek mesh'te birleşir.
        {
          const H = boxes[p.n].max.y;
          const side = rotOf.indexOf(p.rot);
          const fx = side === 0 ? p.box.maxX + 0.22 : side === 1 ? p.box.minX - 0.22 : (p.box.minX + p.box.maxX) / 2;
          const fz = side === 2 ? p.box.maxZ + 0.22 : side === 3 ? p.box.minZ - 0.22 : (p.box.minZ + p.box.maxZ) / 2;
          const ry = side === 0 ? Math.PI / 2 : side === 1 ? -Math.PI / 2 : side === 2 ? 0 : Math.PI;
          if (svc || rnd() < 0.45) facades.push({ k: 'awning', x: fx, z: fz, ry });
          for (let lev = 4.6; lev < H - 1.2; lev += 3.2) {
            if (rnd() < 0.55) facades.push({ k: 'ac', x: fx + (side < 2 ? 0 : 2.6), z: fz + (side < 2 ? 2.6 : 0), y: lev, ry });
            if (rnd() < 0.5) facades.push({ k: 'balcony', x: fx, z: fz, y: lev, ry });
          }
        }
        if (!svc && rnd() < 0.3) {
          const side = rotOf.indexOf(p.rot);
          const wx = side === 0 ? p.box.maxX + 0.12 : side === 1 ? p.box.minX - 0.12 : (p.box.minX + p.box.maxX) / 2;
          const wz = side === 2 ? p.box.maxZ + 0.12 : side === 3 ? p.box.minZ - 0.12 : (p.box.minZ + p.box.maxZ) / 2;
          signs.push({ x: wx, z: wz, y: 6.4, face: side, text: SIGNS[Math.floor(rnd() * SIGNS.length)], color: SCOL[Math.floor(rnd() * SCOL.length)], w: Math.min(8, p.w - 4) });
        }
      }
      { // binalar bölge (2×2 blok = 4×4 ızgara) bazında: yakın detaylı, uzak düşük poligon
        const key = (j >> 1) * 4 + (i >> 1);
        const ch = this.cityChunks[key] ??= { x: bx, z: bz, hi: new Map(), lod: new Map() };
        for (let n = 0; n < 3; n++) for (let q = 0; q < byN[n].length; q++) {
          const eh = ch.hi.get(NAMES[n]) ?? { mats: [], cols: [] };
          eh.mats.push(byN[n][q]); eh.cols.push(cols[n][q]); ch.hi.set(NAMES[n], eh);
          const el = ch.lod.get(NAMES[n] + '_LOD') ?? { mats: [], cols: [] };
          el.mats.push(byN[n][q]); el.cols.push(cols[n][q]); ch.lod.set(NAMES[n] + '_LOD', el);
        }
      }
      // Uzak LOD kopyası KALDIRILDI: her blok için geometriyi ikinci kez üretiyordu (~yüz MB).
      // Uzakta da aynı örnekli (instanced) hi grubu gösterilir; blok görünürlüğü mesafeyle kapanır.
      this.kitMerged([], [], [], grpLo);
      grpLo.visible = false;
      // sokak hayatı: planlı yerleşim (semt tipine göre), blok başına tek çizim
      {
        const old = (i * 3 + j * 5) % 4 === 0, tidy = zone === 0 && !old;
        const list: PropPlace[] = [];
        // çöp: prosedürel kutu yerine gerçek Kenney modelleriyle (yerde, dokulu) serpilir
        const litterPlaces: [number, number, number, number, number][] = [];
        const SIDES: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        for (const [ox, oz] of SIDES) {
          const off = H + 1.05, ry = Math.atan2(ox, oz);
          for (let a = -28; a <= 28; a += 4.2) {
            const jit = (rnd() - 0.5) * 1.6, ax = a + jit;
            const px = bx + (ox !== 0 ? ox * off : ax), pz = bz + (oz !== 0 ? oz * off : ax);
            const r = rnd();
            if (onBoulevard(px, pz, 1.2)) continue; // bulvar üstünde sokak eşyası olmasın
            const put = (k: PropKind, rr = ry, dx = 0, dz = 0, rad = 0) => { list.push({ k, x: px + dx, z: pz + dz, ry: rr }); if (rad) this.col.addCirc({ x: px + dx, z: pz + dz, r: rad, h: 1 }); };
            if (r < (tidy ? 0.1 : 0.06)) put('bin', 0, 0, 0, 0.4);
            else if (r < (tidy ? 0.18 : 0.1)) put('bench', ry, 0, 0, 0.9);
            else if (r < 0.125 && Math.abs(a) > 14) put('hydrant', 0, 0, 0, 0.3);
            else if (r < 0.15) put('news', ry, 0, 0, 0.3);
            else if (r < 0.17 && tidy) put('rack', ry);
            else if (old && r < 0.24) put('dumpster', ry + Math.PI / 2, 0, 0, 1.0);
            else if (old && r < 0.31) put('crate', rnd() * 6, 0, 0, 0.35);
            // çöp: eski semtte çok, düzenli semtte az; kaldırım ve kenara dağılır
            const litter = old ? 3 : tidy ? 0.5 : 1.4;
            for (let q = 0; q < litter; q++) if (rnd() < (litter >= 1 ? 0.7 : litter)) {
              const lx = px + (rnd() - 0.5) * 3 + (ox !== 0 ? -ox * rnd() * 0.5 : 0);
              const lz = pz + (rnd() - 0.5) * 3 + (oz !== 0 ? -oz * rnd() * 0.5 : 0);
              if (onBoulevard(lx, lz, 0.8)) continue;
              litterPlaces.push([lx, 0.015, lz, rnd() * 6.28, 0.85 + rnd() * 0.4]);
            }
          }
        }
        // sokak mobilyası ve cephe detayı global listeye gider: tüm şehir TEK mesh
        for (const q of list) this.propAll.push(q);
        // çöp yerleri toplanır, tek seferde örneklenir (blok başına mesh yok → çizim çağrısı patlamaz)
        for (const lp of litterPlaces) if (this.litterAll.length < 420) this.litterAll.push(lp);
        for (const q of facades) this.propAll.push(q);
      }
      if (svc) {
        const p = places[0];
        signs.push({ x: (p.box.minX + p.box.maxX) / 2 - 0.6, z: p.box.maxZ + 0.14, y: 9, face: 2, text: svc.text, color: svc.sc, w: 14 });
        if (svc.label) this.spots.push({ id: ({ '5,4': 'hospital', '2,3': 'police', '6,4': 'gun', '5,2': 'clothes', '2,5': 'garage', '4,5': 'arcade', '3,6': 'cafe', '3,5': 'bank', '0,3': 'restaurant', '0,5': 'market', '1,2': 'barber', '7,5': 'gym', '7,2': 'firestation', '6,1': 'club' } as Record<string, string>)[key], x: bx, z: bz + H + 2, r: 3.4, label: svc.label, color: svc.sc, icon: svc.icon });
      }
    }
    // Bölge grupları: yakın detaylı, uzak düşük poligon (LOD kopyası yalnız bölge başına)
    for (const ch of this.cityChunks) {
      if (!ch) continue;
      const hg = new THREE.Group(), lg = new THREE.Group();
      for (const [name, e] of ch.hi) this.kitInstances(name, e.mats, { cast: true, colors: e.cols, parent: hg });
      for (const [name, e] of ch.lod) this.kitInstances(name, e.mats, { cast: false, colors: e.cols, parent: lg });
      ch.hiG = hg; ch.lodG = lg; hg.visible = false; lg.visible = false;
      this.scene.add(hg, lg);
    }
    if (this.floorMats.length) this.kitInstances('Floor_4x4', this.floorMats);
    // Sokak eşyasını 90 m'lik parçalara böl: görünmeyen parçalar frustum'a takılıp
    // çizilmez. Tek dev mesh bütün şehrin üçgenlerini her karede çiziyordu.
    if (this.propAll.length) {
      const tiles = new Map<string, PropPlace[]>();
      for (const q of this.propAll) {
        const k = `${Math.floor(q.x / 90)},${Math.floor(q.z / 90)}`;
        const l = tiles.get(k); if (l) l.push(q); else tiles.set(k, [q]);
      }
      for (const list of tiles.values()) { const sp = mergeProps(list, false); if (sp) this.scene.add(sp); }
    }
    this.propAll.length = 0; this.floorMats.length = 0;
    // Şehir tabanı: kaldırım/blok aralarında kalan ince boşluklardan deniz görünmesin.
    {
      const base = new THREE.Mesh(new THREE.PlaneGeometry(680, 680).rotateX(-Math.PI / 2),
        new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 1 }));
      base.position.set(0, -0.07, 0); base.receiveShadow = true; base.matrixAutoUpdate = false;
      base.updateMatrix(); this.scene.add(base);
    }
    // blok zeminleri tek InstancedMesh (Floor_4x4)

    // Sahil moteli (güvenli ev): Building_Small_1, cephe doğuya
    {
      const b = boxes[2], q = new THREE.Quaternion().setFromAxisAngle(up, Math.PI / 2);
      const x = -366 - b.max.z, z = -240 - (b.min.x + b.max.x) / 2 * 0 + (b.min.x + b.max.x) / 2;
      // döndürülmüş kutu: x' = z, z' = -x
      const mx = x - 0, mz = -240 + (b.min.x + b.max.x) / 2;
      void z;
      this.kitInstances('Building_Small_1', [new THREE.Matrix4().compose(new THREE.Vector3(mx, 0, mz), q, new THREE.Vector3(1, 1, 1))], { cast: true });
      col.addBox({ minX: mx + b.min.z, maxX: mx + b.max.z, minZ: mz - b.max.x, maxZ: mz - b.min.x, h: b.max.y });
      signs.push({ x: mx + b.max.z + 0.14, z: mz - (b.min.x + b.max.x) / 2, y: 5.6, face: 0, text: 'MOTEL PALMİYE', color: '#38e8ff', w: 8 });
    }

    // Tabelalar (dokulu levha)
    const tcache = new Map<string, THREE.CanvasTexture>();
    for (const s of signs) {
      const key = s.text + s.color;
      let t = tcache.get(key);
      if (!t) { t = this.signTex(s.text, s.color); tcache.set(key, t); }
      const mat = new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: 0xffffff });
      this.signMats.push(mat);
      const w = s.w, h = w / 4;
      const me = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      me.position.set(s.x, s.y, s.z);
      me.rotation.y = s.face === 0 ? Math.PI / 2 : s.face === 1 ? -Math.PI / 2 : s.face === 2 ? 0 : Math.PI;
      this.signMeshes.push(me);
      this.scene.add(me);
    }
  }

  /** Sokak detayları: yaya geçitleri, rögar kapakları, çatı ekipmanları.
   *  Hepsi örnekli (InstancedMesh) → tüm şehir için ~4 ek çizim çağrısı. */
  private buildStreetDetail() {
    const rnd = this.rnd;
    const dummy = new THREE.Object3D();
    const zebraGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const white = new THREE.MeshStandardMaterial({ color: 0xe4e7ea, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    const stripes = 7;
    const zebra = new THREE.InstancedMesh(zebraGeo, white, (NB + 1) * (NB + 1) * 4 * stripes);
    let zi = 0;
    for (let a = 0; a <= NB; a++) for (let b = 0; b <= NB; b++) {
      const x = roadC(a), z = roadC(b);
      for (let dir = 0; dir < 4; dir++) for (let s = 0; s < stripes; s++) {
        const off = -7.2 + s * 2.4;
        if (dir === 0) dummy.position.set(x + 13.5, 0.03, z + off);
        else if (dir === 1) dummy.position.set(x - 13.5, 0.03, z + off);
        else if (dir === 2) dummy.position.set(x + off, 0.03, z + 13.5);
        else dummy.position.set(x + off, 0.03, z - 13.5);
        const alongX = dir < 2;
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(alongX ? 4.4 : 0.8, 1, alongX ? 0.8 : 4.4);
        dummy.updateMatrix();
        zebra.setMatrixAt(zi++, dummy.matrix);
      }
    }
    zebra.count = zi; zebra.receiveShadow = true; zebra.computeBoundingSphere(); this.scene.add(zebra);
    const manholes = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0x2b2c30, roughness: 0.8, metalness: 0.4 }), 220);
    for (let i = 0; i < 220; i++) {
      const a = Math.floor(rnd() * (NB + 1)), b = Math.floor(rnd() * (NB + 1));
      const along = rnd() < 0.5;
      const x = along ? roadC(a) + (rnd() - 0.5) * 12 : roadC(a) + (rnd() - 0.5) * (P - 20);
      const z = along ? roadC(b) + (rnd() - 0.5) * (P - 20) : roadC(b) + (rnd() - 0.5) * 12;
      dummy.position.set(x, 0.025, z); dummy.rotation.set(0, rnd() * 3, 0); dummy.scale.setScalar(1); dummy.updateMatrix();
      manholes.setMatrixAt(i, dummy.matrix);
    }
    manholes.receiveShadow = true; manholes.computeBoundingSphere(); this.scene.add(manholes);
    const tanks: THREE.Matrix4[] = [], acs: THREE.Matrix4[] = [], ants: THREE.Matrix4[] = [];
    for (const [cx, cz, top, w, d] of this.roofSpots) {
      const r1 = rnd(), r2 = rnd();
      if (r1 < 0.34) {
        dummy.position.set(cx + (rnd() - 0.5) * Math.max(1, w - 3), top + 0.9, cz + (rnd() - 0.5) * Math.max(1, d - 3));
        dummy.rotation.set(0, rnd() * 3, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); tanks.push(dummy.matrix.clone());
      } else if (r1 < 0.8) {
        const n = 1 + Math.floor(rnd() * 2);
        for (let k = 0; k < n; k++) {
          dummy.position.set(cx + (rnd() - 0.5) * Math.max(1, w - 3), top + 0.35, cz + (rnd() - 0.5) * Math.max(1, d - 3));
          dummy.rotation.set(0, rnd() < 0.5 ? 0 : Math.PI / 2, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); acs.push(dummy.matrix.clone());
        }
      }
      if (r2 < 0.3) {
        dummy.position.set(cx + (rnd() - 0.5) * Math.max(1, w - 4), top + 1.6, cz + (rnd() - 0.5) * Math.max(1, d - 4));
        dummy.rotation.set(0, rnd() * 3, 0); dummy.scale.setScalar(1); dummy.updateMatrix(); ants.push(dummy.matrix.clone());
      }
    }
    const addInst = (geo: THREE.BufferGeometry, mat: THREE.Material, list: THREE.Matrix4[]) => {
      if (!list.length) return;
      const im = new THREE.InstancedMesh(geo, mat, list.length);
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); this.scene.add(im);
    };
    addInst(new THREE.CylinderGeometry(0.85, 0.95, 1.7, 12), new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.85, metalness: 0.15 }), tanks);
    addInst(new THREE.BoxGeometry(1.0, 0.7, 1.0), new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.6, metalness: 0.35 }), acs);
    addInst(new THREE.CylinderGeometry(0.04, 0.06, 3.2, 5).translate(0, 1.6, 0), new THREE.MeshStandardMaterial({ color: 0x6d7076, roughness: 0.5, metalness: 0.7 }), ants);
    this.roofSpots.length = 0;
  }

  private buildPark(bx: number, bz: number) {
    const grass = canvasTex(256, 256, (g) => { g.fillStyle = '#3b8a3c'; g.fillRect(0, 0, 256, 256); noise(g, 256, 256, 6000, 0.18); }, [8, 8]);
    const gm = new THREE.Mesh(new THREE.PlaneGeometry(64, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: grass, roughness: 1 }));
    gm.position.set(bx, 0.01, bz); gm.receiveShadow = true; this.scene.add(gm);
    // saksılar (Prop_Planter_Single) ve bariyer direkleri (Prop_Bollard): paket parçaları
    const pl: THREE.Matrix4[] = [], bo: THREE.Matrix4[] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2, x = bx + Math.cos(a) * 9, z = bz + Math.sin(a) * 9;
      pl.push(new THREE.Matrix4().makeTranslation(x, 0, z));
      this.col.addCirc({ x, z, r: 1.1, h: 0.6 });
    }
    for (let k = -12; k <= 12; k += 3) { bo.push(new THREE.Matrix4().makeTranslation(bx + k, 0, bz - 31)); bo.push(new THREE.Matrix4().makeTranslation(bx + k, 0, bz + 31)); }
    this.kitInstances('Prop_Planter_Single', pl, { cast: true });
    this.kitInstances('Prop_Bollard', bo, { cast: true });
    const rnd = this.rnd;
    for (let n = 0; n < 18; n++) {
      const a = (n / 18) * Math.PI * 2 + rnd() * 0.3, r = 13 + rnd() * 15;
      const x = bx + Math.cos(a) * r, z = bz + Math.sin(a) * r;
      if (Math.abs(x - bx) > 30 || Math.abs(z - bz) > 30) continue;
      if (n % 3) this.oakList.push([x, z, 0.9 + rnd() * 0.5]); else this.palms.push([x, z, 0.9 + rnd() * 0.5]);
    }
  }


  private buildTrafficLights() {
    const dummy = new THREE.Object3D();
    const cnt = (NB + 1) * (NB + 1) * 4;
    const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.11, 6.6, 6).translate(0, 3.3, 0), new THREE.MeshStandardMaterial({ color: 0x24262c, roughness: 0.6, metalness: 0.6 }), cnt);
    const house = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.55, metalness: 0.3 });
    const bodyZ = new THREE.InstancedMesh(new THREE.BoxGeometry(0.5, 1.42, 0.34).translate(0, 6.75, -0.3), house, cnt);
    const bodyX = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 1.42, 0.5).translate(-0.3, 6.75, 0), house, cnt);
    // üç katman: kırmızı / sarı / yeşil (gerçek trafik ışığı gibi, biri yanar)
    const mk = (axis: 'z' | 'x', i: number) => new THREE.InstancedMesh(
      (axis === 'z' ? new THREE.BoxGeometry(0.3, 0.3, 0.1) : new THREE.BoxGeometry(0.1, 0.3, 0.3))
        .translate(axis === 'z' ? 0 : -0.53, 6.75 + (i - 1) * 0.44, axis === 'z' ? -0.53 : 0),
      axis === 'z' ? this.tlZ[i] : this.tlX[i], cnt,
    );
    const zs = [0, 1, 2].map((i) => mk('z', i)), xs = [0, 1, 2].map((i) => mk('x', i));
    let k = 0;
    for (let a = 0; a <= NB; a++) for (let b = 0; b <= NB; b++) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = roadC(a) + sx * 11, z = roadC(b) + sz * 11;
      dummy.position.set(x, 0, z); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      pole.setMatrixAt(k, dummy.matrix); bodyZ.setMatrixAt(k, dummy.matrix); bodyX.setMatrixAt(k, dummy.matrix);
      for (const im of [...zs, ...xs]) im.setMatrixAt(k, dummy.matrix);
      k++;
      const cc: Circ = { x, z, r: 0.25, h: 7 };
      this.col.addCirc(cc);
      this.breakables.push({ kind: 'signal', i: k, x, z, c: cc, dead: false });
    }
    this.signalMeshes = [pole, bodyZ, bodyX, ...zs, ...xs];
    this.scene.add(pole, bodyZ, bodyX, ...zs, ...xs);
    for (const im of this.signalMeshes) im.computeBoundingSphere();
  }

  /** Nehir: şehrin kuzey kenarında doğu-batı kanal; her kuzey-güney yolunda köprü.
   *  Köprü güvertesi ve kanal yatağı physics içinde (onBridge/inRiver) tanımlı. */
  private buildRiver() {
    const { z0, z1 } = RIVER, cz = (z0 + z1) / 2, wid = z1 - z0;
    const rnd = this.rnd;
    // kanal suyu (okyanus shader'ının aynısı)
    const water = new THREE.Mesh(new THREE.PlaneGeometry(760, wid + 8).rotateX(-Math.PI / 2), this.waterMat);
    water.position.set(0, WATER_Y + 0.03, cz);
    this.scene.add(water);
    // kanal duvarları + yatak
    const stone = new THREE.MeshStandardMaterial({ color: 0x6a6a62, roughness: 0.92 });
    for (const zc of [z0 - 0.5, z1 + 0.5]) {
      const w = new THREE.Mesh(new THREE.BoxGeometry(760, 2.2, 1.2), stone);
      w.position.set(0, -1.1, zc); w.receiveShadow = true; this.scene.add(w);
    }
    // köprüler: örnekli (9 köprü = 5 çizim)
    const deckGeo = new THREE.BoxGeometry(ROAD_HALF * 2 + 3, 0.55, wid + 6);
    const deck = new THREE.InstancedMesh(deckGeo, new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.85 }), NB + 1);
    const railGeo = new THREE.BoxGeometry(0.32, 1.05, wid + 6);
    const rails = new THREE.InstancedMesh(railGeo, new THREE.MeshStandardMaterial({ color: 0x8d939a, roughness: 0.45, metalness: 0.6 }), (NB + 1) * 2);
    const postGeo = new THREE.BoxGeometry(0.14, 1.05, 0.14);
    const posts = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: 0x6f757c, roughness: 0.5, metalness: 0.5 }), (NB + 1) * 14);
    const dummy = new THREE.Object3D();
    let d = 0, r = 0, p = 0;
    for (let k = 0; k <= NB; k++) {
      const x = roadC(k);
      dummy.position.set(x, -0.28, cz); dummy.rotation.set(0, 0, 0); dummy.updateMatrix(); deck.setMatrixAt(d++, dummy.matrix);
      for (const sx of [-1, 1]) {
        const rx = x + sx * (ROAD_HALF + 0.7);
        dummy.position.set(rx, 0.55, cz); dummy.updateMatrix(); rails.setMatrixAt(r++, dummy.matrix);
        for (let i = 0; i < 7; i++) {
          dummy.position.set(rx, 0.55, z0 - 2 + i * ((wid + 4) / 6)); dummy.updateMatrix(); posts.setMatrixAt(p++, dummy.matrix);
        }
      }
      // köprü ayağı (nehir yatağında)
      for (const zc of [z0 + 3, z1 - 3]) this.col.addBox({ minX: x - ROAD_HALF * 0.8, maxX: x + ROAD_HALF * 0.8, minZ: zc - 0.6, maxZ: zc + 0.6, h: 3 });
    }
    for (const im of [deck, rails, posts]) { im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); this.scene.add(im); }
    // nehir kenarında taşlar (örnekli: tek çizim)
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rocks = new THREE.InstancedMesh(rockGeo, stone, 26);
    let ri = 0;
    for (let i = 0; i < 26; i++) {
      const x = -370 + rnd() * 740, zc = rnd() < 0.5 ? z0 - 1.6 - rnd() * 6 : z1 + 1.6 + rnd() * 6;
      if (onBridge(x, zc)) continue;
      const s = 0.6 + rnd() * 1.1;
      dummy.position.set(x, groundHeight(x, zc) + s * 0.4, zc);
      dummy.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3); dummy.scale.setScalar(s); dummy.updateMatrix();
      rocks.setMatrixAt(ri++, dummy.matrix);
    }
    rocks.count = ri; rocks.castShadow = true; rocks.receiveShadow = true;
    rocks.computeBoundingSphere(); this.scene.add(rocks);
  }

  /** Banliyö mahalleleri: şehir ızgarasının dışında ayrı müstakil evler (paket binaları),
   *  bahçe çiti ve ön patika. Izgara tekrarı yok; her ev ayrı konum/açı/boyutta. */
  private buildSuburbHouses() {
    if (!glbReady()) return;
    const rnd = this.rnd;
    const kinds = ['k_building_a', 'k_building_b', 'k_building_c', 'k_building_d', 'k_building_e', 'k_building_f', 'k_building_g', 'k_building_h'];
    const spots: Record<string, [number, number, number, number, number][]> = {};
    const fence: [number, number, number, number, number][] = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < 44; i++) {
      const side = Math.floor(rnd() * 4);
      let x = 0, z = 0;
      if (side === 0) { x = -352 + rnd() * 700; z = 316 + rnd() * 18; }
      else if (side === 1) { x = 328 + rnd() * 20; z = -330 + rnd() * 660; }
      else if (side === 2) { x = -358 + rnd() * 20; z = -330 + rnd() * 660; }
      else { x = -352 + rnd() * 700; z = -338 + rnd() * 18; }
      if (inRiver(x, z) || inRiver(x, z - 8) || inRiver(x, z + 8) || isCoastalDistrict(x, z)) continue;
      // Deniz üstü ev yok: bahçe köşeleri de karada olmalı (dört köşede suya taşan evler vardı).
      if (shoreDist(x, z) > 0.01 || shoreDist(x + 7, z) > 0.01 || shoreDist(x - 7, z) > 0.01 ||
          shoreDist(x, z + 7) > 0.01 || shoreDist(x, z - 7) > 0.01) continue;
      // yola ve diğer evlere çok yaklaşma
      let ok = true;
      for (let k = 0; k <= NB; k++) if (Math.abs(x - roadC(k)) < 16 || Math.abs(z - roadC(k)) < 16) { ok = false; break; }
      if (!ok) continue;
      const kind = kinds[Math.floor(rnd() * kinds.length)];
      const h = 5.5 + rnd() * 4.5, sc = 0.9 + rnd() * 0.3, y = groundHeight(x, z);
      (spots[kind] ||= []).push([x, y, z, side % 2 ? Math.PI / 2 : 0, sc]);
      // bahçe çiti (dört kenar) + kapı boşluğu
      const w = 9, d = 8, hy = 0.55;
      for (const [ox, oz, ry2, len] of [[0, -d / 2, 0, w], [0, d / 2, 0, w], [-w / 2, 0, Math.PI / 2, d], [w / 2, 0, Math.PI / 2, d]] as [number, number, number, number][]) {
        dummy.position.set(x + ox, groundHeight(x + ox, z + oz) + hy, z + oz);
        dummy.rotation.set(0, ry2, 0); dummy.scale.set(len, 1.1, 0.18); dummy.updateMatrix();
        fence.push([dummy.matrix.elements[12], dummy.matrix.elements[13], dummy.matrix.elements[14], ry2, len]);
      }
      this.col.addBox({ minX: x - 3.6, maxX: x + 3.6, minZ: z - 3.2, maxZ: z + 3.2, h: h * 0.9 });
    }
    for (const k of kinds) {
      const pl = spots[k];
      if (!pl || !pl.length) continue;
      const g = instProp(k, 6.5, pl, true);
      if (g) this.scene.add(g);
    }
    // çitler tek çizim
    if (fence.length) {
      const fg = new THREE.BoxGeometry(1, 1, 1);
      const im = new THREE.InstancedMesh(fg, new THREE.MeshStandardMaterial({ color: 0x6a5a48, roughness: 0.9 }), fence.length);
      fence.forEach(([fx, fy, fz, ry2, len], i) => {
        dummy.position.set(fx, fy, fz); dummy.rotation.set(0, ry2, 0); dummy.scale.set(len, 1.1, 0.18); dummy.updateMatrix();
        im.setMatrixAt(i, dummy.matrix);
      });
      im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere(); this.scene.add(im);
    }
  }

  /** Yeni mahalle (Polyfork, CC BY 4.0): güneyde tuğla apartmanlar, karşı kıyıda ofis kuleleri,
   *  sahil bulvarında park hâlinde motosikletler ve güneyde yedek motor. */
  private buildNewDistrict() {
    if (!glbReady()) return;
    const ten: [number, number, number, number, number][] = [];
    const tenC: [number, number, number, number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const x = -270 + i * 56, z = 352;
      (i % 2 ? tenC : ten).push([x, groundHeight(x, z), z, 0, 1]);
      this.col.addBox({ minX: x - 5, maxX: x + 5, minZ: z - 5, maxZ: z + 5, h: 17 });
    }
    const gt = instProp('k_Tenement', 17.5, ten, true); if (gt) this.scene.add(gt);
    const gc = instProp('k_TenementCorner', 17.5, tenC, true); if (gc) this.scene.add(gc);
    // Ofis kuleleri denizin ortasında (x ≈ −548) yüzüyordu; doğu kıyısındaki karaya alındı.
    const towers: [number, number, number, number, number][] = [];
    for (let i = 0; i < 5; i++) {
      const tx = 452 + (i % 2) * 26, tz = -260 + i * 130;
      towers.push([tx, groundHeight(tx, tz), tz, i * 0.7, 1]);
    }
    const tw = instProp('k_OfficeTower', 42, towers, false); if (tw) this.scene.add(tw);
    const motos: [number, number, number, number, number][] = [[-344, 0, -130, 0.2, 1], [-344, 0, -46, -0.15, 1], [-344, 0, 58, 0.1, 1], [-344, 0, 142, -0.2, 1]];
    const mp = instProp('c_Motorcycle', 1.15, motos.map(([x, , z, r, s]) => [x, groundHeight(x, z), z, r, s] as [number, number, number, number, number]), true);
    if (mp) this.scene.add(mp);
    const eng = instProp('k_EngineSpare', 1.5, [[-252, groundHeight(-252, 334), 334, 0.5, 1]], true);
    if (eng) this.scene.add(eng);
    this.col.addBox({ minX: -254, maxX: -250, minZ: 332, maxZ: 336, h: 1.6 });
  }

  private litterAll: [number, number, number, number, number][] = [];
  /** Çatı detayları: [x, z, çatı yüksekliği, genişlik, derinlik]. Su deposu/klima/anten. */
  private roofSpots: [number, number, number, number, number][] = [];
  // Şehir 9 bölgeye ayrılır: her bölge kendi örnekli grubuyla gelir, yakınken detaylı (hi),
  // uzakken düşük poligonlu (lod) çizilir. Böylece çağrı da üçgen de düşük kalır.
  private cityChunks: ({ x: number; z: number; hi: Map<string, { mats: THREE.Matrix4[]; cols: THREE.Color[] }>; lod: Map<string, { mats: THREE.Matrix4[]; cols: THREE.Color[] }>; hiG?: THREE.Group; lodG?: THREE.Group } | null)[] = [];
  private floorMats: THREE.Matrix4[] = [];
  private propAll: PropPlace[] = [];
  /** Tüm çöp tek seferde, model başına tek örnekli mesh (≤6 çizim çağrısı). */
  private buildLitter() {
    if (!glbReady() || !this.litterAll.length) return;
    const kinds = ['k_fries', 'k_donut', 'k_hot_dog', 'k_taco', 'k_cupcake', 'k_pizza'];
    for (let i = 0; i < kinds.length; i++) {
      const part = this.litterAll.filter((_, q) => q % kinds.length === i);
      if (!part.length) continue;
      // Düz yiyecek modelleri yükseklikle ölçeklenince dev pizza oluyordu; genişlikle ölçekle.
      const im = instProp(kinds[i], 0.3, part, false, 'xz');
      if (im) this.scene.add(im);
    }
  }

  // ---------- Lambalar & palmiyeler ----------
  private buildLampsAndPalms() {
    const rnd = this.rnd;
    const inTunnel = (x: number, z: number) => x > -160 && x < -94 && Math.abs(z - roadC(2)) < 12;
    for (let k = 0; k <= NB; k++) {
      const c = roadC(k);
      for (let a = 0; a < NB; a++) {
        const base = roadC(a);
        for (const t of [21, 63]) for (const sd of [-1, 1]) {
          const along = base + t;
          if (!inTunnel(along, c + sd * 8.4)) this.lamps.push({ x: along, z: c + sd * 8.4, ang: sd > 0 ? Math.PI : 0 }); // yatay yol; kol yola doğru
          if (!inTunnel(c + sd * 8.4, along)) this.lamps.push({ x: c + sd * 8.4, z: along, ang: sd > 0 ? Math.PI / 2 : -Math.PI / 2 });
        }
        if (rnd() < 0.75) {
          for (const sd of [-1, 1]) {
            if (rnd() < 0.6 && !inTunnel(base + 42, c + sd * 8.4)) this.palms.push([base + 42 + (rnd() - 0.5) * 4, c + sd * 8.4, 0.9 + rnd() * 0.4]);
            if (rnd() < 0.6 && !inTunnel(c + sd * 8.4, base + 42)) this.palms.push([c + sd * 8.4, base + 42 + (rnd() - 0.5) * 4, 0.9 + rnd() * 0.4]);
          }
        }
      }
    }
    // kıyı palmiyeleri
    for (let n = 0; n < 60; n++) this.palms.push([-352 - rnd() * 30, -330 + rnd() * 660, 1 + rnd() * 0.5]);
    for (let n = 0; n < 40; n++) this.palms.push([-330 + rnd() * 660, 352 + rnd() * 16, 1 + rnd() * 0.5]);
    for (let n = 0; n < 40; n++) this.palms.push([-330 + rnd() * 660, -352 - rnd() * 16, 1 + rnd() * 0.5]);

    const dummy = new THREE.Object3D();
    // Lamba direkleri
    const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 7.5, 0), new THREE.Vector3(0.12, 8.05, 0), new THREE.Vector3(0.7, 8.4, 0), new THREE.Vector3(1.35, 8.3, 0)]);
    const poleGeo = mergeGeometries([
      new THREE.CylinderGeometry(0.26, 0.32, 0.45, 10).translate(0, 0.22, 0),        // kaide
      new THREE.CylinderGeometry(0.2, 0.2, 0.18, 10).translate(0, 0.54, 0),          // yaka
      new THREE.CylinderGeometry(0.07, 0.14, 7.2, 10).translate(0, 4.2, 0),          // konik direk
      new THREE.TubeGeometry(curve, 10, 0.05, 6, false),                              // kıvrık kol
      new THREE.BoxGeometry(1.0, 0.1, 0.42).translate(1.5, 8.34, 0),                  // başlık kapağı
      new THREE.BoxGeometry(0.9, 0.06, 0.36).translate(1.5, 8.22, 0),                 // gövde
    ].map((g) => g.index ? g.toNonIndexed() : g))!;
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.45, metalness: 0.75 }), this.lamps.length);
    const heads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.76, 0.04, 0.3).translate(1.5, 8.17, 0), this.lampMat, this.lamps.length);
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(26, 26).rotateX(-Math.PI / 2), this.poolMat, this.lamps.length);
    pools.renderOrder = 5;
    const haloGeo = mergeGeometries([new THREE.PlaneGeometry(4.4, 4.4).translate(1.5, 8.1, 0), new THREE.PlaneGeometry(4.4, 4.4).rotateY(Math.PI / 2).translate(1.5, 8.1, 0)].map((g) => g.toNonIndexed()))!;
    const halos = new THREE.InstancedMesh(haloGeo, this.haloMat, this.lamps.length); halos.frustumCulled = false; halos.renderOrder = 6;
    // Direkler gölge ATMaz: 576 örnek × yüzlerce üçgen her gölge geçişinde yeniden çiziliyordu,
    // gölgesi neredeyse görünmüyor. Lamba başlıkları ve binalar gölge atmaya devam eder.
    poles.castShadow = false;
    this.lamps.forEach((l, i) => {
      dummy.position.set(l.x, 0, l.z); dummy.rotation.set(0, l.ang, 0); dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix); heads.setMatrixAt(i, dummy.matrix); halos.setMatrixAt(i, dummy.matrix);
      dummy.position.set(l.x + Math.cos(l.ang) * 1.3, 0.2, l.z - Math.sin(l.ang) * 1.3); dummy.rotation.set(0, 0, 0); dummy.updateMatrix();
      pools.setMatrixAt(i, dummy.matrix);
      const cc: Circ = { x: l.x, z: l.z, r: 0.25, h: 8 };
      this.col.addCirc(cc);
      this.breakables.push({ kind: 'lamp', i, x: l.x, z: l.z, c: cc, dead: false });
    });
    this.lampMeshes = [poles, heads, halos, pools];
    this.scene.add(poles, heads, pools, halos);
    for (const im of [poles, heads, pools]) im.computeBoundingSphere();

    // Palmiyeler: Kenney tree_palm (CC0) GLB, instanced; GLB yoksa prosedürel yedek
          const glbPalms = glbReady() ? instProp('k_tree_palm', 9, this.palms.map(([x, z, s]) => [x, 0, z, rnd() * 6.28, s] as [number, number, number, number, number]), false) : null;
    if (glbPalms) { this.scene.add(glbPalms); this.palms.forEach(([x, z]) => this.col.addCirc({ x, z, r: 0.45, h: 12 })); }
    else {
    const trunkG = new THREE.CylinderGeometry(0.16, 0.3, 9, 7).translate(0, 4.5, 0);
    const fr: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 9; k++) {
      const pos: number[] = [], idx: number[] = [];
      const seg = 7;
      for (let s = 0; s <= seg; s++) {
        const t = s / seg, z = t * 4.8, y = 9.0 + 0.9 * t - 2.8 * t * t, hw = 0.7 * (1 - 0.85 * t) * (0.6 + 0.8 * Math.sin(Math.min(1, t * 3) * 1.6));
        pos.push(-hw, y, z, hw, y - 0.12, z);
        if (s < seg) idx.push(s * 2, s * 2 + 1, s * 2 + 2, s * 2 + 1, s * 2 + 3, s * 2 + 2);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
      g.rotateY((k / 9) * Math.PI * 2 + (k % 2) * 0.2);
      fr.push(g);
    }
    const frondG = mergeGeometries(fr)!;
    const n = this.palms.length;
    const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x7a5632, roughness: 0.95 }), n);
    const fronds = new THREE.InstancedMesh(frondG, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, side: THREE.DoubleSide }), n);
    // Palmiye gölgesi menzili şehrin tamamını kapsıyordu; gövde/yonca gölgesi kapatıldı.
    trunks.castShadow = false; fronds.castShadow = false;
    const cc = new THREE.Color();
    this.palms.forEach(([x, z, s], i) => {
      dummy.position.set(x, 0, z); dummy.rotation.set((rnd() - 0.5) * 0.12, rnd() * 6.28, (rnd() - 0.5) * 0.12); dummy.scale.setScalar(s); dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix); fronds.setMatrixAt(i, dummy.matrix);
      cc.setHSL(0.27 + rnd() * 0.06, 0.55, 0.22 + rnd() * 0.1); fronds.setColorAt(i, cc);
      this.col.addCirc({ x, z, r: 0.45, h: 12 });
    });
    this.scene.add(trunks, fronds);
    trunks.computeBoundingSphere(); fronds.computeBoundingSphere();
    }
    this.buildGreenery();
    this.buildSkyline();
    this.buildShips();
  }

  // ---------- Yat + kargo gemisi (kargo: netforge CC0 GLB; yat: prosedürel) ----------
  private buildShips() {
    const yacht = (len: number, hull: number) => {
      const g = new THREE.Group(), w = len * 0.26, h = len * 0.1;
      const white = new THREE.MeshStandardMaterial({ color: 0xf5f7fa, roughness: 0.35, metalness: 0.1 }), dark = new THREE.MeshStandardMaterial({ color: 0x14202c, roughness: 0.15, metalness: 0.6 }), teak = new THREE.MeshStandardMaterial({ color: 0xa8794a, roughness: 0.8 });
      const sh = new THREE.Shape(); sh.moveTo(-len / 2, -w / 2); sh.lineTo(len * 0.18, -w / 2); sh.quadraticCurveTo(len * 0.42, -w * 0.4, len / 2, 0); sh.quadraticCurveTo(len * 0.42, w * 0.4, len * 0.18, w / 2); sh.lineTo(-len / 2, w / 2); sh.closePath();
      const hg = new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false }); hg.rotateX(-Math.PI / 2);
      const hm = new THREE.Mesh(hg, new THREE.MeshStandardMaterial({ color: hull, roughness: 0.4 })); hm.position.y = -h * 0.35; g.add(hm);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(len * 0.8, 0.08, w * 0.9), teak); deck.position.set(-len * 0.04, h * 0.66, 0); g.add(deck);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(len * 0.4, h * 0.8, w * 0.7), white); cab.position.set(-len * 0.08, h * 1.05, 0); g.add(cab);
      const win = new THREE.Mesh(new THREE.BoxGeometry(len * 0.41, h * 0.26, w * 0.72), dark); win.position.set(-len * 0.08, h * 1.1, 0); g.add(win);
      const fly = new THREE.Mesh(new THREE.BoxGeometry(len * 0.24, h * 0.6, w * 0.55), white); fly.position.set(-len * 0.12, h * 1.75, 0); g.add(fly);
      const winf = new THREE.Mesh(new THREE.BoxGeometry(len * 0.245, h * 0.2, w * 0.56), dark); winf.position.set(-len * 0.12, h * 1.8, 0); g.add(winf);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, h * 2.2, 6), white); mast.position.set(-len * 0.12, h * 3.0, 0); g.add(mast);
      g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      return g;
    };
    const place = (o: THREE.Object3D, x: number, z: number, ry: number) => { o.position.set(x, WATER_Y + 0.35, z); o.rotation.y = ry; this.scene.add(o); };
    place(yacht(26, 0x1c3a5e), -505, -150, 0.15); place(yacht(18, 0xf5f7fa), -490, 118, -0.1); place(yacht(34, 0x2a2f36), -560, 60, 0.4);
  }


  // ---------- Çalı/meşe (parklar, kıyı şeridi) + doğu banliyö evleri (Kenney CC0 GLB) ----------
  private buildGreenery() {
    if (!glbReady()) return;
    const rnd = this.rnd;
    const oaks: [number, number, number, number, number][] = [], bushes: [number, number, number, number, number][] = [], fat: [number, number, number, number, number][] = [];
    for (let bi = 0; bi < NB; bi++) for (let bj = 0; bj < NB; bj++) {
      if (rnd() > 0.35) continue;
      const bx = blockC(bi), bz = blockC(bj);
      for (let k = 0; k < 3; k++) { const x = bx + (rnd() - 0.5) * 50, z = bz + (rnd() - 0.5) * 50; if (Math.hypot(x - bx, z - bz) < 18) continue; bushes.push([x, 0, z, rnd() * 6.28, 0.8 + rnd() * 0.6]); }
    }
    for (const [x, z, sc] of this.oakList) oaks.push([x, 0, z, rnd() * 6.28, sc]);
    for (let n = 0; n < 30; n++) fat.push([-330 + rnd() * 660, 0, 346 + rnd() * 6, rnd() * 6.28, 0.9 + rnd() * 0.5]);
    for (const [name, h, list, r] of [['k_tree_oak', 8, oaks, 0.6], ['k_tree_fat', 6, fat, 0.6], ['k_bush_large', 1.4, bushes, 0.5]] as const) {
      // AĞAÇ GÖLGESİ zayıf GPU'da kapalı: gölge geçişinde tüm şehir ağaçları yeniden
      // çiziliyordu (ağaçlar FPS düşürüyor şikâyeti).
      const g = instProp(name, h, list as any, !this.lowGpu); if (g) this.scene.add(g);
      if (r === 0.6) (list as any).forEach(([x, , z]: number[]) => this.col.addCirc({ x, z, r: 0.5, h: 8 }));
    }

  }

  // ---------- Karşı kıyı gökdelen silueti (ulaşılamaz arka plan; sis dışı, hafif mavi hava perspektifi) ----------
  private buildSkyline() {
    if (!glbReady()) return;
    const rnd = this.rnd, names = ['k_skyscraper_a', 'k_skyscraper_b', 'k_skyscraper_c'];
    const land = new THREE.Mesh(new THREE.PlaneGeometry(1300, 70).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x4a5566, fog: false }));
    for (const zs of [-1, 1]) {
      const l = land.clone(); l.position.set(0, WATER_Y + 0.35, zs * 595); this.scene.add(l);
      const by = new Map<string, [number, number, number, number, number][]>();
      for (let x = -620; x < 620; x += 14 + rnd() * 20) {
        const nm = names[Math.floor(rnd() * 3)]; if (!by.has(nm)) by.set(nm, []);
        const z = zs * (580 + rnd() * 25), hs = 0.8 + Math.pow(rnd(), 1.8) * 1.9;
        by.get(nm)!.push([x, WATER_Y + 0.3, z, rnd() < 0.5 ? 0 : Math.PI, hs]);
      }
      by.forEach((pl, nm) => {
        const g = instProp(nm, 90, pl, false); if (!g) return;
        g.traverse((o) => { const m = o as THREE.InstancedMesh; if (!m.isInstancedMesh) return; const mt = (m.material as THREE.MeshStandardMaterial).clone(); mt.fog = false; mt.color.multiply(new THREE.Color(0x8fa3c4)); mt.roughness = 1; mt.metalness = 0; m.material = mt; });
        this.scene.add(g);
      });
    }
  }

  // ---------- Plaj, iskele, tekneler ----------
  private buildBeach() {
    const rnd = this.rnd;
    // Tahta doku: şeritler yol BOYUNCA uzanır (genişlik ayrımı u ekseni), ek yerleri
    // her şeritte rastgele kaydırılır → gerçek tahta yol okunur, sürekli şerit değil.
    const plank = canvasTex(128, 128, (g) => {
      g.fillStyle = '#8a6a48'; g.fillRect(0, 0, 128, 128);
      const planks = 6, pw = 128 / planks;
      for (let i = 0; i < planks; i++) {
        const t = 0.86 + Math.random() * 0.2;
        g.fillStyle = `rgb(${Math.min(255, 138 * t) | 0},${Math.min(255, 106 * t) | 0},${Math.min(255, 72 * t) | 0})`;
        g.fillRect(i * pw + 1, 0, pw - 2, 128);
        // ek yeri (but joint): şerit içinde rastgele konumda, komşu şeritten kaydırmalı
        const jy = Math.floor(Math.random() * 128);
        g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(i * pw + 1, jy, pw - 2, 2);
        // damar çizgileri
        for (let k = 0; k < 5; k++) { g.fillStyle = `rgba(0,0,0,${0.05 + Math.random() * 0.08})`; g.fillRect(i * pw + 1, Math.random() * 128, 1, 20 + Math.random() * 60); }
      }
      g.fillStyle = 'rgba(0,0,0,0.5)';
      for (let i = 0; i <= planks; i++) g.fillRect(i * pw - 1, 0, 2, 128);
      noise(g, 128, 128, 700, 0.14);
    }, [2, 150]);
    // Tahta yürüyüş yolu kumsalda kalır; en batıdaki yol koridoruyla (−347,7) çakışmaz,
    // böylece arabalar tahta yolun üstünden geçmez.
    const bw = new THREE.Mesh(new THREE.BoxGeometry(12, 0.3, 660), new THREE.MeshStandardMaterial({ map: plank, roughness: 0.9 }));
    bw.position.set(-356, 0.1, 0); bw.receiveShadow = true; this.scene.add(bw);
    // kenar kapama + korkuluk dikmeleri: düz tahta şerit yerine gerçek bir iskele kenarı
    const trimM = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.95 });
    const bwPostM = new THREE.MeshStandardMaterial({ color: 0x7a5230, roughness: 0.95 });
    for (const sx of [-1, 1]) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.34, 660), trimM);
      trim.position.set(-356 + sx * 6.05, 0.22, 0); trim.receiveShadow = true; this.scene.add(trim);
      const postG = new THREE.CylinderGeometry(0.07, 0.07, 0.62, 6);
      for (let z = -324; z <= 324; z += 27) {
        const p = new THREE.Mesh(postG, bwPostM); p.position.set(-356 + sx * 6.0, 0.55, z); p.castShadow = true; this.scene.add(p);
      }
    }
    // iskele
    const pierTex = plank.clone(); pierTex.repeat.set(30, 1); pierTex.needsUpdate = true;
    const pier = new THREE.Mesh(new THREE.BoxGeometry(62, 0.3, 7), new THREE.MeshStandardMaterial({ map: pierTex, roughness: 0.9 }));
    pier.position.set(-455, 0.3, -100); pier.receiveShadow = true; pier.castShadow = true; this.scene.add(pier);
    const postG = new THREE.CylinderGeometry(0.22, 0.22, 4, 8);
    const postM = new THREE.MeshStandardMaterial({ color: 0x4a3622, roughness: 1 });
    for (let x = -484; x < -425; x += 6) for (const sz of [-3.2, 3.2]) { const p = new THREE.Mesh(postG, postM); p.position.set(x, -1.5, -100 + sz); this.scene.add(p); }
    for (let x = -480; x < -426; x += 9) for (const sz of [-3.3, 3.3]) {
      const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.4, 6), new THREE.MeshStandardMaterial({ color: 0x222 }));
      pl.position.set(x, 2.1, -100 + sz); this.scene.add(pl);
      const hd = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), this.lampMat); hd.position.set(x, 3.9, -100 + sz); this.scene.add(hd);
    }
    const ps = this.signTex('OKYANUS İSKELESİ', '#ff3fa4');
    const psm = new THREE.MeshBasicMaterial({ map: ps, toneMapped: false }); this.signMats.push(psm);
    const psp = new THREE.Mesh(new THREE.PlaneGeometry(12, 3), psm); psp.position.set(-428, 4.2, -100); psp.rotation.y = Math.PI / 2; this.scene.add(psp);
    const psp2 = psp.clone(); psp2.rotation.y = -Math.PI / 2; psp2.position.x = -428.1; this.scene.add(psp2);
    // şemsiyeler
    const umbG = new THREE.ConeGeometry(2.1, 0.9, 10).translate(0, 2.6, 0), poleG = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 5).translate(0, 1.3, 0);
    const umbCols = [0xff4fa0, 0x30d0e8, 0xffb020, 0xffffff, 0xa060ff];
    for (let n = 0; n < 22; n++) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(umbG, new THREE.MeshStandardMaterial({ color: umbCols[n % 5], roughness: 0.7 })), new THREE.Mesh(poleG, new THREE.MeshStandardMaterial({ color: 0xdddddd })));
      g.position.set(-366 - rnd() * 12, 0, -300 + rnd() * 600); g.children[0].castShadow = true; this.scene.add(g);
      const tw = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.04, 2.2), new THREE.MeshStandardMaterial({ color: umbCols[(n + 2) % 5] }));
      tw.position.set(g.position.x + 1.8, 0.03, g.position.z); this.scene.add(tw);
    }
    // plaj barı
    {
      const hut = new THREE.Group();
      const wallM = new THREE.MeshStandardMaterial({ color: 0xc89a62, roughness: 0.9 }), thatchM = new THREE.MeshStandardMaterial({ color: 0xb8923a, roughness: 1 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(8, 3, 5), wallM); body.position.y = 1.5; body.castShadow = true;
      const roofM = new THREE.Mesh(new THREE.ConeGeometry(6.4, 2.4, 4).rotateY(Math.PI / 4), thatchM); roofM.position.y = 4.2; roofM.castShadow = true;
      const counter = new THREE.Mesh(new THREE.BoxGeometry(8.4, 0.2, 1.4), new THREE.MeshStandardMaterial({ color: 0x5a3820 })); counter.position.set(0, 1.1, 3.1);
      hut.add(body, roofM, counter);
      const sm = new THREE.MeshBasicMaterial({ map: this.signTex('PLAJ BAR', '#38e8ff'), toneMapped: false }); this.signMats.push(sm);
      const sp = new THREE.Mesh(new THREE.PlaneGeometry(4.5, 1.1), sm); sp.position.set(0, 3.1, 2.55); hut.add(sp);
      hut.position.set(-368, 0, 100); hut.rotation.y = Math.PI / 2; this.scene.add(hut);
      this.col.addBox({ minX: -372.5, maxX: -363.5, minZ: 96, maxZ: 104, h: 3 });
    }
    // voleybol filesi
    {
      const pm = new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.6 });
      for (const dz of [-4.5, 4.5]) { const pl = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 2.4, 6), pm); pl.position.set(-375, 1.2, -60 + dz); pl.castShadow = true; this.scene.add(pl); }
      const net = new THREE.Mesh(new THREE.PlaneGeometry(9, 0.9), new THREE.MeshBasicMaterial({ color: 0xf0f0f0, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
      net.rotation.y = Math.PI / 2; net.position.set(-375, 2.0, -60); this.scene.add(net);
    }
    // kayalar & iskele şamandıraları
    {
      const rm = new THREE.MeshStandardMaterial({ color: 0x6b6258, roughness: 1 });
      for (let n = 0; n < 16; n++) { const r = new THREE.Mesh(new THREE.DodecahedronGeometry(0.8 + rnd() * 1.4), rm); r.position.set(-390 - rnd() * 18, -0.6 + rnd() * 0.3, -340 + rnd() * 680); r.castShadow = true; this.scene.add(r); }
    }
    // cankurtaran kuleleri
    for (const z of [-180, 140]) {
      const tw = new THREE.Group();
      const m1 = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.6 }), m2 = new THREE.MeshStandardMaterial({ color: 0xe8403a, roughness: 0.6 });
      const cab = new THREE.Mesh(new THREE.BoxGeometry(3, 2.2, 3), m1); cab.position.y = 3.6; cab.castShadow = true;
      const rf = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.2, 3.6), m2); rf.position.y = 4.8;
      tw.add(cab, rf);
      for (const [sx, sz] of [[-1.3, -1.3], [1.3, -1.3], [-1.3, 1.3], [1.3, 1.3]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.15, 2.6, 0.15), m1); l.position.set(sx, 1.3, sz); tw.add(l); }
      tw.position.set(-372, 0, z); this.scene.add(tw);
      this.col.addBox({ minX: -373.6, maxX: -370.4, minZ: z - 1.6, maxZ: z + 1.6, h: 5 });
    }
    // yatlar: V-kaburga hull + süperstrüktür + cam bandı + korkuluk + radar direği
    const hullM = new THREE.MeshStandardMaterial({ color: 0xf4f6fa, roughness: 0.25, metalness: 0.2 });
    const glassM = new THREE.MeshStandardMaterial({ color: 0x0b1620, roughness: 0.05, metalness: 0.9 });
    const rubM = new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.6 });
    const deckM = new THREE.MeshStandardMaterial({ color: 0xcbb489, roughness: 0.85 });
    const railM = new THREE.MeshStandardMaterial({ color: 0xc8ccd2, metalness: 0.9, roughness: 0.25 });
    [[-470, -240, 0.2], [-500, 60, 2.9], [-455, 220, 0.1], [-540, -20, 3.4], [-480, -330, 5.1]].forEach(([x, z, r], i) => {
      const g = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.BoxGeometry(5, 1.3, 15), hullM);
      const bow = new THREE.Mesh(new THREE.ConeGeometry(3.5, 5, 4).rotateX(Math.PI / 2).rotateY(Math.PI / 4), hullM); bow.position.set(0, 0, 9.4); bow.scale.set(0.72, 0.46, 1);
      const keel = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.3, 16), hullM); keel.position.y = -0.7;
      const rub = new THREE.Mesh(new THREE.BoxGeometry(5.14, 0.16, 15.4), rubM); rub.position.y = 0.1;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.16, 12.5), deckM); deck.position.set(0, 0.72, -0.6);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.5, 6), hullM); cab.position.set(0, 1.5, -1.6); cab.castShadow = true;
      const win = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.55, 5.6), glassM); win.position.set(0, 1.85, -1.4);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.14, 6.4), hullM); roof.position.set(0, 2.3, -1.6);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 1.1, 6), railM); mast.position.set(0, 2.9, -2.6);
      const mastL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), new THREE.MeshBasicMaterial({ color: new THREE.Color(i % 2 ? 2.4 : 0.4, 0.5, i % 2 ? 0.5 : 2.4), toneMapped: false })); mastL.position.set(0, 3.5, -2.6);
      const railG = new THREE.CylinderGeometry(0.02, 0.02, 0.38, 5);
      for (const sx of [-1, 1]) {
        for (let zz = -6; zz <= 6.6; zz += 2.2) { const p = new THREE.Mesh(railG, railM); p.position.set(sx * 2.0, 0.95, zz); g.add(p); }
        const bar = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 13.5), railM); bar.position.set(sx * 2.0, 1.13, 0.2); g.add(bar);
      }
      g.add(hull, bow, keel, rub, deck, cab, win, roof, mast, mastL);
      g.position.set(x, 0.2, z); g.rotation.y = r;
      this.scene.add(g); this.boats.push({ g, y: 0.2, ph: i * 1.7 });
    });
  }

  // ---------- Dinamik objeler ----------
  private buildProps() {
    const rnd = this.rnd;
    const names = ['Prop_Bollard', 'Prop_ACUnit', 'Prop_Planter_Single'];
    const sizes = [[0.89, 0.22], [0.6, 0.5], [0.6, 0.9]];
    for (let n = 0; n < 110; n++) {
      const a = Math.floor(rnd() * (NB + 1)), b = Math.floor(rnd() * (NB + 1));
      const x = roadC(a) + (rnd() < 0.5 ? -1 : 1) * (7 + rnd() * 1.6), z = roadC(b) + (rnd() < 0.5 ? -1 : 1) * (14 + rnd() * 20);
      const k = n % 3, g = new THREE.Group();
      for (const p of kit(names[k])) { const m = new THREE.Mesh(p.geo, p.mat); m.castShadow = true; g.add(m); }
      g.position.set(x, 0, z); this.scene.add(g);
      this.props.push({ mesh: g, x, y: 0, z, vx: 0, vy: 0, vz: 0, wx: 0, wz: 0, r: sizes[k][1], awake: false, h: sizes[k][0] });
    }
  }

  private buildClouds() {
    const tex = canvasTex(256, 128, (g) => {
      for (let i = 0; i < 26; i++) {
        const x = 40 + Math.random() * 176, y = 40 + Math.random() * 50, r = 18 + Math.random() * 30;
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(255,255,255,0.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
      }
    });
    for (let i = 0; i < 26; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 0.85 }));
      const a = Math.random() * Math.PI * 2, r = 500 + Math.random() * 1400;
      s.position.set(Math.cos(a) * r, 180 + Math.random() * 260, Math.sin(a) * r);
      s.scale.set(600 + Math.random() * 600, 220 + Math.random() * 100, 1);
      s.visible = false; this.scene.add(s); this.clouds.push(s);
    }
  }

  private buildFar() {
    const m = new THREE.MeshBasicMaterial({ color: 0x1a2a40, fog: true });
    [[-1500, -500, 260, 150], [-1700, 400, 340, 190], [1500, 700, 300, 160], [900, -1500, 360, 170]].forEach(([x, z, r, h]) => {
      const c = new THREE.Mesh(new THREE.ConeGeometry(r, h, 7), m); c.position.set(x, h / 2 - 5, z); this.scene.add(c);
    });
  }

  // ---------- Zaman ----------
  setHour(h: number) {
    this.hour = ((h % 24) + 24) % 24;
    const hh = this.hour;
    const a = ((hh - 6) / 12) * Math.PI;
    this.sunDir.set(Math.cos(a), Math.sin(a), 0.32).normalize();
    const y = this.sunDir.y;
    this.night = clamp(1 - (y + 0.12) / 0.3, 0, 1);
    // gökyüzü renkleri
    let k = 0;
    while (k < SKY_KEYS.length - 2 && hh > SKY_KEYS[k + 1].h) k++;
    const A = SKY_KEYS[k], B = SKY_KEYS[k + 1], t = clamp((hh - A.h) / (B.h - A.h), 0, 1);
    const u = this.skyMat.uniforms;
    (u.top.value as THREE.Color).copy(A.top).lerp(B.top, t);
    { const g = this.tmpA.copy(u.top.value as THREE.Color); const l = g.r * 0.3 + g.g * 0.59 + g.b * 0.11; (u.top.value as THREE.Color).lerp(g.setRGB(l, l, l * 1.05), 0.14); }
    (u.mid.value as THREE.Color).copy(A.mid).lerp(B.mid, t);
    (u.bot.value as THREE.Color).copy(A.bot).lerp(B.bot, t);
    const warm = clamp(y / 0.5, 0, 1);
    const sunCol = new THREE.Color(1.0, 0.42, 0.18).lerp(new THREE.Color(1, 0.95, 0.86), Math.pow(warm, 0.6));
    (u.sunDir.value as THREE.Vector3).copy(this.sunDir);
    (u.sunCol.value as THREE.Color).copy(sunCol);
    u.night.value = this.night;
    this.fogCol.copy(u.bot.value as THREE.Color).lerp(u.mid.value as THREE.Color, 0.25);
    (this.scene.fog as THREE.Fog).color.copy(this.fogCol);
    const w = this.waterMat.uniforms;
    (w.uSkyTop.value as THREE.Color).copy(u.top.value as THREE.Color);
    (w.uSkyHor.value as THREE.Color).copy(u.bot.value as THREE.Color).lerp(u.mid.value as THREE.Color, 0.3);
    (w.uSunDir.value as THREE.Vector3).copy(this.sunDir);
    (w.uSunCol.value as THREE.Color).copy(sunCol);
    (w.uFog.value as THREE.Color).copy(this.fogCol);
    w.uNight.value = this.night;
    // ışıklar
    const sunI = 3.4 * smooth(-0.04, 0.28, y);
    const moonI = 1.0 * smooth(-0.02, -0.2, y);
    if (sunI >= moonI) { this.sun.color.copy(sunCol); this.sun.intensity = Math.max(sunI, 0.001); this.sunTo = this.sunDir; }
    else { this.sun.color.set(0x7f9cff); this.sun.intensity = moonI; this.sunTo = this.sunDir.clone().negate(); }
    this.hemi.color.copy(u.mid.value as THREE.Color).lerp(new THREE.Color(1, 1, 1), 0.3 * (1 - this.night));
    this.hemi.color.lerp(this.tmpA.setRGB(0.4, 0.5, 0.82), this.night * 0.75);
    this.hemi.groundColor.copy(u.bot.value as THREE.Color).multiplyScalar(0.35).lerp(this.tmpA.setRGB(0.1, 0.12, 0.2), this.night * 0.6);
    this.hemi.intensity = 0.74 + 0.3 * (1 - this.night);
    this.sunBase = this.sun.intensity; this.hemiBase = this.hemi.intensity;
    if (this.indoor) { this.sun.intensity = 0; this.hemi.intensity = 2.2; this.sunBase = 0; this.hemiBase = 2.2; }
    else { this.sun.intensity = this.sunBase * (1 - 0.55 * this.wet); this.hemi.intensity = this.hemiBase * (1 - 0.25 * this.wet); }
    // gece ışıkları
    const lit = smooth(0.08, 0.8, this.night);
    for (const m of this.winMats) m.emissiveIntensity = lit * 0.75;
    this.lampMat.color.setRGB(1, 0.84, 0.6).multiplyScalar(0.3 + lit * 2.0);
    this.poolMat.opacity = lit * 0.92; this.haloMat.opacity = lit * 1.0;
    // Havuz rengi gece daha sıcak/parlak: koyu asfaltta lamba çemberi net okunur.
    this.poolMat.color.setRGB(1.25, 0.95, 0.62).multiplyScalar(0.75 + lit * 0.45);
    this.neonMat.color.setScalar(0.5 + this.night * 0.7);
    for (const m of this.signMats) m.color.setScalar(0.7 + this.night * 0.35);
    // bulutlar
    const cloudCol = this.tmpA.copy(u.mid.value as THREE.Color).lerp(new THREE.Color(1, 1, 1), 0.35 * (1 - this.night)).multiplyScalar(0.4 + 0.8 * (1 - this.night));
    for (const c of this.clouds) (c.material as THREE.SpriteMaterial).color.copy(cloudCol);
  }
  private sunTo = new THREE.Vector3(0, 1, 0);

  updateEnv(force = false) {
    if (!force && Math.abs(this.hour - this.lastEnv) < 0.4 && !(this.hour < this.lastEnv - 5)) return;
    this.lastEnv = this.hour;
    const old = this.rt;
    this.rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 1000);
    this.scene.environment = this.rt.texture;
    const sc = this.scene as THREE.Scene & { environmentIntensity?: number };
    sc.environmentIntensity = 0.55;
    old?.dispose();
  }

  /** Araç çarpması: yakındaki sağlam sokak lambasını/trafik ışığını devirir. */
  breakNear(x: number, z: number, r = 12, imp = 6): 'lamp' | 'signal' | null {
    if (imp < 5) return null;
    let best: { kind: 'lamp' | 'signal'; i: number; x: number; z: number; c: Circ; dead: boolean } | null = null, bd = r;
    for (const b of this.breakables) {
      if (b.dead) continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < bd) { bd = d; best = b; }
    }
    if (!best) return null;
    best.dead = true;
    best.c.r = 0; best.c.h = 0; best.c.x = 1e6; best.c.z = 1e6;   // çarpışma kutusundan çıkar
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    zero.setPosition(best.x, -80, best.z);
    for (const im of best.kind === 'lamp' ? this.lampMeshes : this.signalMeshes) {
      im.setMatrixAt(best.i, zero); im.instanceMatrix.needsUpdate = true;
    }
    const g = this.takeDebris(best.kind);
    if (g) {
      g.position.set(best.x, groundHeight(best.x, best.z), best.z);
      g.rotation.y = Math.random() * Math.PI * 2;
    }
    return best.kind;
  }

  /** Havuzdan hazır devrik direk al; yenisi yoksa en eskiyi geri kullan. */
  private takeDebris(kind: 'lamp' | 'signal'): THREE.Group | null {
    let g = this.debrisFree[kind].pop();
    if (!g) {
      const i = this.debrisActive.findIndex((d) => d.kind === kind);
      if (i >= 0) { g = this.debrisActive[i].g; this.debrisActive.splice(i, 1); }
    }
    if (!g) return null;
    const pivot = g.userData.pivot as THREE.Group | undefined;
    if (pivot) pivot.rotation.z = 0.08;
    g.visible = true;
    this.debrisActive.push({ g, kind, t: 0 });
    return g;
  }

  /** Oyun sırasında geometri/materyal üretmemek için devrik direkleri baştan kur. */
  private buildDebrisPool() {
    const dark = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.55, metalness: 0.5 });
    const housing = new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.55, metalness: 0.3 });
    const lens = new THREE.MeshStandardMaterial({ color: 0x5a1a12, emissive: 0x2a0805, roughness: 0.4 });
    const headMat = new THREE.MeshStandardMaterial({ color: 0x3a3020, roughness: 0.7 });
    for (const kind of ['lamp', 'signal'] as const) for (let i = 0; i < 10; i++) {
      const g = new THREE.Group(), pivot = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.12, 6.4, 6), dark);
      pole.position.y = 3.2; pivot.add(pole);
      if (kind === 'signal') {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.3, 0.34), housing);
        box.position.set(0, 6.5, 0.2); pivot.add(box);
        const l = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.28, 0.1), lens);
        l.position.set(0, 6.5, 0.42); pivot.add(l);
      } else {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.09, 0.09), dark);
        arm.position.set(0.7, 6.75, 0); pivot.add(arm);
        const h = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.09, 0.3), headMat);
        h.position.set(1.36, 6.7, 0); pivot.add(h);
      }
      g.add(pivot); g.userData.pivot = pivot; g.userData.kind = kind;
      g.position.set(0, -80, 0); g.visible = false;
      this.scene.add(g);
      this.debrisPool.push(g); this.debrisFree[kind].push(g);
    }
  }

  private updateDebris(dt: number) {
    for (let i = this.debrisActive.length - 1; i >= 0; i--) {
      const d = this.debrisActive[i]; d.t += dt;
      const pivot = d.g.children[0]; if (pivot) pivot.rotation.z = Math.min(1.52, 0.08 + d.t * 4.2);
      if (d.t < 16) continue;
      d.g.visible = false; d.g.position.set(0, -80, 0);
      this.debrisFree[d.kind].push(d.g);
      this.debrisActive.splice(i, 1);
    }
  }

  update(dt: number, time: number, cam: THREE.Camera, target: THREE.Vector3) {
    this.updateDebris(dt);
    this.applyWet();
    // Tabela culling: 50 adet ayrı düzleme sahip tabelalar uzaktan gizlenir (0.5 sn'de bir)
    this.cullT -= dt;
    if (this.cullT <= 0) {
      this.cullT = 0.5;
      for (const s of this.signMeshes) s.visible = Math.hypot(s.position.x - cam.position.x, s.position.z - cam.position.z) < 260;
    }
    { const su = this.skyMat.uniforms; su.uTime.value += dt; su.uCover.value = 0.38 + 0.6 * this.wet; su.uOver.value = this.wet; }
    if (!this.indoor) { this.sun.intensity = this.sunBase * (1 - 0.55 * this.wet); this.hemi.intensity = this.hemiBase * (1 - 0.25 * this.wet); }
    this.sky.position.copy(cam.position);
    // Blok/ yol LOD'u 60 Hz'de gezmek gereksiz: 0.15 s'de bir veya kamera 6 m'den fazla gidince.
    this.lodT -= dt;
    if (this.lodT <= 0 || Math.hypot(cam.position.x - this.lodX, cam.position.z - this.lodZ) > 6) {
      this.lodT = 0.15; this.lodX = cam.position.x; this.lodZ = cam.position.z;
      for (const rg of this.roadGroups) {
        const d = Math.hypot(rg.x - cam.position.x, rg.z - cam.position.z) - rg.r;
        const vis = d < this.viewFar + (rg.on ? 40 : 0);
        rg.g.visible = vis; rg.on = vis;
      }
      // Histerezis: sınırda duran bölge her karede açılıp kapanmasın (görsel pop + derleme).
      // lodFarK: telefonda uzak LOD mesafesi sıkılır (sise göre kaybolur, GPU üçgen tasarrufu).
      const hys = 12;
      for (const ch of this.cityChunks) {
        if (!ch || !ch.hiG || !ch.lodG) continue;
        const d = Math.hypot(ch.x - cam.position.x, ch.z - cam.position.z);
        const near = d < this.viewFar * 0.15 + (ch.hiG.visible ? hys : 0);
        const far = !near && d < this.viewFar * this.lodFarK + (ch.lodG.visible ? hys : 0);
        if (near !== ch.hiG.visible) ch.hiG.visible = near;
        if (far !== ch.lodG.visible) ch.lodG.visible = far;
      }
    }
    this.waterMat.uniforms.uTime.value = time;
    const sz2 = lightState('z', this.signalT), sx2 = lightState('x', this.signalT);
    if (sz2 + sx2 !== this.tlLast) { this.tlLast = sz2 + sx2; this.lampSet(this.tlZ, sz2); this.lampSet(this.tlX, sx2); }
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(this.sunTo, 220);
    this.sun.target.updateMatrixWorld();
    for (const c of this.clouds) {
      c.position.x += dt * 4;
      if (c.position.x - cam.position.x > 1900) c.position.x -= 3800;
    }
    for (const b of this.boats) {
      b.g.position.y = b.y + Math.sin(time * 0.9 + b.ph) * 0.12;
      b.g.rotation.z = Math.sin(time * 0.7 + b.ph) * 0.03;
      b.g.rotation.x = Math.sin(time * 0.6 + b.ph * 2) * 0.02;
    }
    const pulse = 0.5 + 0.5 * Math.sin(time * 3.2);
    this.beaconMat.color.setScalar(0.3 + pulse * (1.4 + this.night * 1.4));
    this.beaconMat.color.multiply(BEACON_TINT);
  }
  private lodT = 0; private lodX = 1e9; private lodZ = 1e9;
  /** Uzak bina LOD kesim katsayısı (viewFar ile çarpılır); telefonda sıkılaştırılır. */
  lodFarK = 1.12;

  /** Yükleme ekranında: bütün bölgeleri geçici olarak görünür yap.
   *  Shader ön derlemesi yalnız görünür nesneleri gezer; bu olmadan uzak bir bölge
   *  ilk kez kameraya girdiğinde derleme oyunun ortasında yapılır (donma). */
  allVisibleForCompile(on: boolean) {
    for (const rg of this.roadGroups) { rg.on = undefined; rg.g.visible = on; }
    for (const ch of this.cityChunks) { if (!ch || !ch.hiG || !ch.lodG) continue; ch.hiG.visible = on; ch.lodG.visible = on; }
    // Devrik direkler yeraltında hazır bekler; derleme sırasında görünür yapılıp gölgelendiricileri yüklenir.
    for (const g of this.debrisPool) g.visible = on;
    this.lodT = 0;
  }

  /** Sahnedeki bütün dokuları şimdi GPU'ya yükle: ilk çizimde texSubImage2D takılması olmasın. */
  initTextures(renderer: THREE.WebGLRenderer) {
    const seen = new Set<THREE.Texture>();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh; if (!m.isMesh) return;
      for (const mt of Array.isArray(m.material) ? m.material : [m.material]) {
        if (!mt) continue;
        const rec = mt as unknown as Record<string, unknown>;
        for (const k of Object.keys(rec)) {
          const t = rec[k] as THREE.Texture | undefined;
          if (!t || !(t as THREE.Texture).isTexture || seen.has(t)) continue;
          seen.add(t);
          try { renderer.initTexture(t); } catch { /* */ }
        }
      }
    });
  }

  /** Bir eksenin üç lambasını aşamaya göre yakar; diğer ikisi sönük kalır. */
  private lampSet(ms: THREE.MeshBasicMaterial[], st: 'g' | 'y' | 'r') {
    const lit = st === 'r' ? 0 : st === 'y' ? 1 : 2, col = [0xff2a2a, 0xffc400, 0x2aff62];
    ms.forEach((m, i) => m.color.setHex(i === lit ? col[i] : 0x141414));
  }

  dispose() {
    this.rt?.dispose();
    this.pmrem.dispose();
    void this.renderer;
    void ISLAND;
  }
}

function boxOnBoulevard(b: { minX: number; maxX: number; minZ: number; maxZ: number }) {
  return onBoulevard(b.minX, b.minZ, 1.5) || onBoulevard(b.maxX, b.minZ, 1.5) ||
    onBoulevard(b.minX, b.maxZ, 1.5) || onBoulevard(b.maxX, b.maxZ, 1.5) ||
    onBoulevard((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2, 1.5);
}

function smooth(a: number, b: number, x: number) {  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
