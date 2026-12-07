// Tam ekran harita (Google Maps tarzı): sürükle, yakınlaştır, dokun → waypoint, rota + mesafe/süre.
import { useEffect, useRef, useState } from 'react';
import type { Game } from './game/Game';
import type { HudState } from './game/types';

export function MapView({ h, game }: { h: HudState; game: Game | null }) {
  const [, bump] = useState(0);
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
  const btn = 'pointer-events-auto rounded-full bg-white/95 px-4 py-2 text-[15px] font-semibold text-slate-800 shadow-lg active:scale-95';
  const dist = h.gps ? (h.gps.dist >= 1000 ? (h.gps.dist / 1000).toFixed(1) + ' km' : h.gps.dist + ' m') : '';
  return (
    <div className="absolute inset-0 z-[60] select-none bg-[#0a2a44]" style={{ fontFamily: 'Rajdhani, system-ui, sans-serif', touchAction: 'none' }}>
      <canvas ref={cv} className="absolute inset-0 h-full w-full" style={{ touchAction: 'none' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onWheel={(e) => game.mapZoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, cv.current!)} />
      <div className="pointer-events-none absolute left-0 right-0 top-0 flex items-start justify-between p-3" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
        <div className="pointer-events-auto rounded-2xl bg-white/95 px-4 py-2 text-slate-800 shadow-lg">
          <div className="text-lg font-bold leading-tight">Harita</div>
          <div className="text-xs text-slate-500">Dokun: waypoint koy · Sürükle: kaydır · Sıkıştır: yakınlaş</div>
        </div>
        <button className={btn} onClick={() => game.toggleMap(false)}>✕ Kapat</button>
      </div>
      <div className="pointer-events-none absolute bottom-0 left-0 right-0 flex flex-col gap-2 p-3" style={{ paddingBottom: 'max(14px, env(safe-area-inset-bottom))' }}>
        {h.gps && (
          <div className="pointer-events-auto self-center rounded-2xl bg-white/95 px-5 py-2 text-slate-800 shadow-lg">
            <span className="text-2xl font-bold text-[#1a73e8]">{h.gps.eta} dk</span> <span className="text-lg text-slate-600">· {dist}</span>
            <span className="ml-2 text-sm text-slate-500">{h.gps.wp ? 'Waypoint' : 'Görev hedefi'}</span>
          </div>
        )}
        <div className="flex flex-wrap justify-center gap-2">
          <button className={btn} onClick={() => game.mapCenterOnPlayer()}>📍 Konumum</button>
          <button className={btn} onClick={() => game.mapCenterOnMission()}>🎯 Görev</button>
          <button className={btn} onClick={() => { game.mapAddPin(); bump((n) => n + 1); }}>📌 Pin</button>
          {([['service', '🏥 Hizmet'], ['mission', '🏁 Aktivite'], ['fun', '🎮 Eğlence'], ['pins', '📌 Pinler']] as const).map(([k, l]) => (
            <button key={k} className={btn + (game.mapFilter[k] ? '' : ' !bg-white/50 !text-slate-500 line-through')} onClick={() => { game.mapToggleFilter(k); bump((n) => n + 1); }}>{l}</button>
          ))}
          <button className={btn} onClick={() => game.mapZoom(1.35, cv.current!)}>＋</button>
          <button className={btn} onClick={() => game.mapZoom(1 / 1.35, cv.current!)}>－</button>
          {h.gps?.wp && <button className={btn + ' !bg-[#ea4335] !text-white'} onClick={() => game.clearWaypoint()}>Waypoint sil</button>}
        </div>
      </div>
    </div>
  );
}
