import { spatialSiren, type SirenSpatial, type SirenSource, type Listener2D } from './sirenSpatial';
/** Áudio sintetizado em WebAudio (nenhum arquivo baixado, nenhuma gravação de terceiros).
 *  Mixagem por barramentos (efeitos/ambiente) e limite de vozes simultâneas. */
export class Sfx {
  ctx: AudioContext | null = null; private master!: GainNode; private fx!: GainNode; private amb!: GainNode;
  private noiseBuf!: AudioBuffer; private voices = 0; private readonly maxVoices = 16;
  private volume = 0.8;
  /** Precisa de gesto do usuário. */
  ensure(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext; if (!AC) return;
    const ctx = new AC(); this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.volume; this.master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(this.master);
    this.fx = ctx.createGain(); this.fx.connect(comp); this.amb = ctx.createGain(); this.amb.gain.value = 0.18; this.amb.connect(comp);
    const len = ctx.sampleRate * 2; this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate); const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.ambience();
  }
  setVolume(v: number): void { this.volume = v; if (this.master) this.master.gain.value = v; }
  private noise(dur: number, filterType: BiquadFilterType, freq: number, q: number, gain: number, attack = 0.001, out?: AudioNode, when = 0): void {
    const ctx = this.ctx; if (!ctx || this.voices >= this.maxVoices) return;
    const t = ctx.currentTime + when; const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(out ?? this.fx); this.voices++; src.onended = () => this.voices--;
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }
  private tone(freq: number, dur: number, gain: number, type: OscillatorType = 'sine', slide = 0, when = 0): void {
    const ctx = this.ctx; if (!ctx || this.voices >= this.maxVoices) return;
    const t = ctx.currentTime + when; const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.fx); this.voices++; o.onended = () => this.voices--; o.start(t); o.stop(t + dur + 0.02);
  }
  shot(kind: string): void {
    if (kind === 'et1') { this.tone(2200, 0.09, 0.25, 'square', 0.5); this.noise(0.14, 'bandpass', 3000, 3, 0.5); return; }
    if (kind === 'm12') { this.noise(0.3, 'lowpass', 3000, 0.6, 1); this.tone(70, 0.22, 0.9, 'sine', 0.35); this.noise(0.9, 'lowpass', 500, 0.5, 0.3, 0.02); this.tone(48, 0.35, 0.4, 'triangle', 0.5); return; }
    if (kind === 'pt9') { this.noise(0.22, 'lowpass', 3800, 0.7, 0.9); this.tone(150, 0.12, 0.6, 'triangle', 0.4); this.noise(0.6, 'lowpass', 700, 0.5, 0.18, 0.02); }
    else { this.noise(0.05, 'highpass', 4000, 0.7, 0.6); this.noise(0.18, 'lowpass', 5200, 0.8, 0.85); this.tone(kind === 'sm7' ? 130 : 105, 0.1, 0.6, 'triangle', 0.4); this.noise(0.5, 'bandpass', 900, 0.6, 0.15, 0.015); }
  }
  /** Disparo distante (NPC): atenuado e abafado pela distância. */
  shotAt(kind: string, dist: number): void {
    const g = Math.max(0.05, 1 - dist / 90); const lp = 5000 - Math.min(4200, dist * 60);
    if (kind === 'et1') { this.tone(1900, 0.08, 0.15 * g, 'square', 0.5); this.noise(0.12, 'bandpass', 2600, 4, 0.3 * g); return; }
    this.noise(0.2, 'lowpass', lp, 0.7, 0.8 * g); this.tone(120, 0.1, 0.45 * g, 'triangle', 0.4); this.noise(0.7, 'lowpass', 600, 0.5, 0.2 * g, 0.02);
  }
  /** CP09: tique do hitmarker (corpo), "ding" metálico agudo (cabeça) e baque grave (neutralização). */
  hitmark(k: 'body' | 'head' | 'kill' | 'vehicle'): void { if (k === 'head') { this.tone(2600, 0.12, 0.22, 'square', 1.2); this.tone(3900, 0.18, 0.12, 'sine'); } else if (k === 'kill') { this.tone(1400, 0.08, 0.2, 'square', 0.6); this.tone(90, 0.2, 0.5, 'sine', 0.5); } else if (k === 'vehicle') { this.tone(1150, 0.06, 0.18, 'triangle', 0.62); this.noise(0.05, 'bandpass', 2900, 3, 0.16); } else this.tone(1700, 0.04, 0.16, 'square', 0.8); }
  /** Bala passando perto (assobio + estalo). */
  whiz(): void { this.noise(0.12, 'bandpass', 2400, 6, 0.35, 0.03); this.tone(3200, 0.1, 0.05, 'sine', 0.5); }
  /** Bombeamento da espingarda e cápsula caindo. */
  /** CP10: cartucho entrando no tubo (clique metálico + atrito) */
  shell(): void { this.noise(0.04, 'bandpass', 2600, 4, 0.3, 0.001, undefined, 0); this.tone(1800, 0.03, 0.12, 'square', 0.5, 0.02); this.noise(0.05, 'bandpass', 900, 2, 0.25, 0.001, undefined, 0.06); }
  /** CP10: motor/derrapagem do carro de reforço chegando */
  skid(): void { this.noise(0.6, 'bandpass', 1300, 2, 0.4, 0.05, undefined, 0); this.tone(110, 0.5, 0.25, 'sawtooth', 0.6, 0); }
  pump(): void { this.noise(0.06, 'bandpass', 1500, 3, 0.35, 0.001, undefined, 0.32); this.noise(0.07, 'bandpass', 1100, 3, 0.35, 0.001, undefined, 0.46); this.tone(3400, 0.05, 0.05, 'sine', 0.8, 0.7); }
  /** Ordem verbal sintetizada (ruído com formantes, sem gravação de voz). */
  yell(): void { for (let k = 0; k < 3; k++) { this.noise(0.16, 'bandpass', 650 + k * 260, 6, 0.35, 0.02, undefined, k * 0.19); this.tone(190 + k * 12, 0.16, 0.12, 'sawtooth', 0.85, k * 0.19); } }
  radio(): void { this.noise(0.05, 'highpass', 2500, 1, 0.12); this.tone(1200, 0.06, 0.06, 'square', 1, 0.05); this.noise(0.08, 'bandpass', 1800, 2, 0.08, 0.001, undefined, 0.12); }
  bang(): void { this.noise(0.7, 'lowpass', 2600, 0.5, 1); this.tone(60, 0.4, 0.8, 'sine', 0.5); this.tone(3800, 1.6, 0.05, 'sine'); }
  /** v1.3.0: explosão de veículo (estrondo grave + rugido + estilhaços) atenuada pela distância. */
  explosion(dist: number): void { const g = Math.max(0.08, 1 - dist / 95); this.tone(95, 0.65, 0.95 * g, 'sine', 0.24); this.tone(52, 0.9, 0.7 * g, 'triangle', 0.4); this.noise(1.15, 'lowpass', Math.max(380, 1400 - dist * 12), 0.7, 1.0 * g, 0.008); this.noise(0.55, 'bandpass', 2100, 1.5, 0.38 * g, 0.03); }
  /** v1.3.0: estalo de carro em chamas (aviso sonoro de proximidade). */
  fireCrackle(dist: number): void { if (dist > 28) return; const g = Math.max(0.03, (1 - dist / 28) * 0.22); this.noise(0.11, 'bandpass', 1600 + Math.random() * 900, 2.5, g, 0.005); }
  hurt(): void { this.noise(0.12, 'lowpass', 600, 1, 0.5); this.tone(220, 0.15, 0.2, 'triangle', 0.6); }
  cuff(): void { for (let k = 0; k < 4; k++) this.tone(2600 + k * 150, 0.03, 0.12, 'square', 1, k * 0.06); }
  dry(): void { this.tone(2400, 0.03, 0.25, 'square'); }
  reload(empty: boolean): void { this.tone(900, 0.04, 0.2, 'square', 0.5, 0.15); this.noise(0.05, 'highpass', 3000, 1, 0.3, 0.001, undefined, 0.5); this.tone(700, 0.05, 0.25, 'square', 0.6, empty ? 1.3 : 1.0); }
  ding(): void { this.tone(1850, 0.5, 0.28, 'sine', 0.98); this.tone(2950, 0.3, 0.12, 'sine'); }
  thud(): void { this.noise(0.07, 'lowpass', 1200, 1, 0.2); }
  step(sprint: boolean): void { this.noise(sprint ? 0.09 : 0.07, 'bandpass', sprint ? 520 : 420, 1.2, sprint ? 0.22 : 0.13); }
  land(): void { this.noise(0.14, 'lowpass', 400, 1, 0.35); }
  ui(): void { this.tone(660, 0.05, 0.08, 'sine'); }
  // ---- viatura (CP02) ----
  private eng: { o1: OscillatorNode; o2: OscillatorNode; g: GainNode; f: BiquadFilterNode; scr: GainNode; sir: { o: OscillatorNode; lfo: OscillatorNode; g: GainNode } | null } | null = null;
  /** Motor: dois osciladores (serra + quadrada sub) filtrados, frequência pela rotação. */
  engineStart(): void {
    const ctx = this.ctx; if (!ctx || this.eng) return;
    const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; const o2 = ctx.createOscillator(); o2.type = 'square';
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 500; f.Q.value = 2;
    const g = ctx.createGain(); g.gain.value = 0.0001; o1.connect(f); o2.connect(f); f.connect(g).connect(this.fx); o1.start(); o2.start();
    const ns = ctx.createBufferSource(); ns.buffer = this.noiseBuf; ns.loop = true; const nf = ctx.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 2400; nf.Q.value = 3;
    const scr = ctx.createGain(); scr.gain.value = 0; ns.connect(nf).connect(scr).connect(this.fx); ns.start();
    this.eng = { o1, o2, g, f, scr, sir: null };
  }
  engineStop(): void {
    const e = this.eng; if (!e || !this.ctx) return; const t = this.ctx.currentTime;
    e.g.gain.setTargetAtTime(0.0001, t, 0.1); e.scr.gain.setTargetAtTime(0, t, 0.05); this.siren(false);
    setTimeout(() => { try { e.o1.stop(); e.o2.stop(); } catch { /* já parado */ } }, 600); this.eng = null;
  }
  engineUpdate(rpm01: number, throttle: number, skid: number): void {
    const e = this.eng; if (!e || !this.ctx) return; const t = this.ctx.currentTime;
    const f = 38 + rpm01 * 120; e.o1.frequency.setTargetAtTime(f, t, 0.05); e.o2.frequency.setTargetAtTime(f * 0.5, t, 0.05);
    e.f.frequency.setTargetAtTime(300 + rpm01 * 900 + throttle * 600, t, 0.05); e.g.gain.setTargetAtTime(0.05 + throttle * 0.07 + rpm01 * 0.04, t, 0.08);
    e.scr.gain.setTargetAtTime(skid > 0.35 ? (skid - 0.35) * 0.25 : 0, t, 0.05);
  }
  /** Sirene: varredura (wail) 650–1350 Hz por LFO. */
  siren(on: boolean): void {
    const ctx = this.ctx, e = this.eng; if (!ctx || !e) return;
    if (on && !e.sir) {
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = 950; const lfo = ctx.createOscillator(); lfo.frequency.value = 0.42; const lg = ctx.createGain(); lg.gain.value = 360;
      lfo.connect(lg).connect(o.frequency); const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600; const g = ctx.createGain(); g.gain.value = 0.06;
      o.connect(f).connect(g).connect(this.fx); o.start(); lfo.start(); e.sir = { o, lfo, g };
    } else if (!on && e.sir) { const s = e.sir; s.g.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.05); setTimeout(() => { try { s.o.stop(); s.lfo.stop(); } catch { /* ok */ } }, 300); e.sir = null; }
  }
  /** v1.1.0: sirenes procedurais posicionais estéreo com efeito Doppler (inimigo e reforço aliado). */
  private sirens: Partial<Record<'enemy' | 'ally', { o: OscillatorNode; lfo: OscillatorNode; lg: GainNode; g: GainNode; pan: StereoPannerNode | null; base: number }>> = {};
  sirenTelemetry: Record<'enemy' | 'ally', SirenSpatial> = {
    enemy: { level: 0, pan: 0, gain: 0, doppler: 1, dist: 0 },
    ally: { level: 0, pan: 0, gain: 0, doppler: 1, dist: 0 },
  };
  get reinLevel(): number { return this.sirenTelemetry.enemy.level; }
  updateSiren(id: 'enemy' | 'ally', level: number, src?: SirenSource, cam?: Listener2D): SirenSpatial {
    const sp: SirenSpatial = level > 0.001 && src && cam ? spatialSiren(src, cam, level) : { level: Math.max(0, level), pan: 0, gain: 0, doppler: 1, dist: src && cam ? Math.hypot(src.x - cam.x, src.z - cam.z) : 0 };
    this.sirenTelemetry[id] = sp;
    const ctx = this.ctx; if (!ctx) return sp;
    let r = this.sirens[id];
    if (sp.level > 0.001 && !r) {
      const base = id === 'ally' ? 760 : 820;
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = base;
      const lfo = ctx.createOscillator(); lfo.type = 'triangle'; lfo.frequency.value = id === 'ally' ? 0.65 : 0.55;
      const lg = ctx.createGain(); lg.gain.value = id === 'ally' ? 380 : 420;
      lfo.connect(lg).connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2200;
      const g = ctx.createGain(); g.gain.value = 0;
      const pan = typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      if (pan) o.connect(f).connect(g).connect(pan).connect(this.fx); else o.connect(f).connect(g).connect(this.fx);
      o.start(); lfo.start(); r = { o, lfo, lg, g, pan, base }; this.sirens[id] = r;
    }
    if (!r) return sp;
    const t = ctx.currentTime;
    if (sp.level <= 0.001) {
      r.g.gain.setTargetAtTime(0.0001, t, 0.08); const rr = r; delete this.sirens[id];
      setTimeout(() => { try { rr.o.stop(); rr.lfo.stop(); } catch { /* ok */ } }, 400);
      return sp;
    }
    const near = sp.dist < 30;
    r.o.frequency.setTargetAtTime(r.base * sp.doppler, t, 0.06);
    r.lg.gain.setTargetAtTime((id === 'ally' ? 380 : 420) * sp.doppler, t, 0.06);
    r.lfo.frequency.setTargetAtTime(near ? (id === 'ally' ? 3.5 : 3.2) : (id === 'ally' ? 0.65 : 0.55), t, 0.25);
    if (r.pan) r.pan.pan.setTargetAtTime(sp.pan, t, 0.05);
    r.g.gain.setTargetAtTime(Math.max(0.0005, sp.gain * 0.085), t, 0.08);
    return sp;
  }
  stopAllSirens(): void { this.updateSiren('enemy', 0); this.updateSiren('ally', 0); }
  /** Compatibilidade v1.0: sirene do carro de reforço inimigo. */
  reinSiren(level: number, dist: number, src?: SirenSource, cam?: Listener2D): void {
    if (src && cam) { this.updateSiren('enemy', level, src, cam); return; }
    this.updateSiren('enemy', level, { x: dist, z: 0, vx: 0, vz: 0 }, { x: 0, z: 0, rightX: 1, rightZ: 0 });
  }
  horn(): void { this.tone(415, 0.35, 0.16, 'sawtooth'); this.tone(520, 0.35, 0.12, 'sawtooth'); }
  honk(dist: number): void { const g = Math.max(0.02, 0.12 - dist * 0.002); this.tone(380, 0.25, g, 'sawtooth'); this.tone(470, 0.25, g * 0.7, 'sawtooth'); }
  crash(power: number): void { const g = Math.min(1, 0.25 + power * 0.06); this.noise(0.35, 'lowpass', 900, 0.7, g); this.noise(0.5, 'bandpass', 2500, 2, g * 0.35, 0.005); this.tone(90, 0.2, g * 0.5, 'triangle', 0.5); }
  door(): void { this.noise(0.08, 'lowpass', 700, 1, 0.35); this.tone(160, 0.06, 0.2, 'square', 0.6, 0.02); }
  private ambience(): void {
    const ctx = this.ctx!; const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 320; src.connect(f).connect(this.amb); src.start();
    // eventos distantes ocasionais (buzina abafada, cachorro, moto)
    const tick = () => {
      if (!this.ctx) return; const r = Math.random();
      if (r < 0.35) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 380 + Math.random() * 80; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; const g = ctx.createGain(); const t = ctx.currentTime; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35); o.connect(lp).connect(g).connect(this.amb); o.start(t); o.stop(t + 0.4); }
      else if (r < 0.6) { for (let k = 0; k < 2; k++) this.noise(0.12, 'bandpass', 700, 3, 0.04, 0.01, this.amb, k * 0.25); }
      else { const o = ctx.createOscillator(); o.type = 'sawtooth'; const t = ctx.currentTime; o.frequency.setValueAtTime(70, t); o.frequency.linearRampToValueAtTime(140, t + 1.5); o.frequency.linearRampToValueAtTime(60, t + 3); const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 400; const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.04, t + 1); g.gain.exponentialRampToValueAtTime(0.0001, t + 3); o.connect(lp).connect(g).connect(this.amb); o.start(t); o.stop(t + 3.1); }
      setTimeout(tick, 5000 + Math.random() * 9000);
    };
    setTimeout(tick, 3000);
  }
}
