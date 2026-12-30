import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CardSupport } from '@autotrice/sockatrice';

import {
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

  it('evicts cached verdicts when switching gameId directly (1 -> 2 without null)', async () => {
    const query = vi.fn().mockResolvedValue(support('automated'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    recordCardSupport(1, 'Flooded Strand', true);
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBeUndefined();

    // Switch directly to game 2 without calling resetClientRules() or configureClientRules(null).
    configureClientRules({ gameId: 2, automateCardEffects: true, query });
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBe(RULE);

    // Switching back to game 1 also sees evicted verdicts (nothing leaked from the earlier game 1 session).
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBe(RULE);
  });

  it('ignores stale in-flight query responses after switching gameId', async () => {
    let resolveGame1!: (value: CardSupport | null) => void;
    const query = vi.fn().mockImplementation(() => new Promise<CardSupport | null>((r) => {
      resolveGame1 = r;
    }));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    queryClientRuleSupport('Flooded Strand');

    configureClientRules({ gameId: 2, automateCardEffects: true, query });
    resolveGame1(support('automated'));
    await flush();

    // The game 1 response must not suppress game 2 or leak back into verdicts.
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBe(RULE);
  });
});

describe('useClientRuleGate', () => {
  it('performs zero global mutations and zero network queries during render, and cleans up on unmount', () => {
    const query = vi.fn().mockResolvedValue(support('automated'));
    const seenDuringRender: Array<typeof RULE | undefined> = [];

    const { rerender, unmount } = renderHook(
      ({ gameId, automate }: { gameId: number; automate: boolean }) => {
        useClientRuleGate(gameId, automate, query, true, true);
        seenDuringRender.push(clientRuleFor('Flooded Strand', 'fetch_land', RULE));
      },
      { initialProps: { gameId: 1, automate: false } },
    );

    // First render ran before the effect committed (context was still unconfigured, never mutated mid-render).
    expect(seenDuringRender[0]).toBe(RULE);
    // After commit, the effect configured automate=false and triggered a re-render.
    expect(seenDuringRender.at(-1)).toBeUndefined();
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBeUndefined();
    expect(query).not.toHaveBeenCalled();

    // Switching gameId directly (1 -> 2) via hook rerender evicts game 1 verdicts and stays query-free.
    rerender({ gameId: 1, automate: true });
    act(() => recordCardSupport(1, 'Flooded Strand', true));
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBeUndefined();

    rerender({ gameId: 2, automate: true });
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBe(RULE);
    expect(query).not.toHaveBeenCalled();

    // Unmounting clears the gate cleanly.
    unmount();
    expect(clientRuleFor('Flooded Strand', 'fetch_land', RULE)).toBe(RULE);
  });
});
