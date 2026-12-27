import * as THREE from 'three';

function createBixiBadgeTexture(isEbike: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = isEbike ? '#0077ed' : '#d92d38';
  ctx.fillRect(0, 0, 256, 96);

  // Subtle brushed sheen
  const grad = ctx.createLinearGradient(0, 0, 0, 96);
  grad.addColorStop(0, 'rgba(255,255,255,0.18)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0)');
  grad.addColorStop(1, 'rgba(0,0,0,0.18)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 96);

  // Clean white BIXI wordmark
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 50px -apple-system, BlinkMacSystemFont, "SF Pro Display", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(isEbike ? 'BIXI ⚡' : 'BIXI', 128, 50);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createShifterWindowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#181a1f';
  ctx.fillRect(0, 0, 128, 64);
  ctx.strokeStyle = '#475569';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 120, 56);
  // Gear numbers 1 2 3 with red indicator needle on 2
  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 22px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('1   2   3', 64, 34);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(61, 8, 6, 14);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createEbikeConsoleTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 160;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#14171d';
  ctx.fillRect(0, 0, 160, 96);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, 152, 88);

  // Iconic BIXI E-Bike 4 green battery LED bars
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = '#34d399';
    ctx.fillRect(22 + i * 30, 32, 22, 32);
  }
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 13px -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('E-BIXI', 80, 20);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createDiscRotorTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size * 0.5;

  // Brushed stainless steel radial metallic base
  const rad = ctx.createRadialGradient(c, c, 12, c, c, 62);
  rad.addColorStop(0.0, '#475569');
  rad.addColorStop(0.42, '#64748b');
  rad.addColorStop(0.48, '#cbd5e1');
  rad.addColorStop(0.75, '#e2e8f0');
  rad.addColorStop(1.0, '#94a3b8');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric brake-pad wear rings
  ctx.strokeStyle = 'rgba(30, 41, 59, 0.16)';
  ctx.lineWidth = 1.5;
  for (const r of [36, 44, 52, 58]) {
    ctx.beginPath();
    ctx.arc(c, c, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Drilled cooling ventilation slots around outer braking track
  ctx.fillStyle = '#1e242d';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const x1 = c + Math.cos(a) * 49;
    const y1 = c + Math.sin(a) * 49;
    ctx.beginPath();
    ctx.arc(x1, y1, 3.2, 0, Math.PI * 2);
    ctx.fill();

    const a2 = a + Math.PI / 12;
    const x2 = c + Math.cos(a2) * 41;
    const y2 = c + Math.sin(a2) * 41;
    ctx.beginPath();
    ctx.arc(x2, y2, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // 6 dark spider cutout windows in inner carrier
  ctx.fillStyle = '#181c24';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(c + Math.cos(a) * 23, c + Math.sin(a) * 23, 5.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Authentic sculpted 3D Montreal BIXI bicycle:
 *  - Classic BIXI: Anodized Midnight Grey hydroformed boomerang aluminum frame + clearcoat sheen + crimson accents
 *  - Electric BIXI (E): Vibrant Electric Blue clearcoated frame + illuminated 4-LED battery cockpit display
 *  - Authentic frame-mounted open tubular front cargo rack with crossed bungee cords & convex-lens LED headlamps
 *  - Swept cruiser handlebars with ribbed grips, squeeze brake levers, curved brake/shifter cables, rotary bell & 3-speed shifter
 *  - 12 radial wire spokes & metallic disc brake rotors on both wheels, rear skirt guard, chainguard, spinning cranks & taillight
 */
export class BixiBikeRig {
  readonly root = new THREE.Group();
  readonly bodyLeanGroup = new THREE.Group();
  readonly frontAssembly = new THREE.Group();
  readonly frontWheel = new THREE.Group();
  readonly rearWheel = new THREE.Group();
  readonly crankAssembly = new THREE.Group();
  readonly leftBrakeLever = new THREE.Group();
  readonly rightBrakeLever = new THREE.Group();
  readonly bellRingMesh: THREE.Mesh;
  readonly ebikeConsole: THREE.Mesh;
  readonly riderGroup = new THREE.Group();
  private readonly riderHead = new THREE.Group();
  private readonly leftHip = new THREE.Group();
  private readonly rightHip = new THREE.Group();
  private readonly leftKnee = new THREE.Group();
  private readonly rightKnee = new THREE.Group();
  private readonly leftShoe = new THREE.Group();
  private readonly rightShoe = new THREE.Group();
  private readonly leftArm = new THREE.Mesh();
  private readonly rightArm = new THREE.Mesh();
  private readonly leftForearm = new THREE.Mesh();
  private readonly rightForearm = new THREE.Mesh();
  private readonly leftElbow = new THREE.Mesh();
  private readonly rightElbow = new THREE.Mesh();
  private readonly leftHand = new THREE.Mesh();
  private readonly rightHand = new THREE.Mesh();

  readonly frameMat: THREE.MeshPhysicalMaterial;
  readonly accentMat: THREE.MeshStandardMaterial;
  readonly bungeeMat: THREE.MeshStandardMaterial;
  readonly badgeMat: THREE.MeshStandardMaterial;

  private readonly classicBadgeTex: THREE.CanvasTexture;
  private readonly ebikeBadgeTex: THREE.CanvasTexture;
  private readonly ownedTextures: THREE.Texture[] = [];
  private wheelAngle = 0;
  private bellJiggle = 0;
  private brakePull = 0;
  private disposed = false;

  constructor() {
    this.root.add(this.bodyLeanGroup);

    // 1. Soft elliptical ground contact shadow right under the tires
    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 128;
    shadowCanvas.height = 128;
    const sctx = shadowCanvas.getContext('2d')!;
    const grad = sctx.createRadialGradient(64, 64, 6, 64, 64, 58);
    grad.addColorStop(0, 'rgba(10, 15, 24, 0.46)');
    grad.addColorStop(0.55, 'rgba(10, 15, 24, 0.2)');
    grad.addColorStop(1, 'rgba(10, 15, 24, 0)');
    sctx.fillStyle = grad;
    sctx.fillRect(0, 0, 128, 128);
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    this.ownedTextures.push(shadowTex);
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 2.15),
      new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(0, 0.045, 0.04);
    this.root.add(shadowPlane);

    // 2. Authentic Montreal BIXI PBR Materials
    // Classic = Midnight Grey anodized metallic clearcoat; E-Bike = Electric Blue (#0077ed)
    this.frameMat = new THREE.MeshPhysicalMaterial({
      color: 0x4b5563,
      metalness: 0.28,
      roughness: 0.34,
      clearcoat: 0.65,
      clearcoatRoughness: 0.22,
    });
    this.accentMat = new THREE.MeshStandardMaterial({
      color: 0xd92d38, // BIXI signature red (switches to bright electric cyan-blue on E-Bike)
      roughness: 0.32,
      metalness: 0.25,
    });
    this.bungeeMat = new THREE.MeshStandardMaterial({
      color: 0xd92d38,
      roughness: 0.72,
      metalness: 0.05,
    });

    const satinAlloyMat = new THREE.MeshStandardMaterial({
      color: 0xcbd2da,
      roughness: 0.26,
      metalness: 0.82,
    });
    const stainlessSpokeMat = new THREE.MeshStandardMaterial({
      color: 0xdde3ea,
      roughness: 0.2,
      metalness: 0.9,
    });
    const rotorTex = createDiscRotorTexture();
    this.ownedTextures.push(rotorTex);
    const discRotorMat = new THREE.MeshStandardMaterial({
      map: rotorTex,
      color: 0xdde4ec,
      roughness: 0.22,
      metalness: 0.92,
    });
    const darkAnodizedMat = new THREE.MeshStandardMaterial({
      color: 0x22262e,
      roughness: 0.42,
      metalness: 0.55,
    });
    const cableMat = new THREE.MeshStandardMaterial({
      color: 0x15181e,
      roughness: 0.46,
      metalness: 0.16,
    });
    const rubberMat = new THREE.MeshStandardMaterial({
      color: 0x191c21,
      roughness: 0.88,
      metalness: 0.04,
    });
    const reflectiveMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      emissive: 0x475569,
      emissiveIntensity: 0.25,
      roughness: 0.3,
      metalness: 0.4,
    });
    const headlampReflectorMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.14,
      metalness: 0.92,
    });
    const headlampLedRingMat = new THREE.MeshStandardMaterial({
      color: 0xfff9e6,
      emissive: 0xffe4a0,
      emissiveIntensity: 2.1,
      roughness: 0.18,
      metalness: 0.05,
    });
    const headlampGlassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.06,
      metalness: 0.04,
      transmission: 0.72,
      transparent: true,
      opacity: 0.86,
      ior: 1.5,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
    });
    const taillightMat = new THREE.MeshBasicMaterial({ color: 0xff2d2d });

    this.classicBadgeTex = createBixiBadgeTexture(false);
    this.ebikeBadgeTex = createBixiBadgeTexture(true);
    this.ownedTextures.push(this.classicBadgeTex, this.ebikeBadgeTex);
    this.badgeMat = new THREE.MeshStandardMaterial({
      map: this.classicBadgeTex,
      roughness: 0.35,
      metalness: 0.2,
    });

    // 3. Detailed BIXI Wheels (deep urban tires + reflective sidewall rings + brushed rim
    //    + 12 instanced radial wire spokes + metallic disc brake rotor!)
    const spokeRadius = 0.0022;
    const spokeInnerR = 0.032;
    const spokeOuterR = 0.295;
    const spokeLen = spokeOuterR - spokeInnerR;
    const spokeGeo = new THREE.CylinderGeometry(spokeRadius, spokeRadius, spokeLen, 5);
    const rotorGeo = new THREE.CylinderGeometry(0.082, 0.082, 0.0038, 24);
    rotorGeo.rotateZ(Math.PI / 2);
    const rotorLockGeo = new THREE.CylinderGeometry(0.036, 0.036, 0.008, 6);
    rotorLockGeo.rotateZ(Math.PI / 2);
    const caliperGeo = new THREE.BoxGeometry(0.028, 0.046, 0.036);

    const makeWheel = () => {
      const grp = new THREE.Group();
      const tire = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.036, 12, 32), rubberMat);
      tire.rotation.y = Math.PI / 2;
      tire.castShadow = true;
      grp.add(tire);

      // Iconic Montreal BIXI white reflective sidewall rings on both sides of the tire!
      for (const side of [-0.029, 0.029]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.315, 0.005, 6, 28), reflectiveMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.x = side;
        grp.add(ring);
      }

      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.296, 0.014, 8, 28), satinAlloyMat);
      rim.rotation.y = Math.PI / 2;
      grp.add(rim);

      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.1, 12), darkAnodizedMat);
      hub.rotation.z = Math.PI / 2;
      grp.add(hub);

      // 12 radial wire spokes (InstancedMesh, alternating left/right hub flange dish) spinning with wheel
      const spokeCount = 12;
      const spokesInst = new THREE.InstancedMesh(spokeGeo, stainlessSpokeMat, spokeCount);
      const start = new THREE.Vector3();
      const end = new THREE.Vector3();
      const mid = new THREE.Vector3();
      const dir = new THREE.Vector3();
      const up = new THREE.Vector3(0, 1, 0);
      const quat = new THREE.Quaternion();
      const scale = new THREE.Vector3(1, 1, 1);
      const mat4 = new THREE.Matrix4();

      for (let i = 0; i < spokeCount; i++) {
        const angle = (i / spokeCount) * Math.PI * 2;
        const flangeX = i % 2 === 0 ? -0.022 : 0.022;
        const sy = Math.cos(angle);
        const sz = Math.sin(angle);
        start.set(flangeX, sy * spokeInnerR, sz * spokeInnerR);
        end.set(0, sy * spokeOuterR, sz * spokeOuterR);
        mid.addVectors(start, end).multiplyScalar(0.5);
        dir.subVectors(end, start);
        const len = dir.length();
        dir.normalize();
        quat.setFromUnitVectors(up, dir);
        scale.set(1, len / spokeLen, 1);
        mat4.compose(mid, quat, scale);
        spokesInst.setMatrixAt(i, mat4);
      }
      spokesInst.instanceMatrix.needsUpdate = true;
      grp.add(spokesInst);

      // Metallic disc brake rotor + 6-bolt hub carrier mounted on left side of hub
      const rotor = new THREE.Mesh(rotorGeo, discRotorMat);
      rotor.position.set(-0.044, 0, 0);
      const rotorLock = new THREE.Mesh(rotorLockGeo, darkAnodizedMat);
      rotorLock.position.set(-0.045, 0, 0);
      grp.add(rotor, rotorLock);

      return grp;
    };

    // Rear wheel
    this.rearWheel = makeWheel();
    this.rearWheel.position.set(0, 0.335, 0.57);
    this.bodyLeanGroup.add(this.rearWheel);

    // Rear disc brake caliper hugging left rear rotor
    const rearCaliper = new THREE.Mesh(caliperGeo, darkAnodizedMat);
    rearCaliper.position.set(-0.052, 0.39, 0.51);
    rearCaliper.rotation.x = 0.55;
    this.bodyLeanGroup.add(rearCaliper);

    // Sculpted wrap-around rear mudguard + integrated red LED taillight + iconic BIXI skirt guard!
    const rearFender = new THREE.Mesh(
      new THREE.TorusGeometry(0.382, 0.026, 8, 22, Math.PI * 1.08),
      darkAnodizedMat,
    );
    rearFender.rotation.y = Math.PI / 2;
    rearFender.rotation.z = -0.05;
    rearFender.position.set(0, 0.335, 0.57);
    this.bodyLeanGroup.add(rearFender);

    // Integrated glowing red rear LED taillight on rear fender
    const taillight = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.072, 0.026), taillightMat);
    taillight.position.set(0, 0.5, 0.945);
    taillight.rotation.x = -0.25;
    this.bodyLeanGroup.add(taillight);

    // Iconic BIXI rear wheel side skirt guard with BIXI livery panels!
    const skirtGeo = new THREE.PlaneGeometry(0.42, 0.18);
    for (const side of [-0.072, 0.072]) {
      const skirt = new THREE.Mesh(skirtGeo, this.badgeMat);
      skirt.position.set(side, 0.52, 0.65);
      skirt.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      this.bodyLeanGroup.add(skirt);
    }

    // 4. Iconic Hydroformed Boomerang Step-Through BIXI Main Frame (smooth curved TubeGeometry!)
    const mainBoomerang = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.79, -0.42), // Head tube junction
      new THREE.Vector3(0, 0.56, -0.18), // Sweeping down-tube belly
      new THREE.Vector3(0, 0.33, 0.14), // Bottom bracket shell
      new THREE.Vector3(0, 0.68, 0.31), // Sweeping up seat tube
    ]);
    const mainFrameMesh = new THREE.Mesh(
      new THREE.TubeGeometry(mainBoomerang, 28, 0.044, 12, false),
      this.frameMat,
    );
    mainFrameMesh.castShadow = true;
    this.bodyLeanGroup.add(mainFrameMesh);

    // Beefy angled head tube
    const headTube = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.25, 12), this.frameMat);
    headTube.position.set(0, 0.77, -0.43);
    headTube.rotation.x = 0.22;
    this.bodyLeanGroup.add(headTube);

    // Twin rear seat stays + chain stays
    for (const side of [-0.068, 0.068]) {
      const seatStay = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.014, 0.44, 8), this.frameMat);
      seatStay.position.set(side, 0.5, 0.45);
      seatStay.rotation.x = -0.68;
      this.bodyLeanGroup.add(seatStay);

      const chainStay = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.014, 0.44, 8), this.frameMat);
      chainStay.position.set(side, 0.335, 0.36);
      chainStay.rotation.x = Math.PI / 2;
      this.bodyLeanGroup.add(chainStay);
    }

    // Enclosed brushed-aluminum BIXI chainguard (right side)
    const chainGuard = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.42, 6, 10), darkAnodizedMat);
    chainGuard.rotation.x = Math.PI / 2;
    chainGuard.position.set(0.088, 0.335, 0.35);
    this.bodyLeanGroup.add(chainGuard);

    // Spinning bottom-bracket crankset + pedals
    this.crankAssembly.position.set(0, 0.335, 0.14);
    this.bodyLeanGroup.add(this.crankAssembly);
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.16, 0.026), satinAlloyMat);
      arm.position.set(side * 0.095, side * 0.07, 0);
      const pedal = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.022, 0.075), rubberMat);
      pedal.position.set(side * 0.145, side * 0.145, 0);
      this.crankAssembly.add(arm, pedal);
    }

    // Height-numbered aluminum seatpost + sculpted cushioned black BIXI cruiser saddle
    const seatPost = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.022, 0.36, 10), satinAlloyMat);
    seatPost.position.set(0, 0.82, 0.355);
    seatPost.rotation.x = -0.24;
    this.bodyLeanGroup.add(seatPost);

    const saddleGroup = new THREE.Group();
    saddleGroup.position.set(0, 0.99, 0.395);
    const saddleRear = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), rubberMat);
    saddleRear.scale.set(1.05, 0.38, 0.85);
    saddleRear.position.set(0, 0, 0.04);
    const saddleNose = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.14, 6, 10), rubberMat);
    saddleNose.rotation.x = Math.PI / 2;
    saddleNose.scale.set(1.0, 0.72, 1.0);
    saddleNose.position.set(0, -0.005, -0.055);
    saddleGroup.add(saddleRear, saddleNose);
    this.bodyLeanGroup.add(saddleGroup);

    // =========================================================================
    // 5. AUTHENTIC FRAME-MOUNTED OPEN TUBULAR BIXI FRONT CARGO RACK!
    //    Mounted to bodyLeanGroup (stays steady on the frame when you steer,
    //    just like a real Classic Montreal BIXI!) with crossed bungee straps,
    //    crisp BIXI front badge & twin integrated white LED headlights!
    // =========================================================================
    const rackGroup = new THREE.Group();
    rackGroup.position.set(0, 0.88, -0.58);
    this.bodyLeanGroup.add(rackGroup);

    // Heavy mounting bridge welding rack straight onto head tube
    const rackMount = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.055, 0.18), darkAnodizedMat);
    rackMount.position.set(0, -0.03, 0.12);
    rackGroup.add(rackMount);

    // Smooth continuous open aluminum outer guard rail (U-shaped rounded perimeter!)
    const rackRimCurve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(-0.165, 0.095, 0.115),
        new THREE.Vector3(-0.175, 0.095, -0.02),
        new THREE.Vector3(-0.155, 0.095, -0.125),
        new THREE.Vector3(0.0, 0.095, -0.14),
        new THREE.Vector3(0.155, 0.095, -0.125),
        new THREE.Vector3(0.175, 0.095, -0.02),
        new THREE.Vector3(0.165, 0.095, 0.115),
        new THREE.Vector3(0.0, 0.088, 0.128),
      ],
      true,
    );
    const rackUpperRail = new THREE.Mesh(
      new THREE.TubeGeometry(rackRimCurve, 36, 0.011, 8, true),
      darkAnodizedMat,
    );
    rackUpperRail.castShadow = true;
    rackGroup.add(rackUpperRail);

    // Lower deck frame tube
    const rackLowerRail = new THREE.Mesh(
      new THREE.TubeGeometry(rackRimCurve, 32, 0.009, 8, true),
      satinAlloyMat,
    );
    rackLowerRail.position.y = -0.095;
    rackLowerRail.scale.set(0.96, 1, 0.94);
    rackGroup.add(rackLowerRail);

    // 4 sleek vertical tubular corner struts connecting lower deck to upper guard rail
    for (const [sx, sz] of [
      [-0.158, -0.108],
      [0.158, -0.108],
      [-0.16, 0.105],
      [0.16, 0.105],
    ]) {
      const strut = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.098, 8), darkAnodizedMat);
      strut.position.set(sx, 0.048, sz);
      rackGroup.add(strut);
    }

    // Slatted satin aluminum deck bars (open light design — never a boxy slab!)
    for (let i = -2; i <= 2; i++) {
      const slat = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.008, 0.23), satinAlloyMat);
      slat.position.set(i * 0.062, -0.002, -0.005);
      rackGroup.add(slat);
    }

    // Iconic crossed thick elastic BIXI bungee cords holding cargo neatly on the rack!
    const bungee1 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.155, 0.07, 0.115),
      new THREE.Vector3(0, 0.025, -0.01),
      new THREE.Vector3(0.155, 0.07, -0.12),
    ]);
    const bungee2 = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.155, 0.07, 0.115),
      new THREE.Vector3(0, 0.028, -0.01),
      new THREE.Vector3(-0.155, 0.07, -0.12),
    ]);
    rackGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(bungee1, 16, 0.0075, 8, false), this.bungeeMat),
      new THREE.Mesh(new THREE.TubeGeometry(bungee2, 16, 0.0075, 8, false), this.bungeeMat),
    );

    // Sleek front BIXI brand plate + twin integrated convex glass dome LED headlamps!
    const frontPlate = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.078, 0.016), this.badgeMat);
    frontPlate.position.set(0, 0.048, -0.142);
    rackGroup.add(frontPlate);

    const lampHousingGeo = new THREE.CylinderGeometry(0.021, 0.023, 0.038, 14);
    lampHousingGeo.rotateX(Math.PI / 2);
    const lampReflectorGeo = new THREE.CircleGeometry(0.0175, 16);
    const lampLedRingGeo = new THREE.TorusGeometry(0.0132, 0.0024, 8, 20);
    const lampLedCoreGeo = new THREE.CircleGeometry(0.0055, 12);
    const lampDomeGeo = new THREE.SphereGeometry(0.019, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
    lampDomeGeo.rotateX(-Math.PI / 2);
    lampDomeGeo.scale(1, 1, 0.55);

    for (const lx of [-0.128, 0.128]) {
      const housing = new THREE.Mesh(lampHousingGeo, darkAnodizedMat);
      housing.position.set(lx, 0.045, -0.136);

      const reflector = new THREE.Mesh(lampReflectorGeo, headlampReflectorMat);
      reflector.position.set(lx, 0.045, -0.151);
      reflector.rotation.y = Math.PI;

      const ledRing = new THREE.Mesh(lampLedRingGeo, headlampLedRingMat);
      ledRing.position.set(lx, 0.045, -0.154);

      const ledCore = new THREE.Mesh(lampLedCoreGeo, headlampLedRingMat);
      ledCore.position.set(lx, 0.045, -0.153);
      ledCore.rotation.y = Math.PI;

      const glassDome = new THREE.Mesh(lampDomeGeo, headlampGlassMat);
      glassDome.position.set(lx, 0.045, -0.154);

      rackGroup.add(housing, reflector, ledRing, ledCore, glassDome);
    }

    // =========================================================================
    // 6. FRONT STEERING ASSEMBLY & AUTHENTIC BIXI COCKPIT!
    // =========================================================================
    this.frontAssembly.position.set(0, 0, -0.44);
    this.bodyLeanGroup.add(this.frontAssembly);

    this.frontWheel = makeWheel();
    this.frontWheel.position.set(0, 0.335, -0.14);
    this.frontAssembly.add(this.frontWheel);

    // Front disc brake caliper hugging left front rotor
    const frontCaliper = new THREE.Mesh(caliperGeo, darkAnodizedMat);
    frontCaliper.position.set(-0.052, 0.375, -0.072);
    frontCaliper.rotation.x = -0.35;
    this.frontAssembly.add(frontCaliper);

    // Curved front mudguard hugging the front tire
    const frontFender = new THREE.Mesh(
      new THREE.TorusGeometry(0.378, 0.024, 8, 18, Math.PI * 0.72),
      darkAnodizedMat,
    );
    frontFender.rotation.y = Math.PI / 2;
    frontFender.rotation.z = 0.25;
    frontFender.position.set(0, 0.335, -0.14);
    this.frontAssembly.add(frontFender);

    // Twin front fork blades
    for (const side of [-0.062, 0.062]) {
      const fork = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.013, 0.56, 8), this.frameMat);
      fork.position.set(side, 0.57, -0.07);
      fork.rotation.x = 0.23;
      this.frontAssembly.add(fork);
    }

    // Sculpted riser stem + anodized faceplate clamp
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.027, 0.34, 12), darkAnodizedMat);
    stem.position.set(0, 0.96, 0.032);
    stem.rotation.x = 0.22;
    this.frontAssembly.add(stem);

    const stemClamp = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.064, 14), darkAnodizedMat);
    stemClamp.rotation.z = Math.PI / 2;
    stemClamp.position.set(0, 1.118, 0.072);
    this.frontAssembly.add(stemClamp);

    // Accent ring on stem cap
    const stemCap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.008, 16), this.accentMat);
    stemCap.position.set(0, 1.148, 0.072);
    this.frontAssembly.add(stemCap);

    // E-BIXI 4-bar LED battery console (cleanly revealed when toggled to Electric Blue!)
    const consoleTex = createEbikeConsoleTexture();
    this.ownedTextures.push(consoleTex);
    const consoleMat = new THREE.MeshStandardMaterial({
      map: consoleTex,
      emissive: 0x10b981,
      emissiveMap: consoleTex,
      emissiveIntensity: 0.6,
      roughness: 0.25,
    });
    this.ebikeConsole = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.018, 0.055), consoleMat);
    this.ebikeConsole.position.set(0, 1.158, 0.072);
    this.ebikeConsole.rotation.x = 0.32;
    this.ebikeConsole.visible = false;
    this.frontAssembly.add(this.ebikeConsole);

    // Swept-back satin aluminum BIXI cruiser handlebars (continuous curve, zero seams!)
    const barCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.345, 1.092, 0.225),
      new THREE.Vector3(-0.22, 1.12, 0.105),
      new THREE.Vector3(-0.08, 1.122, 0.072),
      new THREE.Vector3(0.0, 1.118, 0.072),
      new THREE.Vector3(0.08, 1.122, 0.072),
      new THREE.Vector3(0.22, 1.12, 0.105),
      new THREE.Vector3(0.345, 1.092, 0.225),
    ]);
    const barMesh = new THREE.Mesh(new THREE.TubeGeometry(barCurve, 40, 0.013, 12, false), satinAlloyMat);
    this.frontAssembly.add(barMesh);

    // Ergonomic sculpted black rubber grips + subtle flange collars & end plugs
    const leftGripCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.348, 1.091, 0.228),
      new THREE.Vector3(-0.295, 1.104, 0.175),
      new THREE.Vector3(-0.242, 1.115, 0.125),
    ]);
    const rightGripCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.242, 1.115, 0.125),
      new THREE.Vector3(0.295, 1.104, 0.175),
      new THREE.Vector3(0.348, 1.091, 0.228),
    ]);
    this.frontAssembly.add(
      new THREE.Mesh(new THREE.TubeGeometry(leftGripCurve, 14, 0.0195, 12, false), rubberMat),
      new THREE.Mesh(new THREE.TubeGeometry(rightGripCurve, 14, 0.0195, 12, false), rubberMat),
    );

    // Subtle metallic lock-on grip rings at inner & outer ends
    const ringGeo = new THREE.TorusGeometry(0.0205, 0.0035, 8, 16);
    for (const [rx, ry, rz, rotY] of [
      [-0.245, 1.114, 0.128, -0.78],
      [-0.344, 1.092, 0.224, -0.78],
      [0.245, 1.114, 0.128, 0.78],
      [0.344, 1.092, 0.224, 0.78],
    ]) {
      const r = new THREE.Mesh(ringGeo, darkAnodizedMat);
      r.position.set(rx, ry, rz);
      r.rotation.y = rotY;
      this.frontAssembly.add(r);
    }

    // Authentic compact Montreal BIXI left-side rotary twist bell collar (replaces clunky ball!)
    const bellBase = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.032, 16), darkAnodizedMat);
    bellBase.position.set(-0.212, 1.119, 0.102);
    bellBase.rotation.set(0.18, 0.65, Math.PI / 2);
    this.frontAssembly.add(bellBase);

    this.bellRingMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.027, 0.027, 0.018, 18),
      satinAlloyMat,
    );
    this.bellRingMesh.position.set(-0.195, 1.12, 0.095);
    this.bellRingMesh.rotation.set(0.18, 0.55, Math.PI / 2);
    this.frontAssembly.add(this.bellRingMesh);

    // Authentic right-side Shimano 3-speed twist shifter + gear window (`1 2 3`)!
    const shifterCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.038, 14), rubberMat);
    shifterCollar.position.set(0.215, 1.118, 0.104);
    shifterCollar.rotation.set(0.18, -0.65, Math.PI / 2);
    this.frontAssembly.add(shifterCollar);

    const shifterTex = createShifterWindowTexture();
    this.ownedTextures.push(shifterTex);
    const shifterWindow = new THREE.Mesh(
      new THREE.BoxGeometry(0.044, 0.016, 0.028),
      new THREE.MeshStandardMaterial({ map: shifterTex, roughness: 0.3 }),
    );
    shifterWindow.position.set(0.192, 1.136, 0.092);
    shifterWindow.rotation.set(0.32, -0.35, 0);
    this.frontAssembly.add(shifterWindow);

    // Sculpted Left & Right Aluminum Brake Levers (visibly squeeze when braking!)
    const makeBrakeLever = (side: -1 | 1, pivot: THREE.Group) => {
      pivot.position.set(side * 0.21, 1.106, 0.096);
      pivot.rotation.y = side * -0.58;
      const perch = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.026, 0.036), darkAnodizedMat);
      pivot.add(perch);
      const bladeCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.004, -0.024),
        new THREE.Vector3(side * 0.055, -0.008, -0.038),
        new THREE.Vector3(side * 0.115, -0.012, -0.024),
      ]);
      const blade = new THREE.Mesh(new THREE.TubeGeometry(bladeCurve, 12, 0.0055, 8, false), satinAlloyMat);
      pivot.add(blade);
      this.frontAssembly.add(pivot);
    };
    makeBrakeLever(-1, this.leftBrakeLever);
    makeBrakeLever(1, this.rightBrakeLever);

    // Curved flexible black brake & 3-speed shifter housing cables looping gracefully
    // from both handlebar levers down into the headtube (kept clear of rear cargo rack rail!)
    const leftBrakeCableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.186, 1.102, 0.082),
      new THREE.Vector3(-0.132, 1.036, 0.036),
      new THREE.Vector3(-0.072, 0.92, 0.02),
      new THREE.Vector3(-0.034, 0.805, 0.012),
    ]);
    const rightBrakeCableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.186, 1.102, 0.082),
      new THREE.Vector3(0.132, 1.036, 0.036),
      new THREE.Vector3(0.072, 0.92, 0.02),
      new THREE.Vector3(0.034, 0.805, 0.012),
    ]);
    const shifterCableCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.194, 1.124, 0.088),
      new THREE.Vector3(0.146, 1.062, 0.048),
      new THREE.Vector3(0.084, 0.952, 0.028),
      new THREE.Vector3(0.032, 0.842, 0.018),
    ]);
    this.frontAssembly.add(
      new THREE.Mesh(new THREE.TubeGeometry(leftBrakeCableCurve, 18, 0.0036, 6, false), cableMat),
      new THREE.Mesh(new THREE.TubeGeometry(rightBrakeCableCurve, 18, 0.0036, 6, false), cableMat),
      new THREE.Mesh(new THREE.TubeGeometry(shifterCableCurve, 18, 0.0032, 6, false), cableMat),
    );

    // 7. Stylish Montreal musician cyclist on the BIXI (hidden in first-person handlebars view!):
    //    Black turtleneck sweater, glossy black guitar slung diagonally across his back,
    //    black khakis (chinos), and white/black Nike sneakers!
    this.riderGroup.name = 'bixi-cyclist';
    const turtleneckMat = new THREE.MeshStandardMaterial({ color: 0x17191e, roughness: 0.86 });
    const collarRibMat = new THREE.MeshStandardMaterial({ color: 0x1f2228, roughness: 0.90 });
    const khakiMat = new THREE.MeshStandardMaterial({ color: 0x1d2026, roughness: 0.92 });
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xe2b798, roughness: 0.65 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x221a16, roughness: 0.84 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x1e1612, roughness: 0.35 });
    const smileMat = new THREE.MeshStandardMaterial({ color: 0xa85e58, roughness: 0.7 });
    const shadeMat = new THREE.MeshStandardMaterial({ color: 0x141416, roughness: 0.18, metalness: 0.45 });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.3, metalness: 0.75 });
    const guitarBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x111317,
      roughness: 0.22,
      metalness: 0.28,
      clearcoat: 0.85,
      clearcoatRoughness: 0.14,
    });
    const fretboardMat = new THREE.MeshStandardMaterial({ color: 0x26201c, roughness: 0.65 });
    const silverMat = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.25, metalness: 0.85 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x2b2d34, roughness: 0.82 });

    // Nike sneaker side-panel CanvasTexture (Panda Dunk / AF1 style: white leather,
    // crisp black ankle collar/outsole, and bold high-contrast black Nike Swoosh!)
    const makeNikeSideTex = (flipX: boolean): THREE.CanvasTexture | null => {
      if (typeof document === 'undefined') return null;
      const sc = document.createElement('canvas');
      sc.width = 256;
      sc.height = 128;
      const sctx = sc.getContext('2d');
      if (!sctx) return null;
      // Crisp white leather upper
      sctx.fillStyle = '#f8fafc';
      sctx.fillRect(0, 0, 256, 128);
      if (flipX) {
        sctx.translate(256, 0);
        sctx.scale(-1, 1);
      }
      // Subtle black ankle collar & heel tab (+Z = left/heel side)
      sctx.fillStyle = '#111317';
      sctx.fillRect(0, 0, 108, 28);
      sctx.fillRect(0, 20, 28, 82);
      // Black lace-area trim & toe overlay stripe
      sctx.fillRect(198, 72, 58, 30);
      // Bold black rubber outsole
      sctx.fillStyle = '#0e1014';
      sctx.fillRect(0, 96, 256, 32);
      // Extra-bold iconic curved Nike Swoosh (belly toward toe/midfoot, tail sweeping back to heel)
      sctx.fillStyle = '#06070a';
      sctx.beginPath();
      sctx.moveTo(208, 42);
      sctx.quadraticCurveTo(186, 88, 128, 82);
      sctx.quadraticCurveTo(64, 76, 18, 36);
      sctx.quadraticCurveTo(68, 96, 134, 96);
      sctx.quadraticCurveTo(204, 96, 208, 42);
      sctx.closePath();
      sctx.fill();
      const tex = new THREE.CanvasTexture(sc);
      tex.colorSpace = THREE.SRGBColorSpace;
      this.ownedTextures.push(tex);
      return tex;
    };
    const nikeTexRight = makeNikeSideTex(false);
    const nikeTexLeft = makeNikeSideTex(true);
    const nikeRightSideMat = new THREE.MeshStandardMaterial(
      nikeTexRight ? { map: nikeTexRight, roughness: 0.42 } : { color: 0xf8fafc, roughness: 0.42 },
    );
    const nikeLeftSideMat = new THREE.MeshStandardMaterial(
      nikeTexLeft ? { map: nikeTexLeft, roughness: 0.42 } : { color: 0xf8fafc, roughness: 0.42 },
    );
    const nikeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.46 });
    const nikeBlackMat = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.65 });
    const shoeMats: THREE.Material[] = [
      nikeRightSideMat, // +X outer right side (u=0 heel, u=1 toe)
      nikeLeftSideMat, // -X outer left side (mirrored so swoosh sweeps back to heel)
      nikeBlackMat, // +Y collar/tongue
      nikeBlackMat, // -Y sole bottom
      nikeWhiteMat, // +Z heel
      nikeWhiteMat, // -Z toe box
    ];

    // Subtle vertical ribbing texture for the black turtleneck collar
    if (typeof document !== 'undefined') {
      const rc = document.createElement('canvas');
      rc.width = 128;
      rc.height = 64;
      const rctx = rc.getContext('2d');
      if (rctx) {
        rctx.fillStyle = '#181b21';
        rctx.fillRect(0, 0, 128, 64);
        for (let x = 0; x < 128; x += 8) {
          rctx.fillStyle = '#252a33';
          rctx.fillRect(x, 0, 4, 64);
        }
        const ribTex = new THREE.CanvasTexture(rc);
        ribTex.colorSpace = THREE.SRGBColorSpace;
        ribTex.wrapS = THREE.RepeatWrapping;
        this.ownedTextures.push(ribTex);
        collarRibMat.map = ribTex;
        collarRibMat.color.setHex(0xffffff);
        collarRibMat.needsUpdate = true;
      }
    }

    // Seated black khaki pelvis
    const pelvis = new THREE.Mesh(new THREE.SphereGeometry(0.145, 10, 8), khakiMat);
    pelvis.scale.set(1.06, 0.74, 0.94);
    pelvis.position.set(0, 0.97, 0.35);
    this.riderGroup.add(pelvis);

    // Athletic sculpted black turtleneck sweater torso (leaning naturally forward toward BIXI bars)
    const torsoProfile = [
      new THREE.Vector2(0.001, -0.22),
      new THREE.Vector2(0.145, -0.20),
      new THREE.Vector2(0.148, -0.02),
      new THREE.Vector2(0.172, 0.14),
      new THREE.Vector2(0.188, 0.22),
      new THREE.Vector2(0.165, 0.265),
      new THREE.Vector2(0.088, 0.282),
      new THREE.Vector2(0.001, 0.284),
    ];
    const torsoGeo = new THREE.LatheGeometry(torsoProfile, 14);
    torsoGeo.scale(1.04, 1.0, 0.80);
    const torso = new THREE.Mesh(torsoGeo, turtleneckMat);
    torso.position.set(0, 1.21, 0.26);
    torso.rotation.x = -0.34;
    torso.castShadow = true;
    this.riderGroup.add(torso);

    // Iconic high folded black ribbed turtleneck collar hugging the neck!
    const turtleCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.068, 0.074, 0.105, 16),
      collarRibMat,
    );
    turtleCollar.position.set(0, 1.47, 0.16);
    turtleCollar.rotation.x = -0.28;
    this.riderGroup.add(turtleCollar);

    // Glossy BLACK GUITAR slung diagonally across the rider's back!
    const guitarGroup = new THREE.Group();
    guitarGroup.name = 'rider-black-guitar';
    guitarGroup.position.set(0.01, 1.29, 0.42);
    guitarGroup.rotation.set(-0.34, 0, -0.48);

    const lowerBout = new THREE.Mesh(
      new THREE.CylinderGeometry(0.165, 0.165, 0.076, 18),
      guitarBodyMat,
    );
    lowerBout.rotation.x = Math.PI / 2;
    lowerBout.position.set(0, -0.10, 0);
    lowerBout.castShadow = true;

    const upperBout = new THREE.Mesh(
      new THREE.CylinderGeometry(0.125, 0.125, 0.076, 18),
      guitarBodyMat,
    );
    upperBout.rotation.x = Math.PI / 2;
    upperBout.position.set(0, 0.10, 0);
    upperBout.castShadow = true;

    // Soundhole + crisp silver rosette ring & bridge facing backward (+Z)
    const soundhole = new THREE.Mesh(
      new THREE.CircleGeometry(0.048, 16),
      new THREE.MeshBasicMaterial({ color: 0x050507 }),
    );
    soundhole.position.set(0, 0.04, 0.040);
    const rosette = new THREE.Mesh(new THREE.TorusGeometry(0.052, 0.005, 6, 18), silverMat);
    rosette.position.set(0, 0.04, 0.040);
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.022, 0.012), silverMat);
    bridge.position.set(0, -0.10, 0.041);

    // Slim fretboard neck rising past his right shoulder + angled headstock + 6 silver tuning pegs!
    const neckBoard = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.46, 0.028), fretboardMat);
    neckBoard.position.set(0, 0.41, 0.014);
    neckBoard.castShadow = true;
    const strings = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.56, 0.004), silverMat);
    strings.position.set(0, 0.22, 0.036);
    const headstock = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.12, 0.024), guitarBodyMat);
    headstock.position.set(0, 0.69, 0.012);
    for (const sx of [-0.044, 0.044]) {
      for (const py of [0.66, 0.695, 0.73]) {
        const peg = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.02, 6), silverMat);
        peg.rotation.z = Math.PI / 2;
        peg.position.set(sx, py, 0.012);
        guitarGroup.add(peg);
      }
    }
    guitarGroup.add(lowerBout, upperBout, soundhole, rosette, bridge, neckBoard, strings, headstock);
    this.riderGroup.add(guitarGroup);

    // Diagonal guitar strap wrapping cleanly across the rider's shoulder
    const strapCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.14, 1.12, 0.41),
      new THREE.Vector3(-0.18, 1.28, 0.24),
      new THREE.Vector3(-0.11, 1.42, 0.10),
      new THREE.Vector3(0.08, 1.36, 0.04),
      new THREE.Vector3(0.14, 1.41, 0.28),
    ]);
    this.riderGroup.add(
      new THREE.Mesh(new THREE.TubeGeometry(strapCurve, 18, 0.018, 6, false), strapMat),
    );

    // Head group: modern Montreal short textured dark hair, expressive face & sleek sunglasses
    this.riderHead.position.set(0, 1.565, 0.12);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.056, 0.10, 8), skinMat);
    neck.position.set(0, -0.09, 0.01);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.118, 12, 10), skinMat);
    head.scale.set(0.95, 1.05, 0.98);
    head.castShadow = true;

    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 5), eyeMat);
      eye.position.set(sx * 0.036, 0.012, -0.108);
      const lens = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.024, 0.012), shadeMat);
      lens.position.set(sx * 0.038, 0.014, -0.116);
      this.riderHead.add(eye, lens);
    }
    const bridgeBar = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.007, 0.01), goldMat);
    bridgeBar.position.set(0, 0.017, -0.118);
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.021, 0.005, 5, 10, Math.PI), smileMat);
    smile.rotation.set(0, Math.PI, Math.PI);
    smile.position.set(0, -0.038, -0.110);

    // Sleek short wavy dark hair crop + subtle nape
    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.126, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat,
    );
    hair.position.set(0, 0.018, 0.012);
    hair.rotation.x = 0.25;
    const hairTopWave = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.11, 5, 8), hairMat);
    hairTopWave.rotation.z = Math.PI * 0.44;
    hairTopWave.position.set(0.015, 0.112, -0.032);
    const hairNape = new THREE.Mesh(new THREE.SphereGeometry(0.088, 10, 8), hairMat);
    hairNape.scale.set(1.06, 0.85, 0.78);
    hairNape.position.set(0, -0.025, 0.068);
    this.riderHead.add(neck, head, bridgeBar, smile, hair, hairTopWave, hairNape);
    this.riderGroup.add(this.riderHead);

    // Two-segment arms (shoulder -> relaxed elbow -> hand gripping the actual rubber grips inside frontAssembly!)
    const upperArmGeo = new THREE.CapsuleGeometry(0.044, 0.18, 6, 10);
    const forearmGeo = new THREE.CapsuleGeometry(0.039, 0.18, 6, 10);
    const elbowGeo = new THREE.SphereGeometry(0.042, 8, 8);
    const handGeo = new THREE.SphereGeometry(0.041, 8, 8);
    this.leftArm.geometry = upperArmGeo;
    this.leftArm.material = turtleneckMat;
    this.leftArm.castShadow = true;
    this.rightArm.geometry = upperArmGeo;
    this.rightArm.material = turtleneckMat;
    this.rightArm.castShadow = true;
    this.leftForearm.geometry = forearmGeo;
    this.leftForearm.material = turtleneckMat;
    this.leftForearm.castShadow = true;
    this.rightForearm.geometry = forearmGeo;
    this.rightForearm.material = turtleneckMat;
    this.rightForearm.castShadow = true;
    this.leftElbow.geometry = elbowGeo;
    this.leftElbow.material = turtleneckMat;
    this.rightElbow.geometry = elbowGeo;
    this.rightElbow.material = turtleneckMat;
    this.leftHand.geometry = handGeo;
    this.leftHand.material = skinMat;
    this.rightHand.geometry = handGeo;
    this.rightHand.material = skinMat;
    this.riderGroup.add(
      this.leftArm,
      this.rightArm,
      this.leftForearm,
      this.rightForearm,
      this.leftElbow,
      this.rightElbow,
      this.leftHand,
      this.rightHand,
    );
    this.updateRiderArms(0);

    // Articulated left & right pedaling legs: black khakis + white/black Nike sneakers!
    // Exact 2-bone IK lengths (thigh L1=0.39, shin L2=0.40) keep sneakers locked onto spinning pedals!
    const thighGeo = new THREE.CapsuleGeometry(0.062, 0.30, 4, 8);
    thighGeo.translate(0, -0.195, 0);
    const shinGeo = new THREE.CapsuleGeometry(0.048, 0.31, 4, 8);
    shinGeo.translate(0, -0.20, 0);
    const shoeGeo = new THREE.BoxGeometry(0.104, 0.082, 0.235);

    this.leftHip.position.set(-0.13, 0.94, 0.34);
    this.rightHip.position.set(0.13, 0.94, 0.34);
    this.leftHip.add(new THREE.Mesh(thighGeo, khakiMat));
    this.rightHip.add(new THREE.Mesh(thighGeo, khakiMat));

    this.leftKnee.position.set(0, -0.39, 0);
    this.rightKnee.position.set(0, -0.39, 0);
    const lShin = new THREE.Mesh(shinGeo, khakiMat);
    const rShin = new THREE.Mesh(shinGeo, khakiMat);
    const lShoeMesh = new THREE.Mesh(shoeGeo, shoeMats);
    lShoeMesh.position.set(-0.015, 0.0, -0.055);
    const rShoeMesh = new THREE.Mesh(shoeGeo, shoeMats);
    rShoeMesh.position.set(0.015, 0.0, -0.055);
    this.leftShoe.position.set(0, -0.40, 0);
    this.rightShoe.position.set(0, -0.40, 0);
    this.leftShoe.add(lShoeMesh);
    this.rightShoe.add(rShoeMesh);
    this.leftKnee.add(lShin, this.leftShoe);
    this.rightKnee.add(rShin, this.rightShoe);

    this.leftHip.add(this.leftKnee);
    this.rightHip.add(this.rightKnee);
    this.riderGroup.add(this.leftHip, this.rightHip);
    this.updateRiderLegsIK(0);

    this.riderGroup.visible = false; // starts hidden in first-person handlebars view
    this.bodyLeanGroup.add(this.riderGroup);
  }

  setRiderVisible(visible: boolean): void {
    this.riderGroup.visible = visible;
  }

  setEbike(isEbike: boolean): void {
    // Classic Montreal BIXI = Satin Midnight Grey + Crimson Red accents
    // Electric BIXI = Vibrant Electric Blue (#0077ed) + 4-LED green battery bar console!
    this.frameMat.color.setHex(isEbike ? 0x0077ed : 0x4b5563);
    this.accentMat.color.setHex(isEbike ? 0x0ea5e9 : 0xd92d38);
    this.bungeeMat.color.setHex(isEbike ? 0x0077ed : 0xd92d38);
    this.badgeMat.map = isEbike ? this.ebikeBadgeTex : this.classicBadgeTex;
    this.badgeMat.needsUpdate = true;
    this.ebikeConsole.visible = isEbike;
  }

  triggerBellAnimation(): void {
    this.bellJiggle = 1.0;
  }

  private readonly _armUpAxis = new THREE.Vector3(0, 1, 0);
  private readonly _armDir = new THREE.Vector3();
  private readonly _armShoulder = new THREE.Vector3();
  private readonly _armGrip = new THREE.Vector3();
  private readonly _armElbow = new THREE.Vector3();

  private updateRiderArms(steerAngle: number): void {
    const upAxis = this._armUpAxis;
    const dir = this._armDir;
    const shoulder = this._armShoulder;
    const grip = this._armGrip;
    const elbow = this._armElbow;
    const cosS = Math.cos(steerAngle);
    const sinS = Math.sin(steerAngle);
    const placeSeg = (mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, baseLen: number) => {
      dir.subVectors(b, a);
      const len = dir.length();
      mesh.position.addVectors(a, b).multiplyScalar(0.5);
      if (len > 1e-4) {
        mesh.quaternion.setFromUnitVectors(upAxis, dir.divideScalar(len));
        mesh.scale.set(1, len / baseLen, 1);
      }
    };
    const pairs: Array<[-1 | 1, THREE.Mesh, THREE.Mesh, THREE.Mesh, THREE.Mesh]> = [
      [-1, this.leftArm, this.leftElbow, this.leftForearm, this.leftHand],
      [1, this.rightArm, this.rightElbow, this.rightForearm, this.rightHand],
    ];
    for (const [side, upper, elbowMesh, fore, hand] of pairs) {
      shoulder.set(side * 0.172, 1.385, 0.175);
      // Grip midpoint inside frontAssembly (origin at 0, 0, -0.44): (side * 0.295, 1.104, 0.175)
      const gx = side * 0.295;
      const gz = 0.175;
      const rotX = gx * cosS + gz * sinS;
      const rotZ = -gx * sinS + gz * cosS;
      grip.set(rotX, 1.116, -0.44 + rotZ);
      // Natural slightly bent outward-downward elbow between shoulder and grip
      elbow.lerpVectors(shoulder, grip, 0.52);
      elbow.x += side * 0.042;
      elbow.y -= 0.055;
      elbow.z += 0.015;
      placeSeg(upper, shoulder, elbow, 0.268);
      elbowMesh.position.copy(elbow);
      placeSeg(fore, elbow, grip, 0.258);
      hand.position.copy(grip);
    }
  }

  private updateRiderLegsIK(crankAngle: number): void {
    const L1 = 0.39;
    const L2 = 0.40;
    const solve = (
      side: -1 | 1,
      hip: THREE.Group,
      knee: THREE.Group,
      shoe: THREE.Group,
    ) => {
      // Pedal center inside crankAssembly (pivot 0, 0.335, 0.14): (side * 0.145, side * 0.145, 0)
      // Three.js rotateX(a): (0, y0, 0) -> (0, y0*cos(a), y0*sin(a))
      const y0 = side * 0.145;
      const pedalY = 0.335 + y0 * Math.cos(crankAngle);
      const pedalZ = 0.14 + y0 * Math.sin(crankAngle);
      // Sit shoe sole (+0.041 half-height) cleanly on top of pedal (+0.011 half-height)
      const ty = pedalY + 0.052;
      const tz = pedalZ;
      const dy = ty - hip.position.y;
      const dz = tz - hip.position.z;
      const d = Math.max(0.05, Math.min(L1 + L2 - 0.005, Math.hypot(dy, dz)));
      const phi = Math.atan2(-dz, -dy);
      const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
      const cosB = Math.max(-1, Math.min(1, (L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2)));
      const rx1 = phi + Math.acos(cosA);
      const rx2 = -(Math.PI - Math.acos(cosB));
      hip.rotation.x = rx1;
      knee.rotation.x = rx2;
      shoe.rotation.x = -(rx1 + rx2);
    };
    solve(-1, this.leftHip, this.leftKnee, this.leftShoe);
    solve(1, this.rightHip, this.rightKnee, this.rightShoe);
  }

  update(params: {
    dt: number;
    speedMs: number;
    steerAngle: number;
    hopY: number;
    pedaling: boolean;
    braking?: boolean;
  }): void {
    const { dt, speedMs, steerAngle, hopY, pedaling, braking = false } = params;

    this.wheelAngle -= (speedMs * dt) / 0.335;
    this.frontWheel.rotation.x = this.wheelAngle;
    this.rearWheel.rotation.x = this.wheelAngle;

    // Spin crankset smoothly when pedaling & keep cyclist legs/arms locked to pedals & grips!
    if (pedaling && speedMs > 0.3) {
      this.crankAssembly.rotation.x -= speedMs * dt * 1.45;
    }
    if (this.riderGroup.visible) {
      this.updateRiderLegsIK(this.crankAssembly.rotation.x);
      this.updateRiderArms(steerAngle);
      this.riderHead.rotation.y = steerAngle * 0.55;
    }

    this.frontAssembly.rotation.y = steerAngle;

    // Smooth squeeze animation on brake levers when braking
    const targetBrake = braking ? 1 : 0;
    this.brakePull += (targetBrake - this.brakePull) * Math.min(1, dt * 14);
    this.leftBrakeLever.rotation.y = 0.58 - this.brakePull * 0.24;
    this.rightBrakeLever.rotation.y = -0.58 + this.brakePull * 0.24;

    // Positive rotation.z leans +Y toward -X (left), matching positive steerAngle (left turn).
    // Gate smoothly to 0 at standstill (< 0.25 m/s) so wall stops never leave the bike leaning or twitching.
    const leanTarget =
      speedMs < 0.25 ? 0 : steerAngle * Math.min(1, (speedMs - 0.25) / 7.25) * 0.42;
    const cadenceSway = pedaling && speedMs > 0.6 ? Math.sin(this.wheelAngle * 0.45) * 0.022 : 0;
    this.bodyLeanGroup.rotation.z +=
      (leanTarget + cadenceSway - this.bodyLeanGroup.rotation.z) * Math.min(1, dt * 10);
    if (leanTarget === 0 && cadenceSway === 0 && Math.abs(this.bodyLeanGroup.rotation.z) < 1e-4) {
      this.bodyLeanGroup.rotation.z = 0;
    }
    this.bodyLeanGroup.position.y = hopY;

    // Crisp twist-bell vibration when ringing!
    if (this.bellJiggle > 0.01) {
      this.bellJiggle = Math.max(0, this.bellJiggle - dt * 3.8);
      this.bellRingMesh.rotation.y = 0.55 + Math.sin(this.bellJiggle * 38) * 0.35 * this.bellJiggle;
    } else {
      this.bellRingMesh.rotation.y = 0.55;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>(this.ownedTextures);

    this.root.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) {
        obj.dispose();
      }
      if (obj instanceof THREE.Mesh) {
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
      }
    });

    for (const t of texs) t.dispose();
    for (const m of mats) m.dispose();
    for (const g of geos) g.dispose();
  }
}
