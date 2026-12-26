/**
 * Pure, DOM-free and Three.js-free spatial soundscape evaluator for Montreal.
 *
 * Computes park greenspace weight, exact distance to the 16-point Lachine Canal edge,
 * nightlife corridor proximity (Quartier des Spectacles, Boulevard Saint-Laurent, Rue Crescent),
 * stereo pan relative to listener heading or camera right vector, and cathedral chime triggers
 * with hysteresis and cooldowns.
 */

export type MontrealChurchId =
  | 'notre-dame'
  | 'mary-queen'
  | 'christ-church'
  | 'st-patricks'
  | 'saint-jean-baptiste';

export type NightlifeHubId = 'qds' | 'saint-laurent' | 'crescent';

export interface NightlifeCorridorDef {
  id: NightlifeHubId;
  name: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  radiusM: number;
  /** Optional additional street segments belonging to the same nightlife hub. */
  extraSegments?: ReadonlyArray<readonly [number, number, number, number]>;
}

export interface MontrealChurchDef {
  id: MontrealChurchId;
  name: string;
  x: number;
  z: number;
  /** Trigger entry radius in meters (>= street setback). */
  radiusM: number;
  /** Hysteresis exit radius in meters to avoid re-triggering while circling. */
  exitRadiusM: number;
  /** Fundamental bronze cathedral bell frequency (Hz). */
  baseFreqHz: number;
}

export interface NearestChurchInfo {
  id: MontrealChurchId;
  name: string;
  distM: number;
  pan: number;
  pitchHz: number;
  withinTriggerRadius: boolean;
}

export interface EvaluateAmbientZonesOptions {
  /** Terrain elevation at (x, z) in meters (used for elevated Mount Royal slopes). Default: 25 */
  elevM?: number;
  /** Listener heading in radians (0 = North/-Z, +PI/2 = East/+X). Default: 0 */
  headingRad?: number;
  /** Optional camera world-space right vector X component (overrides headingRad when paired with cameraRightZ). */
  cameraRightX?: number;
  /** Optional camera world-space right vector Z component (overrides headingRad when paired with cameraRightX). */
  cameraRightZ?: number;
}

export interface AmbientZonesSnapshot {
  /** 0..1 greenspace density for birdsong and leafy canopy breeze. */
  parkWeight: number;
  /** Distance in meters from (x, z) to the nearest Lachine Canal water bank edge (0 on/in water). */
  canalDistM: number;
  /** 0..1 proximity to QDS / Boulevard Saint-Laurent / Rue Crescent nightlife hubs. */
  nightlifeProximity: number;
  /** Nearest Montreal church within its trigger radius, or null when not near a church. */
  nearestChurch: NearestChurchInfo | null;
}

export interface ChurchChimeEvaluateParams {
  nowMs: number;
  x: number;
  z: number;
  headingRad?: number;
  cameraRightX?: number;
  cameraRightZ?: number;
  altitudeM: number;
  audioReady: boolean;
}

export interface ChurchChimeCue {
  churchId: MontrealChurchId;
  name: string;
  baseFreqHz: number;
  pitchHz: number;
  distM: number;
  intensity: number;
  pan: number;
}

/**
 * Exact 16-point Lachine Canal centerline [x, z, halfWidthM] from west terminus (-308, 2672)
 * through Écluse Saint-Gabriel and Griffintown into Peel Basin (975, 1542).
 * Self-contained single source of truth for spatial audio evaluation.
 */
export const LACHINE_CANAL_AUDIO_PTS: ReadonlyArray<readonly [number, number, number]> = [
  [-308.0, 2672.0, 18.0],
  [-225.0, 2576.0, 18.5],
  [-124.0, 2462.0, 18.5],
  [-24.0, 2350.0, 18.5],
  [74.0, 2248.0, 18.0],
  [142.0, 2180.0, 14.0],
  [185.5, 2144.8, 5.3],
  [224.0, 2112.0, 13.0],
  [266.0, 2085.0, 17.5],
  [342.0, 2036.0, 19.5],
  [445.0, 1940.0, 21.5],
  [586.0, 1824.0, 21.5],
  [722.0, 1718.0, 21.5],
  [832.0, 1638.0, 20.5],
  [915.0, 1580.0, 21.5],
  [975.0, 1542.0, 25.0],
];

/** Alias matching `LACHINE_CANAL_CTRL` naming across world modules. */
export const LACHINE_CANAL_CTRL = LACHINE_CANAL_AUDIO_PTS;

/** Montreal's 3 primary nightlife & festival corridors. */
export const NIGHTLIFE_CORRIDORS: readonly NightlifeCorridorDef[] = [
  {
    id: 'qds',
    name: 'Quartier des Spectacles',
    x1: 109,
    z1: -311,
    x2: 152,
    z2: -308,
    radiusM: 115,
  },
  {
    id: 'saint-laurent',
    name: 'Boulevard Saint-Laurent',
    x1: -468,
    z1: -944,
    x2: -225,
    z2: -905,
    radiusM: 105,
    extraSegments: [
      [-495, -994, -468, -944],
      [-465, -1059, -365, -994],
    ],
  },
  {
    id: 'crescent',
    name: 'Rue Crescent',
    x1: -726,
    z1: 782,
    x2: -612,
    z2: 861,
    radiusM: 95,
    extraSegments: [[-648, 789, -670, 821]],
  },
];

/** Five iconic Montreal churches & cathedrals with distinct bronze bell fundamentals. */
export const MONTREAL_CHURCHES: readonly MontrealChurchDef[] = [
  {
    id: 'notre-dame',
    name: 'Basilique Notre-Dame',
    x: 919.9,
    z: 58.8,
    radiusM: 95,
    exitRadiusM: 120,
    baseFreqHz: 293.66, // D4 (Le Gros Bourdon)
  },
  {
    id: 'mary-queen',
    name: 'Cathédrale Marie-Reine-du-Monde',
    x: -22.9,
    z: 644.5,
    radiusM: 90,
    exitRadiusM: 115,
    baseFreqHz: 261.63, // C4
  },
  {
    id: 'christ-church',
    name: 'Christ Church Cathedral',
    x: -166.7,
    z: 138.6,
    radiusM: 85,
    exitRadiusM: 110,
    baseFreqHz: 329.63, // E4
  },
  {
    id: 'st-patricks',
    name: "St. Patrick's Basilica",
    x: 239.3,
    z: 160.3,
    radiusM: 85,
    exitRadiusM: 110,
    baseFreqHz: 349.23, // F4
  },
  {
    id: 'saint-jean-baptiste',
    name: 'Église Saint-Jean-Baptiste',
    x: -827.8,
    z: -1763.2,
    radiusM: 85,
    exitRadiusM: 110,
    baseFreqHz: 392.0, // G4
  },
];

const CHURCH_GLOBAL_COOLDOWN_MS = 20_000;
const CHURCH_PER_CHURCH_COOLDOWN_MS = 60_000;
const CHURCH_TELEPORT_GRACE_MS = 1_800;
const CHURCH_MAX_ALTITUDE_M = 50;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function pointToSegmentDist(
  px: number,
  pz: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const lenSq = dx * dx + dz * dz;
  if (lenSq <= 1e-8) return Math.hypot(px - x1, pz - z1);
  const t = clamp(((px - x1) * dx + (pz - z1) * dz) / lenSq, 0, 1);
  const cx = x1 + dx * t;
  const cz = z1 + dz * t;
  return Math.hypot(px - cx, pz - cz);
}

function boxFeatherWeight(
  x: number,
  z: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  featherM: number,
  peak: number,
): number {
  const dx = x < minX ? minX - x : x > maxX ? x - maxX : 0;
  const dz = z < minZ ? minZ - z : z > maxZ ? z - maxZ : 0;
  if (dx === 0 && dz === 0) return peak;
  const d = Math.hypot(dx, dz);
  if (d >= featherM) return 0;
  return peak * (1 - d / featherM);
}

function discFeatherWeight(
  x: number,
  z: number,
  cx: number,
  cz: number,
  radiusM: number,
  peak: number,
): number {
  const d = Math.hypot(x - cx, z - cz);
  if (d >= radiusM) return 0;
  const inner = radiusM * 0.45;
  if (d <= inner) return peak;
  return peak * clamp(1 - (d - inner) / (radiusM - inner), 0, 1);
}

/**
 * Exact minimum distance in meters from (x, z) to the Lachine Canal water bank edge.
 * Returns 0 when inside or directly on the canal edge, and Infinity for non-finite inputs.
 */
export function distanceToLachineCanalEdgeM(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return Infinity;

  let minEdgeDist = Infinity;
  const pts = LACHINE_CANAL_AUDIO_PTS;
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1, hw1] = pts[i];
    const [x2, z2, hw2] = pts[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const lenSq = dx * dx + dz * dz;
    const t = lenSq > 1e-8 ? clamp(((x - x1) * dx + (z - z1) * dz) / lenSq, 0, 1) : 0;
    const cx = x1 + dx * t;
    const cz = z1 + dz * t;
    const hw = hw1 + (hw2 - hw1) * t;
    const edgeDist = Math.max(0, Math.hypot(x - cx, z - cz) - hw);
    if (edgeDist < minEdgeDist) {
      minEdgeDist = edgeDist;
    }
  }
  return minEdgeDist;
}

/**
 * Computes 0..1 greenspace / woodland park weight at world (x, z) and elevation `elevM`.
 * Covers Mount Royal, Chemin Olmsted, Parc Jeanne-Mance, Parc La Fontaine, Lachine Canal
 * linear parks, Atwater Park, Square Dorchester, Christ Church lawn, McGill Campus,
 * Parc Jean-Drapeau, and the leafy Plateau / Mile End tree canopy baseline.
 */
export function computeParkWeight(x: number, z: number, elevM = 25): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;
  const safeElev = Number.isFinite(elevM) ? elevM : 25;

  const canalEdgeDist = distanceToLachineCanalEdgeM(x, z);
  // Lachine Canal linear parks span ~28m of grassy banks & bike promenade, feathering out over 55m
  const canalPark = clamp(1 - Math.max(0, canalEdgeDist - 28) / 55, 0, 1) * 0.9;

  const mountRoyalPark = boxFeatherWeight(x, z, -3000, -1050, -880, 900, 75, 1.0);
  const mountRoyalSlopes = x < -750 ? clamp((safeElev - 55) / 50, 0, 0.85) : 0;
  const jeanneMance = boxFeatherWeight(x, z, -1650, -765, -1470, -660, 60, 0.95);
  const laFontaine = boxFeatherWeight(x, z, -460, 304, -2820, -1902, 60, 1.0);
  const atwaterPark = discFeatherWeight(x, z, -660, 2760, 110, 0.8);
  const mcgillCampus = boxFeatherWeight(x, z, -1018, -445, -212, 243, 50, 0.85);
  const squareDorchester = discFeatherWeight(x, z, -168, 595, 65, 0.65);
  const christChurchLawn = discFeatherWeight(x, z, -158, 130, 45, 0.55);
  const jeanDrapeau = boxFeatherWeight(x, z, 1650, 3400, -1400, 1200, 80, 0.85);
  const plateauTreeBaseline = boxFeatherWeight(x, z, -2800, 700, -3000, -850, 80, 0.24);

  return clamp(
    Math.max(
      0.06, // Subtle urban baseline (distant city sparrow)
      mountRoyalPark,
      mountRoyalSlopes,
      jeanneMance,
      laFontaine,
      canalPark,
      atwaterPark,
      mcgillCampus,
      squareDorchester,
      christChurchLawn,
      jeanDrapeau,
      plateauTreeBaseline,
    ),
    0,
    1,
  );
}

/**
 * Computes 0..1 proximity to Montreal's 3 primary nightlife & festival corridors:
 * Quartier des Spectacles, Boulevard Saint-Laurent ("The Main" + Murals), and Rue Crescent.
 */
export function computeNightlifeProximity(x: number, z: number): number {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return 0;

  let best = 0;
  for (let i = 0; i < NIGHTLIFE_CORRIDORS.length; i++) {
    const c = NIGHTLIFE_CORRIDORS[i];
    let dist = pointToSegmentDist(x, z, c.x1, c.z1, c.x2, c.z2);
    if (c.extraSegments) {
      for (let j = 0; j < c.extraSegments.length; j++) {
        const [ex1, ez1, ex2, ez2] = c.extraSegments[j];
        const ed = pointToSegmentDist(x, z, ex1, ez1, ex2, ez2);
        if (ed < dist) dist = ed;
      }
    }
    if (dist < c.radiusM) {
      const prox = Math.pow(clamp(1 - dist / c.radiusM, 0, 1), 1.5);
      if (prox > best) best = prox;
    }
  }
  return best;
}

/**
 * Computes stereo pan in [-maxPan, +maxPan] (+ = right ear) against an explicit camera/listener
 * world-space XZ right vector `(rightX, rightZ)`.
 */
export function computeStereoPanFromRight(
  listenerX: number,
  listenerZ: number,
  rightX: number,
  rightZ: number,
  targetX: number,
  targetZ: number,
  maxPan = 0.7,
): number {
  if (
    !Number.isFinite(listenerX) ||
    !Number.isFinite(listenerZ) ||
    !Number.isFinite(rightX) ||
    !Number.isFinite(rightZ) ||
    !Number.isFinite(targetX) ||
    !Number.isFinite(targetZ)
  ) {
    return 0;
  }
  const rLen = Math.hypot(rightX, rightZ);
  if (rLen <= 1e-6) return 0;
  const rx = rightX / rLen;
  const rz = rightZ / rLen;
  const dx = targetX - listenerX;
  const dz = targetZ - listenerZ;
  const dist = Math.hypot(dx, dz);
  const raw = (dx * rx + dz * rz) / Math.max(4, dist);
  const limit = Number.isFinite(maxPan) ? Math.max(0, Math.min(1, maxPan)) : 0.7;
  return clamp(raw, -limit, limit);
}

/**
 * Computes stereo pan in [-maxPan, +maxPan] (+ = right ear) from listener heading radians
 * using Three.js right-handed XZ convention: forward = (sin(h), -cos(h)), right = (cos(h), sin(h)).
 */
export function computeStereoPan(
  listenerX: number,
  listenerZ: number,
  listenerHeadingRad: number,
  targetX: number,
  targetZ: number,
  maxPan = 0.7,
): number {
  if (!Number.isFinite(listenerHeadingRad)) return 0;
  return computeStereoPanFromRight(
    listenerX,
    listenerZ,
    Math.cos(listenerHeadingRad),
    Math.sin(listenerHeadingRad),
    targetX,
    targetZ,
    maxPan,
  );
}

function resolvePanForTarget(
  x: number,
  z: number,
  targetX: number,
  targetZ: number,
  opts: { headingRad?: number; cameraRightX?: number; cameraRightZ?: number },
  maxPan: number,
): number {
  if (
    typeof opts.cameraRightX === 'number' &&
    typeof opts.cameraRightZ === 'number' &&
    Number.isFinite(opts.cameraRightX) &&
    Number.isFinite(opts.cameraRightZ) &&
    Math.hypot(opts.cameraRightX, opts.cameraRightZ) > 1e-6
  ) {
    return computeStereoPanFromRight(x, z, opts.cameraRightX, opts.cameraRightZ, targetX, targetZ, maxPan);
  }
  return computeStereoPan(x, z, opts.headingRad ?? 0, targetX, targetZ, maxPan);
}

/**
 * Single-call spatial soundscape snapshot for (x, z), returning park weight, Lachine Canal edge
 * distance, nightlife hub proximity, and the nearest Montreal church within hearing radius
 * (with stereo pan computed against camera right vector or listener heading).
 */
export function evaluateAmbientZones(
  x: number,
  z: number,
  options: EvaluateAmbientZonesOptions = {},
): AmbientZonesSnapshot {
  if (!Number.isFinite(x) || !Number.isFinite(z)) {
    return {
      parkWeight: 0,
      canalDistM: Infinity,
      nightlifeProximity: 0,
      nearestChurch: null,
    };
  }

  const canalDistM = distanceToLachineCanalEdgeM(x, z);
  const parkWeight = computeParkWeight(x, z, options.elevM);
  const nightlifeProximity = computeNightlifeProximity(x, z);

  let nearestChurch: NearestChurchInfo | null = null;
  let bestDist = Infinity;

  for (let i = 0; i < MONTREAL_CHURCHES.length; i++) {
    const ch = MONTREAL_CHURCHES[i];
    const distM = Math.hypot(x - ch.x, z - ch.z);
    if (distM <= ch.radiusM && distM < bestDist) {
      bestDist = distM;
      nearestChurch = {
        id: ch.id,
        name: ch.name,
        distM,
        pan: resolvePanForTarget(x, z, ch.x, ch.z, options, 0.65),
        pitchHz: ch.baseFreqHz,
        withinTriggerRadius: true,
      };
    }
  }

  return {
    parkWeight,
    canalDistM,
    nightlifeProximity,
    nearestChurch,
  };
}

/**
 * Pure stateful hysteresis & cooldown tracker for Montreal's 5 iconic churches.
 * Prevents repeated chimes while circling a cathedral, enforces global (20s) and
 * per-church (60s) cooldowns, applies a 1.8s post-teleport grace window, and mutes
 * chimes when flying above 50m AGL.
 */
export class ChurchChimeTracker {
  private readonly lastTriggeredByChurch = new Map<MontrealChurchId, number>();
  private readonly insideChurch = new Set<MontrealChurchId>();
  private lastGlobalTriggerAt = -Infinity;
  private suppressUntilMs = 0;

  onTeleport(nowMs: number): void {
    this.suppressUntilMs = nowMs + CHURCH_TELEPORT_GRACE_MS;
    this.insideChurch.clear();
  }

  reset(): void {
    this.lastTriggeredByChurch.clear();
    this.insideChurch.clear();
    this.lastGlobalTriggerAt = -Infinity;
    this.suppressUntilMs = 0;
  }

  evaluate(params: ChurchChimeEvaluateParams): ChurchChimeCue | null {
    const { nowMs, x, z, altitudeM, audioReady } = params;
    if (!Number.isFinite(x) || !Number.isFinite(z) || !Number.isFinite(nowMs)) {
      return null;
    }

    // 1. Always update hysteresis exits first so departing while muted/high-altitude still rearms cleanly.
    for (let i = 0; i < MONTREAL_CHURCHES.length; i++) {
      const ch = MONTREAL_CHURCHES[i];
      if (this.insideChurch.has(ch.id)) {
        const dist = Math.hypot(x - ch.x, z - ch.z);
        if (dist > ch.exitRadiusM) {
          this.insideChurch.delete(ch.id);
        }
      }
    }

    // 2. Gate triggers by audio readiness, teleport grace, altitude ceiling, and global cooldown.
    if (
      !audioReady ||
      nowMs < this.suppressUntilMs ||
      altitudeM >= CHURCH_MAX_ALTITUDE_M ||
      nowMs - this.lastGlobalTriggerAt < CHURCH_GLOBAL_COOLDOWN_MS
    ) {
      return null;
    }

    // 3. Find closest newly entered eligible church.
    let bestChurch: MontrealChurchDef | null = null;
    let bestDist = Infinity;

    for (let i = 0; i < MONTREAL_CHURCHES.length; i++) {
      const ch = MONTREAL_CHURCHES[i];
      if (this.insideChurch.has(ch.id)) continue;
      const dist = Math.hypot(x - ch.x, z - ch.z);
      if (dist < ch.radiusM && dist < bestDist) {
        const lastChurchAt = this.lastTriggeredByChurch.get(ch.id) ?? -Infinity;
        if (nowMs - lastChurchAt >= CHURCH_PER_CHURCH_COOLDOWN_MS) {
          bestChurch = ch;
          bestDist = dist;
        }
      }
    }

    if (!bestChurch) return null;

    this.insideChurch.add(bestChurch.id);
    this.lastTriggeredByChurch.set(bestChurch.id, nowMs);
    this.lastGlobalTriggerAt = nowMs;

    const intensity = clamp(
      1 - (bestDist - 25) / Math.max(20, bestChurch.radiusM - 15),
      0.35,
      1.0,
    );
    const pan = resolvePanForTarget(x, z, bestChurch.x, bestChurch.z, params, 0.65);

    return {
      churchId: bestChurch.id,
      name: bestChurch.name,
      baseFreqHz: bestChurch.baseFreqHz,
      pitchHz: bestChurch.baseFreqHz,
      distM: bestDist,
      intensity,
      pan,
    };
  }
}
