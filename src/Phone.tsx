import { SettingsPanel } from './Settings';
import { useState } from 'react';
import type { Game } from './game/Game';
import type { HudState } from './game/types';

type App = 'home' | 'map' | 'phone' | 'msg' | 'taxi' | 'jobs' | 'people' | 'bank' | 'set';
const APPS: { id: Exclude<App, 'home'>; name: string; ic: string; bg: string }[] = [
  { id: 'map', name: 'Harita', ic: '🗺️', bg: 'linear-gradient(#6fb5ff,#2b6fe0)' },
  { id: 'phone', name: 'Telefon', ic: '📞', bg: 'linear-gradient(#5be07a,#1fb04a)' },
  { id: 'msg', name: 'Mesajlar', ic: '💬', bg: 'linear-gradient(#6be08a,#27b84f)' },
  { id: 'people', name: 'Rehber', ic: '👥', bg: 'linear-gradient(#8e7bff,#4b32b0)' },
  { id: 'taxi', name: 'Taksi', ic: '🚕', bg: 'linear-gradient(#ffd54a,#f0a500)' },
  { id: 'jobs', name: 'Görevler', ic: '🎯', bg: 'linear-gradient(#ff8a5b,#ee4a2a)' },
  { id: 'bank', name: 'Banka', ic: '🏦', bg: 'linear-gradient(#5ad0a0,#1f8a5a)' },
  { id: 'set', name: 'Ayarlar', ic: '⚙️', bg: 'linear-gradient(#9aa0a8,#5d636b)' },
];
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const SUB = ['', 'ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ', '', '+', ''];

export function Phone({ h, game }: { h: HudState; game: Game | null }) {
  const [app, setApp] = useState<App>('home');
  const [num, setNum] = useState('');
  const [note, setNote] = useState('');
  if (!h.phone.open) return null;
  const dial = (n: string) => {
    if (!game) return;
    if (n === '911' || n === '155') setNote(game.phoneCall('police'));
    else if (n === '112') setNote(game.phoneCall('ambulance'));
    else if (n === '110') setNote(game.phoneCall('fire'));
    else setNote('Numara kayıtlı değil.');
    setNum('');
  };
  const sbtn = 'rounded-2xl px-4 py-3 text-[15px] font-semibold active:scale-95 transition';
  return (
    <div className="pointer-events-auto absolute inset-0 z-40 flex items-end justify-center sm:items-center sm:justify-end sm:pr-10" onPointerDown={(e) => e.stopPropagation()}>
      <div className="relative flex flex-col overflow-hidden text-white shadow-2xl"
        style={{ width: 'min(94vw, 340px)', height: 'min(90dvh, 690px)', borderRadius: 44, border: '9px solid #0b0b0e', background: 'linear-gradient(160deg,#241a5e,#7a2a8c 55%,#ff6a8a)', fontFamily: '-apple-system, "SF Pro Text", Inter, system-ui, sans-serif' }}>
        <div className="absolute left-1/2 top-1.5 z-10 h-6 w-24 -translate-x-1/2 rounded-full bg-black" />
        <div className="flex items-center justify-between px-7 pb-1 pt-3 text-[13px] font-semibold"><span>{h.clock}</span><span>5G ▮▮▮</span></div>
        <div className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-2">
          {app === 'home' && (
            <div className="grid grid-cols-4 gap-x-3 gap-y-5 pt-6">
              {APPS.map((a) => (
                <button key={a.id} onClick={() => { if (a.id === 'map') { game?.toggleMap(true); return; } setApp(a.id); setNote(''); }} className="flex flex-col items-center gap-1 active:scale-90 transition">
                  <span className="flex h-14 w-14 items-center justify-center text-2xl shadow-lg" style={{ background: a.bg, borderRadius: 14 }}>{a.ic}</span>
                  <span className="text-[11px] drop-shadow">{a.name}</span>
                </button>
              ))}
              {h.phone.incidents.length > 0 && (
                <div className="col-span-4 mt-4 rounded-2xl bg-white/15 p-3 text-[13px] backdrop-blur">
                  <div className="mb-1 text-[11px] uppercase tracking-wider opacity-70">Aktif çağrılar</div>
                  {h.phone.incidents.map((i) => <div key={i.id}>{i.label} · {i.status}{i.eta ? ` · ~${i.eta} sn` : ''}</div>)}
                </div>
              )}
            </div>
          )}
          {app === 'phone' && (
            <div className="flex flex-col items-center pt-2">
              <div className="h-10 text-3xl tracking-widest">{num || ' '}</div>
              <div className="mb-2 h-5 text-center text-[12px] text-amber-200">{note}</div>
              <div className="grid grid-cols-3 gap-3">
                {KEYS.map((k, i) => (
                  <button key={k} onClick={() => setNum((v) => (v + k).slice(0, 10))} className="flex h-[60px] w-[60px] flex-col items-center justify-center rounded-full bg-white/20 text-2xl active:bg-white/40">
                    {k}<span className="-mt-1 text-[8px] tracking-widest opacity-70">{SUB[i]}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-6">
                <button onClick={() => dial(num)} className="flex h-[62px] w-[62px] items-center justify-center rounded-full bg-green-500 text-2xl active:scale-90">📞</button>
                <button onClick={() => setNum((v) => v.slice(0, -1))} className="text-xl opacity-80">⌫</button>
              </div>
              <div className="mt-4 grid w-full grid-cols-1 gap-2">
                <button className={sbtn + ' bg-blue-600/80'} onClick={() => dial('911')}>🚓 Polis (911)</button>
                <button className={sbtn + ' bg-red-600/80'} onClick={() => dial('112')}>🚑 Ambulans (112)</button>
                <button className={sbtn + ' bg-white/10'} onClick={() => dial('110')}>🚒 İtfaiye (110)</button>
              </div>
              {h.phone.incidents.map((i) => (
                <div key={i.id} className="mt-2 flex w-full items-center justify-between rounded-xl bg-white/15 px-3 py-2 text-[13px]">
                  <span>{i.label} · {i.status}{i.eta ? ` · ~${i.eta} sn` : ''}</span>
                  {i.status === 'yolda' && <button className="text-red-300" onClick={() => game?.phoneCancel(i.id)}>İptal</button>}
                </div>
              ))}
            </div>
          )}
          {app === 'msg' && (
            <div className="space-y-2 pt-2"><div className="text-xl font-bold">Mesajlar</div>
              {h.phone.msgs.map((m, i) => (
                <div key={i} className="rounded-2xl bg-white/15 px-3 py-2"><div className="flex justify-between text-[12px] opacity-70"><b>{m.from}</b><span>{m.t}</span></div><div className="text-[14px]">{m.text}</div></div>
              ))}
            </div>
          )}
          {app === 'people' && (
            <div className="space-y-2 pt-2"><div className="text-xl font-bold">Rehber</div>
              <div className="text-[12px] opacity-70">Saat {h.clock} · sakinlerin şu anki programı</div>
              {h.phone.people.map((p) => (
                <div key={p.name} className="flex items-center justify-between rounded-2xl bg-white/15 px-3 py-2 text-[14px]">
                  <span><b>{p.name}</b><span className="block text-[12px] opacity-70">{p.label} · {p.dist} m</span></span>
                  <button className="rounded-xl bg-white/25 px-3 py-1 text-[13px] active:scale-95" onClick={() => { if (game?.setWaypoint(p.x, p.z)) game.togglePhone(false); }}>Yol tarifi</button>
                </div>
              ))}
              {h.phone.places.length > 0 && <div className="pt-3 text-[12px] uppercase tracking-wider opacity-70">Mekanlar</div>}
              {h.phone.places.map((p) => (
                <div key={p.name} className="flex items-center justify-between rounded-2xl bg-white/15 px-3 py-2 text-[14px]">
                  <span><b>{p.name}</b><span className="block text-[12px] opacity-70">{p.dist} m</span></span>
                  <button className="rounded-xl bg-white/25 px-3 py-1 text-[13px] active:scale-95" onClick={() => { if (game?.setWaypoint(p.x, p.z)) game.togglePhone(false); }}>Yol tarifi</button>
                </div>
              ))}
            </div>
          )}
          {app === 'taxi' && (
            <div className="flex flex-col items-center gap-3 pt-6 text-center"><div className="text-xl font-bold">Taksi çağır</div>
              <div className="text-[13px] opacity-80">Taksi bulunduğun yere gelir ve 60 sn bekler. Bin ve sür.</div>
              <button className={sbtn + ' bg-amber-400 text-black'} onClick={() => setNote(game?.phoneCall('taxi') ?? '')}>🚕 Taksi çağır</button>
              <div className="text-[13px] text-amber-200">{note}</div>
            </div>
          )}
          {app === 'jobs' && (
            <div className="space-y-2 pt-2"><div className="text-xl font-bold">Görevler</div>
              <div className="rounded-2xl bg-white/15 p-3"><div className="text-[12px] opacity-70">Aktif görev</div><div className="font-semibold">{h.mission || '—'}</div><div className="mt-1 text-[13px]">{h.objective || 'Serbest dolaşım'}</div>{h.progress && <div className="mt-1 text-[12px] opacity-70">{h.progress}</div>}</div>
            </div>
          )}
          {app === 'bank' && (
            <div className="space-y-3 pt-2"><div className="text-xl font-bold">Neon Bank</div>
              <div className="rounded-2xl bg-white/15 p-3">
                <div className="text-[12px] opacity-70">Kasada</div>
                <div className="text-2xl font-bold">${(h.bank?.balance ?? 0).toLocaleString('tr-TR')}</div>
                <div className="mt-1 text-[13px] opacity-80">Faiziyle: ${(h.bank?.value ?? 0).toLocaleString('tr-TR')} · {(h.bank?.days ?? 0).toFixed(1)} gün</div>
                <div className="text-[12px] opacity-70">Günlük %5 faiz işler.</div>
              </div>
              <button className={sbtn + ' w-full bg-emerald-500 text-black'} onClick={() => game?.bankDeposit(h.money)}>Tüm paranı yatır (${h.money.toLocaleString('tr-TR')})</button>
              <button className={sbtn + ' w-full bg-white/15'} onClick={() => game?.bankWithdraw()} disabled={(h.bank?.balance ?? 0) <= 0}>Faiziyle çek</button>
              <div className="text-[12px] opacity-70">Nakit: ${h.money.toLocaleString('tr-TR')}</div>
            </div>
          )}
          {app === 'set' && (
            <div className="pt-2"><div className="mb-2 text-xl font-bold">Ayarlar</div><SettingsPanel game={game} h={h} light /></div>
          )}
        </div>
        <button onClick={() => (app === 'home' ? game?.togglePhone(false) : setApp('home'))} className="mx-auto mb-2 mt-1 h-1.5 w-32 rounded-full bg-white/80" aria-label="ana ekran" />
      </div>
    </div>
  );
}
