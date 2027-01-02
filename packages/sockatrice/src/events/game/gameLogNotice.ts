import { isFieldSet } from '@bufbuild/protobuf';
import { Event_GameLogNoticeSchema, type Event_GameLogNotice } from '../../generated';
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
    // Proto2 optional: unset reads as 0, which is also a real limit, so only a present field is passed on.
    limit: isFieldSet(data, Event_GameLogNoticeSchema.field.limit) ? data.limit : undefined,
    ...(isFieldSet(data, Event_GameLogNoticeSchema.field.moveNotice) ? { moveNotice: data.moveNotice } : {}),
    // Absent unless another player than the controller resolved it; 0 is a real player id.
    ...(data.resolvedByPlayerId >= 0 && isFieldSet(data, Event_GameLogNoticeSchema.field.resolvedByPlayerId)
      ? { resolvedByPlayerId: data.resolvedByPlayerId } : {}),
    ...(data.revealedCards.length > 0
      ? { revealedCards: data.revealedCards.map((card) => ({ id: card.id, name: card.name, providerId: card.providerId })) }
      : {}),
  });
}
