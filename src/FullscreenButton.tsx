// Mobil tam ekran düğmesi: tarayıcı çubuklarını gizler, yatay kilidi dener.
// Aynı düğme tam ekranda "ÇIK" olur. Hatalar yutulur, hiçbir zaman çökmez.
import { useEffect, useState } from 'react';

type FsDoc = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  msFullscreenElement?: Element | null;
  msExitFullscreen?: () => Promise<void> | void;
  mozFullScreenElement?: Element | null;
  mozCancelFullScreen?: () => Promise<void> | void;
};
type FsEl = HTMLElement & {
  webkitRequestFullscreen?: () => Promise<void> | void;
  msRequestFullscreen?: () => Promise<void> | void;
  mozRequestFullScreen?: () => Promise<void> | void;
};

const isMobile = () => {
  if (typeof navigator === 'undefined') return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints ?? 0) > 1;
};

const isOn = () => {
  const d = document as FsDoc;
  return !!(document.fullscreenElement || d.webkitFullscreenElement || d.msFullscreenElement || d.mozFullScreenElement);
};

export function FullscreenButton() {
  const [on, setOn] = useState(false);
  const [ok] = useState(() => isMobile());

  useEffect(() => {
    if (!ok) return;
    const sync = () => { try { setOn(isOn()); } catch { /* */ } };
    sync();
    const events = ['fullscreenchange', 'webkitfullscreenchange', 'msfullscreenchange', 'mozfullscreenchange'];
    for (const ev of events) document.addEventListener(ev, sync);
    window.addEventListener('orientationchange', sync);
    return () => {
      for (const ev of events) document.removeEventListener(ev, sync);
      window.removeEventListener('orientationchange', sync);
    };
  }, [ok]);

  const enter = async () => {
    const el = document.documentElement as FsEl;
    try {
      if (el.requestFullscreen) {
        try { await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions); }
        catch { try { await el.requestFullscreen(); } catch { /* */ } }
      } else if (el.webkitRequestFullscreen) { try { await el.webkitRequestFullscreen(); } catch { /* */ } }
      else if (el.msRequestFullscreen) { try { await el.msRequestFullscreen(); } catch { /* */ } }
      else if (el.mozRequestFullScreen) { try { await el.mozRequestFullScreen(); } catch { /* */ } }
    } catch { /* kullanıcı reddetti veya tarayıcı izin vermedi */ }
    try {
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      if (o?.lock) { try { await o.lock('landscape'); } catch { /* */ } }
    } catch { /* */ }
    try { setOn(isOn()); } catch { /* */ }
  };

  const exit = async () => {
    const d = document as FsDoc;
    try {
      if (document.exitFullscreen) { try { await document.exitFullscreen(); } catch { /* */ } }
      else if (d.webkitExitFullscreen) { try { await d.webkitExitFullscreen(); } catch { /* */ } }
      else if (d.msExitFullscreen) { try { await d.msExitFullscreen(); } catch { /* */ } }
      else if (d.mozCancelFullScreen) { try { await d.mozCancelFullScreen(); } catch { /* */ } }
    } catch { /* zaten çıkılmış */ }
    try {
      const o = screen.orientation as ScreenOrientation & { unlock?: () => void };
      if (o?.unlock) o.unlock();
    } catch { /* */ }
    try { setOn(isOn()); } catch { /* */ }
  };

  if (!ok) return null;

  return (
    <button
      type="button"
      onClick={on ? exit : enter}
      aria-label={on ? 'Tam ekrandan çık' : 'Tam ekran'}
      title={on ? 'Tam ekrandan çık' : 'Tam ekran'}
      className="pointer-events-auto absolute right-3 top-3 z-[60] flex h-11 min-w-[44px] items-center gap-1.5 rounded-full border border-white/30 bg-black/70 px-3.5 text-[12px] font-bold tracking-wider text-white shadow-lg backdrop-blur-sm transition active:scale-95 hover:bg-white/20"
      style={{ top: 'max(12px, env(safe-area-inset-top))', right: 'max(12px, env(safe-area-inset-right))' }}
    >
      {on ? (
        <>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6" />
          </svg>
          ÇIK
        </>
      ) : (
        <>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" />
          </svg>
          TAM EKRAN
        </>
      )}
    </button>
  );
}