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

const [RawPlayerSeatProvider, usePlayerSeatContext] = createRequiredContext<PlayerSeat>('PlayerSeatContext');
const [SeatCardFocusProvider, useSeatCardFocusContext] = createRequiredContext<SeatCardFocusSlice>('SeatCardFocusContext');
const [BattlefieldSeatProvider, useBattlefieldSeatContext] = createRequiredContext<BattlefieldSeatSlice>('BattlefieldSeatContext');

export { usePlayerSeatContext, useSeatCardFocusContext, useBattlefieldSeatContext };

/**
 * Provides the full `PlayerSeat` context alongside memoized narrow slices for `Battlefield` and
 * `useSeatCardFocus`, so high-churn seat state (marquee drag, draw flights, open dialogs/menus,
 * hand/mana updates) does not force a full battlefield re-render.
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

  return (
    <RawPlayerSeatProvider value={value}>
      <SeatCardFocusProvider value={focusSlice}>
        <BattlefieldSeatProvider value={battlefieldSlice}>
          {children}
        </BattlefieldSeatProvider>
      </SeatCardFocusProvider>
    </RawPlayerSeatProvider>
  );
}
