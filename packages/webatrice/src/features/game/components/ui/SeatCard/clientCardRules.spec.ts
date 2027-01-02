import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CardSupport } from '@autotrice/sockatrice';

import {
  clearClientRules,
  clientRuleFor,
  configureClientRules,
  isCardSupportedByServer,
  queryClientRuleSupport,
  recordCardSupport,
  resetClientRules,
  useClientRuleGate,
} from './clientCardRules';

const RULE = { id: 'rule' };
const support = (status: CardSupport['status']): CardSupport => ({
  status, reasons: [], summary: '', faceNames: [], abilities: [], altCosts: [],
});
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => resetClientRules());

describe('clientRuleFor', () => {
  it('returns the rule before any game is configured', () => {
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
    expect(clientRuleFor('Plains', 'none', undefined)).toBeUndefined();
  });

  it('is pure: lookup never triggers network queries', () => {
    const query = vi.fn().mockResolvedValue(support('automated'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBe(RULE);
    expect(query).not.toHaveBeenCalled();
  });

  it('returns nothing when automation is off, without asking the server', () => {
    const query = vi.fn();
    configureClientRules({ gameId: 1, automateCardEffects: false, query });
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBeUndefined();
    queryClientRuleSupport('Swan Song');
    expect(query).not.toHaveBeenCalled();
  });

  it('returns nothing when automation is on and on-demand query reports the card supported', async () => {
    const query = vi.fn().mockResolvedValue(support('automated'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    // The rule applies until the verdict arrives.
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
    queryClientRuleSupport('Swan Song');
    await flush();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(1, { cardName: 'Swan Song' });
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBeUndefined();
  });

  it('returns the rule when automation is on and the server does not cover the card', async () => {
    const query = vi.fn().mockResolvedValue(support('manual'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    queryClientRuleSupport('Swan Song');
    await flush();
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
  });

  it('treats a partial card as server-supported (the server still runs its effects)', async () => {
    const query = vi.fn().mockResolvedValue(support('partial'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    queryClientRuleSupport('Swan Song');
    await flush();
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBeUndefined();
  });

  it('isCardSupportedByServer is true for automated and partial only', () => {
    expect(isCardSupportedByServer(support('automated'))).toBe(true);
    expect(isCardSupportedByServer(support('partial'))).toBe(true);
    expect(isCardSupportedByServer(support('manual'))).toBe(false);
    expect(isCardSupportedByServer(support('no_script'))).toBe(false);
    expect(isCardSupportedByServer(null)).toBe(false);
  });

  it('keeps the rule when the server cannot be asked or the query fails', async () => {
    configureClientRules({ gameId: 1, automateCardEffects: true, query: null });
    queryClientRuleSupport('Swan Song');
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
    resetClientRules();
    const query = vi.fn().mockResolvedValue(null);
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    queryClientRuleSupport('Swan Song');
    await flush();
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
  });

  it('asks once per card case-insensitively', async () => {
    const query = vi.fn().mockResolvedValue(support('manual'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    queryClientRuleSupport('Swan Song');
    queryClientRuleSupport('swan song');
    await flush();
    expect(query).toHaveBeenCalledTimes(1);
  });

  it('isolates verdicts and automation settings per gameId across concurrent games', () => {
    const query1 = vi.fn().mockResolvedValue(support('automated'));
    const query2 = vi.fn().mockResolvedValue(support('manual'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query: query1 });
    configureClientRules({ gameId: 2, automateCardEffects: true, query: query2 });
    configureClientRules({ gameId: 3, automateCardEffects: false, query: null });

    recordCardSupport(1, 'Flooded Strand', true);
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 1)).toBeUndefined();
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 2)).toBe(RULE);
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 3)).toBeUndefined();

    // Clearing game 1 evicts only game 1; game 2 keeps its own verdicts and settings.
    recordCardSupport(2, 'Cultivate', true);
    clearClientRules(1);
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 1)).toBe(RULE);
    expect(clientRuleFor('Cultivate', 'land_ramp_spell', RULE, 2)).toBeUndefined();
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 3)).toBeUndefined();

    // Unconfigured gameId stays untouched and returns the rule.
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 99)).toBe(RULE);
  });

  it('ignores stale in-flight query responses after a game is cleared and recreated', async () => {
    let resolveOld!: (value: CardSupport | null) => void;
    const oldQuery = vi.fn().mockImplementation(() => new Promise<CardSupport | null>((r) => {
      resolveOld = r;
    }));
    const newQuery = vi.fn().mockResolvedValue(support('manual'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query: oldQuery });
    queryClientRuleSupport('Flooded Strand', 1);

    clearClientRules(1);
    configureClientRules({ gameId: 1, automateCardEffects: true, query: newQuery });
    resolveOld(support('automated'));
    await flush();

    // The old game 1 response must not leak into the new game 1 session.
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 1)).toBe(RULE);
  });

  it('falls back to the last configured game when gameId is omitted', () => {
    configureClientRules({ gameId: 1, automateCardEffects: true, query: null });
    configureClientRules({ gameId: 2, automateCardEffects: true, query: null });
    recordCardSupport(1, 'Flooded Strand', true);
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBe(RULE);
    recordCardSupport(2, 'Flooded Strand', true);
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBeUndefined();
  });
});

describe('useClientRuleGate', () => {
  it('performs zero store mutations and zero network queries during render, and cleans up on unmount', () => {
    const query = vi.fn().mockResolvedValue(support('automated'));
    const seenDuringRender: Array<typeof RULE | undefined> = [];

    const { rerender, unmount } = renderHook(
      ({ gameId, automate }: { gameId: number; automate: boolean }) => {
        useClientRuleGate(gameId, automate, query, true, true);
        seenDuringRender.push(clientRuleFor('Flooded Strand', 'fetch_land', RULE, gameId));
      },
      { initialProps: { gameId: 1, automate: false } },
    );

    // First render ran before the effect committed (context was still unconfigured, never mutated mid-render).
    expect(seenDuringRender[0]).toBe(RULE);
    // After commit, the effect configured automate=false and triggered a re-render.
    expect(seenDuringRender.at(-1)).toBeUndefined();
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 1)).toBeUndefined();
    expect(query).not.toHaveBeenCalled();

    // Switching gameId (1 -> 2 -> 1) cleans up game 1 on transition so returning to game 1 starts fresh.
    rerender({ gameId: 1, automate: true });
    act(() => recordCardSupport(1, 'Flooded Strand', true));
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 1)).toBeUndefined();

    rerender({ gameId: 2, automate: true });
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 2)).toBe(RULE);
    rerender({ gameId: 1, automate: true });
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 1)).toBe(RULE);
    expect(query).not.toHaveBeenCalled();

    // Unmounting clears the gate cleanly.
    unmount();
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 1)).toBe(RULE);
  });

  it('re-renders only subscribers of the game whose verdict changed', () => {
    const query = vi.fn();
    let renders1 = 0;
    let renders2 = 0;

    const hook1 = renderHook(() => {
      renders1 += 1;
      useClientRuleGate(1, true, query, true, true);
      return clientRuleFor('Flooded Strand', 'fetch_land', RULE, 1);
    });
    const hook2 = renderHook(() => {
      renders2 += 1;
      useClientRuleGate(2, true, query, true, true);
      return clientRuleFor('Flooded Strand', 'fetch_land', RULE, 2);
    });

    const before2 = renders2;
    act(() => recordCardSupport(1, 'Flooded Strand', true));
    expect(hook1.result.current).toBeUndefined();
    expect(hook2.result.current).toBe(RULE);
    expect(renders2).toBe(before2);

    hook1.unmount();
    // Unmounting game 1 must not clear game 2.
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE, 2)).toBe(RULE);
    expect(renders1).toBeGreaterThan(1);
    hook2.unmount();
  });
});
