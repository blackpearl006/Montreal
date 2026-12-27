import * as THREE from 'three';

export type DogBreed =
  | 'golden-retriever'
  | 'french-bulldog'
  | 'siberian-husky'
  | 'corgi'
  | 'poodle'
  | 'dachshund'
  | 'shiba-inu'
  | 'border-collie';

export const DOG_BREEDS: readonly DogBreed[] = [
  'golden-retriever',
  'french-bulldog',
  'siberian-husky',
  'corgi',
  'poodle',
  'dachshund',
  'shiba-inu',
  'border-collie',
];

export interface DogBreedSpec {
  breed: DogBreed;
  label: string;
  bodyColor: number;
  chestColor: number;
  earColor: number;
  bodyLength: number;
  bodyHeight: number;
  bodyWidth: number;
  legHeight: number;
  legRadius: number;
  headRadius: number;
  snoutLength: number;
  earStyle: 'floppy' | 'bat' | 'pointed' | 'long-flop' | 'semi-flop';
  tailStyle: 'feathered' | 'nub' | 'curled' | 'pom' | 'slim';
  collarY: number;
  collarZ: number;
  hasPuffChest?: boolean;
  hasMask?: boolean;
  scale: number;
}

const BREED_SPECS: Record<DogBreed, DogBreedSpec> = {
  'golden-retriever': {
    breed: 'golden-retriever',
    label: 'Golden Retriever',
    bodyColor: 0xdcb06c,
    chestColor: 0xf2dfb8,
    earColor: 0xc99652,
    bodyLength: 0.68,
    bodyHeight: 0.28,
    bodyWidth: 0.26,
    legHeight: 0.34,
    legRadius: 0.044,
    headRadius: 0.135,
    snoutLength: 0.13,
    earStyle: 'floppy',
    tailStyle: 'feathered',
    collarY: 0.52,
    collarZ: 0.31,
    scale: 1.0,
  },
  'french-bulldog': {
    breed: 'french-bulldog',
    label: 'French Bulldog',
    bodyColor: 0xd8ba94,
    chestColor: 0xf1ece2,
    earColor: 0x2a2420,
    bodyLength: 0.38,
    bodyHeight: 0.22,
    bodyWidth: 0.23,
    legHeight: 0.19,
    legRadius: 0.04,
    headRadius: 0.13,
    snoutLength: 0.045,
    earStyle: 'bat',
    tailStyle: 'nub',
    collarY: 0.33,
    collarZ: 0.18,
    hasMask: true,
    scale: 0.96,
  },
  'siberian-husky': {
    breed: 'siberian-husky',
    label: 'Siberian Husky',
    bodyColor: 0x2f3540,
    chestColor: 0xf4f6f8,
    earColor: 0x2a2f38,
    bodyLength: 0.66,
    bodyHeight: 0.27,
    bodyWidth: 0.25,
    legHeight: 0.37,
    legRadius: 0.042,
    headRadius: 0.13,
    snoutLength: 0.135,
    earStyle: 'pointed',
    tailStyle: 'curled',
    collarY: 0.54,
    collarZ: 0.31,
    scale: 1.02,
  },
  corgi: {
    breed: 'corgi',
    label: 'Corgi',
    bodyColor: 0xd47b38,
    chestColor: 0xf8f4ec,
    earColor: 0xc26c2d,
    bodyLength: 0.54,
    bodyHeight: 0.2,
    bodyWidth: 0.22,
    legHeight: 0.15,
    legRadius: 0.036,
    headRadius: 0.118,
    snoutLength: 0.1,
    earStyle: 'bat',
    tailStyle: 'nub',
    collarY: 0.31,
    collarZ: 0.26,
    scale: 0.96,
  },
  poodle: {
    breed: 'poodle',
    label: 'Poodle',
    bodyColor: 0xe6c49e,
    chestColor: 0xf5efe6,
    earColor: 0xd8b186,
    bodyLength: 0.52,
    bodyHeight: 0.22,
    bodyWidth: 0.2,
    legHeight: 0.34,
    legRadius: 0.032,
    headRadius: 0.112,
    snoutLength: 0.115,
    earStyle: 'floppy',
    tailStyle: 'pom',
    collarY: 0.5,
    collarZ: 0.24,
    hasPuffChest: true,
    scale: 0.96,
  },
  dachshund: {
    breed: 'dachshund',
    label: 'Dachshund',
    bodyColor: 0x5c341f,
    chestColor: 0xa86f42,
    earColor: 0x452516,
    bodyLength: 0.56,
    bodyHeight: 0.15,
    bodyWidth: 0.16,
    legHeight: 0.11,
    legRadius: 0.028,
    headRadius: 0.095,
    snoutLength: 0.12,
    earStyle: 'long-flop',
    tailStyle: 'slim',
    collarY: 0.23,
    collarZ: 0.26,
    scale: 0.94,
  },
  'shiba-inu': {
    breed: 'shiba-inu',
    label: 'Shiba Inu',
    bodyColor: 0xd27f3b,
    chestColor: 0xf5eee0,
    earColor: 0xb96829,
    bodyLength: 0.5,
    bodyHeight: 0.22,
    bodyWidth: 0.21,
    legHeight: 0.27,
    legRadius: 0.034,
    headRadius: 0.118,
    snoutLength: 0.095,
    earStyle: 'pointed',
    tailStyle: 'curled',
    collarY: 0.43,
    collarZ: 0.24,
    scale: 0.95,
  },
  'border-collie': {
    breed: 'border-collie',
    label: 'Border Collie',
    bodyColor: 0x1b1e23,
    chestColor: 0xf6f7f9,
    earColor: 0x1b1e23,
    bodyLength: 0.62,
    bodyHeight: 0.24,
    bodyWidth: 0.23,
    legHeight: 0.34,
    legRadius: 0.038,
    headRadius: 0.122,
    snoutLength: 0.125,
    earStyle: 'semi-flop',
    tailStyle: 'feathered',
    collarY: 0.5,
    collarZ: 0.28,
    scale: 1.0,
  },
};

const COLLAR_COLORS = [0xd92d38, 0x0ea5e9, 0x16a34a, 0xd4af37, 0x9333ea] as const;

export interface ArticulatedDogRig {
  group: THREE.Group;
  bodyGroup: THREE.Group;
  headGroup: THREE.Group;
  tailPivot: THREE.Group;
  /** [frontLeft, frontRight, backLeft, backRight] */
  legs: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  breed: DogBreed;
  baseBodyY: number;
  collarLocalPos: THREE.Vector3;
  leashMesh: THREE.Mesh | null;
}

export interface DogModelLibraryOptions {
  isLowQuality?: boolean;
}

/**
 * Shared library of 8 recognizable articulated dog breeds spanning tiny Dachshunds
 * & Corgis to Golden Retrievers & Siberian Huskies, with wagging tails, trotting legs & leashes.
 */
export class DogModelLibrary {
  private readonly isLowQuality: boolean;
  private readonly unitSphereGeo: THREE.SphereGeometry;
  private readonly unitCylinderGeo: THREE.CylinderGeometry;
  private readonly unitConeGeo: THREE.ConeGeometry;
  private readonly unitTorusGeo: THREE.TorusGeometry;
  private readonly eyeMat: THREE.MeshStandardMaterial;
  private readonly noseMat: THREE.MeshStandardMaterial;
  private readonly leashMat: THREE.MeshStandardMaterial;
  private readonly collarMats: THREE.MeshStandardMaterial[];
  private readonly breedMats = new Map<
    DogBreed,
    {
      body: THREE.MeshStandardMaterial;
      chest: THREE.MeshStandardMaterial;
      ear: THREE.MeshStandardMaterial;
    }
  >();
  private readonly ownedGeos: THREE.BufferGeometry[] = [];
  private disposed = false;

  constructor(opts?: DogModelLibraryOptions) {
    this.isLowQuality = Boolean(opts?.isLowQuality);
    this.unitSphereGeo = new THREE.SphereGeometry(1, 10, 8);
    this.unitCylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 8);
    this.unitConeGeo = new THREE.ConeGeometry(1, 1, 6);
    this.unitTorusGeo = new THREE.TorusGeometry(1, 0.24, 6, 12);
    this.eyeMat = new THREE.MeshStandardMaterial({ color: 0x16120f, roughness: 0.25 });
    this.noseMat = new THREE.MeshStandardMaterial({ color: 0x141214, roughness: 0.35 });
    this.leashMat = new THREE.MeshStandardMaterial({ color: 0x2b1e16, roughness: 0.78 });
    this.collarMats = COLLAR_COLORS.map(
      (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.1 }),
    );
  }

  private getBreedMats(spec: DogBreedSpec) {
    let entry = this.breedMats.get(spec.breed);
    if (!entry) {
      entry = {
        body: new THREE.MeshStandardMaterial({ color: spec.bodyColor, roughness: 0.84 }),
        chest: new THREE.MeshStandardMaterial({ color: spec.chestColor, roughness: 0.86 }),
        ear: new THREE.MeshStandardMaterial({ color: spec.earColor, roughness: 0.84 }),
      };
      this.breedMats.set(spec.breed, entry);
    }
    return entry;
  }

  createDog(breed: DogBreed, seed = 0): ArticulatedDogRig {
    const spec = BREED_SPECS[breed];
    const mats = this.getBreedMats(spec);
    const castShadow = !this.isLowQuality;

    const grp = new THREE.Group();
    grp.scale.setScalar(spec.scale);

    const bodyGroup = new THREE.Group();
    const baseBodyY = spec.legHeight + spec.bodyHeight * 0.42;
    bodyGroup.position.set(0, baseBodyY, 0);

    // Sculpted torso
    const torso = new THREE.Mesh(this.unitSphereGeo, mats.body);
    torso.scale.set(spec.bodyWidth * 0.56, spec.bodyHeight * 0.56, spec.bodyLength * 0.54);
    torso.castShadow = castShadow;
    bodyGroup.add(torso);

    // Lighter belly/chest feathering
    const chest = new THREE.Mesh(this.unitSphereGeo, mats.chest);
    chest.scale.set(spec.bodyWidth * 0.44, spec.bodyHeight * 0.44, spec.bodyLength * 0.24);
    chest.position.set(0, -spec.bodyHeight * 0.08, spec.bodyLength * 0.3);
    bodyGroup.add(chest);

    if (spec.hasPuffChest) {
      const puff = new THREE.Mesh(this.unitSphereGeo, mats.body);
      puff.scale.set(spec.bodyWidth * 0.62, spec.bodyHeight * 0.68, spec.bodyWidth * 0.56);
      puff.position.set(0, spec.bodyHeight * 0.16, spec.bodyLength * 0.28);
      puff.castShadow = castShadow;
      bodyGroup.add(puff);
    }

    // Articulated 4 legs anchored under torso so paws touch y = 0.000
    const hipY = spec.legHeight;
    const frontZ = spec.bodyLength * 0.3;
    const backZ = -spec.bodyLength * 0.29;
    const legX = spec.bodyWidth * 0.34;
    const makeLeg = (x: number, z: number, whitePaws: boolean) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, hipY, z);
      const legMesh = new THREE.Mesh(
        this.unitCylinderGeo,
        whitePaws ? mats.chest : mats.body,
      );
      legMesh.scale.set(spec.legRadius, spec.legHeight, spec.legRadius);
      legMesh.position.set(0, -spec.legHeight * 0.5, 0);
      legMesh.castShadow = castShadow;
      const paw = new THREE.Mesh(this.unitSphereGeo, whitePaws ? mats.chest : mats.body);
      paw.scale.set(spec.legRadius * 1.15, spec.legRadius * 0.72, spec.legRadius * 1.48);
      paw.position.set(0, -spec.legHeight + spec.legRadius * 0.62, spec.legRadius * 0.45);
      pivot.add(legMesh, paw);
      return pivot;
    };

    const hasWhitePaws =
      breed === 'corgi' || breed === 'siberian-husky' || breed === 'border-collie' || breed === 'shiba-inu';
    const fl = makeLeg(-legX, frontZ, hasWhitePaws);
    const fr = makeLeg(legX, frontZ, hasWhitePaws);
    const bl = makeLeg(-legX, backZ, hasWhitePaws);
    const br = makeLeg(legX, backZ, hasWhitePaws);
    grp.add(fl, fr, bl, br);

    // Head group attached above front chest
    const headGroup = new THREE.Group();
    const headY = spec.legHeight + spec.bodyHeight * 0.62 + spec.headRadius * 0.38;
    const headZ = spec.bodyLength * 0.42;
    headGroup.position.set(0, headY, headZ);

    const neck = new THREE.Mesh(this.unitCylinderGeo, mats.body);
    neck.scale.set(spec.headRadius * 0.62, spec.headRadius * 0.85, spec.headRadius * 0.62);
    neck.rotation.x = 0.45;
    neck.position.set(0, -spec.headRadius * 0.55, -spec.headRadius * 0.32);
    headGroup.add(neck);

    const skull = new THREE.Mesh(this.unitSphereGeo, mats.body);
    skull.scale.set(spec.headRadius * 0.96, spec.headRadius * 0.92, spec.headRadius * 1.0);
    skull.castShadow = castShadow;
    headGroup.add(skull);

    if (spec.hasPuffChest) {
      // Fluffy Poodle crown puff
      const crown = new THREE.Mesh(this.unitSphereGeo, mats.body);
      crown.scale.set(spec.headRadius * 0.95, spec.headRadius * 0.62, spec.headRadius * 0.95);
      crown.position.set(0, spec.headRadius * 0.72, -spec.headRadius * 0.05);
      headGroup.add(crown);
    }

    // Muzzle / snout
    const snoutMat =
      spec.hasMask
        ? mats.ear
        : breed === 'corgi' || breed === 'siberian-husky' || breed === 'shiba-inu' || breed === 'border-collie'
          ? mats.chest
          : mats.body;
    const snout = new THREE.Mesh(this.unitSphereGeo, snoutMat);
    snout.scale.set(spec.headRadius * 0.48, spec.headRadius * 0.4, spec.snoutLength * 0.75);
    snout.position.set(0, -spec.headRadius * 0.22, spec.headRadius * 0.78 + spec.snoutLength * 0.25);
    headGroup.add(snout);

    // Nose tip
    const nose = new THREE.Mesh(this.unitSphereGeo, this.noseMat);
    nose.scale.setScalar(spec.headRadius * 0.2);
    nose.position.set(0, -spec.headRadius * 0.14, spec.headRadius * 0.8 + spec.snoutLength * 0.85);
    headGroup.add(nose);

    // Expressive dark eyes
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(this.unitSphereGeo, this.eyeMat);
      eye.scale.setScalar(spec.headRadius * 0.14);
      eye.position.set(sx * spec.headRadius * 0.42, spec.headRadius * 0.14, spec.headRadius * 0.76);
      headGroup.add(eye);
    }

    // Breed-specific ears
    for (const sx of [-1, 1]) {
      const ear = new THREE.Mesh(
        spec.earStyle === 'pointed' || spec.earStyle === 'bat'
          ? this.unitConeGeo
          : this.unitSphereGeo,
        mats.ear,
      );
      if (spec.earStyle === 'pointed') {
        ear.scale.set(spec.headRadius * 0.34, spec.headRadius * 0.82, spec.headRadius * 0.2);
        ear.position.set(sx * spec.headRadius * 0.56, spec.headRadius * 0.92, -spec.headRadius * 0.12);
        ear.rotation.z = sx * -0.18;
      } else if (spec.earStyle === 'bat') {
        ear.scale.set(spec.headRadius * 0.46, spec.headRadius * 1.04, spec.headRadius * 0.18);
        ear.position.set(sx * spec.headRadius * 0.68, spec.headRadius * 0.92, -spec.headRadius * 0.08);
        ear.rotation.z = sx * -0.32;
      } else if (spec.earStyle === 'long-flop') {
        ear.scale.set(spec.headRadius * 0.3, spec.headRadius * 0.96, spec.headRadius * 0.44);
        ear.position.set(sx * spec.headRadius * 0.86, -spec.headRadius * 0.24, -spec.headRadius * 0.08);
        ear.rotation.z = sx * 0.18;
      } else if (spec.earStyle === 'semi-flop') {
        ear.scale.set(spec.headRadius * 0.36, spec.headRadius * 0.6, spec.headRadius * 0.32);
        ear.position.set(sx * spec.headRadius * 0.68, spec.headRadius * 0.6, -spec.headRadius * 0.14);
        ear.rotation.z = sx * -0.58;
      } else {
        // floppy (Golden, Poodle)
        ear.scale.set(spec.headRadius * 0.28, spec.headRadius * 0.72, spec.headRadius * 0.4);
        ear.position.set(sx * spec.headRadius * 0.84, -spec.headRadius * 0.06, -spec.headRadius * 0.14);
        ear.rotation.z = sx * 0.2;
      }
      headGroup.add(ear);
    }

    // Colorful collar ring
    const collarMat = this.collarMats[Math.abs(seed) % this.collarMats.length];
    const collar = new THREE.Mesh(this.unitTorusGeo, collarMat);
    collar.scale.set(spec.headRadius * 0.7, spec.headRadius * 0.7, spec.headRadius * 0.65);
    collar.rotation.x = Math.PI / 2 + 0.45;
    collar.position.set(0, -spec.headRadius * 0.65, -spec.headRadius * 0.32);
    headGroup.add(collar);

    grp.add(bodyGroup, headGroup);

    // Tail pivot on rear rump
    const tailPivot = new THREE.Group();
    tailPivot.position.set(0, baseBodyY + spec.bodyHeight * 0.22, -spec.bodyLength * 0.48);
    if (spec.tailStyle === 'nub') {
      const nub = new THREE.Mesh(this.unitSphereGeo, mats.body);
      nub.scale.setScalar(spec.headRadius * 0.34);
      nub.position.set(0, 0.02, -0.02);
      tailPivot.add(nub);
    } else if (spec.tailStyle === 'curled') {
      const curl = new THREE.Mesh(this.unitTorusGeo, mats.body);
      curl.scale.set(0.085, 0.085, 0.11);
      curl.rotation.y = Math.PI / 2;
      curl.position.set(0, 0.09, -0.02);
      tailPivot.add(curl);
    } else if (spec.tailStyle === 'pom') {
      const stem = new THREE.Mesh(this.unitCylinderGeo, mats.body);
      stem.scale.set(0.018, 0.14, 0.018);
      stem.rotation.x = -0.65;
      stem.position.set(0, 0.06, -0.05);
      const pom = new THREE.Mesh(this.unitSphereGeo, mats.chest);
      pom.scale.setScalar(0.055);
      pom.position.set(0, 0.115, -0.1);
      tailPivot.add(stem, pom);
    } else if (spec.tailStyle === 'feathered') {
      const tail = new THREE.Mesh(
        this.unitSphereGeo,
        breed === 'border-collie' ? mats.chest : mats.body,
      );
      tail.scale.set(0.042, 0.058, spec.bodyLength * 0.34);
      tail.rotation.x = 0.48;
      tail.position.set(0, 0.09, -spec.bodyLength * 0.24);
      tailPivot.add(tail);
    } else {
      const tail = new THREE.Mesh(this.unitCylinderGeo, mats.body);
      tail.scale.set(0.02, spec.bodyLength * 0.36, 0.02);
      tail.rotation.x = -0.82;
      tail.position.set(0, 0.06, -0.09);
      tailPivot.add(tail);
    }
    grp.add(tailPivot);

    return {
      group: grp,
      bodyGroup,
      headGroup,
      tailPivot,
      legs: [fl, fr, bl, br],
      breed,
      baseBodyY,
      collarLocalPos: new THREE.Vector3(0, spec.collarY * spec.scale, spec.collarZ * spec.scale),
      leashMesh: null,
    };
  }

  /**
   * Create a thin slender leather leash mesh connecting an owner's hand to the dog's collar.
   */
  attachLeash(
    parentGroup: THREE.Group,
    dog: ArticulatedDogRig,
    handLocalPos: THREE.Vector3,
  ): THREE.Mesh {
    const start = handLocalPos.clone();
    const end = dog.collarLocalPos.clone().add(dog.group.position);
    const mid = new THREE.Vector3().lerpVectors(start, end, 0.5);
    mid.y = Math.min(start.y, end.y) - 0.14;
    const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
    const geo = new THREE.TubeGeometry(curve, 10, 0.0085, 5, false);
    this.ownedGeos.push(geo);
    const mesh = new THREE.Mesh(geo, this.leashMat);
    dog.leashMesh = mesh;
    parentGroup.add(mesh);
    return mesh;
  }

  /**
   * Create a pre-allocated reusable catenary leash mesh in world space (updated in-place
   * with zero per-frame allocations via `updateLeash`).
   */
  createDynamicLeash(parentGroup: THREE.Group, dog: ArticulatedDogRig): THREE.Mesh {
    const segs = 10;
    const sides = 4;
    const vertCount = (segs + 1) * sides;
    const positions = new Float32Array(vertCount * 3);
    const indices: number[] = [];
    for (let i = 0; i < segs; i++) {
      const a = i * sides;
      const b = (i + 1) * sides;
      for (let s = 0; s < sides; s++) {
        const sNext = (s + 1) % sides;
        indices.push(a + s, b + s, a + sNext);
        indices.push(a + sNext, b + s, b + sNext);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.ownedGeos.push(geo);
    const mesh = new THREE.Mesh(geo, this.leashMat);
    mesh.frustumCulled = false;
    mesh.userData.leashSegs = segs;
    mesh.userData.leashSides = sides;
    dog.leashMesh = mesh;
    parentGroup.add(mesh);
    return mesh;
  }

  /**
   * Update a dynamic leash mesh in-place along a soft catenary between world `start` and `end`.
   */
  updateLeash(mesh: THREE.Mesh, start: THREE.Vector3, end: THREE.Vector3): void {
    const posAttr = mesh.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr) return;
    const arr = posAttr.array as Float32Array;
    const segs = (mesh.userData.leashSegs as number) || 10;
    const sides = (mesh.userData.leashSides as number) || 4;
    const r = 0.0085;
    const sag = Math.min(0.24, Math.max(0.06, start.distanceTo(end) * 0.14));
    const midX = (start.x + end.x) * 0.5;
    const midY = Math.min(start.y, end.y) - sag;
    const midZ = (start.z + end.z) * 0.5;

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const inv = 1 - t;
      const px = inv * inv * start.x + 2 * inv * t * midX + t * t * end.x;
      const py = inv * inv * start.y + 2 * inv * t * midY + t * t * end.y;
      const pz = inv * inv * start.z + 2 * inv * t * midZ + t * t * end.z;

      const base = i * sides * 3;
      arr[base] = px + r;
      arr[base + 1] = py;
      arr[base + 2] = pz;
      arr[base + 3] = px;
      arr[base + 4] = py + r;
      arr[base + 5] = pz;
      arr[base + 6] = px - r;
      arr[base + 7] = py;
      arr[base + 8] = pz;
      arr[base + 9] = px;
      arr[base + 10] = py - r;
      arr[base + 11] = pz;
    }
    posAttr.needsUpdate = true;
  }

  /**
   * Animate trotting diagonal leg pairs, tail wag, playful bounce, or cute sitting pose.
   */
  animateDog(rig: ArticulatedDogRig, phase: number, speedFactor: number, seated = false): void {
    const [fl, fr, bl, br] = rig.legs;
    if (seated) {
      rig.bodyGroup.rotation.x = -0.52;
      rig.bodyGroup.position.y = rig.baseBodyY - 0.06;
      fl.rotation.x = -0.1;
      fr.rotation.x = -0.1;
      bl.rotation.x = 1.25;
      br.rotation.x = 1.25;
      rig.tailPivot.rotation.y = Math.sin(phase * 1.9) * 0.42;
      rig.headGroup.rotation.z = Math.sin(phase * 0.8) * 0.12;
      return;
    }
    const swing = Math.sin(phase) * 0.55 * speedFactor;
    fl.rotation.x = swing;
    br.rotation.x = swing;
    fr.rotation.x = -swing;
    bl.rotation.x = -swing;
    rig.bodyGroup.rotation.x = Math.cos(phase * 2) * 0.04 * speedFactor;
    rig.bodyGroup.position.y = rig.baseBodyY + Math.abs(Math.sin(phase)) * 0.025 * speedFactor;
    rig.tailPivot.rotation.y = Math.sin(phase * 2.4) * 0.48;
    rig.headGroup.rotation.x = Math.sin(phase * 1.3) * 0.06;
    rig.headGroup.rotation.z = Math.sin(phase * 0.7) * 0.08;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.unitSphereGeo.dispose();
    this.unitCylinderGeo.dispose();
    this.unitConeGeo.dispose();
    this.unitTorusGeo.dispose();
    for (const g of this.ownedGeos) g.dispose();
    this.ownedGeos.length = 0;
    this.eyeMat.dispose();
    this.noseMat.dispose();
    this.leashMat.dispose();
    for (const m of this.collarMats) m.dispose();
    for (const entry of this.breedMats.values()) {
      entry.body.dispose();
      entry.chest.dispose();
      entry.ear.dispose();
    }
    this.breedMats.clear();
  }
}
