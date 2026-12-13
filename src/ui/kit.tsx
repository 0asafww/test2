// Ortak arayüz kiti: tek panel, tek düğme, tek satır, tek ölçer.
// Menü, duraklatma, dükkân ve telefon aynı görsel dili kullanır (eskiden her biri kendi stilini yazıyordu).
import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';

const FONT = "'Bebas Neue', Impact, 'Arial Narrow Bold', sans-serif";
const BODY = "'Rajdhani', 'Segoe UI', system-ui, sans-serif";
export { FONT, BODY };

/** Çentik/ev çubuğu payı: paneller kenara yapışmasın. */
export function safe(side: 'top' | 'right' | 'bottom' | 'left', px = 12): string {
  return `max(${px}px, env(safe-area-inset-${side}))`;
}

export function Panel({ children, title, sub, icon, onClose, width = 560, className = '' }: {
  children: ReactNode; title?: string; sub?: string; icon?: IconName; onClose?: () => void; width?: number; className?: string;
}) {
  return (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/70 p-3 backdrop-blur-sm"
      role="presentation" onClick={onClose} style={{ paddingTop: safe('top'), paddingBottom: safe('bottom') }}>
      <div role="dialog" aria-modal="true" aria-label={title || 'Panel'}
        onClick={(e) => e.stopPropagation()}
        className={'max-h-full w-full overflow-y-auto rounded-2xl border border-white/15 bg-[#0d0620]/95 p-4 text-white shadow-[0_24px_70px_rgba(0,0,0,0.65)] sm:p-5 ' + className}
        style={{ maxWidth: width, fontFamily: BODY }}>
        {(title || onClose) && (
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex items-center gap-2">
              {icon && <Icon name={icon} size={26} className="text-neon" />}
              <div>
                {title && <div className="text-3xl leading-none tracking-widest" style={{ fontFamily: FONT }}>{title}</div>}
                {sub && <div className="mt-0.5 text-[13px] leading-tight opacity-65">{sub}</div>}
              </div>
            </div>
            {onClose && (
              <button onClick={onClose} aria-label="Kapat"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/10 text-white/80 transition hover:bg-white/20 active:scale-95">
                <Icon name="close" size={22} />
              </button>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'mint';
const VARIANT: Record<Variant, string> = {
  primary: 'border-neon/70 bg-neon/30 text-white hover:bg-neon/45',
  secondary: 'border-white/25 bg-white/10 text-white hover:bg-white/20',
  ghost: 'border-transparent bg-transparent text-white/70 hover:bg-white/10',
  danger: 'border-red-400/60 bg-red-500/25 text-white hover:bg-red-500/40',
  mint: 'border-mint/60 bg-mint/20 text-white hover:bg-mint/35',
};

export function Action({ children, onClick, icon, variant = 'secondary', disabled, full, size = 'md', title }: {
  children?: ReactNode; onClick?: () => void; icon?: IconName; variant?: Variant; disabled?: boolean; full?: boolean; size?: 'sm' | 'md' | 'lg'; title?: string;
}) {
  const pad = size === 'sm' ? 'px-3 py-1.5 text-[13px]' : size === 'lg' ? 'px-6 py-3 text-xl' : 'px-4 py-2 text-[15px]';
  const font = size === 'lg' ? { fontFamily: FONT } : undefined;
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title} aria-label={title}
      className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border font-semibold tracking-wide transition active:scale-[0.97] disabled:opacity-40 disabled:active:scale-100 ${VARIANT[variant]} ${pad} ${full ? 'w-full' : ''}`}
      style={font}>
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 20} />}
      {children && <span>{children}</span>}
    </button>
  );
}

export function Row({ children, onClick, icon, right, active }: { children: ReactNode; onClick?: () => void; icon?: IconName; right?: ReactNode; active?: boolean }) {
  const cls = `flex min-h-[44px] w-full items-center justify-between gap-3 rounded-xl border border-white/10 px-3 py-2 text-left text-[15px] transition ${onClick ? 'enabled:hover:bg-white/15 active:scale-[0.99]' : ''} ${active ? 'bg-white/15' : 'bg-white/[0.07]'}`;
  const body = (
    <>
      <span className="flex min-w-0 items-center gap-2.5">
        {icon && <Icon name={icon} size={19} className="shrink-0 text-white/60" />}
        <span className="min-w-0">{children}</span>
      </span>
      {right}
    </>
  );
  return onClick ? <button type="button" onClick={onClick} className={cls}>{body}</button> : <div className={cls}>{body}</div>;
}

export function ToggleRow({ label, hint, on, onChange, icon }: { label: string; hint?: string; on: boolean; onChange: () => void; icon?: IconName }) {
  return (
    <Row icon={icon} onClick={onChange}
      right={<span className={'ml-2 shrink-0 rounded-full px-3 py-0.5 text-[12px] font-bold ' + (on ? 'bg-mint text-[#07230f]' : 'bg-white/20 text-white/80')}>{on ? 'AÇIK' : 'KAPALI'}</span>}>
      <span className="block">{label}</span>
      {hint && <span className="block text-[12px] leading-tight opacity-55">{hint}</span>}
    </Row>
  );
}

export function Chip({ children, on, onClick, icon }: { children: ReactNode; on?: boolean; onClick?: () => void; icon?: IconName }) {
  return (
    <button type="button" onClick={onClick}
      className={'inline-flex min-h-[36px] items-center gap-1.5 rounded-full px-3.5 py-1 text-[13px] font-semibold transition active:scale-95 ' +
        (on ? 'bg-neon text-white' : 'bg-white/10 text-white/75 hover:bg-white/20')}>
      {icon && <Icon name={icon} size={15} />}
      {children}
    </button>
  );
}

export function Meter({ v, color = 'bg-mint', label, icon, width }: { v: number; color?: string; label?: string; icon?: IconName; width?: number }) {
  const n = Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
  return (
    <div className="flex items-center gap-2" style={width ? { width } : undefined}>
      {icon && <Icon name={icon} size={15} className="shrink-0 text-white/70" />}
      {label && <span className="shrink-0 text-[11px] tracking-widest text-white/55">{label}</span>}
      <div className="h-[7px] min-w-0 flex-1 overflow-hidden rounded-sm border border-black/60 bg-black/55">
        <div className={'h-full transition-all ' + color} style={{ width: n * 100 + '%' }} />
      </div>
    </div>
  );
}

export function SectionTitle({ children, icon }: { children: ReactNode; icon?: IconName }) {
  return (
    <div className="mt-1 mb-1 flex items-center gap-1.5 text-[11px] tracking-[0.22em] text-cyan-300/80">
      {icon && <Icon name={icon} size={13} />}{children}
    </div>
  );
}

/** Ayar kaydırıcısı: değer sağda, dokunma hedefi 44 px. */
export function Slider({ label, v, min = 0, max = 1, step = 0.05, on, fmt }: {
  label: string; v: number; min?: number; max?: number; step?: number; on: (n: number) => void; fmt?: (n: number) => string;
}) {
  return (
    <label className="flex min-h-[44px] items-center gap-3 py-1 text-[15px]">
      <span className="w-36 shrink-0 text-[13px] leading-tight opacity-75">{label}</span>
      <input type="range" min={min} max={max} step={step} value={v} aria-label={label}
        onChange={(e) => on(parseFloat(e.target.value))} className="h-2 min-w-0 flex-1 accent-neon" />
      <span className="num w-12 shrink-0 text-right text-[13px] opacity-70">{fmt ? fmt(v) : Math.round(v * 100) + '%'}</span>
    </label>
  );
}

export function Tabs<T extends string>({ items, value, onChange }: { items: readonly (readonly [T, string])[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="mb-3 flex flex-wrap gap-1.5" role="tablist">
      {items.map(([k, l]) => (
        <button key={k} type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={'min-h-[38px] rounded-full px-3.5 text-[13px] font-semibold transition active:scale-95 ' + (value === k ? 'bg-neon text-white' : 'bg-white/10 text-white/70 hover:bg-white/20')}>
          {l}
        </button>
      ))}
    </div>
  );
}

/** İki adımlı onay: geri alınamaz işlemler (kayıt üzerine yazma, slot silme, tüm parayı yatırma). */
export function useConfirm() {
  const [ask, setAsk] = useState<string | null>(null);
  return {
    ask,
    is: (id: string) => ask === id,
    request: (id: string | null) => setAsk(id),
    clear: () => setAsk(null),
  };
}

export function ConfirmRow({ text, onConfirm, onCancel, confirmLabel = 'ONAYLA' }: { text: string; onConfirm: () => void; onCancel: () => void; confirmLabel?: string }) {
  return (
    <div className="mt-1 rounded-xl border border-amber-300/40 bg-amber-400/10 p-2">
      <div className="px-1 pb-1.5 text-[13px] text-amber-200">{text}</div>
      <div className="flex gap-2">
        <Action size="sm" variant="danger" icon="check" onClick={onConfirm}>{confirmLabel}</Action>
        <Action size="sm" variant="ghost" icon="close" onClick={onCancel}>VAZGEÇ</Action>
      </div>
    </div>
  );
}
