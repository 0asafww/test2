// Gerçek cihaz performans ölçer: ?perf=1, F3 veya sol üst köşeye 5 hızlı dokunuş. Dokununca rapor panoya kopyalanır.
import type * as THREE from 'three';

export class PerfMeter {
  private el: HTMLDivElement; private on = false; private ft: number[] = []; private acc = 0; private gpu = '';
  private taps: number[] = [];
  /** Game'in eklediği ek ölçümler (mesh/skinned/NPC/update p95…). */
  extra?: () => Record<string, number | string>;
  constructor(private renderer: THREE.WebGLRenderer) {
    const el = document.createElement('div'); this.el = el;
    el.style.cssText = 'position:fixed;left:6px;top:6px;z-index:99999;font:11px/1.35 monospace;color:#9fff9f;background:rgba(0,0,0,.62);padding:5px 7px;border-radius:6px;white-space:pre;display:none;pointer-events:auto';
    el.addEventListener('click', () => this.copy());
    document.body.appendChild(el);
    try { const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info'); this.gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : 'bilinmiyor'; } catch { this.gpu = '?'; }
    if (new URLSearchParams(location.search).has('perf')) this.toggle();
    window.addEventListener('keydown', (e) => { if (e.code === 'F3') { e.preventDefault(); this.toggle(); } });
    window.addEventListener('pointerdown', (e) => {
      if (e.clientX > 70 || e.clientY > 70) return;
      const n = performance.now(); this.taps = this.taps.filter((t) => n - t < 1800); this.taps.push(n);
      if (this.taps.length >= 5) { this.taps = []; this.toggle(); }
    });
  }
  toggle() { this.on = !this.on; this.el.style.display = this.on ? 'block' : 'none'; this.ft = []; }
  stats() {
    const a = [...this.ft].sort((x, y) => x - y), n = a.length; if (!n) return null;
    const avg = a.reduce((s, v) => s + v, 0) / n, low1 = a[Math.min(n - 1, Math.floor(n * 0.99))];
    const inf = this.renderer.info.render;
    return { fps: +(1000 / avg).toFixed(1), low1pctFps: +(1000 / low1).toFixed(1), worstMs: +a[n - 1].toFixed(1), frames: n, calls: inf.calls, tris: inf.triangles, dpr: +this.renderer.getPixelRatio().toFixed(2), gpu: this.gpu, ua: navigator.userAgent.slice(0, 90), ...(this.extra?.() ?? {}) };
  }
  tick(rawDt: number) {
    if (!this.on) return;
    this.ft.push(rawDt * 1000); if (this.ft.length > 600) this.ft.shift();
    this.acc += rawDt; if (this.acc < 0.5) return; this.acc = 0;
    const s = this.stats(); if (!s) return;
    const ex = s as Record<string, number | string>;
    this.el.textContent = `FPS ${s.fps}  (1% düşük ${s.low1pctFps})\nen kötü kare ${s.worstMs} ms\nçizim ${s.calls}  üçgen ${(s.tris / 1000).toFixed(0)}k\nmesh ${ex.meshes ?? '?'} (iskelet ${ex.skinned ?? '?'}) · NPC ${ex.npc ?? '?'} · araç ${ex.cars ?? '?'}\nkarakter: ${ex.ply ?? '?'} · kamera ${ex.cam ?? '?'} · konum ${ex.px ?? '?'},${ex.pz ?? '?'}\nupdate p95 ${ex.updP95 ?? '?'} ms\nDPR ${s.dpr}\n${s.gpu.slice(0, 40)}\n[dokun: raporu kopyala]`;
  }
  private copy() { const s = this.stats(); if (!s) return; const t = JSON.stringify(s); try { void navigator.clipboard.writeText(t); this.el.textContent += '\nKOPYALANDI'; } catch { /* */ } }
}
