const { chromium } = require('playwright'); const fs=require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  const pg = await (await b.newContext({ viewport: { width: 800, height: 450 } })).newPage();
  await pg.goto('file://' + process.argv[2]); await pg.waitForFunction(() => !!window.__game); await pg.waitForTimeout(5000);
  await pg.evaluate(() => { const g = window.__game; localStorage.clear(); g.beginStory(); g.dialog.active = false; g.banner = null; });
  await pg.waitForTimeout(800);
  const R = await pg.evaluate(() => {
    const g = window.__game, out = { bumps: [], routes: 0 }; g.dialog.active = false;
    const P = 84.667;
    const dirs = [['KeyW'], ['KeyD'], ['KeyS'], ['KeyA'], ['KeyW', 'KeyD'], ['KeyS', 'KeyA']];
    for (let sx = -200; sx <= 200; sx += 200) for (let sz = -200; sz <= 200; sz += 200) for (const d of dirs) {
      g.teleportPlayer(sx, sz, 0); for (let i = 0; i < 20; i++) g['update'](1 / 60);
      d.forEach(k => g.keys.add(k)); out.routes++; let prevY = g.pl.y, air = 0, maxUp = 0;
      for (let i = 0; i < 240; i++) { g["update"](1 / 60); const dy = g.pl.y - prevY; prevY = g.pl.y; if (dy > maxUp) maxUp = dy; if (g.pl.vy > 0.5) air++; }
      d.forEach(k => g.keys.delete(k));
      if (air > 0 || maxUp > 0.12) out.bumps.push({ sx, sz, d: d.join('+'), air, maxUp: +maxUp.toFixed(2), x: +g.pl.x.toFixed(0), z: +g.pl.z.toFixed(0) });
    }
    return out;
  });
  console.log(JSON.stringify({ routes: R.routes, n: R.bumps.length, first: R.bumps.slice(0, 12) })); await b.close();
})();
