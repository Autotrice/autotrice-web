import { useMemo } from 'react';

import { useWebClient } from '@autotrice/data/react';
import { Command_CommanderParty_PartyAction } from '@autotrice/sockatrice/generated';

import { useGameId } from '../GameIdContext';

export interface CommanderPartyCommands {
  chooseCard: (cardId: string) => void;
  setPosition: (position: number, playerId?: number) => void;
  advancePosition: (delta: number, playerId?: number) => void;
  changeCounter: (counterKey: string, delta: number) => void;
  changePlayerCounter: (playerId: number, counterKey: string, delta: number) => void;
  setStatus: (playerId: number, statusId: string) => void;
  moveCounters: (counterKey: string, targetCounterKey: string, playerId: number, amount: number) => void;
}

/** The Commander Party actions for the active game, or undefined outside a game. */
export function useCommanderPartyCommands(): CommanderPartyCommands | undefined {
  const gameId = useGameId();
  const webClient = useWebClient();
  return useMemo(() => {
    if (gameId == null) {
      return undefined;
    }
    const send = webClient.request.game.commanderParty;
    return {
      chooseCard: (cardId) => send(gameId, { action: Command_CommanderParty_PartyAction.CHOOSE_CARD, cardId }),
      setPosition: (amount, playerId = -1) =>
        send(gameId, { action: Command_CommanderParty_PartyAction.SET_POSITION, amount, playerId }),
      advancePosition: (amount, playerId = -1) =>
        send(gameId, { action: Command_CommanderParty_PartyAction.ADVANCE_POSITION, amount, playerId }),
      changeCounter: (counterKey, amount) =>
        send(gameId, { action: Command_CommanderParty_PartyAction.SET_COUNTER, counterKey, amount }),
      changePlayerCounter: (playerId, counterKey, amount) =>
        send(gameId, { action: Command_CommanderParty_PartyAction.SET_PLAYER_COUNTER, playerId, counterKey, amount }),
      setStatus: (playerId, statusId) =>
        send(gameId, { action: Command_CommanderParty_PartyAction.SET_STATUS, playerId, statusId }),
      moveCounters: (counterKey, targetCounterKey, playerId, amount) =>
        send(gameId, {
          action: Command_CommanderParty_PartyAction.MOVE_COUNTERS,
          counterKey,
          targetCounterKey,
          playerId,
          amount,
        }),
    };
  }, [gameId, webClient]);
}
