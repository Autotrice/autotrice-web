import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { ZoneName } from '@autotrice/sockatrice';
import { usePreference } from '@app/hooks';
import { lookupCard } from '@app/services';

import { isTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import type { SeatSelection } from '../../../hooks/useSeatSelection';
import { boardCardKey, isOwnBoardCard } from '../../../utils/boardCardKey';
import { playCardMove } from '../../context-menus/CardContextMenu/handCardMenu.actions';
import { isServerAbilityToken } from '../ClientStackResolverContext';
import { useGameId } from '../GameIdContext';
import { useRadialGestureContext } from '../RadialMenu/activation/RadialGestureContext';
import { hasClickModifier } from '../RadialMenu/activation/radialModes';
import type {
  BattlefieldCardViewModel,
  PlayerCardCommands,
  PlayerCardViewModel,
  PlayerZoneCommands,
} from './playerBoard.types';
import { seatCardMetaFromLookup, type SeatCardMeta } from './useSeatCardMetadata';

export type ClickToPlayZone = 'hand' | 'stack' | 'battlefield';

export interface ClickModifiers {
  shiftKey: boolean;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}

const NO_MODIFIERS: ClickModifiers = { shiftKey: false, altKey: false, ctrlKey: false, metaKey: false };

/** The pointer half of a click, when the caller passed the real event (the seat's press release does). */
type ClickEventLike = Partial<Pick<MouseEvent, 'target' | 'clientX' | 'clientY'>>;

function clickPoint(e: ClickModifiers): { target: EventTarget | null; clientX: number; clientY: number } | null {
  const { target, clientX, clientY } = e as ClickModifiers & ClickEventLike;
  return target && clientX !== undefined && clientY !== undefined ? { target, clientX, clientY } : null;
}

function isAltOnly({ shiftKey, altKey, ctrlKey, metaKey }: ClickModifiers): boolean {
  return altKey && !shiftKey && !ctrlKey && !metaKey;
}

interface UseSeatClickToPlayArgs {
  /** The player whose board this is. */
  playerId: number;
  canAct: boolean;
  selection: SeatSelection | null;
  handDisplayList: readonly PlayerCardViewModel[];
  stackDisplayList: readonly PlayerCardViewModel[];
  battlefieldDisplayList: readonly BattlefieldCardViewModel[];
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  setCardMetaByName: Dispatch<SetStateAction<Map<string, SeatCardMeta>>>;
  zoneCommands: PlayerZoneCommands;
  cardCommands: PlayerCardCommands;
  /** See useBattlefieldCardOps: returns the ids handed to the server, which are left out of setTapped. */
  onTapCards?: (cards: readonly BattlefieldCardViewModel[]) => readonly string[] | void;
}

export function useSeatClickToPlay({
  playerId,
  canAct,
  selection,
  handDisplayList,
  stackDisplayList,
  battlefieldDisplayList,
  cardMetaByName,
  setCardMetaByName,
  zoneCommands,
  cardCommands,
  onTapCards,
}: UseSeatClickToPlayArgs) {
  const gameId = useGameId();
  const doubleClickToPlay = usePreference('doubleClickToPlay');
  const radial = useRadialGestureContext();
  const clickPlaysAllSelected = usePreference('clickPlaysAllSelected');
  const playToStack = usePreference('playToStack');
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const metaOf = async (name: string): Promise<SeatCardMeta> => {
    const cached = cardMetaByName.get(name);
    if (cached?.tableRow != null || cached?.typeLine) {
      return cached;
    }
    const meta = seatCardMetaFromLookup(await lookupCard(name));
    if (meta.typeLine || meta.pt) {
      setCardMetaByName((prev) => {
        if (prev.get(name)?.typeLine) {
          return prev;
        }
        const next = new Map(prev);
        next.set(name, { ...prev.get(name), ...meta });
        return next;
      });
    }
    return { ...cached, ...meta };
  };

  const playCard = async (zone: 'hand' | 'stack', card: PlayerCardViewModel, faceDown: boolean) => {
    const cardId = Number(card.id);
    if (!Number.isFinite(cardId)) {
      return;
    }
    if (zone === 'stack' && isServerAbilityToken(card)) {
      // An ability on the stack is never played onto the battlefield as a card: resolving it runs it.
      cardCommands.resolve(cardId);
      return;
    }
    const from = zone === 'hand' ? ZoneName.HAND : ZoneName.STACK;
    const meta = faceDown ? undefined : await metaOf(card.name);
    if (!mounted.current) {
      return;
    }
    const play = playCardMove(cardId, meta, {
      faceDown,
      playToStack: zone === 'hand' && playToStack,
      fromStack: zone === 'stack',
      cardName: card.name,
      ...(zone === 'stack' ? { activeFace: card.activeFace } : {}),
    });
    zoneCommands.moveCards(from, [play.card], play.to);
  };

  const targetsOf = <T extends PlayerCardViewModel>(
    zone: ClickToPlayZone,
    card: T,
    zoneCards: readonly T[],
    selected: SeatSelection | null,
  ): T[] =>
      selected?.zone === zone && selected.ids.has(boardCardKey(card, playerId))
        ? zoneCards.filter((c) => selected.ids.has(boardCardKey(c, playerId)))
        : [card];

  const toggleTapped = (card: BattlefieldCardViewModel, selected: SeatSelection | null) => {
    // Another player's card attached here is not tapped from this board: its id would name one of this player's cards.
    const targets = targetsOf('battlefield', card, battlefieldDisplayList, selected).filter((c) => isOwnBoardCard(c, playerId));
    const tapAll = targets.some((c) => !c.tapped);
    const changing = targets.filter((c) => c.tapped !== tapAll && Number.isFinite(Number(c.id)));
    if (changing.length === 0) {
      return;
    }
    const byServer = new Set(tapAll ? (onTapCards?.(changing) || []) : []);
    const ids = changing.filter((c) => !byServer.has(c.id)).map((c) => Number(c.id));
    if (ids.length > 0) {
      cardCommands.setTapped(ids, tapAll);
    }
  };

  const clickToPlay = async (
    zone: ClickToPlayZone,
    card: PlayerCardViewModel,
    modifiers: ClickModifiers,
    selected: SeatSelection | null,
  ) => {
    if (!canAct || isAltOnly(modifiers)) {
      return;
    }
    if (zone === 'battlefield') {
      const onTable = battlefieldDisplayList.find((c) => boardCardKey(c, playerId) === boardCardKey(card, playerId));
      if (onTable) {
        toggleTapped(onTable, selected);
      }
      return;
    }
    if (isTargetingStackLocked(gameId)) {
      return;
    }
    const zoneCards = zone === 'hand' ? handDisplayList : stackDisplayList;
    const targets = targetsOf(zone, card, zoneCards, clickPlaysAllSelected ? selected : null)
      .sort((a, b) => Number(b.id) - Number(a.id));
    for (const target of targets) {
      await playCard(zone, target, modifiers.shiftKey || (zone === 'stack' && Boolean(target.faceDown)));
    }
  };

  const onCardActivateImpl = (zone: ClickToPlayZone, card: PlayerCardViewModel) => {
    void clickToPlay(zone, card, NO_MODIFIERS, selection);
  };
  const onCardActivateRef = useRef(onCardActivateImpl);
  onCardActivateRef.current = onCardActivateImpl;
  const onCardActivate = useCallback(
    (zone: ClickToPlayZone, card: PlayerCardViewModel) => onCardActivateRef.current(zone, card),
    [],
  );

  const onCardDoubleClickImpl = (zone: ClickToPlayZone, card: PlayerCardViewModel, e: ClickModifiers) => {
    if (!doubleClickToPlay) {
      return;
    }
    // Left-click radial mode: a card with mana options is tapped through its menu, so a double-click never taps it.
    const point = zone === 'battlefield' && !hasClickModifier(e) ? clickPoint(e) : null;
    if (point && radial?.claimCardDoubleClick(point)) {
      return;
    }
    void clickToPlay(zone, card, e, selection);
  };
  const onCardDoubleClickRef = useRef(onCardDoubleClickImpl);
  onCardDoubleClickRef.current = onCardDoubleClickImpl;
  const onCardDoubleClick = useCallback(
    (zone: ClickToPlayZone, card: PlayerCardViewModel, e: ClickModifiers) => onCardDoubleClickRef.current(zone, card, e),
    [],
  );

  return {
    doubleClickToPlay,
    /** A plain click's tap or untap of a battlefield card (and the selection with it), with no radial menu involved. */
    toggleTapped: (card: BattlefieldCardViewModel) => {
      if (canAct) {
        toggleTapped(card, selection);
      }
    },
    onCardActivate,
    onCardDoubleClick,
    onCardClick: (
      zone: ClickToPlayZone,
      card: PlayerCardViewModel,
      e: ClickModifiers,
      selectionBefore: SeatSelection | null,
    ) => {
      // Left-click radial mode: the click opens the card's radial menu instead of tapping it. With a modifier held it is
      // a selecting click, as in every other mode.
      const point = zone === 'battlefield' && !hasClickModifier(e) ? clickPoint(e) : null;
      if (point && radial?.claimCardClick(point)) {
        return;
      }
      // Shift and Ctrl/Cmd clicks in the hand extend or toggle the selection (see useSeatDnd); they never cast.
      if (zone === 'hand' && (e.shiftKey || e.ctrlKey || e.metaKey)) {
        return;
      }
      if (!doubleClickToPlay) {
        void clickToPlay(zone, card, e, selectionBefore);
      }
    },
  };
}
