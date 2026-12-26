import { useEffect, useRef, useState } from 'react';
import type { LiveBixiDock, Locale, MetroEntrance, WaypointTarget } from '../world/types';
import type { RoadSegmentIndex } from '../world/chunkBuilder';
import { normalizeAngleRad } from '../world/neighborhoods';

export interface MinimapProps {
  riderX: number;
  riderZ: number;
  headingRad: number;
  roads: RoadSegmentIndex[];
  bixiDocks: LiveBixiDock[];
  metroEntrances: MetroEntrance[];
  isDark: boolean;
  onClick: () => void;
  sizePx?: number;
  waypoint?: WaypointTarget | null;
  locale?: Locale;
}

const LINE_COLOR: Record<string, string> = {
  green: '#009e49',
  orange: '#f08122',
  yellow: '#eab308',
  blue: '#0088d6',
};

export function Minimap({
  riderX,
  riderZ,
  headingRad,
  roads,
  bixiDocks,
  metroEntrances,
  isDark,
  onClick,
  sizePx,
  waypoint,
  locale = 'en',
}: MinimapProps) {
  const wrapRef = useRef<HTMLSpanElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const coneCacheRef = useRef<{
    size: number;
    grad: CanvasGradient | null;
  }>({ size: 0, grad: null });

  const [measuredSize, setMeasuredSize] = useState<number>(sizePx ?? 104);

  useEffect(() => {
    if (sizePx !== undefined) {
      setMeasuredSize(sizePx);
      return;
    }
    const el = wrapRef.current;
    if (!el) return;

    const update = () => {
      const next = Math.round(el.clientWidth);
      if (next > 0) setMeasuredSize((prev) => (prev === next ? prev : next));
    };
    update();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sizePx]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);

    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const size = Math.max(48, measuredSize);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetPx = Math.round(size * dpr);
      if (canvas.width !== targetPx || canvas.height !== targetPx) {
        canvas.width = targetPx;
        canvas.height = targetPx;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cx = size * 0.5;
      const cy = size * 0.5;
      const k = Math.max(0.75, size / 104);
      const scale = 0.135 * (size / 104);
      const cullR = (size * 0.5) / scale + 24;

      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, cx - 1, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = isDark ? '#1c222d' : '#f4f3ef';
      ctx.fillRect(0, 0, size, size);

      ctx.translate(cx, cy);
      ctx.rotate(-headingRad);

      // 1-pass 3-bucket Path2D batching with exact segment AABB culling
      const localPath = new Path2D();
      const arterialPath = new Path2D();
      const revPath = new Path2D();
      const minXBound = riderX - cullR;
      const maxXBound = riderX + cullR;
      const minZBound = riderZ - cullR;
      const maxZBound = riderZ + cullR;

      for (let i = 0; i < roads.length; i++) {
        const r = roads[i];
        const rMinX = r.x1 < r.x2 ? r.x1 : r.x2;
        const rMaxX = r.x1 > r.x2 ? r.x1 : r.x2;
        if (rMaxX < minXBound || rMinX > maxXBound) continue;
        const rMinZ = r.z1 < r.z2 ? r.z1 : r.z2;
        const rMaxZ = r.z1 > r.z2 ? r.z1 : r.z2;
        if (rMaxZ < minZBound || rMinZ > maxZBound) continue;

        const sx1 = (r.x1 - riderX) * scale;
        const sy1 = (r.z1 - riderZ) * scale;
        const sx2 = (r.x2 - riderX) * scale;
        const sy2 = (r.z2 - riderZ) * scale;

        const bucket = r.kind >= 4 ? revPath : r.kind <= 1 ? arterialPath : localPath;
        bucket.moveTo(sx1, sy1);
        bucket.lineTo(sx2, sy2);
      }

      // Deterministic Z-order: Local streets -> Arterials (kind <= 1) -> REV bike lanes (kind >= 4)
      ctx.lineCap = 'round';
      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.28)' : 'rgba(148, 156, 168, 0.42)';
      ctx.lineWidth = 1.0 * k;
      ctx.stroke(localPath);

      ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.52)' : 'rgba(120, 128, 142, 0.68)';
      ctx.lineWidth = 2.0 * k;
      ctx.stroke(arterialPath);

      ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.85)' : 'rgba(16, 152, 114, 0.82)';
      ctx.lineWidth = 1.8 * k;
      ctx.stroke(revPath);

      // BIXI docks: distinct cyan (#06b6d4) e-bike vs crimson (#d92d38) classic (no #0071e3 collision)
      const dockLimit = cullR + 10;
      for (let i = 0; i < bixiDocks.length; i++) {
        const d = bixiDocks[i];
        const dx = d.x - riderX;
        const dz = d.z - riderZ;
        if (Math.abs(dx) > dockLimit || Math.abs(dz) > dockLimit) continue;
        const px = dx * scale;
        const py = dz * scale;
        if (d.ebikesAvailable > 0) {
          ctx.fillStyle = '#06b6d4';
          ctx.beginPath();
          ctx.arc(px, py, 2.3 * k, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = '#d92d38';
          ctx.beginPath();
          ctx.arc(px, py, 2.0 * k, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // STM Metro entrances
      for (let i = 0; i < metroEntrances.length; i++) {
        const m = metroEntrances[i];
        const dx = m.x - riderX;
        const dz = m.z - riderZ;
        if (Math.abs(dx) > dockLimit || Math.abs(dz) > dockLimit) continue;
        const px = dx * scale;
        const py = dz * scale;
        ctx.fillStyle = LINE_COLOR[m.lines[0]] ?? '#0088d6';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2 * k;
        ctx.beginPath();
        ctx.arc(px, py, (m.isTransfer ? 3.8 : 3.3) * k, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (m.isTransfer && m.lines.length > 1) {
          ctx.strokeStyle = LINE_COLOR[m.lines[1]] ?? '#ffffff';
          ctx.lineWidth = 1.0 * k;
          ctx.beginPath();
          ctx.arc(px, py, 5.0 * k, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      ctx.restore();

      // Stationary view-cone gradient (cached on size) + rider blue anchor
      ctx.save();
      ctx.translate(cx, cy);
      let coneGrad = coneCacheRef.current.grad;
      if (coneCacheRef.current.size !== size || !coneGrad) {
        coneGrad = ctx.createRadialGradient(0, -4 * k, 1, 0, -10 * k, 17 * k);
        coneGrad.addColorStop(0, 'rgba(0, 113, 227, 0.36)');
        coneGrad.addColorStop(1, 'rgba(0, 113, 227, 0)');
        coneCacheRef.current = { size, grad: coneGrad };
      }
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 17 * k, -Math.PI * 0.72, -Math.PI * 0.28);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#0071e3';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      ctx.arc(0, 0, 4.5 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      // Golden wayfinder perimeter pip (or in-range beacon)
      if (waypoint) {
        const dx = waypoint.x - riderX;
        const dz = waypoint.z - riderZ;
        const bearingRad = Math.atan2(dx, -dz);
        const relBearing = normalizeAngleRad(bearingRad - headingRad);
        const distPx = Math.hypot(dx, dz) * scale;
        const rimR = cx - 7 * k;
        const clamped = distPx > rimR;
        const drawR = clamped ? rimR : distPx;
        const wx = cx + Math.sin(relBearing) * drawR;
        const wy = cy - Math.cos(relBearing) * drawR;

        ctx.save();
        if (!clamped) {
          ctx.setLineDash([2.5 * k, 2.5 * k]);
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
          ctx.lineWidth = 1.4 * k;
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(wx, wy);
          ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.fillStyle = '#f59e0b';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5 * k;
        ctx.beginPath();
        ctx.arc(wx, wy, (clamped ? 4.0 : 3.5) * k, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Rotating 'N' North bezel pip (post-restore, crisp upright glyph)
      const rNorth = cx - 7.5 * k;
      const nx = cx - Math.sin(headingRad) * rNorth;
      const ny = cy - Math.cos(headingRad) * rNorth;
      ctx.save();
      ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.85)' : 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(nx, ny, 5.2 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.font = `700 ${Math.round(7.5 * k)}px -apple-system, BlinkMacSystemFont, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#ef4444';
      ctx.fillText('N', nx, ny + 0.4);
      ctx.restore();
    });

    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [riderX, riderZ, headingRad, roads, bixiDocks, metroEntrances, isDark, measuredSize, waypoint]);

  const ariaLabel =
    locale === 'fr' ? 'Ouvrir la carte de Montréal' : 'Open Montreal map';

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      style={sizePx ? { width: sizePx, height: sizePx } : undefined}
      className={`apple-btn group relative h-[72px] w-[72px] shrink-0 cursor-pointer rounded-full transition-transform duration-150 group-hover:scale-[1.03] hover:scale-[1.03] sm:h-[104px] sm:w-[104px] ${
        isDark ? 'apple-glass-dark' : 'apple-glass'
      }`}
    >
      <span
        ref={wrapRef}
        className="block h-full w-full overflow-hidden rounded-full"
      >
        <canvas ref={canvasRef} className="block h-full w-full rounded-full" />
      </span>
    </button>
  );
}
