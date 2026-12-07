// Çizim/CPU ölçüm sondası: yayınlanan dist'i HTTP üzerinden açar, ölçümleri JSON yazar.
// SwiftShader'da ağır sahnede ekran görüntüsü pahalı: ölçümler ön ayarlarla, görüntüler
// düşük ölçek + bloom/gölge kapalıyken canvas'tan alınır.
// Kullanım: node qa/perf.cjs http://127.0.0.1:4173 qa/latest.json
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const url = process.argv[2] || 'http://127.0.0.1:4173';
const out = process.argv[3] || 'qa/latest.json';

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 640, height: 360 } });
  const pg = await ctx.newPage();
  const errs = [];
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); });

  const t0 = Date.now();
  await pg.goto(url, { waitUntil: 'load' });
  await pg.waitForFunction(() => !!window.__game, null, { timeout: 90000 });
  const bootMs = Date.now() - t0;
  await pg.waitForTimeout(5000);

  await pg.evaluate(() => {
    const g = window.__game;
    localStorage.clear();
    g.beginStory();
    g.dialog.active = false;
    g.banner = null;
    g.gfx.auto = false;
    g.teleportPlayer(-6, -30, 0);
  });
  await pg.waitForTimeout(1200);

  const read = () => pg.evaluate(() => {
    const g = window.__game, i = g.renderer.info.render;
    let meshes = 0, skinned = 0, instanced = 0;
    g.scene.traverse((o) => {
      if (o.isInstancedMesh) instanced++;
      if (!o.isMesh && !o.isInstancedMesh) return;
      meshes++;
      if (o.isSkinnedMesh) skinned++;
    });
    return {
      calls: i.calls, trisK: Math.round(i.triangles / 1000), meshes, instanced, skinned,
      npc: g.peds.length, cars: g.cars.length,
      updateP95: g['updP95'] ?? null,
      sound: g.audio.stats ? g.audio.stats() : null,
      perf: g.perfText,
    };
  });

  const shotDir = path.join(path.dirname(out), 'shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const shot = async (name) => {
    const data = await pg.evaluate(() => {
      const g = window.__game;
      g['composer'].render();
      return g.renderer.domElement.toDataURL('image/png');
    });
    fs.writeFileSync(path.join(shotDir, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
  };

  const R = { bootMs, profiles: {}, errors: [] };

  // Ölçümler ucuz tabandan başlar: SwiftShader'da ağır ön ayar dakikalar sürüyor.
  const cheap = () => pg.evaluate(() => {
    const g = window.__game;
    g.setGfx({ scale: 0.5, bloom: false, shadows: 0, msaa: 0, auto: false });
  });
  await cheap();
  await pg.waitForTimeout(1500);
  R.cheap = await read();

  // Gölge geçişinin maliyeti: aynı ayarda gölge 0 → 2
  await pg.evaluate(() => { const g = window.__game; g.setGfx({ shadows: 2 }); });
  await pg.waitForTimeout(1800);
  R.cheapShadows = await read();
  await cheap();
  await pg.waitForTimeout(1200);

  for (const preset of ['low', 'medium']) {
    await pg.evaluate((p) => { const g = window.__game; g.setPreset(p); g.gfx.auto = false; }, preset);
    await pg.waitForTimeout(1800);
    R.profiles[preset] = await read();
  }

  // Görüntüler: ucuz kip (küçük ölçek, bloom/gölge kapalı)
  await pg.evaluate(() => {
    const g = window.__game;
    g.setPreset('low');
    g.setGfx({ scale: 0.5, bloom: false, shadows: 0, msaa: 0, auto: false });
    g.hour = 17.2; g.world.setHour(g.hour); g.world.updateEnv(true);
  });
  await pg.waitForTimeout(1500);
  await shot('day');

  await pg.evaluate(() => { const g = window.__game; g.hour = 22.5; g.world.setHour(g.hour); g.world.updateEnv(true); });
  await pg.waitForTimeout(1500);
  await shot('night');

  await pg.evaluate(() => { const g = window.__game; g.venues.enter('home'); });
  await pg.waitForTimeout(1200);
  await shot('home');
  R.indoor = await read();

  R.errors = errs.slice(0, 10);
  fs.writeFileSync(out, JSON.stringify(R, null, 1));
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})().catch((e) => { console.error('PERF FAIL', e); process.exit(1); });
