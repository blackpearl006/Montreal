import * as THREE from 'three';
import type { TerrainSampler } from './terrain';
import type { RoadSegmentIndex } from './chunkBuilder';
import { isInOldPortWater, isOnOldPortQuayDeck, OLD_PORT_QUAY_Y } from './oldPort';
import { HumanModelLibrary, type RealisticHumanRig } from './humanModels';

export interface NpcBixiManagerOptions {
  isLowQuality?: boolean;
  targetCount?: number;
}

interface NpcCyclistAgent {
  root: THREE.Group;
  frontWheel: THREE.Group;
  rearWheel: THREE.Group;
  crankAssembly: THREE.Group;
  rider: RealisticHumanRig;
  seg: RoadSegmentIndex;
  t: number;
  dir: 1 | -1;
  sideOffset: number;
  speedMs: number;
  curSpeedMs: number;
  wheelAngle: number;
  phase: number;
  waveTimer: number;
  isEbike: boolean;
}

const DEFAULT_TARGET_NPC_BIXIS = 15;
const EVICT_RADIUS_M = 240;

function createNpcBixiBadgeTexture(isEbike: boolean): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = isEbike ? '#0077ed' : '#d92d38';
  ctx.fillRect(0, 0, 128, 64);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isEbike ? 'BIXI E' : 'BIXI', 64, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Shared lightweight fleet of diverse young Montréalers riding Classic (grey/crimson)
 * and Electric (blue) BIXI bikes across protected bike lanes and city streets.
 */
export class NpcBixiManager {
  readonly root = new THREE.Group();

  private readonly terrain: TerrainSampler;
  private readonly humanLib: HumanModelLibrary;
  private readonly isLowQuality: boolean;
  private readonly targetCount: number;
  private readonly agents: NpcCyclistAgent[] = [];
  private spawnSeq = 0;

  // Shared bike geometries & materials (zero per-bike allocation overhead)
  private readonly tireGeo: THREE.TorusGeometry;
  private readonly sidewallGeo: THREE.TorusGeometry;
  private readonly rimGeo: THREE.TorusGeometry;
  private readonly hubGeo: THREE.CylinderGeometry;
  private readonly spokeGeo: THREE.BoxGeometry;
  private readonly frameGeo: THREE.TubeGeometry;
  private readonly headTubeGeo: THREE.CylinderGeometry;
  private readonly forkGeo: THREE.CylinderGeometry;
  private readonly stayGeo: THREE.CylinderGeometry;
  private readonly seatPostGeo: THREE.CylinderGeometry;
  private readonly saddleGeo: THREE.SphereGeometry;
  private readonly fenderGeo: THREE.TorusGeometry;
  private readonly skirtGeo: THREE.PlaneGeometry;
  private readonly basketGeo: THREE.BoxGeometry;
  private readonly plateGeo: THREE.BoxGeometry;
  private readonly barGeo: THREE.TubeGeometry;
  private readonly gripGeo: THREE.CylinderGeometry;
  private readonly stemGeo: THREE.CylinderGeometry;
  private readonly crankArmGeo: THREE.BoxGeometry;
  private readonly pedalGeo: THREE.BoxGeometry;
  private readonly tailLightGeo: THREE.BoxGeometry;
  private readonly headLightGeo: THREE.CylinderGeometry;

  private readonly classicFrameMat: THREE.MeshStandardMaterial;
  private readonly ebikeFrameMat: THREE.MeshStandardMaterial;
  private readonly classicBadgeMat: THREE.MeshStandardMaterial;
  private readonly ebikeBadgeMat: THREE.MeshStandardMaterial;
  private readonly alloyMat: THREE.MeshStandardMaterial;
  private readonly darkMetalMat: THREE.MeshStandardMaterial;
  private readonly rubberMat: THREE.MeshStandardMaterial;
  private readonly sidewallMat: THREE.MeshStandardMaterial;
  private readonly tailLightMat: THREE.MeshBasicMaterial;
  private readonly headLightMat: THREE.MeshBasicMaterial;
  private readonly ownedTextures: THREE.CanvasTexture[] = [];
  private disposed = false;

  constructor(terrain: TerrainSampler, opts?: NpcBixiManagerOptions) {
    this.terrain = terrain;
    this.isLowQuality = Boolean(opts?.isLowQuality);
    this.targetCount = opts?.targetCount ?? DEFAULT_TARGET_NPC_BIXIS;
    this.humanLib = new HumanModelLibrary({ isLowQuality: this.isLowQuality });

    this.tireGeo = new THREE.TorusGeometry(0.335, 0.035, 8, 22);
    this.tireGeo.rotateY(Math.PI / 2);
    this.sidewallGeo = new THREE.TorusGeometry(0.315, 0.005, 5, 20);
    this.sidewallGeo.rotateY(Math.PI / 2);
    this.rimGeo = new THREE.TorusGeometry(0.296, 0.013, 6, 20);
    this.rimGeo.rotateY(Math.PI / 2);
    this.hubGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.095, 8);
    this.hubGeo.rotateZ(Math.PI / 2);
    this.spokeGeo = new THREE.BoxGeometry(0.006, 0.56, 0.006);

    const frameCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.79, -0.42),
      new THREE.Vector3(0, 0.56, -0.18),
      new THREE.Vector3(0, 0.33, 0.14),
      new THREE.Vector3(0, 0.68, 0.31),
    ]);
    this.frameGeo = new THREE.TubeGeometry(frameCurve, 18, 0.042, 8, false);
    this.headTubeGeo = new THREE.CylinderGeometry(0.034, 0.038, 0.24, 8);
    this.forkGeo = new THREE.CylinderGeometry(0.015, 0.013, 0.56, 6);
    this.stayGeo = new THREE.CylinderGeometry(0.012, 0.013, 0.44, 6);
    this.seatPostGeo = new THREE.CylinderGeometry(0.019, 0.021, 0.34, 8);
    this.saddleGeo = new THREE.SphereGeometry(0.11, 8, 7);
    this.saddleGeo.scale(1.0, 0.38, 1.15);
    this.fenderGeo = new THREE.TorusGeometry(0.378, 0.024, 6, 16, Math.PI * 1.05);
    this.fenderGeo.rotateY(Math.PI / 2);
    this.skirtGeo = new THREE.PlaneGeometry(0.4, 0.17);
    this.basketGeo = new THREE.BoxGeometry(0.32, 0.095, 0.25);
    this.plateGeo = new THREE.BoxGeometry(0.2, 0.075, 0.018);

    const barCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.34, 1.09, -0.22),
      new THREE.Vector3(-0.22, 1.12, -0.34),
      new THREE.Vector3(0.0, 1.12, -0.37),
      new THREE.Vector3(0.22, 1.12, -0.34),
      new THREE.Vector3(0.34, 1.09, -0.22),
    ]);
    this.barGeo = new THREE.TubeGeometry(barCurve, 18, 0.013, 6, false);
    this.gripGeo = new THREE.CylinderGeometry(0.021, 0.021, 0.12, 8);
    this.gripGeo.rotateZ(Math.PI / 2);
    this.stemGeo = new THREE.CylinderGeometry(0.022, 0.026, 0.33, 8);
    this.crankArmGeo = new THREE.BoxGeometry(0.018, 0.155, 0.024);
    this.pedalGeo = new THREE.BoxGeometry(0.088, 0.022, 0.072);
    this.tailLightGeo = new THREE.BoxGeometry(0.042, 0.068, 0.026);
    this.headLightGeo = new THREE.CylinderGeometry(0.024, 0.024, 0.036, 8);
    this.headLightGeo.rotateX(Math.PI / 2);

    this.classicFrameMat = new THREE.MeshStandardMaterial({
      color: 0x4b5563,
      roughness: 0.38,
      metalness: 0.36,
    });
    this.ebikeFrameMat = new THREE.MeshStandardMaterial({
      color: 0x0077ed,
      roughness: 0.32,
      metalness: 0.3,
    });
    const classicTex = createNpcBixiBadgeTexture(false);
    const ebikeTex = createNpcBixiBadgeTexture(true);
    if (classicTex) this.ownedTextures.push(classicTex);
    if (ebikeTex) this.ownedTextures.push(ebikeTex);
    this.classicBadgeMat = new THREE.MeshStandardMaterial(
      classicTex ? { map: classicTex, roughness: 0.4 } : { color: 0xd92d38, roughness: 0.4 },
    );
    this.ebikeBadgeMat = new THREE.MeshStandardMaterial(
      ebikeTex ? { map: ebikeTex, roughness: 0.38 } : { color: 0x0077ed, roughness: 0.38 },
    );
    this.alloyMat = new THREE.MeshStandardMaterial({
      color: 0xcbd2da,
      roughness: 0.3,
      metalness: 0.78,
    });
    this.darkMetalMat = new THREE.MeshStandardMaterial({
      color: 0x22262e,
      roughness: 0.45,
      metalness: 0.5,
    });
    this.rubberMat = new THREE.MeshStandardMaterial({ color: 0x191c21, roughness: 0.88 });
    this.sidewallMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.45 });
    this.tailLightMat = new THREE.MeshBasicMaterial({ color: 0xff2d2d });
    this.headLightMat = new THREE.MeshBasicMaterial({ color: 0xfff5d6 });
  }

  get activeCount(): number {
    return this.agents.length;
  }

  private buildWheel(): THREE.Group {
    const grp = new THREE.Group();
    const tire = new THREE.Mesh(this.tireGeo, this.rubberMat);
    tire.castShadow = !this.isLowQuality;
    const rim = new THREE.Mesh(this.rimGeo, this.alloyMat);
    const hub = new THREE.Mesh(this.hubGeo, this.darkMetalMat);
    grp.add(tire, rim, hub);
    for (const sx of [-0.028, 0.028]) {
      const sw = new THREE.Mesh(this.sidewallGeo, this.sidewallMat);
      sw.position.x = sx;
      grp.add(sw);
    }
    for (let i = 0; i < 3; i++) {
      const sp = new THREE.Mesh(this.spokeGeo, this.alloyMat);
      sp.rotation.x = (i / 3) * Math.PI;
      grp.add(sp);
    }
    return grp;
  }

  private buildNpcCyclist(seed: number, isEbike: boolean): Omit<
    NpcCyclistAgent,
    'seg' | 't' | 'dir' | 'sideOffset' | 'speedMs' | 'curSpeedMs' | 'wheelAngle' | 'phase' | 'waveTimer'
  > {
    const root = new THREE.Group();
    const frameMat = isEbike ? this.ebikeFrameMat : this.classicFrameMat;
    const badgeMat = isEbike ? this.ebikeBadgeMat : this.classicBadgeMat;

    const frontWheel = this.buildWheel();
    frontWheel.position.set(0, 0.335, -0.58);
    const rearWheel = this.buildWheel();
    rearWheel.position.set(0, 0.335, 0.57);
    root.add(frontWheel, rearWheel);

    const frame = new THREE.Mesh(this.frameGeo, frameMat);
    frame.castShadow = !this.isLowQuality;
    const headTube = new THREE.Mesh(this.headTubeGeo, frameMat);
    headTube.position.set(0, 0.77, -0.43);
    headTube.rotation.x = 0.22;
    const stem = new THREE.Mesh(this.stemGeo, this.darkMetalMat);
    stem.position.set(0, 0.96, -0.41);
    stem.rotation.x = 0.22;
    const bar = new THREE.Mesh(this.barGeo, this.alloyMat);
    root.add(frame, headTube, stem, bar);

    for (const side of [-1, 1]) {
      const fork = new THREE.Mesh(this.forkGeo, frameMat);
      fork.position.set(side * 0.06, 0.57, -0.51);
      fork.rotation.x = 0.23;
      const stay = new THREE.Mesh(this.stayGeo, frameMat);
      stay.position.set(side * 0.068, 0.5, 0.45);
      stay.rotation.x = -0.68;
      const grip = new THREE.Mesh(this.gripGeo, this.rubberMat);
      grip.position.set(side * 0.295, 1.104, -0.265);
      grip.rotation.y = side * -0.78;
      const skirt = new THREE.Mesh(this.skirtGeo, badgeMat);
      skirt.position.set(side * 0.072, 0.52, 0.65);
      skirt.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      root.add(fork, stay, grip, skirt);
    }

    const seatPost = new THREE.Mesh(this.seatPostGeo, this.alloyMat);
    seatPost.position.set(0, 0.82, 0.355);
    seatPost.rotation.x = -0.24;
    const saddle = new THREE.Mesh(this.saddleGeo, this.rubberMat);
    saddle.position.set(0, 0.99, 0.39);
    const rearFender = new THREE.Mesh(this.fenderGeo, this.darkMetalMat);
    rearFender.position.set(0, 0.335, 0.57);
    const tailLight = new THREE.Mesh(this.tailLightGeo, this.tailLightMat);
    tailLight.position.set(0, 0.5, 0.945);
    const basket = new THREE.Mesh(this.basketGeo, this.darkMetalMat);
    basket.position.set(0, 0.9, -0.58);
    const plate = new THREE.Mesh(this.plateGeo, badgeMat);
    plate.position.set(0, 0.91, -0.715);
    const headLight = new THREE.Mesh(this.headLightGeo, this.headLightMat);
    headLight.position.set(0, 0.91, -0.73);
    root.add(seatPost, saddle, rearFender, tailLight, basket, plate, headLight);

    const crankAssembly = new THREE.Group();
    crankAssembly.position.set(0, 0.335, 0.14);
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(this.crankArmGeo, this.alloyMat);
      arm.position.set(side * 0.095, side * 0.07, 0);
      const pedal = new THREE.Mesh(this.pedalGeo, this.rubberMat);
      pedal.position.set(side * 0.145, side * 0.145, 0);
      crankAssembly.add(arm, pedal);
    }
    root.add(crankAssembly);

    // Realistic young Montreal rider on the NPC BIXI
    const rider = this.humanLib.createHuman({
      seed,
      forCyclist: true,
      allowCap: false,
    });
    // Seat rider cleanly on the saddle facing -Z (bike forward direction)
    rider.group.rotation.y = Math.PI;
    rider.group.position.set(0, 0, 0);
    // Keep pelvis seated on saddle (y=0.98, z=0.35 in bike space -> z=-0.35 in rotated rider space!)
    rider.pelvisMesh.position.set(0, 0.96, -0.35);
    rider.upperBody.position.set(0, 0.96, -0.35);
    rider.upperBody.rotation.x = 0.34; // leans forward toward +Z in rotated rider space (-Z bike front!)
    rider.headGroup.rotation.x = -0.28; // looks up straight ahead!
    rider.leftHip.position.set(-0.12, 0.94, -0.34);
    rider.rightHip.position.set(0.12, 0.94, -0.34);
    // Arms reaching cleanly forward onto BIXI handlebar grips with natural bent elbows
    rider.leftShoulder.rotation.set(-1.12, -0.14, -0.18);
    rider.leftElbow.rotation.x = -0.45;
    rider.rightShoulder.rotation.set(-1.12, 0.14, 0.18);
    rider.rightElbow.rotation.x = -0.45;
    root.add(rider.group);

    this.applyPedalPose(rider, 0);
    return { root, frontWheel, rearWheel, crankAssembly, rider, isEbike };
  }

  private applyPedalPose(rider: RealisticHumanRig, crankAngle: number): void {
    // 2-bone pedaling leg IK in rider local frame (+Z = forward toward bike front)
    const L1 = 0.39;
    const L2 = 0.41;
    const solve = (
      side: -1 | 1,
      hip: THREE.Group,
      knee: THREE.Group,
      foot: THREE.Group,
    ) => {
      // Bike crank at (0, 0.335, 0.14) -> rotated 180deg around Y: (0, 0.335, -0.14)
      // Wait: rider group is rotated Y=PI, so bike (y, z) maps to rider (y, -z)!
      const y0 = side * 0.145;
      const pedalY = 0.335 + y0 * Math.cos(crankAngle);
      const bikePedalZ = 0.14 + y0 * Math.sin(crankAngle);
      const targetZ = -bikePedalZ;
      const targetY = pedalY + 0.045;
      const dy = targetY - hip.position.y;
      const dz = targetZ - hip.position.z;
      const d = Math.max(0.05, Math.min(L1 + L2 - 0.005, Math.hypot(dy, dz)));
      // In rider frame, forward is +Z so atan2(dz, -dy) tilts thigh forward via negative X rotation
      const phi = Math.atan2(dz, -dy);
      const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
      const cosB = Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)));
      const rx1 = -(phi + Math.acos(cosA));
      const rx2 = Math.PI - Math.acos(cosB);
      hip.rotation.x = rx1;
      knee.rotation.x = rx2;
      foot.rotation.x = -(rx1 + rx2);
    };
    solve(-1, rider.leftHip, rider.leftKnee, rider.leftFoot);
    solve(1, rider.rightHip, rider.rightKnee, rider.rightFoot);
  }

  private isEligibleSegment(seg: RoadSegmentIndex): boolean {
    if (seg.kind === 0) return false; // never on highways
    if (seg.x1 > 2400 || seg.x2 > 2400) return false; // exclude F1 track
    if (Math.hypot(seg.x2 - seg.x1, seg.z2 - seg.z1) < 16) return false;
    for (const f of [0, 0.25, 0.5, 0.75, 1]) {
      const sx = seg.x1 + (seg.x2 - seg.x1) * f;
      const sz = seg.z1 + (seg.z2 - seg.z1) * f;
      if (isInOldPortWater(sx, sz, this.terrain.getHeight(sx, sz))) return false;
    }
    return true;
  }

  private sampleGroundY(x: number, z: number): number {
    const raw = this.terrain.getHeight(x, z);
    return isOnOldPortQuayDeck(x, z) ? Math.max(raw, OLD_PORT_QUAY_Y) : raw;
  }

  sync(roads: RoadSegmentIndex[], focusX: number, focusZ: number): void {
    // Evict cyclists far from focus
    for (let i = this.agents.length - 1; i >= 0; i--) {
      const a = this.agents[i];
      if (Math.hypot(a.root.position.x - focusX, a.root.position.z - focusZ) > EVICT_RADIUS_M) {
        this.root.remove(a.root);
        this.agents.splice(i, 1);
      }
    }

    if (roads.length === 0 || this.agents.length >= this.targetCount) return;

    const candidates: Array<{ seg: RoadSegmentIndex; weight: number }> = [];
    for (let i = 0; i < roads.length; i++) {
      const seg = roads[i];
      const mx = (seg.x1 + seg.x2) * 0.5;
      const mz = (seg.z1 + seg.z2) * 0.5;
      const d = Math.hypot(mx - focusX, mz - focusZ);
      if (d < 10 || d > 195) continue;
      if (!this.isEligibleSegment(seg)) continue;
      // Strongly prefer protected bike lanes / promenades (kind 4/5)
      const weight = seg.kind >= 4 ? 2.5 : 1.0;
      candidates.push({ seg, weight });
    }
    if (candidates.length === 0) return;

    let totalWeight = 0;
    for (const c of candidates) totalWeight += c.weight;

    let guard = 0;
    while (this.agents.length < this.targetCount && guard++ < 60) {
      let r = Math.random() * totalWeight;
      let picked = candidates[0].seg;
      for (const c of candidates) {
        r -= c.weight;
        if (r <= 0) {
          picked = c.seg;
          break;
        }
      }

      const tInit = 0.1 + Math.random() * 0.8;
      const dir: 1 | -1 = Math.random() > 0.5 ? 1 : -1;
      const segWidth = (picked as RoadSegmentIndex & { widthM?: number }).widthM ?? 9;
      const sideOffset = picked.kind >= 4 ? 0.9 : Math.max(1.2, segWidth * 0.5 - 1.1);
      const dx = picked.x2 - picked.x1;
      const dz = picked.z2 - picked.z1;
      const len = Math.max(1, Math.hypot(dx, dz));
      const rightX = (-dz / len) * dir;
      const rightZ = (dx / len) * dir;
      const sx = picked.x1 + dx * tInit + rightX * sideOffset;
      const sz = picked.z1 + dz * tInit + rightZ * sideOffset;

      // Ensure clear spacing from existing NPC cyclists
      let tooClose = false;
      for (const other of this.agents) {
        if (Math.hypot(other.root.position.x - sx, other.root.position.z - sz) < 12) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;

      const seq = this.spawnSeq++;
      const isEbike = seq % 3 === 1; // ~33% Electric Blue E-BIXI, ~67% Classic Grey/Crimson BIXI
      const built = this.buildNpcCyclist(seq * 13 + 7, isEbike);
      const baseSpeed = isEbike ? 5.1 + Math.random() * 1.3 : 4.2 + Math.random() * 1.4;
      const sy = this.sampleGroundY(sx, sz) + 0.14;
      built.root.position.set(sx, sy, sz);
      this.root.add(built.root);

      this.agents.push({
        ...built,
        seg: picked,
        t: tInit,
        dir,
        sideOffset,
        speedMs: baseSpeed,
        curSpeedMs: baseSpeed,
        wheelAngle: Math.random() * Math.PI * 2,
        phase: Math.random() * Math.PI * 2,
        waveTimer: 0,
      });
    }
  }

  private findConnectedNext(
    roads: readonly RoadSegmentIndex[],
    endX: number,
    endZ: number,
    current: RoadSegmentIndex,
    fwdX: number,
    fwdZ: number,
  ): { seg: RoadSegmentIndex; dir: 1 | -1 } | null {
    let best: { seg: RoadSegmentIndex; dir: 1 | -1; dot: number } | null = null;
    for (let i = 0; i < roads.length; i++) {
      const cand = roads[i];
      if (cand === current || !this.isEligibleSegment(cand)) continue;
      const d1 = Math.hypot(cand.x1 - endX, cand.z1 - endZ);
      const d2 = Math.hypot(cand.x2 - endX, cand.z2 - endZ);
      if (d1 > 6.5 && d2 > 6.5) continue;
      const cdx = cand.x2 - cand.x1;
      const cdz = cand.z2 - cand.z1;
      const clen = Math.max(1, Math.hypot(cdx, cdz));
      const cDir: 1 | -1 = d1 <= d2 ? 1 : -1;
      const dot = ((cdx * cDir) / clen) * fwdX + ((cdz * cDir) / clen) * fwdZ;
      if (dot < -0.35) continue;
      if (!best || dot > best.dot) {
        best = { seg: cand, dir: cDir, dot };
      }
    }
    return best ? { seg: best.seg, dir: best.dir } : null;
  }

  update(params: {
    dt: number;
    now: number;
    riderX: number;
    riderZ: number;
    bellJustRung?: boolean;
    roads?: readonly RoadSegmentIndex[];
  }): void {
    const { dt, now, riderX, riderZ, bellJustRung = false, roads = [] } = params;
    const clampedDt = Math.min(0.05, Math.max(0, dt));
    const tSec = now * 0.001;

    for (let i = 0; i < this.agents.length; i++) {
      const a = this.agents[i];
      const dx = a.seg.x2 - a.seg.x1;
      const dz = a.seg.z2 - a.seg.z1;
      const len = Math.max(1, Math.hypot(dx, dz));
      const fwdX = (dx / len) * a.dir;
      const fwdZ = (dz / len) * a.dir;

      const curX = a.root.position.x;
      const curZ = a.root.position.z;
      const distPlayer = Math.hypot(curX - riderX, curZ - riderZ);
      const targetSpeed = distPlayer < 5.5 ? a.speedMs * 0.42 : a.speedMs;
      a.curSpeedMs += (targetSpeed - a.curSpeedMs) * Math.min(1, clampedDt * 5);

      if (bellJustRung && distPlayer < 20) {
        a.waveTimer = 2.0;
      }

      a.t += (a.dir * a.curSpeedMs * clampedDt) / len;
      if (a.t > 0.98 || a.t < 0.02) {
        const endX = a.t > 0.98 ? a.seg.x2 : a.seg.x1;
        const endZ = a.t > 0.98 ? a.seg.z2 : a.seg.z1;
        const next = roads.length > 0 ? this.findConnectedNext(roads, endX, endZ, a.seg, fwdX, fwdZ) : null;
        if (next) {
          a.seg = next.seg;
          a.dir = next.dir;
          a.t = next.dir === 1 ? 0.03 : 0.97;
          const sw = (next.seg as RoadSegmentIndex & { widthM?: number }).widthM ?? 9;
          a.sideOffset = next.seg.kind >= 4 ? 0.9 : Math.max(1.2, sw * 0.5 - 1.1);
        } else {
          a.t = Math.max(0.02, Math.min(0.98, a.t));
          a.dir = (a.dir * -1) as 1 | -1;
        }
      }

      const ndx = a.seg.x2 - a.seg.x1;
      const ndz = a.seg.z2 - a.seg.z1;
      const nlen = Math.max(1, Math.hypot(ndx, ndz));
      const nfwdX = (ndx / nlen) * a.dir;
      const nfwdZ = (ndz / nlen) * a.dir;
      const nrightX = -nfwdZ;
      const nrightZ = nfwdX;

      const x = a.seg.x1 + ndx * a.t + nrightX * a.sideOffset;
      const z = a.seg.z1 + ndz * a.t + nrightZ * a.sideOffset;
      const y = this.sampleGroundY(x, z) + 0.14;
      const yF = this.sampleGroundY(x + nfwdX * 0.7, z + nfwdZ * 0.7);
      const yR = this.sampleGroundY(x - nfwdX * 0.7, z - nfwdZ * 0.7);
      const pitch = Math.max(-0.26, Math.min(0.26, Math.atan2(yF - yR, 1.4)));
      // Bike forward is -Z -> yaw = atan2(-fwdX, -fwdZ)
      const yaw = Math.atan2(-nfwdX, -nfwdZ);

      a.root.position.set(x, y, z);
      a.root.rotation.set(pitch, yaw, 0, 'YXZ');

      a.wheelAngle -= (a.curSpeedMs * clampedDt) / 0.335;
      a.frontWheel.rotation.x = a.wheelAngle;
      a.rearWheel.rotation.x = a.wheelAngle;
      a.crankAssembly.rotation.x -= a.curSpeedMs * clampedDt * 1.45;
      this.applyPedalPose(a.rider, a.crankAssembly.rotation.x);

      if (a.waveTimer > 0) {
        a.waveTimer = Math.max(0, a.waveTimer - clampedDt);
        a.rider.headGroup.rotation.y = Math.sin(tSec * 3.5 + a.phase) * 0.25;
        a.rider.rightShoulder.rotation.set(-2.05, 0.15, 0.2);
        a.rider.rightElbow.rotation.x = -0.35 + Math.sin(tSec * 12) * 0.22;
      } else {
        a.rider.headGroup.rotation.y = Math.sin(tSec * 0.7 + a.phase) * 0.08;
        a.rider.rightShoulder.rotation.set(-1.12, 0.14, 0.18);
        a.rider.rightElbow.rotation.x = -0.45;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.root.clear();
    this.agents.length = 0;
    this.humanLib.dispose();

    const geos = [
      this.tireGeo,
      this.sidewallGeo,
      this.rimGeo,
      this.hubGeo,
      this.spokeGeo,
      this.frameGeo,
      this.headTubeGeo,
      this.forkGeo,
      this.stayGeo,
      this.seatPostGeo,
      this.saddleGeo,
      this.fenderGeo,
      this.skirtGeo,
      this.basketGeo,
      this.plateGeo,
      this.barGeo,
      this.gripGeo,
      this.stemGeo,
      this.crankArmGeo,
      this.pedalGeo,
      this.tailLightGeo,
      this.headLightGeo,
    ];
    for (const g of geos) g.dispose();
    for (const t of this.ownedTextures) t.dispose();
    const mats = [
      this.classicFrameMat,
      this.ebikeFrameMat,
      this.classicBadgeMat,
      this.ebikeBadgeMat,
      this.alloyMat,
      this.darkMetalMat,
      this.rubberMat,
      this.sidewallMat,
      this.tailLightMat,
      this.headLightMat,
    ];
    for (const m of mats) m.dispose();
  }
}
