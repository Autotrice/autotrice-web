import { useRef, useState, type DragEvent, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, FileText } from 'lucide-react';

import { cx, toBcp47 } from '@app/utils';

import type { DeckTileView } from '../../deckGrid';
import { formatDisplayLabel } from '../../deckSummary';
import { formatDeckAge } from '../../deckTree';
import { DeckActionsMenu, type DeckActions } from './DeckActionsMenu';
import type { DeckAutomationCount } from '../../cardSupport/deckAutomation';
import {
  BracketBadge,
  DeckAutomationBadge,
  DeckPriceBadge,
  DeckVisibilityBadge,
  IdentityPips,
  TagChip,
} from './DeckBadges';

export interface DeckSelectionControl {
  selected: boolean;
  onToggle: (event: MouseEvent) => void;
}

/** The drag payload a stored deck carries: its id, or every selected id joined by ','. */
export const DECK_DRAG_TYPE = 'text/x-cockatrice-deck-id';

export interface DeckTileProps {
  view: DeckTileView;
  actions: DeckActions;
  onPrefetch?: () => void;
  /** How far the server automates the deck's cards (cockatrice-commander#1196); absent until it has answered. */
  automation?: DeckAutomationCount;
  /** Multi-select control; absent when the list offers no bulk selection. */
  selection?: DeckSelectionControl;
  /** Whether the deck can be dragged onto a storage folder; off while disconnected or read-only. */
  canDrag?: boolean;
  /** Every selected deck id, so dragging one selected deck carries the whole selection. */
  selectedIds?: readonly number[];
}

/** A drag that starts on a control inside a deck must not drag the deck itself. */
function startsOnControl(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('button, a, input, textarea, select, [role="menu"]') != null;
}

function useDeckDrag(
  deckId: number,
  canDrag: boolean | undefined,
  selection: DeckSelectionControl | undefined,
  selectedIds: readonly number[] | undefined,
) {
  // Browsers report the draggable ancestor as the dragstart target, so remember where the press began.
  const pressedOnControl = useRef(false);
  return {
    draggable: canDrag === true,
    dragId: deckId,
    onMouseDown: (event: MouseEvent<HTMLElement>) => {
      pressedOnControl.current = startsOnControl(event.target);
    },
    onDragStart: (event: DragEvent<HTMLElement>) => {
      if (canDrag !== true || pressedOnControl.current || startsOnControl(event.target)) {
        event.preventDefault();
        return;
      }
      const ids = selection?.selected && selectedIds?.length ? selectedIds : [deckId];
      event.dataTransfer.setData(DECK_DRAG_TYPE, ids.join(','));
      event.dataTransfer.effectAllowed = 'move';
    },
  };
}

const SELECTED_CLASS = 'border-accent ring-2 ring-accent/60';

function DeckSelectButton({ name, selection }: { name: string; selection: DeckSelectionControl }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      aria-pressed={selection.selected}
      aria-label={t('Decks.selection.toggle', { name })}
      onClick={(event) => {
        event.stopPropagation();
        selection.onToggle(event);
      }}
      className={cx(
        'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-ui-sm border',
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
        selection.selected
          ? 'border-accent bg-accent text-on-accent'
          : 'border-border-strong text-transparent hover:border-accent hover:text-text-muted',
      )}
    >
      <Check size={12} aria-hidden />
    </button>
  );
}

const AGE_KEYS = { unknown: 'Decks.list.age.unknown', justNow: 'Decks.list.age.justNow' } as const;

function useDeckAge(creationTime: number): string {
  const { t, i18n } = useTranslation();
  const age = formatDeckAge(creationTime, toBcp47(i18n.language));
  return t('Decks.list.created', { age: 'key' in age ? t(AGE_KEYS[age.key]) : age.text });
}

function useFormatLine(view: DeckTileView): string | null {
  const { t } = useTranslation();
  const format = view.summary?.format ? formatDisplayLabel(view.summary.format, t) : null;
  const cards = view.summary?.cardCount != null ? t('DeckTile.cards', { count: view.summary.cardCount }) : null;
  return [format, cards].filter(Boolean).join(' · ') || null;
}

function DeckArt({ url, className }: { url: string | null; className?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || failed === url) {
    return (
      <span className={cx('flex items-center justify-center bg-bg-elevated', className)} aria-hidden>
        <FileText size={32} strokeWidth={1.25} className="text-text-muted/40" />
      </span>
    );
  }
  return (
    <img
      src={url}
      alt=""
      loading="lazy"
      draggable={false}
      onError={() => setFailed(url)}
      className={cx('object-cover object-[center_25%]', className)}
    />
  );
}

export function DeckTile({ view, actions, onPrefetch, automation, selection, canDrag, selectedIds }: DeckTileProps) {
  const { t } = useTranslation();
  const { deck, summary } = view;
  const [menuOpen, setMenuOpen] = useState(false);
  const formatLine = useFormatLine(view);
  const created = useDeckAge(deck.creationTime);
  const drag = useDeckDrag(deck.id, canDrag, selection, selectedIds);
  return (
    <article
      aria-label={deck.name}
      data-deck-drag-id={drag.dragId}
      draggable={drag.draggable}
      onMouseDown={drag.onMouseDown}
      onDragStart={drag.onDragStart}
      onFocus={onPrefetch}
      onPointerEnter={onPrefetch}
      className={cx(
        'relative flex flex-col rounded-ui-lg border bg-bg-surface transition-colors',
        selection?.selected
          ? SELECTED_CLASS
          : menuOpen ? 'border-accent/70' : 'border-border-subtle hover:border-border-strong',
      )}
    >
      <button
        type="button"
        onClick={actions.onOpen}
        aria-label={t('DeckTile.open', { name: deck.name })}
        className={cx(
          'group flex flex-col rounded-t-ui-lg text-left',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
        )}
      >
        <span className="relative block h-[128px] overflow-hidden rounded-t-ui-lg">
          <DeckArt url={view.artUrl} className="h-full w-full" />
          <span className="absolute inset-0 bg-gradient-to-t from-bg-surface via-transparent to-transparent" aria-hidden />
          {formatLine && (
            <span
              className={cx(
                'absolute left-2.5 top-2.5 rounded-full bg-bg-base/85 px-2 py-0.5',
                'text-[11px] font-medium tabular-nums text-text-primary',
              )}
            >
              {formatLine}
            </span>
          )}
          <DeckVisibilityBadge visibility={deck.visibility} kind="deck" className="absolute right-2.5 top-2.5" />
        </span>
        <span className="flex flex-col gap-1.5 px-3 pb-2 pt-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[15px] font-semibold text-text-primary group-hover:text-accent">{deck.name}</span>
            {view.bracket != null && <BracketBadge level={view.bracket} className="ml-auto" />}
          </span>
          <span className="flex min-h-[18px] items-center gap-2 text-[12px] text-text-muted">
            {view.colours !== undefined && <IdentityPips colours={view.colours} />}
            <span className="ml-auto min-w-0 truncate">{created}</span>
          </span>
        </span>
      </button>
      <div className="flex items-center gap-1.5 border-t border-border-subtle/70 px-3 py-2">
        {selection && <DeckSelectButton name={deck.name} selection={selection} />}
        <ul className="mr-1 flex h-5 min-w-0 flex-1 flex-wrap gap-1 overflow-hidden" aria-label={t('DeckTile.tags')}>
          {view.tags.map((tag) => (
            <li key={tag} className="min-w-0 max-w-full"><TagChip>{tag}</TagChip></li>
          ))}
        </ul>
        <DeckAutomationBadge count={automation} className="text-[12px]" />
        <DeckPriceBadge price={summary && { usd: summary.usd, missing: summary.missing }} className="shrink-0 text-[12px]" />
        <DeckActionsMenu deck={deck} actions={actions} onOpenChange={setMenuOpen} />
      </div>
    </article>
  );
}

export function DeckListRow({ view, actions, onPrefetch, automation, selection, canDrag, selectedIds }: DeckTileProps) {
  const { t } = useTranslation();
  const { deck, summary } = view;
  const formatLine = useFormatLine(view);
  const created = useDeckAge(deck.creationTime);
  const drag = useDeckDrag(deck.id, canDrag, selection, selectedIds);
  return (
    <article
      aria-label={deck.name}
      data-deck-drag-id={drag.dragId}
      draggable={drag.draggable}
      onMouseDown={drag.onMouseDown}
      onDragStart={drag.onDragStart}
      onFocus={onPrefetch}
      onPointerEnter={onPrefetch}
      className={cx(
        'flex items-center gap-3 rounded-ui border bg-bg-surface pr-2 transition-colors',
        selection?.selected ? SELECTED_CLASS : 'border-border-subtle hover:border-border-strong',
      )}
    >
      {selection && (
        <span className="pl-2">
          <DeckSelectButton name={deck.name} selection={selection} />
        </span>
      )}
      <button
        type="button"
        onClick={actions.onOpen}
        aria-label={t('DeckTile.open', { name: deck.name })}
        className={cx(
          'group flex min-w-0 flex-1 items-center gap-3 rounded-ui py-2 pl-2 text-left',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent',
        )}
      >
        <DeckArt url={view.artUrl} className="h-10 w-14 shrink-0 rounded-ui-sm" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[14px] font-semibold text-text-primary group-hover:text-accent">{deck.name}</span>
            {view.bracket != null && <BracketBadge level={view.bracket} />}
            <DeckVisibilityBadge visibility={deck.visibility} kind="deck" className="bg-accent/15" />
          </span>
          <span className="flex min-w-0 items-center gap-2 text-[12px] text-text-muted">
            {view.colours !== undefined && <IdentityPips colours={view.colours} size={9} />}
            {formatLine && <span className="text-text-secondary">{formatLine}</span>}
            <span className="truncate">{created}</span>
          </span>
        </span>
      </button>
      <ul className="hidden h-5 max-w-[40%] flex-wrap gap-1 overflow-hidden lg:flex" aria-label={t('DeckTile.tags')}>
        {view.tags.map((tag) => (
          <li key={tag} className="min-w-0 max-w-full"><TagChip>{tag}</TagChip></li>
        ))}
      </ul>
      <DeckAutomationBadge count={automation} className="w-14 justify-end text-[12px]" />
      <DeckPriceBadge price={summary && { usd: summary.usd, missing: summary.missing }} className="w-20 shrink-0 text-right text-[12px]" />
      <DeckActionsMenu deck={deck} actions={actions} />
    </article>
  );
}
