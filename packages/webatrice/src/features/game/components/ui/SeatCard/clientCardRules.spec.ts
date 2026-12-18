import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CardSupport } from '@cockatrice/sockatrice';

import { clientRuleFor, configureClientRules, isClientRuleCard, resetClientRules } from './clientCardRules';
import { counterSpellKindForCard } from './counterRules';

const RULE = { id: 'rule' };
const support = (status: CardSupport['status']): CardSupport => ({
  status, reasons: [], summary: '', faceNames: [], abilities: [], altCosts: [],
});
const flush = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => resetClientRules());

describe('clientRuleFor', () => {
  it('returns the rule before any game is configured', () => {
    expect(clientRuleFor('Clockspinning', 'clockspinning', RULE)).toBe(RULE);
    expect(clientRuleFor('Plains', 'none', undefined)).toBeUndefined();
  });

  it('returns nothing when automation is off, without asking the server', () => {
    const query = vi.fn();
    configureClientRules({ gameId: 1, automateCardEffects: false, query });
    expect(clientRuleFor('Clockspinning', 'clockspinning', RULE)).toBeUndefined();
    expect(counterSpellKindForCard('Clockspinning')).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it('returns nothing when automation is on and the server reports the card supported', async () => {
    const query = vi.fn().mockResolvedValue(support('automated'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    // The rule applies until the verdict arrives.
    expect(clientRuleFor('Clockspinning', 'clockspinning', RULE)).toBe(RULE);
    await flush();
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith(1, { cardName: 'Clockspinning' });
    expect(clientRuleFor('Clockspinning', 'clockspinning', RULE)).toBeUndefined();
    expect(counterSpellKindForCard('clockspinning')).toBeNull();
    expect(isClientRuleCard('Clockspinning', 'clockspinning', 'clockspinning')).toBe(false);
  });

  it('returns the rule when automation is on and the server does not cover the card', async () => {
    const query = vi.fn().mockResolvedValue(support('partial'));
    configureClientRules({ gameId: 1, automateCardEffects: true, query });
    clientRuleFor('Clockspinning', 'clockspinning', RULE);
    await flush();
    expect(clientRuleFor('Clockspinning', 'clockspinning', RULE)).toBe(RULE);
    expect(counterSpellKindForCard('Clockspinning')).toBe('clockspinning');
    expect(isClientRuleCard('Clockspinning', 'clockspinning', 'clockspinning')).toBe(true);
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
