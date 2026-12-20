import { ZoneName } from '@autotrice/sockatrice';
import type { MoveCardParams } from '@autotrice/sockatrice/generated';

import type { Coordinates, PointerGestureData } from './gamePointerSensor';
import { planHandReorder, planPositionalReorder } from './handReorder';

export type FixedSeatZone = 'hand' | 'battlefield' | 'library' | 'graveyard' | 'exile' | 'stack' | 'sideboard';
export type SeatZone = FixedSeatZone | { kind: 'custom'; name: string };

export interface SeatSlot {
  row: number;
  col: number;
}

export interface SeatDragCard {
  id: string;
  /** Name the player saw when picking the card up; library views compare it to detect a stale view. */
  name?: string;
  slot?: SeatSlot;
  ownerPlayerId?: number;
  printedPT?: string;
  /** Known land classification for hand drags: `false` routes non-land cards to the stack when `playToStack` is on. */
  isLand?: boolean;
}

export interface SeatDragSource extends PointerGestureData {
  kind: 'seat';
  seatPlayerId: number;
  zone: SeatZone;
  cards: readonly SeatDragCard[];
  lenderPlayerId?: number;
}

export type SeatDropTarget =
  | {
    zone: 'battlefield';
    playerId: number;
    slot: SeatSlot;
    grid: { rows: number; cols: number };
    /** FREEFORM: where the dragged card lands, in thousandths of the free area (freeform view only). */
    free?: { x: number; y: number };
  }
  | { zone: 'hand'; index: number; order?: readonly string[] }
  | { zone: 'stack'; index: number }
  | { zone: 'library'; position?: number }
  | { zone: 'graveyard' | 'exile' | 'sideboard' }
  | { zone: 'custom'; name: string };

export interface SeatDropPoint {
  pointer: Coordinates;
  cardOrigin: Coordinates;
}

export interface SeatDropZone {
  kind: 'seat-drop';
  seatPlayerId: number;
  acceptsOtherSeats?: boolean;
  priority: number;
  resolve: (drop: SeatDropPoint, source: SeatDragSource) => SeatDropTarget | null;
}

// FREEFORM: the free position for the i-th card of a drop. Cards after the first fan down and right so a
// multi-card drop doesn't land in one pile.
const FREE_FAN_STEP = 25;
function freeFields(free: { x: number; y: number } | undefined, index: number): { freeX?: number; freeY?: number } {
  if (!free) {
    return {};
  }
  return {
    freeX: Math.min(1000, free.x + index * FREE_FAN_STEP),
    freeY: Math.min(1000, free.y + index * FREE_FAN_STEP),
  };
}

/**
 * A press that drifts less than this (px, per axis) before release is a click, not a move: the card keeps
 * its place. Wider than the 4px that starts a drag, so ordinary hand jitter while clicking never shifts a
 * card (#189); a deliberate drag grabs the card at the offset it was pressed and moves it by the full delta.
 */
export const SEAT_CLICK_SLOP_PX = 8;

/** True when a battlefield card released over its own seat's battlefield barely moved, so it stays put. */
export function isBattlefieldClick(source: SeatDragSource, target: SeatDropTarget, delta: Coordinates): boolean {
  return source.zone === 'battlefield'
    && source.lenderPlayerId == null
    && target.zone === 'battlefield'
    && target.playerId === source.seatPlayerId
    && Math.abs(delta.x) < SEAT_CLICK_SLOP_PX
    && Math.abs(delta.y) < SEAT_CLICK_SLOP_PX;
}

export const SEAT_DROP_PRIORITY = {
  librarySearchDialog: 100,
  pileViewDialog: 90,
  sideboardDialog: 80,
  revealDialog: 70,
  battlefield: 50,
  stack: 40,
  hand: 30,
  library: 20,
  command: 15,
  graveyard: 10,
  exile: 5,
} as const;

export function isSeatDragSource(data: unknown): data is SeatDragSource {
  return (data as SeatDragSource | undefined)?.kind === 'seat';
}

export function isSeatDropZone(data: unknown): data is SeatDropZone {
  return (data as SeatDropZone | undefined)?.kind === 'seat-drop';
}

export function seatDragOwner(source: SeatDragSource): number {
  return source.cards[0]?.ownerPlayerId ?? source.seatPlayerId;
}

export function seatDropAccepts(zone: SeatDropZone, source: SeatDragSource): boolean {
  return zone.acceptsOtherSeats === true || zone.seatPlayerId === seatDragOwner(source);
}

const WIRE_ZONE: Record<FixedSeatZone, (typeof ZoneName)[keyof typeof ZoneName]> = {
  battlefield: ZoneName.TABLE,
  hand: ZoneName.HAND,
  library: ZoneName.DECK,
  graveyard: ZoneName.GRAVE,
  exile: ZoneName.EXILE,
  stack: ZoneName.STACK,
  sideboard: ZoneName.SIDEBOARD,
};

export function seatZoneName(zone: SeatZone): string {
  return typeof zone === 'string' ? WIRE_ZONE[zone] : zone.name;
}

export function intendedBattlefieldSlots(
  cards: readonly SeatDragCard[],
  start: SeatSlot,
  grid: { rows: number; cols: number },
): SeatSlot[] {
  if (cards.length === 0) {
    return [];
  }
  const rows = Math.max(1, grid.rows);
  const cols = Math.max(1, grid.cols);
  const sourceSlots = cards.map((c) => c.slot);
  if (sourceSlots.every((s): s is SeatSlot => s !== undefined)) {
    const first = sourceSlots[0];
    if (sourceSlots.every((s) => s.row === first.row && s.col === first.col)) {
      return cards.map(() => start);
    }
    const minRow = Math.min(...sourceSlots.map((s) => s.row));
    const minCol = Math.min(...sourceSlots.map((s) => s.col));
    return sourceSlots.map((s) => ({
      row: Math.max(0, Math.min(rows - 1, start.row + (s.row - minRow))),
      col: Math.max(0, Math.min(cols - 1, start.col + (s.col - minCol))),
    }));
  }
  const out: SeatSlot[] = [];
  let index = start.row * cols + start.col;
  for (let i = 0; i < cards.length; i++, index++) {
    const wrapped = index % (cols * rows);
    out.push({ row: Math.floor(wrapped / cols), col: wrapped % cols });
  }
  return out;
}

export interface SeatMoveOptions {
  judge?: boolean;
  playToStack?: boolean;
}

export function planSeatMove(source: SeatDragSource, target: SeatDropTarget, options: SeatMoveOptions = {}): MoveCardParams[] {
  const seat = source.seatPlayerId;
  const owner = seatDragOwner(source);
  if (source.cards.length === 0) {
    return [];
  }
  if (source.lenderPlayerId != null
    && (target.zone !== 'battlefield' || (target.playerId !== seat && !options.judge))) {
    return [];
  }

  if (target.zone === 'battlefield' && source.zone === 'battlefield' && target.playerId === seat && owner === seat) {
    const slots = intendedBattlefieldSlots(source.cards, target.slot, target.grid);
    return source.cards.flatMap((card, i) => {
      const cardId = Number(card.id);
      if (!Number.isFinite(cardId)) {
        return [];
      }
      const slot = slots[i] ?? target.slot;
      return [{
        startPlayerId: seat,
        startZone: ZoneName.TABLE,
        cardsToMove: { card: [{ cardId, ...freeFields(target.free, i) }] },
        targetPlayerId: seat,
        targetZone: ZoneName.TABLE,
        x: slot.col * 3,
        y: slot.row,
      } as MoveCardParams];
    });
  }

  if (target.zone === 'hand' && source.zone === 'hand' && target.order) {
    return planHandReorder(target.order, source.cards.map((card) => card.id), target.index).flatMap(({ cardId, x }) => {
      const id = Number(cardId);
      if (!Number.isFinite(id)) {
        return [];
      }
      return [{
        startPlayerId: seat,
        startZone: ZoneName.HAND,
        cardsToMove: { card: [{ cardId: id }] },
        targetPlayerId: seat,
        targetZone: ZoneName.HAND,
        x,
        y: 0,
        isReversed: false,
      } as MoveCardParams];
    });
  }

  if (source.zone === 'library' && target.zone === 'library' && target.position !== undefined) {
    const positions = source.cards.map((card) => Number(card.id));
    if (positions.some((p) => !Number.isFinite(p))) {
      return [];
    }
    return planPositionalReorder(positions, target.position).map(({ cardId, x }) => ({
      startPlayerId: owner,
      startZone: ZoneName.DECK,
      cardsToMove: { card: [{ cardId }] },
      targetPlayerId: owner,
      targetZone: ZoneName.DECK,
      x,
      y: 0,
      isReversed: false,
    } as MoveCardParams));
  }

  const targetWireZone = target.zone === 'custom' ? target.name : WIRE_ZONE[target.zone];
  const sourceWireZone = seatZoneName(source.zone);
  const reorderable = target.zone === 'hand' || target.zone === 'battlefield';
  if (targetWireZone === sourceWireZone && !reorderable) {
    return [];
  }

  const hiddenSource = source.zone === 'library' || source.zone === 'sideboard';
  const cardIds = source.cards.map((card) => {
    const id = Number(card.id);
    return Number.isFinite(id) ? id : hiddenSource ? 0 : null;
  });
  if (cardIds.some((id) => id === null)) {
    return [];
  }

  // Playing a non-land card from hand onto your own battlefield routes through the stack
  // when `playToStack` is enabled, matching double-click and Play-menu semantics.
  if (options.playToStack && source.zone === 'hand' && target.zone === 'battlefield' && target.playerId === owner) {
    const toStack: number[] = [];
    const toTable: { cardId: number; printedPT?: string }[] = [];
    source.cards.forEach((card, i) => {
      const cardId = cardIds[i] as number;
      // Unknown metadata (isLand undefined) takes the stack: a land can still be moved from there.
      if (card.isLand !== true) {
        toStack.push(cardId);
      } else {
        toTable.push({ cardId, printedPT: card.printedPT });
      }
    });
    const moves: MoveCardParams[] = [];
    if (toStack.length > 0) {
      moves.push({
        startPlayerId: source.lenderPlayerId ?? owner,
        startZone: sourceWireZone,
        cardsToMove: { card: toStack.map((cardId) => ({ cardId })) },
        targetPlayerId: owner,
        targetZone: ZoneName.STACK,
        x: -1,
        y: 0,
        isReversed: false,
      } as MoveCardParams);
    }
    if (toTable.length > 0) {
      moves.push({
        startPlayerId: source.lenderPlayerId ?? owner,
        startZone: sourceWireZone,
        cardsToMove: {
          card: toTable.map(({ cardId, printedPT }) => ({ cardId, ...(printedPT && { pt: printedPT }) })),
        },
        targetPlayerId: target.playerId,
        targetZone: ZoneName.TABLE,
        x: target.slot.col * 3,
        y: target.slot.row,
        isReversed: false,
      } as MoveCardParams);
    }
    return moves;
  }

  const x = (() => {
    switch (target.zone) {
      case 'battlefield':
        return target.slot.col * 3;
      case 'hand':
      case 'stack':
        return target.index;
      case 'sideboard':
        return -1;
      case 'library':
        return target.position ?? 0;
      default:
        return 0;
    }
  })();

  const entersBattlefield = target.zone === 'battlefield' && source.zone !== 'battlefield';
  return [{
    startPlayerId: source.lenderPlayerId ?? owner,
    startZone: sourceWireZone,
    cardsToMove: {
      card: cardIds.map((cardId, i) => {
        const pt = entersBattlefield ? source.cards[i].printedPT : undefined;
        const free = target.zone === 'battlefield' ? freeFields(target.free, i) : {};
        return { cardId: cardId as number, ...(pt && { pt }), ...free };
      }),
    },
    targetPlayerId: target.zone === 'battlefield' ? target.playerId : owner,
    targetZone: targetWireZone,
    x,
    y: target.zone === 'battlefield' ? target.slot.row : 0,
    isReversed: false,
  } as MoveCardParams];
}
