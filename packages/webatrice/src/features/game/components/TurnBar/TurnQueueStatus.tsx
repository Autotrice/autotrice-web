import { FastForward, SkipForward } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useGameId } from '../ui/GameIdContext';

const NONE: readonly number[] = [];

const chipClass = cx(
  'flex h-7 shrink-0 items-center gap-1 rounded-ui-sm border border-border-subtle bg-bg-elevated px-1.5 coarse:h-10',
  'text-[11.5px] text-text-primary',
);

/** Collapses a list of player ids into `[id, count]` pairs in first-seen order (a player skipping two turns appears twice). */
export function countPlayerIds(ids: readonly number[]): [number, number][] {
  const counts = new Map<number, number>();
  for (const id of ids) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return [...counts];
}

/**
 * Turn-queue status in the turn bar: the extra turns still to come (next first) and the turns players will skip,
 * from the server snapshot. Renders nothing while both queues are empty.
 */
export default function TurnQueueStatus() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const extra = useAppSelector((state) => (gameId != null ? games.Selectors.getExtraTurnPlayers(state, gameId) : NONE));
  const skip = useAppSelector((state) => (gameId != null ? games.Selectors.getSkipTurnPlayers(state, gameId) : NONE));
  const seated = useAppSelector((state) =>
    gameId != null ? games.Selectors.getSeatedPlayers(state, gameId) : undefined,
  );

  if (extra.length === 0 && skip.length === 0) {
    return null;
  }
  const nameOf = (playerId: number) => {
    const player = seated?.find((p) => p.properties.playerId === playerId);
    return player?.properties.userInfo?.name ?? t('GameLog.player.number', { id: playerId });
  };
  const extraLabel = extra.map(nameOf).join(', ');
  const skipLabel = countPlayerIds(skip)
    .map(([id, n]) => (n > 1 ? t('TurnQueueStatus.skipCount', { name: nameOf(id), count: n }) : nameOf(id)))
    .join(', ');

  return (
    <div className="flex min-w-0 shrink-0 items-center gap-1.5" role="group" aria-label={t('TurnQueueStatus.label')}>
      {extra.length > 0 && (
        <span
          className={chipClass}
          title={t('TurnQueueStatus.extraTitle', { names: extraLabel })}
          data-testid="turn-queue-extra"
        >
          <FastForward className="h-3.5 w-3.5 shrink-0 text-accent" aria-hidden="true" />
          <span className="sr-only">{t('TurnQueueStatus.extra')} </span>
          <span className="max-w-[140px] truncate font-medium">{extraLabel}</span>
        </span>
      )}
      {skip.length > 0 && (
        <span
          className={chipClass}
          title={t('TurnQueueStatus.skipTitle', { names: skipLabel })}
          data-testid="turn-queue-skip"
        >
          <SkipForward className="h-3.5 w-3.5 shrink-0 text-status-warning" aria-hidden="true" />
          <span className="sr-only">{t('TurnQueueStatus.skip')} </span>
          <span className="max-w-[140px] truncate font-medium">{skipLabel}</span>
        </span>
      )}
    </div>
  );
}
