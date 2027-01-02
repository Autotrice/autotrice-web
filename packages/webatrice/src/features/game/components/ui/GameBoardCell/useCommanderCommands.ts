import { useMemo } from 'react';
import { useStore } from 'react-redux';

import { games, type Enriched } from '@autotrice/data';
import { useWebClient } from '@autotrice/data/react';
import { ZoneName } from '@autotrice/sockatrice';
import type { Command_SetDesignation_Designation, MoveCardParams } from '@autotrice/sockatrice/generated';

import type { RootState } from '@app/store';

import { quickUndoTarget } from '../../UndoHistory/quickUndoTarget';
import { useGameId } from '../GameIdContext';
import { sendResolveOnce, type ResolveOffer } from './sendResolveOnce';

// The command zone's wire name. Servatrice creates it only in Commander-rules games, so it
// is not one of the protocol's built-in ZoneName values.
export const COMMAND_ZONE = 'command';

export interface CommanderCommands {
  /** Gives a designation to the local player. */
  claim: (designation: Command_SetDesignation_Designation) => void;
  /** Clears an exclusive designation from everyone (playerId -1). */
  clear: (designation: Command_SetDesignation_Designation) => void;
  /** Clears a per-player non-exclusive designation (CITYS_BLESSING) from the local player only. */
  clearSelf: (designation: Command_SetDesignation_Designation) => void;
  /** Moves a commander named in a return offer back to the command zone. */
  returnCommander: (offer: Enriched.CommanderReturnOffer) => void;
}

export function useCommanderCommands(localPlayerId: number | undefined): CommanderCommands | undefined {
  const gameId = useGameId();
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null || localPlayerId == null) {
      return undefined;
    }
    return {
      claim: (designation) => webClient.request.game.setDesignation(gameId, { designation, playerId: localPlayerId }),
      clear: (designation) => webClient.request.game.setDesignation(gameId, { designation, playerId: -1 }),
      clearSelf: (designation) =>
        webClient.request.game.setDesignation(gameId, { designation, playerId: localPlayerId, clear: true }),
      returnCommander: (offer) => {
        if (offer.zoneName === ZoneName.DECK && offer.position < 0) {
          return;
        }
        webClient.request.game.moveCard(gameId, {
          startPlayerId: localPlayerId,
          startZone: offer.zoneName,
          // The library is hidden, so the server addresses its cards by position.
          cardsToMove: { card: [{ cardId: offer.zoneName === ZoneName.DECK ? offer.position : offer.cardId }] },
          targetPlayerId: localPlayerId,
          targetZone: COMMAND_ZONE,
          x: 0,
          y: 0,
          isReversed: false,
        });
      },
    };
  }, [gameId, localPlayerId, webClient]);
}

export function useUndoResolveCommand(): (() => void) | undefined {
  const gameId = useGameId();
  const webClient = useWebClient();
  const store = useStore<RootState>();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    return () => {
      const { toRecordId } = quickUndoTarget(games.Selectors.getResolveHistory(store.getState(), gameId));
      // A plain undo sends no record id, as before.
      if (toRecordId === undefined) {
        webClient.request.game.undoResolve(gameId);
      } else {
        webClient.request.game.undoResolve(gameId, toRecordId);
      }
    };
  }, [gameId, webClient, store]);
}

export interface SharedStackCommands {
  /**
   * count: absent or 1 resolves one member of a grouped trigger offer, 0 resolves all, N resolves up to N.
   * A repeat of a request the server has not answered yet is ignored.
   */
  resolveCard: (cardId: number, count?: number, offer?: ResolveOffer) => void;
  /** Takes the other offers of the same trigger into this token's group instead of resolving it. */
  mergeOffers: (cardId: number) => void;
  moveCard: (params: MoveCardParams, judgeTargetId?: number) => void;
}

export function useStackCommands(): SharedStackCommands | undefined {
  const gameId = useGameId();
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    return {
      resolveCard: (cardId, count, offer) => sendResolveOnce(webClient.request.game, gameId, cardId, count, offer),
      mergeOffers: (cardId) => webClient.request.game.resolveCard(gameId, { cardId, merge: true }),
      moveCard: (params, judgeTargetId) => webClient.request.game.moveCard(gameId, params, judgeTargetId),
    };
  }, [gameId, webClient]);
}

/** Moves a Saga the server flagged as finished (SBA_SAGA_SACRIFICE) from the battlefield to its owner's graveyard. */
export function useSagaSacrificeCommand(localPlayerId: number | undefined): ((cardId: number) => void) | undefined {
  const gameId = useGameId();
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null || localPlayerId == null) {
      return undefined;
    }
    return (cardId: number) => webClient.request.game.moveCard(gameId, {
      startPlayerId: localPlayerId,
      startZone: ZoneName.TABLE,
      cardsToMove: { card: [{ cardId }] },
      targetPlayerId: localPlayerId,
      targetZone: ZoneName.GRAVE,
      x: 0,
      y: 0,
      isReversed: false,
    });
  }, [gameId, localPlayerId, webClient]);
}
