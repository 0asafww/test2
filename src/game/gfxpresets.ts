export type QualityPreset = 'lowest' | 'low' | 'medium' | 'high' | 'custom';
/** Doku kalitesi bütçesi (glbmodels yüklemede okur, gfx ayarı yazar). */
export const TEX = { max: 512 };
export const GFX_VER = 5;
export interface Gfx { preset: QualityPreset; gv: number; scale: number; dpr: number; shadows: number; bloom: boolean; msaa: number; smaa: boolean; lights: number; dist: number; traffic: number; peds: number; tex: number; detail: number; trees: number; ao: boolean; ssr: boolean; clouds: boolean; godrays: boolean; wind: boolean; waterQ: number }
export const GFX_PRESETS: Record<'lowest' | 'low' | 'medium' | 'high', Omit<Gfx, 'preset' | 'gv'>> = {
  lowest: { scale: 0.7, dpr: 1, shadows: 0, bloom: false, msaa: 0, smaa: false, lights: 1, dist: 380, traffic: 5, peds: 8, tex: 256, detail: 220, trees: 0.35, ao: false, ssr: false, clouds: false, godrays: false, wind: false, waterQ: 0 },
  low: { scale: 0.8, dpr: 1, shadows: 0, bloom: false, msaa: 0, smaa: false, lights: 2, dist: 520, traffic: 9, peds: 14, tex: 256, detail: 300, trees: 0.6, ao: false, ssr: false, clouds: false, godrays: false, wind: false, waterQ: 0 },
  medium: { scale: 0.92, dpr: 1.25, shadows: 1, bloom: true, msaa: 0, smaa: true, lights: 4, dist: 800, traffic: 18, peds: 28, tex: 512, detail: 420, trees: 0.85, ao: false, ssr: false, clouds: false, godrays: false, wind: true, waterQ: 1 },
  high: { scale: 1, dpr: 1.5, shadows: 2, bloom: true, msaa: 0, smaa: true, lights: 6, dist: 950, traffic: 22, peds: 32, tex: 1024, detail: 480, trees: 0.95, ao: true, ssr: true, clouds: true, godrays: true, wind: true, waterQ: 2 },
};
