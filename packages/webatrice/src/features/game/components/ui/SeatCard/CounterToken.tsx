import { memo, useId, useState, type CSSProperties, type KeyboardEvent, type SyntheticEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';

import { COUNTER_LABEL_KEYS, counterDefinition, fallbackFor, normalizeCounterType, OVERFLOW_COLOUR } from './counterRegistry';
import { MANA_GLYPHS } from './manaGlyphs';

export interface CounterTokenCounter {
  id: number;
  value: number;
  counterType?: string;
}

const TOKEN_SIZE = 'calc(var(--card-width, 72px) * 0.22)';
// Inset so the ring stays inside the token's own square: the left-edge stack is overflow-hidden and clipped an outer ring.
const RING = 'inset 0 0 0 1.5px #fff, inset 0 0 3px 1.5px rgba(0, 0, 0, 0.5)';

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** Localized "3 charge counters" text for a counter type and count; shared by the token title and the info panel. */
export function counterLabel(t: TFunction, type: string, value: number): string {
  const name = counterDefinition(type) ? t(COUNTER_LABEL_KEYS[normalizeCounterType(type) as keyof typeof COUNTER_LABEL_KEYS]) : type;
  return t('SeatCard.counterTokenLabel', { count: value, type: name });
}

/** Round counter token: registry glyph (or the two-letter fallback), with a count badge above 1. */
export const CounterToken = memo(function CounterToken({
  type,
  value,
  style,
}: {
  type: string;
  value: number;
  style?: CSSProperties;
}) {
  const { t } = useTranslation();
  const definition = counterDefinition(type);
  const label = counterLabel(t, type, value);
  const fallback = definition?.glyph ? null : fallbackFor(type);
  const glyph = definition?.glyph ?? null;

  return (
    <div
      data-counter-type={type}
      data-counter-fallback={fallback ? 'true' : undefined}
      role="img"
      title={label}
      aria-label={label}
      className="relative flex shrink-0 items-center justify-center rounded-full text-white"
      style={{
        width: TOKEN_SIZE,
        height: TOKEN_SIZE,
        backgroundColor: definition?.colour ?? fallback?.colour,
        boxShadow: RING,
        ...(fallback ? { outline: '1.5px dashed #fff', outlineOffset: '-3px' } : null),
        ...style,
      }}
    >
      {glyph?.kind === 'lucide' && (
        <glyph.icon aria-hidden="true" strokeWidth={2.5} style={{ width: '50%', height: '50%' }} />
      )}
      {glyph?.kind === 'mana' && (
        <svg
          aria-hidden="true"
          viewBox={MANA_GLYPHS[glyph.id].viewBox}
          fill="currentColor"
          style={{ width: '48%', height: '48%' }}
        >
          <path d={MANA_GLYPHS[glyph.id].d} />
        </svg>
      )}
      {fallback && (
        <span
          aria-hidden="true"
          className="font-bold leading-none"
          style={{ fontSize: 'calc(var(--card-width, 72px) * 0.11)' }}
        >
          {fallback.letters}
        </span>
      )}
      {value > 1 && (
        <span
          aria-hidden="true"
          data-counter-count="true"
          className="absolute bottom-[1px] right-[1px] rounded-full bg-black px-[2px] font-bold leading-none tabular-nums text-white"
          style={{ fontSize: 'calc(var(--card-width, 72px) * 0.1)', boxShadow: '0 0 0 1px #fff' }}
        >
          {value}
        </span>
      )}
    </div>
  );
});

/**
 * Grey "+N" token for the counters beyond the visible stack. It is a button inside a
 * `pointer-events-none` container on a card with click and drag handlers, so it takes pointer
 * events itself and stops them from reaching the card. Opens a panel over the card art listing
 * every token; Escape or a second press closes it.
 */
export const CounterOverflow = memo(function CounterOverflow({
  hidden,
  counters,
}: {
  hidden: number;
  counters: readonly CounterTokenCounter[];
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const label = t('SeatCard.moreCounters', { count: hidden });
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  return (
    <>
      <button
        type="button"
        data-counter-overflow="true"
        title={label}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        className={[
          'pointer-events-auto flex shrink-0 cursor-pointer items-center justify-center rounded-full border-0 p-0',
          'font-bold leading-none tabular-nums text-white',
        ].join(' ')}
        style={{
          width: TOKEN_SIZE,
          height: TOKEN_SIZE,
          backgroundColor: OVERFLOW_COLOUR,
          boxShadow: RING,
          fontSize: 'calc(var(--card-width, 72px) * 0.1)',
        }}
        onPointerDown={stop}
        onMouseDown={stop}
        onKeyDown={onKeyDown}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        {t('SeatCard.moreCountersBadge', { count: hidden })}
      </button>
      {open && (
        <div
          id={panelId}
          role="group"
          aria-label={t('SeatCard.allCounters')}
          data-counter-panel="true"
          className={[
            'pointer-events-auto absolute left-full top-0 z-10 ml-1 flex flex-wrap content-start gap-1',
            'overflow-y-auto rounded bg-over-art-backdrop p-1',
          ].join(' ')}
          style={{
            width: 'calc(var(--card-width, 72px) * 0.6)',
            maxHeight: 'calc(var(--card-height, 102px) * 0.6)',
          }}
          onPointerDown={stop}
          onMouseDown={stop}
          onClick={stop}
          onKeyDown={onKeyDown}
        >
          {counters.map((c) => (
            <CounterToken key={`${c.id}-${c.counterType}`} type={c.counterType ?? ''} value={c.value} />
          ))}
        </div>
      )}
    </>
  );
});
