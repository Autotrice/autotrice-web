import fs from 'node:fs';
import path from 'node:path';
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { GameCommands } from '@autotrice/sockatrice';
import { clearAutoTapPreview, setAutoTapPreview, useAutoTapPreview } from '../autoTapPreviewHighlight';
import {
  autoTapStepsToSources,
  eligibleAutoTapSteps,
  useServerPayCostSession,
  type PayCostCommandPort,
} from './useServerPayCostSession';

const NONE = { w: 0, u: 0, b: 0, r: 0, g: 0, c: 0 };

const STEP_FOREST: GameCommands.PayCostAutoTapStep = {
  cardId: 5,
  cardName: 'Forest',
  abilityIndex: 0,
  choice: [],
  produced: 'G',
  lifeLoss: 0,
  restricted: false,
};

const STEP_PLAINS: GameCommands.PayCostAutoTapStep = {
  cardId: 6,
  cardName: 'Plains',
  abilityIndex: 1,
  abilityKey: 'add-ability:6:1',
  choice: ['W'],
  produced: 'W',
  lifeLoss: 0,
  restricted: false,
};

const BASE_PLAN: GameCommands.PayCostPlan = {
  status: 'insufficient',
  paid: false,
  cost: '1 G',
  baseCost: '1 G',
  commanderTax: 0,
  pool: NONE,
  spend: NONE,
  life: 0,
  shortfall: 2,
  reasons: [],
  issues: [],
  sources: [],
  needsTap: true,
  adjustments: [],
  autoTap: {
    feasible: true,
    steps: [STEP_FOREST],
    spend: { ...NONE, g: 1 },
    life: 0,
    tapLifeLoss: 0,
    excess: NONE,
    warnings: [],
    hasManualOnlySources: false,
  },
};

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (/\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

describe('useServerPayCostSession', () => {
  it('toggles and clears excludedSourceIds and resets them when sessionKey changes', () => {
    const { result, rerender } = renderHook(
      ({ sessionKey }: { sessionKey: number | null }) => useServerPayCostSession({ commands: undefined, sessionKey }),
      { initialProps: { sessionKey: 10 as number | null } },
    );

    let next: readonly number[] = [];
    act(() => {
      next = result.current.toggleSourceExcluded(5);
    });
    expect(next).toEqual([5]);
    expect(result.current.excludedSourceIds).toEqual([5]);

    act(() => {
      next = result.current.toggleSourceExcluded(6);
    });
    expect(next).toEqual([5, 6]);
    expect(result.current.excludedSourceIds).toEqual([5, 6]);

    act(() => {
      next = result.current.toggleSourceExcluded(5);
    });
    expect(next).toEqual([6]);
    expect(result.current.excludedSourceIds).toEqual([6]);

    rerender({ sessionKey: 11 });
    expect(result.current.excludedSourceIds).toEqual([]);

    act(() => {
      result.current.toggleSourceExcluded(7);
    });
    expect(result.current.excludedSourceIds).toEqual([7]);

    act(() => {
      next = result.current.clearExcludedSources();
    });
    expect(next).toEqual([]);
    expect(result.current.excludedSourceIds).toEqual([]);
  });

  it('guards against out-of-order and post-invalidation preview responses', () => {
    const callbacks: Array<(result: GameCommands.PayCostResult) => void> = [];
    const commands: PayCostCommandPort = {
      payCost: vi.fn((_params, onResult) => {
        callbacks.push(onResult);
      }),
    };
    const onFirst = vi.fn();
    const onSecond = vi.fn();

    const { result } = renderHook(() => useServerPayCostSession({ commands }));

    act(() => {
      result.current.repreview({ cardId: 1 }, onFirst);
      result.current.repreview({ cardId: 1, excludedSourceIds: [5] }, onSecond);
    });
    expect(result.current.previewInFlight).toBe(true);
    expect(commands.payCost).toHaveBeenNthCalledWith(1, { cardId: 1, preview: true }, expect.any(Function));
    expect(commands.payCost).toHaveBeenNthCalledWith(
      2,
      { cardId: 1, preview: true, excludedSourceIds: [5] },
      expect.any(Function),
    );

    // Latest resolves first -> delivered and clears previewInFlight.
    act(() => {
      callbacks[1]({ status: 'plan', plan: BASE_PLAN });
    });
    expect(onSecond).toHaveBeenCalledTimes(1);
    expect(result.current.previewInFlight).toBe(false);

    // Stale first response arrives later -> ignored.
    act(() => {
      callbacks[0]({ status: 'plan', plan: BASE_PLAN });
    });
    expect(onFirst).not.toHaveBeenCalled();

    // Invalidation discards any in-flight callback.
    const onThird = vi.fn();
    act(() => {
      result.current.repreview({ cardId: 1 }, onThird);
      result.current.invalidatePreview();
    });
    expect(result.current.previewInFlight).toBe(false);
    act(() => {
      callbacks[2]({ status: 'plan', plan: BASE_PLAN });
    });
    expect(onThird).not.toHaveBeenCalled();
  });

  it('supports chained follow-up previews sharing one sequence number', () => {
    const callbacks: Array<(result: GameCommands.PayCostResult) => void> = [];
    const commands: PayCostCommandPort = {
      payCost: vi.fn((_params, onResult) => {
        callbacks.push(onResult);
      }),
    };
    const onProbe = vi.fn();

    const { result } = renderHook(() => useServerPayCostSession({ commands }));

    act(() => {
      result.current.repreview(
        { cardId: 7 },
        (_res, seq) => {
          result.current.sendFollowUpPreview(seq, { cardId: 7, altCost: true }, onProbe);
        },
        { keepInFlight: true },
      );
    });
    expect(result.current.previewInFlight).toBe(true);

    act(() => {
      callbacks[0]({ status: 'plan', plan: BASE_PLAN });
    });
    // Still in flight while follow-up probe is pending.
    expect(result.current.previewInFlight).toBe(true);

    act(() => {
      callbacks[1]({ status: 'plan', plan: { ...BASE_PLAN, altCostPaid: true } });
    });
    expect(result.current.previewInFlight).toBe(false);
    expect(onProbe).toHaveBeenCalledTimes(1);
  });

  it('publishes auto-tap highlights, suppresses while in flight, and respects highlight ownership', () => {
    const callbacks: Array<(result: GameCommands.PayCostResult) => void> = [];
    const commands: PayCostCommandPort = {
      payCost: vi.fn((_params, onResult) => {
        callbacks.push(onResult);
      }),
    };
    const previewHook = renderHook(() => useAutoTapPreview(1));
    const { result, unmount } = renderHook(
      ({ steps }: { steps: readonly GameCommands.PayCostAutoTapStep[] | null }) =>
        useServerPayCostSession({
          commands,
          ownerTag: 'spec-session',
          highlight: { playerId: 1, steps },
        }),
      { initialProps: { steps: [STEP_FOREST] as readonly GameCommands.PayCostAutoTapStep[] | null } },
    );

    expect(previewHook.result.current?.get(5)?.produced).toBe('G');

    // Starting a repreview suppresses highlights until it completes.
    act(() => {
      result.current.repreview({ cardId: 1 }, vi.fn());
    });
    expect(previewHook.result.current).toBeNull();

    act(() => {
      callbacks[0]({ status: 'plan', plan: BASE_PLAN });
    });
    expect(previewHook.result.current?.get(5)?.produced).toBe('G');

    // Another owner takes over; unmounting this session must not clear the other owner's preview.
    const otherOwner = Symbol('other');
    act(() => {
      setAutoTapPreview(1, [STEP_PLAINS], otherOwner);
    });
    unmount();
    expect(previewHook.result.current?.get(6)?.produced).toBe('W');

    act(() => clearAutoTapPreview());
  });

  it('converts auto-tap steps to payCost sources and filters eligible auto-tap steps', () => {
    expect(autoTapStepsToSources([STEP_FOREST, STEP_PLAINS])).toEqual([
      { cardId: 5, abilityIndex: 0, choice: [] },
      { cardId: 6, abilityIndex: 1, abilityKey: 'add-ability:6:1', choice: ['W'] },
    ]);

    expect(eligibleAutoTapSteps(BASE_PLAN, { enabled: true })).toEqual([STEP_FOREST]);
    expect(eligibleAutoTapSteps(BASE_PLAN, { enabled: false })).toBeNull();
    expect(eligibleAutoTapSteps(BASE_PLAN, { enabled: true, previewInFlight: true })).toBeNull();
    expect(eligibleAutoTapSteps(BASE_PLAN, { enabled: true, error: 'refused' })).toBeNull();
    expect(eligibleAutoTapSteps({ ...BASE_PLAN, paid: true }, { enabled: true })).toBeNull();
    expect(eligibleAutoTapSteps({ ...BASE_PLAN, status: 'forced' }, { enabled: true })).toBeNull();
    expect(eligibleAutoTapSteps(BASE_PLAN, { enabled: true, hasX: true, x: 2 })).toBeNull();
    expect(eligibleAutoTapSteps({ ...BASE_PLAN, xPaid: 2 }, { enabled: true, hasX: true, x: 2 })).toEqual([STEP_FOREST]);
  });

  it('is the sole production owner of setAutoTapPreview / clearAutoTapPreview in features/game', () => {
    const gameRoot = path.resolve(__dirname, '../../../..');
    const files = walkTsFiles(gameRoot);
    const callers = files
      .filter((file) => {
        const content = fs.readFileSync(file, 'utf8');
        return /\b(setAutoTapPreview|clearAutoTapPreview)\b/.test(content);
      })
      .map((file) => path.basename(file))
      .sort();

    expect(callers).toEqual(['autoTapPreviewHighlight.ts', 'useServerPayCostSession.ts']);
  });
});
