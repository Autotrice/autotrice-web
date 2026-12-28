import { useMemo } from 'react';
import { ZoneName } from '@autotrice/sockatrice';

import { isTargetingStackLocked } from '../../../hooks/boardInteractionMode';
import type { SeatSelection } from '../../../hooks/useSeatSelection';
import { playCardMoves } from '../../context-menus/CardContextMenu/handCardMenu.actions';
import { useGameId } from '../GameIdContext';
import type { PlayerCardViewModel, PlayerZoneCommands, SeatMoveDestination } from './playerBoard.types';
import { moveSelectedCards } from './selectionMoves';
import type { SeatCardMeta } from './useSeatCardMetadata';
import { usePreference } from '@app/hooks';

export interface UseHandCardOpsArgs {
  cards: readonly PlayerCardViewModel[];
  selection: SeatSelection | null;
  cardMetaByName: ReadonlyMap<string, SeatCardMeta>;
  zoneCommands: PlayerZoneCommands;
  setSelection?: (next: SeatSelection | null) => void;
}

export interface HandCardOps {
  play(faceDown: boolean): void;
  move(to: SeatMoveDestination): void;
}

export interface HandCardActions {
  /** Select every card in the hand. */
  selectAll(): void;
  forSelection(): HandCardOps | null;
}

export function useHandCardOps({ cards, selection, cardMetaByName, zoneCommands, setSelection }: UseHandCardOpsArgs): HandCardActions {
  const gameId = useGameId();
  const playToStack = usePreference('playToStack');
  return useMemo(() => ({
    selectAll: () => {
      if (cards.length > 0) {
        setSelection?.({ zone: 'hand', ids: new Set(cards.map((c) => c.id)) });
      }
    },
    forSelection: () => {
      if (selection?.zone !== 'hand') {
        return null;
      }
      const targets = Array.from(selection.ids)
        .map((id) => cards.find((c) => c.id === id))
        .filter((c): c is PlayerCardViewModel => c != null && Number.isFinite(Number(c.id)));
      if (targets.length === 0) {
        return null;
      }
      return {
        play: (faceDown) => {
          if (isTargetingStackLocked(gameId)) {
            return;
          }
          for (const { card, to } of playCardMoves(targets, (name) => cardMetaByName.get(name), { faceDown, playToStack })) {
            zoneCommands.moveCards(ZoneName.HAND, [card], to);
          }
        },
        move: (to) => moveSelectedCards(zoneCommands.moveCards, ZoneName.HAND, targets, to, (name) => cardMetaByName.get(name)),
      };
    },
  }), [cards, selection, cardMetaByName, zoneCommands, setSelection, playToStack, gameId]);
}
