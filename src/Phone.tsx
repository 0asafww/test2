// iOS tarzı telefon: ikonlu uygulamalar, mesaj rozeti, cevap yazma, tek jestle kapatma,
// geri alınamaz para işlemlerinde iki adım onay. Harita uygulaması tam ekran haritayı açar.
import { useEffect, useRef, useState } from 'react';
import { SettingsPanel } from './Settings';
import type { Game } from './game/Game';
import type { HudState } from './game/types';
import { Icon, type IconName } from './ui/icons';
import { Action, ConfirmRow, Row, SectionTitle, useConfirm } from './ui/kit';
import { dist as fmtDist, money as fmtMoney } from './ui/format';

type App = 'home' | 'phone' | 'msg' | 'taxi' | 'jobs' | 'gorev' | 'people' | 'bank' | 'set';
type Tile = { id: Exclude<App, 'home'>; name: string; icon: IconName; bg: string };

const APPS: Tile[] = [
  { id: 'phone', name: 'Telefon', icon: 'phone', bg: 'linear-gradient(#5be07a,#1fb04a)' },
  { id: 'msg', name: 'Mesajlar', icon: 'message', bg: 'linear-gradient(#6be08a,#27b84f)' },
  { id: 'people', name: 'Rehber', icon: 'people', bg: 'linear-gradient(#8e7bff,#4b32b0)' },
  { id: 'gorev', name: 'Görevler', icon: 'pin', bg: 'linear-gradient(#ff8a5b,#ee4a2a)' },
  { id: 'jobs', name: 'Meslekler', icon: 'flag', bg: 'linear-gradient(#ffd54a,#f09010)' },
  { id: 'taxi', name: 'Taksi', icon: 'car', bg: 'linear-gradient(#ffd54a,#f0a500)' },
  { id: 'bank', name: 'Banka', icon: 'bank', bg: 'linear-gradient(#5ad0a0,#1f8a5a)' },
  { id: 'set', name: 'Ayarlar', icon: 'gear', bg: 'linear-gradient(#9aa0a8,#5d636b)' },
];
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
const SUB = ['', 'ABC', 'DEF', 'GHI', 'JKL', 'MNO', 'PQRS', 'TUV', 'WXYZ', '', '+', ''];
const TITLES: Record<App, string> = { home: 'Neon OS', phone: 'Telefon', msg: 'Mesajlar', taxi: 'Taksi', jobs: 'Meslekler', gorev: 'Görevler', people: 'Rehber', bank: 'Neon Bank', set: 'Ayarlar' };
/** Cevap yazınca gelen kısa yanıtlar (sohbet süsü; görev mantığı değil). */
const REPLIES = ['Tamam, görüşürüz.', 'Şu an meşgulüm, sonra konuşalım.', 'Süper, bekliyorum!', 'Konumu haritaya işaretledim.'];

export function Phone({ h, game }: { h: HudState; game: Game | null }) {
  const [app, setApp] = useState<App>('home');
  const [num, setNum] = useState('');
  const [note, setNote] = useState('');
  const [draft, setDraft] = useState('');
  const [dy, setDy] = useState(0);
  const drag = useRef<{ id: number; y0: number } | null>(null);
  const replyT = useRef(0);
  const c = useConfirm();
  const unread = h.phone.unread;
  const jobs = game?.jobList() ?? [];
  const activeJob = game?.jobActive ?? null;
  useEffect(() => () => { if (replyT.current) clearTimeout(replyT.current); }, []);
  if (!h.phone.open) return null;
  const dial = (n: string) => {
    if (!game) return;
    if (n === '911' || n === '155') setNote(game.phoneCall('police'));
    else if (n === '112') setNote(game.phoneCall('ambulance'));
    else if (n === '110') setNote(game.phoneCall('fire'));
    else if (n === '186') setNote(game.phoneCall('fuel'));
    else setNote('Numara kayıtlı değil.');
    setNum('');
  };
  const open = (a: App) => { setApp(a); setNote(''); if (a === 'msg') game?.markPhoneRead(); };
  const send = () => {
    const text = draft.trim(); if (!text || !game) return;
    const to = h.phone.msgs[0]?.from ?? 'Lale';
    game.phoneAddMsg('Sen', text); setDraft('');
    if (replyT.current) clearTimeout(replyT.current);
    replyT.current = window.setTimeout(() => { game.phoneAddMsg(to, REPLIES[Math.floor(Math.random() * REPLIES.length)]); }, 1800);
  };
  const closePhone = () => { setDy(0); game?.togglePhone(false); };
  const onDown = (e: React.PointerEvent) => { drag.current = { id: e.pointerId, y0: e.clientY }; (e.target as Element).setPointerCapture(e.pointerId); };
  const onMove = (e: React.PointerEvent) => { if (drag.current?.id !== e.pointerId) return; setDy(Math.max(0, Math.min(220, e.clientY - drag.current.y0))); };
  const onUp = (e: React.PointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    if (dy > 90) closePhone(); else setDy(0);
  };
  const sbtn = 'flex min-h-[44px] items-center justify-center gap-1.5 rounded-2xl px-4 py-2.5 text-[14px] font-semibold transition active:scale-95 disabled:opacity-40';
  return (
    <div className="pointer-events-auto absolute inset-0 z-40 flex items-end justify-center sm:items-center sm:justify-end sm:pr-8" onPointerDown={(e) => e.stopPropagation()}>
      <div role="dialog" aria-label="Telefon" className="anim-phone relative flex flex-col overflow-hidden text-white shadow-2xl"
        style={{ width: 'min(94vw, 340px)', height: 'min(90dvh, 690px)', maxHeight: '100%', borderRadius: 44, border: '9px solid #0b0b0e', background: 'linear-gradient(160deg,#241a5e,#7a2a8c 55%,#ff6a8a)', fontFamily: '-apple-system, "SF Pro Text", Inter, system-ui, sans-serif', transform: `translateY(${dy}px)`, transition: drag.current ? 'none' : 'transform .2s ease-out' }}>
        <div className="absolute left-1/2 top-1.5 z-10 h-6 w-24 -translate-x-1/2 rounded-full bg-black" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} style={{ touchAction: 'none' }} />
        <div className="flex items-center justify-between px-6 pb-1 pt-3 text-[12px] font-semibold">
          <span className="num">{h.clock}</span>
          <span className="flex items-center gap-1 opacity-90">5G <Icon name="volume" size={12} /></span>
        </div>
        {app !== 'home' && (
          <div className="flex items-center justify-between px-4 pb-1">
            <button onClick={() => open('home')} className="flex min-h-[34px] items-center gap-1 rounded-full bg-white/15 px-3 text-[12px] font-semibold active:scale-95">
              <Icon name="chevron" size={12} className="rotate-180" /> Ana ekran
            </button>
            <span className="text-[12px] font-semibold opacity-80">{TITLES[app]}</span>
          </div>
        )}
        <div className="relative min-h-0 flex-1 overflow-y-auto px-4 pb-3">
          {app === 'home' && (
            <div className="grid grid-cols-4 gap-x-3 gap-y-4 pt-4">
              <button onClick={() => game?.toggleMap(true)} className="flex flex-col items-center gap-1 transition active:scale-90">
                <span className="flex h-14 w-14 items-center justify-center shadow-lg" style={{ background: 'linear-gradient(#6fb5ff,#2b6fe0)', borderRadius: 14 }}><Icon name="map" size={26} /></span>
                <span className="text-[10px] drop-shadow">Harita</span>
              </button>
              {APPS.map((a) => (
                <button key={a.id} onClick={() => open(a.id)} className="flex flex-col items-center gap-1 transition active:scale-90">
                  <span className="relative flex h-14 w-14 items-center justify-center shadow-lg" style={{ background: a.bg, borderRadius: 14 }}>
                    <Icon name={a.icon} size={26} />
                    {a.id === 'msg' && unread > 0 && (
                      <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border border-white/60 bg-red-500 px-1 text-[10px] font-bold text-white">{unread}</span>
                    )}
                  </span>
                  <span className="text-[10px] drop-shadow">{a.name}</span>
                </button>
              ))}
              {h.phone.incidents.length > 0 && (
                <div className="col-span-4 mt-2 rounded-2xl bg-white/15 p-3 text-[12px] backdrop-blur">
                  <SectionTitle icon="warn">AKTİF ÇAĞRILAR</SectionTitle>
                  {h.phone.incidents.map((i) => (
                    <div key={i.id} className="flex items-center justify-between py-0.5">
                      <span className="flex items-center gap-1.5"><Icon name="locate" size={12} /> {i.label} · {i.status}{i.eta ? ` · ~${i.eta} sn` : ''}</span>
                      {i.status === 'yolda' && <button className="text-[11px] font-semibold text-red-200 underline" onClick={() => game?.phoneCancel(i.id)}>İptal</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {app === 'phone' && (
            <div className="flex flex-col items-center pt-1">
              <div className="num flex h-9 items-center text-[26px] tracking-widest">{num || ' '}</div>
              <div className="mb-2 h-4 text-center text-[11px] text-amber-200">{note}</div>
              <div className="grid grid-cols-3 gap-2.5">
                {KEYS.map((k, i) => (
                  <button key={k} onClick={() => setNum((v) => (v + k).slice(0, 10))} aria-label={`${k} ${SUB[i]}`}
                    className="flex h-[58px] w-[58px] flex-col items-center justify-center rounded-full bg-white/20 text-[22px] transition active:scale-95 active:bg-white/40">
                    {k}<span className="-mt-1 text-[8px] tracking-widest opacity-70">{SUB[i]}</span>
                  </button>
                ))}
              </div>
              <div className="mt-3 flex items-center gap-5">
                <button onClick={() => dial(num)} aria-label="Ara" className="flex h-[58px] w-[58px] items-center justify-center rounded-full bg-green-500 transition active:scale-90"><Icon name="phone" size={24} /></button>
                <button onClick={() => setNum((v) => v.slice(0, -1))} aria-label="Son rakamı sil" className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15"><Icon name="close" size={16} /></button>
              </div>
              <div className="mt-3 grid w-full grid-cols-1 gap-1.5">
                <button className={sbtn + ' bg-blue-600/80'} onClick={() => dial('911')}><Icon name="shield" size={16} /> Polis (911)</button>
                <button className={sbtn + ' bg-red-600/80'} onClick={() => dial('112')}><Icon name="heart" size={16} /> Ambulans (112)</button>
                <button className={sbtn + ' bg-white/15'} onClick={() => dial('110')}><Icon name="droplet" size={16} /> İtfaiye (110)</button>
                <button className={sbtn + ' bg-emerald-700/80'} onClick={() => dial('186')} disabled={!h.inCar}><Icon name="fuel" size={16} /> Yol Yardımı · benzin (186)</button>
              </div>
              {h.phone.incidents.length > 0 && (
                <div className="mt-2 w-full space-y-1">
                  {h.phone.incidents.map((i) => (
                    <div key={i.id} className="flex items-center justify-between rounded-xl bg-white/15 px-3 py-2 text-[12px]">
                      <span className="truncate">{i.label} · {i.status}{i.eta ? ` · ~${i.eta} sn` : ''}</span>
                      {i.status === 'yolda' && <button className="text-red-200 underline" onClick={() => game?.phoneCancel(i.id)}>İptal</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {app === 'msg' && (
            <div className="flex min-h-full flex-col gap-1.5 pt-1">
              {h.phone.msgs.map((m, i) => {
                const mine = m.from === 'Sen';
                return (
                  <div key={i} className={'max-w-[86%] rounded-2xl px-3 py-1.5 ' + (mine ? 'self-end bg-green-500/80 text-white' : 'self-start bg-white/20')}>
                    <div className="flex items-baseline justify-between gap-3 text-[10px] opacity-70">
                      <b>{m.from}</b><span className="num">{m.t}</span>
                    </div>
                    <div className="text-[13px] leading-snug">{m.text}</div>
                  </div>
                );
              })}
              <div className="sticky bottom-0 mt-auto flex items-end gap-1.5 bg-black/20 p-1.5 pt-2 backdrop-blur-sm">
                <input value={draft} onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
                  placeholder="Mesaj yaz…" aria-label="Mesaj"
                  className="min-h-[38px] min-w-0 flex-1 rounded-full bg-white/20 px-3 text-[13px] outline-none placeholder:text-white/60" />
                <button onClick={send} disabled={!draft.trim()} aria-label="Gönder"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-green-500 disabled:opacity-40"><Icon name="chevron" size={18} /></button>
              </div>
            </div>
          )}

          {app === 'people' && (
            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] opacity-70">Saat {h.clock} · sakinlerin şu anki programı</div>
              {h.phone.people.map((p) => (
                <Row key={p.name} icon="people"
                  right={<Action size="sm" icon="pin" onClick={() => { if (game?.setWaypoint(p.x, p.z)) game.togglePhone(false); }}>Yol tarifi</Action>}>
                  <b>{p.name}</b><span className="block text-[11px] opacity-65">{p.label} · {fmtDist(p.dist)}</span>
                </Row>
              ))}
              {h.phone.places.length > 0 && <SectionTitle icon="pin">MEKANLAR</SectionTitle>}
              {h.phone.places.map((p) => (
                <Row key={p.name} icon="pin"
                  right={<Action size="sm" icon="locate" onClick={() => { if (game?.setWaypoint(p.x, p.z)) game.togglePhone(false); }}>Yol tarifi</Action>}>
                  <b>{p.name}</b><span className="block text-[11px] opacity-65">{fmtDist(p.dist)}</span>
                </Row>
              ))}
            </div>
          )}

          {app === 'taxi' && (
            <div className="flex flex-col items-center gap-2 pt-4 text-center">
              <Icon name="car" size={40} className="opacity-80" />
              <div className="text-[15px] font-semibold">Taksi çağır</div>
              <div className="text-[12px] leading-snug opacity-80">Taksi bulunduğun yere gelir ve 60 sn bekler. Bin ve sür.</div>
              <button className={sbtn + ' w-full bg-amber-400 text-black'} onClick={() => setNote(game?.phoneCall('taxi') ?? '')}>
                <Icon name="car" size={16} /> Taksi çağır
              </button>
              <button className={sbtn + ' w-full bg-emerald-600/80'} disabled={!h.inCar} onClick={() => setNote(game?.phoneCall('fuel') ?? '')}>
                <Icon name="fuel" size={16} /> Benzin getir ($60)
              </button>
              <div className="text-[12px] text-amber-200">{note}</div>
            </div>
          )}

          {app === 'gorev' && (
            <div className="space-y-1.5 pt-1">
              <Row icon="pin" active>
                <span className="text-[11px] tracking-widest opacity-60">AKTİF GÖREV</span>
                <span className="block text-[15px] font-semibold">{h.mission || h.side || '—'}</span>
                <span className="mt-0.5 block text-[12px] opacity-75">{h.objective || 'Serbest dolaşım'}</span>
                {h.progress && <span className="mt-0.5 block text-[11px] opacity-60">{h.progress}</span>}
              </Row>
              <div className="px-1 pt-1 text-[11px] leading-snug opacity-60">
                Hedef haritada sarı işaretle görünür. Ana görev ve yan etkinlikler burada; meslekler (taksi, pizza,
                otobüs, kargo, çöp, çekici, soygun) için ana ekrandaki MESLEKLER uygulamasını aç.
              </div>
            </div>
          )}

          {app === 'jobs' && (
            <div className="space-y-1.5 pt-1">
              <SectionTitle icon="flag">MESLEKLER · MESAİYE BAŞLA</SectionTitle>
              {jobs.map((j) => (
                <div key={j.id} className="rounded-2xl bg-white/12 p-2.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[14px] font-semibold">{j.name}</span>
                    <span className="text-[11px] opacity-70">Sv. {j.level} · {j.xp} TP</span>
                  </div>
                  <div className="text-[11px] leading-snug opacity-70">{j.blurb}</div>
                  {j.active ? (
                    <button className={sbtn + ' mt-1.5 w-full bg-red-600/80'} onClick={() => game?.stopJob()}>
                      <Icon name="close" size={15} /> Mesaiyi bitir
                    </button>
                  ) : (
                    <button className={sbtn + ' mt-1.5 w-full bg-amber-400 text-black'} disabled={!!activeJob}
                      onClick={() => { if (game?.startJob(j.id)) game.togglePhone(false); }}>
                      <Icon name="flag" size={15} /> Mesaiye başla · ~${j.pay.toLocaleString('tr-TR')}
                    </button>
                  )}
                </div>
              ))}
              <div className="px-1 pt-1 text-[11px] leading-snug opacity-60">
                Takside araç yanında belirir, müşteriyi işarette al. Pizza şubesine kapıda E ile gir, siparişi
                tezgahtan al. Kargoda kolileri belinde taşıyıp kamyonete yükle, 8 kapıya bırak. Çöpte poşetleri
                topla (mesai bitince kalanlar silinir). Çekicide yolda kalan aracı kancayla garaja çek. Soygunda
                alarm çalarsa polis gelir. Otobüs hattı sen çalışmasan da işler.
              </div>
            </div>
          )}

          {app === 'bank' && (
            <div className="space-y-2 pt-1">
              <div className="rounded-2xl bg-white/15 p-3">
                <div className="flex items-center gap-1.5 text-[11px] opacity-70"><Icon name="bank" size={12} /> KASADA</div>
                <div className="num text-2xl font-bold">{fmtMoney(h.bank?.balance ?? 0)}</div>
                <div className="num mt-1 text-[12px] opacity-80">Faiziyle {fmtMoney(h.bank?.value ?? 0)} · {(h.bank?.days ?? 0).toFixed(1)} gün</div>
                <div className="mt-1 text-[11px] opacity-60">Günlük %5 faiz işler.</div>
              </div>
              <button className={sbtn + ' w-full bg-emerald-500 text-black'} onClick={() => c.request('dep')} disabled={h.money <= 0}>
                <Icon name="download" size={16} /> Tüm paranı yatır ({fmtMoney(h.money)})
              </button>
              {c.is('dep') && (
                <ConfirmRow text={`${fmtMoney(h.money)} kasaya yatırılsın mı? Faiz işlemeye başlar.`} confirmLabel="YATIR"
                  onConfirm={() => { game?.bankDeposit(h.money); c.clear(); }} onCancel={c.clear} />
              )}
              <button className={sbtn + ' w-full bg-white/15'} onClick={() => c.request('wdr')} disabled={(h.bank?.balance ?? 0) <= 0}>
                <Icon name="upload" size={16} /> Faiziyle çek
              </button>
              {c.is('wdr') && (
                <ConfirmRow text={`${fmtMoney(h.bank?.value ?? 0)} nakit olarak çekilsin mi?`} confirmLabel="ÇEK"
                  onConfirm={() => { game?.bankWithdraw(); c.clear(); }} onCancel={c.clear} />
              )}
              <div className="num text-[11px] opacity-60">Nakit: {fmtMoney(h.money)}</div>
            </div>
          )}

          {app === 'set' && (
            <div className="pt-1"><SettingsPanel game={game} h={h} /></div>
          )}
        </div>
        <button onClick={closePhone} aria-label="Telefonu kapat" className="mx-auto mb-2 mt-1 h-1.5 w-32 rounded-full bg-white/80 transition active:scale-95" />
      </div>
    </div>
  );
}
