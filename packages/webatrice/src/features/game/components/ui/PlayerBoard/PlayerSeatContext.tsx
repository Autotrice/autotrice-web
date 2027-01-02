import { useMemo, type ReactNode } from 'react';
import { createRequiredContext } from '../createRequiredContext';
import type { PlayerSeat } from './usePlayerSeat';

export type SeatCardFocusSlice = Pick<
  PlayerSeat,
  'playerId' | 'selection' | 'setSelection' | 'activateCard' | 'openCardMenuAt' | 'moveWithKeyboard'
>;

export type BattlefieldSeatSlice = Pick<
  PlayerSeat,
  | 'attachExtraSourceIds'
  | 'attachPending'
  | 'attachPicking'
  | 'battlefieldDisplayList'
  | 'cardMetaByName'
  | 'handOnTop'
  | 'isDragging'
  | 'isSelf'
  | 'landManaContext'
  | 'lifeControl'
  | 'menuOwnerId'
  | 'name'
  | 'onCardDoubleClick'
  | 'openSeatCardMenu'
  | 'playerId'
  | 'resolveFaceImageUri'
  | 'tokenArtFor'
  | 'seatGrid'
  | 'seatId'
  | 'selection'
  | 'startSeatCardDrag'
  | 'tokenMetaByName'
>;

export type SeatCommandsSlice = Pick<
  PlayerSeat,
  | 'cardCommands'
  | 'closeSeatCardMenu'
  | 'counterCommands'
  | 'draw'
  | 'lastToken'
  | 'menuShortcut'
  | 'onCardDoubleClick'
  | 'openCounterPrompt'
  | 'openCreateTokenDialog'
  | 'openDrawCardsPrompt'
  | 'openLifePrompt'
  | 'openMoveXFromTopPrompt'
  | 'openSeatCardMenu'
  | 'openTokenCountPrompt'
  | 'openZoneView'
  | 'relatedViewItemsFor'
  | 'setLife'
  | 'startAttach'
  | 'startDrawArrow'
  | 'startPileDrag'
  | 'startSeatCardDrag'
  | 'tapsForManaOnServer'
  | 'zoneCommands'
>;

export type SeatZonesSlice = Pick<
  PlayerSeat,
  | 'CARD_H_PX'
  | 'CARD_W_PX'
  | 'battlefieldDisplayList'
  | 'canAct'
  | 'cardMetaByName'
  | 'commanderCounters'
  | 'deck'
  | 'deckCount'
  | 'deckTopCard'
  | 'displayedDeckCount'
  | 'displayedExileCount'
  | 'displayedGraveyardCount'
  | 'exileDisplayList'
  | 'exileZoneRef'
  | 'flipHandCardBacks'
  | 'graveDisplayList'
  | 'graveyardZoneRef'
  | 'handCount'
  | 'handDisplayList'
  | 'handOnTop'
  | 'handPileOptions'
  | 'handPlacement'
  | 'handRef'
  | 'handSize'
  | 'handZoneRef'
  | 'horizontalHand'
  | 'isActive'
  | 'isSelf'
  | 'landManaContext'
  | 'libraryZoneRef'
  | 'life'
  | 'lifeControl'
  | 'manaCounters'
  | 'manaPoolNotes'
  | 'menuOwnerId'
  | 'name'
  | 'namedCounters'
  | 'playerId'
  | 'resolveFaceImageUri'
  | 'tokenArtFor'
  | 'revealTargets'
  | 'seat'
  | 'seatGrid'
  | 'seatId'
  | 'stackDisplayList'
  | 'stackPileOptions'
  | 'stackZoneRef'
  | 'tokenMetaByName'
  | 'zones'
>;

export type SeatInteractionSlice = Pick<
  PlayerSeat,
  | 'cardContextMenu'
  | 'cardOps'
  | 'gameSelection'
  | 'handCardMenu'
  | 'handOps'
  | 'isDragging'
  | 'landSearch'
  | 'onPointerDownBox'
  | 'pileCardMenu'
  | 'seatDrag'
  | 'selection'
  | 'setSelection'
  | 'stackCardMenu'
  | 'zoneViewCardMenu'
>;

export type SeatMenusSlice = Pick<
  PlayerSeat,
  | 'battlefieldMenuItems'
  | 'exileMenuItemsOpponent'
  | 'exileMenuItemsSelf'
  | 'graveMenuItemsOpponent'
  | 'graveMenuItemsSelf'
  | 'handMenuItems'
  | 'libraryMenuItems'
  | 'opponentBattlefieldMenuItems'
  | 'revealHandItems'
  | 'sortHandItems'
>;

const [RawPlayerSeatProvider, usePlayerSeatContext] = createRequiredContext<PlayerSeat>('PlayerSeatContext');
const [SeatCardFocusProvider, useSeatCardFocusContext] = createRequiredContext<SeatCardFocusSlice>('SeatCardFocusContext');
const [BattlefieldSeatProvider, useBattlefieldSeatContext] = createRequiredContext<BattlefieldSeatSlice>('BattlefieldSeatContext');
const [SeatCommandsProvider, useSeatCommandsContext] = createRequiredContext<SeatCommandsSlice>('SeatCommandsContext');
const [SeatZonesProvider, useSeatZonesContext] = createRequiredContext<SeatZonesSlice>('SeatZonesContext');
const [SeatInteractionProvider, useSeatInteractionContext] = createRequiredContext<SeatInteractionSlice>('SeatInteractionContext');
const [SeatMenusProvider, useSeatMenusContext] = createRequiredContext<SeatMenusSlice>('SeatMenusContext');

export {
  usePlayerSeatContext,
  useSeatCardFocusContext,
  useBattlefieldSeatContext,
  useSeatCommandsContext,
  useSeatZonesContext,
  useSeatInteractionContext,
  useSeatMenusContext,
};

/**
 * Provides the full `PlayerSeat` context alongside memoized narrow slices so consumers only
 * subscribe to the domain they read and high-churn state (marquee, draw flights, open menus,
 * selection, rebuilt menu arrays) does not trigger unrelated re-renders.
 *
 * Prebuilt context-menu arrays live in `SeatMenusContext` because the menu hooks return fresh
 * arrays when board, hand, mana, or undo state updates.
 */
export function PlayerSeatProvider({ value, children }: { value: PlayerSeat; children: ReactNode }) {
  const focusSlice = useMemo<SeatCardFocusSlice>(() => ({
    playerId: value.playerId,
    selection: value.selection,
    setSelection: value.setSelection,
    activateCard: value.activateCard,
    openCardMenuAt: value.openCardMenuAt,
    moveWithKeyboard: value.moveWithKeyboard,
  }), [
    value.playerId,
    value.selection,
    value.setSelection,
    value.activateCard,
    value.openCardMenuAt,
    value.moveWithKeyboard,
  ]);

  const battlefieldSlice = useMemo<BattlefieldSeatSlice>(() => ({
    attachExtraSourceIds: value.attachExtraSourceIds,
    attachPending: value.attachPending,
    attachPicking: value.attachPicking,
    battlefieldDisplayList: value.battlefieldDisplayList,
    cardMetaByName: value.cardMetaByName,
    handOnTop: value.handOnTop,
    isDragging: value.isDragging,
    isSelf: value.isSelf,
    landManaContext: value.landManaContext,
    lifeControl: value.lifeControl,
    menuOwnerId: value.menuOwnerId,
    name: value.name,
    onCardDoubleClick: value.onCardDoubleClick,
    openSeatCardMenu: value.openSeatCardMenu,
    playerId: value.playerId,
    resolveFaceImageUri: value.resolveFaceImageUri,
    tokenArtFor: value.tokenArtFor,
    seatGrid: value.seatGrid,
    seatId: value.seatId,
    selection: value.selection,
    startSeatCardDrag: value.startSeatCardDrag,
    tokenMetaByName: value.tokenMetaByName,
  }), [
    value.attachExtraSourceIds,
    value.attachPending,
    value.attachPicking,
    value.battlefieldDisplayList,
    value.cardMetaByName,
    value.handOnTop,
    value.isDragging,
    value.isSelf,
    value.landManaContext,
    value.lifeControl,
    value.menuOwnerId,
    value.name,
    value.onCardDoubleClick,
    value.openSeatCardMenu,
    value.playerId,
    value.resolveFaceImageUri,
    value.tokenArtFor,
    value.seatGrid,
    value.seatId,
    value.selection,
    value.startSeatCardDrag,
    value.tokenMetaByName,
  ]);

  const commandsSlice = useMemo<SeatCommandsSlice>(() => ({
    cardCommands: value.cardCommands,
    closeSeatCardMenu: value.closeSeatCardMenu,
    counterCommands: value.counterCommands,
    draw: value.draw,
    lastToken: value.lastToken,
    menuShortcut: value.menuShortcut,
    onCardDoubleClick: value.onCardDoubleClick,
    openCounterPrompt: value.openCounterPrompt,
    openCreateTokenDialog: value.openCreateTokenDialog,
    openDrawCardsPrompt: value.openDrawCardsPrompt,
    openLifePrompt: value.openLifePrompt,
    openMoveXFromTopPrompt: value.openMoveXFromTopPrompt,
    openSeatCardMenu: value.openSeatCardMenu,
    openTokenCountPrompt: value.openTokenCountPrompt,
    openZoneView: value.openZoneView,
    relatedViewItemsFor: value.relatedViewItemsFor,
    setLife: value.setLife,
    startAttach: value.startAttach,
    startDrawArrow: value.startDrawArrow,
    startPileDrag: value.startPileDrag,
    startSeatCardDrag: value.startSeatCardDrag,
    tapsForManaOnServer: value.tapsForManaOnServer,
    zoneCommands: value.zoneCommands,
  }), [
    value.cardCommands,
    value.closeSeatCardMenu,
    value.counterCommands,
    value.draw,
    value.lastToken,
    value.menuShortcut,
    value.onCardDoubleClick,
    value.openCounterPrompt,
    value.openCreateTokenDialog,
    value.openDrawCardsPrompt,
    value.openLifePrompt,
    value.openMoveXFromTopPrompt,
    value.openSeatCardMenu,
    value.openTokenCountPrompt,
    value.openZoneView,
    value.relatedViewItemsFor,
    value.setLife,
    value.startAttach,
    value.startDrawArrow,
    value.startPileDrag,
    value.startSeatCardDrag,
    value.tapsForManaOnServer,
    value.zoneCommands,
  ]);

  const zonesSlice = useMemo<SeatZonesSlice>(() => ({
    CARD_H_PX: value.CARD_H_PX,
    CARD_W_PX: value.CARD_W_PX,
    battlefieldDisplayList: value.battlefieldDisplayList,
    canAct: value.canAct,
    cardMetaByName: value.cardMetaByName,
    commanderCounters: value.commanderCounters,
    deck: value.deck,
    deckCount: value.deckCount,
    deckTopCard: value.deckTopCard,
    displayedDeckCount: value.displayedDeckCount,
    displayedExileCount: value.displayedExileCount,
    displayedGraveyardCount: value.displayedGraveyardCount,
    exileDisplayList: value.exileDisplayList,
    exileZoneRef: value.exileZoneRef,
    flipHandCardBacks: value.flipHandCardBacks,
    graveDisplayList: value.graveDisplayList,
    graveyardZoneRef: value.graveyardZoneRef,
    handCount: value.handCount,
    handDisplayList: value.handDisplayList,
    handOnTop: value.handOnTop,
    handPileOptions: value.handPileOptions,
    handPlacement: value.handPlacement,
    handRef: value.handRef,
    handSize: value.handSize,
    handZoneRef: value.handZoneRef,
    horizontalHand: value.horizontalHand,
    isActive: value.isActive,
    isSelf: value.isSelf,
    landManaContext: value.landManaContext,
    libraryZoneRef: value.libraryZoneRef,
    life: value.life,
    lifeControl: value.lifeControl,
    manaCounters: value.manaCounters,
    manaPoolNotes: value.manaPoolNotes,
    menuOwnerId: value.menuOwnerId,
    name: value.name,
    namedCounters: value.namedCounters,
    playerId: value.playerId,
    resolveFaceImageUri: value.resolveFaceImageUri,
    tokenArtFor: value.tokenArtFor,
    revealTargets: value.revealTargets,
    seat: value.seat,
    seatGrid: value.seatGrid,
    seatId: value.seatId,
    stackDisplayList: value.stackDisplayList,
    stackPileOptions: value.stackPileOptions,
    stackZoneRef: value.stackZoneRef,
    tokenMetaByName: value.tokenMetaByName,
    zones: value.zones,
  }), [
    value.CARD_H_PX,
    value.CARD_W_PX,
    value.battlefieldDisplayList,
    value.canAct,
    value.cardMetaByName,
    value.commanderCounters,
    value.deck,
    value.deckCount,
    value.deckTopCard,
    value.displayedDeckCount,
    value.displayedExileCount,
    value.displayedGraveyardCount,
    value.exileDisplayList,
    value.exileZoneRef,
    value.flipHandCardBacks,
    value.graveDisplayList,
    value.graveyardZoneRef,
    value.handCount,
    value.handDisplayList,
    value.handOnTop,
    value.handPileOptions,
    value.handPlacement,
    value.handRef,
    value.handSize,
    value.handZoneRef,
    value.horizontalHand,
    value.isActive,
    value.isSelf,
    value.landManaContext,
    value.libraryZoneRef,
    value.life,
    value.lifeControl,
    value.manaCounters,
    value.manaPoolNotes,
    value.menuOwnerId,
    value.name,
    value.namedCounters,
    value.playerId,
    value.resolveFaceImageUri,
    value.tokenArtFor,
    value.revealTargets,
    value.seat,
    value.seatGrid,
    value.seatId,
    value.stackDisplayList,
    value.stackPileOptions,
    value.stackZoneRef,
    value.tokenMetaByName,
    value.zones,
  ]);

  const interactionSlice = useMemo<SeatInteractionSlice>(() => ({
    cardContextMenu: value.cardContextMenu,
    cardOps: value.cardOps,
    gameSelection: value.gameSelection,
    handCardMenu: value.handCardMenu,
    handOps: value.handOps,
    isDragging: value.isDragging,
    landSearch: value.landSearch,
    onPointerDownBox: value.onPointerDownBox,
    pileCardMenu: value.pileCardMenu,
    seatDrag: value.seatDrag,
    selection: value.selection,
    setSelection: value.setSelection,
    stackCardMenu: value.stackCardMenu,
    zoneViewCardMenu: value.zoneViewCardMenu,
  }), [
    value.cardContextMenu,
    value.cardOps,
    value.gameSelection,
    value.handCardMenu,
    value.handOps,
    value.isDragging,
    value.landSearch,
    value.onPointerDownBox,
    value.pileCardMenu,
    value.seatDrag,
    value.selection,
    value.setSelection,
    value.stackCardMenu,
    value.zoneViewCardMenu,
  ]);

  const menusSlice = useMemo<SeatMenusSlice>(() => ({
    battlefieldMenuItems: value.battlefieldMenuItems,
    exileMenuItemsOpponent: value.exileMenuItemsOpponent,
    exileMenuItemsSelf: value.exileMenuItemsSelf,
    graveMenuItemsOpponent: value.graveMenuItemsOpponent,
    graveMenuItemsSelf: value.graveMenuItemsSelf,
    handMenuItems: value.handMenuItems,
    libraryMenuItems: value.libraryMenuItems,
    opponentBattlefieldMenuItems: value.opponentBattlefieldMenuItems,
    revealHandItems: value.revealHandItems,
    sortHandItems: value.sortHandItems,
  }), [
    value.battlefieldMenuItems,
    value.exileMenuItemsOpponent,
    value.exileMenuItemsSelf,
    value.graveMenuItemsOpponent,
    value.graveMenuItemsSelf,
    value.handMenuItems,
    value.libraryMenuItems,
    value.opponentBattlefieldMenuItems,
    value.revealHandItems,
    value.sortHandItems,
  ]);

  return (
    <RawPlayerSeatProvider value={value}>
      <SeatCardFocusProvider value={focusSlice}>
        <BattlefieldSeatProvider value={battlefieldSlice}>
          <SeatCommandsProvider value={commandsSlice}>
            <SeatZonesProvider value={zonesSlice}>
              <SeatInteractionProvider value={interactionSlice}>
                <SeatMenusProvider value={menusSlice}>
                  {children}
                </SeatMenusProvider>
              </SeatInteractionProvider>
            </SeatZonesProvider>
          </SeatCommandsProvider>
        </BattlefieldSeatProvider>
      </SeatCardFocusProvider>
    </RawPlayerSeatProvider>
  );
}
