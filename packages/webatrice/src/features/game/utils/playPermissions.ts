import { useMemo } from 'react';
import type { ServerInfo_PlayState } from '@cockatrice/sockatrice/generated';
import { games } from '@cockatrice/datatrice';

import { useAppSelector } from '@app/store';

const NO_IDS: ReadonlySet<string> = new Set();

/**
 * Ids of the cards in `zoneName` of player `cardPlayerId` that the permitted player may play now,
 * from the server's play_state (matched on zone + card_player_id + card_id). Empty without a play_state.
 */
export function playableCardIds(
  playState: ServerInfo_PlayState | undefined,
  cardPlayerId: number,
  zoneName: string,
): ReadonlySet<string> {
  const ids = (playState?.permissions ?? [])
    .filter((p) => p.zone === zoneName && p.cardPlayerId === cardPlayerId && p.cardId >= 0)
    .map((p) => String(p.cardId));
  return ids.length ? new Set(ids) : NO_IDS;
}

/** The cards in this zone the local player may play now. */
export function useLocalPlayableIds(
  gameId: number | undefined,
  cardPlayerId: number,
  zoneName: string,
): ReadonlySet<string> {
  const playState = useAppSelector((state) => {
    if (gameId == null) {
      return undefined;
    }
    const localId = games.Selectors.getLocalPlayerId(state, gameId);
    return localId == null ? undefined : games.Selectors.getPlayer(state, gameId, localId)?.properties.playState;
  });
  return useMemo(() => playableCardIds(playState, cardPlayerId, zoneName), [playState, cardPlayerId, zoneName]);
}
