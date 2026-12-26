import * as THREE from 'three';
import type { BikeViewMode, Locale } from '../types';
import { computeBaseFov } from './CameraRig';

export type PostcardAspectPreset = 'native' | '16:9' | '4:5';

export interface CapturePostcardOptions {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  locale: Locale;
  neighborhoodLabel: string;
  streetName: string;
  speedKmh: number;
  weatherLabel: string;
  aspectPreset?: PostcardAspectPreset;
  /** Optional active view mode to format right telemetry (altitude for drone/orbit, weather for stroll). */
  viewMode?: BikeViewMode;
  /** Optional camera altitude in meters above ground (used in drone/orbit telemetry). */
  altitudeM?: number;
  /** Optional pose stabilizer invoked before synchronous render; must return a restore callback. */
  prepareStabilizedPose?: (targetAspect: number) => () => void;
}

export interface CapturedPostcard {
  blob: Blob | null;
  dataUrl: string;
  filename: string;
  width: number;
  height: number;
  aspectPreset: PostcardAspectPreset;
}

export interface PostcardCaptionLayout {
  stacked: boolean;
  pad: number;
  scrimHeight: number;
  titleSize: number;
  subSize: number;
  titleText: string;
  placeText: string;
  telemetryText: string;
  titleY: number;
  placeY: number;
  telemetryY: number;
}

const ASPECT_PRESET_SIZES: Record<Exclude<PostcardAspectPreset, 'native'>, readonly [number, number]> = {
  '16:9': [1600, 900],
  '4:5': [1080, 1350],
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Generates a clean ASCII URL-safe slug from a neighborhood label (strips diacritics, punctuation).
 */
export function slugifyPostcardLabel(label: string): string {
  const cleaned = label
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return cleaned.length > 0 ? cleaned : 'montreal';
}

/**
 * Produces the canonical postcard download filename (`montreal-bixi-{slug}.png`).
 */
export function buildPostcardFilename(neighborhoodLabel: string): string {
  return `montreal-bixi-${slugifyPostcardLabel(neighborhoodLabel)}.png`;
}

/**
 * Deterministically truncates `text` with a trailing ellipsis (`…`) so `measure(result) <= maxWidth`.
 */
export function fitTextWithEllipsis(
  measure: (text: string) => number,
  text: string,
  maxWidth: number,
): string {
  const trimmed = text.trim();
  if (!trimmed || maxWidth <= 0) return '';
  if (measure(trimmed) <= maxWidth) return trimmed;

  const ellipsis = '…';
  if (measure(ellipsis) > maxWidth) return '';

  let lo = 0;
  let hi = trimmed.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    const candidate = trimmed.slice(0, mid).trimEnd() + ellipsis;
    if (measure(candidate) <= maxWidth) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }

  return lo > 0 ? trimmed.slice(0, lo).trimEnd() + ellipsis : ellipsis;
}

/**
 * Formats the right-hand telemetry string for the active view mode & weather.
 */
export function formatPostcardTelemetry(opts: {
  speedKmh: number;
  weatherLabel: string;
  viewMode?: BikeViewMode;
  altitudeM?: number;
}): string {
  const weather = opts.weatherLabel.trim();
  if (opts.viewMode === 'stroll') {
    return weather;
  }
  if ((opts.viewMode === 'drone' || opts.viewMode === 'orbit') && Number.isFinite(opts.altitudeM)) {
    const alt = `${Math.max(0, Math.round(opts.altitudeM as number))} m`;
    return weather ? `${alt} · ${weather}` : alt;
  }
  const speed = `${Math.max(0, Math.round(Number.isFinite(opts.speedKmh) ? opts.speedKmh : 0))} km/h`;
  return weather ? `${speed} · ${weather}` : speed;
}

/**
 * Computes collision-free two-row or single-row Apple postcard caption layout for any canvas size
 * (down to 390px narrow mobile screens) using exact text measurements.
 */
export function computePostcardCaptionLayout(params: {
  width: number;
  height: number;
  locale: Locale;
  neighborhoodLabel: string;
  streetName: string;
  telemetryRaw: string;
  measureTitle: (text: string, sizePx: number) => number;
  measureSub: (text: string, sizePx: number) => number;
}): PostcardCaptionLayout {
  const { width: w, height: h, locale, measureTitle, measureSub } = params;
  const minDim = Math.min(w, h);
  const pad = clamp(Math.round(minDim * 0.04), 14, 48);
  const scrimHeight = Math.round(h * 0.24);
  const titleSize = clamp(Math.round(minDim * 0.032), 18, 44);
  const subSize = clamp(Math.round(titleSize * 0.66), 13, 28);
  const gap = Math.max(14, Math.round(w * 0.03));
  const rowGap = Math.max(5, Math.round(subSize * 0.38));

  const titleRaw = locale === 'fr' ? 'Montréal en 3D' : 'Montréal in 3D';
  const hood = params.neighborhoodLabel.trim();
  const street = params.streetName.trim();
  const placeRaw = hood && street ? `${hood} · ${street}` : hood || street || 'Montréal';
  const telemetryRaw = params.telemetryRaw.trim();

  const innerW = Math.max(40, w - pad * 2);
  const measureSubAt = (t: string) => measureSub(t, subSize);
  const measureTitleAt = (t: string) => measureTitle(t, titleSize);

  const rawTelemetryW = telemetryRaw ? measureSubAt(telemetryRaw) : 0;
  const rawPlaceW = measureSubAt(placeRaw);

  // Use single bottom row when both place and telemetry fit comfortably without cramped truncation;
  // otherwise stack telemetry onto the title row so narrow 390px canvases give place full width!
  const availableLeftBottom = innerW - (telemetryRaw ? rawTelemetryW + gap : 0);
  const canShareBottomRow =
    !telemetryRaw ||
    (availableLeftBottom >= innerW * 0.44 &&
      availableLeftBottom >= Math.min(rawPlaceW, 180) &&
      rawTelemetryW <= innerW * 0.46);

  const placeY = h - pad;
  const titleY = h - pad - subSize - rowGap;

  if (canShareBottomRow) {
    const titleText = fitTextWithEllipsis(measureTitleAt, titleRaw, innerW);
    const telemetryText = telemetryRaw
      ? fitTextWithEllipsis(measureSubAt, telemetryRaw, Math.max(40, innerW * 0.46))
      : '';
    const actualTelemetryW = telemetryText ? measureSubAt(telemetryText) : 0;
    const maxPlaceW = Math.max(40, innerW - (telemetryText ? actualTelemetryW + gap : 0));
    const placeText = fitTextWithEllipsis(measureSubAt, placeRaw, maxPlaceW);
    return {
      stacked: false,
      pad,
      scrimHeight,
      titleSize,
      subSize,
      titleText,
      placeText,
      telemetryText,
      titleY,
      placeY,
      telemetryY: placeY,
    };
  }

  // Stacked narrow-canvas layout: Row 1 = Title (left) + Telemetry (right); Row 2 = full-width Place!
  const rawTitleW = measureTitleAt(titleRaw);
  const maxTitleW = Math.max(40, Math.min(rawTitleW, innerW * 0.56));
  const titleText = fitTextWithEllipsis(measureTitleAt, titleRaw, maxTitleW);
  const actualTitleW = measureTitleAt(titleText);
  const maxTelemetryW = Math.max(30, innerW - actualTitleW - gap);
  const telemetryText = telemetryRaw ? fitTextWithEllipsis(measureSubAt, telemetryRaw, maxTelemetryW) : '';
  const placeText = fitTextWithEllipsis(measureSubAt, placeRaw, innerW);

  return {
    stacked: true,
    pad,
    scrimHeight,
    titleSize,
    subSize,
    titleText,
    placeText,
    telemetryText,
    titleY,
    placeY,
    telemetryY: titleY,
  };
}

/**
 * Renders one clean, stabilized synchronous WebGL frame, composites an Apple cinematic
 * WCAG-compliant bottom gradient scrim and zero-overlap SF Pro captions, and returns
 * PNG Blob + dataUrl + clean slugged filename (`montreal-bixi-{slug}.png`).
 */
export async function capturePostcard(
  opts: CapturePostcardOptions,
): Promise<CapturedPostcard | null> {
  const { renderer, scene, camera } = opts;
  const aspectPreset: PostcardAspectPreset = opts.aspectPreset ?? 'native';
  const srcCanvas = renderer.domElement;
  if (!srcCanvas) return null;

  const prevSize = new THREE.Vector2();
  renderer.getSize(prevSize);
  const prevPixelRatio = renderer.getPixelRatio();
  const prevAspect = camera.aspect;
  const prevFov = camera.fov;

  let outWidth = srcCanvas.width;
  let outHeight = srcCanvas.height;
  let didResize = false;
  let restorePose: (() => void) | undefined;
  let liveViewportRestored = false;

  const restoreLiveViewport = () => {
    if (liveViewportRestored) return;
    liveViewportRestored = true;

    const hadRestorePose = Boolean(restorePose);
    if (restorePose) {
      restorePose();
      restorePose = undefined;
    }
    camera.aspect = prevAspect;
    camera.fov = prevFov;
    camera.updateProjectionMatrix();

    if (didResize) {
      renderer.setPixelRatio(prevPixelRatio);
      renderer.setSize(prevSize.x, prevSize.y, false);
    }
    if (didResize || hadRestorePose) {
      // Restore live framebuffer synchronously so viewport never flickers or stays distorted
      renderer.render(scene, camera);
    }
  };

  try {
    if (aspectPreset !== 'native') {
      const [presetW, presetH] = ASPECT_PRESET_SIZES[aspectPreset];
      outWidth = presetW;
      outHeight = presetH;
      const targetAspect = presetW / presetH;
      renderer.setPixelRatio(1);
      // updateStyle=false prevents layout reflow or visual flicker in the live DOM viewport
      renderer.setSize(presetW, presetH, false);
      camera.aspect = targetAspect;
      camera.fov = computeBaseFov(targetAspect);
      camera.updateProjectionMatrix();
      didResize = true;
    }

    if (outWidth < 10 || outHeight < 10) {
      return null;
    }

    const activeAspect = outWidth / outHeight;
    if (opts.prepareStabilizedPose) {
      restorePose = opts.prepareStabilizedPose(activeAspect);
    }

    // Synchronous fresh render right before reading the drawing buffer
    renderer.render(scene, camera);

    const out = document.createElement('canvas');
    out.width = outWidth;
    out.height = outHeight;
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    ctx.drawImage(srcCanvas, 0, 0, outWidth, outHeight);

    // Synchronously restore live renderer size, pixelRatio & camera BEFORE async PNG encoding!
    restoreLiveViewport();

    // Apple cinematic bottom gradient scrim (WCAG AA legibility over snow & bright skies)
    const telemetryRaw = formatPostcardTelemetry({
      speedKmh: opts.speedKmh,
      weatherLabel: opts.weatherLabel,
      viewMode: opts.viewMode,
      altitudeM: opts.altitudeM,
    });

    const titleFontFor = (sizePx: number) =>
      `600 ${sizePx}px -apple-system, BlinkMacSystemFont, "SF Pro Display", "Segoe UI", sans-serif`;
    const subFontFor = (sizePx: number) =>
      `500 ${sizePx}px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", sans-serif`;

    const layout = computePostcardCaptionLayout({
      width: outWidth,
      height: outHeight,
      locale: opts.locale,
      neighborhoodLabel: opts.neighborhoodLabel,
      streetName: opts.streetName,
      telemetryRaw,
      measureTitle: (text, sizePx) => {
        ctx.font = titleFontFor(sizePx);
        return ctx.measureText(text).width;
      },
      measureSub: (text, sizePx) => {
        ctx.font = subFontFor(sizePx);
        return ctx.measureText(text).width;
      },
    });

    const grad = ctx.createLinearGradient(0, outHeight - layout.scrimHeight, 0, outHeight);
    grad.addColorStop(0, 'rgba(15, 23, 42, 0)');
    grad.addColorStop(0.55, 'rgba(15, 23, 42, 0.42)');
    grad.addColorStop(1, 'rgba(15, 23, 42, 0.82)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, outHeight - layout.scrimHeight, outWidth, layout.scrimHeight);

    ctx.save();
    ctx.textBaseline = 'bottom';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 6;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 1;

    // Title (left)
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255, 255, 255, 0.98)';
    ctx.font = titleFontFor(layout.titleSize);
    ctx.fillText(layout.titleText, layout.pad, layout.titleY);

    // Place line (bottom left, guaranteed non-overlapping!)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.font = subFontFor(layout.subSize);
    ctx.fillText(layout.placeText, layout.pad, layout.placeY);

    // Telemetry (right, cleanly separated or stacked on narrow viewports)
    if (layout.telemetryText) {
      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.font = subFontFor(layout.subSize);
      ctx.fillText(layout.telemetryText, outWidth - layout.pad, layout.telemetryY);
    }
    ctx.restore();

    const blob =
      typeof out.toBlob === 'function'
        ? await new Promise<Blob | null>((resolve) => {
            try {
              out.toBlob((result) => resolve(result), 'image/png');
            } catch {
              resolve(null);
            }
          })
        : null;

    const dataUrl = out.toDataURL('image/png');
    const filename = buildPostcardFilename(opts.neighborhoodLabel);

    return {
      blob,
      dataUrl,
      filename,
      width: outWidth,
      height: outHeight,
      aspectPreset,
    };
  } finally {
    restoreLiveViewport();
  }
}
