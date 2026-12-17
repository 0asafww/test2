import * as THREE from 'three';
import { Colliders, type Circ, clamp, WATER_Y, groundHeight } from './physics';
import { softTexture } from './fx';
import { WM, waterDistGrid, hubRoadside } from './worldmap';
import { MAP_N } from './mapgen';
import { OpenWorld } from './openworld';
import { setVegWind, updateVegWind } from './vegetation';

export const LOC = WM.locs;

function shoreTexture() {
  const n = MAP_N, data = new Uint16Array(n * n);
  for (let k = 0; k < n * n; k++) data[k] = THREE.DataUtils.toHalfFloat(waterDistGrid[k]);
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 2;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.needsUpdate = true;
  return t;
}

export function buildSpots(): Spot[] {
  const L = WM.locs;
  const mk = (id: string, p: [number, number], label: string, color: string, icon: string): Spot => ({ id, x: p[0], z: p[1], r: 3.4, label, color, icon });
  const out: Spot[] = [
    mk('hospital', L.hospital, 'Hastane', '#ff4d6d', '✚'),
    mk('police', L.police, 'Polis Merkezi', '#4da3ff', '★'),
    mk('gun', L.gunshop, 'Silah Dükkanı', '#ff9f43', '⌖'),
    mk('clothes', L.clothes, 'Giyim Mağazası', '#c77dff', '♦'),
    mk('garage', L.garage, 'Garaj', '#ffd23f', '⚙'),
    mk('club', L.club, 'Gece Kulübü', '#ff3fa4', '♪'),
  ];
  // ---- diğer mahalle/kasabaların kendi sağlık ocağı, karakolu, itfaiyesi,
  // tamircisi: A kasabasında A'nın karakoluna gidilir (şehirdekine değil).
  WM.roads.hubs.forEach((hb, i) => {
    if (i === 0) return;
    const d = Math.hypot(hb.x - WM.roads.hubs[0].x, hb.z - WM.roads.hubs[0].z);
    if (d < 220) return;
    const mk2 = (id: string, label: string, color: string, icon: string, along: number, side: number) => {
      const [x, z] = hubRoadside(i, along, side);
      out.push({ id, x, z, r: 3.4, label, color, icon });
    };
    mk2('hospital', 'Sağlık Ocağı', '#ff4d6d', '✚', 12, 1);
    mk2('police', 'Karakol', '#4da3ff', '★', 15, -1);
    mk2('firestation', 'İtfaiye', '#ff7a3a', '▲', 19, 1);
    mk2('garage', 'Tamirci', '#ffd23f', '⚙', 22, -1);
  });
  return out;
}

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
const SKY_KEYS: { h: number; top: THREE.Color; mid: THREE.Color; bot: THREE.Color }[] = ([
  [0, 0x04061a, 0x0a1032, 0x151a45], [5, 0x0a1030, 0x2a2a6a, 0x7a4a7a], [6.2, 0x2a3a8a, 0xb06a9a, 0xffa060],
  [8, 0x2e62ad, 0x6e99cd, 0xd2dde5], [12, 0x2258a6, 0x5f90c8, 0xc6d6e2], [16.5, 0x2c5fa4, 0x7a9bc4, 0xe8dcc4],
  [18, 0x3a4aa0, 0xe0788a, 0xffa850], [19, 0x2a2468, 0xc04a7c, 0xff6a50], [20, 0x14123e, 0x5a2a74, 0xff5a70],
  [21, 0x080a28, 0x241a52, 0x6a2f6a], [22.5, 0x04061a, 0x0a1032, 0x151a45], [24, 0x04061a, 0x0a1032, 0x151a45],
] as [number, number, number, number][]).map(([h, a, b, c]) => ({ h, top: new THREE.Color(a), mid: new THREE.Color(b), bot: new THREE.Color(c) }));


const BEACON_TINT = new THREE.Color(1, 0.12, 0.1);

// Semt bazlı bina renk paleti. Önce bütün binalar tek gri-kum tonundaydı; şehir
// "hepsi aynı" görünüyordu. Her semtin kendi renk ailesi var.
export class World {
  col: Colliders;
  props: Prop[] = [];
  spots: Spot[] = [];
  signalT = 0;
  readonly open: OpenWorld;
  private focusX = 0;
  private focusZ = 0;
  hour = 9;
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
  private volClouds!: THREE.Mesh;
  private boats: { g: THREE.Group; y: number; ph: number }[] = [];
  private pmrem: THREE.PMREMGenerator;
  private envScene = new THREE.Scene();
  private rt?: THREE.WebGLRenderTarget;
  private lastEnv = -99;
  private scene: THREE.Scene;
  indoor = false;
  viewNear = 150; viewFar = 300;
  detailRadius = 520;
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
    this.pmrem = new THREE.PMREMGenerator(renderer);
    // Sis: ufukta gökyüzüyle kaynaşır; yakın plakayı yıkamasın diye yakını ileri alındı
    scene.fog = new THREE.Fog(0x888888, 120, 1100);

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
        float fbm(vec2 p){ float a=0.5, s=0.0; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+vec2(17.3,9.1); a*=0.5; } return s; }
        void main(){
          vec3 d=normalize(vDir); float t=clamp(d.y,0.0,1.0);
          vec3 col=mix(bot,mid,smoothstep(0.0,0.22,t)); col=mix(col,top,smoothstep(0.18,0.85,t));
          // ufuk pusu: gündüz gökyüzü ufukta süt beyazına yumuşar
          col=mix(col,bot,smoothstep(0.16,0.0,t)*0.35);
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
            float n2=n+(vn(uv*9.0+sunDir.xz*3.0)-0.5)*0.35;
            float dens=smoothstep(0.66-uCover*0.28,1.02-uCover*0.3,n);
            // gölgeli taban + güneş alan üst: düz beyaz blob yerine hacimli bulut
            float lit=clamp(0.35+(n-n2)*2.6+(fbm(uv*3.1+3.7)-0.5)*0.5,0.0,1.0);
            vec3 base=mix(vec3(0.36,0.39,0.46),vec3(0.98,0.97,0.95),lit)*(1.0-night*0.92);
            vec3 cc=mix(base,vec3(0.5,0.52,0.57)*(1.0-night*0.85),uOver*0.8);
            cc=mix(cc,sunCol*1.05,pow(sd,5.0)*0.3*(1.0-uOver)*lit)+mid*0.10;
            col=mix(col,cc,dens*smoothstep(0.0,0.16,d.y)*0.86);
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
        uTime: { value: 0 }, uDeep: { value: new THREE.Color(0x0a4a78) }, uShallow: { value: new THREE.Color(0x2ec9be) },
        uSkyTop: { value: new THREE.Color() }, uSkyHor: { value: new THREE.Color() }, uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunCol: { value: new THREE.Color() }, uFog: { value: new THREE.Color() }, uNight: { value: 0 },
        uShore: { value: shoreTexture() },
        uWQ: { value: 2 },
      },
      vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `
        varying vec3 vW; uniform float uTime,uNight; uniform vec3 uDeep,uShallow,uSkyTop,uSkyHor,uSunDir,uSunCol,uFog; uniform sampler2D uShore;
        float wave(vec2 p, vec2 d, float k, float sp){ return dot(p,d)*k+uTime*sp; }
        void main(){
          vec2 p=vW.xz;
          float camd=length(cameraPosition-vW);
          // Yönleri farklı ana dalgalar + yüksek frekanslı ince dalgalar
          vec2 g=vec2(0.0);
          float fade=1.0-smoothstep(40.0,320.0,camd);
          g+=vec2(0.91,0.41)*cos(wave(p,vec2(0.91,0.41),0.22,1.0))*0.055;
          g+=vec2(-0.55,0.83)*cos(wave(p,vec2(-0.55,0.83),0.37,1.35))*0.04;
          if(uWQ>0.5){ g+=vec2(0.28,-0.96)*cos(wave(p,vec2(0.28,-0.96),0.83,2.1))*0.03*(1.0-smoothstep(25.0,140.0,camd)); g+=vec2(-0.72,-0.69)*cos(wave(p,vec2(-0.72,-0.69),1.45,2.6))*0.018*(1.0-smoothstep(12.0,70.0,camd)); }
          if(uWQ>1.5){ g+=vec2(0.83,0.55)*cos(wave(p,vec2(0.83,0.55),2.7,3.4))*0.009*(1.0-smoothstep(6.0,36.0,camd)); }
          g*=mix(1.0,0.08,smoothstep(40.0,260.0,camd));
          vec3 n=normalize(vec3(-g.x,1.0,-g.y));
          vec3 V=normalize(cameraPosition-vW);
          vec3 R=reflect(-V,n);
          float fres=pow(1.0-max(dot(n,V),0.0),4.0);
          vec2 suv=clamp((vW.xz+1200.0)/2400.0,0.0,1.0); vec2 outv=max(abs(vW.xz)-1200.0,0.0); float dist=texture2D(uShore,suv).r+max(outv.x,outv.y);
          vec3 shallow=mix(uShallow*(0.4+0.6*(1.0-uNight)),uDeep,smoothstep(0.0,70.0,dist));
          vec3 col=mix(shallow,uDeep,smoothstep(10.0,120.0,dist));
          vec3 refl=mix(uSkyHor,uSkyTop,clamp(R.y,0.0,1.0));
          col=mix(col,refl,0.10+0.90*fres);
          float sss=pow(max(dot(-V,uSunDir),0.0),3.0)*(0.5+0.5*g.x*8.0)*(1.0-uNight)*smoothstep(0.0,0.5,uSunDir.y);
          col+=vec3(0.06,0.28,0.2)*sss*(1.0-fres);
          // Güneş: geniş parıltı + dar spesüler + su yüzeyi pırıltısı
          vec3 H=normalize(uSunDir+V);
          float ndh=max(dot(n,H),0.0);
          float wide=pow(ndh,40.0)*0.55;
          float tight=pow(ndh,600.0)*3.4;
          float twinkle=uWQ>1.5?pow(max(0.0,0.5*(sin(p.x*7.0+p.y*5.0+uTime*2.3)+sin(p.x*13.0-p.y*11.0-uTime*1.7))),12.0)*0.35*(1.0-smoothstep(10.0,120.0,camd)):0.0;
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

    this.open = new OpenWorld(scene, col, this.waterMat, this.lampMat);
    this.winMats.push(this.open.windowMat);
    // Prosedürel binaların gece yanan pencere camları da saat döngüsüne bağlanır.
    this.winMats.push(this.open.archMats.lit);
    for (const m of this.open.wetMaterials()) this.wetMats.push({ m, rough: m.roughness, metal: m.metalness, col: m.color.clone() });
    this.spots = buildSpots();
    this.buildDebrisPool();
    this.buildClouds();
    this.buildVolClouds();
    this.setHour(this.hour);
    this.updateEnv(true);
  }








  private wetMats: { m: THREE.MeshStandardMaterial; rough: number; metal: number; col: THREE.Color }[] = [];
  private lastWet = -1;
  /** Yağmurda yollar/kaldırımlar: koyulaşır, parlaklaşır (kaldırım+asfalt) */
  private applyWet() {
    if (Math.abs(this.wet - this.lastWet) < 0.01) return; this.lastWet = this.wet;
    for (const w of this.wetMats) { w.m.roughness = w.rough + (0.16 - w.rough) * this.wet; w.m.metalness = w.metal + (0.3 - w.metal) * this.wet; w.m.color.copy(w.col).multiplyScalar(1 - 0.38 * this.wet); }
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


  /**
   * Prosedürel bulut katmanı: yatay, tek düzlemli, gölgelendiriciyle üretilen
   * bir örtü. Gerçek hacimsel bulut değildir (örnekleme yok, ucuz); gökyüzünde
   * yüzen sprite bulutlarının arkasını doldurur.
   *
   * PlaneGeometry XY düzleminde (dikey) doğar: döndürülmezse gökyüzünde duran
   * bir duvar gibi görünür. Katman yatay olacak şekilde X ekseninde -90° çevrilir.
   * Konum her karede oyuncuyu izlediği için matris elle güncellenir
   * (matrixAutoUpdate kapalı: kare başına matris yeniden kurulmaz).
   */
  private volY = 260;
  private buildVolClouds() {
    const geo = new THREE.PlaneGeometry(4200, 4200);
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false,
      uniforms: {
        uTime: { value: 0 }, uNight: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 0.9, 0.7) },
        uTop: { value: new THREE.Color(0.9, 0.95, 1.0) },
      },
      vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.0); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `
        varying vec3 vW; uniform float uTime,uNight; uniform vec3 uSunDir,uSunCol,uTop;
        float hash(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
        float noise(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f); float a=hash(i); float b=hash(i+vec2(1.0,0.0)); float c=hash(i+vec2(0.0,1.0)); float d=hash(i+vec2(1.0,1.0)); return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }
        float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<4;i++){ v+=a*noise(p); p*=2.0; a*=0.5; } return v; }
        void main(){
          vec2 p=vW.xz*0.0012+vec2(uTime*0.004,uTime*0.002);
          float n=fbm(p);
          float density=smoothstep(0.35,0.72,n);
          if(density<0.01) discard;
          vec3 col=mix(uTop,uTop*0.7, n);
          float lit=clamp(dot(normalize(uSunDir),vec3(0,1,0))*0.5+0.5,0.0,1.0);
          col*=mix(vec3(0.45,0.5,0.65),uSunCol,lit*0.6);
          col=mix(col,col*0.7, uNight);
          gl_FragColor=vec4(col, density*(0.55+0.25*(1.0-uNight)));
        }`,
    });
    const m = new THREE.Mesh(geo, mat);
    // Yatay katman: düzlem döndürülerek gökyüzü örtüsü hâline gelir.
    m.rotation.x = -Math.PI / 2;
    m.position.y = this.volY;
    m.renderOrder = -2;               // gökyüzünün hemen ardından, bulut sprite'larından önce
    m.frustumCulled = false;          // kamera altında kalır; kırpma kutusu 4200 m'lik düzlem için boşa maliyet
    m.matrixAutoUpdate = false;
    m.updateMatrix();                 // konum/dönüş matrise YAZILMALI (yoksa katman orijinde kalır)
    m.visible = false;
    this.scene.add(m);
    this.volClouds = m;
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
    { const g = this.tmpA.copy(u.top.value as THREE.Color); const l = g.r * 0.3 + g.g * 0.59 + g.b * 0.11; (u.top.value as THREE.Color).lerp(g.setRGB(l, l, l * 1.05), 0.03); }
    (u.mid.value as THREE.Color).copy(A.mid).lerp(B.mid, t);
    (u.bot.value as THREE.Color).copy(A.bot).lerp(B.bot, t);
    const warm = clamp(y / 0.5, 0, 1);
    const sunCol = new THREE.Color(1.0, 0.42, 0.18).lerp(new THREE.Color(1, 0.94, 0.83), Math.pow(warm, 0.6));
    (u.sunDir.value as THREE.Vector3).copy(this.sunDir);
    (u.sunCol.value as THREE.Color).copy(sunCol);
    u.night.value = this.night;
    this.fogCol.copy(u.bot.value as THREE.Color).lerp(u.mid.value as THREE.Color, 0.25);
    // Night street estetiği: gece pusunu biraz daha koyu/mavi yap.
    this.fogCol.lerp(new THREE.Color(0.06, 0.08, 0.18), this.night * 0.4);
    (this.scene.fog as THREE.Fog).color.copy(this.fogCol);
    const w = this.waterMat.uniforms;
    (w.uSkyTop.value as THREE.Color).copy(u.top.value as THREE.Color);
    (w.uSkyHor.value as THREE.Color).copy(u.bot.value as THREE.Color).lerp(u.mid.value as THREE.Color, 0.3);
    (w.uSunDir.value as THREE.Vector3).copy(this.sunDir);
    (w.uSunCol.value as THREE.Color).copy(sunCol);
    (w.uFog.value as THREE.Color).copy(this.fogCol);
    w.uNight.value = this.night;
    // ışıklar
    const sunI = 3.0 * smooth(-0.04, 0.28, y);
    const moonI = 1.0 * smooth(-0.02, -0.2, y);
    if (sunI >= moonI) { this.sun.color.copy(sunCol); this.sun.intensity = Math.max(sunI, 0.001); this.sunTo = this.sunDir; }
    else { this.sun.color.set(0x7f9cff); this.sun.intensity = moonI; this.sunTo = this.sunDir.clone().negate(); }
    this.hemi.color.copy(u.mid.value as THREE.Color).lerp(new THREE.Color(0.93, 0.96, 1), 0.35 * (1 - this.night));
    this.hemi.color.lerp(this.tmpA.setRGB(0.4, 0.5, 0.82), this.night * 0.75);
    this.hemi.groundColor.copy(u.bot.value as THREE.Color).multiplyScalar(0.28).lerp(this.tmpA.setRGB(0.18, 0.17, 0.14), 0.5 * (1 - this.night)).lerp(this.tmpA.setRGB(0.1, 0.12, 0.2), this.night * 0.6);
    this.hemi.intensity = 0.7 + 0.22 * (1 - this.night);
    this.sunBase = this.sun.intensity; this.hemiBase = this.hemi.intensity;
    if (this.indoor) { this.sun.intensity = 0; this.hemi.intensity = 2.2; this.sunBase = 0; this.hemiBase = 2.2; }
    else { this.sun.intensity = this.sunBase * (1 - 0.55 * this.wet); this.hemi.intensity = this.hemiBase * (1 - 0.25 * this.wet); }
    // gece ışıkları
    const lit = smooth(0.08, 0.8, this.night);
    for (const m of this.winMats) m.emissiveIntensity = lit * 1.25;
    this.lampMat.color.setRGB(1, 0.84, 0.6).multiplyScalar(0.3 + lit * 2.0);
    this.poolMat.opacity = lit * 0.92; this.haloMat.opacity = lit * 1.0;
    // Havuz rengi gece daha sıcak/parlak: koyu asfaltta lamba çemberi net okunur.
    this.poolMat.color.setRGB(1.25, 0.95, 0.62).multiplyScalar(0.75 + lit * 0.45);
    this.neonMat.color.setScalar(0.5 + this.night * 0.7);
    for (const m of this.signMats) m.color.setScalar(0.7 + this.night * 0.35);
    // bulutlar
    const cloudCol = this.tmpA.copy(u.mid.value as THREE.Color).lerp(new THREE.Color(1, 1, 1), 0.35 * (1 - this.night)).multiplyScalar(0.4 + 0.8 * (1 - this.night));
    for (const c of this.clouds) (c.material as THREE.SpriteMaterial).color.copy(cloudCol);
    if (this.volClouds) {
      const vm = this.volClouds.material as THREE.ShaderMaterial;
      vm.uniforms.uNight.value = this.night;
      (vm.uniforms.uSunDir.value as THREE.Vector3).copy(this.sunDir);
      (vm.uniforms.uSunCol.value as THREE.Color).copy(sunCol);
      (vm.uniforms.uTop.value as THREE.Color).copy(u.mid.value as THREE.Color).lerp(new THREE.Color(1, 1, 1), 0.2);
    }
  }
  private sunTo = new THREE.Vector3(0, 1, 0);
  get fogBaseColor() { return this.fogCol; }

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

  setDetail(radius: number, trees: number) {
    this.detailRadius = radius;
    this.open.setTrees(trees);
  }
  setClouds(on: boolean) {
    for (const c of this.clouds) c.visible = on;
    if (this.volClouds) this.volClouds.visible = on;
  }
  setWind(on: boolean) { setVegWind(on); }
  // store import

  setWaterQ(q: number) {
    this.waterMat.uniforms.uWQ.value = q;
  }

  update(dt: number, time: number, cam: THREE.Camera, target: THREE.Vector3) {
    this.updateDebris(dt);
    this.applyWet();
    { const su = this.skyMat.uniforms; su.uTime.value += dt; su.uCover.value = 0.38 + 0.6 * this.wet; su.uOver.value = this.wet; }
    if (!this.indoor) { this.sun.intensity = this.sunBase * (1 - 0.55 * this.wet); this.hemi.intensity = this.hemiBase * (1 - 0.25 * this.wet); }
    this.sky.position.copy(cam.position);
    this.open.update(target.x, target.z, this.detailRadius);
    this.open.updateSignals(time);
    this.waterMat.uniforms.uTime.value = time;
    if (this.volClouds) {
      const vm = this.volClouds.material as THREE.ShaderMaterial;
      vm.uniforms.uTime.value = time;
      // Katman oyuncuyu yatayda izler: 4200 m'lik düzlem kenarı hiç görünmez.
      // matrixAutoUpdate kapalı olduğundan matris yalnız konum değişince yazılır.
      if (this.volClouds.position.x !== target.x || this.volClouds.position.z !== target.z) {
        this.volClouds.position.set(target.x, this.volY, target.z);
        this.volClouds.updateMatrix();
      }
    }
    updateVegWind(time);
    this.focusX = target.x; this.focusZ = target.z;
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

  allVisibleForCompile(on: boolean) {
    for (const g of this.debrisPool) g.visible = on;
    if (on) this.open.settle(this.focusX, this.focusZ);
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


  dispose() {
    this.rt?.dispose();
    this.pmrem.dispose();
    void this.renderer;
    this.open.dispose();
  }
}

function smooth(a: number, b: number, x: number) {  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
