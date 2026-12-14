import { useEffect, useRef, useState } from 'react';
import { Game } from './game/Game';
import { loadGlbAssets } from './game/glbmodels';
import type { HudState } from './game/types';
import { Hud, Menu, Pause, Shop, Tutorial } from './Hud';
import { FullscreenButton } from './FullscreenButton';
import { Phone } from './Phone';
import { MapView } from './MapView';
import { Housing } from './Housing';
import { Icon } from './ui/icons';
import { safe } from './ui/kit';
import { VERSION } from './ui/format';

const TIPS = [
  'İpucu: araçta el freni SPACE (dokunmatikte ZIPLA).',
  'İpucu: telefon TEL, harita HRT — waypoint koyup yol tarifi al.',
  'İpucu: yaya rehberinden bir sakinin nerede olduğunu gör.',
  'İpucu: dükkânlarda zırh, mermi ve kıyafet alabilirsin.',
  'İpucu: gece yarısından sonra polis daha az sokakta.',
];

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const miniRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [error, setError] = useState('');
  const [pct, setPct] = useState(0);
  const [phase, setPhase] = useState<'modeller' | 'grafik' | 'hazır'>('modeller');
  const [preparing, setPreparing] = useState(true);
  const [prepNote, setPrepNote] = useState('');
  const [tip] = useState(() => TIPS[Math.floor(Math.random() * TIPS.length)]);
  const [glLost, setGlLost] = useState(false);
  const [glSlow, setGlSlow] = useState(false);
  // İlk oyunda bir kez gösterilen kısa kullanım kartı (bkz. Hud.Tutorial).
  const [tut, setTut] = useState(() => { try { return !localStorage.getItem('neoncoast_tutorial_v1'); } catch { return true; } });
  const doneTut = () => { try { localStorage.setItem('neoncoast_tutorial_v1', '1'); } catch { /* */ } setTut(false); };

  useEffect(() => {
    let game: Game | null = null;
    let dead = false;
    let wd = 0;
    // İlerleme tek çubukta ve tek yönde: modeller 0→70, grafik hazırlığı 70→100.
    const bump = (v: number) => { if (!dead) setPct((p) => Math.max(p, Math.min(100, v))); };
    const t = setTimeout(async () => {
      try {
        if (!canvasRef.current) { setError('Canvas bulunamadı.'); return; }
        await loadGlbAssets((d, total) => bump(total ? (d / total) * 70 : 0));
        if (dead) return;
        game = new Game(canvasRef.current, () => miniRef.current, setHud);
        gameRef.current = game;
        (window as unknown as { __game?: Game }).__game = game;
        // Shader'ları ve dokuları önceden hazırla. Hata veya zaman aşımı olsa bile
        // menü AÇILIR: hazırlık asla oyunu kilitlemez.
        setPhase('grafik'); setPrepNote('GRAFİK HAZIRLANIYOR'); bump(70);
        try { await game.prepare((p) => bump(70 + 30 * p)); }
        catch (e) { console.warn('[prepare] atlandı', e); }
        if (dead) return;
        bump(100); setPhase('hazır');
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

  // Grafik bağlamı kaybı: donmuş ekran yerine haber ver; toparlanmazsa yenileme sun.
  useEffect(() => {
    const c = canvasRef.current; if (!c) return;
    let slow = 0;
    const lost = () => { setGlLost(true); slow = window.setTimeout(() => setGlSlow(true), 9000); };
    const back = () => { setGlLost(false); setGlSlow(false); clearTimeout(slow); };
    c.addEventListener('webglcontextlost', lost);
    c.addEventListener('webglcontextrestored', back);
    return () => { clearTimeout(slow); c.removeEventListener('webglcontextlost', lost); c.removeEventListener('webglcontextrestored', back); };
  }, []);

  const mode = hud?.mode ?? 'loading';
  // Açılış perdesi hazırlık bitene kadar kalır: yarım hazır menü göstermeyiz.
  const loading = !hud || preparing;
  return (
    <div className="fixed inset-0 overflow-hidden bg-black">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />
      {hud && <Hud h={hud} miniRef={miniRef} />}
      {!loading && <FullscreenButton />}
      {hud && mode === 'playing' && tut && <Tutorial touch={hud.touch} onDone={doneTut} />}
      {hud && mode === 'playing' && <Phone h={hud} game={gameRef.current} />}
      {hud && mode === 'playing' && <MapView h={hud} game={gameRef.current} />}
      {hud && mode === 'playing' && hud.housing && <Housing h={hud} game={gameRef.current} />}
      {glLost && (
        <div className="pointer-events-none absolute left-1/2 z-[70] -translate-x-1/2 rounded-xl border border-amber-300/50 bg-black/80 px-4 py-2 text-center text-[13px] text-amber-200 backdrop-blur-sm"
          style={{ bottom: `calc(${safe('bottom', 16)} + 8px)` }} role="status" aria-live="polite">
          <div className="flex items-center justify-center gap-2"><Icon name="warn" size={15} /> Grafik bağlamı kayboldu — ilerleme kaydedildi, toparlanıyor…</div>
          {glSlow && (
            <button onClick={() => location.reload()} className="pointer-events-auto mt-1.5 rounded-full bg-amber-400/90 px-4 py-1.5 text-[12px] font-bold text-black">
              YENİDEN YÜKLE
            </button>
          )}
        </div>
      )}
      {loading && (
        <div className="absolute inset-0 z-50 flex flex-col items-center justify-center bg-ink px-6 text-white">
          <div className="animate-pulse text-5xl tracking-[0.3em] md:text-6xl" style={{ fontFamily: "'Bebas Neue', Impact, sans-serif" }}>NEON COAST</div>
          <div className="mt-3 flex items-center gap-2 text-[11px] tracking-[0.34em] text-pink-300 md:text-[12px]" role="status" aria-live="polite">
            {phase === 'modeller' ? 'ŞEHİR VE MODELLER YÜKLENİYOR' : phase === 'grafik' ? 'GRAFİK HAZIRLANIYOR' : 'HAZIR'}
            <span className="num">%{Math.round(pct)}</span>
          </div>
          <div className="mt-4 h-2.5 w-[min(78vw,320px)] overflow-hidden rounded-full border border-white/15 bg-white/10">
            <div className="h-full rounded-full bg-gradient-to-r from-neon to-neonsoft transition-all" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-4 max-w-sm text-center text-[12px] leading-snug text-white/55">{prepNote || tip}</div>
          {error && (
            <>
              <div className="mt-5 flex max-w-md items-start gap-2 rounded-xl border border-red-400/50 bg-red-500/10 px-3 py-2 text-center text-[13px] text-red-300">
                <Icon name="warn" size={16} className="mt-0.5 shrink-0" />
                <span>Açılış hatası: {error}</span>
              </div>
              <button onClick={() => location.reload()} className="mt-3 min-h-[44px] rounded-xl border border-pink-300/60 bg-pink-500/30 px-5 py-2 text-[13px] tracking-widest text-white active:scale-95">TEKRAR DENE</button>
            </>
          )}
          <div className="absolute bottom-4 left-0 right-0 text-center text-[10px] tracking-wider text-white/35">
            v{VERSION} · ses plinkfx · modeller Quaternius · Kenney (CC0 / CC-BY)
          </div>
        </div>
      )}
      {hud && mode === 'menu' && !preparing && (
        <Menu ready note={prepNote} game={gameRef.current} h={hud} hasSave={hud.hasSave}
          onStart={() => gameRef.current?.beginStory()} onContinue={() => gameRef.current?.continueGame()} />
      )}
      {hud && mode === 'paused' && hud.shop && (
        <Shop s={hud.shop} money={hud.money} onBuy={(i) => gameRef.current?.shopBuyIndex(i)} onClose={() => gameRef.current?.closeShop()} />
      )}
      {hud && mode === 'paused' && !hud.shop && (
        <Pause h={hud} game={gameRef.current} onResume={() => gameRef.current?.resume()} onMute={() => gameRef.current?.setMuted(!hud.muted)} />
      )}
    </div>
  );
}
