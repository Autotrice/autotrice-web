import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { ServerInfo_PlayPermission_Reason as Reason } from '@autotrice/sockatrice/generated';
import type { ServerInfo_PlayState } from '@autotrice/sockatrice/generated';
import { games } from '@autotrice/data';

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

type CastableZoneCard = ReturnType<typeof games.Selectors.getCastableZoneCards>[number];

const NO_CASTABLE: readonly CastableZoneCard[] = [];

/** The local player's own exile and graveyard cards that may be cast now, each with the server's reason (if sent). */
export function useLocalCastableCards(gameId: number | undefined): readonly CastableZoneCard[] {
  return useAppSelector((state) => (gameId == null ? NO_CASTABLE : games.Selectors.getCastableZoneCards(state, gameId)));
}

/** Short badge text for a reason. A reason this client does not know reads as "May play". */
function reasonLabel(t: TFunction, reason: Reason): string {
  switch (reason) {
    case Reason.IMPULSE:
      return t('CastableReason.impulse');
    case Reason.FLASHBACK:
      return t('CastableReason.flashback');
    case Reason.ESCAPE:
      return t('CastableReason.escape');
    case Reason.RETRACE:
      return t('CastableReason.retrace');
    case Reason.JUMP_START:
      return t('CastableReason.jumpStart');
    case Reason.DISTURB:
      return t('CastableReason.disturb');
    case Reason.FORETELL:
      return t('CastableReason.foretell');
    case Reason.WARP:
      return t('CastableReason.warp');
    case Reason.ADVENTURE:
      return t('CastableReason.adventure');
    case Reason.PLOT:
      return t('CastableReason.plot');
    case Reason.SUSPEND:
      return t('CastableReason.suspend');
    case Reason.HARMONIZE:
      return t('CastableReason.harmonize');
    case Reason.MAYHEM:
      return t('CastableReason.mayhem');
    default:
      return t('CastableReason.mayPlay');
  }
}

/** Badge text by card id for the castable cards of one zone (cards without a reason get no badge). */
export function useCastableReasonLabels(
  gameId: number | undefined,
  cardPlayerId: number,
  zoneName: string,
): ReadonlyMap<string, string> {
  const { t } = useTranslation();
  const castable = useLocalCastableCards(gameId);
  const localId = useAppSelector((state) => (gameId == null ? undefined : games.Selectors.getLocalPlayerId(state, gameId)));
  return useMemo(() => {
    const labels = new Map<string, string>();
    if (cardPlayerId !== localId) {
      return labels;
    }
    for (const c of castable) {
      if (c.zoneName === zoneName && c.reason !== undefined) {
        labels.set(String(c.cardId), reasonLabel(t, c.reason));
      }
    }
    return labels;
  }, [castable, cardPlayerId, localId, zoneName, t]);
}
