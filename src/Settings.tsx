// Sekmeli ayarlar: Grafik / Ses / Kontroller / Oyun. Menü ve telefon aynı paneli kullanır.
// Grafik bölümü tek kaynaktan gelir (`ui/GfxPanel`): duraklatma ekranı ile aynı aralıklar.
import { useState } from 'react';
import type { Game } from './game/Game';
import type { HudState } from './game/types';
import { DEFAULT_BINDS, BIND_LABELS } from './game/input';
import { Controls } from './Hud';
import { GfxPanel } from './ui/GfxPanel';
import { Icon } from './ui/icons';
import { Action, Chip, ConfirmRow, SectionTitle, Slider, Tabs, ToggleRow, useConfirm } from './ui/kit';
import { keyName, money as fmtMoney, VERSION } from './ui/format';

const TABS = [['gfx', 'Grafik'], ['snd', 'Ses'], ['ctl', 'Kontroller'], ['game', 'Oyun']] as const;
type Tab = (typeof TABS)[number][0];

export function SettingsPanel({ game, h, onDownload }: { game: Game | null; h: HudState; onDownload?: () => void }) {
  const [tab, setTab] = useState<Tab>('gfx');
  const [cap, setCap] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const c = useConfirm();
  const touch = !!game?.isTouch;
  const o = h.opts, v = h.vol, b = h.binds;
  const rebind = (a: string) => { if (!game) return; setCap(a); game.captureBind = (code) => { setCap(null); if (code !== 'Escape') game.setBind(a, code); }; };
  return (
    <div className="text-white">
      <Tabs items={TABS} value={tab} onChange={setTab} />

      {tab === 'gfx' && <GfxPanel game={game} h={h} />}

      {tab === 'snd' && (
        <div className="space-y-1">
          <ToggleRow label="Tüm sesler" hint="Kapatınca müzik, efekt ve ortam susar" icon={h.muted ? 'volumeOff' : 'volume'}
            on={!h.muted} onChange={() => game?.setMuted(!h.muted)} />
          <SectionTitle icon="radio">KARIŞIM</SectionTitle>
          <Slider label="Müzik / radyo" v={v?.music ?? 1} on={(n) => game?.setVol('music', n)} />
          <Slider label="Efektler (silah, araç…)" v={v?.sfx ?? 1} on={(n) => game?.setVol('sfx', n)} />
          <Slider label="Ortam (deniz, yağmur, şehir)" v={v?.amb ?? 1} on={(n) => game?.setVol('amb', n)} />
        </div>
      )}

      {tab === 'ctl' && (
        <div className="space-y-2">
          <SectionTitle icon="phone">ARAYÜZ</SectionTitle>
          <Slider label="Mini harita boyutu" v={o?.miniScale ?? 1} min={0.7} max={1.4} step={0.1} on={(n) => game?.setOpt('miniScale', n)} fmt={(n) => n.toFixed(1) + '×'} />
          {touch ? (
            <>
              <SectionTitle icon="hand">DOKUNMATİK</SectionTitle>
              <Slider label="Buton boyutu" v={o?.btnSize ?? 1} min={0.8} max={1.35} step={0.05} on={(n) => game?.setOpt('btnSize', n)} fmt={(n) => n.toFixed(2) + '×'} />
              <Slider label="Buton şeffaflığı" v={o?.btnAlpha ?? 0.78} min={0.35} max={1} step={0.05} on={(n) => game?.setOpt('btnAlpha', n)} />
              <ToggleRow label="Sol el düzeni" hint="Aksiyon butonları sola, joystick sağa geçer" icon="swap"
                on={!!o?.lefty} onChange={() => game?.setOpt('lefty', !o?.lefty)} />
              <SectionTitle icon="car">ARAÇ SÜRÜŞÜ</SectionTitle>
              <ToggleRow label="Otomatik gaz" hint="Gaz basılı kalır; yalnız FREN ve direksiyon" icon="car"
                on={!!o?.autoGas} onChange={() => game?.setOpt('autoGas', !o?.autoGas)} />
              <ToggleRow label="Direksiyon yardımı" hint="Hız arttıkça direksiyon duyarlılığı düşer" icon="target"
                on={!!o?.assist} onChange={() => game?.setOpt('assist', !o?.assist)} />
              <ToggleRow label="Eğimle direksiyon" hint="Telefonu çevirerek dön (sensör izni gerekir)" icon="swap"
                on={!!o?.tilt} onChange={() => game?.setOpt('tilt', !o?.tilt)} />
              <Slider label="Kamera hassasiyeti" v={o?.sens ?? 1} min={0.4} max={2} step={0.1} on={(n) => game?.setOpt('sens', n)} fmt={(n) => n.toFixed(1) + '×'} />
            </>
          ) : (
            <>
              <div className="flex items-center justify-between">
                <SectionTitle icon="frame">TUŞ ATAMA — satıra dokun, sonra yeni tuşa bas (Esc = iptal)</SectionTitle>
                <Chip onClick={() => game?.resetBinds()}>Varsayılan</Chip>
              </div>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {Object.keys(DEFAULT_BINDS).map((a) => (
                  <button key={a} onClick={() => rebind(a)}
                    className="flex min-h-[44px] items-center justify-between gap-2 rounded-xl bg-white/10 px-3 py-1.5 text-left text-[15px] hover:bg-white/20">
                    <span className="truncate opacity-80">{BIND_LABELS[a]}</span>
                    <span className={'ml-2 min-w-[72px] shrink-0 rounded border px-2 py-0.5 text-center text-[12px] font-bold ' + (cap === a ? 'animate-pulse border-neon bg-neon/40' : 'border-white/30 bg-black/30')}>
                      {cap === a ? 'TUŞA BAS…' : keyName(b?.[a] ?? DEFAULT_BINDS[a])}
                    </span>
                  </button>
                ))}
              </div>
              <SectionTitle icon="info">DİĞER (SABİT)</SectionTitle>
              <Controls />
            </>
          )}
        </div>
      )}

      {tab === 'game' && (
        <div className="space-y-2">
          <Slider label="Gün/gece hızı" v={o?.dayRate ?? 1} min={0.25} max={4} step={0.25} on={(n) => game?.setOpt('dayRate', n)} fmt={(n) => n.toFixed(2) + '×'} />
          <ToggleRow label="Kamera sarsıntısı" icon="frame" on={!!o?.shake} onChange={() => game?.setOpt('shake', !o?.shake)} />
          <SectionTitle icon="save">KAYIT SLOTLARI</SectionTitle>
          {[1, 2, 3].map((i) => {
            const s = game?.slots()[i - 1] ?? null;
            const bump = () => setTick((t) => t + 1);
            return (
              <div key={i} className="rounded-xl border border-white/10 bg-white/[0.07] px-3 py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2 text-[14px]">
                    <Icon name="save" size={16} className="text-white/50" />
                    <span className="min-w-0">
                      Slot {i}
                      <span className="block text-[11px] opacity-60">
                        {s ? `${new Date(s.t).toLocaleString('tr-TR')} · ${fmtMoney(s.money)} · görev ${s.mIdx + 1}` : 'boş'}
                      </span>
                    </span>
                  </span>
                  <span className="flex shrink-0 gap-1.5">
                    <Action size="sm" icon="save" onClick={() => c.request('save-' + i)}>Kaydet</Action>
                    <Action size="sm" icon="upload" disabled={!s} onClick={() => c.request('load-' + i)}>Yükle</Action>
                    <Action size="sm" variant="danger" icon="trash" disabled={!s} onClick={() => c.request('del-' + i)} title="Slotu sil" />
                  </span>
                </div>
                {c.is('save-' + i) && (
                  <ConfirmRow text={s ? `Slot ${i} üzerine yazılsın mı? (${new Date(s.t).toLocaleString('tr-TR')})` : `Slot ${i} kaydedilsin mi?`}
                    confirmLabel="KAYDET" onConfirm={() => { game?.saveSlot(i); c.clear(); bump(); }} onCancel={c.clear} />
                )}
                {c.is('load-' + i) && (
                  <ConfirmRow text={`Slot ${i} yüklensin mi? Kaydedilmemiş ilerleme gider.`}
                    confirmLabel="YÜKLE" onConfirm={() => { game?.loadSlot(i); c.clear(); bump(); }} onCancel={c.clear} />
                )}
                {c.is('del-' + i) && (
                  <ConfirmRow text={`Slot ${i} kalıcı olarak silinsin mi? (yedeğiyle birlikte)`}
                    confirmLabel="SİL" onConfirm={() => { game?.deleteSlot(i); c.clear(); bump(); }} onCancel={c.clear} />
                )}
              </div>
            );
          })}
          {onDownload && <Action full icon="download" onClick={onDownload}>Kaydı dosyaya indir</Action>}
          <div className="pt-1 text-[11px] opacity-50">v{VERSION} · otomatik kayıt açık · bozuk kayıt yedeğe düşer</div>
        </div>
      )}
    </div>
  );
}
