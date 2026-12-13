// Mobil arayüz sondası: iPhone ölçüsü + dokunmatik emülasyonu (hasTouch) ile açar,
// menü/HUD/telefon görüntülerini ve HUD kutu çakışmalarını yazar.
// Kullanım: node qa/mobile.cjs http://127.0.0.1:4173 qa/mobile.json
// Rapor: her yön için HUD bloklarının (data-hud) ekran dikdörtgenleri ve kesişen çiftler.
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const base = process.argv[2] || 'http://127.0.0.1:4173';
const url = base + (base.includes('?') ? '&' : '?') + 'touch=1&mobileqa=1';
const out = process.argv[3] || 'qa/mobile.json';
const KEYS = ['mission', 'toasts', 'objective', 'money', 'car', 'minimap', 'prompt', 'mini', 'subtitle'];

(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const shotDir = path.join(path.dirname(out), 'shots');
  fs.mkdirSync(shotDir, { recursive: true });
  const errors = [];
  const runs = [];

  const shot = async (pg, name) => {
    const data = await pg.evaluate(() => {
      const g = window.__game;
      try { g['composer'].render(); } catch { /* sade mod */ }
      return g.renderer.domElement.toDataURL('image/png');
    });
    fs.writeFileSync(path.join(shotDir, name + '.png'), Buffer.from(data.split(',')[1], 'base64'));
  };

  for (const [name, width, height] of [['portrait', 390, 844], ['landscape', 844, 390]]) {
    const ctx = await b.newContext({ viewport: { width, height }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const pg = await ctx.newPage();
    pg.on('pageerror', (e) => errors.push(name + ' pageerror: ' + e.message));
    pg.on('console', (m) => { if (m.type() === 'error') errors.push(name + ' console: ' + m.text().slice(0, 180)); });
    await pg.goto(url, { waitUntil: 'load' });
    await pg.waitForFunction(() => !!window.__game, null, { timeout: 90000 });
    await pg.waitForTimeout(4000);
    await shot(pg, 'm_' + name + '_menu');

    // HUD'u oynanış durumuna al (diyalog/kamera kilidi ve sinematik mod kapalı).
    const hud = await pg.evaluate(async (keys) => {
      const g = window.__game;
      localStorage.clear();
      g.beginStory();
      g.dialog.active = false; g.dialog.blocking = false; g.banner = null;
      g['mActive'] = false; g['mDelay'] = 1e9;
      g.paused = false; g.hud.mode = 'playing'; g.ctxLost = false;
      // İlk oyun kullanım kartı ölçümü bozmasın: kapat (kartın kendi testi yok).
      const tut = document.querySelector('[data-hud="tutorial"] button');
      if (tut) tut.click();
      g['emitHud'](true);
      await new Promise((r) => setTimeout(r, 700));
      const rect = (k) => {
        const el = document.querySelector('[data-hud="' + k + '"]');
        if (!el) return null;
        const r = el.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) return null;
        return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) };
      };
      const rects = {};
      for (const k of keys) rects[k] = rect(k);
      const hit = (a, b2) => !!a && !!b2 && a.x < b2.x + b2.w && b2.x < a.x + a.w && a.y < b2.y + b2.h && b2.y < a.y + a.h;
      const overlaps = [];
      for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) if (hit(rects[keys[i]], rects[keys[j]])) overlaps.push(keys[i] + '/' + keys[j]);
      const screen = { w: innerWidth, h: innerHeight };
      const outside = keys.filter((k) => rects[k] && (rects[k].x < -2 || rects[k].y < -2 || rects[k].x + rects[k].w > screen.w + 2 || rects[k].y + rects[k].h > screen.h + 2));
      return {
        screen, rects, overlaps, outside,
        touch: !!g.isTouch,
        buttons: document.querySelectorAll('#tc [data-a]').length,
        visibleButtons: Array.from(document.querySelectorAll('#tc [data-a]')).filter((el) => el.getBoundingClientRect().width > 0 && el.style.display !== 'none').length,
        phoneBadge: g.phoneMsgs.length - g.phoneSeen,
      };
    }, KEYS);
    await shot(pg, 'm_' + name + '_hud');

    // Telefonu aç: dokunmatik buton yerine oyun API'si (başsız ortamda dokunma güvenilmez).
    const phone = await pg.evaluate(async () => {
      const g = window.__game;
      g.paused = false; g.hud.mode = 'playing';
      g.togglePhone(true);
      await new Promise((r) => setTimeout(r, 500));
      const d = document.querySelector('[role="dialog"]');
      const r = d ? d.getBoundingClientRect() : null;
      return {
        open: !!g.phoneOpen,
        card: r ? { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), y: Math.round(r.y) } : null,
        apps: document.querySelectorAll('[aria-label="Telefon"] button').length,
        unread: g.phoneMsgs.length - g.phoneSeen,
      };
    });
    await shot(pg, 'm_' + name + '_phone');

    runs.push({ name, viewport: { width, height }, hud, phone });
    await ctx.close();
  }

  const report = {
    when: new Date().toISOString(),
    note: 'Dokunmatik emülasyon (hasTouch, 390x844 ve 844x390). `overlaps` HUD bloklarının kesişimidir; `outside` ekran dışına taşanları listeler.',
    runs,
    errors: errors.slice(0, 20),
  };
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(runs.map((r) => ({
    yon: r.name, ekran: r.hud.screen, cakisma: r.hud.overlaps, tasan: r.hud.outside,
    buton: r.hud.visibleButtons + '/' + r.hud.buttons, telefon: r.phone.open, kart: r.phone.card,
  })), null, 2));
  await b.close();
  // Bilinçli olarak hata kodu YOK: bu bir ölçüm; çakışma listesi rapora yazılır.
})().catch((e) => { console.error(e); process.exit(1); });
