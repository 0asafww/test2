export type QualityPreset = 'lowest' | 'low' | 'medium' | 'high' | 'custom';
export const GFX_VER = 4;
export interface Gfx { preset: QualityPreset; gv: number; scale: number; dpr: number; shadows: number; bloom: boolean; msaa: number; smaa: boolean; lights: number; dist: number; traffic: number; peds: number; tex: number; detail: number; trees: number; fx: number }
export const GFX_PRESETS: Record<'lowest' | 'low' | 'medium' | 'high', Omit<Gfx, 'preset' | 'gv'>> = {
  lowest: { scale: 0.8, dpr: 1, shadows: 0, bloom: false, msaa: 0, smaa: false, lights: 2, dist: 520, traffic: 9, peds: 14, tex: 256, detail: 300, trees: 0.6, fx: 0 },
  low: { scale: 0.92, dpr: 1.25, shadows: 1, bloom: true, msaa: 0, smaa: true, lights: 4, dist: 800, traffic: 18, peds: 28, tex: 512, detail: 420, trees: 0.85, fx: 0 },
  medium: { scale: 1, dpr: 1.5, shadows: 2, bloom: true, msaa: 0, smaa: true, lights: 5, dist: 900, traffic: 24, peds: 36, tex: 512, detail: 480, trees: 1, fx: 1 },
  high: { scale: 1, dpr: 1.5, shadows: 2, bloom: true, msaa: 0, smaa: true, lights: 6, dist: 1100, traffic: 30, peds: 44, tex: 1024, detail: 560, trees: 1, fx: 2 },
};
