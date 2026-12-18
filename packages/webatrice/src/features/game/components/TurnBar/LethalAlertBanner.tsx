import { Skull } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { games, type Enriched } from '@cockatrice/datatrice';
import { useAppDispatch, useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useLocalIdentity } from '../../hooks/useLocalIdentity';
import { useGameDialogActions } from '../ui/GameDialogActionsContext';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { GAME_FOCUS_RING } from '../ui/focusRing';

type Translate = ReturnType<typeof useTranslation>['t'];

function formatLethalMessage(
  t: Translate,
  alert: Enriched.LethalAlert,
  isSelf: boolean,
  name: string,
): string {
  if (isSelf) {
    switch (alert.reason) {
      case 'life': return t('LethalAlertBanner.self.life');
      case 'poison': return t('LethalAlertBanner.self.poison');
      case 'commanderDamage': return t('LethalAlertBanner.self.commanderDamage');
      case 'emptyLibrary': return t('LethalAlertBanner.self.emptyLibrary');
    }
  }
  switch (alert.reason) {
    case 'life': return t('LethalAlertBanner.other.life', { name });
    case 'poison': return t('LethalAlertBanner.other.poison', { name });
    case 'commanderDamage': return t('LethalAlertBanner.other.commanderDamage', { name });
    case 'emptyLibrary': return t('LethalAlertBanner.other.emptyLibrary', { name });
  }
}

function formatGameEndMessage(
  t: Translate,
  effect: Enriched.GameEndEffect,
  isSelf: boolean,
  name: string,
): string {
  if (isSelf) {
    return effect.outcome === 'wins'
      ? t('LethalAlertBanner.gameEnd.self.wins', { card: effect.cardName })
      : t('LethalAlertBanner.gameEnd.self.loses', { card: effect.cardName });
  }
  return effect.outcome === 'wins'
    ? t('LethalAlertBanner.gameEnd.other.wins', { name, card: effect.cardName })
    : t('LethalAlertBanner.gameEnd.other.loses', { name, card: effect.cardName });
}

const PILL_CLASS = cx(
  'pointer-events-auto flex flex-wrap items-center gap-2 rounded-ui-md border border-status-error/80',
  'bg-bg-surface/95 px-2.5 py-1.5 text-[12px] font-medium text-text-primary shadow-lg backdrop-blur-sm',
);

const MESSAGE_CLASS = 'flex items-center gap-1.5 text-status-error font-semibold';

const CONCEDE_CLASS = cx(
  'flex h-6 items-center rounded-ui-sm bg-status-error px-2.5 text-[11px] font-semibold',
  'text-white hover:bg-status-error/90 board-motion transition-colors',
  GAME_FOCUS_RING,
);

const DISMISS_CLASS = cx(
  'flex h-6 items-center justify-center rounded-ui-sm px-1.5 text-[11px] text-text-muted',
  'hover:bg-bg-elevated hover:text-text-primary board-motion transition-colors',
  GAME_FOCUS_RING,
);

/**
 * Tier 1 non-blocking crimson alert stack shown at the top-center of the board whenever
 * a player triggers a lethal state-based condition (0 life, 10 poison, 21 commander damage,
 * or drawing from an empty library), or a LosesGame/WinsGame effect names a player.
 * Offers a one-click Concede action to the affected player without locking the board
 * (preserving takebacks and Platinum Angel-style effects).
 */
export default function LethalAlertBanner({ inline = false }: { inline?: boolean }) {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const dispatch = useAppDispatch();
  const { localPlayerId, isSpectator } = useLocalIdentity();
  const { onRequestConcede } = useGameDialogActions();

  const started = useAppSelector((state) =>
    gameId != null ? games.Selectors.isStarted(state, gameId) : false,
  );
  const alerts = useAppSelector((state) =>
    gameId != null ? games.Selectors.getLethalAlerts(state, gameId) : [],
  );
  const gameEndEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGameEndEffects(state, gameId) : [],
  );
  const players = useAppSelector((state) =>
    gameId != null ? games.Selectors.getPlayers(state, gameId) : undefined,
  );

  if (gameId == null || readOnly || !started || (alerts.length === 0 && gameEndEffects.length === 0)) {
    return null;
  }

  const playerName = (playerId: number): string =>
    players?.[playerId]?.properties.userInfo?.name ?? t('GameLog.player.number', { id: playerId });

  const lethalPills = alerts.map((alert) => {
    const isSelf = !isSpectator && alert.playerId === localPlayerId;
    const name = playerName(alert.playerId);
    const message = formatLethalMessage(t, alert, isSelf, name);
    const dismissLabel = isSelf ? t('LethalAlertBanner.dismissSelf') : t('LethalAlertBanner.dismiss');

    return (
      <div
        key={alert.id}
        role="alert"
        aria-live="assertive"
        data-testid="lethal-alert"
        data-lethal-reason={alert.reason}
        data-lethal-player-id={alert.playerId}
        className={PILL_CLASS}
      >
        <span className={MESSAGE_CLASS}>
          <Skull className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </span>
        {isSelf && onRequestConcede && (
          <button
            type="button"
            data-testid="lethal-concede"
            onClick={onRequestConcede}
            className={CONCEDE_CLASS}
          >
            {t('LethalAlertBanner.concede')}
          </button>
        )}
        <button
          type="button"
          data-testid="lethal-dismiss"
          aria-label={dismissLabel}
          title={dismissLabel}
          onClick={() => dispatch(games.Actions.lethalAlertDismissed({ gameId, id: alert.id }))}
          className={DISMISS_CLASS}
        >
          {isSelf ? t('LethalAlertBanner.dismissSelf') : '×'}
        </button>
      </div>
    );
  });

  const gameEndPills = gameEndEffects.map((effect) => {
    const isSelf = !isSpectator && effect.playerId === localPlayerId;
    const name = playerName(effect.playerId);
    const message = formatGameEndMessage(t, effect, isSelf, name);
    const dismissLabel = isSelf ? t('LethalAlertBanner.dismissSelf') : t('LethalAlertBanner.dismiss');
    // The notice is advisory: only the local player's own loss offers a concede, and only they can take it.
    const canConcede = isSelf && effect.outcome === 'loses' && onRequestConcede;

    return (
      <div
        key={effect.id}
        role="alert"
        aria-live="assertive"
        data-testid="game-end-effect"
        data-game-end-outcome={effect.outcome}
        data-game-end-player-id={effect.playerId}
        className={PILL_CLASS}
      >
        <span className={MESSAGE_CLASS}>
          <Skull className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{message}</span>
        </span>
        {canConcede && (
          <button
            type="button"
            data-testid="game-end-concede"
            onClick={onRequestConcede}
            className={CONCEDE_CLASS}
          >
            {t('LethalAlertBanner.concede')}
          </button>
        )}
        <button
          type="button"
          data-testid="game-end-dismiss"
          aria-label={dismissLabel}
          title={dismissLabel}
          onClick={() => dispatch(games.Actions.gameEndEffectDismissed({ gameId, id: effect.id }))}
          className={DISMISS_CLASS}
        >
          {isSelf ? t('LethalAlertBanner.dismissSelf') : '×'}
        </button>
      </div>
    );
  });

  const pills = [...lethalPills, ...gameEndPills];

  if (inline) {
    return <>{pills}</>;
  }

  return (
    <div
      aria-label={t('LethalAlertBanner.label')}
      className="pointer-events-none absolute inset-x-0 top-2.5 z-30 flex flex-col items-center gap-1.5 px-3"
    >
      {pills}
    </div>
  );
}
