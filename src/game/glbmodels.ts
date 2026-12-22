// Gerçek (GLB) modeller: Ferrari 458 (araç), Mixamo karakterleri (Michelle, Vanguard).
// Kaynak/lisanslar için bkz. CREDITS.md
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import cityUrl from '../assets/models/city.glb?url';
import cityLodUrl from '../assets/models/city_lod.glb?url';
import { TEX } from './gfxpresets';
import { makeGun, makeCheapHuman, makeCarLod, beamMat, beamGeo, addHeadlightFX, setQCarFactory, type HumanModel, type CarModel, type CarType, CAR_SPECS } from './models';

// Quaternius (CC0) düşük çokgenli insan/araç paketleri: dosya adı -> URL (çok dosyalı çıktıda ayrı yüklenir)
const Q_URLS = (import.meta as unknown as { glob: (p: string, o: object) => Record<string, string> }).glob('../assets/models/{m,w,c,k,f}_*.glb', { query: '?url', import: 'default', eager: true });

interface Pack { q: Record<string, GLTF> }
let PACK: Pack | null = null;
export const glbReady = () => !!PACK;

// Model ölçüleri bir kez hesaplanır: her klonda Box3.setFromObject (tüm ağacı gezmek) pahalıdır.
const _v3 = new THREE.Vector3();
const boxCache = new Map<string, THREE.Box3>();
function cachedBox(key: string, obj: THREE.Object3D): THREE.Box3 {
  let b = boxCache.get(key);
  if (!b) { obj.updateMatrixWorld(true); b = new THREE.Box3().setFromObject(obj); boxCache.set(key, b); }
  return b;
}
/** Bir nesne ağacında gölge atmayı topluca açar/kapatır (yalnız değer değişince gezer). */
export function setShadow(o: THREE.Object3D, on: boolean) {
  if (o.userData.shOn === on) return;
  o.userData.shOn = on;
  o.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh && !n.userData.noShadow) m.castShadow = on; });
}

async function parse(url: string, loader: GLTFLoader): Promise<GLTF> {
  // Süre sınırı: tek dosya takılırsa açılış sonsuza dek kilitlenmesin.
  const ctl = new AbortController();
  const to = setTimeout(() => ctl.abort(), 30000);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
    const buf = await res.arrayBuffer();
    return await loader.parseAsync(buf, '');
  } finally { clearTimeout(to); }
}
/** Doku kalitesi bütçesi: bu boyuttan büyük dokular tuvale küçültülür (GPU belleği 4-16× azalır).
 *  Ayar: gfx 'tex' (256/512/1024); oyuncu açılıştan önce kaydettiği değeri buradan okur. */
export { TEX };
function shrinkTex(t: THREE.Texture) {
  const img = t.image as (CanvasImageSource & { width?: number; height?: number }) | null;
  const w = img?.width ?? 0, h = img?.height ?? 0;
  const cap = TEX.max;
  if (!img || !w || !h || (w <= cap && h <= cap)) return;
  const k = Math.min(cap / w, cap / h);
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d'); if (!g) return;
  g.drawImage(img, 0, 0, c.width, c.height);
  (img as ImageBitmap).close?.();
  t.image = c;
}

export async function loadGlbAssets(onProgress?: (done: number, total: number) => void): Promise<void> {
  if (PACK) return;
  // Doku kalitesi ayarı yüklemeden ÖNCE okunur: shrinkTex yüklem sırasında çalışır.
  // TELEFONDA 1024 YASAK: iOS WebGL bellek baskısında doku bozulması (mip kaybı,
  // şeritli/bozuk binalar) yaşanıyor — dokunmatik cihazda 512 ile sınırlandırılır.
  try {
    const s = JSON.parse(localStorage.getItem('neoncoast_gfx_v1') || 'null');
    if (s && (s.tex === 256 || s.tex === 512 || s.tex === 1024)) {
      const mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || ('ontouchstart' in window && window.matchMedia('(pointer: coarse)').matches);
      TEX.max = mobile ? Math.min(s.tex, 512) : s.tex;
    }
  } catch { /* */ }
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  // Bir istek askıda kalırsa (yavaş ağ, takılan bağlantı) açılış sonsuza kadar beklemesin.
  const withTimeout = <T,>(p: Promise<T>, ms: number): Promise<T> => Promise.race([
    p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error('model zaman aşımı')), ms)),
  ]);
  const total = 2 + Object.keys(Q_URLS).length;
  let done = 0; const tick = () => { done++; onProgress?.(done, total); };
  // Şehir paketi kritik: bir kez yeniden dene (geçici ağ hatası açılışı çökertmesin).
  let pair: [GLTF, GLTF];
  const loadPair = () => Promise.all([withTimeout(parse(cityUrl, loader), 30000), withTimeout(parse(cityLodUrl, loader), 30000)]);
  try { pair = await loadPair(); }
  catch { pair = await loadPair(); }
  const [city, cityLod] = pair; tick(); tick();
  const q: Record<string, GLTF> = {};
  // ~90 dosyayı aynı anda indirmek/ayrıştırmak telefonda bellek patlaması yapar:
  // 4'erli gruplar hâlinde yükle; tek dosya bozuksa onu atla, açılış devam etsin.
  const entries = Object.entries(Q_URLS);
  const loadOne = async ([path, url]: [string, string]) => {
    const nm = path.split('/').pop()!.replace('.glb', '');
    try { q[nm] = await withTimeout(parse(url, loader), 12000); }
    catch (e) { console.warn('Model yüklenemedi, atlanıyor:', nm, e); }
    finally { tick(); }
  };
  // Karakterler (m_/w_) tek tek sırayla yüklenir: hepsi birden belleğe binmez.
  // Diğer eşyalar 4'erli gruplar hâlinde indirilir.
  const isChar = (path: string) => /\/(m|w)_[^/]+\.glb$/.test(path);
  const chars = entries.filter(([p]) => isChar(p)), rest = entries.filter(([p]) => !isChar(p));
  for (const e of chars) await loadOne(e);
  for (let i = 0; i < rest.length; i += 4) await Promise.all(rest.slice(i, i + 4).map(loadOne));
  for (const g of Object.values(q)) g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; if (!(m as unknown as { isSkinnedMesh?: boolean }).isSkinnedMesh) m.frustumCulled = true; } });
  // doku kalitesi: piksel (Nearest) örneklemeyi kaldır; mipmap + anisotropi
  const seen = new Set<THREE.Texture>();
  for (const g of [city, cityLod, ...Object.values(q)]) g.scene.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    for (const mt of Array.isArray(m.material) ? m.material : [m.material]) for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'] as const) {
      const t = (mt as THREE.MeshStandardMaterial)[key] as THREE.Texture | null; if (!t || seen.has(t)) continue; seen.add(t);
      shrinkTex(t);
      t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    }
  });
  buildKit(city); buildKit(cityLod);
  // KIT kendi geometri kopyalarını üretti; kaynak şehir sahnelerinin geometrileri artık
  // gereksiz (materyal/dokular KIT tarafından paylaşılır). Bellekten serbest bırak.
  for (const g of [city, cityLod]) {
    g.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); });
    g.scene.clear();
  }
  PACK = { q };
}

/** CC0 GLB prop (Kenney): yüksekliğe göre ölçeklenir, tabanı y=0'a oturur. */
export function cloneProp(name: string, height: number): THREE.Group | null {
  const src = PACK?.q[name]; if (!src) return null;
  const root = src.scene.clone(true); const bb = cachedBox(name, src.scene), sz = bb.getSize(_v3);
  const k = height / Math.max(0.0001, sz.y); const g = new THREE.Group(); const h = new THREE.Group(); h.scale.setScalar(k);
  root.position.set(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2); h.add(root); g.add(h);
  // Geometri GLB paketiyle paylaşılır: birleştirme sırasında serbest bırakılmamalı.
  g.userData.sharedGeo = true;
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = true; } });
  return g;
}

/** InstancedMesh materyal önbelleği: ağaç/çalı varyantları aynı materyali paylaşır (kopya yok). */
const instMatCache = new Map<string, THREE.Material>();
function instMat(src: THREE.MeshStandardMaterial): THREE.Material {
  if (src.name !== 'leafsGreen' && src.name !== 'woodBark') return src;
  let m = instMatCache.get(src.name);
  if (!m) {
    const c = src.clone();
    if (src.name === 'leafsGreen') { c.color.setHex(0x3c8a34); c.roughness = 0.85; }
    else { c.color.setHex(0x7a5a38); c.roughness = 0.95; }
    c.map = null; m = c; instMatCache.set(src.name, m);
  }
  return m;
}

/** İskelet animasyonu LOD adımı (s): yakın NPC her kare, uzak NPC seyrek güncellenir;
 *  görüş menzilinin dışındaki (Infinity) hiç güncellenmez. */
export function animLodStep(dist2: number): number {
  if (dist2 < 3600) return 0;          // < 60 m: her kare
  if (dist2 < 8100) return 1 / 30;     // 60–90 m: 2 karede bir
  if (dist2 < 22500) return 1 / 15;    // 90–150 m: 4 karede bir
  return Infinity;                     // çizilmeyen mesafe: iskelet hiç güncellenmez
}

/** Statik GLB'yi (tek/çok mesh) InstancedMesh'e çevirir. yerleşim: [x,y,z,rotY,ölçek]; height = ölçek 1'deki yükseklik. */
export function instProp(name: string, height: number, pl: [number, number, number, number, number][], cast = true, fit: 'y' | 'xz' = 'y'): THREE.Group | null {
  const src = PACK?.q[name]; if (!src || !pl.length) return null;
  const root = src.scene.clone(true); root.updateMatrixWorld(true);
  const bb = cachedBox('inst:' + name, src.scene), sz = bb.getSize(_v3);
  // Yükseklikle ölçeklemek düz modelleri (pizza, tabak) dev yapar; 'xz' en geniş yatay ölçüyü hedefler.
  const k = height / Math.max(0.0001, fit === 'xz' ? Math.max(sz.x, sz.z) : sz.y);
  const norm = new THREE.Matrix4().makeScale(k, k, k).multiply(new THREE.Matrix4().makeTranslation(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2));
  const grp = new THREE.Group(); grp.name = name; const tmp = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  root.traverse((o) => {
    const m = o as THREE.Mesh; if (!m.isMesh) return;
    const geo = m.geometry.clone();
    for (const an of ['position', 'normal']) { const a = geo.getAttribute(an) as THREE.BufferAttribute | undefined; if (a && !(a.array instanceof Float32Array)) { const f = new Float32Array(a.count * 3); for (let q2 = 0; q2 < a.count; q2++) { f[q2 * 3] = a.getX(q2); f[q2 * 3 + 1] = a.getY(q2); f[q2 * 3 + 2] = a.getZ(q2); } geo.setAttribute(an, new THREE.BufferAttribute(f, 3)); } }
    geo.applyMatrix4(tmp.copy(norm).multiply(m.matrixWorld));
    const mat = instMat(m.material as THREE.MeshStandardMaterial);
    const im = new THREE.InstancedMesh(geo, mat, pl.length);
    pl.forEach(([x, y, z, r, s], i) => { e.set(0, r, 0); q.setFromEuler(e); im.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s, s, s))); });
    im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = true;
    (im as THREE.InstancedMesh & { computeBoundingSphere?: () => void }).computeBoundingSphere?.();
    grp.add(im);
  });
  return grp;
}

/** Animasyonlu hayvan (husky/shiba/kedi). */
export interface AnimalRig { obj: THREE.Group; play(clip: 'idle' | 'walk' | 'run'): void; update(dt: number): void }
export function makeAnimal(name: string, length: number): AnimalRig | null {
  const src = PACK?.q[name]; if (!src) return null;
  const root = SkeletonUtils.clone(src.scene) as THREE.Group;
  // Skinned + quantized geometri: bbox yanlış çıkar; kemik konumlarından ölçü al
  root.updateMatrixWorld(true);
  const bb = new THREE.Box3(), tv = new THREE.Vector3();
  root.traverse((o) => { if ((o as THREE.Bone).isBone) bb.expandByPoint(o.getWorldPosition(tv)); });
  const sz = bb.getSize(new THREE.Vector3());
  const k = length * 1.1 / Math.max(0.0001, Math.max(sz.x, sz.z));
  const g = new THREE.Group(), h = new THREE.Group(); h.scale.setScalar(k); root.position.y = -bb.min.y + 0.02 / k; h.add(root); g.add(h);
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
  const mixer = new THREE.AnimationMixer(root);
  const find = (re: RegExp) => src.animations.find((a) => re.test(a.name) && !/HitReact|Death|Attack/.test(a.name));
  const clips = { idle: find(/(^|\|)Idle$/) ?? find(/Idle/), walk: find(/(^|\|)Walk$/) ?? find(/Jump/), run: find(/(Gallop|Run)$/) ?? find(/Walk/) };
  let cur = ''; let act: THREE.AnimationAction | null = null;
  return { obj: g, update: (dt) => mixer.update(dt), play(c) {
    if (cur === c) return; cur = c; const clip = clips[c]; if (!clip) return;
    const n = mixer.clipAction(clip); n.reset().fadeIn(0.2).play(); if (act) act.fadeOut(0.2); act = n;
  } };
}

// ------------------------------------------------------------------ insanlar
export interface GlbAnim {
  play(clip: 'idle' | 'walk' | 'run' | 'dance', timeScale: number): void;
  update(dt: number): void;
  pose: 'none' | 'aim' | 'up' | 'phone' | 'cower' | 'sit';
  pitch: number;
  /** havada mı (zıplama/düşme) */
  air: boolean;
}




// ------------------------------------------------------------------ Quaternius insanları (prosedürel iskelet animasyonu)
const QO = ['Root', 'Hips', 'Abdomen', 'Torso', 'Chest', 'Neck', 'Head', 'ShoulderL', 'UpperArmL', 'LowerArmL', 'HandL', 'ShoulderR', 'UpperArmR', 'LowerArmR', 'HandR', 'UpperLegL', 'LowerLegL', 'FootL', 'UpperLegR', 'LowerLegR', 'FootR'];
const SKIN_NAMES = new Set(['Skin']), HAIR_NAMES = new Set(['Hair', 'Hair_Blond', 'Hair_Brown', 'Eyebrows', 'Hair_Black']), KEEP_NAMES = new Set(['Eye', 'Visor']);
const qMatCache = new Map<string, Map<string, THREE.Material>>();
export interface QHumanOpts { skin?: number; hair?: number; tint?: number; scale?: number }

function qMaterials(file: string, root: THREE.Object3D, o: QHumanOpts) {
  const key = `${file}|${o.skin}|${o.hair}|${o.tint}`;
  let map = qMatCache.get(key);
  if (!map) {
    map = new Map();
    root.traverse((n) => {
      const m = n as THREE.Mesh; if (!m.isMesh) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        if (map!.has(mat.uuid)) continue;
        const c = mat.clone() as THREE.MeshStandardMaterial;
        if (SKIN_NAMES.has(mat.name) && o.skin !== undefined) c.color.setHex(o.skin);
        else if (HAIR_NAMES.has(mat.name) && o.hair !== undefined) c.color.setHex(o.hair);
        else if (!KEEP_NAMES.has(mat.name) && !SKIN_NAMES.has(mat.name) && !HAIR_NAMES.has(mat.name) && o.tint !== undefined) c.color.multiply(new THREE.Color(o.tint));
        c.roughness = Math.max(c.roughness, 0.7); c.metalness = 0;
        map!.set(mat.uuid, c);
      }
    });
    qMatCache.set(key, map);
  }
  root.traverse((n) => { const m = n as THREE.Mesh; if (m.isMesh) m.material = Array.isArray(m.material) ? m.material.map((x) => map!.get(x.uuid) ?? x) : (map!.get(m.material.uuid) ?? m.material); });
}

// Rq her iskelet karesinde ~30 kez çağrılır. Eskiden her çağrı yeni Quaternion + Euler
// ayırıyordu (40 NPC × 60 FPS ≈ 140 bin nesne/sn → GC takılması). Artık havuzdan döner.
// Zincirler en fazla 2 derinlikte olduğu için 8'lik halka yeterli.
const _rqPool = Array.from({ length: 8 }, () => new THREE.Quaternion());
let _rqI = 0;
const _rqE = new THREE.Euler();
const Rq = (x: number, y: number, z: number) => { _rqI = (_rqI + 1) & 7; return _rqPool[_rqI].setFromEuler(_rqE.set(x, y, z, 'XYZ')); };
const _headQ = new THREE.Quaternion();

// ------------------------------------------------------------------ iskeletli mesh birleştirme
// Quaternius insanı ~11 ayrı SkinnedMesh çiziyor (ten, saç, gömlek, pantolon, ayakkabı…).
// Aynı iskeleti ve aynı bağlama matrisini paylaşan, dokusuz ve opak parçalar tek SkinnedMesh'e
// indirilir; parça renkleri vertex rengine pişirilir. Görünüm aynı kalır, çizim çağrısı düşer.
// Herhangi bir doğrulama geçmezse HİÇBİR ŞEY değiştirilmez (geçmişte birleştirme karakterleri
// bozmuştu: dev kafa, kayıp kollar). Doğrulama: aynı iskelet, aynı bindMatrix, aynı dünya
// dönüşümü, aynı ebeveyn, aynı öznitelik kümesi, tutan köşe sayısı.
interface SkinMerge { geo: THREE.BufferGeometry; mat: THREE.Material; parts: number; bind: THREE.Matrix4; place: THREE.SkinnedMesh }
const skinMergeCache = new Map<string, SkinMerge | null>();
export const skinMergeStats = { models: 0, parts: 0, merged: 0, failed: 0 };
const failReasons: Record<string, number> = {};
export const skinMergeInfo = () => ({ ...skinMergeStats, reasons: { ...failReasons }, cached: skinMergeCache.size });
const fail = (why: string): null => { failReasons[why] = (failReasons[why] ?? 0) + 1; return null; };

const MERGE_ATTRS = ['position', 'normal', 'uv', 'skinIndex', 'skinWeight'] as const;
const tmpM = new THREE.Matrix4();
// SkeletonUtils.clone her mesh için ayrı Skeleton nesnesi kurar; kemik listesi aynıysa bağlama uzayı aynıdır.
const sameSkeleton = (a: THREE.Skeleton, b: THREE.Skeleton) =>
  a === b || (a.bones.length === b.bones.length && a.bones.every((bn, i) => bn === b.bones[i]));

/** Birleştirilebilir parçalar: dokusuz, opak, iskeletli, tek materyalli. */
/** İskelet gövde parçaları tek SkinnedMesh'e birleştirilir (NPC başına ~10 gövde
 *  parçası → 1-2 çizim). Sorun çıkarsa ?skinmerge=0 ile kapatılabilir. */
const SKIN_MERGE = (() => { try { return new URLSearchParams(location.search).get('skinmerge') !== '0'; } catch { return true; } })();

function mergeableParts(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const out: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    const m = o as THREE.SkinnedMesh;
    if (!m.isSkinnedMesh || !m.skeleton || Array.isArray(m.material)) return;
    const mt = m.material as THREE.MeshStandardMaterial;
    if (!mt || mt.map || mt.alphaMap || mt.transparent || (mt.opacity ?? 1) < 0.999) return;
    if (!m.geometry.getAttribute('skinIndex') || !m.geometry.getAttribute('skinWeight')) return;
    out.push(m);
  });
  return out;
}

/** Kuantize (int16/uint8) özniteliği float'a çevirir. `normalized` ise GPU'nun yaptığı
 *  bölmeyi burada yapmak ZORUNLU: yoksa konum 32767 katına çıkar (dev gövde) ve
 *  normalize normaller yüzünden model siyah görünür. */
function dequantArray(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): Float32Array {
  const f = new Float32Array(a.count * a.itemSize);
  const name = (a.array as unknown as { constructor: { name: string } }).constructor.name;
  const div = !a.normalized ? 1 : name === 'Int16Array' ? 32767 : name === 'Uint16Array' ? 65535 : name === 'Uint8Array' ? 255 : name === 'Int8Array' ? 127 : 1;
  // HAM dizi okunur: BufferAttribute.getX() normalize öznitelikte zaten bölüyor; getX/div iki kez
  // bölüp gövdeyi 32767 kat küçültüyordu (karakter görünmez oluyordu).
  const il = a as THREE.InterleavedBufferAttribute;
  const inter = !!il.isInterleavedBufferAttribute;
  const is = a.itemSize;
  for (let i = 0; i < a.count; i++) for (let c = 0; c < is; c++) {
    const raw = inter ? il.data.array[il.offset + i * il.data.stride + c] : (a.array as ArrayLike<number>)[i * is + c];
    f[i * is + c] = raw / div;
  }
  return f;
}

function buildMerged(parts: THREE.SkinnedMesh[]): SkinMerge | null {
  if (parts.length < 2) return fail('parts');
  const p0 = parts[0];
  const B0 = p0.bindMatrix.clone(), B0i = new THREE.Matrix4().copy(B0).invert();
  // Genel durum: parçaların bindMatrix'i matrixWorld'ünden farklı olabilir ama
  // A = matrixWorld · bindMatrix⁻¹ hepsinde aynıysa tek mesh'e indirgemek TAM eşittir.
  // Pişirme: T = B₀⁻¹ · Bᵢ, bağlama: B₀, yerleşim: parça 0'ın yerel dönüşümü.
  for (const p of parts) if (!sameSkeleton(p.skeleton, p0.skeleton)) return fail('skeleton');
  const common = MERGE_ATTRS.filter((k) => {
    const a0 = p0.geometry.getAttribute(k);
    return !!a0 && parts.every((p) => { const a = p.geometry.getAttribute(k); return !!a && a.itemSize === a0.itemSize; });
  });
  if (!common.includes('position') || !common.includes('skinIndex') || !common.includes('skinWeight')) return fail('attrs');
  const geos: THREE.BufferGeometry[] = [];
  let total = 0;
  for (const p of parts) {
    const g = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (!(common as readonly string[]).includes(k)) g.deleteAttribute(k);
    for (const k of common) {
      const a = g.getAttribute(k);
      if (!(a.array instanceof Float32Array) || a.normalized) g.setAttribute(k, new THREE.BufferAttribute(dequantArray(a), a.itemSize));
    }
    const mt = p.material as THREE.MeshStandardMaterial;
    g.applyMatrix4(tmpM.multiplyMatrices(B0i, p.bindMatrix));   // B₀⁻¹ · Bᵢ
    const n = g.getAttribute('position').count;
    const col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { col[i * 3] = mt.color.r; col[i * 3 + 1] = mt.color.g; col[i * 3 + 2] = mt.color.b; }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    total += n;
    geos.push(g);
  }
  const merged = mergeGeometries(geos, false);
  for (const g of geos) if (g !== merged) g.dispose();
  if (!merged || merged.getAttribute('position').count !== total || !merged.getAttribute('skinIndex')) { merged?.dispose(); return fail('merge'); }
  const mat = (p0.material as THREE.MeshStandardMaterial).clone();
  mat.vertexColors = true; mat.map = null; mat.needsUpdate = true;
  return { geo: merged, mat, parts: parts.length, bind: B0, place: p0 };
}

/** Parçaları A = matrixWorld·bindMatrix⁻¹ değerine göre grupla: yalnız aynı uzaydakiler birleşir.
 *  Kemik çocuğu olan parçalar (göz/vizör) farklı A taşır, tek başına kalır. */
function bucketByA(parts: THREE.SkinnedMesh[]): { key: string; list: THREE.SkinnedMesh[]; a: THREE.Matrix4 }[] {
  const out = new Map<string, { key: string; list: THREE.SkinnedMesh[]; a: THREE.Matrix4 }>();
  for (const p of parts) {
    const a = new THREE.Matrix4().multiplyMatrices(p.matrixWorld, new THREE.Matrix4().copy(p.bindMatrix).invert());
    const key = a.elements.map((v) => v.toFixed(3)).join(',');
    const b = out.get(key);
    if (b) b.list.push(p); else out.set(key, { key, list: [p], a });
  }
  return [...out.values()];
}

function applyMerged(parts: THREE.SkinnedMesh[], m: SkinMerge, root: THREE.Object3D): THREE.SkinnedMesh {
  const p0 = m.place;
  const mesh = new THREE.SkinnedMesh(m.geo, m.mat);
  mesh.name = 'body-merged';
  mesh.position.copy(p0.position); mesh.quaternion.copy(p0.quaternion); mesh.scale.copy(p0.scale);
  mesh.castShadow = true; mesh.receiveShadow = true;
  // İskeletli mesh: bağlama pozundaki bbox'a geniş pay verip frustum culling'i AÇ.
  // (Eskiden tamamen kapalıydı: kamera arkasındaki her gövde de çiziliyordu.)
  mesh.geometry.computeBoundingSphere();
  if (mesh.geometry.boundingSphere) mesh.geometry.boundingSphere.radius *= 1.8;
  mesh.frustumCulled = true;
  (p0.parent ?? root).add(mesh);
  mesh.bind(parts[0].skeleton, m.bind.clone());     // ortak iskelet, parça 0'ın bağlama uzayı
  for (const p of parts) p.parent?.remove(p);
  return mesh;
}

/**
 * Bıçak modeli (Mint "Low-Poly Survival Knife", CC0 1.0; kaynak ASSETS.md).
 * Elde tutulacak boya ölçeklenir ve en uzun ekseni ileri (+z) çevrilir.
 * Model yüklenmediyse null döner: oyuncunun bıçak saldırısı yine çalışır.
 */
export function makeKnifeModel(len = 0.3): THREE.Group | null {
  const src = PACK?.q['k_survival_knife']; if (!src) return null;
  const root = src.scene.clone(true); root.updateMatrixWorld(true);
  const bb = cachedBox('knife', src.scene), sz = bb.getSize(_v3);
  const g = new THREE.Group(), h = new THREE.Group();
  const k = len / Math.max(0.0001, Math.max(sz.x, sz.y, sz.z));
  // En uzun eksen bıçağın boyudur: uç +z'ye (ileri) çevrilir.
  if (sz.y >= sz.x && sz.y >= sz.z) h.rotation.x = -Math.PI / 2;
  else if (sz.x >= sz.z) h.rotation.y = Math.PI / 2;
  h.scale.setScalar(k);
  root.position.set(-(bb.min.x + bb.max.x) / 2, -(bb.min.y + bb.max.y) / 2, -(bb.min.z + bb.max.z) / 2);
  h.add(root); g.add(h);
  root.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.castShadow = true; m.frustumCulled = true; } });
  return g;
}

export function makeHumanQ(file: string, o: QHumanOpts = {}): HumanModel {
  if (!PACK || !PACK.q[file]) throw new Error('Model yok: ' + file);
  const root = SkeletonUtils.clone(PACK.q[file]!.scene) as THREE.Group;
  root.updateMatrixWorld(true);
  const bones: Record<string, THREE.Object3D> = {};
  root.traverse((n) => { const nm = n.name; if (QO.includes(nm)) bones[nm] = n; });
  const restM: Record<string, THREE.Quaternion> = {}, restL: Record<string, THREE.Quaternion> = {}, parent: Record<string, string | null> = {};
  for (const n of QO) { const b = bones[n]; if (!b) continue; restM[n] = b.getWorldQuaternion(new THREE.Quaternion()); restL[n] = b.quaternion.clone(); parent[n] = b.parent && QO.includes(b.parent.name) ? b.parent.name : null; }
  const P0 = bones.Root.parent ? bones.Root.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  const hipsY = bones.Hips.position.y;
  const sgnL = bones.UpperArmL.getWorldPosition(new THREE.Vector3()).x >= 0 ? 1 : -1; // sol kol hangi yönde
  qMaterials(file, root, o);
  // Uzak LOD silueti için renkler: ten/saç seçenekten, kıyafet GLB materyallerinden.
  const cheapCols = (() => {
    let shirt = 0x66788a, pants = 0x2a2f3a, skin = o.skin ?? 0xd9a37e, hair = o.hair ?? 0x15110e;
    const others: number[] = [];
    root.traverse((n) => {
      const m = n as THREE.SkinnedMesh; if (!m.isMesh) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        const sm = mat as THREE.MeshStandardMaterial; if (!sm?.color) continue;
        const nm = sm.name || '';
        if (SKIN_NAMES.has(nm)) { if (o.skin === undefined) skin = sm.color.getHex(); }
        else if (HAIR_NAMES.has(nm)) { if (o.hair === undefined) hair = sm.color.getHex(); }
        else if (!KEEP_NAMES.has(nm)) { const hex = sm.color.getHex(); if (!others.includes(hex)) others.push(hex); }
      }
    });
    if (others.length) shirt = others[0];
    if (others.length > 1) pants = others[1];
    if (o.tint !== undefined) {
      const tc = new THREE.Color(o.tint);
      shirt = new THREE.Color(shirt).multiply(tc).getHex(); pants = new THREE.Color(pants).multiply(tc).getHex();
    }
    return [shirt, pants, skin, hair] as const;
  })();
  // Gövde parçalarını tek SkinnedMesh'e indir (renkler vertex'e pişer); başarısızsa dokunulmaz.
  const skinKey = `${file}|${o.skin}|${o.hair}|${o.tint}`;
  const parts = SKIN_MERGE ? mergeableParts(root) : [];
  if (parts.length >= 2) {
    skinMergeStats.models++;
    skinMergeStats.parts += parts.length;
    for (const grp of bucketByA(parts)) {
      if (grp.list.length < 2) continue;
      const key = `${skinKey}#${grp.key}`;
      let sm = skinMergeCache.get(key);
      if (sm === undefined || (sm && sm.parts !== grp.list.length)) { sm = buildMerged(grp.list); skinMergeCache.set(key, sm); }
      if (sm) { applyMerged(grp.list, sm, root); skinMergeStats.merged++; } else skinMergeStats.failed++;
    }
  }
  // Frustum culling: tüm iskeletli parçalarda açık; bağlama pozu sınır küresi yoksa hesaplanır.
  root.traverse((n) => {
    const sm = n as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh) return;
    sm.frustumCulled = true;
    const g = sm.geometry;
    if (g && !g.boundingSphere) g.computeBoundingSphere();
  });
  const group = new THREE.Group(), rig = new THREE.Group(), holder = new THREE.Group();
  holder.scale.setScalar(o.scale ?? 0.94); holder.add(root); rig.add(holder); group.add(rig);
  const lod = makeCheapHuman(cheapCols[0], cheapCols[1], cheapCols[2], cheapCols[3]);
  lod.scale.setScalar(o.scale ?? 0.94);
  group.add(lod);

  const cur: Record<string, THREE.Quaternion> = {}, tgt: Record<string, THREE.Quaternion | undefined> = {};
  for (const n of QO) cur[n] = new THREE.Quaternion();
  const tmp2 = new THREE.Quaternion();
  const tq = (n: string, q: THREE.Quaternion) => { tgt[n] = (tgt[n] ?? new THREE.Quaternion()).copy(q).multiply(restM[n]); };

  let clip: 'idle' | 'walk' | 'run' | 'dance' = 'idle', ts = 1, phase = Math.random() * 6.28, blend = 0, t = 0, airB = 0;
  const hand = bones.HandR, handV = new THREE.Vector3();
  const guns = [new THREE.Group(), makeGun(1), makeGun(2), makeGun(3), makeGun(4)];
  // 5: bıçak modeli (CC0 GLB). Elde gösterildiğinde pivot ele taşınır (aşağıda).
  { const kn = makeKnifeModel(); if (kn) guns.push(kn); }
  const pivot = new THREE.Group(); root.add(pivot);
  for (let i = 1; i < guns.length; i++) pivot.add(guns[i]);

  const anim: GlbAnim = {
    pose: 'none', pitch: 0, air: false,
    play(c, s) { clip = c; ts = s; },
    update(dt) {
      t += dt;
      const moving = clip === 'walk' || clip === 'run';
      const base = clip === 'run' ? 9 : 5.7;
      if (moving) phase += dt * base * ts;
      blend += ((moving ? 1 : 0) - blend) * Math.min(1, dt * 8);
      const a = (clip === 'run' ? 0.85 : 0.42) * blend, kmax = (clip === 'run' ? 1.5 : 0.75) * blend;
      const sn = Math.sin(phase), cs = Math.cos(phase);
      for (const k of QO) tgt[k] = undefined;
      const sway = Math.sin(t * 1.6) * 0.03 * (1 - blend);
      // gövde: ileri eğim + omuz/kalça karşıt dönüşü (yürürken sağ omuz, sol bacakla birlikte ileri), baş sabit
      airB += ((anim.air ? 1 : 0) - airB) * Math.min(1, dt * 12);
      const lean = (clip === 'run' ? 0.2 : 0.05) * blend, tw = (clip === 'run' ? 0.3 : 0.15) * blend * sn * sgnL;
      tq('Hips', Rq(0, -tw * 0.5, 0)); tq('Abdomen', Rq(lean, tw * 0.5, 0)); tq('Torso', Rq(lean * 1.1, tw * 0.9, 0)); tq('Chest', Rq(lean * 1.2, tw, 0));
      tgt['Head'] = _headQ.copy(restM['Head']).premultiply(Rq(lean * 0.4, 0, 0));
      // bacaklar: kalça → diz (duruş fazında hafif bükülme + salınımda tam bükülme) → bilek (topuk/parmak)
      for (const side of ['L', 'R'] as const) {
        const sg = side === 'L' ? 1 : -1, s1 = sn * sg, c1 = cs * sg;
        const th = -a * s1, k = kmax * Math.max(0, c1) + 0.11 * blend * (1 - Math.min(1, Math.abs(s1)));
        tq('UpperLeg' + side, Rq(th, 0, 0)); tq('LowerLeg' + side, Rq(th + k, 0, 0));
        tq('Foot' + side, Rq((th > 0 ? Math.min(th, 0.8) * 0.9 : th * 0.25) * blend + k * 0.12 + 0.22 * Math.max(0, -s1) * blend, 0, 0));
      }
      if (anim.pose === 'cower' || anim.pose === 'sit') for (const side of ['L', 'R'] as const) { tq('UpperLeg' + side, Rq(-1.45, 0, 0)); tq('LowerLeg' + side, Rq(-1.45 + 1.55, 0, 0)); tq('Foot' + side, Rq(0, 0, 0)); }
      // kollar
      const armSide = (side: 'L' | 'R') => {
        const sd = side === 'L' ? sgnL : -sgnL, sg = side === 'L' ? 1 : -1;
        const down = Rq(0, 0, -sd * 1.3 + sway * sd);
        if (anim.pose === 'aim') {
          const q = Rq(-anim.pitch, 0, 0).multiply(Rq(0, -sd * (side === 'R' ? 1.5 : 1.35), 0));
          tq('UpperArm' + side, q); tq('LowerArm' + side, q); tq('Hand' + side, q);
        } else if (anim.pose === 'up') {
          const q = Rq(-0.15, 0, 0).multiply(Rq(0, 0, sd * 1.35)); tq('UpperArm' + side, q); tq('LowerArm' + side, q); tq('Hand' + side, q);
        } else if (anim.pose === 'cower') {
          const q = Rq(-2.5, 0, 0).multiply(Rq(0, 0, sd * 0.35)); tq('UpperArm' + side, q); tq('LowerArm' + side, Rq(-2.9, 0, 0).multiply(Rq(0, 0, sd * 0.35))); tq('Hand' + side, q);
        } else if (anim.pose === 'sit') {
          tq('UpperArm' + side, Rq(-0.7, 0, 0).multiply(down)); tq('LowerArm' + side, Rq(-1.5 + Math.sin(t * 1.3 + (side === 'L' ? 1 : 0)) * 0.12, 0, 0).multiply(down));
        } else if (anim.pose === 'phone' && side === 'R') {
          tq('UpperArm' + side, Rq(-0.35, 0, 0).multiply(down)); tq('LowerArm' + side, Rq(-2.2, 0, 0).multiply(down));
        } else {
          const sw = a * 0.8 * sn * sg;
          const bend = 0.12 + (clip === 'run' ? 0.9 : 0.25) * blend;
          tq('UpperArm' + side, Rq(sw, 0, 0).multiply(down)); tq('LowerArm' + side, Rq(sw - bend, 0, 0).multiply(down));
        }
      };
      armSide('L'); armSide('R');
      if (airB > 0.02) {   // zıplama / düşüş: bir diz yukarı, kollar yukarı-yana
        const mix = (n: string, q: THREE.Quaternion) => { const t0 = tgt[n] ?? restM[n].clone(); tgt[n] = t0.clone().slerp(q.clone().multiply(restM[n]), airB); };
        mix('UpperLegL', Rq(-0.95, 0, 0)); mix('LowerLegL', Rq(0.35, 0, 0)); mix('FootL', Rq(0.35, 0, 0));
        mix('UpperLegR', Rq(0.3, 0, 0)); mix('LowerLegR', Rq(0.95, 0, 0)); mix('FootR', Rq(0.5, 0, 0));
        for (const side of ['L', 'R'] as const) { const sd = side === 'L' ? sgnL : -sgnL, q = Rq(-0.6, 0, 0).multiply(Rq(0, 0, sd * 2.0)); mix('UpperArm' + side, q); mix('LowerArm' + side, q); mix('Hand' + side, q); }
      }
      // iskelet zincirini uygula (üst -> alt)
      for (const n of QO) {
        const b = bones[n]; if (!b) continue;
        const pn = parent[n], pq = pn ? cur[pn] : P0, tg = tgt[n];
        if (tg) { tmp2.copy(pq).invert(); b.quaternion.copy(tmp2.multiply(tg)); cur[n].copy(tg); }
        else { b.quaternion.copy(restL[n]); cur[n].copy(pq).multiply(restL[n]); }
      }
      // Bacaklar açıldıkça kalça alçalmalı (düz bacak L*cosθ); aksi halde ayaklar yerden kalkar ve karakter "zıplıyor/uzuyor" görünür.
      const thMax = Math.max(Math.abs(a * sn), Math.abs(a * sn) + 0) ; // iki bacak karşıt fazda: aynı genlik
      const kneeLift = Math.max(0, cs) * kmax * 0.5;                 // sallanan bacağın dizi bükülünce biraz yükselir
      const cowerDrop = anim.pose === 'cower' ? hipsY * 0.42 : anim.pose === 'sit' ? hipsY * 0.46 : 0;
      bones.Hips.position.y = hipsY - cowerDrop - hipsY * (clip === 'run' ? 0.8 : 0.96) * (1 - Math.cos(thMax)) + hipsY * 0.04 * Math.abs(cs) * blend * (clip === 'run' ? 1 : 0.5) - hipsY * 0.0 * kneeLift;
      // silah ele
      if (guns.some((g, i) => i > 0 && g.visible)) {
        root.updateMatrixWorld(true);
        hand.getWorldPosition(handV); root.worldToLocal(handV);
        pivot.position.copy(handV);
        // Eskiden pivots sabit 66° aşağı eğikti → silah havada süzülüyor, elde değil gibi
        // görünüyordu. Artık "kolçak" duruşu: hafif aşağı bakan namlu; nişanda kamerayla aynı açı.
        if (anim.pose === 'aim') pivot.quaternion.copy(Rq(-anim.pitch, 0, 0)); else pivot.quaternion.copy(Rq(0.3, 0, 0));
      }
    },
  };
  const dummy = () => new THREE.Group();
  return { group, rig, legL: dummy(), legR: dummy(), armL: dummy(), armR: dummy(), guns, anim, lod };
}

/** Araba boyası: çevre yansıması güçlendirme + ince fresnel kenar ışığı (GLSL, ek dosya yok). */
function polishPaint(m: THREE.MeshPhysicalMaterial) {
  m.envMapIntensity = 1.35;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <opaque_fragment>',
      `#include <opaque_fragment>
      float rimK = pow(1.0 - abs(dot(normalize(vNormal), normalize(-vViewPosition))), 3.0);
      gl_FragColor.rgb += rimK * vec3(0.055, 0.075, 0.11);`,
    );
  };
}

// Araç GLB gövdeleri özgün mesh hiyerarşileriyle bırakılır. Birleştirme, bazı meshopt
// modellerinde gövde sınırlarını/koordinatlarını bozup yalnız tekerleri göstermiştir.
// ------------------------------------------------------------------ Quaternius araçları
const Q_CARS: Partial<Record<CarType, string[]>> = { sedan: ['c_NormalCar1', 'c_NormalCar2', 'k_sedan', 'k_hatchback_sports', 'c_TownCar'], suv: ['c_SUV', 'k_suv', 'k_suv_luxury'], taxi: ['c_Taxi', 'k_taxi'], police: ['c_Cop', 'k_police_car'], sport: ['c_SportsCar', 'c_SportsCar2', 'k_sedan_sports', 'c_GT3'], ambulance: ['k_ambulance'], van: ['k_delivery_van', 'k_garbage_truck', 'k_truck'], firetruck: ['k_firetruck'], moto: ['c_Motorcycle'] };
function makeQCar(type: CarType, color: number): CarModel | null {
  const files = Q_CARS[type]; if (!PACK || !files) return null;
  const file = files[Math.floor(Math.random() * files.length)];
  const spec = CAR_SPECS[type];
  // TELEFON: o dosya indirilemediyse (yükleme tek dosyayı sessizce atlayabiliyor)
  // korumasız `q[file].scene` erişimi açılışı çökertiyordu — prosedürel araca düş.
  const src = PACK.q[file]; if (!src) return null;
  const root = src.scene.clone(true);
  // Tekerleri önce ayır (kökten çıkar): birleştirme planı yalnız gövde mesh'lerini görür.
  const bb = cachedBox('car:' + file, src.scene), size = bb.getSize(_v3);
  const sc = spec.len / size.z;
  const group = new THREE.Group(), body = new THREE.Group(), holder = new THREE.Group();
  holder.scale.setScalar(sc); holder.add(root); body.add(holder); group.add(body);
  const head = new THREE.MeshBasicMaterial({ color: 0x222222 }), tail = new THREE.MeshBasicMaterial({ color: 0x330000 });
  let bodyMat: THREE.MeshPhysicalMaterial | null = null;
  const recolor = type !== 'taxi' && type !== 'police';
  const spins: THREE.Object3D[] = [], steers: THREE.Object3D[] = [];
  const wheels: THREE.Object3D[] = [];
  root.traverse((n) => { if (/wheel/i.test(n.name) && n.parent === root) wheels.push(n); });
  const detail = new THREE.Group();
  group.add(detail);
  for (const w of wheels) {
    const wp = new THREE.Vector3();
    w.getWorldPosition(wp);
    const front = /front|[\-_\s]f(?:r|l|ront)?(?:[\-_\s]|$)/i.test(w.name) || (size.z > 0.01 && (wp.z - (bb.min.z + bb.max.z) / 2) * sc > 0);
    const spin = new THREE.Group(), steer = new THREE.Group();
    steer.position.copy(w.position); w.position.set(0, 0, 0);
    root.remove(w); spin.add(w); steer.add(spin); detail.add(steer);
    spins.push(spin); if (front) steers.push(steer);
  }
  // Her gövde parçasını özgün geometrisiyle çiz; araç grubu zaten mesafede cull edilir.
  const paintFor = (src: THREE.Material) => {
    if (!bodyMat) {
      const sm = src as THREE.MeshStandardMaterial;
      bodyMat = new THREE.MeshPhysicalMaterial({ color: recolor ? color : sm.color, metalness: 0.7, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 });
    }
    return bodyMat;
  };
  const glassM = new THREE.MeshPhysicalMaterial({ color: 0x0e1822, metalness: 0.55, roughness: 0.06, clearcoat: 1, envMapIntensity: 1.5 });
  const chromeM = new THREE.MeshStandardMaterial({ color: 0xb9bec7, metalness: 1, roughness: 0.2, envMapIntensity: 1.3 });
  const rubberM = new THREE.MeshStandardMaterial({ color: 0x0b0b0c, roughness: 0.92, metalness: 0.02 });
  const rimM = new THREE.MeshStandardMaterial({ color: 0xc6cad1, metalness: 0.95, roughness: 0.24, envMapIntensity: 1.3 });
  const swap = (mat: THREE.Material) => {
    if (mat.name === 'Paint') return paintFor(mat);
    if (mat.name === 'LampHead') return head;
    if (mat.name === 'LampTail') return tail;
    if (/glass|window|windshield/i.test(mat.name)) return glassM;
    if (/chrome/i.test(mat.name)) return chromeM;
    if (/tire|tyre|rubber/i.test(mat.name)) return rubberM;
    if (/rim|alloy|wheel/i.test(mat.name)) return rimM;
    const sm = mat as THREE.MeshStandardMaterial; if (sm.isMeshStandardMaterial) { sm.metalness = Math.min(sm.metalness, 0.35); sm.roughness = Math.max(0.35, sm.roughness); }
    return mat;
  };
  // Özgün mesh hiyerarşisi korunur; hatalı GLB alt-sınırları araç gövdesini
  // frustum dışında gösterip yalnız tekerleri bırakabildiğinden alt mesh culling kapalıdır.
  root.traverse((n) => {
    const m = n as THREE.Mesh; if (!m.isMesh) return;
    m.castShadow = true;
    m.frustumCulled = false;
    m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
  });
  if (!bodyMat) bodyMat = new THREE.MeshPhysicalMaterial({ color });
  polishPaint(bodyMat);
  for (const w of wheels) w.traverse((n) => { const m = n as THREE.Mesh; if (!m.isMesh) return; const mt = m.material as THREE.MeshStandardMaterial; if (!mt || !mt.isMeshStandardMaterial) return; if (/tire|tyre|rubber/i.test(mt.name)) m.material = rubberM; else if (/rim|alloy|wheel/i.test(mt.name)) m.material = rimM; });
  const H = size.y * sc, L = spec.len;
  const beams: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) { const bm = new THREE.Mesh(beamGeo, beamMat); bm.position.set(sx * 0.6, H * 0.4, L / 2 - 0.1); bm.rotation.x = 0.07; bm.visible = false; body.add(bm); beams.push(bm); }
  addHeadlightFX(body, [-spec.wid / 2 + 0.38, spec.wid / 2 - 0.38], H * 0.4, L / 2 - 0.1, beams);
  const lod = makeCarLod(type, color);
  group.add(lod);
  let bar: CarModel['bar'];
  if (type === 'police' || type === 'ambulance' || type === 'firetruck') {
    const red = new THREE.MeshBasicMaterial({ color: 0x220000 }), blue = new THREE.MeshBasicMaterial({ color: 0x000022 });
    const geo = new THREE.BoxGeometry(0.42, 0.1, 0.22);
    const r = new THREE.Mesh(geo, red), b = new THREE.Mesh(geo, blue);
    r.position.set(-0.24, H + 0.02, -0.1); b.position.set(0.24, H + 0.02, -0.1); body.add(r, b);
    bar = { red, blue };
  }
  return { group, body, spins, steers, head, tail, bar, bodyMat, beams, spec, lod, detail };
}
setQCarFactory((type, color) => {
  return makeQCar(type, color);
});


// ------------------------------------------------------------------ Quaternius Downtown City MegaKit (CC0)
export interface KitPart { geo: THREE.BufferGeometry; mat: THREE.Material }
const KIT = new Map<string, KitPart[]>();
function buildKit(gltf: GLTF) {
  gltf.scene.updateMatrixWorld(true);
  for (const child of gltf.scene.children) {
    const parts: KitPart[] = [];
    child.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const geo = m.geometry.clone();
      // meshopt/quantization: normalize edilmiş int16 öznitelikleri float'a çevir (matris uygularken kırpılmasın)
      for (const k of Object.keys(geo.attributes)) {
        const a = geo.getAttribute(k) as THREE.BufferAttribute;
        if (!(a.array instanceof Float32Array) || (a as unknown as { isInterleavedBufferAttribute?: boolean }).isInterleavedBufferAttribute) {
          const f = new Float32Array(a.count * a.itemSize);
          for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = [a.getX, a.getY, a.getZ, a.getW][c].call(a, i);
          geo.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize));
        }
      }
      geo.applyMatrix4(m.matrixWorld);
      geo.deleteAttribute('color'); // vertex rengi paketin aşınma maskesi; kapalı
      const mat = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial;
      mat.vertexColors = false; mat.needsUpdate = true;
      parts.push({ geo, mat });
    });
    // aynı materyali paylaşan parçaları tek geometride birleştir (çizim çağrısı sayısını düşürür, görünüm aynı)
    const by = new Map<string, KitPart[]>();
    for (const q of parts) { const l = by.get(q.mat.uuid) ?? []; l.push(q); by.set(q.mat.uuid, l); }
    const merged: KitPart[] = [];
    for (const l of by.values()) {
      if (l.length === 1) { merged.push(l[0]); continue; }
      const keys = Object.keys(l[0].geo.attributes).filter((k) => l.every((q) => q.geo.attributes[k]));
      for (const q of l) for (const k of Object.keys(q.geo.attributes)) if (!keys.includes(k)) q.geo.deleteAttribute(k);
      for (const q of l) if (!q.geo.index) q.geo.setIndex([...Array(q.geo.attributes.position.count).keys()]);
      const g = mergeGeometries(l.map((q) => q.geo), false);
      merged.push(g ? { geo: g, mat: l[0].mat } : l[0]);
    }
    KIT.set(child.name, merged);
  }
}
// ------------------------------------------------------------------ NPC aksesuarları
export interface NpcGear { hat?: 'cap' | 'beanie' | 'police' | 'none'; shades?: boolean; bag?: boolean }
const gGeo = {
  crown: new THREE.SphereGeometry(0.145, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  band: new THREE.CylinderGeometry(0.148, 0.148, 0.075, 12),
  brim: new THREE.BoxGeometry(0.24, 0.02, 0.14).translate(0, 0, 0.11),
  visor: new THREE.BoxGeometry(0.27, 0.025, 0.1).translate(0, -0.01, 0.13),
  lens: new THREE.BoxGeometry(0.095, 0.045, 0.02),
  bridge: new THREE.BoxGeometry(0.03, 0.012, 0.015),
  pack: new THREE.BoxGeometry(0.3, 0.36, 0.16),
  strap: new THREE.BoxGeometry(0.035, 0.3, 0.02),
};
// Aksesuarlar (şapka/gözlük/çanta) tek vertex renkli mesh olarak birleştirilir: kombinasyon
// başına bir geometri önbellekte paylaşılır → ped başına 1 çizim çağrısı (eskiden 2-7).
const gearMatV = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 });
const gearCache = new Map<string, THREE.BufferGeometry>();
function gearGeo(o: NpcGear): THREE.BufferGeometry | null {
  const hat = o.hat && o.hat !== 'none' ? o.hat : 'none';
  if (hat === 'none' && !o.shades && !o.bag) return null;
  const key = `${hat}|${o.shades ? 1 : 0}|${o.bag ? 1 : 0}`;
  let geo = gearCache.get(key);
  if (geo) return geo;
  const parts: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();
  const add = (g: THREE.BufferGeometry, hex: number, x: number, y: number, z: number) => {
    const q = g.clone(); q.translate(x, y, z); q.deleteAttribute('uv');
    col.setHex(hex);
    const n = q.getAttribute('position').count, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { arr[i * 3] = col.r; arr[i * 3 + 1] = col.g; arr[i * 3 + 2] = col.b; }
    q.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    parts.push(q);
  };
  if (hat !== 'none') {
    const c = hat === 'police' ? 0x16233c : hat === 'beanie' ? 0x2a2f3a : 0x9c2f3a;
    add(gGeo.crown, c, 0, 1.545, 0);
    if (hat === 'cap') add(gGeo.brim, c, 0, 1.555, 0);
    if (hat === 'beanie') add(gGeo.band, c, 0, 1.545, 0);
    if (hat === 'police') add(gGeo.visor, 0x0d1522, 0, 1.55, 0);
  }
  if (o.shades) {
    add(gGeo.lens, 0x101014, -0.06, 1.47, 0.105);
    add(gGeo.lens, 0x101014, 0.06, 1.47, 0.105);
    add(gGeo.bridge, 0x101014, 0, 1.474, 0.11);
  }
  if (o.bag) {
    add(gGeo.pack, 0x3d4756, 0, 1.12, -0.2);
    add(gGeo.strap, 0x242a33, -0.1, 1.28, -0.09);
    add(gGeo.strap, 0x242a33, 0.1, 1.28, -0.09);
  }
  const merged = mergeGeometries(parts, false);
  for (const q of parts) if (q !== merged) q.dispose();
  if (!merged) return null;
  merged.computeBoundingSphere();
  gearCache.set(key, merged);
  return merged;
}
/** Yüz ve kıyafet çeşitliliği: GLB gövdeye şapka, güneş gözlüğü ve sırt çantası ekler.
 *  Hepsi tek mesh'te birleşir; gölge atmaz (çizim maliyeti düşük kalsın). */
export function addNpcGear(model: HumanModel, o: NpcGear) {
  const geo = gearGeo(o); if (!geo) return;
  const m = new THREE.Mesh(geo, gearMatV);
  m.castShadow = false; m.receiveShadow = false; m.frustumCulled = true;
  m.userData.gear = true;      // uzaktaki NPC'de gizlenir (draw call tasarrufu)
  m.userData.noShadow = true;
  model.rig.add(m);
}

export const kit = (name: string): KitPart[] => { const k = KIT.get(name); if (!k) throw new Error('Kit parçası yok: ' + name); return k; };
export const kitBox = (name: string) => { const b = new THREE.Box3(); for (const p of kit(name)) { p.geo.computeBoundingBox(); b.union(p.geo.boundingBox!); } return b; };
