import type { Locale, MetroLine } from '../world/types';
import { STM_LINE_META } from '../utils/a11y';

export const STM_METRO_BLUE = '#009ee0';

export interface StmMetroLogoProps {
  size?: number;
  className?: string;
  label?: string;
}

/**
 * Official 1962 STM Montréal Métro emblem (Jacques Guillon & Associates):
 * bold white downward-pointing arrow inside a concentric white ring on STM blue (#009ee0).
 */
export function StmMetroLogo({
  size = 18,
  className = '',
  label,
}: StmMetroLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`inline-block shrink-0 select-none ${className}`}
    >
      <circle cx="16" cy="16" r="16" fill={STM_METRO_BLUE} />
      <circle
        cx="16"
        cy="16"
        r="11.8"
        stroke="#ffffff"
        strokeWidth="2.5"
      />
      <path
        d="M16 7.8V22.4"
        stroke="#ffffff"
        strokeWidth="2.7"
        strokeLinecap="butt"
      />
      <path
        d="M10.2 16.6L16 22.4L21.8 16.6"
        stroke="#ffffff"
        strokeWidth="2.7"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
    </svg>
  );
}

/**
 * Canvas2D vector renderer for the official 1962 STM Montréal Métro symbol
 * (bold white downward-pointing arrow inside a white ring on STM blue #009ee0),
 * shared by MapModal and Minimap for crisp DPR-scaled map pins.
 */
export function drawStmMetroCanvasIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  outerHaloColor?: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);

  if (outerHaloColor) {
    ctx.beginPath();
    ctx.arc(0, 0, radius + Math.max(1.1, radius * 0.24), 0, Math.PI * 2);
    ctx.strokeStyle = outerHaloColor;
    ctx.lineWidth = Math.max(1.1, radius * 0.22);
    ctx.stroke();
  }

  // Official STM blue (#009ee0) circular badge
  ctx.fillStyle = STM_METRO_BLUE;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();

  // Concentric crisp white inner ring
  const ringR = radius * 0.74;
  const strokeW = Math.max(0.95, radius * 0.16);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = strokeW;
  ctx.beginPath();
  ctx.arc(0, 0, ringR, 0, Math.PI * 2);
  ctx.stroke();

  // Bold white downward-pointing arrow inside the white ring
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.0, radius * 0.17);
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.50);
  ctx.lineTo(0, radius * 0.38);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(-radius * 0.36, radius * 0.04);
  ctx.lineTo(0, radius * 0.40);
  ctx.lineTo(radius * 0.36, radius * 0.04);
  ctx.stroke();

  ctx.restore();
}

export interface StmLineBadgeProps {
  line: MetroLine;
  locale?: Locale;
  size?: 'sm' | 'md';
  showMetroLogo?: boolean;
  className?: string;
}

/**
 * Colorblind-safe STM Metro line badge rendering the official Montreal line
 * number (1 Green, 2 Orange, 4 Yellow, 5 Blue) with distinct shapes,
 * bilingual accessible labels, and optional 1962 STM Montréal Métro emblem.
 */
export function StmLineBadge({
  line,
  locale = 'en',
  size = 'sm',
  showMetroLogo = false,
  className = '',
}: StmLineBadgeProps) {
  const meta = STM_LINE_META[line];
  const label = locale === 'fr' ? meta.labelFr : meta.labelEn;
  const dimClass = size === 'md' ? 'h-6 min-w-[24px] text-[11px]' : 'h-[18px] min-w-[18px] text-[10px]';
  const logoPx = size === 'md' ? 20 : 16;

  const badgeNode =
    meta.shape === 'diamond' ? (
      <span
        role="img"
        aria-label={label}
        title={label}
        className={`relative inline-flex shrink-0 items-center justify-center font-bold leading-none select-none ${
          size === 'md' ? 'h-6 w-6' : 'h-[18px] w-[18px]'
        } ${showMetroLogo ? '' : className}`}
        style={{ color: meta.textColor }}
      >
        <span
          aria-hidden="true"
          className={`absolute rotate-45 rounded-[2px] shadow-xs ${
            size === 'md' ? 'h-[18px] w-[18px]' : 'h-[13px] w-[13px]'
          }`}
          style={{ backgroundColor: meta.color }}
        />
        <span
          aria-hidden="true"
          className={`relative z-10 ${size === 'md' ? 'text-[11px]' : 'text-[10px]'}`}
        >
          {meta.num}
        </span>
      </span>
    ) : (
      <span
        role="img"
        aria-label={label}
        title={label}
        className={`inline-flex shrink-0 items-center justify-center font-bold leading-none shadow-xs select-none ${dimClass} ${
          meta.shape === 'circle'
            ? 'rounded-full'
            : meta.shape === 'square'
              ? 'rounded-[4px]'
              : 'rounded-full px-1.5'
        } ${showMetroLogo ? '' : className}`}
        style={{
          backgroundColor: meta.color,
          color: meta.textColor,
        }}
      >
        <span aria-hidden="true">{meta.num}</span>
      </span>
    );

  if (!showMetroLogo) return badgeNode;

  return (
    <span className={`inline-flex shrink-0 items-center gap-1 ${className}`}>
      <StmMetroLogo size={logoPx} />
      {badgeNode}
    </span>
  );
}
