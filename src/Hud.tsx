import { useEffect, useRef, useState, type RefObject } from 'react';
import type { HudState, ToastKind } from './game/types';
import menuBg from './assets/menu_bg.jpg';
import { SettingsPanel } from './Settings';
import { GfxPanel } from './ui/GfxPanel';
import { Icon, type IconName } from './ui/icons';
import { Action, Chip, FONT, BODY, Meter, Panel, safe, ToggleRow } from './ui/kit';
import { VERSION, dist as fmtDist, eta as fmtEta, money as fmtMoney } from './ui/format';

const SPEAKER_COLORS: Record<string, string> = { Kerem: '#38e8ff', Lale: '#ff6fb5', Diego: '#ffa43a' };

/** Bildirim türü: renk + ikon (eskiden hepsi aynı gri kutuydu). */
const TOAST: Record<ToastKind, { icon: IconName; cls: string }> = {
  info: { icon: 'info', cls: 'border-white/20 bg-black/65 text-white' },
  money: { icon: 'coin', cls: 'border-mint/50 bg-[#052018]/90 text-mint' },
  danger: { icon: 'warn', cls: 'border-red-400/60 bg-[#28060f]/90 text-red-300' },
  mission: { icon: 'flag', cls: 'border-amber-300/50 bg-[#241a05]/90 text-amber-200' },
};

const KEY_ROWS: [string, string][] = [
  ['W A S D', 'Yürü / Sür'], ['FARE', 'Kamera'], ['SOL TIK', 'Ateş et'], ['SAĞ TIK', 'Nişan al'],
  ['SHIFT', 'Koş'], ['SPACE', 'Zıpla / El freni'], ['F', 'Araca bin / Etkileş'], ['R', 'Şarjör değiştir'],
  ['1 – 5 / TEKERLEK', 'Silah seç'], ['Q', 'Radyo istasyonu'], ['H', 'Korna'], ['V', 'Araç kamerası'],
  ['T', 'Zamanı ileri al'], ['U', 'Hava: açık / yağmur / kar'], ['M', 'Sesi kapat'], ['ENTER / E', 'Diyaloğu geç'],
  ['N', 'Harita'], ['P / ESC', 'Telefon · Duraklat'],
];
const TOUCH_ROWS: [string, string][] = [
  ['Sol taraf', 'Sürükle: yürü, sonuna kadar it: koş'],
  ['Sağ taraf', 'Sürükle: bak / nişan'],
  ['ATEŞ', 'Ateş et (basılı tut: seri)'],
  ['NİŞAN', 'Nişan al (aç / kapa)'],
  ['E · İN', 'Etkileşim, araca bin / in'],
  ['ZIPLA', 'Zıpla · araçta el freni'],
  ['KOŞ', 'Koş'],
  ['GAZ / FREN', 'Araç: gaz ve fren'],
  ['Direksiyon', 'Araçta ekranın yarısını sağa-sola sürükle'],
  ['TEL · HRT', 'Telefon · harita'],
  ['II', 'Duraklat'],
];

export function Controls({ touch = false }: { touch?: boolean }) {
  const rows = touch ? TOUCH_ROWS : KEY_ROWS;
  return (
    <div className="grid grid-cols-1 gap-x-8 gap-y-1.5 text-[13px] sm:grid-cols-2" style={{ fontFamily: BODY }}>
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center gap-2">
          <span className="min-w-[74px] shrink-0 rounded border border-white/25 bg-white/10 px-2 py-0.5 text-center text-[11px] font-bold tracking-wider text-white">{k}</span>
          <span className="text-white/80">{v}</span>
        </div>
      ))}
    </div>
  );
}

type MenuId = 'continue' | 'new' | 'load' | 'settings';
const MENU_ICON: Record<MenuId, IconName> = { continue: 'play', new: 'star', load: 'upload', settings: 'gear' };

export function Menu({ onStart, onContinue, hasSave, ready, note, game, h }: {
  onStart: () => void; onContinue: () => void; hasSave: boolean; ready: boolean; note?: string; game: import('./game/Game').Game | null; h: HudState;
}) {
  const touch = !!h.touch;
  const [sel, setSel] = useState(0);
  const [panel, setPanel] = useState<null | 'settings'>(null);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const items: { id: MenuId; label: string; off?: boolean }[] = [
    { id: 'continue', label: 'DEVAM ET', off: !hasSave || !ready },
    { id: 'new', label: 'YENİ OYUN', off: !ready },
    { id: 'load', label: 'OYUNU YÜKLE' },
    { id: 'settings', label: 'AYARLAR' },
  ];
  const act = (it: { id: MenuId; off?: boolean }) => {
    if (it.off) return;
    if (it.id === 'continue') onContinue();
    else if (it.id === 'new') onStart();
    else if (it.id === 'load') fileRef.current?.click();
    else setPanel('settings');
  };
  useEffect(() => {
    const first = items.findIndex((i) => !i.off); if (items[sel]?.off && first >= 0) setSel(first);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSave, ready]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (panel) { if (e.code === 'Escape') setPanel(null); return; }
      const step = (d: number) => { let i = sel; for (let n = 0; n < items.length; n++) { i = (i + d + items.length) % items.length; if (!items[i].off) break; } setSel(i); };
      if (e.code === 'KeyW' || e.code === 'ArrowUp') { step(-1); e.preventDefault(); }
      else if (e.code === 'KeyS' || e.code === 'ArrowDown') { step(1); e.preventDefault(); }
      else if (e.code === 'Enter' || e.code === 'NumpadEnter') { act(items[sel]); e.preventDefault(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });
  const onFile = async (f?: File | null) => {
    if (!f) return;
    try {
      const ok = game?.importSave(await f.text());
      setMsg(ok ? 'Kayıt yüklendi. DEVAM ET ile başlayabilirsin.' : 'Geçersiz kayıt dosyası.');
    } catch { setMsg('Dosya okunamadı.'); }
    if (fileRef.current) fileRef.current.value = '';
  };
  const download = () => {
    const t = game?.exportSave(); if (!t) { setMsg('İndirilecek kayıt yok.'); return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([t], { type: 'application/json' }));
    a.download = 'neon_coast_kayit.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return (
    <div className="absolute inset-0 z-40 overflow-hidden bg-ink">
      <img src={menuBg} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: '68% 50%' }} draggable={false} />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(8,4,24,0.86) 0%, rgba(8,4,24,0.5) 40%, rgba(8,4,24,0) 64%), linear-gradient(0deg, rgba(8,4,24,0.75), rgba(8,4,24,0) 38%)' }} />
      <div className="absolute left-5" style={{ top: safe('top', 18) }}>
        <div className="text-4xl leading-none text-white md:text-6xl" style={{ fontFamily: FONT, letterSpacing: '0.06em', textShadow: '0 0 24px rgba(255,70,170,0.7)' }}>
          NEON <span className="text-neon">COAST</span>
        </div>
        <div className="mt-1 flex items-center gap-2 text-[10px] tracking-[0.32em] text-cyan-300 md:text-[12px]" style={{ fontFamily: BODY, fontWeight: 700 }}>
          <Icon name="waves" size={14} /> BÖLÜM I · GÜN BATIMI
        </div>
      </div>
      <nav className="absolute left-5 top-1/2 w-[min(84vw,340px)] -translate-y-[42%] rounded-2xl border border-white/10 bg-black/25 p-2 backdrop-blur-sm md:left-14 md:w-auto md:p-4" style={{ fontFamily: FONT }} aria-label="Ana menü">
        {items.map((it, i) => (
          <button key={it.id} disabled={it.off} onMouseEnter={() => !it.off && setSel(i)} onClick={() => { setSel(i); act(it); }}
            className="relative flex min-h-[48px] w-full items-center gap-2.5 rounded-xl px-3 py-1 text-left text-[26px] tracking-wide transition md:text-4xl"
            style={{ color: it.off ? 'rgba(255,255,255,0.3)' : '#fff', textShadow: '0 2px 8px rgba(0,0,0,0.7)', background: sel === i && !it.off ? 'rgba(255,255,255,0.10)' : 'transparent' }}>
            {sel === i && !it.off && <span className="absolute left-0 top-1/2 -translate-y-1/2 text-2xl text-neonsoft">›</span>}
            <Icon name={MENU_ICON[it.id]} size={20} className="ml-4 shrink-0 opacity-70" />
            <span style={{ borderBottom: sel === i && !it.off ? '2px solid #ffb35c' : '2px solid transparent', paddingBottom: 2 }}>{it.label}</span>
          </button>
        ))}
        {!ready && <div className="mt-1 pl-4 text-[13px] text-white/70" style={{ fontFamily: BODY }}>{note || 'Yükleniyor...'}</div>}
        {msg && <div className="mt-1 max-w-xs pl-4 text-[13px] text-amber-200" style={{ fontFamily: BODY }}>{msg}</div>}
        {touch && <div className="mt-2 pl-4 text-[11px] tracking-wider text-white/50" style={{ fontFamily: BODY }}>Dokunarak seç · kayıt yükleme dosya seçiciden</div>}
      </nav>
      <div className="absolute bottom-4 left-5 right-5 hidden items-center justify-between text-[11px] tracking-wider text-white/60 md:flex" style={{ fontFamily: BODY }}>
        <span className="flex items-center gap-4">
          <span className="flex items-center gap-1.5"><span className="rounded border border-white/50 px-1.5 text-[10px]">W/S</span>GEZİN</span>
          <span className="flex items-center gap-1.5"><span className="rounded border border-white/50 px-1.5 text-[10px]">ENTER</span>SEÇ</span>
          <span className="flex items-center gap-1.5"><span className="rounded border border-white/50 px-1.5 text-[10px]">ESC</span>GERİ</span>
        </span>
        <span>v{VERSION} · ERKEN ERİŞİM</span>
      </div>
      <div className="absolute bottom-3 right-5 text-[10px] tracking-wider text-white/45 md:hidden" style={{ fontFamily: BODY }}>v{VERSION} · ERKEN ERİŞİM</div>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      {panel === 'settings' && (
        <Panel title="AYARLAR" sub="Grafik, ses, kontroller, kayıt" icon="gear" onClose={() => setPanel(null)} width={640}>
          <SettingsPanel game={game} h={h} onDownload={download} />
        </Panel>
      )}
    </div>
  );
}

function Stars({ n, flash }: { n: number; flash: boolean }) {
  return (
    <div className="flex gap-0.5" aria-label={`${n} yıldız aranıyorsun`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className={i < n && flash ? 'animate-pulse' : ''}
          style={{ color: i < n ? '#ffd23f' : 'rgba(255,255,255,0.22)', filter: i < n ? 'drop-shadow(0 0 8px rgba(255,210,60,0.9))' : 'none', animation: i < n && flash ? 'blinkStar 0.5s steps(2, end) infinite' : undefined }}>
          <Icon name="star" size={22} strokeWidth={1} />
        </span>
      ))}
    </div>
  );
}

export function Hud({ h, miniRef }: { h: HudState; miniRef: RefObject<HTMLCanvasElement | null> }) {
  const touch = h.touch;
  const playing = h.mode === 'playing' || h.mode === 'dead' || h.mode === 'paused';
  const hide = !playing;
  const miniScale = h.opts?.miniScale ?? 1;
  const miniW = Math.round((touch ? 216 : 300) * miniScale);
  const miniH = Math.round((miniW * 168) / 300);
  // Dokunmatikte minimap konumu: eskiden ekranın sol ortasındaydı ve karışıyordu.
  // Artık sağ üstte: yatayda silah panelinin altında; dikeyde dokunmatik üst buton
  // sütununun (sağ kenarda ~140-400 px) SOLUNDA.
  const portrait = typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
  return (
    <div className="pointer-events-none absolute inset-0 z-20 select-none" style={{ fontFamily: BODY, opacity: hide ? 0 : 1, transition: 'opacity .2s' }}>
      {h.perf && <div className="absolute left-1/2 top-1 -translate-x-1/2 rounded bg-black/70 px-2.5 py-1 font-mono text-[10px] text-lime-300">{h.perf}</div>}
      {h.swimming && !h.cine && (
        <div className="absolute left-1/2 top-[56%] flex -translate-x-1/2 items-center gap-2 tracking-widest text-cyan-200" style={{ fontFamily: FONT, fontSize: touch ? 16 : 20 }}>
          <Icon name="waves" size={20} /> YÜZÜYORSUN
        </div>
      )}
      {h.boss && !h.cine && (
        <div className="absolute left-1/2 top-2 w-[min(480px,64vw)] -translate-x-1/2">
          <div className="mb-1 text-center tracking-[0.4em] text-red-300" style={{ fontFamily: FONT, fontSize: touch ? 15 : 20 }}>{h.boss.name}</div>
          <div className="h-2.5 overflow-hidden rounded-sm border border-black bg-black/60">
            <div className="h-full bg-gradient-to-r from-red-700 to-red-400" style={{ width: `${h.boss.hp * 100}%` }} />
          </div>
        </div>
      )}
      {h.mini && (
        <div className="absolute left-1/2 w-[min(86vw,380px)] -translate-x-1/2 rounded-xl border border-white/10 bg-black/70 px-3 py-2 text-center text-white"
          style={{ top: safe('top', 8), fontFamily: BODY }} data-hud="mini">
          <div className="flex items-center justify-center gap-2 text-[12px] tracking-widest text-pink-300">
            <Icon name="target" size={15} /> {h.mini.title} · <span className="num">SKOR {h.mini.score}</span>
          </div>
          <div className="relative mx-auto my-1.5 h-3.5 w-full overflow-hidden rounded-full bg-white/15">
            <div className="absolute inset-y-0 bg-green-400/70" style={{ left: h.mini.lo * 100 + '%', width: (h.mini.hi - h.mini.lo) * 100 + '%' }} />
            <div className="absolute inset-y-0 w-1.5 -translate-x-1/2 bg-white" style={{ left: h.mini.meter * 100 + '%' }} />
          </div>
          <div className="text-[11px] opacity-80">{h.mini.text}{!touch && ' · [Esc] çık'}</div>
        </div>
      )}
      {h.arrest > 0.02 && !h.cine && (
        <div className="absolute left-1/2 top-[68%] w-56 -translate-x-1/2 text-center">
          <div className="mb-1 tracking-widest text-blue-200" style={{ fontFamily: FONT, fontSize: touch ? 15 : 18 }}>TUTUKLANIYORSUN — HAREKET ET!</div>
          <div className="h-2 overflow-hidden rounded-sm bg-black/60"><div className="h-full bg-blue-400" style={{ width: `${h.arrest * 100}%` }} /></div>
        </div>
      )}
      {h.busted && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40">
          <div className="leading-none tracking-[0.08em] text-blue-400" style={{ fontFamily: FONT, fontSize: 'min(18vw,190px)', textShadow: '0 6px 0 #000, 0 0 50px rgba(60,100,255,0.7)' }}>YAKALANDIN</div>
        </div>
      )}
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, rgba(255,0,0,0) 40%, rgba(220,0,20,0.85) 100%)', opacity: h.hurt }} />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, rgba(255,255,255,0) 55%, rgba(255,255,255,0.35) 100%)', opacity: h.speedFx * 0.6 }} />
      <div className="absolute left-0 right-0 top-0 bg-black transition-all duration-700" style={{ height: h.cine ? '11vh' : 0 }} />
      <div className="absolute bottom-0 left-0 right-0 bg-black transition-all duration-700" style={{ height: h.cine ? '16vh' : 0 }} />

      {/* sol üst: görev + (dokunmatikte hedef) + bildirimler */}
      {!h.cine && (
        <div className="absolute flex flex-col gap-1" style={{ left: safe('left', 14), top: safe('top', 12), maxWidth: touch ? '62vw' : 340 }}>
          {h.mission && (
            <div data-hud="mission" className="inline-flex w-fit items-center gap-1.5 border-l-4 border-amber-300 bg-black/50 px-2.5 py-1 text-[12px] tracking-widest text-amber-200 backdrop-blur-sm">
              <Icon name="flag" size={13} /> GÖREV · {h.mission.toUpperCase()}
            </div>
          )}
          {h.job && (
            <div data-hud="job" className="inline-flex w-fit items-center gap-1.5 border-l-4 border-cyan-300 bg-black/60 px-2.5 py-1 text-[12px] tracking-widest text-cyan-200 backdrop-blur-sm">
              <Icon name="flag" size={13} /> MESAİ · {h.job.toUpperCase()}
            </div>
          )}
          {touch && h.objective && (
            <div data-hud="objective" className="flex w-fit items-center gap-1.5 rounded-lg bg-black/60 px-2.5 py-1 text-[12px] font-semibold text-amber-200 backdrop-blur-sm">
              <Icon name="target" size={13} className="shrink-0" />
              <span>{h.objective}{h.progress ? ` (${h.progress})` : ''}</span>
              {h.timer > 0 && <span className="num rounded bg-red-600 px-1.5 text-white">{Math.ceil(h.timer)} sn</span>}
            </div>
          )}
          <div className="flex flex-col gap-1" data-hud="toasts">
            {h.toasts.map((t) => {
              const k = TOAST[t.kind] || TOAST.info;
              return (
                <div key={t.id} className={'anim-toast flex w-fit items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[13px] font-semibold backdrop-blur-sm ' + k.cls}>
                  <Icon name={k.icon} size={14} className="shrink-0 opacity-90" /> {t.text}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* sağ üst: saat, para, yıldız, silah */}
      {!h.cine && (
        <div className="absolute flex flex-col items-end gap-0.5" style={{ right: safe('right', 14), top: safe('top', 10) }}>
          <div className="num flex items-center gap-1.5 tracking-widest text-white/90" style={{ fontFamily: FONT, fontSize: touch ? 15 : 19, textShadow: '0 2px 0 #000' }}>
            {h.clock} <Icon name={h.night > 0.5 ? 'moon' : 'sun'} size={touch ? 14 : 16} className="opacity-80" />
          </div>
          <div className="num text-mint" data-hud="money"
            style={{ fontFamily: FONT, fontSize: touch ? 30 : 46, lineHeight: 1, textShadow: '0 3px 0 #000, 0 0 14px rgba(80,220,120,0.35)', letterSpacing: '0.03em' }}>
            {fmtMoney(h.money)}
          </div>
          <Stars n={h.stars} flash={h.starsFlash} />
          {!h.inCar && (
            <div className="mt-1 flex items-center gap-2 rounded-lg bg-black/50 px-2.5 py-1 backdrop-blur-sm">
              <Icon name={h.weapon.id === 0 ? 'hand' : 'gun'} size={16} className="text-white/80" />
              <span className="tracking-widest text-white" style={{ fontFamily: FONT, fontSize: touch ? 13 : 16 }}>{h.weapon.name}</span>
              {h.weapon.id !== 0 && (
                <span className="num font-bold text-amber-200" style={{ fontFamily: FONT, fontSize: touch ? 15 : 20 }}>
                  {h.weapon.reloading ? 'ŞARJÖR...' : `${h.weapon.mag} / ${h.weapon.reserve}`}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* araçta: dokunmatikte kompakt gösterge (masaüstünde sağ altta büyük) */}
      {!h.cine && h.inCar && touch && (
        <div className="absolute rounded-xl border border-white/10 bg-black/60 px-3 py-1.5 backdrop-blur-sm"
          style={{ left: safe('left', 12), bottom: `calc(${safe('bottom', 14)} + 78px)` }} data-hud="car">
          <div className="flex items-end justify-center gap-2">
            <span className="tracking-widest text-white/60" style={{ fontFamily: FONT, fontSize: 14 }}>{h.gear < 0 ? 'R' : h.gear === 0 ? 'N' : h.gear}</span>
            <span className="num leading-none text-white" style={{ fontFamily: FONT, fontSize: 34, textShadow: '0 3px 0 #000, 0 0 16px rgba(255,80,170,0.5)' }}>{h.speed}</span>
            <span className="mb-1 text-[10px] tracking-widest text-pink-300" style={{ fontFamily: FONT }}>KM/S</span>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <Meter v={h.carHp / 100} color={h.carHp > 40 ? 'bg-mint' : h.carHp > 20 ? 'bg-amber' : 'bg-red-500'} width={96} />
            <Icon name="fuel" size={13} className="text-white/60" />
            <Meter v={h.fuel / 100} color={h.fuel > 25 ? 'bg-mint' : 'bg-amber'} width={64} />
          </div>
        </div>
      )}
      {!h.cine && h.inCar && !touch && (
        <div className="absolute flex flex-col items-end" style={{ right: safe('right', 24), bottom: safe('bottom', 24) }}>
          <div className="flex items-end gap-3">
            <div className="text-3xl text-white/70" style={{ fontFamily: FONT }}>{h.gear < 0 ? 'R' : h.gear === 0 ? 'N' : h.gear}</div>
            <div className="num text-8xl leading-none text-white" style={{ fontFamily: FONT, textShadow: '0 4px 0 #000, 0 0 18px rgba(255,80,170,0.6)' }}>{h.speed}</div>
            <div className="mb-2 text-xl tracking-widest text-pink-300" style={{ fontFamily: FONT }}>KM/S</div>
          </div>
          <div className="mt-1 h-2 w-56 overflow-hidden rounded-sm border border-black/70 bg-black/60">
            <div className="h-full transition-all" style={{ width: `${h.carHp}%`, background: h.carHp > 40 ? '#7bd88f' : h.carHp > 20 ? '#ffb23f' : '#ff3b3b' }} />
          </div>
          <div className="mt-1 flex items-center gap-2">
            <Icon name="fuel" size={12} className="text-white/50" />
            <div className="h-1.5 w-44 overflow-hidden rounded-sm border border-black/70 bg-black/60">
              <div className="h-full transition-all" style={{ width: `${h.fuel}%`, background: h.fuel > 25 ? '#5ef2a5' : '#ffb23f' }} />
            </div>
          </div>
          <div className="mt-2 flex items-center gap-1.5 rounded-lg bg-black/50 px-3 py-1 text-[13px] tracking-widest text-cyan-200">
            <Icon name="radio" size={14} /> {h.radio} <span className="text-white/40">[Q]</span>
          </div>
        </div>
      )}

      {/* minimap: masaüstünde sol alt; dokunmatikte sağ üst (silah panelinin altı,
          dikeyde üst buton sütununun solunda) */}
      <div className="absolute" data-hud="minimap"
        style={touch
          ? { right: safe('right', portrait ? 64 : 12), top: 158 }
          : { left: safe('left', 14), bottom: safe('bottom', 14) }}>
        <div key={h.areaKey} className="mb-1 flex items-center gap-1.5 tracking-[0.18em] text-white" style={{ fontFamily: FONT, fontSize: touch ? 15 : 20, textShadow: '0 2px 0 #000', animation: 'areaIn 4s ease-out forwards' }}>
          <Icon name="pin" size={touch ? 12 : 15} className="opacity-70" /> {h.area}
        </div>
        <div className="relative overflow-hidden rounded-lg border-2 border-white/75 bg-black/50 shadow-[0_0_22px_rgba(0,0,0,0.8)]">
          <canvas ref={miniRef} width={300} height={168} className="block" style={{ width: miniW, height: miniH }} />
          {h.gps && (
            <div className="absolute bottom-0.5 left-0.5 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-bold text-white">
              <Icon name="locate" size={11} className="text-[#8ab4f8]" />
              <span className="num">{fmtDist(h.gps.dist)}</span> · <span className="num">{fmtEta(h.gps.eta)}</span>
            </div>
          )}
          {!touch && (
            <div className="absolute right-0.5 top-0.5 flex gap-1 text-[10px] font-bold tracking-wider text-white/80">
              <span className="rounded bg-black/60 px-1.5">N · HARİTA</span>
              <span className="rounded bg-black/60 px-1.5">P · TEL</span>
              <span className="rounded bg-black/60 px-1.5">C · OMUZ</span>
            </div>
          )}
        </div>
        <div className="mt-1.5 flex flex-col gap-1">
          <Meter v={h.hp / 100} color="bg-gradient-to-r from-green-600 to-green-400" icon="heart" width={miniW} />
          <Meter v={h.armor / 100} color="bg-gradient-to-r from-blue-600 to-sky-400" icon="shield" width={miniW} />
        </div>
      </div>

      {/* nişangah */}
      {!h.cine && h.armed && h.mode === 'playing' && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="rounded-full border-2 transition-all duration-150"
            style={{ width: h.aiming ? 14 : 24, height: h.aiming ? 14 : 24, borderColor: h.hit ? '#ff3b3b' : 'rgba(255,255,255,0.85)', boxShadow: '0 0 4px #000' }} />
          <div className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
          {h.hit && <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-2xl font-black text-red-500">✕</div>}
        </div>
      )}

      {/* etkileşim ipucu */}
      {!h.cine && h.prompt && (
        <div className="absolute left-1/2 -translate-x-1/2 rounded-lg bg-black/65 px-3.5 py-1.5 font-bold tracking-wide text-white backdrop-blur-sm"
          style={{ top: '62%', fontSize: touch ? 15 : 19 }} data-hud="prompt">
          {h.prompt}
        </div>
      )}

      {/* hedef + süre (masaüstü; dokunmatikte sol üstte) */}
      {!h.cine && h.objective && !touch && (
        <div className="absolute left-1/2 flex -translate-x-1/2 flex-col items-center" style={{ bottom: touch ? 84 : 96 }} data-hud="objective">
          <div className="rounded-lg bg-black/60 px-3.5 py-1.5 font-semibold tracking-wide text-amber-200 backdrop-blur-sm"
            style={{ fontSize: touch ? 14 : 18, textShadow: '0 1px 0 #000' }}>
            <span className="mr-1.5 inline-block align-middle"><Icon name="flag" size={touch ? 13 : 15} /></span>
            {h.objective}{h.progress ? ` (${h.progress})` : ''}
            {h.timer > 0 && <span className="num ml-2 rounded bg-red-600 px-1.5 text-white">{Math.ceil(h.timer)} sn</span>}
          </div>
        </div>
      )}

      {/* altyazı */}
      {h.subtitle && (
        <div className="absolute left-1/2 w-[min(900px,92vw)] -translate-x-1/2 text-center" style={{ bottom: h.cine ? '3vh' : touch ? 132 : 140 }} data-hud="subtitle">
          <div className="inline-block rounded-lg bg-black/65 px-4 py-2 text-white backdrop-blur-sm"
            style={{ fontSize: touch ? 16 : 21, lineHeight: 1.35, textShadow: '0 2px 0 #000' }}>
            <span className="mr-2 font-bold" style={{ color: SPEAKER_COLORS[h.subtitle.speaker] || '#fff' }}>{h.subtitle.speaker}:</span>
            {h.subtitle.text}
          </div>
          {h.cine && (
            <button className="pointer-events-auto mt-1.5 rounded-full bg-white/15 px-4 py-1.5 text-[12px] tracking-widest text-white/80"
              onClick={() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter' }))}>
              {touch ? 'GEÇMEK İÇİN DOKUN' : '[ENTER] GEÇ'}
            </button>
          )}
        </div>
      )}

      {/* banner */}
      {h.banner && (
        <div className="absolute left-1/2 top-[24%] -translate-x-1/2 whitespace-nowrap text-center" style={{ animation: 'bannerIn .6s cubic-bezier(.2,1.4,.4,1)' }}>
          <div className="tracking-[0.12em]" style={{
            fontFamily: FONT, fontSize: touch ? 'min(13vw,64px)' : 'min(8vw,80px)',
            color: h.banner.kind === 'pass' ? '#ffd23f' : h.banner.kind === 'fail' ? '#ff3b3b' : '#ffffff',
            textShadow: `0 4px 0 #000, 0 0 30px ${h.banner.kind === 'pass' ? 'rgba(255,200,60,0.8)' : h.banner.kind === 'fail' ? 'rgba(255,40,40,0.8)' : 'rgba(255,255,255,0.4)'}`,
          }}>{h.banner.title}</div>
          <div className="mt-1 tracking-widest text-white/90" style={{ fontFamily: FONT, fontSize: touch ? 16 : 22, textShadow: '0 2px 0 #000' }}>{h.banner.sub}</div>
        </div>
      )}

      {/* öldün */}
      {h.wasted && (
        <div className="absolute inset-0 flex items-center justify-center" style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 30%, rgba(0,0,0,0.65) 100%)' }}>
          <div className="leading-none tracking-[0.08em] text-red-600" style={{ fontFamily: FONT, fontSize: 'min(18vw,210px)', textShadow: '0 6px 0 #000, 0 0 50px rgba(255,0,0,0.6)', animation: 'wastedIn 1.6s ease-out forwards' }}>ÖLDÜN</div>
        </div>
      )}
    </div>
  );
}

/** İlk oyunda bir kez görünen kısa kullanım kartı (dokunmatik ve masaüstü metni ayrı). */
export function Tutorial({ touch, onDone }: { touch: boolean; onDone: () => void }) {
  const rows: [IconName, string][] = touch ? [
    ['run', 'Sol yarıyı sürükle: yürü · sonuna kadar it: koş'],
    ['target', 'Sağ yarıyı sürükle: bak · ATEŞ / NİŞAN sağ altta'],
    ['phone', 'TEL: telefon · HRT: harita · II: duraklat'],
  ] : [
    ['run', 'W A S D yürü · SHIFT koş · SPACE zıpla'],
    ['target', 'Fare: bak · SOL TIK ateş · SAĞ TIK nişan'],
    ['phone', 'F: etkileşim · P: telefon · N: harita · ESC: duraklat'],
  ];
  return (
    <div className="pointer-events-none absolute left-1/2 z-[45] w-[min(92vw,420px)] -translate-x-1/2" style={{ top: '28%' }} data-hud="tutorial">
      <div className="pointer-events-auto rounded-2xl border border-white/15 bg-panel/95 p-3 text-white shadow-[0_16px_40px_rgba(0,0,0,0.6)]">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-[11px] tracking-[0.2em] text-cyan-300"><Icon name="info" size={14} /> NASIL OYNANIR</span>
          <button onClick={onDone} className="min-h-[32px] shrink-0 rounded-full bg-white/10 px-3 text-[12px] font-semibold active:scale-95">ANLADIM</button>
        </div>
        <div className="space-y-1">
          {rows.map(([ic, t]) => (
            <div key={t} className="flex items-start gap-2 text-[12px] leading-snug text-white/85">
              <Icon name={ic} size={14} className="mt-0.5 shrink-0 text-white/50" /> <span>{t}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function Shop({ s, money, onBuy, onClose }: { s: NonNullable<HudState['shop']>; money: number; onBuy: (i: number) => void; onClose: () => void }) {
  return (
    <Panel title={s.title} sub={s.subtitle} icon="coin" onClose={onClose} width={560} className="border-cyan-300/40">
      <div className="mb-3 flex items-center justify-between rounded-xl bg-white/[0.07] px-3 py-2">
        <span className="flex items-center gap-1.5 text-[12px] tracking-widest opacity-70"><Icon name="coin" size={14} /> CÜZDAN</span>
        <span className="num text-lg font-bold text-mint">{fmtMoney(money)}</span>
      </div>
      <div className="flex flex-col gap-1.5">
        {s.items.map((it, i) => (
          <button key={it.id} disabled={it.disabled} onClick={() => onBuy(i)}
            className="flex min-h-[48px] w-full items-center justify-between gap-2 rounded-xl border border-white/15 px-3 py-2 text-left text-[15px] transition enabled:hover:bg-cyan-500/20 disabled:opacity-35">
            <span className="flex min-w-0 items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-white/10 text-[12px] font-bold text-cyan-300">{i + 1}</span>
              <span className="min-w-0 truncate">{it.label}{it.note && <em className="ml-1.5 text-[12px] not-italic opacity-55">({it.note})</em>}</span>
            </span>
            <span className={'num shrink-0 font-bold ' + (it.price > 0 ? 'text-mint' : 'text-white/70')}>{it.price > 0 ? fmtMoney(it.price) : 'ÜCRETSİZ'}</span>
          </button>
        ))}
      </div>
      <div className="mt-3 flex justify-end">
        <Action variant="primary" icon="close" onClick={onClose}>KAPAT</Action>
      </div>
    </Panel>
  );
}

export function Pause({ h, game, onResume, onMute }: { h: HudState; game: import('./game/Game').Game | null; onResume: () => void; onMute: () => void }) {
  const [tab, setTab] = useState<'ctl' | 'gfx' | 'snd'>('ctl');
  return (
    <Panel title="DURAKLATILDI" sub="Ayarlar ve kontroller" icon="pause" onClose={onResume} width={680} className="border-neon/40">
      <div className="mb-3 flex flex-wrap gap-1.5">
        <Chip on={tab === 'ctl'} onClick={() => setTab('ctl')}>Kontroller</Chip>
        <Chip on={tab === 'gfx'} onClick={() => setTab('gfx')}>Grafik</Chip>
        <Chip on={tab === 'snd'} onClick={() => setTab('snd')}>Ses</Chip>
      </div>
      {tab === 'ctl' && <Controls touch={h.touch} />}
      {tab === 'gfx' && <GfxPanel game={game} h={h} />}
      {tab === 'snd' && (
        <div className="space-y-1">
          <ToggleRow label="Tüm sesler" icon={h.muted ? 'volumeOff' : 'volume'} on={!h.muted} onChange={onMute} />
          <div className="px-1 py-1 text-[12px] opacity-60">Dengeli ses karışımı için Ayarlar &gt; Ses sekmesindeki kaydırıcıları kullan.</div>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Action variant="primary" size="lg" icon="play" onClick={onResume}>DEVAM ET</Action>
        <Action variant="secondary" icon={h.muted ? 'volumeOff' : 'volume'} onClick={onMute}>{h.muted ? 'SES KAPALI' : 'SES AÇIK'}</Action>
      </div>
    </Panel>
  );
}
