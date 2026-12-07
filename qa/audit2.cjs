const { chromium } = require('playwright'); const fs=require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  const pg = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  await pg.goto('file://' + process.argv[2]); await pg.waitForFunction(() => !!window.__game); await pg.waitForTimeout(6000);
  await pg.evaluate(() => { const g = window.__game; localStorage.clear(); g.beginStory(); g.dialog.active = false; g.banner = null; });
  await pg.waitForTimeout(1000);
  const R = {};
  R.sides = await pg.evaluate(() => {
    const g = window.__game, out = [];
    g['mActive'] = false; g['mDelay'] = 0;
    for (const id of ['courier', 'race', 'vigilante']) {
      g['mActive'] = false; g['mDelay'] = 0; g.side = null;
      g.startSide(id); const sd = g.side; const row = { id, active: !!sd, markers: [] };
      if (sd) { try { sd.m.steps[0].start?.(); const mk = sd.m.steps[0].markers?.() ?? []; for (const p of mk) row.markers.push({ x: Math.round(p[0]), z: Math.round(p[1]), blocked: g.col.nearBoxes(p[0], p[1], 2).some(bx => p[0] > bx.minX - 0.3 && p[0] < bx.maxX + 0.3 && p[1] > bx.minZ - 0.3 && p[1] < bx.maxZ + 0.3) }); } catch (e) { row.err = e.message; } }
      out.push(row); try { g.endSide(); } catch { /* */ } g.side = null;
    }
    return out;
  });
  R.shop = await pg.evaluate(() => {
    const g = window.__game, o = {};
    g.money = 5000; g.openShop('gun'); const r0 = g.pl.reserve[2], m0 = g.money;
    g.shopBuy('ammo2'); const m1 = g.money, r1 = g.pl.reserve[2]; g.shopBuy('ammo2'); const m2 = g.money;
    o.ammo = { price1: m0 - m1, price2: m1 - m2, reserveGain: r1 - r0 };
    g.money = 100; g.shopBuy('w4'); o.cannotAffordBlocked = g.money === 100 && !g.pl.owned[4];
    g.money = 6000; g.shopBuy('w4'); o.w4 = { owned: !!g.pl.owned[4], paid: 6000 - g.money }; g.closeShop(); g.money = 250; return o;
  });
  R.jump = await pg.evaluate(() => {
    const g = window.__game; g.teleportPlayer(7.8, -30, 0); for (let i = 0; i < 180; i++) g['update'](1 / 60);
    const base = g.pl.y; let up = 0, maxy = base, events = []; g.keys.clear();
    for (let i = 0; i < 3600; i++) { g['update'](1 / 60); if (g.pl.y > base + 0.15) { up++; if (events.length < 5) events.push({ f: i, y: +g.pl.y.toFixed(2), vy: +(g.pl.vy ?? 0).toFixed(2), x: +g.pl.x.toFixed(1), z: +g.pl.z.toFixed(1) }); } maxy = Math.max(maxy, g.pl.y); }
    // yürürken
    g.keys.add('KeyW'); let upW = 0, ev2 = []; const b2 = g.pl.y; for (let i = 0; i < 1800; i++) { g['update'](1 / 60); if (g.pl.y > b2 + 0.15) { upW++; if (ev2.length < 5) ev2.push({ f: i, y: +g.pl.y.toFixed(2), x: +g.pl.x.toFixed(1), z: +g.pl.z.toFixed(1) }); } } g.keys.delete('KeyW');
    return { idleAirFrames: up, idleMax: +(maxy - base).toFixed(2), idleEvents: events, walkAirFrames: upW, walkEvents: ev2 };
  });
  R.water = await pg.evaluate(() => { const g = window.__game, o = []; for (const [x, z] of [[-450, 0], [-500, 0], [-520, 100], [450, 0]]) { g.teleportPlayer(x, z, 0); for (let i = 0; i < 90; i++) g['update'](1 / 60); o.push({ x, z, swimming: !!g.swimming, y: +g.pl.y.toFixed(2), hp: g.pl.hp }); } return o; });
  // doku/geometri dökümü
  R.textures = await pg.evaluate(() => {
    const g = window.__game, seen = new Set(), bySrc = {}; let canv = 0, img = 0, other = 0;
    g.scene.traverse(o => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : []; for (const m of ms) for (const k of Object.keys(m)) { const t = m[k]; if (t && t.isTexture && !seen.has(t)) { seen.add(t); const s = t.source?.data; const kind = s instanceof HTMLCanvasElement ? 'canvas' : (s instanceof ImageBitmap ? 'bitmap' : s?.constructor?.name ?? 'none'); bySrc[kind] = (bySrc[kind] || 0) + 1; } } });
    const meshes = []; g.scene.traverse(o => { if (o.isMesh || o.isInstancedMesh) meshes.push(o); });
    const mats = new Set(); meshes.forEach(m => (Array.isArray(m.material) ? m.material : [m.material]).forEach(x => mats.add(x)));
    return { uniqueTexturesInScene: seen.size, bySrc, meshes: meshes.length, instanced: meshes.filter(m => m.isInstancedMesh).length, materials: mats.size, peds: g.peds.length, cars: g.cars.length, rendererTextures: g.renderer.info.memory.textures };
  });
  fs.writeFileSync(process.argv[3], JSON.stringify(R, null, 1)); console.log(JSON.stringify(R)); await b.close();
})();
