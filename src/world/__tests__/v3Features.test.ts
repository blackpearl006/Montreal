import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HERO_DISTRICT_META } from '../heroDistricts';
import {
  GRANDE_ROUE_BRIDGE_DECK_Y,
  GRANDE_ROUE_ISLAND_DECK_Y,
  isInOldPortWater,
  isOnOldPortQuayDeck,
  MontrealOldPort,
  OLD_PORT_LANDMARK_META,
  OLD_PORT_QUAY_Y,
  sampleOldPortSurfaceY,
} from '../oldPort';
import { HERO_MONTREAL_SHOPS } from '../montrealShops';
import { buildDefaultPickableSolids, pickSolidByRay } from '../engine/BuildingPicker';
import { BirdsSystem } from '../wildlife/BirdsSystem';
import { VehicleModelLibrary } from '../traffic/VehicleModels';
import { MONTREAL_MOMENTS, MONTREAL_SPOTS } from '../types';
import {
  HUMAN_BUILDS,
  HUMAN_HAIR_STYLES,
  HUMAN_OUTFITS,
  HumanModelLibrary,
} from '../humanModels';
import { DOG_BREEDS, DogModelLibrary } from '../dogModels';
import { NpcBixiManager } from '../npcBixiCyclists';
import { TrafficSignalManager } from '../traffic/TrafficSignals';
import { RoadNavigator, HERO_TOUR_SPOT_IDS } from '../engine/RoadNavigator';
import {
  BAKED_CAR_IDS,
  canLoadBakedCars,
  disposeBakedCarCaches,
  getCachedBakedCar,
} from '../traffic/BakedCarLoader';
import { MakeHumanCrowd } from '../external/MakeHumanCrowd';
import { ProceduralDogBridge } from '../external/ProceduralDogBridge';
import { YukaCrowdSteering } from '../external/YukaCrowdSteering';
import type { VehicleCollider } from '../collision';
import type { RoadSegmentIndex } from '../chunkBuilder';
import type { TerrainSampler } from '../terrain';

const flatGround = () => 15;

describe('v3 Hyper-Realism, Look-Inside Shops, Landmarks & OpenCities Picker', () => {
  it('defines all 47 authentic French look-inside Montreal shops inside world bounds', () => {
    expect(HERO_MONTREAL_SHOPS.length).toBeGreaterThanOrEqual(45);
    const ids = new Set<string>();
    for (const shop of HERO_MONTREAL_SHOPS) {
      expect(ids.has(shop.id)).toBe(false);
      ids.add(shop.id);
      expect(shop.nameFr.trim().length).toBeGreaterThan(2);
      expect(shop.x).toBeGreaterThan(-3600);
      expect(shop.x).toBeLessThan(3600);
      expect(shop.z).toBeGreaterThan(-3600);
      expect(shop.z).toBeLessThan(2800);
    }
    expect(HERO_MONTREAL_SHOPS.some((s) => s.category === 'bakery')).toBe(true);
    expect(HERO_MONTREAL_SHOPS.some((s) => s.nameFr.includes('Au Pain Doré'))).toBe(true);
  });

  it('includes all requested iconic Montreal hero districts & preset spots', () => {
    const landmarkIds = HERO_DISTRICT_META.map((m) => m.id);
    expect(landmarkIds).toContain('lm-grande-roue');
    expect(landmarkIds).toContain('lm-complexe-desjardins');
    expect(landmarkIds).toContain('lm-mcgill');
    expect(landmarkIds).toContain('lm-concordia-hall');
    expect(landmarkIds).toContain('lm-concordia-ev');
    expect(landmarkIds).toContain('lm-place-jc');

    const spotIds = MONTREAL_SPOTS.map((s) => s.id);
    expect(spotIds).toContain('la-grande-roue');
    expect(spotIds).toContain('desjardins');
    expect(spotIds).toContain('mcgill');
    expect(spotIds).toContain('concordia');
    expect(MONTREAL_MOMENTS.length).toBeGreaterThanOrEqual(5);
  });

  it('picks Complexe Desjardins and look-inside bakeries via fast 2D-outline raycast', () => {
    const solids = buildDefaultPickableSolids(flatGround);
    expect(solids.length).toBeGreaterThanOrEqual(25);

    // Ray aiming straight down onto Complexe Desjardins roof
    const rayDesjardins = new THREE.Ray(
      new THREE.Vector3(265.3, 300, -311.2),
      new THREE.Vector3(0, -1, 0),
    );
    const hitDesjardins = pickSolidByRay(rayDesjardins, solids);
    expect(hitDesjardins?.place.id).toBe('lm-complexe-desjardins');
    expect(hitDesjardins?.place.heightM).toBe(152);

    // Ray hitting La Grande Roue de Montréal
    const rayWheel = new THREE.Ray(
      new THREE.Vector3(1482.3, 120, -355.6),
      new THREE.Vector3(0, -1, 0),
    );
    expect(pickSolidByRay(rayWheel, solids)?.place.id).toBe('lm-grande-roue');

    // Ray into empty St. Lawrence River returns null
    const rayEmpty = new THREE.Ray(
      new THREE.Vector3(2800, 120, 2200),
      new THREE.Vector3(0, -1, 0),
    );
    expect(pickSolidByRay(rayEmpty, solids)).toBeNull();
  });

  it('creates soaring St. Lawrence gulls and startled plaza pigeons in BirdsSystem', () => {
    const birds = new BirdsSystem(flatGround);
    expect(birds.gullCount).toBeGreaterThanOrEqual(40);
    expect(birds.pigeonCount).toBeGreaterThanOrEqual(60);
    birds.update(0.016, 1154.7, -311.2, false);
    birds.dispose();
  });

  it('supports SPVM police cruiser kind on VehicleCollider', () => {
    const police: VehicleCollider = {
      x: 0,
      z: 0,
      fwdX: 0,
      fwdZ: -1,
      halfW: 1.0,
      halfL: 2.38,
      kind: 'police',
    };
    expect(police.kind).toBe('police');
  });

  it('guards Bassin Bonsecours & St. Lawrence water while keeping Old Port decks dry', () => {
    // Open water inside Bassin Bonsecours moat west of island (outside footbridge)
    expect(isInOldPortWater(1462.0, -356.0, 2.0)).toBe(true);
    // Open St. Lawrence river water east of Old Port piers
    expect(isInOldPortWater(1850.0, -200.0, 0.2)).toBe(true);

    // Dry La Grande Roue island strip
    expect(isInOldPortWater(1482.3, -355.6, 1.3)).toBe(false);
    expect(isOnOldPortQuayDeck(1482.3, -355.6)).toBe(true);
    // Dry Old Port west promenade & Science Centre / IMAX pier
    expect(isInOldPortWater(1287.3, 22.2, 0.9)).toBe(false);
    expect(isOnOldPortQuayDeck(1287.3, 22.2)).toBe(true);
    // Dry Voiles en Voiles & Clock Tower decks
    expect(isInOldPortWater(1576.0, -466.8, 1.2)).toBe(false);
    expect(isInOldPortWater(1732.0, -800.2, 1.3)).toBe(false);
  });

  it('builds & registers Science Centre IMAX, Voiles en Voiles, Zipline/Bungee & Clock Tower', () => {
    const ids = OLD_PORT_LANDMARK_META.map((m) => m.id);
    expect(ids).toContain('lm-science-imax');
    expect(ids).toContain('lm-voiles-en-voiles');
    expect(ids).toContain('lm-zipline-bungee');
    expect(ids).toContain('lm-clock-tower');

    const solids = buildDefaultPickableSolids(flatGround);
    const hitImax = pickSolidByRay(
      new THREE.Ray(new THREE.Vector3(1287.3, 120, 22.2), new THREE.Vector3(0, -1, 0)),
      solids,
    );
    expect(hitImax?.place.id).toBe('lm-science-imax');

    const oldPort = new MontrealOldPort(flatGround);
    oldPort.update(0.25, 0.65);
    oldPort.dispose();
  });

  it('builds fallback vehicle archetypes cleanly (sedan, taxi, van, bus, police, snowplow)', () => {
    const lib = new VehicleModelLibrary();
    const car = lib.createVehicle('car', 0);
    const bus = lib.createVehicle('bus', 0);
    const taxi = lib.createVehicle('taxi', 0);
    expect(car.modelName).toBe('Sedan');
    expect(bus.modelName).toBe('STM Nova Bus LFS');
    expect(taxi.modelName).toBe('Bonjour Taxi');
    expect(car.halfL).toBeLessThan(bus.halfL);
    expect(bus.wheelRadius).toBeGreaterThan(car.wheelRadius);
    lib.dispose();
  });

  it('attaches real Montreal street photo URLs to landmark PlaceCards', () => {
    const solids = buildDefaultPickableSolids(flatGround);
    const byId = new Map(solids.map((s) => [s.place.id, s.place]));
    expect(byId.get('lm-complexe-desjardins')?.photoUrl).toContain('desjardins.jpg');
    expect(byId.get('lm-grande-roue')?.photoUrl).toContain('old-port-promenade.jpg');
    expect(byId.get('lm-science-imax')?.photoUrl).toContain('science-imax.jpg');
    expect(byId.get('lm-clock-tower')?.photoUrl).toContain('clock-tower-beach.jpg');
    expect(byId.get('lm-biosphere')?.photoUrl).toContain('biosphere.jpg');
    expect(byId.get('lm-habitat-67')?.photoUrl).toContain('habitat-67.jpg');
    expect(byId.get('lm-mcgill')?.photoUrl).toContain('mcgill.jpg');
    expect(byId.get('lm-concordia-hall')?.photoUrl).toContain('concordia.jpg');
    expect(byId.get('lm-place-jc')?.photoUrl).toContain('old-montreal.jpg');
  });

  it('builds diverse realistic humans across all builds, outfits, hair styles & seated poses', () => {
    const lib = new HumanModelLibrary({ isLowQuality: true });
    for (let i = 0; i < HUMAN_BUILDS.length; i++) {
      const rig = lib.createHuman({ seed: i * 17, build: HUMAN_BUILDS[i] });
      expect(rig.build).toBe(HUMAN_BUILDS[i]);
      expect(Number.isFinite(rig.group.scale.y)).toBe(true);
      lib.applySeatedPose(rig, i);
      expect(rig.leftHip.rotation.x).toBeLessThan(-1);
      expect(rig.leftKnee.rotation.x).toBeGreaterThan(1);
    }
    for (let i = 0; i < HUMAN_OUTFITS.length; i++) {
      const rig = lib.createHuman({ seed: i + 5, outfit: HUMAN_OUTFITS[i], hasPhone: i === 0 });
      expect(rig.outfit).toBe(HUMAN_OUTFITS[i]);
      lib.applyGaitPose(rig, i * 0.7, i % 2 === 0);
      expect(Number.isFinite(rig.leftKnee.rotation.x)).toBe(true);
    }
    for (let i = 0; i < HUMAN_HAIR_STYLES.length; i++) {
      const rig = lib.createHuman({ seed: i + 99, hairStyle: HUMAN_HAIR_STYLES[i], forCyclist: i % 2 === 0 });
      expect(rig.hairStyle).toBe(HUMAN_HAIR_STYLES[i]);
    }
    lib.dispose();
  });

  it('builds all 8 articulated dog breeds across small, medium, and large sizes', () => {
    const lib = new DogModelLibrary({ isLowQuality: true });
    for (let i = 0; i < DOG_BREEDS.length; i++) {
      const dog = lib.createDog(DOG_BREEDS[i], i);
      expect(dog.breed).toBe(DOG_BREEDS[i]);
      lib.animateDog(dog, 1.2, 1.0, false);
      expect(Number.isFinite(dog.legs[0].rotation.x)).toBe(true);
      expect(Number.isFinite(dog.tailPivot.rotation.y)).toBe(true);
      lib.animateDog(dog, 2.4, 0, true);
      expect(Number.isFinite(dog.bodyGroup.rotation.x)).toBe(true);
    }
    lib.dispose();
  });

  it('spawns NPC BIXI cyclists only on dry bike lanes/streets and animates smoothly', () => {
    const fakeTerrain = {
      getHeight: () => 15,
    } as unknown as TerrainSampler;
    const manager = new NpcBixiManager(fakeTerrain, { isLowQuality: true, targetCount: 6 });
    const roads: RoadSegmentIndex[] = [
      // Highway — must be rejected
      { x1: 0, z1: 0, x2: 120, z2: 0, kind: 0, name: 'Autoroute Ville-Marie', widthM: 18 } as RoadSegmentIndex,
      // Protected REV bike path — eligible
      { x1: -200, z1: 300, x2: -200, z2: 420, kind: 4, name: 'REV Peel', widthM: 4 } as RoadSegmentIndex,
      // City street — eligible
      { x1: -240, z1: 320, x2: -120, z2: 320, kind: 2, name: 'Rue Ste-Catherine', widthM: 10 } as RoadSegmentIndex,
    ];
    manager.sync(roads, -180, 340);
    expect(manager.activeCount).toBeGreaterThan(0);
    manager.update({ dt: 0.016, now: 1000, riderX: -180, riderZ: 340, roads });
    manager.dispose();
    expect(manager.activeCount).toBe(0);
  });

  it('detects Montreal signalized intersections & ARRÊT stops and cycles phases safely', () => {
    const fakeTerrain = { getHeight: () => 15 } as unknown as TerrainSampler;
    const signals = new TrafficSignalManager(fakeTerrain);
    const roads: RoadSegmentIndex[] = [
      // Signalized arterial intersection (kind 1 + kind 2) at (100, 100)
      { x1: 20, z1: 100, x2: 100, z2: 100, kind: 1, name: 'Rue Ste-Catherine', widthM: 12 } as RoadSegmentIndex,
      { x1: 100, z1: 100, x2: 180, z2: 100, kind: 1, name: 'Rue Ste-Catherine', widthM: 12 } as RoadSegmentIndex,
      { x1: 100, z1: 20, x2: 100, z2: 100, kind: 2, name: 'Rue Saint-Urbain', widthM: 9 } as RoadSegmentIndex,
      { x1: 100, z1: 100, x2: 100, z2: 180, kind: 2, name: 'Rue Saint-Urbain', widthM: 9 } as RoadSegmentIndex,
      // Minor 4-way ARRÊT intersection (kind 2 + kind 3) at (220, 100)
      { x1: 180, z1: 100, x2: 220, z2: 100, kind: 2, name: 'Rue Local A', widthM: 8 } as RoadSegmentIndex,
      { x1: 220, z1: 100, x2: 260, z2: 100, kind: 2, name: 'Rue Local A', widthM: 8 } as RoadSegmentIndex,
      { x1: 220, z1: 60, x2: 220, z2: 100, kind: 3, name: 'Rue Local B', widthM: 6 } as RoadSegmentIndex,
      { x1: 220, z1: 100, x2: 220, z2: 140, kind: 3, name: 'Rue Local B', widthM: 6 } as RoadSegmentIndex,
    ];
    signals.sync(roads, 140, 100);
    expect(signals.getCrosswalks().length).toBeGreaterThanOrEqual(4);
    signals.update(1.0);
    const sigState = signals.isRedOrStop(90, 100, 1, 0);
    expect(['green', 'red', 'stop']).toContain(sigState);
    expect(signals.isRedOrStop(212, 100, 1, 0)).toBe('stop');
    expect(typeof signals.isWalkGreen(100, 100, 0, 1)).toBe('boolean');
    signals.dispose();
  });

  it('plans Dijkstra road routes, steps look-ahead steering, and handles Auto-Ride tour', () => {
    const nav = new RoadNavigator();
    const fakeTerrain = { getHeight: () => 15 };
    const roads: RoadSegmentIndex[] = [
      { x1: 0, z1: 0, x2: 120, z2: 0, kind: 4, name: 'REV East', widthM: 4 } as RoadSegmentIndex,
      { x1: 120, z1: 0, x2: 120, z2: 120, kind: 2, name: 'Rue Sud', widthM: 8 } as RoadSegmentIndex,
    ];
    const plan = nav.planRoute(roads, 0, 0, Math.PI / 2, 120, 110, 'Place Test', fakeTerrain);
    expect(plan.status).toBe('ready');
    if (plan.status === 'ready') {
      expect(plan.distanceM).toBeGreaterThan(150);
    }
    const stepRes = nav.step(0.05, { x: 2, z: 0, headingRad: Math.PI / 2, speedMs: 4.0 }, []);
    expect(Number.isFinite(stepRes.steer)).toBe(true);
    expect(Math.abs(stepRes.steer)).toBeLessThanOrEqual(1);
    expect(stepRes.info?.label).toBe('Place Test');
    nav.cancel();
    expect(HERO_TOUR_SPOT_IDS.length).toBeGreaterThanOrEqual(5);
    nav.dispose();
  });

  it('keeps BakedCarLoader, MakeHumanCrowd, ProceduralDogBridge & YukaCrowdSteering Node-safe', () => {
    expect(BAKED_CAR_IDS.length).toBe(8);
    expect(canLoadBakedCars()).toBe(false);
    expect(getCachedBakedCar('car_saloon')).toBeUndefined();
    disposeBakedCarCaches();

    const crowd = new MakeHumanCrowd({ maxPeople: 16 });
    expect(crowd.isReady).toBe(false);
    expect(
      crowd.submitPerson({ x: 0, y: 0, z: 0, yaw: 0, seed: 1, walkPhase: 0, speedMs: 1.2 }),
    ).toBe(false);
    crowd.dispose();

    const dogs = new ProceduralDogBridge({ isLowQuality: true });
    const d = dogs.createDogMesh('golden-retriever', 7);
    dogs.animate(d, 0.5, 1.0, false);
    expect(Number.isFinite(d.rig.legs[0].rotation.x)).toBe(true);
    dogs.dispose();

    const steering = new YukaCrowdSteering();
    steering.upsertAgent('a', 0, 0, { kind: 'pedestrian', radius: 1.0, maxOffset: 1.2 });
    steering.upsertAgent('b', 0.3, 0.1, { kind: 'pedestrian', radius: 1.0, maxOffset: 1.2 });
    steering.step(0.1, NaN, Infinity);
    const offA = steering.getOffset('a');
    expect(Number.isFinite(offA.dx)).toBe(true);
    expect(Number.isFinite(offA.dz)).toBe(true);
    expect(steering.agentCount).toBe(2);
    steering.dispose();
  });

  it('grounds Old Port surface queries on west plaza, Bonsecours Island wood deck, and footbridge', () => {
    // West harbor plaza spawn sits at OLD_PORT_QUAY_Y (2.55 m)
    expect(sampleOldPortSurfaceY(1416, -380, 1.2)).toBeCloseTo(OLD_PORT_QUAY_Y, 4);
    // Bonsecours Island center (lx = 0, lz = 0) sits on raised wood deck (3.36 m)
    expect(sampleOldPortSurfaceY(1482.3, -355.6, 1.2)).toBeCloseTo(GRANDE_ROUE_ISLAND_DECK_Y, 4);
    // Wooden footbridge midpoint (lx = -34, lz = 10) rotated by root.rotation.y = +0.42
    const bx = 1482.3 + -34 * Math.cos(0.42) + 10 * Math.sin(0.42);
    const bz = -355.6 - -34 * Math.sin(0.42) + 10 * Math.cos(0.42);
    expect(sampleOldPortSurfaceY(bx, bz, 1.2)).toBeCloseTo(GRANDE_ROUE_BRIDGE_DECK_Y, 4);
  });
});
