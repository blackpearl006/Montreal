import * as THREE from 'three';
import { isInOldPortWater, isOnOldPortQuayDeck, OLD_PORT_QUAY_Y } from '../oldPort';

interface GullAgent {
  cx: number;
  cz: number;
  baseY: number;
  radius: number;
  speed: number;
  phase: number;
  scale: number;
  bobAmp: number;
}

interface PigeonAgent {
  homeX: number;
  homeZ: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  peckPhase: number;
  flutterTimer: number; // > 0 when startled by cyclist
  flutterVx: number;
  flutterVz: number;
  baseGroundY: number;
}

const GULL_FLOCKS: ReadonlyArray<{ cx: number; cz: number; alt: number; count: number; radius: number }> = [
  // La Grande Roue & Old Port / Bassin Bonsecours
  { cx: 1482.3, cz: -355.6, alt: 46, count: 16, radius: 68 },
  // Old Montreal shoreline / Place Jacques-Cartier
  { cx: 1285.0, cz: -395.0, alt: 42, count: 10, radius: 75 },
  // Old Port Science Centre & Clock Tower harbor sky
  { cx: 1320.0, cz: 20.0, alt: 38, count: 8, radius: 65 },
  // Lachine Canal waterfront
  { cx: 690.0, cz: 1695.0, alt: 28, count: 10, radius: 85 },
  // Mount Royal / Kondiaronk lookout thermals
  { cx: -1450.0, cz: 110.0, alt: 62, count: 9, radius: 90 },
];

const PIGEON_PLAZAS: ReadonlyArray<{ x: number; z: number; count: number; spread: number }> = [
  // Place Jacques-Cartier / Rue Saint-Paul Est
  { x: 1154.7, z: -311.2, count: 18, spread: 18 },
  // Complexe Desjardins / Place des Arts plaza
  { x: 180.0, z: -290.0, count: 14, spread: 18 },
  // McGill University Lower Field
  { x: -640.0, z: 95.0, count: 14, spread: 22 },
  // Concordia University Guy-Concordia plaza
  { x: -835.0, z: 940.0, count: 12, spread: 18 },
  // Downtown Square Dorchester / McGill College
  { x: -195.0, z: 340.0, count: 10, spread: 14 },
  // Old Port paved west promenade by La Grande Roue footbridge (dry!)
  { x: 1410.0, z: -362.0, count: 8, spread: 10 },
  // Montreal Science Centre & IMAX®TELUS plaza (dry quay!)
  { x: 1266.0, z: 24.0, count: 8, spread: 12 },
];

function buildGullGeometry(): THREE.BufferGeometry {
  // Clean sculpted swept-wing seagull silhouette (body along -Z, wings along ±X)
  const positions = new Float32Array([
    // Fuselage triangle fan
    0.0, 0.04, -0.32,   -0.09, 0.0, 0.05,    0.09, 0.0, 0.05,
    0.0, 0.04, -0.32,    0.09, 0.0, 0.05,    0.0, 0.08, 0.02,
    0.0, 0.04, -0.32,    0.0, 0.08, 0.02,   -0.09, 0.0, 0.05,
    // Tail fan
    0.0, 0.03, 0.04,    -0.11, 0.02, 0.30,   0.11, 0.02, 0.30,
    // Left inner wing
    -0.07, 0.03, -0.10, -0.46, 0.10, -0.02, -0.07, 0.02, 0.12,
    -0.07, 0.02, 0.12,  -0.46, 0.10, -0.02, -0.42, 0.08, 0.14,
    // Left outer wingtip (swept back)
    -0.46, 0.10, -0.02, -0.92, -0.04, 0.22, -0.42, 0.08, 0.14,
    // Right inner wing
    0.07, 0.03, -0.10,   0.07, 0.02, 0.12,   0.46, 0.10, -0.02,
    0.07, 0.02, 0.12,    0.42, 0.08, 0.14,   0.46, 0.10, -0.02,
    // Right outer wingtip
    0.46, 0.10, -0.02,   0.42, 0.08, 0.14,   0.92, -0.04, 0.22,
  ]);
  const colors = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const absX = Math.abs(positions[i]);
    const isTip = absX > 0.72;
    const isWingTop = absX > 0.15;
    if (isTip) {
      // Iconic black seagull wingtips
      colors[i] = 0.14;
      colors[i + 1] = 0.16;
      colors[i + 2] = 0.20;
    } else if (isWingTop) {
      // Soft slate-grey mantle
      colors[i] = 0.74;
      colors[i + 1] = 0.78;
      colors[i + 2] = 0.84;
    } else {
      // Crisp bright white body & tail
      colors[i] = 0.96;
      colors[i + 1] = 0.97;
      colors[i + 2] = 0.98;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function buildPigeonGeometry(): THREE.BufferGeometry {
  // Compact city pigeon silhouette (~0.34m) with wings along ±X for fluttering
  const positions = new Float32Array([
    // Body diamond
    0.0, 0.18, -0.17,   -0.08, 0.12, 0.02,   0.08, 0.12, 0.02,
    0.0, 0.18, -0.17,    0.08, 0.12, 0.02,   0.0, 0.22, 0.0,
    0.0, 0.18, -0.17,    0.0, 0.22, 0.0,    -0.08, 0.12, 0.02,
    // Tail
    0.0, 0.15, 0.02,    -0.07, 0.10, 0.21,   0.07, 0.10, 0.21,
    // Wings (flap via vertex shader around x=±0.06)
    -0.06, 0.16, -0.05, -0.29, 0.20, 0.04,  -0.06, 0.14, 0.09,
    0.06, 0.16, -0.05,   0.06, 0.14, 0.09,   0.29, 0.20, 0.04,
  ]);
  const colors = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const z = positions[i + 2];
    const absX = Math.abs(positions[i]);
    if (z < -0.1) {
      // Iridescent teal-grey neck/head
      colors[i] = 0.26;
      colors[i + 1] = 0.36;
      colors[i + 2] = 0.38;
    } else if (absX > 0.2) {
      // Dark wing bars
      colors[i] = 0.22;
      colors[i + 1] = 0.24;
      colors[i + 2] = 0.28;
    } else {
      // Classic slate-grey Montreal pigeon
      colors[i] = 0.50;
      colors[i + 1] = 0.53;
      colors[i + 2] = 0.58;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Zero-GC GPU-instanced Montreal wildlife system:
 * - 45 soaring St. Lawrence seagulls over La Grande Roue, Old Port, Lachine Canal & Mount Royal
 * - 78 pecking/fluttering city pigeons across major landmark plazas (startle when you ride close!)
 */
export class BirdsSystem {
  readonly group = new THREE.Group();
  private readonly gullMesh: THREE.InstancedMesh;
  private readonly pigeonMesh: THREE.InstancedMesh;
  private readonly gullMat: THREE.MeshStandardMaterial;
  private readonly pigeonMat: THREE.MeshStandardMaterial;
  private readonly gulls: GullAgent[] = [];
  private readonly pigeons: PigeonAgent[] = [];
  private readonly gullUniforms = { uBirdTime: { value: 0 } };
  private readonly pigeonUniforms = { uBirdTime: { value: 0 } };
  private readonly dummy = new THREE.Object3D();
  private elapsed = 0;

  constructor(sampleGroundY: (x: number, z: number) => number) {
    this.group.name = 'montreal-birds';

    // 1. Seagulls (vertex-shader wing flapping with zero CPU vertex updates)
    const gullGeo = buildGullGeometry();
    this.gullMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.78,
      metalness: 0.0,
    });
    this.gullMat.customProgramCacheKey = () => 'mtl-gull-flap-v1';
    this.gullMat.onBeforeCompile = (shader) => {
      shader.uniforms.uBirdTime = this.gullUniforms.uBirdTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uBirdTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  float wingAmt = smoothstep(0.08, 0.85, abs(transformed.x));
  float phase = 0.0;
  #ifdef USE_INSTANCING
    phase = dot(instanceMatrix[3].xz, vec2(0.17, 0.23));
  #endif
  float flap = sin(uBirdTime * 5.2 + phase) * 0.28 + 0.06;
  transformed.y += flap * wingAmt;
}`,
        );
    };

    for (const flock of GULL_FLOCKS) {
      const groundH = sampleGroundY(flock.cx, flock.cz);
      for (let i = 0; i < flock.count; i++) {
        const seed = (i * 1.6180339 + flock.cx * 0.013) % 1;
        this.gulls.push({
          cx: flock.cx + (Math.sin(i * 4.1) * 14),
          cz: flock.cz + (Math.cos(i * 3.7) * 14),
          baseY: Math.max(groundH + 22, flock.alt) + (i % 5) * 4.5,
          radius: flock.radius * (0.45 + seed * 0.75),
          speed: (0.14 + (i % 4) * 0.035) * (i % 2 === 0 ? 1 : -1),
          phase: (i / flock.count) * Math.PI * 2,
          scale: 0.9 + (i % 3) * 0.16,
          bobAmp: 1.4 + (i % 3) * 0.7,
        });
      }
    }

    this.gullMesh = new THREE.InstancedMesh(gullGeo, this.gullMat, this.gulls.length);
    this.gullMesh.frustumCulled = false;
    this.group.add(this.gullMesh);

    // 2. City pigeons on plazas (startle & burst into the air when rider approaches within 7m!)
    const pigeonGeo = buildPigeonGeometry();
    this.pigeonMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
      roughness: 0.85,
      metalness: 0.0,
    });
    this.pigeonMat.customProgramCacheKey = () => 'mtl-pigeon-flap-v1';
    this.pigeonMat.onBeforeCompile = (shader) => {
      shader.uniforms.uBirdTime = this.pigeonUniforms.uBirdTime;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uBirdTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  float wingAmt = smoothstep(0.08, 0.28, abs(transformed.x));
  float phase = 0.0;
  float py = 0.0;
  #ifdef USE_INSTANCING
    phase = dot(instanceMatrix[3].xz, vec2(0.7, 0.9));
    py = instanceMatrix[3].y;
  #endif
  float flap = sin(uBirdTime * 16.0 + phase) * 0.14;
  // Active frantic flapping primarily while airborne (y offset)
  transformed.y += flap * wingAmt * 0.85;
}`,
        );
    };

    for (const plaza of PIGEON_PLAZAS) {
      for (let i = 0; i < plaza.count; i++) {
        const ang = (i / plaza.count) * Math.PI * 2 + (i % 3) * 0.4;
        const rad = 2.0 + ((i * 7.3) % plaza.spread);
        let px = plaza.x + Math.cos(ang) * rad;
        let pz = plaza.z + Math.sin(ang) * rad;
        let rawY = sampleGroundY(px, pz);
        if (isInOldPortWater(px, pz, rawY)) {
          px = plaza.x;
          pz = plaza.z;
          rawY = sampleGroundY(px, pz);
        }
        const gy = isOnOldPortQuayDeck(px, pz) ? Math.max(rawY, OLD_PORT_QUAY_Y) : rawY;
        this.pigeons.push({
          homeX: px,
          homeZ: pz,
          x: px,
          y: gy,
          z: pz,
          yaw: (i * 2.1) % (Math.PI * 2),
          peckPhase: (i * 1.37) % (Math.PI * 2),
          flutterTimer: 0,
          flutterVx: 0,
          flutterVz: 0,
          baseGroundY: gy,
        });
      }
    }

    this.pigeonMesh = new THREE.InstancedMesh(pigeonGeo, this.pigeonMat, this.pigeons.length);
    this.pigeonMesh.frustumCulled = false;
    this.group.add(this.pigeonMesh);

    this.update(0.016, 0, 0, false);
  }

  get gullCount(): number {
    return this.gulls.length;
  }

  get pigeonCount(): number {
    return this.pigeons.length;
  }

  update(dt: number, riderX: number, riderZ: number, reducedMotion = false): void {
    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    if (!reducedMotion) {
      this.elapsed += safeDt;
      this.gullUniforms.uBirdTime.value = this.elapsed;
      this.pigeonUniforms.uBirdTime.value = this.elapsed;
    }

    const dummy = this.dummy;

    // Update soaring seagulls
    for (let i = 0; i < this.gulls.length; i++) {
      const g = this.gulls[i];
      const ang = g.phase + this.elapsed * g.speed;
      const x = g.cx + Math.cos(ang) * g.radius;
      const z = g.cz + Math.sin(ang) * g.radius;
      const y = g.baseY + Math.sin(this.elapsed * 0.8 + g.phase) * g.bobAmp;
      const tangentX = -Math.sin(ang) * Math.sign(g.speed);
      const tangentZ = Math.cos(ang) * Math.sign(g.speed);
      const yaw = Math.atan2(-tangentX, -tangentZ);
      const bank = g.speed > 0 ? -0.22 : 0.22;

      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, bank);
      dummy.scale.setScalar(g.scale);
      dummy.updateMatrix();
      this.gullMesh.setMatrixAt(i, dummy.matrix);
    }
    this.gullMesh.instanceMatrix.needsUpdate = true;

    // Update pecking & startled fluttering pigeons
    for (let i = 0; i < this.pigeons.length; i++) {
      const p = this.pigeons[i];
      const dx = p.x - riderX;
      const dz = p.z - riderZ;
      const distSq = dx * dx + dz * dz;

      if (!reducedMotion && p.flutterTimer <= 0 && distSq < 49.0) {
        // Startled burst away from BIXI bike!
        const dist = Math.max(0.5, Math.sqrt(distSq));
        p.flutterTimer = 2.6 + (i % 3) * 0.6;
        p.flutterVx = (dx / dist) * 5.2 + Math.sin(i * 3.1) * 1.4;
        p.flutterVz = (dz / dist) * 5.2 + Math.cos(i * 2.7) * 1.4;
        p.yaw = Math.atan2(-p.flutterVx, -p.flutterVz);
      }

      if (p.flutterTimer > 0 && !reducedMotion) {
        p.flutterTimer -= safeDt;
        const arc = Math.sin(Math.min(1, p.flutterTimer / 2.6) * Math.PI);
        p.x += p.flutterVx * safeDt;
        p.z += p.flutterVz * safeDt;
        p.y = p.baseGroundY + arc * 4.8;
        dummy.rotation.set(arc * 0.22, p.yaw, Math.sin(this.elapsed * 12 + i) * 0.14);
        if (p.flutterTimer <= 0) {
          // Gently return to home plaza spot once flutter completes
          p.x = p.homeX;
          p.z = p.homeZ;
          p.y = p.baseGroundY;
        }
      } else {
        // Ground pecking bob
        const peck = Math.max(0, Math.sin(this.elapsed * 4.4 + p.peckPhase)) * 0.32;
        dummy.rotation.set(-peck, p.yaw + Math.sin(this.elapsed * 0.5 + i) * 0.15, 0);
      }

      dummy.position.set(p.x, p.y, p.z);
      dummy.scale.setScalar(1.0);
      dummy.updateMatrix();
      this.pigeonMesh.setMatrixAt(i, dummy.matrix);
    }
    this.pigeonMesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.gullMesh.geometry.dispose();
    this.gullMat.dispose();
    this.pigeonMesh.geometry.dispose();
    this.pigeonMat.dispose();
  }
}
