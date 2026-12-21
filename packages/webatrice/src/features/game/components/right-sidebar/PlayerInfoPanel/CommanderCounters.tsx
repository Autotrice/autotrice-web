import { useTranslation } from 'react-i18next';

import { cx } from '@app/utils';

import { isCommanderCounter } from '../../ui/GameBoardCell/usePlayerSeatViewModel';
import type { CommanderCounterViewModel } from '../../ui/PlayerBoard/playerBoard.types';
import { usePlayerSeatContext } from '../../ui/PlayerBoard/PlayerSeatContext';
import { GAME_FOCUS_RING } from '../../ui/focusRing';

export { isCommanderCounter };

const stepClass = cx(
  'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-ui-sm text-[10px] leading-none text-text-muted',
  'hover:bg-bg-elevated hover:text-text-primary',
  GAME_FOCUS_RING,
);

/**
 * Extracts a short, distinguishable chip label for the narrow seat rail while keeping the
 * full card/owner description in tooltips and aria-labels.
 *   - "Kenrith, the Returned King (Alex)" -> "Alex"
 *   - "Atraxa, Praetors' Voice" -> "Tax" (when single commander) or first word
 */
function shortDamageTarget(target: string): string {
  const ownerMatch = /\(([^)]+)\)\s*$/.exec(target);
  return ownerMatch ? ownerMatch[1] : target.split(',')[0];
}

/**
 * The seat's poison counter, plus its Commander-rules state: monarch and initiative badges and
 * the commander-tax and commander-damage counters (the owner can step them by 1, Shift-click
 * for 5, or click the value to set it directly). Every game has poison counters (CR 122.1f,
 * 704.5c), so poison shows in every format; the rest shows only in Commander-rules games.
 */
export default function CommanderCounters() {
  const { t } = useTranslation();
  const { seat, commanderCounters, isSelf, counterCommands, openCounterPrompt } = usePlayerSeatContext();

  const commanderRules = seat.commanderRules === true;
  const monarch = commanderRules && seat.monarch;
  const initiative = commanderRules && seat.initiative;
  const formatCounters = commanderRules
    ? commanderCounters
    : commanderCounters.filter((c) => c.kind === 'poison');
  // On opponents, hide zero-count poison/commander-damage chips so the narrow seat rail keeps
  // every pile (hand, library, graveyard, exile, command zone) visible without clipping.
  const visibleCounters = isSelf
    ? formatCounters
    : formatCounters.filter((c) => c.kind === 'tax' || c.count > 0);
  const taxCount = visibleCounters.filter((c) => c.kind === 'tax').length;

  if (!monarch && !initiative && visibleCounters.length === 0) {
    return null;
  }

  const fullLabel = (counter: CommanderCounterViewModel) => {
    if (counter.kind === 'poison') {
      return t('CommanderCounters.poison');
    }
    if (counter.kind === 'tax') {
      return t('CommanderCounters.tax', { card: counter.target ?? '' });
    }
    return t('CommanderCounters.damage', { source: counter.target ?? '' });
  };

  // Hover text: what the chip counts (and which commander for damage), the value and the lethal threshold.
  const describe = (counter: CommanderCounterViewModel) => {
    if (counter.kind === 'poison') {
      return t('CommanderCounters.poisonTitle', { count: counter.count });
    }
    if (counter.kind === 'tax') {
      return t('CommanderCounters.taxTitle', { card: counter.target ?? '', count: counter.count });
    }
    return t('CommanderCounters.damageTitle', { source: counter.target ?? '', count: counter.count });
  };

  const compactLabel = (counter: CommanderCounterViewModel) => {
    if (counter.kind === 'poison') {
      return t('CommanderCounters.poisonShort');
    }
    if (counter.kind === 'tax') {
      return taxCount > 1 && counter.target
        ? counter.target.split(',')[0]
        : t('CommanderCounters.taxShort');
    }
    return shortDamageTarget(counter.target ?? '');
  };

  return (
    <div
      role="group"
      aria-label={commanderRules ? t('CommanderCounters.label') : t('CommanderCounters.poisonGroupLabel')}
      className="flex shrink-0 flex-wrap justify-center gap-0.5 text-[10px] leading-[1.35] text-text-primary"
    >
      {monarch && (
        <span className="rounded-ui-sm border border-accent/60 bg-accent-soft/50 px-1 py-0 font-medium" data-testid="seat-monarch">
          {t('CommanderCounters.monarch')}
        </span>
      )}
      {initiative && (
        <span className="rounded-ui-sm border border-accent/60 bg-accent-soft/50 px-1 py-0 font-medium" data-testid="seat-initiative">
          {t('CommanderCounters.initiative')}
        </span>
      )}
      {visibleCounters.map((counter) => {
        const text = fullLabel(counter);
        const short = compactLabel(counter);
        const danger = (counter.kind === 'damage' && counter.count >= 15)
          || (counter.kind === 'poison' && counter.count >= 7);
        return (
          <span
            key={counter.id}
            data-testid={`commander-counter-${counter.kind}`}
            className={cx(
              'flex max-w-full items-center gap-0.5 rounded-ui-sm border px-1 py-0',
              danger
                ? 'border-status-error/70 bg-status-error/10'
                : counter.kind === 'damage' && counter.count > 0
                  ? 'border-status-error/35 bg-bg-elevated/60'
                  : 'border-border-subtle bg-bg-elevated/40',
            )}
            title={isSelf ? t('CommanderCounters.titleEditable', { description: describe(counter) }) : describe(counter)}
          >
            {isSelf && (
              <button
                type="button"
                className={stepClass}
                aria-label={t('CommanderCounters.decrement', { counter: text })}
                onClick={(e) => counterCommands.increment(counter.id, e.shiftKey ? -5 : -1)}
              >
                −
              </button>
            )}
            {isSelf ? (
              <button
                type="button"
                className={cx('flex min-w-0 items-center gap-0.5 rounded-ui-sm px-0.5 hover:bg-bg-elevated', GAME_FOCUS_RING)}
                aria-label={t('CommanderCounters.set', { counter: text, count: counter.count })}
                onClick={() => openCounterPrompt({ counterId: counter.id, label: text, currentValue: counter.count })}
              >
                <span className="truncate text-text-muted">{short}</span>
                <span className="font-semibold tabular-nums">{counter.count}</span>
              </button>
            ) : (
              <>
                <span className="truncate text-text-muted">{short}</span>
                <span className="font-semibold tabular-nums">{counter.count}</span>
              </>
            )}
            {isSelf && (
              <button
                type="button"
                className={stepClass}
                aria-label={t('CommanderCounters.increment', { counter: text })}
                onClick={(e) => counterCommands.increment(counter.id, e.shiftKey ? 5 : 1)}
              >
                +
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}
