vi.mock('../../WebClient');

import { create, isFieldSet } from '@bufbuild/protobuf';
import { WebClient } from '../../WebClient';
import {
  Command_AddTestPlayer_ext,
  Command_AddTestPlayerSchema,
  Command_RemoveTestPlayer_ext,
  Response_AddTestPlayer_ext,
  Response_AddTestPlayerSchema,
  type Command_AddTestPlayer,
  type Command_RemoveTestPlayer,
} from '../../generated';
import { addTestPlayer, removeTestPlayer, setActingPlayer } from './testPlayers';

const lastCall = () => vi.mocked(WebClient.instance.protobuf.sendGameCommand).mock.calls.at(-1)!;

describe('addTestPlayer', () => {
  it('sends Command_AddTestPlayer with the deck and the trimmed name', () => {
    addTestPlayer(4, { deckId: 12, name: '  Bot  ' });
    const [gameId, ext, value, options] = lastCall();
    expect(gameId).toBe(4);
    expect(ext).toBe(Command_AddTestPlayer_ext);
    expect((value as Command_AddTestPlayer).deckId).toBe(12);
    expect((value as Command_AddTestPlayer).name).toBe('Bot');
    expect(options?.responseExt).toBe(Response_AddTestPlayer_ext);
  });

  it('leaves the name and ready flag unset so the server picks its defaults', () => {
    addTestPlayer(4, { deckId: 12, name: '   ' });
    const value = lastCall()[2] as Command_AddTestPlayer;
    expect(isFieldSet(value, Command_AddTestPlayerSchema.field.name)).toBe(false);
    expect(isFieldSet(value, Command_AddTestPlayerSchema.field.ready)).toBe(false);
  });

  it('reports the new player id, or the failure code', () => {
    const onSuccess = vi.fn();
    const onFailure = vi.fn();
    addTestPlayer(4, { deckId: 12 }, { onSuccess, onFailure });
    const options = lastCall()[3] as {
      onSuccess: (response: unknown) => void;
      onError: (code: number, raw: unknown) => void;
    };
    options.onSuccess(create(Response_AddTestPlayerSchema, { playerId: 7 }));
    expect(onSuccess).toHaveBeenCalledWith(7);
    options.onError(29, {});
    expect(onFailure).toHaveBeenCalledWith(29, undefined);
  });
});

describe('removeTestPlayer', () => {
  it('sends Command_RemoveTestPlayer for the seat', () => {
    removeTestPlayer(4, 7);
    const [gameId, ext, value] = lastCall();
    expect(gameId).toBe(4);
    expect(ext).toBe(Command_RemoveTestPlayer_ext);
    expect((value as Command_RemoveTestPlayer).playerId).toBe(7);
  });
});

describe('setActingPlayer', () => {
  it('switches the seat commands act as and tells the store', () => {
    setActingPlayer(4, 7);
    expect(WebClient.instance.protobuf.setActingPlayer).toHaveBeenCalledWith(4, 7);
    expect(WebClient.instance.response.game.actingPlayerChanged).toHaveBeenCalledWith(4, 7);
  });

  it('reports the own seat to the store even when the transport already acts as it', () => {
    setActingPlayer(4, undefined);
    expect(WebClient.instance.response.game.actingPlayerChanged).toHaveBeenCalledWith(4, undefined);
  });
});
