// Ses tarifleri: hepsi sentez (dosya yok). Her tarif bir "BankCtx" üzerine katman yazar.
// Katmanlar: gövde (tone) + gürültü patlaması (burst) + kuyruk/yankı (rev).
export type Surface = 'stone' | 'sand' | 'grass' | 'wood' | 'metal' | 'wet';

export interface BurstOpts {
  dur: number; type: BiquadFilterType; f0: number; f1?: number; q?: number; vol: number;
  delay?: number; buf?: 'noise' | 'brown'; rev?: number;
}
export interface ToneOpts {
  type: OscillatorType; f0: number; f1?: number; dur: number; vol: number; delay?: number; rev?: number;
}
export interface BankCtx {
  /** Dinleyiciye uzaklık (m) — yakın/uzak katman ve gecikme için. */
  dist: number;
  /** Tur sayacı (round-robin): aynı sesin tekrarını gizler. */
  rr: number;
  noise: AudioBuffer;
  brown: AudioBuffer;
  burst(o: BurstOpts): void;
  tone(o: ToneOpts): void;
}

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Ateşli silah: gövde + çatlak + kuyruk; uzakta hava gecikmesi ve boğuk rapor. */
export function gun(c: BankCtx, kind: number): void {
  const v = c.rr & 3;
  const far = c.dist > 30;
  const dly = far ? Math.min(0.6, c.dist / 343) : 0;
  if (kind === 2) { // SMG: kısa, tiz
    c.burst({ dur: 0.14, type: 'bandpass', f0: 3000 + v * 120, f1: 900, q: 0.9, vol: 0.7, rev: 0.25 });
    c.tone({ type: 'square', f0: 235 + v * 8, f1: 70, dur: 0.09, vol: 0.3 });
    c.tone({ type: 'sine', f0: 145, f1: 52, dur: 0.11, vol: 0.55 });
  } else if (kind === 3) { // pompalı: kalın, uzun
    c.burst({ dur: 0.5, type: 'lowpass', f0: 2400 + v * 90, f1: 190, q: 0.6, vol: 1.05, rev: 0.7 });
    c.tone({ type: 'sine', f0: 108, f1: 26, dur: 0.4, vol: 1.0 });
    c.burst({ dur: 0.09, type: 'highpass', f0: 2100, vol: 0.5 });
    c.burst({ dur: 0.28, type: 'bandpass', f0: 1200, f1: 400, q: 1.2, vol: 0.28, delay: 0.3, rev: 0.5 });
  } else if (kind === 4) { // roket
    c.burst({ dur: 1.0, type: 'lowpass', f0: 480, f1: 1900, q: 0.5, vol: 0.75, rev: 0.4 });
    c.tone({ type: 'sawtooth', f0: 82, f1: 38, dur: 0.5, vol: 0.35 });
  } else if (kind === 0) { // yumruk / boğuşma
    c.burst({ dur: 0.1, type: 'lowpass', f0: 520, vol: 0.45 });
    c.tone({ type: 'sine', f0: 130, f1: 60, dur: 0.08, vol: 0.3 });
  } else { // tabanca: klasik dört katman
    c.burst({ dur: 0.055, type: 'bandpass', f0: 2100 + v * 130, f1: 620, q: 0.7, vol: 0.75 });
    c.tone({ type: 'sine', f0: 176 + v * 4, f1: 44, dur: 0.21, vol: 0.85 });
    c.burst({ dur: 0.32, type: 'lowpass', f0: 900, vol: 0.2, delay: 0.12, rev: 0.55 });
    c.burst({ dur: 0.05, type: 'highpass', f0: 3100, vol: 0.55 });
  }
  if (far) { // 30 m+ : yalnızca boğuk rapor + gecikme (hava emmesi)
    const k = Math.min(1, 26 / c.dist);
    c.burst({ dur: 0.34, type: 'lowpass', f0: 760, f1: 260, q: 0.5, vol: 0.5 * k, delay: dly, rev: 0.75 });
    c.tone({ type: 'sine', f0: 72, f1: 34, dur: 0.3, vol: 0.35 * k, delay: dly });
  }
}

/** Adım sesi: yüzeye göre sürtünme + darbe. */
export function step(c: BankCtx, surface: Surface, run: boolean): void {
  const vol = run ? 0.34 : 0.21;
  const j = rnd(0.9, 1.12);
  if (surface === 'sand') {
    c.burst({ dur: 0.11, type: 'bandpass', f0: 720 * j, q: 0.7, vol: vol * 0.9 });
    c.burst({ dur: 0.05, type: 'lowpass', f0: 340, vol: vol * 0.5 });
  } else if (surface === 'grass') {
    c.burst({ dur: 0.09, type: 'bandpass', f0: 1500 * j, q: 0.6, vol: vol * 0.8 });
    c.burst({ dur: 0.04, type: 'lowpass', f0: 380, vol: vol * 0.4 });
  } else if (surface === 'wood') {
    c.burst({ dur: 0.07, type: 'bandpass', f0: 520 * j, q: 2.2, vol: vol });
    c.tone({ type: 'triangle', f0: 118 * j, f1: 92, dur: 0.07, vol: vol * 0.5 });
  } else if (surface === 'metal') {
    c.burst({ dur: 0.12, type: 'bandpass', f0: 2400 * j, q: 3, vol: vol * 0.7 });
    c.tone({ type: 'square', f0: 420 * j, f1: 380, dur: 0.14, vol: vol * 0.25 });
  } else if (surface === 'wet') {
    c.burst({ dur: 0.12, type: 'highpass', f0: 1900 * j, vol: vol * 0.8 });
    c.burst({ dur: 0.16, type: 'bandpass', f0: 900, f1: 400, q: 0.9, vol: vol * 0.5 });
  } else {
    c.burst({ dur: 0.055, type: 'highpass', f0: 1250 * j, vol: vol });
    c.burst({ dur: 0.07, type: 'lowpass', f0: 520, vol: vol * 0.55 });
  }
}

export function explosion(c: BankCtx, big: boolean): void {
  c.burst({ dur: big ? 2.4 : 1.5, type: 'lowpass', f0: 1800, f1: 60, q: 0.5, vol: 1.7, buf: 'brown', rev: 0.9 });
  c.burst({ dur: 0.7, type: 'lowpass', f0: 3000, f1: 280, vol: 0.95, rev: 0.5 });
  c.tone({ type: 'sine', f0: 82, f1: 20, dur: 1.6, vol: 1.2 });
  c.burst({ dur: 1.3, type: 'highpass', f0: 4200, vol: 0.18, delay: 0.2, rev: 0.6 });
  if (c.dist > 40) c.burst({ dur: 0.5, type: 'lowpass', f0: 500, vol: 0.4, delay: Math.min(0.8, c.dist / 343), rev: 0.7 });
}

export function crash(c: BankCtx, heavy: boolean): void {
  c.burst({ dur: heavy ? 0.45 : 0.32, type: 'bandpass', f0: 1400, f1: 380, q: 0.8, vol: heavy ? 1.0 : 0.7, rev: 0.3 });
  c.tone({ type: 'square', f0: 250 + rnd(0, 140), f1: 110, dur: 0.18, vol: 0.22 });
  c.tone({ type: 'sine', f0: 92, f1: 40, dur: 0.24, vol: heavy ? 0.85 : 0.6 });
  if (heavy) {
    c.burst({ dur: 0.5, type: 'highpass', f0: 3600, vol: 0.28, delay: 0.06, rev: 0.4 });
    c.burst({ dur: 0.3, type: 'bandpass', f0: 5200, q: 4, vol: 0.14, delay: 0.12 }); // cam
  }
}

export function impact(c: BankCtx, hard: boolean): void {
  c.burst({ dur: hard ? 0.09 : 0.06, type: 'bandpass', f0: rnd(2300, 3000), q: 2.5, vol: hard ? 0.5 : 0.32 });
  c.tone({ type: 'triangle', f0: rnd(780, 1050), f1: 380, dur: 0.05, vol: 0.14 });
}

export function bodyHit(c: BankCtx): void {
  c.burst({ dur: 0.12, type: 'lowpass', f0: 420, vol: 0.6 });
  c.tone({ type: 'sine', f0: 118, f1: 48, dur: 0.1, vol: 0.45 });
}

/** Bıçak savurma: kısa metalik ıslık ve hava sürtünmesi (dosya yok, sentez). */
export function bladeSwing(c: BankCtx): void {
  c.burst({ dur: 0.15, type: 'bandpass', f0: rnd(4200, 5600), q: 1.1, vol: 0.3 });
  c.tone({ type: 'triangle', f0: rnd(2400, 3000), f1: rnd(5200, 6400), dur: 0.1, vol: 0.07 });
}

export function door(c: BankCtx): void {
  c.burst({ dur: 0.1, type: 'lowpass', f0: 620, vol: 0.55 });
  c.tone({ type: 'square', f0: 560, f1: 290, dur: 0.04, vol: 0.16, delay: 0.05 });
  c.burst({ dur: 0.05, type: 'bandpass', f0: 1600, q: 3, vol: 0.2, delay: 0.16 });
}

/** phase: 0 şarjör çıkıyor, 1 şarjör giriyor, 2 sürgü. */
export function reload(c: BankCtx, phase: number): void {
  if (phase === 0) { c.burst({ dur: 0.05, type: 'bandpass', f0: 1100, q: 2, vol: 0.42 }); c.tone({ type: 'square', f0: 320, f1: 220, dur: 0.03, vol: 0.1 }); }
  else if (phase === 1) { c.burst({ dur: 0.06, type: 'bandpass', f0: 780, q: 1.6, vol: 0.5 }); c.burst({ dur: 0.04, type: 'highpass', f0: 2600, vol: 0.22, delay: 0.02 }); }
  else { c.burst({ dur: 0.07, type: 'bandpass', f0: 1900, q: 1.4, vol: 0.45 }); c.tone({ type: 'square', f0: 520, f1: 300, dur: 0.05, vol: 0.14 }); }
}

export function emptyClick(c: BankCtx): void {
  c.tone({ type: 'square', f0: 1750, f1: 1450, dur: 0.03, vol: 0.15 });
  c.burst({ dur: 0.02, type: 'highpass', f0: 3200, vol: 0.12 });
}

export function splash(c: BankCtx): void {
  c.burst({ dur: 0.3, type: 'lowpass', f0: 2400, f1: 500, q: 0.6, vol: 0.5, rev: 0.3 });
  c.tone({ type: 'sine', f0: 420, f1: 130, dur: 0.12, vol: 0.16 });
}
