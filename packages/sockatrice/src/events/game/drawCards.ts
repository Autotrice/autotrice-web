import { hasExtension } from '@bufbuild/protobuf';

import type { Event_DrawCards } from '../../generated';
import { Context_Mulligan_ext } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

export function drawCards(data: Event_DrawCards, meta: GameEventMeta): void {
  // A mulligan's draw carries `Context_Mulligan`: the desktop client logs
  // one "shuffles their deck and draws a new hand" line instead of the draw
  // line (MessageLogWidget::logDrawCards). Forward the flag; the listener
  // does the wording.
  const isMulligan =
    meta.context != null && hasExtension(meta.context, Context_Mulligan_ext);
  WebClient.instance.response.game.cardsDrawn(meta.gameId, meta.playerId, data, isMulligan ? true : undefined);
}
