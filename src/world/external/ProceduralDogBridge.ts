import * as THREE from 'three';
import {
  DogModelLibrary,
  type ArticulatedDogRig,
  type DogBreed,
} from '../dogModels';

/**
 * Compatibility bridge wrapping `DogModelLibrary`.
 *
 * All organic Catmull-Rom lofting, volumetric fur-tuft sculpting, procedural directional
 * hair textures, flexible spine articulation, and 2-segment analytical-IK legs now live
 * directly inside `DogModelLibrary` (instant synchronous availability with per-breed
 * cached geometries, zero async pop-in, and full Node/Vitest safety).
 */

export interface ProceduralDogBridgeOptions {
  isLowQuality?: boolean;
}

export interface ProceduralDogHandle {
  /** Scene root group matching ArticulatedDogRig.group. */
  group: THREE.Group;
  /** World-aligned collar attachment point in dog local space (for leashes). */
  collarLocalPos: THREE.Vector3;
  /** Underlying sculpted articulated dog rig (joint & IK controller). */
  rig: ArticulatedDogRig;
  breed: DogBreed;
  seed: number;
  /** Always true: sculpted organic lofted coat & fur tufts are built synchronously. */
  enhanced: boolean;
  /** Optional leash mesh attached by attachLeash(). */
  leashMesh: THREE.Mesh | null;
}

export class ProceduralDogBridge {
  readonly fallbackLib: DogModelLibrary;
  private disposed = false;

  constructor(opts?: ProceduralDogBridgeOptions) {
    this.fallbackLib = new DogModelLibrary({ isLowQuality: Boolean(opts?.isLowQuality) });
  }

  get isReady(): boolean {
    return !this.disposed && typeof window !== 'undefined';
  }

  /**
   * Create an articulated organic dog handle immediately.
   */
  createDogMesh(breed: DogBreed, seed: number): ProceduralDogHandle {
    const rig = this.fallbackLib.createDog(breed, seed);
    return {
      group: rig.group,
      collarLocalPos: rig.collarLocalPos,
      rig,
      breed,
      seed,
      enhanced: true,
      leashMesh: null,
    };
  }

  /**
   * Attach a slender leather leash connecting the owner's hand to the dog's collar.
   */
  attachLeash(
    parentGroup: THREE.Group,
    handle: ProceduralDogHandle,
    handLocalPos: THREE.Vector3,
  ): THREE.Mesh {
    const mesh = this.fallbackLib.attachLeash(parentGroup, handle.rig, handLocalPos);
    handle.leashMesh = mesh;
    return mesh;
  }

  /**
   * Animate speed-locked diagonal trot, idle breathing, or natural seated pose.
   */
  animate(
    handle: ProceduralDogHandle,
    phase: number,
    speedFactor: number,
    seated = false,
  ): void {
    this.fallbackLib.animateDog(handle.rig, phase, speedFactor, seated);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.fallbackLib.dispose();
  }
}
