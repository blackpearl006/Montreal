import * as THREE from 'three';
import type { MontrealWeather } from '../types/montreal';
import { resolveMotionPolicy } from '../utils/a11y';
import type {
  BikeViewMode,
  CafeEntry,
  LiveBixiDock,
  Locale,
  MetroEntrance,
  MotionPolicy,
  NeighborhoodSpot,
  RideHudSnapshot,
  WayfinderState,
  WaypointTarget,
  WorldManifest,
  WorldMood,
} from './types';
import { TerrainSampler } from './terrain';
import { createArchitecturalMaterials, type ArchitecturalMaterialSet } from './textures';
import {
  disposeSharedChunkAssets,
  prewarmSharedChunkAssets,
  updateSharedChunkMood,
  type RoadSegmentIndex,
} from './chunkBuilder';
import { CityPropsManager } from './cityProps';
import { MontrealSoulManager, type FrenchBubble } from './montrealSoul';
import { MontrealLandmarks } from './landmarks';
import { StreetFurnitureManager } from './streetFurniture';
import { BixiBikeRig } from './bixiBike';
import { BikeAudioEngine, triggerHaptic } from './sound';
import {
  resolveCirclePolygonCollision,
  resolveRiderCollisions,
  type BuildingCollider,
} from './collision';
import { inferNeighborhood, isOldMontrealCobbles } from './neighborhoods';
import { AtmosphereSystem } from './engine/AtmosphereSystem';
import { CameraRig, computeBaseFov } from './engine/CameraRig';
import { RidePhysics, type TouchInputState } from './engine/RidePhysics';
import { TourController, type PotholeResult } from './engine/TourController';
import {
  capturePostcard as renderPostcard,
  type PostcardAspectPreset,
} from './engine/PostcardRenderer';
import { AdaptiveQuality, type QualityBudget } from './engine/AdaptiveQuality';
import { ChunkWorldStore, chunkKey } from './engine/ChunkWorldStore';
import { ChunkWorkerClient } from './workers/ChunkWorkerClient';

export type { TouchInputState } from './engine/RidePhysics';
export { MONTREAL_SPOTS } from './types';

export interface MontrealWorldEngineOptions {
  container: HTMLElement;
  manifest: WorldManifest;
  initialSpot: NeighborhoodSpot;
  autoCruiseOnStart: boolean;
  onHudUpdate: (snap: RideHudSnapshot) => void;
}

const DIRECT_VIEW_KEYS: Readonly<Record<string, BikeViewMode>> = {
  '1': 'handlebars',
  '2': 'chase',
  '3': 'orbit',
  '4': 'drone',
  '5': 'stroll',
};

const RIDE_MOVE_KEYS = new Set([
  'w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright',
]);

/**
 * Slim composition root wiring Montreal's 3D world subsystems:
 * AtmosphereSystem, CameraRig, RidePhysics, TourController, AdaptiveQuality,
 * ChunkWorkerClient, ChunkWorldStore, CityPropsManager, MontrealSoulManager,
 * MontrealLandmarks, StreetFurnitureManager, BixiBikeRig, and BikeAudioEngine.
 */
export class MontrealWorldEngine {
  private readonly container: HTMLElement;
  private readonly manifest: WorldManifest;
  private readonly onHudUpdate: (snap: RideHudSnapshot) => void;
  private readonly isMobileDevice: boolean;
  private readonly metroEntrances: MetroEntrance[];

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly terrain: TerrainSampler;
  private readonly groundMesh: THREE.Mesh;
  private readonly groundMat: THREE.MeshStandardMaterial;
  private readonly waterMesh: THREE.Mesh;
  private readonly waterMat: THREE.MeshStandardMaterial;
  private readonly sampleTerrainBound: (x: number, z: number) => number;

  private readonly materials: ArchitecturalMaterialSet;
  private readonly atmosphere: AtmosphereSystem;
  private readonly quality: AdaptiveQuality;
  private activeQualityBudget: Readonly<QualityBudget>;

  private readonly reducedMotionQuery: MediaQueryList | null;
  private motionPolicy: MotionPolicy;
  private readonly cameraRig: CameraRig;
  private readonly physics: RidePhysics;
  private readonly tour: TourController;

  private readonly workerClient: ChunkWorkerClient;
  private readonly chunkStore: ChunkWorldStore;
  private readonly cityProps: CityPropsManager;
  private readonly soul: MontrealSoulManager;
  private readonly landmarks: MontrealLandmarks;
  private readonly streetFurniture: StreetFurnitureManager;
  private readonly bikeRig = new BixiBikeRig();
  private readonly audio = new BikeAudioEngine();

  private liveDocks: LiveBixiDock[] = [];
  private lastWeather: MontrealWeather | null = null;
  private activeBubble: FrenchBubble | null = null;
  private lastWayfinder: WayfinderState | null = null;

  private readonly keys = new Set<string>();
  private touchState: TouchInputState = { steer: 0, pedal: false, brake: false };
  private inputPaused = false;
  private strollManualActive = false;
  private activePointerId: number | null = null;
  private lastPointer = { x: 0, y: 0 };

  private lastChunkStreamPos = { x: 1e9, z: 1e9 };
  private lastChunkRadius: 1 | 2 = 1;
  private lastLifeSyncPos = { x: 1e9, z: 1e9 };
  private teleportEpoch = 0;
  private streetLifeNeedsSync = false;
  private shadowForceDirty = true;
  private lastShadowUpdateAt = 0;
  private lastBumpSoundAt = 0;
  private lastHornAt = 0;

  private rafId = 0;
  private lastTime = performance.now();
  private lastHudEmit = 0;
  private wasHidden = false;
  private disposed = false;

  constructor(opts: MontrealWorldEngineOptions) {
    this.container = opts.container;
    this.manifest = opts.manifest;
    this.onHudUpdate = opts.onHudUpdate;
    this.metroEntrances = opts.manifest.metroEntrances;

    const hasWindow = typeof window !== 'undefined';
    const dpr = hasWindow ? window.devicePixelRatio || 1 : 1;
    this.isMobileDevice =
      hasWindow &&
      (window.innerWidth < 768 ||
        (typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches));

    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;

    this.quality = new AdaptiveQuality({ isMobile: this.isMobileDevice, devicePixelRatio: dpr, warmupFrames: 8 });
    this.activeQualityBudget = this.quality.getBudget();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isMobileDevice || dpr <= 2,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.activeQualityBudget.maxDpr);
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = this.activeQualityBudget.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(computeBaseFov(aspect), aspect, 0.16, 4200);

    this.terrain = new TerrainSampler(opts.manifest.terrain);
    this.sampleTerrainBound = (x: number, z: number) => this.terrain.getHeight(x, z);
    const terrainMeshes = this.terrain.createTerrainMeshes();
    this.groundMesh = terrainMeshes.groundMesh;
    this.groundMat = terrainMeshes.groundMat;
    this.waterMesh = terrainMeshes.waterMesh;
    this.waterMat = terrainMeshes.waterMat;
    this.scene.add(this.groundMesh, this.waterMesh);

    this.materials = createArchitecturalMaterials();
    prewarmSharedChunkAssets();

    this.atmosphere = new AtmosphereSystem({
      scene: this.scene,
      renderer: this.renderer,
      waterMat: this.waterMat,
      isMobile: this.isMobileDevice,
      onMaterialsMood: (moodOpts) => {
        this.materials.updateMood(moodOpts);
        updateSharedChunkMood(moodOpts);
      },
      onGroundColors: (snowFactor, isNight) => terrainMeshes.updateGroundColors(snowFactor, isNight),
    });

    this.reducedMotionQuery =
      hasWindow && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    this.motionPolicy = resolveMotionPolicy(this.reducedMotionQuery?.matches ?? false);

    this.cameraRig = new CameraRig(this.camera, {
      initialMode: 'handlebars',
      motionPolicy: this.motionPolicy,
      viewportWidthPx: width,
    });

    this.physics = new RidePhysics({
      x: opts.initialSpot.x,
      z: opts.initialSpot.z,
      headingDeg: opts.initialSpot.headingDeg,
      isEbike: false,
      isCruising: opts.autoCruiseOnStart,
    });
    this.tour = new TourController();

    this.cityProps = new CityPropsManager(this.terrain);
    this.cityProps.buildMetroEntrances(this.metroEntrances);
    this.soul = new MontrealSoulManager(this.terrain);
    this.landmarks = new MontrealLandmarks(this.terrain);
    this.streetFurniture = new StreetFurnitureManager(this.terrain);
    this.bikeRig.root.visible = true;
    this.bikeRig.setEbike(this.physics.getState().isEbike);

    this.workerClient = new ChunkWorkerClient({ terrain: opts.manifest.terrain });
    this.chunkStore = new ChunkWorldStore({
      chunkSize: opts.manifest.chunkSize,
      availableChunks: new Set(opts.manifest.chunks),
      terrain: this.terrain,
      materials: this.materials,
      workerClient: this.workerClient,
      unloadDist: this.activeQualityBudget.unloadDist,
      onChunkAdded: (key, chunk) => {
        this.soul.addChunkMurals(key, chunk.muralWalls);
        this.streetFurniture.addChunkFurniture(key, chunk.roads, chunk.colliders);
        this.shadowForceDirty = true;
        this.streetLifeNeedsSync = true;
      },
      onChunkRemoved: (key) => {
        this.soul.removeChunkMurals(key);
        this.streetFurniture.removeChunkFurniture(key);
        this.shadowForceDirty = true;
      },
    });

    this.scene.add(
      this.chunkStore.root,
      this.cityProps.metroGroup,
      this.cityProps.bixiGroup,
      this.cityProps.trafficGroup,
      this.soul.root,
      this.landmarks.root,
      this.streetFurniture.root,
      this.bikeRig.root,
    );

    this.applyQualityBudget(this.activeQualityBudget);
    this.jumpToSpot(opts.initialSpot, true);
    if (opts.autoCruiseOnStart) this.physics.setCruising(true);
    this.applyMood('drift', null);
    this.bindEvents();

    this.lastTime = performance.now();
    this.loop();
  }

  // ===========================================================================
  // PUBLIC API CONTRACT
  // ===========================================================================

  jumpToSpot(spot: NeighborhoodSpot, gentleSwoop = true): void {
    if (this.disposed) return;
    this.teleportEpoch++;
    void this.performJumpToSpot(spot, gentleSwoop);
  }

  private performJumpToSpot(spot: NeighborhoodSpot, gentleSwoop: boolean): Promise<boolean> {
    this.physics.jumpTo(spot.x, spot.z, spot.headingDeg);

    this.strollManualActive = false;
    this.syncPhysicsTouchInput();

    const state = this.physics.getState();
    const gy = this.terrain.getHeight(state.x, state.z);
    this.cameraRig.triggerIntro(state.x, state.z, state.headingRad, gy, gentleSwoop);
    this.quality.resetWarmup(6);

    const radius = this.cameraRig.getChunkRadius(this.isMobileDevice);
    this.lastChunkRadius = radius;
    this.lastChunkStreamPos = { x: state.x, z: state.z };
    this.lastLifeSyncPos = { x: 1e9, z: 1e9 };
    this.shadowForceDirty = true;

    const streamPromise = this.chunkStore
      .streamAround(state.x, state.z, { immediate: true, radius, headingRad: state.headingRad })
      .then((mutated) => {
        if (!this.disposed) this.refreshStreetLife();
        return mutated;
      });

    this.refreshStreetLife();
    this.emitHudSnapshot();
    return streamPromise;
  }

  teleportToXZ(x: number, z: number, headingDeg = 30): void {
    if (this.disposed) return;
    const b = this.manifest.bounds;
    const clampedX = Math.max(b.minX + 120, Math.min(b.maxX - 120, x));
    const clampedZ = Math.max(b.minZ + 120, Math.min(b.maxZ - 120, z));
    const destKey = chunkKey(clampedX, clampedZ, this.manifest.chunkSize);
    const myEpoch = ++this.teleportEpoch;

    // Fast path: destination chunk is already loaded -> snap cleanly onto street immediately
    if (this.chunkStore.hasChunk(destKey)) {
      const landing = this.resolveSafeStreetLanding(clampedX, clampedZ, headingDeg);
      void this.performJumpToSpot(
        {
          id: 'custom',
          nameEn: 'Montreal',
          nameFr: 'Montréal',
          shortEn: 'Montreal',
          shortFr: 'Montréal',
          x: landing.x,
          z: landing.z,
          headingDeg: landing.headingDeg,
        },
        true,
      );
      return;
    }

    // Async path: stream destination chunk immediately, then snap onto nearest street once loaded
    const streamPromise = this.performJumpToSpot(
      {
        id: 'custom',
        nameEn: 'Montreal',
        nameFr: 'Montréal',
        shortEn: 'Montreal',
        shortFr: 'Montréal',
        x: clampedX,
        z: clampedZ,
        headingDeg,
      },
      true,
    );

    void streamPromise.then(() => {
      if (this.disposed || this.teleportEpoch !== myEpoch) return;
      if (!this.chunkStore.hasChunk(destKey)) return;

      const landing = this.resolveSafeStreetLanding(clampedX, clampedZ, headingDeg);
      if (!landing.snapped) return;

      this.physics.jumpTo(landing.x, landing.z, landing.headingDeg);
      const state = this.physics.getState();
      const gy = this.terrain.getHeight(state.x, state.z);
      const grade = this.terrain.getForwardGrade(state.x, state.z, state.headingRad);
      this.cameraRig.triggerIntro(state.x, state.z, state.headingRad, gy, true);
      this.bikeRig.root.position.set(state.x, gy + 0.14, state.z);
      this.bikeRig.root.rotation.set(Math.atan(grade) * 0.85, -state.headingRad, 0, 'YXZ');
      this.shadowForceDirty = true;
      this.refreshStreetLife();
      this.emitHudSnapshot();
    });
  }

  /**
   * Ensures teleporting onto a café, STM station, or building footprint lands cleanly on the
   * nearest unobstructed road segment within 28m (aimed cleanly along the street).
   */
  private resolveSafeStreetLanding(
    x: number,
    z: number,
    fallbackHeadingDeg: number,
  ): { x: number; z: number; headingDeg: number; snapped: boolean } {
    const colliders = this.chunkStore.getNearbyBuildingColliders(x, z, 28);
    const nearCafe = this.chunkStore.findNearbyCafe(x, z, 5.0) !== null;

    let nearOrInsideBuilding = false;
    for (let i = 0; i < colliders.length; i++) {
      if (resolveCirclePolygonCollision(x, z, 5.0, colliders[i]).hit) {
        nearOrInsideBuilding = true;
        break;
      }
    }

    if (!nearCafe && !nearOrInsideBuilding) {
      return { x, z, headingDeg: fallbackHeadingDeg, snapped: false };
    }

    const isClear = (px: number, pz: number, radius: number, cols: readonly BuildingCollider[]) => {
      for (let i = 0; i < cols.length; i++) {
        if (resolveCirclePolygonCollision(px, pz, radius, cols[i]).hit) return false;
      }
      return true;
    };

    const maxRoadSnapM = 28;
    const maxRoadSnapSq = maxRoadSnapM * maxRoadSnapM;
    const roads = this.chunkStore.getLoadedRoads();

    interface RoadSnapCandidate {
      cx: number;
      cz: number;
      distSq: number;
      seg: RoadSegmentIndex;
    }

    let bestStreetClear: RoadSnapCandidate | null = null;
    let bestAnyClear: RoadSnapCandidate | null = null;
    let bestAnyRaw: RoadSnapCandidate | null = null;

    for (let i = 0; i < roads.length; i++) {
      const seg = roads[i];
      const dx = seg.x2 - seg.x1;
      const dz = seg.z2 - seg.z1;
      const lenSq = dx * dx + dz * dz;
      const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - seg.x1) * dx + (z - seg.z1) * dz) / lenSq)) : 0;
      const cx = seg.x1 + dx * t;
      const cz = seg.z1 + dz * t;
      const distSq = (x - cx) * (x - cx) + (z - cz) * (z - cz);
      if (distSq > maxRoadSnapSq) continue;

      if (!bestAnyRaw || distSq < bestAnyRaw.distSq) {
        bestAnyRaw = { cx, cz, distSq, seg };
      }

      const clear = isClear(cx, cz, 0.85, colliders);
      if (clear) {
        if (!bestAnyClear || distSq < bestAnyClear.distSq) {
          bestAnyClear = { cx, cz, distSq, seg };
        }
        if (seg.kind !== 0 && (!bestStreetClear || distSq < bestStreetClear.distSq)) {
          bestStreetClear = { cx, cz, distSq, seg };
        }
      }
    }

    const chosen = bestStreetClear ?? bestAnyClear ?? bestAnyRaw;
    const b = this.manifest.bounds;
    const clampX = (v: number) => Math.max(b.minX + 120, Math.min(b.maxX - 120, v));
    const clampZ = (v: number) => Math.max(b.minZ + 120, Math.min(b.maxZ - 120, v));

    if (chosen) {
      let snapX = chosen.cx;
      let snapZ = chosen.cz;
      if (chosen === bestAnyRaw && !bestAnyClear && colliders.length > 0) {
        const pushed = resolveRiderCollisions(snapX, snapZ, 0, 0, 0.85, colliders, []);
        snapX = pushed.x;
        snapZ = pushed.z;
      }

      // Aim cleanly along the snapped road segment (picking direction closest to fallbackHeadingDeg),
      // or toward the clicked POI if the segment is degenerate.
      const rdx = chosen.seg.x2 - chosen.seg.x1;
      const rdz = chosen.seg.z2 - chosen.seg.z1;
      const rlen = Math.hypot(rdx, rdz);
      let snapHeadingDeg = fallbackHeadingDeg;
      if (rlen >= 0.5) {
        const ux = rdx / rlen;
        const uz = rdz / rlen;
        const fallbackRad = (fallbackHeadingDeg * Math.PI) / 180;
        const dot = ux * Math.sin(fallbackRad) + uz * -Math.cos(fallbackRad);
        const sign = dot >= 0 ? 1 : -1;
        snapHeadingDeg = (Math.atan2(ux * sign, -(uz * sign)) * 180) / Math.PI;
      } else {
        const toPoiD = Math.hypot(x - snapX, z - snapZ);
        if (toPoiD >= 0.5) {
          snapHeadingDeg = (Math.atan2(x - snapX, -(z - snapZ)) * 180) / Math.PI;
        }
      }

      return {
        x: clampX(snapX),
        z: clampZ(snapZ),
        headingDeg: snapHeadingDeg,
        snapped: true,
      };
    }

    // No road within 28m: still push cleanly outside any overlapping building collider
    if (nearOrInsideBuilding && colliders.length > 0) {
      const resolved = resolveRiderCollisions(x, z, 0, 0, 1.0, colliders, []);
      if (resolved.hitWall) {
        return {
          x: clampX(resolved.x),
          z: clampZ(resolved.z),
          headingDeg: fallbackHeadingDeg,
          snapped: true,
        };
      }
    }

    return { x, z, headingDeg: fallbackHeadingDeg, snapped: false };
  }

  setTouchInput(partial: Partial<TouchInputState>): void {
    if (partial.pedal || partial.brake || (partial.steer !== undefined && partial.steer !== 0)) {
      this.audio.unlock();
    }
    this.touchState = { ...this.touchState, ...partial };
    this.syncPhysicsTouchInput();
  }

  setLiveBixiDocks(docks: LiveBixiDock[]): void {
    this.liveDocks = docks;
    this.cityProps.updateLiveBixiDocks(docks);
  }

  applyMood(mood: WorldMood, weather: MontrealWeather | null): void {
    if (this.disposed) return;
    this.lastWeather = weather;
    this.atmosphere.applyMood(mood, weather);
    const moodPayload = {
      isNight: this.atmosphere.isNight,
      isGolden: this.atmosphere.isGolden,
      snowFactor: this.atmosphere.snowFactor,
      isRain: this.atmosphere.isRain,
    };
    this.materials.updateMood(moodPayload);
    updateSharedChunkMood(moodPayload);
    this.landmarks.setSnowFactor(this.atmosphere.snowFactor);
    this.shadowForceDirty = true;
  }

  setViewMode(mode: BikeViewMode): BikeViewMode {
    this.cameraRig.setMode(mode);
    this.keys.delete(' ');
    this.strollManualActive = false;
    this.syncPhysicsTouchInput();
    this.emitHudSnapshot();
    return this.cameraRig.getMode();
  }

  toggleViewMode(): BikeViewMode {
    return this.setViewMode(this.cameraRig.getMode() === 'handlebars' ? 'chase' : 'handlebars');
  }

  cycleViewMode(): BikeViewMode {
    const next = this.cameraRig.cycleMode();
    this.keys.delete(' ');
    this.strollManualActive = false;
    this.syncPhysicsTouchInput();
    this.emitHudSnapshot();
    return next;
  }

  toggleEbike(): boolean {
    this.audio.unlock();
    const isEbike = this.physics.toggleEbike();
    this.bikeRig.setEbike(isEbike);
    this.audio.ringBell();
    this.emitHudSnapshot();
    return isEbike;
  }

  toggleCruise(): boolean {
    const isCruising = this.physics.toggleCruise();
    this.emitHudSnapshot();
    return isCruising;
  }

  triggerHop(): void {
    this.audio.unlock();
    if (this.physics.triggerHop()) this.haptic(15);
  }

  ringBell(): void {
    this.audio.unlock();
    this.bikeRig.triggerBellAnimation();
    this.audio.ringBell();
    this.haptic([12, 35, 12]);

    const now = performance.now();
    const state = this.physics.getState();
    const cafe = this.chunkStore.findNearbyCafe(state.x, state.z, 34);
    if (cafe) {
      const res = this.tour.handleCafeBell(cafe.name, cafe.kind, now);
      if (res.soundCues.includes('chime')) this.audio.playChime();
      if (res.unlockedNow) this.haptic([18, 40, 28]);
      this.activeBubble = res.bubble;
    } else {
      this.activeBubble = this.soul.triggerBellBubble(now, state.x, state.z);
    }

    this.lastHudEmit = now;
    this.emitHudSnapshot();
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  setInputPaused(paused: boolean): void {
    this.inputPaused = paused;
    if (!paused) return;
    this.keys.clear();
    this.touchState = { steer: 0, pedal: false, brake: false };
    this.physics.setTouchInput(this.touchState);
    if (this.activePointerId !== null) {
      this.activePointerId = null;
      this.cameraRig.onDragEnd(performance.now(), false);
    }
  }

  setWaypoint(target: WaypointTarget | null): void {
    this.tour.setWaypoint(target);
    const now = performance.now();
    if (target) {
      const state = this.physics.getState();
      this.lastWayfinder = this.tour.computeWayfinder(state.x, state.z, state.headingRad, now);
    } else {
      this.lastWayfinder = null;
    }
    this.emitHudSnapshot();
  }

  async capturePostcard(
    locale: Locale,
    weatherLabel: string,
    aspectPreset: PostcardAspectPreset = 'native',
  ): Promise<{ blob: Blob | null; dataUrl: string; filename: string } | null> {
    if (this.disposed) return null;
    this.audio.playShutter();

    const state = this.physics.getState();
    const focus = this.cameraRig.getFocusXZ(state.x, state.z);
    const hood = inferNeighborhood(focus.x, focus.z);

    const captured = await renderPostcard({
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      locale,
      neighborhoodLabel: locale === 'fr' ? hood.fr : hood.en,
      streetName: this.chunkStore.lookupNearestStreet(focus.x, focus.z),
      speedKmh: state.speedMs * 3.6,
      weatherLabel,
      aspectPreset,
      viewMode: this.cameraRig.getMode(),
      altitudeM: this.cameraRig.getAltitudeM(),
      prepareStabilizedPose: (targetAspect: number) => {
        const savedPos = this.camera.position.clone();
        const savedQuat = this.camera.quaternion.clone();
        const savedAspect = this.camera.aspect;
        const savedFov = this.camera.fov;

        let stabPos: THREE.Vector3 | null = null;
        let stabQuat: THREE.Quaternion | null = null;
        let stabAspect = savedAspect;
        let stabFov = savedFov;
        this.cameraRig.withStabilizedPose(targetAspect, () => {
          stabPos = this.camera.position.clone();
          stabQuat = this.camera.quaternion.clone();
          stabAspect = this.camera.aspect;
          stabFov = this.camera.fov;
        });

        if (stabPos && stabQuat) {
          this.camera.position.copy(stabPos);
          this.camera.quaternion.copy(stabQuat);
          this.camera.aspect = stabAspect;
          this.camera.fov = stabFov;
          this.camera.updateProjectionMatrix();
          this.camera.updateMatrixWorld();
        }

        return () => {
          this.camera.position.copy(savedPos);
          this.camera.quaternion.copy(savedQuat);
          this.camera.aspect = savedAspect;
          this.camera.fov = savedFov;
          this.camera.updateProjectionMatrix();
          this.camera.updateMatrixWorld();
        };
      },
    });

    return captured
      ? { blob: captured.blob, dataUrl: captured.dataUrl, filename: captured.filename }
      : null;
  }

  getLoadedRoads(): RoadSegmentIndex[] {
    return this.chunkStore.getLoadedRoads();
  }

  getLoadedCafes(): CafeEntry[] {
    return this.chunkStore.getLoadedCafes();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    cancelAnimationFrame(this.rafId);
    this.unbindEvents();

    this.chunkStore.dispose();
    this.workerClient.dispose();
    this.atmosphere.dispose();
    this.cityProps.dispose();
    this.soul.dispose();
    this.landmarks.dispose();
    this.streetFurniture.dispose();
    this.disposeBikeRig();

    this.scene.remove(
      this.groundMesh,
      this.waterMesh,
      this.chunkStore.root,
      this.cityProps.metroGroup,
      this.cityProps.bixiGroup,
      this.cityProps.trafficGroup,
      this.soul.root,
      this.landmarks.root,
      this.streetFurniture.root,
      this.bikeRig.root,
    );

    this.groundMesh.geometry.dispose();
    this.groundMat.dispose();
    this.waterMesh.geometry.dispose();
    this.waterMat.dispose();
    this.materials.dispose();
    disposeSharedChunkAssets();
    this.audio.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  // ===========================================================================
  // INTERNAL ORCHESTRATION & EVENTS
  // ===========================================================================

  private haptic(pattern: number | number[]): void {
    triggerHaptic(pattern, {
      muted: this.audio.isMuted(),
      reducedMotion: this.motionPolicy.reducedMotion,
    });
  }

  private syncPhysicsTouchInput(): void {
    const mode = this.cameraRig.getMode();
    if (mode === 'drone' || (mode === 'stroll' && this.strollManualActive)) {
      this.physics.setTouchInput({ steer: 0, pedal: false, brake: false });
    } else {
      this.physics.setTouchInput(this.touchState);
    }
  }

  private applyQualityBudget(budget: Readonly<QualityBudget>): void {
    this.activeQualityBudget = budget;
    this.renderer.setPixelRatio(budget.maxDpr);
    this.renderer.shadowMap.enabled = budget.shadowsEnabled;
    this.atmosphere.setShadowEnabled(budget.shadowsEnabled);
    this.atmosphere.setShadowFrustum(budget.shadowFrustumD);
    this.atmosphere.sunLight.shadow.camera.far = budget.shadowFar;
    this.atmosphere.sunLight.shadow.camera.updateProjectionMatrix();
    this.chunkStore.setUnloadDist(budget.unloadDist);
    if (budget.shadowsEnabled) this.shadowForceDirty = true;
  }

  private refreshStreetLife(): void {
    const allRoads = this.chunkStore.getLoadedRoads();
    if (allRoads.length === 0) return;

    const state = this.physics.getState();
    const focus = this.cameraRig.getFocusXZ(state.x, state.z);
    this.lastLifeSyncPos = { x: focus.x, z: focus.z };

    this.cityProps.syncTraffic(allRoads, focus.x, focus.z, {
      snowFactor: this.atmosphere.snowFactor,
      isSnowing: this.atmosphere.precipKind === 'snow',
      isNight: this.atmosphere.isNight,
    });
    this.soul.syncPedestrians(allRoads, focus.x, focus.z);
  }

  private eventTimestampMs(ev: Event): number {
    const now = performance.now();
    const ts = ev.timeStamp;
    return Number.isFinite(ts) && ts > 0 && Math.abs(ts - now) < 60_000 ? ts : now;
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('blur', this.handleBlur);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);

    const el = this.renderer.domElement;
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('wheel', this.handleWheel, { passive: false });
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);

    const mql = this.reducedMotionQuery;
    if (mql) {
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', this.handleReducedMotionChange);
      } else if (typeof mql.addListener === 'function') {
        mql.addListener(this.handleReducedMotionChange);
      }
    }
  }

  private unbindEvents(): void {
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);

    const el = this.renderer.domElement;
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('wheel', this.handleWheel);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);

    const mql = this.reducedMotionQuery;
    if (mql) {
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', this.handleReducedMotionChange);
      } else if (typeof mql.removeListener === 'function') {
        mql.removeListener(this.handleReducedMotionChange);
      }
    }
  }

  private readonly handleReducedMotionChange = (e: MediaQueryListEvent) => {
    this.motionPolicy = resolveMotionPolicy(e.matches);
    this.cameraRig.setMotionPolicy(this.motionPolicy);
  };

  private readonly handleResize = () => {
    if (this.disposed) return;
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.cameraRig.onResize(w, h, this.physics.getState().speedMs);
    this.renderer.setSize(w, h);
  };

  private readonly handleBlur = () => {
    this.keys.clear();
    if (this.activePointerId !== null) {
      this.activePointerId = null;
      this.cameraRig.onDragEnd(performance.now(), false);
    }
  };

  private readonly handleKeyDown = (e: KeyboardEvent) => {
    if (this.disposed || this.inputPaused || e.metaKey || e.ctrlKey || e.altKey) return;
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement ||
      (e.target instanceof HTMLElement && e.target.isContentEditable)
    ) {
      return;
    }

    this.audio.unlock();
    const k = e.key.toLowerCase();

    const directMode = DIRECT_VIEW_KEYS[k];
    if (directMode) {
      if (!e.repeat) this.setViewMode(directMode);
      return;
    }
    if (k === 'v') {
      if (!e.repeat) this.cycleViewMode();
      return;
    }
    if (k === 'b') {
      if (!e.repeat) this.ringBell();
      return;
    }
    if (k === 'c') {
      if (!e.repeat) this.toggleCruise();
      return;
    }
    if (k === ' ') {
      e.preventDefault();
      if (this.cameraRig.getMode() === 'drone') this.keys.add(' ');
      else if (!e.repeat) this.triggerHop();
      return;
    }

    if (RIDE_MOVE_KEYS.has(k)) {
      if (this.cameraRig.getMode() !== 'drone' && this.physics.getState().isCruising) {
        this.physics.setCruising(false);
      }
      this.cameraRig.interruptIntro();
      e.preventDefault();
    }
    this.keys.add(k);
  };

  private readonly handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private readonly handlePointerDown = (e: PointerEvent) => {
    this.audio.unlock();
    if (this.disposed || this.inputPaused || this.activePointerId !== null) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    this.activePointerId = e.pointerId;
    this.lastPointer = { x: e.clientX, y: e.clientY };
    this.cameraRig.onDragStart(this.eventTimestampMs(e));
  };

  private readonly handlePointerMove = (e: PointerEvent) => {
    if (this.disposed || this.activePointerId === null || e.pointerId !== this.activePointerId) return;

    const coalesced = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : null;
    const events = coalesced && coalesced.length > 0 ? coalesced : [e];
    const vw = Math.max(320, this.container.clientWidth || window.innerWidth || 1280);

    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      const dx = ev.clientX - this.lastPointer.x;
      const dy = ev.clientY - this.lastPointer.y;
      this.lastPointer.x = ev.clientX;
      this.lastPointer.y = ev.clientY;
      if (dx !== 0 || dy !== 0) {
        this.cameraRig.onDragMove(dx, dy, this.eventTimestampMs(ev), vw);
      }
    }
  };

  private readonly handlePointerUp = (e: PointerEvent) => {
    if (e.pointerId !== this.activePointerId) return;
    this.activePointerId = null;
    this.cameraRig.onDragEnd(this.eventTimestampMs(e), e.type !== 'pointercancel');
  };

  private readonly handleWheel = (e: WheelEvent) => {
    if (this.disposed || this.inputPaused) return;
    const mode = this.cameraRig.getMode();
    if (mode !== 'orbit' && mode !== 'drone') return;

    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY;
    this.cameraRig.onZoomDelta(dy);
  };

  private emitHudSnapshot(): void {
    const state = this.physics.getState();
    const focus = this.cameraRig.getFocusXZ(state.x, state.z);
    const elev = this.terrain.getHeight(state.x, state.z);
    const grade = this.terrain.getForwardGrade(state.x, state.z, state.headingRad);
    const hood = inferNeighborhood(focus.x, focus.z);

    let nearbyBixi: LiveBixiDock | null = null;
    let bestBixiD = 36;
    for (let i = 0; i < this.liveDocks.length; i++) {
      const d = this.liveDocks[i];
      const dist = Math.hypot(d.x - state.x, d.z - state.z);
      if (dist < bestBixiD) {
        bestBixiD = dist;
        nearbyBixi = d;
      }
    }

    let nearbyMetro: MetroEntrance | null = null;
    let bestMetroD = 62;
    for (let i = 0; i < this.metroEntrances.length; i++) {
      const m = this.metroEntrances[i];
      const dist = Math.hypot(m.x - state.x, m.z - state.z);
      if (dist < bestMetroD) {
        bestMetroD = dist;
        nearbyMetro = m;
      }
    }

    this.onHudUpdate({
      x: state.x,
      z: state.z,
      headingRad: state.headingRad,
      speedKmh: Math.round(state.speedMs * 3.6),
      elevationM: Math.round(elev),
      gradePct: Math.round(grade * 100),
      streetName: this.chunkStore.lookupNearestStreet(focus.x, focus.z),
      neighborhoodEn: hood.en,
      neighborhoodFr: hood.fr,
      isEbike: state.isEbike,
      isCruising: state.isCruising,
      viewMode: this.cameraRig.getMode(),
      loadedChunks: this.chunkStore.loadedCount,
      nearbyBixi,
      nearbyMetro,
      speechBubble: this.activeBubble,
      driftPhaseEn: this.atmosphere.driftPhaseEn,
      driftPhaseFr: this.atmosphere.driftPhaseFr,
      unlockedMoments: this.tour.getUnlockedMoments(),
      wayfinder: this.lastWayfinder,
      qualityTier: this.quality.getTier(),
      isSnowing: this.atmosphere.precipKind === 'snow',
      effectiveWeatherEn: this.atmosphere.effectiveWeatherEn,
      effectiveWeatherFr: this.atmosphere.effectiveWeatherFr,
      cameraAltitudeM: Math.round(this.cameraRig.getAltitudeM()),
      cameraTargetXZ: { x: focus.x, z: focus.z },
    });
  }

  private disposeBikeRig(): void {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();

    if (this.bikeRig.badgeMat.map) texs.add(this.bikeRig.badgeMat.map);
    this.bikeRig.setEbike(!this.physics.getState().isEbike);
    if (this.bikeRig.badgeMat.map) texs.add(this.bikeRig.badgeMat.map);

    this.bikeRig.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.geometry) geos.add(obj.geometry);
      const list = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of list) {
        if (!m) continue;
        mats.add(m);
        const std = m as THREE.MeshStandardMaterial;
        if (std.map) texs.add(std.map);
        if (std.emissiveMap) texs.add(std.emissiveMap);
        if (std.roughnessMap) texs.add(std.roughnessMap);
      }
    });

    for (const t of texs) t.dispose();
    for (const m of mats) m.dispose();
    for (const g of geos) g.dispose();
  }

  private readonly loop = () => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    if (typeof document !== 'undefined' && document.hidden) {
      this.wasHidden = true;
      this.lastTime = performance.now();
      return;
    }

    const now = performance.now();
    const rawFrameMs = now - this.lastTime;
    if (this.wasHidden) {
      this.wasHidden = false;
      this.quality.resetWarmup(6);
    }
    this.lastTime = now;
    const dt = Math.min(0.05, Math.max(0, rawFrameMs / 1000));

    // 1. 1-chunk-per-rAF GPU hydration from ChunkWorkerClient
    const preState = this.physics.getState();
    const preFocus = this.cameraRig.getFocusXZ(preState.x, preState.z);
    if (this.chunkStore.drainReadyQueue(rawFrameMs, preFocus.x, preFocus.z) > 0 || this.streetLifeNeedsSync) {
      this.streetLifeNeedsSync = false;
      this.refreshStreetLife();
    }

    // 2. Step RidePhysics (yielding WASD/touch to Drone & detached Stroll)
    const mode = this.cameraRig.getMode();
    const wPressed = this.keys.has('w') || this.keys.has('arrowup');
    const sPressed = this.keys.has('s') || this.keys.has('arrowdown');
    const aPressed = this.keys.has('a') || this.keys.has('arrowleft');
    const dPressed = this.keys.has('d') || this.keys.has('arrowright');
    const shiftPressed = this.keys.has('shift');

    const inDrone = mode === 'drone';
    const inStroll = mode === 'stroll';
    if (
      inStroll &&
      !this.strollManualActive &&
      (wPressed || sPressed || aPressed || dPressed || this.touchState.pedal || this.touchState.brake || Math.abs(this.touchState.steer) > 0.05)
    ) {
      this.strollManualActive = true;
      if (preState.isCruising) this.physics.setCruising(false);
      this.syncPhysicsTouchInput();
    }

    const bikeControl = !inDrone && !(inStroll && this.strollManualActive);
    const grade = this.terrain.getForwardGrade(preState.x, preState.z, preState.headingRad);
    const vehicles = this.cityProps.getVehicleColliders();
    const stepRes = this.physics.step({
      dt,
      grade,
      accel: bikeControl && wPressed,
      brake: bikeControl && sPressed,
      left: bikeControl && aPressed,
      right: bikeControl && dPressed,
      sprint: bikeControl && shiftPressed,
      bounds: this.manifest.bounds,
      roadsInChunk: this.chunkStore.getRoadsInChunk(preState.x, preState.z),
      buildings: this.chunkStore.getNearbyBuildingColliders(preState.x, preState.z),
      vehicles,
    });

    let immediateHudFlush = false;
    if (stepRes.hitVehicle && now - this.lastHornAt > 2400) {
      this.lastHornAt = now;
      const isBus = stepRes.hitVehicle === 'bus';
      this.audio.playCarHorn(isBus);
      this.haptic([35, 25, 35]);
      this.activeBubble = {
        id: `car-${Math.round(now)}`,
        fr: isBus ? 'Hé! Attention au bus de la STM, là!' : 'Mon char! Regarde où tu vas, voyons!',
        en: isBus ? 'Hey! Watch out for the STM bus!' : 'My car! Watch where you’re going!',
        speaker: 'pedestrian',
        createdAt: now,
      };
      immediateHudFlush = true;
    } else if (stepRes.hitWall && stepRes.impactSpeed > 1.6 && now - this.lastBumpSoundAt > 650) {
      this.lastBumpSoundAt = now;
      this.audio.playBump();
    }

    // 3. Step 5-mode CameraRig & BixiBikeRig
    const riderGy = this.terrain.getHeight(stepRes.x, stepRes.z);
    const onCobbles = isOldMontrealCobbles(stepRes.x, stepRes.z) && stepRes.speedMs > 2.2;
    const freeFwd = (wPressed || this.touchState.pedal ? 1 : 0) - (sPressed || this.touchState.brake ? 1 : 0);
    const freeRight = (dPressed ? 1 : 0) - (aPressed ? 1 : 0) + this.touchState.steer;

    const droneMove = inDrone
      ? {
          forward: freeFwd,
          right: freeRight,
          up: (this.keys.has(' ') || this.keys.has('r') ? 1 : 0) - (this.keys.has('q') || this.keys.has('f') ? 1 : 0),
          fast: shiftPressed,
        }
      : undefined;
    const strollMove =
      inStroll && this.strollManualActive ? { forward: freeFwd, right: freeRight, fast: shiftPressed } : undefined;

    const focusCol = this.cameraRig.getFocusXZ(stepRes.x, stepRes.z);
    const camPose = this.cameraRig.update({
      dt,
      nowMs: now,
      aspect: Math.max(1, this.container.clientWidth) / Math.max(1, this.container.clientHeight),
      riderX: stepRes.x,
      riderZ: stepRes.z,
      headingRad: stepRes.headingRad,
      speedMs: stepRes.speedMs,
      grade: stepRes.grade,
      hopY: stepRes.hopY,
      potholeJolt: stepRes.potholeJolt,
      onCobbles,
      sampleTerrain: this.sampleTerrainBound,
      nearbyBuildings: this.chunkStore.getNearbyBuildingColliders(focusCol.x, focusCol.z),
      nearbyVehicles: vehicles,
      worldBounds: this.manifest.bounds,
      droneMove,
      strollMove,
    });

    this.bikeRig.root.visible = camPose.bikeVisible;
    this.bikeRig.root.position.set(stepRes.x, riderGy + 0.14, stepRes.z);
    this.bikeRig.root.rotation.set(Math.atan(stepRes.grade) * 0.85, -stepRes.headingRad, 0, 'YXZ');
    this.bikeRig.update({
      dt,
      speedMs: stepRes.speedMs,
      steerAngle: stepRes.steerAngle,
      hopY: stepRes.hopY,
      pedaling: stepRes.pedaling,
      braking: stepRes.braking,
    });

    // 4. Step AtmosphereSystem & sync shared chunk mood, landmarks snow, and traffic
    const focusXZ = camPose.focusXZ;
    const altBoost = camPose.altitudeM > 15 ? Math.min(180, camPose.altitudeM * (this.isMobileDevice ? 0.8 : 1.2)) : 0;
    this.atmosphere.setShadowFrustum(
      Math.min(this.activeQualityBudget.shadowFrustumD + altBoost, this.cameraRig.getShadowHalfExtent(this.isMobileDevice)),
    );

    const atmo = this.atmosphere.step(
      dt,
      focusXZ.x,
      this.terrain.getHeight(focusXZ.x, focusXZ.z),
      focusXZ.z,
      now,
      this.camera.position,
      this.motionPolicy.reducedMotion,
      this.motionPolicy.enableWeatherParticles ? this.activeQualityBudget.particleRatio : 0,
    );

    updateSharedChunkMood({
      isNight: atmo.isNight,
      isGolden: atmo.isGolden,
      snowFactor: atmo.snowFactor,
      isRain: atmo.isRain,
    });
    this.landmarks.setSnowFactor(atmo.snowFactor);
    this.landmarks.update(dt, atmo.twilight);
    this.cityProps.stepTraffic(dt, stepRes.x, stepRes.z, {
      snowFactor: atmo.snowFactor,
      isSnowing: atmo.isSnowing,
      isNight: atmo.isNight,
    });

    // 5. Stream spatial chunks & refresh street life around camera focus
    const chunkRadius = this.cameraRig.getChunkRadius(this.isMobileDevice);
    if (
      chunkRadius !== this.lastChunkRadius ||
      Math.hypot(focusXZ.x - this.lastChunkStreamPos.x, focusXZ.z - this.lastChunkStreamPos.z) > 220
    ) {
      this.lastChunkRadius = chunkRadius;
      this.lastChunkStreamPos = { x: focusXZ.x, z: focusXZ.z };
      void this.chunkStore.streamAround(focusXZ.x, focusXZ.z, {
        immediate: false,
        radius: chunkRadius,
        headingRad: stepRes.headingRad,
      });
    }
    if (Math.hypot(focusXZ.x - this.lastLifeSyncPos.x, focusXZ.z - this.lastLifeSyncPos.z) > 85) {
      this.refreshStreetLife();
    }

    // 6. Potholes, TourController, Wayfinder, MontrealSoul chatter, Haptics & Ambience
    const potholeResult: PotholeResult =
      this.landmarks.checkPothole(stepRes.x, stepRes.z, stepRes.hopY, stepRes.speedMs, now) ?? 'none';
    if (potholeResult === 'hit') {
      this.physics.applyPotholeHit();
      this.haptic([30, 25, 20]);
    }

    const nearbyCafe = this.chunkStore.findNearbyCafe(stepRes.x, stepRes.z, 38);
    const tourRes = this.tour.evaluateStep({
      now,
      riderX: stepRes.x,
      riderZ: stepRes.z,
      headingRad: stepRes.headingRad,
      elevM: riderGy,
      speedKmh: stepRes.speedKmh,
      isSnowing: atmo.isSnowing,
      nearMural: this.soul.isNearMural(stepRes.x, stepRes.z),
      potholeResult,
      nearMissKind: stepRes.nearMissKind,
      nearbyCafe: nearbyCafe && nearbyCafe.distanceM < 18 ? nearbyCafe : null,
    });

    this.lastWayfinder = tourRes.wayfinder;
    for (let i = 0; i < tourRes.soundCues.length; i++) {
      const cue = tourRes.soundCues[i];
      if (cue === 'pothole') this.audio.playPotholeClunk();
      else if (cue === 'whoosh') {
        this.audio.playWhoosh();
        this.haptic(20);
      } else if (cue === 'chime') {
        this.audio.playChime();
        this.haptic([16, 36, 24]);
      }
    }

    if (tourRes.bubble) {
      this.activeBubble = tourRes.bubble;
      immediateHudFlush = true;
    }

    const soulBubble = this.soul.step({
      dt,
      now,
      riderX: stepRes.x,
      riderZ: stepRes.z,
      speedKmh: stepRes.speedKmh,
      gradePct: Math.round(stepRes.grade * 100),
      isSnowing: atmo.isSnowing,
      isRaining: atmo.isRain,
      isNight: atmo.isNight,
      bellJustRung: false,
    });
    if (soulBubble && !immediateHudFlush) {
      this.activeBubble = soulBubble;
    } else if (this.activeBubble && now - this.activeBubble.createdAt > 5200) {
      this.activeBubble = null;
    }

    this.audio.updateAmbience({
      speedKmh: stepRes.speedKmh,
      onCobbles,
      isSnowing: atmo.isSnowing,
      isRaining: atmo.isRain,
      precip: atmo.precipKind,
      snowFactor: atmo.snowFactor,
      windSpeedKmh: this.lastWeather?.windSpeedKmh,
      braking: stepRes.braking,
      nearCafeDistM: nearbyCafe?.distanceM,
      isNight: atmo.isNight,
    });

    // 7. Throttled shadow update, WebGL render, AdaptiveQuality & HUD emission
    if (
      this.activeQualityBudget.shadowsEnabled &&
      (this.shadowForceDirty || now - this.lastShadowUpdateAt >= this.activeQualityBudget.shadowIntervalMs)
    ) {
      this.shadowForceDirty = false;
      this.lastShadowUpdateAt = now;
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.renderer.render(this.scene, this.camera);

    const nextBudget = this.quality.recordFrame(rawFrameMs, now);
    if (nextBudget) this.applyQualityBudget(nextBudget);

    if (immediateHudFlush || now - this.lastHudEmit >= 85) {
      this.lastHudEmit = now;
      this.emitHudSnapshot();
    }
  };
}
