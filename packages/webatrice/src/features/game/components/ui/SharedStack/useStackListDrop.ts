import { useCallback, useEffect, useRef } from 'react';
import { useForkRef } from '@mui/material/utils';

import {
  SEAT_DROP_PRIORITY,
  seatDragOwner,
  type SeatDragSource,
  type SeatDropPoint,
  type SeatDropTarget,
} from '../../../hooks/seatDropPlan';
import type { StackSummaryItem } from '../../TurnBar/stackSummary';
import { useSeatDropZone } from '../SeatDragContext';
import { verticalPileDropIndex } from '../VerticalPile/verticalPile';
import { ITEM_H, PEEK_PX } from './stackPanelLayout';

/** The stack list's top padding (py-2), kept above the newest spell when the list scrolls to it. */
const STACK_LIST_PAD_PX = 8;

/** The stack list as a drop target, scrolled to the newest spell whenever the top of the stack changes. */
export function useStackListDrop(items: readonly StackSummaryItem[], localPlayerId: number | undefined, topKey: string | null) {
  const listRef = useRef<HTMLDivElement>(null);
  const resolveDrop = useCallback(
    ({ pointer }: SeatDropPoint, source: SeatDragSource): SeatDropTarget => {
      const el = listRef.current;
      const owner = seatDragOwner(source);
      const ownerItems = items.filter((item) => item.playerId === owner);
      if (!el || ownerItems.length === 0) {
        return { zone: 'stack', index: -1 };
      }
      const rect = el.getBoundingClientRect();
      const draggedIds = source.zone === 'stack' ? new Set(source.cards.map((c) => c.id)) : null;
      const remaining = draggedIds ? ownerItems.filter((item) => !draggedIds.has(String(item.cardId))) : ownerItems;
      const tops = remaining.map((_, idx) => rect.top + idx * PEEK_PX);
      const index = verticalPileDropIndex(tops, pointer.y, ITEM_H);
      return { zone: 'stack', index };
    },
    [items],
  );
  const dropRef = useSeatDropZone('shared-stack', {
    seatPlayerId: localPlayerId ?? -1,
    acceptsOtherSeats: true,
    priority: SEAT_DROP_PRIORITY.stack,
    resolve: resolveDrop,
  });
  const listDropRef = useForkRef(listRef, dropRef);
  // The newest spell sits at the bottom of the list. When the panel is too short to show every item (a tablet or a
  // foldable), scroll its name to the top of the list whenever the top of the stack changes.
  useEffect(() => {
    const el = listRef.current;
    const cards = el?.querySelectorAll<HTMLElement>('[data-card][data-zone="stack"]');
    const newest = cards?.[cards.length - 1];
    if (el && newest && topKey != null) {
      el.scrollTop += newest.getBoundingClientRect().top - el.getBoundingClientRect().top - STACK_LIST_PAD_PX;
    }
  }, [topKey]);

  return { dropRef, listDropRef };
}
