// Yeni ses motoru: bus yapısı + limiter, ses sınırı/öncelik, 3B konum (PannerNode),
// oklüzyon (iç mekan boğukluğu), gerçek araçlardan beslenen ortam katmanları, radyo.
// Tüm efektler sentezdir; kısa arayüz sesleri için plinkfx (CC0) korunur.
import { play as plink, muted as plinkMuted } from 'plinkfx';
import * as B from './soundbank';
import { SAMPLES, SAMPLE_NAMES, SampleBank, type SampleName, type SampleSpec } from './samples';
import { pickVictim, voicePriority } from './voicelimit';

export const STATIONS = ['Radyo Kapalı', 'NEON FM · Synthwave', 'PLAYA BEATS · Latin Trap', 'SMOOTH WAVES · Chill'];

export interface At { x: number; y: number; z: number }
export type SoundCat = 'gun' | 'foot' | 'car' | 'impact' | 'amb' | 'voice' | 'ui';

const CAPS: Record<SoundCat, number> = { gun: 8, foot: 6, car: 12, impact: 8, amb: 6, voice: 4, ui: 8 };

export interface SoundStats {
  active: number; byCat: Record<string, number>; dropped: number; stolen: number; indoor: boolean;
}

interface Voice { cat: SoundCat; prio: number; g: GainNode; lp: BiquadFilterNode; pan: PannerNode | null; until: number; dead?: boolean }

const SURFACE_SAMPLE: Record<string, SampleName> = {
  stone: 'step_stone', sand: 'step_sand', grass: 'step_grass',
  wood: 'step_wood', metal: 'step_metal', wet: 'step_wet',
};
const GUN_SAMPLE: SampleName[] = ['punch', 'gun_pistol', 'gun_smg', 'gun_shotgun', 'gun_rocket'];

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

export class SoundEngine {
  ctx!: AudioContext;
  started = false;
  vol = { music: 1, sfx: 1, amb: 1 };
  station = 0;
  muted = false;
  /** Game bağlar: dünya sesi dinleyiciden engelli mi (ışın testi). Kare başına sınırlı çağrılır. */
  occl: ((x: number, z: number) => boolean) | null = null;

  private hrtf = typeof navigator === 'undefined' || !/Mobi|Android|iPhone|iPad/i.test(navigator.userAgent);
  private master!: GainNode;
  private sfxBus!: GainNode;
  private worldLP!: BiquadFilterNode;
  private ambBus!: GainNode;
  private ambLP!: BiquadFilterNode;
  private uiBus!: GainNode;
  private voiceBus!: GainNode;
  private musicBus!: GainNode;
  private musicFilter!: BiquadFilterNode;
  private reverb!: ConvolverNode;
  private reverbGain!: GainNode;
  private noiseBuf!: AudioBuffer;
  private brownBuf!: AudioBuffer;
  private voices: Voice[] = [];
  private dropped = 0;
  private stolen = 0;
  private rrc = new Map<string, number>();
  private pos: At = { x: 0, y: 0, z: 0 };
  private fwd: At = { x: 0, y: 0, z: 1 };
  private indoors = false;

  // ambiyans katmanları
  private waveGain!: GainNode;
  private cityGain!: GainNode;
  private crowdGain!: GainNode;
  private windGain!: GainNode;
  private rainGain!: GainNode;
  private cricketGain!: GainNode;
  private skidGain!: GainNode;
  private sirenGain!: GainNode;
  private sirenPan!: PannerNode;
  private hornGain!: GainNode;
  private traffic: { src: AudioBufferSourceNode | null; lp: BiquadFilterNode; g: GainNode; pan: PannerNode }[] = [];

  /** Gerçek kayıt bankası (public/audio). */
  bank: SampleBank | null = null;
  private loopsOn = false;
  private sirenSrc: AudioBufferSourceNode | null = null;
  private freeG: GainNode[] = [];
  private freeLp: BiquadFilterNode[] = [];
  private freePan: PannerNode[] = [];

  // motor (oyuncu) — gerçek kayıt döngüsü, hıza göre perde
  private engSrc: AudioBufferSourceNode | null = null;
  private engGain!: GainNode;
  private engFilter!: BiquadFilterNode;

  // motosiklet motoru — sentez: yüksek devir, hafif detune'lu çift silindir + egzoz gürültüsü
  private motoGain!: GainNode;
  private motoA!: OscillatorNode; private motoB!: OscillatorNode; private motoC!: OscillatorNode;
  private motoLP!: BiquadFilterNode; private motoNLP!: BiquadFilterNode;

  // radyo
  private seqTimer: number | undefined;
  private nextTime = 0;
  private step = 0;
  private bar = 0;

  // tanılama
  private dbg: HTMLDivElement | null = null;
  private dbgOn = false;
  private dbgT = 0;

  init() {
    if (this.started) return;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    const ctx = this.ctx;
    if (typeof URLSearchParams !== 'undefined' && new URLSearchParams(location.search).has('sound')) this.dbgOn = true;

    // master → limiter → çıkış (tepe koruması)
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6; limiter.knee.value = 0; limiter.ratio.value = 14;
    limiter.attack.value = 0.003; limiter.release.value = 0.25;
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.85;
    this.master.connect(limiter); limiter.connect(ctx.destination);

    const bus = (v: number, to: AudioNode = this.master) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    this.sfxBus = bus(0.9 * this.vol.sfx);
    this.uiBus = bus(0.8);
    this.voiceBus = bus(0.95);
    this.worldLP = ctx.createBiquadFilter(); this.worldLP.type = 'lowpass'; this.worldLP.frequency.value = 18000;
    this.worldLP.connect(this.sfxBus);
    this.ambLP = ctx.createBiquadFilter(); this.ambLP.type = 'lowpass'; this.ambLP.frequency.value = 18000;
    this.ambBus = bus(1);
    this.ambLP.connect(this.ambBus);

    // gürültü buffer'ları
    const n = ctx.sampleRate * 3;
    this.noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.brownBuf = ctx.createBuffer(1, n, ctx.sampleRate);
    const b = this.brownBuf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < n; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; b[i] = last * 3.5; }

    // yankı (ortam reverb'i)
    this.reverb = ctx.createConvolver();
    const rl = Math.floor(ctx.sampleRate * 2.2);
    const ir = ctx.createBuffer(2, rl, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < rl; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / rl, 2.6);
    }
    this.reverb.buffer = ir;
    this.reverbGain = ctx.createGain(); this.reverbGain.gain.value = 0.5;
    this.reverb.connect(this.reverbGain); this.reverbGain.connect(this.master);

    // müzik yolu
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0;
    this.musicFilter = ctx.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 18000;
    this.musicBus.connect(this.musicFilter); this.musicFilter.connect(this.master);

    // oyuncu motoru: gerçek kayıt döngüsü (startLoops'ta bağlanır)
    this.engFilter = ctx.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 400;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0;
    this.engFilter.connect(this.engGain); this.engGain.connect(this.sfxBus);

    // motosiklet motoru: sentez (kayıt bankasında motosiklet motoru yok).
    // Saw (silindir ateşleme) + yarım perde kare (döner kütle) + egzoz bant-gürültüsü.
    this.motoGain = ctx.createGain(); this.motoGain.gain.value = 0; this.motoGain.connect(this.sfxBus);
    this.motoA = ctx.createOscillator(); this.motoA.type = 'sawtooth'; this.motoA.frequency.value = 46;
    this.motoB = ctx.createOscillator(); this.motoB.type = 'square'; this.motoB.frequency.value = 23;
    this.motoC = ctx.createOscillator(); this.motoC.type = 'sawtooth'; this.motoC.frequency.value = 91;
    const mg = ctx.createGain(); mg.gain.value = 0.3;
    const mbg = ctx.createGain(); mbg.gain.value = 0.18;
    this.motoA.connect(mg); this.motoC.connect(mg); this.motoB.connect(mbg); mbg.connect(mg);
    this.motoLP = ctx.createBiquadFilter(); this.motoLP.type = 'lowpass'; this.motoLP.frequency.value = 900;
    mg.connect(this.motoLP); this.motoLP.connect(this.motoGain);
    const nz = ctx.createBufferSource(); nz.buffer = this.noiseBuf; nz.loop = true;
    this.motoNLP = ctx.createBiquadFilter(); this.motoNLP.type = 'bandpass'; this.motoNLP.Q.value = 1.6; this.motoNLP.frequency.value = 700;
    const ng = ctx.createGain(); ng.gain.value = 0.14;
    nz.connect(this.motoNLP); this.motoNLP.connect(ng); ng.connect(this.motoGain);
    this.motoA.start(); this.motoB.start(); this.motoC.start(); nz.start();

    // ambiyans katmanları: kayıt döngüleri için yalnız kazanç düğümleri
    this.waveGain = this.ambGain(0);
    this.cityGain = this.ambGain(0);
    this.crowdGain = this.ambGain(0);
    this.windGain = this.ambGain(0);
    this.rainGain = this.ambGain(0);
    this.cricketGain = this.ambGain(0);
    this.skidGain = ctx.createGain(); this.skidGain.gain.value = 0; this.skidGain.connect(this.worldLP);

    // siren (konumsal) — kayıt döngüsü startLoops'ta bağlanır
    this.sirenGain = ctx.createGain(); this.sirenGain.gain.value = 0;
    this.sirenPan = ctx.createPanner(); this.sirenPan.panningModel = 'equalpower'; this.sirenPan.distanceModel = 'inverse';
    this.sirenPan.refDistance = 20; this.sirenPan.maxDistance = 300; this.sirenPan.rolloffFactor = 1;
    this.sirenGain.connect(this.sirenPan); this.sirenPan.connect(this.worldLP);

    // korna
    const h1 = ctx.createOscillator(); h1.type = 'square'; h1.frequency.value = 392;
    const h2 = ctx.createOscillator(); h2.type = 'square'; h2.frequency.value = 494;
    const hf = ctx.createBiquadFilter(); hf.type = 'lowpass'; hf.frequency.value = 1800;
    this.hornGain = ctx.createGain(); this.hornGain.gain.value = 0;
    h1.connect(hf); h2.connect(hf); hf.connect(this.hornGain); this.hornGain.connect(this.sfxBus);
    h1.start(); h2.start();

    // yakın araç motorları (3 konumsal kayıt döngüsü)
    for (let i = 0; i < 3; i++) {
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 600;
      const g = ctx.createGain(); g.gain.value = 0;
      const pan = ctx.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse';
      pan.refDistance = 10; pan.maxDistance = 120; pan.rolloffFactor = 1.4;
      lp.connect(g); g.connect(pan); pan.connect(this.worldLP);
      this.traffic.push({ src: null, lp, g, pan });
    }

    this.started = true;
    this.applyVolumes();

    // gerçek kayıtlar: arka planda indir/çöz; her dosya hazır olunca döngüsü başlar.
    const bank = new SampleBank(ctx);
    this.bank = bank;
    void bank.preload(SAMPLE_NAMES, (n) => this.onSample(n));
  }

  private ambGain(v: number) { const g = this.ctx.createGain(); g.gain.value = v; g.connect(this.ambLP); return g; }

  /** Kayıt çözüldü: sürekli katmanlar ilk dosyada bir kez kurulur. */
  private onSample(name: SampleName) {
    if (!this.started) return;
    if (!this.loopsOn && (name === 'loop_ocean' || name === 'loop_engine')) { this.startLoops(); return; }
    if (this.loopsOn) this.startLoop(name);
  }

  private startLoops() {
    if (this.loopsOn || !this.bank) return;
    this.loopsOn = true;
    for (const n of SAMPLE_NAMES) this.startLoop(n);
  }

  /** Tek bir döngü kaydını ilgili kanala bağla (zaten bağlıysa atla). */
  private startLoop(name: SampleName) {
    const dest = name === 'loop_ocean' ? this.waveGain
      : name === 'loop_city' ? this.cityGain
      : name === 'loop_crowd' ? this.crowdGain
      : name === 'loop_wind' ? this.windGain
      : name === 'loop_rain' ? this.rainGain
      : name === 'loop_crickets' ? this.cricketGain
      : name === 'loop_skid' ? this.skidGain
      : name === 'loop_engine' ? this.engFilter
      : name === 'loop_siren' ? this.sirenGain
      : null;
    if (!dest) return;
    if (name === 'loop_engine') {
      if (this.engSrc || !this.bank?.has(name)) return;
      this.engSrc = this.loopSrc(name, dest, 0.8);
      for (const v of this.traffic) if (!v.src) v.src = this.loopSrc(name, v.lp, 0.9);
      return;
    }
    if (name === 'loop_siren') { if (!this.sirenSrc) this.sirenSrc = this.loopSrc(name, dest, 1); return; }
    if (!this.bank?.has(name)) return;
    if (this.loops.find((l) => l.name === name)) return;
    const src = this.loopSrc(name, dest, 1);
    if (src) this.loops.push({ name, src });
  }

  private loops: { name: SampleName; src: AudioBufferSourceNode }[] = [];

  private loopSrc(name: SampleName, dest: AudioNode, rate: number): AudioBufferSourceNode | null {
    const buf = this.bank?.get(name); if (!buf) return null;
    const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate;
    s.connect(dest);
    s.start(0, Math.random() * Math.max(0, buf.duration - 0.1));
    return s;
  }

  resume() { if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume(); }

  loadVol() { try { const r = JSON.parse(localStorage.getItem('neoncoast_vol_v1') || 'null'); if (r) Object.assign(this.vol, r); } catch { /* */ } }
  setVol(k: 'music' | 'sfx' | 'amb', v: number) {
    this.vol[k] = Math.max(0, Math.min(1, v));
    try { localStorage.setItem('neoncoast_vol_v1', JSON.stringify(this.vol)); } catch { /* */ }
    if (this.started) this.applyVolumes();
  }
  private applyVolumes() {
    const t = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(0.9 * this.vol.sfx, t, 0.05);
    this.ambBus.gain.setTargetAtTime(this.vol.amb, t, 0.08);
    this.musicBus.gain.setTargetAtTime(this.station > 0 ? (this.inCarRadio ? 0.55 * this.vol.music : 0) : 0, t, 0.1);
  }
  private inCarRadio = false;

  setMuted(m: boolean) {
    this.muted = m; plinkMuted(m);
    if (this.started) this.master.gain.setTargetAtTime(m ? 0 : 0.85, this.ctx.currentTime, 0.04);
    if (m) this.stopAll();
  }

  /** CC0 plinkfx efekti (arayüz/çevre tek atımları). */
  fx2(name: string, o: { volume?: number; rate?: number; cooldown?: number; voices?: number; pan?: number } = {}) {
    if (this.muted) return undefined;
    try {
      return plink(name as never, { volume: 0.7, ...o, ...(o.volume !== undefined ? { volume: o.volume * this.vol.sfx } : {}) } as never) as unknown as { stop(f?: number): void } | undefined;
    } catch { return undefined; }
  }

  // ---------------------------------------------------------------- ses sınırı
  stats(): SoundStats {
    const byCat: Record<string, number> = {};
    let live = 0;
    for (const v of this.voices) if (!v.dead) { live++; byCat[v.cat] = (byCat[v.cat] ?? 0) + 1; }
    return { active: live, byCat, dropped: this.dropped, stolen: this.stolen, indoor: this.indoors };
  }

  private prune(now: number) {
    if (this.voices.length < 1) return;
    const keep: Voice[] = [];
    for (const v of this.voices) {
      const gone = v.dead ? v.until < now - 0.15 : v.until < now - 0.6;
      if (gone) {
        try { v.g.disconnect(); v.lp.disconnect(); v.pan?.disconnect(); } catch { /* */ }
        // Düğümleri geri dönüştür: her ses için yeni düğüm kurulmaz.
        if (this.freeG.length < 64) this.freeG.push(v.g);
        if (this.freeLp.length < 64) this.freeLp.push(v.lp);
        if (v.pan && this.freePan.length < 48) this.freePan.push(v.pan);
      } else keep.push(v);
    }
    this.voices = keep;
  }

  private kill(v: Voice, fade: number) {
    if (v.dead) return;
    try {
      v.dead = true;
      const t = this.ctx.currentTime;
      v.g.gain.cancelScheduledValues(t);
      v.g.gain.setTargetAtTime(0.0001, t, Math.max(0.008, fade / 3));
      v.until = t + fade;
    } catch { /* */ }
  }

  stopAll() {
    for (const v of this.voices) this.kill(v, 0.08);
    this.honk(false);
    this.setSkid(0);
    this.setSiren(0);
    this.breathLvl = 0; this.heartLvl = 0;
    this.setTraffic([]);
  }

  /** Konumlu/konumsuz tek ses için giriş düğümü üretir; tavan doluysa null. */
  private open(cat: SoundCat, at: At | undefined, vol: number, base: number, key: string, ref = 12): { ctx: B.BankCtx; v: Voice } | null {
    if (!this.started || this.muted || vol <= 0.003) return null;
    const now = this.ctx.currentTime;
    this.prune(now);
    const dist = at ? Math.hypot(at.x - this.pos.x, at.y - this.pos.y, at.z - this.pos.z) : 0;
    const prio = voicePriority(base, dist);
    const same = this.voices.filter((v) => v.cat === cat && !v.dead);
    if (same.length >= CAPS[cat]) {
      const idx = pickVictim(same.map((v) => ({ prio: v.prio })), prio);
      if (idx < 0) { this.dropped++; return null; }
      this.kill(same[idx], 0.05); this.stolen++;
    }
    const g = this.freeG.pop() ?? this.ctx.createGain();
    g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(Math.max(0.0006, vol), now);
    const lp = this.freeLp.pop() ?? this.ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = 18000; lp.Q.value = 1;
    g.connect(lp);
    let pan: PannerNode | null = null;
    if (at) {
      pan = this.freePan.pop() ?? this.ctx.createPanner();
      pan.panningModel = this.hrtf ? 'HRTF' : 'equalpower';
      pan.distanceModel = 'inverse';
      pan.refDistance = ref; pan.maxDistance = 260; pan.rolloffFactor = 1.1;
      this.setPan(pan, at);
      lp.connect(pan); pan.connect(this.busFor(cat));
    } else lp.connect(this.busFor(cat));
    // hava emmesi + oklüzyon
    let cut = at ? Math.max(1400, 18000 * Math.exp(-dist / 70)) : 18000;
    if (at && this.occl?.(at.x, at.z)) { cut = Math.min(cut, 750); g.gain.value *= 0.55; }
    lp.frequency.value = cut;
    const v: Voice = { cat, prio, g, lp, pan, until: now + 3.6 };
    this.voices.push(v);
    const rr = (this.rrc.get(key) ?? 0) % 4;
    this.rrc.set(key, rr + 1);
    const ctx: B.BankCtx = {
      dist, rr, noise: this.noiseBuf, brown: this.brownBuf,
      burst: (o) => this.burst(g, o),
      tone: (o) => this.tone(g, o),
    };
    return { ctx, v };
  }

  /** Kayıtlı sesi çal (hazır değilse false döner ve sentez yedeği kullanılır). */
  private sfx(name: SampleName, cat: SoundCat, at: At | undefined, vol: number, base = 6, ref = 12, pitch = 1): boolean {
    const buf = this.bank?.get(name); if (!buf) return false;
    const spec: SampleSpec = SAMPLES[name];
    const o = this.open(cat, at, vol * (spec.gain ?? 1), base, 'smp:' + name, ref); if (!o) return false;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const r = spec.rate ? spec.rate[0] + Math.random() * (spec.rate[1] - spec.rate[0]) : 1;
    src.playbackRate.value = r * pitch;
    src.connect(o.v.g);
    let dur = buf.duration / src.playbackRate.value;
    if (spec.chunk) {
      const take = Math.min(dur, spec.chunk);
      const off = Math.random() * Math.max(0, buf.duration - take * src.playbackRate.value - 0.02);
      src.start(0, off, take * src.playbackRate.value);
      dur = take;
    } else src.start(0);
    o.v.until = this.ctx.currentTime + Math.min(dur, 8) + 0.25;
    src.onended = () => { try { src.disconnect(); } catch { /* */ } };
    return true;
  }

  private busFor(cat: SoundCat): AudioNode {
    if (cat === 'amb') return this.ambLP;
    if (cat === 'ui') return this.uiBus;
    if (cat === 'voice') return this.voiceBus;
    return this.worldLP;
  }

  private setPan(p: PannerNode, at: At) {
    const any = p as unknown as { positionX?: AudioParam };
    if (any.positionX) { any.positionX.value = at.x; (p as unknown as { positionY: AudioParam }).positionY.value = at.y; (p as unknown as { positionZ: AudioParam }).positionZ.value = at.z; }
    else (p as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(at.x, at.y, at.z);
  }

  setListener(p: At, f: At) {
    this.pos.x = p.x; this.pos.y = p.y; this.pos.z = p.z;
    this.fwd.x = f.x; this.fwd.y = f.y; this.fwd.z = f.z;
    if (!this.started) return;
    const l = this.ctx.listener as unknown as { positionX?: AudioParam; forwardX?: AudioParam };
    if (l.positionX) {
      const lp = this.ctx.listener;
      lp.positionX.value = p.x; lp.positionY.value = p.y; lp.positionZ.value = p.z;
      lp.forwardX.value = f.x; lp.forwardY.value = f.y; lp.forwardZ.value = f.z;
      lp.upX.value = 0; lp.upY.value = 1; lp.upZ.value = 0;
    } else {
      const legacy = this.ctx.listener as unknown as { setPosition(x: number, y: number, z: number): void; setOrientation(a: number, b: number, c: number, d: number, e: number, f2: number): void };
      legacy.setPosition(p.x, p.y, p.z); legacy.setOrientation(f.x, f.y, f.z, 0, 1, 0);
    }
  }

  // ---------------------------------------------------------------- katman yazıcıları
  private burst(out: AudioNode, o: B.BurstOpts) {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime + (o.delay || 0);
    const src = ctx.createBufferSource(); src.buffer = o.buf === 'brown' ? this.brownBuf : this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = o.type; f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(Math.max(20, o.f0), t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(Math.max(20, o.f1), t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0004, o.vol), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    src.connect(f); f.connect(g); g.connect(out);
    if (o.rev) { const s = ctx.createGain(); s.gain.value = o.rev; g.connect(s); s.connect(this.reverb); }
    src.onended = () => { try { src.disconnect(); f.disconnect(); g.disconnect(); } catch { /* */ } };
    src.start(t, Math.random() * 2.4); src.stop(t + o.dur + 0.05);
  }

  private tone(out: AudioNode, o: B.ToneOpts) {
    if (!this.started) return;
    const ctx = this.ctx, t = ctx.currentTime + (o.delay || 0);
    const osc = ctx.createOscillator(); osc.type = o.type;
    osc.frequency.setValueAtTime(Math.max(1, o.f0), t);
    if (o.f1 && o.f1 !== o.f0) osc.frequency.exponentialRampToValueAtTime(Math.max(1, o.f1), t + o.dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.0004, o.vol), t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    osc.connect(g); g.connect(out);
    if (o.rev) { const s = ctx.createGain(); s.gain.value = o.rev; g.connect(s); s.connect(this.reverb); }
    osc.onended = () => { try { osc.disconnect(); g.disconnect(); } catch { /* */ } };
    osc.start(t); osc.stop(t + o.dur + 0.05);
  }

  // ---------------------------------------------------------------- efektler
  gun(kind: number, vol = 1, at?: At) {
    if (this.sfx(GUN_SAMPLE[kind] ?? 'gun_pistol', 'gun', at, 0.95 * vol, 12, 14)) return;
    const o = this.open('gun', at, 0.9 * vol, 12, 'gun' + kind, 14); if (!o) return;
    B.gun(o.ctx, kind);
  }
  empty() { if (this.sfx('empty_click', 'ui', undefined, 0.5)) return; const o = this.open('ui', undefined, 0.4, 9, 'empty'); if (o) B.emptyClick(o.ctx); }
  reload() {
    if (this.sfx('reload', 'impact', undefined, 0.75, 6)) return;
    const o = this.open('impact', undefined, 0.6, 6, 'reload'); if (!o) return;
    B.reload(o.ctx, 0);
    const o2 = this.open('impact', undefined, 0.55, 6, 'reload'); o2 && B.reload(o2.ctx, 1);
    const o3 = this.open('impact', undefined, 0.5, 6, 'reload'); o3 && B.reload(o3.ctx, 2);
  }
  impact(vol = 1, at?: At) {
    if (this.sfx('punch', 'impact', at, 0.45 * vol, 5, 8, 1.35)) return;
    const o = this.open('impact', at, 0.5 * vol, 5, 'imp', 8); if (o) B.impact(o.ctx, vol > 0.6);
  }
  bodyHit(vol = 1, at?: At) {
    if (this.sfx('body_hit', 'impact', at, 0.7 * vol, 6, 8)) return;
    const o = this.open('impact', at, 0.6 * vol, 6, 'body', 8); if (o) B.bodyHit(o.ctx);
  }
  /** Bıçak savurma sesi (sentez; kayıtlı örnek yok). */
  blade(vol = 1, at?: At) {
    const o = this.open('impact', at, 0.6 * vol, 7, 'blade', 8); if (o) B.bladeSwing(o.ctx);
  }
  hitmark() {
    if (this.sfx('ui_click', 'ui', undefined, 0.35, 8, 12, 1.25)) return;
    const o = this.open('ui', undefined, 0.5, 8, 'hitmark'); if (o) o.ctx.tone({ type: 'square', f0: 1500, dur: 0.025, vol: 0.14 });
  }
  explosion(vol = 1, at?: At) {
    if (this.sfx(vol > 0.6 ? 'explosion_big' : 'explosion_small', 'impact', at, Math.min(1.1, vol), 16, 40)) return;
    const o = this.open('impact', at, Math.min(1, 0.9 * vol), 16, 'boom', 40); if (o) B.explosion(o.ctx, vol > 0.6);
  }
  crash(vol = 1, at?: At) {
    if (this.sfx(vol > 0.5 ? 'crash_heavy' : 'crash_light', 'impact', at, 0.9 * vol, 9, 12)) return;
    const o = this.open('impact', at, 0.85 * vol, 9, 'crash', 12); if (o) B.crash(o.ctx, vol > 0.5);
  }
  door(at?: At) {
    if (this.sfx('car_door', 'impact', at, 0.8, 6, 6)) return;
    const o = this.open('impact', at, 0.7, 6, 'door', 6); if (o) B.door(o.ctx);
  }
  footstep(run: boolean, surface: B.Surface = 'stone', at?: At) {
    if (this.sfx(SURFACE_SAMPLE[surface] ?? 'step_stone', 'foot', at, run ? 0.85 : 0.68, 3, 4)) return;
    const o = this.open('foot', at, run ? 0.9 : 0.7, 3, 'step' + surface, 4); if (o) B.step(o.ctx, surface, run);
  }
  splash(at?: At) {
    if (this.sfx('splash', 'impact', at, 0.75, 6, 6)) return;
    const o = this.open('impact', at, 0.6, 6, 'splash', 6); if (o) B.splash(o.ctx);
  }
  /** Trafik ışığı rölesi: kısa, konumlu tıkırtı (yakındaki kavşaktan gelir). */
  relay(at?: At) {
    const o = this.open('impact', at, 0.3, 4, 'relay', 8); if (!o) return;
    o.ctx.burst({ dur: 0.045, type: 'bandpass', f0: 2400, q: 3.5, vol: 0.5 });
    o.ctx.tone({ type: 'square', f0: 300, f1: 170, dur: 0.03, vol: 0.12 });
  }
  // ---------------------------------------------------------------- ortam sesleri (panlı)
  /** Panlı ortam tek-atışı (kuş/martı) kayıttan. */
  private ambSample(name: SampleName, pan: number, vol: number): boolean {
    const buf = this.bank?.get(name); if (!buf) return false;
    const spec: SampleSpec = SAMPLES[name];
    const s = this.ctx.createBufferSource(); s.buffer = buf;
    s.playbackRate.value = spec.rate ? spec.rate[0] + Math.random() * (spec.rate[1] - spec.rate[0]) : 1;
    const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan));
    const g = this.ctx.createGain(); g.gain.value = vol;
    s.connect(g); g.connect(p); p.connect(this.ambBus);
    s.start(0);
    s.onended = () => { try { s.disconnect(); g.disconnect(); p.disconnect(); } catch { /* */ } };
    return true;
  }
  /** Panlı ortam çıkışı (ucuz stereo panner, ortam veriyoluna bağlı). */
  private ambNode(pan: number) {
    const s = this.ctx.createStereoPanner();
    s.pan.value = Math.max(-1, Math.min(1, pan));
    s.connect(this.ambBus);
    return s;
  }
  /** Kuş cıvıltısı (gündüz, park/banliyö): kayıttan. */
  bird(pan = 0, vol = 1) {
    if (!this.started || this.muted) return;
    if (this.ambSample('bird', pan, 0.5 * vol)) return;
    const o = this.ambNode(pan), f = 2100 + Math.random() * 1600, n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) this.tone(o, { type: 'sine', f0: f, f1: f * (1.15 + Math.random() * 0.22), dur: 0.05 + Math.random() * 0.05, vol: 0.07 * vol, delay: i * (0.06 + Math.random() * 0.07) });
  }
  /** Martı çığlığı (kıyı): kayıttan. */
  gull(pan = 0, vol = 1) {
    if (!this.started || this.muted) return;
    if (this.ambSample('gull', pan, 0.55 * vol)) return;
    const o = this.ambNode(pan), f = 880 + Math.random() * 420;
    this.tone(o, { type: 'sawtooth', f0: f, f1: f * 0.7, dur: 0.3, vol: 0.055 * vol, rev: 0.45 });
    this.tone(o, { type: 'sine', f0: f * 1.1, f1: f * 0.78, dur: 0.36, vol: 0.04 * vol, delay: 0.17, rev: 0.45 });
  }
  /** Uzakta geçen araba: whoosh + lastik hışırtısı. */
  whoosh(pan = 0, vol = 1) {
    if (!this.started || this.muted) return;
    const o = this.ambNode(pan);
    this.burst(o, { dur: 0.55, type: 'bandpass', f0: 950, f1: 330, q: 0.8, vol: 0.07 * vol });
    this.tone(o, { type: 'sawtooth', f0: 130, f1: 92, dur: 0.5, vol: 0.022 * vol });
  }
  /** Neon/trafo uğultusu (gece, şehir). */
  hum(pan = 0, vol = 1) {
    if (!this.started || this.muted) return;
    const o = this.ambNode(pan);
    this.tone(o, { type: 'sawtooth', f0: 100, f1: 98, dur: 0.9, vol: 0.035 * vol });
    this.tone(o, { type: 'sine', f0: 200, f1: 202, dur: 0.9, vol: 0.018 * vol, delay: 0.02 });
  }
  pickup() {
    if (this.sfx('pickup', 'ui', undefined, 0.6, 8)) return;
    const o = this.open('ui', undefined, 0.5, 8, 'pickup'); if (!o) return; [0, 4, 7, 12].forEach((s, i) => o.ctx.tone({ type: 'triangle', f0: mtof(72 + s), dur: 0.15, vol: 0.22, delay: i * 0.05 }));
  }
  cash() {
    if (this.sfx('cash', 'ui', undefined, 0.7, 8)) return;
    this.fx2('ka-ching', { volume: 0.5 });
    const o = this.open('ui', undefined, 0.6, 8, 'cash'); if (!o) return;
    o.ctx.tone({ type: 'triangle', f0: 1318, dur: 0.08, vol: 0.2 });
    o.ctx.tone({ type: 'triangle', f0: 1760, dur: 0.18, vol: 0.2, delay: 0.07 });
  }
  blip(pitch: number) { const o = this.open('ui', undefined, 0.35, 8, 'blip'); if (o) o.ctx.tone({ type: 'square', f0: 150 + pitch * 160, f1: 150 + pitch * 150, dur: 0.045, vol: 0.05 }); }
  star() { const o = this.open('ui', undefined, 0.5, 8, 'star'); if (!o) return; o.ctx.tone({ type: 'sawtooth', f0: 300, f1: 600, dur: 0.3, vol: 0.2 }); o.ctx.tone({ type: 'sawtooth', f0: 600, f1: 300, dur: 0.3, vol: 0.2, delay: 0.3 }); }
  missionPass() { const o = this.open('ui', undefined, 0.6, 8, 'pass'); if (!o) return; [0, 4, 7, 12, 16].forEach((s, i) => o.ctx.tone({ type: 'triangle', f0: mtof(60 + s), dur: 0.9, vol: 0.2, delay: i * 0.12, rev: 0.5 })); }
  missionFail() { const o = this.open('ui', undefined, 0.6, 8, 'fail'); if (!o) return; [0, -3, -7, -12].forEach((s, i) => o.ctx.tone({ type: 'sawtooth', f0: mtof(55 + s), f1: mtof(52 + s), dur: 0.7, vol: 0.18, delay: i * 0.25, rev: 0.5 })); }
  wasted() { const o = this.open('ui', undefined, 0.8, 9, 'wasted'); if (!o) return; o.ctx.tone({ type: 'sawtooth', f0: 120, f1: 35, dur: 3, vol: 0.4, rev: 0.8 }); o.ctx.tone({ type: 'sine', f0: 55, f1: 30, dur: 3, vol: 0.6 }); }
  honk(on: boolean) {
    if (!this.started) return;
    if (!on) { if (this.hornGain) this.hornGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.02); return; }
    const buf = this.bank?.get('horn');
    if (buf && !this.muted) {
      const s = this.ctx.createBufferSource(); s.buffer = buf;
      const g = this.ctx.createGain(); g.gain.value = 0.85 * this.vol.sfx;
      s.connect(g); g.connect(this.sfxBus); s.start();
      s.onended = () => { try { s.disconnect(); g.disconnect(); } catch { /* */ } };
      return;
    }
    this.hornGain.gain.setTargetAtTime(this.muted ? 0 : 0.12, this.ctx.currentTime, 0.015);
  }
  /** Bisiklet zili: çift çınlama (konumlu, ucuz). */
  bell(at?: At) {
    const o = this.open('ui', at, 0.5, 7, 'bell', 10); if (!o) return;
    o.ctx.tone({ type: 'sine', f0: 2100, dur: 0.1, vol: 0.4 });
    o.ctx.tone({ type: 'sine', f0: 2650, dur: 0.28, vol: 0.3, delay: 0.16 });
  }
  /** Scooter kornası: kayıt varsa kayıttan, yoksa sentez. */
  scooterHorn(at?: At) {
    if (this.sfx('horn', 'car', at, 0.55, 9, 10)) return;
    const o = this.open('car', at, 0.5, 9, 'shorn', 10); if (!o) return;
    o.ctx.tone({ type: 'square', f0: 392, dur: 0.35, vol: 0.22 });
    o.ctx.tone({ type: 'square', f0: 494, dur: 0.35, vol: 0.16 });
  }
  radioSwitch() { const o = this.open('ui', undefined, 0.5, 8, 'radio'); if (o) o.ctx.burst({ dur: 0.35, type: 'bandpass', f0: 1500, f1: 3000, q: 2, vol: 0.25 }); }

  // ---------------------------------------------------------------- sürekli sesler
  private lastGear = 0;
  private shiftT = 0;
  setEngine(speed: number, throttle: number, on: boolean, vol = 1, kind: 'car' | 'moto' = 'car', rpmIn?: number) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    if (!on) { this.engGain.gain.setTargetAtTime(0, t, 0.1); this.motoGain.gain.setTargetAtTime(0, t, 0.1); return; }
    // Motosiklet: daha yüksek devirle tıkanar (vites aralığı dar, RPM hızlı dolup boşalır)
    const gears = kind === 'moto' ? [0, 11, 20, 30, 42, 56, 80] : [0, 9, 17, 26, 36, 50, 80];
    let g = 0;
    while (g < 5 && speed > gears[g + 1]) g++;
    if (g !== this.lastGear) { this.shiftT = kind === 'moto' ? 0.14 : 0.22; this.lastGear = g; }
    this.shiftT = Math.max(0, this.shiftT - 0.016);
    const rpm = (rpmIn !== undefined ? clamp01(rpmIn) : clamp01((speed - gears[g]) / (gears[g + 1] - gears[g]) * 0.8 + 0.2 + throttle * 0.05)) * (this.shiftT > 0 ? 0.72 : 1);
    if (this.shiftT > 0) throttle *= 0.2;
    if (kind === 'moto') {
      // sentez: temel frekans devirle artar (46 → ~250 Hz), vites atışında düşer
      const f = 46 + rpm * 210 + throttle * 26;
      this.motoA.frequency.setTargetAtTime(f, t, 0.05);
      this.motoB.frequency.setTargetAtTime(f * 0.5, t, 0.05);
      this.motoC.frequency.setTargetAtTime(f * 1.98, t, 0.05);
      this.motoLP.frequency.setTargetAtTime(900 + rpm * 2600 + throttle * 900, t, 0.08);
      this.motoNLP.frequency.setTargetAtTime(500 + rpm * 2200, t, 0.08);
      this.motoGain.gain.setTargetAtTime(this.muted ? 0 : (0.07 + throttle * 0.07 + rpm * 0.05) * vol, t, 0.06);
      this.engGain.gain.setTargetAtTime(0, t, 0.1);
      return;
    }
    this.motoGain.gain.setTargetAtTime(0, t, 0.1);
    // Kayıt döngüsünün perdesi motor devrine bağlı (osilatör yok).
    this.engSrc?.playbackRate.setTargetAtTime(0.62 + rpm * 0.95 + throttle * 0.18, t, 0.06);
    this.engFilter.frequency.setTargetAtTime(320 + rpm * 900 + throttle * 800, t, 0.08);
    this.engGain.gain.setTargetAtTime((0.06 + throttle * 0.06 + rpm * 0.04) * vol, t, 0.08);
  }
  setSkid(level: number) { if (this.started) this.skidGain.gain.setTargetAtTime(this.muted ? 0 : level * 0.45, this.ctx.currentTime, 0.04); }

  // ---- solunum + kalp atışı (prosedürel sürekli katmanlar; koşu yorgunluğu / düşük can) ----
  private breathGain!: GainNode; private breathLP!: BiquadFilterNode; private breathNoise: AudioBufferSourceNode | null = null;
  private breathT = 0; private breathLvl = 0;
  setHeart(level: number) { if (this.started) this.heartLvl = this.muted ? 0 : level; }
  setBreath(level: number) {
    if (!this.started) return;
    if (!this.breathNoise) {   // ilk çağrıda kur: nefes = bant geçirenli nefes gürültüsü
      const nz = this.ctx.createBufferSource(); nz.buffer = this.noiseBuf; nz.loop = true;
      this.breathLP = this.ctx.createBiquadFilter(); this.breathLP.type = 'bandpass'; this.breathLP.frequency.value = 700; this.breathLP.Q.value = 0.9;
      this.breathGain = this.ctx.createGain(); this.breathGain.gain.value = 0;
      nz.connect(this.breathLP); this.breathLP.connect(this.breathGain); this.breathGain.connect(this.sfxBus);
      nz.start(); this.breathNoise = nz;
    }
    this.breathLvl = this.muted ? 0 : level;
  }
  /** Kalp atışı: hp düştükçe hızlanan çift vuruş. updateAmbient içinde beslenir. */
  private heartLvl = 0; private heartNext = 0;

  /** Solunum zarfı (iç nefes/verme döngüsü) ve kalp zamanlayıcısı; updateAmbient çağırır.
   *  10 Hz'e KISITLI: her karede setTargetAtTime çağırmak AudioParam otomasyon olaylarını
   *  biriktirip ses iş parçacığını yoruyordu (kullanıcı: "sesler bile FPS düşürüyor"). */
  private bodyT = 0;
  private bodyTick(dt: number) {
    if (!this.started) return;
    this.bodyT -= dt;
    if (this.bodyT > 0) return;
    this.bodyT = 0.1;
    const t = this.ctx.currentTime;
    // nefes: 1.7 sn'lik döngü, iç -> ver; yorgunluk arttıkça hızlanır ve sertleşir
    if (this.breathNoise) {
      this.breathT += 0.1 * (1 + this.breathLvl * 0.9);
      const ph = this.breathT % 1.7, half = ph < 0.85 ? 0 : 1;
      const env = half ? Math.sin((ph - 0.85) / 0.85 * Math.PI) : Math.sin(ph / 0.85 * Math.PI);
      const vol = this.breathLvl * env * (half ? 0.1 : 0.07);
      this.breathGain.gain.setTargetAtTime(vol, t, 0.06);
      this.breathLP.frequency.setTargetAtTime(half ? 520 : 780, t, 0.1);
    }
    // kalp: çift vuruş (tık-tık), tempo 60..110 bpm
    if (this.heartLvl > 0 && t >= this.heartNext) {
      const bpm = 62 + this.heartLvl * 55;
      this.heartNext = t + 60 / bpm;
      const o = this.open('ui', undefined, 0.5 * this.heartLvl, 7, 'heart'); if (o) {
        o.ctx.tone({ type: 'sine', f0: 58, f1: 40, dur: 0.09, vol: 0.5 * this.heartLvl });
        o.ctx.tone({ type: 'sine', f0: 52, f1: 36, dur: 0.11, vol: 0.38 * this.heartLvl, delay: 0.16 });
      }
    }
  }
  setSiren(level: number, at?: At) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    this.sirenGain.gain.setTargetAtTime(this.muted ? 0 : level * 0.5, t, 0.2);
    if (at) this.setPan(this.sirenPan, at);
    // Karışım (ducking): siren sesi yükselince radyo ve şehir uğultusu kısılır,
    // böylece siren/silah sesleri maskelenmez. Siren susunca eski seviye döner.
    const duck = 1 - 0.55 * clamp01(level);
    this.musicBus.gain.setTargetAtTime(this.station > 0 && this.inCarRadio ? 0.55 * this.vol.music * duck : 0, t, 0.25);
    this.ambBus.gain.setTargetAtTime(duck, t, 0.3);
  }
  /** En yakın 3 aracın motoru: trafik uğultusu gerçek araçlardan gelir. Motosiklet tiz çalar. */
  setTraffic(list: { x: number; z: number; speed: number; throttle: number; yaw: number; moto?: boolean }[]) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < this.traffic.length; i++) {
      const v = this.traffic[i], c = list[i];
      if (!c) { v.g.gain.setTargetAtTime(0, t, 0.15); continue; }
      const d = Math.hypot(c.x - this.pos.x, c.z - this.pos.z);
      const k = clamp01(1 - d / 90);
      const mo = !!c.moto;
      v.src?.playbackRate.setTargetAtTime((0.7 + Math.abs(c.speed) * 0.028 + c.throttle * 0.22) * (mo ? 1.55 : 1), t, 0.08);
      v.lp.frequency.setTargetAtTime((500 + Math.abs(c.speed) * 18) * (mo ? 1.9 : 1), t, 0.1);
      v.g.gain.setTargetAtTime(this.muted ? 0 : (0.02 + 0.07 * c.throttle) * k * (mo ? 0.8 : 1), t, 0.1);
      this.setPan(v.pan, { x: c.x, y: 1, z: c.z });
    }
  }

  setRain(v: number, indoors: boolean) {
    if (!this.started) return;
    // Yağmur kaydı her zaman döner; seviye kazancı belirler (yeni düğüm kurulmaz).
    this.rainGain.gain.setTargetAtTime(v * (indoors ? 0.05 : 0.5), this.ctx.currentTime, 0.5);
  }

  updateAmbient(dt: number, o: { night: number; water: number; speed: number; indoors?: boolean; nearCars?: number; nearPeds?: number }) {
    if (!this.started) return;
    const t = this.ctx.currentTime;
    this.indoors = !!o.indoors;
    this.ambLP.frequency.setTargetAtTime(o.indoors ? 850 : 18000, t, 0.25);
    // deniz: yalnız kıyıya yakınken duyulur; kıyıdan uzaklaşınca susar (water: kıyıya yakınlıkla 0..1).
    this.waveGain.gain.setTargetAtTime(o.water * o.water * 0.45, t, 0.5);
    const cars = clamp01((o.nearCars ?? 4) / 6);
    this.cityGain.gain.setTargetAtTime((0.05 + cars * 0.5) * (1 - o.water * 0.6), t, 0.5);
    this.crowdGain.gain.setTargetAtTime(clamp01((o.nearPeds ?? 4) / 12) * 0.3, t, 0.6);
    this.windGain.gain.setTargetAtTime(0.05 + o.speed * 0.01 + o.water * 0.12, t, 0.3);
    this.cricketGain.gain.setTargetAtTime(o.night * 0.24 * (1 - o.speed / 40), t, 0.6);
    // Kuş/martı tek-atım sesleri Ambience (cooldown'lu) tarafından çalınır; burada ikinci bir zamanlayıcı yok.
    this.bodyTick(dt);
    this.debugTick(dt);
  }

  // ---------------------------------------------------------------- radyo
  setRadioLevel(inCar: boolean) {
    if (!this.started) return;
    this.inCarRadio = inCar;
    const t = this.ctx.currentTime;
    this.musicBus.gain.setTargetAtTime(this.station > 0 ? (inCar ? 0.55 * this.vol.music : 0) : 0, t, 0.3);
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
    if (this.station === 1) {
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
      if (s === 0 && this.bar % 2 === 1) {
        const sc = [69, 72, 74, 76, 79];
        [0, 3, 6, 10].forEach((o, i) => this.note('sawtooth', mtof(sc[(i * 2 + this.bar) % 5]), t + o * sd, sd * 3, 0.07, 3500));
      }
    } else if (this.station === 2) {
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
    } else {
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

  // ---------------------------------------------------------------- tanılama
  private debugTick(dt: number) {
    if (!this.dbgOn) return;
    this.dbgT -= dt;
    if (this.dbgT > 0) return;
    this.dbgT = 0.5;
    if (!this.dbg) {
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;right:6px;top:6px;z-index:99999;font:11px/1.35 monospace;color:#9fe8ff;background:rgba(0,0,0,.66);padding:5px 7px;border-radius:6px;white-space:pre;pointer-events:none';
      document.body.appendChild(el);
      this.dbg = el;
    }
    const s = this.stats();
    const cats = Object.entries(s.byCat).map(([k, v]) => `${k}:${v}`).join(' ') || '—';
    this.dbg.textContent = `SES ${s.active} aktif (tavan gun8 foot6 car12 imp8)\n${cats}\nkesilen ${s.stolen} · çalınmayan ${s.dropped}\niç mekan ${s.indoor ? 'EVET' : 'hayır'} · HRTF ${this.hrtf ? 'açık' : 'kapalı'}`;
  }
}
