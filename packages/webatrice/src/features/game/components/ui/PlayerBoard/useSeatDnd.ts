import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { useForkRef } from '@mui/material/utils';

import { SEAT_DROP_PRIORITY, type SeatDragSource, type FixedSeatZone } from '../../../hooks/seatDropPlan';
import { boardCardKey } from '../../../utils/boardCardKey';
import type { SeatSelection, SeatSelectionApi } from '../../../hooks/useSeatSelection';
import { layoutVerticalPile, verticalPileDropIndex, type VerticalPileOptions } from '../VerticalPile/verticalPile';
import { getBoardMode, isTargetingStackLocked, modeClaimsCardPress } from '../../../hooks/boardInteractionMode';
import { useGameId } from '../GameIdContext';
import { useCanActFor } from '../CardVisualStateContext';
import { useActiveSeatDrag, useSeatDragSource, useSeatDropZone, type SeatDragStart } from '../SeatDragContext';
import type { BattlefieldCardViewModel, PlayerCardViewModel } from './playerBoard.types';

type HandCard = PlayerCardViewModel & Pick<BattlefieldCardViewModel, 'ownerPlayerId'>;
type DragSourceZone = FixedSeatZone;
/** A marquee selection is always within a single zone. */
type Selection = SeatSelection;
type ActiveSeatDrag = NonNullable<ReturnType<typeof useActiveSeatDrag>>;

export interface UseSeatDndArgs {
  seatId: number;
  seatDrag: ActiveSeatDrag | null;
  selection: SeatSelection | null;
  setSelection: SeatSelectionApi['setSelection'];
  resolveAttachPress: (card: HandCard) => boolean;
  arrowPicking?: boolean;
  printedPT: (cardName: string) => string | undefined;
  isLand?: (cardName: string) => boolean | undefined;
  stackDisplayList: readonly PlayerCardViewModel[];
  handDisplayList: readonly PlayerCardViewModel[];
  horizontalHand: boolean;
  handRef: RefObject<HTMLDivElement | null>;
  stackRef: RefObject<HTMLDivElement | null>;
  libraryRef: RefObject<HTMLDivElement | null>;
  graveyardRef: RefObject<HTMLDivElement | null>;
  exileRef: RefObject<HTMLDivElement | null>;
  onCardClick?: (zone: Selection['zone'], card: HandCard, e: PointerEvent, selectionBefore: Selection | null) => void;
  CARD_W_PX: number;
  CARD_H_PX: number;
  stackPileOptions: VerticalPileOptions;
}

export function useSeatDnd({
  seatId,
  seatDrag,
  selection,
  setSelection,
  resolveAttachPress,
  arrowPicking = false,
  printedPT,
  isLand,
  stackDisplayList,
  handDisplayList,
  horizontalHand,
  handRef,
  stackRef,
  libraryRef,
  graveyardRef,
  exileRef,
  onCardClick,
  CARD_W_PX,
  CARD_H_PX,
  stackPileOptions,
}: UseSeatDndArgs) {
  const withPrintedPT = (cards: readonly HandCard[], zone: DragSourceZone): readonly HandCard[] =>
    zone === 'battlefield'
      ? cards
      : cards.map((card) => {
        const pt = printedPT(card.name);
        const land = zone === 'hand' ? isLand?.(card.name) : undefined;
        if (!pt && land === undefined) {
          return card;
        }
        return { ...card, ...(pt ? { printedPT: pt } : {}), ...(land !== undefined ? { isLand: land } : {}) };
      });

  const startPileDragImpl = (
    e: React.PointerEvent<HTMLElement>,
    card: HandCard,
    zone: Exclude<DragSourceZone, 'hand' | 'battlefield' | 'stack'>,
    onRelease?: (event: PointerEvent) => void,
  ) => {
    const cards = withPrintedPT([card], zone);
    if (onRelease) {
      seatDragSources[zone]?.(e, cards, onRelease);
    } else {
      seatDragSources[zone]?.(e, cards);
    }
  };
  const startPileDragRef = useRef(startPileDragImpl);
  startPileDragRef.current = startPileDragImpl;
  const startPileDrag = useCallback(
    (
      e: React.PointerEvent<HTMLElement>,
      card: HandCard,
      zone: Exclude<DragSourceZone, 'hand' | 'battlefield' | 'stack'>,
      onRelease?: (event: PointerEvent) => void,
    ) => startPileDragRef.current(e, card, zone, onRelease),
    [],
  );

  /** True if this specific card is currently part of an active drag.
   *  Only returns true after the pointer has moved past the threshold —
   *  a click that never becomes a drag doesn't hide its source. */
  const isDragging = useCallback(
    (key: string, zone: DragSourceZone) =>
      seatDrag?.zone === zone && seatDrag.cards.some((c) => boardCardKey(c, seatId) === key),
    [seatDrag, seatId],
  );

  /**
   * Where a Shift-click range starts: the card the last plain or Ctrl/Cmd press
   * selected. A Shift press extends from it but does not move it, so repeated
   * Shift-clicks re-extend from the same card.
   */
  const selectionAnchor = useRef<{ zone: Selection['zone']; id: string } | null>(null);

  // An emptied selection, or one that moved to another zone, leaves no anchor behind.
  useEffect(() => {
    if (selectionAnchor.current && (!selection || selection.ids.size === 0 || selection.zone !== selectionAnchor.current.zone)) {
      selectionAnchor.current = null;
    }
  }, [selection]);

  /** The ordered display list a Shift-click range can run over; only hand and stack have one. */
  const orderedZoneIds = (zone: DragSourceZone): readonly string[] | null => {
    if (zone === 'hand') {
      return handDisplayList.map((c) => c.id);
    }
    if (zone === 'stack') {
      return stackDisplayList.map((c) => c.id);
    }
    return null;
  };

  /** The inclusive display-order range between two ids, or null when either is not in the list. */
  const idsBetween = (order: readonly string[], from: string, to: string): string[] | null => {
    const start = order.indexOf(from);
    const end = order.indexOf(to);
    if (start < 0 || end < 0) {
      return null;
    }
    return order.slice(Math.min(start, end), Math.max(start, end) + 1);
  };

  /**
   * The ids a Shift press on `cardId` selects, or null when it is not a range press (no ordered list, or
   * nothing to range from). The anchor is used while its card is still in the zone; otherwise the range
   * starts at the zone's first selected card.
   */
  const shiftRange = (zone: DragSourceZone, cardId: string): string[] | null => {
    const ordered = orderedZoneIds(zone);
    if (!ordered) {
      return null;
    }
    const anchor = selectionAnchor.current;
    let from = anchor?.zone === zone && ordered.includes(anchor.id) ? anchor.id : null;
    if (from == null && selection?.zone === zone) {
      from = ordered.find((id) => selection.ids.has(id)) ?? null;
    }
    return from == null ? null : idsBetween(ordered, from, cardId);
  };

  /** Ctrl/Cmd toggle shared by the single-card press path and a multi-selection group release. */
  const toggleCardInSelection = (zone: Selection['zone'], cardId: string, current: Selection) => {
    const nextIds = new Set(current.ids);
    if (nextIds.has(cardId)) {
      nextIds.delete(cardId);
    } else {
      nextIds.add(cardId);
    }
    if (nextIds.size === 0) {
      setSelection(null);
    } else {
      setSelection({ zone, ids: nextIds });
    }
    selectionAnchor.current = { zone, id: cardId };
  };

  const releaseCardPress = (zone: DragSourceZone, card: HandCard, e: PointerEvent) => {
    const clickedCardKey = boardCardKey(card, seatId);
    const clickedCardIdNum = Number(card.id);
    if (zone === 'battlefield' && Number.isFinite(clickedCardIdNum) && resolveAttachPress(card)) {
      return;
    }
    if (
      zone === 'hand' ||
      zone === 'battlefield' ||
      zone === 'stack'
    ) {
      // Ctrl (Windows/Linux) / ⌘ (Mac) adds to or toggles the
      // multi-selection instead of replacing it — matches
      // Cockatrice desktop's `Qt::ControlModifier` branch in
      // `AbstractCardItem::mousePressEvent` (line 294-295).
      //
      // Cockatrice technically allows the selection to span
      // multiple zones (drag filters back down to same-zone), but
      // our Selection shape is single-zoned (used to gate drag +
      // context-menu bulk actions), so Ctrl+Click in a DIFFERENT
      // zone replaces the selection with a new single-card set
      // rooted in the clicked zone. Same-zone Ctrl+Click toggles.
      const isCtrl = e.ctrlKey || e.metaKey;
      // Shift extends the selection to a range over the zone's display order,
      // anchored on the last pressed card. Without a same-zone anchor (or an
      // ordered list, as on the battlefield) it falls back to a plain press.
      const range = e.shiftKey && !isCtrl ? shiftRange(zone, clickedCardKey) : null;
      if (range) {
        setSelection({ zone, ids: new Set(range) });
      } else if (isCtrl && selection && selection.zone === zone) {
        toggleCardInSelection(zone, clickedCardKey, selection);
      } else {
        setSelection({
          zone,
          ids: new Set([clickedCardKey]),
        });
        selectionAnchor.current = { zone, id: clickedCardKey };
      }
      onCardClick?.(zone, card, e, selection);
    }
  };

  const gameId = useGameId();
  const canActFor = useCanActFor();
  const handDragSource = useSeatDragSource(`seat-${seatId}-hand`, {
    seatPlayerId: seatId,
    zone: 'hand',
    canMoveFor: canActFor,
  });
  const stackDragSource = useSeatDragSource(`seat-${seatId}-stack`, {
    seatPlayerId: seatId,
    zone: 'stack',
    canMoveFor: canActFor,
  });
  const graveyardDragSource = useSeatDragSource(`seat-${seatId}-graveyard`, {
    seatPlayerId: seatId,
    zone: 'graveyard',
    canMoveFor: canActFor,
  });
  const exileDragSource = useSeatDragSource(`seat-${seatId}-exile`, {
    seatPlayerId: seatId,
    zone: 'exile',
    canMoveFor: canActFor,
  });
  const battlefieldDragSource = useSeatDragSource(`seat-${seatId}-battlefield`, {
    seatPlayerId: seatId,
    canMoveFor: canActFor,
    zone: 'battlefield',
  });
  const libraryDragSource = useSeatDragSource(`seat-${seatId}-library`, {
    seatPlayerId: seatId,
    zone: 'library',
    canMoveFor: canActFor,
  });
  const seatDragSources: Partial<Record<DragSourceZone, SeatDragStart>> = {
    battlefield: battlefieldDragSource,
    library: libraryDragSource,
    hand: handDragSource,
    stack: stackDragSource,
    graveyard: graveyardDragSource,
    exile: exileDragSource,
  };

  const movedGroup = (card: HandCard, zone: Selection['zone'], zoneCards: readonly HandCard[]): readonly HandCard[] | null => {
    if (!selection || selection.zone !== zone || !selection.ids.has(boardCardKey(card, seatId))) {
      return null;
    }
    const ownerOf = (c: HandCard) => c.ownerPlayerId ?? seatId;
    return zoneCards.filter((c) => selection.ids.has(boardCardKey(c, seatId)) && ownerOf(c) === ownerOf(card));
  };

  const startSeatCardDragImpl = (
    e: React.PointerEvent<HTMLElement>,
    card: HandCard,
    zone: Selection['zone'],
    zoneCards: readonly HandCard[],
  ) => {
    if (arrowPicking) {
      return;
    }
    // While the active board mode owns the press (a defender is armed, or an attack is picked for
    // blocking), a press on the local player's own battlefield card only feeds that pick: no drag,
    // selection change or click-to-play tap. A drag elsewhere never cancels a pending target pick.
    // While an arrow target pick is active, also block starting drags from hand or stack so spells
    // and lands cannot be cast mid-target.
    if (zone === 'battlefield' && modeClaimsCardPress(getBoardMode(gameId), card.ownerPlayerId ?? seatId)) {
      return;
    }
    if ((zone === 'hand' || zone === 'stack') && isTargetingStackLocked(gameId)) {
      return;
    }
    const start = seatDragSources[zone];
    if (!start) {
      return;
    }
    const group = movedGroup(card, zone, zoneCards);
    if (group && selection) {
      start(e, withPrintedPT(group, zone), group.length === 1
        ? (up) => releaseCardPress(zone, card, up)
        // A release in place keeps the whole group for a plain click, and toggles
        // just the pressed card on Ctrl/Cmd, as the single-card path does. A real
        // drag never reaches here: it hands the group to the drag source instead.
        : (up) => {
          const range = up.shiftKey && !up.ctrlKey && !up.metaKey ? shiftRange(zone, boardCardKey(card, seatId)) : null;
          if (range) {
            // Shift on a card already in the group re-ranges from the anchor, so the range can shrink.
            setSelection({ zone, ids: new Set(range) });
          } else if (up.ctrlKey || up.metaKey) {
            toggleCardInSelection(zone, boardCardKey(card, seatId), selection);
          }
          onCardClick?.(zone, card, up, selection);
        });
    } else {
      start(e, withPrintedPT([card], zone), (up) => releaseCardPress(zone, card, up));
    }
  };
  const startSeatCardDragRef = useRef(startSeatCardDragImpl);
  startSeatCardDragRef.current = startSeatCardDragImpl;
  const startSeatCardDrag = useCallback(
    (
      e: React.PointerEvent<HTMLElement>,
      card: HandCard,
      zone: Selection['zone'],
      zoneCards: readonly HandCard[],
    ) => startSeatCardDragRef.current(e, card, zone, zoneCards),
    [],
  );

  const keyboardMoveSource = (card: HandCard, zone: Selection['zone'], zoneCards: readonly HandCard[]): SeatDragSource | null => {
    const cards = withPrintedPT(movedGroup(card, zone, zoneCards) ?? [card], zone);
    if (!cards.every((c) => canActFor(c.ownerPlayerId ?? seatId))) {
      return null;
    }
    return { kind: 'seat', seatPlayerId: seatId, zone, cards };
  };

  const stackDropRef = useSeatDropZone(`seat-${seatId}-stack`, {
    seatPlayerId: seatId,
    priority: SEAT_DROP_PRIORITY.stack,
    resolve: ({ pointer }, source) => {
      const stackEl = stackRef.current;
      if (!stackEl) {
        return null;
      }
      const rect = stackEl.getBoundingClientRect();
      const layoutCount = stackDisplayList.length - (source.zone === 'stack' ? source.cards.length : 0);
      const { positions } = layoutVerticalPile(layoutCount, rect.width, rect.height, CARD_W_PX, CARD_H_PX, stackPileOptions);
      const index = verticalPileDropIndex(positions.map((pos) => rect.top + pos.y), pointer.y, CARD_H_PX);
      return { zone: 'stack', index };
    },
  });
  const handDropRef = useSeatDropZone(`seat-${seatId}-hand`, {
    seatPlayerId: seatId,
    priority: SEAT_DROP_PRIORITY.hand,
    resolve: ({ pointer }, source) => {
      const dragged = new Set(source.zone === 'hand' ? source.cards.map((c) => c.id) : []);
      const rects: DOMRect[] = [];
      handRef.current?.querySelectorAll<HTMLElement>('[data-card][data-zone="hand"]').forEach((el) => {
        const id = el.dataset.cardId;
        if (id && !dragged.has(id)) {
          rects.push(el.getBoundingClientRect());
        }
      });
      const index = horizontalHand
        ? rects.filter((r) => pointer.x > r.left + r.width / 2).length
        : verticalPileDropIndex(rects.map((r) => r.top), pointer.y, CARD_H_PX);
      return { zone: 'hand', index, order: handDisplayList.map((c) => c.id) };
    },
  });
  const libraryDropRef = useSeatDropZone(`seat-${seatId}-library`, {
    seatPlayerId: seatId,
    priority: SEAT_DROP_PRIORITY.library,
    resolve: () => ({ zone: 'library' }),
  });
  const graveyardDropRef = useSeatDropZone(`seat-${seatId}-graveyard`, {
    seatPlayerId: seatId,
    priority: SEAT_DROP_PRIORITY.graveyard,
    resolve: () => ({ zone: 'graveyard' }),
  });
  const exileDropRef = useSeatDropZone(`seat-${seatId}-exile`, {
    seatPlayerId: seatId,
    priority: SEAT_DROP_PRIORITY.exile,
    resolve: () => ({ zone: 'exile' }),
  });
  const stackZoneRef = useForkRef(stackRef, stackDropRef);
  const handZoneRef = useForkRef(handRef, handDropRef);
  const libraryZoneRef = useForkRef(libraryRef, libraryDropRef);
  const graveyardZoneRef = useForkRef(graveyardRef, graveyardDropRef);
  const exileZoneRef = useForkRef(exileRef, exileDropRef);

  return {
    startPileDrag,
    isDragging,
    startSeatCardDrag,
    keyboardMoveSource,
    stackZoneRef,
    handZoneRef,
    libraryZoneRef,
    graveyardZoneRef,
    exileZoneRef,
  };
}
