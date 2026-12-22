import { useEffect, useRef, useState } from 'react';
import type { Game } from './game/Game';
import { MAP_GROUPS, spotCat } from './game/minimap';
import type { HudState } from './game/types';

export function MapView({ h, game }: { h: HudState; game: Game | null }) {
  const [, bump] = useState(0);
  const [legend, setLegend] = useState(() => window.innerWidth >= 640);
  const cv = useRef<HTMLCanvasElement>(null);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(0); const pinch = useRef(0);
  useEffect(() => {
    if (!h.map || !game) return;
    let raf = 0;
    const fit = () => { const c = cv.current; if (!c) return; const d = Math.min(2, window.devicePixelRatio || 1); const w = Math.round(c.clientWidth * d), hh = Math.round(c.clientHeight * d); if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; } };
    const loop = () => { fit(); if (cv.current) game.drawFullMap(cv.current); raf = requestAnimationFrame(loop); };
    loop();
    const onKey = (e: KeyboardEvent) => { if (e.code === 'Escape' || e.code === 'KeyN') { game.toggleMap(false); e.preventDefault(); } };
    window.addEventListener('keydown', onKey, true);
    return () => { cancelAnimationFrame(raf); window.removeEventListener('keydown', onKey, true); };
  }, [h.map, game]);
  if (!h.map || !game) return null;
  const scale = () => { const c = cv.current!; return c.width / c.clientWidth; };
  const down = (e: React.PointerEvent) => { (e.target as Element).setPointerCapture(e.pointerId); ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved.current = 0; pinch.current = 0; };
  const move = (e: React.PointerEvent) => {
    const m = ptrs.current, prev = m.get(e.pointerId); if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY }; m.set(e.pointerId, cur);
    if (m.size === 2) {
      const [a, b] = [...m.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current > 0) game.mapZoom(d / pinch.current, cv.current!); pinch.current = d; moved.current = 99; return;
    }
    const dx = cur.x - prev.x, dy = cur.y - prev.y; moved.current += Math.abs(dx) + Math.abs(dy);
    if (moved.current > 8) game.mapPan(dx * scale(), dy * scale());
  };
  const up = (e: React.PointerEvent) => {
    const had = ptrs.current.delete(e.pointerId);
    if (had && ptrs.current.size === 0 && moved.current <= 8) {
      const r = cv.current!.getBoundingClientRect(), k = scale(); game.mapTap((e.clientX - r.left) * k, (e.clientY - r.top) * k, cv.current!);
    }
    pinch.current = 0;
  };
  const row = 'flex w-full items-center gap-2 rounded-full border border-white/10 bg-black/75 px-4 py-2 text-left text-[15px] font-bold tracking-wide text-white active:scale-95';
  const dist = h.gps ? (h.gps.dist >= 1000 ? (h.gps.dist / 1000).toFixed(1) + ' km' : h.gps.dist + ' m') : '';
  const present = new Set(game.spots.map((sp) => spotCat(game, sp.id)));
  if (game.pins.length) present.add('pins');
  const groups = MAP_GROUPS.filter((g) => present.has(g.k));
  const gpsButton = () => {
    if (h.gps?.wp) game.clearWaypoint();
    else game.setWaypoint(game.mapView.x, game.mapView.z);
    bump((n) => n + 1);
  };
  return (
    <div className="absolute inset-0 z-[60] select-none bg-[#08090c]" style={{ fontFamily: 'Rajdhani, system-ui, sans-serif', touchAction: 'none' }}>
      <canvas ref={cv} className="absolute inset-0 h-full w-full" style={{ touchAction: 'none' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onWheel={(e) => game.mapZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, cv.current!)} />
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white/70" />
      <div className="pointer-events-none absolute left-0 top-0 flex items-center gap-2 p-3" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))', paddingLeft: 'max(12px, env(safe-area-inset-left))' }}>
        <button aria-label="Kapat" className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full bg-white text-xl text-black active:scale-95" onClick={() => game.toggleMap(false)}>◀</button>
        <div className="flex h-11 items-center gap-4 rounded-full bg-black/75 px-5 text-white">
          <span className="text-lg font-bold tracking-[0.2em]">HARİTA</span>
          <span className="num text-lg font-bold text-[#5ef2a5]">$ {h.money.toLocaleString('tr-TR')}</span>
        </div>
      </div>
      <div className="pointer-events-none absolute left-0 top-[72px] flex w-44 flex-col" style={{ paddingLeft: 'max(12px, env(safe-area-inset-left))' }}>
        <div className="pointer-events-auto flex flex-col gap-1.5">
          <button className={row} onClick={() => game.mapCenterOnPlayer()}>➤ KONUMUM</button>
          <button className={row} onClick={() => game.mapCenterOnMission()}>◎ GÖREV</button>
          <button className={row} onClick={() => { game.mapAddPin(); bump((n) => n + 1); }}>● PİN EKLE</button>
        </div>
        <div className="pointer-events-auto mt-2 flex gap-2">
          <button aria-label="Yakınlaştır" className="h-10 w-10 rounded-full bg-black/75 text-xl font-bold text-white active:scale-95" onClick={() => game.mapZoom(1.35, cv.current!)}>＋</button>
          <button aria-label="Uzaklaştır" className="h-10 w-10 rounded-full bg-black/75 text-xl font-bold text-white active:scale-95" onClick={() => game.mapZoom(1 / 1.35, cv.current!)}>－</button>
        </div>
      </div>
      <div className="pointer-events-none absolute right-0 top-0 flex w-60 max-w-[55vw] flex-col items-end p-3" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))', paddingRight: 'max(12px, env(safe-area-inset-right))' }}>
        <button className="pointer-events-auto flex h-11 items-center gap-2 rounded-full border border-[#ffa51f] bg-[#5a2313]/90 px-5 text-base font-bold text-white" onClick={() => setLegend((v) => !v)}>
          İşaretçiler <span>{legend ? '▲' : '▼'}</span>
        </button>
        {legend && (
          <div className="pointer-events-auto mt-2 w-full overflow-y-auto rounded-3xl bg-black/70 p-1.5" style={{ maxHeight: 'calc(100vh - 190px)', touchAction: 'pan-y' }}>
            {groups.map((g) => (
              <button key={g.k} className={'mb-0.5 flex w-full items-center justify-end gap-2 rounded-full px-2 py-1 active:bg-white/10 text-[14px] font-bold text-white ' + (game.mapFilter[g.k] ? '' : 'opacity-40 line-through')} onClick={() => { game.mapToggleFilter(g.k); bump((n) => n + 1); }}>
                <span className="truncate">{g.label}</span>
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm text-black" style={{ background: g.color }}>{g.icon}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 flex items-end justify-between gap-2 p-3" style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))', paddingLeft: 'max(12px, env(safe-area-inset-left))', paddingRight: 'max(12px, env(safe-area-inset-right))' }}>
        <div className="rounded-full bg-black/75 px-5 py-2 text-white">
          {h.gps ? (
            <><span className="text-xl font-bold text-[#ffa51f]">{h.gps.eta} dk</span> <span className="text-base text-white/80">· {dist} · {h.gps.wp ? 'Waypoint' : 'Görev hedefi'}</span></>
          ) : (
            <span className="text-sm text-white/70">Dokun: hedef koy · Sürükle: kaydır</span>
          )}
        </div>
        <button className="pointer-events-auto flex h-14 shrink-0 items-center gap-2 rounded-full border border-white/10 bg-black/80 px-7 text-xl font-bold tracking-wide text-white active:scale-95" onClick={gpsButton}>
          <span className="text-[#ffd23f]">●</span> {h.gps?.wp ? "GPS'İ SİL" : "GPS'İ AYARLA"}
        </button>
      </div>
    </div>
  );
}
