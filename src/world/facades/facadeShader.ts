/**
 * Photorealistic Montréal interior-mapping window & architectural PBR facade shader.
 *
 * Interior room raycasting (`facRoomLook`), curtains/blinds/shutters/sill-life (`facBehind`),
 * glass micro-wave distortion & opposite-street reflection (`facMirror`, `FACADE_MIRROR`, `FACADE_ACROSS`),
 * recessed masonry reveals, and rain soaking (`facSoaked`) are adapted and ported to TypeScript /
 * Three.js r176 GLSL from terminum-labs/boris-bikes (`src/facade/shader.js`, `src/facade/relief.js`),
 * licensed under the MIT License (Copyright (c) terminum-labs).
 *
 * All architectural styles, district rules, palettes, storefronts, and 2K Poly Haven PBR blending
 * are original to Montréal (Plateau red/brown triplex brick, Old Montréal greystone ashlar,
 * Saint-Marc limestone, Ville-Marie curtain-wall glass, charcoal loft towers, Montréal storefronts).
 */

import * as THREE from 'three';
import { FACADE_UNIFORMS, ensureFacadePbrMapsLoaded } from './facadeTextures';
import { getStyleSpec } from './montrealStyles';
import type {
  FacadeShaderOptions,
  Lod2FacadeMaterialOptions,
  Lod2SurfaceMode,
  MontrealFacadeStyle,
} from './types';

/**
 * Shared GLSL helpers: deterministic hashing, smooth antialiased lines, rain soaking,
 * boris-bikes-inspired 3D raycasted box rooms (`facRoomLook`), curtains/blinds/sill objects
 * (`facBehind`), and glass micro-wave + opposite-street mirror (`facMirror`).
 */
const FACADE_COMMON_GLSL = /* glsl */ `
uniform float uNight;
uniform float uDay;
uniform float uGlow;
uniform float uGolden;
uniform float uWet;
uniform float uSnow;
uniform sampler2D tFacadeNoise;

varying vec3 vFacWorld;
varying vec3 vFacNorm;
varying vec2 vFacUv;

vec3 fCol;
vec3 fEmis;
vec3 fN;
float fRough;
float fMetal;
float fGlass;
float fGlassBoost;
float fStreet;
float fSunny;
vec3 fHouse;
float facDist;

float fH1(float a, float b) {
  return fract(sin(a * 12.9898 + b * 78.233) * 43758.5453);
}

float fH2(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float fLn(float d, float w, float a) {
  return smoothstep(w + a, w - a, abs(d)) * min(1.0, (w / max(a, 1e-4)) * 1.15);
}

float fBxm(vec2 q, vec2 h, float a) {
  vec2 d = smoothstep(h + a, h - a, abs(q));
  return d.x * d.y;
}

vec3 fSrgb(vec3 c) {
  return pow(max(c, vec3(0.0)), vec3(2.2));
}

// Dull overly saturated vertex/Overture tints so fired clay & stone look natural
vec3 fDull(vec3 c, float keepSat) {
  float lum = dot(c, vec3(0.299, 0.587, 0.114));
  return mix(vec3(lum), c, keepSat);
}

// Rain darkening: masonry drinks more water than painted trim or glass (from boris-bikes SOAK)
vec3 fSoaked(vec3 c, float absorb, float k) {
  float l = dot(c, vec3(0.3, 0.6, 0.1));
  return mix(c, mix(vec3(l), c, 1.16) * (1.0 - absorb), clamp(k * uWet, 0.0, 1.0));
}

vec3 fSunLocal(vec3 wn, vec3 tg, vec3 bt) {
#if NUM_DIR_LIGHTS > 0
  vec3 s = (vec4(directionalLights[0].direction, 0.0) * viewMatrix).xyz;
  return vec3(dot(s, tg), dot(s, bt), dot(s, wn));
#else
  return vec3(0.35, 0.72, 0.58);
#endif
}

// True 3D raycasted box room behind window glass (ported from boris-bikes roomLook())
// mode: 0 = residential apartment, 1 = modern office, 2 = ground-floor retail shop / cafe
vec3 facRoomLook(vec2 q, vec2 hs, vec3 rd, float id, float depth, float mode) {
  vec3 o = vec3(q, 0.0);
  vec3 d = rd;
  d.z = min(d.z, -0.055);
  vec3 lo = vec3(-hs.x, -hs.y, -depth);
  vec3 hi = vec3(hs.x, hs.y, 0.0);
  vec3 t = (mix(lo, hi, step(0.0, d)) - o) / d;
  float k = min(min(t.x, t.y), t.z);
  vec3 p = o + d * k;

  float hu = fH1(id, 3.1);
  vec3 wallc;
  if (mode > 1.5) {
    // Montreal cafes, boulangeries, boutiques: rich warm wood, cream plaster & heritage slate interiors
    wallc = hu < 0.35 ? fSrgb(vec3(0.76, 0.67, 0.54))
          : hu < 0.60 ? fSrgb(vec3(0.54, 0.39, 0.27))
          : hu < 0.80 ? fSrgb(vec3(0.36, 0.43, 0.39))
          : fSrgb(vec3(0.66, 0.51, 0.40));
  } else if (mode > 0.5) {
    // Offices: neutral gypsum & warm grey acoustic partitions
    wallc = mix(fSrgb(vec3(0.76, 0.75, 0.71)), fSrgb(vec3(0.56, 0.58, 0.61)), hu);
  } else {
    // Apartments: lived-in cream plaster, warm stone, muted sage, slate
    wallc = hu < 0.45 ? fSrgb(vec3(0.72, 0.65, 0.55))
          : hu < 0.72 ? fSrgb(vec3(0.54, 0.52, 0.48))
          : fSrgb(vec3(0.44, 0.48, 0.46));
  }
  wallc *= 0.80 + 0.28 * fH1(id, 4.3);

  vec3 c;
  float lampGlow = 0.0;
  float fy = p.y + hs.y;

  if (k == t.y) {
    if (d.y > 0.0) {
      // Ceiling with recessed office strip lights or warm apartment/cafe pendant fixtures
      vec2 grid = vec2(p.x, p.z) / (mode > 0.5 && mode < 1.5 ? vec2(1.25, 1.55) : vec2(1.55, 1.55));
      vec2 f = fract(grid) - 0.5;
      float fixture = mode > 0.5 && mode < 1.5
        ? fBxm(f, vec2(0.36, 0.08), 0.03)
        : smoothstep(0.16, 0.05, length(f));
      c = fSrgb(vec3(0.60, 0.58, 0.54)) * 0.78;
      lampGlow = fixture * (mode > 1.5 ? 2.4 : mode > 0.5 ? 1.7 : 1.25);
    } else {
      // Floor: warm hardwood planks or commercial carpet/terrazzo
      c = mode > 0.5 && mode < 1.5 ? fSrgb(vec3(0.34, 0.35, 0.38)) : fSrgb(vec3(0.34, 0.24, 0.16));
      c *= 0.86 + 0.20 * step(0.5, fract(p.x * 3.8));
    }
  } else {
    bool back = (k == t.z);
    c = wallc * (back ? 1.0 : 0.74);
    if (back) {
      if (mode < 0.5) {
        // Framed painting / bookshelf / wainscoting silhouette on apartment back wall
        float pic = fBxm(p.xy - vec2((fH1(id, 5.1) - 0.5) * 0.9, 0.18), vec2(0.36, 0.26), 0.015);
        c = mix(c * (1.0 - 0.22 * step(fy, 0.85)), fSrgb(vec3(0.24, 0.26, 0.28)), pic);
      } else if (mode > 1.5) {
        // Boutique / cafe back shelving, warm oak cabinetry & hanging display panels
        float shelf = smoothstep(0.06, 0.015, abs(fract(fy * 1.85) - 0.5)) * step(0.82, fy) * step(fy, 2.45);
        float goods = step(0.32, fH1(floor(p.x * 3.6), floor(fy * 1.85) + id)) * step(0.82, fy) * step(fy, 2.38);
        vec3 shelfCol = fSrgb(vec3(0.24, 0.17, 0.12));
        vec3 goodsCol = mix(fSrgb(vec3(0.68, 0.44, 0.24)), fSrgb(vec3(0.32, 0.42, 0.48)), fH1(floor(p.x * 3.6), id + 2.0));
        c = mix(c, goodsCol, goods * 0.38);
        c = mix(c, shelfCol, shelf * 0.65);
      }
    }
  }

  // Mid-room architectural depth plane: counter / desk / cafe table / boutique display
  if (mode > 0.5) {
    float zMid = mode > 1.5 ? -1.45 : -2.25;
    float kz = zMid / d.z;
    if (kz > 0.0 && kz < k) {
      vec3 e = o + d * kz;
      float ey = e.y + hs.y;
      float cx = (fH1(id, 11.3) - 0.5) * hs.x * 0.72;
      if (abs(e.x - cx) < hs.x * 0.44 && ey < (mode > 1.5 ? 1.08 : 0.85)) {
        c = mix(fSrgb(vec3(0.26, 0.19, 0.13)), fSrgb(vec3(0.62, 0.53, 0.41)), step(mode > 1.5 ? 0.96 : 0.76, ey));
        k = kz;
        lampGlow = 0.0;
      }
    }
    // Cozy Montreal cafe / boutique Edison pendant lamps hanging near front window plane
    if (mode > 1.5) {
      float zPend = -0.92;
      float kp = zPend / d.z;
      if (kp > 0.0 && kp < k) {
        vec3 ep = o + d * kp;
        float px = fract((ep.x + hs.x) / 1.45) * 1.45 - 0.725;
        float bulbY = hs.y - 0.52 - 0.14 * fH1(floor((ep.x + hs.x) / 1.45), id + 9.0);
        float cord = step(abs(px), 0.010) * step(bulbY + 0.09, ep.y) * step(ep.y, hs.y);
        float shade = smoothstep(0.11, 0.07, length(vec2(px, (ep.y - bulbY - 0.04) * 1.35))) * step(bulbY, ep.y);
        float bulb = smoothstep(0.065, 0.02, length(vec2(px, ep.y - bulbY + 0.01)));
        if (cord > 0.5 || shade > 0.25 || bulb > 0.2) {
          vec3 pCol = mix(fSrgb(vec3(0.14, 0.14, 0.15)), fSrgb(vec3(0.76, 0.62, 0.36)), shade * 0.65);
          c = mix(c, pCol, clamp(max(cord, shade), 0.0, 1.0));
          lampGlow = max(lampGlow, bulb * 2.6);
          k = kp;
        }
      }
    }
  }

  float dz = -d.z * k;
  float depthAtten = mode > 1.5
    ? mix(0.42 + 0.96 * exp(-dz * 0.46), 0.82 + 0.48 * exp(-dz * 0.28), uGlow)
    : exp(-dz * 0.22);
  vec3 lampTint = mode > 0.5 && mode < 1.5
    ? mix(vec3(0.95, 0.96, 1.0), vec3(1.0, 0.88, 0.68), fH1(id, 8.8))
    : vec3(1.0, 0.84, 0.54);
  float hdrLampScale = mode > 1.5 ? (0.42 * uDay + 1.55 * uGlow) : (0.06 * uDay + 1.18 * uGlow);
  return c * depthAtten + lampTint * lampGlow * hdrLampScale;
}

// Curtains, venetian slats, roller blinds, net curtains & sill objects (ported from boris-bikes behind())
void facBehind(
  vec2 r, vec2 hs, vec3 rd, float id, float houseSeed, bool office, float mask,
  out vec3 clothAlbedo, out vec3 interiorEmis
) {
  clothAlbedo = vec3(0.0);
  interiorEmis = vec3(0.0);
  if (mask < 0.01) return;

  float iz = 1.0 / max(0.08, -rd.z);
  vec2 r2 = r + rd.xy * iz * 0.095;
  vec2 px = fwidth(r2);
  vec2 sm = smoothstep(vec2(0.18, 0.18), vec2(0.45, 0.52), px / vec2(0.11, 0.045));
  float up = hs.y - r2.y;
  float tall = hs.y * 2.0;
  float w = texture2D(tFacadeNoise, vec2(r2.x * 0.85 + id * 3.7, r2.y * 0.07 + id)).r - 0.5;

  float b = fH1(id, 5.7);
  if (fH1(id, 7.7) < 0.58) b = fH1(houseSeed, 5.7);
  float a = fH1(id, 3.3);

  float cur = 0.0;
  float fold = 1.0;
  float thin = 0.35;
  vec3 cc = fSrgb(vec3(0.86, 0.84, 0.79));

  if (fH1(houseSeed, 2.2) > 0.48) {
    float t = fH1(houseSeed, 2.9);
    cc = fSrgb(
      t < 0.22 ? vec3(0.64, 0.62, 0.58)
      : t < 0.42 ? vec3(0.72, 0.60, 0.44)
      : t < 0.60 ? vec3(0.46, 0.24, 0.20)
      : t < 0.78 ? vec3(0.32, 0.40, 0.35)
      : vec3(0.28, 0.33, 0.42)
    );
  }

  if (office) {
    if (b < 0.58) {
      float drop = tall * (a < 0.28 ? 0.92 : 0.15 + 0.78 * a);
      cur = step(up, drop);
      fold = mix(0.72 + 0.28 * step(0.32, fract(r2.y / 0.048)), 0.91, sm.y);
      cc = fSrgb(vec3(0.76, 0.76, 0.74));
      thin = 0.42;
    }
  } else if (b < 0.24) {
    // Roller blind at varied heights
    float e = tall * (a < 0.16 ? 0.95 : 0.10 + 0.75 * a * a);
    cur = step(up, e);
    fold = (1.0 - 0.28 * smoothstep(0.035, 0.0, e - up)) * (1.0 + 0.09 * w);
    thin = 0.58;
    cc = mix(cc, fSrgb(vec3(0.88, 0.86, 0.81)), 0.65);
  } else if (b < 0.36) {
    // Venetian slats
    float e = tall * (a < 0.45 ? 0.94 : 0.20 + a * 0.72);
    float t = r2.y / 0.044;
    cur = step(up, e) * mix(mix(1.0, 0.74, smoothstep(0.55, 0.76, fract(t))), 0.90, sm.y);
    fold = mix(0.72 + 0.42 * fract(t), 0.94, sm.y);
    thin = 0.40;
    cc = fSrgb(vec3(0.84, 0.83, 0.79));
  } else if (b < 0.66) {
    // Parted drapery curtains with vertical folds
    float wd = min(hs.x, 0.72);
    float L = wd * (0.16 + 0.58 * a);
    float R = wd * (0.16 + 0.58 * fH1(id, 3.9));
    if (fH1(id, 4.7) < 0.10) { L = hs.x * 1.02; R = hs.x * 1.02; }
    float e = r2.x < 0.0 ? r2.x + hs.x - L : hs.x - R - r2.x;
    cur = step(e + w * 0.06, 0.0);
    fold = 0.68 + 0.36 * (1.0 - sm.x) * sin(r2.x * 48.0 + 8.0 * w + 2.0 * sin(r2.x * 17.0 + id * 7.0));
    thin = 0.32;
  } else if (b < 0.80) {
    // Sheer white / cream net curtain
    cur = (a < 0.46 ? step(tall * 0.48, up) : 1.0) * (0.52 + 0.14 * (1.0 - sm.x) * sin(r2.x * 64.0 + 10.0 * w));
    fold = 0.90 + 0.16 * w;
    cc = fSrgb(vec3(0.91, 0.90, 0.87));
    thin = 0.68;
  }

  float litChance = office ? 0.50 : 0.44;
  float lit = step(litChance, fH1(id, 9.1));
  float sillLamp = 0.0;

  // Occasional potted plant or table lamp silhouetted on residential sill
  if (!office && fH1(id, 21.3) > 0.74 && sm.x < 0.7) {
    float ox = (fH1(id, 22.1) - 0.5) * hs.x * 1.15;
    float objK = fH1(id, 23.7);
    vec2 q = vec2(r2.x - ox, r2.y + hs.y);
    float om = 0.0;
    vec3 oc = vec3(0.0);
    if (objK < 0.55) {
      // Houseplant in terracotta/ceramic pot
      float lf = texture2D(tFacadeNoise, q * 3.4 + id).a;
      om = step(length((q - vec2(0.0, 0.28)) * vec2(1.15, 0.80)), 0.18 + 0.14 * lf) * step(0.32, lf);
      oc = mix(vec3(0.03, 0.06, 0.02), vec3(0.11, 0.17, 0.06), lf);
      if (q.y < 0.14 && abs(q.x) < 0.06 + 0.14 * q.y) {
        om = 1.0;
        oc = objK < 0.3 ? fSrgb(vec3(0.46, 0.24, 0.15)) : fSrgb(vec3(0.56, 0.54, 0.49));
      }
    } else {
      // Warm bedside / window table lamp (natural muted linen shade by day, warm glow at dusk/night)
      float stand = step(abs(q.x), 0.022) * step(q.y, 0.28);
      float shade = step(abs(q.x), 0.14 - 0.24 * (q.y - 0.26)) * step(0.26, q.y) * step(q.y, 0.45);
      om = clamp(stand + shade, 0.0, 1.0);
      oc = mix(fSrgb(vec3(0.26, 0.24, 0.22)), fSrgb(vec3(0.62, 0.56, 0.46)), shade);
      sillLamp = shade * lit;
    }
    cc = mix(cc, oc, om);
    fold = mix(fold, 1.0, om);
    cur = max(cur, om);
  }

  vec3 rm = facRoomLook(
    r,
    vec2(office ? 2.5 : 1.7, max(office ? 1.55 : 1.45, hs.y + 0.12)),
    rd,
    id * 57.3,
    office ? 5.8 : 3.6,
    office ? 1.0 : 0.0
  ) * mask;

  cc *= fold * mask;
  // Soft daylight bouncing off curtains/blinds behind glass
  clothAlbedo = cc * cur * 0.34 * (0.72 + 0.28 * smoothstep(0.0, 0.5, up));

  // Warm tungsten residential vs crisp neutral-warm office illumination
  vec3 lc = office
    ? mix(vec3(1.0, 0.84, 0.58), vec3(0.84, 0.92, 1.0), step(0.45, fH1(id, 4.4)))
    : mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.84, 0.54), fH1(id, 4.4));

  float dayAmb = 0.055 * uDay;
  float dim = 0.54 + 0.56 * fH1(id, 6.1);
  vec3 nightRoom = mix(
    rm * lc * 1.82,
    cc * lc * mix(0.34, 1.06, thin) * (0.80 + 0.48 * smoothstep(-hs.y, hs.y, r2.y)) + sillLamp * vec3(2.25, 1.52, 0.74) * mask,
    cur
  );
  // HDR headroom (1.3-2.3 linear on bright lit night interiors & sill lamps) for crisp Bloom
  interiorEmis = mix(rm * dayAmb, cc * 0.035 * uDay, cur) + nightRoom * lit * dim * uGlow * 1.38;
}

// Glass micro-waviness + soft reflected opposite-street silhouette (ported from boris-bikes mirror())
void facMirror(float k, vec2 pane, vec3 rd, vec2 p, float seed, float oldGlass, vec3 wn, vec3 tg, vec3 bt) {
  if (k < 0.005) return;
  fGlass = k;
  // Subtle per-pane installation tilt + broad gentle architectural glass wave (zero high-freq camo distortion)
  vec2 tilt = (vec2(fH1(pane.x, pane.y), fH1(pane.y, pane.x + 3.1)) - 0.5) * 0.015;
  vec2 wave = (texture2D(tFacadeNoise, p * vec2(0.14, 0.11) + pane * 0.137).rg - 0.5) * mix(0.004, 0.012, oldGlass);
  vec2 pert = tilt + wave;
  fN = normalize(vec3(mix(fN.xy, pert, k), 1.0));

  vec3 refl = vec3(rd.x + 1.4 * pert.x, rd.y + 1.4 * pert.y, -rd.z);
  // Clamp projection distance at grazing angles so reflections never smear into blobs
  float dist = min(24.0, 14.0 / max(0.24, refl.z));
  float hy = p.y + refl.y * dist;
  float hx = p.x + refl.x * dist;
  float oppTop = 12.5 + 5.5 * fH1(floor(hx / 11.0), seed);
  // Lower panes softly echo the street across; smoothly fade out before 68m LOD boundary
  float streetFade = 1.0 - smoothstep(48.0, 66.0, facDist);
  fStreet = k * (1.0 - smoothstep(oppTop - 2.5, oppTop + 2.5, hy)) * streetFade;

  float nr = floor(hx / 10.5);
  float c1 = fH1(nr, 4.2);
  vec3 oppCol = c1 < 0.34 ? fSrgb(vec3(0.46, 0.34, 0.28))
              : c1 < 0.66 ? fSrgb(vec3(0.48, 0.47, 0.44))
              : fSrgb(vec3(0.54, 0.52, 0.48));
  float blur = 0.09 + dist * 0.004;
  vec2 og = abs(fract(vec2(hx / 2.8, hy / 3.4)) - 0.5);
  float ow = (1.0 - smoothstep(0.16, 0.24 + blur, og.x)) * (1.0 - smoothstep(0.22, 0.30 + blur, og.y));
  float oppLit = step(0.56, fH1(floor(hx / 2.8), floor(hy / 3.4) + seed * 7.0)) * uGlow;
  vec3 oppWinCol = mix(vec3(0.06, 0.08, 0.11), vec3(0.95, 0.72, 0.38) * 1.4, oppLit);
  oppCol = mix(oppCol, oppWinCol, ow * mix(0.52, 0.85, oppLit));
  oppCol = mix(oppCol, vec3(0.16, 0.16, 0.17), smoothstep(0.8, -0.4, hy));
  fHouse = oppCol;

  vec3 s = fSunLocal(wn, tg, bt);
  fSunny = smoothstep(0.05, 0.35, -s.z) * (-s.z) * 0.65;
}
`;

/**
 * Evaluate architectural masonry, window surrounds, recessed reveals, mullions, curtains/rooms,
 * and glass reflection for any of the 6 Montreal wall styles OR ground-floor storefronts.
 *
 * Expects `sampleMasonry(int pbrKind, vec2 uvM, out vec3 texCol, out vec3 texNor, out float texRough)`
 * to be declared before this block (per-style single PBR set for chunk materials, or multi-set for LOD2).
 */
const FACADE_CORE_GLSL = /* glsl */ `
// Evaluate one of the 6 Montreal wall styles (0=plateau brick, 1=greystone, 2=curtain glass,
// 3=limestone, 4=brownstone, 5=charcoal tower)
void evalMontrealWall(
  int styleId, vec2 p, float bSeed, vec3 bTint, vec3 rd, float iz,
  float aa, float far, vec4 nA, vec4 nB, vec3 wn, vec3 tg, vec3 bt
) {
  // Ground-floor dampness & upper rain-streak soot (smoothly faded to 0.5 before 68m cutoff)
  float sootStreak = facDist < 68.0
    ? mix(
        texture2D(tFacadeNoise, vec2(p.x / 2.4 + bSeed * 0.37, p.y / 19.0)).r,
        0.5,
        smoothstep(48.0, 68.0, facDist)
      )
    : 0.5;
  float damp = 1.0 - smoothstep(0.0, 0.95, p.y + (nB.r - 0.5) * 0.55);

  // ---- STYLE 2 & 5: Downtown Curtain-Wall Glass & Charcoal Modern Office / Loft Towers ----
  if (styleId == 2 || styleId == 5) {
    bool isCharcoal = (styleId == 5);
    float fh = isCharcoal ? mix(3.45, 3.80, fH1(bSeed, 1.3)) : mix(3.60, 4.05, fH1(bSeed, 1.3));
    float bw = isCharcoal ? mix(1.85, 2.55, fH1(bSeed, 2.1)) : mix(1.45, 1.95, fH1(bSeed, 2.1));
    float fl = floor(p.y / fh);
    float y = p.y - fl * fh;
    float bi = floor(p.x / bw);
    float lx = p.x - (bi + 0.5) * bw;

    // Opaque spandrel slab band at base of each floor
    float spH = isCharcoal ? mix(0.95, 1.18, fH1(bSeed, 3.4)) : mix(0.76, 0.98, fH1(bSeed, 3.4));
    float sp = smoothstep(spH + aa, spH - aa, y);

    // Metallic mullions, vertical structural piers, and transom bar
    float pierW = isCharcoal ? 0.14 : 0.048;
    float edgeX = bw * 0.5 - abs(lx);
    float mu = smoothstep(pierW + aa, pierW - aa, edgeX);
    // Horizontal transom & sill cap
    mu = max(mu, fLn(y - spH, 0.035, aa));
    mu = max(mu, fLn(y - fh + 0.04, 0.032, aa));
    if (facDist < 85.0) {
      float transomFade = 1.0 - smoothstep(70.0, 85.0, facDist);
      if (isCharcoal && fH1(bSeed, 4.9) > 0.38) {
        mu = max(mu, fLn(y - (spH + (fh - spH) * 0.66), 0.022, aa) * transomFade);
      } else if (!isCharcoal && fH1(bSeed, 4.9) > 0.45) {
        mu = max(mu, fLn(y - (spH + (fh - spH) * 0.72), 0.018, aa) * transomFade);
      }
    }
    // Every 3rd bay gets a slightly deeper structural fin on downtown towers
    if (mod(bi, 3.0) < 0.5) {
      mu = max(mu, smoothstep(pierW * 1.6 + aa, pierW * 1.6 - aa, edgeX) * 0.95);
    }

    // Only sample limestone PBR on spandrel pixels within 58m, smoothly blended to exact limestone mean
    vec3 limeMean = vec3(0.5626, 0.3802, 0.2169);
    vec3 pbrC = limeMean;
    vec3 pbrN = vec3(0.0, 0.0, 1.0);
    float pbrR = 0.85;
    if (sp > 0.01 && facDist < 58.0) {
      sampleMasonry(2, p / 3.0, pbrC, pbrN, pbrR);
      pbrC = mix(pbrC, limeMean, smoothstep(42.0, 58.0, facDist));
    }

    vec3 glassTint;
    vec3 spandrelCol;
    vec3 mullCol;
    if (isCharcoal) {
      float pick = fH1(bSeed, 6.2);
      spandrelCol = pick < 0.45 ? fSrgb(vec3(0.24, 0.27, 0.31))
                  : pick < 0.78 ? fSrgb(vec3(0.31, 0.33, 0.36))
                  : fSrgb(vec3(0.28, 0.25, 0.24));
      spandrelCol *= mix(0.84, 1.12, dot(pbrC, vec3(0.33))) * fDull(bTint, 0.55);
      mullCol = fSrgb(vec3(0.18, 0.20, 0.23));
      glassTint = fSrgb(vec3(0.08, 0.11, 0.14));
    } else {
      float pick = fH1(bSeed, 6.2);
      glassTint = pick < 0.38 ? fSrgb(vec3(0.10, 0.17, 0.23))
                : pick < 0.70 ? fSrgb(vec3(0.13, 0.21, 0.22))
                : fSrgb(vec3(0.12, 0.15, 0.19));
      spandrelCol = mix(glassTint * 1.35, fSrgb(vec3(0.26, 0.32, 0.38)), 0.45) * fDull(bTint, 0.6);
      mullCol = mix(fSrgb(vec3(0.46, 0.50, 0.54)), fSrgb(vec3(0.22, 0.25, 0.28)), step(0.45, fH1(bSeed, 7.1)));
    }

    float winMask = (1.0 - mu) * (1.0 - sp);
    float winH = fh - spH;
    float roomGroup = floor(bi / 2.0);
    float roomId = fH1(roomGroup + bSeed * 97.0, fl + 3.0);

    vec3 clothA = vec3(0.0);
    vec3 roomEmis = vec3(0.0);
    float glassAmt = (1.0 - mu) * mix(1.0, isCharcoal ? 0.18 : 0.55, sp);
    float paneVar = 0.88 + 0.24 * fH1(bi + bSeed * 31.0, fl);

    float winLod = smoothstep(50.0, 68.0, facDist);
    vec3 farClothA = vec3(0.0);
    vec3 farRoomEmis = vec3(0.0);
    if (winLod > 0.001 && winMask > 0.01) {
      // Fast distant curtain-wall glass: subtle office blind tint + HDRI Fresnel + night office glow
      float blindF = step(0.44, fH1(roomId, 5.7)) * step(0.35 + 0.5 * fH1(roomId, 3.3), (y - spH) / max(0.1, winH));
      farClothA = vec3(0.065, 0.068, 0.072) * blindF * winMask;
      if (uGlow > 0.01) {
        float lit = step(0.50, fH1(roomId, 9.1));
        vec3 lc = mix(vec3(1.0, 0.84, 0.58), vec3(0.84, 0.92, 1.0), step(0.45, fH1(roomId, 4.4)));
        farRoomEmis = lc * lit * (0.48 + 0.64 * fH1(roomId, 6.1)) * (1.0 - 0.30 * blindF) * uGlow * winMask * 0.95;
      }
    }
    if (facDist < 68.0) {
      vec2 r = vec2(lx, y - spH - winH * 0.5);
      facBehind(r, vec2(bw * 0.5, winH * 0.5), rd, roomId, bSeed, true, winMask, clothA, roomEmis);
      clothA = mix(clothA, farClothA, winLod);
      roomEmis = mix(roomEmis, farRoomEmis, winLod);
    } else {
      clothA = farClothA;
      roomEmis = farRoomEmis;
    }

    vec3 surf = mix(glassTint * paneVar, spandrelCol * (0.88 + 0.22 * nA.r), sp);
    surf *= 1.0 - 0.18 * sp * smoothstep(0.12, 0.0, y);
    surf = mix(surf, mullCol * (0.90 + 0.16 * nB.r), mu);
    surf += clothA * winMask * 0.85;

    fCol = surf;
    fEmis = roomEmis * (isCharcoal ? 1.05 : 1.15);
    fRough = mix(0.055, isCharcoal ? 0.52 : 0.24, max(mu, sp * (isCharcoal ? 0.85 : 0.42)));
    fMetal = mix(isCharcoal ? 0.16 : 0.26, isCharcoal ? 0.48 : 0.62, max(mu * 0.9, sp * (isCharcoal ? 0.22 : 0.35)));
    float norFade = 1.0 - smoothstep(42.0, 58.0, facDist);
    fN = normalize(vec3(mix(vec2(0.0), pbrN.xy * 0.35 * norFade, sp * (isCharcoal ? 1.0 : 0.35)), 1.0));
    fGlassBoost = isCharcoal ? 0.13 : 0.16;

    if (facDist < 68.0) {
      facMirror(glassAmt, vec2(bi + bSeed * 53.0, fl * 2.0 + sp), rd, p, bSeed, 0.12, wn, tg, bt);
    } else {
      fGlass = glassAmt;
    }
    return;
  }

  // ---- STYLES 0, 1, 3, 4: Authentic Masonry Montreal Architecture ----
  // 0 = Plateau Red Brick, 1 = Old Montreal Greystone, 3 = Saint-Marc Limestone, 4 = Plateau Brownstone
  int pbrKind = (styleId == 0 || styleId == 4) ? 0 : (styleId == 1 ? 1 : 2);
  float tileM = pbrKind == 0 ? 2.5 : (pbrKind == 1 ? 2.1 : 3.0);
  vec2 pbrUv = p / tileM + vec2(bSeed * 1.7, bSeed * 0.9);

  vec3 texCol, texNor;
  float texRough;
  sampleMasonry(pbrKind, pbrUv, texCol, texNor, texRough);

  // Extract relative grain around exact per-texture linear luminance mean so photographic mortar/block
  // detail resolves cleanly up close while far-distance fallback matches mean color 100% identically
  float texLum = max(0.005, dot(texCol, vec3(0.299, 0.587, 0.114)));
  vec3 baseWall;
  vec3 trimCol;
  vec3 frameCol;
  float fh;
  float bw;
  float dep;
  float archAmt = 0.0;
  float cols = 2.0;
  float rows = 2.0;
  bool hasBalcony = false;
  float oldGlass = 0.65;
  bool isOfficeStyle = false;

  // Street-level (<55m) fired-clay brick & coursed ashlar micro-relief state
  float streetRelief = 1.0 - smoothstep(38.0, 55.0, facDist);
  float masonryMortarMask = 0.0;
  float masonryRoughShift = 0.0;
  vec2 masonryBevelN = vec2(0.0);

  if (styleId == 0) {
    // Plateau Red Brick Triplex (calibrated to brick_diff.webp exact linear mean lum 0.0700)
    float pk = fH1(bSeed, 10.1);
    vec3 pal = pk < 0.32 ? fSrgb(vec3(0.55, 0.27, 0.21))
             : pk < 0.64 ? fSrgb(vec3(0.49, 0.25, 0.20))
             : pk < 0.84 ? fSrgb(vec3(0.60, 0.32, 0.24))
             : fSrgb(vec3(0.45, 0.24, 0.20));
    float brickRel = clamp(texLum / 0.0700, 0.40, 1.85);
    vec3 brickScan = texCol * (0.145 / 0.0700);
    baseWall = mix(brickScan, pal * brickRel, 0.48);
    if (facDist < 55.0) {
      // Street-level running-bond clay brick relief: warmer per-brick hue/roughness variance & deep mortar
      vec2 brk = vec2(p.x / 0.215, p.y / 0.068);
      float rowI = floor(brk.y);
      float colX = brk.x + mod(rowI, 2.0) * 0.5;
      vec2 brkId = vec2(floor(colX), rowI);
      vec2 brkF = fract(vec2(colX, brk.y));
      float hVar = fH1(brkId.x * 3.7 + bSeed * 43.0, brkId.y * 7.3);
      float hTone = fH1(brkId.x * 11.1 + bSeed * 19.0, brkId.y * 4.9);
      float jH = smoothstep(0.115 + aa * 2.2, 0.032, min(brkF.y, 1.0 - brkF.y));
      float jV = smoothstep(0.055 + aa * 1.4, 0.015, min(brkF.x, 1.0 - brkF.x));
      float mMask = clamp(max(jH, jV), 0.0, 1.0) * (1.0 - far * 0.78) * streetRelief;
      vec3 clayShift = mix(vec3(0.90, 0.84, 0.80), vec3(1.18, 1.02, 0.88), hVar);
      vec3 warmBrick = baseWall * clayShift * (0.86 + 0.28 * hTone);
      vec3 mortarCol = mix(fSrgb(vec3(0.36, 0.34, 0.30)), fSrgb(vec3(0.24, 0.22, 0.19)), nB.r);
      baseWall = mix(warmBrick, mortarCol * 0.72, mMask * 0.68);
      baseWall *= 1.0 + smoothstep(0.20, 0.08, 1.0 - brkF.y) * (1.0 - mMask) * streetRelief * 0.09;
      masonryMortarMask = mMask;
      masonryRoughShift = mix((hVar - 0.45) * 0.18, 0.16, mMask);
      masonryBevelN = vec2(
        (smoothstep(0.11, 0.02, brkF.x) - smoothstep(0.11, 0.02, 1.0 - brkF.x)) * 0.34,
        (smoothstep(0.18, 0.04, brkF.y) - smoothstep(0.18, 0.04, 1.0 - brkF.y)) * 0.48
      ) * (1.0 - mMask * 0.5) * streetRelief;
    }
    baseWall *= mix(vec3(1.0), fDull(bTint, 0.45), 0.55);
    trimCol = mix(fSrgb(vec3(0.69, 0.66, 0.60)), fSrgb(vec3(0.59, 0.57, 0.53)), fH1(bSeed, 11.2));
    frameCol = fH1(bSeed, 12.3) < 0.58 ? fSrgb(vec3(0.86, 0.85, 0.81))
             : fH1(bSeed, 12.3) < 0.82 ? fSrgb(vec3(0.15, 0.22, 0.18))
             : fSrgb(vec3(0.17, 0.18, 0.20));
    fh = mix(3.15, 3.40, fH1(bSeed, 13.1));
    bw = mix(2.35, 2.75, fH1(bSeed, 14.1));
    dep = 0.18;
    archAmt = fH1(bSeed, 15.1) > 0.66 ? 0.32 : 0.0;
    hasBalcony = fH1(bSeed, 16.2) > 0.42;
  } else if (styleId == 4) {
    // Plateau / Mile End Brownstone & Deep Terracotta Triplex
    float pk = fH1(bSeed, 10.1);
    vec3 pal = pk < 0.38 ? fSrgb(vec3(0.42, 0.29, 0.23))
             : pk < 0.72 ? fSrgb(vec3(0.49, 0.31, 0.23))
             : fSrgb(vec3(0.36, 0.26, 0.22));
    float brickRel = clamp(texLum / 0.0700, 0.40, 1.80);
    baseWall = pal * brickRel;
    if (facDist < 55.0) {
      vec2 brk = vec2(p.x / 0.225, p.y / 0.072);
      float rowI = floor(brk.y);
      float colX = brk.x + mod(rowI, 2.0) * 0.5;
      vec2 brkId = vec2(floor(colX), rowI);
      vec2 brkF = fract(vec2(colX, brk.y));
      float hVar = fH1(brkId.x * 5.3 + bSeed * 29.0, brkId.y * 6.1);
      float jH = smoothstep(0.115 + aa * 2.2, 0.032, min(brkF.y, 1.0 - brkF.y));
      float jV = smoothstep(0.055 + aa * 1.4, 0.015, min(brkF.x, 1.0 - brkF.x));
      float mMask = clamp(max(jH, jV), 0.0, 1.0) * (1.0 - far * 0.78) * streetRelief;
      vec3 clayShift = mix(vec3(0.92, 0.86, 0.80), vec3(1.16, 1.01, 0.89), hVar);
      vec3 mortarCol = mix(fSrgb(vec3(0.32, 0.29, 0.25)), fSrgb(vec3(0.20, 0.18, 0.16)), nB.r);
      baseWall = mix(baseWall * clayShift * (0.87 + 0.24 * fH1(brkId.x, brkId.y + bSeed)), mortarCol * 0.68, mMask * 0.66);
      masonryMortarMask = mMask;
      masonryRoughShift = mix((hVar - 0.45) * 0.16, 0.15, mMask);
      masonryBevelN = vec2(
        (smoothstep(0.11, 0.02, brkF.x) - smoothstep(0.11, 0.02, 1.0 - brkF.x)) * 0.30,
        (smoothstep(0.18, 0.04, brkF.y) - smoothstep(0.18, 0.04, 1.0 - brkF.y)) * 0.44
      ) * (1.0 - mMask * 0.5) * streetRelief;
    }
    baseWall *= mix(vec3(1.0), fDull(bTint, 0.42), 0.48);
    trimCol = fSrgb(vec3(0.67, 0.62, 0.55));
    frameCol = fH1(bSeed, 12.3) < 0.48 ? fSrgb(vec3(0.85, 0.83, 0.78)) : fSrgb(vec3(0.18, 0.16, 0.15));
    fh = mix(3.18, 3.42, fH1(bSeed, 13.1));
    bw = mix(2.40, 2.80, fH1(bSeed, 14.1));
    dep = 0.20;
    archAmt = fH1(bSeed, 15.1) > 0.58 ? 0.35 : 0.0;
    hasBalcony = fH1(bSeed, 16.2) > 0.45;
  } else if (styleId == 1) {
    // Old Montreal Greystone Ashlar (calibrated to facade_greystone_diff.webp exact linear mean lum 0.0323)
    float pk = fH1(bSeed, 10.1);
    vec3 pal = pk < 0.35 ? fSrgb(vec3(0.55, 0.54, 0.50))
             : pk < 0.70 ? fSrgb(vec3(0.49, 0.48, 0.45))
             : fSrgb(vec3(0.60, 0.58, 0.53));
    float greyRel = clamp(1.0 + (texLum - 0.0323) * (1.50 / 0.0323), 0.45, 1.45);
    baseWall = pal * greyRel;
    if (facDist < 68.0) {
      // Authentic coursed Montreal ashlar masonry blocks (0.78m x 0.36m running bond)
      vec2 ash = vec2(p.x / 0.78, p.y / 0.36);
      float rowI = floor(ash.y);
      float colX = ash.x + mod(rowI, 2.0) * 0.5 + 0.18 * fH1(rowI, bSeed);
      vec2 blkId = vec2(floor(colX), rowI);
      vec2 blkF = fract(vec2(colX, ash.y));
      float ashFade = 1.0 - smoothstep(48.0, 68.0, facDist);
      float blkSeed = fH1(blkId.x * 3.1 + bSeed * 19.0, blkId.y * 5.7);
      float blkTone = mix(1.0, 0.88 + 0.24 * blkSeed, ashFade);
      float jH = smoothstep(0.052 + aa * 1.4, 0.015, min(blkF.y, 1.0 - blkF.y));
      float jV = smoothstep(0.028 + aa * 0.8, 0.008, min(blkF.x, 1.0 - blkF.x));
      float ashJoint = clamp(max(jH, jV), 0.0, 1.0) * (1.0 - far * 0.70) * ashFade;
      float bevel = smoothstep(0.14, 0.05, 1.0 - blkF.y) * (1.0 - ashJoint) * (1.0 - far) * ashFade * 0.095;
      baseWall *= blkTone * (1.0 - mix(0.34, 0.48, streetRelief) * ashJoint + bevel);
      masonryMortarMask = ashJoint * streetRelief;
      masonryRoughShift = mix((blkSeed - 0.5) * 0.14, 0.15, ashJoint) * streetRelief;
      masonryBevelN = vec2(
        (smoothstep(0.09, 0.02, blkF.x) - smoothstep(0.09, 0.02, 1.0 - blkF.x)) * 0.42,
        (smoothstep(0.13, 0.03, blkF.y) - smoothstep(0.13, 0.03, 1.0 - blkF.y)) * 0.56
      ) * (1.0 - ashJoint * 0.4) * streetRelief;
    }
    baseWall *= mix(vec3(1.0), fDull(bTint, 0.26), 0.38);
    trimCol = pal * 1.13;
    frameCol = fH1(bSeed, 12.3) < 0.55 ? fSrgb(vec3(0.14, 0.16, 0.17))
             : fH1(bSeed, 12.3) < 0.80 ? fSrgb(vec3(0.16, 0.23, 0.19))
             : fSrgb(vec3(0.76, 0.74, 0.69));
    fh = mix(3.45, 3.80, fH1(bSeed, 13.1));
    bw = mix(2.50, 3.05, fH1(bSeed, 14.1));
    dep = 0.26;
    archAmt = fH1(bSeed, 15.1) > 0.52 ? 0.40 : 0.0;
    rows = 3.0;
    oldGlass = 0.80;
  } else {
    // Style 3: Saint-Marc / Indiana Limestone Commercial & Modern Condo (exact linear mean lum 0.4161)
    float pk = fH1(bSeed, 10.1);
    vec3 pal = pk < 0.40 ? fSrgb(vec3(0.64, 0.61, 0.55))
             : pk < 0.75 ? fSrgb(vec3(0.58, 0.56, 0.51))
             : fSrgb(vec3(0.68, 0.65, 0.59));
    float limeRel = clamp(1.0 + (texLum - 0.4161) * (1.45 / 0.4161), 0.55, 1.35);
    baseWall = pal * limeRel;
    if (facDist < 68.0) {
      // Dressed commercial limestone ashlar joints (1.15m x 0.48m)
      vec2 ash = vec2(p.x / 1.15, p.y / 0.48);
      float rowI = floor(ash.y);
      float colX = ash.x + mod(rowI, 2.0) * 0.5;
      vec2 blkF = fract(vec2(colX, ash.y));
      float ashFade = 1.0 - smoothstep(48.0, 68.0, facDist);
      float blkTone = mix(1.0, 0.94 + 0.12 * fH1(floor(colX) + bSeed * 23.0, rowI), ashFade);
      float jH = smoothstep(0.030 + aa * 1.1, 0.010, min(blkF.y, 1.0 - blkF.y));
      float jV = smoothstep(0.018 + aa * 0.7, 0.006, min(blkF.x, 1.0 - blkF.x));
      float limeJoint = clamp(max(jH, jV), 0.0, 1.0) * (1.0 - far * 0.75) * ashFade;
      baseWall *= blkTone * (1.0 - 0.22 * limeJoint);
    }
    baseWall *= mix(vec3(1.0), fDull(bTint, 0.30), 0.42);
    trimCol = pal * 1.09;
    frameCol = fH1(bSeed, 12.3) < 0.65 ? fSrgb(vec3(0.16, 0.18, 0.21)) : fSrgb(vec3(0.30, 0.26, 0.22));
    fh = mix(3.40, 3.75, fH1(bSeed, 13.1));
    bw = mix(2.65, 3.30, fH1(bSeed, 14.1));
    dep = 0.22;
    cols = 2.0;
    rows = 2.0;
    oldGlass = 0.28;
    isOfficeStyle = fH1(bSeed, 17.5) > 0.35;
  }

  // Macro non-repeating patina (17m & 3.5m) + rain soot streaks + sidewalk damp base
  float dirt = mix(0.28, 0.72, fH1(bSeed, 18.2));
  vec3 surf = baseWall * (0.88 + 0.24 * nA.r) * (0.94 + 0.12 * nB.g);
  surf *= 1.0 - dirt * 0.20 * smoothstep(0.40, 0.78, sootStreak);
  surf *= mix(1.0, 0.74, damp * (0.35 + 0.45 * dirt));

  // Floor & bay coordinates
  float fl = floor(p.y / fh);
  float y = p.y - fl * fh;
  float bi = floor(p.x / bw);
  float lx = p.x - (bi + 0.5) * bw;

  // Architectural floor string course / belt cornice band
  float bandH = styleId == 1 || styleId == 3 ? 0.22 : 0.16;
  float band = smoothstep(bandH + aa, bandH - aa, y);
  float bandShad = smoothstep(bandH + 0.22, bandH, y) * (1.0 - band);
  surf = mix(surf, trimCol * (0.86 + 0.16 * nB.r), band * 0.85);
  surf *= 1.0 - 0.22 * bandShad * (0.5 + 0.5 * dirt);

  // Subtle Montreal winter salt efflorescence & rain-drip streaking at street level (<55m)
  if (streetRelief > 0.01) {
    float effloTex = smoothstep(0.36, 0.82, sootStreak * 0.65 + nB.g * 0.55);
    float baseSalt = smoothstep(1.18, 0.06, p.y) * (0.09 + 0.26 * uSnow) * effloTex;
    float corniceDrip = smoothstep(bandH + 0.55, bandH, y) * step(bandH, y) * smoothstep(0.42, 0.82, sootStreak);
    float corniceSalt = corniceDrip * (0.05 + 0.16 * uSnow) * nB.r;
    vec3 effloCol = mix(fSrgb(vec3(0.76, 0.75, 0.72)), fSrgb(vec3(0.84, 0.85, 0.83)), uSnow);
    surf = mix(surf, effloCol, clamp((baseSalt + corniceSalt) * streetRelief * (0.45 + 0.55 * masonryMortarMask + 0.35), 0.0, 0.42));
    surf *= 1.0 - corniceDrip * (0.12 + 0.10 * dirt) * streetRelief;
  }

  // Masonry tangent-space normal from 2K PBR normal map + street-level brick/ashlar bevels
  float norStr = pbrKind == 0 ? 0.94 : (pbrKind == 1 ? 1.24 : 0.72);
  float norFade = (1.0 - smoothstep(42.0, 58.0, facDist)) * (1.0 - far * 0.72) * (1.0 - band * 0.7);
  vec2 jointN = masonryBevelN * (1.0 - band * 0.85);
  vec3 wallN = norFade > 0.01 ? normalize(vec3(texNor.xy * norStr * norFade + jointN, 1.0)) : vec3(0.0, 0.0, 1.0);
  float wallR = clamp(mix(0.74, 0.97, texRough) + masonryRoughShift, 0.66, 0.98);

  // Subtle vertical dressed pilasters between bays on classical limestone & greystone facades
  if ((styleId == 1 || styleId == 3) && abs(lx) > bw * 0.5 - 0.16) {
    float pil = smoothstep(bw * 0.5 - 0.16 - aa, bw * 0.5 - 0.14 + aa, abs(lx));
    surf = mix(surf, trimCol * (0.94 + 0.10 * nB.r), pil * 0.36);
  }

  if (uWet > 0.01) {
    surf = fSoaked(surf, pbrKind == 0 ? 0.44 : 0.38, 0.55 + 0.45 * sootStreak);
  }

  // Window opening dimensions
  float hw = styleId == 3 ? min(bw * 0.33, 0.92) : min(bw * 0.27, 0.64);
  float sillY = styleId == 3 ? 0.76 : 0.84;
  float wh = min(fh - sillY - 0.52, styleId == 1 ? 2.05 : 1.85);
  vec2 hs = vec2(hw, wh * 0.5);
  vec2 q = vec2(lx, y - sillY - hs.y);

  // Optional segmental / shallow arch head
  float rise = archAmt * hw;
  float ty = hs.y;
  if (rise > 0.001) {
    float ux = min(1.0, abs(q.x) / hw);
    ty = hs.y - rise + rise * sqrt(max(0.0, 1.0 - ux * ux));
  }

  // Dressed stone lintel, keystone, sill & rainwater drips (smoothly faded before 95m / 68m cutoffs)
  if (facDist < 95.0) {
    float mouldFade = 1.0 - smoothstep(78.0, 95.0, facDist);
    float lintelH = styleId == 1 ? 0.28 : 0.22;
    float eTop = q.y - ty;
    float inLintel = smoothstep(hw + 0.14 + aa, hw + 0.14 - aa, abs(q.x))
                   * smoothstep(-aa, aa, eTop)
                   * smoothstep(lintelH + aa, lintelH - aa, eTop)
                   * mouldFade;
    if (inLintel > 0.01) {
      vec3 lintCol = trimCol * (0.86 + 0.18 * nB.r) * (eTop > lintelH * 0.65 ? 1.06 : 0.92);
      if (styleId == 1 || styleId == 0) {
        float key = smoothstep(0.11 + aa, 0.11 - aa, abs(q.x)) * 0.08;
        lintCol *= 1.0 + key;
      }
      surf = mix(surf, lintCol, inLintel);
      wallN = normalize(mix(wallN, vec3(0.0, 0.18, 0.98), inLintel));
    }
    float lintShad = smoothstep(hw + 0.12, hw + 0.04, abs(q.x)) * smoothstep(lintelH + 0.14, lintelH, eTop) * step(lintelH, eTop) * mouldFade;
    surf *= 1.0 - 0.12 * lintShad;

    float sillH = 0.11;
    float inSill = smoothstep(hw + 0.11 + aa, hw + 0.11 - aa, abs(q.x))
                 * smoothstep(-hs.y - sillH - aa, -hs.y - sillH + aa, q.y)
                 * smoothstep(-hs.y + aa, -hs.y - aa, q.y)
                 * mouldFade;
    if (inSill > 0.01) {
      surf = mix(surf, trimCol * 0.96 * (0.90 + 0.14 * nB.r), inSill);
      wallN = normalize(mix(wallN, vec3(0.0, 0.35, 0.94), inSill));
    }
    if (facDist < 68.0) {
      float dripFade = 1.0 - smoothstep(50.0, 68.0, facDist);
      float underSill = smoothstep(hw + 0.10, hw + 0.05, abs(q.x))
                      * smoothstep(-hs.y - sillH - 0.24, -hs.y - sillH, q.y)
                      * step(q.y, -hs.y - sillH);
      float cornerDrip = smoothstep(0.13, 0.0, abs(abs(q.x) - hw - 0.05))
                       * smoothstep(-hs.y - 1.35, -hs.y - sillH, q.y)
                       * step(q.y, -hs.y - sillH);
      surf *= 1.0 - (0.30 * underSill + 0.30 * dirt * cornerDrip * (0.55 + nB.g)) * dripFade;
      // Calcium salt efflorescence streaks directly under projecting stone window sills
      if (streetRelief > 0.01) {
        float sillSalt = cornerDrip * (0.08 + 0.22 * uSnow) * smoothstep(0.35, 0.78, nB.g + sootStreak * 0.4) * streetRelief;
        surf = mix(surf, fSrgb(vec3(0.80, 0.79, 0.76)), clamp(sillSalt, 0.0, 0.32));
      }
    }
  }

  // Window opening mask
  float win = smoothstep(aa, -aa, abs(q.x) - hw)
            * smoothstep(-aa, aa, q.y + hs.y)
            * smoothstep(aa, -aa, q.y - ty);

  fCol = surf;
  fN = wallN;
  fRough = wallR;
  fMetal = 0.0;
  fEmis = vec3(0.0);

  if (win > 0.01) {
    float lid = bSeed * 409.0 + bi * 7.31 + fl * 13.7;
    float winLod = smoothstep(50.0, 68.0, facDist);
    vec3 farWinCol = vec3(0.0);
    vec3 farWinEmis = vec3(0.0);
    float farWinRough = 0.18;
    float farWinGlass = 0.0;
    if (winLod > 0.001) {
      // Fast distant window LOD: crisp frame + tinted Fresnel glass + warm twilight/night glow
      float fw = styleId == 3 ? 0.055 : 0.062;
      float edge = min(hw - abs(q.x), min(ty - q.y, q.y + hs.y));
      float fr = max(smoothstep(fw + aa, fw - aa, edge), fLn(q.y, 0.025, aa));
      float g = 1.0 - fr;
      float roomSeed = fH1(lid, 1.3);
      float blindShade = step(0.45, fH1(roomSeed, 5.7)) * 0.045;
      vec3 fastGlass = vec3(0.016, 0.022, 0.030) + vec3(blindShade);
      farWinCol = mix(fastGlass, frameCol * 0.92, fr) * (0.72 + 0.28 * smoothstep(0.0, 0.28, ty - q.y));
      if (uGlow > 0.01) {
        float lit = step(isOfficeStyle ? 0.50 : 0.44, fH1(roomSeed, 9.1));
        vec3 lc = isOfficeStyle
          ? mix(vec3(1.0, 0.84, 0.58), vec3(0.84, 0.92, 1.0), step(0.45, fH1(roomSeed, 4.4)))
          : mix(vec3(1.0, 0.66, 0.34), vec3(1.0, 0.84, 0.54), fH1(roomSeed, 4.4));
        farWinEmis = lc * lit * (0.50 + 0.62 * fH1(roomSeed, 6.1)) * uGlow * g * win * 0.96;
      }
      farWinRough = mix(0.06, 0.44, fr);
      farWinGlass = g * win;
    }

    if (facDist >= 68.0) {
      fCol = mix(fCol, farWinCol, win);
      fEmis = farWinEmis;
      fRough = mix(fRough, farWinRough, win);
      fN = normalize(mix(fN, vec3(0.0, 0.0, 1.0), win));
      fGlass = farWinGlass;
      fGlassBoost = 0.12;
    } else {
      // Full close/mid detail (<68m): parallax masonry reveal, 3D raycasted room, curtains, sill objects & mirror
      vec2 r = q + rd.xy * iz * dep;
      float rty = hs.y;
      if (rise > 0.001) {
        float u = min(1.0, abs(r.x) / hw);
        rty = hs.y - rise + rise * sqrt(max(0.0, 1.0 - u * u));
      }
      bool inReveal = abs(r.x) > hw || r.y < -hs.y || r.y > rty;

      vec3 sunL = fSunLocal(wn, tg, bt);
      vec2 sh = r + sunL.xy / max(0.08, sunL.z) * dep;
      float revealShadow = 1.0 - 0.42 * max(step(hw, abs(sh.x)), step(rty, sh.y));

      vec3 c;
      vec3 inN = vec3(0.0, 0.0, 1.0);
      float rg = 0.45;
      float g = 0.0;

      if (inReveal) {
        // Recessed jamb / soffit / sill inside the stone or brick opening
        vec3 revCol = (styleId == 0 || styleId == 4) ? mix(surf * 0.92, trimCol * 0.88, 0.35) : surf * 0.94;
        float faceShade = r.y > rty ? 0.52 : (r.y < -hs.y ? 1.04 : 0.78);
        c = revCol * faceShade;
        rg = wallR;
        inN = normalize(r.y > rty ? vec3(0.0, -0.78, 0.62) : (r.y < -hs.y ? vec3(0.0, 0.82, 0.57) : vec3(-sign(r.x) * 0.78, 0.0, 0.62)));
      } else {
        // Window frame, sash meeting rail & muntins
        float fw = styleId == 3 ? 0.055 : 0.062;
        float edge = min(hw - abs(r.x), min(rty - r.y, r.y + hs.y));
        float fr = smoothstep(fw + aa, fw - aa, edge);

        // Horizontal meeting rail (double-hung Montreal sash) + occasional slightly open lower sash
        float openAmt = (!isOfficeStyle && fH1(lid, 77.0) < 0.11) ? 0.08 + 0.24 * fH1(lid, 78.0) : 0.0;
        float gap = 0.0;
        vec2 v = r;
        if (r.y < 0.0 && openAmt > 0.001) {
          v.y = r.y - openAmt;
          gap = smoothstep(openAmt - aa, openAmt - 2.0 * aa, r.y + hs.y);
        }
        fr = max(fr, fLn(r.y, 0.025, aa));
        if (openAmt > 0.001) fr = max(fr, 0.6 * fLn(r.y - openAmt, 0.020, aa));

        // Vertical & horizontal muntin bars
        float barW = styleId == 3 ? 0.018 : 0.013;
        if (cols > 1.5) {
          fr = max(fr, fLn((fract((r.x + hw) / (2.0 * hw) * cols + 0.5) - 0.5) * 2.0 * hw / cols, barW, aa));
        }
        if (rows > 1.5) {
          fr = max(fr, fLn((fract((v.y + hs.y) / (2.0 * hs.y) * rows + 0.5) - 0.5) * 2.0 * hs.y / rows, barW, aa));
        }

        float glassMask = (1.0 - fr) * win * (1.0 - gap);
        vec3 clothA, roomEmis;
        facBehind(r, hs, rd, fH1(lid, 1.3), bSeed, isOfficeStyle, glassMask, clothA, roomEmis);

        c = mix(vec3(0.015, 0.020, 0.026) + clothA, frameCol * (0.86 + 0.16 * nB.r), fr);
        c = mix(c, vec3(0.006), gap);
        fEmis = roomEmis;
        rg = mix(0.055, 0.42, fr);
        rg = mix(rg, 0.90, gap);
        g = (1.0 - fr) * (1.0 - gap);
        // Subtle ambient dust near corners of glass
        c += 0.010 * g * smoothstep(0.16, 0.0, edge) * uDay;
      }

      c *= revealShadow * (0.64 + 0.36 * smoothstep(0.0, 0.24, rty - r.y));
      // Smoothly cross-fade into distant fast-window LOD across 50..68m (zero pop while riding!)
      c = mix(c, farWinCol, winLod);
      rg = mix(rg, farWinRough, winLod);
      inN = normalize(mix(inN, vec3(0.0, 0.0, 1.0), winLod));
      fEmis = mix(fEmis, farWinEmis, winLod);
      fCol = mix(fCol, c, win);
      fRough = mix(fRough, rg, win);
      fN = normalize(mix(fN, inN, win));
      fGlassBoost = 0.12;
      vec2 paneId = vec2(lid + floor((r.x + hw) / max(0.2, 2.0 * hw / cols)), fl + step(0.0, r.y) * 0.5);
      facMirror(mix(g * win, farWinGlass, winLod), paneId, rd, p, bSeed, oldGlass, wn, tg, bt);
    }
  }

  // Iconic subtle Montreal wrought-iron Juliette balcony rail on select Plateau brick/brownstone upper bays
  if (hasBalcony && facDist < 56.0 && fl >= 1.0 && mod(bi + fl, 2.0) < 0.5 && far < 0.78) {
    float bW = hw + 0.18;
    float bBot = -hs.y - 0.02;
    float bTop = -hs.y + 0.56;
    if (abs(q.x) < bW + aa && q.y > bBot - aa && q.y < bTop + 0.05 + aa) {
      float topBar = fLn(q.y - bTop, 0.022, aa);
      float botBar = fLn(q.y - bBot, 0.026, aa);
      float pickets = fLn((fract(q.x / 0.115) - 0.5) * 0.115, 0.010, aa);
      float rail = clamp(max(max(topBar, botBar), pickets), 0.0, 1.0)
                 * smoothstep(bW + aa, bW - aa, abs(q.x))
                 * smoothstep(bBot - aa, bBot + aa, q.y)
                 * smoothstep(bTop + 0.03 + aa, bTop + 0.01 - aa, q.y)
                 * (1.0 - far * 0.65)
                 * (1.0 - smoothstep(42.0, 56.0, facDist));
      if (rail > 0.01) {
        fCol = mix(fCol, vec3(0.024, 0.027, 0.032), rail);
        fEmis *= 1.0 - rail;
        fRough = mix(fRough, 0.44, rail);
        fMetal = mix(fMetal, 0.55, rail);
        fGlass *= 1.0 - rail;
        fStreet *= 1.0 - rail;
      }
    }
  }
}

// Ground-floor Montreal retail storefront (replaces flat canvas gradient completely!)
void evalMontrealStorefront(
  vec2 p, float bSeed, vec3 rd, float iz,
  float aa, float far, vec4 nA, vec4 nB, vec3 wn, vec3 tg, vec3 bt
) {
  float shopW = 5.6;
  float si = floor(p.x / shopW);
  float lx = p.x - (si + 0.5) * shopW;
  float y = p.y;
  float id = bSeed * 173.0 + si * 19.7;

  vec3 texCol, texNor;
  float texRough;
  sampleMasonry(1, p / 2.2, texCol, texNor, texRough);
  float gLum = max(0.005, dot(texCol, vec3(0.299, 0.587, 0.114)));
  float gRel = clamp(1.0 + (gLum - 0.0323) * (1.35 / 0.0323), 0.50, 1.40);
  vec3 greystoneCol = fSrgb(vec3(0.55, 0.54, 0.50)) * gRel;

  // Authentic Montreal storefront surround paint (deep espresso, heritage green, bordeaux, charcoal, greystone)
  float cp = fH1(id, 1.7);
  vec3 paintCol = cp < 0.22 ? fSrgb(vec3(0.16, 0.18, 0.20))
                : cp < 0.42 ? fSrgb(vec3(0.14, 0.23, 0.19))
                : cp < 0.60 ? fSrgb(vec3(0.28, 0.13, 0.13))
                : cp < 0.78 ? fSrgb(vec3(0.20, 0.17, 0.14))
                : fSrgb(vec3(0.42, 0.40, 0.37));
  // Lower street splash wear on storefront wood/stone
  float loWear = smoothstep(0.85, 0.05, y);
  paintCol *= 0.88 + 0.20 * nB.r;
  paintCol = mix(paintCol, vec3(0.08, 0.075, 0.07), loWear * 0.28 * (0.5 + 0.5 * nA.g));

  // Flanking masonry/wood pilasters, upper fascia signboard cornice, low stall riser kickplate
  float pilW = 0.28;
  float fasciaBot = 3.22;
  float fasciaTop = 3.88;
  float stallH = 0.50;

  fCol = paintCol;
  float sfNorFade = (1.0 - smoothstep(42.0, 58.0, facDist)) * (1.0 - far);
  fN = sfNorFade > 0.01 ? normalize(vec3(texNor.xy * 0.42 * sfNorFade, 1.0)) : vec3(0.0, 0.0, 1.0);
  fRough = mix(0.42, 0.72, loWear);
  fMetal = 0.06;
  fEmis = vec3(0.0);

  if (y > fasciaTop) {
    // Upper dressed stone cornice lintel separating storefront from floor 2
    fCol = greystoneCol * (y > fasciaTop + 0.10 ? 1.08 : 0.74);
    fRough = 0.86;
    if (uWet > 0.01) fCol = fSoaked(fCol, 0.36, 0.65);
    return;
  }

  if (y > fasciaBot) {
    // Upper signboard fascia band with subtle recessed gilt/cream border line & subtle warm fascia wash at night
    vec3 fasciaCol = paintCol * 0.72;
    float trimLine = max(fLn(y - (fasciaBot + 0.07), 0.016, aa), fLn(y - (fasciaTop - 0.07), 0.016, aa))
                   * smoothstep(shopW * 0.5 - 0.18, shopW * 0.5 - 0.26, abs(lx));
    vec3 goldTrim = fH1(id, 3.3) < 0.5 ? fSrgb(vec3(0.84, 0.74, 0.48)) : fSrgb(vec3(0.86, 0.84, 0.78));
    fCol = mix(fasciaCol, goldTrim, trimLine * 0.85);
    // Subtle dark recessed cornice line directly under fascia
    fCol *= 1.0 - 0.35 * fLn(y - fasciaBot, 0.025, aa);
    fEmis = goldTrim * trimLine * uGlow * 0.25;
    fRough = 0.38;
    return;
  }

  // Flanking pilasters between shop units
  float pilDist = shopW * 0.5 - abs(lx);
  if (pilDist < pilW) {
    float flute = smoothstep(0.02, 0.06, abs(pilDist - pilW * 0.5));
    fCol = mix(paintCol * 0.88, greystoneCol * 0.92, 0.42) * (0.82 + 0.22 * flute);
    fRough = 0.76;
    if (uWet > 0.01) fCol = fSoaked(fCol, 0.32, 0.7);
    return;
  }

  // Determine recessed shop door position (left or right of bay)
  float gw = shopW * 0.5 - pilW;
  float doorSide = fH1(id, 4.1) < 0.5 ? -1.0 : 1.0;
  float doorHalfW = 0.58;
  float doorX = doorSide * (gw - doorHalfW);
  float dx = lx - doorX;
  bool inDoor = abs(dx) < doorHalfW;

  // Stall riser kickplate under display window (not under doorway)
  if (!inDoor && y < stallH) {
    float panel = smoothstep(0.04, 0.08, abs(fract((lx + gw) / 0.95) - 0.5))
                * smoothstep(0.04, 0.08, min(y - 0.08, stallH - 0.07 - y));
    fCol = mix(paintCol * 0.72, paintCol * 0.92, panel * 0.65);
    fRough = 0.62;
    return;
  }

  // Distant storefront LOD (>=62m, smoothly cross-faded across 46..62m)
  float sfLod = smoothstep(46.0, 62.0, facDist);
  vec3 farSfCol = vec3(0.0);
  vec3 farSfEmis = vec3(0.0);
  float farSfRough = 0.2;
  float farSfGlass = 0.0;
  if (sfLod > 0.001) {
    float panW = 1.65;
    float mx = (fract((lx + gw) / panW) - 0.5) * panW;
    float bar = max(smoothstep(panW * 0.5 - 0.045 - aa, panW * 0.5 - 0.045 + aa, abs(mx)), fLn(y - (fasciaBot - 0.54), 0.032, aa));
    float gFar = 1.0 - bar;
    float shopOpenFar = step(0.16, fH1(id, 8.9));
    vec3 warmShopFar = mix(vec3(1.0, 0.78, 0.44), vec3(1.0, 0.90, 0.68), fH1(id, 5.2));
    farSfCol = mix(vec3(0.035, 0.036, 0.038), paintCol * 0.85, bar);
    farSfEmis = warmShopFar * (0.42 + 0.95 * shopOpenFar) * uGlow * gFar * 0.84;
    farSfRough = mix(0.06, 0.44, bar);
    farSfGlass = gFar * 0.82;
  }
  if (facDist >= 62.0) {
    fCol = farSfCol;
    fEmis = farSfEmis;
    fRough = farSfRough;
    fMetal = 0.08;
    fGlass = farSfGlass;
    fGlassBoost = 0.11;
    return;
  }

  // Parallax recess: doorway sits 0.68m deep, display window 0.24m deep
  float rec = inDoor ? 0.68 : 0.24;
  float shade = 1.0 - 0.40 * smoothstep(fasciaBot - 0.42, fasciaBot, y);
  vec2 r;
  float g = 0.0;
  float frame = 0.0;
  float transomY = fasciaBot - 0.54;

  if (inDoor) {
    if (y < 0.10) {
      // Greystone entrance threshold step
      fCol = fSrgb(vec3(0.44, 0.43, 0.40)) * (0.82 + 0.22 * nB.r);
      fRough = 0.82;
      return;
    }
    r = vec2(dx, y) + rd.xy * iz * rec;
    if (abs(r.x) > doorHalfW) {
      // Recessed side wall of shop entryway
      fCol = paintCol * 0.62 * shade;
      fN = normalize(vec3(-sign(rd.x) * 0.85, 0.0, 0.52));
      fRough = 0.58;
      return;
    }
    if (r.y > fasciaBot) {
      // Entryway soffit ceiling
      fCol = paintCol * 0.46;
      fN = normalize(vec3(0.0, -0.82, 0.57));
      return;
    }
    // Glazed Montreal shop door: wooden kickplate + framing stiles + transom
    float kick = step(r.y, 0.54);
    float edgeD = smoothstep(doorHalfW - 0.09 - aa, doorHalfW - 0.09 + aa, abs(r.x));
    float barD = max(fLn(r.y - transomY, 0.032, aa), fLn(r.y - 0.54, 0.028, aa));
    frame = clamp(max(max(kick, edgeD), barD), 0.0, 1.0);
    g = 1.0 - frame;
    shade *= 0.82;
  } else {
    r = vec2(lx, y) + rd.xy * iz * rec;
    if (r.y < stallH) {
      // Inner stone/wood window ledge
      fCol = paintCol * 1.08 * (0.78 + 0.25 * nB.g);
      fN = normalize(vec3(0.0, 0.82, 0.57));
      return;
    }
    if (r.y > fasciaBot) {
      fCol = paintCol * 0.50;
      fN = normalize(vec3(0.0, -0.82, 0.57));
      return;
    }
    // Wide display glass with 2-3 crisp slim mullions + upper transom bar
    float panW = (gw * 2.0 - doorHalfW * 2.0) * 0.5;
    float mx = (fract((r.x + gw) / max(1.1, panW)) - 0.5) * max(1.1, panW);
    float edgeW = smoothstep(max(1.1, panW) * 0.5 - 0.035 - aa, max(1.1, panW) * 0.5 - 0.035 + aa, abs(mx));
    float barW = max(fLn(r.y - transomY, 0.030, aa), smoothstep(stallH + 0.045 + aa, stallH + 0.045 - aa, r.y));
    frame = clamp(max(edgeW, barW), 0.0, 1.0);
    g = 1.0 - frame;
  }

  // Deep 3D raycasted Montreal retail interior behind display glass! (HDR 1.3-2.3 linear at night for Bloom)
  vec2 roomQ = vec2(inDoor ? r.x + doorX : r.x, r.y - 1.75);
  vec3 shopInside = facRoomLook(roomQ, vec2(shopW * 0.46, 1.55), rd, id * 7.3 + 2.0, 4.6, 2.0);
  float shopOpen = step(0.16, fH1(id, 8.9)); // ~84% of shops warmly lit at twilight/night
  vec3 warmShop = mix(vec3(1.0, 0.78, 0.44), vec3(1.0, 0.90, 0.68), fH1(id, 5.2));
  vec3 shopLight = shopInside * mix(vec3(0.42, 0.41, 0.40) * uDay, warmShop * (0.42 + 1.48 * shopOpen), uGlow);

  // Clean dark plate glass letting rich 3D shop interior & warm pendant displays read clearly
  vec3 glassCol = vec3(0.018, 0.022, 0.026) + shopInside * (0.36 * uDay);
  fCol = mix(glassCol, paintCol * shade, frame);
  // Subtle brass door handle on entrance door stile
  if (inDoor && frame > 0.5 && abs(r.x - (doorSide * -0.34)) < 0.025 && abs(r.y - 1.05) < 0.14) {
    fCol = fSrgb(vec3(0.78, 0.64, 0.34));
    fMetal = 0.85;
    fRough = 0.25;
  }
  fEmis = mix(shopLight * g * (0.32 * uDay + 1.36 * uGlow), farSfEmis, sfLod);
  fCol = mix(fCol, farSfCol, sfLod);
  fRough = mix(mix(0.06, 0.44, frame), farSfRough, sfLod);
  fMetal = mix(mix(0.06, 0.12, frame), 0.08, sfLod);
  fGlassBoost = 0.11;

  facMirror(mix(g * 0.82, farSfGlass, sfLod), vec2(si + bSeed * 41.0, inDoor ? 3.0 : step(transomY, r.y)), rd, p, bSeed, 0.10, wn, tg, bt);
}
`;

const FACADE_MIRROR_INJECT = /* glsl */ `
#include <lights_physical_fragment>
material.specularColor = mix(material.specularColor, vec3(fGlassBoost), fGlass);
`;

const FACADE_ACROSS_INJECT = /* glsl */ `
#include <lights_fragment_maps>
#if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
if (fStreet > 0.01) {
  vec3 oppEnv = vec3(0.26, 0.30, 0.35) * (0.22 + 0.78 * uDay);
  #if defined( ENVMAP_TYPE_CUBE_UV )
    vec3 oW = normalize(vFacNorm);
    if (!gl_FrontFacing) oW = -oW;
    vec3 upV = normalize((viewMatrix * vec4(-oW.x * 0.75, 0.65, -oW.z * 0.75, 0.0)).xyz);
    oppEnv = getIBLIrradiance(upV);
  #endif
  #if NUM_DIR_LIGHTS > 0
    oppEnv += directionalLights[0].color * fSunny;
  #endif
  radiance = mix(radiance, oppEnv * fHouse * 0.34, fStreet * 0.44);
}
#endif
`;

function buildSingleStyleEntryGlsl(style: MontrealFacadeStyle, useUvCoords: boolean): string {
  const spec = getStyleSpec(style);
  const coordBlock =
    style === 'storefront'
      ? useUvCoords
        ? `vec2 p = vec2(vFacUv.x * 12.0, vFacUv.y * 4.1);`
        : `vec2 p = vec2(dot(vFacWorld, tg), vFacWorld.y);`
      : useUvCoords
        ? `vec2 p = vec2(vFacUv.x * 12.0, vFacUv.y * 11.2);`
        : `vec2 p = vec2(dot(vFacWorld, tg), vFacWorld.y);`;

  const callBody =
    style === 'storefront'
      ? /* glsl */ `
  // Snap world XZ to shop bay center before hashing so every pixel in a bay shares one seed
  float bayIdx = floor(p.x / 5.6);
  float bayOff = p.x - (bayIdx + 0.5) * 5.6;
  vec2 bayCenterXZ = vFacWorld.xz - tg.xz * bayOff;
  float bSeed = fH2(floor(bayCenterXZ / 12.0) + floor(wn.xz * 4.0) * 0.37);
  vec4 nA = facDist < 118.0
    ? mix(texture2D(tFacadeNoise, p / 17.0 + bSeed * 0.37), vec4(0.5), smoothstep(90.0, 118.0, facDist))
    : vec4(0.5);
  vec4 nB = facDist < 64.0
    ? mix(texture2D(tFacadeNoise, p / 3.2 + bSeed * 0.71), nA, smoothstep(46.0, 64.0, facDist))
    : nA;
  evalMontrealStorefront(p, bSeed, rd, iz, aa, far, nA, nB, wn, tg, bt);
`
      : /* glsl */ `
  vec3 bTint = vec3(1.0);
  #ifdef USE_COLOR
    bTint = vColor.rgb;
    float bSeed = fH2(floor(bTint.rg * 255.0 + 0.5) + floor(bTint.b * 255.0 + 0.5) * 0.37);
  #else
    float bSeed = fH2(floor(vFacWorld.xz / 18.0));
  #endif
  vec4 nA = facDist < 118.0
    ? mix(texture2D(tFacadeNoise, p / 17.0 + bSeed * 0.37), vec4(0.5), smoothstep(90.0, 118.0, facDist))
    : vec4(0.5);
  vec4 nB = facDist < 64.0
    ? mix(texture2D(tFacadeNoise, p / 3.2 + bSeed * 0.71), nA, smoothstep(46.0, 64.0, facDist))
    : nA;
  evalMontrealWall(${spec.shaderKind}, p, bSeed, bTint, rd, iz, aa, far, nA, nB, wn, tg, bt);
`;

  return /* glsl */ `
uniform sampler2D tWallDiff;
uniform sampler2D tWallNor;
uniform sampler2D tWallRough;

void sampleMasonry(int pbrKind, vec2 uvM, out vec3 texCol, out vec3 texNor, out float texRough) {
  // Exact measured linear RGB means of the 2K Poly Haven WebP diffuse maps
  vec3 meanCol = pbrKind == 0
    ? vec3(0.1263, 0.0511, 0.0196)
    : (pbrKind == 1 ? vec3(0.0488, 0.0277, 0.0128) : vec3(0.5626, 0.3802, 0.2169));
  if (facDist >= 118.0) {
    texCol = meanCol;
    texNor = vec3(0.0, 0.0, 1.0);
    texRough = 0.88;
    return;
  }
  texCol = mix(texture2D(tWallDiff, uvM).rgb, meanCol, smoothstep(90.0, 118.0, facDist));
  if (facDist < 58.0) {
    float rBlend = smoothstep(42.0, 58.0, facDist);
    texNor = texture2D(tWallNor, uvM).xyz * 2.0 - 1.0;
    texRough = mix(texture2D(tWallRough, uvM).g, 0.88, rBlend);
  } else {
    texNor = vec3(0.0, 0.0, 1.0);
    texRough = 0.88;
  }
}

${FACADE_CORE_GLSL}

void runMontrealFacade() {
  fCol = vec3(0.5);
  fEmis = vec3(0.0);
  fN = vec3(0.0, 0.0, 1.0);
  fRough = 0.88;
  fMetal = 0.0;
  fGlass = 0.0;
  fGlassBoost = 0.12;
  fStreet = 0.0;
  fSunny = 0.0;
  fHouse = vec3(0.32, 0.30, 0.28);

  vec3 wn = normalize(vFacNorm);
  if (!gl_FrontFacing) wn = -wn;
  vec3 tg = abs(wn.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), wn));
  vec3 bt = normalize(cross(wn, tg));
  vec3 V = vFacWorld - cameraPosition;
  facDist = length(V);
  vec3 rd = normalize(vec3(dot(V, tg), dot(V, bt), dot(V, wn)));
  float iz = 1.0 / max(0.08, -rd.z);
  ${coordBlock}
  float aa = max(fwidth(p.x), fwidth(p.y)) * 0.75 + 1e-4;
  float far = smoothstep(0.045, 0.24, aa);
  ${callBody}
}
`;
}

function buildLod2EntryGlsl(surface: Lod2SurfaceMode, useEncodedBuildingUv: boolean): string {
  const isRoofOnly = surface === 'roof';
  const isWallOnly = surface === 'wall';

  const roofLogic = /* glsl */ `
  // Authentic Montreal pitched / mansard / flat slate & gravel roof with winter snow & smooth distance LOD
  vec2 rp = wn.y > 0.72 ? vFacWorld.xz : vec2(dot(vFacWorld, tg), vFacWorld.y);
  float isFlat = smoothstep(0.82, 0.94, wn.y);
  // Exact measured linear RGB mean of roof_slate_diff.webp
  vec3 slateMean = vec3(0.1627, 0.1563, 0.1368);
  vec3 sCol = slateMean;
  vec3 sNor = vec3(0.0, 0.0, 1.0);
  vec4 rNoise = vec4(0.5);
  if (facDist < 118.0) {
    vec2 rUv = rp / 3.0;
    sCol = mix(texture2D(tSlateDiff, rUv).rgb, slateMean, smoothstep(90.0, 118.0, facDist));
    if (facDist < 56.0) {
      sNor = texture2D(tSlateNor, rUv).xyz * 2.0 - 1.0;
      rNoise = mix(texture2D(tFacadeNoise, rp / 14.0), vec4(0.5), smoothstep(40.0, 56.0, facDist));
    }
  }
  vec3 slateBase = mix(sCol * vec3(0.84, 0.87, 0.92), fSrgb(vec3(0.34, 0.35, 0.37)) * (0.80 + 0.36 * rNoise.r), isFlat * 0.65);
  if (facDist < 70.0) {
    float seam = fLn((fract(rp.x / 1.4) - 0.5) * 1.4, 0.018, aa) * (1.0 - far * 0.6) * (1.0 - smoothstep(54.0, 70.0, facDist));
    slateBase *= 1.0 - 0.22 * seam;
  }
  if (uWet > 0.01) slateBase = fSoaked(slateBase, 0.28, 0.65);
  float snowMask = uSnow * smoothstep(0.32, 0.78, wn.y) * (0.78 + 0.22 * rNoise.g);
  vec3 snowCol = mix(fSrgb(vec3(0.92, 0.95, 0.98)), fSrgb(vec3(0.45, 0.52, 0.60)), uNight);
  fCol = mix(slateBase, snowCol, clamp(snowMask * 0.88, 0.0, 1.0));
  float rNorFade = (1.0 - smoothstep(40.0, 56.0, facDist)) * (1.0 - far * 0.7) * (1.0 - snowMask * 0.65);
  fN = rNorFade > 0.01 ? normalize(vec3(sNor.xy * 0.62 * rNorFade, 1.0)) : vec3(0.0, 0.0, 1.0);
  fRough = mix(mix(0.68, 0.90, isFlat), 0.78, snowMask);
  fMetal = isFlat < 0.5 ? 0.06 * (1.0 - snowMask) : 0.0;
`;

  if (isRoofOnly) {
    return /* glsl */ `
uniform sampler2D tSlateDiff;
uniform sampler2D tSlateNor;

void runMontrealFacade() {
  fCol = vec3(0.35);
  fEmis = vec3(0.0);
  fN = vec3(0.0, 0.0, 1.0);
  fRough = 0.82;
  fMetal = 0.0;
  fGlass = 0.0;
  fGlassBoost = 0.12;
  fStreet = 0.0;
  fSunny = 0.0;
  fHouse = vec3(0.3);
  facDist = length(vFacWorld - cameraPosition);

  vec3 wn = normalize(vFacNorm);
  if (!gl_FrontFacing) wn = -wn;
  vec3 tg = abs(wn.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), wn));
  float aa = max(fwidth(vFacWorld.x), fwidth(vFacWorld.z)) * 0.75 + 1e-4;
  float far = smoothstep(0.05, 0.26, aa);
  ${roofLogic}
}
`;
  }

  return /* glsl */ `
uniform sampler2D tBrickDiff;
uniform sampler2D tBrickNor;
uniform sampler2D tGreyDiff;
uniform sampler2D tGreyNor;
uniform sampler2D tLimeDiff;
uniform sampler2D tLimeNor;
uniform sampler2D tSlateDiff;
uniform sampler2D tSlateNor;

void sampleMasonry(int pbrKind, vec2 uvM, out vec3 texCol, out vec3 texNor, out float texRough) {
  // Exact measured linear RGB means of the 2K Poly Haven WebP diffuse maps
  vec3 meanCol = pbrKind == 0
    ? vec3(0.1263, 0.0511, 0.0196)
    : (pbrKind == 1 ? vec3(0.0488, 0.0277, 0.0128) : vec3(0.5626, 0.3802, 0.2169));
  if (facDist >= 118.0) {
    texCol = meanCol;
    texNor = vec3(0.0, 0.0, 1.0);
    texRough = 0.88;
    return;
  }
  float distBlend = smoothstep(90.0, 118.0, facDist);
  bool wantNor = facDist < 58.0;
  texNor = vec3(0.0, 0.0, 1.0);
  if (pbrKind == 0) {
    texCol = mix(texture2D(tBrickDiff, uvM).rgb, meanCol, distBlend);
    if (wantNor) texNor = texture2D(tBrickNor, uvM).xyz * 2.0 - 1.0;
    texRough = mix(clamp(0.94 - dot(texCol, vec3(0.18)), 0.78, 0.96), 0.88, distBlend);
  } else if (pbrKind == 1) {
    texCol = mix(texture2D(tGreyDiff, uvM).rgb, meanCol, distBlend);
    if (wantNor) texNor = texture2D(tGreyNor, uvM).xyz * 2.0 - 1.0;
    texRough = mix(clamp(0.92 - dot(texCol, vec3(0.14)), 0.76, 0.95), 0.88, distBlend);
  } else {
    texCol = mix(texture2D(tLimeDiff, uvM).rgb, meanCol, distBlend);
    if (wantNor) texNor = texture2D(tLimeNor, uvM).xyz * 2.0 - 1.0;
    texRough = mix(clamp(0.88 - dot(texCol, vec3(0.12)), 0.72, 0.92), 0.88, distBlend);
  }
}

${FACADE_CORE_GLSL}

// Semantic & district-aware Montreal style picker matching build_lod2_chunks.py & neighborhoods.ts.
// When hasEnc > 0.5, respects the per-building style band encoded in uint16 bSeed so buildings
// never split styles across district borders or mismatch tall-tower glass encoding.
int pickMontrealLod2Style(vec2 xz, float bSeed, float hasEnc) {
  float s = fH1(bSeed * 191.0, 3.7);
  if (hasEnc > 0.5) {
    if (bSeed < 0.37) {
      return s < 0.62 ? 0 : 4;
    }
    if (bSeed < 0.72) {
      return s < 0.54 ? 1 : 3;
    }
    return s < 0.66 ? 2 : 5;
  }
  // Old Montreal historic district: greystone & heritage brick
  if (xz.x > 250.0 && xz.x < 1550.0 && xz.y > -250.0 && xz.y < 1100.0) {
    return s < 0.62 ? 1 : (s < 0.86 ? 0 : 3);
  }
  // Plateau-Mont-Royal & Mile End: red/brownstone triplex brick
  if (xz.y < -850.0 && xz.x > -2200.0 && xz.x < 900.0) {
    return s < 0.54 ? 0 : (s < 0.84 ? 4 : 1);
  }
  // Lachine Canal & Griffintown: industrial brick & dark loft towers
  if (xz.y > 1100.0) {
    return s < 0.36 ? 0 : (s < 0.70 ? 5 : 3);
  }
  // Downtown Ville-Marie / Ste-Catherine / McGill / Concordia
  return s < 0.30 ? 2 : (s < 0.58 ? 3 : (s < 0.76 ? 5 : (s < 0.90 ? 1 : 0)));
}

void runMontrealFacade() {
  fCol = vec3(0.5);
  fEmis = vec3(0.0);
  fN = vec3(0.0, 0.0, 1.0);
  fRough = 0.88;
  fMetal = 0.0;
  fGlass = 0.0;
  fGlassBoost = 0.12;
  fStreet = 0.0;
  fSunny = 0.0;
  fHouse = vec3(0.32, 0.30, 0.28);

  vec3 V = vFacWorld - cameraPosition;
  facDist = length(V);

  vec3 wn = normalize(vFacNorm);
  if (!gl_FrontFacing) wn = -wn;
  vec3 tg = abs(wn.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), wn));
  vec3 bt = normalize(cross(wn, tg));
  float aa = max(fwidth(vFacWorld.x) + fwidth(vFacWorld.z), fwidth(vFacWorld.y)) * 0.62 + 1e-4;
  float far = smoothstep(0.05, 0.25, aa);

  ${
    isWallOnly
      ? ''
      : /* glsl */ `
  if (wn.y > 0.55) {
    ${roofLogic}
    return;
  }
  `
  }

  vec3 rd = normalize(vec3(dot(V, tg), dot(V, bt), dot(V, wn)));
  float iz = 1.0 / max(0.08, -rd.z);

  ${
    useEncodedBuildingUv
      ? /* glsl */ `
  float hasEnc = step(0.0005, vFacUv.x + vFacUv.y);
  float hEnc = vFacUv.y * 64.0;
  // Skyscrapers >64m clamp uv.y at 1.0; detect clamp via height/derivative and fall back to vFacWorld.y
  bool tallClamped = (hEnc > 60.0) || (abs(dFdy(vFacWorld.y)) > 0.002 && abs(dFdy(hEnc)) < abs(dFdy(vFacWorld.y)) * 0.82);
  // Quantize uint16-encoded building seed back to its exact integer bucket to eliminate
  // perspective-interpolation LSB jitter that would otherwise flip fH1(bSeed * 191.0, ...) while riding!
  float qEncSeed = floor(vFacUv.x * 65535.0 + 0.5) / 65535.0;
  float bSeed = mix(fH2(floor(vFacWorld.xz / 18.0)), qEncSeed, hasEnc);
  float hAbove = (hasEnc > 0.5 && !tallClamped) ? hEnc : vFacWorld.y;
  vec2 p = vec2(dot(vFacWorld, tg), hAbove);
  `
      : /* glsl */ `
  float hasEnc = 0.0;
  float bSeed = fH2(floor(vFacWorld.xz / 18.0));
  float hAbove = vFacWorld.y;
  vec2 p = vec2(dot(vFacWorld, tg), vFacWorld.y);
  `
  }

  vec4 nA = facDist < 118.0
    ? mix(texture2D(tFacadeNoise, p / 17.0 + bSeed * 0.37), vec4(0.5), smoothstep(90.0, 118.0, facDist))
    : vec4(0.5);
  vec4 nB = facDist < 64.0
    ? mix(texture2D(tFacadeNoise, p / 3.2 + bSeed * 0.71), nA, smoothstep(46.0, 64.0, facDist))
    : nA;
  int styleId = pickMontrealLod2Style(vFacWorld.xz, bSeed, hasEnc);

  ${
    useEncodedBuildingUv
      ? /* glsl */ `
  // Automatic ground-floor Montreal retail storefront band on non-curtain-wall LOD2 streets
  if (hasEnc > 0.5 && !tallClamped && hAbove < 3.95 && styleId != 2 && fH1(bSeed, 91.2) > 0.25) {
    evalMontrealStorefront(vec2(p.x, hAbove), bSeed, rd, iz, aa, far, nA, nB, wn, tg, bt);
    return;
  }
  `
      : ''
  }

  // Slight per-building natural tone shift
  vec3 bTint = vec3(
    0.92 + 0.14 * fH1(bSeed, 41.1),
    0.93 + 0.12 * fH1(bSeed, 42.3),
    0.91 + 0.14 * fH1(bSeed, 43.7)
  );
  evalMontrealWall(styleId, p, bSeed, bTint, rd, iz, aa, far, nA, nB, wn, tg, bt);
}
`;
}

/**
 * Attach the Montréal interior-mapping & 2K PBR facade shader to any `THREE.MeshStandardMaterial`.
 * Safely binds shared singleton uniforms & triggers progressive 2K WebP loading once.
 */
export function applyMontrealFacadeShader(
  material: THREE.MeshStandardMaterial,
  opts: FacadeShaderOptions,
): THREE.MeshStandardMaterial {
  ensureFacadePbrMapsLoaded();

  const style = opts.style;
  const useUvCoords = opts.useUvCoords ?? (style !== 'lod2-auto');
  const surface: Lod2SurfaceMode = opts.surface ?? 'auto';
  const useEncodedBuildingUv = opts.useEncodedBuildingUv ?? (surface === 'wall');

  const cacheKey =
    style === 'lod2-auto'
      ? `mtl-facade-v2-lod2-${surface}-${useEncodedBuildingUv ? 'enc' : 'world'}`
      : `mtl-facade-v2-${style}-${useUvCoords ? 'uv' : 'world'}`;

  material.customProgramCacheKey = () => cacheKey;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = FACADE_UNIFORMS.uNight;
    shader.uniforms.uDay = FACADE_UNIFORMS.uDay;
    shader.uniforms.uGlow = FACADE_UNIFORMS.uGlow;
    shader.uniforms.uGolden = FACADE_UNIFORMS.uGolden;
    shader.uniforms.uWet = FACADE_UNIFORMS.uWet;
    shader.uniforms.uSnow = FACADE_UNIFORMS.uSnow;
    shader.uniforms.tFacadeNoise = FACADE_UNIFORMS.tFacadeNoise;

    if (style === 'lod2-auto') {
      shader.uniforms.tSlateDiff = FACADE_UNIFORMS.tSlateDiff;
      shader.uniforms.tSlateNor = FACADE_UNIFORMS.tSlateNor;
      if (surface !== 'roof') {
        shader.uniforms.tBrickDiff = FACADE_UNIFORMS.tBrickDiff;
        shader.uniforms.tBrickNor = FACADE_UNIFORMS.tBrickNor;
        shader.uniforms.tGreyDiff = FACADE_UNIFORMS.tGreyDiff;
        shader.uniforms.tGreyNor = FACADE_UNIFORMS.tGreyNor;
        shader.uniforms.tLimeDiff = FACADE_UNIFORMS.tLimeDiff;
        shader.uniforms.tLimeNor = FACADE_UNIFORMS.tLimeNor;
      }
    } else {
      const spec = getStyleSpec(style);
      if (spec.pbrSet === 'brick') {
        shader.uniforms.tWallDiff = FACADE_UNIFORMS.tBrickDiff;
        shader.uniforms.tWallNor = FACADE_UNIFORMS.tBrickNor;
        shader.uniforms.tWallRough = FACADE_UNIFORMS.tBrickRough;
      } else if (spec.pbrSet === 'greystone') {
        shader.uniforms.tWallDiff = FACADE_UNIFORMS.tGreyDiff;
        shader.uniforms.tWallNor = FACADE_UNIFORMS.tGreyNor;
        shader.uniforms.tWallRough = FACADE_UNIFORMS.tGreyRough;
      } else {
        shader.uniforms.tWallDiff = FACADE_UNIFORMS.tLimeDiff;
        shader.uniforms.tWallNor = FACADE_UNIFORMS.tLimeNor;
        shader.uniforms.tWallRough = FACADE_UNIFORMS.tLimeRough;
      }
    }

    const fragEntry =
      style === 'lod2-auto'
        ? buildLod2EntryGlsl(surface, useEncodedBuildingUv)
        : buildSingleStyleEntryGlsl(style, useUvCoords);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFacWorld;
varying vec3 vFacNorm;
varying vec2 vFacUv;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vFacWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vFacNorm = normalize(mat3(modelMatrix) * normal);
vFacUv = uv;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <shadowmap_pars_fragment>',
        `#include <shadowmap_pars_fragment>
${FACADE_COMMON_GLSL}
${fragEntry}`,
      )
      .replace(
        '#include <color_fragment>',
        `runMontrealFacade();
diffuseColor.rgb = fCol;`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = mix(fRough, fRough * 0.54, uWet * step(0.28, fRough));`,
      )
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = fMetal;`)
      .replace(
        '#include <normal_fragment_maps>',
        `{
  vec3 fWn = normalize(vFacNorm);
  if (!gl_FrontFacing) fWn = -fWn;
  vec3 fTg = abs(fWn.y) > 0.92 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), fWn));
  vec3 fBt = normalize(cross(fWn, fTg));
  normal = normalize((viewMatrix * vec4(fTg * fN.x + fBt * fN.y + fWn * fN.z, 0.0)).xyz);
}`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
totalEmissiveRadiance += fEmis;`,
      )
      .replace('#include <lights_physical_fragment>', FACADE_MIRROR_INJECT)
      .replace('#include <lights_fragment_maps>', FACADE_ACROSS_INJECT);
  };

  return material;
}

/**
 * Create a chunk-building wall or storefront `MeshStandardMaterial` configured for the given
 * Montréal architectural style.
 */
export function createMontrealFacadeMaterial(
  style: MontrealFacadeStyle,
  opts?: { vertexColors?: boolean; side?: THREE.Side; useUvCoords?: boolean },
): THREE.MeshStandardMaterial {
  if (style === 'lod2-auto') {
    return createLod2FacadeMaterial({ side: opts?.side });
  }
  const spec = getStyleSpec(style);
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: opts?.vertexColors ?? (style !== 'storefront'),
    roughness: spec.roughness,
    metalness: spec.metalness,
    envMapIntensity: spec.envMapIntensity,
    side: opts?.side ?? THREE.FrontSide,
  });
  return applyMontrealFacadeShader(mat, {
    style,
    useUvCoords: opts?.useUvCoords ?? true,
  });
}

/**
 * Create a world-space triplanar architectural PBR + interior-mapping material for City of
 * Montréal LOD2 buildings (zero photo atlases, zero UV dependency for `'auto'`).
 *
 * Pass `surface: 'wall'` for CityGML WallSurface submeshes and `surface: 'roof'` for RoofSurface
 * submeshes so steep Montréal mansard roofs stay pure slate/snow with zero windows.
 *
 * Shared 2K PBR textures are singleton-managed, so calling `mat.dispose()` is always safe.
 */
export function createLod2FacadeMaterial(
  opts?: Lod2FacadeMaterialOptions,
): THREE.MeshStandardMaterial {
  const surface: Lod2SurfaceMode = opts?.surface ?? 'auto';
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: surface === 'roof' ? 0.78 : 0.72,
    metalness: surface === 'roof' ? 0.04 : 0.12,
    envMapIntensity: surface === 'roof' ? 0.65 : 1.22,
    side: opts?.side ?? THREE.DoubleSide,
  });
  return applyMontrealFacadeShader(mat, {
    style: 'lod2-auto',
    useUvCoords: false,
    surface,
    useEncodedBuildingUv: opts?.useEncodedBuildingUv ?? (surface === 'wall'),
  });
}
