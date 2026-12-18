import { memo } from 'react';
import { useTranslation } from 'react-i18next';

import { CounterToken, counterLabel } from '../ui/SeatCard/CounterToken';

/**
 * Read-only list of a card's counters for the info panel: the battlefield token plus its wording
 * ("3 charge counters"). Tokens size from `--card-width`, so the wrapper sets a panel-sized value.
 */
export const CardCounterList = memo(function CardCounterList({
  counters,
  tokenCardWidth = '90px',
}: {
  counters?: readonly { id: number; value: number; counterType?: string }[];
  /** The `--card-width` the tokens size from: smaller where room is tight. */
  tokenCardWidth?: string;
}) {
  const { t } = useTranslation();
  const shown = (counters ?? []).filter((c) => c.value > 0 && !!c.counterType);
  if (shown.length === 0) {
    return null;
  }
  return (
    <ul
      aria-label={t('SeatCard.allCounters')}
      data-counter-list="true"
      className="m-0 flex w-full shrink-0 list-none flex-wrap gap-x-3 gap-y-1 p-0 text-[11.5px] text-text-primary"
      style={{ '--card-width': tokenCardWidth } as React.CSSProperties}
    >
      {shown.map((c) => (
        <li key={`${c.id}-${c.counterType ?? ''}`} className="flex items-center gap-1.5">
          <CounterToken type={c.counterType ?? ''} value={c.value} />
          <span>{counterLabel(t, c.counterType ?? '', c.value)}</span>
        </li>
      ))}
    </ul>
  );
});
