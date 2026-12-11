import { useEffect, useRef, useState } from 'react';
import { Game } from './game/Game';
import { isTouchDevice } from './game/touch';
import { loadGlbAssets } from './game/glbmodels';
import type { HudState } from './game/types';
import { Hud, Menu, Pause, Shop } from './Hud';
import { Phone } from './Phone';
import { MapView } from './MapView';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [error, setError] = useState('');
  const [loadPct, setLoadPct] = useState(0);
  const [preparing, setPreparing] = useState(true);
  const [prepNote, setPrepNote] = useState('');

  useEffect(() => {
    let game: Game | null = null;
    let dead = false;
    let wd = 0;
    const t = setTimeout(async () => {
      try {
        if (!canvasRef.current) { setError('Canvas bulunamadı.'); return; }
        await loadGlbAssets((d, total) => { if (!dead) setLoadPct(total ? Math.round((d / total) * 100) : 0); });
        if (dead) return;
        game = new Game(canvasRef.current, () => miniRef.current, setHud);
        gameRef.current = game;
        (window as unknown as { __game?: Game }).__game = game;
        // Shader'ları ve dokuları önceden hazırla. Hata veya zaman aşımı olsa bile
        // menü AÇILIR: hazırlık asla oyunu kilitlemez.
        setPrepNote('GRAFİK HAZIRLANIYOR');
        try { await game.prepare((p) => { if (!dead) setLoadPct(100 * p); }); }
        catch (e) { console.warn('[prepare] atlandı', e); }
        if (dead) return;
        setPreparing(false);
        game.start();
        clearTimeout(wd);
      } catch (e) {
        console.error(e);
        if (!dead) setError(String((e as Error)?.message || e));
      }
    }, 60);
    // Bekçi: açılış takılırsa sonsuz karanlık ekran yerine bilgi + yeniden dene göster.
    // Grafik ön hazırlığı da bu süreye dahil: 150 sn.
    wd = window.setTimeout(() => { if (!dead) setError((p) => p || 'Açılış zaman aşımına uğradı (model indirme takılmış olabilir).'); }, 150000);
    return () => {
      dead = true;
      clearTimeout(t);
      clearTimeout(wd);
      game?.dispose();
      gameRef.current = null;
    };
  }, []);

  // Oyun kurulduktan sonra gerçek cihaz bilgisini kullan (emülasyonda ilk kare yanıltabilir).
  const touch = gameRef.current?.isTouch ?? isTouchDevice();
  const mode = hud?.mode ?? 'loading';
  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      {hud && (touch
        ? <div className="absolute left-0 top-0 hud-touch" style={{ transform: 'scale(0.58)', transformOrigin: '0 0', width: '172.4%', height: '172.4%', pointerEvents: 'none' }}><Hud h={hud} miniRef={miniRef} /></div>
        : <Hud h={hud} miniRef={miniRef} />)}
      {hud && hud.mini && mode === 'playing' && (
        <div className="pointer-events-none absolute bottom-28 left-1/2 z-30 w-[min(86vw,420px)] -translate-x-1/2 rounded-2xl bg-black/70 p-3 text-center text-white">
          <div className="text-sm tracking-widest text-pink-300">{hud.mini.title} · SKOR {hud.mini.score}</div>
          <div className="relative mx-auto my-2 h-4 w-full overflow-hidden rounded-full bg-white/15">
            <div className="absolute inset-y-0 bg-green-400/70" style={{ left: hud.mini.lo * 100 + '%', width: (hud.mini.hi - hud.mini.lo) * 100 + '%' }} />
            <div className="absolute inset-y-0 w-1.5 -translate-x-1/2 bg-white" style={{ left: hud.mini.meter * 100 + '%' }} />
          </div>
          <div className="text-xs opacity-80">{hud.mini.text} · [Esc] çık</div>
        </div>
      )}
      {hud && mode === 'playing' && <Phone h={hud} game={gameRef.current} />}
      {hud && mode === 'playing' && <MapView h={hud} game={gameRef.current} />}
      {!hud && (
        <>
          <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#0a0418] text-white">
            <div className="animate-pulse text-6xl tracking-[0.3em]" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif" }}>NEON COAST</div>
            <div className="mt-3 text-sm tracking-[0.4em] text-pink-300">ŞEHİR OLUŞTURULUYOR...{loadPct > 0 && loadPct < 100 ? ` %${Math.round(loadPct)}` : ''}</div>
            <div className="mt-4 h-2 w-64 overflow-hidden rounded-full bg-white/15">
              <div className="h-full bg-pink-400 transition-all" style={{ width: `${loadPct}%` }} />
            </div>
            {error && (
              <>
                <div className="mt-6 max-w-lg text-center text-red-400">Açılış hatası: {error}</div>
                <button onClick={() => location.reload()} className="mt-4 rounded border border-pink-300/60 bg-pink-500/30 px-5 py-2 text-sm tracking-widest text-white">TEKRAR DENE</button>
              </>
            )}
          </div>
        </>
      )}
      {hud && mode === 'menu' && <Menu ready={!preparing} note={prepNote} game={gameRef.current} h={hud} hasSave={hud.hasSave} onStart={() => gameRef.current?.beginStory()} onContinue={() => gameRef.current?.continueGame()} />}
      {hud && mode === 'paused' && hud.shop && (
        <Shop s={hud.shop} money={hud.money} onBuy={(i) => gameRef.current?.shopBuyIndex(i)} onClose={() => gameRef.current?.closeShop()} />
      )}
      {hud && mode === 'paused' && !hud.shop && (
        <Pause onResume={() => gameRef.current?.resume()} muted={hud.muted} onMute={() => gameRef.current?.setMuted(!hud.muted)} gfx={hud.gfx}
          onPreset={(p) => gameRef.current?.setPreset(p)} onAuto={() => gameRef.current?.setGfx({ auto: !hud.gfx.auto })}
          onScale={(v) => gameRef.current?.setGfx({ scale: v })} onShadows={(v) => gameRef.current?.setGfx({ shadows: v })}
          onBloom={() => gameRef.current?.setGfx({ bloom: !hud.gfx.bloom })} />
      )}
    </div>
  );
}
