import type { Locale, MetroLine } from '../world/types';
import { STM_LINE_META } from '../utils/a11y';

export interface StmLineBadgeProps {
  line: MetroLine;
  locale?: Locale;
  size?: 'sm' | 'md';
  className?: string;
}

/**
 * Colorblind-safe STM Metro line badge rendering the official Montreal line
 * number (1 Green, 2 Orange, 4 Yellow, 5 Blue) with distinct shapes and
 * bilingual accessible labels.
 */
export function StmLineBadge({
  line,
  locale = 'en',
  size = 'sm',
  className = '',
}: StmLineBadgeProps) {
  const meta = STM_LINE_META[line];
  const label = locale === 'fr' ? meta.labelFr : meta.labelEn;
  const dimClass = size === 'md' ? 'h-6 min-w-[24px] text-[11px]' : 'h-[18px] min-w-[18px] text-[10px]';

  if (meta.shape === 'diamond') {
    const boxSize = size === 'md' ? 'h-6 w-6' : 'h-[18px] w-[18px]';
    const innerSize = size === 'md' ? 'h-[18px] w-[18px]' : 'h-[13px] w-[13px]';
    return (
      <span
        role="img"
        aria-label={label}
        title={label}
        className={`relative inline-flex shrink-0 items-center justify-center font-bold leading-none select-none ${boxSize} ${className}`}
        style={{ color: meta.textColor }}
      >
        <span
          aria-hidden="true"
          className={`absolute rotate-45 rounded-[2px] shadow-xs ${innerSize}`}
          style={{ backgroundColor: meta.color }}
        />
        <span aria-hidden="true" className={`relative z-10 ${size === 'md' ? 'text-[11px]' : 'text-[10px]'}`}>
          {meta.num}
        </span>
      </span>
    );
  }

  const shapeClass =
    meta.shape === 'circle'
      ? 'rounded-full'
      : meta.shape === 'square'
        ? 'rounded-[4px]'
        : 'rounded-full px-1.5';

  return (
    <span
      role="img"
      aria-label={label}
      title={label}
      className={`inline-flex shrink-0 items-center justify-center font-bold leading-none shadow-xs select-none ${dimClass} ${shapeClass} ${className}`}
      style={{
        backgroundColor: meta.color,
        color: meta.textColor,
      }}
    >
      <span aria-hidden="true">{meta.num}</span>
    </span>
  );
}
