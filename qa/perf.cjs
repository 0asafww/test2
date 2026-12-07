// Çizim/CPU ölçüm sondası: yayınlanan dist'i HTTP üzerinden açar, ölçümleri JSON yazar.
// SwiftShader'da ağır sahnede ekran görüntüsü pahalı: ölçümler ön ayarlarla, görüntüler
// düşük ölçek + bloom/gölge kapalıyken canvas'tan alınır.
// Kullanım: node qa/perf.cjs http://127.0.0.1:4173 qa/latest.json
// Üretilen görüntüler: day, night, snow, sea, car, ped (yakın), ped_full (tam boy), barber, home.
// `profiles.*.skin.reasons` iskelet birleştirmenin neden reddedildiğini sayar (merged 0 ise bak).
// `walk` dizisi: 12 sn yürüyüşte 0,5 s'de bir çağrı/üçgen/geometri/doku/bellek (sızıntı kontrolü).
// Son ölçüm hedefi: blok bazlı görünürlük (LOD kopyası yok) çağrı < 400, üçgen < 3M.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

  const url0 = process.argv[2] || 'http://127.0.0.1:4173';
  const url = url0 + (url0.includes('?') ? '&' : '?') + 'skinmerge=1';   // iskelet birleştirmeyi dene (bayraklı)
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
    // Görev/diyalog kamerayı sinematik moda alıyor; ölçüm ve görüntü için kapat.
    g['mActive'] = false; g['mDelay'] = 1e9; g.dialog.blocking = false;
    // Başsız ortamda pointer lock alınamıyor; oyun kendini duraklatıyor. Ölçüm için aç.
    g.paused = false; g.hud.mode = 'playing';
    // SwiftShader'da açılışta sahte bir bağlam kaybı olayı gelebiliyor; gerçek kayıp yoksa RAF'ı aç.
    g.ctxLost = false;
  });
  await pg.waitForTimeout(1200);

  const read = () => pg.evaluate(() => {
    const g = window.__game, i = g.renderer.info.render;
    // Pointer lock başsız ortamda alınamıyor; olay sonradan duraklatıyor. Ölçümden önce aç.
    if (g.paused) { g.paused = false; g.hud.mode = 'playing'; }
    if (g.ctxLost) g.ctxLost = false;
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
      // Sahnede ped başına kaç iskeletli mesh: birleştirme sonrası ~1, önce ~11.
      skinnedPerNpc: g.peds.length ? +(skinned / g.peds.length).toFixed(2) : 0,
      updateP95: g['updP95'] ?? null,
      skin: g.skinInfo ? g.skinInfo() : null,
      state: { paused: g.paused, mode: g.mode, ctxLost: !!g.ctxLost, updN: g['updN'], wins: (g['updWin'] || []).length },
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
  // Kamera kurulumu ve kare çizimi TEK evaluate'te: arada RAF geçerse updateCamera
  // kamerayı üçüncü şahıs konumuna geri çekiyor, yakın çekim uzak kalıyordu.
  const shotCam = async (name, setup) => {
    const data = await pg.evaluate((src) => {
      const g = window.__game;
      new Function('g', src)(g);
      g['composer'].render();
      return g.renderer.domElement.toDataURL('image/png');
    }, setup);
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

  // Ses sınırı: 12 eşzamanlı atış → kategori tavanı (8) aşılmamalı
  await pg.evaluate(() => {
    const g = window.__game;
    g.paused = false; g.hud.mode = 'playing';
    for (let i = 0; i < 12; i++) g.audio.gun(2, 1, { x: g.pl.x + (i % 4) * 0.6, y: g.pl.y + 1.4, z: g.pl.z + Math.floor(i / 4) * 0.6 });
  });
  await pg.waitForTimeout(250);
  R.soundStress = await pg.evaluate(() => window.__game.audio.stats());

  // Oyun mantığı maliyeti: RAF'tan bağımsız, sabit adımla 600 güncelleme
  R.updateBench = await pg.evaluate(() => {
    const g = window.__game;
    const t0 = performance.now();
    for (let i = 0; i < 600; i++) g['update'](1 / 60);
    return { msPerStep: +((performance.now() - t0) / 600).toFixed(3) };
  });

  // ---- 12 sn yürüyüş testi: HAREKET ederken çağrı/üçgen/geometri/bellek/kayıp.
  // Kullanıcının "hareket edince kasıyor/karanlık ekran" şikâyetinin ölçümü.
  await pg.evaluate(() => {
    const g = window.__game;
    g.teleportPlayer(-6, -30, 0);
    g.dialog.active = false; g.paused = false; g.hud.mode = 'playing';
    g.gfx.auto = true;
  });
  await pg.keyboard.down('KeyW');
  const walk = [];
  for (let i = 0; i < 24; i++) {
    await pg.waitForTimeout(500);
    walk.push(await pg.evaluate(() => {
      const g = window.__game, inf = g.renderer.info;
      if (g.paused) { g.paused = false; g.hud.mode = 'playing'; }
      const m = performance.memory;
      return {
        calls: inf.render.calls, trisK: Math.round(inf.render.triangles / 1000),
        geo: inf.memory.geometries, tex: inf.memory.textures,
        mb: m ? Math.round(m.usedJSHeapSize / 1048576) : -1,
        npc: g.peds.length, cars: g.cars.length, lost: g.ctxLost,
        ms: Math.round(g['lastAvg'] || 0), scale: +g.gfx.scale.toFixed(2), shadows: g.gfx.shadows,
      };
    }));
  }
  await pg.keyboard.up('KeyW');
  R.walk = walk;
  R.walkErrs = errs.slice(0, 10);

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

  // Kar: U döngüsünü beklemeden doğrudan kar durumuna geç
  await pg.evaluate(() => {
    const g = window.__game, w = g.weather;
    w.mode = 2; w.target = 1; w.k = 1;
    w['snowPlane'].visible = true;
    g.paused = false; g.hud.mode = 'playing';
  });
  await pg.waitForTimeout(1500);
  await shot('snow');

  // Deniz: kıyıdan batıya, güneş ışığı altında su
  await pg.evaluate(() => {
    const g = window.__game;
    g.weather.mode = 0; g.weather.target = 0; g.weather.k = 0;
    g.weather['snowPlane'].visible = false;
    g.teleportPlayer(-360, 20, -Math.PI / 2);
    g.camYaw = -Math.PI / 2; g.camPitch = -0.04;
    g.hour = 17.4; g.world.setHour(g.hour); g.world.updateEnv(true);
    g.dialog.active = false;
    g.paused = false; g.hud.mode = 'playing';
  });
  await pg.waitForTimeout(1500);
  await shot('sea');

  // Araba yakın çekim: boya/kenar ışığı
  await pg.evaluate(() => {
    const g = window.__game;
    const c = g.cars.find((q) => q.type === 'sedan') ?? g.cars[0];
    g.teleportPlayer(c.x + 2.4, c.z + 2.4, Math.atan2(-2.4, -2.4));
    g.camYaw = Math.atan2(-2.4, -2.4); g.camPitch = -0.08;
    g.dialog.active = false;
    g.paused = false; g.hud.mode = 'playing';
  });
  await pg.waitForTimeout(1200);
  await shot('car');

  // Uzak görüş: binalar sisin içinde kaybolmalı (ağaçlar kalıp evler yok olmasın)
  await shotCam('far', `
    const cam = g.camera;
    cam.position.set(0, 55, 250);
    cam.lookAt(0, 10, -260);
    cam.fov = 60; cam.updateProjectionMatrix();
  `);
  // Trafik ışığı: kırmızı/sarı/yeşil lambalardan yalnız biri yanmalı
  await shotCam('light', `
    const cam = g.camera;
    cam.position.set(14.5, 6.2, 15.5);
    cam.lookAt(11, 6.7, 11);
    cam.fov = 34; cam.updateProjectionMatrix();
  `);

  // Yaya yakın çekim: iskelet birleştirmeden sonra karakter bozulmadı mı (göz kontrolü).
  R.ped = await pg.evaluate(() => {
    const g = window.__game;
    const p = g.peds.find((q) => q.state !== 'dead' && q.kind === 'civ') ?? g.peds.find((q) => q.state !== 'dead');
    if (!p) return null;
    g.teleportPlayer(p.x, p.z + 2.2, Math.PI);
    g.pl.model.group.visible = false;             // oyuncu gövdesi kadrajı kapatmasın
    let skinned = 0, meshes = 0;
    p.model.group.traverse((o) => { if (o.isSkinnedMesh) skinned++; if (o.isMesh) meshes++; });
    window.__ped = p;
    return { kind: p.kind, state: p.state, skinnedInModel: skinned, meshesInModel: meshes, skin: g.skinInfo ? g.skinInfo() : null };
  });
  await shotCam('ped', `
    const p = window.__ped; if (!p) return;
    g.pl.model.group.visible = false;
    const cam = g.camera;
    cam.position.set(p.x + 0.55, p.y + 1.5, p.z + 1.8);
    cam.lookAt(p.x, p.y + 1.15, p.z);
    cam.fov = 40; cam.updateProjectionMatrix();
  `);
  // Tam boy: oranlar (dev kafa / kayıp kol) doğru mu.
  await shotCam('ped_full', `
    const p = window.__ped; if (!p) return;
    g.pl.model.group.visible = false;
    const cam = g.camera;
    cam.position.set(p.x + 0.9, p.y + 1.2, p.z + 3.0);
    cam.lookAt(p.x, p.y + 0.9, p.z);
    cam.fov = 40; cam.updateProjectionMatrix();
  `);
  await pg.evaluate(() => { const g = window.__game; g.pl.model.group.visible = true; });

  // Yeni iç mekan: berber (kamera doğrudan odanın içine)
  await pg.evaluate(() => {
    const g = window.__game;
    g.venues.enter('barber');
    const p = g.pl;
    g['camPos'].set(p.x, p.y + 1.8, p.z - 3.2);
    g.camera.position.copy(g['camPos']);
    g.paused = false; g.hud.mode = 'playing';
  });
  await pg.waitForTimeout(1200);
  await shot('barber');
  R.barber = await read();

  await pg.evaluate(() => {
    const g = window.__game;
    g.venues.enter('home');
    // Kamera 2 km uzağa yumuşak geçiş yapıyor; başsız ölçümde ışınla: doğrudan odanın içine koy.
    const p = g.pl;
    g['camPos'].set(p.x, p.y + 1.8, p.z - 3.2);
    g.camera.position.copy(g['camPos']);
    g.paused = false; g.hud.mode = 'playing';
  });
  await pg.waitForTimeout(1200);
  await pg.evaluate(() => { const g = window.__game; g.audio.gun(1, 1, { x: g.pl.x + 3, y: g.pl.y + 1.3, z: g.pl.z }); });
  await pg.waitForTimeout(200);
  await shot('home');
  R.indoor = await read();

  R.errors = errs.slice(0, 10);
  fs.writeFileSync(out, JSON.stringify(R, null, 1));
  console.log(JSON.stringify(R, null, 1));
  await b.close();
})().catch((e) => { console.error('PERF FAIL', e); process.exit(1); });
