import { ReactNode } from 'react';
import { renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';

import { games, type GamesState } from '@autotrice/data';
import {
  makeGameEntry,
  makePlayerEntry,
  makePlayerProperties,
} from '@autotrice/data/testing';

import { GameReadOnlyProvider } from '../components/ui/GameReadOnlyContext';
import { useGameAffordances } from './useGameAffordances';

function makeWrapper(gamesState: Pick<GamesState, 'games'>, readOnly = false, pings: GamesState['pings'] = {}) {
  const store = configureStore({
    reducer: { games: games.gamesReducer },
    preloadedState: { games: { ...gamesState, pings } } as { games: GamesState },
  });
  return function Wrapper({ children }: { children: ReactNode }) {
    return (
      <Provider store={store}>
        <GameReadOnlyProvider value={readOnly}>{children}</GameReadOnlyProvider>
      </Provider>
    );
  };
}

describe('useGameAffordances', () => {
  it.each([
    { commanderRules: true, automateCardEffects: false, judge: false, expected: false },
    { commanderRules: false, automateCardEffects: true, judge: false, expected: false },
    { commanderRules: false, automateCardEffects: false, judge: false, expected: true },
    { commanderRules: true, automateCardEffects: true, judge: true, expected: true },
  ])('reverses the turn off turn: $commanderRules/$automateCardEffects, judge $judge', (row) => {
    const game = makeGameEntry({
      localPlayerId: 7,
      judge: row.judge,
      started: true,
      activePlayerId: 8,
      players: {
        7: makePlayerEntry({ properties: makePlayerProperties({ playerId: 7, conceded: false }) }),
      },
    });
    const info = { ...game.info, gameId: 1, commanderRules: row.commanderRules, automateCardEffects: row.automateCardEffects };
    const wrapper = makeWrapper({ games: { 1: { ...game, info } } });

    const { result } = renderHook(() => useGameAffordances(1), { wrapper });

    expect(result.current.canReverseTurn).toBe(row.expected);
    expect(result.current.mayPlayTurns).toBe(true);
  });

  it('returns the all-false shape when no game is active', () => {
    const wrapper = makeWrapper({ games: {} });
    const { result } = renderHook(() => useGameAffordances(undefined), { wrapper });

    expect(result.current.hasLiveGame).toBe(false);
    expect(result.current.isParticipant).toBe(false);
    expect(result.current.canPassTurn).toBe(false);
    expect(result.current.canAdvancePhase).toBe(false);
    expect(result.current.canConcede).toBe(false);
    expect(result.current.canUnconcede).toBe(false);
    expect(result.current.canRoll).toBe(false);
  });

  it('grants the full participant action set when the local player is started and active', () => {
    const game = makeGameEntry({
      localPlayerId: 7,
      started: true,
      activePlayerId: 7,
      players: {
        7: makePlayerEntry({
          properties: makePlayerProperties({ playerId: 7, conceded: false }),
        }),
      },
    });
    const wrapper = makeWrapper({ games: { 1: { ...game, info: { ...game.info, gameId: 1 } } } });

    const { result } = renderHook(() => useGameAffordances(1), { wrapper });

    expect(result.current.hasLiveGame).toBe(true);
    expect(result.current.isParticipant).toBe(true);
    expect(result.current.isStarted).toBe(true);
    expect(result.current.canPassTurn).toBe(true);
    expect(result.current.canAdvancePhase).toBe(true);
    expect(result.current.canConcede).toBe(true);
    expect(result.current.canUnconcede).toBe(false);
    expect(result.current.canRoll).toBe(true);
  });

  it('grants nothing on a read-only (replay) board, even to a seated active player', () => {
    const game = makeGameEntry({
      localPlayerId: 7,
      started: true,
      activePlayerId: 7,
      players: { 7: makePlayerEntry({ properties: makePlayerProperties({ playerId: 7 }) }) },
    });
    const wrapper = makeWrapper({ games: { 1: { ...game, info: { ...game.info, gameId: 1 } } } }, true);

    const { result } = renderHook(() => useGameAffordances(1), { wrapper });

    expect(result.current).toMatchObject({
      hasLiveGame: false,
      isParticipant: false,
      canPassTurn: false,
      canReverseTurn: false,
      canAdvancePhase: false,
      canConcede: false,
      canUnconcede: false,
      canRoll: false,
    });
  });

  describe('canPassTurn, the server\'s rule for the next turn (#877)', () => {
    const TEST_PLAYER = { testPlayer: true, testPlayerControllerId: 9 };
    it.each<[string, boolean, {
      active: number; pings?: Record<number, number>; local?: number; conceded?: boolean; judge?: boolean; spectator?: boolean;
      testPlayer?: boolean; capabilities?: bigint;
    }]>([
      ['the active player', true, { active: 7 }],
      ['another player, with the active player connected', false, { active: 8 }],
      ['another player, with the active player dropped', true, { active: 8, pings: { 8: -1 } }],
      ['another player who conceded, with the active player dropped', false, { active: 8, pings: { 8: -1 }, conceded: true }],
      ['another player, after a third one dropped', false, { active: 8, pings: { 9: -1 } }],
      ['a test player being acted as, on its turn', true, { active: 8, local: 8, testPlayer: true, pings: { 8: -1 } }],
      ['another player, with a test player active and its controller connected', false, { active: 8, testPlayer: true, pings: { 8: -1 } }],
      ['another player, with a test player active and its controller dropped', true, { active: 8, testPlayer: true, pings: { 9: -1 } }],
      ['a seated judge who conceded', true, { active: 8, judge: true, conceded: true }],
      ['a judge without a seat', true, { active: 8, judge: true, spectator: true }],
      ['another player, on a server without rules_capabilities', true, { active: 8, capabilities: 0n }],
      ['another player who conceded, on such a server', false, { active: 8, capabilities: 0n, conceded: true }],
      ['a spectator, on such a server', false, { active: 8, capabilities: 0n, spectator: true }],
      ['a spectator, with the active player dropped', false, { active: 8, spectator: true, pings: { 8: -1 } }],
    ])('%s: %s', (_who, expected, {
      active, pings = {}, local = 7, conceded = false, judge = false, spectator = false, testPlayer, capabilities = 2n,
    }) => {
      const seat = (playerId: number, extra: Parameters<typeof makePlayerProperties>[0] = {}) =>
        makePlayerEntry({ properties: makePlayerProperties({ playerId, ...extra }) });
      const game = makeGameEntry({
        localPlayerId: local, started: true, activePlayerId: active, judge, spectator,
        players: { 7: seat(7, { conceded }), 8: seat(8, testPlayer ? TEST_PLAYER : {}), 9: seat(9) },
      });
      const store = { 1: { ...game, info: { ...game.info, gameId: 1, rulesCapabilities: capabilities } } };
      const { result } = renderHook(() => useGameAffordances(1), { wrapper: makeWrapper({ games: store }, false, { 1: pings }) });

      expect(result.current.canPassTurn).toBe(expected);
    });
  });

  it('flips concede/unconcede when the local player has conceded', () => {
    const game = makeGameEntry({
      localPlayerId: 7,
      started: true,
      activePlayerId: 7,
      players: {
        7: makePlayerEntry({
          properties: makePlayerProperties({ playerId: 7, conceded: true }),
        }),
      },
    });
    const wrapper = makeWrapper({ games: { 1: { ...game, info: { ...game.info, gameId: 1 } } } });

    const { result } = renderHook(() => useGameAffordances(1), { wrapper });

    expect(result.current.isConceded).toBe(true);
    expect(result.current.canConcede).toBe(false);
    expect(result.current.canUnconcede).toBe(true);
    expect(result.current.canPassTurn).toBe(false);
  });

  it('locks participant-only actions for spectators but still allows rolling', () => {
    const game = makeGameEntry({ localPlayerId: 7, spectator: true, started: true });
    const wrapper = makeWrapper({ games: { 1: { ...game, info: { ...game.info, gameId: 1 } } } });

    const { result } = renderHook(() => useGameAffordances(1), { wrapper });

    expect(result.current.isParticipant).toBe(false);
    expect(result.current.canConcede).toBe(false);
    expect(result.current.canUnconcede).toBe(false);
    expect(result.current.canPassTurn).toBe(false);
    expect(result.current.canAdvancePhase).toBe(false);
    expect(result.current.canRoll).toBe(false);
  });

  it('treats a judge as canAdvancePhase/canPassTurn even when not the active player', () => {
    const game = makeGameEntry({
      localPlayerId: 7,
      judge: true,
      spectator: true,
      started: true,
      activePlayerId: 99,
    });
    const wrapper = makeWrapper({ games: { 1: { ...game, info: { ...game.info, gameId: 1 } } } });

    const { result } = renderHook(() => useGameAffordances(1), { wrapper });

    expect(result.current.canAdvancePhase).toBe(true);
    expect(result.current.canPassTurn).toBe(true);
    expect(result.current.canRoll).toBe(true);
  });
});
