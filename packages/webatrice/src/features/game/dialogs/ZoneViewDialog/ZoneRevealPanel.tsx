import {
  useState,
  type HTMLAttributes,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  Ref,
} from 'react';
import { createPortal } from 'react-dom';
import { setRef } from '@mui/material/utils';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { CARD_WIDTH } from '../../components/ui/SeatCard/cardSize';
import { PanelResizeHandle } from '../shared/PanelResizeHandle';
import { cardPanelWidth, readCardWidthPx, useFloatingPanelGeometry } from '../shared/useFloatingPanelGeometry';
import { ZoneCardCell } from '../shared/ZoneCardCell';
import { isSelectAllKey } from '../../utils/selection';
import type { LibraryViewMove } from './libraryMoves';

type HandCard = { id: string; name: string; scryfallId: string };

export interface ZoneRevealPanelProps {
  /** Human-readable title for the modal header. Caller composes
   *  something like "Top 5 cards — SonicBliss" or "Graveyard — SonicBliss". */
  title: string;
  /** Optional hint under the title (e.g. "top of library is leftmost").
   *  Omit for zones where the hint doesn't apply. */
  subtitle?: string;
  cards: readonly HandCard[];
  /** Per-card label rendered below each slot — one string per entry in
   *  `cards`, same order. Omit to render no labels. */
  labels?: readonly string[];
  /** Fired on pointerdown of a card. Parent wires this into its normal
   *  beginDrag flow so the card can be dragged to any zone in the play
   *  area. When the drop lands back on the dialog itself (see
   *  `dropRef`), the parent should resolve it as a same-zone move. */
  onCardPointerDown?: (
    e: ReactPointerEvent<HTMLElement>,
    card: HandCard,
  ) => void;
  onCardClick?: (
    e: ReactMouseEvent<HTMLElement>,
    card: HandCard,
  ) => void;
  onClearSelection?: () => void;
  /** Ctrl/Cmd+A inside the view: select every card shown. Omit for a read-only view. */
  onSelectAll?: () => void;
  dropRef?: Ref<HTMLDivElement>;
  /** IDs of cards currently mid-drag from the dialog. Rendered at
   *  opacity 0 so the drag ghost is the only visible copy. */
  draggingCardIds?: Set<string>;
  cardInteraction?: (card: HandCard) => HTMLAttributes<HTMLDivElement> & { ref?: (element: HTMLElement | null) => void };
  /** Moves for the selected cards (a library view of your own cards). Omit for a read-only view. */
  onMove?: (move: LibraryViewMove, cards: HandCard[]) => void;
  selectedIds?: ReadonlySet<string>;
  onClose: () => void;
}

const MOVES: LibraryViewMove[] = ['top', 'bottom', 'graveyard', 'exile', 'hand'];

function moveLabel(t: ReturnType<typeof useTranslation>['t'], move: LibraryViewMove): string {
  switch (move) {
    case 'top': return t('ZoneView.moves.top');
    case 'bottom': return t('ZoneView.moves.bottom');
    case 'graveyard': return t('ZoneView.moves.graveyard');
    case 'exile': return t('ZoneView.moves.exile');
    case 'hand': return t('ZoneView.moves.hand');
  }
}

const BUTTON = [
  'px-2.5 py-1 rounded-md text-xs font-semibold border border-border-subtle',
  'text-text-primary hover:bg-bg-elevated disabled:opacity-40 disabled:hover:bg-transparent',
].join(' ');

const STORAGE_KEY = 'webatrice.zoneReveal';
const MIN_SIZE = { w: 400, h: 240 };
/** Narrowest it opens (at a 16px root font), so the footer's moves and Close fit on a line. */
const FIT_MIN_W = 560;
/** The cards row's p-4 on both sides, the panel's border and a scrollbar's room. */
const CONTENT_CHROME_PX = 32 + 2 + 16;

export default function ZoneRevealPanel({
  title,
  subtitle,
  cards,
  labels,
  onCardPointerDown,
  onCardClick,
  onClearSelection,
  onSelectAll,
  dropRef,
  draggingCardIds,
  cardInteraction,
  onMove,
  selectedIds,
  onClose,
}: ZoneRevealPanelProps) {
  const { t } = useTranslation();
  const [ordering, setOrdering] = useState<{ move: 'top' | 'bottom'; cards: HandCard[] } | null>(null);
  const picked = cards.filter((c) => selectedIds?.has(c.id));
  const startMove = (move: LibraryViewMove) => {
    if ((move === 'top' || move === 'bottom') && picked.length > 1) {
      setOrdering({ move, cards: picked });
    } else {
      onMove?.(move, picked);
    }
  };
  const shift = (index: number, by: number) => setOrdering((prev) => {
    if (!prev || index + by < 0 || index + by >= prev.cards.length) {
      return prev;
    }
    const next = [...prev.cards];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    return { ...prev, cards: next };
  });
  const { panelRef, panelStyle, dragging, onHeaderPointerDown, pinPosition } = useFloatingPanelGeometry({
    storageKey: STORAGE_KEY,
    minSize: MIN_SIZE,
    // As wide as the revealed cards in one row (up to min(1100px, 92vw)), as tall as they are (#629).
    initialSize: {
      fitWidth: (panel) => cardPanelWidth({
        columns: cards.length,
        cardWidthPx: readCardWidthPx(panel),
        gapPx: 12,
        chromePx: CONTENT_CHROME_PX,
        minW: FIT_MIN_W,
      }),
    },
  });

  return createPortal(
    // The outer wrapper is pointer-events: none so clicks pass through
    // to the game behind — the dialog itself is the only interactive
    // region. Matches ZoneViewPanel's non-modal behavior.
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center p-6 pointer-events-none"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        role="dialog"
        aria-label={title}
        onKeyDown={(e) => {
          if (isSelectAllKey(e)) {
            // Never the board's select-all behind a view, even when this one is read only.
            e.preventDefault();
            e.stopPropagation();
            onSelectAll?.();
          }
        }}
        ref={(el) => {
          panelRef.current = el;
          setRef(dropRef, el);
        }}
        className={[
          'bg-bg-surface border border-border-subtle rounded-lg',
          'relative shadow-glow flex flex-col pointer-events-auto resize overflow-hidden',
        ].join(' ')}
        style={panelStyle}
      >
        {/* Header — grab handle for dragging the dialog. */}
        <div
          onPointerDown={onHeaderPointerDown}
          className={[
            'px-4 py-3 border-b border-border-subtle flex items-center gap-2 shrink-0 select-none',
            dragging ? 'cursor-grabbing' : 'cursor-grab',
          ].join(' ')}
        >
          <div className="min-w-0 flex-1">
            <h2 className="font-modern text-base font-semibold text-text-primary truncate">
              {title}
            </h2>
            {subtitle && (
              <p className="text-xs text-text-muted mt-0.5">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-bg-elevated text-text-muted hover:text-text-primary"
            aria-label={t('Common.action.close')}
          >
            <X size={18} />
          </button>
        </div>

        {/* Cards row — wraps when the reveal is wider than the modal. */}
        <div
          className="flex-1 min-h-0 overflow-auto p-4"
          onPointerDown={onClearSelection && ((e) => {
            if (e.button === 0 && !(e.target as HTMLElement | null)?.closest('[data-card]')) {
              onClearSelection();
            }
          })}
        >
          {cards.length === 0 ? (
            <div className="text-sm text-text-muted italic">
              {t('ZoneView.status.noCards')}
            </div>
          ) : (
            <div
              className="flex flex-wrap gap-3"
              role={cardInteraction ? 'listbox' : undefined}
              aria-label={cardInteraction ? title : undefined}
              aria-orientation={cardInteraction ? 'horizontal' : undefined}
              aria-multiselectable={cardInteraction ? true : undefined}
            >
              {cards.map((c, i) => {
                const label = labels?.[i];
                const interaction = cardInteraction?.(c);
                return (
                  <div
                    key={`${c.id}-${i}`}
                    className="flex flex-col items-center gap-1"
                    style={{ width: CARD_WIDTH }}
                  >
                    <ZoneCardCell
                      card={c}
                      marked
                      hidden={draggingCardIds?.has(c.id)}
                      interaction={interaction}
                      selected={Boolean(selectedIds?.has(c.id))
                        || interaction?.['aria-selected'] === true
                        || interaction?.['aria-selected'] === 'true'}
                      onPointerDown={onCardPointerDown && ((e) => onCardPointerDown(e, c))}
                      onClick={onCardClick && ((e) => onCardClick(e, c))}
                      className="board-motion transition-opacity duration-100 ease-out"
                    />
                    {label != null && (
                      <span className="text-xs font-semibold text-text-secondary tabular-nums select-none">
                        {label}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {ordering && (
          <div role="group" aria-label={t('ZoneView.moves.orderTitle')} className="px-4 py-3 border-t border-border-subtle shrink-0">
            <p className="text-xs text-text-muted mb-2">
              {t('ZoneView.moves.orderTitle')}. {t(ordering.move === 'top' ? 'ZoneView.moves.orderTop' : 'ZoneView.moves.orderBottom')}
            </p>
            <ol className="flex flex-col gap-1">
              {ordering.cards.map((c, i) => (
                <li key={c.id} className="flex items-center gap-2 text-sm text-text-primary">
                  <span className="flex-1 truncate">{c.name}</span>
                  <button type="button" className={BUTTON} disabled={i === 0} onClick={() => shift(i, -1)}
                    aria-label={t('ZoneView.moves.earlier', { name: c.name })}>↑</button>
                  <button type="button" className={BUTTON} disabled={i === ordering.cards.length - 1} onClick={() => shift(i, 1)}
                    aria-label={t('ZoneView.moves.later', { name: c.name })}>↓</button>
                </li>
              ))}
            </ol>
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" className={BUTTON} onClick={() => setOrdering(null)}>{t('ZoneView.moves.cancel')}</button>
              <button
                type="button"
                className={BUTTON}
                onClick={() => {
                  onMove?.(ordering.move, ordering.cards);
                  setOrdering(null);
                }}
              >
                {t('ZoneView.moves.confirm')}
              </button>
            </div>
          </div>
        )}

        {/* Footer */}
        <div className="px-4 py-3 coarse:pr-12 border-t border-border-subtle flex items-center justify-between gap-2 shrink-0">
          {onMove ? (
            <div role="group" aria-label={t('ZoneView.moves.label')} className="flex flex-wrap items-center gap-1.5">
              {MOVES.map((move) => (
                <button
                  key={move}
                  type="button"
                  className={BUTTON}
                  disabled={picked.length === 0 || ordering != null}
                  onClick={() => startMove(move)}
                >
                  {moveLabel(t, move)}
                </button>
              ))}
            </div>
          ) : <span />}
          <button
            type="button"
            onClick={onClose}
            className={[
              'px-3 py-1.5 rounded-md text-sm font-semibold bg-accent',
              'text-on-accent hover:bg-accent-hover shadow-glow board-motion transition-colors',
            ].join(' ')}
          >
            {t('Common.action.close')}
          </button>
        </div>
        <PanelResizeHandle panelRef={panelRef} minSize={MIN_SIZE} onResizeStart={pinPosition} />
      </div>
    </div>,
    document.body,
  );
}
