import { useEffect, useRef } from 'react';
import { cx } from '@app/utils';

import { anchorOf, useCardPreviewActions } from '../CardPreviewContext';
import { LandManaCircle } from '../SeatCard/ManaIndicator';
import {
  isLandCard,
  type LandManaIndicator,
  type WubrgColor,
} from '../SeatCard/manaIndicators';
import { resolveLandMana } from '../SeatCard/legacyManaFallback';
import { GAME_FOCUS_RING } from '../focusRing';
import type { SeatCardMeta } from './useSeatCardMetadata';

const BASIC_FALLBACK_COLOR: Readonly<Record<string, WubrgColor>> = {
  plains: 'W',
  island: 'U',
  swamp: 'B',
  mountain: 'R',
  forest: 'G',
};

export function resolveChipLandMana(
  cardName: string,
  meta: SeatCardMeta | undefined,
  cardMetaByName?: ReadonlyMap<string, SeatCardMeta>,
): LandManaIndicator | null {
  const effectiveMeta = meta ?? cardMetaByName?.get(cardName);
  if (effectiveMeta && isLandCard(cardName, effectiveMeta)) {
    const ctxMap = cardMetaByName ?? new Map<string, SeatCardMeta>([[cardName, effectiveMeta]]);
    const resolved = resolveLandMana({ name: cardName }, effectiveMeta, {
      cardMetaByName: ctxMap,
      ownBattlefield: [],
    });
    if (resolved) {
      return resolved;
    }
  }
  const basic = BASIC_FALLBACK_COLOR[cardName.toLowerCase()];
  if (basic) {
    return { colors: [basic], dynamic: false };
  }
  return null;
}

export interface PickerCardRef {
  name: string;
  scryfallId?: string;
  pt?: string;
  annotation?: string;
}

export interface PickerCardChipProps {
  card: PickerCardRef;
  meta?: SeatCardMeta;
  cardMetaByName?: ReadonlyMap<string, SeatCardMeta>;
  /** Displayed button text (defaults to `card.name`). */
  label?: string;
  /** Render the divided land mana circle when the card is a land (defaults to true). */
  showLandMana?: boolean;
  active?: boolean;
  className?: string;
  onClick?: () => void;
}

const DEFAULT_CHIP = cx(
  'inline-flex items-center gap-1.5 rounded-ui-sm border border-border-subtle bg-bg-base px-2 py-1',
  'text-[11px] font-semibold text-text-primary hover:border-accent hover:bg-bg-elevated',
  GAME_FOCUS_RING,
);

const ACTIVE_CHIP = 'border-accent bg-accent/20 text-accent';

/**
 * Interactive option button for a card inside in-game picker banners.
 * - Shows a divided `<LandManaCircle>` for lands (Triomes, shocks, duals, basics) so all colors are visible at a glance.
 * - Triggers the game's native hover card preview (`CardPreviewPane` + floating `HoverCardZoom`) on hover/focus.
 */
export function PickerCardChip({
  card,
  meta,
  cardMetaByName,
  label,
  showLandMana = true,
  active = false,
  className,
  onClick,
}: PickerCardChipProps) {
  const { setHoveredCard, endHover } = useCardPreviewActions();
  const isHoveredRef = useRef(false);

  const resolvedMeta = meta ?? cardMetaByName?.get(card.name);
  const landMana = showLandMana ? resolveChipLandMana(card.name, resolvedMeta, cardMetaByName) : null;

  useEffect(
    () => () => {
      if (isHoveredRef.current) {
        isHoveredRef.current = false;
        endHover();
      }
    },
    [endHover],
  );

  const previewPayload = {
    name: card.name,
    scryfallId: card.scryfallId || resolvedMeta?.scryfallId,
    pt: card.pt ?? resolvedMeta?.pt,
    annotation: card.annotation,
  };

  const handleEnter = (el: HTMLElement) => {
    isHoveredRef.current = true;
    setHoveredCard(previewPayload, anchorOf(el));
  };

  const handleLeave = () => {
    if (isHoveredRef.current) {
      isHoveredRef.current = false;
      endHover();
    }
  };

  return (
    <button
      type="button"
      className={cx(DEFAULT_CHIP, active && ACTIVE_CHIP, className)}
      onMouseEnter={(e) => handleEnter(e.currentTarget)}
      onMouseLeave={handleLeave}
      onFocus={(e) => handleEnter(e.currentTarget)}
      onBlur={handleLeave}
      onClick={() => {
        handleLeave();
        onClick?.();
      }}
    >
      {landMana && <LandManaCircle indicator={landMana} size={14} />}
      <span className="truncate">{label ?? card.name}</span>
    </button>
  );
}
