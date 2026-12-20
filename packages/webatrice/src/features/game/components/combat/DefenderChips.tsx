import { useTranslation } from 'react-i18next';

import { cx } from '@app/utils';

import { useCombat } from '../../hooks/useCombat';
import { useCombatPick } from '../../hooks/useCombatPick';
import { GAME_FOCUS_RING } from '../ui/focusRing';

/**
 * One chip per possible defender (opponents and their planeswalkers/battles) during the local
 * player's declare attackers step. Arm a chip, then click your creatures to toggle them attacking
 * that defender; with creatures already selected, a chip click declares all of them at once. Escape disarms.
 */
export default function DefenderChips() {
  const { t } = useTranslation();
  const { enabled, canDeclare, opponents, attackablePermanents } = useCombat();
  const { armed, toggleArm, declareSelected } = useCombatPick({ listen: true });
  if (!enabled || !canDeclare || opponents.length === 0) {
    return null;
  }
  return (
    <span
      role="group"
      aria-label={t('DefenderChips.label')}
      data-testid="defender-chips"
      className="flex flex-wrap items-center gap-1"
    >
      {opponents.map((opponent) => {
        const pressed = armed?.playerId === opponent.id && armed.cardId == null;
        return (
          <button
            key={opponent.id}
            type="button"
            data-testid={`defender-chip-${opponent.id}`}
            aria-pressed={pressed}
            title={t('DefenderChips.chipHint', { name: opponent.name })}
            className={cx(
              'flex h-7 items-center rounded-ui-sm px-2.5 text-[12px] font-medium text-text-primary coarse:h-10',
              'board-motion transition-colors',
              pressed ? 'bg-red-500/40 ring-1 ring-red-400' : 'bg-accent/15 hover:bg-accent/25',
              GAME_FOCUS_RING,
            )}
            onClick={() => {
              if (!declareSelected(opponent.id)) {
                toggleArm(opponent.id);
              }
            }}
          >
            {t('DefenderChips.chip', { name: opponent.name })}
          </button>
        );
      })}
      {attackablePermanents.map((perm) => {
        const pressed = armed?.playerId === perm.playerId && armed.cardId === perm.cardId;
        const displayName = opponents.length > 1 ? `${perm.cardName} (${perm.playerName})` : perm.cardName;
        return (
          <button
            key={`${perm.playerId}:${perm.cardId}`}
            type="button"
            data-testid={`defender-chip-${perm.playerId}-${perm.cardId}`}
            aria-pressed={pressed}
            title={t('DefenderChips.chipHint', { name: displayName })}
            className={cx(
              'flex h-7 items-center rounded-ui-sm px-2.5 text-[12px] font-medium text-text-primary coarse:h-10',
              'board-motion transition-colors',
              pressed ? 'bg-red-500/40 ring-1 ring-red-400' : 'bg-accent/15 hover:bg-accent/25',
              GAME_FOCUS_RING,
            )}
            onClick={() => {
              if (!declareSelected(perm.playerId, perm.cardId)) {
                toggleArm(perm.playerId, perm.cardId);
              }
            }}
          >
            {t('DefenderChips.chip', { name: displayName })}
          </button>
        );
      })}
    </span>
  );
}
