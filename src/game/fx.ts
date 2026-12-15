import * as THREE from 'three';

export function softTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, inner);
  gr.addColorStop(0.35, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Particle {
  s: THREE.Sprite; life: number; max: number; vx: number; vy: number; vz: number;
  s0: number; s1: number; a0: number; grav: number; drag: number; active: boolean;
}

export class Particles {
  private smoke: Particle[] = [];
  private fire: Particle[] = [];
  private si = 0;
  private fi = 0;
  density = 1;
  constructor(scene: THREE.Scene) {
    const tex = softTexture();
    const mk = (additive: boolean, n: number, arr: Particle[]) => {
      for (let i = 0; i < n; i++) {
        const m = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: !additive });
        const s = new THREE.Sprite(m);
        s.visible = false;
        scene.add(s);
        arr.push({ s, life: 0, max: 1, vx: 0, vy: 0, vz: 0, s0: 1, s1: 1, a0: 1, grav: 0, drag: 0, active: false });
      }
    };
    mk(false, 180, this.smoke);
    mk(true, 220, this.fire);
  }
  private spawn(arr: Particle[], idx: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, color: number | THREE.Color, a0: number, grav: number, drag: number) {
    const p = arr[idx];
    p.s.position.set(x, y, z);
    (p.s.material as THREE.SpriteMaterial).color.set(color as THREE.ColorRepresentation);
    p.life = p.max = life; p.vx = vx; p.vy = vy; p.vz = vz; p.s0 = s0; p.s1 = s1; p.a0 = a0; p.grav = grav; p.drag = drag;
    p.active = true; p.s.visible = true;
  }
  smokePuff(x: number, y: number, z: number, vx = 0, vy = 1, vz = 0, size = 1.2, life = 2, color = 0x555555, a = 0.5) {
    const sz = Math.min(size, 2.6);
    this.spawn(this.smoke, this.si, x, y, z, vx, vy, vz, life, sz * 0.5, sz * 2.2, color, a, -0.1, 0.8);
    this.si = (this.si + 1) % this.smoke.length;
  }
  fireBall(x: number, y: number, z: number, vx = 0, vy = 1, vz = 0, size = 1.2, life = 0.8, color: number | THREE.Color = 0xff7a20, a = 0.9) {
    this.spawn(this.fire, this.fi, x, y, z, vx, vy, vz, life, size, size * 0.2, color, a, -0.5, 0.9);
    this.fi = (this.fi + 1) % this.fire.length;
  }
  spark(x: number, y: number, z: number, n = 5, color: number | THREE.Color = 0xffc060) {
    for (let i = 0; i < n; i++) {
      this.spawn(this.fire, this.fi, x, y, z, (Math.random() - 0.5) * 8, Math.random() * 5, (Math.random() - 0.5) * 8, 0.25 + Math.random() * 0.25, 0.14, 0.02, color, 1, 14, 0.5);
      this.fi = (this.fi + 1) % this.fire.length;
    }
  }
  /** Yönlü kıvılcım: namlu ağzı alevi + öne saçılan kor parçacıkları (ataş hissi). */
  muzzleFlash(x: number, y: number, z: number, dx: number, dy: number, dz: number) {
    const l = Math.hypot(dx, dy, dz) || 1, ux = dx / l, uy = dy / l, uz = dz / l;
    // namlu ağzında kısa parlak alev
    this.spawn(this.fire, this.fi, x + ux * 0.15, y + uy * 0.15, z + uz * 0.15, ux * 2, uy * 2, uz * 2, 0.05, 0.32, 0.05, 0xffd890, 1, 0, 0.9);
    this.fi = (this.fi + 1) % this.fire.length;
    // öne saçılan korlar + hafif duman
    for (let i = 0; i < 4; i++) {
      const sx = ux + (Math.random() - 0.5) * 0.5, sy = uy + (Math.random() - 0.5) * 0.5, sz = uz + (Math.random() - 0.5) * 0.5;
      const sl = Math.hypot(sx, sy, sz) || 1;
      this.spawn(this.fire, this.fi, x, y, z, sx / sl * (7 + Math.random() * 5), sy / sl * 5 + 1, sz / sl * (7 + Math.random() * 5), 0.09 + Math.random() * 0.07, 0.1, 0.02, 0xffc060, 1, 9, 0.4);
      this.fi = (this.fi + 1) % this.fire.length;
    }
    this.spawn(this.smoke, this.si, x + ux * 0.3, y + uy * 0.3, z + uz * 0.3, ux * 1.4, 0.7, uz * 1.4, 0.5, 0.12, 0.4, 0x777777, 0.4, -0.4, 0.9);
    this.si = (this.si + 1) % this.smoke.length;
  }
  explosion(x: number, y: number, z: number, scale = 1) {
    const nf = Math.max(5, Math.round(14 * this.density)), ns = Math.max(3, Math.round(10 * this.density));
    for (let i = 0; i < nf; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 6 * scale, up = Math.random() * 6 + 1;
      this.fireBall(x, y + 0.5, z, Math.cos(a) * r, up, Math.sin(a) * r, Math.min(3.6, (2.5 + Math.random() * 2.5) * scale), 0.6 + Math.random() * 0.7);
    }
    for (let i = 0; i < ns; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * 4 * scale;
      this.smokePuff(x, y + 1, z, Math.cos(a) * r, 2 + Math.random() * 5, Math.sin(a) * r, (3 + Math.random() * 3) * scale, 2.5 + Math.random() * 2.5, 0x2a2a2a, 0.65);
    }
    this.spark(x, y + 1, z, Math.max(5, Math.round(14 * this.density)));
  }
  prewarm(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const first = [this.smoke[0], this.fire[0]];
    for (const p of first) { p.s.visible = true; p.s.position.set(0, -500, 0); }
    try { renderer.compile(scene, camera); } catch { /* ignored */ }
    for (const p of first) p.s.visible = false;
  }
  update(dt: number) {
    for (const arr of [this.smoke, this.fire]) {
      for (const p of arr) {
        if (!p.active) continue;
        p.life -= dt;
        if (p.life <= 0) { p.active = false; p.s.visible = false; continue; }
        const k = 1 - p.life / p.max;
        p.vy -= p.grav * dt;
        const dr = Math.exp(-p.drag * dt);
        p.vx *= dr; p.vz *= dr;
        if (p.grav < 5) p.vy *= dr;
        p.s.position.x += p.vx * dt; p.s.position.y += p.vy * dt; p.s.position.z += p.vz * dt;
        const sz = p.s0 + (p.s1 - p.s0) * k;
        p.s.scale.set(sz, sz, 1);
        (p.s.material as THREE.SpriteMaterial).opacity = p.a0 * (1 - k) * (arr === this.fire ? 1 : Math.min(1, k * 8));
      }
    }
  }
}

export class Tracers {
  /** Mermi izi: uçan KISA parlak çizgi (mermi izi). Eskiden namludan hedefe tam boy
   *  çubuk çiziliyordu — "mermi çubuk" görünümünün nedeni buydu. */
  private items: { m: THREE.Mesh; life: number; dur: number; from: THREE.Vector3; to: THREE.Vector3; len: number }[] = [];
  private i = 0;
  private a = new THREE.Vector3(); private b = new THREE.Vector3();
  constructor(scene: THREE.Scene) {
    const geo = new THREE.BoxGeometry(0.022, 0.022, 1);
    for (let k = 0; k < 48; k++) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 2.8, 1.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.visible = false; scene.add(m);
      this.items.push({ m, life: 0, dur: 0.1, from: new THREE.Vector3(), to: new THREE.Vector3(), len: 1 });
    }
  }
  add(from: THREE.Vector3, to: THREE.Vector3, color?: THREE.Color) {
    const it = this.items[this.i]; this.i = (this.i + 1) % this.items.length;
    it.from.copy(from); it.to.copy(to);
    it.len = Math.max(0.5, from.distanceTo(to));
    it.dur = Math.min(0.28, Math.max(0.06, it.len / 320));   // mermi ~320 m/s hissi
    it.life = it.dur;
    (it.m.material as THREE.MeshBasicMaterial).color.copy(color || new THREE.Color(4, 2.8, 1.2));
    it.m.visible = true;
    this.place(it, 0);
  }
  /** Çizgiyi yol boyunca hareket ettir: kafa konumu k, kuyruk k - streak (max 9 m). */
  private place(it: { m: THREE.Mesh; from: THREE.Vector3; to: THREE.Vector3; len: number }, k: number) {
    const tail = Math.max(0, k - Math.min(0.3, 9 / it.len));
    this.a.copy(it.from).lerp(it.to, k);
    this.b.copy(it.from).lerp(it.to, tail);
    it.m.position.copy(this.a).add(this.b).multiplyScalar(0.5);
    const seg = Math.max(0.3, this.a.distanceTo(this.b));
    it.m.scale.set(1, 1, seg);
    it.m.lookAt(this.a);
  }
  update(dt: number) {
    for (const it of this.items) {
      if (!it.m.visible) continue;
      it.life -= dt;
      if (it.life <= 0) { it.m.visible = false; continue; }
      const k = 1 - it.life / it.dur;
      this.place(it, k);
      (it.m.material as THREE.MeshBasicMaterial).opacity = Math.min(1, (it.life / it.dur) * 3);
    }
  }
}
