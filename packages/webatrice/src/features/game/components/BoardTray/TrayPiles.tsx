import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Copy, Layers, Skull, Sparkles, type LucideIcon } from 'lucide-react';
import { ZoneName } from '@autotrice/sockatrice';

import { cx } from '@app/utils';

import { usePlayerSeatContext } from '../ui/PlayerBoard/PlayerSeatContext';
import { anchorOf, useCardPreviewActions } from '../ui/CardPreviewContext';
import { useGameDialogActions } from '../ui/GameDialogActionsContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { useGameId } from '../ui/GameIdContext';
import { useSeatPiles, type PileName, type SeatPile } from '../ui/ZoneStack/useSeatPiles';
import CommandZonePile from '../ui/ZoneStack/CommandZonePile';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import { useIsReplay } from '../../hooks/useIsReplay';
import { withTouchTap } from '../../hooks/touchGesture';

const ICON: Record<PileName, LucideIcon> = { library: Layers, graveyard: Skull, exile: Sparkles };

const ROW_BASE_CLASS = cx(
  'flex min-h-0 w-full items-center gap-2 rounded-ui-sm border border-border-subtle bg-bg-sunken px-2',
  'text-[12px] text-text-secondary hover:border-accent/60 board-motion transition-colors select-none',
  GAME_FOCUS_RING,
);

function PileRow({ pile, playerId, compactHeight }: { pile: SeatPile; playerId: number; compactHeight: boolean }) {
  const { setHoveredCard } = useCardPreviewActions();
  const Icon = ICON[pile.name];
  return (
    <>
      <div
        ref={pile.ref}
        data-pile-count={pile.count}
        data-drag-source
        data-arrow-anchor-owner={pile.arrowAnchorZone ? String(playerId) : undefined}
        data-arrow-anchor-zone={pile.arrowAnchorZone}
        {...pile.pileProps}
        // Only the library top zooms on a finger tap (#574): a graveyard or exile tap opens the zone view instead.
        onPointerDown={pile.topCard && pile.name === 'library' && !pile.pileProps.onClick
          ? withTouchTap(pile.onPointerDown, (el) => setHoveredCard(pile.topCard ?? null, anchorOf(el)))
          : pile.onPointerDown}
        onMouseEnter={pile.topCard ? () => setHoveredCard(pile.topCard) : undefined}
        title={pile.label}
        className={cx(ROW_BASE_CLASS, compactHeight ? 'h-[32px]' : 'h-[40px]')}
        style={{
          cursor: pile.onPointerDown ? 'grab' : pile.pileProps.onClick ? 'pointer' : undefined,
          touchAction: pile.onPointerDown ? 'none' : undefined,
        }}
      >
        <Icon size={13} className="text-text-muted" aria-hidden />
        <span className="flex-1 truncate text-left">{pile.zoneLabel}</span>
        <span className="font-semibold tabular-nums text-text-primary">{pile.count}</span>
      </div>
      {pile.popup}
    </>
  );
}

export default function TrayPiles() {
  const { t } = useTranslation();
  const readOnly = useGameReadOnly();
  const { playerId, seat, zones, menuShortcut, openZoneView } = usePlayerSeatContext();
  const { library, graveyard, exile } = useSeatPiles();
  const { onRequestViewSideboard } = useGameDialogActions();
  const isReplay = useIsReplay(useGameId());
  const sideboardKeys = menuShortcut('game.viewSideboard');
  const sideboardCount = zones.sideboard.cardCount ?? 0;
  const sideboardLabel = t('ZoneStack.pile', { zone: t('BoardTray.sideboard'), count: sideboardCount });
  const compactHeight = !!seat.commanderRules;
  const rowHeight = compactHeight ? 'h-[32px]' : 'h-[40px]';

  // A replay can show the recorded sideboard read-only: the dialog lists a hidden
  // zone's recorded cards there and sends no dump, shuffle or move command.
  const openSideboard = () => openZoneView({ playerId, zoneName: ZoneName.SIDEBOARD });
  const onSideboardKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if ((event.key === 'Enter' || event.key === ' ') && !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault();
      event.stopPropagation();
      openSideboard();
    }
  };
  const sideboardContents = (
    <>
      <Copy size={13} className="text-text-muted" aria-hidden />
      <span className="flex-1 truncate text-left">{t('BoardTray.sideboard')}</span>
      <span className="font-semibold tabular-nums text-text-primary">{sideboardCount}</span>
    </>
  );

  return (
    <div className="flex w-[clamp(104px,9vw,124px)] shrink-0 flex-col gap-1">
      <PileRow pile={library} playerId={playerId} compactHeight={compactHeight} />
      <PileRow pile={graveyard} playerId={playerId} compactHeight={compactHeight} />
      <PileRow pile={exile} playerId={playerId} compactHeight={compactHeight} />
      <CommandZonePile compact />
      {isReplay ? (
        <div
          data-replay-zone-view={ZoneName.SIDEBOARD}
          role="button"
          tabIndex={0}
          onClick={openSideboard}
          onKeyDown={onSideboardKeyDown}
          title={sideboardLabel}
          aria-label={sideboardLabel}
          aria-keyshortcuts={sideboardKeys.keyShortcuts || undefined}
          className={cx(ROW_BASE_CLASS, rowHeight)}
        >
          {sideboardContents}
        </div>
      ) : (
        <button
          type="button"
          onClick={onRequestViewSideboard}
          disabled={readOnly}
          title={sideboardLabel}
          aria-label={sideboardLabel}
          aria-keyshortcuts={sideboardKeys.keyShortcuts || undefined}
          className={cx(
            ROW_BASE_CLASS,
            rowHeight,
            'disabled:cursor-not-allowed disabled:opacity-45',
          )}
        >
          {sideboardContents}
        </button>
      )}
    </div>
  );
}
