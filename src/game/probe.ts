// Derin performans probu. Varsayılan olarak KAPALIDIR; window.__probe.open() ile açılır.
// Amaç: FPS'ten bağımsız darboğaz kanıtı üretmek.
// Ölçülenler: kare süresi (dt), CPU update süresi, render süresi, draw call, üçgen,
// shader program sayısı (artış = ilk kez derleme), geometri/doku belleği, JS heap,
// uzun görevler (long task = GC + derleme + senkron yükleme kaynaklı takılma),
// ve update içindeki alt sistem süreleri.
import type * as THREE from 'three';

interface Sample { dt: number; upd: number; render: number; calls: number; tris: number; progs: number; geos: number; texs: number; shadow: number }

export interface ProbeSummary {
  scenario: string; frames: number; seconds: number;
  fpsAvg: number; fps1Low: number; fps01Low: number; ftMedian: number; ftWorst: number;
  updAvg: number; updP95: number; renderAvg: number; renderP95: number;
  callsAvg: number; callsMax: number; trisAvg: number; trisMax: number;
  progsStart: number; progsEnd: number; progsNew: number;
  geos: number; texs: number; heapMB: number; heapMaxMB: number;
  longTasks: number; longTaskMs: number; longTaskMaxMs: number;
  shadowFrames: number; drawTimePct: number;
}

class Probe {
  on = false;
  /** Test betiğinin etiketlediği senaryo adı. */
  scenario = 'none';
  private buf: Sample[] = [];
  private started = 0;
  private longTasks = 0; private longTaskMs = 0; private longTaskMax = 0;
  private sections = new Map<string, { n: number; ms: number; max: number }>();
  private secStart = 0;
  private obs: PerformanceObserver | null = null;

  open() {
    if (this.on) return;
    this.on = true; this.reset();
    try {
      this.obs = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) { this.longTasks++; this.longTaskMs += e.duration; this.longTaskMax = Math.max(this.longTaskMax, e.duration); }
      });
      this.obs.observe({ entryTypes: ['longtask'] });
    } catch { /* longtask desteklenmiyor */ }
  }
  close() { this.on = false; this.obs?.disconnect(); this.obs = null; }
  reset() { this.buf = []; this.started = performance.now() / 1000; this.longTasks = 0; this.longTaskMs = 0; this.longTaskMax = 0; this.sections.clear(); }

  /** update() içindeki bir alt sistemin süresini ölç: probe.begin('cars') ... probe.end('cars') */
  begin(_name: string) { if (!this.on) return; this.secStart = performance.now(); }
  end(name: string) {
    if (!this.on || !this.secStart) return;
    const ms = performance.now() - this.secStart;
    const s = this.sections.get(name) ?? { n: 0, ms: 0, max: 0 };
    s.n++; s.ms += ms; s.max = Math.max(s.max, ms); this.sections.set(name, s);
    this.secStart = 0;
  }

  record(dt: number, upd: number, render: number, renderer: THREE.WebGLRenderer, shadow: boolean) {
    if (!this.on) return;
    const inf = renderer.info;
    this.buf.push({
      dt: dt * 1000, upd, render, calls: inf.render.calls, tris: inf.render.triangles,
      progs: inf.programs?.length ?? 0, geos: inf.memory.geometries, texs: inf.memory.textures, shadow: shadow ? 1 : 0,
    });
    if (this.buf.length > 30000) this.buf.shift();
  }

  summary(scenario = this.scenario): ProbeSummary | null {
    const n = this.buf.length; if (!n) return null;
    const q = (arr: number[], p: number) => { const a = [...arr].sort((x, y) => x - y); return a[Math.min(a.length - 1, Math.floor(a.length * p))]; };
    const fts = this.buf.map((s) => s.dt), upds = this.buf.map((s) => s.upd), rs = this.buf.map((s) => s.render);
    const avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
    const ftAvg = avg(fts), ftP1 = q(fts, 0.99), ftP01 = q(fts, 0.999);
    const mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    const sections: Record<string, number> = {};
    for (const [k, v] of this.sections) sections[k] = +(v.ms / Math.max(1, v.n)).toFixed(2);
    return {
      scenario, frames: n, seconds: +(performance.now() / 1000 - this.started).toFixed(1),
      fpsAvg: +(1000 / ftAvg).toFixed(1), fps1Low: +(1000 / ftP1).toFixed(1), fps01Low: +(1000 / ftP01).toFixed(1),
      ftMedian: +q(fts, 0.5).toFixed(2), ftWorst: +q(fts, 1).toFixed(2),
      updAvg: +avg(upds).toFixed(2), updP95: +q(upds, 0.95).toFixed(2),
      renderAvg: +avg(rs).toFixed(2), renderP95: +q(rs, 0.95).toFixed(2),
      callsAvg: +avg(this.buf.map((s) => s.calls)).toFixed(0), callsMax: Math.max(...this.buf.map((s) => s.calls)),
      trisAvg: +(avg(this.buf.map((s) => s.tris)) / 1000).toFixed(0), trisMax: Math.round(Math.max(...this.buf.map((s) => s.tris)) / 1000),
      progsStart: this.buf[0].progs, progsEnd: this.buf[n - 1].progs, progsNew: this.buf[n - 1].progs - this.buf[0].progs,
      geos: this.buf[n - 1].geos, texs: this.buf[n - 1].texs,
      heapMB: mem ? +(mem.usedJSHeapSize / 1048576).toFixed(0) : 0,
      heapMaxMB: 0,
      longTasks: this.longTasks, longTaskMs: +this.longTaskMs.toFixed(0), longTaskMaxMs: +this.longTaskMax.toFixed(0),
      shadowFrames: this.buf.reduce((s, v) => s + v.shadow, 0),
      drawTimePct: +((avg(rs) / ftAvg) * 100).toFixed(0),
      ...(Object.keys(sections).length ? { sections } : {}),
    } as ProbeSummary;
  }
}

export const probe = new Probe();
try { (window as unknown as { __probe?: Probe }).__probe = probe; } catch { /* */ }
