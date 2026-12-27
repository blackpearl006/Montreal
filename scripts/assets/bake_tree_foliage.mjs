#!/usr/bin/env node
/**
 * Botanical 2K foliage & tilt-normal atlas baker for Montreal Sugar Maples
 * (Acer saccharum) and Mount Royal Eastern White Pines (Pinus strobus).
 *
 * Adapted from boris-bikes `tools/green-paint.js` & `tools/green-bake.mjs`
 * (MIT License, terminum-labs):
 * - Renders 2x2 botanical branch-spray tiles at 4096x4096 (2048px per spray)
 *   in headless Chromium Canvas with back-to-front inter-leaf blurred drop shadows,
 *   midrib-folded double-half shading, palmate venation, and paired 3D tilt-normal
 *   + translucency maps.
 * - Downsamples 2x via Lanczos to 2048x2048 (color) and 1024x1024 (tilt).
 * - Applies boris's BFS nearest-opaque RGB edge-bleeding inside each tile so
 *   zero dark fringes appear under bilinear filtering or mipmapping.
 * - Encodes WebP assets into `public/data/boris/green/`.
 *
 * Usage: node scripts/assets/bake_tree_foliage.mjs [--preview-dir <dir>]
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync, unlinkSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');
const OUT_DIR = path.join(REPO_ROOT, 'public', 'data', 'boris', 'green');
mkdirSync(OUT_DIR, { recursive: true });

let previewDir = null;
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--preview-dir' && args[i + 1]) {
    previewDir = path.resolve(args[++i]);
    mkdirSync(previewDir, { recursive: true });
  }
}

function findChrome() {
  const candidates = [
    path.join(
      os.homedir(),
      'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell',
    ),
    path.join(
      os.homedir(),
      'Library/Caches/ms-playwright/chromium-1255/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
    ),
  ];
  for (const c of candidates) if (existsSync(c)) return c;
  throw new Error('Playwright headless Chromium not found');
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Browser-side botanical painting program (adapted from boris-bikes green-paint.js, MIT)
const BROWSER_PAINT_SOURCE = /* js */ `(() => {
  const TAU = Math.PI * 2;
  const lerp = (a, b, t) => a + (b - a) * t;
  const hash = (a, b) => {
    let x = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263);
    x = Math.imul(x ^ (x >>> 13), 1274126177);
    return ((x ^ (x >>> 16)) >>> 0) / 4294967296;
  };
  const mir = (R) => [...R, ...R.slice(1, -1).reverse().map(([x, y]) => [-x, y])];

  // Authentic 5-lobed Quebec Sugar Maple (Acer saccharum):
  // Deep smooth U-shaped sinuses, 3 bold upper lobes + 2 crisp basal lobes, pointed tips.
  const SUGAR_MAPLE = mir([
    [0, -0.02],
    [0.14, -0.09],
    [0.34, -0.14], // basal lobe lower edge
    [0.48, -0.05], // basal lobe tip
    [0.36, 0.05],  // lower sinus (U-shaped)
    [0.54, 0.08],
    [0.74, 0.14],  // lower tooth of lateral lobe
    [0.64, 0.23],
    [0.88, 0.42],  // main lateral lobe pointed tip
    [0.62, 0.44],
    [0.68, 0.56],  // upper shoulder tooth on lateral lobe
    [0.44, 0.48],
    [0.33, 0.42],  // deep U-shaped upper sinus
    [0.36, 0.62],
    [0.45, 0.72],  // central lobe shoulder tooth
    [0.24, 0.75],
    [0.26, 0.85],  // upper central tooth
    [0.12, 0.88],
    [0, 1.04],     // acuminate apex
  ]);

  const MAPLE_VEINS = [
    [0, 0, 0, 0.96],
    [0, 0.02, 0.78, 0.40],
    [0, 0.02, -0.78, 0.40],
    [0, 0.0, 0.44, -0.04],
    [0, 0.0, -0.44, -0.04],
    [0, 0.36, 0.24, 0.64],
    [0, 0.36, -0.24, 0.64],
    [0.38, 0.21, 0.56, 0.46],
    [-0.38, 0.21, -0.56, 0.46],
  ];

  // Paint 2x2 Sugar Maple atlas (each tile painted at 1536x1536 on GPU then composited to 3072x3072)
  function paintMapleAtlas() {
    const S = 1536;
    const mkTile = () => {
      const c = document.createElement('canvas');
      c.width = c.height = S;
      return c.getContext('2d');
    };
    const mkSheet = () => {
      const c = document.createElement('canvas');
      c.width = c.height = S * 2;
      return c.getContext('2d');
    };
    const CS = mkSheet(), NS = mkSheet();
    NS.fillStyle = 'rgb(128,128,110)';
    NS.fillRect(0, 0, S * 2, S * 2);
    const C = mkTile(), N = mkTile();

    let seed = 1;
    const h = () => hash(seed++, 77);
    const r = (a, b) => a + h() * (b - a);
    const hsl = (H, s, l) => \`hsl(\${H.toFixed(1)} \${s.toFixed(1)}% \${l.toFixed(1)}%)\`;
    const both = (f) => { f(C, 0); f(N, 1); };

    const tile = (i, f) => {
      const ox = (i % 2) * S;
      const oy = Math.floor(i / 2) * S;
      seed = 101 + i * 9173;
      C.clearRect(0, 0, S, S);
      N.fillStyle = 'rgb(128,128,110)';
      N.fillRect(0, 0, S, S);
      for (const c of [C, N]) {
        c.save();
        c.beginPath();
        c.rect(10, 10, S - 20, S - 20);
        c.clip();
      }
      f();
      for (const c of [C, N]) c.restore();
      CS.drawImage(C.canvas, ox, oy);
      NS.drawImage(N.canvas, ox, oy);
    };

    const line = (pts, w, col) => both((c, n) => {
      c.strokeStyle = n ? 'rgb(128,128,0)' : col;
      c.lineWidth = w;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
    });

    const leaf = (x, y, l, a, o = {}) => {
      const k = o.k ?? r(0.05, 0.82);
      const d = r(0, TAU);
      const sq = Math.cos(k);
      const tx = Math.sin(k) * Math.cos(d);
      const ty = Math.sin(k) * Math.sin(d);
      const tone = o.tone ?? 1;
      const H = (o.h ?? 90) + r(-6.5, 6.5);
      const s = (o.s ?? 38) + r(-5, 6);
      const L = (o.l ?? 34) * lerp(0.58, 1.16, tone) + r(-3.2, 3.2);
      const P = o.w ?? 1.04;
      const vein = o.vein ?? 0.24;

      // Soft layered cast shadow onto leaves behind (fast multi-pass source-atop, zero full-canvas blur stall)
      if (o.shade !== 0) {
        C.save();
        C.globalCompositeOperation = 'source-atop';
        C.fillStyle = 'rgb(10,18,6)';
        const baseA = o.shade ?? 0.52;
        for (const [sc, dx, dy, al] of [
          [1.03, 0.04, 0.08, baseA * 0.46],
          [1.08, 0.06, 0.12, baseA * 0.28],
          [1.14, 0.08, 0.16, baseA * 0.14],
        ]) {
          C.save();
          C.globalAlpha = al;
          C.translate(x + l * dx, y + l * dy);
          C.rotate(d);
          C.scale(sq, 1);
          C.rotate(a - d);
          C.scale(l * sc, -l * sc);
          C.beginPath();
          SUGAR_MAPLE.forEach(([u, v], i) => (i ? C.lineTo(u * P, v) : C.moveTo(u * P, v)));
          C.closePath();
          C.fill();
          C.restore();
        }
        C.restore();
      }

      both((c, n) => {
        c.save();
        c.translate(x, y);
        c.rotate(d);
        c.scale(sq, 1);
        c.rotate(a - d);
        c.scale(l, -l);

        // Two folded halves down the midrib (left/right subtly differ in tone & 3D tilt!)
        for (const m of [1, -1]) {
          const fold = m * 0.26;
          const fx = tx + Math.cos(a) * fold;
          const fy = ty + Math.sin(a) * fold;
          c.save();
          c.beginPath();
          c.rect(m > 0 ? -0.006 : -2, -1, 2, 3);
          c.clip();
          c.beginPath();
          SUGAR_MAPLE.forEach(([u, v], i) => (i ? c.lineTo(u * P, v) : c.moveTo(u * P, v)));
          c.closePath();
          if (n) {
            const R = Math.max(0, Math.min(255, Math.round(128 + fx * 112)));
            const G = Math.max(0, Math.min(255, Math.round(128 + fy * 112)));
            const B = Math.max(0, Math.min(255, Math.round((o.thin ?? 0.68) * 215)));
            c.fillStyle = \`rgb(\${R},\${G},\${B})\`;
          } else {
            const g = c.createLinearGradient(0, -0.08, m * 0.48, 0.96);
            g.addColorStop(0, hsl(H - 5, s * 0.96, L * (m > 0 ? 0.88 : 0.80)));
            g.addColorStop(0.55, hsl(H, s * 1.02, L * (m > 0 ? 1.04 : 0.94)));
            g.addColorStop(1, hsl(H + 4, s * 1.06, L * (m > 0 ? 1.14 : 1.02)));
            c.fillStyle = g;
          }
          c.fill();
          c.restore();
        }

        // Crisp palmate veins & organic margin definition
        if (!n) {
          c.strokeStyle = hsl(H - 10, s * 0.68, Math.min(76, L * 1.48));
          c.globalAlpha = vein * 1.9;
          c.lineWidth = 3.2 / l;
          c.beginPath();
          for (const [p, q, u, v] of MAPLE_VEINS) {
            c.moveTo(p, q);
            c.lineTo(u * P, v);
          }
          c.stroke();
          c.globalAlpha = 1;
          if (h() < 0.015) {
            c.fillStyle = 'rgba(138, 102, 46, 0.55)';
            c.beginPath();
            c.arc(r(-0.22, 0.22), r(0.28, 0.82), r(0.05, 0.13), 0, TAU);
            c.fill();
          }
        }
        // Petiole stalk
        c.strokeStyle = n ? 'rgb(128,128,36)' : hsl(H - 22, s * 0.72, L * 0.92);
        c.lineWidth = 4.6 / l;
        c.beginPath();
        c.moveTo(0, 0.02);
        c.lineTo(0, -(o.stalk ?? 0.34));
        c.stroke();
        c.restore();
      });
    };

    // Winged Quebec Sugar Maple samara helicopter pairs (Tile 2)
    const samaras = (count) => {
      for (let i = 0; i < count; i++) {
        const sx = r(0.18, 0.82) * S;
        const sy = r(0.26, 0.70) * S;
        const stemLen = r(55, 95);
        line([[sx, sy], [sx + r(-8, 8), sy + stemLen * 0.5], [sx + r(-10, 10), sy + stemLen]], 4.2, '#7c7642');
        const tipX = sx + r(-6, 6);
        const tipY = sy + stemLen;
        for (const side of [-1, 1]) {
          both((c, n) => {
            c.save();
            c.translate(tipX, tipY);
            c.rotate(side * r(0.42, 0.72));
            c.fillStyle = n ? 'rgb(128,128,70)' : '#949450';
            c.beginPath();
            c.ellipse(side * 22, 16, 26, 8.5, side * 0.35, 0, TAU);
            c.fill();
            c.fillStyle = n ? 'rgb(128,128,20)' : '#6e6a3a';
            c.beginPath();
            c.arc(0, 4, 8, 0, TAU);
            c.fill();
            c.restore();
          });
        }
      }
    };

    // Recursive natural maple bough growth (ported from boris green-paint.js bough())
    const bough = (nLeaves, size, o = {}) => {
      const tw = [];
      const put = (x, y, a, len, w, lv) => {
        const bend = r(-0.34, 0.34) - Math.sin(a) * (o.sag ?? -0.22);
        const L = [[x, y]];
        const k = 10;
        for (let j = 1; j <= k; j++) {
          const q = a + (bend * j) / k + r(-0.055, 0.055);
          x += (Math.sin(q) * len) / k;
          y -= (Math.cos(q) * len) / k;
          L.push([x, y]);
        }
        tw.push({ L, w, lv, len, z: h() });
        if (lv > 1) return;
        const m = lv ? (o.sub ?? 3) : (o.side ?? 9);
        for (let i = 0; i < m; i++) {
          const t = lv ? r(0.24, 0.86) : 0.08 + (0.84 * (i + r(0, 0.58))) / m;
          const j = Math.min(k - 1, Math.floor(t * k));
          const sd = (i & 1 ? 1 : -1) * (lv && h() < 0.28 ? -1 : 1);
          put(
            L[j][0],
            L[j][1],
            a + bend * t + sd * r(0.52, 1.12),
            lv ? len * r(0.36, 0.62) : S * (o.reach ?? 0.48) * (1 - t * 0.52) * r(0.82, 1.1),
            w * 0.62,
            lv + 1,
          );
        }
      };

      put(S / 2 + r(-14, 14), S - 10, r(-0.08, 0.08), S * (o.lead ?? 0.80), o.stem ?? 15, 0);
      for (const { L, w } of tw) {
        line(L, w, w > 7.5 ? (o.wood ?? '#574834') : (o.green ?? '#645c38'));
      }

      const sum = tw.reduce((q, t) => q + t.len * (t.lv ? 1 : 0.55), 0);
      const all = [];
      for (const { L, len, lv, z: deep } of tw) {
        const m = Math.max(2, Math.round((nLeaves * len * (lv ? 1 : 0.55)) / sum));
        for (let i = 0; i < m; i++) {
          const t = lv ? 0.12 + (0.88 * (i + r(0, 0.8))) / m : 0.28 + (0.72 * (i + r(0, 0.8))) / m;
          const q = Math.min(9.99, t * 10);
          const j = Math.floor(q);
          const f = q - j;
          const x = lerp(L[j][0], L[j + 1][0], f);
          const y = lerp(L[j][1], L[j + 1][1], f);
          const dir = Math.atan2(L[j + 1][0] - L[j][0], -(L[j + 1][1] - L[j][1]));
          const a = dir + (i & 1 ? 1 : -1) * r(0.45, 1.25) * (i === m - 1 ? 0.15 : 1) + r(-0.28, 0.28);
          const z = size * r(0.66, 1.18) * (t > 0.85 ? 0.84 : 1);
          const st = (o.stalk ?? 0.32) * z;
          all.push([x + Math.sin(a) * st, y - Math.cos(a) * st, z, a, deep * 0.70 + h() * 0.30]);
        }
      }
      all.sort((a, b) => a[4] - b[4]);
      const pad = o.pad ?? 28;
      for (const [x, y, z, a, t] of all) {
        const ex = x + Math.sin(a) * z;
        const ey = y - Math.cos(a) * z;
        if (Math.min(ex, ey, x, y) < pad || Math.max(ex, x) > S - pad || Math.max(ey, y) > S - 8) continue;
        leaf(x, y, z, a, { ...o, tone: Math.max(0, Math.min(1, Math.pow(t, 1.45) * 1.4 - 0.22)) });
      }
    };

    const base = { h: 90, s: 38, l: 34, stalk: 0.32, thin: 0.72, wood: '#574632', stem: 12 };
    tile(0, () => bough(235, 88, { ...base, side: 9, reach: 0.50, sub: 3 }));
    tile(1, () => bough(205, 95, { ...base, h: 86, side: 8, reach: 0.54, sub: 4 }));
    tile(2, () => {
      bough(230, 86, { ...base, h: 93, l: 33, side: 9, reach: 0.50, lead: 0.82 });
      samaras(7);
    });
    tile(3, () => bough(260, 85, { ...base, h: 88, l: 36, side: 10, reach: 0.48, sub: 4 }));

    return {
      color: CS.canvas.toDataURL('image/png'),
      tilt: NS.canvas.toDataURL('image/png'),
    };
  }

  // Paint 2x2 Eastern White Pine (Pinus strobus) feathery needle-plume atlas (1536px per tile -> 3072x3072)
  function paintPineAtlas() {
    const S = 1536;
    const mkTile = () => {
      const c = document.createElement('canvas');
      c.width = c.height = S;
      return c.getContext('2d');
    };
    const mkSheet = () => {
      const c = document.createElement('canvas');
      c.width = c.height = S * 2;
      return c.getContext('2d');
    };
    const CS = mkSheet(), NS = mkSheet();
    NS.fillStyle = 'rgb(128,128,90)';
    NS.fillRect(0, 0, S * 2, S * 2);
    const C = mkTile(), N = mkTile();

    let seed = 1;
    const h = () => hash(seed++, 131);
    const r = (a, b) => a + h() * (b - a);
    const hsl = (H, s, l) => \`hsl(\${H.toFixed(1)} \${s.toFixed(1)}% \${l.toFixed(1)}%)\`;
    const both = (f) => { f(C, 0); f(N, 1); };

    const tile = (i, f) => {
      const ox = (i % 2) * S;
      const oy = Math.floor(i / 2) * S;
      seed = 409 + i * 7919;
      C.clearRect(0, 0, S, S);
      N.fillStyle = 'rgb(128,128,90)';
      N.fillRect(0, 0, S, S);
      for (const c of [C, N]) {
        c.save();
        c.beginPath();
        c.rect(10, 10, S - 20, S - 20);
        c.clip();
      }
      f();
      for (const c of [C, N]) c.restore();
      CS.drawImage(C.canvas, ox, oy);
      NS.drawImage(N.canvas, ox, oy);
    };

    const drawStem = (pts, w, col, hiCol) => {
      both((c, n) => {
        c.strokeStyle = n ? 'rgb(128,128,0)' : col;
        c.lineWidth = w;
        c.lineCap = 'round';
        c.lineJoin = 'round';
        c.beginPath();
        pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
        c.stroke();
        if (!n && hiCol && w > 5) {
          c.strokeStyle = hiCol;
          c.lineWidth = w * 0.34;
          c.beginPath();
          pts.forEach(([x, y], i) => (i ? c.lineTo(x - 1.5, y - 1) : c.moveTo(x - 1.5, y - 1)));
          c.stroke();
        }
      });
    };

    // Draw one silky Eastern White Pine needle-fascicle brush/plume fan
    const drawTuft = (x, y, baseAng, radius, tone, opts = {}) => {
      const nNeedles = opts.needles ?? Math.floor(r(11, 16));
      const spread = opts.spread ?? r(1.35, 2.05);
      const tiltK = r(0.12, 0.78);
      const tiltD = baseAng + r(-0.6, 0.6);
      const tx = Math.sin(tiltK) * Math.cos(tiltD);
      const ty = Math.sin(tiltK) * Math.sin(tiltD);
      const H = (opts.h ?? 144) + r(-9, 9);
      const sat = (opts.s ?? 32) + r(-5, 6);
      const baseL = (opts.l ?? 28) * lerp(0.56, 1.24, tone);

      // Soft layered drop shadow onto lower tufts (fast multi-pass source-atop)
      if (tone > 0.25) {
        C.save();
        C.globalCompositeOperation = 'source-atop';
        C.strokeStyle = 'rgb(6,16,10)';
        C.lineCap = 'round';
        for (const [wMul, dx, dy, al] of [
          [0.055, 3, 6, 0.26],
          [0.095, 5, 10, 0.14],
        ]) {
          C.globalAlpha = al;
          C.lineWidth = Math.max(4.0, radius * wMul);
          C.beginPath();
          for (let i = 0; i < nNeedles; i++) {
            const u = nNeedles > 1 ? i / (nNeedles - 1) - 0.5 : 0;
            const a = baseAng + u * spread;
            const len = radius * (0.78 + 0.28 * (1 - Math.abs(u) * 1.4));
            C.moveTo(x + dx, y + dy);
            C.lineTo(x + dx + Math.sin(a) * len, y + dy - Math.cos(a) * len);
          }
          C.stroke();
        }
        C.restore();
      }

      // Draw each silky slender needle radiating from the fascicle sheath
      both((c, n) => {
        c.lineCap = 'round';
        for (let i = 0; i < nNeedles; i++) {
          const u = nNeedles > 1 ? i / (nNeedles - 1) - 0.5 : 0;
          const a = baseAng + u * spread + r(-0.07, 0.07);
          const curve = u * r(0.18, 0.36);
          const len = radius * r(0.76, 1.14) * (1 - Math.abs(u) * 0.24);
          const mx = x + Math.sin(a + curve * 0.35) * len * 0.52;
          const my = y - Math.cos(a + curve * 0.35) * len * 0.52;
          const ex = x + Math.sin(a + curve) * len;
          const ey = y - Math.cos(a + curve) * len;
          if (Math.min(ex, ey) < 16 || Math.max(ex, ey) > S - 16) continue;

          const w = lerp(5.4, 3.2, tone) * r(0.84, 1.16);
          if (n) {
            const nx = tx + Math.sin(a) * 0.34;
            const ny = ty - Math.cos(a) * 0.34;
            const R = Math.max(0, Math.min(255, Math.round(128 + nx * 105)));
            const G = Math.max(0, Math.min(255, Math.round(128 + ny * 105)));
            const B = Math.max(0, Math.min(255, Math.round(lerp(0.22, 0.60, tone) * 215)));
            c.strokeStyle = \`rgb(\${R},\${G},\${B})\`;
          } else {
            const g = c.createLinearGradient(x, y, ex, ey);
            const l0 = Math.max(9, baseL * 0.72);
            const l1 = Math.min(58, baseL * 1.18 + (i % 3 === 0 ? 4 : 0));
            g.addColorStop(0, hsl(H + 6, sat * 0.92, l0));
            g.addColorStop(0.55, hsl(H, sat, baseL));
            g.addColorStop(1, hsl(H - 8, sat * 0.96, l1));
            c.strokeStyle = g;
          }
          c.lineWidth = w;
          c.beginPath();
          c.moveTo(x, y);
          c.quadraticCurveTo(mx, my, ex, ey);
          c.stroke();
        }
        // Small warm brown fascicle sheath bud at needle base
        c.fillStyle = n ? 'rgb(128,128,18)' : '#5d432e';
        c.beginPath();
        c.arc(x, y, 5.2, 0, TAU);
        c.fill();
      });
    };

    // Pendulous slender Eastern White Pine cone
    const drawCone = (x, y, len, ang) => {
      both((c, n) => {
        c.save();
        c.translate(x, y);
        c.rotate(ang);
        const rows = 9;
        for (let i = 0; i < rows; i++) {
          const t = i / (rows - 1);
          const cy = t * len;
          const rw = Math.sin(Math.pow(t, 0.72) * Math.PI) * len * 0.24 + 5;
          for (let j = -1; j <= 1; j++) {
            const sx = j * rw * 0.52;
            c.fillStyle = n
              ? 'rgb(128,128,10)'
              : (i + j) % 2 === 0 ? '#6e4c32' : '#583b26';
            c.beginPath();
            c.ellipse(sx, cy, rw * 0.56, len * 0.10, j * 0.25, 0, TAU);
            c.fill();
            if (!n) {
              c.strokeStyle = '#9a7a5c';
              c.lineWidth = 2.2;
              c.beginPath();
              c.arc(sx, cy + len * 0.04, rw * 0.36, 0.2, Math.PI - 0.2);
              c.stroke();
            }
          }
        }
        c.restore();
      });
    };

    const paintPineBough = (cfg) => {
      const twigs = [];
      const addBranch = (x, y, a, len, w, lv) => {
        const bend = r(-0.22, 0.22) + (cfg.sweep ?? 0) * Math.sign(a || 1);
        const pts = [[x, y]];
        const segs = 9;
        for (let j = 1; j <= segs; j++) {
          const q = a + (bend * j) / segs + r(-0.045, 0.045);
          x += (Math.sin(q) * len) / segs;
          y -= (Math.cos(q) * len) / segs;
          pts.push([x, y]);
        }
        twigs.push({ pts, w, lv, len, z: h() });
        if (lv >= 2) return;
        const nSides = lv === 0 ? (cfg.sides ?? 10) : (cfg.sub ?? 3);
        for (let i = 0; i < nSides; i++) {
          const t = lv === 0 ? 0.10 + (0.82 * (i + r(0, 0.45))) / nSides : r(0.28, 0.88);
          const j = Math.min(segs - 1, Math.floor(t * segs));
          const sd = i % 2 === 0 ? 1 : -1;
          const taper = 1 - t * 0.58;
          const childLen =
            lv === 0
              ? S * (cfg.reach ?? 0.46) * taper * r(0.80, 1.15)
              : len * r(0.42, 0.66);
          addBranch(
            pts[j][0],
            pts[j][1],
            a + bend * t + sd * r(0.55, 1.05),
            childLen,
            w * 0.62,
            lv + 1,
          );
        }
      };

      addBranch(S * 0.5 + r(-18, 18), S - 18, r(-0.06, 0.06), S * (cfg.lead ?? 0.84), cfg.stem ?? 18, 0);

      // Paint woody spine & lateral branches first
      for (const tw of twigs) {
        drawStem(tw.pts, tw.w, '#4d3626', '#72523a');
      }

      // Collect tufted fascicle plumes along every shoot & dense clusters at branchlet tips
      const tufts = [];
      for (const tw of twigs) {
        const { pts, lv, len, z } = tw;
        const count = Math.max(4, Math.round((len / S) * (lv === 0 ? 22 : lv === 1 ? 34 : 44) * (cfg.density ?? 1)));
        for (let i = 0; i < count; i++) {
          const t = lerp(lv === 0 ? 0.22 : 0.14, 1.0, (i + r(0, 0.7)) / count);
          const q = Math.min(pts.length - 1.01, t * (pts.length - 1));
          const j = Math.floor(q);
          const f = q - j;
          const px = lerp(pts[j][0], pts[j + 1][0], f);
          const py = lerp(pts[j][1], pts[j + 1][1], f);
          const dir = Math.atan2(pts[j + 1][0] - pts[j][0], -(pts[j + 1][1] - pts[j][1]));
          const side = (i & 1 ? 1 : -1) * (t > 0.88 ? 0.25 : r(0.35, 0.92));
          const rad = (cfg.needleLen ?? 145) * r(0.74, 1.18) * (t > 0.85 ? 0.95 : 1.0);
          tufts.push({
            x: px,
            y: py,
            a: dir + side,
            rad,
            depth: z * 0.55 + h() * 0.45,
          });
        }
      }

      tufts.sort((a, b) => a.depth - b.depth);
      for (const tf of tufts) {
        if (tf.x < 45 || tf.x > S - 45 || tf.y < 45 || tf.y > S - 24) continue;
        drawTuft(tf.x, tf.y, tf.a, tf.rad, tf.depth, {
          h: cfg.h ?? 144,
          s: cfg.s ?? 32,
          l: cfg.l ?? 28,
          needles: cfg.needles ?? Math.floor(r(12, 17)),
          spread: cfg.spread ?? r(1.4, 2.1),
        });
      }

      // Subtle re-hint of main woody central spine peeking between feathery tufts
      drawStem(twigs[0].pts.slice(0, 6), (cfg.stem ?? 18) * 0.48, 'rgba(78, 55, 38, 0.72)', null);

      if (cfg.cones) {
        for (let i = 0; i < cfg.cones; i++) {
          const cx = S * r(0.28, 0.72);
          const cy = S * r(0.36, 0.66);
          drawCone(cx, cy, r(115, 160), r(-0.22, 0.22));
        }
      }
    };

    // Tile 0: Classic spreading Eastern White Pine horizontal plume bough
    tile(0, () => paintPineBough({ sides: 10, sub: 3, reach: 0.48, lead: 0.84, needleLen: 114, stem: 14, density: 1.05, h: 144, s: 32, l: 29 }));
    // Tile 1: Windswept Mount Royal bough with pendulous pine cones & organic sky gaps
    tile(1, () => paintPineBough({ sides: 9, sub: 3, reach: 0.50, lead: 0.82, needleLen: 110, stem: 14, density: 0.96, cones: 3, h: 148, s: 34, l: 27 }));
    // Tile 2: Fuller mid-crown layered pine plume spray for dense volumetric mass
    tile(2, () => paintPineBough({ sides: 11, sub: 4, reach: 0.45, lead: 0.84, needleLen: 118, stem: 14, density: 1.18, h: 141, s: 31, l: 26 }));
    // Tile 3: Upswept feathered upper-crown spire plume
    tile(3, () => paintPineBough({ sides: 9, sub: 3, reach: 0.36, lead: 0.88, needleLen: 104, stem: 13, density: 1.08, sweep: -0.18, h: 146, s: 33, l: 31 }));

    return {
      color: CS.canvas.toDataURL('image/png'),
      tilt: NS.canvas.toDataURL('image/png'),
    };
  }

  return {
    maple: paintMapleAtlas(),
    pine: paintPineAtlas(),
  };
})()`;

async function runBake() {
  const bin = findChrome();
  const port = 9400 + Math.floor(Math.random() * 400);
  const proc = spawn(
    bin,
    [
      `--remote-debugging-port=${port}`,
      '--disable-gpu',
      '--window-size=1024,1024',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );

  let ws;
  try {
    let targets = null;
    for (let i = 0; i < 60; i++) {
      try {
        const res = await fetch(`http://127.0.0.1:${port}/json`);
        targets = await res.json();
        if (targets?.length) break;
      } catch {
        await sleep(150);
      }
    }
    if (!targets?.length) throw new Error('Timed out waiting for Chromium CDP');
    const page = targets.find((t) => t.type === 'page') || targets[0];
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.onopen = res;
      ws.onerror = rej;
    });

    let nextId = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) {
        const { res, rej } = pending.get(m.id);
        pending.delete(m.id);
        if (m.error) rej(new Error(m.error.message));
        else res(m.result);
      }
    };
    const send = (method, params = {}) =>
      new Promise((res, rej) => {
        const id = ++nextId;
        pending.set(id, { res, rej });
        ws.send(JSON.stringify({ id, method, params }));
      });

    console.log('[bake_tree_foliage] Painting 4096x4096 Sugar Maple & Eastern White Pine atlases in headless Chromium...');
    const evalRes = await send('Runtime.evaluate', {
      expression: BROWSER_PAINT_SOURCE,
      returnByValue: true,
    });
    if (evalRes.exceptionDetails) {
      throw new Error(evalRes.exceptionDetails.text + ' ' + (evalRes.exceptionDetails.exception?.description || ''));
    }
    const { maple, pine } = evalRes.result.value;

    const saveDataUrl = (dataUrl, filePath) => {
      const b64 = dataUrl.split(',')[1];
      writeFileSync(filePath, Buffer.from(b64, 'base64'));
    };

    const tmpFiles = [];
    const pairs = [
      ['maple', maple],
      ['pine', pine],
    ];
    for (const [name, data] of pairs) {
      const rawColorPng = path.join(OUT_DIR, `.${name}-leaf-4k.tmp.png`);
      const rawTiltPng = path.join(OUT_DIR, `.${name}-tilt-4k.tmp.png`);
      saveDataUrl(data.color, rawColorPng);
      saveDataUrl(data.tilt, rawTiltPng);
      tmpFiles.push(rawColorPng, rawTiltPng);
    }

    // Use Python PIL + numpy (or fast deque BFS) for Lanczos 2x downsample,
    // per-tile BFS edge-bleeding (boris green-bake.mjs), and cwebp encoding!
    const pyScript = `
import os, sys, subprocess
from collections import deque
from PIL import Image

out_dir = sys.argv[1]
preview_dir = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else None

def bfs_bleed_tiles(img, tiles_per_side=2, alpha_thresh=108):
    w, h = img.size
    assert w == h
    tile = w // tiles_per_side
    px = img.load()
    # Flat bytearray for fast BFS
    raw = bytearray(img.tobytes())
    n = w * h
    owner = [-1] * n
    q = deque()
    for i in range(n):
        if raw[i * 4 + 3] > alpha_thresh:
            owner[i] = i
            q.append(i)
    while q:
        i = q.popleft()
        x = i % w
        y = i // w
        tx = x // tile
        ty = y // tile
        oi = owner[i]
        # 4-neighbors within same tile
        if x + 1 < w and (x + 1) // tile == tx:
            j = i + 1
            if owner[j] < 0:
                owner[j] = oi
                q.append(j)
        if x > 0 and (x - 1) // tile == tx:
            j = i - 1
            if owner[j] < 0:
                owner[j] = oi
                q.append(j)
        if y + 1 < h and (y + 1) // tile == ty:
            j = i + w
            if owner[j] < 0:
                owner[j] = oi
                q.append(j)
        if y > 0 and (y - 1) // tile == ty:
            j = i - w
            if owner[j] < 0:
                owner[j] = oi
                q.append(j)
    for i in range(n):
        if raw[i * 4 + 3] <= alpha_thresh and owner[i] >= 0:
            src = owner[i] * 4
            dst = i * 4
            raw[dst] = raw[src]
            raw[dst + 1] = raw[src + 1]
            raw[dst + 2] = raw[src + 2]
    return Image.frombytes("RGBA", (w, h), bytes(raw))

for name in ("maple", "pine"):
    raw_c = os.path.join(out_dir, f".{name}-leaf-4k.tmp.png")
    raw_t = os.path.join(out_dir, f".{name}-tilt-4k.tmp.png")
    img_c = Image.open(raw_c).convert("RGBA").resize((2048, 2048), Image.Resampling.LANCZOS)
    # Compute alpha coverage per tile for verification
    raw_bytes = img_c.tobytes()
    opaque = sum(1 for i in range(3, len(raw_bytes), 4) if raw_bytes[i] > 107)
    cov = opaque / (2048 * 2048) * 100.0
    print(f"  {name}-leaf coverage (a>0.42): {cov:.1f}%")

    if preview_dir:
        # Sky-blue backdrop preview so silhouette & gaps are easy to inspect visually!
        bg = Image.new("RGBA", (1024, 1024), (162, 194, 224, 255))
        fg = img_c.resize((1024, 1024), Image.Resampling.LANCZOS)
        comp = Image.alpha_composite(bg, fg).convert("RGB")
        comp.save(os.path.join(preview_dir, f"{name}-leaf-preview.png"))

    img_c_bled = bfs_bleed_tiles(img_c, tiles_per_side=2, alpha_thresh=108)
    tmp_c = os.path.join(out_dir, f".{name}-leaf-2k.tmp.png")
    img_c_bled.save(tmp_c, format="PNG")
    out_c = os.path.join(out_dir, f"{name}-leaf.webp")
    subprocess.run(
        ["cwebp", "-quiet", "-q", "84", "-alpha_q", "92", "-exact", "-m", "6", tmp_c, "-o", out_c],
        check=True,
    )
    os.remove(tmp_c)

    img_t = Image.open(raw_t).convert("RGB").resize((1024, 1024), Image.Resampling.LANCZOS)
    if preview_dir:
        img_t.save(os.path.join(preview_dir, f"{name}-tilt-preview.png"))
    tmp_t = os.path.join(out_dir, f".{name}-tilt-1k.tmp.png")
    img_t.save(tmp_t, format="PNG")
    out_t = os.path.join(out_dir, f"{name}-tilt.webp")
    subprocess.run(
        ["cwebp", "-quiet", "-q", "86", "-m", "6", tmp_t, "-o", out_t],
        check=True,
    )
    os.remove(tmp_t)
`;

    execFileSync('python3', ['-c', pyScript, OUT_DIR, previewDir || ''], { stdio: 'inherit' });

    for (const f of tmpFiles) {
      if (existsSync(f)) unlinkSync(f);
    }

    for (const f of ['maple-leaf.webp', 'maple-tilt.webp', 'pine-leaf.webp', 'pine-tilt.webp']) {
      const full = path.join(OUT_DIR, f);
      console.log(`  Wrote ${f}: ${(statSync(full).size / 1024).toFixed(1)} KB`);
    }
  } finally {
    if (ws) ws.close();
    proc.kill('SIGKILL');
  }
}

runBake().catch((err) => {
  console.error(err);
  process.exit(1);
});
