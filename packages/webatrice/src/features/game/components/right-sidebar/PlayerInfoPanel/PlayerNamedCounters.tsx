import { useTranslation } from 'react-i18next';

import { cx } from '@app/utils';

import type { PlayerNamedCounterViewModel } from '../../ui/PlayerBoard/playerBoard.types';
import { usePlayerSeatContext } from '../../ui/PlayerBoard/PlayerSeatContext';
import { GAME_FOCUS_RING } from '../../ui/focusRing';

/** Known player counters get a short human label; anything else keeps its server name. */
const KNOWN_COUNTER_LABEL_KEYS: Record<string, string> = {
  energy: 'PlayerNamedCounters.energy',
  experience: 'PlayerNamedCounters.experience',
  ticket: 'PlayerNamedCounters.ticket',
  rad: 'PlayerNamedCounters.rad',
};

/** "Some Counter" -> "some-counter", for a stable per-counter test id. */
export function kebabCounterName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const chipClass = cx(
  'flex max-w-full items-center gap-0.5 rounded-ui-sm border border-border-subtle bg-bg-elevated/40 px-1 py-0',
);

/** Presentational half, so the chip variants are testable without a seat. */
export function PlayerNamedCounterChips({
  counters,
  isSelf,
  openCounterPrompt,
}: {
  counters: readonly PlayerNamedCounterViewModel[];
  isSelf: boolean;
  openCounterPrompt: (params: { counterId: number; label: string; currentValue: number }) => void;
}) {
  const { t } = useTranslation();
  if (counters.length === 0) {
    return null;
  }
  return (
    <div
      role="group"
      aria-label={t('PlayerNamedCounters.label')}
      className="flex shrink-0 flex-wrap justify-center gap-0.5 text-[10px] leading-[1.35] text-text-primary"
    >
      {counters.map((counter) => {
        const labelKey = KNOWN_COUNTER_LABEL_KEYS[counter.name.toLowerCase()];
        const label = labelKey ? t(labelKey) : counter.name;
        const title = t('PlayerNamedCounters.title', { name: label, count: counter.count });
        const counterSlug = kebabCounterName(counter.name);
        const content = (
          <>
            <span className="truncate text-text-muted">{label}</span>
            <span className="font-semibold tabular-nums">{counter.count}</span>
          </>
        );
        return isSelf ? (
          <button
            key={counter.id}
            type="button"
            data-testid={`player-counter-${counterSlug}`}
            data-counter-name={counter.name}
            title={title}
            aria-label={title}
            className={cx(chipClass, GAME_FOCUS_RING, 'hover:bg-bg-elevated')}
            onClick={() => openCounterPrompt({ counterId: counter.id, label: counter.name, currentValue: counter.count })}
          >
            {content}
          </button>
        ) : (
          <span
            key={counter.id}
            data-testid={`player-counter-${counterSlug}`}
            data-counter-name={counter.name}
            title={title}
            aria-label={title}
            className={chipClass}
          >
            {content}
          </span>
        );
      })}
    </div>
  );
}

/** The seat's named player counters (energy, experience, ticket, rad, ...). Renders nothing without them. */
export default function PlayerNamedCounters() {
  const { namedCounters, isSelf, openCounterPrompt } = usePlayerSeatContext();
  return <PlayerNamedCounterChips counters={namedCounters} isSelf={isSelf} openCounterPrompt={openCounterPrompt} />;
}
