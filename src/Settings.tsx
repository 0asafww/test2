// Sekmeli ayarlar: Grafik / Ses / Kontroller / Oyun. Menü ve telefon uygulaması aynı paneli kullanır.
import { useState } from 'react';
import type { Game } from './game/Game';
import type { HudState } from './game/types';
import { Game as G } from './game/Game';
import { Controls } from './Hud';

const TABS = [['gfx', 'Grafik'], ['snd', 'Ses'], ['ctl', 'Kontroller'], ['game', 'Oyun']] as const;
type Tab = (typeof TABS)[number][0];
const keyName = (c: string) => c.replace('Key', '').replace('Digit', '').replace('Left', ' Sol').replace('Right', ' Sağ').replace('Arrow', '→ ').toUpperCase();

function Slider({ label, v, min = 0, max = 1, step = 0.05, on, fmt }: { label: string; v: number; min?: number; max?: number; step?: number; on: (n: number) => void; fmt?: (n: number) => string }) {
  return (
    <label className="flex items-center gap-3 py-1.5 text-[15px]">
      <span className="w-40 shrink-0 opacity-80">{label}</span>
      <input type="range" min={min} max={max} step={step} value={v} onChange={(e) => on(parseFloat(e.target.value))} className="h-2 flex-1 accent-pink-500" />
      <span className="w-12 text-right tabular-nums opacity-70">{fmt ? fmt(v) : Math.round(v * 100) + '%'}</span>
    </label>
  );
}

export function SettingsPanel({ game, h, light = false, onDownload }: { game: Game | null; h: HudState; light?: boolean; onDownload?: () => void }) {
  const [tab, setTab] = useState<Tab>('gfx');
  const [cap, setCap] = useState<string | null>(null);
  const [, setSlotTick] = useState(0);
  const touch = !!game?.isTouch;
  const o = h.opts, v = h.vol, b = h.binds;
  const chip = (on: boolean) => 'rounded-full px-4 py-1.5 text-[15px] font-semibold transition ' + (on ? 'bg-pink-500 text-white' : light ? 'bg-white/20' : 'bg-white/10 hover:bg-white/20');
  const tgl = (label: string, on: boolean, fn: () => void, hint?: string) => (
    <button onClick={fn} className="flex w-full items-center justify-between rounded-xl bg-white/10 px-4 py-2.5 text-left text-[15px]">
      <span>{label}{hint && <span className="block text-[12px] opacity-60">{hint}</span>}</span>
      <span className={'ml-3 rounded-full px-3 py-0.5 text-[13px] font-bold ' + (on ? 'bg-emerald-500' : 'bg-white/20')}>{on ? 'AÇIK' : 'KAPALI'}</span>
    </button>
  );
  const rebind = (a: string) => { if (!game) return; setCap(a); game.captureBind = (code) => { setCap(null); if (code !== 'Escape') game.setBind(a, code); }; };
  return (
    <div className="text-white" style={{ fontFamily: "'Rajdhani', system-ui, sans-serif" }}>
      <div className="mb-3 flex flex-wrap gap-2">{TABS.map(([k, l]) => <button key={k} className={chip(tab === k)} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'gfx' && (
        <div className="space-y-2">
          <div className="text-[12px] tracking-widest opacity-60">KALİTE ÖN AYARI</div>
          <div className="flex flex-wrap gap-2">
            {(['low', 'medium', 'high'] as const).map((p) => <button key={p} className={chip(h.gfx.preset === p)} onClick={() => game?.setPreset(p)}>{p === 'low' ? 'Düşük' : p === 'medium' ? 'Orta' : 'Yüksek'}</button>)}
          </div>
          <div className="rounded-xl bg-white/5 px-4 py-2.5 text-[13px] opacity-70">Çözünürlük sabittir; FPS düşünce otomatik düşürülmez. Profil ve ölçek yalnızca siz değiştirirsiniz.</div>
          <Slider label="Çözünürlük ölçeği" v={h.gfx.scale} min={0.5} max={1.25} step={0.05} on={(n) => game?.setGfx({ scale: n })} />
          <div className="text-[12px] tracking-widest opacity-60">GÖLGE</div>
          <div className="flex gap-2">{[['Kapalı', 0], ['Orta', 1], ['Yüksek', 2], ['Çok yüksek', 3]].map(([l, n]) => <button key={l as string} className={chip(h.gfx.shadows === n)} onClick={() => game?.setGfx({ shadows: n as number })}>{l}</button>)}</div>
          {tgl('Bloom (parlama)', h.gfx.bloom, () => game?.setGfx({ bloom: !h.gfx.bloom }))}
        </div>
      )}
      {tab === 'snd' && (
        <div className="space-y-1">
          {tgl('Tüm sesler', !h.muted, () => game?.setMuted(!h.muted))}
          <Slider label="Müzik / radyo" v={v?.music ?? 1} on={(n) => game?.setVol('music', n)} />
          <Slider label="Efektler (silah, araç…)" v={v?.sfx ?? 1} on={(n) => game?.setVol('sfx', n)} />
          <Slider label="Ortam (deniz, yağmur, şehir)" v={v?.amb ?? 1} on={(n) => game?.setVol('amb', n)} />
        </div>
      )}
      {tab === 'ctl' && (
        <div className="space-y-2">
          {touch ? (
            <>
              <div className="text-[12px] tracking-widest opacity-60">MOBİL SÜRÜŞ</div>
              {tgl('Otomatik gaz', !!o?.autoGas, () => game?.setOpt('autoGas', !o?.autoGas), 'Gaz basılı kalır; sadece FREN ve direksiyon')}
              {tgl('Direksiyon yardımı', !!o?.assist, () => game?.setOpt('assist', !o?.assist), 'Hız arttıkça direksiyon duyarlılığı düşer')}
              {tgl('Eğimle direksiyon', !!o?.tilt, () => game?.setOpt('tilt', !o?.tilt), 'Telefonu çevirerek dön (sensör izni gerekebilir)')}
              <Slider label="Kamera hassasiyeti" v={o?.sens ?? 1} min={0.4} max={2} step={0.1} on={(n) => game?.setOpt('sens', n)} fmt={(n) => n.toFixed(1) + '×'} />
              <p className="text-[12px] opacity-60">Araçtayken: sol alttaki alanı sağa-sola sürükle = direksiyon; sağ altta GAZ ve FREN.</p>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between"><div className="text-[12px] tracking-widest opacity-60">TUŞ ATAMA — bir satıra tıkla, sonra yeni tuşa bas (Esc = iptal)</div>
                <button className={chip(false)} onClick={() => game?.resetBinds()}>Varsayılan</button></div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {Object.keys(G.DEFAULT_BINDS).map((a) => (
                  <button key={a} onClick={() => rebind(a)} className="flex items-center justify-between rounded-lg bg-white/10 px-3 py-1.5 text-left text-[15px] hover:bg-white/20">
                    <span className="opacity-80">{G.BIND_LABELS[a]}</span>
                    <span className={'min-w-[70px] rounded border px-2 py-0.5 text-center text-[13px] font-bold ' + (cap === a ? 'animate-pulse border-pink-400 bg-pink-500/40' : 'border-white/30 bg-black/30')}>{cap === a ? 'TUŞA BAS…' : keyName(b?.[a] ?? G.DEFAULT_BINDS[a])}</span>
                  </button>
                ))}
              </div>
              <div className="pt-2 text-[12px] tracking-widest opacity-60">DİĞER (SABİT)</div>
              <Controls />
            </>
          )}
        </div>
      )}
      {tab === 'game' && (
        <div className="space-y-2">
          <Slider label="Gün/gece hızı" v={o?.dayRate ?? 1} min={0.25} max={4} step={0.25} on={(n) => game?.setOpt('dayRate', n)} fmt={(n) => n.toFixed(2) + '×'} />
          {tgl('Kamera sarsıntısı', !!o?.shake, () => game?.setOpt('shake', !o?.shake))}
          <div className="pt-2 text-[12px] tracking-widest opacity-60">KAYIT SLOTLARI</div>
          {[1, 2, 3].map((i) => {
            const s = game?.slots()[i - 1] ?? null;
            return (
              <div key={i} className="flex items-center justify-between rounded-xl bg-white/10 px-3 py-2 text-[14px]">
                <span>Slot {i}<span className="block text-[11px] opacity-60">{s ? `${new Date(s.t).toLocaleString('tr-TR')} · $${s.money}` : 'boş'}</span></span>
                <span className="flex gap-2">
                  <button className="rounded-lg bg-white/15 px-3 py-1 text-[13px] hover:bg-white/25" onClick={() => { game?.saveSlot(i); setSlotTick((t) => t + 1); }}>Kaydet</button>
                  <button className="rounded-lg bg-white/15 px-3 py-1 text-[13px] hover:bg-white/25 disabled:opacity-40" onClick={() => { game?.loadSlot(i); setSlotTick((t) => t + 1); }} disabled={!s}>Yükle</button>
                </span>
              </div>
            );
          })}
          {onDownload && <button onClick={onDownload} className={chip(false) + ' w-full !rounded-xl !py-2.5'}>Kaydı dosyaya indir</button>}
        </div>
      )}
    </div>
  );
}
