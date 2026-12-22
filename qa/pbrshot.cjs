const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const out = process.argv[2] || 'qa/shots';
  fs.mkdirSync(out, { recursive: true });
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
  const pg = await ctx.newPage();
  const errs = [];
  pg.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  pg.on('console', (m) => { if (m.type() === 'error' || /shader|GL_|WebGL/i.test(m.text())) errs.push(m.type() + ': ' + m.text().slice(0, 400)); });
  const t0 = Date.now();
  await pg.goto('http://127.0.0.1:4173', { waitUntil: 'load' });
  await pg.waitForFunction(() => !!window.__game, null, { timeout: 120000 });
  const bootMs = Date.now() - t0;
  await pg.waitForTimeout(4000);
  await pg.evaluate(() => {
    const g = window.__game;
    localStorage.clear();
    g.beginStory();
    g.dialog.active = false; g.dialog.blocking = false;
    g['mActive'] = false; g['mDelay'] = 1e9;
    g.paused = false; g.hud.mode = 'playing'; g.ctxLost = false;
    g.setGfx({ scale: 1, shadows: 2, bloom: false, ao: false, ssr: false, godrays: false, auto: false });
    g.hour = 15.5; g.world.setHour(g.hour); g.world.updateEnv(true);
    g.teleportPlayer(-6, -30, 0);
    g.camYaw = 0; g.camPitch = -0.05;
  });
  await pg.waitForTimeout(3000);
  const shot = async (name, src) => {
    const data = await pg.evaluate((s) => {
      const g = window.__game;
      const cam = g.camera;
      if (s) {
        const setup = new Function('g', 'cam', s);
        setup(g, cam);
        g['world'].update(0.016, 12, cam, g['worldTarget']);
        g['csm']?.update();
      }
      g['composer']?.render();
      return g.renderer.domElement.toDataURL('image/png');
    }, src || '');
    fs.writeFileSync(path.join(out, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
  };
  await shot('pbr-street', 'g.pl.model.group.visible = false;');
  await shot('pbr-car', `
    g.pl.model.group.visible = false;
    g.hour = 15.5; g.world.setHour(g.hour); g.world.updateEnv(true);
    const c = g.spawnCar('sedan', 0xd8342c, g.pl.x + 2, g.pl.z - 14, 0.6, 'none', 'idle', true);
    if (c) {
      let tris = 0, meshes = 0; const mats = new Set();
      c.model.group.traverse((o) => { if (o.isMesh && o.visible) { meshes++; const geo = o.geometry; tris += (geo.index ? geo.index.count : geo.attributes.position.count) / 3; mats.add(o.material && o.material.name); } });
      cam.position.set(c.x + 4.0, c.y + 1.45, c.z + 4.0); cam.lookAt(c.x, c.y + 0.75, c.z); cam.fov = 38; cam.updateProjectionMatrix();
      window.__cpos = { x: c.x, y: c.y, z: c.z, type: c.type, tris: Math.round(tris), meshes, mats: [...mats] };
    }
  `);
  await shot('pbr-house', `
    g.pl.model.group.visible = false;
    const hs = g.houses && g.houses['signs'];
    if (hs && hs.length) {
      const m = hs[0].mesh; const v = m.getWorldPosition(cam.position.clone());
      cam.position.set(v.x + 11, v.y + 7, v.z + 15); cam.lookAt(v.x, v.y + 1.2, v.z); cam.fov = 52; cam.updateProjectionMatrix();
    }
  `);
  const info = await pg.evaluate(() => {
    const g = window.__game, i = g.renderer.info;
    return { car: window.__cpos, calls: i.render.calls, tris: i.render.triangles, tex: i.memory.textures, geo: i.memory.geometries, env: !!g.scene.environment, envInt: g.scene.environmentIntensity };
  });
  console.log(JSON.stringify({ bootMs, info, errs: errs.slice(0, 12) }, null, 1));
  await b.close();
})();
