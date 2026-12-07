import { play as plink, muted as plinkMuted } from 'plinkfx';
// Tamamen prosedürel (WebAudio) ses motoru: motor, silahlar, ambiyans, radyo
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export const STATIONS = ['Radyo Kapalı', 'NEON FM · Synthwave', 'PLAYA BEATS · Latin Trap', 'SMOOTH WAVES · Chill'];

export class AudioEngine {
  ctx!: AudioContext;
  started = false;
  vol = { music: 1, sfx: 1, amb: 1 };
  setVol(k: 'music' | 'sfx' | 'amb', v: number) {
    this.vol[k] = v; try { localStorage.setItem('neoncoast_vol_v1', JSON.stringify(this.vol)); } catch { /* */ }
    if (this.started && k === 'sfx') this.sfx.gain.setTargetAtTime(0.9 * v, this.ctx.currentTime, 0.05);
  }
  loadVol() { try { const r = JSON.parse(localStorage.getItem('neoncoast_vol_v1') || 'null'); if (r) Object.assign(this.vol, r); } catch { /* */ } }
  private master!: GainNode;
  private sfx!: GainNode;
  private musicBus!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private reverb!: ConvolverNode;
  private noiseBuf!: AudioBuffer;
  private brownBuf!: AudioBuffer;
  // motor
  private eng1!: OscillatorNode;
  private eng2!: OscillatorNode;
  private engGain!: GainNode;
  private engFilter!: BiquadFilterNode;
  // ambiyans
  private waveGain!: GainNode;
  private cityGain!: GainNode;
  private windGain!: GainNode;
  private rainGain!: GainNode;
  private cricketGain!: GainNode;
  private skidGain!: GainNode;
  private sirenGain!: GainNode;
  private hornGain!: GainNode;
  private birdT = 3;
  // radyo
  station = 0;
  private seqTimer: number | undefined;
  private nextTime = 0;
  private step = 0;
  private bar = 0;
  muted = false;

  init() {
    if (this.started) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    const ctx = this.ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4;
    this.master = ctx.createGain(); this.master.gain.value = 0.8;
    this.master.connect(comp); comp.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.9 * this.vol.sfx; this.sfx.connect(this.master);
    // buffer'lar
    const n = ctx.sampleRate * 3;
    this.noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.brownBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const b = this.brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }
    // reverb
    this.reverb = ctx.createConvolver();
    const rl = ctx.sampleRate * 2.2;
    const ir = ctx.createBuffer(2, rl, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < rl; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / rl, 2.6);
    }
    this.reverb.buffer = ir;
    const rg = ctx.createGain(); rg.gain.value = 0.55;
    this.reverb.connect(rg); rg.connect(this.master);
    // müzik veriyolu
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0;
    this.musicFilter = ctx.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 18000;
    this.musicBus.connect(this.musicFilter); this.musicFilter.connect(this.master);
    // motor
    this.eng1 = ctx.createOscillator(); this.eng1.type = 'sawtooth';
    this.eng2 = ctx.createOscillator(); this.eng2.type = 'square';
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 400;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    const g2 = ctx.createGain(); g2.gain.value = 0.35;
    this.eng1.connect(this.engFilter); this.eng2.connect(g2); g2.connect(this.engFilter);
    this.engFilter.connect(this.engGain); this.engGain.connect(this.sfx);
    this.eng1.start(); this.eng2.start();
    // ambiyans
    this.waveGain = this.loopNoise(this.noiseBuf, 'lowpass', 600, 0.6, 0);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.11;
    const lg = ctx.createGain(); lg.gain.value = 0.05;
    lfo.connect(lg); lg.connect(this.waveGain.gain); lfo.start();
    this.cityGain = this.loopNoise(this.brownBuf, 'lowpass', 260, 0.7, 0);
    this.windGain = this.loopNoise(this.noiseBuf, 'bandpass', 800, 0.4, 0);
    this.rainGain = this.loopNoise(this.noiseBuf, 'highpass', 3200, 0.5, 0);
    const cr = ctx.createOscillator(); cr.type = 'sine'; cr.frequency.value = 4300;
    const cm = ctx.createGain(); cm.gain.value = 0;
    const cl = ctx.createOscillator(); cl.type = 'square'; cl.frequency.value = 13;
    const clg = ctx.createGain(); clg.gain.value = 0.5;
    cl.connect(clg); clg.connect(cm.gain);
    this.cricketGain = ctx.createGain(); this.cricketGain.gain.value = 0;
    cr.connect(cm); cm.connect(this.cricketGain); this.cricketGain.connect(this.master);
    cr.start(); cl.start();
    this.skidGain = this.loopNoise(this.noiseBuf, 'bandpass', 1900, 3, 0);
    // siren
    const so = ctx.createOscillator(); so.type = 'sawtooth'; so.frequency.value = 900;
    const sl = ctx.createOscillator(); sl.frequency.value = 0.55;
    const slg = ctx.createGain(); slg.gain.value = 330;
    sl.connect(slg); slg.connect(so.frequency);
    const sf = ctx.createBiquadFilter(); sf.type = 'bandpass'; sf.frequency.value = 1100; sf.Q.value = 1.2;
    this.sirenGain = ctx.createGain(); this.sirenGain.gain.value = 0;
    so.connect(sf); sf.connect(this.sirenGain); this.sirenGain.connect(this.sfx);
    so.start(); sl.start();
    // korna
    const h1 = ctx.createOscillator(); h1.type = 'square'; h1.frequency.value = 392;
    const h2 = ctx.createOscillator(); h2.type = 'square'; h2.frequency.value = 494;
    const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 1800;
    this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0;
    h1.connect(hf); h2.connect(hf); hf.connect(this.hornGain); this.hornGain.connect(this.sfx);
    h1.start(); h2.start();
    this.started = true;
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume(); }

  /** CC0 plinkfx efekti (sentez, dosyasız). */
  fx2(name: string, o: { volume?: number; rate?: number; cooldown?: number; voices?: number; pan?: number } = {}) { if (this.muted) return; try { return plink(name as never, { volume: 0.7, ...o, ...(o.volume !== undefined ? { volume: o.volume * this.vol.sfx } : {}) } as never); } catch { return undefined; } }
  private rainVoice: { stop(f?: number): void } | undefined;
  setMuted(m: boolean) {
    this.muted = m; plinkMuted(m);
    if (this.started) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05);
  }

  private loopNoise(buf: AudioBuffer, type: BiquadFilterType, freq: number, q: number, vol: number) {
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.value = vol;
    s.connect(f); f.connect(g); g.connect(this.master);
    s.start(0, Math.random() * 2);
    return g;
  }

  private burst(o: { dur: number; type: BiquadFilterType; f0: number; f1?: number; q?: number; vol: number; rev?: number; delay?: number; buf?: AudioBuffer }) {
    if (!this.started || o.vol < 0.005) return;
    const ctx = this.ctx, t = ctx.currentTime + (o.delay || 0);
    const src = ctx.createBufferSource(); src.buffer = o.buf || this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type; f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(o.vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(this.sfx);
    if (o.rev) { const r = ctx.createGain(); r.gain.value = o.rev; g.connect(r); r.connect(this.reverb); }
    src.start(t, Math.random() * 2); src.stop(t + o.dur + 0.05);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0, rev = 0, out?: AudioNode) {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime + delay;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out || this.sfx);
    if (rev) { const r = ctx.createGain(); r.gain.value = rev; g.connect(r); r.connect(this.reverb); }
    o.start(t); o.stop(t + dur + 0.05);
  }

  // ---- Efektler ----
  gun(kind: number, vol = 1) {
    if (!this.started) return;
    if (kind === 1) { // tabanca
      this.fx2('gunshot', { volume: 0.8 * vol, cooldown: 0.02, voices: 6, rate: 0.95 + Math.random() * 0.1 });
      this.burst({ dur: 0.28, type: 'bandpass', f0: 2200, f1: 500, q: 0.7, vol: 0.9 * vol, rev: 0.5 });
      this.burst({ dur: 0.05, type: 'highpass', f0: 3000, vol: 0.7 * vol });
      this.tone('sine', 170, 45, 0.22, 0.9 * vol);
      this.burst({ dur: 0.35, type: 'lowpass', f0: 900, vol: 0.2 * vol, delay: 0.13, rev: 0.6 });
    } else if (kind === 2) { // smg
      this.fx2('machine-gun', { volume: 0.55 * vol, cooldown: 0.03, voices: 6 });
      this.burst({ dur: 0.16, type: 'bandpass', f0: 3000, f1: 800, q: 0.8, vol: 0.75 * vol, rev: 0.3 });
      this.tone('square', 220, 70, 0.1, 0.35 * vol);
      this.tone('sine', 140, 50, 0.12, 0.6 * vol);
    } else if (kind === 3) { // pompalı
      this.fx2('shotgun', { volume: 0.9 * vol, voices: 3 });
      this.burst({ dur: 0.55, type: 'lowpass', f0: 2500, f1: 200, q: 0.6, vol: 1.2 * vol, rev: 0.7 });
      this.tone('sine', 110, 28, 0.4, 1.1 * vol);
      this.burst({ dur: 0.1, type: 'highpass', f0: 2000, vol: 0.6 * vol });
    } else if (kind === 4) { // roket
      this.fx2('missile', { volume: 0.8 * vol });
      this.burst({ dur: 1.1, type: 'lowpass', f0: 500, f1: 1800, q: 0.5, vol: 0.8 * vol, rev: 0.4 });
      this.tone('sawtooth', 80, 40, 0.5, 0.4 * vol);
    } else { // yumruk
      this.burst({ dur: 0.1, type: 'lowpass', f0: 500, vol: 0.5 * vol });
    }
  }
  empty() { this.tone('square', 1800, 1500, 0.03, 0.15); }
  reload() {
    this.burst({ dur: 0.04, type: 'highpass', f0: 2500, vol: 0.4 });
    this.burst({ dur: 0.05, type: 'bandpass', f0: 1200, vol: 0.5, delay: 0.55 });
    this.burst({ dur: 0.06, type: 'highpass', f0: 3000, vol: 0.5, delay: 1.0 });
  }
  impact(vol = 1) {
    this.burst({ dur: 0.08, type: 'bandpass', f0: 2500, q: 2, vol: 0.4 * vol });
    this.tone('triangle', 900, 400, 0.05, 0.15 * vol);
  }
  bodyHit(vol = 1) {
    this.burst({ dur: 0.12, type: 'lowpass', f0: 400, vol: 0.7 * vol });
    this.tone('sine', 120, 50, 0.1, 0.5 * vol);
  }
  hitmark() { this.tone('square', 1500, 1500, 0.025, 0.12); }
  explosion(vol = 1) {
    if (!this.started) return;
    this.fx2(vol > 0.6 ? 'explosion-big' : 'explosion', { volume: Math.min(1, 0.8 * vol), voices: 3 });
    this.burst({ dur: 2.4, type: 'lowpass', f0: 1800, f1: 60, q: 0.5, vol: 1.8 * vol, rev: 0.9, buf: this.brownBuf });
    this.burst({ dur: 0.8, type: 'lowpass', f0: 3000, f1: 300, vol: 1.0 * vol, rev: 0.5 });
    this.tone('sine', 80, 20, 1.6, 1.3 * vol);
    this.burst({ dur: 1.4, type: 'highpass', f0: 4000, vol: 0.2 * vol, delay: 0.2, rev: 0.6 });
  }
  crash(vol = 1) {
    this.fx2(vol > 0.5 ? 'car-crash' : 'hit', { volume: 0.6 * vol, cooldown: 0.12, voices: 3 });
    this.burst({ dur: 0.35, type: 'bandpass', f0: 1400, f1: 400, q: 0.8, vol: 0.9 * vol, rev: 0.25 });
    this.tone('square', 280 + Math.random() * 120, 120, 0.2, 0.25 * vol);
    this.tone('sine', 90, 40, 0.25, 0.8 * vol);
    if (vol > 0.5) this.burst({ dur: 0.5, type: 'highpass', f0: 3500, vol: 0.3 * vol, delay: 0.08 });
  }
  door() { this.fx2('door-open', { volume: 0.6 }); this.burst({ dur: 0.1, type: 'lowpass', f0: 600, vol: 0.8 }); this.tone('square', 600, 300, 0.04, 0.2, 0.06); }
  footstep(run: boolean, surface: 'stone' | 'sand' | 'grass' = 'stone') { this.fx2('step-' + surface, { volume: run ? 0.35 : 0.22, cooldown: 0.12, rate: 0.9 + Math.random() * 0.2 }); return;
    // eski sentez (kullanılmıyor)
    // eslint-disable-next-line no-unreachable
    this.burst({ dur: 0.06, type: 'lowpass', f0: run ? 900 : 600, vol: run ? 0.16 : 0.1 }); }
  pickup() { [0, 4, 7, 12].forEach((s, i) => this.tone('triangle', mtof(72 + s), mtof(72 + s), 0.15, 0.22, i * 0.05)); }
  cash() { this.fx2('ka-ching', { volume: 0.5 }); this.tone('triangle', 1318, 1318, 0.08, 0.2); this.tone('triangle', 1760, 1760, 0.18, 0.2, 0.07); }
  blip(pitch: number) { this.tone('square', 150 + pitch * 160, 150 + pitch * 150, 0.045, 0.045); }
  star() { this.tone('sawtooth', 300, 600, 0.3, 0.2); this.tone('sawtooth', 600, 300, 0.3, 0.2, 0.3); }
  missionPass() { [0, 4, 7, 12, 16].forEach((s, i) => this.tone('triangle', mtof(60 + s), mtof(60 + s), 0.9, 0.2, i * 0.12, 0.5)); }
  missionFail() { [0, -3, -7, -12].forEach((s, i) => this.tone('sawtooth', mtof(55 + s), mtof(52 + s), 0.7, 0.18, i * 0.25, 0.5)); }
  wasted() { this.tone('sawtooth', 120, 35, 3, 0.45, 0, 0.8); this.tone('sine', 55, 30, 3, 0.7); }
  honk(on: boolean) { if (this.started) this.hornGain.gain.setTargetAtTime(on ? 0.12 : 0, this.ctx.currentTime, 0.015); }
  radioSwitch() { this.burst({ dur: 0.35, type: 'bandpass', f0: 1500, f1: 3000, q: 2, vol: 0.25 }); }

  // ---- Her kare güncellenenler ----
  private lastGear = 0; private shiftT = 0;
  setEngine(speed: number, throttle: number, on: boolean, vol = 1) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    if (!on) { this.engGain.gain.setTargetAtTime(0, t, 0.1); return; }
    const gears = [0, 9, 17, 26, 36, 50, 80];
    let g = 0;
    while (g < 5 && speed > gears[g + 1]) g++;
    if (g !== this.lastGear) { this.shiftT = 0.22; this.lastGear = g; }
    this.shiftT = Math.max(0, this.shiftT - 0.016);
    const rpm = clamp01((speed - gears[g]) / (gears[g + 1] - gears[g]) * 0.8 + 0.2 + throttle * 0.05) * (this.shiftT > 0 ? 0.72 : 1);
    if (this.shiftT > 0) throttle *= 0.2; // vites değişiminde gaz kesilir
    const f = 38 + rpm * 70 + g * 6;
    this.eng1.frequency.setTargetAtTime(f, t, 0.05);
    this.eng2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    this.engFilter.frequency.setTargetAtTime(300 + rpm * 700 + throttle * 700, t, 0.08);
    this.engGain.gain.setTargetAtTime((0.1 + throttle * 0.1 + rpm * 0.06) * vol, t, 0.08);
  }
  setSkid(level: number) { if (this.started) this.skidGain.gain.setTargetAtTime(level * 0.2, this.ctx.currentTime, 0.04); }
  setSiren(level: number) { if (this.started) this.sirenGain.gain.setTargetAtTime(level * 0.07, this.ctx.currentTime, 0.2); }

  setRain(v: number, indoors: boolean) {
    if (v > 0.25 && !this.rainVoice && !this.muted) this.rainVoice = this.fx2('rain-loop', { volume: 0.35 }) as never;
    else if (v < 0.08 && this.rainVoice) { this.rainVoice.stop(1.5); this.rainVoice = undefined; }
    if (indoors && this.rainVoice) { this.rainVoice.stop(0.5); this.rainVoice = undefined; }
 if (this.rainGain) this.rainGain.gain.setTargetAtTime(v * (indoors ? 0.02 : 0.11) * this.vol.amb, this.ctx.currentTime, 0.5); }
  updateAmbient(dt: number, o: { night: number; water: number; speed: number; indoors?: boolean }) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    const A = this.vol.amb;
    this.waveGain.gain.setTargetAtTime((0.03 + o.water * 0.28) * A, t, 0.5);
    this.cityGain.gain.setTargetAtTime(0.1 * (1 - o.water * 0.6) * A, t, 0.5);
    this.windGain.gain.setTargetAtTime((0.01 + o.speed * 0.0025 + o.water * 0.03) * A, t, 0.3);
    this.cricketGain.gain.setTargetAtTime(o.night * 0.015 * (1 - o.speed / 40) * A, t, 0.6);
    this.birdT -= dt;
    if (this.birdT < 0) {
      this.birdT = 3 + Math.random() * 7;
      if (o.night < 0.5 && o.water > 0.1) { // martı
        const f = 1400 + Math.random() * 500;
        this.tone('sine', f, f * 1.5, 0.15, 0.05 * o.water, 0, 0.3);
        this.tone('sine', f * 1.4, f * 0.9, 0.3, 0.05 * o.water, 0.17, 0.3);
      } else if (o.night < 0.5) {
        const f = 2800 + Math.random() * 1200;
        for (let i = 0; i < 3; i++) this.tone('sine', f, f * 1.2, 0.07, 0.025, i * 0.09);
      }
    }
  }

  // ---- Radyo ----
  setRadioLevel(inCar: boolean) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    const on = this.station > 0;
    this.musicBus.gain.setTargetAtTime(on ? (inCar ? 0.55 * this.vol.music : 0.0) : 0, t, 0.3);
    this.musicFilter.frequency.setTargetAtTime(inCar ? 18000 : 700, t, 0.2);
  }
  nextStation() {
    this.station = (this.station + 1) % STATIONS.length;
    this.radioSwitch();
    if (this.seqTimer) { clearInterval(this.seqTimer); this.seqTimer = undefined; }
    if (this.station > 0 && this.started) {
      this.step = 0; this.bar = 0;
      this.nextTime = this.ctx.currentTime + 0.1;
      this.seqTimer = window.setInterval(() => this.tick(), 60);
    }
    return STATIONS[this.station];
  }
  private tick() {
    const bpm = this.station === 1 ? 108 : this.station === 2 ? 140 : 78;
    const sd = 60 / bpm / 4;
    while (this.nextTime < this.ctx.currentTime + 0.25) {
      this.playStep(this.step, this.nextTime, sd);
      this.nextTime += sd;
      this.step++;
      if (this.step % 16 === 0) this.bar++;
    }
  }
  private note(type: OscillatorType, freq: number, t: number, dur: number, vol: number, cutoff = 4000, att = 0.005) {
    const ctx = this.ctx;
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = freq;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(cutoff, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(200, cutoff * 0.25), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + att);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(this.musicBus);
    o.start(t); o.stop(t + dur + 0.05);
  }
  private drum(kind: 'k' | 's' | 'h' | 'o', t: number, vol = 1) {
    const ctx = this.ctx;
    if (kind === 'k') {
      const o = ctx.createOscillator(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.15);
      const g = ctx.createGain(); g.gain.setValueAtTime(0.9 * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      o.connect(g); g.connect(this.musicBus); o.start(t); o.stop(t + 0.3);
    } else {
      const s = ctx.createBufferSource(); s.buffer = this.noiseBuf;
      const f = ctx.createBiquadFilter();
      f.type = kind === 's' ? 'bandpass' : 'highpass'; f.frequency.value = kind === 's' ? 1800 : 7500;
      const g = ctx.createGain();
      const dur = kind === 's' ? 0.2 : kind === 'o' ? 0.18 : 0.04;
      g.gain.setValueAtTime((kind === 's' ? 0.5 : 0.2) * vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      s.connect(f); f.connect(g); g.connect(this.musicBus); s.start(t, Math.random() * 2); s.stop(t + dur + 0.02);
      if (kind === 's') this.note('triangle', 190, t, 0.1, 0.25, 2000);
    }
  }
  private playStep(step: number, t: number, sd: number) {
    const s = step % 16;
    const bar = this.bar % 4;
    if (this.station === 1) { // Synthwave: Am F C G
      const roots = [45, 41, 48, 43];
      const chords = [[57, 60, 64], [53, 57, 60], [55, 60, 64], [55, 59, 62]];
      const r = roots[bar], ch = chords[bar];
      if (s % 4 === 0) this.drum('k', t, 0.9);
      if (s === 4 || s === 12) this.drum('s', t);
      if (s % 2 === 0) this.drum('h', t, s % 4 === 2 ? 1 : 0.5);
      if (s % 2 === 0) this.note('sawtooth', mtof(r + (s % 8 === 6 ? 12 : 0)), t, sd * 1.8, 0.2, 700 + (s % 4) * 100);
      if (s === 0) for (const n of ch) { this.note('sawtooth', mtof(n), t, sd * 15, 0.045, 1500, 0.3); this.note('triangle', mtof(n - 12), t, sd * 15, 0.06, 900, 0.3); }
      const arp = [0, 1, 2, 1, 0, 1, 2, 2][s % 8];
      if (s % 2 === 1 || s % 4 === 0) this.note('square', mtof(ch[arp] + 12), t, sd * 1.4, 0.04, 2800);
      if (s === 0 && this.bar % 2 === 1) { // lead
        const sc = [69, 72, 74, 76, 79];
        [0, 3, 6, 10].forEach((o, i) => this.note('sawtooth', mtof(sc[(i * 2 + this.bar) % 5]), t + o * sd, sd * 3, 0.07, 3500));
      }
    } else if (this.station === 2) { // Latin trap
      const roots = [38, 38, 41, 36];
      const r = roots[bar];
      if ([0, 7, 10].includes(s)) { this.drum('k', t, 1); this.note('sine', mtof(r - 12), t, sd * 4, 0.55, 300); }
      if (s === 8) this.drum('s', t, 1.1);
      this.drum('h', t, s % 2 ? 0.35 : 0.6);
      if (s === 14) { this.drum('h', t + sd / 2, 0.5); this.drum('o', t, 0.6); }
      if ([0, 3, 6, 8, 11].includes(s)) {
        const sc = [62, 65, 67, 69, 72];
        this.note('triangle', mtof(sc[(s + this.bar) % 5] + 12), t, sd * 2.5, 0.09, 3500);
      }
      if (s === 0 || s === 8) for (const n of [r + 24, r + 27, r + 31]) this.note('square', mtof(n), t, sd * 3, 0.03, 1800);
    } else { // Chill
      const chords = [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]];
      const ch = chords[bar];
      if (s === 0 || s === 10) this.drum('k', t, 0.6);
      if (s === 8) this.drum('s', t, 0.5);
      if (s % 2 === 0) this.drum('h', t, 0.3);
      if (s === 0 || s === 6 || s === 12) ch.forEach((n, i) => this.note('triangle', mtof(n), t + i * 0.012, sd * 6, 0.07, 1800));
      if (s === 0) this.note('sine', mtof(ch[0] - 24), t, sd * 14, 0.3, 400);
      if (s === 3 || s === 7 || s === 11 || s === 14) this.note('sine', mtof(ch[(s + this.bar) % 4] + 12), t, sd * 3, 0.06, 2500);
    }
  }
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
