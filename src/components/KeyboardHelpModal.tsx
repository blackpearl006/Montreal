import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard, X } from 'lucide-react';
import type { Locale, MetroLine } from '../world/types';
import { useFocusTrap } from '../hooks/useFocusTrap';
import { StmLineBadge } from './StmLineBadge';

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
  { keys: ['W', 'A', 'S', 'D'], labelEn: 'Pedal & steer (or Arrows)', labelFr: 'Pédaler et diriger (ou Flèches)' },
  { keys: ['Shift'], labelEn: 'Sprint boost', labelFr: 'Sprint rapide' },
  { keys: ['Space'], labelEn: 'Bunny-hop (or Drone ascend)', labelFr: 'Sauter (ou monter en Drone)' },
  { keys: ['Drag'], labelEn: 'Look around', labelFr: 'Regarder autour' },
];

const VIEW_TOOL_SHORTCUTS: ShortcutRow[] = [
  { keys: ['V'], labelEn: 'Cycle 5 camera views', labelFr: 'Changer de vue (5 modes)' },
  { keys: ['1–5'], labelEn: 'Direct camera view', labelFr: 'Vue directe (1 à 5)' },
  { keys: ['E'], labelEn: 'Toggle E-Bike / Classic', labelFr: 'Vélo électrique / Classique' },
  { keys: ['B'], labelEn: 'Ring BIXI bell', labelFr: 'Sonner la cloche' },
  { keys: ['C'], labelEn: 'Cruise (steer freely with A/D or ←/→)', labelFr: 'Croisière (diriger librement avec A/D ou ←/→)' },
  { keys: ['R'], labelEn: 'Toggle Real Montreal mode', labelFr: 'Basculer le mode Vrai Montréal' },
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

        {/* Complete Bilingual Data, Assets & Open-Source Credits */}
        <div
          className={`mt-3 space-y-2 rounded-2xl border px-3 py-3 text-[11px] leading-relaxed ${
            isDark
              ? 'border-white/12 bg-white/[0.04] text-slate-300'
              : 'border-black/8 bg-black/[0.03] text-[#52525b]'
          }`}
        >
          <div className="text-[10px] font-semibold tracking-wider uppercase opacity-80">
            {isFr ? 'Données, textures, modèles et crédits' : 'Data, Textures, Models & Credits'}
          </div>

          <p>
            <span className="font-semibold">
              {isFr ? 'Données géographiques et temps réel :' : 'Civic Data & Live Feeds:'}
            </span>{' '}
            <a href="https://donnees.montreal.ca/" target="_blank" rel="noreferrer" className={linkClass}>
              Ville de Montréal
            </a>{' '}
            — {isFr ? 'Maquette numérique 3D (géométrie LOD2, CC-BY 4.0)' : 'Maquette numérique 3D (LOD2 geometry, CC-BY 4.0)'};{' '}
            <a href="https://overturemaps.org/" target="_blank" rel="noreferrer" className={linkClass}>
              Overture Maps Foundation
            </a>{' '}
            &amp;{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className={linkClass}>
              OpenStreetMap
            </a>{' '}
            (ODbL);{' '}
            <a href="https://gbfs.velobixi.com/" target="_blank" rel="noreferrer" className={linkClass}>
              BIXI Montréal
            </a>{' '}
            (GBFS);{' '}
            <a href="https://www.stm.info/" target="_blank" rel="noreferrer" className={linkClass}>
              STM
            </a>{' '}
            (GTFS);{' '}
            <a href="https://open-meteo.com/" target="_blank" rel="noreferrer" className={linkClass}>
              Open-Meteo
            </a>
            .
          </p>

          <p>
            <span className="font-semibold">
              {isFr ? 'Textures PBR et ciels HDRI :' : 'PBR Scans & HDRI Skies:'}
            </span>{' '}
            <a href="https://polyhaven.com/" target="_blank" rel="noreferrer" className={linkClass}>
              Poly Haven
            </a>{' '}
            (CC0 1.0) —{' '}
            {isFr
              ? 'asphalte, pavés, brique, pierre, béton, écorces, gazon, ardoise et ciel HDRI 1K'
              : 'asphalt, cobblestone, brick, stone, concrete, bark, grass, slate & 1K sky HDRI'}.
          </p>

          <p>
            <span className="font-semibold">
              {isFr ? 'Modèles 3D, foules et animation :' : '3D Assets, Crowds & Motion:'}
            </span>{' '}
            <a href="https://github.com/terminum-labs/boris-bikes" target="_blank" rel="noreferrer" className={linkClass}>
              terminum-labs/boris-bikes
            </a>{' '}
            (MIT — {isFr ? 'véhicules précalculés, pipeline MakeHuman et poses' : 'baked vehicles, MakeHuman crowd pipeline & poses'});{' '}
            <a href="https://github.com/Parthgit0/mumbai-darshan" target="_blank" rel="noreferrer" className={linkClass}>
              Parthgit0/mumbai-darshan
            </a>{' '}
            (MIT — {isFr ? 'navigation routière' : 'road-following nav pattern'});{' '}
            <a href="http://www.makehumancommunity.org/" target="_blank" rel="noreferrer" className={linkClass}>
              MakeHuman / MPFB2
            </a>{' '}
            (CC0 — {isFr ? 'maillages humains adultes réalistes et morphs' : 'realistic adult human base meshes & morph targets'});{' '}
            <a href="https://www.ianmason.com/100style/" target="_blank" rel="noreferrer" className={linkClass}>
              100STYLE
            </a>{' '}
            (CC-BY 4.0 — Mason, Starke, Komura,{' '}
            <em>Real-Time Style Modelling of Human Locomotion</em>, 2022);{' '}
            <a href="https://github.com/majidmanzarpour/threejs-procedural-animals" target="_blank" rel="noreferrer" className={linkClass}>
              majidmanzarpour/threejs-procedural-animals
            </a>{' '}
            (MIT — {isFr ? 'référence de chien procédural' : 'procedural dog reference'});{' '}
            <a href="https://github.com/yomotsu/camera-controls" target="_blank" rel="noreferrer" className={linkClass}>
              yomotsu/camera-controls
            </a>{' '}
            (MIT).
          </p>

          <p>
            <span className="font-semibold">
              {isFr ? 'Photographies de repères :' : 'Landmark Reference Photos:'}
            </span>{' '}
            {isFr
              ? 'Photographies publiques de référence (Wikimedia Commons / références ouvertes de Montréal).'
              : 'Public reference photographs of Montreal landmarks (Wikimedia Commons / open public refs).'}
          </p>
        </div>
      </div>
    </div>,
    document.body,
  );
}
