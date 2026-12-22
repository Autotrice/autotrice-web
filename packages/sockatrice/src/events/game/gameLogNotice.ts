import type { Event_GameLogNotice } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

export function gameLogNotice(data: Event_GameLogNotice, meta: GameEventMeta): void {
  WebClient.instance.response.game.gameLogNotice?.(meta.gameId, meta.playerId, data.noticeType, {
    cardId: data.cardId,
    cardName: data.cardName,
    zoneName: data.zoneName,
    value: data.value,
    reason: data.reason,
    sourceCardId: data.sourceCardId,
    remaining: data.remaining,
    limit: data.limit,
    ...(data.revealedCards.length > 0
      ? { revealedCards: data.revealedCards.map((card) => ({ id: card.id, name: card.name, providerId: card.providerId })) }
      : {}),
  });
}
