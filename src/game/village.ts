// Mini köy: şehirden uzak, boş kırda 4 ev, kuyu ve yaşlı adam (Hasan Dede).
// Sohbet her seferinde farklı: özlü söz, anı ve hikâye; aynı cümle tekrarlanmaz.
import * as THREE from 'three';
import type { Game } from './Game';
import { WM } from './worldmap';
import { groundHeight } from './physics';

/** Hasan Dede: [söz, devamı] — her sohbette başka biri seçilir. */
const QUOTES: [string, string][] = [
  ['Deniz bugün sakin. Kayıkçılar "hava iyi" der ama ben martıya bakarım, martı alçak uçuyorsa fırtına gelir.', 'Gençken bir martı yüzünden kıyıya dönmüştüm; o gün üç kayık battı.'],
  ['Bu köyü dedem kurmuş. Taşları sırtıyla taşımış, her taşın altına bir adı yazmış derler.', ''],
  ['Şehirde ışıklar hiç sönmüyor. İnsan da öyle sanıyor, oysa en parlak tabela bile bir ampulle yanar.', ''],
  ['Acele etme. Yürürken önüne bak, sonra bir adım daha at. Yolu bitiren hep bu son adımdır.', ''],
  ['Kuyunun suyu soğuk ama tatlı. Her sabah bir tas içerim, doktora hiç gitmem.', 'Doktorlar kızıyor ama ben onlara kuyuyu gösteriyorum, susuyorlar.'],
  ['Otoparkta bir kamyonet var ya? Şoförü her akşam bana selam verir. On yıl önce o yolda benim oğlumu kurtarmış.', ''],
  ['Burada bir ağaç vardı, iki kişi sarılırdı. Şimdi yerinde bir direk var, ışığı yanıyor; gölgesi hâlâ aynı yere düşüyor.', ''],
  ['Kıyıda bir gemi battı, hâlâ çıkaramadılar. Fırtınalı gecede çanını duyarım sanırım ama bunu kimseye söyleme.', ''],
  ['Bir otobüs gördüm geçen gün, içi boştu. Şoför durağa yanaşmadı bile. Yolcu bekler, otobüs gelmez; sonra otobüs gelir, yolcu kalmaz.', ''],
  ['Para iyi bir hizmetkâr, kötü bir efendidir. Cebinde varsa harca, yoksa çalış. Ama kimseyi de soymaya kalkma.', ''],
  ['Burası eskiden bir iskeleydi. Molozları topladık, çocuklar salıncak kurdu. Şimdi o salıncağın ipi hâlâ benim deposunda.', ''],
  ['Her şehir bir hikâye anlatır. Bizim köyün hikâyesi kısa: bir kuyu, dört ev ve bekleyen bir adam.', 'Sen gelmişsin, artık eksik değil.'],
  ['Uzaktan bir helikopter sesi duyarsan korkma, kıyıyı gözetliyorlar. Işığı görmesinler diye ben perdeyi hiç açmam.', ''],
  ['Sana bir sır: bilge olan çok konuşan değil, karşısındakini dinleyendir. Şimdi sen anlat, ben dinliyorum.', ''],
];

export class Village {
  private group = new THREE.Group();
  private mats: THREE.Material[] = [];
  private idx = -1;
  private at: [number, number] | null = null;

  constructor(private g: Game) {
    this.build();
    g.scene.add(this.group);
  }

  private mat(color: number, rough = 0.85, metal = 0.05) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });
    this.mats.push(m);
    return m;
  }
  private box(w: number, h: number, d: number, x: number, y: number, z: number, ry: number, color: number) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.mat(color));
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true;
    this.group.add(m);
    return m;
  }
  private boxM(w: number, h: number, d: number, x: number, y: number, z: number, ry: number, mat: THREE.Material) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    this.group.add(m);
    return m;
  }

  /** Boş kırda düz bir yer: şehirden ve köylerden uzak, susuz. */
  private build() {
    const g = this.g, map = WM.map;
    const R = map.half - 240;
    for (let t = 0; t < 500 && !this.at; t++) {
      const x = (Math.random() * 2 - 1) * R, z = (Math.random() * 2 - 1) * R;
      if (!map.inBounds(x, z) || map.isWater(x, z)) continue;
      if (map.heightAt(x, z) < 3 || map.slopeAt(x, z) > 0.1) continue;
      if (WM.roads.nearest(x, z, 90)) continue;
      if (WM.roads.hubs.some((h) => Math.hypot(h.x - x, h.z - z) < h.radius + 280)) continue;
      const y = groundHeight(x, z);
      if (y < 1) continue;
      // ---- 4 ev: taş gövde, ahşap saçak, kiremit çatı, baca, kapı, sıcak pencere
      const warm = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffcf8a).multiplyScalar(1.5), toneMapped: false });
      this.mats.push(warm);
      let n = 0;
      for (const [dx, dz, ry] of [[-17, -11, 0.2], [17, -11, -0.2], [-19, 13, Math.PI / 2], [19, 13, -Math.PI / 2]] as [number, number, number][]) {
        const hx = x + dx, hz = z + dz;
        const hy = groundHeight(hx, hz);
        if (Math.abs(hy - y) > 1.8) continue;
        const ca = Math.cos(ry), sa = Math.sin(ry);
        const P = (lx: number, lz: number): [number, number] => [hx + lx * ca + lz * sa, hz - lx * sa + lz * ca];
        this.box(7, 3.2, 5.4, hx, hy + 1.6, hz, ry, 0xd8d2c4);
        this.box(7.3, 0.3, 5.7, hx, hy + 3.3, hz, ry, 0x6a5a4a);
        this.box(7.8, 0.26, 3.4, hx, hy + 3.9, hz - 1.3, ry, 0x9a4a3a);
        this.box(7.8, 0.26, 3.4, hx, hy + 3.9, hz + 1.3, ry, 0xa8543c);
        this.box(0.7, 1.9, 0.7, ...(() => { const [a, b] = P(2.2, 1.2); return [a, hy + 4.7, b] as [number, number, number]; })(), ry, 0x8f8f96);
        const [d0, d1] = P(0, -2.76);
        this.box(1.2, 2.2, 0.12, d0, hy + 1.1, d1, ry, 0x4a3020);
        for (const lx of [-2.2, 2.2]) {
          const [w0, w1] = P(lx, -2.78);
          this.boxM(1.5, 1.2, 0.1, w0, hy + 1.95, w1, ry, warm);
        }
        // çit: evin önünde kısa tahta çit (kapı boşluğu ortada)
        for (const lx of [-3.4, -2.4, 2.4, 3.4]) {
          const [f0, f1] = P(lx, -3.4);
          this.box(0.12, 0.9, 0.12, f0, hy + 0.45, f1, ry, 0x8a7454);
        }
        const hx2 = Math.abs(3.5 * ca) + Math.abs(2.7 * sa), hz2 = Math.abs(3.5 * sa) + Math.abs(2.7 * ca);
        g.col.addBox({ minX: hx - hx2, maxX: hx + hx2, minZ: hz - hz2, maxZ: hz + hz2, h: hy + 3.4 });
        n++;
      }
      if (n < 2) continue;
      // ---- kuyu: taş bilezik, kova, ahşap çatı (köyün ortası)
      this.boxM(2.2, 0.9, 2.2, x, y + 0.45, z, 0, this.mat(0x8f8a80));
      this.boxM(1.8, 0.5, 1.8, x, y + 0.9, z, 0, this.mat(0x2a3a44, 0.3, 0.1));
      for (const [sx, sz] of [[-0.8, 0], [0.8, 0]] as [number, number][]) this.box(0.18, 1.6, 0.18, x + sx, y + 2.5, z + sz, 0, 0x7a5a3a);
      this.box(2.4, 0.2, 2.4, x, y + 3.3, z, 0, 0x8a4a3a);
      // ---- bank + yaşlı adam + sohbet noktası
      this.box(2.0, 0.12, 0.6, x + 3.0, y + 0.5, z + 3.0, 0.4, 0x9a6b3c);
      this.box(2.0, 0.5, 0.12, x + 3.0, y + 0.8, z + 3.3, 0.4, 0x9a6b3c);
      const px = x + 2.6, pz = z + 3.4;
      try {
        const p = g.spawnPed('doc', px, pz, { keep: true, name: 'Hasan Dede' });
        p.state = 'idle';
      } catch { /* model yoksa sohbet noktası kalır */ }
      g.spots.push({ id: 'sohbet', x: px, z: pz + 0.9, r: 3.2, label: 'Hasan Dede ile sohbet et', color: '#ffd28a', icon: '◍' });
      this.at = [x, z];
    }
  }

  /** Sohbet: her seferinde başka bir söz/hikâye; aynı cümle üst üste gelmez. */
  talk() {
    if (!this.at) return false;
    const g = this.g;
    let k = this.idx;
    for (let t = 0; t < 8 && k === this.idx; t++) k = Math.floor(Math.random() * QUOTES.length);
    this.idx = k;
    const q = QUOTES[k];
    const lines: [string, string][] = [['Hasan Dede', q[0]]];
    if (q[1]) lines.push(['Hasan Dede', q[1]]);
    g.startDialog(lines, false);
    g.audio.empty();
    return true;
  }

  dispose() {
    for (const m of this.mats) m.dispose();
    this.g.scene.remove(this.group);
  }
}
