import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChurchChimeTracker,
  evaluateAmbientZones,
  MONTREAL_CHURCHES,
} from '../ambientZones';
import {
  AUDIO_MIX_LEVELS,
  BikeAudioEngine,
  GESTURE_UNLOCK_EVENTS,
  sanitizeSpeechPhrase,
  selectFrenchVoice,
  VOICE_PHRASE_BANK,
} from '../sound';

function makeVoice(
  name: string,
  lang: string,
  localService = true,
): SpeechSynthesisVoice {
  return {
    name,
    lang,
    localService,
    default: false,
    voiceURI: name,
  };
}

describe('Sound, Web Speech French Voice & Spatial Ambient Zones', () => {
  describe('selectFrenchVoice & sanitizeSpeechPhrase', () => {
    it('prefers fr-CA over fr-FR over generic fr, and returns null when only English voices exist', () => {
      const enOnly = [
        makeVoice('Samantha', 'en-US'),
        makeVoice('Daniel', 'en-GB'),
      ];
      expect(selectFrenchVoice(enOnly)).toBeNull();
      expect(selectFrenchVoice([])).toBeNull();

      const frGenericOnly = [
        makeVoice('English', 'en-US'),
        makeVoice('Generic French', 'fr'),
        makeVoice('Belgian French', 'fr-BE'),
      ];
      expect(selectFrenchVoice(frGenericOnly)?.lang).toBe('fr');

      const frFrAndFr = [
        makeVoice('Generic', 'fr'),
        makeVoice('Thomas', 'fr-FR'),
      ];
      expect(selectFrenchVoice(frFrAndFr)?.lang).toBe('fr-FR');

      const fullBank = [
        makeVoice('Samantha', 'en-US'),
        makeVoice('Generic', 'fr'),
        makeVoice('Thomas', 'fr-FR'),
        makeVoice('Amélie', 'fr-CA'),
      ];
      const chosen = selectFrenchVoice(fullBank);
      expect(chosen?.lang).toBe('fr-CA');
      expect(chosen?.name).toBe('Amélie');
    });

    it('sanitizes speech phrases <= 65 chars while preserving French diacritics', () => {
      expect(sanitizeSpeechPhrase('   ')).toBe('');
      expect(sanitizeSpeechPhrase('🚴 Bonjour Montréal • Ça va?')).toBe(
        'Bonjour Montréal Ça va?',
      );

      // Extracts crisp first sentence when total exceeds 65 chars
      const multiSentence =
        'Sommet du Mont-Royal atteint! Quelle vue splendide sur le fleuve Saint-Laurent.';
      const firstSentence = sanitizeSpeechPhrase(multiSentence);
      expect(firstSentence).toBe('Sommet du Mont-Royal atteint!');
      expect(firstSentence.length).toBeLessThanOrEqual(65);

      // Clause fallback before comma/em-dash
      const longClause =
        'Gros écureuil montréalais repéré — il mange un gros bagel chaud au sésame';
      const clause = sanitizeSpeechPhrase(longClause);
      expect(clause).toBe('Gros écureuil montréalais repéré');
      expect(clause.length).toBeLessThanOrEqual(65);

      // Word-boundary truncation when no sentence/clause break fits
      const longUnbroken =
        'Bienvenue sur la piste cyclable du boulevard Maisonneuve Ouest vers Montréal';
      const wordTrimmed = sanitizeSpeechPhrase(longUnbroken);
      expect(wordTrimmed.length).toBeLessThanOrEqual(65);
      expect(wordTrimmed).toBe(
        'Bienvenue sur la piste cyclable du boulevard Maisonneuve Ouest',
      );
    });
  });

  describe('evaluateAmbientZones', () => {
    it('computes Lachine Canal edge distance, Mount Royal parkWeight, and QDS nightlife proximity', () => {
      // On Lachine Canal water center (722, 1718) -> canalDistM === 0, strong canal parkWeight
      const onCanal = evaluateAmbientZones(722, 1718);
      expect(onCanal.canalDistM).toBe(0);
      expect(onCanal.parkWeight).toBeGreaterThanOrEqual(0.85);

      // 45m north of Lachine Canal center (hw = 21.5 -> ~23.5m from water edge)
      const onBank = evaluateAmbientZones(722, 1673);
      expect(onBank.canalDistM).toBeGreaterThan(15);
      expect(onBank.canalDistM).toBeLessThan(35);

      // Mount Royal summit woods -> high parkWeight, zero nightlife
      const mountRoyal = evaluateAmbientZones(-1500, -100, { elevM: 165 });
      expect(mountRoyal.parkWeight).toBeGreaterThanOrEqual(0.95);
      expect(mountRoyal.nightlifeProximity).toBe(0);

      // Quartier des Spectacles hub (130, -309) -> strong nightlife proximity
      const qds = evaluateAmbientZones(130, -309);
      expect(qds.nightlifeProximity).toBeGreaterThan(0.85);
      expect(qds.parkWeight).toBeLessThan(0.2);

      // Far away in residential/urban non-nightlife zone
      const quiet = evaluateAmbientZones(700, 360);
      expect(quiet.nightlifeProximity).toBe(0);
    });

    it('detects all 5 Montreal churches within trigger radius with accurate stereo panning', () => {
      expect(MONTREAL_CHURCHES).toHaveLength(5);

      for (const church of MONTREAL_CHURCHES) {
        // Place listener 30m due West of the church, facing North (headingRad = 0 -> right is +X / East)
        const snap = evaluateAmbientZones(church.x - 30, church.z, { headingRad: 0 });
        expect(snap.nearestChurch, `${church.id} should be detected`).not.toBeNull();
        expect(snap.nearestChurch!.id).toBe(church.id);
        expect(snap.nearestChurch!.pitchHz).toBeCloseTo(church.baseFreqHz, 2);
        expect(snap.nearestChurch!.withinTriggerRadius).toBe(true);
        // Church is to the East (+X) -> positive right-ear pan
        expect(snap.nearestChurch!.pan).toBeGreaterThan(0.4);
      }
    });
  });

  describe('ChurchChimeTracker hysteresis, cooldowns & teleport grace', () => {
    it('enforces entry hysteresis, 60s per-church & 20s global cooldowns, and 1800ms teleport grace', () => {
      const tracker = new ChurchChimeTracker();
      const notreDame = MONTREAL_CHURCHES.find((c) => c.id === 'notre-dame')!;
      const christChurch = MONTREAL_CHURCHES.find((c) => c.id === 'christ-church')!;

      // Gated when audioReady is false or altitude >= 50m
      expect(
        tracker.evaluate({
          nowMs: 1000,
          x: notreDame.x + 25,
          z: notreDame.z,
          altitudeM: 2,
          audioReady: false,
        }),
      ).toBeNull();

      expect(
        tracker.evaluate({
          nowMs: 1000,
          x: notreDame.x + 25,
          z: notreDame.z,
          altitudeM: 55,
          audioReady: true,
        }),
      ).toBeNull();

      // First valid entry triggers Notre-Dame chime
      const c1 = tracker.evaluate({
        nowMs: 5000,
        x: notreDame.x + 25,
        z: notreDame.z,
        altitudeM: 2,
        audioReady: true,
      });
      expect(c1?.churchId).toBe('notre-dame');

      // Circling inside exitRadiusM (120m) never re-triggers even past 60s
      const circling = tracker.evaluate({
        nowMs: 90_000,
        x: notreDame.x + 105, // > radiusM (95) but <= exitRadiusM (120)
        z: notreDame.z,
        altitudeM: 2,
        audioReady: true,
      });
      expect(circling).toBeNull();

      // Leaving past exitRadiusM rearms, but global cooldown (20s) blocks another church if < 20s
      tracker.evaluate({
        nowMs: 10_000,
        x: notreDame.x + 200,
        z: notreDame.z,
        altitudeM: 2,
        audioReady: true,
      });
      const globalBlocked = tracker.evaluate({
        nowMs: 15_000, // Only 10s after c1 at t=5000
        x: christChurch.x + 20,
        z: christChurch.z,
        altitudeM: 2,
        audioReady: true,
      });
      expect(globalBlocked).toBeNull();

      // After >20s global cooldown, a DIFFERENT church (Christ Church) triggers
      const c2 = tracker.evaluate({
        nowMs: 26_000,
        x: christChurch.x + 20,
        z: christChurch.z,
        altitudeM: 2,
        audioReady: true,
      });
      expect(c2?.churchId).toBe('christ-church');

      // Returning to Notre-Dame after exiting is still blocked by 60s per-church cooldown (t=47s < 5s + 60s)
      const perChurchBlocked = tracker.evaluate({
        nowMs: 47_000,
        x: notreDame.x + 25,
        z: notreDame.z,
        altitudeM: 2,
        audioReady: true,
      });
      expect(perChurchBlocked).toBeNull();

      // Exit Notre-Dame & wait past 60s per-church cooldown, then test teleport grace (1800ms)
      tracker.evaluate({
        nowMs: 65_500,
        x: notreDame.x + 200,
        z: notreDame.z,
        altitudeM: 2,
        audioReady: true,
      });
      tracker.onTeleport(70_000);

      // Inside 1800ms teleport grace -> suppressed
      expect(
        tracker.evaluate({
          nowMs: 71_799,
          x: notreDame.x + 25,
          z: notreDame.z,
          altitudeM: 2,
          audioReady: true,
        }),
      ).toBeNull();

      // At/after 1800ms teleport grace -> fires cleanly
      const afterTeleport = tracker.evaluate({
        nowMs: 71_800,
        x: notreDame.x + 25,
        z: notreDame.z,
        altitudeM: 2,
        audioReady: true,
      });
      expect(afterTeleport?.churchId).toBe('notre-dame');
    });
  });

  describe('BikeAudioEngine — speakGreeting, iOS Safari unlock, playHop & volume mix', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    });

    interface MockAudioParam {
      value: number;
      setValueAtTime: ReturnType<typeof vi.fn>;
      setTargetAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
      linearRampToValueAtTime: ReturnType<typeof vi.fn>;
    }

    function createMockAudioParam(initial = 0): MockAudioParam {
      return {
        value: initial,
        setValueAtTime: vi.fn(),
        setTargetAtTime: vi.fn(),
        exponentialRampToValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
      };
    }

    function createMockAudioEnv(opts?: {
      voices?: SpeechSynthesisVoice[];
      initialCtxState?: AudioContextState;
      resumeTransitionsToRunning?: boolean;
    }) {
      const listeners = new Map<string, Set<EventListener>>();
      const addEventListener = vi.fn((type: string, fn: EventListener) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)!.add(fn);
      });
      const removeEventListener = vi.fn((type: string, fn: EventListener) => {
        listeners.get(type)?.delete(fn);
      });
      const dispatch = (type: string) => {
        const set = listeners.get(type);
        if (!set) return;
        for (const fn of Array.from(set)) {
          fn({ type } as Event);
        }
      };

      const spokenUtterances: Array<{
        text: string;
        lang: string;
        voice: SpeechSynthesisVoice | null;
        volume: number;
        rate: number;
        pitch: number;
        onend: (() => void) | null;
        onerror: (() => void) | null;
      }> = [];

      const voices = opts?.voices ?? [
        makeVoice('Samantha', 'en-US'),
        makeVoice('Thomas', 'fr-FR'),
        makeVoice('Amélie', 'fr-CA'),
      ];

      const speechSynthesis = {
        speaking: false,
        pending: false,
        getVoices: vi.fn(() => voices),
        speak: vi.fn((utt: (typeof spokenUtterances)[number]) => {
          spokenUtterances.push(utt);
          // Finish synchronously via callback in tests when needed; leave active until onend
        }),
        cancel: vi.fn(() => {
          speechSynthesis.speaking = false;
          speechSynthesis.pending = false;
        }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };

      class MockUtterance {
        text: string;
        lang = '';
        voice: SpeechSynthesisVoice | null = null;
        volume = 1;
        rate = 1;
        pitch = 1;
        onend: (() => void) | null = null;
        onerror: (() => void) | null = null;
        constructor(text: string) {
          this.text = text;
        }
      }

      const createdOscillators: Array<{
        type: string;
        frequency: MockAudioParam;
        start: ReturnType<typeof vi.fn>;
        stop: ReturnType<typeof vi.fn>;
        connect: ReturnType<typeof vi.fn>;
        disconnect: ReturnType<typeof vi.fn>;
      }> = [];
      const createdBufferSources: Array<{
        buffer: unknown;
        loop: boolean;
        start: ReturnType<typeof vi.fn>;
        stop: ReturnType<typeof vi.fn>;
        connect: ReturnType<typeof vi.fn>;
        disconnect: ReturnType<typeof vi.fn>;
      }> = [];
      const createdGains: Array<{
        gain: MockAudioParam;
        connect: ReturnType<typeof vi.fn>;
        disconnect: ReturnType<typeof vi.fn>;
      }> = [];

      let ctxState: AudioContextState = opts?.initialCtxState ?? 'running';
      let allowResume = opts?.resumeTransitionsToRunning ?? true;
      const ctxListeners = new Map<string, Set<EventListener>>();

      class MockAudioContext {
        sampleRate = 44100;
        currentTime = 1.0;
        destination = { connect: vi.fn(), disconnect: vi.fn() };
        get state(): AudioContextState {
          return ctxState;
        }
        resume = vi.fn(() => {
          if (allowResume) {
            ctxState = 'running';
            for (const fn of Array.from(ctxListeners.get('statechange') ?? [])) {
              fn({ type: 'statechange' } as Event);
            }
          }
          return Promise.resolve();
        });
        suspend = vi.fn(() => {
          ctxState = 'suspended';
          return Promise.resolve();
        });
        close = vi.fn(() => {
          ctxState = 'closed';
          return Promise.resolve();
        });
        addEventListener = vi.fn((type: string, fn: EventListener) => {
          if (!ctxListeners.has(type)) ctxListeners.set(type, new Set());
          ctxListeners.get(type)!.add(fn);
        });
        removeEventListener = vi.fn((type: string, fn: EventListener) => {
          ctxListeners.get(type)?.delete(fn);
        });
        createGain = vi.fn(() => {
          const node = {
            gain: createMockAudioParam(1),
            connect: vi.fn(),
            disconnect: vi.fn(),
          };
          createdGains.push(node);
          return node;
        });
        createDynamicsCompressor = vi.fn(() => ({
          threshold: createMockAudioParam(-14),
          knee: createMockAudioParam(6),
          ratio: createMockAudioParam(8),
          attack: createMockAudioParam(0.0015),
          release: createMockAudioParam(0.11),
          connect: vi.fn(),
          disconnect: vi.fn(),
        }));
        createBiquadFilter = vi.fn(() => ({
          type: 'lowpass',
          frequency: createMockAudioParam(350),
          Q: createMockAudioParam(1),
          connect: vi.fn(),
          disconnect: vi.fn(),
        }));
        createBuffer = vi.fn((_ch: number, len: number) => ({
          getChannelData: () => new Float32Array(len),
        }));
        createBufferSource = vi.fn(() => {
          const src = {
            buffer: null as unknown,
            loop: false,
            start: vi.fn(),
            stop: vi.fn(),
            connect: vi.fn(),
            disconnect: vi.fn(),
          };
          createdBufferSources.push(src);
          return src;
        });
        createOscillator = vi.fn(() => {
          const osc = {
            type: 'sine',
            frequency: createMockAudioParam(440),
            start: vi.fn(),
            stop: vi.fn(),
            connect: vi.fn(),
            disconnect: vi.fn(),
          };
          createdOscillators.push(osc);
          return osc;
        });
        createDelay = vi.fn(() => ({
          delayTime: createMockAudioParam(0),
          connect: vi.fn(),
          disconnect: vi.fn(),
        }));
        createStereoPanner = vi.fn(() => ({
          pan: createMockAudioParam(0),
          connect: vi.fn(),
          disconnect: vi.fn(),
        }));
      }

      const mockWindow = {
        AudioContext: MockAudioContext,
        speechSynthesis,
        SpeechSynthesisUtterance: MockUtterance,
        addEventListener,
        removeEventListener,
      };
      const mockDocument = {
        hidden: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      };

      vi.stubGlobal('window', mockWindow);
      vi.stubGlobal('document', mockDocument);

      return {
        listeners,
        addEventListener,
        removeEventListener,
        dispatch,
        speechSynthesis,
        spokenUtterances,
        createdOscillators,
        createdBufferSources,
        createdGains,
        setAllowResume: (val: boolean) => {
          allowResume = val;
        },
        getCtxState: () => ctxState,
      };
    }

    it('re-enables speakGreeting() with calm vs Real Montréal gating, fr-CA voice selection, and mute/pause guards', () => {
      const env = createMockAudioEnv();
      const engine = new BikeAudioEngine();

      // Curated voice banks contain polite calm cues and authentic Québécois Real Montréal banter
      expect(VOICE_PHRASE_BANK.greeting).toContain('Bonjour!');
      expect(VOICE_PHRASE_BANK.greeting).toContain('Belle journée!');
      expect(VOICE_PHRASE_BANK.greeting).toContain('Salut!');
      expect(VOICE_PHRASE_BANK.spicy).toContain('Watch out, tabarnouche!');
      expect(VOICE_PHRASE_BANK.spicy).toContain("C'est fermé, mon ami!");
      expect(VOICE_PHRASE_BANK.spicy).toContain('Nice bunny-hop!');
      expect(VOICE_PHRASE_BANK.spicy).toContain('Attention au nid-de-poule!');

      // Strictly gesture-gated before unlock()
      expect(engine.speakGreeting({ kind: 'greeting', nowMs: 10_000 })).toBe(false);
      expect(env.spokenUtterances).toHaveLength(0);

      // Unlock enables calm French greeting with fr-CA voice
      engine.unlock();
      expect(engine.speakGreeting({ kind: 'greeting', nowMs: 10_000 })).toBe(true);
      expect(env.spokenUtterances).toHaveLength(1);
      expect(env.spokenUtterances[0].voice?.lang).toBe('fr-CA');
      expect(VOICE_PHRASE_BANK.greeting).toContain(env.spokenUtterances[0].text);
      env.spokenUtterances[0].onend?.();

      // Spicy banter is strictly blocked in calm mode (realMontreal === false)
      expect(engine.speakGreeting({ kind: 'spicy', nowMs: 25_000 })).toBe(false);
      expect(env.spokenUtterances).toHaveLength(1);

      // Enabling Real Montréal unlocks spicy Québécois banter
      engine.setRealMontreal(true);
      expect(engine.speakGreeting({ kind: 'spicy', nowMs: 25_000 })).toBe(true);
      expect(env.spokenUtterances).toHaveLength(2);
      expect(VOICE_PHRASE_BANK.spicy).toContain(env.spokenUtterances[1].text);
      env.spokenUtterances[1].onend?.();

      // Cooldown blocks rapid re-trigger within 9.5s normal window
      expect(engine.speakGreeting({ kind: 'greeting', nowMs: 28_000 })).toBe(false);

      // Explicit phrase overload works cleanly past cooldown
      expect(engine.speakGreeting('Belle journée!', { priority: 'high', nowMs: 40_000 })).toBe(true);
      expect(env.spokenUtterances).toHaveLength(3);
      expect(env.spokenUtterances[2].text).toBe('Belle journée!');
      env.spokenUtterances[2].onend?.();

      // Mute guard cancels and blocks both polite and spicy speech
      engine.setMuted(true);
      expect(engine.speakGreeting({ kind: 'greeting', nowMs: 60_000 })).toBe(false);
      expect(engine.speakGreeting({ kind: 'spicy', nowMs: 60_000 })).toBe(false);

      // Unmuting restores speech; voice pause & background guards block speech
      engine.setMuted(false);
      engine.setVoicePaused(true);
      expect(engine.speakGreeting({ kind: 'greeting', nowMs: 75_000 })).toBe(false);
      engine.setVoicePaused(false);

      engine.setBackgrounded(true);
      expect(engine.speakGreeting({ kind: 'greeting', nowMs: 75_000 })).toBe(false);
      engine.setBackgrounded(false);

      expect(engine.speakGreeting({ kind: 'spicy', nowMs: 75_000 })).toBe(true);
      expect(env.spokenUtterances).toHaveLength(4);

      engine.dispose();
      expect(engine.speakGreeting({ kind: 'greeting', nowMs: 100_000 })).toBe(false);
    });

    it('attaches one-shot iOS Safari touchend/pointerup/click/pointerdown unlock listeners and cleans up in dispose()', () => {
      // Simulate iOS Safari where pointerdown (after TouchControls preventDefault) leaves AudioContext suspended,
      // and touchend actually transitions AudioContext to running.
      const env = createMockAudioEnv({
        initialCtxState: 'suspended',
        resumeTransitionsToRunning: false,
      });
      const engine = new BikeAudioEngine();

      for (const evt of GESTURE_UNLOCK_EVENTS) {
        expect(env.listeners.get(evt)?.size).toBe(1);
      }

      // 1. pointerdown fires while iOS blocks resume -> context stays suspended, listeners remain armed for touchend
      env.dispatch('pointerdown');
      expect(engine.isRunning()).toBe(false);
      expect(env.listeners.get('touchend')?.size).toBe(1);

      // 2. touchend fires on iOS Safari -> resume succeeds and all one-shot unlock listeners detach cleanly
      env.setAllowResume(true);
      env.dispatch('touchend');
      expect(engine.isRunning()).toBe(true);
      for (const evt of GESTURE_UNLOCK_EVENTS) {
        expect(env.listeners.get(evt)?.size ?? 0).toBe(0);
      }
      engine.dispose();

      // 3. Disposing before any unlock still removes all 4 listeners cleanly
      const engine2 = new BikeAudioEngine();
      for (const evt of GESTURE_UNLOCK_EVENTS) {
        expect(env.listeners.get(evt)?.size).toBe(1);
      }
      engine2.dispose();
      for (const evt of GESTURE_UNLOCK_EVENTS) {
        expect(env.listeners.get(evt)?.size ?? 0).toBe(0);
      }
    });

    it('gates playHop() safely when uninitialized or muted, and schedules spring pop + landing thud when running', () => {
      const env = createMockAudioEnv();
      const engine = new BikeAudioEngine();

      // Uninitialized (before unlock) -> safe no-op returning false
      expect(engine.playHop()).toBe(false);

      // Unlock -> running AudioContext schedules spring takeoff + landing rubber thud
      engine.unlock();
      const oscCountBefore = env.createdOscillators.length;
      const srcCountBefore = env.createdBufferSources.length;

      expect(engine.playHop()).toBe(true);
      expect(env.createdOscillators.length).toBe(oscCountBefore + 2);
      expect(env.createdBufferSources.length).toBe(srcCountBefore + 2);

      // Takeoff starts immediately (t=1.0) and landing thud schedules ~0.44s later (t=1.44)
      const takeoffOsc = env.createdOscillators[oscCountBefore];
      const landingOsc = env.createdOscillators[oscCountBefore + 1];
      expect(takeoffOsc.start).toHaveBeenCalledWith(1.0);
      expect(landingOsc.start).toHaveBeenCalledWith(1.44);

      // Immediate re-trigger is guarded by hop cooldown
      expect(engine.playHop()).toBe(false);

      // Muted -> strictly blocked
      engine.setMuted(true);
      expect(engine.playHop()).toBe(false);

      engine.dispose();
      expect(engine.playHop()).toBe(false);
    });

    it('exports rebalanced volume mix constants and applies them in church chimes and ambience', () => {
      expect(AUDIO_MIX_LEVELS.churchChimePrimeGain).toBe(0.045);
      expect(AUDIO_MIX_LEVELS.nightlifeGain).toBe(0.028);
      expect(AUDIO_MIX_LEVELS.trafficLowGain).toBe(0.038);

      const env = createMockAudioEnv();
      const engine = new BikeAudioEngine();
      engine.unlock();

      // Verify playChurchChime uses prime gain 0.045 at full intensity
      const gainsBeforeChime = env.createdGains.length;
      expect(engine.playChurchChime({ baseFreqHz: 293.66, intensity: 1.0, pan: 0 })).toBe(true);
      const chimeGains = env.createdGains.slice(gainsBeforeChime);
      const primeRampCalled = chimeGains.some((g) =>
        g.gain.exponentialRampToValueAtTime.mock.calls.some(
          (call) => Math.abs(Number(call[0]) - 0.045) < 1e-6,
        ),
      );
      expect(primeRampCalled).toBe(true);

      // Verify updateAmbience applies nightlifeGain (0.028) and trafficLowGain (0.038)
      engine.updateAmbience({
        speedKmh: 0,
        isNight: true,
        nightlifeProximity: 1.0,
        parkWeight: 0,
        cameraAltitudeM: 2,
      });

      const allTargetValues = env.createdGains.flatMap((g) =>
        g.gain.setTargetAtTime.mock.calls.map((call) => Number(call[0])),
      );
      // Nightlife at isNight=true, nightlifeProximity=1.0 -> 0.028
      expect(allTargetValues.some((v) => Math.abs(v - 0.028) < 1e-6)).toBe(true);
      // Traffic low at urbanFactor=1.0, nightTrafficScale=0.6 -> 0.038 * 0.6 = 0.0228
      expect(allTargetValues.some((v) => Math.abs(v - 0.038 * 0.6) < 1e-6)).toBe(true);

      engine.dispose();
    });
  });
});
