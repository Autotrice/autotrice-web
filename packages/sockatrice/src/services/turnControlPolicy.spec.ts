vi.mock('@bufbuild/protobuf', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@bufbuild/protobuf')>()),
  toBinary: vi.fn().mockReturnValue(new Uint8Array()),
  hasExtension: vi.fn().mockReturnValue(false),
  setExtension: vi.fn(),
}));

import { isFieldSet, toBinary } from '@bufbuild/protobuf';
import type { GenExtension } from '@bufbuild/protobuf/codegenv2';

import * as Generated from '../generated';
import {
  Command_AddTestPlayer_ext,
  Command_KickFromGame_ext,
  Command_LeaveGame_ext,
  Command_RemoveTestPlayer_ext,
  CommandContainerSchema,
  type CommandContainer,
  type GameCommand,
} from '../generated';
import { CommandFailure } from './command-options';
import { ProtobufService } from './ProtobufService';
import { OWN_SEAT, TurnControlPolicy } from './turnControlPolicy';

const gameExt = {} as GenExtension<GameCommand, Record<string, never>>;

const makeService = () => new ProtobufService(
  { isOpen: vi.fn().mockReturnValue(true), send: vi.fn() },
  { game: [], room: [], session: [] },
);

// The seat routing as ProtobufService puts it on the wire.
describe('turn control routing', () => {
  describe('acting as a test player (Autotrice/autotrice#2325)', () => {
    const lastContainer = (): CommandContainer =>
      vi.mocked(toBinary).mock.calls.at(-1)![1] as CommandContainer;
    // The acting seat on the wire, or undefined when the container leaves acting_player_id unset.
    const sentActing = (): number | undefined => {
      const container = lastContainer();
      return isFieldSet(container, CommandContainerSchema.field.actingPlayerId) ? container.actingPlayerId : undefined;
    };

    it('leaves acting_player_id unset while acting as the own seat', () => {
      vi.mocked(toBinary).mockClear();
      const service = makeService();
      service.sendGameCommand(7, gameExt, {});
      expect(sentActing()).toBeUndefined();
    });

    it('sets acting_player_id on every game command for the game it acts in', () => {
      vi.mocked(toBinary).mockClear();
      const service = makeService();
      service.setActingPlayer(7, 4);
      service.sendGameCommand(7, gameExt, {});
      expect(sentActing()).toBe(4);
      service.sendGameCommands(7, [{ ext: gameExt, value: {} }, { ext: gameExt, value: {} }]);
      expect(sentActing()).toBe(4);
      // Another game's commands keep the own seat.
      service.sendGameCommand(8, gameExt, {});
      expect(sentActing()).toBeUndefined();
    });

    it('acts as player 0 (a valid id, not falsy-skipped)', () => {
      vi.mocked(toBinary).mockClear();
      const service = makeService();
      service.setActingPlayer(7, 0);
      service.sendGameCommand(7, gameExt, {});
      expect(sentActing()).toBe(0);
    });

    it('goes back to the own seat once cleared', () => {
      vi.mocked(toBinary).mockClear();
      const service = makeService();
      service.setActingPlayer(7, 4);
      service.setActingPlayer(7, undefined);
      expect(service.getActingPlayer(7)).toBeUndefined();
      service.sendGameCommand(7, gameExt, {});
      expect(sentActing()).toBeUndefined();
    });

    it('lets a command name its seat: a player id, or null for the own seat', () => {
      vi.mocked(toBinary).mockClear();
      const service = makeService();
      service.sendGameCommand(7, gameExt, {}, { actingPlayerId: 5 });
      expect(sentActing()).toBe(5);
      service.setActingPlayer(7, 4);
      service.sendGameCommand(7, gameExt, {}, { actingPlayerId: null });
      expect(sentActing()).toBeUndefined();
    });

    it.each([
      ['leave game', Command_LeaveGame_ext],
      ['kick', Command_KickFromGame_ext],
      ['add test player', Command_AddTestPlayer_ext],
      ['remove test player', Command_RemoveTestPlayer_ext],
    ])('always sends %s from the own seat', (_label, ext) => {
      vi.mocked(toBinary).mockClear();
      const service = makeService();
      service.setActingPlayer(7, 4);
      service.sendGameCommand(7, ext as GenExtension<GameCommand, Record<string, never>>, {});
      expect(sentActing()).toBeUndefined();
    });

    it('sends judge-wrapped commands from the own seat', () => {
      vi.mocked(toBinary).mockClear();
      const service = makeService();
      service.setActingPlayer(7, 4);
      service.sendGameCommand(7, gameExt, {}, { judgeTargetId: 2 });
      expect(sentActing()).toBeUndefined();
    });
  });

  describe('controlling another player\'s turn (CR 722)', () => {
    const lastContainer = (): CommandContainer =>
      vi.mocked(toBinary).mock.calls.at(-1)![1] as CommandContainer;
    const sentActing = (): number | undefined => {
      const container = lastContainer();
      return isFieldSet(container, CommandContainerSchema.field.actingPlayerId) ? container.actingPlayerId : undefined;
    };
    // Own seat 1 controls seat 2's turn and acts as it.
    const controlling = () => {
      vi.mocked(toBinary).mockClear();
      const service = makeService();
      service.setOwnSeat(7, 1);
      service.setTurnControlledSeat(7, 2);
      service.setActingPlayer(7, 2);
      return service;
    };
    const send = (service: ReturnType<typeof makeService>, ext: unknown, value: Record<string, unknown> = {}, options = {}) =>
      service.sendGameCommand(7, ext as GenExtension<GameCommand, Record<string, unknown>>, value, options);

    it('sends in-game commands as the controlled player', () => {
      const service = controlling();
      send(service, Generated.Command_NextTurn_ext);
      expect(sentActing()).toBe(2);
    });

    it.each([
      ['chat', Generated.Command_GameSay_ext],
      ['concede', Generated.Command_Concede_ext],
      ['unconcede', Generated.Command_Unconcede_ext],
      ['leave game', Command_LeaveGame_ext],
    ])('sends %s from the own seat', (_label, ext) => {
      const service = controlling();
      send(service, ext);
      expect(toBinary).toHaveBeenCalled();
      expect(sentActing()).toBeUndefined();
    });

    it.each([
      ['dump zone', Generated.Command_DumpZone_ext, {}],
      ['draw offer', Generated.Command_OfferDraw_ext, {}],
      ['draw accept', Generated.Command_AcceptDraw_ext, {}],
      ['rewind vote', Generated.Command_RewindVote_ext, {}],
      ['shortcut proposal', Generated.Command_ProposeShortcut_ext, {}],
      ['shortcut stop', Generated.Command_StopShortcut_ext, {}],
      ['phase stops', Generated.Command_SetPhaseStops_ext, {}],
      ['playmat', Generated.Command_SetPlaymat_ext, {}],
      ['freeform flag', Generated.Command_SetFreeformBattlefield_ext, {}],
      ['card printing', Generated.Command_SetCardPrinting_ext, {}],
      ['move from sideboard', Generated.Command_MoveCard_ext, { startZone: 'sb', targetZone: 'hand' }],
      ['move to sideboard', Generated.Command_MoveCard_ext, { startZone: 'hand', targetZone: 'sb' }],
      ['reveal sideboard', Generated.Command_RevealCards_ext, { zoneName: 'sb' }],
      ['reveal random sideboard card', Generated.Command_RevealRandomCards_ext, { zoneName: 'sb' }],
      ['sideboard properties', Generated.Command_ChangeZoneProperties_ext, { zoneName: 'sb' }],
    ])('does not send a %s the server would refuse, and reports it as not sent', (_label, ext, value) => {
      const service = controlling();
      const onError = vi.fn();
      send(service, ext, value, { onError });
      expect(toBinary).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(-1, expect.any(Object), CommandFailure.NotSent);
    });

    // The controlled turn's cleanup waits for it, so the server takes it from the controller (Autotrice/autotrice#3770).
    it('sends the hand size hold answer as the controlled seat', () => {
      const service = controlling();
      send(service, Generated.Command_KeepHandSize_ext);
      expect(toBinary).toHaveBeenCalled();
      expect(sentActing()).toBe(2);
    });

    it('sends those commands again once acting as the own seat', () => {
      const service = controlling();
      service.setActingPlayer(7, undefined);
      send(service, Generated.Command_OfferDraw_ext);
      expect(toBinary).toHaveBeenCalled();
      expect(sentActing()).toBeUndefined();
    });

    it('does not restrict an admin acting as a test player', () => {
      vi.mocked(toBinary).mockClear();
      const service = makeService();
      service.setActingPlayer(7, 4);
      send(service, Generated.Command_OfferDraw_ext);
      expect(sentActing()).toBe(4);
    });
  });
});

describe('TurnControlPolicy', () => {
  const entry = { ext: Generated.Command_NextTurn_ext, value: {} };
  const draw = { ext: Generated.Command_OfferDraw_ext, value: {} };

  it('keeps the default seat, refusing only in a game where it is a controlled one', () => {
    const policy = new TurnControlPolicy();
    policy.setControlledSeats(7, [2]);
    expect(policy.route(7, [entry], 2)).toEqual({ seat: 2 });
    expect(policy.route(7, [draw], 2)).toEqual({ refused: true });
    expect(policy.route(8, [draw], 2)).toEqual({ seat: 2 });
    expect(policy.route(7, [draw], OWN_SEAT)).toEqual({ seat: OWN_SEAT });
  });

  it('forgets a game\'s controlled seats, or every game\'s', () => {
    const policy = new TurnControlPolicy();
    policy.setControlledSeats(7, [2]);
    policy.setControlledSeats(8, [3]);
    policy.setControlledSeats(7, []);
    expect(policy.getControlledSeats(7)).toEqual([]);
    expect(policy.getControlledSeats(8)).toEqual([3]);
    policy.clear();
    expect(policy.getControlledSeats(8)).toEqual([]);
  });
});
