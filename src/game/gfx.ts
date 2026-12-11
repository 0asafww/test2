// Grafik ayarları: kalite ön ayarları, uygulama ve uyarlanabilir kalite.
// Game.ts'den çıkarıldı; Game metotları buradaki işlevlere ince sarmalayıcıyla devreder.
import * as THREE from 'three';
import type { Game } from './Game';
import { readSave } from './save';
import { emitHud, OUTFITS } from './hudstate';
import { SAVE_KEY, GFX_KEY } from './Game';
import { TEX } from './glbmodels';

export type QualityPreset = 'low' | 'medium' | 'high' | 'custom';
export interface Gfx { preset: QualityPreset; auto: boolean; scale: number; shadows: number; bloom: boolean; msaa: number; dist: number; traffic: number; peds: number; tex: number }
export const GFX_PRESETS: Record<'low' | 'medium' | 'high', Omit<Gfx, 'preset' | 'auto'>> = {
  low: { scale: 0.62, shadows: 0, bloom: false, msaa: 0, dist: 520, traffic: 9, peds: 14, tex: 256 },
  medium: { scale: 0.85, shadows: 1, bloom: true, msaa: 0, dist: 800, traffic: 18, peds: 28, tex: 512 },
  high: { scale: 1, shadows: 2, bloom: true, msaa: 4, dist: 1100, traffic: 28, peds: 42, tex: 1024 },
};

export function loadGfx(g: Game) {
  try {
    const raw = localStorage.getItem(GFX_KEY);
    if (raw) { const s = JSON.parse(raw); if (s && s.preset) { g.gfx = { ...g.gfx, ...s }; if (!g.gfx.tex) g.gfx.tex = 512; g.baseScale = g.gfx.scale; } applyGfx(g); g.saveExists = !!readSave(SAVE_KEY, OUTFITS.length); return; }
    g.saveExists = !!readSave(SAVE_KEY, OUTFITS.length);
  } catch { /* */ }
  // ilk açılış: donanım tahmini
  let preset: 'low' | 'medium' | 'high' = 'high';
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const mem = nav.deviceMemory ?? 8, cores = navigator.hardwareConcurrency || 4;
    const gl = g.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    const weakGpu = /Intel|HD Graphics|UHD|Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Basic Render/i.test(gpu);
    if (/SwiftShader|llvmpipe|Basic Render/i.test(gpu) || mem <= 4 || cores <= 2 || g.isTouch) preset = 'low';
    else if (weakGpu || mem <= 8 || cores <= 4) preset = 'medium';
  } catch { /* */ }
  setPreset(g, preset, true);
}
export function setPreset(g: Game, p: 'low' | 'medium' | 'high', keepAuto = false) {
  const pr = GFX_PRESETS[p];
  g.gfx = { ...g.gfx, ...pr, preset: p, auto: keepAuto ? g.gfx.auto : g.gfx.auto };
  g.baseScale = pr.scale; applyGfx(g); saveGfx(g);
}
export function setGfx(g: Game, part: Partial<Gfx>) {
  g.gfx = { ...g.gfx, ...part, preset: part.auto !== undefined && Object.keys(part).length === 1 ? g.gfx.preset : 'custom' };
  if (part.scale !== undefined) g.baseScale = part.scale;
  applyGfx(g); saveGfx(g); emitHud(g, true);
}
export function saveGfx(g: Game) { try { localStorage.setItem(GFX_KEY, JSON.stringify({ ...g.gfx, scale: g.baseScale })); } catch { /* */ } }
export function applyGfx(g: Game) {
  const gf = g.gfx, w = window.innerWidth, h = window.innerHeight;
  g.renderer.shadowMap.autoUpdate = false;
  g.renderer.shadowMap.needsUpdate = true;
  const pr = (g.isTouch ? 1 : Math.min(window.devicePixelRatio || 1, 1.5)) * gf.scale;
  // Yalnız gerçekten değişen boyut/oran için render hedeflerini yeniden kur (ucuz yol: sık çağrılar atlanır)
  if (pr !== g.lastPr || w !== g.lastW || h !== g.lastH) {
    g.lastPr = pr; g.lastW = w; g.lastH = h;
    g.renderer.setPixelRatio(pr); g.renderer.setSize(w, h, false);
    // Post-process kapalıysa (telefon/iOS) hedefleri HİÇ yeniden kurma: dönüşte
    // HalfFloat/MSAA hedeflerini söküp takmak iOS'ta GPU bağlamını öldürüyordu (çökme).
    if (g.composerOk) {
      try { g.composer.setPixelRatio(pr); g.composer.setSize(w, h); }
      catch (e) { console.warn('[gfx] composer boyutlandıramadı, sade moda geçildi', e); g.composerOk = false; }
    }
  }
  if (g.composerOk) for (const rt of [g.composer.renderTarget1, g.composer.renderTarget2]) if (rt.samples !== gf.msaa) { try { rt.samples = gf.msaa; rt.dispose(); } catch { g.composerOk = false; break; } }
  g.bloom.enabled = gf.bloom;
  const sun = g.world.sun;
  sun.castShadow = gf.shadows > 0;
  const ms = gf.shadows >= 3 ? 4096 : gf.shadows === 2 ? 2048 : 1024;
  if (sun.shadow.mapSize.x !== ms) { sun.shadow.mapSize.set(ms, ms); sun.shadow.map?.dispose(); (sun.shadow as unknown as { map: unknown }).map = null; }
  // Bina/yol görünürlüğü sisin içinde bitmeli: kesim (viewFar·lodK) sis bitiminden önce kalmalı.
  // TAVAN (640 m): yüksek preset'te dist 1100 iken bölge kesimi de 1100+ oluyordu — kamera
  // dönerken yarım şehir birden frustum'a girip kareyi kilitliyordu (dönüş takılması).
  // TELEFON: uzak bina LOD'u 0.75×viewFar'da kesilir + sis de orada biter — uzak şehir
  // geometrisi tamamen çizilmez (ağaçlar/binalar/arabalar/toplam FPS yükü düşer).
  const lodK = g.isTouch ? 0.75 : 1.05;
  { const far = Math.min(640, Math.max(300, gf.dist * 0.92)) * g.viewK; g.world.viewFar = far; g.world.viewNear = far * 0.45; g.world.lodFarK = lodK; (g.scene.fog as THREE.Fog).far = Math.min(gf.dist, far * lodK); }
  // Doku kalitesi bütçesi: telefonda 512 ile SINIRLI (1024 = iOS'ta doku bozulması/bellek
  // baskısı). Yeni değer bir SONRAKİ açılışta uygulanır (dokular yüklemede küçültülür).
  TEX.max = Math.min(gf.tex, g.isTouch ? 512 : 1024);
  const cf = Math.max(gf.dist * 1.15, 700);
  if (g.camera.far !== cf) { g.camera.far = cf; g.camera.updateProjectionMatrix(); }
  g.hud.gfx = { preset: gf.preset, auto: gf.auto, scale: Math.round(gf.scale * 100) / 100, shadows: gf.shadows, bloom: gf.bloom, tex: gf.tex };
}
export function perfTick(g: Game, dt: number) {
  g.ftAcc += dt; g.ftN++; g.adaptT += dt;
  if (g.adaptT >= 2) {
    const avg = (g.ftAcc / g.ftN) * 1000;
    g.ftAcc = 0; g.ftN = 0; g.adaptT = 0;
    if (g.updN) {
      g.updWin.push(g.updAcc / g.updN);
      if (g.updWin.length > 60) g.updWin.shift();
      g.updAcc = 0; g.updN = 0;
      const sorted = [...g.updWin].sort((a, b) => a - b);
      g.updP95 = +sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))].toFixed(2);
    }
    // Kullanıcının izni olmadan grafik kalitesini çözünürlüğü değiştirme YASAK.
    // Otomatik çözünürlük düşürme / dinamik render scale KULLANILMAZ.
    // Ölçüm yalnızca raporlama ve performans paneli için tutulur; hiçbir ayar değiştirilmez.
    g.lastAvg = avg;
  }
  g.perfT += dt;
  if (g.perfOn && g.perfT > 0.4) {
    g.perfT = 0;
    const inf = g.renderer.info, mem = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    g.perfText = `${Math.round(1000 / Math.max(1, g.lastAvg || 16))} FPS · ${(g.lastAvg || 0).toFixed(1)} ms | çizim ${inf.render.calls} · üçgen ${(inf.render.triangles / 1000).toFixed(0)}k | geo ${inf.memory.geometries} · doku ${inf.memory.textures} | ${mem ? `JS ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB | ` : ''}NPC ${g.peds.length} · araç ${g.cars.length} | ölçek ${g.gfx.scale.toFixed(2)} ${g.gfx.preset}`;
  }
}
