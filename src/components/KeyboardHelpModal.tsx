import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, X } from 'lucide-react';
import type { Locale, MetroLine } from '../world/types';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { StmLineBadge, StmMetroLogo } from './StmLineBadge';
import { CREDIT_SECTIONS, MONTREAL_CREDITS, getLicenceUrl } from './creditsData';

export interface KeyboardHelpModalProps {
  open: boolean;
  locale: Locale;
  isDark: boolean;
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  labelEn: string;
  labelFr: string;
}

const RIDING_SHORTCUTS: ShortcutRow[] = [
  { keys: ['W', 'A', 'S', 'D'], labelEn: 'Ride & steer (or Arrows)', labelFr: 'Rouler et diriger (ou Flèches)' },
  { keys: ['Shift'], labelEn: 'Sprint boost', labelFr: 'Accélération' },
  { keys: ['Space'], labelEn: 'Drone ascend', labelFr: 'Monter en Drone' },
  { keys: ['Drag'], labelEn: 'Look around', labelFr: 'Regarder autour' },
];

const VIEW_TOOL_SHORTCUTS: ShortcutRow[] = [
  { keys: ['V'], labelEn: 'Cycle 5 camera views', labelFr: 'Changer de vue (5 modes)' },
  { keys: ['1–5'], labelEn: 'Direct camera view', labelFr: 'Vue directe (1 à 5)' },
  { keys: ['E'], labelEn: 'Switch vehicle (BIXI / E-BIXI / Moto)', labelFr: 'Changer de véhicule (BIXI / E-BIXI / Moto)' },
  { keys: ['B'], labelEn: 'Ring bell / horn', labelFr: 'Sonner la cloche / klaxon' },
  { keys: ['C'], labelEn: 'Cruise (steer freely with A/D or ←/→)', labelFr: 'Croisière (diriger librement avec A/D ou ←/→)' },
  { keys: ['G'], labelEn: 'Montréal Guidebook', labelFr: 'Guide de Montréal' },
  { keys: ['M'], labelEn: 'Explore Montreal map', labelFr: 'Carte de Montréal' },
  { keys: ['P'], labelEn: 'Save postcard', labelFr: 'Enregistrer une carte postale' },
  { keys: ['?'], labelEn: 'Keyboard shortcuts', labelFr: 'Raccourcis clavier' },
  { keys: ['Esc'], labelEn: 'Close dialog / menu', labelFr: 'Fermer la fenêtre / menu' },
];

const STM_LINES: MetroLine[] = ['green', 'orange', 'yellow', 'blue'];

/**
 * Apple macOS-style two-column Keyboard & Controls cheat-sheet dialog (`?` shortcut)
 * with complete bilingual data, asset, and open-source attributions.
 */
export function KeyboardHelpModal({
  open,
  locale,
  isDark,
  onClose,
}: KeyboardHelpModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useFocusTrap(dialogRef, open, onClose, closeBtnRef);

  if (!open || typeof document === 'undefined') return null;

  const isFr = locale === 'fr';
  const kbdClass = isDark
    ? 'border-white/20 bg-white/12 text-white shadow-[0_1px_0_rgba(255,255,255,0.12)]'
    : 'border-black/15 bg-white text-[#1d1d1f] shadow-[0_1px_0_rgba(15,23,42,0.12)]';

  const linkClass = 'underline decoration-current/40 hover:decoration-current';

  const renderRows = (rows: ShortcutRow[]) => (
    <dl className="space-y-2">
      {rows.map((row) => (
        <div
          key={row.labelEn}
          className={`flex items-center justify-between gap-3 rounded-xl px-2.5 py-1.5 ${
            isDark ? 'bg-white/[0.04]' : 'bg-black/[0.03]'
          }`}
        >
          <dt className="text-xs font-medium">{isFr ? row.labelFr : row.labelEn}</dt>
          <dd className="flex shrink-0 items-center gap-1">
            {row.keys.map((k) => (
              <kbd
                key={k}
                className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-md border px-1.5 font-mono text-[11px] font-semibold ${kbdClass}`}
              >
                {k}
              </kbd>
            ))}
          </dd>
        </div>
      ))}
    </dl>
  );

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/30 p-2 backdrop-blur-sm sm:items-center sm:p-4"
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
        className={`apple-modal max-h-[88dvh] w-full max-w-2xl overflow-y-auto rounded-[28px] p-4 outline-none thin-scroll sm:p-6 ${
          isDark ? 'apple-glass-dark' : 'apple-glass'
        }`}
      >
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl ${
                isDark ? 'bg-[#0071e3]/25 text-[#60a5fa]' : 'bg-[#0071e3]/10 text-[#0071e3]'
              }`}
            >
              <Keyboard className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 id={titleId} className="text-lg font-semibold tracking-[-0.02em] sm:text-xl">
                {isFr ? 'Clavier et commandes' : 'Keyboard & Controls'}
              </h2>
              <p
                id={descId}
                className={`text-xs ${isDark ? 'text-slate-300' : 'text-[#52525b]'}`}
              >
                {isFr
                  ? 'Raccourcis pour rouler, changer de vue et explorer Montréal.'
                  : 'Shortcuts to ride, switch camera views, and explore Montreal.'}
              </p>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label={isFr ? 'Fermer' : 'Close'}
            className={`apple-btn flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full ${
              isDark ? 'bg-white/10 hover:bg-white/18' : 'bg-black/6 hover:bg-black/12'
            }`}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <section>
            <h3
              className={`mb-2 px-1 text-[11px] font-semibold tracking-wider uppercase ${
                isDark ? 'text-slate-300' : 'text-[#52525b]'
              }`}
            >
              {isFr ? 'Conduite' : 'Riding'}
            </h3>
            {renderRows(RIDING_SHORTCUTS)}
          </section>

          <section>
            <h3
              className={`mb-2 px-1 text-[11px] font-semibold tracking-wider uppercase ${
                isDark ? 'text-slate-300' : 'text-[#52525b]'
              }`}
            >
              {isFr ? 'Vues et outils' : 'Views & Tools'}
            </h3>
            {renderRows(VIEW_TOOL_SHORTCUTS)}
          </section>
        </div>

        {/* Colorblind-safe transit & BIXI key */}
        <div
          className={`mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 text-[11px] ${
            isDark
              ? 'border-white/12 bg-white/[0.04] text-slate-300'
              : 'border-black/8 bg-black/[0.03] text-[#52525b]'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <StmMetroLogo size={18} label={isFr ? 'Symbole du métro STM' : 'STM Metro emblem'} />
            <span className="font-semibold">{isFr ? 'Métro STM :' : 'STM Metro:'}</span>
            {STM_LINES.map((line) => (
              <StmLineBadge key={line} line={line} locale={locale} size="sm" />
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full bg-[#06b6d4] ring-1 ring-white"
              />
              {isFr ? 'BIXI électrique' : 'BIXI E-Bike'}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full border-2 border-[#d92d38]"
              />
              {isFr ? 'BIXI classique' : 'BIXI Classic'}
            </span>
          </div>
        </div>

        {/* Complete Structured Bilingual Data, Assets & Open-Source Credits */}
        <div
          className={`mt-3 space-y-3 rounded-2xl border px-3.5 py-3 text-[11px] leading-relaxed ${
            isDark
              ? 'border-white/12 bg-white/[0.04] text-slate-300'
              : 'border-black/8 bg-black/[0.03] text-[#52525b]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-semibold tracking-wider uppercase opacity-80">
              {isFr ? 'Données, textures, modèles et crédits' : 'Data, Textures, Models & Credits'}
            </span>
            <span className="text-[10px] opacity-65">
              {isFr ? 'Données ouvertes & CC0 / CC-BY / MIT' : 'Open Data & CC0 / CC-BY / MIT'}
            </span>
          </div>

          <div className="space-y-3">
            {CREDIT_SECTIONS.map((section) => {
              const items = MONTREAL_CREDITS.filter((c) => c.category === section.id);
              if (items.length === 0) return null;
              return (
                <section key={section.id} className="space-y-1.5">
                  <h3
                    className={`text-[10px] font-semibold tracking-wider uppercase ${
                      isDark ? 'text-slate-200' : 'text-[#1d1d1f]'
                    }`}
                  >
                    {isFr ? section.titleFr : section.titleEn}
                  </h3>
                  <ul className="space-y-1.5">
                    {items.map((item) => {
                      const licUrl = getLicenceUrl(item);
                      return (
                        <li
                          key={item.id}
                          className={`rounded-xl px-2.5 py-1.5 ${
                            isDark ? 'bg-white/[0.03]' : 'bg-white/60'
                          }`}
                        >
                          <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                            <span className="font-semibold">
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={linkClass}
                              >
                                {item.name}
                              </a>{' '}
                              <span className="font-normal opacity-80">
                                {isFr ? 'par' : 'by'} {item.by}
                              </span>
                            </span>
                            {licUrl ? (
                              <a
                                href={licUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-wide uppercase ${
                                  isDark
                                    ? 'bg-white/10 text-slate-200 hover:bg-white/18'
                                    : 'bg-black/7 text-[#1d1d1f] hover:bg-black/12'
                                }`}
                              >
                                {item.licence}
                              </a>
                            ) : (
                              <span
                                className={`shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-semibold tracking-wide uppercase ${
                                  isDark ? 'bg-white/10 text-slate-200' : 'bg-black/7 text-[#1d1d1f]'
                                }`}
                              >
                                {item.licence}
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[10.5px] opacity-80">
                            {isFr ? item.changedFr : item.changedEn}
                          </p>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
