import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Ortak geometriye sahip örnekler GPU'ya yalnız görünür liste değiştiğinde yüklenir. */
export class PackedInstances<T> {
  private old: T[] = [];
  private dirty = false;
  constructor(readonly meshes: THREE.InstancedMesh[]) {
    for (const m of meshes) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false; // Her örneği zaten çağıran taraf eliyor; bounding sphere değişken.
      m.count = 0;
      m.visible = false;
    }
  }
  write(items: readonly T[], put: (mesh: THREE.InstancedMesh, item: T, slot: number) => void, force = false) {
    if (!force && !this.dirty && items.length === this.old.length && items.every((v, i) => v === this.old[i])) return;
    this.dirty = force;
    if (!force) { this.old.length = 0; for (const item of items) this.old.push(item); }
    for (const m of this.meshes) {
      m.count = Math.min(items.length, m.instanceMatrix.count);
      m.visible = m.count > 0;
      if (!m.count) continue;
      for (let i = 0; i < m.count; i++) put(m, items[i], i);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}

/** Aynı malzeme/kenar davranışı olan hareketsiz opak parçaları küçük alanlarda birleştir. */
export function batchStatic(roots: readonly THREE.Object3D[], dest: THREE.Scene, skip: ReadonlySet<THREE.Object3D>) {
  const buckets = new Map<string, THREE.Mesh[]>(), bounds = new THREE.Box3(), center = new THREE.Vector3(), size = new THREE.Vector3();
  for (const root of roots) {
    root.updateMatrixWorld(true);
    const visit = (o: THREE.Object3D) => {
      if (skip.has(o) || !o.visible) return;
      const m = o as THREE.Mesh;
      if (m.isMesh && m.type === 'Mesh' && !(m as THREE.InstancedMesh).isInstancedMesh && !Array.isArray(m.material) &&
          !m.material.transparent && !m.material.alphaTest && !m.customDepthMaterial && !m.customDistanceMaterial &&
          m.layers.mask === 1 && !m.renderOrder && !m.morphTargetInfluences && m.geometry.drawRange.count === Infinity &&
          m.matrixWorld.determinant() > 0) {
        const geo = m.geometry;
        if (!geo.boundingBox) geo.computeBoundingBox();
        bounds.copy(geo.boundingBox!).applyMatrix4(m.matrixWorld);
        if (bounds.getSize(size).x <= 72 && size.z <= 72) {
          bounds.getCenter(center);
          const attrs = Object.keys(geo.attributes).sort().map((k) => {
            const a = geo.getAttribute(k);
            return `${k}:${a.itemSize}:${a.array.constructor.name}:${a.normalized}`;
          }).join(',');
          const key = `${Math.floor(center.x / 100)},${Math.floor(center.z / 100)},${m.material.uuid},${m.castShadow},${m.receiveShadow},${!!geo.index},${attrs}`;
          const list = buckets.get(key);
          if (list) list.push(m); else buckets.set(key, [m]);
        }
      }
      for (const child of o.children) visit(child);
    };
    visit(root);
  }
  const mat = new THREE.Matrix4();
  for (const list of buckets.values()) {
    if (list.length < 3) continue;
    let merged: THREE.Mesh;
    const first = list[0];
    if (list.every((m) => m.geometry === first.geometry)) {
      const inst = new THREE.InstancedMesh(first.geometry, first.material, list.length);
      list.forEach((m, i) => inst.setMatrixAt(i, m.matrixWorld));
      inst.computeBoundingSphere();
      merged = inst;
    } else {
      // Çevrilmiş nicelenmiş öznitelikleri ve interleaved GLB tamponlarını bozma.
      if (Object.values(first.geometry.attributes).some((a) => !(a instanceof THREE.BufferAttribute) || !(a.array instanceof Float32Array) || a.normalized)) continue;
      const geos = list.map((m) => m.geometry.clone().applyMatrix4(mat.copy(m.matrixWorld)));
      const geo = mergeGeometries(geos, false);
      for (const g of geos) g.dispose();
      if (!geo) continue;
      merged = new THREE.Mesh(geo, first.material);
    }
    merged.castShadow = first.castShadow;
    merged.receiveShadow = first.receiveShadow;
    for (const m of list) m.removeFromParent();
    dest.add(merged);
  }
}

export function setFrustum(camera: THREE.Camera, frustum: THREE.Frustum, matrix: THREE.Matrix4) {
  camera.updateWorldMatrix(true, false);
  return frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
}
