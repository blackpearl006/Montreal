import * as THREE from 'three';
import type { TerrainSampler } from '../terrain';
import type { RoadSegmentIndex } from '../workers/chunkBuffers';
import { isInOldPortWater } from '../oldPort';

export interface CrosswalkSpot {
  id: string;
  x1: number;
  z1: number;
  x2: number;
  z2: number;
  dirX: number;
  dirZ: number;
  roadWidthM: number;
}

export interface SignalQuery {
  isRedOrStop(x: number, z: number, fwdX: number, fwdZ: number): 'green' | 'red' | 'stop';
  getCrossingPedestrians?: () => ReadonlyArray<{ x: number; z: number }>;
}

type LampState = 'green' | 'amber' | 'red';

interface ArmInfo {
  /** Unit vector pointing OUT from the intersection center along this road arm */
  ux: number;
  uz: number;
  kind: number;
  widthM: number;
}

interface IntersectionCandidate {
  x: number;
  z: number;
  axisAX: number;
  axisAZ: number;
  axisBX: number;
  axisBZ: number;
  widthA: number;
  widthB: number;
  isSignalized: boolean;
  arms: ArmInfo[];
}

interface SignalMats {
  red: THREE.MeshStandardMaterial;
  amber: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
  walk: THREE.MeshStandardMaterial;
  hand: THREE.MeshStandardMaterial;
}

interface ActiveIntersection {
  id: string;
  x: number;
  z: number;
  axisAX: number;
  axisAZ: number;
  axisBX: number;
  axisBZ: number;
  halfWA: number;
  halfWB: number;
  /** Distance from intersection center to white stop bar for traffic traveling along Axis A */
  stopDistA: number;
  /** Distance from intersection center to white stop bar for traffic traveling along Axis B */
  stopDistB: number;
  isSignalized: boolean;
  phaseSec: number;
  stateA: LampState;
  stateB: LampState;
  matsA: SignalMats | null;
  matsB: SignalMats | null;
}

const SNAP_RADIUS_M = 4.5;
const MIN_INTERSECTION_SPACING_M = 34.0;
const MAX_ACTIVE_INTERSECTIONS = 18;
const MAX_F1_X = 2400;
const PAINT_Y_OFF = 0.17;

const GREEN_SEC = 12.0;
const AMBER_SEC = 3.0;
const ALL_RED_SEC = 1.5;
const HALF_CYCLE_SEC = GREEN_SEC + AMBER_SEC + ALL_RED_SEC; // 16.5 s
const FULL_CYCLE_SEC = HALF_CYCLE_SEC * 2; // 33.0 s

const RED_ON_COL = 0xff2222;
const RED_OFF_COL = 0x3b1111;
const AMBER_ON_COL = 0xffb300;
const AMBER_OFF_COL = 0x3d2a08;
const GREEN_ON_COL = 0x00e676;
const GREEN_OFF_COL = 0x0b3822;
const WALK_ON_COL = 0xf8fafc;
const WALK_OFF_COL = 0x1e242c;
const HAND_ON_COL = 0xff6200;
const HAND_OFF_COL = 0x361909;

function hashOffset(x: number, z: number): number {
  const h = Math.sin(x * 0.0173 + z * 0.0291) * 43758.5453;
  return (h - Math.floor(h)) * FULL_CYCLE_SEC;
}

function defaultRoadWidth(kind: number): number {
  if (kind === 1) return 11.5;
  if (kind === 2) return 8.2;
  return 5.0;
}

function computeAxisStates(phaseSec: number): [LampState, LampState] {
  const t = ((phaseSec % FULL_CYCLE_SEC) + FULL_CYCLE_SEC) % FULL_CYCLE_SEC;
  if (t < GREEN_SEC) return ['green', 'red'];
  if (t < GREEN_SEC + AMBER_SEC) return ['amber', 'red'];
  if (t < HALF_CYCLE_SEC) return ['red', 'red'];
  const t2 = t - HALF_CYCLE_SEC;
  if (t2 < GREEN_SEC) return ['red', 'green'];
  if (t2 < GREEN_SEC + AMBER_SEC) return ['red', 'amber'];
  return ['red', 'red'];
}

function setLampMaterial(
  mat: THREE.MeshStandardMaterial,
  on: boolean,
  onHex: number,
  offHex: number,
  onIntensity: number,
): void {
  mat.color.setHex(on ? onHex : offHex);
  mat.emissive.setHex(on ? onHex : 0x000000);
  mat.emissiveIntensity = on ? onIntensity : 0.0;
}

function applySignalMats(mats: SignalMats, state: LampState, crossWalkGreen: boolean): void {
  setLampMaterial(mats.red, state === 'red', RED_ON_COL, RED_OFF_COL, 3.0);
  setLampMaterial(mats.amber, state === 'amber', AMBER_ON_COL, AMBER_OFF_COL, 2.8);
  setLampMaterial(mats.green, state === 'green', GREEN_ON_COL, GREEN_OFF_COL, 2.8);
  setLampMaterial(mats.walk, crossWalkGreen, WALK_ON_COL, WALK_OFF_COL, 2.2);
  setLampMaterial(mats.hand, !crossWalkGreen, HAND_ON_COL, HAND_OFF_COL, 2.2);
}

function createArretTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.clearRect(0, 0, 256, 256);

  const traceOct = (cx: number, cy: number, r: number): void => {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + Math.PI / 8;
      const px = cx + Math.cos(a) * r;
      const py = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  ctx.fillStyle = '#d62828';
  traceOct(128, 128, 124);
  ctx.fill();

  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 11;
  traceOct(128, 128, 108);
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 58px "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('ARRÊT', 128, 132);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function createWalkIconTexture(isWalk: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#14171c';
  ctx.fillRect(0, 0, 64, 64);

  if (isWalk) {
    // Crisp white walking pedestrian pictogram
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(34, 14, 5.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    ctx.lineWidth = 5;
    // Torso
    ctx.beginPath();
    ctx.moveTo(33, 21);
    ctx.lineTo(29, 36);
    ctx.stroke();
    // Legs
    ctx.beginPath();
    ctx.moveTo(29, 36);
    ctx.lineTo(20, 54);
    ctx.moveTo(29, 36);
    ctx.lineTo(42, 54);
    ctx.stroke();
    // Arms
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(32, 24);
    ctx.lineTo(19, 34);
    ctx.moveTo(32, 24);
    ctx.lineTo(45, 31);
    ctx.stroke();
  } else {
    // Crisp white/orange stop hand silhouette (tinted via material color/emissive)
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(18, 28, 28, 22, 8);
    ctx.fill();
    const fingerX = [21, 27, 33, 39];
    for (let i = 0; i < fingerX.length; i++) {
      const topY = i === 1 || i === 2 ? 10 : 13;
      ctx.beginPath();
      ctx.roundRect(fingerX[i], topY, 4.8, 22, 2.4);
      ctx.fill();
    }
    // Thumb
    ctx.beginPath();
    ctx.roundRect(12, 28, 9, 5, 2.5);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createArretFaceGeometry(radius: number): THREE.BufferGeometry {
  const geo = new THREE.CircleGeometry(radius, 8);
  // Rotate so flat horizontal edges sit cleanly at top and bottom
  geo.rotateZ(Math.PI / 8);
  return geo;
}

function computeRoadsKey(roads: readonly RoadSegmentIndex[]): string {
  const n = roads.length;
  if (n === 0) return '0';
  const a = roads[0];
  const m = roads[n >> 1];
  const z = roads[n - 1];
  return `${n}|${a.x1.toFixed(1)},${a.z1.toFixed(1)}|${m.x1.toFixed(1)},${m.z1.toFixed(1)}|${z.x2.toFixed(1)},${z.z2.toFixed(1)}`;
}

/**
 * Authentic Montreal traffic signal & Québec `ARRÊT` stop-sign manager:
 * - Major arterial intersections (`kind === 1` present): cantilevered black steel mast poles,
 *   horizontal Montreal signal heads (yellow border, red square left, amber diamond middle,
 *   green circle right), eye-level walk/hand pedestrian signals, yellow push-buttons,
 *   crisp zebra crosswalks, and white stop bars.
 * - Minor / neighborhood intersections (`kind === 2 || kind === 3` only): red octagonal Québec
 *   `ARRÊT` stop signs on galvanized sidewalk posts with white stop bars & zebra crosswalks.
 */
export class TrafficSignalManager implements SignalQuery {
  readonly root = new THREE.Group();

  private readonly terrain: TerrainSampler;
  private intersections: ActiveIntersection[] = [];
  private crosswalks: CrosswalkSpot[] = [];
  private disposables: Array<{ dispose: () => void }> = [];

  private lastRoadsKey = '';
  private lastFocusX = 1e9;
  private lastFocusZ = 1e9;

  // Shared immutable geometries & materials lazily created once and disposed in dispose()
  private sharedInitialized = false;
  private poleMat!: THREE.MeshStandardMaterial;
  private galvPostMat!: THREE.MeshStandardMaterial;
  private housingMat!: THREE.MeshStandardMaterial;
  private yellowBorderMat!: THREE.MeshStandardMaterial;
  private pushBtnMat!: THREE.MeshStandardMaterial;
  private signBackMat!: THREE.MeshStandardMaterial;
  private arretFrontMat!: THREE.MeshStandardMaterial;
  private paintMat!: THREE.MeshStandardMaterial;
  private arretTex: THREE.CanvasTexture | null = null;
  private walkTex: THREE.CanvasTexture | null = null;
  private handTex: THREE.CanvasTexture | null = null;

  private mastPoleGeo!: THREE.CylinderGeometry;
  private mastBaseGeo!: THREE.CylinderGeometry;
  private armUnitGeo!: THREE.BoxGeometry;
  private dropRodGeo!: THREE.CylinderGeometry;
  private housingGeo!: THREE.BoxGeometry;
  private borderGeo!: THREE.BoxGeometry;
  private visorGeo!: THREE.BoxGeometry;
  private redLensGeo!: THREE.PlaneGeometry;
  private amberLensGeo!: THREE.PlaneGeometry;
  private greenLensGeo!: THREE.CircleGeometry;
  private pedBoxGeo!: THREE.BoxGeometry;
  private pedLensGeo!: THREE.PlaneGeometry;
  private pushBtnGeo!: THREE.BoxGeometry;
  private stopPostGeo!: THREE.CylinderGeometry;
  private arretFaceGeo!: THREE.BufferGeometry;
  private arretBackGeo!: THREE.CylinderGeometry;

  constructor(terrain: TerrainSampler) {
    this.terrain = terrain;
    this.root.name = 'MontrealTrafficSignals';
  }

  private ensureSharedAssets(): void {
    if (this.sharedInitialized) return;
    this.sharedInitialized = true;

    this.poleMat = new THREE.MeshStandardMaterial({
      color: 0x1c2128,
      roughness: 0.48,
      metalness: 0.65,
    });
    this.galvPostMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.42,
      metalness: 0.72,
    });
    this.housingMat = new THREE.MeshStandardMaterial({
      color: 0x181c22,
      roughness: 0.52,
      metalness: 0.35,
    });
    this.yellowBorderMat = new THREE.MeshStandardMaterial({
      color: 0xf5c400,
      roughness: 0.38,
      metalness: 0.12,
    });
    this.pushBtnMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      roughness: 0.4,
      metalness: 0.2,
    });
    this.signBackMat = new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.5,
      metalness: 0.6,
    });

    this.arretTex = createArretTexture();
    this.arretFrontMat = new THREE.MeshStandardMaterial({
      color: this.arretTex ? 0xffffff : 0xd62828,
      map: this.arretTex,
      roughness: 0.36,
      metalness: 0.08,
    });

    this.walkTex = createWalkIconTexture(true);
    this.handTex = createWalkIconTexture(false);

    this.paintMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.72,
      metalness: 0.0,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });

    this.mastPoleGeo = new THREE.CylinderGeometry(0.09, 0.125, 5.5, 10);
    this.mastBaseGeo = new THREE.CylinderGeometry(0.22, 0.28, 0.28, 8);
    this.armUnitGeo = new THREE.BoxGeometry(1, 0.11, 0.13);
    this.dropRodGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.32, 6);
    this.housingGeo = new THREE.BoxGeometry(1.38, 0.48, 0.28);
    this.borderGeo = new THREE.BoxGeometry(1.56, 0.66, 0.04);
    this.visorGeo = new THREE.BoxGeometry(0.32, 0.04, 0.22);
    this.redLensGeo = new THREE.PlaneGeometry(0.26, 0.26);
    this.amberLensGeo = new THREE.PlaneGeometry(0.22, 0.22);
    this.greenLensGeo = new THREE.CircleGeometry(0.145, 20);
    this.pedBoxGeo = new THREE.BoxGeometry(0.46, 0.34, 0.2);
    this.pedLensGeo = new THREE.PlaneGeometry(0.18, 0.22);
    this.pushBtnGeo = new THREE.BoxGeometry(0.14, 0.22, 0.09);
    this.stopPostGeo = new THREE.CylinderGeometry(0.036, 0.04, 2.55, 8);
    this.arretFaceGeo = createArretFaceGeometry(0.38);
    this.arretBackGeo = new THREE.CylinderGeometry(0.38, 0.38, 0.025, 8);
    this.arretBackGeo.rotateX(Math.PI / 2);
    this.arretBackGeo.rotateZ(Math.PI / 8);
  }

  private clearActiveMeshes(): void {
    for (let i = 0; i < this.disposables.length; i++) {
      this.disposables[i].dispose();
    }
    this.disposables = [];
    this.intersections = [];
    this.crosswalks = [];
    this.root.clear();
  }

  private createSignalMats(): SignalMats {
    const red = new THREE.MeshStandardMaterial({
      color: RED_OFF_COL,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.22,
      metalness: 0.05,
    });
    const amber = new THREE.MeshStandardMaterial({
      color: AMBER_OFF_COL,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.22,
      metalness: 0.05,
    });
    const green = new THREE.MeshStandardMaterial({
      color: GREEN_OFF_COL,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.22,
      metalness: 0.05,
    });
    const walk = new THREE.MeshStandardMaterial({
      color: WALK_OFF_COL,
      map: this.walkTex,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.3,
    });
    const hand = new THREE.MeshStandardMaterial({
      color: HAND_ON_COL,
      map: this.handTex,
      emissive: HAND_ON_COL,
      emissiveIntensity: 2.2,
      roughness: 0.3,
    });
    this.disposables.push(red, amber, green, walk, hand);
    return { red, amber, green, walk, hand };
  }

  private detectCandidates(
    roads: readonly RoadSegmentIndex[],
    focusX: number,
    focusZ: number,
  ): IntersectionCandidate[] {
    interface ClusterNode {
      x: number;
      z: number;
      count: number;
      rawSegCount: number;
      arms: ArmInfo[];
    }

    const cellSize = SNAP_RADIUS_M;
    const grid = new Map<string, number[]>();
    const nodes: ClusterNode[] = [];

    const cellKey = (cx: number, cz: number): string => `${cx},${cz}`;

    const findOrCreateNode = (x: number, z: number): number => {
      const cx = Math.floor(x / cellSize);
      const cz = Math.floor(z / cellSize);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oz = -1; oz <= 1; oz++) {
          const bucket = grid.get(cellKey(cx + ox, cz + oz));
          if (!bucket) continue;
          for (let i = 0; i < bucket.length; i++) {
            const idx = bucket[i];
            const n = nodes[idx];
            if (Math.hypot(x - n.x, z - n.z) <= SNAP_RADIUS_M) {
              const nc = n.count + 1;
              n.x = (n.x * n.count + x) / nc;
              n.z = (n.z * n.count + z) / nc;
              n.count = nc;
              return idx;
            }
          }
        }
      }
      const idx = nodes.length;
      nodes.push({ x, z, count: 1, rawSegCount: 0, arms: [] });
      const key = cellKey(cx, cz);
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(idx);
      return idx;
    };

    const addArm = (node: ClusterNode, ux: number, uz: number, kind: number, widthM: number): void => {
      node.rawSegCount++;
      for (let i = 0; i < node.arms.length; i++) {
        const a = node.arms[i];
        const dot = a.ux * ux + a.uz * uz;
        if (dot > 0.96) {
          // Keep the wider / higher-priority road classification for overlapping halves
          if (kind < a.kind) a.kind = kind;
          if (widthM > a.widthM) a.widthM = widthM;
          return;
        }
      }
      node.arms.push({ ux, uz, kind, widthM });
    };

    for (let i = 0; i < roads.length; i++) {
      const r = roads[i];
      if (r.kind < 1 || r.kind > 3) continue;
      if (!Number.isFinite(r.x1) || !Number.isFinite(r.z1) || !Number.isFinite(r.x2) || !Number.isFinite(r.z2)) {
        continue;
      }
      if (r.x1 > MAX_F1_X && r.x2 > MAX_F1_X) continue;
      const len = Math.hypot(r.x2 - r.x1, r.z2 - r.z1);
      if (len < 4.5) continue;

      const ux = (r.x2 - r.x1) / len;
      const uz = (r.z2 - r.z1) / len;
      const w = Number.isFinite(r.widthM) && r.widthM > 2 ? r.widthM : defaultRoadWidth(r.kind);

      const n1 = findOrCreateNode(r.x1, r.z1);
      const n2 = findOrCreateNode(r.x2, r.z2);
      if (n1 === n2) continue;

      addArm(nodes[n1], ux, uz, r.kind, w);
      addArm(nodes[n2], -ux, -uz, r.kind, w);
    }

    const candidates: Array<{ cand: IntersectionCandidate; dist: number }> = [];

    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n.rawSegCount < 3 || n.arms.length < 3) continue;
      if (n.x > MAX_F1_X) continue;

      const groundY = this.terrain.getHeight(n.x, n.z);
      if (isInOldPortWater(n.x, n.z, groundY)) continue;

      // Require at least two non-colinear arms so straight colinear splits never become intersections
      let hasCrossing = false;
      for (let a = 0; a < n.arms.length && !hasCrossing; a++) {
        for (let b = a + 1; b < n.arms.length; b++) {
          const dot = Math.abs(n.arms[a].ux * n.arms[b].ux + n.arms[a].uz * n.arms[b].uz);
          if (dot < 0.85) {
            hasCrossing = true;
            break;
          }
        }
      }
      if (!hasCrossing) continue;

      let hasKind1 = false;
      let primaryArm = n.arms[0];
      for (let a = 0; a < n.arms.length; a++) {
        const arm = n.arms[a];
        if (arm.kind === 1) hasKind1 = true;
        if (
          arm.kind < primaryArm.kind ||
          (arm.kind === primaryArm.kind && arm.widthM > primaryArm.widthM)
        ) {
          primaryArm = arm;
        }
      }

      const axisAX = primaryArm.ux;
      const axisAZ = primaryArm.uz;
      // Right-hand perpendicular in Y-up XZ: fwd x up = (-fz, fx)
      const axisBX = -axisAZ;
      const axisBZ = axisAX;

      let widthA = primaryArm.widthM;
      let widthB = hasKind1 ? 9.2 : 7.8;
      let maxBWeight = -1;
      for (let a = 0; a < n.arms.length; a++) {
        const arm = n.arms[a];
        const dotA = Math.abs(arm.ux * axisAX + arm.uz * axisAZ);
        if (dotA > 0.72) {
          if (arm.widthM > widthA) widthA = arm.widthM;
        } else {
          const dotB = Math.abs(arm.ux * axisBX + arm.uz * axisBZ);
          if (dotB > maxBWeight) {
            maxBWeight = dotB;
            widthB = arm.widthM;
          } else if (Math.abs(dotB - maxBWeight) < 0.25 && arm.widthM > widthB) {
            widthB = arm.widthM;
          }
        }
      }

      widthA = Math.max(5.2, Math.min(18.0, widthA));
      widthB = Math.max(5.2, Math.min(18.0, widthB));

      candidates.push({
        cand: {
          x: n.x,
          z: n.z,
          axisAX,
          axisAZ,
          axisBX,
          axisBZ,
          widthA,
          widthB,
          isSignalized: hasKind1,
          arms: n.arms,
        },
        dist: Math.hypot(n.x - focusX, n.z - focusZ),
      });
    }

    candidates.sort((a, b) => a.dist - b.dist);

    const selected: IntersectionCandidate[] = [];
    for (let i = 0; i < candidates.length && selected.length < MAX_ACTIVE_INTERSECTIONS; i++) {
      const c = candidates[i].cand;
      let tooClose = false;
      for (let j = 0; j < selected.length; j++) {
        if (Math.hypot(c.x - selected[j].x, c.z - selected[j].z) < MIN_INTERSECTION_SPACING_M) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        selected.push(c);
      }
    }

    return selected;
  }

  private pushGroundQuad(
    pos: number[],
    norm: number[],
    uv: number[],
    idx: number[],
    cx: number,
    cz: number,
    ux: number,
    uz: number,
    vx: number,
    vz: number,
    halfU: number,
    halfV: number,
  ): void {
    const base = pos.length / 3;
    const corners: [number, number][] = [
      [-halfU, -halfV],
      [halfU, -halfV],
      [halfU, halfV],
      [-halfU, halfV],
    ];
    for (let i = 0; i < 4; i++) {
      const px = cx + ux * corners[i][0] + vx * corners[i][1];
      const pz = cz + uz * corners[i][0] + vz * corners[i][1];
      const py = this.terrain.getHeight(px, pz) + PAINT_Y_OFF;
      pos.push(px, py, pz);
      norm.push(0, 1, 0);
      uv.push(i === 1 || i === 2 ? 1 : 0, i >= 2 ? 1 : 0);
    }
    // Winding for +Y upward normal (CCW seen from above)
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }

  private addCrosswalkAndStopBar(
    pos: number[],
    norm: number[],
    uv: number[],
    idx: number[],
    interId: string,
    armLabel: string,
    cx: number,
    cz: number,
    outX: number,
    outZ: number,
    roadWidth: number,
    crosswalkSetback: number,
    isOncomingRightSide: boolean,
  ): void {
    // Right vector looking outward from intersection center
    const rightX = -outZ;
    const rightZ = outX;

    // Crosswalk center along this arm
    const cwCenterX = cx + outX * crosswalkSetback;
    const cwCenterZ = cz + outZ * crosswalkSetback;
    const halfW = roadWidth * 0.5;
    const stripeLenHalf = 1.15; // 2.3 m long zebra stripes
    const stripeWidthHalf = 0.24; // 0.48 m wide stripes
    const pitch = 0.96;
    const usableWidth = Math.max(2.4, roadWidth - 0.8);
    const numStripes = Math.max(3, Math.floor(usableWidth / pitch) + 1);
    const span = (numStripes - 1) * pitch;

    for (let i = 0; i < numStripes; i++) {
      const lat = -span * 0.5 + i * pitch;
      const sx = cwCenterX + rightX * lat;
      const sz = cwCenterZ + rightZ * lat;
      this.pushGroundQuad(
        pos,
        norm,
        uv,
        idx,
        sx,
        sz,
        outX,
        outZ,
        rightX,
        rightZ,
        stripeLenHalf,
        stripeWidthHalf,
      );
    }

    // Solid white stop bar across oncoming right-hand lane (looking inward = -out, so right side = -right)
    if (isOncomingRightSide) {
      const stopDist = crosswalkSetback + 1.85;
      const laneHalf = Math.max(1.2, halfW * 0.48);
      const laneCenterLat = -halfW * 0.5;
      const bx = cx + outX * stopDist + rightX * laneCenterLat;
      const bz = cz + outZ * stopDist + rightZ * laneCenterLat;
      this.pushGroundQuad(
        pos,
        norm,
        uv,
        idx,
        bx,
        bz,
        outX,
        outZ,
        rightX,
        rightZ,
        0.23,
        laneHalf,
      );
    }

    this.crosswalks.push({
      id: `${interId}_${armLabel}`,
      x1: cwCenterX - rightX * halfW,
      z1: cwCenterZ - rightZ * halfW,
      x2: cwCenterX + rightX * halfW,
      z2: cwCenterZ + rightZ * halfW,
      dirX: rightX,
      dirZ: rightZ,
      roadWidthM: roadWidth,
    });
  }

  private buildSignalHeadAssembly(
    mats: SignalMats,
    armLength: number,
  ): THREE.Group {
    const head = new THREE.Group();
    const mountY = 5.05;
    const armY = 5.42;

    // Horizontal cantilevered mast arm extends along local -X (left from oncoming driver's view)
    const arm = new THREE.Mesh(this.armUnitGeo, this.poleMat);
    arm.scale.x = armLength;
    arm.position.set(-armLength * 0.5, armY, 0);
    arm.castShadow = false;
    head.add(arm);

    // Signal head hangs along the arm out over the oncoming right-hand lane
    const headX = -Math.max(1.9, armLength * 0.62);
    const drop = new THREE.Mesh(this.dropRodGeo, this.poleMat);
    drop.position.set(headX, armY - 0.2, 0);
    head.add(drop);

    const boxGrp = new THREE.Group();
    boxGrp.position.set(headX, mountY, 0);

    // Yellow reflective Montreal border backplate
    const border = new THREE.Mesh(this.borderGeo, this.yellowBorderMat);
    border.position.set(0, 0, -0.14);
    boxGrp.add(border);

    // Dark signal housing body
    const housing = new THREE.Mesh(this.housingGeo, this.housingMat);
    boxGrp.add(housing);

    // Facing oncoming traffic (+Z): viewer's left is -X, right is +X
    // Left: RED SQUARE lens (-0.44)
    const redLens = new THREE.Mesh(this.redLensGeo, mats.red);
    redLens.position.set(-0.44, 0, 0.146);
    boxGrp.add(redLens);

    // Middle: AMBER DIAMOND lens (0.0, rotated 45 deg)
    const amberLens = new THREE.Mesh(this.amberLensGeo, mats.amber);
    amberLens.position.set(0, 0, 0.146);
    amberLens.rotation.z = Math.PI / 4;
    boxGrp.add(amberLens);

    // Right: GREEN CIRCLE lens (+0.44)
    const greenLens = new THREE.Mesh(this.greenLensGeo, mats.green);
    greenLens.position.set(0.44, 0, 0.146);
    boxGrp.add(greenLens);

    // Top sun visors over each lens
    const visorOffsets = [-0.44, 0, 0.44];
    for (let i = 0; i < 3; i++) {
      const visor = new THREE.Mesh(this.visorGeo, this.housingMat);
      visor.position.set(visorOffsets[i], 0.16, 0.22);
      boxGrp.add(visor);
    }

    head.add(boxGrp);
    return head;
  }

  private buildSignalizedIntersection(
    cand: IntersectionCandidate,
    interId: string,
    paintPos: number[],
    paintNorm: number[],
    paintUv: number[],
    paintIdx: number[],
  ): ActiveIntersection {
    const halfWA = cand.widthA * 0.5;
    const halfWB = cand.widthB * 0.5;
    const cwSetbackA = halfWB + 1.45;
    const cwSetbackB = halfWA + 1.45;
    const stopDistA = cwSetbackA + 1.85;
    const stopDistB = cwSetbackB + 1.85;

    const phaseSec = hashOffset(cand.x, cand.z);
    const [stateA, stateB] = computeAxisStates(phaseSec);
    const matsA = this.createSignalMats();
    const matsB = this.createSignalMats();
    applySignalMats(matsA, stateA, stateB === 'red' && stateA === 'green');
    applySignalMats(matsB, stateB, stateA === 'red' && stateB === 'green');

    const group = new THREE.Group();
    group.name = `Signal_${interId}`;

    // 4-corner cantilevered Montreal horizontal signal assemblies (far-right side per oncoming direction)
    // Axis B = right(+Axis A). Therefore:
    //   +AxisA traffic stops at -AxisA, sees corner (+1, +1), head faces -AxisA, arm reaches along -AxisB
    //   -AxisA traffic stops at +AxisA, sees corner (-1, -1), head faces +AxisA, arm reaches along +AxisB
    //   +AxisB traffic stops at -AxisB, sees corner (-1, +1), head faces -AxisB, arm reaches along +AxisA
    //   -AxisB traffic stops at +AxisB, sees corner (+1, -1), head faces +AxisB, arm reaches along -AxisA
    const cornerSpecs: Array<{
      sA: 1 | -1;
      sB: 1 | -1;
      faceX: number;
      faceZ: number;
      armLen: number;
      mats: SignalMats;
      pedMats: SignalMats;
      pedFaceX: number;
      pedFaceZ: number;
    }> = [
      {
        sA: 1,
        sB: 1,
        faceX: -cand.axisAX,
        faceZ: -cand.axisAZ,
        armLen: Math.min(5.4, halfWA + 1.4),
        mats: matsA,
        pedMats: matsB,
        pedFaceX: -cand.axisBX,
        pedFaceZ: -cand.axisBZ,
      },
      {
        sA: -1,
        sB: -1,
        faceX: cand.axisAX,
        faceZ: cand.axisAZ,
        armLen: Math.min(5.4, halfWA + 1.4),
        mats: matsA,
        pedMats: matsB,
        pedFaceX: cand.axisBX,
        pedFaceZ: cand.axisBZ,
      },
      {
        sA: -1,
        sB: 1,
        faceX: -cand.axisBX,
        faceZ: -cand.axisBZ,
        armLen: Math.min(5.4, halfWB + 1.4),
        mats: matsB,
        pedMats: matsA,
        pedFaceX: cand.axisAX,
        pedFaceZ: cand.axisAZ,
      },
      {
        sA: 1,
        sB: -1,
        faceX: cand.axisBX,
        faceZ: cand.axisBZ,
        armLen: Math.min(5.4, halfWB + 1.4),
        mats: matsB,
        pedMats: matsA,
        pedFaceX: -cand.axisAX,
        pedFaceZ: -cand.axisAZ,
      },
    ];

    for (let i = 0; i < cornerSpecs.length; i++) {
      const c = cornerSpecs[i];
      const px = cand.x + cand.axisAX * (c.sA * (halfWB + 1.15)) + cand.axisBX * (c.sB * (halfWA + 1.15));
      const pz = cand.z + cand.axisAZ * (c.sA * (halfWB + 1.15)) + cand.axisBZ * (c.sB * (halfWA + 1.15));
      const py = this.terrain.getHeight(px, pz) + 0.16;

      const poleGrp = new THREE.Group();
      poleGrp.position.set(px, py, pz);

      const base = new THREE.Mesh(this.mastBaseGeo, this.poleMat);
      base.position.y = 0.14;
      poleGrp.add(base);

      const pole = new THREE.Mesh(this.mastPoleGeo, this.poleMat);
      pole.position.y = 2.75;
      poleGrp.add(pole);

      // Orient local +Z directly toward oncoming traffic; local -X reaches left over the oncoming lane
      const armGrp = new THREE.Group();
      armGrp.rotation.y = Math.atan2(c.faceX, c.faceZ);
      armGrp.add(this.buildSignalHeadAssembly(c.mats, c.armLen));
      poleGrp.add(armGrp);

      // Eye-level pedestrian signal box (walk/hand) facing across the crosswalk
      const pedGrp = new THREE.Group();
      pedGrp.position.set(0, 2.48, 0);
      pedGrp.rotation.y = Math.atan2(c.pedFaceX, c.pedFaceZ);
      const pedBox = new THREE.Mesh(this.pedBoxGeo, this.housingMat);
      pedBox.position.z = 0.2;
      pedGrp.add(pedBox);

      const walkPane = new THREE.Mesh(this.pedLensGeo, c.pedMats.walk);
      walkPane.position.set(-0.11, 0, 0.305);
      pedGrp.add(walkPane);

      const handPane = new THREE.Mesh(this.pedLensGeo, c.pedMats.hand);
      handPane.position.set(0.11, 0, 0.305);
      pedGrp.add(handPane);

      // Yellow pedestrian push-button box at y = 1.08 m
      const btn = new THREE.Mesh(this.pushBtnGeo, this.pushBtnMat);
      btn.position.set(0, -1.4, 0.14);
      pedGrp.add(btn);

      poleGrp.add(pedGrp);
      group.add(poleGrp);
    }

    // Crisp zebra crosswalks + white stop bars on all 4 approaches
    this.addCrosswalkAndStopBar(
      paintPos, paintNorm, paintUv, paintIdx,
      interId, 'Apos', cand.x, cand.z, cand.axisAX, cand.axisAZ, cand.widthA, cwSetbackA, true,
    );
    this.addCrosswalkAndStopBar(
      paintPos, paintNorm, paintUv, paintIdx,
      interId, 'Aneg', cand.x, cand.z, -cand.axisAX, -cand.axisAZ, cand.widthA, cwSetbackA, true,
    );
    this.addCrosswalkAndStopBar(
      paintPos, paintNorm, paintUv, paintIdx,
      interId, 'Bpos', cand.x, cand.z, cand.axisBX, cand.axisBZ, cand.widthB, cwSetbackB, true,
    );
    this.addCrosswalkAndStopBar(
      paintPos, paintNorm, paintUv, paintIdx,
      interId, 'Bneg', cand.x, cand.z, -cand.axisBX, -cand.axisBZ, cand.widthB, cwSetbackB, true,
    );

    this.root.add(group);

    return {
      id: interId,
      x: cand.x,
      z: cand.z,
      axisAX: cand.axisAX,
      axisAZ: cand.axisAZ,
      axisBX: cand.axisBX,
      axisBZ: cand.axisBZ,
      halfWA,
      halfWB,
      stopDistA,
      stopDistB,
      isSignalized: true,
      phaseSec,
      stateA,
      stateB,
      matsA,
      matsB,
    };
  }

  private buildStopSignIntersection(
    cand: IntersectionCandidate,
    interId: string,
    paintPos: number[],
    paintNorm: number[],
    paintUv: number[],
    paintIdx: number[],
  ): ActiveIntersection {
    const halfWA = cand.widthA * 0.5;
    const halfWB = cand.widthB * 0.5;
    const cwSetbackA = halfWB + 1.15;
    const cwSetbackB = halfWA + 1.15;
    const stopDistA = cwSetbackA + 1.85;
    const stopDistB = cwSetbackB + 1.85;

    const group = new THREE.Group();
    group.name = `Arret_${interId}`;

    // Place a Québec ARRÊT sign on the right-hand curb ahead of the crosswalk for each existing arm
    for (let i = 0; i < cand.arms.length; i++) {
      const arm = cand.arms[i];
      const dotA = Math.abs(arm.ux * cand.axisAX + arm.uz * cand.axisAZ);
      const isAlongA = dotA >= 0.72;
      const roadW = isAlongA ? cand.widthA : cand.widthB;
      const cwSetback = isAlongA ? cwSetbackA : cwSetbackB;

      // Facing outward from intersection center toward oncoming traffic approaching along (-arm.ux, -arm.uz)
      const rightX = -arm.uz;
      const rightZ = arm.ux;
      // Vehicle approaches from +arm toward center, so its RIGHT curb is at -right looking outward
      const postX = cand.x + arm.ux * (cwSetback + 1.35) - rightX * (roadW * 0.5 + 0.75);
      const postZ = cand.z + arm.uz * (cwSetback + 1.35) - rightZ * (roadW * 0.5 + 0.75);
      const postY = this.terrain.getHeight(postX, postZ) + 0.16;

      const postGrp = new THREE.Group();
      postGrp.position.set(postX, postY, postZ);
      postGrp.rotation.y = Math.atan2(arm.ux, arm.uz);

      const post = new THREE.Mesh(this.stopPostGeo, this.galvPostMat);
      post.position.y = 1.275;
      postGrp.add(post);

      const back = new THREE.Mesh(this.arretBackGeo, this.signBackMat);
      back.position.set(0, 2.25, 0.045);
      postGrp.add(back);

      const face = new THREE.Mesh(this.arretFaceGeo, this.arretFrontMat);
      face.position.set(0, 2.25, 0.062);
      postGrp.add(face);

      group.add(postGrp);

      this.addCrosswalkAndStopBar(
        paintPos, paintNorm, paintUv, paintIdx,
        interId, `arm${i}`, cand.x, cand.z, arm.ux, arm.uz, roadW, cwSetback, true,
      );
    }

    this.root.add(group);

    return {
      id: interId,
      x: cand.x,
      z: cand.z,
      axisAX: cand.axisAX,
      axisAZ: cand.axisAZ,
      axisBX: cand.axisBX,
      axisBZ: cand.axisBZ,
      halfWA,
      halfWB,
      stopDistA,
      stopDistB,
      isSignalized: false,
      phaseSec: 0,
      stateA: 'red',
      stateB: 'red',
      matsA: null,
      matsB: null,
    };
  }

  /**
   * Detect real street intersections around `(focusX, focusZ)` and build Montreal horizontal
   * traffic lights (arterial) or Québec `ARRÊT` stop signs (minor/neighborhood), plus crosswalks.
   */
  sync(roads: RoadSegmentIndex[], focusX: number, focusZ: number): void {
    const key = computeRoadsKey(roads);
    const moved = Math.hypot(focusX - this.lastFocusX, focusZ - this.lastFocusZ);
    if (key === this.lastRoadsKey && moved < 22 && this.intersections.length > 0) {
      return;
    }

    this.lastRoadsKey = key;
    this.lastFocusX = focusX;
    this.lastFocusZ = focusZ;

    this.ensureSharedAssets();
    this.clearActiveMeshes();

    if (roads.length === 0) return;

    const candidates = this.detectCandidates(roads, focusX, focusZ);
    if (candidates.length === 0) return;

    const paintPos: number[] = [];
    const paintNorm: number[] = [];
    const paintUv: number[] = [];
    const paintIdx: number[] = [];

    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      const interId = `${Math.round(cand.x)}_${Math.round(cand.z)}`;
      if (cand.isSignalized) {
        this.intersections.push(
          this.buildSignalizedIntersection(cand, interId, paintPos, paintNorm, paintUv, paintIdx),
        );
      } else {
        this.intersections.push(
          this.buildStopSignIntersection(cand, interId, paintPos, paintNorm, paintUv, paintIdx),
        );
      }
    }

    if (paintIdx.length > 0) {
      const paintGeo = new THREE.BufferGeometry();
      paintGeo.setAttribute('position', new THREE.Float32BufferAttribute(paintPos, 3));
      paintGeo.setAttribute('normal', new THREE.Float32BufferAttribute(paintNorm, 3));
      paintGeo.setAttribute('uv', new THREE.Float32BufferAttribute(paintUv, 2));
      paintGeo.setIndex(paintIdx);
      const paintMesh = new THREE.Mesh(paintGeo, this.paintMat);
      paintMesh.receiveShadow = true;
      this.root.add(paintMesh);
      this.disposables.push(paintGeo);
    }
  }

  /**
   * Advance all signal clocks and update active lens emissive states.
   * Zero allocations per frame.
   */
  update(dt: number): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const step = dt > 0.25 ? 0.25 : dt;

    for (let i = 0; i < this.intersections.length; i++) {
      const inter = this.intersections[i];
      if (!inter.isSignalized || !inter.matsA || !inter.matsB) continue;

      let p = inter.phaseSec + step;
      if (p >= FULL_CYCLE_SEC) p -= FULL_CYCLE_SEC;
      inter.phaseSec = p;

      let nextA: LampState;
      let nextB: LampState;
      if (p < GREEN_SEC) {
        nextA = 'green';
        nextB = 'red';
      } else if (p < GREEN_SEC + AMBER_SEC) {
        nextA = 'amber';
        nextB = 'red';
      } else if (p < HALF_CYCLE_SEC) {
        nextA = 'red';
        nextB = 'red';
      } else {
        const p2 = p - HALF_CYCLE_SEC;
        if (p2 < GREEN_SEC) {
          nextA = 'red';
          nextB = 'green';
        } else if (p2 < GREEN_SEC + AMBER_SEC) {
          nextA = 'red';
          nextB = 'amber';
        } else {
          nextA = 'red';
          nextB = 'red';
        }
      }

      if (nextA !== inter.stateA || nextB !== inter.stateB) {
        inter.stateA = nextA;
        inter.stateB = nextB;
        applySignalMats(inter.matsA, nextA, nextB === 'red' && nextA === 'green');
        applySignalMats(inter.matsB, nextB, nextA === 'red' && nextB === 'green');
      }
    }
  }

  /**
   * Fast distance/dot check for vehicles approaching a stop line along `(fwdX, fwdZ)`.
   */
  isRedOrStop(x: number, z: number, fwdX: number, fwdZ: number): 'green' | 'red' | 'stop' {
    const fLen = Math.hypot(fwdX, fwdZ);
    if (fLen < 1e-4) return 'green';
    const fx = fwdX / fLen;
    const fz = fwdZ / fLen;

    for (let i = 0; i < this.intersections.length; i++) {
      const inter = this.intersections[i];
      const dx = inter.x - x;
      const dz = inter.z - z;
      if (dx > 34 || dx < -34 || dz > 34 || dz < -34) continue;

      const dotA = fx * inter.axisAX + fz * inter.axisAZ;
      const dotB = fx * inter.axisBX + fz * inter.axisBZ;
      const absA = dotA < 0 ? -dotA : dotA;
      const absB = dotB < 0 ? -dotB : dotB;
      if (absA < 0.7 && absB < 0.7) continue;

      const useA = absA >= absB;
      const sign = useA ? (dotA >= 0 ? 1 : -1) : (dotB >= 0 ? 1 : -1);
      const ax = (useA ? inter.axisAX : inter.axisBX) * sign;
      const az = (useA ? inter.axisAZ : inter.axisBZ) * sign;
      const rx = -az;
      const rz = ax;

      const ahead = dx * ax + dz * az;
      const latRaw = dx * rx + dz * rz;
      const lat = latRaw < 0 ? -latRaw : latRaw;
      const halfRoad = useA ? inter.halfWA : inter.halfWB;
      if (lat > halfRoad + 2.2) continue;

      const stopDist = useA ? inter.stopDistA : inter.stopDistB;
      const distToStop = ahead - stopDist;
      if (distToStop < 0.0 || distToStop > 12.5) continue;

      if (!inter.isSignalized) {
        return 'stop';
      }

      const st = useA ? inter.stateA : inter.stateB;
      if (st === 'red') return 'red';
      if (st === 'amber' && distToStop >= 2.0) return 'red';
    }

    return 'green';
  }

  /**
   * Returns true when pedestrians crossing along `(crossDirX, crossDirZ)` have a safe walk phase.
   */
  isWalkGreen(x: number, z: number, crossDirX: number, crossDirZ: number): boolean {
    const cLen = Math.hypot(crossDirX, crossDirZ);
    if (cLen < 1e-4) return true;
    const cx = crossDirX / cLen;
    const cz = crossDirZ / cLen;

    let best: ActiveIntersection | null = null;
    let bestDist = 30.0;
    for (let i = 0; i < this.intersections.length; i++) {
      const inter = this.intersections[i];
      const d = Math.hypot(inter.x - x, inter.z - z);
      if (d < bestDist) {
        bestDist = d;
        best = inter;
      }
    }

    if (!best) return true;
    if (!best.isSignalized) return true;

    const absA = Math.abs(cx * best.axisAX + cz * best.axisAZ);
    const absB = Math.abs(cx * best.axisBX + cz * best.axisBZ);

    // Crossing along Axis A traverses Road B -> safe when Road B is red & parallel Road A is green
    if (absA >= absB) {
      return best.stateB === 'red' && best.stateA === 'green';
    }
    // Crossing along Axis B traverses Road A -> safe when Road A is red & parallel Road B is green
    return best.stateA === 'red' && best.stateB === 'green';
  }

  /**
   * Returns active zebra crosswalk endpoints for road-crossing pedestrians.
   */
  getCrosswalks(): readonly CrosswalkSpot[] {
    return this.crosswalks;
  }

  /**
   * Cleanly dispose all geometries, materials, and textures owned by this manager.
   */
  dispose(): void {
    this.clearActiveMeshes();
    if (!this.sharedInitialized) return;
    this.sharedInitialized = false;

    this.poleMat.dispose();
    this.galvPostMat.dispose();
    this.housingMat.dispose();
    this.yellowBorderMat.dispose();
    this.pushBtnMat.dispose();
    this.signBackMat.dispose();
    this.arretFrontMat.dispose();
    this.paintMat.dispose();
    this.arretTex?.dispose();
    this.walkTex?.dispose();
    this.handTex?.dispose();
    this.arretTex = null;
    this.walkTex = null;
    this.handTex = null;

    this.mastPoleGeo.dispose();
    this.mastBaseGeo.dispose();
    this.armUnitGeo.dispose();
    this.dropRodGeo.dispose();
    this.housingGeo.dispose();
    this.borderGeo.dispose();
    this.visorGeo.dispose();
    this.redLensGeo.dispose();
    this.amberLensGeo.dispose();
    this.greenLensGeo.dispose();
    this.pedBoxGeo.dispose();
    this.pedLensGeo.dispose();
    this.pushBtnGeo.dispose();
    this.stopPostGeo.dispose();
    this.arretFaceGeo.dispose();
    this.arretBackGeo.dispose();
  }
}
