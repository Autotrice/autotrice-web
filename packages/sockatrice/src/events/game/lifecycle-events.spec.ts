vi.mock('../../WebClient');
import { create } from '@bufbuild/protobuf';
import {
  ServerInfo_PlayerPropertiesSchema,
} from '../../generated';
import { WebClient } from '../../WebClient';
import { gameClosed } from './gameClosed';
import { gameHostChanged } from './gameHostChanged';
import { joinGame } from './joinGame';
import { kicked } from './kicked';
import { leaveGame } from './leaveGame';
import { gameStateChanged } from './gameStateChanged';

const meta = { gameId: 5, playerId: 2, context: null, secondsElapsed: 0, forcedByJudge: 0 };

describe('joinGame event', () => {
  it('delegates to WebClient.instance.response.game.playerJoined with gameId from meta', () => {
    const playerProperties = create(ServerInfo_PlayerPropertiesSchema, { playerId: 1 });
    const data = { playerProperties };
    joinGame(data, meta);
    expect(WebClient.instance.response.game.playerJoined).toHaveBeenCalledWith(5, playerProperties);
  });

  it('forwards undefined playerProperties when payload is missing the field', () => {
    const data = { playerProperties: undefined as unknown as ReturnType<typeof create<typeof ServerInfo_PlayerPropertiesSchema>> };
    joinGame(data, meta);
    expect(WebClient.instance.response.game.playerJoined).toHaveBeenCalledWith(5, undefined);
  });
});

describe('leaveGame event', () => {
  it('delegates to WebClient.instance.response.game.playerLeft with gameId/playerId from meta', () => {
    const data = { reason: 3 };
    leaveGame(data, meta);
    expect(WebClient.instance.response.game.playerLeft).toHaveBeenCalledWith(5, 2, 3);
  });

  it('defaults the reason to 1 when not provided', () => {
    const data = {} as { reason?: number };
    leaveGame(data, meta);
    expect(WebClient.instance.response.game.playerLeft).toHaveBeenCalledWith(5, 2, 1);
  });

  it('acts as the own seat again when the test player acted as leaves', () => {
    vi.mocked(WebClient.instance.protobuf.getActingPlayer).mockReturnValueOnce(2);
    leaveGame({ reason: 1 }, meta);
    expect(WebClient.instance.protobuf.setActingPlayer).toHaveBeenCalledWith(5, undefined);
    expect(WebClient.instance.response.game.actingPlayerChanged).toHaveBeenCalledWith(5, undefined);
  });

  it('keeps the acting seat when another player leaves', () => {
    vi.mocked(WebClient.instance.protobuf.getActingPlayer).mockReturnValueOnce(4);
    leaveGame({ reason: 1 }, meta);
    expect(WebClient.instance.protobuf.setActingPlayer).not.toHaveBeenCalled();
    expect(WebClient.instance.response.game.actingPlayerChanged).not.toHaveBeenCalled();
  });
});

describe('gameClosed event', () => {
  it('delegates to WebClient.instance.response.game.gameClosed with gameId', () => {
    gameClosed({}, meta);
    expect(WebClient.instance.response.game.gameClosed).toHaveBeenCalledWith(5);
  });
  it('forgets the closed game\'s seats', () => {
    gameClosed({}, meta);
    expect(WebClient.instance.protobuf.clearGameSeats).toHaveBeenCalledWith(5);
  });
});

describe('gameHostChanged event', () => {
  it('delegates to WebClient.instance.response.game.gameHostChanged using meta.playerId as hostId', () => {
    gameHostChanged({}, meta);
    expect(WebClient.instance.response.game.gameHostChanged).toHaveBeenCalledWith(5, 2);
  });
});

describe('kicked event', () => {
  it('delegates to WebClient.instance.response.game.kicked with gameId', () => {
    kicked({}, meta);
    expect(WebClient.instance.response.game.kicked).toHaveBeenCalledWith(5);
  });

  it('forgets the seats of the game the user was kicked from', () => {
    kicked({}, meta);
    expect(WebClient.instance.protobuf.clearGameSeats).toHaveBeenCalledWith(5);
  });

  it('still forwards when gameId in meta is zero (malformed but tolerated)', () => {
    const badMeta = { ...meta, gameId: 0 };
    kicked({}, badMeta);
    expect(WebClient.instance.response.game.kicked).toHaveBeenCalledWith(0);
  });
});

describe('gameStateChanged event and the acting seat (Autotrice/autotrice#2325)', () => {
  const snapshot = (...ids: number[]) =>
    ({ playerList: ids.map((playerId) => ({ properties: { playerId } })) }) as never;

  it('acts as the own seat again when the snapshot lacks the acting test player', () => {
    vi.mocked(WebClient.instance.protobuf.getActingPlayer).mockReturnValueOnce(7);
    gameStateChanged(snapshot(1, 2), meta);
    expect(WebClient.instance.protobuf.setActingPlayer).toHaveBeenCalledWith(5, undefined);
    expect(WebClient.instance.response.game.actingPlayerChanged).toHaveBeenCalledWith(5, undefined);
  });

  it('keeps the acting seat while the snapshot has it', () => {
    vi.mocked(WebClient.instance.protobuf.getActingPlayer).mockReturnValueOnce(2);
    gameStateChanged(snapshot(1, 2), meta);
    expect(WebClient.instance.protobuf.setActingPlayer).not.toHaveBeenCalled();
  });
});

describe('gameStateChanged event and turn control (CR 722)', () => {
  // Seats as [playerId, turnControllerId?].
  const snapshot = (...seats: [number, number?][]) => ({
    playerList: seats.map(([playerId, turnControllerId]) => ({
      properties: create(ServerInfo_PlayerPropertiesSchema, turnControllerId === undefined ? { playerId } : { playerId, turnControllerId }),
    })),
  }) as never;
  const protobuf = () => vi.mocked(WebClient.instance.protobuf);
  const changed = () => vi.mocked(WebClient.instance.response.game.actingPlayerChanged!);

  it('acts as the controlled player once the own seat controls their turn', () => {
    protobuf().getOwnSeat.mockReturnValueOnce(1);
    gameStateChanged(snapshot([1], [2, 1]), meta);
    expect(protobuf().setTurnControlledSeat).toHaveBeenCalledWith(5, 2);
    expect(protobuf().setActingPlayer).toHaveBeenCalledWith(5, 2);
    expect(changed()).toHaveBeenCalledWith(5, 2);
    // The store can only switch seats once it has the snapshot's players.
    expect(vi.mocked(WebClient.instance.response.game.gameStateChanged).mock.invocationCallOrder[0])
      .toBeLessThan(changed().mock.invocationCallOrder[0]);
  });

  it('works for seat 0', () => {
    protobuf().getOwnSeat.mockReturnValueOnce(0);
    gameStateChanged(snapshot([0], [2, 0]), meta);
    expect(protobuf().setActingPlayer).toHaveBeenCalledWith(5, 2);
  });

  it('leaves the chosen seat alone while the same control continues', () => {
    protobuf().getOwnSeat.mockReturnValueOnce(1);
    protobuf().getTurnControlledSeat.mockReturnValueOnce(2);
    gameStateChanged(snapshot([1], [2, 1]), meta);
    expect(protobuf().setActingPlayer).not.toHaveBeenCalled();
  });

  it('acts as the own seat again once turn_controller_id clears', () => {
    protobuf().getOwnSeat.mockReturnValueOnce(1);
    protobuf().getTurnControlledSeat.mockReturnValueOnce(2);
    protobuf().getActingPlayer.mockReturnValue(2);
    gameStateChanged(snapshot([1], [2]), meta);
    expect(protobuf().setTurnControlledSeat).toHaveBeenCalledWith(5, undefined);
    expect(protobuf().setActingPlayer).toHaveBeenCalledWith(5, undefined);
    expect(changed()).toHaveBeenCalledWith(5, undefined);
    protobuf().getActingPlayer.mockReset();
  });

  it('does not switch for a turn someone else controls', () => {
    protobuf().getOwnSeat.mockReturnValueOnce(1);
    gameStateChanged(snapshot([1, 3], [2], [3]), meta);
    expect(protobuf().setActingPlayer).not.toHaveBeenCalled();
  });

  it('forgets the controlled seat when that player leaves', () => {
    protobuf().getTurnControlledSeat.mockReturnValueOnce(2);
    protobuf().getActingPlayer.mockReturnValueOnce(2);
    leaveGame({ reason: 1 }, meta);
    expect(protobuf().setTurnControlledSeat).toHaveBeenCalledWith(5, undefined);
    expect(protobuf().setActingPlayer).toHaveBeenCalledWith(5, undefined);
  });
});
