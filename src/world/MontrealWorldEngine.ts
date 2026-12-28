import * as THREE from 'three';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import type { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import type { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import type { MontrealWeather } from '../types/montreal';
import { resolveMotionPolicy } from '../utils/a11y';
import {
  emitLandmarkFrame,
  getLandmarkLocale,
  hasLandmarkFrameSink,
} from '../components/hud/landmarkFrameBridge';
import type {
  BikeViewMode,
  CafeEntry,
  LiveBixiDock,
  Locale,
  MetroEntrance,
  MotionPolicy,
  NeighborhoodSpot,
  RideHudSnapshot,
  VehicleMode,
  WayfinderState,
  WaypointTarget,
  WorldManifest,
  WorldMood,
  WorldSeason,
} from './types';
import { TerrainSampler } from './terrain';
import { createArchitecturalMaterials, type ArchitecturalMaterialSet } from './textures';
import {
  disposeSharedChunkAssets,
  prewarmSharedChunkAssets,
  updateSharedChunkMood,
} from './chunkBuilder';
import type { RoadSegmentIndex } from './chunkConstants';
import { CityPropsManager } from './cityProps';
import { TrafficSignalManager, type SignalQuery } from './traffic/TrafficSignals';
import { MontrealSoulManager, type FrenchBubble } from './montrealSoul';
import { NpcBixiManager } from './npcBixiCyclists';
import { MontrealLandmarks } from './landmarks';
import { MontrealLandmarks30 } from './landmarksCatalog30';
import { MontrealHeroDistricts } from './heroDistricts';
import { MontrealOldPort, sampleOldPortSurfaceY } from './oldPort';
import { MontrealShopsManager } from './montrealShops';
import { BirdsSystem } from './wildlife/BirdsSystem';
import {
  BuildingPicker,
  type HoveredPlace,
  type PickedPlace,
  type ProjectedLandmarkLabel,
} from './engine/BuildingPicker';
import { RoadNavigator, type RoadRoutePlanResult } from './engine/RoadNavigator';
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
import { PlanarReflectionSystem } from './engine/PlanarReflectionSystem';
import { VolumetricLightSystem } from './engine/VolumetricLightSystem';
import type { ColorGradingPassHandle } from './engine/ColorGradingPass';
import { getActiveRoadPlanarMaterials, setRoadPlanarReflection } from './roadMaterials';
import { CameraRig, computeBaseFov, PANORAMIC_CAMERA_FAR } from './engine/CameraRig';
import {
  RidePhysics,
  RIDE_MOVE_KEYS,
  shouldCancelCruiseOnKey,
  type TouchInputState,
} from './engine/RidePhysics';
import {
  buildLachineCanalColliders,
  buildLachineCanalStations,
  LACHINE_CANAL_COLLIDERS_BOUNDS,
  sampleLachineBridgeDeckY,
  type LachineCanalStation,
} from './lachineCanal';
import { ChurchChimeTracker, evaluateAmbientZones } from './ambientZones';
import { TourController } from './engine/TourController';
import type { PostcardAspectPreset } from './engine/PostcardRenderer';
import { AdaptiveQuality, type QualityBudget } from './engine/AdaptiveQuality';
import { ChunkWorldStore, chunkKey } from './engine/ChunkWorldStore';
import { ChunkWorkerClient } from './workers/ChunkWorkerClient';
import { Lod2BuildingManager } from './lod2Buildings';
import { SkylineBackdrop } from './skylineBackdrop';
import { MONTREAL_SPOTS } from './types';

export {
  RIDE_BRAKE_KEYS,
  RIDE_MOVE_KEYS,
  RIDE_STEER_KEYS,
  RIDE_THROTTLE_KEYS,
  shouldCancelCruiseOnKey,
  type TouchInputState,
} from './engine/RidePhysics';
export { MONTREAL_SPOTS } from './types';

export interface MontrealWorldEngineOptions {
  container: HTMLElement;
  manifest: WorldManifest;
  initialSpot: NeighborhoodSpot;
  autoCruiseOnStart: boolean;
  onHudUpdate: (snap: RideHudSnapshot) => void;
  onHoverChange?: (hover: HoveredPlace | null) => void;
  onSelectPlace?: (place: PickedPlace | null) => void;
}

interface N8AOPassLike extends Pass {
  autoDetectTransparency?: boolean;
  configuration: {
    aoSamples: number;
    aoRadius: number;
    denoiseSamples: number;
    denoiseRadius: number;
    distanceFalloff: number;
    intensity: number;
    denoiseIterations: number;
    color: THREE.Color;
    gammaCorrection: boolean;
    halfRes: boolean;
    transparencyAware: boolean;
    depthMips: boolean;
  };
  setQualityMode: (mode: string) => void;
  beautyRenderTarget?: THREE.WebGLRenderTarget;
  writeTargetInternal?: THREE.WebGLRenderTarget;
  readTargetInternal?: THREE.WebGLRenderTarget;
  accumulationRenderTarget?: THREE.WebGLRenderTarget;
  depthDownsampleTarget?: { dispose: () => void } | null;
  depthMipAtlas?: { releaseTarget?: () => void };
  bluenoise?: THREE.Texture;
}

interface VisibilityCullable {
  updateVisibility?: (camX: number, camZ: number) => void;
}

interface SeasonAware {
  setSeason?: (season: WorldSeason) => void;
}

const DIRECT_VIEW_KEYS: Readonly<Record<string, BikeViewMode>> = {
  '1': 'handlebars',
  '2': 'chase',
  '3': 'orbit',
  '4': 'drone',
  '5': 'stroll',
};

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
  private readonly onHoverChange?: (hover: HoveredPlace | null) => void;
  private readonly onSelectPlace?: (place: PickedPlace | null) => void;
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
  private readonly updateWaterTime: (timeSec: number) => void;
  private readonly sampleSurfaceBound: (x: number, z: number) => number;
  private readonly kondiaronkDeck: {
    lookX: number;
    lookZ: number;
    cosYaw: number;
    sinYaw: number;
    surfaceY: number;
  };
  private readonly lachineCanalStations: readonly LachineCanalStation[];
  private readonly lachineCanalColliders: readonly BuildingCollider[];
  private readonly churchChimeTracker = new ChurchChimeTracker();

  private readonly materials: ArchitecturalMaterialSet;
  private readonly atmosphere: AtmosphereSystem;
  private readonly quality: AdaptiveQuality;
  private activeQualityBudget: Readonly<QualityBudget>;
  private composer: EffectComposer | null = null;
  private n8aoPass: N8AOPassLike | null = null;
  private bloomPass: UnrealBloomPass | null = null;
  private smaaPass: SMAAPass | null = null;
  private outputPass: OutputPass | null = null;
  private colorGradingPass: ColorGradingPassHandle | null = null;
  private postProcessingActive = false;
  private readonly planarReflections = new PlanarReflectionSystem();
  private readonly volumetricLights = new VolumetricLightSystem();
  private readonly planarAlwaysHide: THREE.Object3D[] = [];

  private readonly reducedMotionQuery: MediaQueryList | null;
  private motionPolicy: MotionPolicy;
  private readonly cameraRig: CameraRig;
  private readonly physics: RidePhysics;
  private readonly tour: TourController;

  private readonly workerClient: ChunkWorkerClient;
  private readonly chunkStore: ChunkWorldStore;
  private readonly lod2: Lod2BuildingManager;
  private readonly lod2ReadyPromise: Promise<void>;
  private readonly skylineBackdrop = new SkylineBackdrop();
  private readonly cityProps: CityPropsManager;
  private readonly signals: TrafficSignalManager;
  private readonly roadNav: RoadNavigator;
  private readonly signalQuery: SignalQuery;
  private readonly soul: MontrealSoulManager;
  private readonly npcBixis: NpcBixiManager;
  private readonly landmarks: MontrealLandmarks;
  private readonly landmarks30: MontrealLandmarks30;
  private readonly heroDistricts: MontrealHeroDistricts;
  private readonly oldPort: MontrealOldPort;
  private readonly shops: MontrealShopsManager;
  private readonly birds: BirdsSystem;
  private readonly picker: BuildingPicker;
  private readonly streetFurniture: StreetFurnitureManager;
  private readonly bikeRig = new BixiBikeRig();
  private readonly audio = new BikeAudioEngine();

  private liveDocks: LiveBixiDock[] = [];
  private lastWeather: MontrealWeather | null = null;
  private lastWayfinder: WayfinderState | null = null;
  private bellSquirrelTimer: ReturnType<typeof setTimeout> | null = null;
  private activeBubble: FrenchBubble | null = null;
  private activeBubbleUntil = 0;
  private lastVisibilityAt = -Infinity;
  private lastVisibilityPos = { x: 1e9, z: 1e9 };
  private lastHeroSeason: WorldSeason | null = null;
  private lastWallLocked = false;
  private hopSfxPlayedForPendingHop = false;
  private extraColliderProviders: Array<() => readonly BuildingCollider[]> = [];
  private observatoryViewActive = false;
  private observatoryReturnPose: {
    x: number;
    z: number;
    headingDeg: number;
    viewMode: BikeViewMode;
    isCruising: boolean;
  } | null = null;

  private readonly keys = new Set<string>();
  private touchState: TouchInputState = { steer: 0, pedal: false, brake: false };
  private inputPaused = false;
  private strollManualActive = false;
  private activePointerId: number | null = null;
  private lastPointer = { x: 0, y: 0 };
  private pointerDownPos = { x: 0, y: 0 };
  private lastHoverAt = 0;
  private lastHoverActive = false;
  private lastLandmarkCount = 0;

  private lastChunkStreamPos = { x: 1e9, z: 1e9 };
  private lastChunkRadius: 1 | 2 = 1;
  private lastLifeSyncPos = { x: 1e9, z: 1e9 };
  private teleportEpoch = 0;
  private navEpoch = 0;
  private awaitingApproach = false;
  private tourDwellSec = 0;
  private streetLifeNeedsSync = false;
  private shadowForceDirty = true;
  private lastShadowUpdateAt = 0;
  private lastHornAt = 0;

  private rafId = 0;
  private lastTime = performance.now();
  private lastHudEmit = 0;
  private qaFps = 0;
  private wasHidden = false;
  private disposed = false;

  constructor(opts: MontrealWorldEngineOptions) {
    this.container = opts.container;
    this.manifest = opts.manifest;
    this.onHudUpdate = opts.onHudUpdate;
    this.onHoverChange = opts.onHoverChange;
    this.onSelectPlace = opts.onSelectPlace;
    this.metroEntrances = opts.manifest.metroEntrances;

    const hasWindow = typeof window !== 'undefined';
    const dpr = hasWindow ? window.devicePixelRatio || 1 : 1;
    this.isMobileDevice =
      hasWindow &&
      (Math.min(window.innerWidth, window.innerHeight) < 768 ||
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
    this.renderer.toneMappingExposure = 1.06;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(
      computeBaseFov(aspect),
      aspect,
      0.16,
      PANORAMIC_CAMERA_FAR,
    );

    this.terrain = new TerrainSampler(opts.manifest.terrain);
    {
      const chaletX = -1540.9;
      const chaletZ = 150.0;
      const lookX = -1458.9;
      const lookZ = 188.9;
      const chaletY = this.terrain.getHeight(chaletX, chaletZ);
      const lookY = this.terrain.getHeight(lookX, lookZ);
      const viewYaw = Math.atan2(lookX - chaletX, lookZ - chaletZ);
      this.kondiaronkDeck = {
        lookX,
        lookZ,
        cosYaw: Math.cos(viewYaw),
        sinYaw: Math.sin(viewYaw),
        surfaceY: Math.max(lookY, chaletY - 0.85) + 0.45,
      };
    }
    this.lachineCanalStations = buildLachineCanalStations(this.terrain);
    this.lachineCanalColliders = buildLachineCanalColliders(this.lachineCanalStations);
    this.sampleSurfaceBound = (x: number, z: number) => this.sampleRiderGroundY(x, z);
    const terrainMeshes = this.terrain.createTerrainMeshes();
    this.groundMesh = terrainMeshes.groundMesh;
    this.groundMat = terrainMeshes.groundMat;
    this.waterMesh = terrainMeshes.waterMesh;
    this.waterMat = terrainMeshes.waterMat;
    this.updateWaterTime = terrainMeshes.updateWaterTime;
    this.planarAlwaysHide.push(this.groundMesh, this.waterMesh, this.volumetricLights.group);
    this.scene.add(this.groundMesh, this.waterMesh);

    this.materials = createArchitecturalMaterials();
    prewarmSharedChunkAssets();

    const lod2Param =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('lod2') : null;
    const enableLod2 = lod2Param !== '0';
    this.lod2 = new Lod2BuildingManager({
      onChunkVisualAttached: () => {
        this.shadowForceDirty = true;
        this.quality.noteStreamingSpike(3);
        this.skylineBackdrop.setLoadedChunks(this.chunkStore.getLoadedChunkKeys());
      },
    });
    this.lod2ReadyPromise = enableLod2 ? this.lod2.loadIndex('./lod2/') : Promise.resolve();

    this.atmosphere = new AtmosphereSystem({
      scene: this.scene,
      renderer: this.renderer,
      waterMat: this.waterMat,
      isMobile: this.isMobileDevice,
      onMaterialsMood: (moodOpts) => {
        this.materials.updateMood(moodOpts);
        updateSharedChunkMood(moodOpts);
        this.lod2.updateMood(moodOpts.isNight, moodOpts.isGolden, moodOpts.snowFactor);
      },
      onGroundColors: (snowFactor, isNight, season) =>
        terrainMeshes.updateGroundColors(snowFactor, isNight, season),
    });

    void this.initPostProcessing(width, height);

    this.reducedMotionQuery =
      hasWindow && typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-reduced-motion: reduce)')
        : null;
    this.motionPolicy = resolveMotionPolicy(this.reducedMotionQuery?.matches ?? false);

    this.cameraRig = new CameraRig(this.camera, {
      initialMode: 'chase',
      motionPolicy: this.motionPolicy,
      viewportWidthPx: width,
      domElement: this.renderer.domElement,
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
    this.signals = new TrafficSignalManager(this.terrain);
    this.roadNav = new RoadNavigator();
    this.soul = new MontrealSoulManager(this.terrain, {
      isLowQuality: !this.activeQualityBudget.shadowsEnabled,
    });
    this.signalQuery = {
      isRedOrStop: (x, z, fwdX, fwdZ) => this.signals.isRedOrStop(x, z, fwdX, fwdZ),
      getCrossingPedestrians: () => this.soul.getCrossingPedestrians(),
    };
    this.npcBixis = new NpcBixiManager(this.terrain, {
      isLowQuality: !this.activeQualityBudget.shadowsEnabled,
    });
    this.landmarks = new MontrealLandmarks(this.terrain);
    this.landmarks30 = new MontrealLandmarks30((x, z) => this.terrain.getHeight(x, z));
    this.registerColliderProvider(() => this.landmarks30.getColliders());
    this.heroDistricts = new MontrealHeroDistricts((x, z) => this.terrain.getHeight(x, z));
    this.oldPort = new MontrealOldPort((x, z) => this.terrain.getHeight(x, z));
    this.shops = new MontrealShopsManager((x, z) => this.terrain.getHeight(x, z));
    this.birds = new BirdsSystem((x, z) => this.terrain.getHeight(x, z));
    this.picker = new BuildingPicker((x, z) => this.terrain.getHeight(x, z));
    this.streetFurniture = new StreetFurnitureManager(this.terrain);
    this.soul.setRealMontreal(false);
    this.landmarks.setRealMontreal(false);
    this.audio.setRealMontreal(false);
    this.bikeRig.root.visible = true;
    const initialVehicleMode = this.physics.getVehicleMode();
    this.bikeRig.setVehicleMode(initialVehicleMode);
    this.roadNav.setVehicleMode(initialVehicleMode);
    this.audio.setVehicleMode(initialVehicleMode);

    this.workerClient = new ChunkWorkerClient({ terrain: opts.manifest.terrain });
    this.chunkStore = new ChunkWorldStore({
      chunkSize: opts.manifest.chunkSize,
      availableChunks: new Set(opts.manifest.chunks),
      terrain: this.terrain,
      materials: this.materials,
      workerClient: this.workerClient,
      unloadDist: this.activeQualityBudget.unloadDist,
      getLod2Footprints: (key) => this.lod2.getFootprints(key),
      onChunkAdded: (key, chunk) => {
        this.soul.addChunkMurals(key, chunk.muralWalls);
        this.streetFurniture.addChunkFurniture(key, chunk.roads, chunk.colliders);
        this.syncBusStopsToTraffic();
        this.shadowForceDirty = true;
        this.streetLifeNeedsSync = true;
        this.quality.noteStreamingSpike(3);
      },
      onChunkRemoved: (key) => {
        this.soul.removeChunkMurals(key);
        this.streetFurniture.removeChunkFurniture(key);
        this.syncBusStopsToTraffic();
        this.shadowForceDirty = true;
      },
      onChunkAttached: (key) => {
        if (this.lod2.hasChunk(key)) {
          void this.lod2.attachChunk(key);
        }
      },
      onChunkDetached: (key) => {
        this.lod2.detachChunk(key);
      },
      onLoadedChunksChanged: (keys) => {
        this.skylineBackdrop.setLoadedChunks(keys);
      },
    });

    this.scene.add(
      this.skylineBackdrop.group,
      this.chunkStore.root,
      this.lod2.root,
      this.cityProps.metroGroup,
      this.cityProps.bixiGroup,
      this.cityProps.trafficGroup,
      this.signals.root,
      this.roadNav.routeGroup,
      this.soul.root,
      this.npcBixis.root,
      this.landmarks.root,
      this.landmarks30.group,
      this.heroDistricts.group,
      this.oldPort.group,
      this.shops.group,
      this.birds.group,
      this.picker.group,
      this.streetFurniture.root,
      this.volumetricLights.group,
      this.bikeRig.root,
    );

    void this.skylineBackdrop.load();

    // If LOD2 index finishes after cold-boot chunks already loaded, attach & suppress seamlessly
    void this.lod2ReadyPromise.then(() => {
      if (this.disposed || !this.lod2.isLoaded) return;
      for (const key of this.chunkStore.getLoadedChunkKeys()) {
        if (this.lod2.hasChunk(key)) {
          void this.lod2.attachChunk(key);
          if (!this.chunkStore.isLod2Suppressed(key)) {
            void this.chunkStore.rebuildChunkWithLod2(key);
          }
        }
      }
    });

    this.applyQualityBudget(this.activeQualityBudget);
    void this.performJumpToSpot(opts.initialSpot, true, true);
    if (opts.autoCruiseOnStart) this.physics.setCruising(true);
    this.applyMood('drift', null);
    this.bindEvents();

    if (hasWindow && new URLSearchParams(window.location.search).get('qa') === '1') {
      (window as unknown as Record<string, unknown>).__mtlQA = {
        snapshot: () => {
          const soulAny = this.soul as unknown as {
            getPedestrianStats?: () => unknown;
          };
          const cityAny = this.cityProps as unknown as {
            getTrafficStats?: () => {
              buses: number;
              dwelling: number;
              nodes: number;
              deadEnds: number;
            };
          };
          const trafficStats =
            typeof cityAny.getTrafficStats === 'function'
              ? cityAny.getTrafficStats()
              : null;
          return {
            drawCalls: this.renderer.info.render.calls,
            triangles: this.renderer.info.render.triangles,
            fps: Math.round(this.qaFps * 10) / 10,
            pedestrians:
              typeof soulAny.getPedestrianStats === 'function'
                ? soulAny.getPedestrianStats()
                : null,
            buses: trafficStats ? trafficStats.buses : null,
            roadGraph: trafficStats
              ? {
                  nodes: trafficStats.nodes,
                  deadEnds: trafficStats.deadEnds,
                  dwelling: trafficStats.dwelling,
                }
              : null,
            bixiStations: this.liveDocks.length > 0 ? this.liveDocks.length : null,
            n8aoAutoDetectTransparency: this.n8aoPass
              ? Boolean(this.n8aoPass.autoDetectTransparency)
              : null,
            n8aoTransparencyAware: this.n8aoPass
              ? Boolean(this.n8aoPass.configuration.transparencyAware)
              : null,
            vehicleMode: this.physics.getVehicleMode(),
            speedKmh: Math.round(this.physics.getState().speedMs * 3.6),
            routeRibbonVisible: this.roadNav.routeGroup.visible,
            autoRideActive: this.roadNav.isActive || this.roadNav.isTourActive,
            skylineLoaded: this.skylineBackdrop.isLoaded,
            skylineDrawCalls: this.skylineBackdrop.drawCallCount,
            visualStack: {
              planarReflectionsActive: this.planarReflections.isEnabled,
              planarDrawActive: this.planarReflections.didRenderLastFrame,
              volumetricBeamsVisible: this.volumetricLights.getVisibleBeamCount(),
              colorGradingActive: Boolean(
                this.colorGradingPass && this.colorGradingPass.enabled && this.postProcessingActive,
              ),
              bloomStrength: Math.round((this.bloomPass ? this.bloomPass.strength : 0) * 1000) / 1000,
              bloomThreshold: Math.round((this.bloomPass ? this.bloomPass.threshold : 0) * 1000) / 1000,
              mood: this.atmosphere.effectiveMood,
            },
          };
        },
        teleport: (spotId: string) => {
          const match = MONTREAL_SPOTS.find((s) => s.id === spotId);
          if (match) this.jumpToSpot(match, false);
          return Boolean(match);
        },
        teleportXZ: (x: number, z: number, headingDeg?: number) => {
          this.teleportToXZ(x, z, headingDeg);
        },
        setView: (view: BikeViewMode) => this.setViewMode(view),
        setVehicleMode: (mode: VehicleMode) => this.setVehicleMode(mode),
        getVehicleMode: () => this.getVehicleMode(),
        setMood: (mood: WorldMood) => this.applyMood(mood, this.lastWeather),
        setSeason: (season: WorldSeason) => this.setSeason(season),
        setCruising: (cruising: boolean) => {
          this.physics.setCruising(cruising);
          this.emitHudSnapshot();
        },
        rideToPlace: (x: number, z: number, label: string) => this.rideToPlace(x, z, label),
        startAutoTour: () => this.startAutoTour(),
        stopRoadNavigation: () => this.stopRoadNavigation(),
        enterObservatoryDowntownView: () => this.enterObservatoryDowntownView(),
        exitObservatoryDowntownView: () => this.exitObservatoryDowntownView(),
      };
    }

    this.lastTime = performance.now();
    this.loop();
  }

  // ===========================================================================
  // PUBLIC API CONTRACT
  // ===========================================================================

  jumpToSpot(spot: NeighborhoodSpot, gentleSwoop = true): void {
    if (this.disposed) return;
    this.audio.unlock();
    this.observatoryViewActive = false;
    this.observatoryReturnPose = null;
    this.stopRoadNavigation();
    this.physics.setCruising(false);
    this.teleportEpoch++;
    void this.performJumpToSpot(spot, gentleSwoop);
  }

  /** Optional plug-in hook for additional landmark collider providers (e.g. MontrealLandmarks30). */
  registerColliderProvider(provider: () => readonly BuildingCollider[]): () => void {
    this.extraColliderProviders.push(provider);
    return () => {
      const idx = this.extraColliderProviders.indexOf(provider);
      if (idx >= 0) this.extraColliderProviders.splice(idx, 1);
    };
  }

  /**
   * Enter the contextual Mount Royal Observatory "Downtown View" mode at the prime
   * front rail of Belvédère Kondiaronk facing Place Ville Marie & Downtown Montreal.
   */
  enterObservatoryDowntownView(): void {
    if (this.disposed) return;
    this.audio.unlock();
    this.stopRoadNavigation();
    if (!this.observatoryViewActive) {
      const st = this.physics.getState();
      this.observatoryReturnPose = {
        x: st.x,
        z: st.z,
        headingDeg: (st.headingRad * 180) / Math.PI,
        viewMode: this.cameraRig.getMode(),
        isCruising: st.isCruising,
      };
    }
    this.observatoryViewActive = true;
    this.physics.setCruising(false);
    this.cameraRig.setMode('stroll');
    this.strollManualActive = false;
    this.teleportEpoch++;
    void this.performJumpToSpot(
      {
        id: 'kondiaronk-downtown-view',
        nameEn: 'Belvédère Kondiaronk · Downtown View',
        nameFr: 'Belvédère Kondiaronk · Vue centre-ville',
        shortEn: 'Downtown View',
        shortFr: 'Vue centre-ville',
        // Parked cleanly inside open balustrade bay between pier #6 (center lamp) and pier #7 (lx=+4.0, lz=+27.0)
        x: -1432.8,
        z: 196.8,
        headingDeg: 102,
      },
      true,
    );
  }

  /** Exit Mount Royal Observatory "Downtown View" mode and restore the rider's bike view. */
  exitObservatoryDowntownView(): void {
    if (this.disposed || !this.observatoryViewActive) return;
    const saved = this.observatoryReturnPose;
    this.observatoryViewActive = false;
    this.observatoryReturnPose = null;
    this.strollManualActive = false;
    if (saved) {
      this.cameraRig.setMode(saved.viewMode === 'stroll' ? 'chase' : saved.viewMode);
      this.teleportEpoch++;
      void this.performJumpToSpot(
        {
          id: 'observatory-return',
          nameEn: 'Mount Royal',
          nameFr: 'Mont-Royal',
          shortEn: 'Mount Royal',
          shortFr: 'Mont-Royal',
          x: saved.x,
          z: saved.z,
          headingDeg: saved.headingDeg,
        },
        false,
      );
      if (saved.isCruising) this.physics.setCruising(true);
    } else {
      this.cameraRig.setMode('chase');
    }
    this.emitHudSnapshot();
  }

  /**
   * Plan and ride autonomously along real Montreal streets/bike lanes to `(x, z)`.
   * If outside loaded chunks (> 900 m), smoothly repositions to an approaching arterial
   * ~260 m away, streams those chunks, and auto-rides the final scenic streets.
   */
  rideToPlace(x: number, z: number, label: string): void {
    if (this.disposed) return;
    this.audio.unlock();
    this.observatoryViewActive = false;
    this.observatoryReturnPose = null;
    this.clearSelectedPlace();
    this.tourDwellSec = 0;
    const myEpoch = ++this.navEpoch;
    const state = this.physics.getState();
    const res = this.roadNav.planRoute(
      this.chunkStore.getLoadedRoads(),
      state.x,
      state.z,
      state.headingRad,
      x,
      z,
      label,
      this.terrain,
    );
    this.handleRoutePlanResult(res, myEpoch, false);
    this.emitHudSnapshot();
  }

  /** Start street-by-street Auto-Ride tour across Montreal's Hero Zones. */
  startAutoTour(): void {
    if (this.disposed) return;
    this.audio.unlock();
    this.observatoryViewActive = false;
    this.observatoryReturnPose = null;
    this.clearSelectedPlace();
    this.tourDwellSec = 0;
    const myEpoch = ++this.navEpoch;
    const state = this.physics.getState();
    const res = this.roadNav.startAutoTour(
      MONTREAL_SPOTS,
      this.chunkStore.getLoadedRoads(),
      state.x,
      state.z,
      state.headingRad,
      this.terrain,
    );
    if (res) {
      this.handleRoutePlanResult(res, myEpoch, true);
    }
    this.emitHudSnapshot();
  }

  /** Stop any active road navigation / auto-tour and remove the cyan route ribbon. */
  stopRoadNavigation(): void {
    this.navEpoch++;
    this.awaitingApproach = false;
    this.tourDwellSec = 0;
    this.lastWallLocked = false;
    if (!this.roadNav.isActive && !this.roadNav.isTourActive) return;
    this.roadNav.cancel();
    this.emitHudSnapshot();
  }

  private alignRiderStraightOnRouteStart(): void {
    const initHeadingDeg = this.roadNav.getInitialHeadingDeg();
    if (initHeadingDeg === null) return;
    const st = this.physics.getState();
    const curHeadingDeg = ((st.headingRad * 180) / Math.PI + 360) % 360;
    let diff = Math.abs(initHeadingDeg - curHeadingDeg) % 360;
    if (diff > 180) diff = 360 - diff;
    // Always start straight along the planned route when stationary/slow or when a U-turn (>70 deg) would occur
    if (st.speedMs < 1.2 || diff > 70) {
      this.physics.jumpTo(st.x, st.z, initHeadingDeg);
    }
  }

  private handleRoutePlanResult(
    res: RoadRoutePlanResult,
    epoch: number,
    keepTourState: boolean,
  ): void {
    if (res.status === 'ready') {
      this.awaitingApproach = false;
      this.physics.setCruising(false);
      this.alignRiderStraightOnRouteStart();
      return;
    }

    this.awaitingApproach = true;
    const b = this.manifest.bounds;
    const approachX = Math.max(b.minX + 120, Math.min(b.maxX - 120, res.approachX));
    const approachZ = Math.max(b.minZ + 120, Math.min(b.maxZ - 120, res.approachZ));
    this.teleportEpoch++;
    const streamPromise = this.performJumpToSpot(
      {
        id: 'nav-approach',
        nameEn: res.label,
        nameFr: res.label,
        shortEn: res.label,
        shortFr: res.label,
        x: approachX,
        z: approachZ,
        headingDeg: res.approachHeadingDeg,
      },
      true,
    );

    void streamPromise.then(() => {
      if (this.disposed || this.navEpoch !== epoch) return;
      this.awaitingApproach = false;
      const landing = this.resolveSafeStreetLanding(
        approachX,
        approachZ,
        res.approachHeadingDeg,
        true,
      );
      if (landing.snapped) {
        this.physics.jumpTo(landing.x, landing.z, landing.headingDeg);
      }
      const st = this.physics.getState();
      const follow = this.roadNav.planRoute(
        this.chunkStore.getLoadedRoads(),
        st.x,
        st.z,
        st.headingRad,
        res.targetX,
        res.targetZ,
        res.label,
        this.terrain,
        { keepTourState },
      );
      if (follow.status === 'ready') {
        this.physics.setCruising(false);
        this.alignRiderStraightOnRouteStart();
      }
      this.emitHudSnapshot();
    });
  }

  private performJumpToSpot(
    spot: NeighborhoodSpot,
    gentleSwoop: boolean,
    waitForLod2Boot = false,
  ): Promise<boolean> {
    const myEpoch = this.teleportEpoch;
    this.churchChimeTracker.onTeleport(performance.now());
    this.clearSelectedPlace();
    this.physics.jumpTo(spot.x, spot.z, spot.headingDeg);

    this.strollManualActive = false;
    this.lastWallLocked = false;
    this.syncPhysicsTouchInput();

    const state = this.physics.getState();
    const gy = this.sampleRiderGroundY(state.x, state.z);
    this.cameraRig.triggerIntro(state.x, state.z, state.headingRad, gy, gentleSwoop);
    this.quality.resetWarmup(6);
    this.updateSubsystemVisibility(state.x, state.z, performance.now(), true);

    const radius = this.cameraRig.getChunkRadius(this.isMobileDevice);
    this.lastChunkRadius = radius;
    this.lastChunkStreamPos = { x: state.x, z: state.z };
    this.lastLifeSyncPos = { x: 1e9, z: 1e9 };
    this.shadowForceDirty = true;

    const startStream = () => {
      // Guard against superseded jumps (e.g. ?spot= override firing while cold boot awaits LOD2 index)
      if (this.disposed || this.teleportEpoch !== myEpoch) return Promise.resolve(false);
      return this.chunkStore
        .streamAround(state.x, state.z, { immediate: true, radius, headingRad: state.headingRad })
        .then((mutated) => {
          if (!this.disposed && this.teleportEpoch === myEpoch) this.refreshStreetLife();
          return mutated;
        });
    };

    // Wait up to 200ms on cold boot for lod2/index.json so Downtown immediately swaps to real LOD2 buildings
    const streamPromise =
      waitForLod2Boot && !this.lod2.isLoaded
        ? Promise.race([
            this.lod2ReadyPromise,
            new Promise<void>((resolve) => setTimeout(resolve, 200)),
          ]).then(startStream)
        : startStream();

    this.refreshStreetLife();
    this.emitHudSnapshot();
    return streamPromise;
  }

  teleportToXZ(x: number, z: number, headingDeg?: number): void {
    if (this.disposed) return;
    this.audio.unlock();
    this.observatoryViewActive = false;
    this.observatoryReturnPose = null;
    this.stopRoadNavigation();
    this.physics.setCruising(false);
    this.churchChimeTracker.onTeleport(performance.now());

    const hasExplicitHeading = typeof headingDeg === 'number' && Number.isFinite(headingDeg);
    const fallbackHeadingDeg = hasExplicitHeading ? headingDeg : 30;
    const b = this.manifest.bounds;
    const clampedX = Math.max(b.minX + 120, Math.min(b.maxX - 120, x));
    const clampedZ = Math.max(b.minZ + 120, Math.min(b.maxZ - 120, z));
    const destKey = chunkKey(clampedX, clampedZ, this.manifest.chunkSize);
    const myEpoch = ++this.teleportEpoch;

    // Fast path: destination chunk is already loaded -> snap cleanly onto street immediately
    if (this.chunkStore.hasChunk(destKey)) {
      const landing = this.resolveSafeStreetLanding(
        clampedX,
        clampedZ,
        fallbackHeadingDeg,
        hasExplicitHeading,
      );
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
        headingDeg: fallbackHeadingDeg,
      },
      true,
    );

    void streamPromise.then(() => {
      if (this.disposed || this.teleportEpoch !== myEpoch) return;
      if (!this.chunkStore.hasChunk(destKey)) return;

      const landing = this.resolveSafeStreetLanding(
        clampedX,
        clampedZ,
        fallbackHeadingDeg,
        hasExplicitHeading,
      );
      if (!landing.snapped) return;

      this.physics.jumpTo(landing.x, landing.z, landing.headingDeg);
      const state = this.physics.getState();
      const gy = this.sampleRiderGroundY(state.x, state.z);
      const grade = this.sampleSurfaceGrade(state.x, state.z, state.headingRad);
      this.cameraRig.triggerIntro(state.x, state.z, state.headingRad, gy, true);
      this.bikeRig.root.position.set(state.x, gy + 0.14, state.z);
      this.bikeRig.root.rotation.set(Math.atan(grade) * 0.85, -state.headingRad, 0, 'YXZ');
      this.shadowForceDirty = true;
      this.refreshStreetLife();
      this.emitHudSnapshot();
    });
  }

  /**
   * Ensures teleporting onto a café, STM station, canal water, or building footprint lands
   * cleanly on the nearest unobstructed road segment within 64m (preserving explicit landmark
   * headings when provided, or aiming cleanly toward a free-clicked POI).
   */
  private resolveSafeStreetLanding(
    x: number,
    z: number,
    fallbackHeadingDeg: number,
    hasExplicitHeading = false,
  ): { x: number; z: number; headingDeg: number; snapped: boolean } {
    const colliders = this.getNearbySolidColliders(x, z, 68);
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

    const maxRoadSnapM = 64;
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

      // Preserve explicit landmark heading if passed; otherwise aim toward clicked POI or along road.
      let snapHeadingDeg = fallbackHeadingDeg;
      if (!hasExplicitHeading) {
        const toPoiD = Math.hypot(x - snapX, z - snapZ);
        if (toPoiD >= 6) {
          snapHeadingDeg = (Math.atan2(x - snapX, -(z - snapZ)) * 180) / Math.PI;
        } else {
          const rdx = chosen.seg.x2 - chosen.seg.x1;
          const rdz = chosen.seg.z2 - chosen.seg.z1;
          const rlen = Math.hypot(rdx, rdz);
          if (rlen >= 0.5) {
            const ux = rdx / rlen;
            const uz = rdz / rlen;
            const fallbackRad = (fallbackHeadingDeg * Math.PI) / 180;
            const dot = ux * Math.sin(fallbackRad) + uz * -Math.cos(fallbackRad);
            const sign = dot >= 0 ? 1 : -1;
            snapHeadingDeg = (Math.atan2(ux * sign, -(uz * sign)) * 180) / Math.PI;
          } else if (toPoiD >= 0.5) {
            snapHeadingDeg = (Math.atan2(x - snapX, -(z - snapZ)) * 180) / Math.PI;
          }
        }
      }

      return {
        x: clampX(snapX),
        z: clampZ(snapZ),
        headingDeg: snapHeadingDeg,
        snapped: true,
      };
    }

    // No road within 64m: still push cleanly outside any overlapping building/canal collider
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
    const hasTouchAction = Boolean(
      partial.pedal ||
        partial.brake ||
        (partial.steer !== undefined && Math.abs(partial.steer) > 0.01),
    );
    if (hasTouchAction) {
      this.audio.unlock();
      if (this.observatoryViewActive) {
        this.exitObservatoryDowntownView();
      }
      if (this.roadNav.isActive || this.roadNav.isTourActive) {
        this.stopRoadNavigation();
      }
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
      isBlueHour: this.atmosphere.isBlueHour,
      snowFactor: this.atmosphere.snowFactor,
      isRain: this.atmosphere.isRain,
      season: this.atmosphere.season,
    };
    this.materials.updateMood(moodPayload);
    updateSharedChunkMood(moodPayload);
    this.shops.updateMood(moodPayload.isNight, moodPayload.isGolden, moodPayload.isBlueHour);
    this.lod2.updateMood(moodPayload.isNight, moodPayload.isGolden, moodPayload.snowFactor);
    this.renderer.toneMappingExposure = moodPayload.isBlueHour
      ? 1.12
      : moodPayload.isNight
        ? 0.98
        : moodPayload.isGolden
          ? 1.02
          : moodPayload.isRain
            ? 1.02
            : 1.04;
    this.landmarks.setSnowFactor(this.atmosphere.snowFactor);
    if (this.bloomPass) {
      const bloomCfg = this.atmosphere.getBloomSettings();
      this.bloomPass.threshold = bloomCfg.threshold;
      this.bloomPass.strength = bloomCfg.strength;
      this.bloomPass.radius = bloomCfg.radius;
    }
    this.colorGradingPass?.updateMood(this.atmosphere.effectiveMood, 0, performance.now() * 0.001, false);
    this.syncHeroDistrictsSeason(this.atmosphere.season);
    this.shadowForceDirty = true;
  }

  setSeason(season: WorldSeason): void {
    if (this.disposed) return;
    this.atmosphere.setSeason(season);
    this.syncHeroDistrictsSeason(season);
    this.shadowForceDirty = true;
    this.emitHudSnapshot();
  }

  getSeason(): WorldSeason {
    return this.atmosphere.season;
  }

  selectPlaceById(id: string | null): PickedPlace | null {
    const place = this.picker.selectById(id);
    this.onSelectPlace?.(place);
    return place;
  }

  clearSelectedPlace(): void {
    this.picker.selectById(null);
    this.onSelectPlace?.(null);
  }

  peekInsideShop(place: PickedPlace): void {
    if (!place.isLookInsideShop) return;
    const rotY = place.shopRotY ?? 0;
    const outX = Math.sin(rotY);
    const outZ = Math.cos(rotY);
    // Position rider cleanly on the sidewalk facing straight through the glowing glass pane
    const standX = place.x + outX * 4.4;
    const standZ = place.z + outZ * 4.4;
    const faceDeg = (Math.atan2(-outX, outZ) * 180) / Math.PI;
    this.cameraRig.setMode('stroll');
    this.strollManualActive = false;
    this.physics.setCruising(false);
    this.teleportEpoch++;
    void this.performJumpToSpot(
      {
        id: place.id,
        nameEn: place.name,
        nameFr: place.nameFr,
        shortEn: place.name,
        shortFr: place.nameFr,
        x: standX,
        z: standZ,
        headingDeg: faceDeg,
      },
      true,
      true,
    );
  }

  getProjectedLandmarks(locale: Locale): ProjectedLandmarkLabel[] {
    const mode = this.cameraRig.getMode();
    if (mode !== 'orbit' && mode !== 'drone') return [];
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    return this.picker.projectLandmarkLabels(this.camera, w, h, locale, 8);
  }

  setViewMode(mode: BikeViewMode): BikeViewMode {
    this.audio.unlock();
    const validMode: BikeViewMode =
      mode === 'handlebars' ||
      mode === 'chase' ||
      mode === 'orbit' ||
      mode === 'drone' ||
      mode === 'stroll'
        ? mode
        : 'chase';
    if (validMode !== 'stroll' && this.observatoryViewActive) {
      this.observatoryViewActive = false;
      this.observatoryReturnPose = null;
    }
    this.cameraRig.setMode(validMode);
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
    this.audio.unlock();
    const next = this.cameraRig.cycleMode();
    this.keys.delete(' ');
    this.strollManualActive = false;
    this.syncPhysicsTouchInput();
    this.emitHudSnapshot();
    return next;
  }

  setVehicleMode(mode: VehicleMode): VehicleMode {
    if (this.disposed) return this.physics.getVehicleMode();
    this.audio.unlock();
    const prev = this.physics.getVehicleMode();
    const next = this.physics.setVehicleMode(mode);
    this.bikeRig.setVehicleMode(next);
    this.roadNav.setVehicleMode(next);
    this.audio.setVehicleMode(next);
    if (next !== prev) {
      this.audio.playToggleTick(next !== 'classic');
    }
    this.emitHudSnapshot();
    return next;
  }

  getVehicleMode(): VehicleMode {
    return this.physics.getVehicleMode();
  }

  toggleEbike(): boolean {
    const next: VehicleMode = this.physics.getVehicleMode() === 'ebike' ? 'classic' : 'ebike';
    this.setVehicleMode(next);
    return next === 'ebike';
  }

  toggleCruise(): boolean {
    this.audio.unlock();
    const isCruising = this.physics.toggleCruise();
    this.audio.playToggleTick(isCruising);
    this.emitHudSnapshot();
    return isCruising;
  }

  /** Legacy no-op retained for backward compatibility after Real Montréal mode removal. */
  setRealMontreal(_enabled: boolean, _silent = false): void {}

  /** Legacy no-op retained for backward compatibility after Real Montréal mode removal. */
  setRealMontrealMode(_enabled: boolean): void {}

  triggerHop(): void {
    this.audio.unlock();
    if (this.physics.triggerHop()) {
      (this.audio as unknown as { playHop?: () => void }).playHop?.();
      this.hopSfxPlayedForPendingHop = true;
      this.haptic(15);
    }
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
      this.showSpeechBubble(res.bubble, now, 4200);
      this.audio.speakGreeting({
        kind: cafe.kind === 1 ? 'pastry' : 'cafe',
        text: res.bubble.fr,
        priority: 'high',
        realMontreal: false,
        nowMs: now,
      });
      if (res.soundCues.includes('chime')) this.audio.playChime();
      if (res.unlockedNow) this.haptic([18, 40, 28]);
    } else {
      const bellBubble = this.soul.triggerBellBubble(now, state.x, state.z);
      this.showSpeechBubble(bellBubble, now, 4200);
      this.audio.speakGreeting({
        kind: 'greeting',
        text: bellBubble.fr,
        priority: 'high',
        realMontreal: false,
        nowMs: now,
      });
    }

    const sqCue = this.soul.triggerBellSquirrelChitter(now, state.x, state.z, state.headingRad);
    if (sqCue) {
      if (this.bellSquirrelTimer !== null) {
        clearTimeout(this.bellSquirrelTimer);
      }
      this.bellSquirrelTimer = setTimeout(() => {
        this.bellSquirrelTimer = null;
        if (this.disposed) return;
        this.audio.playSquirrelChitter({
          intensity: 0.9,
          pan: sqCue.pan,
          excited: true,
        });
      }, 150);
    }

    this.lastHudEmit = now;
    this.emitHudSnapshot();
  }

  setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  setInputPaused(paused: boolean): void {
    this.inputPaused = paused;
    this.audio.setVoicePaused(paused);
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

    const { capturePostcard: renderPostcard } = await import('./engine/PostcardRenderer');
    if (this.disposed) return null;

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
    if (this.bellSquirrelTimer !== null) {
      clearTimeout(this.bellSquirrelTimer);
      this.bellSquirrelTimer = null;
    }
    this.unbindEvents();
    if (typeof window !== 'undefined' && '__mtlQA' in window) {
      delete (window as unknown as Record<string, unknown>).__mtlQA;
    }

    this.chunkStore.dispose();
    this.lod2.dispose();
    this.skylineBackdrop.dispose();
    this.workerClient.dispose();
    this.atmosphere.dispose();
    this.cityProps.dispose();
    this.signals.dispose();
    this.roadNav.dispose();
    this.cameraRig.dispose();
    this.soul.dispose();
    this.npcBixis.dispose();
    this.landmarks.dispose();
    this.landmarks30.dispose();
    this.heroDistricts.dispose();
    this.oldPort.dispose();
    this.shops.dispose();
    this.birds.dispose();
    this.picker.dispose();
    this.streetFurniture.dispose();
    this.volumetricLights.dispose();
    this.planarReflections.dispose();
    setRoadPlanarReflection(null, 0, 1, 1, 0);
    this.bikeRig.dispose();

    this.scene.remove(
      this.groundMesh,
      this.waterMesh,
      this.skylineBackdrop.group,
      this.chunkStore.root,
      this.lod2.root,
      this.cityProps.metroGroup,
      this.cityProps.bixiGroup,
      this.cityProps.trafficGroup,
      this.signals.root,
      this.roadNav.routeGroup,
      this.soul.root,
      this.npcBixis.root,
      this.landmarks.root,
      this.landmarks30.group,
      this.heroDistricts.group,
      this.oldPort.group,
      this.shops.group,
      this.birds.group,
      this.picker.group,
      this.streetFurniture.root,
      this.volumetricLights.group,
      this.bikeRig.root,
    );

    this.groundMesh.geometry.dispose();
    this.groundMat.dispose();
    this.waterMesh.geometry.dispose();
    this.waterMat.dispose();
    this.materials.dispose();
    disposeSharedChunkAssets();
    this.disposePostProcessing();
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

  private sampleKondiaronkDeckY(x: number, z: number): number | null {
    const k = this.kondiaronkDeck;
    const dx = x - k.lookX;
    const dz = z - k.lookZ;
    // Fast AABB reject around the 82 m esplanade, 32 m semicircular overlook & NW access ramp
    if (dx * dx + dz * dz > 102 * 102) return null;
    const lx = dx * k.cosYaw - dz * k.sinYaw;
    const lz = dx * k.sinYaw + dz * k.cosYaw;
    const onSemicircle = lz >= 0 && lx * lx + lz * lz <= 32.3 * 32.3;
    const onEsplanade = lz <= 0 && lz >= -82.0 && Math.abs(lx) <= 27.3;
    const onFlare = lz <= 0 && lz >= -7.2 && Math.abs(lx) <= 32.5;
    if (onSemicircle || onEsplanade || onFlare) return k.surfaceY;

    // Gentle northwest access ramp (18m wide corridor off the esplanade edge sloping to Chemin Olmsted)
    if (lx > 27.3 && lx <= 47.3 && lz >= -44.0 && lz <= -24.0) {
      const t = (lx - 27.3) / 20.0;
      const s = t * t * (3 - 2 * t);
      const rawY = this.terrain.getHeight(x, z);
      return k.surfaceY + (rawY - k.surfaceY) * s;
    }
    return null;
  }

  private sampleRiderGroundY(x: number, z: number): number {
    const bridgeY = sampleLachineBridgeDeckY(x, z, this.terrain, this.lachineCanalStations);
    if (bridgeY !== null) return bridgeY;
    const rawY = this.terrain.getHeight(x, z);
    const kondiaronkY = this.sampleKondiaronkDeckY(x, z);
    if (kondiaronkY !== null) return Math.max(rawY, kondiaronkY);
    return sampleOldPortSurfaceY(x, z, rawY);
  }

  private sampleSurfaceGrade(x: number, z: number, headingRad: number): number {
    if (this.sampleKondiaronkDeckY(x, z) !== null) return 0;
    const bridgeY = sampleLachineBridgeDeckY(x, z, this.terrain, this.lachineCanalStations);
    if (bridgeY !== null) {
      const fwdX = Math.sin(headingRad);
      const fwdZ = -Math.cos(headingRad);
      const yAhead = this.sampleRiderGroundY(x + fwdX * 2.5, z + fwdZ * 2.5);
      const yBehind = this.sampleRiderGroundY(x - fwdX * 2.5, z - fwdZ * 2.5);
      return Math.max(-0.22, Math.min(0.22, (yAhead - yBehind) / 5.0));
    }
    return this.terrain.getForwardGrade(x, z, headingRad);
  }

  private getNearbySolidColliders(
    x: number,
    z: number,
    margin = 24,
  ): readonly BuildingCollider[] {
    const chunkCols = this.chunkStore.getNearbyBuildingColliders(x, z, margin);
    const oldPortCols = (
      this.oldPort as { getColliders?: () => readonly BuildingCollider[] }
    ).getColliders?.();
    const landmarkCols = (
      this.landmarks as { getColliders?: () => readonly BuildingCollider[] }
    ).getColliders?.();
    const colliderLists: Array<readonly BuildingCollider[]> = [this.heroDistricts.getColliders()];
    if (oldPortCols) colliderLists.push(oldPortCols);
    if (landmarkCols) colliderLists.push(landmarkCols);
    for (let i = 0; i < this.extraColliderProviders.length; i++) {
      colliderLists.push(this.extraColliderProviders[i]());
    }

    const b = LACHINE_CANAL_COLLIDERS_BOUNDS;
    const canalMargin = Math.max(40, margin);
    const nearCanal =
      x >= b.minX - canalMargin &&
      x <= b.maxX + canalMargin &&
      z >= b.minZ - canalMargin &&
      z <= b.maxZ + canalMargin;
    let out: BuildingCollider[] | null = null;
    for (let l = 0; l < colliderLists.length; l++) {
      const list = colliderLists[l];
      for (let i = 0; i < list.length; i++) {
        const c = list[i];
        if (
          x + margin >= c.minX &&
          x - margin <= c.maxX &&
          z + margin >= c.minZ &&
          z - margin <= c.maxZ
        ) {
          if (!out) out = [...chunkCols];
          out.push(c);
        }
      }
    }
    if (nearCanal) {
      for (let i = 0; i < this.lachineCanalColliders.length; i++) {
        const c = this.lachineCanalColliders[i];
        if (
          x + canalMargin >= c.minX &&
          x - canalMargin <= c.maxX &&
          z + canalMargin >= c.minZ &&
          z - canalMargin <= c.maxZ
        ) {
          if (!out) out = [...chunkCols];
          out.push(c);
        }
      }
    }
    return out ?? chunkCols;
  }

  private syncPhysicsTouchInput(): void {
    const mode = this.cameraRig.getMode();
    if (mode === 'drone' || (mode === 'stroll' && this.strollManualActive)) {
      this.physics.setTouchInput({ steer: 0, pedal: false, brake: false });
    } else {
      this.physics.setTouchInput(this.touchState);
    }
  }

  private async initPostProcessing(width: number, height: number): Promise<void> {
    if (this.isMobileDevice || this.disposed) return;
    try {
      const [
        { EffectComposer },
        { UnrealBloomPass },
        { SMAAPass },
        { OutputPass },
        { createColorGradingPass },
        n8aoMod,
      ] = await Promise.all([
        import('three/examples/jsm/postprocessing/EffectComposer.js'),
        import('three/examples/jsm/postprocessing/UnrealBloomPass.js'),
        import('three/examples/jsm/postprocessing/SMAAPass.js'),
        import('three/examples/jsm/postprocessing/OutputPass.js'),
        import('./engine/ColorGradingPass'),
        // @ts-expect-error n8ao ships ESM without bundled TypeScript declarations
        import('n8ao'),
      ]);
      if (this.disposed) return;

      const curW = Math.max(1, this.container.clientWidth || width);
      const curH = Math.max(1, this.container.clientHeight || height);
      const dpr = this.renderer.getPixelRatio();
      const composer = new EffectComposer(this.renderer);
      composer.setPixelRatio(dpr);
      composer.setSize(curW, curH);

      const { N8AOPass } = n8aoMod;
      const n8ao = new N8AOPass(
        this.scene,
        this.camera,
        Math.max(1, Math.round(curW * dpr)),
        Math.max(1, Math.round(curH * dpr)),
      ) as N8AOPassLike;
      n8ao.configuration.halfRes = true;
      n8ao.configuration.depthMips = false;
      n8ao.configuration.gammaCorrection = false;
      n8ao.autoDetectTransparency = false;
      n8ao.configuration.transparencyAware = false;
      n8ao.configuration.aoRadius = 2.1;
      n8ao.configuration.distanceFalloff = 0.72;
      n8ao.configuration.intensity = 2.6;
      n8ao.configuration.color = new THREE.Color(0x141d2b);
      n8ao.setQualityMode('Performance');
      n8ao.configuration.denoiseIterations = 1;
      composer.addPass(n8ao);

      const bloomCfg = this.atmosphere.getBloomSettings();
      const bloom = new UnrealBloomPass(
        new THREE.Vector2(curW, curH),
        bloomCfg.strength,
        bloomCfg.radius,
        bloomCfg.threshold,
      );
      composer.addPass(bloom);

      const smaa = new SMAAPass();
      composer.addPass(smaa);

      const output = new OutputPass();
      composer.addPass(output);

      // Cinematic finishing pass placed strictly AFTER OutputPass (zero double tone-mapping!)
      const colorGrading = createColorGradingPass();
      colorGrading.updateMood(this.atmosphere.effectiveMood, 0, performance.now() * 0.001, true);
      composer.addPass(colorGrading.pass);

      this.composer = composer;
      this.n8aoPass = n8ao;
      this.bloomPass = bloom;
      this.smaaPass = smaa;
      this.outputPass = output;
      this.colorGradingPass = colorGrading;
      this.applyQualityBudget(this.activeQualityBudget);
    } catch {
      this.disposePostProcessing();
    }
  }

  private updateSubsystemVisibility(
    focusX: number,
    focusZ: number,
    now: number,
    force = false,
  ): void {
    const moved = Math.hypot(focusX - this.lastVisibilityPos.x, focusZ - this.lastVisibilityPos.z);
    if (!force && moved <= 5 && now - this.lastVisibilityAt < 150) return;
    this.lastVisibilityAt = now;
    this.lastVisibilityPos.x = focusX;
    this.lastVisibilityPos.z = focusZ;

    (this.shops as VisibilityCullable).updateVisibility?.(focusX, focusZ);
    (this.heroDistricts as VisibilityCullable).updateVisibility?.(focusX, focusZ);
    (this.oldPort as VisibilityCullable).updateVisibility?.(focusX, focusZ);
    (this.landmarks as VisibilityCullable).updateVisibility?.(focusX, focusZ);
    this.landmarks30.updateVisibility(focusX, focusZ);
    (this.cityProps as VisibilityCullable).updateVisibility?.(focusX, focusZ);
  }

  private syncHeroDistrictsSeason(season: WorldSeason): void {
    if (this.lastHeroSeason === season) return;
    this.lastHeroSeason = season;
    (this.heroDistricts as SeasonAware).setSeason?.(season);
  }

  private showSpeechBubble(bubble: FrenchBubble, now: number, durationMs = 4200): void {
    this.activeBubble = bubble;
    this.activeBubbleUntil = now + durationMs;
  }

  private getActiveSpeechBubble(now: number): FrenchBubble | null {
    if (this.activeBubble && now > this.activeBubbleUntil) {
      this.activeBubble = null;
      this.activeBubbleUntil = 0;
    }
    return this.activeBubble;
  }

  private disposePostProcessing(): void {
    this.postProcessingActive = false;
    if (this.n8aoPass) {
      this.n8aoPass.beautyRenderTarget?.depthTexture?.dispose();
      this.n8aoPass.beautyRenderTarget?.dispose();
      this.n8aoPass.writeTargetInternal?.dispose();
      this.n8aoPass.readTargetInternal?.dispose();
      this.n8aoPass.accumulationRenderTarget?.dispose();
      this.n8aoPass.depthDownsampleTarget?.dispose();
      this.n8aoPass.depthMipAtlas?.releaseTarget?.();
      this.n8aoPass.bluenoise?.dispose();
      this.n8aoPass = null;
    }
    this.bloomPass?.dispose();
    this.bloomPass = null;
    this.smaaPass?.dispose();
    this.smaaPass = null;
    this.outputPass?.dispose();
    this.outputPass = null;
    this.colorGradingPass?.dispose();
    this.colorGradingPass = null;
    this.composer?.dispose();
    this.composer = null;
  }

  private applyQualityBudget(budget: Readonly<QualityBudget>): void {
    this.activeQualityBudget = budget;
    this.renderer.setPixelRatio(budget.maxDpr);
    this.renderer.shadowMap.enabled = budget.shadowsEnabled;
    this.atmosphere.setShadowEnabled(budget.shadowsEnabled);
    this.atmosphere.setShadowMapSize(budget.shadowMapSize);
    this.atmosphere.setShadowFrustum(budget.shadowFrustumD);
    this.atmosphere.sunLight.shadow.camera.far = budget.shadowFar;
    this.atmosphere.sunLight.shadow.camera.updateProjectionMatrix();
    this.chunkStore.setUnloadDist(budget.unloadDist);
    if (budget.shadowsEnabled) this.shadowForceDirty = true;

    this.postProcessingActive = Boolean(budget.postProcessing && this.composer);
    if (this.postProcessingActive && this.composer) {
      this.composer.setPixelRatio(budget.maxDpr);
    }
    if (this.n8aoPass) this.n8aoPass.enabled = budget.aoEnabled;
    if (this.bloomPass) this.bloomPass.enabled = budget.bloomEnabled;
    if (this.smaaPass) this.smaaPass.enabled = budget.smaaEnabled;
    if (this.colorGradingPass) this.colorGradingPass.enabled = this.postProcessingActive;
    this.planarReflections.setEnabled(budget.planarReflectionsEnabled);
    this.volumetricLights.setFullQuality(budget.volumetricFullEnabled);
    if (!budget.planarReflectionsEnabled) {
      setRoadPlanarReflection(null, 0, 1, 1, 0);
    }
  }

  private syncBusStopsToTraffic(): void {
    this.cityProps.setBusStops(this.streetFurniture.getBusStops());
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
    this.signals.sync(allRoads, focus.x, focus.z);
    this.soul.syncPedestrians(allRoads, focus.x, focus.z);
    this.npcBixis.sync(allRoads, focus.x, focus.z);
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
    window.addEventListener('mtl-road-nav', this.handleRoadNavEvent);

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
    window.removeEventListener('mtl-road-nav', this.handleRoadNavEvent);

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
    this.composer?.setSize(w, h);
  };

  private readonly handleBlur = () => {
    this.keys.clear();
    if (this.activePointerId !== null) {
      this.activePointerId = null;
      this.cameraRig.onDragEnd(performance.now(), false);
    }
  };

  private readonly handleRoadNavEvent = (e: Event) => {
    if (this.disposed) return;
    const detail = (
      e as CustomEvent<
        | { action: 'ride'; x: number; z: number; label: string }
        | { action: 'tour' }
        | { action: 'stop' }
      >
    ).detail;
    if (!detail) return;
    if (detail.action === 'ride') this.rideToPlace(detail.x, detail.z, detail.label);
    else if (detail.action === 'tour') this.startAutoTour();
    else if (detail.action === 'stop') this.stopRoadNavigation();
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

    // Global HUD shortcuts owned by App.tsx never linger in movement key state (R remains unbound)
    if (k === 'r' || k === 'g' || k === 'e' || k === 'p' || k === 'm') return;

    if (RIDE_MOVE_KEYS.has(k)) {
      if (this.observatoryViewActive) {
        this.exitObservatoryDowntownView();
        e.preventDefault();
        return;
      }
      if (this.roadNav.isActive || this.roadNav.isTourActive) {
        this.stopRoadNavigation();
      }
      if (
        shouldCancelCruiseOnKey(k, this.cameraRig.getMode()) &&
        this.physics.getState().isCruising
      ) {
        this.physics.setCruising(false);
        this.emitHudSnapshot();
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
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
    this.cameraRig.onDragStart(this.eventTimestampMs(e));
  };

  private readonly handlePointerMove = (e: PointerEvent) => {
    if (this.disposed) return;

    // Hover raycast when not dragging (gated to orbit/drone/stroll or stopped bike)
    if (this.activePointerId === null) {
      if (e.pointerType !== 'mouse' || this.inputPaused) return;
      const mode = this.cameraRig.getMode();
      const speedKmh = this.physics.getState().speedMs * 3.6;
      const allowHover = mode === 'orbit' || mode === 'drone' || mode === 'stroll' || speedKmh < 1;
      if (!allowHover) {
        if (this.lastHoverActive) {
          this.lastHoverActive = false;
          this.renderer.domElement.style.cursor = 'grab';
          this.onHoverChange?.(null);
        }
        return;
      }
      const now = performance.now();
      if (now - this.lastHoverAt < 35) return;
      this.lastHoverAt = now;
      const rect = this.renderer.domElement.getBoundingClientRect();
      const hover = this.picker.hoverAtClientPoint(e.clientX, e.clientY, rect, this.camera);
      this.lastHoverActive = hover !== null;
      this.renderer.domElement.style.cursor = hover ? 'pointer' : 'grab';
      this.onHoverChange?.(hover);
      return;
    }

    if (e.pointerId !== this.activePointerId) return;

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
    if (e.type !== 'pointercancel') {
      const moved = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (moved < 6) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const picked = this.picker.pickAtClientPoint(e.clientX, e.clientY, rect, this.camera);
        if (picked) {
          this.onSelectPlace?.(picked);
        }
      }
    }
  };

  private readonly handleWheel = (e: WheelEvent) => {
    if (this.disposed || this.inputPaused) return;
    const mode = this.cameraRig.getMode();
    if (mode !== 'orbit' && mode !== 'drone') return;

    e.preventDefault();
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY;
    this.cameraRig.onZoomDelta(dy);
  };

  private shouldNavYield(x: number, z: number, fwdX: number, fwdZ: number): boolean {
    if (this.signals.isRedOrStop(x, z, fwdX, fwdZ) === 'red') return true;
    const peds = this.soul.getCrossingPedestrians();
    for (let i = 0; i < peds.length; i++) {
      const p = peds[i];
      const dx = p.x - x;
      const dz = p.z - z;
      const f = dx * fwdX + dz * fwdZ;
      const lat = Math.abs(dz * fwdX - dx * fwdZ);
      if (f > 0.5 && f < 9.5 && lat < 2.4) return true;
    }
    return false;
  }

  private emitHudSnapshot(): void {
    const state = this.physics.getState();
    const focus = this.cameraRig.getFocusXZ(state.x, state.z);
    const elev = this.sampleRiderGroundY(state.x, state.z);
    const grade = this.sampleSurfaceGrade(state.x, state.z, state.headingRad);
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

    const nearObservatory =
      Math.hypot(state.x - this.kondiaronkDeck.lookX, state.z - this.kondiaronkDeck.lookZ) <= 260;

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
      vehicleMode: state.vehicleMode,
      isCruising: state.isCruising,
      viewMode: this.cameraRig.getMode(),
      loadedChunks: this.chunkStore.loadedCount,
      nearbyBixi,
      nearbyMetro,
      speechBubble: this.getActiveSpeechBubble(performance.now()),
      driftPhaseEn: this.atmosphere.driftPhaseEn,
      driftPhaseFr: this.atmosphere.driftPhaseFr,
      season: this.atmosphere.season,
      unlockedMoments: this.tour.getUnlockedMoments(),
      wayfinder: this.lastWayfinder,
      activeRoute: this.roadNav.getActiveInfo(),
      qualityTier: this.quality.getTier(),
      isSnowing: this.atmosphere.precipKind === 'snow',
      effectiveWeatherEn: this.atmosphere.effectiveWeatherEn,
      effectiveWeatherFr: this.atmosphere.effectiveWeatherFr,
      cameraAltitudeM: Math.round(this.cameraRig.getAltitudeM()),
      cameraTargetXZ: { x: focus.x, z: focus.z },
      nearObservatory,
      observatoryViewActive: this.observatoryViewActive,
    } as RideHudSnapshot);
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
    const drainedChunks = this.chunkStore.drainReadyQueue(rawFrameMs, preFocus.x, preFocus.z);
    if (drainedChunks > 0 || this.streetLifeNeedsSync) {
      this.streetLifeNeedsSync = false;
      this.refreshStreetLife();
    }

    // 2. Step traffic BEFORE RidePhysics so vehicle OBBs are same-frame fresh
    const mode = this.cameraRig.getMode();
    const wPressed = this.keys.has('w') || this.keys.has('arrowup');
    const sPressed = this.keys.has('s') || this.keys.has('arrowdown');
    const aPressed = this.keys.has('a') || this.keys.has('arrowleft');
    const dPressed = this.keys.has('d') || this.keys.has('arrowright');
    const shiftPressed = this.keys.has('shift');

    const inDrone = mode === 'drone';
    const inStroll = mode === 'stroll';
    const strollDetachTrigger = preState.isCruising
      ? sPressed || this.touchState.brake
      : wPressed ||
        sPressed ||
        aPressed ||
        dPressed ||
        this.touchState.pedal ||
        this.touchState.brake ||
        Math.abs(this.touchState.steer) > 0.05;

    if (inStroll && !this.strollManualActive && strollDetachTrigger) {
      this.strollManualActive = true;
      if (preState.isCruising) this.physics.setCruising(false);
      this.syncPhysicsTouchInput();
    }

    this.signals.update(dt);
    this.cityProps.stepTraffic(
      dt,
      preState.x,
      preState.z,
      {
        snowFactor: this.atmosphere.snowFactor,
        isSnowing: this.atmosphere.precipKind === 'snow',
        isNight: this.atmosphere.isNight,
      },
      this.signalQuery,
    );

    const wasCruising = this.physics.getState().isCruising;
    const bikeControl = !inDrone && !(inStroll && this.strollManualActive);
    const grade = this.sampleSurfaceGrade(preState.x, preState.z, preState.headingRad);
    const vehicles = this.cityProps.getVehicleColliders();

    let navAccel: boolean | undefined;
    let navBrake: boolean | undefined;
    let navManualSteer: number | undefined;
    let navArrived = false;

    if (bikeControl && this.roadNav.isActive) {
      const navState = { ...preState, wallLocked: this.lastWallLocked };
      const navRes = this.roadNav.step(
        dt,
        navState,
        vehicles,
        (x, z, fx, fz) => this.shouldNavYield(x, z, fx, fz),
      );
      navAccel = navRes.accel;
      navBrake = navRes.brake;
      // RoadNavigator steer is +1 = right; RidePhysics manualSteer is +1 = left
      navManualSteer = -navRes.steer;
      navArrived = navRes.arrived;
    } else if (bikeControl && this.roadNav.isTourActive && !this.roadNav.isActive && !this.awaitingApproach) {
      this.tourDwellSec += dt;
      if (this.tourDwellSec >= 1.6) {
        this.tourDwellSec = 0;
        const myEpoch = ++this.navEpoch;
        const nextTour = this.roadNav.advanceTour(
          this.chunkStore.getLoadedRoads(),
          preState.x,
          preState.z,
          preState.headingRad,
          this.terrain,
        );
        if (nextTour) this.handleRoutePlanResult(nextTour, myEpoch, true);
      }
    }

    if (!this.roadNav.isActive && this.roadNav.routeGroup.visible) {
      this.roadNav.routeGroup.visible = false;
    }

    const stepRes = this.physics.step({
      dt,
      grade,
      accel: navAccel !== undefined ? navAccel : bikeControl && wPressed,
      brake: navBrake !== undefined ? navBrake : bikeControl && sPressed,
      left: navManualSteer !== undefined ? false : bikeControl && aPressed,
      right: navManualSteer !== undefined ? false : bikeControl && dPressed,
      manualSteer: navManualSteer,
      sprint: navManualSteer !== undefined ? false : bikeControl && shiftPressed,
      bounds: this.manifest.bounds,
      roadsInChunk: this.chunkStore.getNearbyRoads(preState.x, preState.z),
      buildings: this.getNearbySolidColliders(preState.x, preState.z),
      vehicles,
    });

    this.lastWallLocked = Boolean(stepRes.wallLocked);
    if ((stepRes as { justHopped?: boolean }).justHopped) {
      if (!this.hopSfxPlayedForPendingHop) {
        (this.audio as unknown as { playHop?: () => void }).playHop?.();
      }
      this.hopSfxPlayedForPendingHop = false;
    } else {
      this.hopSfxPlayedForPendingHop = false;
    }

    const postState = this.physics.getState();
    let immediateHudFlush = wasCruising !== postState.isCruising || navArrived;

    if (stepRes.wallImpact > 0) {
      this.audio.playBump(stepRes.wallImpact);
      this.cameraRig.triggerWallThud(stepRes.wallImpact, now);
      this.haptic([22, 16]);
    }

    if (stepRes.hitVehicle && now - this.lastHornAt > 2400) {
      this.lastHornAt = now;
      this.audio.playBump(Math.max(0.35, Math.min(1, stepRes.impactSpeed / 5.5)));
      this.haptic(14);
      immediateHudFlush = true;
    }

    // 3. Step 5-mode CameraRig & BixiBikeRig (including arched Lachine Canal footbridges & Old Port quays)
    const riderGroundY = this.sampleRiderGroundY(postState.x, postState.z);
    const postGrade = this.sampleSurfaceGrade(postState.x, postState.z, postState.headingRad);
    const onCobbles = isOldMontrealCobbles(stepRes.x, stepRes.z) && stepRes.speedMs > 2.2;
    this.bikeRig.setRiderVisible(mode === 'chase' || mode === 'orbit' || mode === 'drone');
    const freeFwd = (wPressed || this.touchState.pedal ? 1 : 0) - (sPressed || this.touchState.brake ? 1 : 0);
    const freeRight = (dPressed ? 1 : 0) - (aPressed ? 1 : 0) + this.touchState.steer;

    const droneMove = inDrone
      ? {
          forward: freeFwd,
          right: freeRight,
          up: (this.keys.has(' ') ? 1 : 0) - (this.keys.has('q') || this.keys.has('f') ? 1 : 0),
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
      grade: postGrade,
      hopY: stepRes.hopY,
      potholeJolt: 0,
      onCobbles,
      sampleTerrain: this.sampleSurfaceBound,
      nearbyBuildings: this.getNearbySolidColliders(focusCol.x, focusCol.z),
      nearbyVehicles: vehicles,
      worldBounds: this.manifest.bounds,
      droneMove,
      strollMove,
    });

    this.bikeRig.root.visible = this.observatoryViewActive ? false : camPose.bikeVisible;
    if (this.observatoryViewActive) {
      // Elevate eye cleanly above the 1.05m Kondiaronk balustrade for unobstructed downtown panorama
      this.camera.position.y += 0.52;
      this.camera.updateMatrixWorld();
    }
    this.bikeRig.root.position.set(stepRes.x, riderGroundY + 0.14, stepRes.z);
    this.bikeRig.root.rotation.set(Math.atan(postGrade) * 0.85, -stepRes.headingRad, 0, 'YXZ');
    this.bikeRig.update({
      dt,
      speedMs: stepRes.speedMs,
      steerAngle: stepRes.steerAngle,
      hopY: stepRes.hopY,
      pedaling: stepRes.pedaling,
      braking: stepRes.braking,
    });

    // 4. Step AtmosphereSystem & sync shared chunk mood and landmarks snow
    const focusXZ = camPose.focusXZ;
    const altitudeM = camPose.altitudeM;
    const altBoost = altitudeM > 15 ? Math.min(180, altitudeM * (this.isMobileDevice ? 0.8 : 1.2)) : 0;
    this.atmosphere.setShadowFrustum(
      Math.min(this.activeQualityBudget.shadowFrustumD + altBoost, this.cameraRig.getShadowHalfExtent(this.isMobileDevice)),
    );

    const focusElevM = this.terrain.getHeight(focusXZ.x, focusXZ.z);
    const lookDx = camPose.lookAt.x - camPose.position.x;
    const lookDz = camPose.lookAt.z - camPose.position.z;
    const lookLen = Math.hypot(lookDx, lookDz);
    const lookFwdX = lookLen > 1e-3 ? lookDx / lookLen : Math.sin(stepRes.headingRad);
    const lookFwdZ = lookLen > 1e-3 ? lookDz / lookLen : -Math.cos(stepRes.headingRad);
    const atmo = this.atmosphere.step(
      dt,
      focusXZ.x,
      focusElevM,
      focusXZ.z,
      now,
      this.camera.position,
      this.motionPolicy.reducedMotion,
      this.motionPolicy.enableWeatherParticles ? this.activeQualityBudget.particleRatio : 0,
      lookFwdX,
      lookFwdZ,
      altitudeM,
    );

    updateSharedChunkMood({
      isNight: atmo.isNight,
      isGolden: atmo.isGolden,
      snowFactor: atmo.snowFactor,
      isRain: atmo.isRain,
      season: atmo.season,
    });
    this.shops.updateMood(atmo.isNight, atmo.isGolden, atmo.isBlueHour);
    this.lod2.updateMood(atmo.isNight, atmo.isGolden, atmo.snowFactor);
    const targetExposure = atmo.isBlueHour
      ? 1.12
      : atmo.isNight
        ? 0.98
        : atmo.isGolden
          ? 1.02
          : atmo.isRain
            ? 1.02
            : 1.04;
    this.renderer.toneMappingExposure +=
      (targetExposure - this.renderer.toneMappingExposure) * Math.min(1, dt * 1.6);
    this.landmarks.setSnowFactor(atmo.snowFactor);
    this.syncHeroDistrictsSeason(atmo.season);
    this.updateSubsystemVisibility(focusXZ.x, focusXZ.z, now);
    this.skylineBackdrop.update(atmo.twilight, this.atmosphere.sunDirection);
    this.landmarks.update(dt, atmo.twilight);
    this.landmarks30.update(now * 0.001, atmo.twilight);
    this.heroDistricts.update(this.motionPolicy.reducedMotion ? 0 : dt, atmo.twilight);
    this.oldPort.update(this.motionPolicy.reducedMotion ? 0 : dt, atmo.twilight);
    this.birds.update(dt, postState.x, postState.z, this.motionPolicy.reducedMotion);
    this.npcBixis.update({
      dt: this.motionPolicy.reducedMotion ? 0 : dt,
      now,
      riderX: postState.x,
      riderZ: postState.z,
      roads: this.chunkStore.getLoadedRoads(),
    });
    if (!this.motionPolicy.reducedMotion) {
      this.updateWaterTime(now * 0.001);
    }

    const effectiveMood = this.atmosphere.effectiveMood;
    this.volumetricLights.update({
      dt,
      timeSec: now * 0.001,
      mood: effectiveMood,
      twilight: atmo.twilight,
      riderX: postState.x,
      riderY: riderGroundY,
      riderZ: postState.z,
      riderHeadingRad: postState.headingRad,
      riderGrade: postGrade,
      camera: this.camera,
      sunDirection: this.atmosphere.sunDirection,
      roads: this.chunkStore.getLoadedRoads(),
      sampleHeight: this.sampleSurfaceBound,
      reducedMotion: this.motionPolicy.reducedMotion,
      fullQuality: this.activeQualityBudget.volumetricFullEnabled,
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

    // 6. TourController, Wayfinder, MontrealSoul polite greetings, Haptics & Spatial Soundscape
    const riderNearbyCafe = this.chunkStore.findNearbyCafe(stepRes.x, stepRes.z, 38);
    const focusNearbyCafe =
      focusXZ.x === stepRes.x && focusXZ.z === stepRes.z
        ? riderNearbyCafe
        : this.chunkStore.findNearbyCafe(focusXZ.x, focusXZ.z, 38);

    const tourRes = this.tour.evaluateStep({
      now,
      riderX: stepRes.x,
      riderZ: stepRes.z,
      headingRad: stepRes.headingRad,
      elevM: riderGroundY,
      speedKmh: stepRes.speedKmh,
      isSnowing: atmo.isSnowing,
      nearMural: this.soul.isNearMural(stepRes.x, stepRes.z),
      potholeResult: 'none',
      nearMissKind: stepRes.nearMissKind,
      nearbyCafe: riderNearbyCafe && riderNearbyCafe.distanceM < 18 ? riderNearbyCafe : null,
      realMontreal: false,
      nearSquirrel: this.soul.isNearSquirrel(postState.x, postState.z, 22),
    });

    this.lastWayfinder = tourRes.wayfinder;
    for (let i = 0; i < tourRes.soundCues.length; i++) {
      const cue = tourRes.soundCues[i];
      if (cue === 'whoosh') {
        this.audio.playWhoosh();
        this.haptic(20);
      } else if (cue === 'chime') {
        this.audio.playChime();
        this.haptic([16, 36, 24]);
      }
    }

    // Camera-aware spatial listener pose for squirrels, church chimes, birdsong & ambient zones
    const camFwdX = camPose.lookAt.x - camPose.position.x;
    const camFwdZ = camPose.lookAt.z - camPose.position.z;
    const camFwdLen = Math.hypot(camFwdX, camFwdZ);
    const listenerHeadingRad =
      camFwdLen > 1e-3 ? Math.atan2(camFwdX, -camFwdZ) : stepRes.headingRad;
    const cameraRightX =
      camFwdLen > 1e-3 ? -camFwdZ / camFwdLen : Math.cos(listenerHeadingRad);
    const cameraRightZ =
      camFwdLen > 1e-3 ? camFwdX / camFwdLen : Math.sin(listenerHeadingRad);

    const soulBubble = this.soul.step({
      dt,
      now,
      riderX: stepRes.x,
      riderZ: stepRes.z,
      speedKmh: stepRes.speedKmh,
      gradePct: Math.round(postGrade * 100),
      isSnowing: atmo.isSnowing,
      isRaining: atmo.isRain,
      isNight: atmo.isNight,
      bellJustRung: false,
      listenerX: focusXZ.x,
      listenerZ: focusXZ.z,
      listenerHeadingRad,
      listenerAltitudeM: altitudeM,
      crosswalks: this.signals.getCrosswalks(),
      isWalkGreen: (x, z, dirX, dirZ) => this.signals.isWalkGreen(x, z, dirX, dirZ),
      onSquirrelChitter: (cue) => {
        const intensity = Math.max(0.28, Math.min(1, 1 - (cue.distM - 5) / 13));
        this.audio.playSquirrelChitter({
          intensity,
          pan: cue.pan,
          excited: cue.excited,
        });
      },
    });

    if (soulBubble) {
      this.showSpeechBubble(soulBubble, now, 4200);
      immediateHudFlush = true;
      this.audio.speakGreeting({
        kind: 'greeting',
        text: soulBubble.fr,
        priority: 'normal',
        realMontreal: false,
        nowMs: now,
      });
    } else if (this.activeBubble && now > this.activeBubbleUntil) {
      this.activeBubble = null;
      this.activeBubbleUntil = 0;
      immediateHudFlush = true;
    }

    const ambientZones = evaluateAmbientZones(focusXZ.x, focusXZ.z, {
      elevM: focusElevM,
      cameraRightX,
      cameraRightZ,
    });

    const chime = this.churchChimeTracker.evaluate({
      nowMs: now,
      x: focusXZ.x,
      z: focusXZ.z,
      cameraRightX,
      cameraRightZ,
      altitudeM,
      audioReady: this.audio.isRunning(),
    });
    if (chime) {
      this.audio.playChurchChime(chime);
    }

    const precipIntensity = atmo.isRain
      ? Math.max(0.35, Math.min(1, (this.lastWeather?.rainMm ?? 2.2) / 4))
      : atmo.isSnowing
        ? Math.max(
            0.25,
            Math.min(1, Math.max(atmo.snowFactor, (this.lastWeather?.snowfallCm ?? 0) / 1.5)),
          )
        : 0;

    this.audio.updateAmbience({
      speedKmh: stepRes.speedKmh,
      vehicleMode: postState.vehicleMode,
      onCobbles,
      isSnowing: atmo.isSnowing,
      isRaining: atmo.isRain,
      isGolden: atmo.isGolden,
      twilight: atmo.twilight,
      precip: atmo.precipKind,
      precipIntensity,
      snowFactor: atmo.snowFactor,
      windSpeedKmh: this.lastWeather?.windSpeedKmh,
      braking: stepRes.braking,
      nearCafeDistM: focusNearbyCafe?.distanceM,
      isNight: atmo.isNight,
      parkWeight: ambientZones.parkWeight,
      canalDistM: ambientZones.canalDistM,
      nightlifeProximity: ambientZones.nightlifeProximity,
      cameraAltitudeM: altitudeM,
    });

    // 7. Throttled shadow update (lockstep with sun shadow camera), WebGL render, AdaptiveQuality & HUD emission
    if (
      this.activeQualityBudget.shadowsEnabled &&
      (this.shadowForceDirty || now - this.lastShadowUpdateAt >= this.activeQualityBudget.shadowIntervalMs)
    ) {
      this.shadowForceDirty = false;
      this.lastShadowUpdateAt = now;
      this.atmosphere.syncShadowCamera();
      this.renderer.shadowMap.needsUpdate = true;
    }

    this.renderer.info.autoReset = false;
    this.renderer.info.reset();

    if (this.activeQualityBudget.planarReflectionsEnabled) {
      const planarStats = this.planarReflections.updateAndRender({
        renderer: this.renderer,
        scene: this.scene,
        camera: this.camera,
        riderX: postState.x,
        riderZ: postState.z,
        riderGroundY,
        sampleHeight: this.sampleSurfaceBound,
        mood: effectiveMood,
        alwaysHide: this.planarAlwaysHide,
        chunksRoot: this.chunkStore.root,
        excludeMaterials: getActiveRoadPlanarMaterials(),
        timeSec: now * 0.001,
      });
      setRoadPlanarReflection(
        planarStats.didRender ? this.planarReflections.texture : null,
        planarStats.didRender ? planarStats.strength : 0,
        this.planarReflections.drawingWidth,
        this.planarReflections.drawingHeight,
        now * 0.001,
      );
    } else {
      setRoadPlanarReflection(null, 0, 1, 1, 0);
    }

    if (this.postProcessingActive && this.composer) {
      if (this.bloomPass) {
        const bloomCfg = this.atmosphere.getBloomSettings();
        this.bloomPass.threshold = bloomCfg.threshold;
        this.bloomPass.strength = bloomCfg.strength;
        this.bloomPass.radius = bloomCfg.radius;
      }
      if (this.colorGradingPass && this.colorGradingPass.enabled) {
        this.colorGradingPass.updateMood(effectiveMood, dt, now * 0.001);
      }
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
    this.renderer.info.autoReset = true;

    if (hasLandmarkFrameSink()) {
      const mode = this.cameraRig.getMode();
      if (mode === 'orbit' || mode === 'drone') {
        const projected = this.getProjectedLandmarks(getLandmarkLocale());
        this.lastLandmarkCount = projected.length;
        emitLandmarkFrame(projected);
      } else if (this.lastLandmarkCount > 0) {
        this.lastLandmarkCount = 0;
        emitLandmarkFrame([]);
      }
    }

    const isChunkStreaming = drainedChunks > 0 || this.chunkStore.pendingCount > 0;
    const nextBudget = this.quality.recordFrame(rawFrameMs, now, { streaming: isChunkStreaming });
    if (rawFrameMs > 0) {
      const instFps = 1000 / rawFrameMs;
      this.qaFps = this.qaFps > 0 ? this.qaFps * 0.9 + instFps * 0.1 : instFps;
    }
    if (nextBudget) {
      this.applyQualityBudget(nextBudget);
      this.quality.noteStreamingSpike(2);
    }

    if (immediateHudFlush || now - this.lastHudEmit >= 180) {
      this.lastHudEmit = now;
      this.emitHudSnapshot();
    }
  };
}
