import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CardSupport } from '@autotrice/sockatrice';

import { clientRuleFor, configureClientRules, isCardSupportedByServer, resetClientRules } from './clientCardRules';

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

  it('returns nothing when automation is off, without asking the server', () => {
    const query = vi.fn();
    configureClientRules({ gameId: 1, automateCardEffects: false, query });
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBeUndefined();
    expect(query).not.toHaveBeenCalled();
  });

  it('returns nothing when automation is on and the server reports the card supported', async () => {
    const query = vi.fn().mockResolvedValue(support('automated'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    // The rule applies until the verdict arrives.
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
    await flush();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(1, { cardName: 'Swan Song' });
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBeUndefined();
  });

  it('returns the rule when automation is on and the server does not cover the card', async () => {
    const query = vi.fn().mockResolvedValue(support('manual'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    clientRuleFor('Swan Song', 'swan_song', RULE);
    await flush();
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
  });

  it('treats a partial card as server-supported (the server still runs its effects)', async () => {
    const query = vi.fn().mockResolvedValue(support('partial'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    clientRuleFor('Swan Song', 'swan_song', RULE);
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
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
    resetClientRules();
    const query = vi.fn().mockResolvedValue(null);
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    clientRuleFor('Swan Song', 'swan_song', RULE);
    await flush();
    expect(clientRuleFor('Swan Song', 'swan_song', RULE)).toBe(RULE);
  });

  it('asks once per card and never for cards without a rule', async () => {
    const query = vi.fn().mockResolvedValue(support('manual'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    clientRuleFor('Lightning Bolt', 'none', undefined);
    clientRuleFor('Swan Song', 'swan_song', RULE);
    clientRuleFor('swan song', 'swan_song', RULE);
    await flush();
    expect(query).toHaveBeenCalledTimes(1);
  });
});
