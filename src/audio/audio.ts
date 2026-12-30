// All sound is synthesised at run time: effects, wind and a score that tightens in a fight.

type Wave = OscillatorType;

export type Sound =
  | 'swing' | 'hit' | 'shield' | 'discharge' | 'dodge' | 'siphon' | 'rupture' | 'flask' | 'explode' | 'slam' | 'death' | 'core'
  | 'stagger' | 'door' | 'stir' | 'hurt' | 'boss' | 'page' | 'click' | 'pipe' | 'open' | 'buy' | 'blip'
  | 'hook' | 'evade' | 'tell' | 'fuse' | 'roar';

const CHORDS = [
  [38, 45, 53, 57], // D minor
  [34, 41, 50, 53], // B flat
  [31, 43, 50, 55], // G minor
  [33, 45, 49, 52], // A major
];

const freq = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export class Audio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private fxBus!: GainNode;
  private echo!: DelayNode;
  private noise!: AudioBuffer;
  private volume = 0.9;
  private nextBeat = 0;
  private beat = 0;
  private last = new Map<Sound, number>();
  /** 0 quiet streets, 1 fight, 2 the Stoker. */
  intensity = 0;

  /** Browsers only allow audio after a gesture, so this is called from input handlers. */
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
    } catch {
      return; // no audio device: the game runs silently
    }
    const c = this.ctx;
    const limit = c.createDynamicsCompressor();
    limit.connect(c.destination);
    this.master = c.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(limit);
    this.musicBus = c.createGain();
    this.musicBus.gain.value = 0.5;
    this.musicBus.connect(this.master);
    this.fxBus = c.createGain();
    this.fxBus.gain.value = 0.8;
    this.fxBus.connect(this.master);
    this.echo = c.createDelay(1);
    this.echo.delayTime.value = 0.37;
    const feedback = c.createGain();
    feedback.gain.value = 0.34;
    const damp = c.createBiquadFilter();
    damp.type = 'lowpass';
    damp.frequency.value = 1800;
    this.echo.connect(damp).connect(feedback).connect(this.echo);
    damp.connect(this.musicBus);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.wind();
    this.nextBeat = c.currentTime + 0.2;
  }

  setVolume(v: number) {
    this.volume = v;
    if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05);
  }

  private wind() {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const band = c.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 420;
    band.Q.value = 0.8;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const depth = c.createGain();
    depth.gain.value = 220;
    lfo.connect(depth).connect(band.frequency);
    const g = c.createGain();
    g.gain.value = 0.045;
    src.connect(band).connect(g).connect(this.master);
    src.start();
    lfo.start();
  }

  private env(at: number, peak: number, attack: number, decay: number, out: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
    g.connect(out);
    return g;
  }

  private tone(wave: Wave, from: number, to: number, at: number, peak: number, attack: number, decay: number, out: AudioNode = this.fxBus) {
    const o = this.ctx!.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(from, at);
    if (to !== from) o.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + attack + decay);
    o.connect(this.env(at, peak, attack, decay, out));
    o.start(at);
    o.stop(at + attack + decay + 0.05);
  }

  private hiss(type: BiquadFilterType, from: number, to: number, at: number, peak: number, attack: number, decay: number, out: AudioNode = this.fxBus) {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + attack + decay);
    src.connect(f).connect(this.env(at, peak, attack, decay, out));
    src.start(at, Math.random());
    src.stop(at + attack + decay + 0.05);
  }

  play(name: Sound) {
    const c = this.ctx;
    if (!c || c.state !== 'running' || this.volume <= 0) return;
    const t = c.currentTime;
    // Many identical hits on one frame would clip, so repeats are spaced out.
    const gap = name === 'siphon' ? 0.09 : name === 'blip' ? 0.035 : 0.025;
    if (t - (this.last.get(name) ?? -1) < gap) return;
    this.last.set(name, t);
    switch (name) {
      case 'swing': this.hiss('bandpass', 600, 2600, t, 1.3, 0.02, 0.12); break;
      case 'hit': this.hiss('lowpass', 3200, 400, t, 0.4, 0.004, 0.11); this.tone('sine', 170, 55, t, 0.5, 0.004, 0.13); break;
      case 'shield': for (const f of [523, 1243, 1975]) this.tone('square', f, f * 0.98, t, 0.19, 0.002, 0.24); break;
      case 'discharge':
        this.tone('sawtooth', 330, 55, t, 0.3, 0.01, 0.4);
        this.tone('sine', 990, 180, t, 0.25, 0.01, 0.3);
        this.hiss('highpass', 900, 4000, t, 0.3, 0.01, 0.3);
        break;
      case 'dodge': this.hiss('bandpass', 350, 1400, t, 0.95, 0.03, 0.14); break;
      case 'siphon': this.tone('sine', 220 + Math.random() * 40, 520, t, 0.19, 0.03, 0.12); this.hiss('bandpass', 900, 1800, t, 0.12, 0.03, 0.1); break;
      case 'rupture': this.hiss('highpass', 2600, 900, t, 0.45, 0.02, 1.0); this.tone('sine', 120, 50, t, 0.3, 0.01, 0.2); break;
      case 'flask': this.hiss('bandpass', 1800, 500, t, 0.4, 0.05, 0.3); break;
      case 'explode': this.hiss('lowpass', 1600, 90, t, 0.6, 0.005, 0.6); this.tone('sine', 100, 34, t, 0.6, 0.005, 0.5); break;
      case 'slam': this.tone('sine', 80, 28, t, 0.85, 0.005, 0.6); this.hiss('lowpass', 700, 80, t, 0.45, 0.005, 0.45); break;
      case 'death': this.tone('sawtooth', 320, 42, t, 0.18, 0.01, 0.5); for (const f of [410, 663]) this.tone('square', f, f * 0.7, t + 0.08, 0.05, 0.002, 0.25); break;
      case 'core': [880, 1319, 1760].forEach((f, i) => this.tone('sine', f, f, t + i * 0.07, 0.16, 0.005, 0.5)); break;
      case 'stagger': this.tone('square', 720, 310, t, 0.45, 0.005, 0.18); break;
      case 'door': this.hiss('lowpass', 420, 160, t, 0.4, 0.15, 1.1); this.tone('sawtooth', 58, 48, t, 0.14, 0.1, 1.0); break;
      case 'stir':
        this.tone('sine', 28, 46, t, 0.9, 1.6, 3.2);
        this.tone('sawtooth', 55, 52, t + 0.3, 0.12, 1.5, 3.0);
        this.tone('sawtooth', 58.3, 55, t + 0.3, 0.12, 1.5, 3.0);
        break;
      case 'hurt': this.tone('square', 165, 80, t, 0.55, 0.005, 0.2); this.hiss('lowpass', 900, 200, t, 0.8, 0.005, 0.15); break;
      case 'boss': for (const m of [26, 33, 38]) this.tone('sawtooth', freq(m), freq(m) * 0.985, t, 0.16, 0.5, 2.2); this.tone('sine', 60, 30, t, 0.6, 0.02, 1.2); break;
      case 'page': this.hiss('bandpass', 2600, 4200, t, 0.4, 0.03, 0.12); this.hiss('bandpass', 3400, 2400, t + 0.12, 0.3, 0.03, 0.14); break;
      case 'click': this.tone('triangle', 620, 480, t, 0.45, 0.002, 0.05); break;
      case 'pipe': this.tone('square', 310, 290, t, 0.22, 0.002, 0.09); this.tone('sine', 1180, 1100, t, 0.25, 0.002, 0.16); break;
      case 'open': [392, 523, 784].forEach((f, i) => this.tone('triangle', f, f, t + i * 0.09, 0.14, 0.01, 0.4)); break;
      case 'buy': [587, 880].forEach((f, i) => this.tone('sine', f, f, t + i * 0.08, 0.16, 0.005, 0.35)); break;
      case 'blip': this.tone('triangle', 260 + Math.random() * 60, 240, t, 0.3, 0.002, 0.035); break;
      case 'hook': this.hiss('bandpass', 2400, 500, t, 1.1, 0.01, 0.18); this.tone('square', 190, 120, t + 0.05, 0.22, 0.003, 0.12); break;
      case 'evade': this.tone('sine', 660, 1320, t, 0.3, 0.01, 0.22); this.tone('sine', 990, 1980, t + 0.05, 0.2, 0.01, 0.25); break;
      // Attack cues: a ratchet for blades and batons, a fuse for flasks, a groan for the Stoker.
      case 'tell': for (const d of [0, 0.07]) this.tone('square', 1150, 900, t + d, 0.2, 0.002, 0.04); break;
      case 'fuse': this.hiss('highpass', 2500, 5200, t, 0.5, 0.06, 0.4); break;
      case 'roar': this.tone('sawtooth', 62, 128, t, 0.3, 0.25, 0.6); this.hiss('lowpass', 260, 900, t, 0.7, 0.3, 0.5); break;
    }
  }

  private scheduleBeat(at: number) {
    const bar = Math.floor(this.beat / 4);
    const chord = CHORDS[Math.floor(bar / 2) % CHORDS.length];
    const step = this.beat % 4;
    const len = 60 / 76;
    const m = this.musicBus;
    if (this.beat % 8 === 0) {
      chord.forEach((n, i) => {
        this.tone(i < 2 ? 'sawtooth' : 'triangle', freq(n), freq(n) * 1.002, at, i < 2 ? 0.028 : 0.05, 2.2, len * 8 - 1.2, m);
      });
    }
    // A sparse music-box line that answers itself through the echo.
    const motif = [2, -1, 3, -1, -1, 1, -1, -1, 3, -1, 2, -1, 0, -1, -1, -1];
    const pick = motif[this.beat % motif.length];
    if (pick >= 0 && this.intensity === 0) {
      const f = freq(chord[pick] + 24);
      this.tone('sine', f, f, at, 0.06, 0.004, 1.1, m);
      this.tone('sine', f, f, at, 0.035, 0.004, 0.6, this.echo);
    }
    if (this.intensity > 0) {
      for (let e = 0; e < 2; e++) {
        const t = at + (e * len) / 2;
        const f = freq(chord[0] + (e ? 12 : 0));
        this.tone('sawtooth', f, f * 0.99, t, 0.09, 0.008, len * 0.36, m);
      }
      if (step === 0 || step === 2) this.tone('sine', 130, 42, at, 0.45, 0.004, 0.2, m);
      else {
        this.hiss('highpass', 1800, 3000, at, 0.11, 0.003, 0.09, m);
        for (const f of [741, 1117]) this.tone('square', f, f, at, 0.018, 0.002, 0.16, m);
      }
      if (this.intensity > 1) {
        for (let s = 0; s < 4; s++) this.hiss('highpass', 6000, 6000, at + (s * len) / 4, s ? 0.03 : 0.06, 0.002, 0.04, m);
        if (step === 3) this.tone('sine', 110, 40, at + len / 2, 0.4, 0.004, 0.18, m);
        if (this.beat % 8 === 0) this.tone('sawtooth', freq(chord[0] + 24), freq(chord[0] + 23), at, 0.07, 0.3, 1.8, m);
      }
    }
  }

  /** Queue the score a little ahead of the clock. */
  update() {
    const c = this.ctx;
    if (!c || c.state !== 'running') return;
    if (this.nextBeat < c.currentTime) this.nextBeat = c.currentTime + 0.05;
    while (this.nextBeat < c.currentTime + 0.25) {
      if (this.volume > 0) this.scheduleBeat(this.nextBeat);
      this.nextBeat += 60 / 76;
      this.beat++;
    }
  }
}
