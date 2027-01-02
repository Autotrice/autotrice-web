import {
  useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Hand } from 'lucide-react';

import { isContextMenuKey, type MenuAnchor } from '@app/components';
import { cx } from '@app/utils';

import { ContextMenuPopup, type ContextMenuItem } from '../context-menus/ContextMenu/ContextMenu';
import {
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatMenusContext,
  useSeatZonesContext,
} from '../ui/PlayerBoard/PlayerSeatContext';
import { useSeatCardFocus } from '../ui/PlayerBoard/useSeatCardFocus';
import { useGameId } from '../ui/GameIdContext';
import { useGameViewportContext } from '../ui/GameViewportContext';
import { useIsTargetingStackLocked } from '../../hooks/boardInteractionMode';
import { useHorizontalWheelScroll } from '../../hooks/useHorizontalWheelScroll';
import HandCardTile from '../ui/HandZone/HandCardTile';
import { handFan } from '../ui/HandZone/handFan';
import { cardLabel } from '../ui/SeatCard/cardLabel';
import { resolveCardManaCost } from '../ui/SeatCard/manaIndicators';
import { resolveLandMana } from '../ui/SeatCard/legacyManaFallback';
import ZoneBackground from '../ui/ZoneBackground/ZoneBackground';
import { GAME_FOCUS_RING } from '../ui/focusRing';
import type { PlayerCardViewModel } from '../ui/PlayerBoard/playerBoard.types';
import TrayActions from './TrayActions';

const HEADER_BUTTON_CLASS = cx(
  'inline-flex h-6 items-center gap-1 rounded-ui-sm px-2 text-[11.5px] font-medium text-text-secondary',
  'hover:bg-bg-elevated hover:text-text-primary disabled:cursor-not-allowed disabled:opacity-45',
  'board-motion transition-colors',
  GAME_FOCUS_RING,
);

function HeaderMenuButton({
  items,
  label,
  menuLabel,
  title,
  children,
  className,
  buttonRef,
}: {
  items: readonly ContextMenuItem[];
  label?: string;
  menuLabel: string;
  title?: string;
  children: ReactNode;
  className?: string;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  const localRef = useRef<HTMLButtonElement | null>(null);
  const ref = buttonRef ?? localRef;
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const openBelow = (button: HTMLElement) => setAnchor({ rect: button.getBoundingClientRect(), placement: 'below' });
  return (
    <>
      <button
        ref={ref}
        type="button"
        aria-label={label}
        title={title ?? label}
        aria-haspopup="menu"
        aria-expanded={anchor != null}
        onClick={(e) => (anchor ? setAnchor(null) : openBelow(e.currentTarget))}
        onContextMenu={(e: MouseEvent<HTMLButtonElement>) => {
          e.preventDefault();
          if (e.clientX === 0 && e.clientY === 0) {
            openBelow(e.currentTarget);
          } else {
            setAnchor({ x: e.clientX, y: e.clientY });
          }
        }}
        onKeyDown={(e: KeyboardEvent<HTMLButtonElement>) => {
          if (isContextMenuKey(e)) {
            e.preventDefault();
            openBelow(e.currentTarget);
          }
        }}
        className={cx(HEADER_BUTTON_CLASS, className)}
      >
        {children}
      </button>
      {anchor && (
        <ContextMenuPopup items={items} anchor={anchor} label={menuLabel} onClose={() => setAnchor(null)} triggerRef={ref} />
      )}
    </>
  );
}

/** The width of a hand card in the tray, read from its `--card-width` (set by the tray from its height). */
function useTrayCardWidth(ref: RefObject<HTMLElement | null>, active: boolean): number {
  const [width, setWidth] = useState(72);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!active || !el) {
      return undefined;
    }
    const read = () => {
      const value = parseFloat(getComputedStyle(el).getPropertyValue('--card-width'));
      if (Number.isFinite(value) && value > 0) {
        setWidth((prev) => (Math.abs(prev - value) < 0.5 ? prev : value));
      }
    };
    read();
    if (typeof ResizeObserver === 'undefined') {
      return undefined;
    }
    // The tray's height sets the card size; watch it too, since the hand's own box need not change with it.
    const observer = new ResizeObserver(read);
    observer.observe(el);
    const tray = el.closest('.game__tray');
    if (tray) {
      observer.observe(tray);
    }
    return () => observer.disconnect();
  }, [ref, active]);
  return width;
}

export default function HandTray() {
  const { t } = useTranslation();
  const gameId = useGameId();
  const targetingLocked = useIsTargetingStackLocked(gameId);
  const { isCompact, isCoarsePointer } = useGameViewportContext();
  const {
    cardMetaByName,
    handDisplayList,
    handRef,
    handSize,
    handZoneRef,
    landManaContext,
    menuOwnerId,
    name,
    playerId,
  } = useSeatZonesContext();
  const {
    onCardDoubleClick,
    openSeatCardMenu,
    startSeatCardDrag,
  } = useSeatCommandsContext();
  const {
    isDragging,
    onPointerDownBox,
    selection,
  } = useSeatInteractionContext();
  const {
    handMenuItems,
    revealHandItems,
    sortHandItems,
  } = useSeatMenusContext();
  const keysHintId = useId();
  useHorizontalWheelScroll(handRef);
  const { cardProps } = useSeatCardFocus('hand', {
    cards: handDisplayList,
    orientation: 'horizontal',
    labelOf: (c) => cardLabel(t, { name: c.name }),
    previewOf: (c) => ({
      name: c.name,
      scryfallId: c.scryfallId || cardMetaByName.get(c.name)?.scryfallId,
      ...(c.foil ? { foil: c.foil } : {}),
    }),
  });
  const handButtonLabel = t('HandZone.button', { count: handSize });
  // Touch screens fan the hand (#577); the poses depend only on the count and the tray's card width.
  const trayCardWidth = useTrayCardWidth(handRef, isCoarsePointer);
  const fan = useMemo(
    () => (isCoarsePointer ? handFan(handDisplayList.length, trayCardWidth) : null),
    [isCoarsePointer, handDisplayList.length, trayCardWidth],
  );

  const renderCard = (c: PlayerCardViewModel, index: number) => {
    const meta = cardMetaByName.get(c.name);
    const costPips = resolveCardManaCost(c.name, meta);
    const landMana = costPips.length === 0 ? resolveLandMana(c, meta, landManaContext) : null;
    return (
      <HandCardTile
        key={c.id}
        card={c}
        ownerId={playerId}
        scryfallId={c.scryfallId || meta?.scryfallId}
        pt={meta?.pt}
        costPips={costPips}
        landMana={landMana}
        dragging={isDragging(c.id, 'hand')}
        selected={selection?.zone === 'hand' && selection.ids.has(c.id)}
        focusProps={cardProps(c)}
        onPointerDown={(e) => startSeatCardDrag(e, c, 'hand', handDisplayList)}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          openSeatCardMenu({ kind: 'hand', playerId: menuOwnerId, cardId: c.id, x: e.clientX, y: e.clientY });
        }}
        onDoubleClick={(e) => onCardDoubleClick('hand', c, e)}
        fan={fan?.[index]}
      />
    );
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-1 gap-2" onPointerDown={onPointerDownBox}>
      <section
        aria-label={t('BoardTray.yourHand')}
        className="relative isolate flex min-h-0 min-w-0 flex-1 flex-col rounded-ui"
        data-tray-flex
      >
        <ZoneBackground zone="hand" />
        <header className={cx('flex h-6 shrink-0 items-center px-1', isCompact ? 'gap-1' : 'gap-2')}>
          <span
            className={cx(
              'min-w-0 truncate whitespace-nowrap text-[11px] font-semibold uppercase text-text-muted',
              isCompact ? 'tracking-[0.02em]' : 'tracking-[0.08em]',
            )}
          >
            {t('BoardTray.handHeading', { count: handSize })}
          </span>
          <span className="ml-auto flex shrink-0 items-center gap-1">
            <HeaderMenuButton items={sortHandItems} menuLabel={t('HandMenu.sort')}>
              {t('BoardTray.sort')}
              {!isCompact && <ChevronDown size={12} aria-hidden />}
            </HeaderMenuButton>
            <HeaderMenuButton items={revealHandItems} menuLabel={t('HandMenu.reveal')}>
              {t('BoardTray.reveal')}
              {!isCompact && <ChevronDown size={12} aria-hidden />}
            </HeaderMenuButton>
            <HeaderMenuButton items={handMenuItems} label={handButtonLabel} menuLabel={t('HandZone.menu')}>
              <Hand size={13} aria-hidden />
              {/* The heading already shows the count on compact screens. */}
              {!isCompact && <span className="tabular-nums">{handSize}</span>}
            </HeaderMenuButton>
          </span>
        </header>
        <span id={keysHintId} hidden>{t('PlayerBoard.cardKeys')}</span>
        <div
          ref={handZoneRef}
          data-testid={`hand-zone-${playerId}`}
          role="listbox"
          aria-multiselectable
          aria-orientation="horizontal"
          aria-label={t('PlayerBoard.hand', { name, count: handSize })}
          aria-describedby={keysHintId}
          tabIndex={-1}
          data-fanned={fan ? 'true' : undefined}
          data-targeting-locked={targetingLocked ? 'true' : undefined}
          title={targetingLocked ? t('CardMenu.targetingLocked') : undefined}
          className={cx(
            'flex min-h-0 flex-1 items-end overflow-x-auto overflow-y-hidden px-1 pb-1',
            // The fan's overlap replaces the gap; room left and right for the outer cards' turn.
            fan ? 'hand-fan px-4' : 'gap-1.5',
            targetingLocked && 'opacity-70 cursor-not-allowed',
          )}
        >
          {handDisplayList.map(renderCard)}
        </div>
      </section>
      <TrayActions />
    </div>
  );
}
