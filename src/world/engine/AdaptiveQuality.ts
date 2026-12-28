import type { QualityTier } from '../types';

export interface QualityBudget {
  tier: QualityTier;
  maxDpr: number;
  shadowsEnabled: boolean;
  shadowMapSize: number;
  shadowIntervalMs: number;
  shadowFrustumD: number;
  shadowFar: number;
  particleRatio: number;
  trafficCap: number;
  unloadDist: number;
  /** Desktop high-tier EffectComposer gate (N8AO + UnrealBloom + SMAA + OutputPass). */
  postProcessing: boolean;
  aoEnabled: boolean;
  bloomEnabled: boolean;
  smaaEnabled: boolean;
  /** Desktop high & medium gate for mirrored planar street reflections (false on low & mobile). */
  planarReflectionsEnabled: boolean;
  /** Desktop high & medium gate for full volumetric mist cones & sun shafts. */
  volumetricFullEnabled: boolean;
}

export interface AdaptiveQualityOptions {
  isMobile?: boolean;
  devicePixelRatio?: number;
  initialTier?: QualityTier;
  warmupFrames?: number;
}

export interface RecordFrameOptions {
  /** True while spatial/LOD2 chunks are streaming or hydrating; ignores reading to prevent tier thrashing. */
  streaming?: boolean;
}

const EWMA_ALPHA = 0.08;
const INITIAL_EWMA_MS = 16.67;
const MAX_VALID_FRAME_MS = 250;
const CLAMPED_SAMPLE_MS = 100;

const DOWNGRADE_EWMA_MS = 24.0;
const DOWNGRADE_SUSTAIN_MS = 1800;

// Kept strictly above 60 Hz vsync (16.67 ms) so desktop recovers cleanly from heavy-spot dips
// (e.g. Mount Royal -> McGill/Plateau) without ping-ponging inside the [19.2, 24.0] deadband.
const UPGRADE_MEDIUM_EWMA_MS = 19.2;
const UPGRADE_HIGH_EWMA_MS = 18.2;
const UPGRADE_SUSTAIN_MS = 3000;
const TIER_CHANGE_COOLDOWN_MS = 5000;

/**
 * Pure, DOM-free and Three.js-free hysteretic 3-tier rolling frame-time EWMA controller.
 * Steps down when EWMA > 24ms for >= 1.8s; steps back up when EWMA < 19.2ms (low->medium)
 * or < 18.2ms (medium->high) for >= 3.0s; enforces a >= 5.0s cooldown after every tier change
 * and ignores readings during chunk-streaming spikes.
 */
export class AdaptiveQuality {
  private readonly isMobile: boolean;
  private readonly devicePixelRatio: number;
  private tier: QualityTier;
  private ewmaMs = INITIAL_EWMA_MS;
  private warmupRemaining: number;
  private aboveHighSinceMs: number | null = null;
  private belowLowSinceMs: number | null = null;
  private lastTransitionAtMs: number | null = null;
  private syntheticClockMs = 0;

  constructor(opts: AdaptiveQualityOptions = {}) {
    this.isMobile = opts.isMobile ?? false;
    this.devicePixelRatio =
      opts.devicePixelRatio !== undefined && Number.isFinite(opts.devicePixelRatio)
        ? Math.max(1, opts.devicePixelRatio)
        : 1.5;
    this.tier = opts.initialTier ?? (this.isMobile ? 'medium' : 'high');
    this.warmupRemaining = Math.max(0, Math.floor(opts.warmupFrames ?? 0));
  }

  /**
   * Ignores the next `frames` samples (useful after tab resume or teleport chunk bursts).
   */
  resetWarmup(frames = 4): void {
    this.warmupRemaining = Math.max(0, Math.floor(frames));
    this.aboveHighSinceMs = null;
    this.belowLowSinceMs = null;
  }

  /**
   * Ignores at least the next `frames` samples after a chunk/LOD2 GPU upload or tier rebind
   * without shortening an already-longer teleport/boot warmup window.
   */
  noteStreamingSpike(frames = 3): void {
    const n = Math.max(0, Math.floor(frames));
    if (n > this.warmupRemaining) {
      this.warmupRemaining = n;
    }
    this.aboveHighSinceMs = null;
    this.belowLowSinceMs = null;
  }

  /**
   * Records a rendered frame duration in ms and returns the updated QualityBudget
   * only when a tier transition occurs (otherwise returns null).
   */
  recordFrame(
    frameMs: number,
    now?: number,
    opts?: RecordFrameOptions,
  ): QualityBudget | null {
    if (!Number.isFinite(frameMs) || frameMs <= 0 || frameMs > MAX_VALID_FRAME_MS) {
      return null;
    }

    const sample = Math.min(frameMs, CLAMPED_SAMPLE_MS);
    const ts =
      now !== undefined && Number.isFinite(now)
        ? now
        : (this.syntheticClockMs += sample);

    if (opts?.streaming) {
      this.aboveHighSinceMs = null;
      this.belowLowSinceMs = null;
      return null;
    }

    if (this.warmupRemaining > 0) {
      this.warmupRemaining--;
      this.aboveHighSinceMs = null;
      this.belowLowSinceMs = null;
      return null;
    }

    this.ewmaMs += EWMA_ALPHA * (sample - this.ewmaMs);

    const cooldownReady =
      this.lastTransitionAtMs === null ||
      ts - this.lastTransitionAtMs >= TIER_CHANGE_COOLDOWN_MS;

    // Step down if sustained frame time exceeds 24ms for >= 1.8s (after >= 5s cooldown)
    if (this.ewmaMs > DOWNGRADE_EWMA_MS) {
      this.belowLowSinceMs = null;
      if (this.tier !== 'low') {
        if (this.aboveHighSinceMs === null) {
          this.aboveHighSinceMs = ts;
        } else if (cooldownReady && ts - this.aboveHighSinceMs >= DOWNGRADE_SUSTAIN_MS) {
          this.tier = this.tier === 'high' ? 'medium' : 'low';
          this.aboveHighSinceMs = null;
          this.belowLowSinceMs = null;
          this.lastTransitionAtMs = ts;
          return this.getBudget();
        }
      }
      return null;
    }

    this.aboveHighSinceMs = null;

    // Step back up if sustained frame time stays below 60 Hz recovery threshold for >= 3.0s
    // (after >= 5s cooldown since last tier change)
    const upgradeThresholdMs =
      this.tier === 'low' ? UPGRADE_MEDIUM_EWMA_MS : UPGRADE_HIGH_EWMA_MS;
    if (this.ewmaMs < upgradeThresholdMs) {
      if (this.tier !== 'high') {
        if (this.belowLowSinceMs === null) {
          this.belowLowSinceMs = ts;
        } else if (cooldownReady && ts - this.belowLowSinceMs >= UPGRADE_SUSTAIN_MS) {
          this.tier = this.tier === 'low' ? 'medium' : 'high';
          this.belowLowSinceMs = null;
          this.aboveHighSinceMs = null;
          this.lastTransitionAtMs = ts;
          return this.getBudget();
        }
      }
      return null;
    }

    this.belowLowSinceMs = null;
    return null;
  }

  getTier(): QualityTier {
    return this.tier;
  }

  getEwmaMs(): number {
    return this.ewmaMs;
  }

  setTier(tier: QualityTier): QualityBudget {
    this.tier = tier;
    this.aboveHighSinceMs = null;
    this.belowLowSinceMs = null;
    this.lastTransitionAtMs = null;
    return this.getBudget();
  }

  getBudget(): Readonly<QualityBudget> {
    if (this.tier === 'high') {
      const desktopPost = !this.isMobile;
      return {
        tier: 'high',
        maxDpr: Math.min(this.devicePixelRatio, 1.5),
        shadowsEnabled: true,
        shadowMapSize: this.isMobile ? 1024 : 2048,
        shadowIntervalMs: 200,
        shadowFrustumD: this.isMobile ? 84 : 78,
        shadowFar: 520,
        particleRatio: 1.0,
        trafficCap: 22,
        unloadDist: this.isMobile ? 1 : 2,
        postProcessing: desktopPost,
        aoEnabled: desktopPost,
        bloomEnabled: desktopPost,
        smaaEnabled: desktopPost,
        planarReflectionsEnabled: !this.isMobile,
        volumetricFullEnabled: !this.isMobile,
      };
    }

    if (this.tier === 'medium') {
      return {
        tier: 'medium',
        maxDpr: Math.min(this.devicePixelRatio, 1.25),
        shadowsEnabled: true,
        shadowMapSize: 1024,
        shadowIntervalMs: 450,
        shadowFrustumD: 74,
        shadowFar: 420,
        particleRatio: 0.6,
        trafficCap: 14,
        unloadDist: 1,
        postProcessing: false,
        aoEnabled: false,
        bloomEnabled: false,
        smaaEnabled: false,
        planarReflectionsEnabled: !this.isMobile,
        volumetricFullEnabled: !this.isMobile,
      };
    }

    return {
      tier: 'low',
      maxDpr: 1.0,
      shadowsEnabled: false,
      shadowMapSize: 1024,
      shadowIntervalMs: 1000,
      shadowFrustumD: 65,
      shadowFar: 320,
      particleRatio: 0.3,
      trafficCap: 8,
      unloadDist: 1,
      postProcessing: false,
      aoEnabled: false,
      bloomEnabled: false,
      smaaEnabled: false,
      planarReflectionsEnabled: false,
      volumetricFullEnabled: false,
    };
  }
}
