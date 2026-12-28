import { hasExtension } from '@bufbuild/protobuf';

import type { Event_Shuffle } from '../../generated';
import { Context_Mulligan_ext } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

export function shuffle(data: Event_Shuffle, meta: GameEventMeta): void {
  // A mulligan's shuffle carries `Context_Mulligan`: the desktop client
  // suppresses the shuffle line while that context is up
  // (MessageLogWidget::logShuffle). Forward the flag; the reducer still
  // applies the shuffle and only skips the log line.
  const isMulligan =
    meta.context != null && hasExtension(meta.context, Context_Mulligan_ext);
  WebClient.instance.response.game.zoneShuffled(meta.gameId, meta.playerId, data, isMulligan ? true : undefined);
}
