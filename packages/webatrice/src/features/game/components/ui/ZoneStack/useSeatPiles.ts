import { createElement, useRef, useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { ZoneName } from '@autotrice/sockatrice';
import { isContextMenuKey, type MenuAnchor } from '@app/components';

import { ContextMenuPopup, contextMenuAnchor, type ContextMenuItem } from '../../context-menus/ContextMenu/ContextMenu';
import type { PlayerCardViewModel } from '../PlayerBoard/playerBoard.types';
import {
  useSeatCommandsContext,
  useSeatInteractionContext,
  useSeatMenusContext,
  useSeatZonesContext,
} from '../PlayerBoard/PlayerSeatContext';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import { useGameDialogsContext } from '../GameDialogsContext';
import { useGameId } from '../GameIdContext';
import { useLocalCastableCards, useLocalPlayableIds } from '../../../utils/playPermissions';
import { isTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import { useIsReplay } from '../../../hooks/useIsReplay';
import { flightPileProps } from '../CardFlights/flightTargets';

export type PileName = 'library' | 'graveyard' | 'exile';

export interface SeatPile {
  name: PileName;
  ref: Ref<HTMLDivElement>;
  zoneLabel: string;
  label: string;
  count: number;
  /** Cards in this pile the local player may play now (server play_state); 0 for the library. */
  playableCount: number;
  /** Own cards in this pile the server lists as castable now (exile and graveyard); the pile is highlighted while above 0. */
  castableCount: number;
  topCard: { name: string; scryfallId: string } | null;
  pileProps: HTMLAttributes<HTMLDivElement>;
  onPointerDown: ((e: React.PointerEvent<HTMLDivElement>) => void) | undefined;
  arrowAnchorZone: string | undefined;
  popup: ReactNode;
}

const LIBRARY_TOP_DRAG_PAYLOAD: PlayerCardViewModel = {
  id: '__library_top__',
  name: '',
  scryfallId: '',
};

const NO_MODIFIERS = (event: KeyboardEvent) => !event.shiftKey && !event.ctrlKey && !event.altKey && !event.metaKey;

function usePile(pile: PileName, count: number, top: { name: string } | null | undefined, items?: readonly ContextMenuItem[]) {
  const { t } = useTranslation();
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const zone = { library: t('ZoneStack.library'), graveyard: t('ZoneStack.graveyard'), exile: t('ZoneStack.exile') }[pile];
  const label = top
    ? t('ZoneStack.pileWithTop', { zone, count, top: top.name })
    : t('ZoneStack.pile', { zone, count });
  if (!items) {
    return { zone, label, pileProps: { role: 'img', 'aria-label': label } satisfies HTMLAttributes<HTMLDivElement>, popup: null };
  }
  const pileProps: HTMLAttributes<HTMLDivElement> = {
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    'aria-haspopup': 'menu',
    'aria-expanded': anchor != null,
    onContextMenu: (event: MouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      triggerRef.current = event.currentTarget;
      setAnchor(contextMenuAnchor(event));
    },
    onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => {
      if (isContextMenuKey(event) || ((event.key === 'Enter' || event.key === ' ') && NO_MODIFIERS(event))) {
        event.preventDefault();
        event.stopPropagation();
        triggerRef.current = event.currentTarget;
        setAnchor({ rect: event.currentTarget.getBoundingClientRect(), placement: 'below' });
      }
    },
  };
  const popup = anchor
    ? createElement(ContextMenuPopup, { items, anchor, label: zone, onClose: () => setAnchor(null), triggerRef })
    : null;
  return { zone, label, pileProps, popup };
}

export function useSeatPiles(): Record<PileName, SeatPile> {
  const readOnly = useGameActionsLocked();
  const { openZoneView } = useGameDialogsContext();
  const {
    deckTopCard,
    displayedDeckCount,
    displayedExileCount,
    displayedGraveyardCount,
    exileDisplayList,
    exileZoneRef,
    graveDisplayList,
    graveyardZoneRef,
    isSelf,
    libraryZoneRef,
    playerId,
  } = useSeatZonesContext();
  const { startPileDrag } = useSeatCommandsContext();
  const { seatDrag } = useSeatInteractionContext();
  const {
    exileMenuItemsOpponent,
    exileMenuItemsSelf,
    graveMenuItemsOpponent,
    graveMenuItemsSelf,
    libraryMenuItems,
  } = useSeatMenusContext();
  const gameId = useGameId();
  const isReplay = useIsReplay(gameId);
  const playableExile = useLocalPlayableIds(gameId, playerId, ZoneName.EXILE);
  const playableGrave = useLocalPlayableIds(gameId, playerId, ZoneName.GRAVE);
  const playableExileCount = exileDisplayList.filter((c) => playableExile.has(c.id)).length;
  const playableGraveCount = graveDisplayList.filter((c) => playableGrave.has(c.id)).length;
  const castable = useLocalCastableCards(gameId);
  const castableIn = (zoneName: string) =>
    !readOnly && isSelf ? castable.filter((c) => c.zoneName === zoneName).length : 0;
  const castableGrave = castableIn(ZoneName.GRAVE);
  const castableExile = castableIn(ZoneName.EXILE);
  const graveyardTopIdx = graveDisplayList.length - 1 - (seatDrag?.zone === 'graveyard' ? 1 : 0);
  const exileTopIdx = exileDisplayList.length - 1 - (seatDrag?.zone === 'exile' ? 1 : 0);
  const graveyardTop = graveyardTopIdx >= 0 ? graveDisplayList[graveyardTopIdx] : null;
  const exileTop = exileTopIdx >= 0 ? exileDisplayList[exileTopIdx] : null;

  const library = usePile('library', displayedDeckCount, deckTopCard, !readOnly && isSelf ? libraryMenuItems : undefined);
  const graveyard = usePile('graveyard', displayedGraveyardCount, graveyardTop,
    readOnly ? undefined : isSelf ? graveMenuItemsSelf : graveMenuItemsOpponent);
  const exile = usePile('exile', displayedExileCount, exileTop,
    readOnly ? undefined : isSelf ? exileMenuItemsSelf : exileMenuItemsOpponent);
  const replayViewProps = (zoneName: string): HTMLAttributes<HTMLDivElement> => ({
    'data-replay-zone-view': zoneName,
    role: 'button',
    tabIndex: 0,
    onClick: () => openZoneView({ playerId, zoneName }),
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Enter' && NO_MODIFIERS(event)) {
        event.preventDefault();
        event.stopPropagation();
        openZoneView({ playerId, zoneName });
      }
    },
  } as HTMLAttributes<HTMLDivElement>);
  const canDrag = !readOnly && isSelf;
  const handledPointerRef = useRef<Partial<Record<PileName, boolean>>>({});

  const markPointerHandled = (pileName: PileName) => {
    handledPointerRef.current[pileName] = true;
    const clear = () => {
      window.removeEventListener('pointerup', clear);
      window.removeEventListener('pointercancel', clear);
      window.setTimeout(() => {
        handledPointerRef.current[pileName] = false;
      }, 0);
    };
    window.addEventListener('pointerup', clear);
    window.addEventListener('pointercancel', clear);
  };

  // While cards in the pile may be cast, opening it lists just those (the zone's menu still opens the whole zone).
  // During a target pick it lists the whole zone: any card in it may be the target.
  const openPile = (zoneName: string, castableCount: number) =>
    openZoneView(castableCount > 0 && !isTargetingStackLocked(gameId)
      ? { playerId, zoneName, castableOnly: true }
      : { playerId, zoneName });

  const pileClickProps = (
    pileName: 'graveyard' | 'exile',
    zoneName: string,
    canOpen: boolean,
    castableCount: number,
  ): Pick<HTMLAttributes<HTMLDivElement>, 'onClick'> =>
    canOpen
      ? {
        onClick: () => {
          if (handledPointerRef.current[pileName]) {
            handledPointerRef.current[pileName] = false;
            return;
          }
          openPile(zoneName, castableCount);
        },
      }
      : {};

  const pilePointerDown = (
    pileName: 'graveyard' | 'exile',
    zoneName: string,
    cards: readonly PlayerCardViewModel[],
    castableCount: number,
  ) =>
    canDrag && cards.length > 0
      ? (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button === 0) {
          markPointerHandled(pileName);
        }
        startPileDrag(e, cards[cards.length - 1], pileName, () => openPile(zoneName, castableCount));
      }
      : undefined;

  return {
    library: {
      name: 'library',
      ref: libraryZoneRef,
      zoneLabel: library.zone,
      label: library.label,
      count: displayedDeckCount,
      playableCount: 0,
      castableCount: 0,
      topCard: deckTopCard ?? null,
      pileProps: {
        ...library.pileProps,
        ...flightPileProps(playerId, ZoneName.DECK),
        ...(isReplay ? replayViewProps(ZoneName.DECK) : {}),
      },
      onPointerDown: canDrag && displayedDeckCount > 0
        ? (e) => startPileDrag(e, LIBRARY_TOP_DRAG_PAYLOAD, 'library')
        : undefined,
      arrowAnchorZone: undefined,
      popup: library.popup,
    },
    graveyard: {
      name: 'graveyard',
      ref: graveyardZoneRef,
      zoneLabel: graveyard.zone,
      label: graveyard.label,
      count: displayedGraveyardCount,
      playableCount: playableGraveCount,
      castableCount: castableGrave,
      topCard: graveyardTop,
      pileProps: {
        ...graveyard.pileProps,
        ...flightPileProps(playerId, ZoneName.GRAVE),
        ...(readOnly
          ? replayViewProps(ZoneName.GRAVE)
          : pileClickProps('graveyard', ZoneName.GRAVE, isSelf || displayedGraveyardCount > 0, castableGrave)),
      },
      onPointerDown: pilePointerDown('graveyard', ZoneName.GRAVE, graveDisplayList, castableGrave),
      arrowAnchorZone: ZoneName.GRAVE,
      popup: graveyard.popup,
    },
    exile: {
      name: 'exile',
      ref: exileZoneRef,
      zoneLabel: exile.zone,
      label: exile.label,
      count: displayedExileCount,
      playableCount: playableExileCount,
      castableCount: castableExile,
      topCard: exileTop,
      pileProps: {
        ...exile.pileProps,
        ...flightPileProps(playerId, ZoneName.EXILE),
        ...(readOnly
          ? replayViewProps(ZoneName.EXILE)
          : pileClickProps('exile', ZoneName.EXILE, isSelf || displayedExileCount > 0, castableExile)),
      },
      onPointerDown: pilePointerDown('exile', ZoneName.EXILE, exileDisplayList, castableExile),
      arrowAnchorZone: ZoneName.EXILE,
      popup: exile.popup,
    },
  };
}
