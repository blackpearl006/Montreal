import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  CAMERA_MODE_ORDER,
  CameraRig,
  computeBaseFov,
  computeHandlebarFraming,
  createMotionPolicy,
  LOOK_DECELERATION_RATE,
  projectMomentum,
  RECENTER_GRACE_MS,
  rubberBand,
} from '../engine/CameraRig';
import {
  buildPostcardFilename,
  computePostcardCaptionLayout,
  fitTextWithEllipsis,
  formatPostcardTelemetry,
} from '../engine/PostcardRenderer';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function computeHorizontalFovDeg(vFovDeg: number, aspect: number): number {
  return 2 * Math.atan(Math.tan((vFovDeg * DEG_TO_RAD) / 2) * aspect) * RAD_TO_DEG;
}

describe('CameraRig & Postcard Caption Layout', () => {
  describe('computeBaseFov monotonicity & ultrawide hFOV cap', () => {
    it('decreases monotonically as aspect widens and keeps hFOV <= 98° on ultrawide displays', () => {
      const aspects = [0.46, 0.56, 0.75, 1.0, 1.333, 1.6, 16 / 9, 21 / 9, 2.5, 32 / 9, 4.0];
      let prevFov = Infinity;

      for (const aspect of aspects) {
        const vFov = computeBaseFov(aspect);
        expect(vFov).toBeLessThanOrEqual(prevFov + 1e-6);
        expect(vFov).toBeGreaterThanOrEqual(35);
        prevFov = vFov;

        const hFov = computeHorizontalFovDeg(vFov, aspect);
        // All realistic displays through 21:9 & 32:9 ultrawide respect the <= 98° hFOV cap
        if (aspect <= 32 / 9 + 1e-6) {
          expect(hFov).toBeLessThanOrEqual(98.0);
        }
      }

      // Spot-check key device ergonomics
      expect(computeBaseFov(9 / 19.5)).toBeGreaterThan(72);
      expect(computeBaseFov(16 / 9)).toBeCloseTo(60, 0);
      expect(computeHorizontalFovDeg(computeBaseFov(21 / 9), 21 / 9)).toBeLessThanOrEqual(98.01);
      expect(computeBaseFov(32 / 9)).toBeLessThan(computeBaseFov(21 / 9));
    });
  });

  describe('computeHandlebarFraming across portrait, laptop, and super-ultrawide', () => {
    it('adapts seatBack, eyeY, and pitchDrop cleanly across 9:19.5, 16:9, and 32:9', () => {
      const portrait = computeHandlebarFraming(9 / 19.5);
      const desktop = computeHandlebarFraming(16 / 9);
      const ultrawide = computeHandlebarFraming(32 / 9);

      for (const f of [portrait, desktop, ultrawide]) {
        expect(f.seatBack).toBeGreaterThanOrEqual(0.54);
        expect(f.seatBack).toBeLessThanOrEqual(0.98);
        expect(f.eyeY).toBeGreaterThanOrEqual(1.54);
        expect(f.eyeY).toBeLessThanOrEqual(1.84);
        expect(f.pitchDrop).toBeGreaterThanOrEqual(1.55);
        expect(f.pitchDrop).toBeLessThanOrEqual(3.3);
      }

      // Portrait steps back and lifts eye slightly while leveling pitch so grips stay in frame
      expect(portrait.seatBack).toBeGreaterThan(desktop.seatBack);
      expect(portrait.eyeY).toBeGreaterThan(desktop.eyeY);
      expect(portrait.pitchDrop).toBeLessThan(desktop.pitchDrop);

      // 32:9 ultrawide compensates narrow vFOV by stepping seatBack back and easing eyeY slightly
      expect(ultrawide.seatBack).toBeGreaterThan(desktop.seatBack);
      expect(ultrawide.eyeY).toBeLessThan(desktop.eyeY);
    });
  });

  describe('Apple fluid inertia & rubberBand math', () => {
    it('projects momentum proportionally with deceleration rate and handles zero/non-finite safely', () => {
      expect(projectMomentum(0)).toBe(0);
      expect(projectMomentum(Number.NaN)).toBe(0);

      const p1 = projectMomentum(2.0, LOOK_DECELERATION_RATE);
      const p2 = projectMomentum(4.0, LOOK_DECELERATION_RATE);
      expect(p1).toBeGreaterThan(0);
      expect(p2).toBeCloseTo(p1 * 2, 6);
      expect(projectMomentum(-2.0, LOOK_DECELERATION_RATE)).toBeCloseTo(-p1, 6);

      // Higher deceleration rate glides farther
      expect(projectMomentum(2.0, 0.996)).toBeGreaterThan(projectMomentum(2.0, 0.99));
    });

    it('soft-clamps rubberBand asymptotically within ±|limit| with odd symmetry', () => {
      expect(rubberBand(0, 0.45)).toBe(0);
      expect(rubberBand(Number.NaN, 0.45)).toBe(0);
      expect(rubberBand(1.0, 0)).toBe(0);

      const small = rubberBand(0.1, 0.45);
      const med = rubberBand(1.0, 0.45);
      const huge = rubberBand(1000, 0.45);

      expect(small).toBeGreaterThan(0);
      expect(small).toBeLessThan(med);
      expect(med).toBeLessThan(huge);
      expect(huge).toBeLessThan(0.45);
      expect(huge).toBeGreaterThan(0.44);

      // Odd symmetry: rubberBand(-x) === -rubberBand(x)
      expect(rubberBand(-0.7, 0.45)).toBeCloseTo(-rubberBand(0.7, 0.45), 8);
    });
  });

  describe('5-mode cycling, bike visibility & reducedMotion gating', () => {
    it('cycles through all 5 modes in CAMERA_MODE_ORDER and hides bike ONLY in stroll', () => {
      expect(CAMERA_MODE_ORDER).toEqual(['handlebars', 'chase', 'orbit', 'drone', 'stroll']);

      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
      const rig = new CameraRig(cam, { initialMode: 'handlebars' });

      const visited: string[] = [];
      for (let i = 0; i < CAMERA_MODE_ORDER.length; i++) {
        const mode = rig.getMode();
        visited.push(mode);
        expect(rig.shouldShowBike()).toBe(mode !== 'stroll');
        rig.cycleMode();
      }

      expect(visited).toEqual([...CAMERA_MODE_ORDER]);
      // Wraps back to handlebars after full 5-mode cycle
      expect(rig.getMode()).toBe('handlebars');
      expect(rig.shouldShowBike()).toBe(true);
    });

    it('gates dynamic FOV, shake, intro swoop, and spring transitions when reducedMotion is enabled', () => {
      const reducedPolicy = createMotionPolicy(true);
      expect(reducedPolicy).toEqual({
        reducedMotion: true,
        enableDynamicFov: false,
        enableCameraShake: false,
        enableIntroSwoop: false,
        enableWeatherParticles: false,
        enableSpringTransitions: false,
      });

      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
      const rig = new CameraRig(cam, {
        initialMode: 'handlebars',
        motionPolicy: { reducedMotion: true },
      });

      const baseFov = computeBaseFov(16 / 9);
      const flatGround = () => 10;

      // Trigger intro swoop -> should be skipped immediately under reducedMotion
      rig.triggerIntro(0, 0, 0, 10, true);
      const pose1 = rig.update({
        dt: 0.016,
        nowMs: 100,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 14.5, // F1 top speed
        potholeJolt: 1.0,
        onCobbles: true,
        sampleTerrain: flatGround,
      });

      // Snapshot y1 immediately before next rig.update() mutates the reused outPos vector
      const y1 = pose1.position.y;

      // Dynamic FOV suppressed even at 14.5 m/s
      expect(pose1.fov).toBeCloseTo(baseFov, 4);

      // Pothole & cobble shake suppressed: identical Y with jolt=1 & cobbles=true vs jolt=0 & cobbles=false
      const poseCalm = rig.update({
        dt: 0.016,
        nowMs: 132,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 14.5,
        potholeJolt: 0,
        onCobbles: false,
        sampleTerrain: flatGround,
      });
      expect(y1).toBeCloseTo(poseCalm.position.y, 5);

      // Mode switch snaps immediately (no spring lag) under reducedMotion
      rig.setMode('drone');
      const dronePose = rig.update({
        dt: 0.016,
        nowMs: 148,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 0,
        sampleTerrain: flatGround,
      });
      expect(dronePose.altitudeM).toBeGreaterThan(20);
      expect(dronePose.bikeVisible).toBe(true);
    });
  });

  describe('drag/flick/recenter, withStabilizedPose & pole pitch clamping', () => {
    const flatGround = () => 10;

    it('applies drag, coasts with flick momentum, honors allowFlick=false, and auto-recenters after grace window', () => {
      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
      const rig = new CameraRig(cam, {
        initialMode: 'handlebars',
        viewportWidthPx: 1280,
      });

      const basePose = rig.update({
        dt: 0.016,
        nowMs: 0,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 5,
        sampleTerrain: flatGround,
      });
      const baseLookX = basePose.lookAt.x;

      // Drag left (dx < 0 -> dYaw > 0 -> look rotates clockwise toward +X)
      rig.onDragStart(100);
      rig.onDragMove(-80, 0, 120, 1280);
      rig.onDragMove(-80, 0, 140, 1280);
      rig.onDragEnd(145, true);

      const afterDrag = rig.update({
        dt: 0.016,
        nowMs: 161,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 5,
        sampleTerrain: flatGround,
      });
      const afterDragLookX = afterDrag.lookAt.x;
      expect(afterDragLookX).toBeGreaterThan(baseLookX + 3);

      // Flick inertia keeps gliding in the same direction immediately after release
      const coasted = rig.update({
        dt: 0.05,
        nowMs: 211,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 5,
        sampleTerrain: flatGround,
      });
      const coastedLookX = coasted.lookAt.x;
      expect(coastedLookX).toBeGreaterThan(afterDragLookX);

      // Fast forward past RECENTER_GRACE_MS while riding so handlebars auto-recenters toward forward
      let t = 145 + RECENTER_GRACE_MS + 100;
      let recenteredLookX = coastedLookX;
      for (let i = 0; i < 60; i++) {
        t += 50;
        const p = rig.update({
          dt: 0.05,
          nowMs: t,
          aspect: 16 / 9,
          riderX: 0,
          riderZ: 0,
          headingRad: 0,
          speedMs: 6,
          sampleTerrain: flatGround,
        });
        recenteredLookX = p.lookAt.x;
      }
      expect(Math.abs(recenteredLookX - baseLookX)).toBeLessThan(Math.abs(coastedLookX - baseLookX) * 0.25);

      // allowFlick = false stops momentum immediately
      rig.onDragStart(t + 10);
      rig.onDragMove(-80, 0, t + 25, 1280);
      rig.onDragMove(-80, 0, t + 40, 1280);
      rig.onDragEnd(t + 45, false);

      const stopped1 = rig.update({
        dt: 0.016,
        nowMs: t + 61,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 0, // stationary so recenter does not trigger
        sampleTerrain: flatGround,
      });
      const stoppedX1 = stopped1.lookAt.x;
      const stopped2 = rig.update({
        dt: 0.05,
        nowMs: t + 111,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 0,
        sampleTerrain: flatGround,
      });
      expect(stopped2.lookAt.x).toBeCloseTo(stoppedX1, 5);
    });

    it('restores camera position, quaternion, aspect, and fov after withStabilizedPose (even if callback throws)', () => {
      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
      const rig = new CameraRig(cam, { initialMode: 'handlebars' });

      rig.update({
        dt: 0.016,
        nowMs: 100,
        aspect: 16 / 9,
        riderX: 12,
        riderZ: -34,
        headingRad: 0.4,
        speedMs: 14, // dynamic FOV active
        potholeJolt: 0.9,
        sampleTerrain: flatGround,
      });

      const savedPos = cam.position.clone();
      const savedQuat = cam.quaternion.clone();
      const savedAspect = cam.aspect;
      const savedFov = cam.fov;

      const portraitAspect = 9 / 16;
      const result = rig.withStabilizedPose(portraitAspect, () => {
        expect(cam.aspect).toBeCloseTo(portraitAspect, 5);
        expect(cam.fov).toBeCloseTo(computeBaseFov(portraitAspect), 4);
        expect(cam.fov).not.toBeCloseTo(savedFov, 1);
        return 'ok';
      });
      expect(result).toBe('ok');
      expect(cam.position.distanceTo(savedPos)).toBeLessThan(1e-6);
      expect(cam.quaternion.angleTo(savedQuat)).toBeLessThan(1e-6);
      expect(cam.aspect).toBeCloseTo(savedAspect, 6);
      expect(cam.fov).toBeCloseTo(savedFov, 6);

      // Restoration still runs when callback throws
      expect(() =>
        rig.withStabilizedPose(21 / 9, () => {
          throw new Error('boom');
        }),
      ).toThrow('boom');
      expect(cam.position.distanceTo(savedPos)).toBeLessThan(1e-6);
      expect(cam.quaternion.angleTo(savedQuat)).toBeLessThan(1e-6);
      expect(cam.aspect).toBeCloseTo(savedAspect, 6);
      expect(cam.fov).toBeCloseTo(savedFov, 6);
    });

    it('strictly clamps pitch below |pi/2| across all 5 modes under extreme vertical drag', () => {
      const forward = new THREE.Vector3();
      for (const mode of CAMERA_MODE_ORDER) {
        const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
        const rig = new CameraRig(cam, {
          initialMode: mode,
          motionPolicy: { reducedMotion: true },
        });

        for (const dy of [-200_000, 200_000]) {
          rig.onDragStart(0);
          rig.onDragMove(0, dy, 16, 1280);
          rig.onDragEnd(20, false);

          const pose = rig.update({
            dt: 0.016,
            nowMs: 36,
            aspect: 16 / 9,
            riderX: 0,
            riderZ: 0,
            headingRad: 0,
            speedMs: 0,
            sampleTerrain: flatGround,
          });

          forward.subVectors(pose.lookAt, pose.position).normalize();
          const pitchRad = Math.asin(Math.max(-1, Math.min(1, forward.y)));
          expect(Math.abs(pitchRad), `${mode} pitch exceeded pi/2 for dy=${dy}`).toBeLessThan(
            Math.PI / 2 - 0.01,
          );
          expect(Number.isFinite(pose.position.y)).toBe(true);
        }
      }
    });
  });

  describe('PostcardRenderer caption truncation & narrow 390px layout', () => {
    const monoMeasure = (text: string, sizePx: number) => text.length * sizePx * 0.62;

    it('truncates text deterministically with ellipsis so measured width never exceeds maxWidth', () => {
      const measure16 = (t: string) => monoMeasure(t, 16);
      expect(fitTextWithEllipsis(measure16, 'Old Montreal', 300)).toBe('Old Montreal');

      const truncated = fitTextWithEllipsis(
        measure16,
        'Plateau-Mont-Royal · Avenue du Mont-Royal Est',
        150,
      );
      expect(truncated.endsWith('…')).toBe(true);
      expect(measure16(truncated)).toBeLessThanOrEqual(150);

      expect(fitTextWithEllipsis(measure16, '   ', 100)).toBe('');
      expect(fitTextWithEllipsis(measure16, 'Hello', 0)).toBe('');
    });

    it('stacks telemetry onto the title row on a narrow 390px canvas so place gets full width without overlap', () => {
      const layout = computePostcardCaptionLayout({
        width: 390,
        height: 844,
        locale: 'fr',
        neighborhoodLabel: 'Plateau-Mont-Royal',
        streetName: 'Avenue du Mont-Royal Est',
        telemetryRaw: '24 km/h · Pluie légère',
        measureTitle: monoMeasure,
        measureSub: monoMeasure,
      });

      const innerW = 390 - layout.pad * 2;
      expect(layout.stacked).toBe(true);
      expect(layout.telemetryY).toBe(layout.titleY);
      expect(layout.placeY).toBeGreaterThan(layout.titleY);

      // Row 1: Title (left) + Telemetry (right) never overlap
      const titleW = monoMeasure(layout.titleText, layout.titleSize);
      const telemetryW = monoMeasure(layout.telemetryText, layout.subSize);
      expect(titleW + telemetryW).toBeLessThan(innerW);

      // Row 2: Place fits cleanly inside full innerW
      const placeW = monoMeasure(layout.placeText, layout.subSize);
      expect(placeW).toBeLessThanOrEqual(innerW);
    });

    it('uses single bottom row on wide 1600px postcards and formats filenames/telemetry cleanly', () => {
      const wide = computePostcardCaptionLayout({
        width: 1600,
        height: 900,
        locale: 'en',
        neighborhoodLabel: 'Old Montreal',
        streetName: 'Rue Saint-Paul Ouest',
        telemetryRaw: formatPostcardTelemetry({
          speedKmh: 21.6,
          weatherLabel: 'Clear',
          viewMode: 'handlebars',
        }),
        measureTitle: monoMeasure,
        measureSub: monoMeasure,
      });

      expect(wide.stacked).toBe(false);
      expect(wide.telemetryY).toBe(wide.placeY);
      expect(wide.telemetryText).toBe('22 km/h · Clear');
      expect(buildPostcardFilename('Vieux-Montréal · Place Jacques-Cartier')).toBe(
        'montreal-bixi-vieux-montreal-place-jacques-cartier.png',
      );
      expect(
        formatPostcardTelemetry({
          speedKmh: 0,
          weatherLabel: 'Snow',
          viewMode: 'drone',
          altitudeM: 64.4,
        }),
      ).toBe('64 m · Snow');
      expect(
        formatPostcardTelemetry({
          speedKmh: 5,
          weatherLabel: 'Overcast',
          viewMode: 'stroll',
        }),
      ).toBe('Overcast');
    });
  });

  describe('CameraRig.triggerWallThud critically damped thud, cooldown & reducedMotion gating', () => {
    const flatGround = () => 10;

    it('produces a single downward dip with zero oscillation (no overshoot above rest Y)', () => {
      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
      const rig = new CameraRig(cam, { initialMode: 'handlebars' });

      const restPose = rig.update({
        dt: 0.016,
        nowMs: 100,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 0,
        sampleTerrain: flatGround,
      });
      const restY = restPose.position.y;

      rig.triggerWallThud(1.0, 100);

      const ys: number[] = [];
      let t = 100;
      for (let i = 0; i < 40; i++) {
        t += 15;
        const p = rig.update({
          dt: 0.015,
          nowMs: t,
          aspect: 16 / 9,
          riderX: 0,
          riderZ: 0,
          headingRad: 0,
          speedMs: 0,
          sampleTerrain: flatGround,
        });
        ys.push(p.position.y);
      }

      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      // Peak downward dip ~ -2.75cm (-0.0275m)
      expect(restY - minY).toBeGreaterThan(0.015);
      // Critically damped ζ=1: zero upward overshoot above resting Y
      expect(maxY).toBeLessThanOrEqual(restY + 1e-5);
      // Settles cleanly back to restY
      expect(Math.abs(ys[ys.length - 1] - restY)).toBeLessThan(5e-4);
    });

    it('enforces a 650ms cooldown between wall thuds', () => {
      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
      const rig = new CameraRig(cam, { initialMode: 'handlebars' });

      const restY = rig.update({
        dt: 0.016,
        nowMs: 1000,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 0,
        sampleTerrain: flatGround,
      }).position.y;

      // First thud at t=1000
      rig.triggerWallThud(1.0, 1000);
      // Step 450ms until thud has nearly settled
      let t = 1000;
      for (let i = 0; i < 30; i++) {
        t += 15;
        rig.update({
          dt: 0.015,
          nowMs: t,
          aspect: 16 / 9,
          riderX: 0,
          riderZ: 0,
          headingRad: 0,
          speedMs: 0,
          sampleTerrain: flatGround,
        });
      }

      // Second trigger at t=1450 (only 450ms < 650ms cooldown) must be ignored
      rig.triggerWallThud(1.0, 1450);
      const afterBlocked = rig.update({
        dt: 0.045,
        nowMs: 1495,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 0,
        sampleTerrain: flatGround,
      });
      expect(Math.abs(afterBlocked.position.y - restY)).toBeLessThan(1e-3);

      // Third trigger at t=1651 (> 650ms cooldown) fires cleanly
      rig.triggerWallThud(1.0, 1651);
      const afterCooldown = rig.update({
        dt: 0.045,
        nowMs: 1696,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 0,
        sampleTerrain: flatGround,
      });
      expect(restY - afterCooldown.position.y).toBeGreaterThan(0.015);
    });

    it('gates triggerWallThud completely when reducedMotion is enabled', () => {
      const cam = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
      const rig = new CameraRig(cam, {
        initialMode: 'handlebars',
        motionPolicy: { reducedMotion: true },
      });

      const restY = rig.update({
        dt: 0.016,
        nowMs: 100,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 0,
        sampleTerrain: flatGround,
      }).position.y;

      rig.triggerWallThud(1.0, 100);
      const after = rig.update({
        dt: 0.045,
        nowMs: 145,
        aspect: 16 / 9,
        riderX: 0,
        riderZ: 0,
        headingRad: 0,
        speedMs: 0,
        sampleTerrain: flatGround,
      });
      expect(after.position.y).toBeCloseTo(restY, 6);
    });
  });
});
