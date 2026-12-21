import { hasExtension } from '@bufbuild/protobuf';

import type { Event_MoveCard } from '../../generated';
import { Context_Mulligan_ext, Context_UndoDraw_ext } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

export function moveCard(data: Event_MoveCard, meta: GameEventMeta): void {
  // Cockatrice tags an Event_MoveCard triggered by Command_UndoDraw
  // with `Context_UndoDraw` on the surrounding GameEventContext
  // (server_player.cpp:1116). The client uses that flag to log the
  // "X undoes their last draw" line instead of the generic move log
  // (see MessageLogWidget::logUndoDraw). Detect it here so the
  // reducer / listener can branch on it.
  const isUndoDraw =
    meta.context != null && hasExtension(meta.context, Context_UndoDraw_ext);
  // A mulligan's hand→library moves carry `Context_Mulligan` instead: the
  // desktop client suppresses every move line while that context is up
  // (MessageLogWidget::logMoveCard) and logs one mulligan line on the draw.
  // An undo draw wins if a context somehow carries both.
  const isMulligan =
    !isUndoDraw && meta.context != null && hasExtension(meta.context, Context_Mulligan_ext);
  const context = isUndoDraw
    ? { isUndoDraw, isMulligan: false }
    : isMulligan
      ? { isMulligan }
      : undefined;
  WebClient.instance.response.game.cardMoved(meta.gameId, meta.playerId, data, context);
}
