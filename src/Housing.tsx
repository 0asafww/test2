import { useState } from 'react';
import type { Game } from './game/Game';
import type { HudState } from './game/types';
import { HOUSES, houseDoor, houseSite } from './game/housing';

// Emlakçı: ilan listesi + sayfa sayfa iç ön izleme. Satın alma anında evin kapısına ışınlar.
function RoomArt({ wall, floor, accent, page }: { wall: string; floor: string; accent: string; page: number }) {
  const sky = page === 2 ? 'linear-gradient(180deg,#7ec8f0,#e8f4ff)' : `linear-gradient(180deg,${wall},${wall})`;
  return (
    <div className="relative h-40 overflow-hidden rounded-xl border border-white/15" style={{ background: sky }}>
      {/* zemin */}
      <div className="absolute inset-x-0 bottom-0 h-12" style={{ background: floor }} />
      {/* pencere */}
      {page !== 1 && (
        <div className="absolute right-4 top-4 h-16 w-24 rounded-sm border-2 border-white/50" style={{ background: page === 2 ? '#bfe6ff' : '#1a2430' }} />
      )}
      {/* kanepe / yatak / mutfak */}
      {page === 0 && (
        <>
          <div className="absolute bottom-11 left-5 h-10 w-32 rounded-md" style={{ background: accent, opacity: 0.85 }} />
          <div className="absolute bottom-11 left-5 h-4 w-6 rounded-sm bg-black/30" />
          <div className="absolute bottom-12 right-8 h-8 w-8 rounded" style={{ background: '#2a2f3a' }} />
          <div className="absolute bottom-20 left-1/2 h-6 w-16 rounded" style={{ background: '#ffffff30' }} />
        </>
      )}
      {page === 1 && (
        <>
          <div className="absolute bottom-11 left-8 h-7 w-36 rounded-sm" style={{ background: '#f0e8dc' }} />
          <div className="absolute bottom-16 left-8 h-3 w-36 rounded-sm" style={{ background: accent, opacity: 0.7 }} />
          <div className="absolute bottom-11 right-10 h-14 w-10 rounded-sm" style={{ background: '#3a3a44' }} />
        </>
      )}
      {page === 2 && (
        <>
          <div className="absolute bottom-11 left-6 h-9 w-24 rounded-sm" style={{ background: '#c8c8d0' }} />
          <div className="absolute bottom-11 left-32 h-9 w-16 rounded-sm" style={{ background: '#d8d8e0' }} />
          <div className="absolute bottom-20 right-6 h-8 w-8 rounded-full" style={{ background: '#2f8a5a' }} />
          <div className="absolute bottom-24 right-4 h-10 w-2" style={{ background: '#6a4a32' }} />
        </>
      )}
      <div className="absolute inset-x-0 top-0 h-1" style={{ background: accent }} />
      <div className="absolute bottom-1 right-2 text-[10px] tracking-widest text-white/70">ÖN İZLEME</div>
    </div>
  );
}

export function Housing({ h, game }: { h: HudState; game: Game | null }) {
  const [sel, setSel] = useState(0);
  const [page, setPage] = useState(0);
  const house = HOUSES[Math.min(sel, HOUSES.length - 1)];
  const owned = h.ownedHouse === sel;
  const canBuy = h.money >= house.price && !owned;
  const door = houseDoor(sel);
  // Gerçek yerleşim: ilanın semti, kapısı ve arsa çerçevesi şehirdeki binayla aynı.
  const site = houseSite(sel);
  return (
    <div className="pointer-events-auto absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm" onPointerDown={(e) => e.stopPropagation()}>
      <div className="flex h-[min(92dvh,640px)] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-white/20 bg-[#12141c] text-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <div className="text-[17px] font-black tracking-wide">NEON EMLAK</div>
            <div className="text-[11px] text-white/60">12 ilan · ön izlemeli · satın alınca evin kapısına taşınırsın</div>
          </div>
          <button onClick={() => game?.closeHousing()} className="min-h-[40px] rounded-lg border border-white/25 px-3 text-[13px]">KAPAT</button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <div className="max-h-40 shrink-0 overflow-y-auto border-b border-white/10 sm:max-h-none sm:w-56 sm:border-b-0 sm:border-r">
            {HOUSES.map((x, i) => (
              <button key={x.name} onClick={() => { setSel(i); setPage(0); }}
                className={'block w-full border-b border-white/5 px-3 py-2 text-left ' + (i === sel ? 'bg-white/15' : 'hover:bg-white/5')}>
                <div className="flex items-center justify-between text-[13px] font-semibold">
                  <span>{x.name}</span>
                  {h.ownedHouse === i && <span className="text-[10px] text-emerald-300">SENİN</span>}
                </div>
                <div className="text-[11px] text-white/55">{site?.district ?? x.district} · ${x.price.toLocaleString('tr-TR')}</div>
              </button>
            ))}
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-3">
            <div className="flex items-baseline justify-between">
              <div>
                <div className="text-[16px] font-bold">{house.name}</div>
                <div className="text-[11px] text-white/60">{site?.district ?? house.district} · {house.m2} m² · {house.beds} yatak</div>
              </div>
              <div className="text-right text-[16px] font-black text-emerald-300">${house.price.toLocaleString('tr-TR')}</div>
            </div>
            <RoomArt {...house.palette} page={page} />
            <div className="flex items-center justify-between">
              <button onClick={() => setPage((p) => (p + 2) % 3)} className="min-h-[38px] rounded-lg border border-white/20 px-3 text-[12px]">‹ GERİ</button>
              <div className="text-center">
                <div className="text-[13px] font-semibold">{house.pages[page].title}</div>
                <div className="text-[10px] text-white/50">Sayfa {page + 1}/3</div>
              </div>
              <button onClick={() => setPage((p) => (p + 1) % 3)} className="min-h-[38px] rounded-lg border border-white/20 px-3 text-[12px]">İLERİ ›</button>
            </div>
            <div className="rounded-lg bg-white/5 p-2 text-[12px] leading-snug text-white/75">{house.pages[page].text}</div>
            <div className="text-[11px] text-white/50">Kapı: {Math.round(door.x)}, {Math.round(door.z)} · satın alınca buraya taşınırsın.</div>
            <button disabled={!canBuy}
              onClick={() => game?.buyHouse(sel)}
              className={'mt-auto min-h-[46px] rounded-xl text-[14px] font-bold ' + (owned ? 'bg-emerald-700/40 text-emerald-200' : canBuy ? 'bg-emerald-500 text-black' : 'bg-white/10 text-white/40')}>
              {owned ? 'BU EV SENİN' : canBuy ? `SATIN AL · $${house.price.toLocaleString('tr-TR')}` : 'PARA YETERSİZ'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
