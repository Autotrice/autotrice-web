import { useCallback, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Crown, Sparkles } from 'lucide-react';

import { ScryfallImageSize } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { CardImage, isContextMenuKey, type MenuAnchor } from '@app/components';
import { cardImageUrlByIdOrExactName } from '@app/services';
import { useArtPacks } from '@app/hooks';
import { cx } from '@app/utils';

import { SEAT_DROP_PRIORITY, type SeatDropTarget, type SeatZone } from '../../../hooks/seatDropPlan';
import { ContextMenuPopup, contextMenuAnchor, type ContextMenuItem } from '../../context-menus/ContextMenu/ContextMenu';
import { anchorOf, useCardPreviewActions } from '../CardPreviewContext';
import { useCanActFor } from '../CardVisualStateContext';
import { COMMAND_ZONE } from '../GameBoardCell/useCommanderCommands';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import type { PlayerCardViewModel } from '../PlayerBoard/playerBoard.types';
import {
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatZonesContext,
} from '../PlayerBoard/PlayerSeatContext';
import { useSeatDragSource, useSeatDropZone } from '../SeatDragContext';
import { CARD_WIDTH } from '../SeatCard/cardSize';
import { GAME_FOCUS_RING } from '../focusRing';
import { OVER_ART_SHADOW } from '../seatColors/seatColors';
import { INFO_GAP_EM } from '../seatFit';
import UndercityTracker from '../Undercity/UndercityTracker';
import { getPlayerUndercityState, isDungeonCommandCard } from '../Undercity/undercityData';
import { withTouchTap } from '../../../hooks/touchGesture';

const COMMAND_SEAT_ZONE: SeatZone = { kind: 'custom', name: COMMAND_ZONE };
const COMMAND_DROP_TARGET: SeatDropTarget = { zone: 'custom', name: COMMAND_ZONE };

const TRAY_ROW_CLASS = cx(
  'flex h-[32px] min-h-0 w-full items-center gap-2 rounded-ui-sm border border-accent/50 bg-bg-sunken px-2',
  'text-[12px] text-text-secondary hover:border-accent board-motion transition-colors select-none',
  GAME_FOCUS_RING,
);

/**
 * Commander tax as a solid badge on the command-zone pile: the crown alone at 0, crown + "+N" once cast.
 * Crown is reserved for commander (monarch uses ChessKing).
 */
function TaxBadge({ tax }: { tax: number }) {
  return (
    <span
      data-testid="command-tax-badge"
      className={cx(
        'pointer-events-none relative z-10 inline-flex shrink-0 items-center gap-[0.15em] rounded-ui-sm px-[0.3em] py-[0.1em]',
        'font-bold leading-none tabular-nums',
        tax > 0 ? 'bg-accent text-text-on-accent' : 'bg-bg-base/90 text-accent',
      )}
      aria-hidden
    >
      <Crown size="1em" className="shrink-0" />
      {tax > 0 && <span className="text-[0.9em]">+{tax}</span>}
    </span>
  );
}

const RAIL_TILE_HEIGHT = `clamp(2.05em, calc(${CARD_WIDTH} * 0.42), 3.4em)`;

/**
 * The seat's command zone as a visible pile next to the graveyard and exile: each commander's
 * art with its current commander tax, plus an empty target slot when the commander is elsewhere.
 * The owner can click a commander to cast it (to the stack), drag it to the battlefield or stack,
 * drop cards onto the pile to move them into the command zone (including designating partners or
 * backgrounds), or right-click / press Enter for its menu. Opponents can click to view the zone.
 * Emblems and other command-zone objects (The Ring, dungeon-style tokens) get a read-only tile
 * with a view-only menu instead of a commander cast path. Renders nothing outside Commander-rules games.
 */
export default function CommandZonePile({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const artPacks = useArtPacks();
  const readOnly = useGameActionsLocked();
  const canActFor = useCanActFor();
  const {
    commanderCounters,
    playerId,
    seat,
    zones,
  } = useSeatZonesContext();
  const { openZoneView, zoneCommands } = useSeatCommandsContext();
  const { seatDrag } = useSeatInteractionContext();
  const { setHoveredCard } = useCardPreviewActions();

  const commandZone = zones.customZones?.find((z) => z.name === COMMAND_ZONE);
  const canAct = !readOnly && canActFor(playerId);

  const { isCommanderName, taxFor } = useMemo(() => {
    const tax = new Map<string, number>();
    for (const counter of commanderCounters) {
      if (counter.kind === 'tax' && counter.target) {
        tax.set(counter.target, counter.count);
      }
    }
    return {
      // The server registers a "Tax: <name>" counter (at 0 too) for every designated commander,
      // so its presence identifies commanders without hardcoding card names.
      isCommanderName: (name: string) => tax.has(name),
      taxFor: (name: string) => tax.get(name) ?? 0,
    };
  }, [commanderCounters]);

  const dragOptions = useMemo(
    () => ({ seatPlayerId: playerId, zone: COMMAND_SEAT_ZONE, canMoveFor: canActFor, disabled: !canAct }),
    [playerId, canActFor, canAct],
  );
  const startDrag = useSeatDragSource(`seat-${playerId}-command`, dragOptions);
  const resolveDrop = useCallback((): SeatDropTarget => COMMAND_DROP_TARGET, []);
  const dropConfig = useMemo(
    () => ({ seatPlayerId: playerId, priority: SEAT_DROP_PRIORITY.command, resolve: resolveDrop }),
    [playerId, resolveDrop],
  );
  const dropRef = useSeatDropZone(
    `seat-${playerId}-command-drop${compact ? '-compact' : ''}`,
    dropConfig,
    !canAct || !seat.commanderRules || !commandZone,
  );

  const [menu, setMenu] = useState<{ card: PlayerCardViewModel; anchor: MenuAnchor } | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  if (!seat.commanderRules || !commandZone) {
    return null;
  }

  const cards = commandZone.cards.filter((c) => !isDungeonCommandCard(c));
  const commanders = cards.filter((c) => isCommanderName(c.name));
  const commandObjects = cards.filter((c) => !isCommanderName(c.name));
  const showUndercity = getPlayerUndercityState(commandZone.cards, seat).visible;
  const zoneLabel = t('ZoneStack.commandZone');
  const viewZone = () => openZoneView({ playerId, zoneName: COMMAND_ZONE });
  const moveTo = (card: PlayerCardViewModel, zone: typeof ZoneName.STACK | typeof ZoneName.TABLE) =>
    zoneCommands.moveCards(COMMAND_ZONE, [Number(card.id)], { zone, index: 'end', notCast: zone === ZoneName.TABLE });
  const commanderMenuItems = (card: PlayerCardViewModel): ContextMenuItem[] => [
    { label: t('ZoneStack.castCommander'), onClick: () => moveTo(card, ZoneName.STACK) },
    { label: t('ZoneStack.commanderToBattlefield'), onClick: () => moveTo(card, ZoneName.TABLE) },
    { divider: true },
    { label: t('ZoneStack.viewCommandZone'), onClick: viewZone },
  ];
  const objectMenuItems = (): ContextMenuItem[] => [
    { label: t('ZoneStack.viewCommandZone'), onClick: viewZone },
  ];
  const menuItems = (card: PlayerCardViewModel): ContextMenuItem[] =>
    isCommanderName(card.name) ? commanderMenuItems(card) : objectMenuItems();
  const isDragged = (card: PlayerCardViewModel) =>
    seatDrag?.seatPlayerId === playerId
    && typeof seatDrag.zone !== 'string'
    && seatDrag.zone.name === COMMAND_ZONE
    && seatDrag.cards.some((c) => c.id === card.id);

  const tileProps = (card: PlayerCardViewModel) => {
    const label = t('ZoneStack.commander', { card: card.name, tax: taxFor(card.name) });
    return {
      role: 'button',
      tabIndex: 0,
      'aria-label': label,
      title: label,
      'aria-haspopup': canAct ? ('menu' as const) : undefined,
      'data-command-card': card.id,
      onMouseEnter: () => setHoveredCard(card),
      // A tap casts with a mouse. With a finger it shows the commander large instead (#574): casting by touch is a
      // drag to the stack or Cast in the hold menu, so looking at your commander can't cast it by accident.
      // Without the right to act a tap opens the zone view (onClick), so no tap zoom there either.
      onPointerDown: canAct
        ? withTouchTap<HTMLElement>(
          (e) => startDrag(e, [card], e.pointerType === 'touch' ? undefined : () => moveTo(card, ZoneName.STACK)),
          (el) => setHoveredCard(card, anchorOf(el)),
        )
        : undefined,
      onClick: canAct ? undefined : viewZone,
      onContextMenu: (event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        if (canAct) {
          triggerRef.current = event.currentTarget;
          setMenu({ card, anchor: contextMenuAnchor(event) });
        }
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (!isContextMenuKey(event) && event.key !== 'Enter' && event.key !== ' ') {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        if (!canAct) {
          viewZone();
          return;
        }
        triggerRef.current = event.currentTarget;
        setMenu({ card, anchor: { rect: event.currentTarget.getBoundingClientRect(), placement: 'below' } });
      },
      style: {
        cursor: canAct ? 'grab' : 'pointer',
        touchAction: canAct ? 'none' : undefined,
        opacity: isDragged(card) ? 0.4 : undefined,
      },
    };
  };

  const objectTileProps = (card: PlayerCardViewModel) => {
    const label = t('ZoneStack.commandObject', { name: card.name });
    return {
      role: 'button',
      tabIndex: 0,
      'aria-label': label,
      title: label,
      'aria-haspopup': 'menu' as const,
      'data-command-object': card.id,
      onClick: viewZone,
      onContextMenu: (event: MouseEvent<HTMLElement>) => {
        event.preventDefault();
        triggerRef.current = event.currentTarget;
        setMenu({ card, anchor: contextMenuAnchor(event) });
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (!isContextMenuKey(event) && event.key !== 'Enter' && event.key !== ' ') {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        triggerRef.current = event.currentTarget;
        setMenu({ card, anchor: { rect: event.currentTarget.getBoundingClientRect(), placement: 'below' } });
      },
    };
  };

  const popup = menu && (
    <ContextMenuPopup
      items={menuItems(menu.card)}
      anchor={menu.anchor}
      label={menu.card.name}
      onClose={() => setMenu(null)}
      triggerRef={triggerRef}
    />
  );

  // The dungeon tracker lives in the initiative compass pop-out on the sidebar; only the tray (compact) still shows it.
  const empty = cards.length === 0 && !(compact && showUndercity) && (
    <div
      role="button"
      tabIndex={0}
      aria-label={t('ZoneStack.pile', { zone: zoneLabel, count: 0 })}
      title={t('ZoneStack.pile', { zone: zoneLabel, count: 0 })}
      onClick={viewZone}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          viewZone();
        }
      }}
      className={compact
        ? TRAY_ROW_CLASS
        : cx(
          'flex w-full items-center justify-center gap-1 rounded-md border border-dashed border-accent/50 px-1.5',
          'text-text-muted select-none',
          GAME_FOCUS_RING,
        )}
      style={compact ? undefined : { height: RAIL_TILE_HEIGHT }}
    >
      <Crown size={compact ? 13 : '1em'} className="shrink-0 text-accent" aria-hidden />
      <span className={compact ? 'flex-1 truncate text-left' : 'truncate text-[0.8em]'}>{zoneLabel}</span>
      {compact && <span className="font-semibold tabular-nums text-text-primary">0</span>}
    </div>
  );

  if (compact) {
    return (
      <div
        ref={dropRef}
        role="group"
        aria-label={zoneLabel}
        data-command-zone={playerId}
        className="flex w-full flex-col gap-1"
      >
        {empty}
        {commanders.map((card) => (
          <div key={card.id} {...tileProps(card)} className={TRAY_ROW_CLASS}>
            <span className="flex-1 truncate text-left">{card.name}</span>
            <TaxBadge tax={taxFor(card.name)} />
          </div>
        ))}
        {commandObjects.map((card) => (
          <div key={card.id} {...objectTileProps(card)} className={TRAY_ROW_CLASS}>
            <Sparkles size={13} className="shrink-0 text-text-muted" aria-hidden />
            <span className="flex-1 truncate text-left">{card.name}</span>
          </div>
        ))}
        <UndercityTracker compact />
        {popup}
      </div>
    );
  }

  return (
    <div
      ref={dropRef}
      role="group"
      aria-label={zoneLabel}
      data-command-zone={playerId}
      className="grid shrink-0"
      style={{
        gap: `${INFO_GAP_EM}em`,
        gridTemplateColumns: `repeat(${Math.max(1, cards.length)}, minmax(0, 1fr))`,
      }}
    >
      {empty}
      {commanders.map((card) => {
        const props = tileProps(card);
        return (
          <div
            key={card.id}
            {...props}
            className={cx(
              'relative flex min-w-0 items-center gap-1 overflow-hidden rounded-md border border-accent/60',
              'bg-bg-base/60 px-1.5 select-none',
              GAME_FOCUS_RING,
            )}
            style={{ ...props.style, height: RAIL_TILE_HEIGHT }}
          >
            <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
              <CardImage
                src={cardImageUrlByIdOrExactName(card, ScryfallImageSize.ArtCrop, artPacks)}
                name={card.name}
                draggable={false}
                className="h-full w-full object-cover select-none"
              />
            </div>
            <div
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-bg-base/85 via-bg-base/55 to-bg-base/80"
              aria-hidden
            />
            <span
              className="pointer-events-none relative z-10 min-w-0 flex-1 truncate text-[0.78em] font-medium text-over-art-text"
              style={{ textShadow: OVER_ART_SHADOW }}
            >
              {card.name.split(',')[0]}
            </span>
            <TaxBadge tax={taxFor(card.name)} />
          </div>
        );
      })}
      {commandObjects.map((card) => (
        <div
          key={card.id}
          {...objectTileProps(card)}
          className={cx(
            'relative flex min-w-0 items-center gap-1 overflow-hidden rounded-md border border-border/60',
            'bg-bg-base/60 px-1.5 select-none',
            GAME_FOCUS_RING,
          )}
          style={{ height: RAIL_TILE_HEIGHT }}
        >
          <Sparkles size="0.95em" className="shrink-0 text-text-muted" aria-hidden />
          <span className="min-w-0 flex-1 truncate text-[0.78em] font-medium text-text-secondary">
            {card.name.split(',')[0]}
          </span>
        </div>
      ))}
      {popup}
    </div>
  );
}
