import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useForkRef } from '@mui/material/utils';
import { ZoneName, isBuiltinZone } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';

import { usePreference, useSettings } from '@app/hooks';
import { lookupCard } from '@app/services';
import { useAppSelector } from '@app/store';

import { graveCastFaceNames, supportsActiveFace } from '../../components/context-menus/CardContextMenu/castFaces';
import { useCanActFor } from '../../components/ui/CardVisualStateContext';
import { useGameActionsLocked } from '../../components/ui/GameReadOnlyContext';
import { useManaCastGate } from '../../components/ui/ManaCastGateContext';
import { useGameDialogsContext } from '../../components/ui/GameDialogsContext';
import { useGameId } from '../../components/ui/GameIdContext';
import { useCastableReasonLabels, useLocalPlayableIds } from '../../utils/playPermissions';
import { useGameSelectionState } from '../../components/ui/GameSelectionContext';
import { usePendingTargetContext } from '../../components/ui/PendingTargetContext';
import { useKeyboardMove } from '../../components/ui/KeyboardMoveContext';
import { cardLabel } from '../../components/ui/SeatCard/cardLabel';
import { useCardFocus } from '../../components/ui/SeatCard/useCardFocus';
import {
  SEAT_DRAG_THRESHOLD_PX,
  useActiveSeatDrag,
  useSeatDragSource,
  useSeatDropZone,
} from '../../components/ui/SeatDragContext';
import { isTargetingStackLocked, useIsTargetingStackLocked } from '../../hooks/boardInteractionMode';
import type { ZoneViewTarget } from '../../hooks/dialogs/gameDialogs.types';
import { autoPlayCard } from '../../hooks/playCard';
import {
  SEAT_DROP_PRIORITY,
  seatZoneName,
  type SeatDragSource,
  type SeatDropPoint,
  type SeatDropTarget,
  type SeatZone,
} from '../../hooks/seatDropPlan';
import { makeCardKey } from '../../utils/CardRegistry/CardRegistryContext';
import { EMPTY_SELECTION, applySelectionClick } from '../../utils/selection';
import ZoneRevealPanel from './ZoneRevealPanel';
import ZoneViewPanel, { type ZoneViewCardScope } from './ZoneViewPanel';
import { useZoneViewDialog } from './useZoneViewDialog';
import { planLibraryReposition, type LibraryViewMove } from './libraryMoves';
import { usePlayerZoneCommands } from '../../components/ui/GameBoardCell/usePlayerZoneCommands';
import { readShuffleOnClose } from '../shared/zoneViewPreferences';
import { isOrderedView, offersShuffleOnClose } from './zoneViewTarget';

export interface ZoneViewDialogProps {
  view: ZoneViewTarget;
  handleClose: (shuffleOnClose?: boolean) => void;
}

const SEAT_ZONE: Partial<Record<string, SeatZone>> = {
  [ZoneName.DECK]: 'library',
  [ZoneName.GRAVE]: 'graveyard',
  [ZoneName.EXILE]: 'exile',
  [ZoneName.HAND]: 'hand',
  [ZoneName.SIDEBOARD]: 'sideboard',
};

const CARD_MENU_KIND: Partial<Record<string, 'pile' | 'zoneView'>> = {
  [ZoneName.GRAVE]: 'pile',
  [ZoneName.EXILE]: 'pile',
  [ZoneName.DECK]: 'zoneView',
  [ZoneName.SIDEBOARD]: 'zoneView',
};

function ZoneViewDialog({ view, handleClose }: ZoneViewDialogProps) {
  const { t } = useTranslation();
  const readOnly = useGameActionsLocked();
  const gameId = useGameId();
  const targetingLocked = useIsTargetingStackLocked(gameId);
  const { playerId, zoneName } = view;
  // The castable popup lists only the cards the server says may be cast now; any other view lists the zone. During a
  // target pick the popup lists the whole zone too, since any card in it may be the target.
  const castableOnly = view.castableOnly === true && !targetingLocked;
  const { cards: zoneCards, count, title, isLocal } = useZoneViewDialog(gameId, { ...view, castableOnly });
  const playableIds = useLocalPlayableIds(gameId, playerId, zoneName);
  const reasonLabels = useCastableReasonLabels(gameId, playerId, zoneName);
  const cards = useMemo(
    () => (castableOnly ? zoneCards.filter((c) => playableIds.has(c.id)) : zoneCards),
    [castableOnly, zoneCards, playableIds],
  );
  const ordered = isOrderedView(view);
  const seatZone = useMemo<SeatZone | undefined>(
    () => SEAT_ZONE[zoneName] ?? (isBuiltinZone(zoneName) ? undefined : { kind: 'custom', name: zoneName }),
    [zoneName],
  );

  const closeEmptyCardView = usePreference('closeEmptyCardView');
  const doubleClickToPlay = usePreference('doubleClickToPlay');
  const playToStack = usePreference('playToStack');
  const { value: settings } = useSettings();
  const invertVerticalCoordinate = settings?.invertVerticalCoordinate ?? false;
  const webClient = useWebClient();
  const manaCastGate = useManaCastGate();
  // The graveyard card menu lists the faces a card can be cast as (PileCardMenu).
  const menuOffersFaces = useAppSelector((state) => {
    const info = gameId != null ? games.Selectors.getGame(state, gameId)?.info : undefined;
    return zoneName === ZoneName.GRAVE && supportsActiveFace(info?.rulesCapabilities);
  });
  const viewKey = `${view.numberCards ?? -1}:${view.isReversed ?? false}`;
  const shown = useRef({ viewKey, count: cards.length });
  useEffect(() => {
    const previous = shown.current;
    shown.current = { viewKey, count: cards.length };
    if ((closeEmptyCardView || castableOnly) && previous.viewKey === viewKey && previous.count > 0 && cards.length === 0) {
      handleClose(offersShuffleOnClose(view) && readShuffleOnClose());
    }
  }, [cards.length, castableOnly, closeEmptyCardView, handleClose, view, viewKey]);

  const canActFor = useCanActFor();
  const viewId = `zone-view-${playerId}-${zoneName}`;
  const startDrag = useSeatDragSource(viewId, {
    seatPlayerId: playerId,
    zone: seatZone ?? 'library',
    canMoveFor: canActFor,
    disabled: readOnly || !isLocal || seatZone == null || targetingLocked,
  });
  const activeDrag = useActiveSeatDrag();
  const draggingCardIds = activeDrag?.seatPlayerId === playerId && seatZoneName(activeDrag.zone) === zoneName
    ? new Set(activeDrag.cards.map((c) => c.id))
    : undefined;

  const panelRef = useRef<HTMLDivElement | null>(null);
  const resolveDrop = ({ pointer }: SeatDropPoint, source: SeatDragSource): SeatDropTarget | null => {
    switch (seatZone) {
      case 'hand':
        return source.zone === 'hand' ? null : { zone: 'hand', index: cards.length };
      case 'graveyard':
      case 'exile':
      case 'sideboard':
        return { zone: seatZone };
      case 'library':
        if (!ordered) {
          return { zone: 'library' };
        }
        break;
      default:
        if (seatZone && typeof seatZone === 'object' && seatZone.kind === 'custom') {
          return { zone: 'custom', name: seatZone.name };
        }
        return null;
    }
    let slot = 0;
    let best = Infinity;
    panelRef.current?.querySelectorAll<HTMLElement>('[data-card][data-card-id]').forEach((el, i) => {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const dist = (pointer.x - cx) ** 2 + (pointer.y - cy) ** 2;
      if (dist < best) {
        best = dist;
        slot = pointer.x > cx ? i + 1 : i;
      }
    });
    const base = view.isReversed ? count - cards.length : 0;
    return { zone: 'library', position: Math.max(0, Math.min(count, base + slot)) };
  };
  const dropRef = useSeatDropZone(
    viewId,
    { seatPlayerId: playerId, priority: dropPriority(view), resolve: resolveDrop },
    readOnly || seatZone == null,
  );
  const panelDropRef = useForkRef(panelRef, dropRef);

  const { selectedIds, setSelectedIds } = useZoneViewSelection(playerId, zoneName, cards);
  // A drag or keyboard move of a selected card takes the whole selection, in view order, as the hand does.
  const movedWith = (card: { id: string; name?: string }) =>
    selectedIds.has(card.id) ? cards.filter((c) => selectedIds.has(c.id)) : [card];
  const dragCardsOf = (card: { id: string; name?: string }) => movedWith(card).map((c) => ({ id: c.id, name: c.name }));
  const onCardPointerDown = !readOnly && isLocal && seatZone != null && !targetingLocked
    ? (e: React.PointerEvent<HTMLElement>, card: { id: string; name?: string }) => startDrag(e, dragCardsOf(card))
    : undefined;
  const selectionAnchorRef = useRef<string | null>(null);
  const suppressNextClickRef = useRef(false);
  const dragPointerStartRef = useRef<{ x: number; y: number } | null>(null);

  const selectOrderedCard = (
    cardId: string,
    modifiers: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  ) => {
    const result = applySelectionClick(
      cards.map((c) => c.id),
      selectedIds,
      selectionAnchorRef.current,
      cardId,
      { shift: modifiers.shiftKey, toggle: modifiers.ctrlKey || modifiers.metaKey },
    );
    selectionAnchorRef.current = result.anchor;
    setSelectedIds(result.ids);
  };

  const onOrderedCardPointerDown = !readOnly && isLocal && seatZone != null
    ? (e: React.PointerEvent<HTMLElement>, card: { id: string; name?: string }) => {
      dragPointerStartRef.current = { x: e.clientX, y: e.clientY };
      startDrag(e, dragCardsOf(card), (up) => {
        suppressNextClickRef.current = true;
        window.setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 0);
        selectOrderedCard(card.id, up);
      });
    }
    : undefined;

  const onOrderedCardClick = !readOnly && isLocal
    ? (e: React.MouseEvent<HTMLElement>, card: { id: string }) => {
      if (suppressNextClickRef.current) {
        suppressNextClickRef.current = false;
        dragPointerStartRef.current = null;
        return;
      }
      const start = dragPointerStartRef.current;
      dragPointerStartRef.current = null;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > SEAT_DRAG_THRESHOLD_PX) {
        return;
      }
      selectOrderedCard(card.id, e);
    }
    : undefined;

  const requestKeyboardMove = useKeyboardMove();
  const onCardMove = !readOnly && isLocal && seatZone != null && requestKeyboardMove && canActFor(playerId)
    ? (card: { id: string; name: string }) => {
      requestKeyboardMove({
        source: { kind: 'seat', seatPlayerId: playerId, zone: seatZone, cards: movedWith(card).map((c) => ({ id: c.id })) },
        name: card.name,
      });
    }
    : undefined;

  // Double-click to play, as desktop's CardItem::mouseDoubleClickEvent does when
  // the preference is on. A library dump addresses cards by list index rather
  // than card id, so it keeps its own move controls.
  const onCardDoubleClick = !readOnly && isLocal && canActFor(playerId)
    && doubleClickToPlay && zoneName !== ZoneName.DECK
    ? (card: { id: string; name: string }, at: { x: number; y: number }, scope: ZoneViewCardScope) => {
      if (gameId == null || isTargetingStackLocked(gameId)) {
        return;
      }
      const cardId = Number(card.id);
      if (!Number.isFinite(cardId)) {
        return;
      }
      const run = () => {
        void autoPlayCard({
          webClient,
          gameId,
          sourcePlayerId: playerId,
          sourceZone: zoneName,
          card: { id: cardId, name: card.name },
          faceDown: false,
          isInverted: invertVerticalCoordinate,
          playToStack,
        });
      };
      const play = () => {
        if (manaCastGate) {
          manaCastGate.gateCardPlay(
            { startPlayerId: playerId, startZone: zoneName, cardId, cardName: card.name, faceDown: false },
            run,
          );
        } else {
          run();
        }
      };
      if (!menuOffersFaces) {
        play();
        return;
      }
      // A card with several castable faces is not played as its front face unasked: its menu lists the faces.
      void lookupCard(card.name).catch(() => undefined).then((meta) => {
        if (graveCastFaceNames(meta).length > 0) {
          onCardContextMenu?.(at, card, scope);
        } else {
          play();
        }
      });
    }
    : undefined;

  const zoneCommands = usePlayerZoneCommands(playerId);
  const onLibraryMove = ordered && zoneName === ZoneName.DECK && !readOnly && isLocal && canActFor(playerId) && zoneCommands
    ? (move: LibraryViewMove, picked: readonly { id: string }[]) => {
      const ids = picked.map((c) => Number(c.id)).filter((id) => Number.isFinite(id));
      if (ids.length === 0) {
        return;
      }
      if (move === 'top' || move === 'bottom') {
        for (const step of planLibraryReposition(ids, move)) {
          zoneCommands.moveCards(
            ZoneName.DECK,
            [step.cardId],
            step.to === 'top' ? { zone: ZoneName.DECK, index: 0, reversed: false } : { zone: ZoneName.DECK, reversed: true },
          );
        }
        setSelectedIds(new Set());
        selectionAnchorRef.current = null;
        return;
      }
      const zone = { hand: ZoneName.HAND, graveyard: ZoneName.GRAVE, exile: ZoneName.EXILE }[move];
      zoneCommands.moveCards(ZoneName.DECK, ids, { zone, reversed: false });
      setSelectedIds(new Set());
      selectionAnchorRef.current = null;
    }
    : undefined;

  const { openSeatCardMenu } = useGameDialogsContext();
  const { pending, pickArrowAt, cancel: cancelPick } = usePendingTargetContext();

  const { cardProps: orderedCardProps } = useCardFocus<(typeof cards)[number]>({
    zone: ZoneName.DECK,
    cards,
    orientation: 'horizontal',
    ownerOf: () => playerId,
    labelOf: (card) => cardLabel(t, { name: card.name }),
    previewOf: (card) => ({ name: card.name, scryfallId: card.scryfallId }),
    selectedIds,
    onSelectIds: setSelectedIds,
    onActivate: readOnly ? undefined : (_card, element) => pickArrowAt(element),
    onMove: onCardMove,
    onOpenMenu: () => undefined,
  });
  const cardMenuKind = typeof seatZone === 'object' ? 'zoneView' : CARD_MENU_KIND[zoneName];
  const onCardContextMenu = !readOnly && cardMenuKind
    ? (at: { x: number; y: number }, card: { id: string; name: string }, scope: ZoneViewCardScope) => {
      openSeatCardMenu({
        kind: cardMenuKind,
        playerId,
        zone: zoneName,
        cardId: card.id,
        cardName: card.name,
        x: at.x,
        y: at.y,
        viewCardIds: scope.shownIds,
        columnCardIds: scope.columnIds,
      });
    }
    : undefined;

  if (ordered) {
    return (
      <ZoneRevealPanel
        title={title}
        cards={cards}
        labels={cards.map((c) => {
          const libraryPos = Number(c.id);
          if (!Number.isFinite(libraryPos)) {
            return '';
          }
          if (libraryPos <= 0) {
            return t('ZoneView.position.top');
          }
          if (libraryPos >= count - 1) {
            return t('ZoneView.position.bottom');
          }
          return String(libraryPos + 1);
        })}
        onCardPointerDown={onOrderedCardPointerDown}
        onCardClick={onOrderedCardClick}
        onClearSelection={!readOnly && isLocal ? () => {
          setSelectedIds(new Set());
          selectionAnchorRef.current = null;
        } : undefined}
        onSelectAll={!readOnly && isLocal ? () => setSelectedIds(new Set(cards.map((c) => c.id))) : undefined}
        dropRef={panelDropRef}
        draggingCardIds={draggingCardIds}
        cardInteraction={orderedCardProps}
        onMove={onLibraryMove}
        selectedIds={selectedIds}
        onClose={() => handleClose(false)}
      />
    );
  }

  return (
    <ZoneViewPanel
      title={title}
      library={cards}
      showShuffleOnClose={!readOnly && offersShuffleOnClose(view)}
      onClose={handleClose}
      onCardPointerDown={onCardPointerDown}
      onCardContextMenu={onCardContextMenu}
      onCardActivate={readOnly ? undefined : (_card, element) => pickArrowAt(element)}
      onCardDoubleClick={onCardDoubleClick}
      onCardMove={onCardMove}
      onEscapeCancel={() => {
        if (!pending) {
          return false;
        }
        cancelPick();
        return true;
      }}
      dropRef={panelDropRef}
      draggingCardIds={draggingCardIds}
      selectedIds={selectedIds}
      onSelectedIdsChange={setSelectedIds}
      cardOwner={{ playerId, zone: zoneName }}
      playableIds={playableIds}
      reasonLabels={reasonLabels}
      targetingLocked={targetingLocked}
    />
  );
}

function dropPriority(view: ZoneViewTarget): number {
  switch (view.zoneName) {
    case ZoneName.DECK:
      return isOrderedView(view) ? SEAT_DROP_PRIORITY.revealDialog : SEAT_DROP_PRIORITY.librarySearchDialog;
    case ZoneName.SIDEBOARD:
      return SEAT_DROP_PRIORITY.sideboardDialog;
    default:
      return SEAT_DROP_PRIORITY.pileViewDialog;
  }
}

function useZoneViewSelection(playerId: number, zoneName: string, cards: readonly { id: string }[]) {
  const game = useGameSelectionState();
  const [localKeys, setLocalKeys] = useState<ReadonlySet<string>>(EMPTY_SELECTION);
  const selectedCardKeys = game?.selectedCardKeys ?? localKeys;
  const setSelectedCardKeys = game?.setSelectedCardKeys ?? setLocalKeys;

  const keyOf = useCallback((id: string) => makeCardKey(playerId, zoneName, Number(id)), [playerId, zoneName]);
  const selectedIds = useMemo(
    () => new Set(cards.filter((c) => selectedCardKeys.has(keyOf(c.id))).map((c) => c.id)),
    [cards, selectedCardKeys, keyOf],
  );
  const setSelectedIds = useCallback(
    (ids: ReadonlySet<string>) => {
      setSelectedCardKeys(ids.size === 0 ? EMPTY_SELECTION : new Set([...ids].map(keyOf)));
    },
    [setSelectedCardKeys, keyOf],
  );

  const shownKeys = useRef<string[]>([]);
  shownKeys.current = cards.map((c) => keyOf(c.id));
  useEffect(
    () => () => {
      const shown = new Set(shownKeys.current);
      setSelectedCardKeys((prev) => {
        if (![...prev].some((key) => shown.has(key))) {
          return prev;
        }
        const kept = new Set([...prev].filter((key) => !shown.has(key)));
        return kept.size === 0 ? EMPTY_SELECTION : kept;
      });
    },
    [setSelectedCardKeys],
  );

  return { selectedIds, setSelectedIds };
}

export default ZoneViewDialog;
