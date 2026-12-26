import { describe, expect, it } from 'vitest';
import {
  ChurchChimeTracker,
  evaluateAmbientZones,
  MONTREAL_CHURCHES,
} from '../ambientZones';
import { sanitizeSpeechPhrase, selectFrenchVoice } from '../sound';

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
});
