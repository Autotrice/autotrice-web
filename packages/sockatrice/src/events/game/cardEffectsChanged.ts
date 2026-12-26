import type { CardEffectsUpdate } from '../../types/WebClientResponse';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

/**
 * The until-end-of-turn summary or the granted keywords of some battlefield cards changed. Each listed card carries
 * its whole new values, so an omitted summary or an empty keyword list means the card has none any more.
 */
export function cardEffectsChanged(data: { readonly cards: readonly CardEffectsUpdate[] }, meta: GameEventMeta): void {
  WebClient.instance.response.game.cardEffectsChanged?.(
    meta.gameId,
    data.cards.map(({ playerId, cardId, eotBuffs, grantedKeywords }) => ({
      playerId, cardId, eotBuffs, grantedKeywords: [...grantedKeywords],
    })),
  );
}
