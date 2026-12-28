import type { DeckCard } from '../types';

import { isBasicLand, SEALED_MIN_MAIN, sealedLegality } from './sealedValidation';

function card(name: string, quantity: number, category: DeckCard['category'] = 'main', extra: Partial<DeckCard> = {}): DeckCard {
  return { name, quantity, category, lookupSource: 'scryfall', ...extra };
}

const pool = { set: 'eoe', pool: { Grunt: 2, Dragon: 1, Forest: 1 } };

describe('isBasicLand', () => {
  it('knows basics by name or type line', () => {
    expect(isBasicLand(card('Plains', 1))).toBe(true);
    expect(isBasicLand(card('Snow-Covered Island', 1))).toBe(true);
    expect(isBasicLand(card('Odd Basic', 1, 'main', { typeLine: 'Basic Land — Forest' }))).toBe(true);
    expect(isBasicLand(card('Breeding Pool', 1, 'main', { typeLine: 'Land — Forest Island' }))).toBe(false);
  });
});

describe('sealedLegality', () => {
  it('is legal with 40 main cards, pool cards within what was opened and any number of basics', () => {
    const result = sealedLegality([card('Grunt', 2), card('Dragon', 1), card('Plains', 37)], pool);
    expect(result.status).toBe('legal');
    expect(result.mainCount).toBe(40);
    expect(result.illegalCount).toBe(0);
  });

  it('is illegal below the 40-card minimum even when every card is from the pool', () => {
    const result = sealedLegality([card('Grunt', 2), card('Plains', SEALED_MIN_MAIN - 3)], pool);
    expect(result.status).toBe('illegal');
    expect(result.mainCount).toBe(39);
    expect(result.illegalCount).toBe(0);
  });

  it('flags a card that was not opened and more copies than were opened', () => {
    const result = sealedLegality([card('Lightning Bolt', 1), card('Grunt', 3), card('Plains', 40)], pool);
    expect(result.rows[0]).toEqual({ status: 'illegal', reason: 'notInPool' });
    expect(result.rows[1]).toEqual({ status: 'illegal', reason: 'tooMany', max: 2 });
    expect(result.rows[2]).toEqual({ status: 'legal' });
    expect(result.status).toBe('illegal');
  });

  it('counts copies across rows of different printings and leaves the sideboard alone', () => {
    const result = sealedLegality([
      card('Grunt', 1, 'main', { set: 'EOE' }), card('Grunt', 2, 'main', { set: 'PEOE' }), card('Mystery', 4, 'sideboard'),
      card('Plains', 37),
    ], pool);
    expect(result.rows.map((r) => r.status)).toEqual(['illegal', 'illegal', 'legal', 'legal']);
  });

  it('without a saved pool, checks only the minimum against what the deck holds', () => {
    const result = sealedLegality([card('Grunt', 3), card('Grunt', 1, 'sideboard'), card('Plains', 37)], undefined);
    expect(result.status).toBe('legal');
  });

  it('has no verdict for an empty deck', () => {
    expect(sealedLegality([], pool).status).toBe('none');
  });
});

describe('sealedLegality in Commander mode', () => {
  const commanderPool = { ...pool, commander: true };
  const commander = card('Dragon', 1, 'main', { isCommander: true });

  it('is legal at exactly 100 cards with one commander', () => {
    const result = sealedLegality([commander, card('Plains', 99)], commanderPool);
    expect(result.status).toBe('legal');
    expect(result.mainCount).toBe(100);
    expect(result.targetMain).toBe(100);
    expect(result.commanderCount).toBe(1);
  });

  it('is illegal off 100 cards or without exactly one commander', () => {
    expect(sealedLegality([commander, card('Plains', 98)], commanderPool).status).toBe('illegal');
    const noCommander = [card('Grunt', 1), card('Plains', 99)];
    expect(sealedLegality(noCommander, commanderPool).commanderCount).toBe(0);
    expect(sealedLegality(noCommander, commanderPool).status).toBe('illegal');
  });

  it('is singleton: a second copy is too many even when the pool opened two', () => {
    const result = sealedLegality([commander, card('Grunt', 2), card('Plains', 97)], commanderPool);
    expect(result.rows[1]).toEqual({ status: 'illegal', reason: 'tooMany', max: 1 });
  });

  it('flags a basic outside the saved commander identity', () => {
    const withIdentity = { ...commanderPool, identity: ['W'] };
    const result = sealedLegality([commander, card('Plains', 98), card('Island', 1)], withIdentity);
    expect(result.rows[1]).toEqual({ status: 'legal' });
    expect(result.rows[2]).toEqual({ status: 'illegal', reason: 'offIdentity' });
  });

  it('follows the saved rule set: a 60+ deck with duplicates is legal', () => {
    const league = { ...commanderPool, deckSize: 60, atLeast: true, singleton: false };
    const result = sealedLegality([commander, card('Grunt', 2), card('Plains', 58)], league);
    expect(result.mainCount).toBe(61);
    expect(result.targetMain).toBe(60);
    expect(result.atLeast).toBe(true);
    expect(result.status).toBe('legal');
  });

  it('allows two commanders only when the saved rule set says so', () => {
    const pair = [commander, card('Grunt', 1, 'main', { isCommander: true }), card('Plains', 98)];
    expect(sealedLegality(pair, commanderPool).status).toBe('illegal');
    expect(sealedLegality(pair, { ...commanderPool, maxCommanders: 2 }).status).toBe('legal');
  });
});
