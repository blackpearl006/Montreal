import type { FrenchBubble } from '../montrealSoul';
import type { VehicleCollider } from '../collision';
import type { TourMomentId, WayfinderState, WaypointTarget } from '../types';
import { normalizeAngleRad } from '../neighborhoods';

export interface StoragePort {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export type TourSoundCue = 'chime' | 'pothole' | 'whoosh';
export type PotholeResult = 'none' | 'hit' | 'hopped';

export interface TourEvaluateStepParams {
  now: number;
  riderX: number;
  riderZ: number;
  headingRad: number;
  elevM: number;
  speedKmh: number;
  isSnowing: boolean;
  nearMural: boolean;
  potholeResult: PotholeResult;
  nearMissKind?: VehicleCollider['kind'] | null;
  nearbyCafe?: { name: string; kind: number } | null;
  /** Defaults to `true` when omitted so existing unit tests remain backward-compatible. */
  realMontreal?: boolean;
  /** True when the rider is within 22 m of a chonky Montreal squirrel (Gentle mode Slot #3). */
  nearSquirrel?: boolean;
}

export type TourStepInput = TourEvaluateStepParams;

export interface TourStepResult {
  bubble?: FrenchBubble;
  soundCues: TourSoundCue[];
  wayfinder: WayfinderState | null;
}

export interface CafeBellResult {
  bubble: FrenchBubble;
  unlockedNow: boolean;
  soundCues: TourSoundCue[];
}

const TOUR_STORAGE_KEY = 'mtl-tour-v1';

const VALID_MOMENT_IDS = new Set<TourMomentId>([
  'cafe',
  'mural',
  'pothole',
  'summit',
  'canal',
  'snow',
]);

const WAYFINDER_ARRIVAL_RADIUS_M = 28;
const WAYFINDER_ARRIVAL_HOLD_MS = 2800;
const WHOOSH_COOLDOWN_MS = 4200;
const CAFE_GREET_COOLDOWN_MS = 16000;

export function createSafeLocalStorage(): StoragePort {
  return {
    getItem(key: string): string | null {
      try {
        if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
          return null;
        }
        return globalThis.localStorage?.getItem(key) ?? null;
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string): void {
      try {
        if (typeof globalThis === 'undefined' || !('localStorage' in globalThis)) {
          return;
        }
        globalThis.localStorage?.setItem(key, value);
      } catch {
        // Ignore restricted storage / private browsing errors
      }
    },
  };
}

/**
 * Pure, DOM-free and Three.js-free Montreal Tour progression, Lachine Canal discovery,
 * café bell ritual, near-miss cues, and Wayfinder target navigation state machine.
 */
export class TourController {
  private readonly storage: StoragePort;
  private readonly unlockedMoments = new Set<TourMomentId>();
  private waypoint: WaypointTarget | null = null;
  private arrivedUntilMs: number | null = null;
  private lastWhooshAt = -Infinity;
  private lastCafeGreetAt = -Infinity;

  constructor(storage: StoragePort = createSafeLocalStorage()) {
    this.storage = storage;
    this.hydrateFromStorage();
  }

  private hydrateFromStorage(): void {
    try {
      const savedTour = this.storage.getItem(TOUR_STORAGE_KEY);
      if (savedTour) {
        const parsed = JSON.parse(savedTour) as unknown;
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === 'string' && VALID_MOMENT_IDS.has(item as TourMomentId)) {
              this.unlockedMoments.add(item as TourMomentId);
            }
          }
        }
      }
    } catch {
      // Ignore malformed persisted tour state
    }
  }

  private persistTour(): void {
    try {
      this.storage.setItem(TOUR_STORAGE_KEY, JSON.stringify([...this.unlockedMoments]));
    } catch {
      // Ignore storage write failures
    }
  }

  private unlockMoment(id: TourMomentId): boolean {
    if (this.unlockedMoments.has(id)) return false;
    this.unlockedMoments.add(id);
    this.persistTour();
    return true;
  }

  private pushCue(cues: TourSoundCue[], cue: TourSoundCue): void {
    if (!cues.includes(cue)) {
      cues.push(cue);
    }
  }

  evaluateStep(params: TourEvaluateStepParams): TourStepResult {
    const {
      now,
      riderX,
      riderZ,
      headingRad,
      elevM,
      speedKmh,
      isSnowing,
      nearMural,
      potholeResult,
      nearMissKind,
      nearbyCafe,
      realMontreal,
      nearSquirrel = false,
    } = params;

    const isRealMontreal = realMontreal ?? true;
    const soundCues: TourSoundCue[] = [];
    let bubble: FrenchBubble | undefined;

    // 1A. Real Montreal potholes ("nids-de-poule")
    if (isRealMontreal) {
      if (potholeResult === 'hit') {
        this.pushCue(soundCues, 'pothole');
        bubble = {
          id: `ph-hit-${Math.round(now)}`,
          fr: 'Aïe! Un beau nid-de-poule de Montréal!',
          en: 'Ouch! Classic Montreal pothole! (Hop to clear)',
          speaker: 'cone',
          createdAt: now,
        };
      } else if (potholeResult === 'hopped') {
        const newlyUnlocked = this.unlockMoment('pothole');
        this.pushCue(soundCues, 'chime');
        bubble = {
          id: newlyUnlocked ? `tour-pothole-${Math.round(now)}` : `ph-hop-${Math.round(now)}`,
          fr: 'Beau saut par-dessus le nid-de-poule!',
          en: 'Clean bunny-hop over the Montreal pothole!',
          speaker: 'cone',
          createdAt: now,
        };
      }
    } else if (!this.unlockedMoments.has('pothole') && nearSquirrel && speedKmh >= 1) {
      // 1B. Gentle Montreal Slot #3: Bagel Squirrel discovery
      if (this.unlockMoment('pothole')) {
        this.pushCue(soundCues, 'chime');
        bubble = {
          id: `tour-squirrel-${Math.round(now)}`,
          fr: 'Gros écureuil montréalais repéré — zéro peur!',
          en: 'Chonky Montreal squirrel spotted — zero fear!',
          speaker: 'squirrel',
          createdAt: now,
        };
      }
    }

    // 2. Tour discovery milestones (summit, winter BIXI, MURAL)
    if (!this.unlockedMoments.has('summit') && elevM >= 145) {
      if (this.unlockMoment('summit')) {
        this.pushCue(soundCues, 'chime');
        if (!bubble) {
          bubble = {
            id: `tour-summit-${Math.round(now)}`,
            fr: 'Sommet du Mont-Royal atteint! Quelle vue!',
            en: 'Mount Royal summit reached! What a view!',
            speaker: 'pedestrian',
            createdAt: now,
          };
        }
      }
    }

    if (!this.unlockedMoments.has('snow') && isSnowing && speedKmh >= 6) {
      if (this.unlockMoment('snow')) {
        this.pushCue(soundCues, 'chime');
        if (!bubble) {
          bubble = {
            id: `tour-snow-${Math.round(now)}`,
            fr: 'Vrai Montréalais — BIXI dans neige!',
            en: 'True Montrealer — riding a BIXI in the snow!',
            speaker: 'pedestrian',
            createdAt: now,
          };
        }
      }
    }

    if (!this.unlockedMoments.has('mural') && speedKmh >= 2 && nearMural) {
      if (this.unlockMoment('mural')) {
        this.pushCue(soundCues, 'chime');
        if (!bubble) {
          bubble = {
            id: `tour-mural-${Math.round(now)}`,
            fr: 'Superbe murale montréalaise repérée!',
            en: 'Iconic Montreal street mural spotted!',
            speaker: 'pedestrian',
            createdAt: now,
          };
        }
      }
    }

    // 3. Lachine Canal waterfront corridor discovery
    if (
      !this.unlockedMoments.has('canal') &&
      riderX > -450 &&
      riderX < 1150 &&
      riderZ > 1420 &&
      riderZ < 2850 &&
      speedKmh >= 4
    ) {
      if (this.unlockMoment('canal')) {
        this.pushCue(soundCues, 'chime');
        if (!bubble) {
          bubble = {
            id: `tour-canal-${Math.round(now)}`,
            fr: '15°C au Canal de Lachine — tout Montréal est sur le gazon!',
            en: 'Lachine Canal bike path — Montreal’s favourite waterfront!',
            speaker: 'pedestrian',
            createdAt: now,
          };
        }
      }
    }

    // 4. Close-shave near-miss whoosh past vehicles (Real Montreal mode only)
    if (isRealMontreal && nearMissKind && now - this.lastWhooshAt > WHOOSH_COOLDOWN_MS) {
      this.lastWhooshAt = now;
      this.pushCue(soundCues, 'whoosh');
      if (!bubble) {
        bubble = {
          id: `whoosh-${Math.round(now)}`,
          fr:
            nearMissKind === 'bus'
              ? 'Ouf! Pas loin du bus de la STM!'
              : 'Ouf! Pas loin du pare-choc!',
          en:
            nearMissKind === 'bus'
              ? 'Whoa! Close shave with the STM bus!'
              : 'Whoa! Close shave!',
          speaker: 'pedestrian',
          createdAt: now,
        };
      }
    }

    // 5. Passive café pass-by greeting (lowest priority)
    if (!bubble && nearbyCafe && now - this.lastCafeGreetAt > CAFE_GREET_COOLDOWN_MS) {
      this.lastCafeGreetAt = now;
      bubble = {
        id: `cafe-${Math.round(now)}`,
        fr:
          nearbyCafe.kind === 1
            ? `Un croissant chaud chez ${nearbyCafe.name}?`
            : `Un espresso en terrasse chez ${nearbyCafe.name}?`,
        en:
          nearbyCafe.kind === 1
            ? `Fresh pastry at ${nearbyCafe.name}?`
            : `Espresso on the terrasse at ${nearbyCafe.name}?`,
        speaker: 'pedestrian',
        createdAt: now,
      };
    }

    // 6. Wayfinder guidance & one-shot arrival chime
    const wasArrived = this.arrivedUntilMs !== null;
    const wayfinder = this.computeWayfinder(riderX, riderZ, headingRad, now);
    if (!wasArrived && wayfinder?.arrived) {
      this.pushCue(soundCues, 'chime');
    }

    return bubble !== undefined
      ? { bubble, soundCues, wayfinder }
      : { soundCues, wayfinder };
  }

  /**
   * Handles ringing the BIXI bell near a real Montreal café or bakery:
   * unlocks `'cafe'` on first ring or emits a personalized espresso/pastry greeting.
   */
  handleCafeBell(cafeName: string, cafeKind: number, now: number): CafeBellResult {
    const fr =
      cafeKind === 1
        ? `Un croissant tout chaud chez ${cafeName}!`
        : `Un espresso en terrasse chez ${cafeName}!`;
    const en =
      cafeKind === 1
        ? `Fresh warm pastry at ${cafeName}!`
        : `Hot espresso on the terrasse at ${cafeName}!`;

    const unlockedNow = this.unlockMoment('cafe');
    const bubble: FrenchBubble = {
      id: unlockedNow ? `tour-cafe-${Math.round(now)}` : `cafe-bell-${Math.round(now)}`,
      fr,
      en,
      speaker: 'pedestrian',
      createdAt: now,
    };

    return {
      bubble,
      unlockedNow,
      soundCues: unlockedNow ? ['chime'] : [],
    };
  }

  setWaypoint(target: WaypointTarget | null): void {
    this.waypoint = target;
    this.arrivedUntilMs = null;
  }

  getWaypoint(): WaypointTarget | null {
    return this.waypoint;
  }

  /**
   * Computes live distance, relative bearing ([-pi, pi), + = right), and arrival status.
   * Entering `< 28m` triggers a 2.8s emerald arrival confirmation window before clearing.
   */
  computeWayfinder(
    riderX: number,
    riderZ: number,
    headingRad: number,
    now: number,
  ): WayfinderState | null {
    if (!this.waypoint) return null;

    if (this.arrivedUntilMs !== null && now >= this.arrivedUntilMs) {
      this.waypoint = null;
      this.arrivedUntilMs = null;
      return null;
    }

    const dx = this.waypoint.x - riderX;
    const dz = this.waypoint.z - riderZ;
    const distanceM = Math.hypot(dx, dz);
    const relativeBearingRad = normalizeAngleRad(Math.atan2(dx, -dz) - headingRad);

    if (this.arrivedUntilMs === null && distanceM < WAYFINDER_ARRIVAL_RADIUS_M) {
      this.arrivedUntilMs = now + WAYFINDER_ARRIVAL_HOLD_MS;
    }

    return {
      target: this.waypoint,
      distanceM,
      relativeBearingRad,
      arrived: this.arrivedUntilMs !== null,
    };
  }

  resetTour(): void {
    this.unlockedMoments.clear();
    this.persistTour();
  }

  getUnlockedMoments(): TourMomentId[] {
    return [...this.unlockedMoments];
  }
}
