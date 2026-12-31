import { useCallback, useEffect, useMemo, useRef } from 'react';
import { ZoneName, type ZoneNameValue } from '@autotrice/sockatrice';
import { games } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { useMenuShortcut } from '@app/feature-widgets/shortcuts';
import { useBoardAnimations, usePreference } from '@app/hooks';
import { useTranslation } from 'react-i18next';

import { useMoveTopUntil } from '../../../hooks/useMoveTopUntil';
import { boardCardKey, type BoardCardRef } from '../../../utils/boardCardKey';
import { useSeatSelection, type SeatSelectionZone } from '../../../hooks/useSeatSelection';
import {
  SEAT_CARD_HEIGHT_PX as CARD_H_PX_BASE,
  SEAT_CARD_WIDTH_PX as CARD_W_PX_BASE,
} from '../../battlefield/Battlefield/battlefieldLayout';
import { useBattlefieldMenuItems } from '../../battlefield/Battlefield/useBattlefieldMenuItems';
import type { ContextMenuItem } from '../../context-menus/ContextMenu/ContextMenu';
import { buildRelatedViewItems, resolveTokenMeta } from '../../context-menus/CardContextMenu/relatedCardActions';
import { useCardPreviewActions } from '../CardPreviewContext';
import { isServerAbilityToken, useClientStackResolver } from '../ClientStackResolverContext';
import { useManaCastGate } from '../ManaCastGateContext';
import {
  STACK_MIN_CARD_VISIBLE_PX,
  VERTICAL_PILE_X_SPACE_PX,
  type VerticalPileOptions,
} from '../VerticalPile/verticalPile';
import { useCardScale } from '../CardScaleContext';
import { usePendingTargetContext } from '../PendingTargetContext';
import { useGameDialogsContext } from '../GameDialogsContext';
import { EMPTY_CARD_KEYS, useGameSelectionState } from '../GameSelectionContext';
import { useHandMenuItems } from '../HandZone/useHandMenuItems';
import { useActiveSeatDrag } from '../SeatDragContext';
import { useLibraryMenuItems } from '../ZoneStack/useLibraryMenuItems';
import { usePileMenus } from '../ZoneStack/usePileMenus';
import type {
  ArrowTarget,
  BattlefieldCardViewModel,
  CommanderCounterViewModel,
  PlayerBoardCommands,
  PlayerBoardModel,
  PlayerCardViewModel,
  PlayerNamedCounterViewModel,
} from './playerBoard.types';
import { useBattlefieldCardOps } from './useBattlefieldCardOps';
import { useHandCardOps } from './useHandCardOps';
import { useLibraryOps } from './useLibraryOps';
import { useSpecialActionOffer } from '../../../hooks/useSpecialActionOffer';
import { useDrawFlights } from './useDrawFlights';
import { useSeatCardMetadata } from './useSeatCardMetadata';
import { useSeatClickToPlay } from './useSeatClickToPlay';
import { useSeatDnd } from './useSeatDnd';
import { useKeyboardMove } from '../KeyboardMoveContext';
import { useSeatMarquee } from './useSeatMarquee';
import { useSeatPrompts } from './useSeatPrompts';
import { useSeatShortcutOperations } from './useSeatShortcutOperations';
import { useZoneSettingsAllowed } from './useZoneSettingsAllowed';
import { handDragIsLand } from '../../battlefield/Battlefield/cardPlacement';
import { useSharedStackActive } from '../SharedStack/SharedStackContext';
import { seatGrid as buildSeatGrid } from './seatGrid';
import { deriveCommanderColorIdentity, manaGrantsOffBattlefield, type LandManaContext } from '../SeatCard/manaIndicators';
import { useClientRuleGate } from '../SeatCard/clientCardRules';
import { supportsCardSupportQuery } from '../../CardPreviewPane/CardSupportBadge';
import { useCardSupportQuery } from '../GameBoardCell/useCardSupportCommands';
import { resolveLandRampSpellSpec } from '../SeatCard/landSearchRules';
import { useLandTapMana, type ServerManaCommands } from './useLandTapMana';
import { useGameId } from '../GameIdContext';
import { useManaCommands } from '../GameBoardCell/useManaCommands';
import { useActivateAbilityCommands } from '../GameBoardCell/useActivateAbilityCommands';
import { useGameActionsLocked } from '../GameReadOnlyContext';
import { usePushToast } from '@app/components';
import { AlertTriangle } from 'lucide-react';
import { useTapActivatedAbility } from './useTapActivatedAbility';
import { useSagaOffers } from './useSagaOffers';
import { useLandSearch } from './useLandSearch';
import { createManaRadialSource, useLandRadialMana } from '../RadialMenu/lands';
import { useAbilityRadialSource } from '../RadialMenu/abilities/useAbilityRadialSource';
import { useRadialGestureContext, useRegisterRadialSource } from '../RadialMenu/activation/RadialGestureContext';
import type { RadialCardRef, RadialSource } from '../RadialMenu/activation/radialSources';

const NO_CARD_IDS: readonly number[] = [];
const EMPTY_COMMANDER_COUNTERS: readonly CommanderCounterViewModel[] = [];
const EMPTY_NAMED_COUNTERS: readonly PlayerNamedCounterViewModel[] = [];

export type PlayerSeatProps = {
  model: PlayerBoardModel;
  commands: PlayerBoardCommands;
  onOpenDeckInEditor?: () => void;
  onSay?: (message: string) => void;
};

export function usePlayerSeat({ model, commands, onOpenDeckInEditor, onSay }: PlayerSeatProps) {
  const { t } = useTranslation();
  const { seat, zones, counters } = model;
  const {
    zone: zoneCommands,
    card: cardCommands,
    counter: counterCommands,
    target: targetCommands,
  } = commands;
  const {
    playerId,
    hydrated,
    isLocal: isSelf,
    isActive,
    mirrored: handOnTop,
    handPlacement,
    flipHandCardBacks,
    revealTargets,
    drawSeq,
    lastDrawCount,
  } = seat;
  const deckCards = model.deck;
  const opponentBattlefieldCards = model.opponentBattlefieldCards;
  const otherVisibleCards = useMemo(
    () => [
      ...(isSelf ? [zones.hand.cards] : []),
      zones.stack.cards,
      zones.graveyard.cards,
      zones.exile.cards,
      zones.library.revealedCards,
      zones.sideboard.revealedCards,
      ...(zones.customZones ?? []).map((zone) => zone.cards),
      ...(opponentBattlefieldCards ? [opponentBattlefieldCards] : []),
    ],
    [isSelf, zones.hand.cards, zones.stack.cards, zones.graveyard.cards, zones.exile.cards,
      zones.library.revealedCards, zones.sideboard.revealedCards, zones.customZones, opponentBattlefieldCards],
  );
  const manaCounters = counters.mana;
  const commanderCounters = counters.commander ?? EMPTY_COMMANDER_COUNTERS;
  const namedCounters = counters.named ?? EMPTY_NAMED_COUNTERS;
  const { alwaysRevealTopCard, alwaysLookAtTopCard, topCard: deckTopCard } = zones.library;
  const zoneSettingsAllowed = useZoneSettingsAllowed(playerId);
  const lifeCounter = counters.life;
  const lifeControl = useMemo(() => lifeCounter && {
    value: lifeCounter.value,
    onDelta: (delta: number) => counterCommands.increment(lifeCounter.id, delta),
    onSet: (value: number) => counterCommands.set(lifeCounter.id, value),
  }, [lifeCounter, counterCommands]);
  const name = seat.displayName;
  const {
    openZoneView,
    openMoveTopUntil,
    seatCardMenu,
    openSeatCardMenu,
    closeSeatCardMenu,
  } = useGameDialogsContext();

  const { scale } = useCardScale();
  const CARD_W_PX = CARD_W_PX_BASE * scale;
  const CARD_H_PX = CARD_H_PX_BASE * scale;
  const overlapPercent = usePreference('verticalCardOverlapPercent');
  const handPileOptions = useMemo<VerticalPileOptions>(
    () => ({ overlapPercent, xSpace: VERTICAL_PILE_X_SPACE_PX * scale }),
    [overlapPercent, scale],
  );
  const stackPileOptions = useMemo<VerticalPileOptions>(
    () => ({ ...handPileOptions, minOffset: STACK_MIN_CARD_VISIBLE_PX * scale }),
    [handPileOptions, scale],
  );

  const horizontalHandPreference = usePreference('horizontalHand');
  const sharedStack = useSharedStackActive();
  const inlineHand = handPlacement === 'inline';
  const horizontalHand = !inlineHand || horizontalHandPreference;
  const seatGrid = useMemo(
    () => buildSeatGrid({ horizontalHand, handOnTop, inlineHand, hasStackColumn: !sharedStack }),
    [horizontalHand, handOnTop, inlineHand, sharedStack],
  );

  const {
    cardMetaByName,
    setCardMetaByName,
    tokenMetaByName,
    resolveFaceImageUri,
    tokenArtFor,
    describeCard,
  } = useSeatCardMetadata({ isSelf, deckCards, battlefieldCards: zones.battlefield.cards, otherVisibleCards });
  const manaCastGate = useManaCastGate();
  useEffect(() => {
    if (isSelf && manaCastGate) {
      manaCastGate.registerCardMeta(cardMetaByName);
    }
  }, [isSelf, manaCastGate, cardMetaByName]);
  const commanderColorIdentity = useMemo(
    () => deriveCommanderColorIdentity(deckCards, zones.customZones, cardMetaByName),
    [deckCards, zones.customZones, cardMetaByName],
  );
  const spentGrants = useMemo(
    () => (isSelf ? manaGrantsOffBattlefield([...zones.graveyard.cards, ...zones.exile.cards], cardMetaByName) : undefined),
    [isSelf, zones.graveyard.cards, zones.exile.cards, cardMetaByName],
  );
  const landManaContext = useMemo<LandManaContext>(
    () => ({
      cardMetaByName,
      ownBattlefield: zones.battlefield.cards,
      opponentBattlefield: opponentBattlefieldCards,
      ...(spentGrants?.length ? { spentGrants } : {}),
      commanderColorIdentity,
      ownPlayerId: playerId,
    }),
    [cardMetaByName, zones.battlefield.cards, opponentBattlefieldCards, spentGrants, commanderColorIdentity, playerId],
  );
  // Tap for mana goes to the server first only in games with automated card effects.
  const gameId = useGameId();
  const readOnly = useGameActionsLocked();
  const manaCommands = useManaCommands(gameId);
  const activateAbilityCommands = useActivateAbilityCommands(gameId);
  const pushToast = usePushToast();
  const spectator = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.spectator ?? false : false,
  );
  const automateCardEffects = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.automateCardEffects ?? false : false,
  );
  const queryCardSupport = useCardSupportQuery();
  const rulesCapabilities = useAppSelector((state) =>
    gameId != null ? games.Selectors.getGame(state, gameId)?.info.rulesCapabilities : undefined,
  );
  const canQueryCardSupport = supportsCardSupportQuery(rulesCapabilities);
  // One gate for name-keyed client rules: quiet when automation is off or the server covers the card.
  useClientRuleGate(gameId, automateCardEffects, queryCardSupport, canQueryCardSupport, isSelf);
  const onTapAbilityFailed = useCallback(
    (cardName: string) => {
      pushToast(t('CardMenu.activateFailed', { card: cardName }), {
        severity: 'warning',
        icon: AlertTriangle,
        sessionScoped: true,
      });
    },
    [pushToast, t],
  );
  const onManaNotOffered = useCallback(
    (cardName: string) => {
      pushToast(t('CardMenu.manaNotOffered', { card: cardName }), {
        severity: 'warning',
        icon: AlertTriangle,
        sessionScoped: true,
      });
    },
    [pushToast, t],
  );
  const {
    onTapCards: onTapActivatedAbilityCards,
    activeTapAbilityChoice,
    pendingTapAbilityChoiceCount,
    chooseTapAbility,
    dismissTapAbilityChoice,
    dismissAllTapAbilityChoices,
  } = useTapActivatedAbility({
    isSelf,
    enabled: isSelf && automateCardEffects && !readOnly && canQueryCardSupport,
    gameId,
    queryCardSupport,
    activateAbilityCommands,
    onActivateFailed: onTapAbilityFailed,
  });
  const manaStepKey = useAppSelector((state) => {
    const game = gameId != null ? games.Selectors.getGame(state, gameId) : undefined;
    return `${game?.turnNumber ?? ''}:${game?.activePlayerId ?? ''}:${game?.activePhase ?? ''}`;
  });
  const serverMana = useMemo<ServerManaCommands | null>(
    () => (isSelf && automateCardEffects && !readOnly && manaCommands
      ? { ...manaCommands, tapByHand: (cardIds) => cardCommands.setTapped(cardIds, true) }
      : null),
    [isSelf, automateCardEffects, readOnly, manaCommands, cardCommands],
  );
  const {
    onTapCards: onLandTapCards,
    tapsForManaOnServer,
    tapForPick,
    tapForChoice,
    tapServerMana,
    paidManaApart,
    listsPaidMana,
    lastServerMana,
    undoServerMana,
    activeManaChoice,
    pendingManaChoiceCount,
    chooseManaColor,
    chooseManaColorForAll,
    unpickManaColor,
    chooseManaX,
    chooseSacrifice,
    chooseSpend,
    dismissManaChoice,
    dismissAllManaChoices,
    manaPoolNotes,
  } = useLandTapMana({
    isSelf,
    manaCounters,
    lifeCounter,
    counterCommands,
    landManaContext,
    onSay,
    serverMana,
    stepKey: manaStepKey,
    listsAbilities: canQueryCardSupport,
    onManaNotOffered,
    battlefield: zones.battlefield.cards,
  });
  const { showCardInfo } = useCardPreviewActions();
  const relatedViewItemsFor = useCallback(
    (cardName: string): ContextMenuItem[] =>
      buildRelatedViewItems(
        t,
        cardMetaByName.get(cardName)?.related ?? [],
        (name, ref) => (ref ? resolveTokenMeta(tokenMetaByName, ref)?.found : tokenMetaByName.get(name)?.found) ?? false,
        (ref) => {
          showCardInfo({ name: ref.name, scryfallId: ref.scryfallId });
          closeSeatCardMenu();
        },
      ),
    [t, cardMetaByName, tokenMetaByName, showCardInfo, closeSeatCardMenu],
  );

  const deckCount = zones.library.cardCount ?? 0;

  // Refs for measuring the library card and hand zone positions so we can
  // animate a card back travelling between them.
  const libraryRef = useRef<HTMLDivElement>(null);
  const handRef = useRef<HTMLDivElement>(null);

  const { flights, DRAW_ANIMATION_MS } = useDrawFlights({
    drawSeq,
    lastDrawCount,
    libraryRef,
    handRef,
    enabled: useBoardAnimations(),
  });

  const draw = useCallback(
    (n: number) => {
      // Server pops N off the top of the deck and broadcasts
      // Event_DrawCards; Redux updates hand + deck.cardCount from the
      // event, and the draw beacon starts the library→hand flights.
      zoneCommands.draw(n);
    },
    [zoneCommands],
  );

  const graveyardRef = useRef<HTMLDivElement>(null);
  const exileRef = useRef<HTMLDivElement>(null);
  const stackRef = useRef<HTMLDivElement>(null);

  // Marquee selection. Selection is single-zone — the marquee groups whatever
  // it touches by zone and picks the zone contributing the most cards. It is
  // this seat's share of the game-level selection, so selecting anywhere else
  // (own or opponent seat) clears it.
  const selectableCards = useMemo(
    () => ({
      hand: zones.hand.cards,
      battlefield: zones.battlefield.cards,
      stack: zones.stack.cards,
    }),
    [zones.hand.cards, zones.battlefield.cards, zones.stack.cards],
  );
  const { selection, setSelection, clearAllSelection, isSelected } = useSeatSelection(playerId, selectableCards);
  const seatId = playerId;
  const activeSeatDrag = useActiveSeatDrag();
  const seatDrag = activeSeatDrag?.seatPlayerId === seatId ? activeSeatDrag : null;
  const menuOwnerId = playerId;
  const gameSelection = useGameSelectionState();
  const seatMenu = seatCardMenu?.playerId === menuOwnerId ? seatCardMenu : null;
  const cardContextMenu = seatMenu?.kind === 'battlefield' ? seatMenu : null;
  const pileCardMenu = seatMenu?.kind === 'pile' ? seatMenu : null;
  const stackCardMenu = seatMenu?.kind === 'stack' ? seatMenu : null;
  const handCardMenu = seatMenu?.kind === 'hand' ? seatMenu : null;
  const zoneViewCardMenu = seatMenu?.kind === 'zoneView' ? seatMenu : null;
  // The seat root — used both to bound the marquee-start (only clicks
  // inside this box begin a marquee) and to query card elements when
  // finalizing the selection.
  const boxRef = useRef<HTMLDivElement>(null);

  const battlefieldDisplayList = zones.battlefield.cards;

  const menuShortcut = useMenuShortcut();

  const { marquee, onPointerDownBox } = useSeatMarquee({ playerId, handRef, stackRef, setSelection, clearAllSelection });

  const {
    life,
    setLife,
    openLifePrompt,
    openCounterPrompt,
    openAnnotationPrompt,
    openPTPrompt,
    openMoveXFromTopPrompt,
    openCountPrompt,
    openDrawCardsPrompt,
    openViewLibraryCountPrompt,
    openRevealTopCardsPrompt,
    openCardCounterPrompt,
    openAddCountersPrompt,
    openTokenCountPrompt,
    lastToken,
    setLastToken,
    openCreateTokenDialog,
  } = useSeatPrompts({
    seatId,
    lifeControl,
    battlefieldCards: battlefieldDisplayList,
    cardMetaByName,
    draw,
    zoneCommands,
    cardCommands,
    counterCommands,
  });
  const pendingTarget = usePendingTargetContext();
  const seatPending = pendingTarget.pending?.source.playerId === playerId ? pendingTarget.pending : null;
  const attachPending = useMemo(
    () => (seatPending?.kind === 'attach'
      ? { sourceCardId: seatPending.source.cardId, sourceCardName: seatPending.source.name }
      : null),
    [seatPending],
  );
  const attachExtraSourceIds = seatPending?.kind === 'attach' ? seatPending.extraSourceIds : NO_CARD_IDS;
  const { startArrow: startPendingArrow, startAttach: startPendingAttach, pickAttachTarget, pickArrowAt } = pendingTarget;
  const attachPicking = pendingTarget.pending?.kind === 'attach';
  const startDrawArrow = useCallback(
    ({ sourceCardId, sourceCardName, sourceZone }: { sourceCardId: number; sourceCardName: string; sourceZone: string }) =>
      startPendingArrow({ playerId, zone: sourceZone, cardId: sourceCardId, name: sourceCardName }),
    [startPendingArrow, playerId],
  );
  const startAttach = useCallback(
    (sourceCardIds: readonly number[], anchorName: string, sourceZone: ZoneNameValue = ZoneName.TABLE) => {
      const [anchorId, ...extraIds] = sourceCardIds;
      startPendingAttach({ playerId, zone: sourceZone, cardId: anchorId, name: anchorName }, extraIds);
    },
    [startPendingAttach, playerId],
  );
  const startTableArrow = useCallback(
    (sourceCardId: number, sourceCardName: string, ownerPlayerId?: number) =>
      startPendingArrow({ playerId: ownerPlayerId ?? playerId, zone: ZoneName.TABLE, cardId: sourceCardId, name: sourceCardName }),
    [startPendingArrow, playerId],
  );
  const landSearch = useLandSearch({
    isSelf,
    hydrated,
    playerId,
    gameId,
    automateCardEffects,
    canQueryCardSupport,
    queryCardSupport,
    battlefieldCards: zones.battlefield.cards,
    stackCards: zones.stack.cards,
    revealedLibraryCards: zones.library.revealedCards,
    lifeCounter,
    cardMetaByName,
    counterCommands,
    zoneCommands,
    onSay,
  });
  const saga = useSagaOffers({
    isSelf,
    automateCardEffects,
    gameId,
    playerId,
    battlefieldCards: zones.battlefield.cards,
    cardMetaByName,
    cardCommands,
  });
  const radialGestures = useRadialGestureContext();
  // The one decision point for tapping an untapped card, whichever entry point asked (click, shortcut, context menu,
  // action bars, selection bar). One card with something to choose opens the same menu a click opens and is not
  // tapped until a pick (the returned id marks it handled, so the caller sends nothing). Several cards tap together
  // and are asked afterwards, one pop-out each. With automation off the same decision runs: a land with several
  // colours asks first whichever way it is tapped, as the click always did.
  const onTapCards = useCallback(
    (tappedCards: readonly BattlefieldCardViewModel[]): readonly string[] => {
      const tapPlain = (cards: readonly BattlefieldCardViewModel[]) => onLandTapCards(cards);
      if (radialGestures?.isMenuTap()) {
        // The menu's own Tap chip (or its fallback): the plain tap the player chose, asking nothing more.
        return tapPlain(tappedCards);
      }
      const [only] = tappedCards;
      const id = only ? Number(only.id) : NaN;
      if (
        radialGestures && isSelf && !readOnly && tappedCards.length === 1
        && Number.isFinite(id) && !only.tapped && !only.faceDown
      ) {
        const tapNow = () => {
          const handled = new Set(tapPlain([only]));
          if (!handled.has(only.id)) {
            cardCommands.setTapped([id], true);
          }
        };
        if (radialGestures.requestTap({ playerId, zone: ZoneName.TABLE, cardId: id }, tapNow)) {
          return [only.id];
        }
      }
      const byServer = onLandTapCards(tappedCards);
      onTapActivatedAbilityCards(tappedCards, new Set(byServer));
      return byServer;
    },
    [
      onLandTapCards, onTapActivatedAbilityCards, radialGestures, isSelf, readOnly, playerId,
      cardCommands,
    ],
  );
  const onUntapCards = useCallback(
    (untappedCards: readonly BattlefieldCardViewModel[]): void => {
      if (!radialGestures || !isSelf || readOnly) {
        return;
      }
      for (const c of untappedCards) {
        const id = Number(c.id);
        if (Number.isFinite(id)) {
          radialGestures.closeOwnMenu({ playerId, zone: ZoneName.TABLE, cardId: id });
        }
      }
    },
    [radialGestures, isSelf, readOnly, playerId],
  );
  const { registerResolver } = useClientStackResolver();
  useEffect(() => {
    if (!isSelf) {
      return undefined;
    }
    return registerResolver((card, meta) => {
      if (isServerAbilityToken(card)) {
        return false;
      }
      const effectiveMeta = meta ?? cardMetaByName.get(card.name);
      if (resolveLandRampSpellSpec(card.name, effectiveMeta)) {
        landSearch.startRampFromStack(card, true);
        return true;
      }
      return false;
    });
  }, [isSelf, registerResolver, cardMetaByName, landSearch]);
  const battlefieldTarget = (card: { id: string; ownerPlayerId?: number }): ArrowTarget => {
    const onTable = zones.battlefield.cards.find((c) => boardCardKey(c, playerId) === boardCardKey(card, playerId));
    return {
      kind: 'card',
      playerId: card.ownerPlayerId ?? onTable?.ownerPlayerId ?? playerId,
      zone: ZoneName.TABLE,
      cardId: Number(card.id),
      attached: onTable?.attachTargetCardId != null && onTable.attachTargetCardId >= 0,
    };
  };
  const resolveAttachPress = (card: { id: string; ownerPlayerId?: number }) =>
    attachPicking && pickAttachTarget(battlefieldTarget(card));
  const cardOps = useBattlefieldCardOps({
    playerId,
    cards: battlefieldDisplayList,
    selection,
    setSelection,
    cardMetaByName,
    tokenMetaByName,
    deckCount,
    lifeControl,
    cardCommands,
    counterCommands,
    targetCommands,
    zoneCommands,
    prompts: {
      openAnnotationPrompt, openPTPrompt, openCardCounterPrompt, openAddCountersPrompt, openMoveXFromTopPrompt,
      openTokenCountPrompt,
    },
    setLastToken,
    startAttach,
    startArrow: startTableArrow,
    onTapCards,
    onUntapCards,
  });
  const handOps = useHandCardOps({ cards: zones.hand.cards, selection, cardMetaByName, zoneCommands, setSelection });
  // Displayed counts mirror Cockatrice desktop: read straight from the
  // server-authoritative `zone.cardCount` and DON'T decrement while a
  // card is under the cursor mid-drag. The desktop client also shows
  // the same pre-drop count until the server broadcasts the move back;
  // the visible "card in flight" is the drag ghost, not a badge tweak.
  // Zero before the player hydrates.
  const displayedDeckCount = zones.library.cardCount ?? 0;
  const displayedGraveyardCount = zones.graveyard.cardCount ?? 0;
  const displayedExileCount = zones.exile.cardCount ?? 0;

  const graveDisplayList = zones.graveyard.cards;
  const exileDisplayList = zones.exile.cards;
  const handDisplayList = zones.hand.cards;
  const handCount = zones.hand.cardCount ?? handDisplayList.length;
  const stackDisplayList = zones.stack.cards;

  const startMoveTopUntil = useMoveTopUntil({
    enabled: isSelf,
    stackCards: stackDisplayList,
    deckCount,
    describeCard,
    moveCards: zoneCommands.moveCards,
  });
  const openMoveTopUntilDialog = useCallback(
    () => openMoveTopUntil({ onSubmit: startMoveTopUntil }),
    [openMoveTopUntil, startMoveTopUntil],
  );

  const {
    graveMenuItemsSelf,
    graveMenuItemsOpponent,
    exileMenuItemsSelf,
    exileMenuItemsOpponent,
  } = usePileMenus({
    seatId,
    revealTargets,
    graveDisplayList,
    exileDisplayList,
    displayedGraveyardCount,
    displayedExileCount,
    menuShortcut,
    zoneCommands,
  });
  const specialActionOffer = useSpecialActionOffer({
    enabled: isSelf,
    battlefieldCards: zones.battlefield.cards,
    cardMeta: (cardName) => cardMetaByName.get(cardName),
  });
  const libraryOps = useLibraryOps({ deckCount, openCountPrompt, zoneCommands });
  const {
    libraryMenuItems,
    topLibraryItems,
    bottomLibraryItems,
  } = useLibraryMenuItems({
    seatId,
    deckCount,
    revealTargets,
    alwaysRevealTopCard,
    alwaysLookAtTopCard,
    zoneSettingsAllowed,
    draw,
    libraryOps,
    openDrawCardsPrompt,
    openViewLibraryCountPrompt,
    openRevealTopCardsPrompt,
    openMoveTopUntilDialog,
    onOpenDeckInEditor,
    menuShortcut,
    zoneCommands,
    plotTop: specialActionOffer('plotTop'),
  });
  const {
    handSize,
    handMenuItems,
    sortHandItems,
    revealHandItems,
  } = useHandMenuItems({ seatId, isSelf, hand: zones.hand, revealTargets, menuShortcut, zoneCommands });
  const {
    battlefieldMenuItems: baseBattlefieldMenuItems,
    opponentBattlefieldMenuItems,
  } = useBattlefieldMenuItems({
    seatId,
    customZones: zones.customZones ?? [],
    onSay,
    handMenuItems,
    libraryMenuItems,
    graveMenuItemsSelf,
    graveMenuItemsOpponent,
    exileMenuItemsSelf,
    exileMenuItemsOpponent,
    lifeControl,
    openLifePrompt,
    openCounterPrompt,
    manaCounters,
    commanderCounters,
    incrementAllCardCounters: cardOps.incrementAllCounters,
    battlefieldDisplayList,
    lastToken,
    openCreateTokenDialog,
    menuShortcut,
    undoResolve: model.seat.undoResolve,
    cardCommands,
    counterCommands,
    spectator,
  });
  const battlefieldMenuItems = useMemo<ContextMenuItem[]>(
    () => (lastServerMana
      ? [...baseBattlefieldMenuItems, { divider: true }, {
        label: t('PlayerBoard.undoMana', { card: lastServerMana.cardName }),
        onClick: undoServerMana,
      }]
      : baseBattlefieldMenuItems),
    [baseBattlefieldMenuItems, lastServerMana, undoServerMana, t],
  );
  useSeatShortcutOperations({
    seatId,
    isSelf,
    selection,
    selectedCardKeys: gameSelection?.selectedCardKeys ?? EMPTY_CARD_KEYS,
    deckCount,
    handCount,
    alwaysRevealTopCard,
    alwaysLookAtTopCard,
    zoneSettingsAllowed,
    manaCounters,
    lifeControl,
    lastToken,
    openLifePrompt,
    openCounterPrompt,
    openViewLibraryCountPrompt,
    openCreateTokenDialog,
    openMoveTopUntilDialog,
    cardOps,
    handOps,
    libraryOps,
    zoneCommands,
    cardCommands,
    counterCommands,
    targetCommands,
  });

  // Radial menu (#686): orbs for a mana source's colours, and the tap for the one picked.
  const tapLandsByHand = useCallback((cardIds: number[]) => cardCommands.setTapped(cardIds, true), [cardCommands]);
  const othersSelectedWith = useCallback(
    (card: BattlefieldCardViewModel) => {
      const isOwnSelected = (c: BattlefieldCardViewModel) => (c.ownerPlayerId ?? playerId) === playerId
        && Number.isFinite(Number(c.id)) && isSelected('battlefield', c);
      return isOwnSelected(card)
        ? battlefieldDisplayList.filter((c) => c.id !== card.id && !c.tapped && isOwnSelected(c))
        : [];
    },
    [isSelected, battlefieldDisplayList, playerId],
  );
  const landRadialMana = useLandRadialMana({
    canAct: isSelf && model.permissions.canAct,
    manaChoicePending: pendingManaChoiceCount > 0,
    landManaContext,
    paidManaApart,
    tapForPick,
    tapForChoice,
    tapByHand: tapLandsByHand,
    othersSelectedWith,
  });
  // Offer them to the board's radial gestures (#688), for this seat's own battlefield cards only: the gesture layer
  // reads a card from its DOM attributes, and another seat's card (an attached child fanned here) is its owner's.
  const radialBattlefield = useRef(battlefieldDisplayList);
  radialBattlefield.current = battlefieldDisplayList;
  const landRadialSource = useMemo<RadialSource>(() => {
    const cardFor = (ref: RadialCardRef) => (ref.zone === ZoneName.TABLE && ref.playerId === playerId
      ? radialBattlefield.current.find((c) => Number(c.id) === ref.cardId && (c.ownerPlayerId ?? playerId) === playerId)
      : undefined);
    // Also the Undo chip, on the one card the server can still undo mana for (#702).
    return createManaRadialSource({
      cardFor,
      landRadialMana,
      lastServerMana,
      undoServerMana,
      canUndo: isSelf && !readOnly,
      t,
    });
  }, [landRadialMana, playerId, lastServerMana, undoServerMana, isSelf, readOnly, t]);
  useRegisterRadialSource(landRadialSource);
  // Set below, once click-to-tap exists: the ability pop-out's Tap/Untap chip runs the same tap a plain click does.
  const toggleTappedRef = useRef<((card: BattlefieldCardViewModel) => void) | null>(null);
  const onAbilityToggleTapped = useCallback((card: BattlefieldCardViewModel) => toggleTappedRef.current?.(card), []);
  // Through a ref, like the tap: the ability source keeps one identity while the board and the pool change.
  const soleManaRef = useRef(landRadialMana.sole);
  soleManaRef.current = landRadialMana.sole;
  const soleManaOf = useCallback((card: BattlefieldCardViewModel) => soleManaRef.current(card), []);
  const listsPaidManaRef = useRef(listsPaidMana);
  listsPaidManaRef.current = listsPaidMana;
  const listsPaidManaOf = useCallback((card: BattlefieldCardViewModel) => listsPaidManaRef.current(card), []);
  useAbilityRadialSource({
    playerId,
    enabled: isSelf && model.permissions.canAct,
    battlefield: battlefieldDisplayList,
    cardMetaByName,
    onToggleTapped: onAbilityToggleTapped,
    soleManaOf,
    onTapForMana: tapServerMana,
    listsPaidMana: listsPaidManaOf,
  });

  const { onCardClick, onCardDoubleClick, onCardActivate, toggleTapped } = useSeatClickToPlay({
    playerId,
    canAct: model.permissions.canAct,
    selection,
    handDisplayList,
    stackDisplayList,
    battlefieldDisplayList,
    cardMetaByName,
    setCardMetaByName,
    zoneCommands,
    cardCommands,
    onTapCards,
  });
  toggleTappedRef.current = toggleTapped;

  const activateCardImpl = (
    zone: SeatSelectionZone,
    card: PlayerCardViewModel & { ownerPlayerId?: number },
    element: HTMLElement,
  ) => {
    if (pickArrowAt(element)) {
      return;
    }
    if (attachPicking) {
      if (zone === 'battlefield') {
        pickAttachTarget(battlefieldTarget(card));
      }
      return;
    }
    onCardActivate(zone, card);
  };
  const activateCardRef = useRef(activateCardImpl);
  activateCardRef.current = activateCardImpl;
  const activateCard = useCallback(
    (
      zone: SeatSelectionZone,
      card: PlayerCardViewModel & { ownerPlayerId?: number },
      element: HTMLElement,
    ) => activateCardRef.current(zone, card, element),
    [],
  );
  const openCardMenuAt = useCallback(
    (zone: SeatSelectionZone, card: BoardCardRef, rect: DOMRect) =>
      openSeatCardMenu({ kind: zone, playerId: menuOwnerId, cardId: boardCardKey(card, playerId), x: rect.left, y: rect.bottom }),
    [openSeatCardMenu, menuOwnerId, playerId],
  );

  const {
    startPileDrag,
    isDragging,
    startSeatCardDrag,
    keyboardMoveSource,
    stackZoneRef,
    handZoneRef,
    libraryZoneRef,
    graveyardZoneRef,
    exileZoneRef,
  } = useSeatDnd({
    seatId,
    seatDrag,
    selection,
    setSelection,
    resolveAttachPress,
    arrowPicking: pendingTarget.pending?.kind === 'arrow',
    printedPT: (cardName) => cardMetaByName.get(cardName)?.pt,
    isLand: (cardName) => handDragIsLand(cardMetaByName.get(cardName), cardName),
    stackDisplayList,
    handDisplayList,
    horizontalHand,
    handRef,
    stackRef,
    libraryRef,
    graveyardRef,
    exileRef,
    onCardClick,
    CARD_W_PX,
    CARD_H_PX,
    stackPileOptions,
  });

  const requestKeyboardMove = useKeyboardMove();
  const moveWithKeyboardImpl = (zone: SeatSelectionZone, card: PlayerCardViewModel & { ownerPlayerId?: number }) => {
    const zoneCards = zone === 'battlefield' ? battlefieldDisplayList : zone === 'hand' ? handDisplayList : stackDisplayList;
    const source = keyboardMoveSource(card, zone, zoneCards);
    if (source && requestKeyboardMove) {
      requestKeyboardMove({ source, name: card.name });
    }
  };
  const moveWithKeyboardRef = useRef(moveWithKeyboardImpl);
  moveWithKeyboardRef.current = moveWithKeyboardImpl;
  const moveWithKeyboard = useCallback(
    (zone: SeatSelectionZone, card: PlayerCardViewModel & { ownerPlayerId?: number }) =>
      moveWithKeyboardRef.current(zone, card),
    [],
  );

  const canAct = model.permissions.canAct;

  return useMemo(() => ({
    moveWithKeyboard,
    CARD_H_PX,
    CARD_W_PX,
    DRAW_ANIMATION_MS,
    alwaysLookAtTopCard,
    alwaysRevealTopCard,
    attachExtraSourceIds,
    activateCard,
    attachPending,
    attachPicking,
    activeManaChoice,
    activeTapAbilityChoice,
    chooseTapAbility,
    dismissAllTapAbilityChoices,
    dismissTapAbilityChoice,
    pendingTapAbilityChoiceCount,
    battlefieldDisplayList,
    battlefieldMenuItems,
    bottomLibraryItems,
    boxRef,
    canAct,
    cardCommands,
    cardContextMenu,
    cardMetaByName,
    cardOps,
    chooseManaColor,
    chooseManaColorForAll,
    tapsForManaOnServer,
    unpickManaColor,
    chooseManaX,
    chooseSacrifice,
    chooseSpend,
    closeSeatCardMenu,
    commanderCounters,
    counterCommands,
    deck: deckCards,
    deckCount,
    deckTopCard,
    dismissAllManaChoices,
    dismissManaChoice,
    displayedDeckCount,
    displayedExileCount,
    displayedGraveyardCount,
    draw,
    exileDisplayList,
    exileMenuItemsOpponent,
    exileMenuItemsSelf,
    exileZoneRef,
    flights,
    flipHandCardBacks,
    gameSelection,
    graveDisplayList,
    graveMenuItemsOpponent,
    graveMenuItemsSelf,
    graveyardZoneRef,
    handCardMenu,
    handCount,
    handDisplayList,
    handMenuItems,
    handOps,
    handOnTop,
    handPileOptions,
    handPlacement,
    handRef,
    handSize,
    handZoneRef,
    horizontalHand,
    isActive,
    isDragging,
    isSelf,
    landManaContext,
    landSearch,
    lastServerMana,
    lastToken,
    saga,
    libraryMenuItems,
    libraryZoneRef,
    life,
    lifeControl,
    manaCounters,
    manaPoolNotes,
    marquee,
    menuOwnerId,
    name,
    namedCounters,
    onCardDoubleClick,
    onOpenDeckInEditor,
    onPointerDownBox,
    openAnnotationPrompt,
    openCardCounterPrompt,
    openAddCountersPrompt,
    openCardMenuAt,
    openCountPrompt,
    openCounterPrompt,
    openCreateTokenDialog,
    openDrawCardsPrompt,
    openLifePrompt,
    openMoveTopUntilDialog,
    openMoveXFromTopPrompt,
    openPTPrompt,
    openRevealTopCardsPrompt,
    openSeatCardMenu,
    openTokenCountPrompt,
    openViewLibraryCountPrompt,
    openZoneView,
    opponentBattlefieldMenuItems,
    pendingManaChoiceCount,
    pileCardMenu,
    playerId,
    relatedViewItemsFor,
    resolveFaceImageUri,
    tokenArtFor,
    revealHandItems,
    revealTargets,
    seat,
    seatDrag,
    seatGrid,
    seatId,
    seatPending,
    selection,
    setCardMetaByName,
    setLife,
    setSelection,
    menuShortcut,
    sortHandItems,
    stackCardMenu,
    stackDisplayList,
    stackPileOptions,
    stackZoneRef,
    startAttach,
    startDrawArrow,
    startPileDrag,
    startSeatCardDrag,
    targetCommands,
    tokenMetaByName,
    topLibraryItems,
    undoServerMana,
    zoneCommands,
    zoneViewCardMenu,
    zones,
  }), [
    moveWithKeyboard,
    CARD_H_PX,
    CARD_W_PX,
    DRAW_ANIMATION_MS,
    alwaysLookAtTopCard,
    alwaysRevealTopCard,
    attachExtraSourceIds,
    activateCard,
    attachPending,
    attachPicking,
    activeManaChoice,
    activeTapAbilityChoice,
    chooseTapAbility,
    dismissAllTapAbilityChoices,
    dismissTapAbilityChoice,
    pendingTapAbilityChoiceCount,
    battlefieldDisplayList,
    battlefieldMenuItems,
    bottomLibraryItems,
    canAct,
    cardCommands,
    cardContextMenu,
    cardMetaByName,
    cardOps,
    chooseManaColor,
    chooseManaColorForAll,
    tapsForManaOnServer,
    unpickManaColor,
    chooseManaX,
    chooseSacrifice,
    chooseSpend,
    closeSeatCardMenu,
    commanderCounters,
    counterCommands,
    deckCards,
    deckCount,
    deckTopCard,
    dismissAllManaChoices,
    dismissManaChoice,
    displayedDeckCount,
    displayedExileCount,
    displayedGraveyardCount,
    draw,
    exileDisplayList,
    exileMenuItemsOpponent,
    exileMenuItemsSelf,
    exileZoneRef,
    flights,
    flipHandCardBacks,
    gameSelection,
    graveDisplayList,
    graveMenuItemsOpponent,
    graveMenuItemsSelf,
    graveyardZoneRef,
    handCardMenu,
    handCount,
    handDisplayList,
    handMenuItems,
    handOps,
    handOnTop,
    handPileOptions,
    handPlacement,
    handSize,
    handZoneRef,
    horizontalHand,
    isActive,
    isDragging,
    isSelf,
    landManaContext,
    landSearch,
    lastServerMana,
    lastToken,
    saga,
    libraryMenuItems,
    libraryZoneRef,
    life,
    lifeControl,
    manaCounters,
    manaPoolNotes,
    marquee,
    menuOwnerId,
    name,
    namedCounters,
    onCardDoubleClick,
    onOpenDeckInEditor,
    onPointerDownBox,
    openAnnotationPrompt,
    openCardCounterPrompt,
    openAddCountersPrompt,
    openCardMenuAt,
    openCountPrompt,
    openCounterPrompt,
    openCreateTokenDialog,
    openDrawCardsPrompt,
    openLifePrompt,
    openMoveTopUntilDialog,
    openMoveXFromTopPrompt,
    openPTPrompt,
    openRevealTopCardsPrompt,
    openSeatCardMenu,
    openTokenCountPrompt,
    openViewLibraryCountPrompt,
    openZoneView,
    opponentBattlefieldMenuItems,
    pendingManaChoiceCount,
    pileCardMenu,
    playerId,
    relatedViewItemsFor,
    resolveFaceImageUri,
    tokenArtFor,
    revealHandItems,
    revealTargets,
    seat,
    seatDrag,
    seatGrid,
    seatId,
    seatPending,
    selection,
    setCardMetaByName,
    setLife,
    setSelection,
    menuShortcut,
    sortHandItems,
    stackCardMenu,
    stackDisplayList,
    stackPileOptions,
    stackZoneRef,
    startAttach,
    startDrawArrow,
    startPileDrag,
    startSeatCardDrag,
    targetCommands,
    tokenMetaByName,
    topLibraryItems,
    undoServerMana,
    zoneCommands,
    zoneViewCardMenu,
    zones,
  ]);
}

export type PlayerSeat = ReturnType<typeof usePlayerSeat>;
