import { describe, expect, it } from 'vitest';
import type { BuildingCollider, VehicleCollider } from '../collision';
import { RidePhysics, type RideRoadSegment } from '../engine/RidePhysics';

const SQUARE_BLDG: BuildingCollider = {
  minX: -5,
  maxX: 5,
  minZ: -20,
  maxZ: -10,
  flat: [-5, -10, 5, -10, 5, -20, -5, -20],
};

function stepMany(
  physics: RidePhysics,
  steps: number,
  params: Parameters<RidePhysics['step']>[0],
) {
  let last = physics.step(params);
  for (let i = 1; i < steps; i++) {
    last = physics.step(params);
  }
  return last;
}

describe('RidePhysics', () => {
  describe('pedal acceleration, braking & Mount Royal slope physics', () => {
    it('accelerates smoothly when pedaling and stops cleanly under braking', () => {
      const ride = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });
      const afterAccel = stepMany(ride, 40, { dt: 0.05, grade: 0, accel: true });

      expect(afterAccel.speedMs).toBeGreaterThan(4.5);
      expect(afterAccel.speedKmh).toBeCloseTo(afterAccel.speedMs * 3.6, 5);
      expect(afterAccel.pedaling).toBe(true);
      // Heading 0 moves along -Z
      expect(afterAccel.z).toBeLessThan(-5);

      const afterBrake = stepMany(ride, 30, { dt: 0.05, grade: 0, brake: true });
      expect(afterBrake.speedMs).toBe(0);
      expect(afterBrake.braking).toBe(true);
    });

    it('slows down on Mount Royal uphill grades and coasts faster downhill', () => {
      const flatRide = new RidePhysics({ x: -1200, z: -200, headingDeg: 0 });
      const uphillRide = new RidePhysics({ x: -1200, z: -200, headingDeg: 0 });
      const downhillRide = new RidePhysics({ x: -1200, z: -200, headingDeg: 0 });

      // Mid-acceleration (0.8s): uphill gravity (-grade * 8.0) noticeably slows climb vs flat
      const flat = stepMany(flatRide, 16, { dt: 0.05, grade: 0, accel: true });
      const uphill = stepMany(uphillRide, 16, { dt: 0.05, grade: 0.14, accel: true });
      expect(uphill.speedMs).toBeLessThan(flat.speedMs - 0.6);

      // Coasting (no pedal): uphill bleeds speed much faster than flat
      const flatCoast = stepMany(flatRide, 20, { dt: 0.05, grade: 0 });
      const uphillCoast = stepMany(uphillRide, 20, { dt: 0.05, grade: 0.14 });
      expect(uphillCoast.speedMs).toBeLessThan(flatCoast.speedMs - 1.2);

      // Downhill pedaling exceeds standard flat cap (6.7 m/s) via downhillBonus (-grade * 4.5)
      const downhill = stepMany(downhillRide, 60, { dt: 0.05, grade: -0.14, accel: true });
      expect(downhill.speedMs).toBeGreaterThan(6.7);
      expect(downhill.speedMs).toBeLessThanOrEqual(6.7 + 0.14 * 4.5 + 1e-6);

      // Pure downhill coast (no pedaling) gains speed from gravity alone
      const coastRide = new RidePhysics({ x: -1200, z: -200, headingDeg: 0 });
      const coasted = stepMany(coastRide, 40, { dt: 0.05, grade: -0.12 });
      expect(coasted.speedMs).toBeGreaterThan(1.2);
    });
  });

  describe('standard, e-bike, and F1 Circuit speed caps', () => {
    it('enforces distinct top speeds for standard BIXI, e-bike, and Circuit Gilles-Villeneuve F1', () => {
      const std = new RidePhysics({ x: 0, z: 0, headingDeg: 0, isEbike: false });
      const stdSprint = new RidePhysics({ x: 0, z: 0, headingDeg: 0, isEbike: false });
      const ebike = new RidePhysics({ x: 0, z: 0, headingDeg: 0, isEbike: true });
      const ebikeSprint = new RidePhysics({ x: 0, z: 0, headingDeg: 0, isEbike: true });
      // Inside F1 circuit bounds: x > 2600 && z > -900 && z < 1100
      const f1 = new RidePhysics({ x: 2800, z: 200, headingDeg: 0, isEbike: false });

      const rStd = stepMany(std, 120, { dt: 0.05, grade: 0, accel: true });
      const rStdSprint = stepMany(stdSprint, 120, { dt: 0.05, grade: 0, accel: true, sprint: true });
      const rEbike = stepMany(ebike, 120, { dt: 0.05, grade: 0, accel: true });
      const rEbikeSprint = stepMany(ebikeSprint, 120, { dt: 0.05, grade: 0, accel: true, sprint: true });
      const rF1 = stepMany(f1, 160, { dt: 0.05, grade: 0, accel: true });

      expect(rStd.speedMs).toBeCloseTo(6.7, 2);
      expect(rStdSprint.speedMs).toBeCloseTo(8.6, 2);
      expect(rEbike.speedMs).toBeCloseTo(8.8, 2);
      expect(rEbikeSprint.speedMs).toBeCloseTo(10.5, 2);
      expect(rF1.speedMs).toBeCloseTo(14.5, 2);
    });
  });

  describe('bunny-hop arc', () => {
    it('launches into a parabolic hop arc, rejects double-hops mid-air, and lands cleanly at 0', () => {
      const ride = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });
      expect(ride.triggerHop()).toBe(true);

      let peakY = 0;
      let landed = false;
      for (let i = 0; i < 40; i++) {
        const res = ride.step({ dt: 0.025, grade: 0 });
        if (res.hopY > 0.02) {
          // Mid-air re-trigger must be rejected
          expect(ride.triggerHop()).toBe(false);
        }
        if (res.hopY > peakY) peakY = res.hopY;
        if (i > 4 && res.hopY === 0) {
          landed = true;
          break;
        }
      }

      // Peak height ≈ v0^2 / (2g) = 3.2^2 / (2 * 14.5) ≈ 0.353m
      expect(peakY).toBeGreaterThan(0.3);
      expect(peakY).toBeLessThan(0.42);
      expect(landed).toBe(true);
      expect(ride.getState().hopY).toBe(0);
      expect(ride.getState().hopVel).toBe(0);
      // Grounded again -> can hop once more
      expect(ride.triggerHop()).toBe(true);
    });
  });

  describe('Cruise road-following autopilot', () => {
    it('maintains cruise speed and steers smoothly to align with an angled nearby road', () => {
      // Road angling ~22° east of north (-Z)
      const roadAngleRad = (22 * Math.PI) / 180;
      const roads: RideRoadSegment[] = [
        {
          x1: 0,
          z1: 0,
          x2: Math.sin(roadAngleRad) * 80,
          z2: -Math.cos(roadAngleRad) * 80,
          kind: 2,
          name: 'Avenue du Mont-Royal',
        },
      ];

      const ride = new RidePhysics({ x: 0, z: 0, headingDeg: 0, isCruising: true });
      const res = stepMany(ride, 50, { dt: 0.05, grade: 0, roadsInChunk: roads });

      expect(res.speedMs).toBeCloseTo(5.2, 1);
      expect(res.pedaling).toBe(true);
      // Heading rotated clockwise (positive rad) toward the angled street
      expect(res.headingRad).toBeGreaterThan(0.15);
      expect(res.headingRad).toBeLessThan(roadAngleRad + 0.15);

      // Braking via touch input disengages Cruise mode
      ride.setTouchInput({ brake: true });
      expect(ride.getState().isCruising).toBe(false);
    });
  });

  describe('pothole jolt decay', () => {
    it('spikes potholeJolt to 1.0, cuts speed by 28% (min 1.2 m/s), and decays smoothly to 0', () => {
      const ride = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });
      stepMany(ride, 60, { dt: 0.05, grade: 0, accel: true });
      const speedBefore = ride.getState().speedMs;
      expect(speedBefore).toBeGreaterThan(5.0);

      ride.applyPotholeHit();
      expect(ride.getState().potholeJolt).toBe(1.0);
      expect(ride.getState().speedMs).toBeCloseTo(speedBefore * 0.72, 5);

      const mid = ride.step({ dt: 0.1, grade: 0 });
      expect(mid.potholeJolt).toBeCloseTo(0.55, 4);

      const after = stepMany(ride, 4, { dt: 0.1, grade: 0 });
      expect(after.potholeJolt).toBe(0);
    });
  });

  describe('solid building & moving vehicle collisions', () => {
    it('stops cleanly against a solid building wall head-on without penetrating', () => {
      const ride = new RidePhysics({ x: 0, z: -7.5, headingDeg: 0 });
      // Accelerate north (-Z) directly into SQUARE_BLDG south face at z = -10
      let hitCount = 0;
      let maxImpact = 0;
      let last = ride.step({ dt: 0.05, grade: 0, accel: true, buildings: [SQUARE_BLDG] });
      for (let i = 0; i < 35; i++) {
        last = ride.step({ dt: 0.05, grade: 0, accel: true, buildings: [SQUARE_BLDG] });
        if (last.hitWall) {
          hitCount++;
          maxImpact = Math.max(maxImpact, last.impactSpeed);
        }
        // Rider center never penetrates within rider radius (0.72m) of z = -10
        expect(last.z).toBeGreaterThanOrEqual(-10 + 0.72 - 1e-6);
      }

      expect(hitCount).toBeGreaterThan(0);
      expect(maxImpact).toBeGreaterThan(2.0);
      expect(last.speedMs).toBeLessThan(1.5);
    });

    it('resolves moving vehicle collision and reports impactSpeed & hitVehicle kind', () => {
      const ride = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });
      // Accelerate first
      stepMany(ride, 25, { dt: 0.05, grade: 0, accel: true });
      const cur = ride.getState();

      // Place an oncoming STM bus right in front of the rider
      const oncomingBus: VehicleCollider = {
        x: cur.x,
        z: cur.z - 5.2,
        fwdX: 0,
        fwdZ: 1,
        halfW: 1.32,
        halfL: 5.0,
        vx: 0,
        vz: 7.0,
        kind: 'bus',
      };

      const res = ride.step({
        dt: 0.05,
        grade: 0,
        accel: true,
        vehicles: [oncomingBus],
      });

      expect(res.hitVehicle).toBe('bus');
      expect(res.impactSpeed).toBeGreaterThan(8.0);
    });

    it('detects a high-speed near-miss without colliding when passing alongside a vehicle', () => {
      const ride = new RidePhysics({ x: 0, z: 0, headingDeg: 0, isEbike: true });
      stepMany(ride, 50, { dt: 0.05, grade: 0, accel: true });
      const cur = ride.getState();
      expect(cur.speedMs * 3.6).toBeGreaterThan(20);

      // Taxi parked 2.2m to the right: outside OBB + riderRadius (1.0 + 0.72 = 1.72m) but inside halfL + 1.8 = 4.0m
      const taxi: VehicleCollider = {
        x: cur.x + 2.2,
        z: cur.z - 0.5,
        fwdX: 0,
        fwdZ: -1,
        halfW: 1.0,
        halfL: 2.2,
        kind: 'taxi',
      };

      const res = ride.step({ dt: 0.05, grade: 0, accel: true, vehicles: [taxi] });
      expect(res.hitVehicle).toBeNull();
      expect(res.nearMissKind).toBe('taxi');
    });
  });

  describe('manual steering, bounds clamping, state controls & dt clamping', () => {
    it('steers left/right with keyboard inputs and touch inputs', () => {
      const leftRide = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });
      const rightRide = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });

      const rLeft = stepMany(leftRide, 25, { dt: 0.05, grade: 0, accel: true, left: true });
      const rRight = stepMany(rightRide, 25, { dt: 0.05, grade: 0, accel: true, right: true });

      // Heading turns counter-clockwise (-rad, moving -X) when steering left, clockwise (+rad, moving +X) when right
      expect(rLeft.headingRad).toBeLessThan(-0.15);
      expect(rLeft.x).toBeLessThan(-0.5);
      expect(rRight.headingRad).toBeGreaterThan(0.15);
      expect(rRight.x).toBeGreaterThan(0.5);

      // Touch steering: steer +1 = right, pedal true accelerates
      const touchRide = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });
      touchRide.setTouchInput({ pedal: true, steer: 1 });
      const rTouch = stepMany(touchRide, 25, { dt: 0.05, grade: 0 });
      expect(rTouch.pedaling).toBe(true);
      expect(rTouch.headingRad).toBeGreaterThan(0.15);
      expect(rTouch.x).toBeGreaterThan(0.5);

      // Touch brake stops acceleration and clears cruise
      touchRide.setCruising(true);
      touchRide.setTouchInput({ pedal: false, brake: true, steer: 0 });
      expect(touchRide.getState().isCruising).toBe(false);
      expect(touchRide.getTouchInput()).toEqual({ steer: 0, pedal: false, brake: true });
    });

    it('clamps rider position inside world bounds with margin and collapses margin on tiny bounds', () => {
      const bounds = { minX: -500, maxX: 500, minZ: -500, maxZ: 500 };
      const ride = new RidePhysics({ x: 375, z: 0, headingDeg: 90 }); // heading East (+X)
      const res = stepMany(ride, 40, {
        dt: 0.05,
        grade: 0,
        accel: true,
        bounds,
        boundsMargin: 120,
      });
      expect(res.x).toBeLessThanOrEqual(500 - 120);
      expect(res.x).toBeCloseTo(380, 5);

      // Tiny bounds smaller than 2 * margin collapse effective margin to 0
      const tinyBounds = { minX: -10, maxX: 10, minZ: -10, maxZ: 10 };
      const tinyRide = new RidePhysics({ x: 8, z: 0, headingDeg: 90 });
      const rTiny = stepMany(tinyRide, 20, {
        dt: 0.05,
        grade: 0,
        accel: true,
        bounds: tinyBounds,
        boundsMargin: 120,
      });
      expect(rTiny.x).toBe(10);
    });

    it('supports jumpTo, toggleEbike, and toggleCruise state transitions', () => {
      const ride = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });
      expect(ride.toggleEbike()).toBe(true);
      expect(ride.getState().isEbike).toBe(true);
      expect(ride.toggleEbike()).toBe(false);
      expect(ride.getState().isEbike).toBe(false);

      expect(ride.toggleCruise()).toBe(true);
      expect(ride.getState().isCruising).toBe(true);
      expect(ride.getState().speedMs).toBeCloseTo(5.2, 5);
      expect(ride.toggleCruise()).toBe(false);
      expect(ride.getState().isCruising).toBe(false);

      // jumpTo resets velocity, steer, hop, and pothole jolt cleanly
      ride.triggerHop();
      ride.applyPotholeHit();
      ride.jumpTo(123, -456, 90, { ebike: true, cruise: true });
      const st = ride.getState();
      expect(st.x).toBe(123);
      expect(st.z).toBe(-456);
      expect(st.headingRad).toBeCloseTo(Math.PI / 2, 5);
      expect(st.isEbike).toBe(true);
      expect(st.isCruising).toBe(true);
      expect(st.speedMs).toBeCloseTo(4.8, 5);
      expect(st.steerAngle).toBe(0);
      expect(st.hopY).toBe(0);
      expect(st.hopVel).toBe(0);
      expect(st.potholeJolt).toBe(0);
    });

    it('clamps excessive, negative, and NaN dt values safely to [0, 0.1]s', () => {
      const hugeDt = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });
      const clampedDt = new RidePhysics({ x: 0, z: 0, headingDeg: 0 });
      const rHuge = hugeDt.step({ dt: 5.0, grade: 0, accel: true });
      const rClamped = clampedDt.step({ dt: 0.1, grade: 0, accel: true });
      expect(rHuge.z).toBeCloseTo(rClamped.z, 8);
      expect(rHuge.speedMs).toBeCloseTo(rClamped.speedMs, 8);

      const negRide = new RidePhysics({ x: 10, z: 20, headingDeg: 0 });
      const rNeg = negRide.step({ dt: -1.0, grade: 0, accel: true });
      expect(rNeg.x).toBe(10);
      expect(rNeg.z).toBe(20);
      expect(rNeg.speedMs).toBe(0);

      const rNaN = negRide.step({ dt: Number.NaN, grade: Number.NaN, accel: true });
      expect(rNaN.x).toBe(10);
      expect(rNaN.z).toBe(20);
      expect(rNaN.speedMs).toBe(0);
    });
  });
});
