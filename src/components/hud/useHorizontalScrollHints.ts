import { useCallback, useEffect, useRef, useState } from 'react';

export interface HorizontalScrollHints {
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  canScrollLeft: boolean;
  canScrollRight: boolean;
  maskImage: string;
  nudge: (direction: -1 | 1) => void;
}

/**
 * Tracks horizontal scroll overflow for pill rails (`TopBar` mobile places strip
 * and `DesktopDock` places nav), builds a dynamic edge fade mask that ONLY fades
 * sides with hidden overflow, and keeps the active spot centered inside the rail
 * without ever scrolling ancestor containers.
 */
export function useHorizontalScrollHints(
  activeKey: string | null,
  fadePx = 24,
): HorizontalScrollHints {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const hasCenteredOnceRef = useRef(false);
  const [edges, setEdges] = useState({ left: false, right: false });

  const updateEdges = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 2) {
      setEdges((prev) => (prev.left || prev.right ? { left: false, right: false } : prev));
      return;
    }
    const left = el.scrollLeft > 2;
    const right = el.scrollLeft < maxScroll - 2;
    setEdges((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    updateEdges();
    const rafId = window.requestAnimationFrame(updateEdges);
    el.addEventListener('scroll', updateEdges, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(updateEdges);
      ro.observe(el);
    }
    window.addEventListener('resize', updateEdges, { passive: true });

    return () => {
      window.cancelAnimationFrame(rafId);
      el.removeEventListener('scroll', updateEdges);
      ro?.disconnect();
      window.removeEventListener('resize', updateEdges);
    };
  }, [updateEdges]);

  // Keep the active spot smoothly centered inside the horizontal strip
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || !activeKey) return;
    const activeBtn = el.querySelector<HTMLElement>(`[data-spot-id="${CSS.escape(activeKey)}"]`);
    if (!activeBtn) return;

    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (maxScroll <= 2) {
      updateEdges();
      return;
    }

    const targetLeft = Math.min(
      maxScroll,
      Math.max(0, activeBtn.offsetLeft + activeBtn.offsetWidth / 2 - el.clientWidth / 2),
    );
    const behavior: ScrollBehavior = hasCenteredOnceRef.current ? 'smooth' : 'auto';
    hasCenteredOnceRef.current = true;
    el.scrollTo({ left: targetLeft, behavior });
    const rafId = window.requestAnimationFrame(updateEdges);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeKey, updateEdges]);

  const nudge = useCallback((direction: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const step = Math.max(120, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  }, []);

  let maskImage = 'none';
  if (edges.left && edges.right) {
    maskImage = `linear-gradient(to right, transparent, #000 ${fadePx}px, #000 calc(100% - ${fadePx}px), transparent)`;
  } else if (edges.right) {
    maskImage = `linear-gradient(to right, #000 calc(100% - ${fadePx}px), transparent)`;
  } else if (edges.left) {
    maskImage = `linear-gradient(to right, transparent, #000 ${fadePx}px)`;
  }

  return {
    scrollerRef,
    canScrollLeft: edges.left,
    canScrollRight: edges.right,
    maskImage,
    nudge,
  };
}
