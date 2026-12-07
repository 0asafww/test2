// Faz 0.4 profil aracı: kategori bazlı çizim çağrısı/üçgen dökümü (render sırasında görünürlük kapatarak).
const { chromium } = require('playwright'); const fs = require('fs');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'] });
  const pg = await (await b.newContext({ viewport: { width: 960, height: 540 } })).newPage();
  await pg.goto('file://' + process.argv[2]); await pg.waitForFunction(() => !!window.__game); await pg.waitForTimeout(6000);
  await pg.evaluate(() => { const g = window.__game; localStorage.clear(); g.beginStory(); g.dialog.active = false; g.banner = null; });
  await pg.waitForTimeout(1000);
  const out = {};
  for (const preset of ['low', 'medium']) {
    out[preset] = {};
    for (const [name, [x, z]] of Object.entries({ sidewalk: [7.8, -30], plaza: [0, 4], coast: [300, 0] })) {
      const r = await pg.evaluate(async ([preset, x, z]) => {
        const g = window.__game; g.gfx.auto = false; g.setPreset(preset); g.teleportPlayer(x, z, 0);
        for (let i = 0; i < 90; i++) g["update"](1 / 60);
        const render = () => { g.renderer.info.reset(); g['composer'].render(); const i = g.renderer.info.render; return [i.calls, Math.round(i.triangles / 1000)]; };
        await new Promise(r => setTimeout(r, 800));
        const all = render();
        const hide = (objs) => { const old = objs.map(o => o.visible); objs.forEach(o => o.visible = false); const v = render(); objs.forEach((o, i) => o.visible = old[i]); return v; };
        const noPeds = hide(g.peds.map(p => p.model.group)), noCars = hide(g.cars.map(c => c.model.group));
        const world = g.scene.children.filter(o => !g.peds.some(p => p.model.group === o) && !g.cars.some(c => c.model.group === o));
        return { all, pedsCost: [all[0] - noPeds[0], all[1] - noPeds[1]], carsCost: [all[0] - noCars[0], all[1] - noCars[1]], nPeds: g.peds.length, nCars: g.cars.length, worldChildren: world.length };
      }, [preset, x, z]);
      out[preset][name] = r;
    }
  }
  fs.writeFileSync(process.argv[3], JSON.stringify(out, null, 1)); console.log(JSON.stringify(out)); await b.close();
})();
