/**
 * ColorGradingPass — Desktop-only cinematic finishing ShaderPass placed AFTER OutputPass.
 *
 * Because OutputPass already applies ACESFilmic tone mapping and linear-to-sRGB conversion,
 * this pass NEVER applies tone mapping again (zero double-tonemapping!). It applies:
 *   - Gentle filmic S-curve contrast
 *   - Lift / Gamma / Gain balance
 *   - Shadow / Highlight split-toning
 *   - Subtle perceptual vibrancy (saturation boost biased away from already-saturated colors)
 *   - Optical lens vignette
 *   - Subtle animated micro film grain
 *   - Ultra-subtle radial edge chromatic aberration (<= 0.0012 at screen corners)
 *
 * Only dynamically imported inside desktop `initPostProcessing()` so mobile never pulls `postfx-vendor`.
 * 100% Node/Vitest safe when `document`/`window` are undefined.
 */
import * as THREE from 'three';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

export type ColorGradingMoodKey = 'day' | 'golden' | 'blue-hour' | 'rain' | 'night' | 'snow';

export interface ColorGradingPreset {
  contrast: number;
  saturation: number;
  vibrancy: number;
  lift: readonly [number, number, number];
  gamma: readonly [number, number, number];
  gain: readonly [number, number, number];
  shadowTint: readonly [number, number, number];
  highlightTint: readonly [number, number, number];
  splitStrength: number;
  vignette: number;
  grain: number;
  ca: number;
}

export const COLOR_GRADING_PRESETS: Readonly<Record<ColorGradingMoodKey, ColorGradingPreset>> = {
  day: {
    contrast: 0.14,
    saturation: 1.04,
    vibrancy: 0.10,
    lift: [0.004, 0.006, 0.010],
    gamma: [1.0, 1.0, 1.0],
    gain: [1.02, 1.01, 0.99],
    shadowTint: [0.94, 0.98, 1.06],
    highlightTint: [1.04, 1.01, 0.96],
    splitStrength: 0.18,
    vignette: 0.16,
    grain: 0.007,
    ca: 0.0005,
  },
  golden: {
    contrast: 0.20,
    saturation: 1.08,
    vibrancy: 0.14,
    lift: [0.010, 0.006, 0.014],
    gamma: [1.03, 1.00, 0.96],
    gain: [1.07, 1.01, 0.91],
    shadowTint: [0.88, 0.92, 1.12],
    highlightTint: [1.10, 1.00, 0.86],
    splitStrength: 0.30,
    vignette: 0.24,
    grain: 0.009,
    ca: 0.0008,
  },
  'blue-hour': {
    contrast: 0.22,
    saturation: 1.10,
    vibrancy: 0.16,
    lift: [0.006, 0.010, 0.022],
    gamma: [0.98, 0.99, 1.05],
    gain: [1.02, 1.00, 1.08],
    shadowTint: [0.84, 0.92, 1.16],
    highlightTint: [1.12, 0.96, 1.04],
    splitStrength: 0.34,
    vignette: 0.28,
    grain: 0.011,
    ca: 0.0010,
  },
  rain: {
    contrast: 0.22,
    saturation: 0.96,
    vibrancy: 0.14,
    lift: [0.002, 0.008, 0.014],
    gamma: [0.97, 1.01, 1.04],
    gain: [0.96, 1.01, 1.05],
    shadowTint: [0.84, 0.96, 1.08],
    highlightTint: [1.06, 1.02, 0.96],
    splitStrength: 0.28,
    vignette: 0.30,
    grain: 0.012,
    ca: 0.0010,
  },
  night: {
    contrast: 0.24,
    saturation: 1.06,
    vibrancy: 0.15,
    lift: [0.004, 0.008, 0.018],
    gamma: [0.99, 1.00, 1.04],
    gain: [1.04, 1.02, 1.06],
    shadowTint: [0.82, 0.91, 1.14],
    highlightTint: [1.10, 1.00, 0.88],
    splitStrength: 0.36,
    vignette: 0.32,
    grain: 0.013,
    ca: 0.0011,
  },
  snow: {
    contrast: 0.15,
    saturation: 0.94,
    vibrancy: 0.08,
    lift: [0.008, 0.012, 0.018],
    gamma: [0.99, 1.00, 1.03],
    gain: [0.99, 1.01, 1.04],
    shadowTint: [0.90, 0.96, 1.08],
    highlightTint: [1.02, 1.02, 1.00],
    splitStrength: 0.20,
    vignette: 0.18,
    grain: 0.008,
    ca: 0.0006,
  },
};

const COLOR_GRADING_SHADER = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0.0 },
    uContrast: { value: COLOR_GRADING_PRESETS.day.contrast },
    uSaturation: { value: COLOR_GRADING_PRESETS.day.saturation },
    uVibrancy: { value: COLOR_GRADING_PRESETS.day.vibrancy },
    uLift: { value: new THREE.Vector3(...COLOR_GRADING_PRESETS.day.lift) },
    uGamma: { value: new THREE.Vector3(...COLOR_GRADING_PRESETS.day.gamma) },
    uGain: { value: new THREE.Vector3(...COLOR_GRADING_PRESETS.day.gain) },
    uShadowTint: { value: new THREE.Vector3(...COLOR_GRADING_PRESETS.day.shadowTint) },
    uHighlightTint: { value: new THREE.Vector3(...COLOR_GRADING_PRESETS.day.highlightTint) },
    uSplitStrength: { value: COLOR_GRADING_PRESETS.day.splitStrength },
    uVignette: { value: COLOR_GRADING_PRESETS.day.vignette },
    uGrain: { value: COLOR_GRADING_PRESETS.day.grain },
    uCa: { value: COLOR_GRADING_PRESETS.day.ca },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVibrancy;
    uniform vec3 uLift;
    uniform vec3 uGamma;
    uniform vec3 uGain;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uSplitStrength;
    uniform float uVignette;
    uniform float uGrain;
    uniform float uCa;
    varying vec2 vUv;

    float cgHash(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    void main() {
      vec2 centered = vUv - 0.5;
      float r2 = dot(centered, centered);

      // Ultra-subtle radial edge chromatic aberration (<= 0.0012 at screen corners)
      float caAmt = clamp(uCa, 0.0, 0.0012) * r2 * 2.4;
      vec2 caOff = centered * caAmt;
      float cr = texture2D(tDiffuse, clamp(vUv + caOff, 0.0, 1.0)).r;
      vec4 base = texture2D(tDiffuse, vUv);
      float cb = texture2D(tDiffuse, clamp(vUv - caOff, 0.0, 1.0)).b;
      vec3 col = vec3(cr, base.g, cb);

      // Lift / Gamma / Gain (post-OutputPass perceptual space; zero double tone-mapping)
      col = max(col * uGain + uLift, vec3(0.0));
      col = pow(col, 1.0 / max(uGamma, vec3(0.05)));

      // Filmic S-curve contrast
      vec3 sCurve = col * col * (3.0 - 2.0 * clamp(col, 0.0, 1.0));
      col = mix(col, sCurve, clamp(uContrast, 0.0, 0.65));

      // Shadow / Highlight split-toning
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 split = mix(uShadowTint, uHighlightTint, smoothstep(0.18, 0.78, lum));
      col *= mix(vec3(1.0), split, uSplitStrength);

      // Subtle saturation & vibrancy (protects already-saturated neons/signs)
      float maxC = max(col.r, max(col.g, col.b));
      float minC = min(col.r, min(col.g, col.b));
      float satMask = 1.0 - (maxC - minC);
      float effSat = uSaturation + uVibrancy * satMask;
      float finalLum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(finalLum), col, effSat);

      // Optical lens vignette
      float vig = 1.0 - smoothstep(0.22, 0.88, r2 * 2.0) * uVignette;
      col *= vig;

      // Subtle animated micro film grain
      float n = cgHash(gl_FragCoord.xy + vec2(fract(uTime * 17.3) * 191.0, fract(uTime * 11.7) * 137.0)) - 0.5;
      col += n * uGrain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), base.a);
    }
  `,
};

export interface ColorGradingPassHandle {
  readonly pass: ShaderPass;
  enabled: boolean;
  updateMood: (mood: ColorGradingMoodKey, dt: number, timeSec: number, instant?: boolean) => void;
  dispose: () => void;
}

export function createColorGradingPass(): ColorGradingPassHandle {
  const pass = new ShaderPass(COLOR_GRADING_SHADER);
  const u = pass.uniforms;

  const updateMood = (
    mood: ColorGradingMoodKey,
    dt: number,
    timeSec: number,
    instant = false,
  ) => {
    const p = COLOR_GRADING_PRESETS[mood] ?? COLOR_GRADING_PRESETS.day;
    const k = instant ? 1.0 : Math.min(1.0, 1.0 - Math.exp(-Math.max(0, dt) * 1.4));

    u.uTime.value = timeSec;
    u.uContrast.value += (p.contrast - u.uContrast.value) * k;
    u.uSaturation.value += (p.saturation - u.uSaturation.value) * k;
    u.uVibrancy.value += (p.vibrancy - u.uVibrancy.value) * k;
    u.uSplitStrength.value += (p.splitStrength - u.uSplitStrength.value) * k;
    u.uVignette.value += (p.vignette - u.uVignette.value) * k;
    u.uGrain.value += (p.grain - u.uGrain.value) * k;
    u.uCa.value += (Math.min(0.0012, p.ca) - u.uCa.value) * k;

    const lift = u.uLift.value as THREE.Vector3;
    const gamma = u.uGamma.value as THREE.Vector3;
    const gain = u.uGain.value as THREE.Vector3;
    const shadowTint = u.uShadowTint.value as THREE.Vector3;
    const highlightTint = u.uHighlightTint.value as THREE.Vector3;

    lift.set(
      lift.x + (p.lift[0] - lift.x) * k,
      lift.y + (p.lift[1] - lift.y) * k,
      lift.z + (p.lift[2] - lift.z) * k,
    );
    gamma.set(
      gamma.x + (p.gamma[0] - gamma.x) * k,
      gamma.y + (p.gamma[1] - gamma.y) * k,
      gamma.z + (p.gamma[2] - gamma.z) * k,
    );
    gain.set(
      gain.x + (p.gain[0] - gain.x) * k,
      gain.y + (p.gain[1] - gain.y) * k,
      gain.z + (p.gain[2] - gain.z) * k,
    );
    shadowTint.set(
      shadowTint.x + (p.shadowTint[0] - shadowTint.x) * k,
      shadowTint.y + (p.shadowTint[1] - shadowTint.y) * k,
      shadowTint.z + (p.shadowTint[2] - shadowTint.z) * k,
    );
    highlightTint.set(
      highlightTint.x + (p.highlightTint[0] - highlightTint.x) * k,
      highlightTint.y + (p.highlightTint[1] - highlightTint.y) * k,
      highlightTint.z + (p.highlightTint[2] - highlightTint.z) * k,
    );
  };

  return {
    pass,
    get enabled() {
      return pass.enabled;
    },
    set enabled(v: boolean) {
      pass.enabled = v;
    },
    updateMood,
    dispose: () => {
      pass.dispose();
    },
  };
}
