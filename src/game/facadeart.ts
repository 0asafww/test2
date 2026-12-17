// Her bina için ayrı, deterministik cephe resmi (128 birim = 1 aks × 1 kat).
// Atlas hücresine 96 px'e ölçeklenerek çizilir; bina tohumu tüm renk, düzen,
// pencere ve balkon seçimlerini belirler. Böylece iki gökdelen/ev benzemez.
import type { ArchKind } from './architecture';

interface Look { arch: number; hue: number; sat: number; lig: number; glassHue: number; lit: number; trim: string; accent: string; }

const TRIMS = ['#f4efe4', '#e9e2d4', '#d8d2c6', '#f6f1e6', '#cfc6b6'];
const ACCENTS = ['#9a4f36', '#2f6f8a', '#c79a3a', '#3f7a55', '#7a3f8a', '#2c3e50', '#b5573d', '#386b73', '#d1a44a', '#e0674f'];

function uniqueLook(kind: ArchKind, r: () => number): Look {
  const pick = <T,>(a: T[]): T => a[Math.floor(r() * a.length)];
  if (kind === 'tower') {
    const arch = Math.floor(r() * 5);
    if (arch === 0) return { arch, hue: pick([196, 205, 213, 222, 172, 268]), sat: 20 + r() * 16, lig: 40 + r() * 16, glassHue: 196 + r() * 28, lit: 0.3 + r() * 0.28, trim: pick(['#33414c', '#2c3944', '#46525c', '#1f2d38']), accent: pick(ACCENTS) };
    if (arch === 1) return { arch, hue: 30 + r() * 16, sat: 9 + r() * 10, lig: 58 + r() * 12, glassHue: 196 + r() * 16, lit: 0.36 + r() * 0.2, trim: pick(['#cbbda6', '#b8ab94', '#d8ccb8']), accent: pick(ACCENTS) };
    if (arch === 2) return { arch, hue: 36 + r() * 9, sat: 14 + r() * 10, lig: 64 + r() * 14, glassHue: 204, lit: 0.45 + r() * 0.2, trim: pick(['#dcd2bc', '#c9bda3', '#e6dcc8']), accent: pick(['#b9964a', '#c7a356', '#8f7745']) };
    if (arch === 3) return { arch, hue: 9 + r() * 9, sat: 36 + r() * 16, lig: 42 + r() * 12, glassHue: 196 + r() * 10, lit: 0.34 + r() * 0.22, trim: pick(['#2a2c30', '#35383d', '#1f2226']), accent: pick(ACCENTS) };
    return { arch, hue: pick([204, 214, 26, 38, 188]), sat: 12 + r() * 16, lig: 50 + r() * 16, glassHue: 198 + r() * 16, lit: 0.36 + r() * 0.24, trim: pick(TRIMS), accent: pick(['#c05a4a', '#3f7f9a', '#d6a83e', '#4a8a6a', '#8a5a9a']) };
  }
  if (kind === 'house') {
    const arch = Math.floor(r() * 6);
    if (arch === 0) return { arch, hue: pick([38, 92, 205, 345, 24, 54, 168]), sat: 20 + r() * 20, lig: 72 + r() * 14, glassHue: 200 + r() * 12, lit: 0.4 + r() * 0.3, trim: '#f7f3ea', accent: pick(['#2f4a3a', '#2c4058', '#6b2f34', '#5a4232']) };
    if (arch === 1) return { arch, hue: 7 + r() * 11, sat: 38 + r() * 20, lig: 42 + r() * 12, glassHue: 200, lit: 0.4 + r() * 0.3, trim: '#efe8dc', accent: pick(['#2f4a3a', '#2c4058', '#3c3c3c']) };
    if (arch === 2) return { arch, hue: pick([36, 24, 46, 15, 330]), sat: 28 + r() * 22, lig: 78 + r() * 10, glassHue: 198, lit: 0.4 + r() * 0.3, trim: '#fbf7ef', accent: pick(['#3d6a58', '#3a5b7a', '#7a4a36']) };
    if (arch === 3) return { arch, hue: 34 + r() * 10, sat: 7 + r() * 10, lig: 56 + r() * 14, glassHue: 200, lit: 0.4 + r() * 0.3, trim: '#efe8dc', accent: '#5f4a34' };
    if (arch === 4) return { arch, hue: pick([214, 222, 28, 200, 18]), sat: pick([10, 24, 20]), lig: 30 + r() * 14, glassHue: 198, lit: 0.42 + r() * 0.3, trim: '#d9d2c4', accent: pick(['#c98a4a', '#9a6a3f', '#5a6a72']) };
    return { arch, hue: pick([44, 198, 338, 156, 18, 270]), sat: 24 + r() * 18, lig: 74 + r() * 10, glassHue: 200, lit: 0.4 + r() * 0.3, trim: '#ffffff', accent: pick(['#3f7a86', '#a0486a', '#3f6a4a']) };
  }
  if (kind === 'villa') {
    const arch = Math.floor(r() * 4);
    const hue = arch === 0 ? pick([40, 32, 48]) : arch === 1 ? 36 + r() * 8 : arch === 2 ? pick([210, 30, 195, 22]) : pick([42, 350, 205]);
    return { arch, hue, sat: arch === 1 ? 8 + r() * 8 : 16 + r() * 24, lig: arch === 1 ? 58 + r() * 12 : 74 + r() * 12, glassHue: 198 + r() * 10, lit: 0.38 + r() * 0.3, trim: pick(TRIMS), accent: pick(['#2f4a3a', '#3a5b7a', '#7a4a36', '#5f4a34', '#3f7a86']) };
  }
  if (kind === 'duplex') {
    const arch = Math.floor(r() * 3);
    return { arch, hue: arch === 0 ? 18 + r() * 22 : pick([200, 208, 30, 350, 24]), sat: 18 + r() * 24, lig: arch === 2 ? 36 + r() * 16 : 66 + r() * 12, glassHue: 200, lit: 0.36 + r() * 0.28, trim: pick(TRIMS), accent: pick(['#8a5a36', '#7a4c2c', '#9a6a40', '#5a4232']) };
  }
  if (kind === 'apartment') {
    const arch = Math.floor(r() * 3);
    return { arch, hue: pick([28, 34, 210, 15, 200]), sat: 10 + r() * 16, lig: 62 + r() * 14, glassHue: 200 + r() * 12, lit: 0.4 + r() * 25 / 100, trim: pick(TRIMS), accent: pick(ACCENTS) };
  }
  if (kind === 'hotel') {
    const arch = Math.floor(r() * 2);
    return { arch, hue: pick([28, 38, 200, 215, 345]), sat: 16 + r() * 18, lig: 60 + r() * 14, glassHue: 200, lit: 0.5 + r() * 0.25, trim: pick(TRIMS), accent: pick(['#c05a4a', '#3f7f9a', '#d6a83e', '#7a3f8a', '#3a8a6a']) };
  }
  if (kind === 'shop') return { arch: 0, hue: r() * 360, sat: 18 + r() * 22, lig: 34 + r() * 16, glassHue: 200, lit: 0.85, trim: '#2c2a28', accent: pick(ACCENTS) };
  if (kind === 'office') return { arch: 0, hue: pick([198, 206, 214, 190, 30, 220]), sat: 8 + r() * 16, lig: 50 + r() * 16, glassHue: 196 + r() * 20, lit: 0.36 + r() * 0.24, trim: pick(['#9aa2aa', '#7e8890', '#b4bcc2', '#d8d2c6']), accent: pick(ACCENTS) };
  if (kind === 'factory') return { arch: 0, hue: pick([24, 36, 206, 190, 12]), sat: 8 + r() * 14, lig: 40 + r() * 14, glassHue: 196, lit: 0.3 + r() * 0.2, trim: '#555b60', accent: pick(['#c4913a', '#b04a3a', '#3f7a8a']) };
  return { arch: 0, hue: pick([206, 200, 190, 30, 180]), sat: 6 + r() * 10, lig: 46 + r() * 14, glassHue: 198, lit: 0.24 + r() * 0.2, trim: '#6e767e', accent: pick(['#c4913a', '#b04a3a', '#3f7a8a']) };
}

export function drawUniqueFacadeCell(g: CanvasRenderingContext2D, e: CanvasRenderingContext2D, kind: ArchKind, rnd: () => number) {
  const R = 128;
  const L = uniqueLook(kind, rnd);
  const hsl = (hh: number, ss: number, ll: number) => `hsl(${hh} ${ss}% ${ll}%)`;
  const h = L.hue, s = L.sat, l = L.lig, tr = L.trim, ac = L.accent;

  // ---- duvar zemini + yaşlanma dokusu
  const bg = g.createLinearGradient(0, 0, 0, R);
  bg.addColorStop(0, hsl(h, s, l + 4)); bg.addColorStop(1, hsl(h, s, l - 6));
  g.fillStyle = bg; g.fillRect(0, 0, R, R);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '20,14,10'},${0.03 + rnd() * 0.05})`;
    g.fillRect(rnd() * R, rnd() * R, 3 + rnd() * 9, 1 + rnd() * 3);
  }
  g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 0, R, 3);
  g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(0, R - 5, R, 5);
  g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(0, R - 7, R, 1.5);

  // ---- cam paneli (gündüz cam + gece sıcak ışık)
  const glassPane = (x: number, y: number, w: number, hh: number, litP = L.lit, frame = tr, fw = 2) => {
    const on = rnd() < litP;
    const gr = g.createLinearGradient(0, y, 0, y + hh);
    if (on) {
      gr.addColorStop(0, '#f8e2b8'); gr.addColorStop(0.55, '#dcb47a'); gr.addColorStop(1, '#8a5e34');
      g.fillStyle = gr; g.fillRect(x, y, w, hh);
      if (rnd() < 0.65) { g.fillStyle = 'rgba(60,38,20,0.32)'; g.fillRect(x, y, w * (0.14 + rnd() * 0.2), hh); g.fillRect(x + w * 0.72, y, w * 0.16, hh); }
      if (rnd() < 0.5) { g.fillStyle = 'rgba(48,30,16,0.36)'; g.fillRect(x + w * (0.2 + rnd() * 0.4), y + hh * 0.5, w * 0.2, hh * 0.5); }
      e.fillStyle = rnd() < 0.4 ? '#ffe2b0' : '#ffc684'; e.fillRect(x, y, w, hh);
      e.fillStyle = 'rgba(45,22,6,0.35)'; e.fillRect(x, y + hh - 3, w, 3);
    } else {
      gr.addColorStop(0, hsl(L.glassHue, 42, 56)); gr.addColorStop(0.5, hsl(L.glassHue, 36, 36)); gr.addColorStop(1, hsl(L.glassHue + 8, 32, 24));
      g.fillStyle = gr; g.fillRect(x, y, w, hh);
      g.fillStyle = 'rgba(215,235,250,0.22)';
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + w * 0.6, y); g.lineTo(x + w * 0.25, y + hh); g.lineTo(x, y + hh); g.closePath(); g.fill();
    }
    g.strokeStyle = frame; g.lineWidth = fw; g.strokeRect(x + fw / 2, y + fw / 2, w - fw, hh - fw);
  };
  const plants = (x: number, y: number, w: number) => {
    g.fillStyle = '#4a382c'; g.fillRect(x, y, w, 9);
    g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(x, y + 9, w, 2);
    const n = 5 + Math.floor(rnd() * 4);
    for (let k = 0; k < n; k++) {
      const px = x + 3 + rnd() * (w - 6), py = y - rnd() * 13;
      g.fillStyle = ['#3f6b3a', '#4f7d45', '#2f5530', '#6a9a52'][Math.floor(rnd() * 4)];
      g.beginPath(); g.arc(px, py, 3 + rnd() * 3.5, 0, 6.2832); g.fill();
      if (rnd() < 0.35) { g.fillStyle = ['#e0556a', '#f2c14e', '#e8e0d0'][Math.floor(rnd() * 3)]; g.beginPath(); g.arc(px + 2, py - 2, 1.8, 0, 6.2832); g.fill(); }
    }
  };
  const slabs = (y: number, y2 = y, k = 1) => {
    for (const yy of [y, y2]) {
      const gr = g.createLinearGradient(0, yy, 0, yy + 10 * k);
      gr.addColorStop(0, hsl(h, 12, 86)); gr.addColorStop(0.55, hsl(h, 12, 68)); gr.addColorStop(1, hsl(h, 12, 48));
      g.fillStyle = gr; g.fillRect(0, yy, R, 10 * k);
      g.fillStyle = 'rgba(25,18,12,0.4)'; g.fillRect(0, yy + 10 * k, R, 3);
    }
  };
  const shutter = (x: number, y: number, w: number, hh: number) => {
    g.fillStyle = ac; g.fillRect(x, y, w, hh);
    g.fillStyle = 'rgba(0,0,0,0.25)'; for (let k = 2; k < hh; k += 5) g.fillRect(x + 1, y + k, w - 2, 1.6);
    g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(x + 1, y + 1, 1.5, hh - 2);
  };
  const flowerBox = (x: number, y: number, w: number) => {
    g.fillStyle = '#6b4a32'; g.fillRect(x, y, w, 7);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + 7, w, 2);
    const n = Math.max(5, Math.floor(w / 8));
    for (let k = 0; k < n; k++) {
      const px = x + 3 + k * ((w - 6) / Math.max(1, n - 1)), py = y + 2 - (k % 2) * 3 - rnd() * 2;
      g.fillStyle = ['#4f7d45', '#3f6b3a'][k % 2]; g.beginPath(); g.arc(px, py, 3, 0, 6.2832); g.fill();
      g.fillStyle = ['#e0556a', '#f2c14e', '#e8e0d0', '#d05a8a'][Math.floor(rnd() * 4)]; g.beginPath(); g.arc(px, py - 2, 2.2, 0, 6.2832); g.fill();
    }
  };

  // ---- GÖKDELEN (5 ayrı mimari)
  if (kind === 'tower') {
    if (L.arch === 0) {
      // cam perde duvar: spandrel + 3 düşey panel + kayıtlar
      g.fillStyle = hsl(h, s, 20); g.fillRect(0, 0, R, R);
      for (let x = 0; x <= R; x += 43) { g.fillStyle = tr; g.fillRect(x - 1, 0, 3, R); g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(x - 1, 0, 1, R); }
      for (let yy = 12; yy < R - 12; yy += 30) { g.fillStyle = hsl(h, s * 0.7, 26); g.fillRect(0, yy, R, 8); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, yy, R, 1.5); }
      for (let k = 0; k < 3; k++) for (let row = 0; row < 3; row++) glassPane(k * 43 + 4, row * 42 + 6, 37, 32, L.lit, tr, 2);
      if (rnd() < 0.6) { g.fillStyle = 'rgba(200,226,244,0.16)'; g.beginPath(); g.moveTo(6, 4); g.lineTo(38, 4); g.lineTo(18, R - 8); g.lineTo(6, R - 8); g.closePath(); g.fill(); }
      g.fillStyle = ac; g.globalAlpha = 0.7; g.fillRect(0, rnd() < 0.5 ? 10 : 76, R, 4); g.globalAlpha = 1;
      g.fillStyle = '#0f1a24'; g.fillRect(0, 0, R, 8);
    } else if (L.arch === 1) {
      // beton balkonlu kule: yan cam şeritler + orta balkon + saksılar
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      for (let x = 26; x < 36; x += 3) { g.fillStyle = 'rgba(0,0,0,0.07)'; g.fillRect(x, 0, 1, R); }
      for (let x = 92; x < 102; x += 3) { g.fillStyle = 'rgba(0,0,0,0.07)'; g.fillRect(x, 0, 1, R); }
      glassPane(2, 14, 22, 88, L.lit, '#26323c', 2);
      glassPane(104, 14, 22, 88, L.lit, '#26323c', 2);
      const slabG = g.createLinearGradient(0, 0, 0, 14);
      slabG.addColorStop(0, hsl(h, 10, 88)); slabG.addColorStop(1, hsl(h, 10, 64));
      g.fillStyle = slabG; g.fillRect(0, 0, R, 13); g.fillRect(0, 100, R, 13);
      g.fillStyle = 'rgba(25,18,12,0.45)'; g.fillRect(0, 13, R, 3); g.fillRect(0, 113, R, 3);
      g.fillStyle = '#1b242e'; g.fillRect(34, 16, 60, 68);
      glassPane(38, 22, 52, 58, L.lit, '#2a343e', 2);
      g.fillStyle = '#18202a'; g.fillRect(63, 22, 3, 58);
      // cam korkuluk
      const rail = g.createLinearGradient(0, 84, 0, 100);
      rail.addColorStop(0, 'rgba(190,214,230,0.8)'); rail.addColorStop(1, 'rgba(140,170,192,0.9)');
      g.fillStyle = rail; g.fillRect(33, 84, 62, 18);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(37, 87, 18, 4);
      g.fillStyle = hsl(h, 10, 86); g.fillRect(31, 82, 66, 3);
      for (let x = 48; x < 94; x += 15) { g.fillStyle = 'rgba(40,55,70,0.35)'; g.fillRect(x, 86, 1.6, 14); }
      plants(38 + rnd() * 34, 80, 17);
    } else if (L.arch === 2) {
      // art-deco taş kule: düşey taş payandalar + dar ışıklı pencere şeridi
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      for (let x = 0; x < R; x += 16) { g.fillStyle = 'rgba(255,250,238,0.18)'; g.fillRect(x, 0, 3, R); g.fillStyle = 'rgba(35,28,18,0.2)'; g.fillRect(x + 13, 0, 3, R); }
      g.fillStyle = hsl(h - 4, s, l - 10); g.fillRect(0, 0, R, 10); g.fillRect(0, R - 14, R, 14);
      g.fillStyle = ac; g.fillRect(0, 10, R, 3); g.fillRect(0, R - 15, R, 3);
      g.fillStyle = '#24303a'; g.fillRect(43, 14, 42, 98);
      for (let row = 0; row < 4; row++) {
        glassPane(47, 17 + row * 24, 34, 17, L.lit + 0.12, '#c9bda3', 1.5);
        g.fillStyle = ac; g.fillRect(50, 36 + row * 24, 28, 2);
      }
      g.fillStyle = rgba('255,250,235', 0.35); g.fillRect(43, 14, 3, 98); g.fillRect(40, 14, 2, 98);
    } else if (L.arch === 3) {
      // tuğla loft kule: büyük çelik gözlü pencere + koyu kiriş
      for (let yy = 0; yy < R; yy += 8) {
        const off = (yy / 8) % 2 ? 8 : 0;
        for (let x = -16; x < R; x += 16) { g.fillStyle = hsl(h + (rnd() - 0.5) * 8, s, l + (rnd() - 0.5) * 12); g.fillRect(x + off + 1, yy + 1, 14, 6); }
      }
      g.fillStyle = 'rgba(0,0,0,0.18)'; for (let yy = 0; yy < R; yy += 8) g.fillRect(0, yy, R, 1.5);
      g.fillStyle = tr; g.fillRect(10, 18, 108, 80); g.fillStyle = hsl(h, s, l - 12); g.fillRect(14, 22, 100, 72);
      for (let cx = 0; cx < 4; cx++) for (let cy = 0; cy < 3; cy++) glassPane(16 + cx * 24.5, 24 + cy * 23, 21, 20, L.lit, '#22262a', 2);
      g.fillStyle = '#1a1d20'; g.fillRect(8, 14, 112, 5); g.fillRect(8, 96, 112, 6);
      g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(8, 14, 112, 1.5);
      g.fillStyle = ac; g.fillRect(0, 106, R, 4);
    } else {
      // iki tonlu modern kule: yatay bant pencere + renkli panel
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      g.fillStyle = ac; g.fillRect(0, 0, R, 16);
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(0, 0, R, 2);
      g.fillStyle = hsl(h, s, l - 10); g.fillRect(0, 92, R, 36);
      for (let k = 0; k < 4; k++) glassPane(k * 32 + 3, 22, 28, 58, L.lit, tr, 2);
      g.fillStyle = tr; g.fillRect(0, 80, R, 6); g.fillRect(0, 20, R, 5); g.fillRect(62, 16, 4, 72);
      g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, 86, R, 3);
      if (rnd() < 0.5) { g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(0, 100, R, 2); }
    }
    void slabs; void shutter; void flowerBox; void plants;
  } else if (kind === 'house') {
    if (L.arch === 0) {
      // kırma kaplama (clapboard): yatay ahşap siding + kanatlı kepenk + çiçeklik
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      for (let yy = 6; yy < R; yy += 9) { g.fillStyle = 'rgba(0,0,0,0.12)'; g.fillRect(0, yy, R, 2); g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(0, yy + 2, R, 1.5); }
      g.fillStyle = tr; g.fillRect(30, 22, 68, 62);
      glassPane(34, 26, 60, 54, L.lit + 0.1, '#2f3438', 2.5);
      g.fillStyle = tr; g.fillRect(62, 26, 4, 54); g.fillRect(34, 51, 60, 4);
      shutter(16, 28, 13, 50); shutter(99, 28, 13, 50);
      g.fillStyle = '#e8e2d4'; g.fillRect(28, 84, 72, 5);
      flowerBox(38, 82, 52);
    } else if (L.arch === 1) {
      // kırmızı tuğla sıra ev: beyaz lento + taş denizlik + saksı
      const bw = 16, bh = 6;
      for (let yy = 0; yy < R; yy += bh) {
        const off = (yy / bh) % 2 ? bw / 2 : 0;
        for (let x = -bw; x < R; x += bw) { g.fillStyle = hsl(h + (rnd() - 0.5) * 9, s, l + (rnd() - 0.5) * 12); g.fillRect(x + off + 1, yy + 1, bw - 2, bh - 2); }
        g.fillStyle = 'rgba(220,210,195,0.35)'; g.fillRect(0, yy, R, 1);
      }
      g.fillStyle = tr; g.fillRect(30, 18, 68, 7); g.fillRect(30, 25, 6, 60); g.fillRect(92, 25, 6, 60);
      glassPane(36, 25, 56, 58, L.lit + 0.1, '#e9e2d4', 3);
      g.fillStyle = '#e9e2d4'; g.fillRect(62, 25, 4, 58); g.fillRect(36, 52, 56, 4);
      g.fillStyle = hsl(h, 8, 76); g.fillRect(26, 83, 76, 6); g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(26, 89, 76, 3);
      flowerBox(34, 80, 60);
    } else if (L.arch === 2) {
      // sıvalı Akdeniz evi: kemerli pencere + yeşil kepenk + testi saksıları
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      for (let i = 0; i < 12; i++) { g.fillStyle = `rgba(120,100,70,${0.03 + rnd() * 0.04})`; g.beginPath(); g.arc(rnd() * R, rnd() * R, 4 + rnd() * 12, 0, 6.2832); g.fill(); }
      g.fillStyle = hsl(h - 6, s + 10, l - 12); g.fillRect(0, 0, R, 9); g.fillStyle = ac; g.fillRect(0, 9, R, 3);
      g.save();
      g.beginPath(); g.moveTo(36, 86); g.lineTo(36, 44); g.arc(64, 44, 28, Math.PI, 0); g.lineTo(92, 86); g.closePath(); g.clip();
      glassPane(34, 14, 60, 74, L.lit + 0.12, '#fbf7ef', 3);
      g.restore();
      g.strokeStyle = '#fbf7ef'; g.lineWidth = 4; g.beginPath(); g.moveTo(34, 86); g.lineTo(34, 44); g.arc(64, 44, 30, Math.PI, 0); g.lineTo(94, 44); g.lineTo(94, 86); g.stroke();
      g.fillStyle = '#fbf7ef'; g.fillRect(61, 26, 3, 60); g.fillRect(36, 54, 56, 3);
      shutter(17, 42, 14, 46); shutter(97, 42, 14, 46);
      g.fillStyle = hsl(18, 48, 56); g.fillRect(30, 87, 68, 5);
      flowerBox(40, 84, 48);
    } else if (L.arch === 3) {
      // taş kır evi: kaba taş bloklar + ahşap hatıl + çok kanatlı pencere
      const bw = 20, bh = 10;
      for (let yy = 0; yy < R; yy += bh) {
        const off = (yy / bh) % 2 ? bw / 2 : 0;
        for (let x = -bw; x < R; x += bw) { const ll = l + (rnd() - 0.5) * 18; g.fillStyle = hsl(h, s, ll); g.fillRect(x + off + 1.5, yy + 1.5, bw - 3, bh - 3); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(x + off + 2, yy + 2, bw - 4, 1.5); }
      }
      g.fillStyle = '#4a3828'; g.fillRect(0, 8, R, 8); g.fillRect(0, 96, R, 7);
      g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(0, 8, R, 1.5);
      g.fillStyle = '#2a2c2c'; g.fillRect(22, 22, 84, 68);
      for (let cx = 0; cx < 3; cx++) for (let cy = 0; cy < 2; cy++) glassPane(26 + cx * 26.5, 26 + cy * 31, 23, 28, L.lit + 0.12, '#4a3828', 2.5);
      g.fillStyle = '#e8dfcc'; g.fillRect(18, 89, 92, 6); g.fillStyle = 'rgba(0,0,0,0.32)'; g.fillRect(18, 95, 92, 3);
      g.fillStyle = ac; g.fillRect(0, 103, R, 4);
      flowerBox(36, 86, 54);
    } else if (L.arch === 4) {
      // modern koyu panel + ahşap lamel + büyük pencere
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      for (let x = 82; x < R; x += 9) { g.fillStyle = ac; g.globalAlpha = 0.8; g.fillRect(x, 0, 6, R); g.globalAlpha = 1; g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 6, 0, 2, R); }
      g.fillStyle = '#2a2f34'; g.fillRect(14, 14, 70, 82);
      glassPane(19, 19, 60, 70, L.lit + 0.15, '#1b1f23', 3);
      g.fillStyle = '#1b1f23'; g.fillRect(47, 19, 4, 70);
      g.fillStyle = hsl(h, 6, 74); g.fillRect(0, 100, R, 28); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 100, R, 3);
      g.fillStyle = ac; g.fillRect(14, 104, 70, 3);
      g.fillStyle = 'rgba(180,210,230,0.12)'; g.fillRect(20, 20, 22, 66);
    } else {
      // pastel cumbalı ev: üç kanatlı çıkma pencere + tente + çiçeklik
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      for (let yy = 8; yy < R; yy += 10) { g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(0, yy, R, 2); g.fillStyle = 'rgba(0,0,0,0.1)'; g.fillRect(0, yy + 2, R, 1.5); }
      g.fillStyle = tr; g.fillRect(20, 12, 88, 90);
      g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(20, 12, 88, 5);
      for (let k = 0; k < 3; k++) glassPane(26 + k * 27, 20, 23, 74, L.lit + 0.12, '#ffffff', 2.5);
      g.fillStyle = tr; g.fillRect(18, 98, 92, 8); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(18, 106, 92, 4);
      g.fillStyle = ac; g.beginPath(); g.moveTo(20, 16); g.lineTo(108, 16); g.lineTo(116, 26); g.lineTo(12, 26); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.3)'; g.fillRect(20, 16, 88, 2);
      flowerBox(34, 95, 60);
    }
    void slabs; void plants; void shutter; void flowerBox;
  } else if (kind === 'villa') {
    if (L.arch === 0) {
      // beyaz sıva villa: büyük pencere + koyu yeşil kepenk + kiremit saçak
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      g.fillStyle = hsl(16, 46, 44); g.fillRect(0, 0, R, 10); for (let x = 0; x < R; x += 10) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(x, 0, 2, 10); }
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(0, 10, R, 4);
      glassPane(34, 24, 60, 60, L.lit + 0.12, tr, 3);
      g.fillStyle = tr; g.fillRect(62, 24, 4, 60);
      shutter(18, 26, 13, 56); shutter(97, 26, 13, 56);
      g.fillStyle = tr; g.fillRect(30, 20, 68, 4); g.fillRect(30, 84, 68, 5);
      flowerBox(40, 81, 48);
      g.fillStyle = '#e6e0d2'; g.fillRect(0, 102, R, 6);
      g.fillStyle = '#3a9fc4'; g.fillRect(0, 108, R, 20); g.fillStyle = 'rgba(255,255,255,0.35)'; for (let k = 0; k < 6; k++) g.fillRect(k * 22 + 4, 113, 9, 1.5);
    } else if (L.arch === 1) {
      // taş villa: kemerli pencere + fener + sarmaşık
      for (let yy = 0; yy < R; yy += 11) { const off = (yy / 11) % 2 ? 12 : 0; for (let x = -24; x < R; x += 24) { g.fillStyle = hsl(h, s, l + (rnd() - 0.5) * 16); g.fillRect(x + off + 1, yy + 1, 22, 9); } }
      g.fillStyle = '#3a2c20'; g.fillRect(0, 0, R, 7);
      g.save(); g.beginPath(); g.moveTo(32, 92); g.lineTo(32, 48); g.arc(64, 48, 32, Math.PI, 0); g.lineTo(96, 92); g.closePath(); g.clip();
      glassPane(30, 14, 68, 80, L.lit + 0.12, '#e9e2d2', 3); g.restore();
      g.strokeStyle = '#e9e2d2'; g.lineWidth = 4; g.beginPath(); g.moveTo(30, 92); g.lineTo(30, 48); g.arc(64, 48, 34, Math.PI, 0); g.lineTo(98, 48); g.lineTo(98, 92); g.stroke();
      g.fillStyle = '#e9e2d2'; g.fillRect(61, 16, 4, 76); g.fillRect(32, 58, 64, 4);
      g.fillStyle = '#f2d28a'; g.fillRect(100, 40, 8, 12); g.fillStyle = '#2a2a2a'; g.fillRect(98, 38, 12, 3);
      for (let k = 0; k < 9; k++) { g.fillStyle = ['#3f6b3a', '#2f5530'][k % 2]; g.beginPath(); g.arc(10 + rnd() * 10, 20 + k * 11 + rnd() * 6, 4 + rnd() * 3, 0, 6.2832); g.fill(); }
      g.fillStyle = hsl(20, 44, 52); g.fillRect(28, 93, 72, 5);
    } else if (L.arch === 2) {
      // modern villa: sürgülü cam + ahşap lamel + pergola gölgesi
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      g.fillStyle = ac; for (let x = 0; x < 30; x += 8) { g.fillRect(x, 0, 5, R); g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x + 5, 0, 2, R); g.fillStyle = ac; }
      g.fillStyle = '#23282d'; g.fillRect(24, 18, 100, 86);
      for (let k = 0; k < 2; k++) glassPane(28 + k * 47, 22, 44, 78, L.lit + 0.15, '#14181c', 3);
      g.fillStyle = '#14181c'; g.fillRect(74, 22, 5, 78);
      g.fillStyle = hsl(h, 8, 38); g.fillRect(0, 104, R, 24);
      g.fillStyle = 'rgba(0,0,0,0.22)'; for (let x = 0; x < R; x += 22) g.fillRect(x, 0, 16, 8);
    } else {
      // iki tonlu teraslı villa: demir balkon + saksılar
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      g.fillStyle = hsl(h + 18, s + 8, l - 12); g.fillRect(0, 0, R, 44);
      glassPane(34, 16, 60, 60, L.lit + 0.12, tr, 3);
      g.fillStyle = tr; g.fillRect(62, 16, 4, 60);
      shutter(19, 17, 12, 58); shutter(97, 17, 12, 58);
      g.fillStyle = tr; g.fillRect(30, 12, 68, 4);
      // balkon
      g.fillStyle = hsl(h, 12, 84); g.fillRect(14, 84, 100, 9); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(14, 93, 100, 3);
      g.fillStyle = '#2b2f34'; g.fillRect(16, 62, 96, 3); g.fillRect(16, 84, 96, 3);
      for (let x = 20; x < 112; x += 8) g.fillRect(x, 64, 2, 22);
      plants(24, 62, 26); plants(78, 62, 26);
      g.fillStyle = '#e6e0d2'; g.fillRect(0, 108, R, 5);
    }
    void slabs; void flowerBox;
  } else if (kind === 'duplex') {
    if (L.arch === 0) {
      // iki tonlu + ahşap kafes balkon
      g.fillStyle = hsl(h + 14, s + 8, l - 12); g.fillRect(0, 0, R, 56);
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 56, R, 72);
      glassPane(28, 14, 72, 58, L.lit + 0.08, '#3a2a1e', 2.5);
      g.fillStyle = '#3a2a1e'; g.fillRect(62, 14, 4, 58); g.fillRect(26, 12, 76, 4);
      const y = 78, x0 = 12, w = 104;
      g.fillStyle = '#8a5a36'; g.fillRect(x0, y, w, 7); g.fillStyle = '#b78556'; g.fillRect(x0, y, w, 2);
      for (let k = 0; k <= w; k += 7) { g.fillStyle = k % 14 ? '#7a4c2c' : '#9a6a40'; g.fillRect(x0 + k, y + 7, 3, 22); }
      g.fillStyle = '#8a5a36'; g.fillRect(x0, y + 27, w, 4);
      plants(x0 + 10, y - 2, 24); plants(x0 + 68, y - 2, 24);
    } else if (L.arch === 1) {
      // tuğla + büyük pencere + ferforje balkon
      for (let yy = 0; yy < R; yy += 8) { const off = (yy / 8) % 2 ? 8 : 0; for (let x = -16; x < R; x += 16) { g.fillStyle = hsl(h + (rnd() - 0.5) * 8, s, l + (rnd() - 0.5) * 10); g.fillRect(x + off + 1, yy + 1, 14, 6); } g.fillStyle = 'rgba(230,220,205,0.25)'; g.fillRect(0, yy, R, 1); }
      g.fillStyle = tr; g.fillRect(28, 14, 72, 7);
      glassPane(32, 21, 64, 56, L.lit + 0.1, tr, 3);
      g.fillStyle = tr; g.fillRect(62, 21, 4, 56); g.fillRect(32, 47, 64, 3);
      g.fillStyle = hsl(h, 8, 76); g.fillRect(26, 77, 76, 5);
      g.fillStyle = '#2b2f34'; g.fillRect(22, 82, 84, 3); g.fillRect(22, 98, 84, 3); for (let x = 26; x < 104; x += 7) g.fillRect(x, 84, 2, 15);
      plants(30, 80, 22); plants(76, 80, 22);
    } else {
      // modern renkli duplex: bant pencere + ahşap panel
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      g.fillStyle = ac; g.fillRect(0, 0, 44, R); g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(42, 0, 3, R);
      for (let yy = 4; yy < R; yy += 11) { g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(0, yy, 44, 2); }
      g.fillStyle = '#1e2328'; g.fillRect(44, 32, 84, 62);
      for (let k = 0; k < 3; k++) glassPane(48 + k * 26.5, 36, 23, 54, L.lit + 0.12, '#e9e2d4', 2.5);
      g.fillStyle = hsl(h, 8, 76); g.fillRect(44, 96, 84, 6); g.fillStyle = 'rgba(0,0,0,0.22)'; g.fillRect(44, 102, 84, 3);
    }
    void slabs; void shutter; void flowerBox;
  } else if (kind === 'apartment') {
    if (L.arch === 0) {
      // girintili cam balkon
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      slabs(0, 112, 1);
      g.fillStyle = '#1b242e'; g.fillRect(24, 14, 80, 76);
      glassPane(30, 20, 68, 64, L.lit + 0.08, '#2a343e', 2.5);
      g.fillStyle = '#18202a'; g.fillRect(62, 20, 3, 64);
      const rail = g.createLinearGradient(0, 86, 0, 112); rail.addColorStop(0, 'rgba(190,214,230,0.82)'); rail.addColorStop(1, 'rgba(140,170,192,0.9)');
      g.fillStyle = rail; g.fillRect(24, 86, 80, 26);
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(30, 89, 24, 4);
      g.fillStyle = hsl(h, 10, 84); g.fillRect(22, 84, 84, 3);
      for (let x = 40; x < 102; x += 16) { g.fillStyle = 'rgba(40,55,70,0.35)'; g.fillRect(x, 88, 2, 22); }
      plants(32 + rnd() * 20, 82, 18); if (rnd() < 0.5) plants(74 + rnd() * 10, 82, 16);
    } else if (L.arch === 1) {
      // ferforje balkon + klima
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      slabs(0, 112, 1);
      glassPane(28, 22, 72, 60, L.lit + 0.08, tr, 3);
      g.fillStyle = tr; g.fillRect(62, 22, 4, 60);
      g.fillStyle = '#2b2f34'; g.fillRect(16, 86, 96, 3); g.fillRect(16, 112, 96, 3); g.fillRect(16, 86, 3, 26); g.fillRect(109, 86, 3, 26);
      for (let x = 22; x < 108; x += 8) { g.fillStyle = '#2b2f34'; g.fillRect(x, 88, 2, 24); }
      if (rnd() < 0.6) { g.fillStyle = '#c9ced2'; g.fillRect(92, 66, 20, 14); g.fillStyle = '#7a8086'; for (let k = 0; k < 3; k++) g.fillRect(95, 69 + k * 4, 14, 2); }
    } else {
      // yatay bant pencere + beton düşey aks
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      g.fillStyle = hsl(h, s, l - 10); g.fillRect(0, 0, R, 30);
      glassPane(6, 38, 116, 54, L.lit + 0.06, tr, 2.5);
      g.fillStyle = tr; for (let x = 34; x < 118; x += 28) g.fillRect(x, 38, 3, 54);
      g.fillStyle = hsl(h + 8, s + 6, l - 6); g.fillRect(6, 94, 116, 12);
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(6, 94, 116, 2);
      g.fillStyle = ac; g.fillRect(0, 4, R, 4);
    }
    void shutter; void plants;
  } else if (kind === 'hotel') {
    if (L.arch === 0) {
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      g.fillStyle = hsl(h, s, l - 10); g.fillRect(0, 0, R, 9);
      glassPane(14, 18, 100, 58, L.lit + 0.15, tr, 3);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(62, 18, 4, 58);
      g.fillStyle = tr; g.fillRect(12, 16, 104, 4); g.fillRect(12, 78, 104, 4);
      for (let x = 16; x <= 112; x += 8) { g.fillStyle = '#2b2f34'; g.fillRect(x, 78, 2, 22); }
      g.fillStyle = '#2b2f34'; g.fillRect(14, 78, 100, 3); g.fillRect(14, 98, 100, 3);
      g.fillStyle = ac; g.beginPath(); g.moveTo(22, 88); g.lineTo(74, 88); g.lineTo(86, 76); g.lineTo(34, 76); g.closePath(); g.fill();
      g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(34, 76, 52, 2);
      g.fillStyle = '#f2d28a'; g.fillRect(8, 52, 5, 10);
    } else {
      g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
      g.fillStyle = ac; g.fillRect(0, 4, R, 8); g.fillStyle = 'rgba(255,255,255,0.2)'; g.fillRect(0, 4, R, 2);
      for (let k = 0; k < 4; k++) glassPane(k * 32 + 3, 20, 28, 62, L.lit + 0.16, tr, 2);
      g.fillStyle = tr; g.fillRect(0, 86, R, 5); g.fillRect(0, 18, R, 4);
      for (let k = 0; k < 4; k++) { g.fillStyle = 'rgba(60,40,20,0.4)'; g.fillRect(k * 32 + 5, 20, 24, 7); }
      g.fillStyle = hsl(h, s, l - 12); g.fillRect(0, 102, R, 26);
      g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(0, 102, R, 2);
    }
    void slabs; void plants; void shutter;
  } else if (kind === 'shop') {
    // vitrin + çizgili tente + tabela bandı (her dükkânda ayrı renk)
    g.fillStyle = hsl(h, s * 0.6, 26); g.fillRect(0, 0, R, R);
    g.fillStyle = ac; g.fillRect(0, 4, R, 18);
    for (let k = 0; k < 8; k++) if (k % 2 === 0) { g.fillStyle = 'rgba(255,255,255,0.68)'; g.fillRect(k * 16, 4, 16, 18); }
    g.fillStyle = '#1c1e22'; g.fillRect(0, 24, R, 17);
    g.fillStyle = '#ffe2a0'; g.fillRect(12, 30, 70 + rnd() * 34, 5);
    const gr = g.createLinearGradient(0, 44, 0, 108); gr.addColorStop(0, '#ffe7b4'); gr.addColorStop(0.5, '#e8b878'); gr.addColorStop(1, '#8a5c32');
    g.fillStyle = gr; g.fillRect(6, 46, 116, 62);
    for (let k = 0; k < 5; k++) { g.fillStyle = ['#a34a3a', '#3f7a55', '#c7a03a', '#4a6a9a', '#7a3f8a', '#d47a4a'][Math.floor(rnd() * 6)]; g.globalAlpha = 0.55; const bx = 10 + k * 22 + rnd() * 4; const bh = 18 + rnd() * 22; g.fillRect(bx, 104 - bh, 13, bh); }
    g.globalAlpha = 1;
    e.fillStyle = '#ffd292'; e.fillRect(6, 46, 116, 62);
    e.fillStyle = 'rgba(70,34,10,0.42)'; for (let k = 0; k < 5; k++) e.fillRect(12 + k * 22, 70 + (k % 2) * 8, 14, 34 - (k % 2) * 8);
    g.fillStyle = '#23262a'; g.fillRect(62, 46, 4, 62); g.fillRect(4, 44, 120, 4); g.fillRect(4, 106, 120, 4); g.fillRect(4, 44, 4, 66); g.fillRect(120, 44, 4, 66);
    g.fillStyle = 'rgba(255,214,150,0.22)'; g.fillRect(0, 110, R, 8);
  } else if (kind === 'office') {
    // ofis: yatay bant pencere + beton akslar (her binada ayrı ton/düzen)
    g.fillStyle = hsl(h, s, l); g.fillRect(0, 0, R, R);
    g.fillStyle = hsl(h - 4, s, l - 12); g.fillRect(0, 0, R, 8);
    if (L.arch === 0 || rnd() < 0.5) {
      glassPane(6, 20, 116, 62, L.lit + 0.05, tr, 2.5);
      for (let x = 6 + 29; x < 118; x += 29) { g.fillStyle = tr; g.fillRect(x - 1, 20, 3, 62); }
      g.fillStyle = tr; g.fillRect(6, 50, 116, 2);
      g.fillStyle = hsl(h + 8, s + 6, l - 5); g.fillRect(6, 92, 116, 16);
      g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(6, 92, 116, 2);
    } else {
      for (let k = 0; k < 3; k++) glassPane(k * 43 + 4, 10, 37, 88, L.lit + 0.05, tr, 2.5);
      g.fillStyle = tr; for (let x = 0; x <= 129; x += 43) g.fillRect(x - 1.5, 0, 3, R);
      g.fillStyle = ac; g.fillRect(0, 100, R, 5);
    }
    if (rnd() < 0.5) { g.fillStyle = ac; g.globalAlpha = 0.6; g.fillRect(0, 8, R, 4); g.globalAlpha = 1; }
    void slabs;
  } else if (kind === 'factory') {
    // oluklu sac + endüstriyel çok kanatlı pencere
    for (let x = 0; x < R; x += 8) { g.fillStyle = 'rgba(0,0,0,0.14)'; g.fillRect(x, 0, 2, R); g.fillStyle = 'rgba(255,255,255,0.11)'; g.fillRect(x + 2, 0, 1, R); }
    g.fillStyle = '#343b41'; g.fillRect(0, 0, R, 9); g.fillStyle = ac; g.fillRect(0, 9, R, 3);
    glassPane(8, 20, 112, 56, L.lit + 0.05, '#2b3136', 2.5);
    for (let k = 1; k < 4; k++) { g.fillStyle = '#2b3136'; g.fillRect(8 + k * 28 - 1, 20, 3, 56); }
    g.fillStyle = '#2b3136'; g.fillRect(8, 47, 112, 3);
    g.fillStyle = hsl(h, 14, l - 14); g.fillRect(0, 82, R, 34);
    g.fillStyle = '#1f2428'; g.fillRect(14, 84, 100, 36);
    for (let k = 0; k < 6; k++) { g.fillStyle = '#3b4248'; g.fillRect(18 + k * 16, 88, 14, 3); }
    g.fillStyle = '#e2b23a'; g.fillRect(10, 60, 4, 12);
  } else {
    // depo: metal panel + yüksek küçük pencereler + kepenk
    for (let x = 0; x < R; x += 16) { g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x, 0, 2, R); g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(x + 2, 0, 2, R); }
    g.fillStyle = hsl(h + 6, 12, 30); g.fillRect(0, 0, R, 12);
    for (let k = 0; k < 3; k++) glassPane(16 + k * 36, 20, 28, 22, L.lit * 0.8, '#20252a', 2);
    g.fillStyle = ac; g.fillRect(0, 48, R, 5);
    const dx = 30 + (rnd() < 0.5 ? 0 : 6);
    g.fillStyle = '#4c555c'; g.fillRect(dx, 62, 68, 62);
    for (let yy = 66; yy < 122; yy += 7) { g.fillStyle = 'rgba(255,255,255,0.16)'; g.fillRect(dx + 2, yy, 64, 2); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(dx + 2, yy + 2, 64, 2); }
    g.fillStyle = '#20252a'; g.fillRect(dx - 3, 59, 74, 4);
    if (rnd() < 0.5) { g.fillStyle = '#e8c23a'; for (let k = 0; k < 8; k++) { g.beginPath(); g.moveTo(k * 16, 52); g.lineTo(k * 16 + 8, 44); g.lineTo(k * 16 + 16, 52); g.closePath(); g.fill(); } }
  }
  g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 2; g.strokeRect(0, 0, R, R);
}

function rgba(rgb: string, a: number) { return `rgba(${rgb},${a})`; }
