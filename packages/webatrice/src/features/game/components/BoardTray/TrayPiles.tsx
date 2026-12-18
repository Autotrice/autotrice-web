import { useTranslation } from 'react-i18next';
import { Copy, Layers, Skull, Sparkles, type LucideIcon } from 'lucide-react';

import { cx } from '@app/utils';

import { usePlayerSeatContext } from '../ui/PlayerBoard/PlayerSeatContext';
import { useCardPreviewActions } from '../ui/CardPreviewContext';
import { useGameDialogActions } from '../ui/GameDialogActionsContext';
import { useGameReadOnly } from '../ui/GameReadOnlyContext';
import { useGameViewportContext } from '../ui/GameViewportContext';
import { useSeatPiles, type PileName, type SeatPile } from '../ui/ZoneStack/useSeatPiles';
import CommandZonePile from '../ui/ZoneStack/CommandZonePile';
import { GAME_FOCUS_RING } from '../ui/focusRing';

const ICON: Record<PileName, LucideIcon> = { library: Layers, graveyard: Skull, exile: Sparkles };

const ROW_BASE_CLASS = cx(
  'flex min-h-0 items-center gap-2 rounded-ui-sm border border-border-subtle bg-bg-sunken px-2',
  'text-[12px] text-text-secondary hover:border-accent/60 board-motion transition-colors select-none',
  GAME_FOCUS_RING,
);

function PileRow({
  pile,
  playerId,
  compactHeight,
  mobile,
}: {
  pile: SeatPile;
  playerId: number;
  compactHeight: boolean;
  mobile: boolean;
}) {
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
        onPointerDown={pile.onPointerDown}
        onMouseEnter={pile.topCard ? () => setHoveredCard(pile.topCard) : undefined}
        title={pile.label}
        className={cx(
          ROW_BASE_CLASS,
          mobile
            ? 'h-8 w-auto shrink-0 px-1.5'
            : cx('w-full', compactHeight ? 'h-[32px]' : 'h-[40px]'),
        )}
        style={{
          cursor: pile.onPointerDown ? 'grab' : pile.pileProps.onClick ? 'pointer' : undefined,
          touchAction: pile.onPointerDown ? 'none' : undefined,
        }}
      >
        <Icon size={13} className="text-text-muted" aria-hidden />
        <span className={cx('flex-1 truncate text-left', mobile && 'hidden')}>{pile.zoneLabel}</span>
        <span className="font-semibold tabular-nums text-text-primary">{pile.count}</span>
      </div>
      {pile.popup}
    </>
  );
}

export default function TrayPiles() {
  const { t } = useTranslation();
  const readOnly = useGameReadOnly();
  const { isMobile } = useGameViewportContext();
  const { playerId, seat, zones, menuShortcut } = usePlayerSeatContext();
  const { library, graveyard, exile } = useSeatPiles();
  const { onRequestViewSideboard } = useGameDialogActions();
  const sideboardKeys = menuShortcut('game.viewSideboard');
  const sideboardCount = zones.sideboard.cardCount ?? 0;
  const sideboardLabel = t('ZoneStack.pile', { zone: t('BoardTray.sideboard'), count: sideboardCount });
  const compactHeight = !!seat.commanderRules;

  return (
    <div
      data-testid="tray-piles"
      className={cx(
        'flex shrink-0 gap-1',
        isMobile
          ? 'min-w-0 flex-1 flex-row items-center overflow-x-auto'
          : 'w-[clamp(104px,9vw,124px)] flex-col',
      )}
    >
      <PileRow pile={library} playerId={playerId} compactHeight={compactHeight} mobile={isMobile} />
      <PileRow pile={graveyard} playerId={playerId} compactHeight={compactHeight} mobile={isMobile} />
      <PileRow pile={exile} playerId={playerId} compactHeight={compactHeight} mobile={isMobile} />
      <CommandZonePile compact />
      <button
        type="button"
        onClick={onRequestViewSideboard}
        disabled={readOnly}
        title={sideboardLabel}
        aria-label={sideboardLabel}
        aria-keyshortcuts={sideboardKeys.keyShortcuts || undefined}
        className={cx(
          ROW_BASE_CLASS,
          isMobile
            ? 'h-8 w-auto shrink-0 px-1.5'
            : cx('w-full', compactHeight ? 'h-[32px]' : 'h-[40px]'),
          'disabled:cursor-not-allowed disabled:opacity-45',
        )}
      >
        <Copy size={13} className="text-text-muted" aria-hidden />
        <span className={cx('flex-1 truncate text-left', isMobile && 'hidden')}>
          {t('BoardTray.sideboard')}
        </span>
        <span className="font-semibold tabular-nums text-text-primary">{sideboardCount}</span>
      </button>
    </div>
  );
}
