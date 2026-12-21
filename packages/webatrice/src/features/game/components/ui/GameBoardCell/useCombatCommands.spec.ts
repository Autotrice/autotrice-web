import { createElement, type ReactNode } from 'react';

import { create } from '@bufbuild/protobuf';
import { renderHook } from '@testing-library/react';
import { WebClientContext } from '@autotrice/data/react';
import { ServerInfo_CombatSchema } from '@autotrice/sockatrice/generated';

import { createMockWebClient } from '../../../../../__test-utils__';
import {
  clearCombatForceRetry,
  hasCombatForceRetry,
  runCombatForceRetry,
  syncCombatForceRetries,
  useCombatCommands,
} from './useCombatCommands';

const combat = (init: Parameters<typeof create<typeof ServerInfo_CombatSchema>>[1] = {}) =>
  create(ServerInfo_CombatSchema, init);

// Opaque in these tests: turn, active player, phase and damage step.
const STEP_KEY = '1:1:2:0';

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
    clearCombatForceRetry(2);
  });

  it('resends every pending blocker declaration with force, in order', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareBlocker(7, 2, 3, false);
    result.current!.declareBlocker(8, 2, 4, false);

    expect(runCombatForceRetry(1)).toBe(true);

    expect(vi.mocked(game.declareBlocker).mock.calls).toEqual([
      [1, { cardId: 7, attackerPlayerId: 2, attackerCardId: 3, force: false }, { onSuccess: expect.any(Function) }],
      [1, { cardId: 8, attackerPlayerId: 2, attackerCardId: 4, force: false }, { onSuccess: expect.any(Function) }],
      [1, { cardId: 7, attackerPlayerId: 2, attackerCardId: 3, force: true }, undefined],
      [1, { cardId: 8, attackerPlayerId: 2, attackerCardId: 4, force: true }, undefined],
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

  it('keys attacker retries by the full target, keeping each target once', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareAttacker(7, 2, -1, false);
    result.current!.declareAttacker(7, 2, -1, false);
    result.current!.declareAttacker(7, 3, -1, false);

    expect(runCombatForceRetry(1)).toBe(true);

    expect(vi.mocked(game.declareAttacker).mock.calls.filter(([, params]) => params.force === true))
      .toEqual([
        [1, { cardId: 7, defenderPlayerId: 2, defenderCardId: -1, force: true }],
        [1, { cardId: 7, defenderPlayerId: 3, defenderCardId: -1, force: true }],
      ]);
  });

  it('drops the pending retries when another combat command is sent', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareBlocker(7, 2, 3, false);
    result.current!.removeBlocker(7);
    vi.mocked(game.declareBlocker).mockClear();

    expect(runCombatForceRetry(1)).toBe(false);
    expect(game.declareBlocker).not.toHaveBeenCalled();
  });

  it('drops a declaration once the server accepts it, so only the refused one is forced', () => {
    const { result, game } = renderCombatCommands();
    const answer = (callIndex: number) =>
      (vi.mocked(game.declareBlocker).mock.calls[callIndex][2] as { onSuccess: () => void }).onSuccess();
    result.current!.declareBlocker(7, 2, 3, false);
    answer(0);
    result.current!.declareBlocker(8, 2, 3, false);

    expect(runCombatForceRetry(1)).toBe(true);

    expect(vi.mocked(game.declareBlocker).mock.calls.filter(([, params]) => params.force === true))
      .toEqual([[1, { cardId: 8, attackerPlayerId: 2, attackerCardId: 3, force: true }, undefined]]);
  });

  it('keeps a redeclared command when the earlier send of it is accepted late', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareBlocker(7, 2, 3, false);
    result.current!.declareBlocker(7, 2, 3, false);
    (vi.mocked(game.declareBlocker).mock.calls[0][2] as { onSuccess: () => void }).onSuccess();

    expect(runCombatForceRetry(1)).toBe(true);
  });

  it('drops the blockers confirmation once the server accepts it', () => {
    const { result, game } = renderCombatCommands();
    result.current!.confirmBlockers(false, false);
    (vi.mocked(game.confirmCombat).mock.calls[0][2] as { onSuccess: () => void }).onSuccess();

    expect(runCombatForceRetry(1)).toBe(false);
  });

  it('retries only once', () => {
    const { result, game } = renderCombatCommands();
    result.current!.declareBlocker(7, 2, 3, false);
    expect(runCombatForceRetry(1)).toBe(true);
    vi.mocked(game.declareBlocker).mockClear();

    expect(runCombatForceRetry(1)).toBe(false);
    expect(game.declareBlocker).not.toHaveBeenCalled();
  });

  describe('syncCombatForceRetries', () => {
    it('keeps an unanswered blocker retry when the step is unchanged and the block is not in combat', () => {
      const { result, game } = renderCombatCommands();
      syncCombatForceRetries(1, combat(), 1, STEP_KEY);
      result.current!.declareBlocker(7, 2, 3, false);

      syncCombatForceRetries(1, combat(), 1, STEP_KEY);

      expect(hasCombatForceRetry(1)).toBe(true);
      expect(runCombatForceRetry(1)).toBe(true);
      expect(vi.mocked(game.declareBlocker).mock.calls.filter(([, params]) => params.force === true))
        .toEqual([[1, { cardId: 7, attackerPlayerId: 2, attackerCardId: 3, force: true }]]);
    });

    it('prunes a blocker retry the server already took', () => {
      const { result } = renderCombatCommands();
      syncCombatForceRetries(1, combat(), 1, STEP_KEY);
      result.current!.declareBlocker(7, 2, 3, false);

      syncCombatForceRetries(1, combat({
        attack: [{
          attackerPlayerId: 2, attackerCardId: 3, defenderPlayerId: 1, defenderCardId: -1,
          blocker: [{ playerId: 1, cardId: 7 }],
        }],
      }), 1, STEP_KEY);

      expect(hasCombatForceRetry(1)).toBe(false);
      expect(runCombatForceRetry(1)).toBe(false);
    });

    it('prunes only the accepted block when several are pending', () => {
      const { result, game } = renderCombatCommands();
      syncCombatForceRetries(1, combat(), 1, STEP_KEY);
      result.current!.declareBlocker(7, 2, 3, false);
      result.current!.declareBlocker(8, 2, 4, false);

      syncCombatForceRetries(1, combat({
        attack: [{
          attackerPlayerId: 2, attackerCardId: 3, defenderPlayerId: 1, defenderCardId: -1,
          blocker: [{ playerId: 1, cardId: 7 }],
        }],
      }), 1, STEP_KEY);

      expect(runCombatForceRetry(1)).toBe(true);
      expect(vi.mocked(game.declareBlocker).mock.calls.filter(([, params]) => params.force === true))
        .toEqual([[1, { cardId: 8, attackerPlayerId: 2, attackerCardId: 4, force: true }]]);
    });

    it('prunes the blockers confirmation once the local player is listed as confirmed', () => {
      const { result } = renderCombatCommands();
      syncCombatForceRetries(1, combat(), 1, STEP_KEY);
      result.current!.confirmBlockers(false, false);

      syncCombatForceRetries(1, combat({ blockersConfirmedPlayerId: [1] }), 1, STEP_KEY);

      expect(runCombatForceRetry(1)).toBe(false);
    });

    it('prunes the blockers confirmation once every defender confirmed', () => {
      const { result } = renderCombatCommands();
      syncCombatForceRetries(1, combat(), 1, STEP_KEY);
      result.current!.confirmBlockers(false, false);

      syncCombatForceRetries(1, combat({ blockersConfirmed: true }), 1, STEP_KEY);

      expect(runCombatForceRetry(1)).toBe(false);
    });

    it('prunes an attacker retry once the matching attack appears', () => {
      const { result } = renderCombatCommands();
      syncCombatForceRetries(1, combat(), 1, STEP_KEY);
      result.current!.declareAttacker(7, 2, -1, false);

      syncCombatForceRetries(1, combat({
        attack: [{ attackerPlayerId: 1, attackerCardId: 7, defenderPlayerId: 2, defenderCardId: -1 }],
      }), 1, STEP_KEY);

      expect(runCombatForceRetry(1)).toBe(false);
    });

    it.each([
      ['turn', '2:1:2:0'],
      ['phase', '1:1:3:0'],
      ['damage step', '1:1:2:1'],
    ])('clears every retry when the %s changes', (_label, nextStep) => {
      const { result } = renderCombatCommands();
      syncCombatForceRetries(1, combat(), 1, STEP_KEY);
      result.current!.declareBlocker(7, 2, 3, false);
      result.current!.declareAttacker(9, 2, -1, false);

      syncCombatForceRetries(1, combat(), 1, nextStep);

      expect(runCombatForceRetry(1)).toBe(false);
    });

    it('ignores a sync for another game', () => {
      const { result } = renderCombatCommands();
      syncCombatForceRetries(1, combat(), 1, STEP_KEY);
      result.current!.declareBlocker(7, 2, 3, false);

      syncCombatForceRetries(2, combat(), 1, '9:9:9:9');

      expect(runCombatForceRetry(1)).toBe(true);
    });

    it('does nothing when there are no retries', () => {
      syncCombatForceRetries(1, combat(), 1, STEP_KEY);
      expect(hasCombatForceRetry(1)).toBe(false);
      syncCombatForceRetries(undefined, combat(), 1, STEP_KEY);
      expect(hasCombatForceRetry(1)).toBe(false);
    });
  });
});
