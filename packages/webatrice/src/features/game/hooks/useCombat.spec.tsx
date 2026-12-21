import { ReactNode } from 'react';
import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';

import { games, Phase, type GamesState } from '@autotrice/data';
import { WebClientContext } from '@autotrice/data/react';
import { makeGameEntry, makeGameInfo } from '@autotrice/data/testing';

import { createMockWebClient } from '../../../__test-utils__';
import { clearCombatForceRetry } from '../components/ui/GameBoardCell/useCombatCommands';
import { useCombat } from './useCombat';

vi.mock('../../../services/cards/catalog/lookup', async () =>
  (await import('../__test-utils__/unknownCardCatalog')).unknownCardCatalog());

const GAME_ID = 1;
const ME = 1;
const A = 2;
const B = 3;
const X = 50;
const Y = 10;
const Z = 11;

// Multiplayer: A attacks the local player on A's turns, with B's turn in between.
function setup() {
  const game = makeGameEntry({
    info: makeGameInfo({ gameId: GAME_ID, automateCardEffects: true }),
    localPlayerId: ME,
    started: true,
    activePlayerId: A,
    activePhase: Phase.DeclareBlockers,
    turnNumber: 1,
  });
  const store = configureStore({
    reducer: { games: games.gamesReducer },
    preloadedState: { games: { games: { [GAME_ID]: game }, pings: {} } } as unknown as { games: GamesState },
  });
  const webClient = createMockWebClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <Provider store={store}>
      <WebClientContext value={webClient}>{children}</WebClientContext>
    </Provider>
  );
  const { result } = renderHook(() => useCombat({ gameId: GAME_ID, readOnly: false }), { wrapper });
  const declareBlocker = vi.mocked(webClient.request.game.declareBlocker);
  // The server's answer to the latest declareBlocker: RespOk runs onSuccess; a refusal also sends COMBAT_REFUSED.
  const accept = () => (declareBlocker.mock.calls.at(-1)![2] as { onSuccess: () => void }).onSuccess();
  const refuse = (cardName: string) => act(() => {
    store.dispatch(games.Actions.combatRefused({ gameId: GAME_ID, playerId: ME, cardName, reason: 'is tapped' }));
  });
  // A's combat ends, B takes a turn, and A's next declare blockers step begins.
  const nextRound = () => act(() => {
    store.dispatch(games.Actions.activePhaseSet({ gameId: GAME_ID, phase: Phase.CombatDamage }));
    store.dispatch(games.Actions.activePlayerSet({ gameId: GAME_ID, activePlayerId: B, turnNumber: 2 }));
    store.dispatch(games.Actions.activePlayerSet({ gameId: GAME_ID, activePlayerId: A, turnNumber: 3 }));
    store.dispatch(games.Actions.activePhaseSet({ gameId: GAME_ID, phase: Phase.DeclareBlockers }));
  });
  const forcedBlocks = () => declareBlocker.mock.calls.filter(([, params]) => params.force === true).map(([, p]) => p.cardId);
  return { result, accept, refuse, nextRound, forcedBlocks };
}

describe('useCombat "Declare anyway"', () => {
  afterEach(() => {
    clearCombatForceRetry(GAME_ID);
  });

  it('does not re-force a block the server accepted', () => {
    const { result, accept, refuse, forcedBlocks } = setup();
    result.current.block(Y, A, X);
    accept();

    result.current.block(Z, A, X);
    refuse('Z');
    expect(result.current.canForce).toBe(true);
    act(() => result.current.forceRefused());

    expect(forcedBlocks()).toEqual([Z]);
  });

  it('drops a refused block that was left pending when the turn moves on', () => {
    const { result, refuse, nextRound, forcedBlocks } = setup();
    result.current.block(Y, A, X);
    refuse('Y');

    nextRound();
    result.current.block(Z, A, X);
    refuse('Z');
    act(() => result.current.forceRefused());

    expect(forcedBlocks()).toEqual([Z]);
  });

  it('takes down a refusal left over from an earlier step, so no dead "Declare anyway" stays', () => {
    const { result, refuse, nextRound } = setup();
    result.current.block(Y, A, X);
    refuse('Y');
    expect(result.current.canForce).toBe(true);

    nextRound();

    expect(result.current.refusal).toBeUndefined();
    expect(result.current.canForce).toBe(false);
  });

  it('keeps the retry when nothing about the step changed', () => {
    const { result, refuse, forcedBlocks } = setup();
    result.current.block(Z, A, X);
    refuse('Z');
    act(() => result.current.forceRefused());

    expect(forcedBlocks()).toEqual([Z]);
  });
});
