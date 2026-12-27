import { useCallback, useMemo } from 'react';

import { games, server, type GameEntry, type PlayerEntry } from '@autotrice/data';
import { useAppSelector } from '@app/store';
import { useUserCapabilities } from '@app/hooks';

import { useTestPlayerCommands } from '../components/ui/GameBoardCell/useTestPlayerCommands';

const NO_PLAYERS: PlayerEntry[] = [];

function pickGame<T>(gameId: number | undefined, read: (game: GameEntry) => T) {
  return (state: Parameters<typeof games.Selectors.getGame>[0]): T | undefined => {
    const game = gameId != null ? games.Selectors.getGame(state, gameId) : undefined;
    return game ? read(game) : undefined;
  };
}

export interface TestPlayerAddRequest {
  deckId: number;
  name?: string;
}

export interface TestPlayerCallbacks {
  onSuccess?: () => void;
  onFailure?: (responseCode: number) => void;
}

/**
 * Admin-only test players (Autotrice/autotrice#2325). Offered only when the server announces them (the develop
 * deployment), the user is an admin, and they sit in the game as a player (not a spectator or judge, not a replay):
 * the server refuses everyone else. `controlled` lists the test players this user seated, in seat order.
 */
export function useTestPlayers(gameId: number | undefined) {
  const commands = useTestPlayerCommands(gameId);
  const supported = useAppSelector(server.Selectors.getSupportsTestPlayers);
  const { isAdmin } = useUserCapabilities();
  // Only the fields read here, so users of this hook don't re-render on every game change.
  const pick = <T>(read: (game: GameEntry) => T) => pickGame(gameId, read);
  const seatOrder = useAppSelector(pick((game) => game.seatOrder));
  const players = useAppSelector(pick((game) => game.players));
  const ownPlayerId = useAppSelector(pick((game) => game.ownPlayerId ?? game.localPlayerId));
  // Not the seat of a player whose turn the user controls (CR 722), which is acted as the same way.
  const actingPlayerId = useAppSelector((state) =>
    gameId != null ? games.Selectors.getActingTestPlayerId(state, gameId) : undefined);
  const seated = useAppSelector(pick((game) => !game.spectator && !game.judge && !game.replay)) === true
    && ownPlayerId != null && ownPlayerId >= 0;
  const enabled = supported && isAdmin && seated;

  const controlled = useMemo(() => {
    if (!enabled || !seatOrder || !players) {
      return NO_PLAYERS;
    }
    return seatOrder
      .map((id) => players[id])
      .filter((player): player is PlayerEntry =>
        !!player && !!player.properties.testPlayer && player.properties.testPlayerControllerId === ownPlayerId);
  }, [enabled, seatOrder, players, ownPlayerId]);

  const add = useCallback((request: TestPlayerAddRequest, callbacks?: TestPlayerCallbacks) => {
    commands.add(request.deckId, request.name, callbacks);
  }, [commands]);

  const remove = useCallback((playerId: number, callbacks?: TestPlayerCallbacks) => {
    commands.remove(playerId, callbacks);
  }, [commands]);

  // Acts as a controlled test player, or as the own seat for its id or undefined.
  const actAs = useCallback((playerId: number | undefined) => {
    commands.setActingPlayer(playerId === ownPlayerId ? undefined : playerId);
  }, [commands, ownPlayerId]);

  const controls = useCallback(
    (playerId: number) => controlled.some((player) => player.properties.playerId === playerId),
    [controlled],
  );

  return { enabled, ownPlayerId, actingPlayerId, controlled, controls, add, remove, actAs, commands };
}
