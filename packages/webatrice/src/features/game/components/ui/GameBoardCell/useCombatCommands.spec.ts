import { createElement, type ReactNode } from 'react';

import { renderHook } from '@testing-library/react';
import { WebClientContext } from '@autotrice/data/react';

import { createMockWebClient } from '../../../../../__test-utils__';
import {
  clearCombatForceRetry,
  runCombatForceRetry,
  syncCombatForceRetryStep,
  useCombatCommands,
} from './useCombatCommands';

function renderCombatCommands(gameId = 1) {
  const webClient = createMockWebClient();
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(WebClientContext.Provider, { value: webClient }, children);
  const utils = renderHook(() => useCombatCommands(gameId), { wrapper });
  return { ...utils, game: webClient.request.game };
}

describe('useCombatCommands force retries', () => {
  afterEach(() => {
    clearCombatForceRetry(1);
  });

  it('resends every pending blocker declaration with force, in order', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareBlocker(7, 2, 3, false);
    result.current!.declareBlocker(8, 2, 4, false);

    expect(runCombatForceRetry(1)).toBe(true);

    expect(vi.mocked(game.declareBlocker).mock.calls).toEqual([
      [1, { cardId: 7, attackerPlayerId: 2, attackerCardId: 3, force: false }],
      [1, { cardId: 8, attackerPlayerId: 2, attackerCardId: 4, force: false }],
      [1, { cardId: 7, attackerPlayerId: 2, attackerCardId: 3, force: true }],
      [1, { cardId: 8, attackerPlayerId: 2, attackerCardId: 4, force: true }],
    ]);
  });

  it('keeps one pending retry when the same blocker is declared twice', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareBlocker(7, 2, 3, false);
    result.current!.declareBlocker(7, 2, 3, false);

    expect(runCombatForceRetry(1)).toBe(true);

    expect(vi.mocked(game.declareBlocker).mock.calls.filter(([, params]) => params.force === true))
      .toEqual([[1, { cardId: 7, attackerPlayerId: 2, attackerCardId: 3, force: true }]]);
  });

  it('replays a redeclared command at its latest position', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareBlocker(7, 2, 3, false);
    result.current!.declareBlocker(8, 2, 4, false);
    result.current!.declareBlocker(7, 2, 3, false);

    expect(runCombatForceRetry(1)).toBe(true);

    expect(vi.mocked(game.declareBlocker).mock.calls.filter(([, params]) => params.force === true))
      .toEqual([
        [1, { cardId: 8, attackerPlayerId: 2, attackerCardId: 4, force: true }],
        [1, { cardId: 7, attackerPlayerId: 2, attackerCardId: 3, force: true }],
      ]);
  });

  it('keeps only the latest target of a redeclared attacker', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareAttacker(7, 2, -1, false);
    result.current!.declareAttacker(7, 3, -1, false);

    expect(runCombatForceRetry(1)).toBe(true);

    expect(vi.mocked(game.declareAttacker).mock.calls.filter(([, params]) => params.force === true))
      .toEqual([[1, { cardId: 7, defenderPlayerId: 3, defenderCardId: -1, force: true }]]);
  });

  it('drops pending retries when the combat step changes', () => {
    const { result, game } = renderCombatCommands();
    syncCombatForceRetryStep(1, 'turn 1:declare blockers');
    result.current!.declareBlocker(7, 2, 3, false);
    syncCombatForceRetryStep(1, 'turn 1:declare attackers');
    vi.mocked(game.declareBlocker).mockClear();

    expect(runCombatForceRetry(1)).toBe(false);
    expect(game.declareBlocker).not.toHaveBeenCalled();
  });

  it('keeps pending retries while the combat step is unchanged', () => {
    const { result } = renderCombatCommands();
    syncCombatForceRetryStep(1, 'turn 1:declare blockers');
    result.current!.declareBlocker(7, 2, 3, false);
    syncCombatForceRetryStep(1, 'turn 1:declare blockers');

    expect(runCombatForceRetry(1)).toBe(true);
  });

  it('drops the pending retries when another combat command is sent', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareBlocker(7, 2, 3, false);
    result.current!.removeBlocker(7);
    vi.mocked(game.declareBlocker).mockClear();

    expect(runCombatForceRetry(1)).toBe(false);
    expect(game.declareBlocker).not.toHaveBeenCalled();
  });

  it('retries only once', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareBlocker(7, 2, 3, false);
    expect(runCombatForceRetry(1)).toBe(true);
    vi.mocked(game.declareBlocker).mockClear();

    expect(runCombatForceRetry(1)).toBe(false);
    expect(game.declareBlocker).not.toHaveBeenCalled();
  });
});
