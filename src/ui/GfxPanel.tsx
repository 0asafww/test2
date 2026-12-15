// Grafik ayarları: tek panel. Duraklatma ekranı ve Ayarlar > Grafik aynı bileşeni kullanır
// (eskiden iki ayrı panel vardı ve aralıkları farklıydı: 50–100 / 50–125, gölge 0–2 / 0–3).
import type { Game } from '../game/Game';
import type { HudState } from '../game/types';
import { Chip, SectionTitle, Slider, ToggleRow } from './kit';
import { Icon } from './icons';

export const SHADOW_LABELS: [string, number][] = [['Kapalı', 0], ['Orta', 1], ['Yüksek', 2], ['Çok yüksek', 3]];

export function GfxPanel({ game, h }: { game: Game | null; h: HudState }) {
  const g = h.gfx;
  const preset = g.preset;
  return (
    <div className="space-y-2.5">
      <SectionTitle icon="frame">KALİTE ÖN AYARI</SectionTitle>
      <div className="flex flex-wrap gap-1.5">
        {(['lowest', 'low', 'medium', 'high'] as const).map((p) => (
          <Chip key={p} on={preset === p} onClick={() => game?.setPreset(p as 'lowest' | 'low' | 'medium' | 'high')}>
            {p === 'lowest' ? 'En düşük' : p === 'low' ? 'Düşük' : p === 'medium' ? 'Orta' : 'Yüksek'}
          </Chip>
        ))}
        {preset === 'custom' && <Chip on>Özel</Chip>}
      </div>
      <Slider label="Çözünürlük ölçeği" v={g.scale} min={0.5} max={1.25} step={0.05} on={(n) => game?.setGfx({ scale: n })} />
      <SectionTitle icon="frame">DOKU KALİTESİ</SectionTitle>
      <div className="flex flex-wrap gap-1.5">
        {([['Düşük', 256], ['Orta', 512]] as [string, number][]).map(([l, n]) => (
          <Chip key={n} on={g.tex === n} onClick={() => game?.setGfx({ tex: n })}>{l}</Chip>
        ))}
        {h.touch && <Chip on={false} onClick={() => game?.setGfx({ tex: 512 })}>Yüksek (masaüstü)</Chip>}
        {!h.touch && (
          <Chip on={g.tex === 1024} onClick={() => game?.setGfx({ tex: 1024 })}>Yüksek</Chip>
        )}
      </div>
      <div className="px-1 text-[11px] leading-snug opacity-60">
        {h.touch
          ? 'Telefonda Yüksek (1024) kapalı: iOS bellek baskısında dokular bozuluyor. Düşük = en akıcı.'
          : 'Yüksek (1024) yalnız güçlü GPU için. Değişiklik oyunu yeniden açınca tam uygulanır.'}
      </div>
      <SectionTitle icon="eye">GÖLGE</SectionTitle>
      <div className="flex flex-wrap gap-1.5">
        {SHADOW_LABELS.map(([l, n]) => (
          <Chip key={l} on={g.shadows === n} onClick={() => game?.setGfx({ shadows: n })}>{l}</Chip>
        ))}
      </div>
      <ToggleRow label="Bloom (parlama)" hint="Neon tabela ve farların parlama geçişi" icon="sun"
        on={g.bloom} onChange={() => game?.setGfx({ bloom: !g.bloom })} />
      <ToggleRow label="Ortam oklüzyonu (AO)" hint="Nesnelerin birleşim yerlerinde yumuşak gölge" icon="eye"
        on={g.ao} onChange={() => game?.setGfx({ ao: !g.ao })} />
      <ToggleRow label="Yansıma (SSR)" hint="Cam ve ıslak yüzeylerde yansıma" icon="eye"
        on={g.ssr} onChange={() => game?.setGfx({ ssr: !g.ssr })} />
      <ToggleRow label="Hacimli bulutlar" hint="Gökyüzünde hareketli bulut katmanı" icon="sun"
        on={g.clouds} onChange={() => game?.setGfx({ clouds: !g.clouds })} />
      <ToggleRow label="Işık huzmeleri" hint="Güneş ışınları (godrays)" icon="sun"
        on={g.godrays} onChange={() => game?.setGfx({ godrays: !g.godrays })} />
      <ToggleRow label="Rüzgâr (ağaç/çim)" hint="Ağaç ve çimde rüzgâr salınımı" icon="waves"
        on={g.wind} onChange={() => game?.setGfx({ wind: !g.wind })} />
      <div className="flex items-center gap-2">
        <span className="text-[11px] opacity-70">Su kalitesi:</span>
        {([['Düşük', 0], ['Orta', 1], ['Yüksek', 2]] as [string, number][]).map(([l, n]) => (
          <Chip key={n} on={g.waterQ === n} onClick={() => game?.setGfx({ waterQ: n })}>{l}</Chip>
        ))}
      </div>
      <div className="flex items-start gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-[12px] leading-snug opacity-70">
        <Icon name="info" size={16} className="mt-0.5 shrink-0" />
        <span>Kalite kendiliğinden düşmez: ölçek ve gölge yalnız senin seçiminle değişir. Ölçüm için F3 (masaüstü) ya da sol üst köşeye 5 hızlı dokunuş.</span>
      </div>
    </div>
  );
}
