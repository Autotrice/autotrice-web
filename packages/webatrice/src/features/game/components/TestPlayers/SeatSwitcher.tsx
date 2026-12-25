import { useTranslation } from 'react-i18next';
import { FlaskConical } from 'lucide-react';

import { cx } from '@app/utils';

import { useGameId } from '../ui/GameIdContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { useTestPlayers } from '../../hooks/useTestPlayers';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { playerName } from '../../utils/playerName';

/**
 * Admin-only (Autotrice/autotrice#2325): which seat the admin acts as, their own or a test player they seated.
 * While a test player is picked every game command carries its id, and the board shows its side.
 */
export default function SeatSwitcher() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const readOnly = useGameReadOnly();
  const { enabled, ownPlayerId, actingPlayerId, controlled, actAs } = useTestPlayers(gameId);

  if (!enabled || readOnly || controlled.length === 0 || ownPlayerId == null) {
    return null;
  }

  const acting = actingPlayerId != null ? controlled.find((p) => p.properties.playerId === actingPlayerId) : undefined;
  const selected = acting ? actingPlayerId! : ownPlayerId;

  return (
    <label
      data-testid="seat-switcher"
      data-acting-test-player={acting ? 'true' : undefined}
      className={cx(
        'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] font-semibold',
        acting ? 'border-warning bg-warning/15 text-warning' : 'border-border-subtle bg-bg-elevated text-text-secondary',
      )}
    >
      <FlaskConical size={12} aria-hidden />
      <span>{t('TestPlayers.actingAs')}</span>
      <select
        aria-label={t('TestPlayers.actingAsLabel')}
        className={cx('max-w-[160px] truncate rounded-ui-sm bg-transparent font-bold text-current', GAME_FOCUS_RING)}
        value={selected}
        onChange={(event) => actAs(Number(event.target.value))}
      >
        <option value={ownPlayerId}>{t('TestPlayers.yourSeat')}</option>
        {controlled.map((player) => (
          <option key={player.properties.playerId} value={player.properties.playerId}>
            {t('TestPlayers.option', { name: playerName(player, t) })}
          </option>
        ))}
      </select>
    </label>
  );
}
