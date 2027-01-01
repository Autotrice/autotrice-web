import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { useAppSelector } from '@app/store';

/** What each stack object targets, by name, keyed `startPlayerId:startCardId`. */
export function useStackTargetsByKey(gameId: number | undefined) {
  const { t } = useTranslation();
  const players = useAppSelector((state) =>
    gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined,
  );
  // Outgoing arrows of each stack object, by the name of what they point at.
  const targetsByKey = useMemo(() => {
    const out = new Map<string, string[]>();
    if (!players) {
      return out;
    }
    for (const owner of Object.values(players)) {
      for (const a of Object.values(owner.arrows ?? {})) {
        if (a.startZone !== ZoneName.STACK) {
          continue;
        }
        const isPlayerTarget = !a.targetZone || a.targetCardId == null || a.targetCardId === -1;
        const target = players[a.targetPlayerId];
        const name = isPlayerTarget
          ? target?.properties.userInfo?.name
          : target?.zones[a.targetZone]?.byId[a.targetCardId]?.name;
        const key = `${a.startPlayerId}:${a.startCardId}`;
        out.set(key, [...(out.get(key) ?? []), name || t('GameLog.player.number', { id: a.targetPlayerId })]);
      }
    }
    return out;
  }, [players, t]);
  return targetsByKey;
}
