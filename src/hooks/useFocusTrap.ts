import { type RefObject, useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/**
 * Returns visible, interactive focusable elements inside a dialog container.
 */
export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const candidates = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return candidates.filter((el) => {
    if (el.hasAttribute('disabled') || el.getAttribute('aria-hidden') === 'true') {
      return false;
    }
    if (el.closest('[inert], [aria-hidden="true"]')) {
      return false;
    }
    return el.offsetParent !== null || el === document.activeElement;
  });
}

/**
 * Computes the wrapped next focus index for Tab / Shift+Tab navigation.
 */
export function getNextFocusIndex(
  currentIndex: number,
  count: number,
  shiftKey: boolean,
): number {
  if (count <= 0) return -1;
  if (currentIndex < 0 || currentIndex >= count) {
    return shiftKey ? count - 1 : 0;
  }
  return shiftKey ? (currentIndex - 1 + count) % count : (currentIndex + 1) % count;
}

/**
 * Traps Tab/Shift+Tab focus inside a modal container, handles Escape even when
 * an input inside the dialog is focused, and restores focus on close.
 */
export function useFocusTrap(
  containerRef: RefObject<HTMLElement | null>,
  active: boolean,
  onEscape?: () => void,
  initialFocusRef?: RefObject<HTMLElement | null>,
  returnFocusToRef?: RefObject<HTMLElement | null>,
): void {
  const onEscapeRef = useRef(onEscape);
  onEscapeRef.current = onEscape;

  const returnFocusRefLatest = useRef(returnFocusToRef);
  returnFocusRefLatest.current = returnFocusToRef;

  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!active) return;
    const container = containerRef.current;
    if (!container) return;

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (!container.hasAttribute('tabindex')) {
      container.setAttribute('tabindex', '-1');
    }

    const rafId = window.requestAnimationFrame(() => {
      const initial = initialFocusRef?.current;
      if (initial && initial.isConnected && container.contains(initial)) {
        initial.focus({ preventScroll: true });
        return;
      }
      const focusables = getFocusableElements(container);
      const target = focusables[0] ?? container;
      target.focus({ preventScroll: true });
    });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onEscapeRef.current?.();
        return;
      }

      if (e.key !== 'Tab') return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }

      const activeEl = document.activeElement as HTMLElement | null;
      const currentIndex = activeEl ? focusables.indexOf(activeEl) : -1;

      if (currentIndex === -1) {
        e.preventDefault();
        const fallback = e.shiftKey ? focusables[focusables.length - 1] : focusables[0];
        fallback.focus({ preventScroll: true });
        return;
      }

      const isAtBoundary =
        (e.shiftKey && currentIndex === 0) ||
        (!e.shiftKey && currentIndex === focusables.length - 1);

      if (isAtBoundary) {
        e.preventDefault();
        const nextIdx = getNextFocusIndex(currentIndex, focusables.length, e.shiftKey);
        focusables[nextIdx]?.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown, true);
      const returnTarget = returnFocusRefLatest.current?.current ?? previousFocusRef.current;
      previousFocusRef.current = null;
      if (returnTarget && returnTarget.isConnected) {
        if (returnTarget.closest('[inert]')) {
          window.requestAnimationFrame(() => {
            if (returnTarget.isConnected && !returnTarget.closest('[inert]')) {
              returnTarget.focus({ preventScroll: true });
            }
          });
        } else {
          returnTarget.focus({ preventScroll: true });
        }
      }
    };
  }, [active, containerRef, initialFocusRef]);
}
