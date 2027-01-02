import { ZoneName } from '@autotrice/sockatrice';
import { Enriched } from '../../types';
import { Event_MoveCard, ServerInfo_Card, ServerInfo_CardSchema } from '@autotrice/sockatrice/generated';
import { cloneWith } from '../../common';
import type { GamesState } from './game.interfaces';
import { buildEmptyCard, NOT_EXILED_BY, resetCardState } from './game.reducer.helpers';
import { formatCardMoved, formatCardUndoneDraw, type LogDescriptor } from './messageLog';

export interface MoveIdentity {
  targetZone: string;
  crossesZones: boolean;
  cardId: number;
  newCardId: number;
  sourceCard?: ServerInfo_Card;
  hidden: boolean;
}

export function resolveMoveIdentity(sourceZone: Enriched.ZoneEntry, data: Event_MoveCard): MoveIdentity {
  const { cardId, startPlayerId, startZone, position, targetPlayerId, newCardId } = data;
  const targetZone = data.targetZone || startZone;

  let resolvedCardId = -1;
  if (cardId >= 0) {
    resolvedCardId = cardId;
  } else if (position >= 0 && position < sourceZone.order.length) {
    resolvedCardId = sourceZone.order[position];
  }
  const sourceCard = resolvedCardId >= 0 ? sourceZone.byId[resolvedCardId] : undefined;

  return {
    targetZone,
    crossesZones: startPlayerId !== targetPlayerId || startZone !== targetZone,
    cardId: resolvedCardId,
    newCardId: newCardId >= 0 ? newCardId : resolvedCardId,
    sourceCard,
    hidden: resolvedCardId < 0 && newCardId < 0,
  };
}

/**
 * The face a card shows after a move. It lasts from the stack to the battlefield and while the card stays put; any
 * other move makes a new object with no face. The server never announces that it cleared one, only a new choice.
 */
export function activeFaceAfterMove(card: ServerInfo_Card, startZone: string, targetZone: string): string {
  const kept = startZone === targetZone || (startZone === ZoneName.STACK && targetZone === ZoneName.TABLE);
  return kept ? card.activeFace : '';
}

export function buildMovedCard(move: MoveIdentity, data: Event_MoveCard): ServerInfo_Card {
  const { cardName, x, y, faceDown, newCardProviderId, newCardFoil, freeX, freeY } = data;
  const { sourceCard } = move;
  // DECK-FOIL: the server sends the finish with the name; a face-down card shows none.
  const foil = faceDown ? '' : cardName ? newCardFoil : (sourceCard?.foil ?? '');
  const card = sourceCard
    ? cloneWith(ServerInfo_CardSchema, sourceCard, {
      id: move.newCardId,
      name: cardName || sourceCard.name,
      x, y, faceDown, freeX, freeY, foil,
      providerId: newCardProviderId || sourceCard.providerId,
      counterList: [...sourceCard.counterList],
      // The exiling permanent holds the card only while it stays in exile; the server sends a fresh link if it is exiled again.
      ...(move.crossesZones ? NOT_EXILED_BY : null),
      activeFace: activeFaceAfterMove(sourceCard, data.startZone, move.targetZone),
    })
    : cloneWith(ServerInfo_CardSchema, buildEmptyCard(move.newCardId, cardName, x, y, faceDown, newCardProviderId), {
      freeX, freeY, foil,
    });

  const leavesBattlefield = data.startZone === ZoneName.TABLE && move.targetZone !== ZoneName.TABLE;
  if (leavesBattlefield) {
    return resetCardState(card, move.targetZone === ZoneName.STACK);
  }
  // The server clears the mana summary under the card's old player and id, which can arrive after the move.
  if (faceDown || data.startPlayerId !== data.targetPlayerId) {
    delete card.mana;
  }
  return card;
}

const POSITIONAL_REORDER_ZONES: readonly string[] = [ZoneName.HAND, ZoneName.STACK, ZoneName.GRAVE, ZoneName.EXILE];

export type MovePlacement = 'count-transfer' | 'none' | 'view-reorder' | 'same-zone' | 'between-zones';

export function planMovePlacement(
  move: MoveIdentity,
  sourceZone: Enriched.ZoneEntry,
  data: Event_MoveCard,
): MovePlacement {
  const inOpenView = !move.crossesZones && !!sourceZone.revealedCards && data.position >= 0;
  if (inOpenView) {
    return 'view-reorder';
  }
  if (move.hidden) {
    return move.crossesZones ? 'count-transfer' : 'none';
  }
  if (!move.crossesZones && POSITIONAL_REORDER_ZONES.includes(move.targetZone) && move.cardId >= 0) {
    return 'same-zone';
  }
  return 'between-zones';
}

export type OptimisticReconcile =
  | { kind: 'migrate'; card: ServerInfo_Card }
  | { kind: 'patch'; fields: Pick<ServerInfo_Card, 'x' | 'y' | 'faceDown' | 'freeX' | 'freeY' | 'foil'> };

/** DECK-FOIL: the finish after the server's move: the one it sent, or the known one if it did not name the card. */
function reconciledFoil(known: ServerInfo_Card, moved: ServerInfo_Card): string {
  return moved.faceDown || moved.name ? moved.foil : known.foil;
}

export function planOptimisticReconcile(
  targetZone: Enriched.ZoneEntry | undefined,
  optimisticId: number,
  movedCard: ServerInfo_Card,
): OptimisticReconcile | null {
  if (!targetZone) {
    return null;
  }
  const serverId = movedCard.id;
  const optimisticCard = targetZone.byId[optimisticId];
  if (serverId !== optimisticId && optimisticCard !== undefined && targetZone.byId[serverId] === undefined) {
    return {
      kind: 'migrate',
      card: cloneWith(ServerInfo_CardSchema, optimisticCard, {
        id: serverId,
        x: movedCard.x,
        y: movedCard.y,
        faceDown: movedCard.faceDown,
        freeX: movedCard.freeX,
        freeY: movedCard.freeY,
        name: movedCard.name || optimisticCard.name,
        providerId: movedCard.providerId || optimisticCard.providerId,
        foil: reconciledFoil(optimisticCard, movedCard),
      }),
    };
  }
  const serverCard = targetZone.byId[serverId];
  if (serverCard) {
    return {
      kind: 'patch',
      fields: {
        x: movedCard.x,
        y: movedCard.y,
        faceDown: movedCard.faceDown,
        freeX: movedCard.freeX,
        freeY: movedCard.freeY,
        foil: reconciledFoil(serverCard, movedCard),
      },
    };
  }
  return null;
}

export interface ZoneViewSync {
  removeAt?: number;
  clearTop: boolean;
  insertAt?: number;
}

export function planZoneViewSync(
  move: MoveIdentity,
  sourceZone: Enriched.ZoneEntry,
  targetZone: Enriched.ZoneEntry,
  data: Event_MoveCard,
): ZoneViewSync {
  const { position, startZone, x } = data;
  return {
    removeAt: sourceZone.revealedCards && move.crossesZones && position >= 0 ? position : undefined,
    clearTop: position === 0 && startZone === ZoneName.DECK,
    insertAt: targetZone.revealedCards && move.crossesZones ? x : undefined,
  };
}

export function sweepsArrows(move: MoveIdentity): boolean {
  return move.cardId >= 0 && move.crossesZones;
}

export interface ArrowRef {
  ownerPlayerId: number;
  arrowId: number;
}

export function arrowsTouchingCard(
  games: GamesState,
  gameId: number,
  playerId: number,
  zoneName: string,
  cardId: number,
): ArrowRef[] {
  const refs: ArrowRef[] = [];
  for (const [ownerId, owner] of Object.entries(games.games[gameId]?.players ?? {})) {
    for (const arrow of Object.values(owner.arrows)) {
      const fromCard = arrow.startPlayerId === playerId && arrow.startZone === zoneName && arrow.startCardId === cardId;
      const toCard = arrow.targetPlayerId === playerId && arrow.targetZone === zoneName && arrow.targetCardId === cardId;
      if (fromCard || toCard) {
        refs.push({ ownerPlayerId: Number(ownerId), arrowId: arrow.id });
      }
    }
  }
  return refs;
}

export function planAttachmentReparent(
  move: MoveIdentity,
  data: Event_MoveCard,
): { fromPlayerId: number; fromCardId: number; toPlayerId: number; toCardId: number } | null {
  if (move.cardId < 0 || data.startZone !== ZoneName.TABLE || move.targetZone !== ZoneName.TABLE) {
    return null;
  }
  return {
    fromPlayerId: data.startPlayerId,
    fromCardId: move.cardId,
    toPlayerId: data.targetPlayerId,
    toCardId: move.newCardId,
  };
}

export function cardMovedLogEntry(
  game: Enriched.GameEntry,
  playerId: number,
  data: Event_MoveCard,
  move: MoveIdentity,
  isUndoDraw: boolean,
  isMulligan = false,
): LogDescriptor | null {
  const knownName = move.sourceCard?.name;
  if (isUndoDraw) {
    return formatCardUndoneDraw(game, playerId, knownName ?? data.cardName);
  }
  // A mulligan's move lines are folded into its single mulligan line.
  if (isMulligan) {
    return null;
  }
  return formatCardMoved(game, playerId, { ...data, targetZone: move.targetZone }, { resolvedCardName: knownName ?? '' });
}
