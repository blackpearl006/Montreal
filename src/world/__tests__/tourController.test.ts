import { describe, expect, it } from 'vitest';
import { AdaptiveQuality } from '../engine/AdaptiveQuality';
import {
  type StoragePort,
  TourController,
  type TourEvaluateStepParams,
} from '../engine/TourController';
import { getTourMoments } from '../types';

function createMemoryStorage(initial: Record<string, string> = {}): StoragePort {
  const store = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
  };
}

function makeStep(overrides: Partial<TourEvaluateStepParams> = {}): TourEvaluateStepParams {
  return {
    now: 1000,
    riderX: 0,
    riderZ: 0,
    headingRad: 0,
    elevM: 35,
    speedKmh: 18,
    isSnowing: false,
    nearMural: false,
    potholeResult: 'none',
    nearMissKind: null,
    nearbyCafe: null,
    ...overrides,
  };
}

describe('TourController — Montreal Tour progression & persistence', () => {
  it('unlocks all 6 Tour moments, persists via StoragePort, and hydrates across instances', () => {
    const storage = createMemoryStorage();
    const tour = new TourController(storage);
    expect(tour.getUnlockedMoments()).toEqual([]);

    // 1. cafe
    const cafeRes = tour.handleCafeBell('Café Rico', 0, 1000);
    expect(cafeRes.unlockedNow).toBe(true);
    expect(cafeRes.soundCues).toEqual(['chime']);

    // 2. mural
    const muralRes = tour.evaluateStep(
      makeStep({ now: 2000, nearMural: true, speedKmh: 10 }),
    );
    expect(muralRes.soundCues).toContain('chime');
    expect(muralRes.bubble?.id).toContain('tour-mural');

    // 3. pothole
    const potholeRes = tour.evaluateStep(
      makeStep({ now: 3000, potholeResult: 'hopped' }),
    );
    expect(potholeRes.soundCues).toContain('chime');
    expect(potholeRes.bubble?.id).toContain('tour-pothole');

    // 4. summit
    const summitRes = tour.evaluateStep(
      makeStep({ now: 4000, elevM: 146 }),
    );
    expect(summitRes.soundCues).toContain('chime');
    expect(summitRes.bubble?.id).toContain('tour-summit');

    // 5. canal
    const canalRes = tour.evaluateStep(
      makeStep({ now: 5000, riderX: 310, riderZ: 1990, speedKmh: 14 }),
    );
    expect(canalRes.soundCues).toContain('chime');
    expect(canalRes.bubble?.id).toContain('tour-canal');

    // 6. snow
    const snowRes = tour.evaluateStep(
      makeStep({ now: 6000, isSnowing: true, speedKmh: 8 }),
    );
    expect(snowRes.soundCues).toContain('chime');
    expect(snowRes.bubble?.id).toContain('tour-snow');

    expect(new Set(tour.getUnlockedMoments())).toEqual(
      new Set(['cafe', 'mural', 'pothole', 'summit', 'canal', 'snow']),
    );

    // Persisted in StoragePort and restored in a fresh instance
    const rehydrated = new TourController(storage);
    expect(new Set(rehydrated.getUnlockedMoments())).toEqual(
      new Set(['cafe', 'mural', 'pothole', 'summit', 'canal', 'snow']),
    );

    // Reset clears both memory and storage
    rehydrated.resetTour();
    expect(rehydrated.getUnlockedMoments()).toEqual([]);
    expect(new TourController(storage).getUnlockedMoments()).toEqual([]);
  });

  it('recovers cleanly from corrupted StoragePort JSON and invalid moment values', () => {
    const corruptTour = createMemoryStorage({
      'mtl-tour-v1': '{not-valid-json',
    });
    const tour1 = new TourController(corruptTour);
    expect(tour1.getUnlockedMoments()).toEqual([]);

    // Non-array JSON and invalid moment IDs are safely ignored
    const partialCorrupt = createMemoryStorage({
      'mtl-tour-v1': JSON.stringify(['cafe', 'bogus-id', 42, 'summit']),
    });
    const tour2 = new TourController(partialCorrupt);
    expect(new Set(tour2.getUnlockedMoments())).toEqual(new Set(['cafe', 'summit']));

    const nonArray = createMemoryStorage({
      'mtl-tour-v1': JSON.stringify({ unlocked: ['cafe'] }),
    });
    const tour3 = new TourController(nonArray);
    expect(tour3.getUnlockedMoments()).toEqual([]);
  });

  it('handles potholeResult hit cue/bubble and enforces nearMissKind whoosh cooldown', () => {
    const tour = new TourController(createMemoryStorage());

    const hit = tour.evaluateStep(makeStep({ now: 1000, potholeResult: 'hit' }));
    expect(hit.soundCues).toEqual(['pothole']);
    expect(hit.bubble?.id).toBe('ph-hit-1000');
    expect(hit.bubble?.speaker).toBe('cone');
    expect(hit.bubble?.fr).toContain('nid-de-poule');

    // First near-miss emits whoosh + bubble
    const nm1 = tour.evaluateStep(makeStep({ now: 2000, nearMissKind: 'bus' }));
    expect(nm1.soundCues).toEqual(['whoosh']);
    expect(nm1.bubble?.id).toBe('whoosh-2000');
    expect(nm1.bubble?.fr).toContain('STM');

    // Within 4200ms cooldown -> suppressed
    const nmSuppressed = tour.evaluateStep(makeStep({ now: 6000, nearMissKind: 'car' }));
    expect(nmSuppressed.soundCues).toEqual([]);
    expect(nmSuppressed.bubble).toBeUndefined();

    // After > 4200ms cooldown -> fires again
    const nm2 = tour.evaluateStep(makeStep({ now: 6201, nearMissKind: 'taxi' }));
    expect(nm2.soundCues).toEqual(['whoosh']);
    expect(nm2.bubble?.id).toBe('whoosh-6201');
  });
});

describe('TourController — Café Bell Ritual', () => {
  it('unlocks cafe on first ring and emits repeat personalized greetings afterwards', () => {
    const storage = createMemoryStorage();
    const tour = new TourController(storage);

    const first = tour.handleCafeBell('St-Viateur Bagel', 1, 1000);
    expect(first.unlockedNow).toBe(true);
    expect(first.soundCues).toEqual(['chime']);
    expect(first.bubble.id).toBe('tour-cafe-1000');
    expect(first.bubble.fr).toContain('St-Viateur Bagel');
    expect(first.bubble.en).toContain('St-Viateur Bagel');

    const second = tour.handleCafeBell('Café Olimpico', 0, 2500);
    expect(second.unlockedNow).toBe(false);
    expect(second.soundCues).toEqual([]);
    expect(second.bubble.id).toBe('cafe-bell-2500');
    expect(second.bubble.fr).toContain('espresso');
    expect(second.bubble.fr).toContain('Café Olimpico');
    expect(second.bubble.en).toContain('Café Olimpico');
  });
});

describe('TourController — Lachine Canal cycling discovery', () => {
  it('unlocks canal when riding along the Lachine Canal bike path, persists, and emits chime + bubble', () => {
    const storage = createMemoryStorage();
    const tour = new TourController(storage);

    const res = tour.evaluateStep(
      makeStep({ now: 2000, riderX: 310, riderZ: 1990, speedKmh: 14 }),
    );
    expect(tour.getUnlockedMoments()).toContain('canal');
    expect(res.soundCues).toContain('chime');
    expect(res.bubble).toBeDefined();
    expect(res.bubble?.id).toContain('tour-canal');

    const persisted = JSON.parse(storage.getItem('mtl-tour-v1') ?? '[]') as string[];
    expect(persisted).toContain('canal');
    expect(new TourController(storage).getUnlockedMoments()).toContain('canal');
  });

  it('does not unlock canal when stationary or far away in downtown', () => {
    const storage = createMemoryStorage();
    const tour = new TourController(storage);

    const stationary = tour.evaluateStep(
      makeStep({ now: 1000, riderX: 310, riderZ: 1990, speedKmh: 2 }),
    );
    expect(tour.getUnlockedMoments()).not.toContain('canal');
    expect(stationary.soundCues).toEqual([]);
    expect(stationary.bubble).toBeUndefined();

    const downtown = tour.evaluateStep(
      makeStep({ now: 2000, riderX: -195, riderZ: 60, speedKmh: 18 }),
    );
    expect(tour.getUnlockedMoments()).not.toContain('canal');
    expect(downtown.soundCues).toEqual([]);
    expect(downtown.bubble).toBeUndefined();
    expect(storage.getItem('mtl-tour-v1')).toBeNull();
  });

  it('does not re-unlock canal once already unlocked', () => {
    const storage = createMemoryStorage();
    const tour = new TourController(storage);

    const first = tour.evaluateStep(
      makeStep({ now: 2000, riderX: 310, riderZ: 1990, speedKmh: 14 }),
    );
    expect(first.soundCues).toContain('chime');
    expect(first.bubble?.id).toContain('tour-canal');

    const repeat = tour.evaluateStep(
      makeStep({ now: 4000, riderX: 310, riderZ: 1990, speedKmh: 16 }),
    );
    expect(repeat.soundCues).toEqual([]);
    expect(repeat.bubble).toBeUndefined();
    expect(tour.getUnlockedMoments().filter((m) => m === 'canal')).toHaveLength(1);
  });
});

describe('TourController — Wayfinder shortest-angle & arrival', () => {
  it('computes shortest-angle relative bearing in [-pi, pi) for arbitrarily wound headings', () => {
    const tour = new TourController(createMemoryStorage());
    // Target is directly East (+X) from origin
    tour.setWaypoint({
      id: 'wp-east',
      label: 'Old Port',
      kind: 'landmark',
      x: 100,
      z: 0,
    });

    // Heading 0 looks North (-Z), so East (+X) is +pi/2 (to the right)
    const wfNorth = tour.computeWayfinder(0, 0, 0, 1000);
    expect(wfNorth).not.toBeNull();
    expect(wfNorth!.distanceM).toBeCloseTo(100, 5);
    expect(wfNorth!.relativeBearingRad).toBeCloseTo(Math.PI / 2, 5);
    expect(wfNorth!.arrived).toBe(false);

    // Heading 3*pi (equivalent to pi, South), so East is -pi/2 (to the left)
    const wfWound = tour.computeWayfinder(0, 0, 3 * Math.PI, 1000);
    expect(wfWound!.relativeBearingRad).toBeCloseTo(-Math.PI / 2, 5);
    expect(wfWound!.relativeBearingRad).toBeGreaterThanOrEqual(-Math.PI);
    expect(wfWound!.relativeBearingRad).toBeLessThan(Math.PI);

    // Heading -4*pi (equivalent to 0, North), East is +pi/2
    const wfNegWound = tour.computeWayfinder(0, 0, -4 * Math.PI, 1000);
    expect(wfNegWound!.relativeBearingRad).toBeCloseTo(Math.PI / 2, 5);
  });

  it('triggers emerald arrival under 28m, plays one-shot chime, holds 2.8s, and clears', () => {
    const tour = new TourController(createMemoryStorage());
    tour.setWaypoint({
      id: 'wp-cafe',
      label: 'Café Rico',
      kind: 'cafe',
      x: 100,
      z: 100,
    });

    // Just outside 28m (30m away)
    const far = tour.evaluateStep(
      makeStep({ now: 1000, riderX: 100, riderZ: 130 }),
    );
    expect(far.wayfinder?.arrived).toBe(false);
    expect(far.soundCues).toEqual([]);

    // Inside 28m (20m away) triggers arrival & one-shot chime
    const arrive = tour.evaluateStep(
      makeStep({ now: 2000, riderX: 100, riderZ: 120 }),
    );
    expect(arrive.wayfinder?.arrived).toBe(true);
    expect(arrive.wayfinder?.distanceM).toBeCloseTo(20, 5);
    expect(arrive.soundCues).toEqual(['chime']);

    // Still inside 2.8s hold window (at 4799ms): arrived stays true, no second chime
    const held = tour.evaluateStep(
      makeStep({ now: 4799, riderX: 100, riderZ: 120 }),
    );
    expect(held.wayfinder?.arrived).toBe(true);
    expect(held.soundCues).toEqual([]);

    // At 4800ms (2000 + 2800): waypoint clears automatically
    const cleared = tour.evaluateStep(
      makeStep({ now: 4800, riderX: 100, riderZ: 120 }),
    );
    expect(cleared.wayfinder).toBeNull();
    expect(tour.getWaypoint()).toBeNull();
  });
});

describe('AdaptiveQuality — EWMA hysteresis', () => {
  it('steps down only after EWMA > 24ms for >= 1800ms and enforces >= 5000ms cooldown before next tier change', () => {
    const aq = new AdaptiveQuality({ initialTier: 'high', warmupFrames: 2 });
    expect(aq.getTier()).toBe('high');

    // Warmup frames and invalid frames are ignored
    expect(aq.recordFrame(40, 100)).toBeNull();
    expect(aq.recordFrame(40, 140)).toBeNull();
    expect(aq.recordFrame(-5, 160)).toBeNull();
    expect(aq.recordFrame(Number.NaN, 170)).toBeNull();
    expect(aq.recordFrame(300, 180)).toBeNull();
    expect(aq.getEwmaMs()).toBeCloseTo(16.67, 5);

    // Feed 35ms frames starting at t=1000 to drive EWMA above 24ms
    let t = 1000;
    let highCrossedAt: number | null = null;
    let downgradedAt: number | null = null;

    for (let i = 0; i < 120; i++) {
      t += 35;
      const transition = aq.recordFrame(35, t);
      if (highCrossedAt === null && aq.getEwmaMs() > 24) {
        highCrossedAt = t;
      }
      if (transition) {
        downgradedAt = t;
        expect(transition.tier).toBe('medium');
        break;
      }
    }

    expect(highCrossedAt).not.toBeNull();
    expect(downgradedAt).not.toBeNull();
    expect(downgradedAt! - highCrossedAt!).toBeGreaterThanOrEqual(1800);

    // Continue heavy 35ms frames: must respect >= 5000ms cooldown before stepping medium -> low
    let secondDowngradeTier: string | null = null;
    let secondDowngradedAt: number | null = null;
    for (let i = 0; i < 220; i++) {
      t += 35;
      const transition = aq.recordFrame(35, t);
      if (transition) {
        secondDowngradeTier = transition.tier;
        secondDowngradedAt = t;
        break;
      }
    }
    expect(secondDowngradeTier).toBe('low');
    expect(secondDowngradedAt).not.toBeNull();
    expect(secondDowngradedAt! - downgradedAt!).toBeGreaterThanOrEqual(5000);
    expect(aq.getBudget().shadowsEnabled).toBe(false);
  });

  it('holds deadband at 20ms, recovers across 60 Hz vsync (16.67ms) after >= 3000ms hold, and enforces >= 5000ms cooldown', () => {
    const aq = new AdaptiveQuality({ initialTier: 'low' });

    // Drive EWMA into the deadband (~20ms): should stay 'low' indefinitely
    let t = 0;
    for (let i = 0; i < 300; i++) {
      t += 20;
      expect(aq.recordFrame(20, t)).toBeNull();
    }
    expect(aq.getTier()).toBe('low');
    expect(aq.getEwmaMs()).toBeGreaterThan(19.2);
    expect(aq.getEwmaMs()).toBeLessThan(24);

    // Feed 60 Hz vsync frames (16.67ms): should upgrade low -> medium after >= 3000ms below 19.2ms
    let belowUpgradeAt: number | null = null;
    let firstUpgradedAt: number | null = null;

    for (let i = 0; i < 300; i++) {
      t += 16.67;
      const transition = aq.recordFrame(16.67, t);
      if (belowUpgradeAt === null && aq.getEwmaMs() < 19.2) {
        belowUpgradeAt = t;
      }
      if (transition) {
        firstUpgradedAt = t;
        expect(transition.tier).toBe('medium');
        expect(transition.shadowsEnabled).toBe(true);
        break;
      }
    }

    expect(belowUpgradeAt).not.toBeNull();
    expect(firstUpgradedAt).not.toBeNull();
    expect(firstUpgradedAt! - belowUpgradeAt!).toBeGreaterThanOrEqual(3000);

    // Continuing 60 Hz frames must wait >= 5000ms cooldown before upgrading medium -> high
    let secondUpgradedAt: number | null = null;
    for (let i = 0; i < 450; i++) {
      t += 16.67;
      const transition = aq.recordFrame(16.67, t);
      if (transition) {
        secondUpgradedAt = t;
        expect(transition.tier).toBe('high');
        expect(transition.postProcessing).toBe(true);
        expect(transition.aoEnabled).toBe(true);
        break;
      }
    }

    expect(secondUpgradedAt).not.toBeNull();
    expect(secondUpgradedAt! - firstUpgradedAt!).toBeGreaterThanOrEqual(5000);

    // Immediate heavy frames right after upgrading cannot bounce back down before >= 5000ms cooldown
    let bouncedAt: number | null = null;
    for (let i = 0; i < 240; i++) {
      t += 35;
      const transition = aq.recordFrame(35, t);
      if (transition) {
        bouncedAt = t;
        expect(transition.tier).toBe('medium');
        break;
      }
    }
    expect(bouncedAt).not.toBeNull();
    expect(bouncedAt! - secondUpgradedAt!).toBeGreaterThanOrEqual(5000);
  });

  it('ignores readings during chunk-streaming spikes so upgrades and downgrades do not thrash', () => {
    const aq = new AdaptiveQuality({ initialTier: 'high' });
    let t = 1000;

    // Sustained heavy frames flagged as chunk-streaming must be completely ignored
    for (let i = 0; i < 120; i++) {
      t += 60;
      expect(aq.recordFrame(60, t, { streaming: true })).toBeNull();
    }
    expect(aq.getTier()).toBe('high');
    expect(aq.getEwmaMs()).toBeCloseTo(16.67, 5);

    // Post-attachment spike suppression skips the next N GPU-upload frames without poisoning EWMA
    aq.noteStreamingSpike(3);
    for (let i = 0; i < 3; i++) {
      t += 90;
      expect(aq.recordFrame(90, t)).toBeNull();
    }
    expect(aq.getTier()).toBe('high');
    expect(aq.getEwmaMs()).toBeCloseTo(16.67, 5);

    // Streaming frames also never trigger premature upgrades when recovering from low
    const aqLow = new AdaptiveQuality({ initialTier: 'low' });
    let t2 = 0;
    for (let i = 0; i < 300; i++) {
      t2 += 16.67;
      expect(aqLow.recordFrame(16.67, t2, { streaming: true })).toBeNull();
    }
    expect(aqLow.getTier()).toBe('low');
  });
});

describe('TourController — Real Montreal vs Gentle Montreal mode-adaptive behavior', () => {
  it('in Gentle mode (realMontreal: false), unlocks slot #3 on nearSquirrel and suppresses pothole & near-miss stress', () => {
    const gentleMoments = getTourMoments(false);
    const slot3Gentle = gentleMoments.find((m) => m.id === 'pothole')!;
    expect(slot3Gentle.titleEn).toBe('Bagel Squirrel');

    const storage = createMemoryStorage();
    const tour = new TourController(storage);

    // Pothole hit/hop and near-miss vehicle stress are suppressed in Gentle mode
    const suppressed = tour.evaluateStep(
      makeStep({
        now: 1000,
        realMontreal: false,
        potholeResult: 'hit',
        nearMissKind: 'bus',
      }),
    );
    expect(suppressed.soundCues).toEqual([]);
    expect(suppressed.bubble).toBeUndefined();
    expect(tour.getUnlockedMoments()).toEqual([]);

    const hoppedIgnored = tour.evaluateStep(
      makeStep({
        now: 1500,
        realMontreal: false,
        potholeResult: 'hopped',
        nearMissKind: 'taxi',
      }),
    );
    expect(hoppedIgnored.soundCues).toEqual([]);
    expect(hoppedIgnored.bubble).toBeUndefined();
    expect(tour.getUnlockedMoments()).toEqual([]);

    // Stationary near squirrel (< 1 km/h) does not trigger yet
    const stationary = tour.evaluateStep(
      makeStep({
        now: 2000,
        realMontreal: false,
        nearSquirrel: true,
        speedKmh: 0.5,
      }),
    );
    expect(tour.getUnlockedMoments()).toEqual([]);
    expect(stationary.soundCues).toEqual([]);

    // Riding near squirrel (>= 1 km/h) unlocks slot #3 ('pothole') with squirrel bubble & chime
    const unlocked = tour.evaluateStep(
      makeStep({
        now: 2500,
        realMontreal: false,
        nearSquirrel: true,
        speedKmh: 6,
      }),
    );
    expect(tour.getUnlockedMoments()).toEqual(['pothole']);
    expect(unlocked.soundCues).toEqual(['chime']);
    expect(unlocked.bubble?.speaker).toBe('squirrel');
    expect(unlocked.bubble?.id).toBe('tour-squirrel-2500');
  });

  it('in Real Montreal mode (realMontreal: true), unlocks slot #3 on pothole hop and emits near-miss stress', () => {
    const realMoments = getTourMoments(true);
    const slot3Real = realMoments.find((m) => m.id === 'pothole')!;
    expect(slot3Real.titleEn).toBe('Nid-de-poule Hop');

    const tour = new TourController(createMemoryStorage());

    // nearSquirrel does NOT unlock slot #3 in Real Montreal mode
    const squirrelStep = tour.evaluateStep(
      makeStep({
        now: 1000,
        realMontreal: true,
        nearSquirrel: true,
        speedKmh: 10,
      }),
    );
    expect(tour.getUnlockedMoments()).toEqual([]);
    expect(squirrelStep.soundCues).toEqual([]);

    // nearMissKind emits whoosh + stress bubble
    const nearMiss = tour.evaluateStep(
      makeStep({
        now: 2000,
        realMontreal: true,
        nearMissKind: 'bus',
      }),
    );
    expect(nearMiss.soundCues).toEqual(['whoosh']);
    expect(nearMiss.bubble?.id).toBe('whoosh-2000');

    // Bunny-hopping a pothole unlocks slot #3
    const hopped = tour.evaluateStep(
      makeStep({
        now: 3000,
        realMontreal: true,
        potholeResult: 'hopped',
      }),
    );
    expect(tour.getUnlockedMoments()).toEqual(['pothole']);
    expect(hopped.soundCues).toEqual(['chime']);
    expect(hopped.bubble?.id).toBe('tour-pothole-3000');
  });
});
