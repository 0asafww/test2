export type QualityPreset = 'low' | 'medium' | 'high' | 'custom';
export const GFX_VER = 2;
export interface Gfx { preset: QualityPreset; gv: number; scale: number; shadows: number; bloom: boolean; msaa: number; fxaa: boolean; lights: number; dist: number; traffic: number; peds: number; tex: number; detail: number; trees: number }
export const GFX_PRESETS: Record<'low' | 'medium' | 'high', Omit<Gfx, 'preset' | 'gv'>> = {
  low: { scale: 0.75, shadows: 0, bloom: false, msaa: 0, fxaa: false, lights: 2, dist: 520, traffic: 9, peds: 14, tex: 256, detail: 300, trees: 0.45 },
  medium: { scale: 0.9, shadows: 1, bloom: true, msaa: 0, fxaa: true, lights: 4, dist: 800, traffic: 18, peds: 28, tex: 512, detail: 420, trees: 0.75 },
  high: { scale: 1, shadows: 2, bloom: true, msaa: 2, fxaa: false, lights: 6, dist: 1100, traffic: 28, peds: 42, tex: 1024, detail: 520, trees: 1 },
};
export const MAX_DPR = 1.25;
export function wantsComposer(gf: Pick<Gfx, 'bloom' | 'fxaa' | 'msaa'>) { return gf.bloom || gf.fxaa || gf.msaa > 0; }
