// Benzin istasyonu: kanopi, iki pompa, hortum ve "BENZİN" tabelası.
// ARTIK ÇOKLU: ana istasyon (GAS) sabit; ek istasyonlar aday konumlardan, bina çarpışma
// kutularıyla test edilerek kurulur (yola en az 10.5 m, bina kutusuna değmemek şartı).
// Pompa etkileşimi Game.startRefuel(); her istasyonun kendi 'fuel' etkileşim noktası var.
import * as THREE from 'three';
import type { Game } from './Game';
import { groundHeight } from './physics';
import { WM, hubRoadside } from './worldmap';

export interface GasStation { x: number; z: number; spotX: number; spotZ: number }

const gasPos = WM.locs.gas;
export const GAS: GasStation = { x: gasPos[0], z: gasPos[1], spotX: gasPos[0] + 0.8, spotZ: gasPos[1] + 2.4 };

function siteFlat(x: number, z: number): boolean {
  if (WM.map.isWater(x, z) || !WM.map.inBounds(x, z)) return false;
  let lo = 1e9, hi = -1e9;
  for (const [ox, oz] of [[-9, -7], [9, -7], [-9, 7], [9, 7], [0, 0]]) {
    const h = WM.roads.groundAt(x + ox, z + oz);
    lo = Math.min(lo, h); hi = Math.max(hi, h);
  }
  if (hi - lo > 1.6) return false;
  const hit = WM.roads.nearest(x, z, 40, false);
  return !(hit && hit.d < WM.roads.edges[hit.edge].width * 0.5 + 9.5);
}

function footprintClear(g: Game, x: number, z: number): boolean {
  const boxes = g.col.nearBoxes(x, z, 12);
  for (const b of boxes) {
    if (b.h < 1) continue;
    if (b.maxX > x - 9.7 && b.minX < x + 9.7 && b.maxZ > z - 7.7 && b.minZ < z + 7.7) return false;
  }
  return true;
}

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function buildGasStation(g: Game): GasStation[] {
  const stations: GasStation[] = [GAS];
  for (let i = 1; i < WM.roads.hubs.length && stations.length < 3; i++) {
    const [x, z] = hubRoadside(i, 26, 1);
    if (!siteFlat(x, z) || !footprintClear(g, x, z)) continue;
    if (stations.some((s) => Math.hypot(s.x - x, s.z - z) < 60)) continue;
    stations.push({ x, z, spotX: x + 0.8, spotZ: z + 2.4 });
  }
  for (const s of stations) buildStation(g, s);
  return stations;
}

function buildStation(g: Game, st: GasStation) {
  const Y = groundHeight(st.x, st.z);
  const root = new THREE.Group();
  root.position.set(st.x, Y, st.z);
  g.scene.add(root);

  const concrete = new THREE.MeshStandardMaterial({ color: 0xb9b7ae, roughness: 0.95 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.4, metalness: 0.5 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.5 });
  const green = new THREE.MeshStandardMaterial({ color: 0x1e9e6a, roughness: 0.45 });
  const pad = new THREE.Mesh(new THREE.BoxGeometry(15, 0.12, 11), concrete);
  pad.position.y = 0.06; pad.receiveShadow = true; root.add(pad);

  // kanopi
  const roof = new THREE.Mesh(new THREE.BoxGeometry(13, 0.45, 9), white);
  roof.position.y = 4.2; roof.castShadow = true; root.add(roof);
  const band = new THREE.Mesh(new THREE.BoxGeometry(13.1, 0.5, 9.1), green);
  band.position.y = 3.94; root.add(band);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.34, 3.9, 0.34), metal);
    p.position.set(sx * 5.6, 1.95, sz * 3.6); p.castShadow = true; root.add(p);
    g.col.addBox({ minX: st.x + sx * 5.6 - 0.3, maxX: st.x + sx * 5.6 + 0.3, minZ: st.z + sz * 3.6 - 0.3, maxZ: st.z + sz * 3.6 + 0.3, h: 4 });
  }
  // kanopi altı aydınlatma şeritleri
  for (const sx of [-1, 1]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.06, 8.2), new THREE.MeshBasicMaterial({ color: 0xf4ffe8, toneMapped: false }));
    l.position.set(sx * 3.2, 3.9, 0); root.add(l);
  }

  // pompalar
  const pumps: THREE.Vector3[] = [new THREE.Vector3(-2.6, 0, 0.6), new THREE.Vector3(2.6, 0, 0.6)];
  for (const p of pumps) {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.22, 1.4), concrete); base.position.set(p.x, 0.2, p.z); root.add(base);
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 1.7, 0.5), green); body.position.set(p.x, 1.1, p.z); body.castShadow = true; root.add(body);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.44, 0.06), new THREE.MeshBasicMaterial({ color: 0x9fffd0, toneMapped: false }));
    screen.position.set(p.x, 1.55, p.z - 0.27); root.add(screen);
    const top = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.56), white); top.position.set(p.x, 2.0, p.z); root.add(top);
    // hortum: kavisli boru + tabanca
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(p.x + 0.34, 1.7, p.z),
      new THREE.Vector3(p.x + 0.75, 1.2, p.z + 0.3),
      new THREE.Vector3(p.x + 0.55, 0.55, p.z + 0.65),
    ]);
    const hose = new THREE.Mesh(new THREE.TubeGeometry(curve, 16, 0.045, 6, false), metal);
    root.add(hose);
    const nozzle = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.22, 0.1), new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.5 }));
    nozzle.position.set(p.x + 0.55, 0.45, p.z + 0.65); root.add(nozzle);
    g.col.addBox({ minX: st.x + p.x - 0.5, maxX: st.x + p.x + 0.9, minZ: st.z + p.z - 0.4, maxZ: st.z + p.z + 0.9, h: 2.1 });
  }

  // pompa adaları: sarı boyalı bay kutuları + bollardlar
  const paint = new THREE.MeshBasicMaterial({ color: 0xe8b923, toneMapped: false });
  for (const p of pumps) {
    const bay = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 4.4).rotateX(-Math.PI / 2), paint);
    bay.position.set(p.x, 0.135, p.z + 2.2); bay.renderOrder = 2; root.add(bay);
    for (const bx of [-1, 1]) {
      const boll = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.85, 8), new THREE.MeshStandardMaterial({ color: 0xd8d8d2, roughness: 0.5 }));
      boll.position.set(p.x + bx * 2.6, 0.48, p.z - 1.1); root.add(boll);
      g.col.addCirc({ x: st.x + p.x + bx * 2.6, z: st.z + p.z - 1.1, r: 0.2, h: Y + 1 });
    }
  }
  // dış saha: hava-su standı, çöp kutusu, küçük market binası
  const air = new THREE.Mesh(new THREE.BoxGeometry(0.5, 1.15, 0.5), green); air.position.set(6.4, 0.62, -3.4); air.castShadow = true; root.add(air);
  const airG = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.2), metal); airG.position.set(6.4, 1.32, -3.2); root.add(airG);
  g.col.addBox({ minX: st.x + 6.1, maxX: st.x + 6.7, minZ: st.z - 3.7, maxZ: st.z - 3.1, h: Y + 1.5 });
  const bin = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.27, 0.85, 10), metal); bin.position.set(6.5, 0.47, 2.6); root.add(bin);
  g.col.addCirc({ x: st.x + 6.5, z: st.z + 2.6, r: 0.36, h: Y + 1 });
  const shopW = 7.2, shopD = 3.4;
  const shop = new THREE.Mesh(new THREE.BoxGeometry(shopW, 3.1, shopD), white); shop.position.set(0, 1.55, -5.4); shop.castShadow = true; root.add(shop);
  const shopRoof = new THREE.Mesh(new THREE.BoxGeometry(shopW + 0.7, 0.22, shopD + 0.7), green); shopRoof.position.set(0, 3.2, -5.4); root.add(shopRoof);
  const shopWin = new THREE.Mesh(new THREE.BoxGeometry(shopW - 1.6, 1.15, 0.08), new THREE.MeshStandardMaterial({ color: 0x27414e, roughness: 0.2, metalness: 0.4 })); shopWin.position.set(0, 1.7, -5.4 + shopD / 2 + 0.02); root.add(shopWin);
  const shopDoor = new THREE.Mesh(new THREE.BoxGeometry(1.05, 2.2, 0.08), new THREE.MeshStandardMaterial({ color: 0x8a4a26, roughness: 0.6 })); shopDoor.position.set(-2.4, 1.1, -5.4 + shopD / 2 + 0.02); root.add(shopDoor);
  g.col.addBox({ minX: st.x - shopW / 2, maxX: st.x + shopW / 2, minZ: st.z - 5.4 - shopD / 2, maxZ: st.z - 5.4 + shopD / 2, h: Y + 3.2 });

  // tabela
  const tex = canvasTex(512, 128, (c) => {
    c.fillStyle = '#0d2b1e'; c.fillRect(0, 0, 512, 128);
    c.fillStyle = '#5ef2a5'; c.font = 'bold 74px system-ui, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('BENZİN', 256, 66);
  });
  const pole = new THREE.Mesh(new THREE.BoxGeometry(0.3, 6.4, 0.3), metal); pole.position.set(-7.6, 3.2, 4.6); root.add(pole);
  const sign = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.4, 0.16), new THREE.MeshStandardMaterial({ map: tex, emissive: 0x2f8a5f, emissiveIntensity: 0.5, roughness: 0.6 }));
  sign.position.set(-7.6, 6.1, 4.6); root.add(sign);
  g.col.addBox({ minX: st.x - 7.8, maxX: st.x - 7.4, minZ: st.z + 4.4, maxZ: st.z + 4.8, h: 7 });
  // fiyat panosu (tabelanın altında)
  const priceTex = canvasTex(256, 256, (c) => {
    c.fillStyle = '#101418'; c.fillRect(0, 0, 256, 256);
    c.fillStyle = '#f2f2ee'; c.font = 'bold 52px system-ui, sans-serif'; c.textAlign = 'center';
    c.fillText('BENZİN', 128, 62); c.fillText('MOTORİN', 128, 130);
    c.fillStyle = '#5ef2a5'; c.font = 'bold 46px system-ui, sans-serif';
    c.fillText('₺41,90', 128, 196); c.fillText('₺39,40', 128, 246);
  });
  const price = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.6, 0.14), new THREE.MeshStandardMaterial({ map: priceTex, emissive: 0x102018, emissiveIntensity: 0.35, roughness: 0.55 }));
  price.position.set(-7.6, 3.6, 4.6); root.add(price);

  // Ek ışık yok: kanopi şeritleri emissive, gölgelendirici sayısı artmasın.
}
