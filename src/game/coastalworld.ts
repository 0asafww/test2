import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Colliders, groundHeight } from './physics';
import { COASTAL_HOMES, COASTAL_ROAD_SAMPLES, COASTAL_STAIRS, isCoastalDistrict, nearestCoastalRoad } from './coastaldistrict';
import { glbReady, instProp, kit } from './glbmodels';

type Placement = [number, number, number, number, number];

function roadRibbon(samples: { x: number; y: number; z: number }[][], halfWidth: number, lift: number) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const path of samples) {
    const base = positions.length / 3;
    let dist = 0;
    for (let i = 0; i < path.length; i++) {
      const p = path[i];
      if (i > 0) dist += Math.hypot(p.x - path[i - 1].x, p.z - path[i - 1].z);
      const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
      const dx = b.x - a.x, dz = b.z - a.z, inv = 1 / (Math.hypot(dx, dz) || 1);
      const nx = dz * inv, nz = -dx * inv;
      positions.push(p.x + nx * halfWidth, p.y + lift, p.z + nz * halfWidth, p.x - nx * halfWidth, p.y + lift, p.z - nz * halfWidth);
      const v = dist / 6;
      uvs.push(0, v, 1, v);
    }
    for (let i = 0; i < path.length - 1; i++) {
      const a = base + i * 2, b = a + 2;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices); g.computeVertexNormals();
  return g;
}

/** Kıyı yolunun şehir ızgarasına bağlandığı ağzı geniş bir asfalt yamayla kapatır.
 *  Böylece dar kıvrımlı yol, ızgara kavşağının ortasında kopuk bir leke gibi bitmez. */
function junctionPads(mat: THREE.Material) {
  const g = new THREE.Group();
  const x0 = 338.668, x1 = 356.5, h0 = 9.6, h1 = 4.7;
  for (const zc of [-169.334, 169.334]) {
    const pos = [
      x0, 0.088, zc - h0, x0, 0.088, zc + h0,
      x1, 0.088, zc + h1, x1, 0.088, zc - h1,
    ];
    const uv = [x0 / 6, (zc - h0) / 6, x0 / 6, (zc + h0) / 6, x1 / 6, (zc + h1) / 6, x1 / 6, (zc - h1) / 6];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex([0, 2, 1, 0, 3, 2]); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; g.add(m);
  }
  return g;
}

function addFallbackHomes(scene: THREE.Scene, placements: Placement[]) {
  if (!placements.length) return;
  const body = new THREE.InstancedMesh(new THREE.BoxGeometry(10, 6, 9), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82 }), placements.length);
  const roof = new THREE.InstancedMesh(new THREE.ConeGeometry(7.3, 2.8, 4).rotateY(Math.PI / 4), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), placements.length);
  const door = new THREE.InstancedMesh(new THREE.BoxGeometry(2.5, 3.2, 0.15), new THREE.MeshStandardMaterial({ color: 0x314755, roughness: 0.75 }), placements.length);
  const dummy = new THREE.Object3D(), colors = [0xe6c9a5, 0xd7d9d3, 0xd7b9a0, 0xb8c9c1, 0xe0d3bc];
  placements.forEach(([x, y, z, rot, scale], i) => {
    dummy.position.set(x, y + 3 * scale, z); dummy.rotation.set(0, rot, 0); dummy.scale.setScalar(scale); dummy.updateMatrix(); body.setMatrixAt(i, dummy.matrix);
    dummy.position.y = y + 7.25 * scale; dummy.updateMatrix(); roof.setMatrixAt(i, dummy.matrix);
    dummy.position.set(x + Math.sin(rot) * 5.05 * scale, y + 1.7 * scale, z + Math.cos(rot) * 5.05 * scale); dummy.scale.set(scale, scale, scale); dummy.updateMatrix(); door.setMatrixAt(i, dummy.matrix);
    body.setColorAt(i, new THREE.Color(colors[i % colors.length])); roof.setColorAt(i, new THREE.Color([0x725b50, 0x58666c, 0x815d49, 0x606b5a][i % 4]));
  });
  for (const m of [body, roof, door]) { m.castShadow = true; m.receiveShadow = true; m.computeBoundingSphere(); scene.add(m); }
}

function addDriveways(scene: THREE.Scene, homes: Placement[]) {
  const positions: number[] = [], indices: number[] = [];
  for (const [x, , z] of homes) {
    const road = nearestCoastalRoad(x, z);
    if (!road || road.distance < 4 || road.distance > 52) continue;
    const vx = road.x - x, vz = road.z - z, len = Math.hypot(vx, vz) || 1;
    const ux = vx / len, uz = vz / len, startX = x + ux * 5.8, startZ = z + uz * 5.8;
    const endX = road.x - ux * 4.0, endZ = road.z - uz * 4.0;
    const px = -uz * 1.55, pz = ux * 1.55, steps = Math.max(2, Math.ceil(len / 2.5)), base = positions.length / 3;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps, cx = startX + (endX - startX) * t, cz = startZ + (endZ - startZ) * t;
      const y = groundHeight(cx, cz) + 0.045;
      positions.push(cx + px, y, cz + pz, cx - px, y, cz - pz);
      if (i < steps) { const a = base + i * 2, b = a + 2; indices.push(a, a + 1, b, a + 1, b + 1, b); }
    }
  }
  if (!positions.length) return;
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geo.setIndex(indices); geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xaaa99e, roughness: 0.95, side: THREE.DoubleSide }));
  mesh.receiveShadow = true; scene.add(mesh);
}

function makeSign(text: string) {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
  const g = canvas.getContext('2d')!; g.fillStyle = '#102a37'; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = '#64e1d3'; g.lineWidth = 6; g.strokeRect(8, 8, 496, 112);
  g.fillStyle = '#effff9'; g.font = 'bold 46px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 65);
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex, toneMapped: false, side: THREE.DoubleSide });
}

export function buildCoastalDistrict(scene: THREE.Scene, col: Colliders, rnd: () => number, lampMat: THREE.MeshBasicMaterial) {
  const roads = COASTAL_ROAD_SAMPLES.map((r) => r.points);
  // Şehir yolunun kendi asfalt/bordür malzemesini kullan: kıyı yolu ile ızgara
  // aynı dokuyu ve rengi paylaşır, birleşme yeri görünmez olur.
  const streetParts = kit('Street_4Lane');
  const asphaltSrc = streetParts.find((p) => p.mat.name === 'MI_Asphalt')?.mat as THREE.MeshStandardMaterial | undefined;
  const trimSrc = streetParts.find((p) => /Trim/.test(p.mat.name ?? ''))?.mat as THREE.MeshStandardMaterial | undefined;
  const asphaltMat = asphaltSrc ? asphaltSrc.clone() : new THREE.MeshStandardMaterial({ color: 0x343a40, roughness: 0.93, metalness: 0.02 });
  asphaltMat.vertexColors = false; asphaltMat.polygonOffset = true; asphaltMat.polygonOffsetFactor = -2; asphaltMat.polygonOffsetUnits = -2;
  if (asphaltMat.map) { asphaltMat.map.wrapS = asphaltMat.map.wrapT = THREE.RepeatWrapping; asphaltMat.map.needsUpdate = true; }
  const shoulderMat = trimSrc ? trimSrc.clone() : new THREE.MeshStandardMaterial({ color: 0xb5b1a6, roughness: 0.94 });
  shoulderMat.vertexColors = false; shoulderMat.polygonOffset = true; shoulderMat.polygonOffsetFactor = -2; shoulderMat.polygonOffsetUnits = -2;
  if (shoulderMat.map) { shoulderMat.map.wrapS = shoulderMat.map.wrapT = THREE.RepeatWrapping; shoulderMat.map.needsUpdate = true; }
  const shoulders = new THREE.Mesh(roadRibbon(roads, 5.3, 0.035), shoulderMat);
  const asphalt = new THREE.Mesh(roadRibbon(roads, 3.8, 0.075), asphaltMat);
  shoulders.receiveShadow = true; asphalt.receiveShadow = true; scene.add(shoulders, asphalt, junctionPads(asphaltMat));

  let dashCount = 0;
  for (const path of roads) dashCount += Math.ceil(path.length / 3);
  const dashes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.035, 2.5), new THREE.MeshBasicMaterial({ color: 0xe9c96c, toneMapped: false }), dashCount);
  const dummy = new THREE.Object3D(); let di = 0;
  for (const path of roads) for (let i = 1; i < path.length - 1; i += 3) {
    const p = path[i], a = path[i - 1], b = path[i + 1];
    dummy.position.set(p.x, p.y + 0.12, p.z); dummy.rotation.set(0, Math.atan2(b.x - a.x, b.z - a.z), 0); dummy.updateMatrix(); dashes.setMatrixAt(di++, dummy.matrix);
  }
  dashes.count = di; dashes.computeBoundingSphere(); scene.add(dashes);

  // Low retaining walls step with the contours instead of cutting through the slopes.
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x77766e, roughness: 0.96 });
  const wallGeo = new THREE.BoxGeometry(1, 1, 0.65), wallSites: [number, number, number, number, number][] = [];
  const wallLines = [
    [[371, -177], [385, -164], [400, -147]],
    [[437, 147], [454, 132], [472, 116]],
    [[375, 72], [389, 83], [402, 91]],
  ];
  for (const line of wallLines) for (let j = 1; j < line.length; j++) {
    const a = line[j - 1], b = line[j], len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.ceil(len / 5);
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t;
      const h = groundHeight(x, z), yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
      wallSites.push([x, h + 0.85, z, yaw, len / n]);
    }
  }
  const walls = new THREE.InstancedMesh(wallGeo, wallMat, wallSites.length);
  wallSites.forEach(([x, y, z, yaw, len], i) => { dummy.position.set(x, y, z); dummy.rotation.set(0, yaw, 0); dummy.scale.set(len + 0.15, 1.7, 1); dummy.updateMatrix(); walls.setMatrixAt(i, dummy.matrix); });
  walls.castShadow = true; walls.receiveShadow = true; walls.computeBoundingSphere(); scene.add(walls);

  // Short stair runs connect the street terraces; each tread follows the actual ground profile.
  const stairs: [number, number, number, number][] = [];
  const railGeos: THREE.BufferGeometry[] = [];
  for (const [from, to] of COASTAL_STAIRS) {
    const dx = to[0] - from[0], dz = to[1] - from[1], len = Math.hypot(dx, dz), count = Math.ceil(len / 1.35), yaw = Math.atan2(dx, dz);
    const nx = dz / (len || 1), nz = -dx / (len || 1);
    for (let i = 0; i < count; i++) {
      const t = (i + 0.5) / count, x = from[0] + dx * t, z = from[1] + dz * t;
      stairs.push([x, groundHeight(x, z) + 0.14, z, yaw]);
    }
    for (const side of [-1, 1]) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12, x = from[0] + dx * t + nx * side * 2.05, z = from[1] + dz * t + nz * side * 2.05;
        pts.push(new THREE.Vector3(x, groundHeight(x, z) + 1.05, z));
      }
      railGeos.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.065, 6, false));
    }
  }
  const stairMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(3.9, 0.28, 1.35), new THREE.MeshStandardMaterial({ color: 0x8f928f, roughness: 0.82 }), stairs.length);
  stairs.forEach(([x, y, z, yaw], i) => { dummy.position.set(x, y, z); dummy.rotation.set(0, yaw, 0); dummy.updateMatrix(); stairMesh.setMatrixAt(i, dummy.matrix); });
  stairMesh.castShadow = true; stairMesh.receiveShadow = true; stairMesh.computeBoundingSphere(); scene.add(stairMesh);
  const railGeo = mergeGeometries(railGeos, false);
  if (railGeo) { const rails = new THREE.Mesh(railGeo, new THREE.MeshStandardMaterial({ color: 0x41494b, roughness: 0.58, metalness: 0.42 })); rails.castShadow = true; scene.add(rails); }

  const placementsByModel = new Map<string, Placement[]>(), allHomes: Placement[] = [];
  for (const home of COASTAL_HOMES) {
    const y = groundHeight(home.x, home.z), placement: Placement = [home.x, y, home.z, home.rotation, home.scale];
    allHomes.push(placement);
    const list = placementsByModel.get(home.model) ?? []; list.push(placement); placementsByModel.set(home.model, list);
    const halfX = 5.8 * home.scale, halfZ = 5.2 * home.scale;
    col.addBox({ minX: home.x - halfX, maxX: home.x + halfX, minZ: home.z - halfZ, maxZ: home.z + halfZ, h: 10.5 * home.scale });
  }
  addDriveways(scene, allHomes);
  const foundations = new THREE.InstancedMesh(new THREE.BoxGeometry(12.2, 0.46, 11.4), new THREE.MeshStandardMaterial({ color: 0x9c9b90, roughness: 0.94 }), allHomes.length);
  allHomes.forEach(([x, y, z, rotation, scale], i) => {
    dummy.position.set(x, y - 0.06, z); dummy.rotation.set(0, rotation, 0); dummy.scale.set(scale, 1, scale); dummy.updateMatrix(); foundations.setMatrixAt(i, dummy.matrix);
  });
  foundations.receiveShadow = true; foundations.computeBoundingSphere(); scene.add(foundations);
  if (glbReady()) {
    placementsByModel.forEach((placements, model) => { const g = instProp(model, 9.4, placements, true); if (g) scene.add(g); });
  } else addFallbackHomes(scene, allHomes);
  // Veranda lambası + posta kutusu: evler gece de okunur, bahçe ölçeği netleşir.
  {
    const porch = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), lampMat, allHomes.length);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.65, metalness: 0.45 });
    const boxMat = new THREE.MeshStandardMaterial({ color: 0x8e4636, roughness: 0.72 });
    const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(0.09, 1.05, 0.09), postMat, allHomes.length);
    const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.26, 0.46), boxMat, allHomes.length);
    allHomes.forEach(([x, y, z, rot, scale], i) => {
      const fx = Math.sin(rot), fz = Math.cos(rot), sx = Math.cos(rot), sz = -Math.sin(rot);
      dummy.rotation.set(0, rot, 0); dummy.scale.setScalar(1);
      dummy.position.set(x + fx * 5.4 * scale + sx * 2.7 * scale, y + 2.85 * scale, z + fz * 5.4 * scale + sz * 2.7 * scale);
      dummy.updateMatrix(); porch.setMatrixAt(i, dummy.matrix);
      const mx = x + fx * 7.9 * scale + sx * 4.5 * scale, mz = z + fz * 7.9 * scale + sz * 4.5 * scale;
      dummy.position.set(mx, y + 0.52, mz); dummy.updateMatrix(); posts.setMatrixAt(i, dummy.matrix);
      dummy.position.set(mx, y + 1.14, mz); dummy.updateMatrix(); boxes.setMatrixAt(i, dummy.matrix);
    });
    porch.computeBoundingSphere(); posts.computeBoundingSphere(); boxes.computeBoundingSphere();
    posts.castShadow = true; boxes.castShadow = true;
    scene.add(porch, posts, boxes);
  }

  // A small paved overlook, open toward the eastern ocean, marks the high point of the road.
  const vx = 459, vz = 65, vy = groundHeight(vx, vz);
  const deck = new THREE.Mesh(new THREE.CylinderGeometry(7.3, 8.1, 0.38, 24), new THREE.MeshStandardMaterial({ color: 0x928d7e, roughness: 0.84 }));
  deck.position.set(vx, vy + 0.12, vz); deck.receiveShadow = true; deck.castShadow = true; scene.add(deck);
  const rail = new THREE.Mesh(new THREE.TorusGeometry(6.7, 0.12, 6, 32), new THREE.MeshStandardMaterial({ color: 0x596466, roughness: 0.48, metalness: 0.45 }));
  rail.rotation.x = Math.PI / 2; rail.position.set(vx, vy + 1.0, vz); scene.add(rail);
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.55), makeSign('CLOUDLINE LOOKOUT'));
  sign.position.set(vx, vy + 2.1, vz - 5.6); scene.add(sign);
  // Contour greenery is instanced and kept away from streets and house lots.
  if (glbReady()) {
    const trees: Placement[] = [], shrubs: Placement[] = [];
    for (let i = 0; i < 72; i++) {
      const x = 355 + rnd() * 145, z = -220 + rnd() * 420, road = nearestCoastalRoad(x, z);
      if (!isCoastalDistrict(x, z) || (road && road.distance < 14) || COASTAL_HOMES.some((h) => Math.hypot(h.x - x, h.z - z) < 13)) continue;
      const h = groundHeight(x, z);
      if (i % 3 === 0 && h > 3) trees.push([x, h, z, rnd() * Math.PI * 2, 0.7 + rnd() * 0.55]);
      else if (i % 2 === 0) shrubs.push([x, h, z, rnd() * Math.PI * 2, 0.75 + rnd() * 0.45]);
    }
    const oak = instProp('k_tree_oak', 8.5, trees, true), bush = instProp('k_bush_large', 1.5, shrubs, false);
    if (oak) scene.add(oak); if (bush) scene.add(bush);
  }

  // A restrained set of warm lamps makes the winding district legible at night.
  const lampPts: { x: number; y: number; z: number; yaw: number }[] = [];
  for (const path of roads) for (let i = 5; i < path.length - 4; i += 9) {
    const p = path[i], a = path[i - 1], b = path[i + 1], dx = b.x - a.x, dz = b.z - a.z, inv = 1 / (Math.hypot(dx, dz) || 1);
    const side = i % 2 ? 1 : -1, x = p.x + dz * inv * side * 6.2, z = p.z - dx * inv * side * 6.2;
    lampPts.push({ x, y: groundHeight(x, z), z, yaw: Math.atan2(dx, dz) });
  }
  const poleGeo = new THREE.CylinderGeometry(0.08, 0.14, 5.8, 7).translate(0, 2.9, 0);
  const pole = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x263239, roughness: 0.52, metalness: 0.65 }), lampPts.length);
  const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.24, 8, 6).translate(0, 5.8, 0), lampMat, lampPts.length);
  lampPts.forEach((p, i) => { dummy.position.set(p.x, p.y, p.z); dummy.rotation.set(0, p.yaw, 0); dummy.updateMatrix(); pole.setMatrixAt(i, dummy.matrix); heads.setMatrixAt(i, dummy.matrix); col.addCirc({ x: p.x, z: p.z, r: 0.24, h: 6 }); });
  pole.castShadow = true; pole.computeBoundingSphere(); heads.computeBoundingSphere(); scene.add(pole, heads);

}
