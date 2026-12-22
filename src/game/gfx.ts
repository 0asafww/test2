// Grafik ayarları: kalite ön ayarları, uygulama ve uyarlanabilir kalite.
// Game.ts'den çıkarıldı; Game metotları buradaki işlevlere ince sarmalayıcıyla devreder.
import * as THREE from 'three';
import type { Game } from './Game';
import { readSave } from './save';
import { emitHud, OUTFITS } from './hudstate';
import { SAVE_KEY, GFX_KEY } from './save';
import { FXU } from './shaderfx';

import { GFX_PRESETS, GFX_VER, TEX, type Gfx } from './gfxpresets';
export { GFX_PRESETS, type Gfx, type QualityPreset } from './gfxpresets';

export function loadGfx(g: Game) {
  try {
    const raw = localStorage.getItem(GFX_KEY);
    if (raw) { const s = JSON.parse(raw); if (s && s.preset) { delete s.auto; const base = s.preset in GFX_PRESETS ? GFX_PRESETS[s.preset as 'lowest' | 'low' | 'medium' | 'high'] : GFX_PRESETS.high; g.gfx = { ...g.gfx, ...base, ...(s.gv === GFX_VER ? s : { preset: s.preset }), gv: GFX_VER }; if (!g.gfx.tex) g.gfx.tex = 512; if (typeof g.gfx.ao !== 'boolean') g.gfx.ao = false; if (typeof g.gfx.ssr !== 'boolean') g.gfx.ssr = false; if (typeof g.gfx.clouds !== 'boolean') g.gfx.clouds = false; if (typeof g.gfx.godrays !== 'boolean') g.gfx.godrays = false; if (typeof g.gfx.wind !== 'boolean') g.gfx.wind = false; if (typeof g.gfx.waterQ !== 'number') g.gfx.waterQ = 0; } applyGfx(g); g.saveExists = !!readSave(SAVE_KEY, OUTFITS.length); return; }
    g.saveExists = !!readSave(SAVE_KEY, OUTFITS.length);
  } catch { /* */ }
  // ilk açılış: donanım tahmini
  let preset: 'lowest' | 'low' | 'medium' | 'high' = 'high';
  try {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const mem = nav.deviceMemory ?? 8, cores = navigator.hardwareConcurrency || 4;
    const gl = g.renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) : '';
    const weakGpu = /Intel|HD Graphics|UHD|Mali|Adreno|PowerVR|SwiftShader|llvmpipe|Basic Render/i.test(gpu);
    if (/SwiftShader|llvmpipe|Basic Render/i.test(gpu) || mem <= 4 || cores <= 2 || g.isTouch) preset = 'lowest';
    else if (weakGpu || mem <= 8 || cores <= 4) preset = 'low';
  } catch { /* */ }
  setPreset(g, preset);
}
export function setPreset(g: Game, p: 'lowest' | 'low' | 'medium' | 'high') {
  const pr = GFX_PRESETS[p];
  g.gfx = { ...g.gfx, ...pr, preset: p, gv: GFX_VER };
  applyGfx(g); saveGfx(g); emitHud(g, true);
}
export function setGfx(g: Game, part: Partial<Gfx>) {
  g.gfx = { ...g.gfx, ...part, preset: 'custom' };
  applyGfx(g); saveGfx(g); emitHud(g, true);
}
export function saveGfx(g: Game) { try { localStorage.setItem(GFX_KEY, JSON.stringify(g.gfx)); } catch { /* */ } }
export function applyGfx(g: Game) {
  const gf = g.gfx, w = window.innerWidth, h = window.innerHeight;
  g.fx.density = gf.preset === 'lowest' ? 0.45 : gf.preset === 'low' ? 0.7 : 1;
  FXU.uFx.value = gf.preset === 'high' ? 2 : gf.preset === 'medium' ? 1 : 0;
  g.renderer.shadowMap.autoUpdate = false;
  g.renderer.shadowMap.needsUpdate = true;
  // Sade mod (composer kapalı) doğrudan ekrana çizer; composer kullanılmayacaksa hedefleri hiç kurma.
  const useComposer = gf.preset !== 'lowest';
  g.useComposer = useComposer;
  const pr = (g.isTouch ? 1 : Math.min(window.devicePixelRatio || 1, gf.dpr)) * gf.scale;
  // Yalnız gerçekten değişen boyut/oran için render hedeflerini yeniden kur (ucuz yol: sık çağrılar atlanır)
  if (pr !== g.lastPr || w !== g.lastW || h !== g.lastH) {
    g.lastPr = pr; g.lastW = w; g.lastH = h;
    g.renderer.setPixelRatio(pr); g.renderer.setSize(w, h, false);
    // Post-process kapalıysa (telefon/iOS) hedefleri HİÇ yeniden kurma: dönüşte
    // HalfFloat/MSAA hedeflerini söküp takmak iOS'ta GPU bağlamını öldürüyordu (çökme).
    if (g.composerOk && useComposer) {
      try { g.composer!.setPixelRatio(pr); g.composer!.setSize(w, h); }
      catch (e) { console.warn('[gfx] composer boyutlandıramadı, sade moda geçildi', e); g.composerOk = false; }
      const ppw = Math.max(1, Math.round(w * pr)), pph = Math.max(1, Math.round(h * pr));
      try { g.gtao?.setSize(ppw, pph); g.ssr?.setSize(ppw, pph); g.fxaa?.setSize(ppw, pph); } catch { /* */ }
    }
  }
  if (g.composerOk && g.composer) for (const rt of [g.composer.renderTarget1, g.composer.renderTarget2]) if (rt.samples !== gf.msaa) { try { rt.samples = gf.msaa; rt.dispose(); } catch { g.composerOk = false; break; } }
  // Composer'ın gerçek piksel boyutu: tembel kurulan geçişler bununla boyutlanır.
  const pw = Math.max(1, Math.round(w * pr)), ph = Math.max(1, Math.round(h * pr));
  g.composerSize.w = pw; g.composerSize.h = ph;
  // Grade shader'ına gerçek piksel boyutu: textureSize yerine uniform.
  if (g.grade) (g.grade.uniforms.uPx.value as THREE.Vector2).set(1 / pw, 1 / ph);
  // Kullanıcı sonradan AO/SSR/godrays/FXAA açarsa geçişler burada (tembel) kurulur.
  g.ensurePasses();
  // Efekt geçişleri yalnız composer gerçekten kullanılacaksa açılır (sade modda boşuna geçiş yok).
  const ppOn = g.composerOk && g.useComposer;
  if (g.bloom) g.bloom.enabled = gf.bloom && ppOn;
  if (g.smaa) g.smaa.enabled = gf.smaa && ppOn;
  if (g.gtao) g.gtao.enabled = !!gf.ao && ppOn;
  if (g.ssr) g.ssr.enabled = !!gf.ssr && ppOn;
  if (g.godraysPass) { g.godraysPass.enabled = !!gf.godrays && ppOn; g.godraysPass.setSize(pw, ph); }
  // FXAA: yalnız SMAA kapalıyken ve kenar yumuşatma hiç yoksa anlamlıdır.
  if (g.fxaa) g.fxaa.enabled = !gf.smaa && gf.msaa === 0 && ppOn;
  // Gölge yumuşaklığı: Orta PCF, Yüksek PCFSoft.
  const prevType = g.renderer.shadowMap.type;
  g.renderer.shadowMap.type = THREE.PCFShadowMap;
  if (g.grade) g.grade.uniforms.lite.value = (gf.preset === 'low' || gf.preset === 'lowest') ? 1 : 0;
  const sun = g.world.sun;
  if (g.csm) for (const l of g.csm.lights) { l.castShadow = false; l.visible = false; }
  const prevCast = sun.castShadow;
  sun.castShadow = gf.shadows > 0;
  const ms = gf.shadows >= 3 ? 4096 : gf.shadows === 2 ? 2048 : 1024;
  const sizeChanged = sun.shadow.mapSize.x !== ms;
  if (sizeChanged) { sun.shadow.mapSize.set(ms, ms); sun.shadow.map?.dispose(); (sun.shadow as unknown as { map: unknown }).map = null; }
  if (prevCast !== sun.castShadow || sizeChanged || prevType !== g.renderer.shadowMap.type) {
    g.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      for (const mt of Array.isArray(m.material) ? m.material : [m.material]) if (mt) mt.needsUpdate = true;
    });
  }
  // Bina/yol görünürlüğü sisin içinde bitmeli: kesim (viewFar·lodK) sis bitiminden önce kalmalı.
  // TAVAN (640 m): yüksek preset'te dist 1100 iken bölge kesimi de 1100+ oluyordu — kamera
  // dönerken yarım şehir birden frustum'a girip kareyi kilitliyordu (dönüş takılması).
  // TELEFON: uzak bina LOD'u 0.75×viewFar'da kesilir + sis de orada biter — uzak şehir
  // geometrisi tamamen çizilmez (ağaçlar/binalar/arabalar/toplam FPS yükü düşer).
  const lodK = g.isTouch ? 0.75 : 1.05;
  { const far = Math.min(640, Math.max(300, gf.dist * 0.92)); g.world.viewFar = far; g.world.viewNear = far * 0.45; (g.scene.fog as THREE.Fog).far = Math.min(gf.dist, far * lodK); }
  g.world.setDetail(gf.detail, gf.trees);
  g.world.setClouds(!!gf.clouds);
  g.world.setWind(!!gf.wind);
  g.world.setWaterQ(gf.waterQ);
  // Doku kalitesi bütçesi: telefonda 512 ile SINIRLI (1024 = iOS'ta doku bozulması/bellek
  // baskısı). Yeni değer bir SONRAKİ açılışta uygulanır (dokular yüklemede küçültülür).
  TEX.max = Math.min(gf.tex, g.isTouch ? 512 : 1024);
  const cf = Math.max(gf.dist * 1.15, 700);
  if (g.camera.far !== cf) { g.camera.far = cf; g.camera.updateProjectionMatrix(); }
  g.hud.gfx = { preset: gf.preset, scale: Math.round(gf.scale * 100) / 100, shadows: gf.shadows, bloom: gf.bloom, tex: gf.tex, ao: !!gf.ao, ssr: !!gf.ssr, clouds: !!gf.clouds, godrays: !!gf.godrays, wind: !!gf.wind, waterQ: gf.waterQ };
}
export function perfTick(g: Game, dt: number) {
  g.ftAcc += dt; g.ftN++; g.perfWinT += dt;
  if (g.perfWinT >= 2) {
    const avg = (g.ftAcc / g.ftN) * 1000;
    g.ftAcc = 0; g.ftN = 0; g.perfWinT = 0;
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
    g.perfText = `${Math.round(1000 / Math.max(1, g.lastAvg || 16))} FPS · ${(g.lastAvg || 0).toFixed(1)} ms | çizim ${g.rCalls} · üçgen ${(g.rTris / 1000).toFixed(0)}k | geo ${inf.memory.geometries} · doku ${inf.memory.textures} | ${mem ? `JS ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB | ` : ''}NPC ${g.peds.length} · araç ${g.cars.length} | ölçek ${g.gfx.scale.toFixed(2)} ${g.gfx.preset}`;
  }
}
