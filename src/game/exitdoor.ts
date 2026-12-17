// İç mekân çıkış kapısı: ahşap kanat, kasa, tokmak ve yeşil "ÇIKIŞ →"
// tabelası tek dokudan gelir. Ev ve tüm binaların iç mekânları aynı kapıyı kullanır.
import * as THREE from 'three';

let tex: THREE.CanvasTexture | null = null;
let mat: THREE.MeshBasicMaterial | null = null;

function exitDoorTexture() {
  if (tex) return tex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 448;
  const g = c.getContext('2d')!;
  // kasa/çerçeve
  g.fillStyle = '#241810'; g.fillRect(0, 0, 256, 448);
  g.fillStyle = '#5f3d20'; g.fillRect(16, 22, 224, 412);
  // kanat: dikey ahşap tahtalar
  g.fillStyle = '#8a5a32'; g.fillRect(28, 32, 200, 396);
  g.strokeStyle = 'rgba(48,28,12,0.65)'; g.lineWidth = 3;
  for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(28 + i * 33.3, 32); g.lineTo(28 + i * 33.3, 428); g.stroke(); }
  // 4 pano (üst/alt)
  for (const [y, h] of [[52, 128], [204, 128], [356, 52]] as [number, number][]) {
    g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(46, y, 164, h);
    g.strokeStyle = 'rgba(255,220,180,0.38)'; g.lineWidth = 3; g.strokeRect(46, y, 164, h);
  }
  // tokmak + kilit plakası
  g.fillStyle = '#e8c56a'; g.beginPath(); g.arc(196, 248, 12, 0, 7); g.fill();
  g.fillStyle = '#b8943a'; g.beginPath(); g.arc(196, 248, 6, 0, 7); g.fill();
  g.fillStyle = '#d8c9a8'; g.fillRect(58, 240, 36, 16);
  // ışıklı ÇIKIŞ tabelası
  g.fillStyle = '#0a3a22'; g.fillRect(34, 6, 188, 42);
  g.strokeStyle = '#39ff88'; g.lineWidth = 3; g.strokeRect(34, 6, 188, 42);
  g.fillStyle = '#96ffc0'; g.font = 'bold 27px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('ÇIKIŞ →', 128, 28);
  // alt eşik
  g.fillStyle = '#3a2a1c'; g.fillRect(16, 434, 224, 14);
  tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return tex;
}

/** Verilen duvara çıkış kapısı asar; `z` duvarın iç yüzüne 2–4 cm içeride olmalı. */
export function makeExitDoor(x: number, z: number, yaw = Math.PI, w = 1.55, h = 2.7) {
  if (!mat) mat = new THREE.MeshBasicMaterial({ map: exitDoorTexture(), toneMapped: false, side: THREE.DoubleSide });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  m.position.set(x, h / 2 + 0.01, z);
  m.rotation.y = yaw;
  m.renderOrder = 2;
  return m;
}
