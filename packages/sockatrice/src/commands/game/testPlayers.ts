import { create } from '@bufbuild/protobuf';
import {
  Command_AddTestPlayer_ext,
  Command_AddTestPlayerSchema,
  Command_RemoveTestPlayer_ext,
  Command_RemoveTestPlayerSchema,
  Response_AddTestPlayer_ext,
} from '../../generated';
import type { CommandFailure } from '../../types/CommandFailure';
import { WebClient } from '../../WebClient';

// Admin-only test players (Autotrice/autotrice#2325), offered only when Event_ServerIdentification announces
// supports_test_players. The admin who seats a test player controls it and acts for it through
// CommandContainer.acting_player_id (see setActingPlayer).

export interface AddTestPlayerParams {
  /** One of the admin's own saved decks (the deck list's ids). */
  deckId: number;
  /** Display name; empty lets the server name it "Test player N". */
  name?: string;
  /** Mark it ready once its deck is loaded. The server defaults to true. */
  ready?: boolean;
}

export interface TestPlayerCallbacks<T = void> {
  onSuccess?: (result: T) => void;
  onFailure?: (responseCode: number, failure?: CommandFailure) => void;
}

/** Seats a test player before the game starts. Reports the new seat's player id. */
export function addTestPlayer(gameId: number, params: AddTestPlayerParams, callbacks?: TestPlayerCallbacks<number>): void {
  const name = params.name?.trim();
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_AddTestPlayer_ext,
    create(Command_AddTestPlayerSchema, {
      deckId: params.deckId,
      ...(name ? { name } : {}),
      ...(params.ready !== undefined ? { ready: params.ready } : {}),
    }),
    {
      responseExt: Response_AddTestPlayer_ext,
      onSuccess: (response) => callbacks?.onSuccess?.(response.playerId),
      onError: (responseCode, _raw, failure) => callbacks?.onFailure?.(responseCode, failure),
    },
  );
}

/** Removes a test player the user controls, before the game starts. */
export function removeTestPlayer(gameId: number, playerId: number, callbacks?: TestPlayerCallbacks): void {
  WebClient.instance.protobuf.sendGameCommand(
    gameId,
    Command_RemoveTestPlayer_ext,
    create(Command_RemoveTestPlayerSchema, { playerId }),
    {
      onSuccess: () => callbacks?.onSuccess?.(),
      onError: (responseCode, _raw, failure) => callbacks?.onFailure?.(responseCode, failure),
    },
  );
}

/**
 * Makes this game's commands act as `playerId`, a test player the user controls, or as the user's own seat when
 * undefined. Commands the server takes only from the own seat (leave, kick, judge, adding or removing test players)
 * are always sent from it.
 */
export function setActingPlayer(gameId: number, playerId: number | undefined): void {
  const client = WebClient.instance;
  client.protobuf.setActingPlayer(gameId, playerId);
  // Always reported, so the store resyncs even if it drifted from the transport.
  client.response.game.actingPlayerChanged?.(gameId, playerId);
}
