// Tam ekran düğmesi: telefonda tarayıcı çubuklarını gizler, yatayda kilit dener.
// Aynı düğme tam ekranda "ÇIK" olur. Desteklenmeyen tarayıcıda hiç çizilmez.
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

const supported = () => {
  if (typeof document === 'undefined') return false;
  const el = document.documentElement as FsEl;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen || el.mozRequestFullScreen);
};

const isOn = () => {
  const d = document as FsDoc;
  return !!(document.fullscreenElement || d.webkitFullscreenElement || d.msFullscreenElement || d.mozFullScreenElement);
};

export function FullscreenButton({ touch }: { touch?: boolean }) {
  const [on, setOn] = useState(false);
  const [ok] = useState(supported);

  useEffect(() => {
    if (!ok) return;
    const sync = () => setOn(isOn());
    sync();
    document.addEventListener('fullscreenchange', sync);
    document.addEventListener('webkitfullscreenchange', sync);
    document.addEventListener('msfullscreenchange', sync);
    document.addEventListener('mozfullscreenchange', sync);
    return () => {
      document.removeEventListener('fullscreenchange', sync);
      document.removeEventListener('webkitfullscreenchange', sync);
      document.removeEventListener('msfullscreenchange', sync);
      document.removeEventListener('mozfullscreenchange', sync);
    };
  }, [ok]);

  const enter = async () => {
    const el = document.documentElement as FsEl;
    try {
      if (el.requestFullscreen) {
        try { await el.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions); }
        catch { await el.requestFullscreen(); }
      } else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
      else if (el.msRequestFullscreen) await el.msRequestFullscreen();
      else if (el.mozRequestFullScreen) await el.mozRequestFullScreen();
    } catch { /* kullanıcı reddetti veya tarayıcı izin vermedi */ }
    try {
      const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
      if (o?.lock) await o.lock('landscape').catch(() => { /* */ });
    } catch { /* yön kilidi desteklenmiyor */ }
    setOn(isOn());
  };

  const exit = async () => {
    const d = document as FsDoc;
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (d.webkitExitFullscreen) await d.webkitExitFullscreen();
      else if (d.msExitFullscreen) await d.msExitFullscreen();
      else if (d.mozCancelFullScreen) await d.mozCancelFullScreen();
    } catch { /* zaten çıkılmış */ }
    setOn(isOn());
  };

  if (!ok) return null;

  return (
    <button
      type="button"
      onClick={on ? exit : enter}
      aria-label={on ? 'Tam ekrandan çık' : 'Tam ekran'}
      title={on ? 'Tam ekrandan çık' : 'Tam ekran'}
      className="pointer-events-auto absolute right-3 top-3 z-[60] flex h-10 items-center gap-1.5 rounded-full border border-white/25 bg-black/55 px-3 text-[12px] font-bold tracking-wider text-white/90 backdrop-blur-sm transition active:scale-95 hover:bg-white/15"
      style={{ top: 'max(10px, env(safe-area-inset-top))', right: 'max(10px, env(safe-area-inset-right))' }}
    >
      {on ? (
        <>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6" />
          </svg>
          ÇIK
        </>
      ) : (
        <>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M3 9V3h6M21 9V3h-6M3 15v6h6M21 15v6h-6" />
          </svg>
          TAM EKRAN
        </>
      )}
    </button>
  );
}