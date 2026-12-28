import { useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BookOpen,
  Compass,
  MapPin,
  Navigation,
  Route,
  X,
} from 'lucide-react';
import { GUIDEBOOK_CHAPTERS } from '../world/data/guidebookData';
import type {
  GuidebookChapter,
  GuidebookChapterId,
  GuidebookEntry,
  Locale,
} from '../world/types';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { useViewportProfile } from '../hooks/useViewportProfile';
import { formatDistanceM } from './hud/types';

/** Default 5-chapter bilingual Montréal Guidebook catalog from `src/world/data/guidebookData.ts`. */
export const DEFAULT_GUIDEBOOK_CHAPTERS: readonly GuidebookChapter[] = GUIDEBOOK_CHAPTERS;

export interface GuidebookModalProps {
  open: boolean;
  locale: Locale;
  isDark: boolean;
  riderX: number;
  riderZ: number;
  chapters?: readonly GuidebookChapter[];
  isAutoTourActive?: boolean;
  onVisitEntry: (entry: GuidebookEntry) => void;
  onAutoRideEntry: (entry: GuidebookEntry) => void;
  onToggleAutoTour?: () => void;
  onClose: () => void;
}

/**
 * Apple-frosted bilingual Montréal Guidebook ("Book") modal (`G` shortcut).
 * 5 curated chapters with instant Visit teleport and street-by-street Auto-Ride actions.
 */
export function GuidebookModal({
  open,
  locale,
  isDark,
  riderX,
  riderZ,
  chapters = GUIDEBOOK_CHAPTERS,
  isAutoTourActive = false,
  onVisitEntry,
  onAutoRideEntry,
  onToggleAutoTour,
  onClose,
}: GuidebookModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const descId = useId();
  const viewport = useViewportProfile();

  const [activeChapterId, setActiveChapterId] = useState<GuidebookChapterId>(
    () => chapters[0]?.id ?? 'iconic-murals',
  );

  useFocusTrap(dialogRef, open, onClose, closeBtnRef);

  const activeChapterIndex = useMemo(() => {
    const idx = chapters.findIndex((ch) => ch.id === activeChapterId);
    return idx >= 0 ? idx : 0;
  }, [chapters, activeChapterId]);

  const activeChapter = chapters[activeChapterIndex];

  if (!open || typeof document === 'undefined' || !activeChapter) return null;

  const isFr = locale === 'fr';
  const isPhoneLandscape = viewport.screenClass === 'phone-landscape';
  const mutedCls = isDark ? 'text-slate-300' : 'text-[#52525b]';
  const subtleCardCls = isDark
    ? 'border-white/10 bg-white/[0.05]'
    : 'border-black/8 bg-white/65';
  const focusCls = isDark
    ? 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60a5fa]'
    : 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0071e3]';
  const activeChapterNum =
    activeChapter.number ?? String(activeChapterIndex + 1).padStart(2, '0');

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 backdrop-blur-sm sm:items-center"
      style={{
        paddingTop: 'max(8px, env(safe-area-inset-top))',
        paddingBottom: 'max(8px, env(safe-area-inset-bottom))',
        paddingLeft: 'max(8px, env(safe-area-inset-left))',
        paddingRight: 'max(8px, env(safe-area-inset-right))',
      }}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        className={`apple-modal flex max-h-[calc(100dvh-16px-env(safe-area-inset-top)-env(safe-area-inset-bottom))] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] outline-none ${
          isPhoneLandscape ? 'p-3' : 'p-4 sm:p-6'
        } ${isDark ? 'apple-glass-dark' : 'apple-glass'}`}
      >
        {/* Header */}
        <div className={`flex items-start justify-between gap-3 ${isPhoneLandscape ? 'mb-2' : 'mb-4'}`}>
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              aria-hidden="true"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${
                isDark ? 'bg-[#0071e3]/25 text-[#60a5fa]' : 'bg-[#0071e3]/12 text-[#0071e3]'
              }`}
            >
              <BookOpen className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <h2
                id={titleId}
                className={`truncate font-semibold tracking-[-0.02em] ${
                  isPhoneLandscape ? 'text-base' : 'text-lg sm:text-xl'
                }`}
              >
                {isFr ? 'Guide de Montréal' : 'Montréal Guidebook'}
              </h2>
              <p
                id={descId}
                className={`truncate text-xs ${isPhoneLandscape ? 'hidden sm:block' : ''} ${mutedCls}`}
              >
                {isFr
                  ? '5 chapitres choisis — téléportez-vous ou lancez une Visite auto.'
                  : '5 curated chapters — visit instantly or start an Auto-Ride route.'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {onToggleAutoTour && (
              <button
                type="button"
                onClick={() => {
                  onToggleAutoTour();
                  onClose();
                }}
                aria-pressed={isAutoTourActive}
                style={{ touchAction: 'manipulation' }}
                className={`apple-btn flex min-h-[44px] cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold ${focusCls} ${
                  isAutoTourActive
                    ? 'bg-[#0071e3] text-white'
                    : isDark
                      ? 'bg-white/12 text-white hover:bg-white/18'
                      : 'bg-black/7 text-[#1d1d1f] hover:bg-black/12'
                }`}
              >
                <Route className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span className="hidden sm:inline">
                  {isAutoTourActive
                    ? isFr
                      ? 'Arrêter la visite'
                      : 'Stop Tour'
                    : isFr
                      ? 'Visite auto de la ville'
                      : 'City Auto-Ride Tour'}
                </span>
                <span className="sm:hidden">{isFr ? 'Tour' : 'Tour'}</span>
              </button>
            )}

            <button
              ref={closeBtnRef}
              type="button"
              onClick={onClose}
              aria-label={isFr ? 'Fermer le guide' : 'Close guidebook'}
              style={{ touchAction: 'manipulation' }}
              className={`apple-btn -mr-1 flex min-h-[44px] min-w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-full ${focusCls}`}
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full ${
                  isDark ? 'bg-white/10 hover:bg-white/18' : 'bg-black/6 hover:bg-black/12'
                }`}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </span>
            </button>
          </div>
        </div>

        {/* Mobile / Tablet Chapter Tabs (horizontal scroll, >= 44px touch targets) */}
        <div
          role="tablist"
          aria-label={isFr ? 'Chapitres du guide' : 'Guidebook chapters'}
          className="thin-scroll -mx-1 mb-2.5 flex items-center gap-1 overflow-x-auto px-1 pb-0.5 md:hidden"
        >
          {chapters.map((ch, idx) => {
            const active = ch.id === activeChapter.id;
            const num = ch.number ?? String(idx + 1).padStart(2, '0');
            return (
              <button
                key={ch.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveChapterId(ch.id)}
                style={{ touchAction: 'pan-x' }}
                className={`apple-btn inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold ${focusCls} ${
                  active
                    ? 'bg-[#0071e3] text-white shadow-xs'
                    : isDark
                      ? 'bg-white/8 text-slate-200 hover:bg-white/14'
                      : 'bg-black/6 text-[#1d1d1f] hover:bg-black/10'
                }`}
              >
                <span className="font-mono text-[10px] opacity-75">{num}</span>
                <span>{isFr ? ch.titleFr : ch.titleEn}</span>
              </button>
            );
          })}
        </div>

        {/* Two-Pane Editorial Book Spread (desktop) / Single Scroll Pane (mobile) */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 md:grid-cols-12">
          {/* Desktop Left Spine: Table of Contents */}
          <nav
            aria-label={isFr ? 'Table des matières' : 'Table of contents'}
            className={`hidden flex-col gap-1 overflow-y-auto rounded-2xl border p-2 thin-scroll md:col-span-4 md:flex ${
              isDark ? 'border-white/10 bg-white/[0.03]' : 'border-black/8 bg-black/[0.025]'
            }`}
          >
            <div className={`px-2.5 pb-1 pt-1 text-[10px] font-semibold uppercase tracking-wider ${mutedCls}`}>
              {isFr ? 'Chapitres' : 'Chapters'}
            </div>
            {chapters.map((ch, idx) => {
              const active = ch.id === activeChapter.id;
              const num = ch.number ?? String(idx + 1).padStart(2, '0');
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveChapterId(ch.id)}
                  aria-current={active ? 'page' : undefined}
                  style={{ touchAction: 'manipulation' }}
                  className={`apple-btn flex min-h-[48px] w-full cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 text-left transition-colors ${focusCls} ${
                    active
                      ? 'bg-[#0071e3] text-white shadow-sm'
                      : isDark
                        ? 'text-slate-100 hover:bg-white/10'
                        : 'text-[#1d1d1f] hover:bg-black/6'
                  }`}
                >
                  <span
                    className={`mt-0.5 font-mono text-[11px] font-semibold ${
                      active ? 'text-white/80' : mutedCls
                    }`}
                  >
                    {num}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold">
                      {isFr ? ch.titleFr : ch.titleEn}
                    </span>
                    <span
                      className={`mt-0.5 block truncate text-[10.5px] ${
                        active ? 'text-white/85' : mutedCls
                      }`}
                    >
                      {ch.entries.length}{' '}
                      {isFr ? 'arrêts' : ch.entries.length === 1 ? 'stop' : 'stops'}
                    </span>
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Right Page: Active Chapter Entries */}
          <section
            aria-label={isFr ? activeChapter.titleFr : activeChapter.titleEn}
            className="thin-scroll flex min-h-0 flex-col gap-2.5 overflow-y-auto pr-0.5 md:col-span-8"
          >
            <div className="px-0.5">
              <div className="flex items-baseline gap-2">
                <span className={`font-mono text-xs font-semibold ${isDark ? 'text-[#60a5fa]' : 'text-[#0071e3]'}`}>
                  {isFr ? `Chapitre ${activeChapterNum}` : `Chapter ${activeChapterNum}`}
                </span>
                <span className={`text-[11px] ${mutedCls}`}>
                  · {activeChapter.entries.length}{' '}
                  {isFr ? 'lieux' : 'stops'}
                </span>
              </div>
              <h3 className="mt-0.5 text-base font-bold tracking-[-0.015em] sm:text-lg">
                {isFr ? activeChapter.titleFr : activeChapter.titleEn}
              </h3>
              <p className={`text-xs ${mutedCls}`}>
                {isFr ? activeChapter.subtitleFr : activeChapter.subtitleEn}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {activeChapter.entries.map((entry) => {
                const distM = Math.hypot(entry.x - riderX, entry.z - riderZ);
                const locationLabel =
                  entry.address ??
                  (isFr ? entry.neighborhoodFr : entry.neighborhoodEn);
                const secondaryMeta =
                  entry.creator ??
                  (entry.address
                    ? isFr
                      ? entry.neighborhoodFr
                      : entry.neighborhoodEn
                    : undefined);

                return (
                  <article
                    key={entry.id}
                    className={`rounded-2xl border p-3.5 transition-colors ${subtleCardCls}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h4 className="text-sm font-semibold tracking-[-0.01em]">
                            {isFr ? entry.titleFr : entry.titleEn}
                          </h4>
                          {(entry.tagEn || entry.tagFr) && (
                            <span
                              className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                isDark
                                  ? 'bg-[#0071e3]/25 text-[#93c5fd]'
                                  : 'bg-[#0071e3]/10 text-[#0071e3]'
                              }`}
                            >
                              {isFr ? (entry.tagFr ?? entry.tagEn) : (entry.tagEn ?? entry.tagFr)}
                            </span>
                          )}
                        </div>

                        <p className={`mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-medium ${mutedCls}`}>
                          {locationLabel && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="h-3 w-3 shrink-0 opacity-75" aria-hidden="true" />
                              <span>{locationLabel}</span>
                            </span>
                          )}
                          {secondaryMeta && (
                            <>
                              {locationLabel && <span aria-hidden="true">·</span>}
                              <span>{secondaryMeta}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span className="tabular-nums">{formatDistanceM(distM)}</span>
                        </p>
                      </div>
                    </div>

                    <p className={`mt-1.5 text-xs leading-relaxed ${mutedCls}`}>
                      {isFr ? entry.descriptionFr : entry.descriptionEn}
                    </p>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onVisitEntry(entry);
                          onClose();
                        }}
                        style={{ touchAction: 'manipulation' }}
                        className={`apple-btn inline-flex min-h-[44px] min-w-[104px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#0071e3] px-3.5 text-xs font-semibold text-white shadow-xs hover:brightness-110 sm:flex-none ${focusCls}`}
                      >
                        <Compass className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isFr ? 'Visiter' : 'Visit'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onAutoRideEntry(entry);
                          onClose();
                        }}
                        style={{ touchAction: 'manipulation' }}
                        className={`apple-btn inline-flex min-h-[44px] min-w-[116px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold sm:flex-none ${focusCls} ${
                          isDark
                            ? 'bg-white/12 text-white hover:bg-white/20'
                            : 'bg-black/7 text-[#1d1d1f] hover:bg-black/12'
                        }`}
                      >
                        <Navigation className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{isFr ? 'Visite auto' : 'Auto-Ride'}</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        </div>
      </div>
    </div>,
    document.body,
  );
}
