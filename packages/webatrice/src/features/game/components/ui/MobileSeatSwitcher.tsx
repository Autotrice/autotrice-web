import { Heart } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import type { BoardCell } from '../../hooks/useGameBoardLayout';
import { isLifeCounter } from '../../utils/wireMana';
import { GAME_FOCUS_RING } from './focusRing';

export interface MobileSeatSwitcherProps {
  gameId: number | undefined;
  cells: readonly BoardCell[];
  activeSeatId: number;
  onSelectSeat: (playerId: number) => void;
}

/**
 * Compact horizontal player-board switcher rendered on mobile viewports (<768px)
 * so players can focus one full-screen battlefield at a time and glance at any opponent
 * with a single tap while seeing live life totals and turn ownership.
 */
export default function MobileSeatSwitcher({
  gameId,
  cells,
  activeSeatId,
  onSelectSeat,
}: MobileSeatSwitcherProps) {
  const { t } = useTranslation();
  const players = useAppSelector((state) => (gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined));
  const activePlayerId = useAppSelector((state) => (gameId != null ? games.Selectors.getActivePlayerId(state, gameId) : undefined));

  if (cells.length <= 1) {
    return null;
  }

  return (
    <div
      role="tablist"
      aria-label={t('MobileSeatSwitcher.label')}
      data-testid="mobile-seat-switcher"
      className={cx(
        'flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-border-subtle',
        'bg-bg-surface/95 px-2 py-1.5',
      )}
    >
      {cells.map((cell) => {
        const player = players?.[cell.playerId];
        const lifeCounter = Object.values(player?.counters ?? {}).find(isLifeCounter);
        const life = lifeCounter?.count;
        const handCount = player?.zones[ZoneName.HAND]?.cardCount ?? player?.zones[ZoneName.HAND]?.order.length ?? 0;
        const displayName = cell.isLocal
          ? t('MobileSeatSwitcher.you')
          : (player?.properties.userInfo?.name || t('GameLog.player.number', { id: cell.playerId }));
        const isSelected = cell.playerId === activeSeatId;
        const isTurn = activePlayerId === cell.playerId;

        return (
          <button
            key={cell.playerId}
            type="button"
            role="tab"
            aria-selected={isSelected}
            data-testid={`mobile-seat-tab-${cell.playerId}`}
            onClick={() => onSelectSeat(cell.playerId)}
            className={cx(
              'flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium',
              'board-motion transition-colors touch-manipulation',
              isSelected
                ? 'border-accent bg-accent/20 text-text-primary shadow-sm'
                : 'border-border-subtle bg-bg-elevated/70 text-text-secondary hover:text-text-primary',
              isTurn && !isSelected && 'border-accent/55',
              GAME_FOCUS_RING,
            )}
          >
            {isTurn && (
              <span
                className="h-2 w-2 shrink-0 rounded-full bg-accent"
                title={t('MobileSeatSwitcher.activeTurn')}
                aria-hidden="true"
              />
            )}
            <span className="max-w-[96px] truncate font-semibold">{displayName}</span>
            {life != null && (
              <span
                className="inline-flex items-center gap-0.5 text-[11px] tabular-nums text-text-muted"
                aria-label={t('MobileSeatSwitcher.life', { count: life })}
              >
                <Heart className="h-3 w-3 text-rose-400" aria-hidden="true" />
                {life}
              </span>
            )}
            <span
              className="rounded bg-bg-base/70 px-1 text-[10px] tabular-nums text-text-muted"
              title={t('MobileSeatSwitcher.hand', { count: handCount })}
            >
              {handCount}
            </span>
          </button>
        );
      })}
    </div>
  );
}
