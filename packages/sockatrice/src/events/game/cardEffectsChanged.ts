import type { Event_CardEffectsChanged } from '../../generated';
import type { GameEventMeta } from '../../types/WebSocketConfig';
import { WebClient } from '../../WebClient';

/**
 * The until-end-of-turn summary or the granted keywords of some battlefield cards changed. Each listed card carries
 * its whole new values, so an omitted summary or an empty keyword list means the card has none any more.
 */
export function cardEffectsChanged(data: Event_CardEffectsChanged, meta: GameEventMeta): void {
  WebClient.instance.response.game.cardEffectsChanged?.(
    meta.gameId,
    data.cards.map(({ playerId, cardId, eotBuffs, eotSummary, grantedKeywords, goadedBy, goadedByPlayerIds, mustAttack, mana }) => ({
      playerId,
      cardId,
      eotBuffs,
      ...(eotSummary ? { eotSummary } : {}),
      grantedKeywords: [...grantedKeywords],
      goadedBy: [...goadedBy],
      goadedByPlayerIds: [...goadedByPlayerIds],
      mustAttack: !!mustAttack,
      ...(mana ? { mana } : {}),
    })),
  );
}
