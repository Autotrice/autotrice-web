import { useTranslation } from 'react-i18next';
import { Gamepad2 } from 'lucide-react';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { cx } from '@app/utils';

import { useTurnControl } from '../../hooks/useTurnControl';
import { playerName } from '../../utils/playerName';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { useTestPlayerCommands } from '../ui/GameBoardCell/useTestPlayerCommands';
import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';

/**
 * Turn control (CR 722, "Mindslaver" effects): tells the controlled player who has their turn, and the controller
 * whose seat they are playing. The seat switches by itself; the controller may step back to their own seat for the
 * choices that stay theirs (a draw offer, a rewind vote) and return.
 */
export default function TurnControlStatus() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const { setActingPlayer } = useTestPlayerCommands(gameId);
  const readOnly = useGameReadOnly();
  const { controllerId, controlledPlayerId, actingAsControlled, ownPlayerId } = useTurnControl(gameId);
  const otherId = controllerId ?? controlledPlayerId;
  const other = useAppSelector((state) =>
    gameId != null && otherId !== undefined ? games.Selectors.getPlayer(state, gameId, otherId) : undefined);

  if (readOnly || otherId === undefined || !other || ownPlayerId === undefined) {
    return null;
  }

  const name = playerName(other, t);
  // Switches between the own seat (pass it) and the controlled one.
  const actAs = (playerId: number) => setActingPlayer(playerId === ownPlayerId ? undefined : playerId);
  return (
    <span
      data-testid="turn-control-status"
      role="status"
      className={cx(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border border-warning bg-warning/15 px-2 py-0.5',
        'text-[11.5px] font-semibold text-warning',
      )}
    >
      <Gamepad2 size={12} aria-hidden />
      {controllerId !== undefined ? (
        <span>{t('TurnControl.controlledBy', { name })}</span>
      ) : (
        <>
          <span>{t('TurnControl.controlling', { name })}</span>
          <button
            type="button"
            className={cx('rounded-ui-sm font-bold underline', GAME_FOCUS_RING)}
            onClick={() => actAs(actingAsControlled ? ownPlayerId : otherId)}
          >
            {actingAsControlled ? t('TurnControl.actAsSelf') : t('TurnControl.actAsControlled', { name })}
          </button>
        </>
      )}
    </span>
  );
}
