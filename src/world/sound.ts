import type { VehicleMode } from './bixiBike';

export type { VehicleMode };

/**
 * Guarded haptic feedback helper for mobile browsers supporting Vibration API.
 * Enforces feature check, hidden-tab guard, mute flag, prefers-reduced-motion,
 * and a 120ms global throttle.
 */
let lastHapticAt = 0;

function getMonotonicNowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function triggerHaptic(
  pattern: number | number[],
  opts?: { muted?: boolean; reducedMotion?: boolean },
): boolean {
  if (opts?.muted) return false;
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return false;
  if ('userActivation' in navigator && navigator.userActivation && !navigator.userActivation.hasBeenActive) {
    return false;
  }
  if (typeof document !== 'undefined' && document.hidden) return false;
  if (opts?.reducedMotion) return false;
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return false;
  }

  const now = getMonotonicNowMs();
  if (now - lastHapticAt < 120) return false;
  lastHapticAt = now;

  try {
    return navigator.vibrate(pattern);
  } catch {
    return false;
  }
}

/* ============================================================================
 * Web Speech Bilingual French Voice Module (fr-CA -> fr-FR -> fr)
 * ============================================================================ */

export type VoiceCueKind =
  | 'greeting'
  | 'welcome'
  | 'cafe'
  | 'pastry'
  | 'squirrel'
  | 'culture'
  | 'hill'
  | 'spicy';

export type VoicePriority = 'normal' | 'high';

export interface SpeakGreetingOptions {
  /** Semantic category selecting from the curated crisp French bank. */
  kind?: VoiceCueKind;
  /** Optional explicit short French phrase override (sanitized <= 65 chars). */
  text?: string;
  /** 'high' may preempt an active 'normal' utterance; never queues a backlog. Default: 'normal'. */
  priority?: VoicePriority;
  /** Explicit realMontreal gate override; spicy lines ONLY speak when true. */
  realMontreal?: boolean;
  /** Optional monotonic timestamp in ms (defaults to performance.now() / Date.now()). */
  nowMs?: number;
}

export const VOICE_PHRASE_BANK: Readonly<Record<VoiceCueKind, readonly string[]>> = {
  greeting: ['Bonjour!', 'Belle journée!', 'Salut!', 'Allô!', 'Bonne balade!'],
  welcome: ['Bienvenue à Montréal!', 'Bonjour Montréal!'],
  cafe: ['Un espresso en terrasse?', 'Un bon café?', 'Un café glacé?'],
  pastry: ['Un croissant chaud?', 'Un bagel frais!'],
  squirrel: ['Regarde cet écureuil!', 'Quel gros écureuil!'],
  culture: ['Magnifique!', 'Vive Montréal!', 'Quelle belle vue!'],
  hill: ['Allez, lâche pas!'],
  spicy: [
    'Watch out, tabarnouche!',
    "C'est fermé, mon ami!",
    'Nice bunny-hop!',
    'Attention au nid-de-poule!',
    'Tasse-toé!',
    'Attention là!',
    'Hé, doucement!',
    'Enweille!',
  ],
};

const VOICE_HIGH_COOLDOWN_MS = 7_500;
const VOICE_NORMAL_COOLDOWN_MS = 9_500;
const VOICE_STUCK_WATCHDOG_MS = 4_500;
const VOICE_PREEMPT_MIN_AGE_MS = 1_800;
const VOICE_MAX_PHRASE_CHARS = 65;

const PREFERRED_FR_VOICE_RE = /am[eé]lie|sylvie|nicolas|antoine|jean|thomas|audrey/i;

function getSpeechSynth(): SpeechSynthesis | null {
  if (typeof window === 'undefined') return null;
  if (!('speechSynthesis' in window) || !window.speechSynthesis) return null;
  if (typeof window.SpeechSynthesisUtterance !== 'function') return null;
  return window.speechSynthesis;
}

function isSafariBrowser(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.userAgent !== 'string') return false;
  const ua = navigator.userAgent;
  return /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|FxiOS|OPR|Android/i.test(ua);
}

/**
 * Synchronously cancels any active or pending browser SpeechSynthesis utterance.
 * Safe in Node/SSR and restricted browsers.
 */
export function cancelSpeechSynthesis(): void {
  const synth = getSpeechSynth();
  if (!synth) return;
  try {
    synth.cancel();
  } catch {
    // Ignore platform speech synthesis errors
  }
}

/**
 * Selects the best available French SpeechSynthesis voice strictly prioritizing
 * `fr-CA` -> `fr-FR` -> `fr*`, preferring `localService === true` and natural Montreal/French voices.
 * Returns null when zero French voices exist (never falls back to an English voice).
 */
export function selectFrenchVoice(
  voices: readonly SpeechSynthesisVoice[],
): SpeechSynthesisVoice | null {
  if (!voices || voices.length === 0) return null;

  let bestVoice: SpeechSynthesisVoice | null = null;
  let bestScore = 0;

  for (let i = 0; i < voices.length; i++) {
    const v = voices[i];
    if (!v) continue;
    const lang = (v.lang || '').toLowerCase().replace(/_/g, '-');
    let tier = 0;
    if (lang === 'fr-ca') tier = 3;
    else if (lang === 'fr-fr') tier = 2;
    else if (lang === 'fr' || lang.startsWith('fr-')) tier = 1;
    if (tier === 0) continue;

    const localBonus = v.localService ? 10 : 0;
    const nameBonus = PREFERRED_FR_VOICE_RE.test(v.name || '') ? 2 : 0;
    const score = tier * 100 + localBonus + nameBonus;
    if (score > bestScore) {
      bestScore = score;
      bestVoice = v;
    }
  }

  return bestVoice;
}

/**
 * Extracts a crisp, speakable French clause <= `maxChars` (default 65), stripping emojis and
 * verbose secondary clauses while preserving French diacritics and natural punctuation.
 */
export function sanitizeSpeechPhrase(raw: string, maxChars = VOICE_MAX_PHRASE_CHARS): string {
  if (typeof raw !== 'string') return '';
  // Strip emoji / pictographs & bullet glyphs while preserving Latin/French letters, digits, and punctuation
  const cleaned = raw
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0E}\u{FE0F}]/gu, ' ')
    .replace(/[•·|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return '';
  if (cleaned.length <= maxChars) return cleaned;

  // Prefer the first complete sentence/exclamation within the limit
  const sentenceMatch = cleaned.match(/^[^.!?;]+[.!?]/);
  if (sentenceMatch && sentenceMatch[0].length >= 4 && sentenceMatch[0].length <= maxChars) {
    return sentenceMatch[0].trim();
  }

  // Next try the first clause before a comma or em-dash
  const clauseSplit = cleaned.split(/[,;—–]/)[0]?.trim() ?? '';
  if (clauseSplit.length >= 4 && clauseSplit.length <= maxChars) {
    return clauseSplit;
  }

  // Fall back to the last clean word boundary <= maxChars
  const slice = cleaned.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = (lastSpace >= 4 ? slice.slice(0, lastSpace) : slice)
    .replace(/[,;:\-—–\s]+$/, '')
    .trim();
  return trimmed;
}

/**
 * Gesture-gated, rate-limited, backlog-proof Web Speech controller for authentic French
 * Montreal street voices (`fr-CA` -> `fr-FR` -> `fr`).
 */
export class SpeechVoiceController {
  private frenchVoice: SpeechSynthesisVoice | null = null;
  private hasCheckedVoices = false;
  private unlocked = false;
  private muted = false;
  private backgrounded = false;
  private paused = false;
  private realMontreal = false;
  private primed = false;
  private disposed = false;

  private listenerAttached = false;
  private attachedViaEventListener = false;

  // Retained on the instance until onend/onerror to prevent Chromium utterance GC
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private activePriority: VoicePriority = 'normal';
  private activeStartedAt = -Infinity;

  private lastSpokeAt = -Infinity;
  private lastEndedAt = -Infinity;
  private readonly lastLineIndexByKind = new Map<VoiceCueKind, number>();

  private readonly handleVoicesChanged = (): void => {
    this.refreshVoices();
  };

  attach(): void {
    if (this.disposed || this.listenerAttached) return;
    const synth = getSpeechSynth();
    if (!synth) return;

    this.refreshVoices();
    try {
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', this.handleVoicesChanged);
        this.listenerAttached = true;
        this.attachedViaEventListener = true;
      } else if ('onvoiceschanged' in synth) {
        synth.onvoiceschanged = this.handleVoicesChanged;
        this.listenerAttached = true;
        this.attachedViaEventListener = false;
      }
    } catch {
      // Ignore listener attachment issues on restricted platforms
    }
  }

  refreshVoices(): SpeechSynthesisVoice | null {
    const synth = getSpeechSynth();
    if (!synth) {
      this.frenchVoice = null;
      return null;
    }
    try {
      const voices = synth.getVoices();
      if (!voices || voices.length === 0) {
        // Browser loads voices asynchronously — retry on voiceschanged or next speak()
        this.hasCheckedVoices = false;
        this.frenchVoice = null;
        return null;
      }
      this.hasCheckedVoices = true;
      this.frenchVoice = selectFrenchVoice(voices);
      return this.frenchVoice;
    } catch {
      this.frenchVoice = null;
      return null;
    }
  }

  unlock(silenced = false): void {
    if (this.disposed) return;
    this.unlocked = true;
    this.attach();
    const voice = this.refreshVoices();

    // One-shot Safari WebKit silent primer only when Safari is detected and a French voice exists
    if (!this.primed && !silenced && !this.muted && !this.backgrounded && isSafariBrowser() && voice) {
      const synth = getSpeechSynth();
      if (synth && !synth.speaking && !synth.pending) {
        try {
          const prime = new window.SpeechSynthesisUtterance('');
          prime.volume = 0;
          prime.rate = 10;
          prime.lang = voice.lang || 'fr-CA';
          synth.speak(prime);
          this.primed = true;
        } catch {
          // Ignore priming errors
        }
      }
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.cancel();
    }
  }

  setBackgrounded(hidden: boolean): void {
    this.backgrounded = hidden;
    if (hidden) {
      this.cancel();
    }
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  setRealMontreal(enabled: boolean): void {
    this.realMontreal = enabled;
  }

  getSelectedVoice(): SpeechSynthesisVoice | null {
    if (!this.hasCheckedVoices) {
      this.refreshVoices();
    }
    return this.frenchVoice;
  }

  cancel(): void {
    this.activeUtterance = null;
    this.activePriority = 'normal';
    this.activeStartedAt = -Infinity;
    cancelSpeechSynthesis();
  }

  private pickCuratedLine(kind: VoiceCueKind): string {
    const bank = VOICE_PHRASE_BANK[kind];
    if (bank.length <= 1) return bank[0] ?? 'Bonjour!';
    const prevIdx = this.lastLineIndexByKind.get(kind);
    let idx = Math.floor(Math.random() * bank.length);
    if (prevIdx !== undefined && idx === prevIdx) {
      idx = (idx + 1) % bank.length;
    }
    this.lastLineIndexByKind.set(kind, idx);
    return bank[idx];
  }

  speak(opts: SpeakGreetingOptions = {}): boolean {
    if (this.disposed || !this.unlocked || this.muted || this.backgrounded || this.paused) {
      return false;
    }

    const kind: VoiceCueKind = opts.kind ?? 'greeting';
    const allowSpicy = (opts.realMontreal ?? this.realMontreal) === true;
    if (kind === 'spicy' && !allowSpicy) {
      return false;
    }

    const synth = getSpeechSynth();
    if (!synth) return false;

    // Resolve French voice (never fall back to English voices)
    let voice = this.frenchVoice;
    if (!voice || !this.hasCheckedVoices) {
      voice = this.refreshVoices();
    }
    if (!voice) return false;

    const usedCustomClock = typeof opts.nowMs === 'number' && Number.isFinite(opts.nowMs);
    const now = usedCustomClock ? (opts.nowMs as number) : getMonotonicNowMs();
    const wallStartedAt = getMonotonicNowMs();
    const priority: VoicePriority = opts.priority ?? 'normal';

    // Stuck-utterance watchdog (fixes Chromium dropped-onend deadlock)
    if (this.activeUtterance && now - this.activeStartedAt > VOICE_STUCK_WATCHDOG_MS) {
      this.cancel();
    }

    const busy = Boolean(this.activeUtterance || synth.speaking || synth.pending);
    const minCooldown = priority === 'high' ? VOICE_HIGH_COOLDOWN_MS : VOICE_NORMAL_COOLDOWN_MS;
    const lastRef = Math.max(this.lastSpokeAt, this.lastEndedAt);

    if (busy) {
      const canPreempt =
        priority === 'high' &&
        this.activePriority === 'normal' &&
        (this.activeUtterance === null
          ? now - lastRef >= VOICE_HIGH_COOLDOWN_MS
          : now - this.activeStartedAt >= VOICE_PREEMPT_MIN_AGE_MS ||
            now - this.lastSpokeAt >= 7_000);

      if (!canPreempt) {
        return false;
      }
      // Preempt stale lower-priority utterance without pushing onto a FIFO queue
      this.cancel();
    } else if (now - lastRef < minCooldown) {
      return false;
    }

    const phrase =
      typeof opts.text === 'string' && opts.text.trim().length > 0
        ? sanitizeSpeechPhrase(opts.text, VOICE_MAX_PHRASE_CHARS)
        : this.pickCuratedLine(kind);

    if (!phrase) return false;

    try {
      const utt = new window.SpeechSynthesisUtterance(phrase);
      utt.voice = voice;
      utt.lang = voice.lang || 'fr-CA';
      utt.volume = 0.68;
      utt.rate = 1.02;
      utt.pitch = 1.0;

      utt.onend = () => {
        if (this.activeUtterance === utt) {
          this.activeUtterance = null;
          this.activePriority = 'normal';
          this.activeStartedAt = -Infinity;
          this.lastEndedAt = usedCustomClock
            ? now + Math.max(0, getMonotonicNowMs() - wallStartedAt)
            : getMonotonicNowMs();
        }
      };
      utt.onerror = () => {
        if (this.activeUtterance === utt) {
          this.activeUtterance = null;
          this.activePriority = 'normal';
          this.activeStartedAt = -Infinity;
          this.lastEndedAt = usedCustomClock
            ? now + Math.max(0, getMonotonicNowMs() - wallStartedAt)
            : getMonotonicNowMs();
        }
      };

      this.activeUtterance = utt;
      this.activePriority = priority;
      this.activeStartedAt = now;
      this.lastSpokeAt = now;

      synth.speak(utt);
      return true;
    } catch {
      this.activeUtterance = null;
      this.activePriority = 'normal';
      this.activeStartedAt = -Infinity;
      return false;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unlocked = false;
    this.cancel();

    if (this.listenerAttached) {
      const synth = getSpeechSynth();
      if (synth) {
        try {
          if (this.attachedViaEventListener && typeof synth.removeEventListener === 'function') {
            synth.removeEventListener('voiceschanged', this.handleVoicesChanged);
          } else if (!this.attachedViaEventListener && synth.onvoiceschanged === this.handleVoicesChanged) {
            synth.onvoiceschanged = null;
          }
        } catch {
          // Ignore cleanup errors
        }
      }
      this.listenerAttached = false;
      this.attachedViaEventListener = false;
    }
    this.frenchVoice = null;
    this.hasCheckedVoices = false;
    this.lastLineIndexByKind.clear();
  }
}

/* ============================================================================
 * Web Audio Montreal Soundscape & Procedural SFX Engine
 * ============================================================================ */

export interface AmbienceParams {
  speedKmh: number;
  /** Optional vehicle mode override; defaults to the mode set via setVehicleMode(). */
  vehicleMode?: VehicleMode;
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

  /** True during Golden Hour atmosphere (warms birdsong robin/sparrow chorus). */
  isGolden?: boolean;
  /** 0..1 dusk/night blend from AtmosphereSystem.twilight (0 = noon, 0.62 = golden, 1 = night). */
  twilight?: number;
  /** 0..1 precipitation heaviness (0 = clear, 0.3 = light flurry/drizzle, 1.0 = storm). */
  precipIntensity?: number;
  /** 0..1 greenspace density at camera focusXZ (Mount Royal, Jeanne-Mance, La Fontaine, Canal, McGill). */
  parkWeight?: number;
  /** Distance in meters to the Lachine Canal water bank edge (<= 60m activates water lapping). */
  canalDistM?: number;
  /** 0..1 proximity to QDS / Boulevard Saint-Laurent / Rue Crescent nightlife corridors. */
  nightlifeProximity?: number;
  /** Camera AGL altitude in meters (attenuates ground-level beds & birds when high in Drone mode). */
  cameraAltitudeM?: number;
}

export interface SquirrelChitterOptions {
  /** 0..1 proximity intensity (1.0 at <= 5m, 0.28 at 18m). Default: 0.75 */
  intensity?: number;
  /** Stereo pan in [-0.7, +0.7] (+ = right of listener). Default: 0 */
  pan?: number;
  /** Bagel-holding or bell-startled squirrels add an excited rising squeak trill. */
  excited?: boolean;
  /** Optional pitch variation multiplier (0.85..1.18). Default: randomized */
  pitchScale?: number;
  /** Optional schedule delay in seconds (e.g. 0.15s for bell call-and-response). Default: 0 */
  delaySec?: number;
}

export interface ChurchChimeOptions {
  /** Base note in Hz (e.g. 293.66 D4 Notre-Dame, 329.63 E4 Christ Church, 261.63 C4 Mary Queen). */
  baseFreqHz?: number;
  /** Alias for baseFreqHz matching evaluateAmbientZones().nearestChurch.pitchHz. */
  pitchHz?: number;
  /** 0..1 proximity attenuation. Default: 0.75 */
  intensity?: number;
  /** Stereo pan in [-0.65, +0.65]. Default: 0 */
  pan?: number;
}

const BUMP_COOLDOWN_MS = 950;
const SQUIRREL_GLOBAL_COOLDOWN_MS = 4_500;
const CHURCH_CHIME_COOLDOWN_MS = 20_000;
const BELL_COOLDOWN_MS = 240;
const POTHOLE_COOLDOWN_MS = 450;
const HOP_COOLDOWN_MS = 280;
const TOGGLE_TICK_COOLDOWN_MS = 45;

/**
 * One-shot user-gesture unlock events attached to `window` (capture + passive).
 * Includes `touchend`, `pointerup`, and `click` in addition to `pointerdown` because
 * iOS Safari frequently requires `touchend`/`click` to resume `AudioContext` when
 * TouchControls calls `e.preventDefault()` on `onPointerDown`.
 */
export const GESTURE_UNLOCK_EVENTS = ['pointerdown', 'touchend', 'pointerup', 'click'] as const;

/**
 * Balanced Montreal urban/chime/nightlife mix levels (exported as single source of truth).
 */
export const AUDIO_MIX_LEVELS = {
  churchChimePrimeGain: 0.045,
  nightlifeGain: 0.028,
  trafficLowGain: 0.038,
  trafficMidGain: 0.022,
  windGain: 0.042,
  cobbleGain: 0.032,
  cafeGain: 0.052,
  canalGain: 0.046,
  leafGain: 0.016,
  motoEngineGain: 0.042,
} as const;

/**
 * Subtle synthesized Web Audio & French Speech engine for riding a BIXI through Montreal:
 *  - Shared masterGain -> DynamicsCompressorNode (-14dB, 8:1) -> destination bus
 *  - Explicit gesture-gated unlock() (autoplay-safe) + iOS 'interrupted' recovery
 *    + pop-free visibilitychange suspend/resume
 *  - Spoken French greetings (fr-CA -> fr-FR -> fr) with strict cooldown & zero FIFO backlog
 *  - Procedural Montreal soundscape (breeze, cobbles, intensity-scaled weather, café murmur,
 *    Lachine Canal water lapping, warm nightlife pulse, leafy canopy breeze, 3-species stereo birdsong)
 *    strictly capped <= 0.09 RMS
 *  - Tactile SFX: BIXI bell, squirrel chitter, distant church chimes, zero-machine-gun wall thud,
 *    tactile UI switch tick & Real Montreal mode chime, pothole clunk, horn, whoosh, glass chime, shutter
 */
export class BikeAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  private ambientSources: (AudioBufferSourceNode | OscillatorNode)[] = [];
  private allNodes: AudioNode[] = [];

  private whiteNoiseBuffer: AudioBuffer | null = null;

  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private cobbleGain: GainNode | null = null;
  private weatherGain: GainNode | null = null;
  private weatherFilter: BiquadFilterNode | null = null;
  private cafeGain: GainNode | null = null;
  private canalGain: GainNode | null = null;
  private canalBandpass: BiquadFilterNode | null = null;
  private nightlifeGain: GainNode | null = null;
  private leafGain: GainNode | null = null;
  private trafficLowGain: GainNode | null = null;
  private trafficMidGain: GainNode | null = null;
  private motoOsc1: OscillatorNode | null = null;
  private motoOsc2: OscillatorNode | null = null;
  private motoLfo: OscillatorNode | null = null;
  private motoFilter: BiquadFilterNode | null = null;
  private motoGain: GainNode | null = null;
  private vehicleMode: VehicleMode = 'classic';
  private lastSpeedKmh = 0;
  private nextCarWhooshAtCtx = 0;
  private nextCafeClinkAtCtx = 0;

  private birdBusGain: GainNode | null = null;
  private churchBellBus: GainNode | null = null;

  private nextBirdAtCtx = 0;
  private activeBirdEndsAt: number[] = [];
  private lastBirdPanSign = 1;

  private lastBumpAt = -Infinity;
  private lastSquirrelChitterAt = -Infinity;
  private lastChurchChimeAt = -Infinity;
  private lastBellAt = -Infinity;
  private lastPotholeAt = -Infinity;
  private lastHopAt = -Infinity;
  private lastToggleTickAt = -Infinity;

  private unlocked = false;
  private muted = false;
  private backgrounded = false;
  private realMontreal = false;
  private suspendTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingResume: Promise<void> | null = null;
  private visibilityAttached = false;
  private stateChangeAttached = false;
  private gestureUnlockAttached = false;
  private iosSilentPrimed = false;
  private disposed = false;

  private readonly voice = new SpeechVoiceController();

  private readonly handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined') {
      this.setBackgrounded(Boolean(document.hidden));
    }
  };

  private readonly handleGestureUnlock = (): void => {
    if (this.disposed) {
      this.removeGestureUnlockListeners();
      return;
    }
    this.unlock();
    if (this.ctx && this.ctx.state === 'running') {
      this.removeGestureUnlockListeners();
    }
  };

  private readonly handleCtxStateChange = (): void => {
    if (this.disposed || !this.ctx) return;
    if (this.ctx.state === 'running') {
      this.removeGestureUnlockListeners();
      return;
    }
    if (this.muted || this.backgrounded || !this.unlocked) return;
    if (BikeAudioEngine.isResumableState(this.ctx)) {
      void this.triggerResume(this.ctx);
      this.ensureGestureUnlockListeners();
    }
  };

  private triggerResume(ctx: AudioContext, force = false): Promise<void> | null {
    if (!force && this.pendingResume) return this.pendingResume;
    try {
      const p = ctx.resume();
      if (p && typeof p.then === 'function') {
        const tracked = p
          .then(() => {
            if (!this.disposed && this.ctx === ctx && ctx.state === 'running') {
              this.removeGestureUnlockListeners();
            }
          })
          .catch(() => {})
          .finally(() => {
            if (this.pendingResume === tracked) {
              this.pendingResume = null;
            }
          });
        this.pendingResume = tracked;
        return tracked;
      }
    } catch {
      // Ignore resume errors
    }
    return null;
  }

  constructor() {
    if (typeof document !== 'undefined') {
      this.backgrounded = Boolean(document.hidden);
    }
    this.ensureGestureUnlockListeners();
  }

  private ensureGestureUnlockListeners(): void {
    if (
      this.gestureUnlockAttached ||
      this.disposed ||
      typeof window === 'undefined' ||
      typeof window.addEventListener !== 'function'
    ) {
      return;
    }
    for (let i = 0; i < GESTURE_UNLOCK_EVENTS.length; i++) {
      window.addEventListener(GESTURE_UNLOCK_EVENTS[i], this.handleGestureUnlock, {
        capture: true,
        passive: true,
      });
    }
    this.gestureUnlockAttached = true;
  }

  private removeGestureUnlockListeners(): void {
    if (
      !this.gestureUnlockAttached ||
      typeof window === 'undefined' ||
      typeof window.removeEventListener !== 'function'
    ) {
      this.gestureUnlockAttached = false;
      return;
    }
    for (let i = 0; i < GESTURE_UNLOCK_EVENTS.length; i++) {
      window.removeEventListener(GESTURE_UNLOCK_EVENTS[i], this.handleGestureUnlock, {
        capture: true,
      });
    }
    this.gestureUnlockAttached = false;
  }

  private static isResumableState(ctx: AudioContext): boolean {
    const state = ctx.state as string;
    return state === 'suspended' || state === 'interrupted';
  }

  private trackNode<T extends AudioNode>(node: T): T {
    this.allNodes.push(node);
    return node;
  }

  private ensureVisibilityListener(): void {
    if (this.visibilityAttached || this.disposed || typeof document === 'undefined') return;
    this.backgrounded = Boolean(document.hidden);
    this.voice.setBackgrounded(this.backgrounded);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    this.visibilityAttached = true;
  }

  /**
   * Explicitly unlock/create AudioContext and Web Speech controller from a direct user gesture.
   * Safe across strict browser autoplay policies and iOS 'interrupted' state — never throws.
   */
  unlock(): void {
    if (this.disposed || typeof window === 'undefined') return;
    this.ensureVisibilityListener();
    this.voice.unlock(this.muted || this.backgrounded);

    try {
      if (!this.ctx) {
        const AudioCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtor) return;
        this.ctx = new AudioCtor();
        if (typeof this.ctx.addEventListener === 'function') {
          this.ctx.addEventListener('statechange', this.handleCtxStateChange);
          this.stateChangeAttached = true;
        }
        this.setupMasterBus();
        this.setupAmbience();
      }
      this.unlocked = true;

      if (this.muted || this.backgrounded) {
        if (this.masterGain) {
          this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.025);
        }
        if (this.ctx.state === 'running') {
          void this.ctx.suspend().catch(() => {});
        }
      } else {
        this.clearSuspendTimer();
        if (!this.iosSilentPrimed && typeof this.ctx.createBuffer === 'function') {
          try {
            const silentBuf = this.ctx.createBuffer(
              1,
              1,
              Math.max(8000, this.ctx.sampleRate || 22050),
            );
            const silentSrc = this.ctx.createBufferSource();
            silentSrc.buffer = silentBuf;
            silentSrc.connect(this.masterGain ?? this.ctx.destination);
            silentSrc.start(0);
            this.iosSilentPrimed = true;
          } catch {
            // Ignore iOS silent prime errors
          }
        }
        if (BikeAudioEngine.isResumableState(this.ctx)) {
          void this.triggerResume(this.ctx, true);
          this.ensureGestureUnlockListeners();
        }
        if (this.masterGain) {
          this.masterGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.03);
        }
        if (this.ctx.state === 'running') {
          this.removeGestureUnlockListeners();
        }
      }
    } catch {
      // Autoplay or audio device blocked — remain silently degraded
    }
  }

  isRunning(): boolean {
    return (
      !this.disposed &&
      !this.muted &&
      !this.backgrounded &&
      this.ctx !== null &&
      this.ctx.state === 'running'
    );
  }

  private getRunningCtx(): AudioContext | null {
    if (this.disposed || this.muted || this.backgrounded || !this.ctx) return null;
    if (this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  private getOutputNode(): AudioNode | null {
    return this.masterGain ?? this.ctx?.destination ?? null;
  }

  private createPanner(ctx: AudioContext, pan: number, dest: AudioNode): AudioNode {
    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      const clamped = Number.isFinite(pan) ? clamp(pan, -1, 1) : 0;
      panner.pan.setValueAtTime(clamped, ctx.currentTime);
      panner.connect(dest);
      return panner;
    }
    return dest;
  }

  /**
   * Executes a discrete gesture-initiated SFX immediately if AudioContext is running,
   * or right after an in-flight `ctx.resume()` resolves within `maxWaitMs` (prevents
   * dropping the very first click/toggle sound on page load).
   */
  private runWhenReady(
    maxWaitMs: number,
    fn: (ctx: AudioContext, out: AudioNode) => void,
  ): boolean {
    if (this.disposed || this.muted || this.backgrounded || !this.ctx) return false;
    const ctx = this.ctx;
    const out = this.getOutputNode();
    if (!out) return false;

    if (ctx.state === 'running') {
      fn(ctx, out);
      return true;
    }

    if (BikeAudioEngine.isResumableState(ctx)) {
      const requestedAt = getMonotonicNowMs();
      const resumePromise = this.triggerResume(ctx);
      if (resumePromise) {
        void resumePromise.then(() => {
          if (
            this.disposed ||
            this.muted ||
            this.backgrounded ||
            this.ctx !== ctx ||
            ctx.state !== 'running'
          ) {
            return;
          }
          if (getMonotonicNowMs() - requestedAt > maxWaitMs) return;
          const readyOut = this.getOutputNode();
          if (readyOut) fn(ctx, readyOut);
        });
        return true;
      }
    }

    return false;
  }

  private setupMasterBus(): void {
    if (!this.ctx) return;
    const masterGain = this.trackNode(this.ctx.createGain());
    masterGain.gain.value = this.muted || this.backgrounded ? 0 : 1;

    const compressor = this.trackNode(this.ctx.createDynamicsCompressor());
    compressor.threshold.value = -14;
    compressor.knee.value = 6;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.0015;
    compressor.release.value = 0.11;

    masterGain.connect(compressor);
    compressor.connect(this.ctx.destination);

    this.masterGain = masterGain;
  }

  private setupAmbience(): void {
    if (!this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const out = this.masterGain;

    // 1. Shared 2s loop-crossfaded pink noise buffer (zero seam clicks, zero per-frame allocations)
    const pinkSize = Math.max(256, Math.floor(ctx.sampleRate * 2));
    const pinkBuffer = ctx.createBuffer(1, pinkSize, ctx.sampleRate);
    const pinkData = pinkBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < pinkSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.042;
      b2 = 0.95 * b2 + white * 0.075;
      pinkData[i] = clamp(b0 + b1 + b2, -1, 1);
    }
    // 64-sample cosine wrap crossfade eliminates loop-point discontinuity
    const fadeSamples = Math.min(64, Math.floor(pinkSize / 4));
    for (let i = 0; i < fadeSamples; i++) {
      const w = 0.5 - 0.5 * Math.cos((Math.PI * i) / fadeSamples);
      const tailIdx = pinkSize - fadeSamples + i;
      pinkData[i] = pinkData[i] * w + pinkData[tailIdx] * (1 - w);
    }

    // 2. Shared 0.5s white noise buffer reused by all transient SFX (zero per-call AudioBuffer allocations!)
    const whiteSize = Math.max(128, Math.floor(ctx.sampleRate * 0.5));
    const whiteBuffer = ctx.createBuffer(1, whiteSize, ctx.sampleRate);
    const whiteData = whiteBuffer.getChannelData(0);
    for (let i = 0; i < whiteSize; i++) {
      whiteData[i] = Math.random() * 2 - 1;
    }
    this.whiteNoiseBuffer = whiteBuffer;

    // Layer 1a: Soft breeze / tire hum
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = pinkBuffer;
    windSrc.loop = true;
    const windFilter = this.trackNode(ctx.createBiquadFilter());
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 320;
    windFilter.Q.value = 0.9;
    const windGain = this.trackNode(ctx.createGain());
    windGain.gain.value = 0;
    windSrc.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(out);
    windSrc.start();

    // Layer 1b: Subtle Old Montreal cobble tire rumble
    const cobbleSrc = ctx.createBufferSource();
    cobbleSrc.buffer = pinkBuffer;
    cobbleSrc.loop = true;
    const cobbleFilter = this.trackNode(ctx.createBiquadFilter());
    cobbleFilter.type = 'lowpass';
    cobbleFilter.frequency.value = 95;
    cobbleFilter.Q.value = 0.8;
    const cobbleGain = this.trackNode(ctx.createGain());
    cobbleGain.gain.value = 0;
    cobbleSrc.connect(cobbleFilter);
    cobbleFilter.connect(cobbleGain);
    cobbleGain.connect(out);
    cobbleSrc.start();

    // Layer 2: Intensity-scaled winter snow wind / gentle rain patter
    const weatherSrc = ctx.createBufferSource();
    weatherSrc.buffer = pinkBuffer;
    weatherSrc.loop = true;
    const weatherFilter = this.trackNode(ctx.createBiquadFilter());
    weatherFilter.type = 'bandpass';
    weatherFilter.frequency.value = 1600;
    weatherFilter.Q.value = 0.65;
    const weatherGain = this.trackNode(ctx.createGain());
    weatherGain.gain.value = 0;
    weatherSrc.connect(weatherFilter);
    weatherFilter.connect(weatherGain);
    weatherGain.connect(out);
    weatherSrc.start();

    // Layer 3: Warm distant Montreal café terrasse murmur (modulated by two slow LFOs)
    const cafeSrc = ctx.createBufferSource();
    cafeSrc.buffer = pinkBuffer;
    cafeSrc.loop = true;
    const cafeFilter = this.trackNode(ctx.createBiquadFilter());
    cafeFilter.type = 'bandpass';
    cafeFilter.frequency.value = 720;
    cafeFilter.Q.value = 0.75;
    const cafeModGain = this.trackNode(ctx.createGain());
    cafeModGain.gain.value = 0.65;

    const lfo1 = ctx.createOscillator();
    lfo1.type = 'sine';
    lfo1.frequency.value = 0.23;
    const lfo1Depth = this.trackNode(ctx.createGain());
    lfo1Depth.gain.value = 0.2;
    lfo1.connect(lfo1Depth);
    lfo1Depth.connect(cafeModGain.gain);

    const lfo2 = ctx.createOscillator();
    lfo2.type = 'sine';
    lfo2.frequency.value = 0.41;
    const lfo2Depth = this.trackNode(ctx.createGain());
    lfo2Depth.gain.value = 0.14;
    lfo2.connect(lfo2Depth);
    lfo2Depth.connect(cafeModGain.gain);

    const cafeGain = this.trackNode(ctx.createGain());
    cafeGain.gain.value = 0;
    cafeSrc.connect(cafeFilter);
    cafeFilter.connect(cafeModGain);
    cafeModGain.connect(cafeGain);
    cafeGain.connect(out);
    cafeSrc.start();
    lfo1.start();
    lfo2.start();

    // Layer 4: Lachine Canal gentle water lapping (dual incommensurate LFOs)
    const canalSrc = ctx.createBufferSource();
    canalSrc.buffer = pinkBuffer;
    canalSrc.loop = true;
    const canalBandpass = this.trackNode(ctx.createBiquadFilter());
    canalBandpass.type = 'bandpass';
    canalBandpass.frequency.value = 560;
    canalBandpass.Q.value = 0.85;
    const canalLowpass = this.trackNode(ctx.createBiquadFilter());
    canalLowpass.type = 'lowpass';
    canalLowpass.frequency.value = 1350;
    canalLowpass.Q.value = 0.7;
    const canalModGain = this.trackNode(ctx.createGain());
    canalModGain.gain.value = 0.55;

    const canalLfo1 = ctx.createOscillator();
    canalLfo1.type = 'sine';
    canalLfo1.frequency.value = 0.17;
    const canalLfo1Depth = this.trackNode(ctx.createGain());
    canalLfo1Depth.gain.value = 0.24;
    canalLfo1.connect(canalLfo1Depth);
    canalLfo1Depth.connect(canalModGain.gain);

    const canalLfo2 = ctx.createOscillator();
    canalLfo2.type = 'sine';
    canalLfo2.frequency.value = 0.31;
    const canalLfo2Depth = this.trackNode(ctx.createGain());
    canalLfo2Depth.gain.value = 0.16;
    canalLfo2.connect(canalLfo2Depth);
    canalLfo2Depth.connect(canalModGain.gain);

    const canalGain = this.trackNode(ctx.createGain());
    canalGain.gain.value = 0;
    canalSrc.connect(canalBandpass);
    canalBandpass.connect(canalLowpass);
    canalLowpass.connect(canalModGain);
    canalModGain.connect(canalGain);
    canalGain.connect(out);
    canalSrc.start();
    canalLfo1.start();
    canalLfo2.start();

    // Layer 5: Warm muffled nightlife pulse (QDS / Saint-Laurent / Crescent at dusk & night)
    // Soft A-minor-7th bass/pad chord through 230 Hz lowpass pulsed at ~117 BPM (1.95 Hz)
    const nightlifeLowpass = this.trackNode(ctx.createBiquadFilter());
    nightlifeLowpass.type = 'lowpass';
    nightlifeLowpass.frequency.value = 230;
    nightlifeLowpass.Q.value = 0.75;
    const nightlifePulseGain = this.trackNode(ctx.createGain());
    nightlifePulseGain.gain.value = 0.42;
    const nightlifeGain = this.trackNode(ctx.createGain());
    nightlifeGain.gain.value = 0;

    const nightVoices: readonly (readonly [number, number])[] = [
      [55.0, 0.48], // A1 sub
      [110.0, 0.26], // A2 root
      [130.81, 0.14], // C3 minor 3rd
      [164.81, 0.1], // E3 5th
    ];
    const nightOscs: OscillatorNode[] = [];
    for (let i = 0; i < nightVoices.length; i++) {
      const [freq, amp] = nightVoices[i];
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const g = this.trackNode(ctx.createGain());
      g.gain.value = amp;
      osc.connect(g);
      g.connect(nightlifeLowpass);
      osc.start();
      nightOscs.push(osc);
    }

    const nightlifeLfo = ctx.createOscillator();
    nightlifeLfo.type = 'sine';
    nightlifeLfo.frequency.value = 1.95; // ~117 BPM Montreal lounge/house warmth
    const nightlifeLfoDepth = this.trackNode(ctx.createGain());
    nightlifeLfoDepth.gain.value = 0.36;
    nightlifeLfo.connect(nightlifeLfoDepth);
    nightlifeLfoDepth.connect(nightlifePulseGain.gain);
    nightlifeLfo.start();

    nightlifeLowpass.connect(nightlifePulseGain);
    nightlifePulseGain.connect(nightlifeGain);
    nightlifeGain.connect(out);

    // Layer 6: Soft leafy park canopy breeze
    const leafSrc = ctx.createBufferSource();
    leafSrc.buffer = pinkBuffer;
    leafSrc.loop = true;
    const leafFilter = this.trackNode(ctx.createBiquadFilter());
    leafFilter.type = 'bandpass';
    leafFilter.frequency.value = 950;
    leafFilter.Q.value = 1.1;
    const leafGain = this.trackNode(ctx.createGain());
    leafGain.gain.value = 0;
    leafSrc.connect(leafFilter);
    leafFilter.connect(leafGain);
    leafGain.connect(out);
    leafSrc.start();

    // Layer 6b: Authentic Montreal Urban Street Traffic Wash (soft distant low hum + subtle tire sheen)
    const trafficLowSrc = ctx.createBufferSource();
    trafficLowSrc.buffer = pinkBuffer;
    trafficLowSrc.loop = true;
    const trafficLowFilter = this.trackNode(ctx.createBiquadFilter());
    trafficLowFilter.type = 'lowpass';
    trafficLowFilter.frequency.value = 145;
    trafficLowFilter.Q.value = 0.65;
    const trafficLowGain = this.trackNode(ctx.createGain());
    trafficLowGain.gain.value = 0;
    trafficLowSrc.connect(trafficLowFilter);
    trafficLowFilter.connect(trafficLowGain);
    trafficLowGain.connect(out);
    trafficLowSrc.start();

    const trafficMidSrc = ctx.createBufferSource();
    trafficMidSrc.buffer = pinkBuffer;
    trafficMidSrc.loop = true;
    const trafficMidFilter = this.trackNode(ctx.createBiquadFilter());
    trafficMidFilter.type = 'bandpass';
    trafficMidFilter.frequency.value = 420;
    trafficMidFilter.Q.value = 0.65;
    const trafficMidGain = this.trackNode(ctx.createGain());
    trafficMidGain.gain.value = 0;
    trafficMidSrc.connect(trafficMidFilter);
    trafficMidFilter.connect(trafficMidGain);
    trafficMidGain.connect(out);
    trafficMidSrc.start();

    // Layer 6c: Subtle warm twin-cylinder motorcycle purr (lowpassed muffler warmth, 0 gain in BIXI modes)
    const motoFilter = this.trackNode(ctx.createBiquadFilter());
    motoFilter.type = 'lowpass';
    motoFilter.frequency.value = 160;
    motoFilter.Q.value = 1.5;

    const motoPulseGain = this.trackNode(ctx.createGain());
    motoPulseGain.gain.value = 0.86;

    const motoGain = this.trackNode(ctx.createGain());
    motoGain.gain.value = 0;

    const motoOsc1 = ctx.createOscillator();
    motoOsc1.type = 'triangle';
    motoOsc1.frequency.value = 44;
    const motoOsc1Gain = this.trackNode(ctx.createGain());
    motoOsc1Gain.gain.value = 0.78;
    motoOsc1.connect(motoOsc1Gain);
    motoOsc1Gain.connect(motoFilter);

    const motoOsc2 = ctx.createOscillator();
    motoOsc2.type = 'sawtooth';
    motoOsc2.frequency.value = 88;
    const motoOsc2Gain = this.trackNode(ctx.createGain());
    motoOsc2Gain.gain.value = 0.22;
    motoOsc2.connect(motoOsc2Gain);
    motoOsc2Gain.connect(motoFilter);

    const motoLfo = ctx.createOscillator();
    motoLfo.type = 'sine';
    motoLfo.frequency.value = 7.5;
    const motoLfoDepth = this.trackNode(ctx.createGain());
    motoLfoDepth.gain.value = 0.14;
    motoLfo.connect(motoLfoDepth);
    motoLfoDepth.connect(motoPulseGain.gain);

    motoFilter.connect(motoPulseGain);
    motoPulseGain.connect(motoGain);
    motoGain.connect(out);
    motoOsc1.start();
    motoOsc2.start();
    motoLfo.start();

    // Spatial Sub-Bus A: Woodland Birdsong Bus (dry + subtle stereo canopy delay)
    const birdBusGain = this.trackNode(ctx.createGain());
    birdBusGain.gain.value = 0;
    const birdDryGain = this.trackNode(ctx.createGain());
    birdDryGain.gain.value = 0.76;
    birdBusGain.connect(birdDryGain);
    birdDryGain.connect(out);

    if (typeof ctx.createDelay === 'function') {
      const birdWetGain = this.trackNode(ctx.createGain());
      birdWetGain.gain.value = 0.28;

      const delayL = this.trackNode(ctx.createDelay(0.15));
      delayL.delayTime.value = 0.037;
      const delayR = this.trackNode(ctx.createDelay(0.15));
      delayR.delayTime.value = 0.053;

      const lpL = this.trackNode(ctx.createBiquadFilter());
      lpL.type = 'lowpass';
      lpL.frequency.value = 2200;
      lpL.Q.value = 0.7;
      const lpR = this.trackNode(ctx.createBiquadFilter());
      lpR.type = 'lowpass';
      lpR.frequency.value = 2200;
      lpR.Q.value = 0.7;

      const fbL = this.trackNode(ctx.createGain());
      fbL.gain.value = 0.26;
      const fbR = this.trackNode(ctx.createGain());
      fbR.gain.value = 0.26;

      birdBusGain.connect(delayL);
      birdBusGain.connect(delayR);

      delayL.connect(lpL);
      delayR.connect(lpR);

      // Gentle foliage-darkened cross-coupled stereo bounce
      lpL.connect(fbL);
      fbL.connect(delayR);
      lpR.connect(fbR);
      fbR.connect(delayL);

      if (typeof ctx.createStereoPanner === 'function') {
        const panL = this.trackNode(ctx.createStereoPanner());
        panL.pan.value = -0.55;
        const panR = this.trackNode(ctx.createStereoPanner());
        panR.pan.value = 0.55;
        lpL.connect(panL);
        panL.connect(birdWetGain);
        lpR.connect(panR);
        panR.connect(birdWetGain);
      } else {
        lpL.connect(birdWetGain);
        lpR.connect(birdWetGain);
      }
      birdWetGain.connect(out);
    }

    // Spatial Sub-Bus B: Distant Montreal Cathedral Chime Bus
    const churchBellBus = this.trackNode(ctx.createGain());
    churchBellBus.gain.value = 1;
    churchBellBus.connect(out);

    this.ambientSources = [
      windSrc,
      cobbleSrc,
      weatherSrc,
      cafeSrc,
      lfo1,
      lfo2,
      canalSrc,
      canalLfo1,
      canalLfo2,
      ...nightOscs,
      nightlifeLfo,
      leafSrc,
      trafficLowSrc,
      trafficMidSrc,
      motoOsc1,
      motoOsc2,
      motoLfo,
    ];

    this.windFilter = windFilter;
    this.windGain = windGain;
    this.cobbleGain = cobbleGain;
    this.weatherFilter = weatherFilter;
    this.weatherGain = weatherGain;
    this.cafeGain = cafeGain;
    this.canalBandpass = canalBandpass;
    this.canalGain = canalGain;
    this.nightlifeGain = nightlifeGain;
    this.leafGain = leafGain;
    this.trafficLowGain = trafficLowGain;
    this.trafficMidGain = trafficMidGain;
    this.motoOsc1 = motoOsc1;
    this.motoOsc2 = motoOsc2;
    this.motoLfo = motoLfo;
    this.motoFilter = motoFilter;
    this.motoGain = motoGain;
    this.birdBusGain = birdBusGain;
    this.churchBellBus = churchBellBus;
  }

  private clearSuspendTimer(): void {
    if (this.suspendTimer !== null) {
      clearTimeout(this.suspendTimer);
      this.suspendTimer = null;
    }
  }

  private scheduleSuspend(): void {
    this.clearSuspendTimer();
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    this.suspendTimer = setTimeout(() => {
      this.suspendTimer = null;
      if ((this.muted || this.backgrounded) && !this.disposed && this.ctx?.state === 'running') {
        void this.ctx.suspend().catch(() => {});
      }
    }, 80);
  }

  private silenceAmbientBuses(ctx: AudioContext, tc = 0.025): void {
    const now = ctx.currentTime;
    if (this.masterGain) this.masterGain.gain.setTargetAtTime(0, now, tc);
    if (this.birdBusGain) this.birdBusGain.gain.setTargetAtTime(0, now, tc);
    if (this.churchBellBus) this.churchBellBus.gain.setTargetAtTime(0, now, tc);
    if (this.windGain) this.windGain.gain.setTargetAtTime(0, now, tc);
    if (this.cobbleGain) this.cobbleGain.gain.setTargetAtTime(0, now, tc);
    if (this.weatherGain) this.weatherGain.gain.setTargetAtTime(0, now, tc);
    if (this.cafeGain) this.cafeGain.gain.setTargetAtTime(0, now, tc);
    if (this.canalGain) this.canalGain.gain.setTargetAtTime(0, now, tc);
    if (this.nightlifeGain) this.nightlifeGain.gain.setTargetAtTime(0, now, tc);
    if (this.leafGain) this.leafGain.gain.setTargetAtTime(0, now, tc);
    if (this.trafficLowGain) this.trafficLowGain.gain.setTargetAtTime(0, now, tc);
    if (this.trafficMidGain) this.trafficMidGain.gain.setTargetAtTime(0, now, tc);
    if (this.motoGain) this.motoGain.gain.setTargetAtTime(0, now, tc);
    this.nextBirdAtCtx = 0;
    this.nextCarWhooshAtCtx = 0;
    this.nextCafeClinkAtCtx = 0;
    this.activeBirdEndsAt = [];
  }

  setBackgrounded(hidden: boolean): void {
    if (this.backgrounded === hidden || this.disposed) return;
    this.backgrounded = hidden;
    this.voice.setBackgrounded(hidden);
    this.clearSuspendTimer();

    const ctx = this.ctx;
    if (!ctx) return;

    const now = ctx.currentTime;
    if (hidden) {
      // Pop-free ramp followed by deferred suspend (matching setMuted(true))
      if (this.masterGain) this.masterGain.gain.setTargetAtTime(0, now, 0.025);
      if (this.birdBusGain) this.birdBusGain.gain.setTargetAtTime(0, now, 0.025);
      if (this.churchBellBus) this.churchBellBus.gain.setTargetAtTime(0, now, 0.025);
      this.nextBirdAtCtx = 0;
      this.activeBirdEndsAt = [];
      this.scheduleSuspend();
    } else if (!this.muted && this.unlocked) {
      if (BikeAudioEngine.isResumableState(ctx)) {
        void this.triggerResume(ctx);
      }
      if (this.masterGain) this.masterGain.gain.setTargetAtTime(1, now, 0.06);
      if (this.churchBellBus) this.churchBellBus.gain.setTargetAtTime(1, now, 0.06);
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.disposed) return;
    this.voice.setMuted(muted);
    this.clearSuspendTimer();

    if (!muted) {
      if (!this.backgrounded) {
        this.unlock();
        if (this.ctx) {
          if (this.masterGain) {
            this.masterGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.03);
          }
          if (this.churchBellBus) {
            this.churchBellBus.gain.setTargetAtTime(1, this.ctx.currentTime, 0.04);
          }
        }
      }
      return;
    }

    if (this.ctx) {
      this.silenceAmbientBuses(this.ctx, 0.025);
      this.scheduleSuspend();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  getVehicleMode(): VehicleMode {
    return this.vehicleMode;
  }

  /**
   * Switch active vehicle mode (`classic` | `ebike` | `motorcycle`).
   * Smoothly fades in the subtle muffled twin-cylinder motorcycle purr in `'motorcycle'` mode
   * and silences it cleanly in BIXI modes. Safe in Node tests and when muted.
   */
  setVehicleMode(mode: VehicleMode): void {
    this.vehicleMode = mode;
    this.updateMotorcycleEngine(this.lastSpeedKmh, false, 1);
  }

  /**
   * Convenience speed/vehicle updater (also updated automatically every frame by `updateAmbience`).
   */
  update(speedKmh: number, vehicleMode?: VehicleMode): void {
    if (vehicleMode !== undefined) {
      this.vehicleMode = vehicleMode;
    }
    this.lastSpeedKmh = Math.max(0, Number.isFinite(speedKmh) ? speedKmh : 0);
    this.updateMotorcycleEngine(this.lastSpeedKmh, false, 1);
  }

  private updateMotorcycleEngine(
    speedKmh: number,
    braking: boolean,
    altitudeFactor: number,
  ): void {
    const ctx = this.getRunningCtx();
    if (
      !ctx ||
      !this.motoGain ||
      !this.motoFilter ||
      !this.motoOsc1 ||
      !this.motoOsc2 ||
      !this.motoLfo
    ) {
      return;
    }
    const now = ctx.currentTime;
    if (this.vehicleMode !== 'motorcycle') {
      this.motoGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }

    const speedT = clamp(speedKmh / 80, 0, 1);
    const brakePitchScale = braking ? 0.9 : 1.0;
    const baseHz = (44 + speedT * 78) * brakePitchScale;
    const cutoffHz = clamp(155 + speedT * 225 - (braking ? 38 : 0), 120, 400);
    const lfoHz = 7.5 + speedT * 14.5;
    const targetGain =
      (0.014 + (AUDIO_MIX_LEVELS.motoEngineGain - 0.014) * Math.pow(speedT, 0.75)) *
      clamp(altitudeFactor, 0, 1);

    this.motoOsc1.frequency.setTargetAtTime(baseHz, now, 0.09);
    this.motoOsc2.frequency.setTargetAtTime(baseHz * 2.0, now, 0.09);
    this.motoLfo.frequency.setTargetAtTime(lfoHz, now, 0.12);
    this.motoFilter.frequency.setTargetAtTime(cutoffHz, now, 0.1);
    this.motoGain.gain.setTargetAtTime(targetGain, now, 0.1);
  }

  /** @deprecated Legacy toggle kept strictly opt-in for backwards compatibility. */
  setRealMontreal(enabled: boolean): void {
    this.realMontreal = enabled;
    this.voice.setRealMontreal(enabled);
  }

  isRealMontreal(): boolean {
    return this.realMontreal;
  }

  setVoicePaused(paused: boolean): void {
    this.voice.setPaused(paused);
  }

  cancelSpeech(): void {
    this.voice.cancel();
  }

  /**
   * Speaks a crisp French Montreal greeting (`fr-CA` -> `fr-FR` -> `fr`).
   * Accepts either an options object (`{ kind, text, priority, realMontreal, nowMs }`)
   * or an explicit French phrase + options (`speakGreeting('Bonjour!', { priority: 'high' })`).
   * Strictly gesture-gated, rate-limited (>= 7.5s high / >= 9.5s normal), and silent when
   * no French voice is installed.
   */
  speakGreeting(opts?: SpeakGreetingOptions): boolean;
  speakGreeting(textFr: string, opts?: Omit<SpeakGreetingOptions, 'text'>): boolean;
  speakGreeting(
    textOrOpts?: string | SpeakGreetingOptions,
    extraOpts?: Omit<SpeakGreetingOptions, 'text'>,
  ): boolean {
    if (this.disposed || this.muted || this.backgrounded) {
      return false;
    }
    const opts: SpeakGreetingOptions =
      typeof textOrOpts === 'string'
        ? { ...(extraOpts ?? {}), text: textOrOpts }
        : { ...(textOrOpts ?? {}) };
    if (opts.realMontreal === undefined) {
      opts.realMontreal = this.realMontreal;
    }
    return this.voice.speak(opts);
  }

  /**
   * Update continuous procedural Montreal ambient soundscape layers & organic 3-species birdsong.
   * Combined steady ambient level is strictly capped <= 0.09 RMS so bell & chimes stay crisp.
   */
  updateAmbience(params: AmbienceParams): void {
    const ctx = this.getRunningCtx();
    if (
      !ctx ||
      !this.windGain ||
      !this.windFilter ||
      !this.cobbleGain ||
      !this.weatherGain ||
      !this.weatherFilter ||
      !this.cafeGain ||
      !this.canalGain ||
      !this.canalBandpass ||
      !this.nightlifeGain ||
      !this.leafGain ||
      !this.birdBusGain
    ) {
      return;
    }

    const now = ctx.currentTime;
    const speedKmh = Math.max(0, Number.isFinite(params.speedKmh) ? params.speedKmh : 0);
    this.lastSpeedKmh = speedKmh;
    if (params.vehicleMode !== undefined) {
      this.vehicleMode = params.vehicleMode;
    }
    const windSpeedKmh = Math.max(0, params.windSpeedKmh ?? 0);
    const effectiveBreeze = Math.max(speedKmh, windSpeedKmh * 0.45);
    const breezeT = clamp((effectiveBreeze - 3) / (this.vehicleMode === 'motorcycle' ? 68 : 28), 0, 1);

    const altitudeM = Math.max(0, params.cameraAltitudeM ?? 0);
    const bedAltitudeFactor = clamp(1 - (altitudeM - 10) / 55, 0, 1);

    // Subtle procedural motorcycle engine hum/purr (silent in classic/ebike modes)
    this.updateMotorcycleEngine(speedKmh, Boolean(params.braking), bedAltitudeFactor);

    // Layer 1a: Breeze / tire hum (gentle, balanced street feel)
    this.windGain.gain.setTargetAtTime(breezeT * AUDIO_MIX_LEVELS.windGain, now, 0.2);
    this.windFilter.frequency.setTargetAtTime(240 + breezeT * 480, now, 0.2);

    // Layer 1b: Cobblestone rumble
    const cobbleT = params.onCobbles ? clamp((speedKmh - 4) / 20, 0, 1) : 0;
    this.cobbleGain.gain.setTargetAtTime(cobbleT * AUDIO_MIX_LEVELS.cobbleGain, now, 0.15);

    // Layer 2: Intensity-scaled winter snow wind or gentle rain texture (max 0.022)
    const isRaining = params.isRaining ?? params.precip === 'rain';
    const isSnowing = params.isSnowing ?? (params.precip === 'snow' || (params.snowFactor ?? 0) > 0.35);
    const precipIntensity = clamp(
      params.precipIntensity ?? (isRaining ? 0.85 : isSnowing ? 0.55 : 0),
      0,
      1,
    );

    if (isRaining) {
      this.weatherFilter.frequency.setTargetAtTime(3200, now, 0.25);
      this.weatherFilter.Q.setTargetAtTime(0.55, now, 0.25);
      this.weatherGain.gain.setTargetAtTime(0.012 + 0.01 * precipIntensity, now, 0.3);
    } else if (isSnowing) {
      this.weatherFilter.frequency.setTargetAtTime(1600, now, 0.25);
      this.weatherFilter.Q.setTargetAtTime(0.65, now, 0.25);
      this.weatherGain.gain.setTargetAtTime(0.01 + 0.008 * precipIntensity, now, 0.3);
    } else {
      this.weatherGain.gain.setTargetAtTime(0, now, 0.3);
    }

    // Layer 3: Warm Montreal café terrasse murmur & subtle ceramic clinks
    let cafeProximity = 0;
    if (typeof params.nearCafeDistM === 'number' && Number.isFinite(params.nearCafeDistM)) {
      cafeProximity = Math.pow(clamp(1 - params.nearCafeDistM / 46, 0, 1), 1.3);
    } else if (params.nearCafe) {
      cafeProximity = 1;
    }
    const cafeNightScale = params.isNight ? 0.68 : 1;
    const cafeWeatherScale = isRaining || isSnowing ? 0.35 : 1;
    this.cafeGain.gain.setTargetAtTime(
      AUDIO_MIX_LEVELS.cafeGain * cafeProximity * cafeNightScale * cafeWeatherScale * bedAltitudeFactor,
      now,
      0.35,
    );
    if (
      cafeProximity > 0.35 &&
      bedAltitudeFactor > 0.4 &&
      !isRaining &&
      !isSnowing
    ) {
      if (this.nextCafeClinkAtCtx <= 0) {
        this.nextCafeClinkAtCtx = now + 1.8 + Math.random() * 3.0;
      } else if (now >= this.nextCafeClinkAtCtx) {
        this.playCafeClink(ctx, now, cafeProximity * cafeNightScale * bedAltitudeFactor);
        this.nextCafeClinkAtCtx = now + 4.5 + Math.random() * 5.2;
      }
    } else {
      this.nextCafeClinkAtCtx = 0;
    }

    // Layer 4: Lachine Canal & Old Port gentle water lapping
    const canalProximity =
      typeof params.canalDistM === 'number' && Number.isFinite(params.canalDistM)
        ? Math.pow(clamp(1 - params.canalDistM / 68, 0, 1), 1.3)
        : 0;
    const snowFactor = clamp(params.snowFactor ?? (isSnowing ? 0.8 : 0), 0, 1);
    const iceAtten = 1 - snowFactor * 0.6;
    const canalSpeedAtten = 1 - clamp((speedKmh - 18) / 25, 0, 0.3);
    const canalTarget = AUDIO_MIX_LEVELS.canalGain * canalProximity * iceAtten * canalSpeedAtten * bedAltitudeFactor;
    this.canalGain.gain.setTargetAtTime(canalTarget, now, 0.35);
    this.canalBandpass.frequency.setTargetAtTime(520 + canalProximity * 140, now, 0.4);

    // Layer 5: Warm muffled nightlife pulse (QDS / Saint-Laurent / Crescent at dusk & night)
    const nightlifeProx = clamp(params.nightlifeProximity ?? 0, 0, 1);
    const twilight = clamp(
      params.twilight ?? (params.isNight ? 1 : params.isGolden ? 0.62 : 0),
      0,
      1,
    );
    const nightlifeTimeFactor = params.isNight
      ? 1.0
      : twilight > 0.45
        ? clamp((twilight - 0.45) / 0.55, 0, 1) * 0.55
        : 0;
    const nightlifeWeatherScale = isRaining || isSnowing ? 0.3 : 1;
    const nightlifeTarget =
      nightlifeProx > 0.1 && nightlifeTimeFactor > 0
        ? AUDIO_MIX_LEVELS.nightlifeGain * nightlifeProx * nightlifeTimeFactor * nightlifeWeatherScale * bedAltitudeFactor
        : 0;
    this.nightlifeGain.gain.setTargetAtTime(nightlifeTarget, now, 0.45);

    // Layer 6: Soft leafy park canopy breeze (silent on bare winter snow branches)
    const parkWeight = clamp(params.parkWeight ?? 0, 0, 1);
    const leafScale = (1 - snowFactor) * (isSnowing ? 0 : 1);
    const leafTarget = AUDIO_MIX_LEVELS.leafGain * parkWeight * breezeT * leafScale * bedAltitudeFactor;
    this.leafGain.gain.setTargetAtTime(leafTarget, now, 0.35);

    // Layer 6b: Soft distant Montreal urban traffic hum (trimmed so birdsong, squirrels, canal & chimes breathe)
    const urbanFactor = clamp(1 - parkWeight * 0.72, 0.2, 1.0);
    const nightTrafficScale = params.isNight ? 0.6 : 1.0;
    const wetTireBoost = isRaining ? 1.25 : 1.0;
    if (this.trafficLowGain) {
      this.trafficLowGain.gain.setTargetAtTime(
        AUDIO_MIX_LEVELS.trafficLowGain * urbanFactor * nightTrafficScale * bedAltitudeFactor,
        now,
        0.45,
      );
    }
    if (this.trafficMidGain) {
      this.trafficMidGain.gain.setTargetAtTime(
        AUDIO_MIX_LEVELS.trafficMidGain * urbanFactor * nightTrafficScale * wetTireBoost * bedAltitudeFactor,
        now,
        0.45,
      );
    }

    // Layer 6c: Soft passing car & STM bus Doppler whooshes at street level
    if (urbanFactor > 0.35 && bedAltitudeFactor > 0.35 && this.whiteNoiseBuffer) {
      if (this.nextCarWhooshAtCtx <= 0) {
        this.nextCarWhooshAtCtx = now + 2.6 + Math.random() * 2.8;
      } else if (now >= this.nextCarWhooshAtCtx) {
        this.playPassingVehicleWhoosh(ctx, now, urbanFactor * bedAltitudeFactor, isRaining);
        this.nextCarWhooshAtCtx = now + 3.8 + Math.random() * 4.8;
      }
    }

    // Layer 7: Organic 3-species stereo Montreal songbirds
    this.stepBirdsong(ctx, now, {
      parkWeight,
      isNight: Boolean(params.isNight),
      isGolden: Boolean(params.isGolden),
      twilight,
      hasExplicitTwilight: typeof params.twilight === 'number',
      precipIntensity,
      windSpeedKmh,
      altitudeM,
      speedKmh,
    });
  }

  private playPassingVehicleWhoosh(
    ctx: AudioContext,
    now: number,
    intensity: number,
    isWet: boolean,
  ): void {
    const out = this.masterGain;
    if (!out || !this.whiteNoiseBuffer) return;

    const isBus = Math.random() < 0.25;
    const dur = isBus ? 2.1 : 1.35;
    const panSign = Math.random() < 0.5 ? -1 : 1;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const startFreq = isBus ? 340 : 620;
    const endFreq = isBus ? 140 : 210;
    filter.frequency.setValueAtTime(startFreq * (isWet ? 1.35 : 1), now);
    filter.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
    filter.Q.value = isBus ? 1.2 : 0.9;

    const env = ctx.createGain();
    const peak = (isBus ? 0.042 : 0.028) * intensity * (isWet ? 1.2 : 1);
    env.gain.setValueAtTime(0.0001, now);
    env.gain.exponentialRampToValueAtTime(peak, now + dur * 0.42);
    env.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    // Subtle engine hum Doppler sweep
    const hum = ctx.createOscillator();
    hum.type = 'triangle';
    hum.frequency.setValueAtTime(isBus ? 72 : 98, now);
    hum.frequency.exponentialRampToValueAtTime(isBus ? 48 : 62, now + dur);
    const humGain = ctx.createGain();
    humGain.gain.setValueAtTime(0.0001, now);
    humGain.gain.exponentialRampToValueAtTime((isBus ? 0.016 : 0.008) * intensity, now + dur * 0.45);
    humGain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    src.connect(filter);
    filter.connect(env);
    hum.connect(humGain);

    if (typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(panSign * 0.72, now);
      panner.pan.linearRampToValueAtTime(-panSign * 0.72, now + dur);
      env.connect(panner);
      humGain.connect(panner);
      panner.connect(out);
    } else {
      env.connect(out);
      humGain.connect(out);
    }

    src.start(now);
    src.stop(now + dur + 0.05);
    hum.start(now);
    hum.stop(now + dur + 0.05);
  }

  /**
   * Subtle ceramic espresso cup / glass clink for Montreal café terrasses.
   */
  private playCafeClink(ctx: AudioContext, now: number, intensity: number): void {
    const out = this.masterGain;
    if (!out) return;
    const pan = (Math.random() - 0.5) * 0.9;
    const dest = this.createPanner(ctx, pan, out);
    const baseFreq = 2280 + Math.random() * 520;
    const clinks = Math.random() < 0.45 ? 2 : 1;

    for (let c = 0; c < clinks; c++) {
      const t0 = now + c * (0.09 + Math.random() * 0.06);
      const partials = [
        { freq: baseFreq * (c === 0 ? 1 : 1.07), gain: 0.012 * intensity, decay: 0.085 },
        { freq: baseFreq * 1.63, gain: 0.006 * intensity, decay: 0.055 },
      ];
      for (const p of partials) {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(p.freq, t0);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.exponentialRampToValueAtTime(Math.max(0.0002, p.gain), t0 + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + p.decay);
        osc.connect(g);
        g.connect(dest);
        osc.start(t0);
        osc.stop(t0 + p.decay + 0.015);
      }
    }
  }

  private stepBirdsong(
    ctx: AudioContext,
    now: number,
    env: {
      parkWeight: number;
      isNight: boolean;
      isGolden: boolean;
      twilight: number;
      hasExplicitTwilight: boolean;
      precipIntensity: number;
      windSpeedKmh: number;
      altitudeM: number;
      speedKmh: number;
    },
  ): void {
    if (!this.birdBusGain) return;

    // Prune completed bird phrases
    if (this.activeBirdEndsAt.length > 0) {
      this.activeBirdEndsAt = this.activeBirdEndsAt.filter((end) => end > now);
    }

    const parkFactor = env.parkWeight > 0.15 ? clamp((env.parkWeight - 0.12) / 0.88, 0, 1) : 0;
    let timeFactor = 1.0;
    if (env.isNight) {
      timeFactor = 0;
    } else if (env.isGolden) {
      timeFactor = 1.15;
    } else if (env.hasExplicitTwilight) {
      if (env.twilight >= 0.78) timeFactor = 0;
      else if (env.twilight >= 0.55) timeFactor = clamp(1 - (env.twilight - 0.55) / 0.23, 0, 1);
    }

    const weatherFactor =
      env.windSpeedKmh > 32 || env.precipIntensity >= 0.7
        ? 0
        : env.precipIntensity <= 0.05
          ? 1.0
          : env.precipIntensity <= 0.35
            ? 0.42
            : 0.12;
    const altitudeFactor =
      env.altitudeM >= 40 ? 0 : clamp(1 - Math.max(0, env.altitudeM - 10) / 30, 0, 1);
    const speedMask = 1 - clamp((env.speedKmh - 12) / 22, 0, 1) * 0.38;

    const birdActivity = clamp(
      parkFactor * timeFactor * weatherFactor * altitudeFactor * speedMask,
      0,
      1,
    );

    this.birdBusGain.gain.setTargetAtTime(
      birdActivity > 0.04 ? 1.0 : 0,
      now,
      birdActivity > 0.04 ? 0.35 : 0.55,
    );

    if (birdActivity < 0.05) {
      this.nextBirdAtCtx = 0;
      return;
    }

    if (this.nextBirdAtCtx === 0) {
      this.nextBirdAtCtx = now + 0.6 + Math.random() * 1.4;
      return;
    }

    if (now < this.nextBirdAtCtx || this.activeBirdEndsAt.length >= 2) {
      return;
    }

    // Alternate stereo hemisphere for natural woodland call-and-response
    this.lastBirdPanSign *= -1;
    const pan = this.lastBirdPanSign * (0.22 + Math.random() * 0.46);
    const dest = this.createPanner(ctx, pan, this.birdBusGain);
    const amp = clamp(0.016 + 0.018 * birdActivity, 0.012, 0.034);

    // Weighted species selection by time of day
    const r = Math.random();
    let phraseDur: number;
    if (env.isGolden) {
      if (r < 0.45) phraseDur = this.spawnRobin(ctx, dest, now, amp);
      else if (r < 0.8) phraseDur = this.spawnSparrow(ctx, dest, now, amp);
      else phraseDur = this.spawnChickadee(ctx, dest, now, amp);
    } else {
      if (r < 0.48) phraseDur = this.spawnChickadee(ctx, dest, now, amp);
      else if (r < 0.76) phraseDur = this.spawnSparrow(ctx, dest, now, amp);
      else phraseDur = this.spawnRobin(ctx, dest, now, amp);
    }

    this.activeBirdEndsAt.push(now + phraseDur);
    const intervalSec = (1.9 + Math.random() * 3.8) / Math.max(0.28, birdActivity);
    this.nextBirdAtCtx = now + Math.min(14, intervalSec);
  }

  /**
   * Species 1: Black-capped Chickadee (iconic 2-note "fee-bee" whistle or 3-chirp FM triplet).
   */
  private spawnChickadee(
    ctx: AudioContext,
    dest: AudioNode,
    now: number,
    amp: number,
  ): number {
    const pitchJitter = 0.96 + Math.random() * 0.08;

    if (Math.random() < 0.65) {
      // Variant A: Iconic 2-note "fee-bee"
      const notes = [
        { t: 0, dur: 0.18, fStart: 3380 * pitchJitter, fEnd: 3360 * pitchJitter, gain: amp },
        { t: 0.235, dur: 0.24, fStart: 3080 * pitchJitter, fEnd: 2920 * pitchJitter, gain: amp * 0.92 },
      ];
      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        const t0 = now + n.t;
        const osc1 = ctx.createOscillator();
        const g1 = ctx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(n.fStart, t0);
        osc1.frequency.exponentialRampToValueAtTime(n.fEnd, t0 + n.dur);
        g1.gain.setValueAtTime(0.0001, t0);
        g1.gain.exponentialRampToValueAtTime(n.gain, t0 + 0.018);
        g1.gain.setValueAtTime(n.gain * 0.9, t0 + n.dur - 0.035);
        g1.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);
        osc1.connect(g1);
        g1.connect(dest);
        osc1.start(t0);
        osc1.stop(t0 + n.dur + 0.015);

        // Soft 2nd harmonic sheen
        const osc2 = ctx.createOscillator();
        const g2 = ctx.createGain();
        osc2.type = 'sine';
        osc2.frequency.setValueAtTime(n.fStart * 2, t0);
        osc2.frequency.exponentialRampToValueAtTime(n.fEnd * 2, t0 + n.dur);
        g2.gain.setValueAtTime(0.0001, t0);
        g2.gain.exponentialRampToValueAtTime(n.gain * 0.14, t0 + 0.018);
        g2.gain.exponentialRampToValueAtTime(0.0001, t0 + n.dur);
        osc2.connect(g2);
        g2.connect(dest);
        osc2.start(t0);
        osc2.stop(t0 + n.dur + 0.015);
      }
      return 0.52;
    }

    // Variant B: Playful "chick-a-dee-dee" 3-chirp FM triplet
    for (let i = 0; i < 3; i++) {
      const t0 = now + i * 0.082;
      const dur = 0.055;
      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      const g = ctx.createGain();

      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(3750 * pitchJitter, t0);
      carrier.frequency.exponentialRampToValueAtTime(3320 * pitchJitter, t0 + dur);

      mod.type = 'sine';
      mod.frequency.setValueAtTime(32, t0);
      modGain.gain.setValueAtTime(110, t0);
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(amp * 0.85, t0 + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      carrier.connect(g);
      g.connect(dest);
      carrier.start(t0);
      mod.start(t0);
      carrier.stop(t0 + dur + 0.015);
      mod.stop(t0 + dur + 0.015);
    }
    return 0.34;
  }

  /**
   * Species 2: American Robin (warm liquid 3–4 syllable FM warble).
   */
  private spawnRobin(
    ctx: AudioContext,
    dest: AudioNode,
    now: number,
    amp: number,
  ): number {
    const syllables = Math.random() < 0.5 ? 3 : 4;
    const basePitch = 2150 + Math.random() * 240;
    let cursor = 0;

    for (let i = 0; i < syllables; i++) {
      const dur = 0.09 + Math.random() * 0.035;
      const t0 = now + cursor;
      const rising = i % 2 === 0;
      const fStart = rising ? basePitch : basePitch + 420;
      const fEnd = rising ? basePitch + 460 : basePitch + 80;

      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      const g = ctx.createGain();

      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(fStart, t0);
      carrier.frequency.exponentialRampToValueAtTime(fEnd, t0 + dur);

      mod.type = 'sine';
      mod.frequency.setValueAtTime(18, t0);
      modGain.gain.setValueAtTime(85 + Math.random() * 55, t0);
      mod.connect(modGain);
      modGain.connect(carrier.frequency);

      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(amp * 0.95, t0 + 0.02);
      g.gain.setValueAtTime(amp * 0.85, t0 + Math.max(0.025, dur - 0.04));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      carrier.connect(g);
      g.connect(dest);
      carrier.start(t0);
      mod.start(t0);
      carrier.stop(t0 + dur + 0.015);
      mod.stop(t0 + dur + 0.015);

      cursor += dur + 0.048;
    }
    return Math.min(1.25, cursor + 0.04);
  }

  /**
   * Species 3: White-throated Sparrow ("Old Sam Peabody" delicate high vibrato whistles).
   */
  private spawnSparrow(
    ctx: AudioContext,
    dest: AudioNode,
    now: number,
    amp: number,
  ): number {
    const pitchJitter = 0.97 + Math.random() * 0.06;
    const freqs = [2650, 3420, 3360, 3360];
    const count = Math.random() < 0.5 ? 3 : 4;
    let cursor = 0;

    for (let i = 0; i < count; i++) {
      const dur = i === 0 ? 0.145 : 0.105 + Math.random() * 0.035;
      const t0 = now + cursor;
      const freq = freqs[i] * pitchJitter;

      const carrier = ctx.createOscillator();
      const vib = ctx.createOscillator();
      const vibGain = ctx.createGain();
      const g = ctx.createGain();

      carrier.type = 'sine';
      carrier.frequency.setValueAtTime(freq, t0);

      vib.type = 'sine';
      vib.frequency.setValueAtTime(6.5, t0);
      vibGain.gain.setValueAtTime(28, t0);
      vib.connect(vibGain);
      vibGain.connect(carrier.frequency);

      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(amp * 0.88, t0 + 0.016);
      g.gain.setValueAtTime(amp * 0.8, t0 + Math.max(0.022, dur - 0.032));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

      carrier.connect(g);
      g.connect(dest);
      carrier.start(t0);
      vib.start(t0);
      carrier.stop(t0 + dur + 0.015);
      vib.stop(t0 + dur + 0.015);

      // Delicate 2nd harmonic
      const harm = ctx.createOscillator();
      const hg = ctx.createGain();
      harm.type = 'sine';
      harm.frequency.setValueAtTime(freq * 2, t0);
      hg.gain.setValueAtTime(0.0001, t0);
      hg.gain.exponentialRampToValueAtTime(amp * 0.09, t0 + 0.016);
      hg.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      harm.connect(hg);
      hg.connect(dest);
      harm.start(t0);
      harm.stop(t0 + dur + 0.015);

      cursor += dur + 0.055;
    }
    return Math.min(1.28, cursor + 0.04);
  }

  updateSpeed(speedKmh: number): void {
    this.updateAmbience({ speedKmh });
  }

  /**
   * Authentic dual-strike silver BIXI bicycle bell ("bring-bring!").
   * Debounced (240ms) and first-gesture resume safe.
   */
  ringBell(): boolean {
    const nowMs = getMonotonicNowMs();
    if (nowMs - this.lastBellAt < BELL_COOLDOWN_MS) return false;
    this.unlock();

    const triggered = this.runWhenReady(160, (ctx, out) => {
      const strike = (offsetSec: number) => {
        const start = ctx.currentTime + offsetSec;
        const partials = [
          { freq: 2180, gain: 0.11, decay: 0.55 },
          { freq: 4380, gain: 0.055, decay: 0.35 },
          { freq: 6510, gain: 0.025, decay: 0.22 },
        ];
        for (let i = 0; i < partials.length; i++) {
          const p = partials[i];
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
    });

    if (triggered) {
      this.lastBellAt = nowMs;
    }
    return triggered;
  }

  /**
   * Crisp Montreal squirrel chitter: rapid 3–5 syllable woody "kuk-kuk-kuk" + rising squeak burst.
   * Reuses the pre-allocated shared white noise buffer (zero per-call AudioBuffer allocations)
   * and enforces a >= 4.5s global cooldown. Never calls unlock() on passive proximity.
   */
  playSquirrelChitter(panOrOpts?: number | SquirrelChitterOptions): boolean {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return false;

    const nowMs = getMonotonicNowMs();
    if (nowMs - this.lastSquirrelChitterAt < SQUIRREL_GLOBAL_COOLDOWN_MS) return false;
    this.lastSquirrelChitterAt = nowMs;

    const opts: SquirrelChitterOptions =
      typeof panOrOpts === 'number' ? { pan: panOrOpts } : (panOrOpts ?? {});

    const delaySec = clamp(opts.delaySec ?? 0, 0, 0.4);
    const startBase = ctx.currentTime + delaySec;
    const pan = clamp(opts.pan ?? 0, -0.7, 0.7);
    const dest = this.createPanner(ctx, pan, out);
    const gainScale = clamp(opts.intensity ?? 0.75, 0.22, 1.0);
    const pScale = clamp(opts.pitchScale ?? 0.94 + Math.random() * 0.14, 0.85, 1.18);

    // Layer A: Rapid 3–5 syllable woody "kuk-kuk-kuk" chatter
    const count = opts.excited
      ? 4 + (Math.random() > 0.5 ? 1 : 0)
      : 3 + (Math.random() > 0.5 ? 1 : 0);

    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const t0 = startBase + cursor;

      // Woody body transient
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1220 * pScale, t0);
      osc.frequency.exponentialRampToValueAtTime(390 * pScale, t0 + 0.022);
      og.gain.setValueAtTime(0.0001, t0);
      og.gain.exponentialRampToValueAtTime(0.042 * gainScale, t0 + 0.003);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.028);
      osc.connect(og);
      og.connect(dest);
      osc.start(t0);
      osc.stop(t0 + 0.036);

      // Crisp woody bark click reusing shared whiteNoiseBuffer
      if (this.whiteNoiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.whiteNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1550 * pScale, t0);
        bp.Q.value = 4.2;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, t0);
        ng.gain.exponentialRampToValueAtTime(0.03 * gainScale, t0 + 0.002);
        ng.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.022);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(dest);
        const offset = Math.random() * 0.35;
        src.start(t0, offset, 0.03);
      }

      cursor += 0.072 + Math.random() * 0.03;
    }

    // Layer B: Playful rising squeak burst
    if (opts.excited || Math.random() < 0.75) {
      const tSqueak = startBase + cursor + 0.048;

      const sq = ctx.createOscillator();
      const sg = ctx.createGain();
      sq.type = 'sine';
      sq.frequency.setValueAtTime(2680 * pScale, tSqueak);
      sq.frequency.exponentialRampToValueAtTime(3340 * pScale, tSqueak + 0.026);
      sq.frequency.exponentialRampToValueAtTime(2860 * pScale, tSqueak + 0.07);
      sg.gain.setValueAtTime(0.0001, tSqueak);
      sg.gain.exponentialRampToValueAtTime(0.026 * gainScale, tSqueak + 0.005);
      sg.gain.exponentialRampToValueAtTime(0.0001, tSqueak + 0.078);
      sq.connect(sg);
      sg.connect(dest);
      sq.start(tSqueak);
      sq.stop(tSqueak + 0.09);

      // Subtle 2nd harmonic shimmer
      const sq2 = ctx.createOscillator();
      const sg2 = ctx.createGain();
      sq2.type = 'triangle';
      sq2.frequency.setValueAtTime(2680 * 2 * pScale, tSqueak);
      sq2.frequency.exponentialRampToValueAtTime(3340 * 2 * pScale, tSqueak + 0.026);
      sq2.frequency.exponentialRampToValueAtTime(2860 * 2 * pScale, tSqueak + 0.07);
      sg2.gain.setValueAtTime(0.0001, tSqueak);
      sg2.gain.exponentialRampToValueAtTime(0.026 * 0.2 * gainScale, tSqueak + 0.005);
      sg2.gain.exponentialRampToValueAtTime(0.0001, tSqueak + 0.078);
      sq2.connect(sg2);
      sg2.connect(dest);
      sq2.start(tSqueak);
      sq2.stop(tSqueak + 0.09);
    }

    return true;
  }

  /**
   * Warm distant bronze Montreal cathedral bell harmonic chord (two spaced tolls).
   * Enforces a >= 20s global cooldown and routes through `churchBellBus` so muting or
   * hiding the tab silences ringing tails immediately. Never calls unlock().
   */
  playChurchChime(opts?: ChurchChimeOptions): boolean;
  playChurchChime(pitchHz?: number, pan?: number): boolean;
  playChurchChime(pitchOrOpts?: number | ChurchChimeOptions, panArg?: number): boolean {
    const ctx = this.getRunningCtx();
    const bus = this.churchBellBus ?? this.getOutputNode();
    if (!ctx || !bus) return false;

    const nowMs = getMonotonicNowMs();
    if (nowMs - this.lastChurchChimeAt < CHURCH_CHIME_COOLDOWN_MS) return false;
    this.lastChurchChimeAt = nowMs;

    const opts: ChurchChimeOptions =
      typeof pitchOrOpts === 'number'
        ? { baseFreqHz: pitchOrOpts, pan: panArg }
        : (pitchOrOpts ?? {});

    const baseFreq = clamp(opts.baseFreqHz ?? opts.pitchHz ?? 293.66, 160, 520);
    const intensity = clamp(opts.intensity ?? 0.75, 0.25, 1.0);
    const pan = clamp(opts.pan ?? 0, -0.65, 0.65);

    const now = ctx.currentTime;
    if (this.churchBellBus) {
      this.churchBellBus.gain.setTargetAtTime(1, now, 0.02);
    }

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, now);
    lp.Q.value = 0.7;
    const panned = this.createPanner(ctx, pan, bus);
    lp.connect(panned);

    const partials = [
      { mult: 0.5, gain: 0.026, decay: 2.5 }, // Hum
      { mult: 1.0, gain: AUDIO_MIX_LEVELS.churchChimePrimeGain, decay: 2.1 }, // Prime
      { mult: 1.2, gain: 0.018, decay: 1.7 }, // Minor 3rd Tierce
      { mult: 1.5, gain: 0.014, decay: 1.4 }, // Quint
      { mult: 2.0, gain: 0.011, decay: 1.1 }, // Nominal
    ];

    const tolls = [
      { offsetSec: 0, freq: baseFreq, scale: intensity },
      { offsetSec: 1.25, freq: baseFreq * 1.1892, scale: intensity * 0.78 }, // Gentle cathedral minor-3rd cadence
    ];

    for (let t = 0; t < tolls.length; t++) {
      const toll = tolls[t];
      const start = now + toll.offsetSec;
      for (let i = 0; i < partials.length; i++) {
        const p = partials[i];
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(toll.freq * p.mult, start);
        g.gain.setValueAtTime(0.0001, start);
        // Soft 22ms attack strips harsh metallic clanger transient so bells feel authentically distant
        g.gain.exponentialRampToValueAtTime(p.gain * toll.scale, start + 0.022);
        g.gain.exponentialRampToValueAtTime(0.0001, start + p.decay);
        osc.connect(g);
        g.connect(lp);
        osc.start(start);
        osc.stop(start + p.decay + 0.04);
      }
    }

    return true;
  }

  /**
   * Soft muffled rubber-tire bump when grazing a Montreal building wall.
   * Authoritative internal >= 950ms cooldown prevents wall-scrape machine-gunning.
   * Accepts either normalized intensity (0..1, default 0.7) or physical impactSpeed (m/s > 1.2).
   */
  playBump(intensity = 0.7): boolean {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return false;

    const nowMs = getMonotonicNowMs();
    if (nowMs - this.lastBumpAt < BUMP_COOLDOWN_MS) return false;
    this.lastBumpAt = nowMs;

    const safeVal = Number.isFinite(intensity) ? intensity : 0.7;
    const normScale =
      safeVal > 1.2
        ? clamp((safeVal - 1.5) / 8, 0.15, 1.0)
        : clamp(safeVal, 0.15, 1.0);
    const bodyGain = 0.045 + normScale * 0.037; // 0.045..0.082

    const now = ctx.currentTime;

    // Lowpassed soft sine rubber-tire body (195 Hz cutoff)
    const osc = ctx.createOscillator();
    const bodyLp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(94, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.088);
    bodyLp.type = 'lowpass';
    bodyLp.frequency.setValueAtTime(195, now);
    bodyLp.Q.value = 0.85;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(bodyGain, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.11);
    osc.connect(bodyLp);
    bodyLp.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.12);

    // Subtle rubber scuff puff reusing shared whiteNoiseBuffer
    if (this.whiteNoiseBuffer) {
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
      const puffLp = ctx.createBiquadFilter();
      puffLp.type = 'lowpass';
      puffLp.frequency.setValueAtTime(250, now);
      puffLp.Q.value = 0.7;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(0.0001, now);
      ng.gain.exponentialRampToValueAtTime(0.024 * normScale, now + 0.003);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.036);
      src.connect(puffLp);
      puffLp.connect(ng);
      ng.connect(out);
      src.start(now, Math.random() * 0.35, 0.042);
    }

    return true;
  }

  /**
   * Crisp Apple-style tactile mechanical switch click for UI toggles (Cruise, E-Bike, etc.).
   * Safe on first user gesture via `runWhenReady()`.
   */
  playToggleTick(enabled: boolean): boolean {
    const nowMs = getMonotonicNowMs();
    if (nowMs - this.lastToggleTickAt < TOGGLE_TICK_COOLDOWN_MS) return false;
    this.unlock();

    const triggered = this.runWhenReady(160, (ctx, out) => {
      const now = ctx.currentTime;

      // Micro-click transient reusing shared whiteNoiseBuffer
      if (this.whiteNoiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.whiteNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(enabled ? 2400 : 1750, now);
        bp.Q.value = 2.2;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, now);
        ng.gain.exponentialRampToValueAtTime(0.026, now + 0.0015);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.0115);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        src.start(now, Math.random() * 0.4, 0.016);
      }

      // Subtle harmonic confirmation pip (rising ON / descending OFF)
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      if (enabled) {
        osc.frequency.setValueAtTime(660, now);
        osc.frequency.setValueAtTime(990, now + 0.026);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(0.042, now + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.062);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.072);
      } else {
        osc.frequency.setValueAtTime(587, now);
        osc.frequency.setValueAtTime(440, now + 0.026);
        g.gain.setValueAtTime(0.0001, now);
        g.gain.exponentialRampToValueAtTime(0.036, now + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, now + 0.066);
        osc.connect(g);
        g.connect(out);
        osc.start(now);
        osc.stop(now + 0.076);
      }
    });

    if (triggered) {
      this.lastToggleTickAt = nowMs;
    }
    return triggered;
  }

  /**
   * Warm two-note Real Montreal mode toggle chime (rising D5->A5 ON, gentle E5->B4 OFF).
   * Safe on first user gesture via `runWhenReady()`.
   */
  playModeToggle(enabled: boolean): boolean {
    const nowMs = getMonotonicNowMs();
    if (nowMs - this.lastToggleTickAt < TOGGLE_TICK_COOLDOWN_MS) return false;
    this.unlock();

    const triggered = this.runWhenReady(160, (ctx, out) => {
      const now = ctx.currentTime;

      // Subtle tactile switch attack
      if (this.whiteNoiseBuffer) {
        const src = ctx.createBufferSource();
        src.buffer = this.whiteNoiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(enabled ? 2600 : 1800, now);
        bp.Q.value = 2.0;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.0001, now);
        ng.gain.exponentialRampToValueAtTime(0.02, now + 0.0015);
        ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.011);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        src.start(now, Math.random() * 0.4, 0.015);
      }

      const notes = enabled
        ? [
            { freq: 587.33, offset: 0, gain: 0.042, decay: 0.16 }, // D5
            { freq: 880.0, offset: 0.065, gain: 0.048, decay: 0.22 }, // A5
          ]
        : [
            { freq: 659.25, offset: 0, gain: 0.036, decay: 0.14 }, // E5
            { freq: 493.88, offset: 0.06, gain: 0.034, decay: 0.18 }, // B4
          ];

      for (let i = 0; i < notes.length; i++) {
        const n = notes[i];
        const start = now + n.offset;
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(n.freq, start);
        g.gain.setValueAtTime(0.0001, start);
        g.gain.exponentialRampToValueAtTime(n.gain, start + 0.003);
        g.gain.exponentialRampToValueAtTime(0.0001, start + n.decay);
        osc.connect(g);
        g.connect(out);
        osc.start(start);
        osc.stop(start + n.decay + 0.02);
      }
    });

    if (triggered) {
      this.lastToggleTickAt = nowMs;
    }
    return triggered;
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
    for (let i = 0; i < freqs.length; i++) {
      const f = freqs[i];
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
   * Crisp procedural BIXI bicycle bunny-hop SFX: subtle spring/fork rebound pop + tire lift puff
   * followed by a soft rubber landing thud (~440ms matching RidePhysics hop hangtime).
   * Strictly gated by mute/background/running state so bunny-hopping potholes feels tactile
   * even on iOS Safari where `navigator.vibrate` is a no-op.
   */
  playHop(): boolean {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return false;

    const nowMs = getMonotonicNowMs();
    if (nowMs - this.lastHopAt < HOP_COOLDOWN_MS) return false;
    this.lastHopAt = nowMs;

    const now = ctx.currentTime;

    // 1. Takeoff: crisp bicycle spring / fork rebound pop (upward pitch sweep)
    const springOsc = ctx.createOscillator();
    const springLp = ctx.createBiquadFilter();
    const springGain = ctx.createGain();
    springOsc.type = 'triangle';
    springOsc.frequency.setValueAtTime(148, now);
    springOsc.frequency.exponentialRampToValueAtTime(315, now + 0.055);
    springLp.type = 'lowpass';
    springLp.frequency.setValueAtTime(920, now);
    springLp.Q.value = 0.9;
    springGain.gain.setValueAtTime(0.0001, now);
    springGain.gain.exponentialRampToValueAtTime(0.065, now + 0.004);
    springGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.078);
    springOsc.connect(springLp);
    springLp.connect(springGain);
    springGain.connect(out);
    springOsc.start(now);
    springOsc.stop(now + 0.09);

    // 2. Takeoff: subtle rubber tire release snap reusing shared whiteNoiseBuffer
    if (this.whiteNoiseBuffer) {
      const popSrc = ctx.createBufferSource();
      popSrc.buffer = this.whiteNoiseBuffer;
      const popBp = ctx.createBiquadFilter();
      popBp.type = 'bandpass';
      popBp.frequency.setValueAtTime(1150, now);
      popBp.Q.value = 2.0;
      const popGain = ctx.createGain();
      popGain.gain.setValueAtTime(0.0001, now);
      popGain.gain.exponentialRampToValueAtTime(0.032, now + 0.0025);
      popGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.038);
      popSrc.connect(popBp);
      popBp.connect(popGain);
      popGain.connect(out);
      popSrc.start(now, Math.random() * 0.35, 0.044);
    }

    // 3. Landing (~440ms hangtime): soft cushioned rubber tire thud
    const tLand = now + 0.44;
    const landOsc = ctx.createOscillator();
    const landLp = ctx.createBiquadFilter();
    const landGain = ctx.createGain();
    landOsc.type = 'sine';
    landOsc.frequency.setValueAtTime(106, tLand);
    landOsc.frequency.exponentialRampToValueAtTime(44, tLand + 0.075);
    landLp.type = 'lowpass';
    landLp.frequency.setValueAtTime(220, tLand);
    landLp.Q.value = 0.8;
    landGain.gain.setValueAtTime(0.0001, tLand);
    landGain.gain.exponentialRampToValueAtTime(0.052, tLand + 0.004);
    landGain.gain.exponentialRampToValueAtTime(0.0001, tLand + 0.088);
    landOsc.connect(landLp);
    landLp.connect(landGain);
    landGain.connect(out);
    landOsc.start(tLand);
    landOsc.stop(tLand + 0.1);

    if (this.whiteNoiseBuffer) {
      const landSrc = ctx.createBufferSource();
      landSrc.buffer = this.whiteNoiseBuffer;
      const landNoiseLp = ctx.createBiquadFilter();
      landNoiseLp.type = 'lowpass';
      landNoiseLp.frequency.setValueAtTime(320, tLand);
      landNoiseLp.Q.value = 0.7;
      const landNoiseGain = ctx.createGain();
      landNoiseGain.gain.setValueAtTime(0.0001, tLand);
      landNoiseGain.gain.exponentialRampToValueAtTime(0.018, tLand + 0.003);
      landNoiseGain.gain.exponentialRampToValueAtTime(0.0001, tLand + 0.032);
      landSrc.connect(landNoiseLp);
      landNoiseLp.connect(landNoiseGain);
      landNoiseGain.connect(out);
      landSrc.start(tLand, Math.random() * 0.35, 0.038);
    }

    return true;
  }

  /**
   * Metallic suspension thump when hitting a Montreal pothole ("nid-de-poule")!
   * Distinct from soft rubber wall bumps via metallic frame ping + 450ms cooldown.
   */
  playPotholeClunk(): boolean {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return false;

    const nowMs = getMonotonicNowMs();
    if (nowMs - this.lastPotholeAt < POTHOLE_COOLDOWN_MS) return false;
    this.lastPotholeAt = nowMs;

    const now = ctx.currentTime;

    // Lowpassed suspension thump
    const osc = ctx.createOscillator();
    const lp = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(36, now + 0.14);
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(220, now);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.105, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.165);
    osc.connect(lp);
    lp.connect(g);
    g.connect(out);
    osc.start(now);
    osc.stop(now + 0.175);

    // Metallic BIXI frame clank ping
    const ping = ctx.createOscillator();
    const pg = ctx.createGain();
    ping.type = 'sine';
    ping.frequency.setValueAtTime(340, now);
    ping.frequency.exponentialRampToValueAtTime(295, now + 0.075);
    pg.gain.setValueAtTime(0.0001, now);
    pg.gain.exponentialRampToValueAtTime(0.028, now + 0.002);
    pg.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
    ping.connect(pg);
    pg.connect(out);
    ping.start(now);
    ping.stop(now + 0.085);

    return true;
  }

  /**
   * Crisp Doppler air whoosh when swooshing close past an STM bus or taxi!
   * Reuses the shared whiteNoiseBuffer (zero per-call AudioBuffer allocations).
   */
  playWhoosh(): void {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out || !this.whiteNoiseBuffer) return;
    const now = ctx.currentTime;

    const src = ctx.createBufferSource();
    src.buffer = this.whiteNoiseBuffer;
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
    src.start(now, Math.random() * 0.15, 0.32);
  }

  /**
   * Delicate two-note Apple-style glass chime for discovering a Montreal Tour moment or nailing a jump!
   */
  playChime(): void {
    const ctx = this.getRunningCtx();
    const out = this.getOutputNode();
    if (!ctx || !out) return;
    const now = ctx.currentTime;
    const freqs = [880, 1318.5];
    for (let i = 0; i < freqs.length; i++) {
      const start = now + i * 0.09;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freqs[i], start);
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(0.065, start + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, start + 0.38);
      osc.connect(g);
      g.connect(out);
      osc.start(start);
      osc.stop(start + 0.4);
    }
  }

  /**
   * Subtle camera shutter click when snapping an Apple Postcard!
   * Reuses shared whiteNoiseBuffer and is first-gesture resume safe.
   */
  playShutter(): void {
    this.unlock();
    this.runWhenReady(160, (ctx, out) => {
      if (!this.whiteNoiseBuffer) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = this.whiteNoiseBuffer;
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
      src.start(now, Math.random() * 0.4, 0.055);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unlocked = false;
    this.clearSuspendTimer();
    this.removeGestureUnlockListeners();
    this.voice.dispose();

    if (this.visibilityAttached && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
      this.visibilityAttached = false;
    }

    if (this.ctx && this.stateChangeAttached) {
      if (typeof this.ctx.removeEventListener === 'function') {
        try {
          this.ctx.removeEventListener('statechange', this.handleCtxStateChange);
        } catch {
          // Ignore
        }
      }
      this.stateChangeAttached = false;
    }

    for (let i = 0; i < this.ambientSources.length; i++) {
      const src = this.ambientSources[i];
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

    for (let i = 0; i < this.allNodes.length; i++) {
      try {
        this.allNodes[i].disconnect();
      } catch {
        // Ignore
      }
    }
    this.allNodes = [];

    this.activeBirdEndsAt = [];
    this.nextBirdAtCtx = 0;
    this.nextCarWhooshAtCtx = 0;
    this.nextCafeClinkAtCtx = 0;
    this.pendingResume = null;

    this.whiteNoiseBuffer = null;
    this.masterGain = null;
    this.windGain = null;
    this.windFilter = null;
    this.cobbleGain = null;
    this.weatherGain = null;
    this.weatherFilter = null;
    this.cafeGain = null;
    this.canalGain = null;
    this.canalBandpass = null;
    this.nightlifeGain = null;
    this.leafGain = null;
    this.trafficLowGain = null;
    this.trafficMidGain = null;
    this.motoOsc1 = null;
    this.motoOsc2 = null;
    this.motoLfo = null;
    this.motoFilter = null;
    this.motoGain = null;
    this.birdBusGain = null;
    this.churchBellBus = null;

    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
