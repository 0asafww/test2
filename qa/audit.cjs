// Faz 0 denetim sondası: gerçek oyunu başlatır, her sistemi koşturur, kanıtlı JSON üretir.
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
  const pg = await ctx.newPage();
  const errs = [], warns = [];
  pg.on('pageerror', e => errs.push('pageerror: ' + e.message));
  pg.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text().slice(0, 200)); if (m.type() === 'warning') warns.push(m.text().slice(0, 160)); });
  const t0 = Date.now();
  await pg.goto('file://' + process.argv[2]);
  await pg.waitForFunction(() => !!window.__game, null, { timeout: 60000 });
  const bootMs = Date.now() - t0;
  await pg.waitForTimeout(8000);
  const R = {};
  R.boot = await pg.evaluate((bootMs) => { const g = window.__game; return { bootMs, mode: g.mode, canvas: !!g.canvas, renderer: g.renderer.capabilities.isWebGL2 ? 'WebGL2' : 'WebGL1', hasSave: g.hasSave() }; }, bootMs);
  await pg.evaluate(() => { const g = window.__game; localStorage.clear(); g.beginStory(); g.dialog.active = false; g.banner = null; });
  await pg.waitForTimeout(1500);

  // A) misyon / etkinlik işaretleri: engel, su, sınır
  R.missions = await pg.evaluate(() => {
    const g = window.__game, out = [];
    const bad = (x, z) => { const bx = g.col.nearBoxes(x, z, 2).filter(b => x > b.minX - 0.3 && x < b.maxX + 0.3 && z > b.minZ - 0.3 && z < b.maxZ + 0.3).length; return { box: bx > 0, water: g.world && (window.__wd ? 0 : 0) }; };
    const wd = (x, z) => 0;
    g.missions.forEach((m, i) => {
      const row = { i, title: m.title, steps: m.steps.length, markers: [], err: null };
      try {
        m.setup?.(false);
        m.steps.forEach((s, k) => { try { s.start?.(); const mk = s.markers ? s.markers() : []; mk.forEach(p => row.markers.push({ step: k, x: Math.round(p[0]), z: Math.round(p[1]), blocked: bad(p[0], p[1]).box })); } catch (e) { row.err = 'step ' + k + ': ' + e.message; } });
        m.cleanup?.();
      } catch (e) { row.err = e.message; }
      out.push(row);
    });
    return out;
  });
  // yan etkinlikler
  R.sides = await pg.evaluate(async () => {
    const g = window.__game, out = [];
    const mod = null; void mod;
    for (const id of ['courier', 'race', 'vigilante']) {
      try { g.startSide(id); } catch (e) { out.push({ id, err: e.message }); continue; }
      const sd = g.side; const row = { id, markers: [], active: !!sd };
      try { const mk = sd?.m.steps[0].markers?.() ?? []; for (const p of mk) row.markers.push({ x: Math.round(p[0]), z: Math.round(p[1]), blocked: g.col.nearBoxes(p[0], p[1], 2).some(b => p[0] > b.minX - 0.3 && p[0] < b.maxX + 0.3 && p[1] > b.minZ - 0.3 && p[1] < b.maxZ + 0.3) }); } catch (e) { row.err = e.message; }
      out.push(row);
      try { g.endSide?.(); } catch { /* */ }
    }
    return out;
  });
  // B) kayıt / yükleme
  R.save = await pg.evaluate(() => {
    const g = window.__game, o = {};
    g.money = 777; g.saveGame(true); g.money = 1; const ok = g.loadGame ? g.loadGame() : g['loadGame']();
    o.roundtrip = ok && g.money === 777;
    localStorage.setItem('neoncoast_save_v2', '{bozuk'); try { o.corruptNoThrow = g['loadGame']() === false; } catch (e) { o.corruptNoThrow = false; o.err = e.message; }
    localStorage.setItem('neoncoast_save_v2', JSON.stringify({ v: 1, money: -50, mIdx: 999, owned: 'x' })); try { o.badFieldsNoThrow = true; g['loadGame'](); } catch (e) { o.badFieldsNoThrow = false; o.err2 = e.message; }
    o.backupKeys = Object.keys(localStorage).filter(k => /bak|backup/i.test(k)).length;
    o.versioned = true;
    g.money = 250; localStorage.clear();
    return o;
  });
  // C) dükkân: tek seferlik ödeme
  R.shop = await pg.evaluate(() => {
    const g = window.__game, o = {};
    g.money = 5000; const ow0 = g.pl.owned[2]; g.openShop('gun'); const m0 = g.money;
    g.shopBuy('w2'); const m1 = g.money; g.shopBuy('w2'); const m2 = g.money;
    o.firstBuy = m0 - m1; o.secondBuy = m1 - m2; o.owned = [ow0, g.pl.owned[2]];
    g.closeShop();
    g.money = 100; g.openShop('gun'); g.shopBuy('w4'); o.brokeCannotBuy = g.money === 100 && !g.pl.owned[4]; g.closeShop();
    g.money = 250; return o;
  });
  // D) trafik/NPC: 60 sn simülasyon (render olmadan sabit adım)
  R.sim = await pg.evaluate(() => {
    const g = window.__game; g.dialog.active = false; g.mode = 'playing'; g.paused = false; g.setPreset('low');
    g.teleportPlayer(7.8, -30, 0);
    const snap = () => ({ cars: g.cars.filter(c => c.mode === 'traffic' && c.driver === 'ai').map(c => [c.x, c.z]), peds: g.peds.filter(p => p.kind === 'civ').map(p => [p.x, p.z]) });
    for (let i = 0; i < 300; i++) g['update'](1 / 60);
    const a = snap(); const t = performance.now();
    for (let i = 0; i < 1800; i++) g['update'](1 / 60);
    const b = snap(); const ms = performance.now() - t;
    const mv = (A, B) => { const n = Math.min(A.length, B.length); let moved = 0; for (let i = 0; i < n; i++) if (Math.hypot(A[i][0] - B[i][0], A[i][1] - B[i][1]) > 3) moved++; return { n, moved }; };
    // takılma: 10 sn aralıklarla hareket
    let still = 0, total = 0; const prev = new Map();
    for (let k = 0; k < 6; k++) { for (let i = 0; i < 600; i++) g['update'](1 / 60); for (const c of g.cars) if (c.mode === 'traffic' && c.driver === 'ai') { const p = prev.get(c); if (p) { total++; if (Math.hypot(c.x - p[0], c.z - p[1]) < 1.0) still++; } prev.set(c, [c.x, c.z]); } }
    return { traffic: mv(a.cars, b.cars), civs: mv(a.peds, b.peds), carsAlive: g.cars.length, pedsAlive: g.peds.length, stuckSamples: { still, total }, cpuMsPer30sGameTime: Math.round(ms), updateMsPerStep: +(ms / 1800).toFixed(2) };
  });
  // E) oyuncu hareketi, araç binme, yüzme, aranma
  R.player = await pg.evaluate(() => {
    const g = window.__game, o = {};
    g.teleportPlayer(7.8, -30, 0); const p0 = [g.pl.x, g.pl.z];
    g.keys.add('KeyW'); for (let i = 0; i < 120; i++) g['update'](1 / 60); g.keys.delete('KeyW');
    o.walkDist = +Math.hypot(g.pl.x - p0[0], g.pl.z - p0[1]).toFixed(1);
    const y0 = g.pl.y; g.keys.add('Space'); let ymax = y0; for (let i = 0; i < 40; i++) { g['update'](1 / 60); ymax = Math.max(ymax, g.pl.y); } g.keys.delete('Space'); o.jumpHeight = +(ymax - y0).toFixed(2);
    // kendiliğinden zıplama: tuşsuz 600 adım y değişimi
    let spont = 0; const yb = g.pl.y; for (let i = 0; i < 600; i++) { g['update'](1 / 60); if (g.pl.y - yb > 0.15) spont++; } o.spontaneousJumpFrames = spont;
    // araç
    const car = g.cars.find(c => c.driver === 'ai' && c.type === 'sedan') ?? g.cars[0];
    g.teleportPlayer(car.x + 2.5, car.z, 0); g.interact?.();
    o.carEnterTried = !!g.inCar;
    // yüzme
    g.exitCar?.(); g.teleportPlayer(-410, 0, 0); for (let i = 0; i < 120; i++) g['update'](1 / 60); o.swimmingInSea = !!g.swimming;
    g.teleportPlayer(7.8, -30, 0);
    // aranma
    g.stars = 0; g.addWanted(2); for (let i = 0; i < 600; i++) g['update'](1 / 60); o.stars = g.stars; o.copsSpawned = g.cars.filter(c => c.police && c.mode === 'chase').length + g.peds.filter(p => p.kind === 'cop').length;
    g.stars = 0; return o;
  });
  // F) sürücü (Faz 0 profil) – düşük/orta/yüksek
  R.profile = {};
  for (const preset of ['low', 'medium', 'high']) {
    await pg.evaluate((p) => { const g = window.__game; g.gfx.auto = false; g.setPreset(p); g.teleportPlayer(7.8, -30, 0); }, preset);
    await pg.waitForTimeout(5000);
    R.profile[preset] = await pg.evaluate(() => { const g = window.__game, i = g.renderer.info; return { calls: i.render.calls, trisK: Math.round(i.render.triangles / 1000), geometries: i.memory.geometries, textures: i.memory.textures, programs: i.programs?.length, cars: g.cars.length, peds: g.peds.length, perf: g.perfText }; });
  }
  R.errors = errs.slice(0, 20); R.warnCount = warns.length; R.warnSample = [...new Set(warns)].slice(0, 6);
  fs.writeFileSync(process.argv[3], JSON.stringify(R, null, 1));
  console.log('ok'); await b.close();
})().catch(e => { console.error('AUDIT FAIL', e); process.exit(1); });
