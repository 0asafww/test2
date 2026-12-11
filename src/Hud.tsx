import { useEffect, useRef, useState } from 'react';
import type { HudState } from './game/types';
import menuBg from './assets/menu_bg.jpg';
import { SettingsPanel } from './Settings';

const FONT = "'Bebas Neue', Impact, 'Arial Narrow Bold', 'Arial Black', sans-serif";
const BODY = "'Rajdhani', 'Segoe UI', system-ui, sans-serif";
const SPEAKER_COLORS: Record<string, string> = { Kerem: '#38e8ff', Lale: '#ff6fb5', Diego: '#ffa43a' };

export function Controls() {
  const rows: [string, string][] = [
    ['W A S D', 'Yürü / Sür'], ['FARE', 'Kamera'], ['SOL TIK', 'Ateş et'], ['SAĞ TIK', 'Nişan al'],
    ['SHIFT', 'Koş'], ['SPACE', 'Zıpla / El freni'], ['F', 'Araca bin / in'], ['R', 'Şarjör değiştir'],
    ['1 – 5 / TEKERLEK', 'Silah seç'], ['Q', 'Radyo istasyonu'], ['H', 'Korna'], ['V', 'Araç kamerası'],
    ['T', 'Zamanı ileri al'], ['U', 'Hava: açık / yağmur / kar'], ['M', 'Sesi kapat'], ['ENTER', 'Diyaloğu geç'], ['ESC / P', 'Duraklat'],
  ];
  return (
    <div className="grid grid-cols-2 gap-x-8 gap-y-1.5 text-sm" style={{ fontFamily: BODY }}>
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center gap-3">
          <span className="min-w-[96px] rounded border border-white/30 bg-white/10 px-2 py-0.5 text-center text-[12px] font-bold tracking-wider text-white">{k}</span>
          <span className="text-white/80">{v}</span>
        </div>
      ))}
    </div>
  );
}


type MenuItem = { id: 'continue' | 'new' | 'load' | 'settings' | 'quit'; label: string; off?: boolean };

export function Menu({ onStart, onContinue, hasSave, ready, note, game, h }: { onStart: () => void; onContinue: () => void; hasSave: boolean; ready: boolean; note?: string; game: import('./game/Game').Game | null; h: HudState }) {
  const [sel, setSel] = useState(0);
  const [panel, setPanel] = useState<null | 'settings' | 'quit'>(null);
  const [msg, setMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const items: MenuItem[] = [
    { id: 'continue', label: 'DEVAM ET', off: !hasSave || !ready }, { id: 'new', label: 'YENİ OYUN', off: !ready },
    { id: 'load', label: 'OYUNU YÜKLE' }, { id: 'settings', label: 'AYARLAR' }, { id: 'quit', label: 'ÇIKIŞ' },
  ];
  const act = (it: MenuItem) => {
    if (it.off) return;
    if (it.id === 'continue') onContinue();
    else if (it.id === 'new') onStart();
    else if (it.id === 'load') fileRef.current?.click();
    else if (it.id === 'settings') setPanel('settings');
    else { setPanel('quit'); try { window.close(); } catch { /* */ } }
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
    try { const ok = game?.importSave(await f.text()); setMsg(ok ? 'Kayıt yüklendi. DEVAM ET ile başlayabilirsin.' : 'Geçersiz kayıt dosyası.'); } catch { setMsg('Dosya okunamadı.'); }
    if (fileRef.current) fileRef.current.value = '';
  };
  const download = () => {
    const t = game?.exportSave(); if (!t) { setMsg('İndirilecek kayıt yok.'); return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'application/json' })); a.download = 'neon_coast_kayit.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const sbtn = 'rounded border border-white/30 px-3 py-1.5 text-lg tracking-wider text-white transition';
  return (
    <div className="absolute inset-0 z-40 overflow-hidden bg-[#0a0418]">
      <img src={menuBg} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: '68% 50%' }} draggable={false} />
      <div className="absolute inset-0" style={{ background: 'linear-gradient(90deg, rgba(8,4,24,0.82) 0%, rgba(8,4,24,0.45) 38%, rgba(8,4,24,0) 62%), linear-gradient(0deg, rgba(8,4,24,0.7), rgba(8,4,24,0) 35%)' }} />
      <div className="absolute left-6 top-5 md:left-14 md:top-8">
        <div className="text-4xl leading-none text-white md:text-6xl" style={{ fontFamily: FONT, letterSpacing: '0.06em', textShadow: '0 0 24px rgba(255,70,170,0.7)' }}>NEON <span style={{ color: '#ff5fb0' }}>COAST</span></div>
        <div className="mt-1 text-[11px] tracking-[0.4em] text-cyan-300 md:text-sm" style={{ fontFamily: BODY, fontWeight: 700 }}>BÖLÜM I · GÜN BATIMI</div>
      </div>
      <nav className="absolute left-6 top-1/2 -translate-y-[40%] rounded-2xl border border-white/10 bg-black/25 p-4 backdrop-blur-sm md:left-14" style={{ fontFamily: FONT }}>
        {items.map((it, i) => (
          <button key={it.id} disabled={it.off} onMouseEnter={() => !it.off && setSel(i)} onClick={() => { setSel(i); act(it); }}
            className="relative block py-1 text-left text-4xl tracking-wide transition md:text-5xl"
            style={{ color: it.off ? 'rgba(255,255,255,0.3)' : '#fff', textShadow: '0 2px 8px rgba(0,0,0,0.7)', paddingLeft: 28, minHeight: 44, background: sel === i && !it.off ? 'rgba(255,255,255,0.10)' : 'transparent', borderRadius: 10 }}>
            {sel === i && !it.off && <span className="absolute left-0 top-1/2 -translate-y-1/2 text-3xl text-orange-300">›</span>}
            <span style={{ borderBottom: sel === i && !it.off ? '2px solid #ffb35c' : '2px solid transparent', paddingBottom: 2 }}>{it.label}</span>
          </button>
        ))}
        {!ready && <div className="mt-2 pl-7 text-base text-white/70" style={{ fontFamily: BODY }}>{note || 'Yükleniyor...'}</div>}
        {msg && <div className="mt-2 max-w-xs pl-7 text-base text-amber-200" style={{ fontFamily: BODY }}>{msg}</div>}
      </nav>
      <div className="absolute bottom-10 left-6 hidden items-center gap-5 text-sm text-white/85 md:left-14 md:flex" style={{ fontFamily: BODY, fontWeight: 600 }}>
        {[['W/S', 'GEZİN'], ['ENTER', 'SEÇ'], ['ESC', 'GERİ']].map(([k, v]) => (<span key={k} className="flex items-center gap-2"><span className="rounded border border-white/50 px-1.5 text-xs">{k}</span>{v}</span>))}
      </div>
      <div className="absolute bottom-3 left-6 text-[11px] tracking-wider text-white/60 md:left-14" style={{ fontFamily: BODY }}>v0.4 · ERKEN ERİŞİM SÜRÜMÜ</div>
      <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
      {panel && (
        <div className="absolute inset-0 z-10 flex items-center justify-center bg-black/60 p-4" onClick={() => setPanel(null)}>
          <div className="max-h-full w-full max-w-xl overflow-y-auto rounded-lg border border-white/25 bg-[#120824]/95 p-5 text-white" style={{ fontFamily: BODY }} onClick={(e) => e.stopPropagation()}>
            {panel === 'quit' ? (
              <div>
                <div className="text-3xl" style={{ fontFamily: FONT }}>ÇIKIŞ</div>
                <p className="mt-2 text-lg text-white/80">Tarayıcı oyunu kendi kapatamaz. Sekmeyi kapatabilirsin; ilerlemen otomatik kaydedilir.</p>
              </div>
            ) : (
              <div>
                <div className="mb-2 text-3xl" style={{ fontFamily: FONT }}>AYARLAR</div>
                <SettingsPanel game={game} h={h} onDownload={download} />
              </div>
            )}
            <button onClick={() => setPanel(null)} className={sbtn + ' mt-5 bg-pink-500/40'}>GERİ</button>
          </div>
        </div>
      )}
    </div>
  );
}

function Stars({ n, flash }: { n: number; flash: boolean }) {
  return (
    <div className="flex gap-1 text-3xl" style={{ textShadow: '0 2px 0 #000' }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <span key={i} className={i < n ? (flash ? 'animate-pulse' : '') : ''}
          style={{ color: i < n ? '#ffd23f' : 'rgba(255,255,255,0.22)', filter: i < n ? 'drop-shadow(0 0 8px rgba(255,210,60,0.9))' : 'none', animation: i < n && flash ? 'blinkStar 0.5s steps(2) infinite' : undefined }}>★</span>
      ))}
    </div>
  );
}

export function Hud({ h, miniRef }: { h: HudState; miniRef: React.RefObject<HTMLCanvasElement | null> }) {
  // Dokunmatikte araç göstergesi butonların altında kalıyor; mini harita da aracı kapatıyor.
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  const playing = h.mode === 'playing' || h.mode === 'dead' || h.mode === 'paused';
  const hide = !playing;
  return (
    <div className="pointer-events-none absolute inset-0 z-20 select-none" style={{ fontFamily: BODY, opacity: hide ? 0 : 1 }}>
      {h.perf && <div className="absolute left-1/2 top-1 -translate-x-1/2 rounded bg-black/70 px-3 py-1 font-mono text-xs text-lime-300">{h.perf}</div>}
      {h.intro > 0 && <div className="absolute inset-0 bg-black" style={{ opacity: h.intro }} />}
      {h.swimming && !h.cine && <div className="absolute left-1/2 top-[56%] -translate-x-1/2 text-xl tracking-widest text-cyan-200" style={{ fontFamily: FONT }}>🏊 YÜZÜYORSUN</div>}
      {h.boss && !h.cine && (
        <div className="absolute left-1/2 top-4 w-[min(520px,70vw)] -translate-x-1/2">
          <div className="mb-1 text-center text-xl tracking-[0.4em] text-red-300" style={{ fontFamily: FONT }}>{h.boss.name}</div>
          <div className="h-3 overflow-hidden rounded-sm border border-black bg-black/60"><div className="h-full bg-gradient-to-r from-red-700 to-red-400" style={{ width: `${h.boss.hp * 100}%` }} /></div>
        </div>
      )}
      {h.arrest > 0.02 && !h.cine && (
        <div className="absolute left-1/2 top-[68%] w-64 -translate-x-1/2 text-center">
          <div className="mb-1 text-lg tracking-widest text-blue-200" style={{ fontFamily: FONT }}>TUTUKLANIYORSUN — HAREKET ET!</div>
          <div className="h-2 overflow-hidden rounded-sm bg-black/60"><div className="h-full bg-blue-400" style={{ width: `${h.arrest * 100}%` }} /></div>
        </div>
      )}
      {h.busted && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/40">
          <div className="text-[min(18vw,200px)] leading-none tracking-[0.08em] text-blue-400" style={{ fontFamily: FONT, textShadow: '0 6px 0 #000, 0 0 50px rgba(60,100,255,0.7)' }}>YAKALANDIN</div>
        </div>
      )}
      {/* hasar & hız efektleri */}
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, rgba(255,0,0,0) 40%, rgba(220,0,20,0.85) 100%)', opacity: h.hurt }} />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse at center, rgba(255,255,255,0) 55%, rgba(255,255,255,0.35) 100%)', opacity: h.speedFx * 0.6 }} />

      {/* sinematik çubuklar */}
      <div className="absolute left-0 right-0 top-0 bg-black transition-all duration-700" style={{ height: h.cine ? '11vh' : 0 }} />
      <div className="absolute bottom-0 left-0 right-0 bg-black transition-all duration-700" style={{ height: h.cine ? '16vh' : 0 }} />

      {/* sol üst: görev + bildirimler */}
      {!h.cine && (
        <div className="absolute left-5 top-5 w-80">
          {h.mission && (
            <div className="mb-2 inline-block border-l-4 border-yellow-300 bg-black/45 px-3 py-1 text-sm tracking-widest text-yellow-200 backdrop-blur-sm">
              GÖREV · {h.mission.toUpperCase()}
            </div>
          )}
          <div className="flex flex-col gap-1">
            {h.toasts.map((t) => (
              <div key={t.id} className="w-fit rounded-sm bg-black/55 px-3 py-1 text-base font-semibold text-white" style={{ animation: 'slideIn .3s ease-out' }}>{t.text}</div>
            ))}
          </div>
        </div>
      )}

      {/* sağ üst */}
      {!h.cine && (
        <div className="absolute right-6 top-4 flex flex-col items-end gap-0.5">
          <div className="text-xl tracking-widest text-white/90" style={{ fontFamily: FONT, textShadow: '0 2px 0 #000' }}>{h.clock} {h.night > 0.5 ? '🌙' : '☀'}</div>
          <div className="text-5xl text-[#7bd88f]" style={{ fontFamily: FONT, textShadow: '0 3px 0 #000, 0 0 14px rgba(80,220,120,0.4)', letterSpacing: '0.04em' }}>
            ${h.money.toLocaleString('tr-TR')}
          </div>
          <Stars n={h.stars} flash={h.starsFlash} />
          {!h.inCar && (
            <div className="mt-2 flex items-center gap-3 rounded-sm bg-black/45 px-3 py-1.5 backdrop-blur-sm">
              <span className="text-lg tracking-widest text-white" style={{ fontFamily: FONT }}>{h.weapon.name}</span>
              {h.weapon.id !== 0 && (
                <span className="text-2xl font-bold text-yellow-200" style={{ fontFamily: FONT }}>
                  {h.weapon.reloading ? 'ŞARJÖR...' : `${h.weapon.mag} / ${h.weapon.reserve}`}
                </span>
              )}
            </div>
          )}
        </div>
      )}

      {/* sol alt: minimap & can */}
      {(
        <div className={`absolute bottom-6 left-6 hud-mini${coarse && h.inCar ? ' hidden' : ''}`} style={{ visibility: h.cine ? 'hidden' : 'visible' }}>
          <div key={h.areaKey} className="mb-2 text-2xl tracking-[0.2em] text-white" style={{ fontFamily: FONT, textShadow: '0 2px 0 #000', animation: 'areaIn 4s ease-out forwards' }}>{h.area}</div>
          <div className="relative h-[168px] w-[300px] overflow-hidden rounded-lg border-[3px] border-white/80 bg-black/50 shadow-[0_0_25px_rgba(0,0,0,0.8)]">
            <canvas ref={miniRef} width={300} height={168} className="block" />
            {h.gps && (
              <div className="absolute bottom-1 left-1 rounded bg-black/70 px-2 py-0.5 text-sm font-bold text-white" style={{ fontFamily: BODY }}>
                <span style={{ color: '#8ab4f8' }}>➤</span> {h.gps.dist >= 1000 ? (h.gps.dist / 1000).toFixed(1) + ' km' : h.gps.dist + ' m'} · {h.gps.eta} dk
              </div>
            )}
            <div className="absolute right-1 top-1 flex gap-1 text-[11px] font-bold tracking-wider text-white/80" style={{ fontFamily: BODY }}>
              <span className="rounded bg-black/60 px-1.5">N · HARİTA</span>
              <span className="rounded bg-black/60 px-1.5">P · TEL</span>
              <span className="rounded bg-black/60 px-1.5">C · OMUZ</span>
            </div>
          </div>
          <div className="mt-2 flex w-[300px] flex-col gap-1">
            <div className="h-3 w-full overflow-hidden rounded-sm border border-black/70 bg-black/60"><div className="h-full bg-gradient-to-r from-green-600 to-green-400 transition-all" style={{ width: `${h.hp}%` }} /></div>
            <div className="h-2 w-full overflow-hidden rounded-sm border border-black/70 bg-black/60"><div className="h-full bg-gradient-to-r from-blue-600 to-sky-400 transition-all" style={{ width: `${h.armor}%` }} /></div>
          </div>
        </div>
      )}

      {/* sağ alt: hız göstergesi */}
      {!h.cine && h.inCar && !coarse && (
        <div className="absolute bottom-6 right-6 flex flex-col items-end hud-speedo">
          <div className="flex items-end gap-3">
            <div className="text-3xl text-white/70" style={{ fontFamily: FONT }}>{h.gear < 0 ? 'R' : h.gear === 0 ? 'N' : h.gear}</div>
            <div className="text-8xl leading-none text-white" style={{ fontFamily: FONT, textShadow: '0 4px 0 #000, 0 0 18px rgba(255,80,170,0.6)' }}>{h.speed}</div>
            <div className="mb-2 text-xl tracking-widest text-pink-300" style={{ fontFamily: FONT }}>KM/S</div>
          </div>
          <div className="mt-1 h-2 w-56 overflow-hidden rounded-sm border border-black/70 bg-black/60">
            <div className="h-full transition-all" style={{ width: `${h.carHp}%`, background: h.carHp > 40 ? '#7bd88f' : h.carHp > 20 ? '#ffb23f' : '#ff3b3b' }} />
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span className="text-[10px] tracking-widest text-white/50">⛽</span>
            <div className="h-1.5 w-44 overflow-hidden rounded-sm border border-black/70 bg-black/60">
              <div className="h-full transition-all" style={{ width: `${h.fuel}%`, background: h.fuel > 25 ? '#5ef2a5' : '#ffb23f' }} />
            </div>
          </div>
          <div className="mt-2 rounded-sm bg-black/50 px-3 py-1 text-sm tracking-widest text-cyan-200">📻 {h.radio} <span className="text-white/40">[Q]</span></div>
        </div>
      )}

      {/* nişangah */}
      {!h.cine && h.armed && h.mode === 'playing' && (
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="rounded-full border-2 transition-all duration-150" style={{ width: h.aiming ? 14 : 26, height: h.aiming ? 14 : 26, borderColor: h.hit ? '#ff3b3b' : 'rgba(255,255,255,0.85)', boxShadow: '0 0 4px #000' }} />
          <div className="absolute left-1/2 top-1/2 h-1 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white" />
          {h.hit && <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-3xl font-black text-red-500">✕</div>}
        </div>
      )}

      {/* etkileşim ipucu */}
      {!h.cine && h.prompt && (
        <div className="absolute left-1/2 top-[62%] -translate-x-1/2 rounded bg-black/60 px-4 py-1.5 text-xl font-bold tracking-wide text-white backdrop-blur-sm">{h.prompt}</div>
      )}

      {/* hedef & süre */}
      {!h.cine && h.objective && (
        <div className="absolute bottom-24 left-1/2 flex -translate-x-1/2 flex-col items-center">
          <div className="rounded-sm bg-black/55 px-5 py-1.5 text-xl font-semibold tracking-wide text-yellow-200 backdrop-blur-sm" style={{ textShadow: '0 1px 0 #000' }}>
            ▸ {h.objective}{h.progress ? ` (${h.progress})` : ''}
            {h.timer > 0 && <span className="ml-3 rounded bg-red-600 px-2 text-white">{Math.ceil(h.timer)} sn</span>}
          </div>
        </div>
      )}

      {/* altyazı */}
      {h.subtitle && (
        <div className="absolute left-1/2 w-[min(900px,90vw)] -translate-x-1/2 text-center" style={{ bottom: h.cine ? '3vh' : '9.5rem' }}>
          <div className="inline-block rounded-sm bg-black/60 px-5 py-2 text-xl leading-snug text-white backdrop-blur-sm md:text-2xl" style={{ textShadow: '0 2px 0 #000' }}>
            <span className="mr-2 font-bold" style={{ color: SPEAKER_COLORS[h.subtitle.speaker] || '#fff' }}>{h.subtitle.speaker}:</span>
            {h.subtitle.text}
          </div>
          {h.cine && <div className="mt-1 text-xs tracking-widest text-white/50">[ENTER] GEÇ</div>}
        </div>
      )}

      {/* banner */}
      {h.banner && (
        <div className="absolute left-1/2 top-[24%] -translate-x-1/2 whitespace-nowrap text-center" style={{ animation: 'bannerIn .6s cubic-bezier(.2,1.4,.4,1)' }}>
          <div className="text-5xl tracking-[0.12em] md:text-8xl" style={{
            fontFamily: FONT,
            color: h.banner.kind === 'pass' ? '#ffd23f' : h.banner.kind === 'fail' ? '#ff3b3b' : '#ffffff',
            textShadow: `0 4px 0 #000, 0 0 30px ${h.banner.kind === 'pass' ? 'rgba(255,200,60,0.8)' : h.banner.kind === 'fail' ? 'rgba(255,40,40,0.8)' : 'rgba(255,255,255,0.4)'}`,
          }}>{h.banner.title}</div>
          <div className="mt-1 text-2xl tracking-widest text-white/90" style={{ fontFamily: FONT, textShadow: '0 2px 0 #000' }}>{h.banner.sub}</div>
        </div>
      )}

      {/* öldün */}
      {h.wasted && (
        <div className="absolute inset-0 flex items-center justify-center" style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0) 30%, rgba(0,0,0,0.65) 100%)' }}>
          <div className="text-[min(18vw,220px)] leading-none tracking-[0.08em] text-red-600" style={{ fontFamily: FONT, textShadow: '0 6px 0 #000, 0 0 50px rgba(255,0,0,0.6)', animation: 'wastedIn 1.6s ease-out forwards' }}>ÖLDÜN</div>
        </div>
      )}
    </div>
  );
}

export function Shop({ s, money, onBuy, onClose }: { s: NonNullable<HudState['shop']>; money: number; onBuy: (i: number) => void; onClose: () => void }) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-sm">
      <div className="w-[min(560px,92vw)] rounded border border-cyan-300/50 bg-[#0a1424]/95 p-6 text-white shadow-[0_0_60px_rgba(60,200,255,0.3)]">
        <div className="text-5xl tracking-widest" style={{ fontFamily: FONT }}>{s.title}</div>
        <div className="mb-4 text-lg text-green-300" style={{ fontFamily: BODY }}>Cüzdan: ${money.toLocaleString('tr-TR')}</div>
        <div className="flex flex-col gap-2">
          {s.items.map((it, i) => (
            <button key={it.id} disabled={it.disabled} onClick={() => onBuy(i)}
              className="flex items-center justify-between rounded-sm border border-white/25 px-4 py-2 text-left text-lg transition enabled:hover:bg-cyan-500/30 disabled:opacity-35" style={{ fontFamily: BODY }}>
              <span><span className="mr-2 text-cyan-300">{i + 1}</span>{it.label}{it.note ? <em className="ml-2 text-sm text-white/60">({it.note})</em> : null}</span>
              <span className="text-green-300">{it.price > 0 ? `$${it.price.toLocaleString('tr-TR')}` : 'ÜCRETSİZ'}</span>
            </button>
          ))}
        </div>
        <button onClick={onClose} className="mt-4 rounded-sm border-2 border-white/40 px-6 py-1 text-2xl tracking-widest hover:bg-white/20" style={{ fontFamily: FONT }}>KAPAT [ESC]</button>
      </div>
    </div>
  );
}

export function Pause({ onResume, muted, onMute, gfx, onPreset, onAuto, onScale, onShadows, onBloom }: {
  onResume: () => void; muted: boolean; onMute: () => void; gfx: HudState['gfx'];
  onPreset: (p: 'low' | 'medium' | 'high') => void; onAuto: () => void; onScale: (v: number) => void; onShadows: (v: number) => void; onBloom: () => void;
}) {
  const b = (on: boolean) => `rounded-sm border px-3 py-1 text-lg tracking-widest ${on ? 'border-pink-400 bg-pink-500/40' : 'border-white/30 hover:bg-white/15'}`;
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/65 backdrop-blur-sm">
      <div className="max-w-2xl rounded border border-pink-400/50 bg-[#120a24]/95 p-8 shadow-[0_0_60px_rgba(255,60,160,0.3)]">
        <div className="mb-4 text-6xl tracking-widest text-white" style={{ fontFamily: FONT }}>DURAKLATILDI</div>
        <Controls />
        <div className="mt-4 rounded border border-white/15 p-3 text-white" style={{ fontFamily: BODY }}>
          <div className="mb-2 text-sm tracking-widest text-cyan-300">GRAFİK · {gfx.preset === 'custom' ? 'ÖZEL' : gfx.preset.toUpperCase()} · F3: performans paneli</div>
          <div className="flex flex-wrap gap-2">
            <button className={b(gfx.preset === 'low')} onClick={() => onPreset('low')}>DÜŞÜK</button>
            <button className={b(gfx.preset === 'medium')} onClick={() => onPreset('medium')}>ORTA</button>
            <button className={b(gfx.preset === 'high')} onClick={() => onPreset('high')}>YÜKSEK</button>
            <button className={b(gfx.auto)} onClick={onAuto}>OTOMATİK ÖLÇEK: {gfx.auto ? 'AÇIK' : 'KAPALI'}</button>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-base">
            <label>Çözünürlük {Math.round(gfx.scale * 100)}%
              <input type="range" min={50} max={100} step={5} value={Math.round(gfx.scale * 100)} onChange={(e) => onScale(+e.target.value / 100)} className="ml-2 align-middle" /></label>
            <button className={b(gfx.shadows > 0)} onClick={() => onShadows(gfx.shadows > 0 ? 0 : 2)}>GÖLGE: {gfx.shadows > 0 ? 'AÇIK' : 'KAPALI'}</button>
            <button className={b(gfx.bloom)} onClick={onBloom}>BLOOM: {gfx.bloom ? 'AÇIK' : 'KAPALI'}</button>
          </div>
        </div>
        <div className="mt-6 flex gap-3">
          <button onClick={onResume} className="rounded-sm border-2 border-pink-400 bg-pink-500/30 px-8 py-2 text-3xl tracking-widest text-white transition hover:bg-pink-500" style={{ fontFamily: FONT }}>DEVAM ET</button>
          <button onClick={onMute} className="rounded-sm border-2 border-white/40 px-6 py-2 text-3xl tracking-widest text-white transition hover:bg-white/20" style={{ fontFamily: FONT }}>{muted ? '🔇 SES KAPALI' : '🔊 SES AÇIK'}</button>
        </div>
      </div>
    </div>
  );
}
