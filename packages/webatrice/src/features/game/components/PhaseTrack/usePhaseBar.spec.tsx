import { ZoneName } from '@autotrice/sockatrice';
import { renderHook, act } from '@testing-library/react';
import { create } from '@bufbuild/protobuf';
import { combineReducers } from '@reduxjs/toolkit';
import { CardAttribute, Event_GameJoinedSchema, ServerInfo_CombatSchema } from '@autotrice/sockatrice/generated';
import { Phase, games, type GamesState } from '@autotrice/data';
import {
  makeGameEntry,
  makePlayerEntry,
  makePlayerProperties,
  makeZoneEntry,
} from '@autotrice/data/testing';

import { makeReduxWebClientHookWrapper } from '../../../../__test-utils__/makeHookWrapper';
import { getHandSizeHoldRestoreRequests } from '../../hooks/handSizeHoldStore';
import { usePhaseBar } from './usePhaseBar';

const hoisted = vi.hoisted(() => {
  interface ToastOptions {
    action?: { onSelect: () => void };
  }
  const closeToast = vi.fn();
  return {
    closeToast,
    pushToast: vi.fn((_message: string, _options: ToastOptions) => ({ key: 'toast', close: closeToast })),
  };
});

vi.mock('@app/components', () => ({ usePushToast: () => hoisted.pushToast }));

interface SetupOpts {
  gamesState?: GamesState;
  gameId?: number | undefined;
}

function stateWith({
  activePhase = Phase.Untap,
  localPlayerId = 1,
  activePlayerId = 1,
  started = true,
}: {
  activePhase?: number;
  localPlayerId?: number;
  activePlayerId?: number;
  started?: boolean;
} = {}): GamesState {
  const player = makePlayerEntry({
    properties: makePlayerProperties({ playerId: localPlayerId }),
    zones: {
      [ZoneName.TABLE]: makeZoneEntry({
        name: ZoneName.TABLE,
        type: 1,
        withCoords: true,
      }),
    },
  });
  const game = makeGameEntry({
    started,
    activePhase,
    localPlayerId,
    activePlayerId,
    players: { [localPlayerId]: player },
  });
  return { games: { 1: game }, pings: {} };
}

function setup(opts: SetupOpts = {}) {
  const gamesState: GamesState = opts.gamesState ?? stateWith();
  const gameId: number | undefined = 'gameId' in opts ? opts.gameId : 1;
  const { Wrapper, webClient, store } = makeReduxWebClientHookWrapper({
    reducer: combineReducers({ games: games.gamesReducer }),
    preloadedState: { games: gamesState },
  });
  const { result } = renderHook(() => usePhaseBar(gameId), { wrapper: Wrapper });
  return { result, webClient, store };
}

describe('usePhaseBar', () => {
  it('exposes the current activePhase plus passTurn / advancePhase affordances', () => {
    const { result } = setup({ gamesState: stateWith({ activePhase: Phase.FirstMain }) });

    expect(result.current.activePhase).toBe(Phase.FirstMain);
    expect(result.current.canPassTurn).toBe(true);
    expect(result.current.canAdvancePhase).toBe(true);
  });

  it('handlePhaseClick dispatches setActivePhase to the requested phase', () => {
    const { result, webClient } = setup();

    act(() => {
      result.current.handlePhaseClick(Phase.DeclareAttackers);
    });

    // handlePhaseClick now passes an optimistic rollback callback as
    // the third arg — assert the leading positional args, allow the
    // options bag with an onError handler.
    expect(webClient.request.game.setActivePhase).toHaveBeenCalledWith(
      1,
      { phase: Phase.DeclareAttackers },
      expect.objectContaining({ onError: expect.any(Function) }),
    );
  });

  it('restores the previous phase and toasts when setActivePhase is refused', () => {
    const { result, webClient, store } = setup({ gamesState: stateWith({ activePhase: Phase.FirstMain }) });
    hoisted.pushToast.mockClear();

    act(() => {
      result.current.handlePhaseClick(Phase.DeclareAttackers);
    });
    expect(store.getState().games.games[1].activePhase).toBe(Phase.DeclareAttackers);

    act(() => vi.mocked(webClient.request.game.setActivePhase).mock.calls[0][2]!.onError!(8, {} as never));
    expect(store.getState().games.games[1].activePhase).toBe(Phase.FirstMain);
    expect(hoisted.pushToast).toHaveBeenCalledTimes(1);
    expect(hoisted.pushToast).toHaveBeenCalledWith(expect.any(String), { severity: 'error', sessionScoped: true });
  });

  it('handlePass dispatches nextTurn and handleDrawOne draws one card', () => {
    const { result, webClient } = setup();

    act(() => {
      result.current.handlePass();
    });
    act(() => {
      result.current.handleDrawOne();
    });

    expect(webClient.request.game.nextTurn).toHaveBeenCalledWith(
      1, undefined, expect.objectContaining({ onError: expect.any(Function) }),
    );
    expect(webClient.request.game.drawCards).toHaveBeenCalledWith(1, { number: 1 });
  });

  it('offers Continue anyway when the server stops leaving combat for an unmet attack requirement (#4306)', () => {
    const { result, webClient, store } = setup({ gamesState: stateWith({ activePhase: Phase.DeclareAttackers }) });
    hoisted.pushToast.mockClear();
    act(() => {
      result.current.handlePhaseClick(Phase.SecondMain);
    });
    const refusal = { playerId: 1, cardName: '', reason: 'Kambal is goaded and must attack if able' };
    act(() => {
      store.dispatch(games.Actions.combatRefused({ gameId: 1, ...refusal }));
      vi.mocked(webClient.request.game.setActivePhase).mock.calls[0][2]!.onError!(8, {} as never);
    });
    expect(store.getState().games.games[1].activePhase).toBe(Phase.DeclareAttackers);
    expect(hoisted.pushToast).toHaveBeenCalledTimes(1);
    const [message, options] = hoisted.pushToast.mock.calls[0];
    expect(message).toBe('PhaseTrack.attackRequirementWarning');
    expect(options).toMatchObject({ severity: 'error', sessionScoped: true });
    act(() => options.action!.onSelect());
    expect(webClient.request.game.setActivePhase).toHaveBeenLastCalledWith(
      1, { phase: Phase.SecondMain, force: true }, expect.objectContaining({ onError: expect.any(Function) }),
    );
  });

  it('offers Continue anyway when passing the turn is refused for an unmet attack requirement', () => {
    const { result, webClient, store } = setup({ gamesState: stateWith({ activePhase: Phase.FirstMain }) });
    hoisted.pushToast.mockClear();
    act(() => {
      result.current.handlePass();
    });
    act(() => {
      store.dispatch(games.Actions.combatRefused({
        gameId: 1, playerId: 1, cardName: '', reason: 'Kambal is goaded and must attack if able',
      }));
      vi.mocked(webClient.request.game.nextTurn).mock.calls[0][2]!.onError!(8);
    });
    const [, options] = hoisted.pushToast.mock.calls[0];
    act(() => options.action!.onSelect());
    expect(webClient.request.game.nextTurn).toHaveBeenLastCalledWith(
      1, undefined, expect.objectContaining({ force: true, onError: expect.any(Function) }),
    );
  });

  describe('a "Continue anyway" offer ends with what it was made for (#835)', () => {
    const REFUSAL = { gameId: 1, playerId: 1, cardName: '', reason: 'Kambal is goaded and must attack if able' };
    type Setup = ReturnType<typeof setup>;

    /** The button of the newest toast. */
    const offer = () => hoisted.pushToast.mock.calls.at(-1)![1].action!;
    const refusePass = ({ result, webClient, store }: Setup) => {
      act(() => result.current.handlePass());
      act(() => {
        store.dispatch(games.Actions.combatRefused(REFUSAL));
        vi.mocked(webClient.request.game.nextTurn).mock.lastCall![2]!.onError!(8);
      });
      return offer();
    };
    const refuseStep = ({ result, webClient, store }: Setup) => {
      act(() => result.current.handlePhaseClick(Phase.SecondMain));
      act(() => {
        store.dispatch(games.Actions.combatRefused(REFUSAL));
        vi.mocked(webClient.request.game.setActivePhase).mock.lastCall![2]!.onError!(8, {} as never);
      });
      return offer();
    };
    const inAttackers = () => {
      const gamesState = stateWith({ activePhase: Phase.DeclareAttackers });
      gamesState.games[1].turnNumber = 3;
      return setup({ gamesState });
    };
    const game = (store: Setup['store']) => store.getState().games.games[1];

    beforeEach(() => {
      hoisted.pushToast.mockClear();
      hoisted.closeToast.mockClear();
    });

    const ENDINGS: [string, (store: Setup['store']) => void][] = [
      ['the turn passes', (store) => store.dispatch(games.Actions.activePlayerSet({ gameId: 1, activePlayerId: 2, turnNumber: 4 }))],
      ['the same player takes the next turn', (store) =>
        store.dispatch(games.Actions.activePlayerSet({ gameId: 1, activePlayerId: 1, turnNumber: 4 }))],
      ['the phase changes', (store) => store.dispatch(games.Actions.activePhaseSet({ gameId: 1, phase: Phase.DeclareBlockers }))],
      ['an attack is declared', (store) => store.dispatch(games.Actions.combatChanged({
        gameId: 1,
        combat: create(ServerInfo_CombatSchema, { attack: [{ attackerPlayerId: 1, attackerCardId: 5, defenderPlayerId: 2 }] }),
      }))],
      ['a resolve is undone', (store) => store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [] }))],
      ['the board is sent again', (store) =>
        store.dispatch(games.Actions.gamePlayersReplaced({ gameId: 1, players: { ...game(store).players }, order: [1] }))],
      ['the client reconnects to the game', (store) => store.dispatch(games.Actions.gameJoined({
        data: create(Event_GameJoinedSchema, { gameInfo: { gameId: 1, started: true }, playerId: 1, resuming: true }),
      }))],
      ['the player leaves the game', (store) => store.dispatch(games.Actions.gameLeft({ gameId: 1 }))],
      ['the server refuses something else', (store) =>
        store.dispatch(games.Actions.combatRefused({ ...REFUSAL, reason: 'Bear is tapped' }))],
    ];

    it.each(ENDINGS)('closes and sends no pass once %s', (_name, end) => {
      const ctx = inAttackers();
      act(() => {
        ctx.store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [{} as never] }));
      });
      const action = refusePass(ctx);
      expect(hoisted.closeToast).not.toHaveBeenCalled();

      act(() => end(ctx.store));
      expect(hoisted.closeToast).toHaveBeenCalledTimes(1);
      act(() => action.onSelect());
      expect(ctx.webClient.request.game.nextTurn).toHaveBeenCalledTimes(1);
    });

    it.each(ENDINGS)('closes and forces no step once %s', (_name, end) => {
      const ctx = inAttackers();
      act(() => {
        ctx.store.dispatch(games.Actions.resolveHistoryChanged({ gameId: 1, entries: [{} as never] }));
      });
      const action = refuseStep(ctx);
      act(() => end(ctx.store));
      expect(hoisted.closeToast).toHaveBeenCalledTimes(1);
      act(() => action.onSelect());
      expect(ctx.webClient.request.game.setActivePhase).toHaveBeenCalledTimes(1);
    });

    it('stays while other things happen in the same step, and forces once', () => {
      const ctx = inAttackers();
      const action = refusePass(ctx);
      act(() => {
        ctx.store.dispatch(games.Actions.effectsChanged({ gameId: 1, effects: ['Fog'] }));
      });
      expect(hoisted.closeToast).not.toHaveBeenCalled();

      act(() => action.onSelect());
      act(() => action.onSelect());
      expect(ctx.webClient.request.game.nextTurn).toHaveBeenCalledTimes(2);
      expect(ctx.webClient.request.game.nextTurn).toHaveBeenLastCalledWith(1, undefined, expect.objectContaining({ force: true }));
    });

    it.each<[string, (bar: Setup['result']['current']) => void, number]>([
      ['pass', (bar) => bar.handlePass(), 2],
      ['phase change', (bar) => bar.handlePhaseClick(Phase.DeclareAttackers), 1],
      ['turn reversal', (bar) => bar.handleReverseTurn(), 1],
    ])('ends as soon as a new %s is sent, before its answer arrives', (_name, send, passes) => {
      const ctx = inAttackers();
      const action = refusePass(ctx);
      act(() => send(ctx.result.current));
      expect(hoisted.closeToast).toHaveBeenCalledTimes(1);

      act(() => action.onSelect());
      expect(ctx.webClient.request.game.nextTurn).toHaveBeenCalledTimes(passes);
    });

    it('is not made for a refused pass while a newer pass is on its way', () => {
      const ctx = inAttackers();
      act(() => ctx.result.current.handlePass());
      act(() => ctx.result.current.handlePass());
      const [first, second] = vi.mocked(ctx.webClient.request.game.nextTurn).mock.calls;
      act(() => {
        ctx.store.dispatch(games.Actions.combatRefused(REFUSAL));
        first[2]!.onError!(8);
      });
      expect(hoisted.pushToast).not.toHaveBeenCalled();

      act(() => {
        ctx.store.dispatch(games.Actions.combatRefused(REFUSAL));
        second[2]!.onError!(8);
      });
      expect(hoisted.pushToast).toHaveBeenCalledTimes(1);
      act(() => offer().onSelect());
      expect(ctx.webClient.request.game.nextTurn).toHaveBeenCalledTimes(3);
    });

    it('a second refusal replaces the first offer', () => {
      const ctx = inAttackers();
      const first = refusePass(ctx);
      const second = refusePass(ctx);
      expect(hoisted.pushToast).toHaveBeenCalledTimes(2);
      expect(hoisted.closeToast).toHaveBeenCalledTimes(1);

      act(() => first.onSelect());
      expect(ctx.webClient.request.game.nextTurn).toHaveBeenCalledTimes(2);
      act(() => second.onSelect());
      expect(ctx.webClient.request.game.nextTurn).toHaveBeenCalledTimes(3);
    });

    it('a refusal from before the pass is not taken for the reason it failed', () => {
      const ctx = inAttackers();
      act(() => {
        ctx.store.dispatch(games.Actions.combatRefused({ ...REFUSAL, reason: 'Bear is tapped' }));
      });
      act(() => ctx.result.current.handlePass());
      act(() => vi.mocked(ctx.webClient.request.game.nextTurn).mock.lastCall![2]!.onError!(8));
      expect(hoisted.pushToast).toHaveBeenCalledTimes(1);
      expect(hoisted.pushToast).toHaveBeenCalledWith('GameCommandFailure.notAllowed', { severity: 'error', sessionScoped: true });
    });
  });

  it('sends the pass again once a refused Keep has cleared the local hold', () => {
    const gamesState = stateWith();
    gamesState.games[1].handSizeAlert = { playerId: 1, count: 9, limit: 7, timeReceived: 1000 };
    const { result, webClient, store } = setup({ gamesState });

    act(() => {
      result.current.handlePass();
    });
    expect(webClient.request.game.nextTurn).not.toHaveBeenCalled();

    // What HandSizeHoldDialog dispatches when the server refuses Command_KeepHandSize.
    act(() => {
      store.dispatch(games.Actions.handSizeHoldSnapshot({ gameId: 1, hold: undefined, timeReceived: 2000 }));
    });
    act(() => {
      result.current.handlePass();
    });
    expect(webClient.request.game.nextTurn).toHaveBeenCalledWith(
      1, undefined, expect.objectContaining({ onError: expect.any(Function) }),
    );
  });

  it('handlePass and handlePassAndUntap do nothing while the local hand-size hold is active, and restore the dialog', () => {
    const gamesState = stateWith();
    gamesState.games[1].handSizeAlert = { playerId: 1, count: 9, limit: 7, timeReceived: 1000 };
    const before = getHandSizeHoldRestoreRequests(1);
    const { result, webClient } = setup({ gamesState });

    act(() => {
      result.current.handlePass();
    });
    expect(getHandSizeHoldRestoreRequests(1)).toBe(before + 1);
    act(() => {
      expect(result.current.handlePassAndUntap('wrap-request')).toBeUndefined();
    });

    expect(webClient.request.game.nextTurn).not.toHaveBeenCalled();
    expect(webClient.request.game.setCardAttr).not.toHaveBeenCalled();
  });

  it('handlePassAndUntap forwards and returns the caller request ID', () => {
    const { result, webClient } = setup();
    act(() => {
      expect(result.current.handlePassAndUntap('wrap-request')).toBe('wrap-request');
    });
    expect(webClient.request.game.nextTurn).toHaveBeenCalledWith(
      1, 'wrap-request', expect.objectContaining({ onError: expect.any(Function) }),
    );
  });

  it('handleUntapAll emits a single bulk setCardAttr with cardId -1', () => {
    const { result, webClient } = setup();

    act(() => {
      result.current.handleUntapAll();
    });

    expect(webClient.request.game.setCardAttr).toHaveBeenCalledTimes(1);
    expect(webClient.request.game.setCardAttr).toHaveBeenCalledWith(
      1,
      {
        zone: ZoneName.TABLE,
        cardId: -1,
        attribute: CardAttribute.AttrTapped,
        attrValue: '0',
      },
    );
  });

  it('handlePassAndUntap passes the turn, then untaps, also for an active player who left', () => {
    const { result, webClient } = setup({ gamesState: stateWith({ activePlayerId: 2 }) });

    expect(result.current.canAdvancePhase).toBe(false);
    act(() => {
      result.current.handlePassAndUntap();
      result.current.handleReverseTurn();
    });

    expect(webClient.request.game.nextTurn).toHaveBeenCalledWith(
      1, undefined, expect.objectContaining({ onError: expect.any(Function) }),
    );
    expect(webClient.request.game.setCardAttr).toHaveBeenCalledWith(1, expect.objectContaining({ cardId: -1 }));
    expect(vi.mocked(webClient.request.game.nextTurn).mock.invocationCallOrder[0])
      .toBeLessThan(vi.mocked(webClient.request.game.setCardAttr).mock.invocationCallOrder[0]);
  });

  it('sends no pass while another, connected player is active (#877)', () => {
    const state = stateWith({ activePlayerId: 2 });
    state.games[1].players[2] = makePlayerEntry({ properties: makePlayerProperties({ playerId: 2 }) });
    state.games[1].info = { ...state.games[1].info, rulesCapabilities: 2n };
    const { result, webClient } = setup({ gamesState: state });

    expect(result.current.canPassTurn).toBe(false);
    act(() => {
      result.current.handlePass();
      result.current.handlePassAndUntap();
    });

    expect(webClient.request.game.nextTurn).not.toHaveBeenCalled();
    expect(webClient.request.game.setCardAttr).not.toHaveBeenCalled();
  });

  it('handlePassAndUntap leaves the untap to a server that runs the turn start (#2013)', () => {
    const state = stateWith();
    state.games[1].info = { ...state.games[1].info, rulesCapabilities: 1n << 11n };
    const { result, webClient } = setup({ gamesState: state });

    expect(result.current.serverTurnStart).toBe(true);
    act(() => {
      result.current.handlePassAndUntap();
    });

    expect(webClient.request.game.nextTurn).toHaveBeenCalledWith(
      1, undefined, expect.objectContaining({ onError: expect.any(Function) }),
    );
    expect(webClient.request.game.setCardAttr).not.toHaveBeenCalled();
  });

  it('handleUntapAll still untaps on demand when the server runs the turn start', () => {
    const state = stateWith();
    state.games[1].info = { ...state.games[1].info, rulesCapabilities: 1n << 11n };
    const { result, webClient } = setup({ gamesState: state });

    act(() => {
      result.current.handleUntapAll();
    });

    expect(webClient.request.game.setCardAttr).toHaveBeenCalledWith(1, expect.objectContaining({ cardId: -1 }));
  });

  it('handleReverseTurn sends Command_ReverseTurn, off turn too', () => {
    const { result, webClient } = setup({ gamesState: stateWith({ activePlayerId: 2 }) });

    act(() => {
      result.current.handleReverseTurn();
    });

    expect(webClient.request.game.reverseTurn).toHaveBeenCalledWith(1);
  });

  it.each([true, false])('a conceded judge, unlike a conceded player, reverses and passes the turn: %s', (judge) => {
    const state = stateWith();
    state.games[1].judge = judge;
    state.games[1].players[1].properties.conceded = true;
    const { result, webClient } = setup({ gamesState: state });

    act(() => {
      result.current.handleReverseTurn();
      result.current.handlePass();
    });

    expect(webClient.request.game.reverseTurn).toHaveBeenCalledTimes(judge ? 1 : 0);
    expect(webClient.request.game.nextTurn).toHaveBeenCalledTimes(judge ? 1 : 0);
  });

  it('handleReverseTurn sends nothing before the game starts', () => {
    const { result, webClient } = setup({ gamesState: stateWith({ started: false }) });

    act(() => {
      result.current.handleReverseTurn();
    });

    expect(webClient.request.game.reverseTurn).not.toHaveBeenCalled();
  });

  it('no-ops every action when gameId is undefined', () => {
    const { result, webClient } = setup({ gameId: undefined });

    act(() => {
      result.current.handlePhaseClick(Phase.FirstMain);
      result.current.handlePass();
      result.current.handleDrawOne();
      result.current.handleUntapAll();
      result.current.handlePassAndUntap();
      result.current.handleReverseTurn();
    });

    expect(webClient.request.game.setActivePhase).not.toHaveBeenCalled();
    expect(webClient.request.game.nextTurn).not.toHaveBeenCalled();
    expect(webClient.request.game.reverseTurn).not.toHaveBeenCalled();
    expect(webClient.request.game.drawCards).not.toHaveBeenCalled();
    expect(webClient.request.game.setCardAttr).not.toHaveBeenCalled();
    expect(result.current.canAdvancePhase).toBe(false);
    expect(result.current.canPassTurn).toBe(false);
  });
});
