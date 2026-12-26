/**
 * Guarded haptic feedback helper for mobile browsers supporting Vibration API.
 * Enforces feature check, hidden-tab guard, mute flag, prefers-reduced-motion,
 * and a 120ms global throttle.
 */
let lastHapticAt = 0;

export function triggerHaptic(
  pattern: number | number[],
  opts?: { muted?: boolean; reducedMotion?: boolean },
): boolean {
  if (opts?.muted) return false;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  if (typeof document !== 'undefined' && document.hidden) return false;
  if (opts?.reducedMotion) return false;
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return false;
  }

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (now - lastHapticAt < 120) return false;
  lastHapticAt = now;

  try {
    return navigator.vibrate(pattern);
  } catch {
    return false;
  }
}

export interface AmbienceParams {
  speedKmh: number;
  onCobbles?: boolean;
  isSnowing?: boolean;
  isRaining?: boolean;
  nearCafe?: boolean;
  precip?: 'none' | 'snow' | 'rain';
  snowFactor?: number;
  windSpeedKmh?: number;
  braking?: boolean;
  nearCafeDistM?: number;
  isNight?: boolean;
}

/**
 * Subtle synthesized Web Audio feedback for riding a BIXI through Montreal:
 *  - Shared masterGain -> DynamicsCompressorNode -> destination bus
 *  - Explicit gesture-gated unlock() (autoplay-safe) + visibilitychange suspend/resume
 *  - Crisp metallic bicycle bell chime (B key) and tactile street SFX
 *  - Gentle procedural Montreal Ambient Soundscape (breeze, cobbles, snow/rain, café murmur)
 *    strictly capped <= 0.09 RMS
 */
export class BikeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;

  private ambientSources: (AudioBufferSourceNode | OscillatorNode)[] = [];
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private cobbleGain: GainNode | null = null;
  private weatherGain: GainNode | null = null;
  private weatherFilter: BiquadFilterNode | null = null;
  private cafeGain: GainNode | null = null;

  private unlocked = false;
  private muted = false;
  private backgrounded = false;
  private muteSuspendTimer: number | null = null;
  private disposed = false;

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined') {
      this.setBackgrounded(document.hidden);
    }
  };

  constructor() {
    if (typeof document !== 'undefined') {
      this.backgrounded = document.hidden;
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  /**
   * Explicitly unlock/create AudioContext from a direct user gesture.
   * Safe across strict browser autoplay policies — never throws or spams suspended contexts.
   */
  unlock(): void {
    if (this.disposed || typeof window === 'undefined') return;
    this.unlocked = true;
    try {
      if (!this.ctx) {
        const AudioCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return;
        this.ctx = new AudioCtor();
        this.setupMasterBus();
        this.setupAmbience();
      }
      if (!this.muted && !this.backgrounded && this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
    } catch {
      // Autoplay or audio device blocked — remain silently degraded
    }
  }

  private getRunningCtx(): AudioContext | null {
    if (this.disposed || this.muted || this.backgrounded || !this.ctx) return null;
    if (this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private getOutputNode(): AudioNode | null {
    return this.masterGain ?? this.ctx?.destination ?? null;
  }

  private setupMasterBus(): void {
    if (!this.ctx) return;
    const masterGain = this.ctx.createGain();
    masterGain.gain.value = this.muted || this.backgrounded ? 0 : 1;

    const compressor = this.ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 10;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.12;

    masterGain.connect(compressor);
    compressor.connect(this.ctx.destination);

    this.masterGain = masterGain;
    this.compressor = compressor;
  }

  private setupAmbience(): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const out = this.masterGain;

    // Shared 2s pink-ish noise buffer for all gentle ambient beds (zero per-frame allocations)
    const bufferSize = ctx.sampleRate * 2;
    const pinkBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = pinkBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.042;
      b2 = 0.950 * b2 + white * 0.075;
      data[i] = Math.max(-1, Math.min(1, b0 + b1 + b2));
    }

    // Layer 1a: Soft breeze / tire hum
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pinkBuffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 0.9;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(out);
    windSrc.start();

    // Layer 1b: Subtle Old Montreal cobble tire rumble
    const cobbleSrc = ctx.createBufferSource();
    cobbleSrc.buffer = pinkBuffer;
    cobbleSrc.loop = true;
    const cobbleFilter = ctx.createBiquadFilter();
    cobbleFilter.type = 'lowpass';
    cobbleFilter.frequency.value = 95;
    cobbleFilter.Q.value = 0.8;
    const cobbleGain = ctx.createGain();
    cobbleGain.gain.value = 0;
    cobbleSrc.connect(cobbleFilter);
    cobbleFilter.connect(cobbleGain);
    cobbleGain.connect(out);
    cobbleSrc.start();

    // Layer 2: Hushed winter snow wind / gentle rain patter
    const weatherSrc = ctx.createBufferSource();
    weatherSrc.buffer = pinkBuffer;
    weatherSrc.loop = true;
    const weatherFilter = ctx.createBiquadFilter();
    weatherFilter.type = 'bandpass';
    weatherFilter.frequency.value = 1600;
    weatherFilter.Q.value = 0.65;
    const weatherGain = ctx.createGain();
    weatherGain.gain.value = 0;
    weatherSrc.connect(weatherFilter);
    weatherFilter.connect(weatherGain);
    weatherGain.connect(out);
    weatherSrc.start();

    // Layer 3: Warm distant Montreal café terrasse murmur (modulated by two slow LFOs)
    const cafeSrc = ctx.createBufferSource();
    cafeSrc.buffer = pinkBuffer;
    cafeSrc.loop = true;
    const cafeFilter = ctx.createBiquadFilter();
    cafeFilter.type = 'bandpass';
    cafeFilter.frequency.value = 720;
    cafeFilter.Q.value = 0.75;
    const cafeModGain = ctx.createGain();
    cafeModGain.gain.value = 0.65;

    const lfo1 = ctx.createOscillator();
    lfo1.type = 'sine';
    lfo1.frequency.value = 0.23;
    const lfo1Depth = ctx.createGain();
    lfo1Depth.gain.value = 0.2;
    lfo1.connect(lfo1Depth);
    lfo1Depth.connect(cafeModGain.gain);

    const lfo2 = ctx.createOscillator();
    lfo2.type = 'sine';
    lfo2.frequency.value = 0.41;
    const lfo2Depth = ctx.createGain();
    lfo2Depth.gain.value = 0.14;
    lfo2.connect(lfo2Depth);
    lfo2Depth.connect(cafeModGain.gain);

    const cafeGain = ctx.createGain();
    cafeGain.gain.value = 0;
    cafeSrc.connect(cafeFilter);
    cafeFilter.connect(cafeModGain);
    cafeModGain.connect(cafeGain);
    cafeGain.connect(out);
    cafeSrc.start();
    lfo1.start();
    lfo2.start();

    this.ambientSources = [windSrc, cobbleSrc, weatherSrc, cafeSrc, lfo1, lfo2];
    this.windFilter = windFilter;
    this.windGain = windGain;
    this.cobbleGain = cobbleGain;
    this.weatherFilter = weatherFilter;
    this.weatherGain = weatherGain;
    this.cafeGain = cafeGain;
  }

  private clearMuteTimer(): void {
    if (this.muteSuspendTimer !== null) {
      window.clearTimeout(this.muteSuspendTimer);
      this.muteSuspendTimer = null;
    }
  }

  setBackgrounded(hidden: boolean): void {
    if (this.backgrounded === hidden || this.disposed) return;
    this.backgrounded = hidden;
    const ctx = this.ctx;
    if (!ctx) return;

    this.clearMuteTimer();
    const now = ctx.currentTime;
    if (hidden) {
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, now, 0.04);
      }
      if (ctx.state === 'running') {
        void ctx.suspend().catch(() => {});
      }
    } else if (!this.muted && this.unlocked) {
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(1, now, 0.06);
      }
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.disposed) return;
    this.clearMuteTimer();

    if (!muted) {
      if (this.unlocked) {
        this.unlock();
      }
      if (this.masterGain && this.ctx && !this.backgrounded) {
        this.masterGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.03);
      }
      return;
    }

    if (this.ctx) {
      const ctx = this.ctx;
      if (this.masterGain) {
        this.masterGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      }
      if (this.windGain) this.windGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      if (this.cobbleGain) this.cobbleGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      if (this.weatherGain) this.weatherGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      if (this.cafeGain) this.cafeGain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
      if (typeof window !== 'undefined' && ctx.state === 'running') {
        this.muteSuspendTimer = window.setTimeout(() => {
          this.muteSuspendTimer = null;
          if (this.muted && !this.disposed && this.ctx?.state === 'running') {
            void this.ctx.suspend().catch(() => {});
          }
        }, 80);
      }
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  /**
   * Update continuous procedural Montreal ambient soundscape layers.
   * Combined steady ambient level is strictly capped <= 0.09 RMS so bell & chimes stay crisp.
   */
  updateAmbience(params: AmbienceParams): void {
    const ctx = this.getRunningCtx();
    if (!ctx || !this.windGain || !this.windFilter || !this.cobbleGain || !this.weatherGain || !this.weatherFilter || !this.cafeGain) {
      return;
    }

    const now = ctx.currentTime;
    const speedKmh = Math.max(0, params.speedKmh);
    const windSpeedKmh = Math.max(0, params.windSpeedKmh ?? 0);
    const effectiveBreeze = Math.max(speedKmh, windSpeedKmh * 0.45);
    const breezeT = Math.max(0, Math.min(1, (effectiveBreeze - 3) / 28));

    // Layer 1a: Breeze / tire hum (max 0.032)
    this.windGain.gain.setTargetAtTime(breezeT * 0.032, now, 0.18);
    this.windFilter.frequency.setTargetAtTime(240 + breezeT * 520, now, 0.18);

    // Layer 1b: Cobblestone rumble (max 0.016)
    const cobbleT = params.onCobbles ? Math.max(0, Math.min(1, (speedKmh - 4) / 20)) : 0;
    this.cobbleGain.gain.setTargetAtTime(cobbleT * 0.016, now, 0.15);

    // Layer 2: Hushed snow flurry or gentle rain texture (max 0.022)
    const isRaining = params.isRaining ?? params.precip === 'rain';
    const isSnowing = params.isSnowing ?? (params.precip === 'snow' || (params.snowFactor ?? 0) > 0.35);
    if (isRaining) {
      this.weatherFilter.frequency.setTargetAtTime(3200, now, 0.25);
      this.weatherFilter.Q.setTargetAtTime(0.55, now, 0.25);
      this.weatherGain.gain.setTargetAtTime(0.022, now, 0.3);
    } else if (isSnowing) {
      this.weatherFilter.frequency.setTargetAtTime(1600, now, 0.25);
      this.weatherFilter.Q.setTargetAtTime(0.65, now, 0.25);
      this.weatherGain.gain.setTargetAtTime(0.018, now, 0.3);
    } else {
      this.weatherGain.gain.setTargetAtTime(0, now, 0.3);
    }

    // Layer 3: Warm distant Montreal café terrasse murmur (max 0.018)
    let cafeProximity = 0;
    if (typeof params.nearCafeDistM === 'number') {
      cafeProximity = Math.pow(Math.max(0, Math.min(1, 1 - params.nearCafeDistM / 38)), 1.5);
    } else if (params.nearCafe) {
      cafeProximity = 1;
    }
    const nightScale = params.isNight ? 0.55 : 1;
    const weatherScale = isRaining || isSnowing ? 0.25 : 1;
    this.cafeGain.gain.setTargetAtTime(0.018 * cafeProximity * nightScale * weatherScale, now, 0.35);
  }

  updateSpeed(speedKmh: number): void {
    this.updateAmbience({ speedKmh });
  }

  /**
   * Authentic dual-strike silver BIXI bicycle bell ("bring-bring!").
   */
  ringBell(): void {
    this.unlock();
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return;

    const strike = (offsetSec: number) => {
      const start = ctx.currentTime + offsetSec;
      const partials = [
        { freq: 2180, gain: 0.11, decay: 0.55 },
        { freq: 4380, gain: 0.055, decay: 0.35 },
        { freq: 6510, gain: 0.025, decay: 0.22 },
      ];
      for (const p of partials) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.freq, start);
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(p.gain, start + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, start + p.decay);
        osc.connect(g);
        g.connect(out);
        osc.start(start);
        osc.stop(start + p.decay + 0.02);
      }
    };

    strike(0);
    strike(0.115);
  }

  /**
   * Subtle muffled rubber-tire bump when grazing a Montreal building wall.
   */
  playBump(): void {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.09);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.08, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.105);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.115);
  }

  /**
   * Short realistic Montreal car or STM bus horn when bumping into traffic!
   */
  playCarHorn(isBus: boolean): void {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    const freqs = isBus ? [185, 233] : [392, 494];
    for (const f of freqs) {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      const g = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, now);
      filter.type = 'lowpass';
      filter.frequency.value = isBus ? 620 : 1200;
      g.gain.setValueAtTime(0.0001, now);
      g.gain.exponentialRampToValueAtTime(0.045, now + 0.015);
      g.gain.setValueAtTime(0.045, now + 0.18);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.25);
      osc.connect(filter);
      filter.connect(g);
      g.connect(out);
      osc.start(now);
      osc.stop(now + 0.27);
    }
  }

  /**
   * Metallic suspension thump when hitting a Montreal pothole ("nid-de-poule")!
   */
  playPotholeClunk(): void {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.14);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.11, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.165);
    osc.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.175);
  }

  /**
   * Crisp Doppler air whoosh when swooshing close past an STM bus or taxi!
   */
  playWhoosh(): void {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.32);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * Math.sin((i / len) * Math.PI);

    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(950, now);
    filter.frequency.exponentialRampToValueAtTime(260, now + 0.3);
    filter.Q.value = 1.4;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.09, now + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.31);
    src.connect(filter);
    filter.connect(g);
    g.connect(out);
    src.start(now);
  }

  /**
   * Delicate two-note Apple-style glass chime for discovering a Montreal Tour moment or nailing a jump!
   */
  playChime(): void {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    [880, 1318.5].forEach((freq, i) => {
      const start = now + i * 0.09;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.065, start + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);
      osc.connect(g);
      g.connect(out);
      osc.start(start);
      osc.stop(start + 0.4);
    });
  }

  /**
   * Subtle camera shutter click when snapping an Apple Postcard!
   */
  playShutter(): void {
    this.unlock();
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    const len = Math.floor(ctx.sampleRate * 0.05);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 1800;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.07, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    src.connect(filter);
    filter.connect(g);
    g.connect(out);
    src.start(now);
  }

  dispose(): void {
    this.disposed = true;
    this.clearMuteTimer();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
    for (const src of this.ambientSources) {
      try {
        src.stop();
      } catch {
        // Already stopped
      }
      try {
        src.disconnect();
      } catch {
        // Ignore
      }
    }
    this.ambientSources = [];
    try {
      this.masterGain?.disconnect();
      this.compressor?.disconnect();
    } catch {
      // Ignore
    }
    this.masterGain = null;
    this.compressor = null;
    this.windGain = null;
    this.windFilter = null;
    this.cobbleGain = null;
    this.weatherGain = null;
    this.weatherFilter = null;
    this.cafeGain = null;
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
