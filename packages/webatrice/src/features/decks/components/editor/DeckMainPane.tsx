import { memo, useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import type { DeckCategory } from '@app/types';

import { DECK_COLUMN_GAP, deckColumnLayout } from '../../deckColumns';
import type { DeckRowDensity } from '../../deckEditorLayout';
import { sortIndicesByName, type DeckCardGroup as DeckCardGroupData } from '../../deckGrouping';
import type { CardLegality } from '../../deckLegality';
import { useDeckCardGrid } from '../../hooks/useDeckCardGrid';
import { useElementWidth } from '../../hooks/useElementWidth';
import type { DeckCard, HydratedDeck } from '../../types';
import { DeckCardGroup } from './DeckCardGroup';
import { EmptyCardsHint } from './DeckEditorShells';
import { CommanderSlots } from './CommanderSlots';
import { PlainCardList } from './PlainCardList';

export interface DeckMainPaneProps {
  deck: HydratedDeck;
  groups: DeckCardGroupData[];
  selectedIndex: number;
  onSelect: (card: DeckCard) => void;
  /** A finger tapped a card row; `onSelect` has run already. */
  onTouchTap?: (card: DeckCard) => void;
  onPreview?: (card: DeckCard | null) => void;
  onInc: (index: number, delta: number) => void;
  onDelete: (index: number) => void;
  onSetCategory: (index: number, category: DeckCategory) => void;
  /** Moves one copy between main and sideboard; offered on rows with more than one copy. */
  onMoveOne?: (index: number, category: DeckCategory) => void;
  onSetCommander: (index: number, isCommander: boolean) => void;
  /** Enables the pinned commander slots (commander formats, editable decks only). */
  onAssignCommander?: (name: string, replaceIndex?: number) => void;
  onChangePrinting: (index: number, card: DeckCard) => void;
  onShowDetails?: (card: DeckCard) => void;
  onLastRowRemoved?: () => void;
  isMtg: boolean;
  isCommander: boolean;
  readOnly?: boolean;
  placeholderRows?: readonly number[];
  waitingMessage?: string;
  legality?: readonly CardLegality[];
  density?: DeckRowDensity;
  collapsedGroups?: ReadonlySet<string>;
  onToggleGroup?: (label: string) => void;
  /** Active quick filter; `groups` is expected to be narrowed to its matches. */
  filter?: string;
}

const NO_GROUPS: ReadonlySet<string> = new Set();

export const DeckMainPane = memo(function DeckMainPane({
  deck,
  groups,
  selectedIndex,
  onSelect,
  onTouchTap,
  onPreview,
  onInc,
  onDelete,
  onSetCategory,
  onMoveOne,
  onSetCommander,
  onAssignCommander,
  onChangePrinting,
  onShowDetails,
  onLastRowRemoved,
  isMtg,
  isCommander,
  readOnly = false,
  placeholderRows,
  waitingMessage,
  legality,
  density = 'comfortable',
  collapsedGroups = NO_GROUPS,
  onToggleGroup,
  filter = '',
}: DeckMainPaneProps) {
  const { t } = useTranslation();
  const [measureRef, width] = useElementWidth<HTMLDivElement>();
  const rowOrder = useMemo(
    () => (isMtg || readOnly
      ? groups.flatMap(({ label, indices }) => (collapsedGroups.has(label) ? [] : indices))
      : sortIndicesByName(deck.cards, groups.flatMap(({ indices }) => indices))),
    [isMtg, readOnly, groups, deck.cards, collapsedGroups],
  );
  const columns = useMemo(
    () => deckColumnLayout(width, density, groups.map(({ label, indices }) => ({
      rows: indices.length,
      collapsed: collapsedGroups.has(label),
    }))),
    [width, density, groups, collapsedGroups],
  );
  const grid = useDeckCardGrid({
    readOnly,
    cards: deck.cards,
    order: rowOrder,
    onInc,
    onDelete,
    onSetCategory,
    onLastRowRemoved,
  });

  return (
    <div className="relative min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-4">
      <div ref={measureRef} aria-hidden className="h-0" />
      {isCommander && !readOnly && !placeholderRows && !waitingMessage && onAssignCommander && (
        <CommanderSlots
          cards={deck.cards}
          onAssign={onAssignCommander}
          onUnmark={(index) => onSetCommander(index, false)}
          onShowDetails={onShowDetails}
        />
      )}
      {placeholderRows ? (
        <ul aria-label={t('DeckEditor.shell.loadingDeck')} aria-busy="true" className="max-w-md">
          {placeholderRows.map((row) => (
            <li key={row} className={density === 'compact' ? 'flex h-7 items-center gap-3' : 'flex h-9 items-center gap-3'}>
              <span className="h-4 w-6 animate-pulse rounded bg-bg-elevated" />
              <span className="h-4 w-3/5 animate-pulse rounded bg-bg-elevated" />
            </li>
          ))}
        </ul>
      ) : waitingMessage ? (
        <p role="status" className="text-sm text-text-muted">{waitingMessage}</p>
      ) : deck.cards.length === 0 ? (
        readOnly ? <p role="status" className="text-sm text-text-muted">{t('DeckEditor.shell.loadingDeck')}</p>
          : <EmptyCardsHint isMtg={isMtg} />
      ) : groups.length === 0 && filter.trim() ? (
        <p role="status" className="mt-6 text-center text-sm text-text-muted">{t('DeckEditor.shell.noFilterMatches')}</p>
      ) : isMtg || readOnly ? (
        <div style={{ columnCount: columns.count, columnGap: DECK_COLUMN_GAP, maxWidth: columns.maxWidth }}>
          {groups.map(({ label, indices }, position) => (
            <DeckCardGroup
              key={label}
              label={label}
              indices={indices}
              deck={deck.cards}
              selectedIndex={selectedIndex}
              onSelect={onSelect}
              onTouchTap={onTouchTap}
              onPreview={onPreview}
              onInc={onInc}
              onDelete={onDelete}
              onSetCategory={onSetCategory}
              onMoveOne={onMoveOne}
              onSetCommander={onSetCommander}
              onChangePrinting={onChangePrinting}
              onShowDetails={onShowDetails}
              isMtg={isMtg}
              isCommander={isCommander}
              readOnly={readOnly}
              legality={legality}
              grid={grid}
              density={density}
              columnBreak={columns.breaks.has(position)}
              collapsed={collapsedGroups.has(label)}
              onToggleCollapsed={onToggleGroup && (() => onToggleGroup(label))}
            />
          ))}
        </div>
      ) : (
        <div className="mx-auto max-w-md">
          <PlainCardList
            cards={deck.cards}
            onInc={onInc}
            onDelete={onDelete}
            grid={grid}
            order={rowOrder}
          />
        </div>
      )}
    </div>
  );
});
