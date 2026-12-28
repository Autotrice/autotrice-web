import { useState, type ReactNode } from 'react';

import { ScryfallImageSize } from '@autotrice/data';
import { useNameImages } from '@app/hooks';
import { getScryfallUrlByExactName, getScryfallUrlById } from '@app/services';
import { cx } from '@app/utils';

export type UndoRowKind = 'card' | 'draw' | 'mana' | 'phase' | 'other';

/** Cardless backgrounds, one subtle gradient per kind, all from theme tokens. */
const DEFAULT_BACKGROUND: Record<UndoRowKind, string> = {
  card: 'bg-gradient-to-br from-bg-elevated to-bg-sunken',
  draw: 'bg-gradient-to-br from-info/30 to-bg-sunken',
  mana: 'bg-gradient-to-br from-success/30 to-bg-sunken',
  phase: 'bg-gradient-to-br from-accent-secondary/25 to-bg-sunken',
  other: 'bg-gradient-to-br from-warning/25 to-bg-sunken',
};

interface Props {
  kind: UndoRowKind;
  testId: string;
  /** Card whose art fills the row; omitted for rows with no card. */
  cardName?: string;
  /** The printing's Scryfall id; preferred over the name for the picture. */
  providerId?: string;
  /** Actor's display name; its initial shows in the badge. */
  actor?: string;
  disabled: boolean;
  /** The row would be undone by the pending rewind. */
  inRange: boolean;
  /** Screen-reader text for a row in the pending rewind range. */
  rangeLabel?: string;
  children: ReactNode;
}

/**
 * Fixed-height row whose background is the card's art crop (lazy-loaded, covered and centred) under a dark scrim,
 * or a themed gradient when there is no card or the image fails to load.
 */
export default function UndoRowShell({ kind, testId, cardName, providerId, actor, disabled, inRange, rangeLabel, children }: Props) {
  const [failed, setFailed] = useState(false);
  // The picture is looked up by name: draw again once the name resolves to a printing.
  useNameImages();
  let art: string | undefined;
  if (cardName && !failed) {
    art = providerId
      ? getScryfallUrlById(providerId, ScryfallImageSize.ArtCrop)
      : getScryfallUrlByExactName(cardName, ScryfallImageSize.ArtCrop);
  }
  return (
    <li
      data-testid={testId}
      data-row-kind={kind}
      data-art={art ? 'card' : 'default'}
      data-in-range={inRange ? 'true' : undefined}
      className={cx(
        'group relative isolate flex h-12 shrink-0 items-center justify-between gap-2 overflow-hidden rounded-ui-sm border px-2',
        'board-motion transition-colors focus-within:border-accent hover:border-accent',
        DEFAULT_BACKGROUND[kind],
        inRange ? 'border-warning ring-1 ring-warning' : 'border-border-subtle',
        disabled ? 'saturate-50' : '',
      )}
    >
      {art && (
        <img
          src={art}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          data-testid={testId.replace('undo-row', 'undo-art')}
          onError={() => setFailed(true)}
          className={cx(
            'absolute inset-0 -z-20 h-full w-full object-cover object-center',
            disabled ? 'opacity-60' : '',
          )}
        />
      )}
      <span
        aria-hidden="true"
        className={cx(
          '-z-10 absolute inset-0 bg-gradient-to-r from-bg-base/95 via-bg-base/85 to-bg-base/60',
          'group-hover:from-bg-base/90 group-focus-within:from-bg-base/90',
          disabled ? 'bg-bg-base/30' : '',
        )}
      />
      {actor && (
        <span
          aria-hidden="true"
          title={actor}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent
            text-[10px] font-bold uppercase text-on-accent"
        >
          {actor.replace(/^#/, '').charAt(0)}
        </span>
      )}
      {children}
      {inRange && rangeLabel && <span className="sr-only">{rangeLabel}</span>}
    </li>
  );
}
