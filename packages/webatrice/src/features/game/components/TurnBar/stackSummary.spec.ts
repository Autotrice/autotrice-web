import { ZoneName } from '@cockatrice/sockatrice';
import { makeCard } from '@cockatrice/datatrice/testing';

import { stackMemberCount, summarizeStack } from './stackSummary';

function seat(
  playerId: number,
  name: string | undefined,
  cards: ReturnType<typeof makeCard>[],
  cardOwners?: Record<number, number>,
) {
  return {
    properties: { playerId, userInfo: name ? { name } : undefined },
    zones: {
      [ZoneName.STACK]: {
        order: cards.map((c) => c.id),
        byId: Object.fromEntries(cards.map((c) => [c.id, c])),
        ...(cardOwners ? { cardOwners } : {}),
      },
    },
  };
}

describe('summarizeStack', () => {
  it('lists every seat\'s stack cards in seat order, bottom to top, with their owner', () => {
    const items = summarizeStack([
      seat(1, 'Alice', [makeCard({ id: 10, name: 'Counterspell', providerId: 'cs' })]),
      seat(2, undefined, [makeCard({ id: 20, name: 'Lightning Bolt' }), makeCard({ id: 21, name: 'Opt', annotation: 'Owner: Bob' })]),
    ]);
    expect(items.map((i) => [i.key, i.playerId, i.playerName, i.card.name, i.card.scryfallId, i.card.annotation])).toEqual([
      ['1:10', 1, 'Alice', 'Counterspell', 'cs', undefined],
      ['2:20', 2, undefined, 'Lightning Bolt', '', undefined],
      ['2:21', 2, undefined, 'Opt', '', 'Owner: Bob'],
    ]);
  });

  it('skips seats without a stack zone', () => {
    expect(summarizeStack([{ properties: { playerId: 3 }, zones: {} }])).toEqual([]);
  });

  it('orders cards across seats by stackOrder when provided, placing untracked pre-existing spells underneath', () => {
    const items = summarizeStack(
      [
        seat(1, 'Alice', [makeCard({ id: 10, name: 'Wrath of God' }), makeCard({ id: 11, name: 'Swan Song' })]),
        seat(2, 'Bob', [makeCard({ id: 20, name: 'Counterspell' })]),
      ],
      [
        { playerId: 1, cardId: 10 },
        { playerId: 2, cardId: 20 },
        { playerId: 1, cardId: 11 },
      ],
    );
    expect(items.map((i) => `${i.playerName}:${i.card.name}`)).toEqual([
      'Alice:Wrath of God',
      'Bob:Counterspell',
      'Alice:Swan Song',
    ]);

    const afterResync = summarizeStack(
      [seat(1, 'Alice', [makeCard({ id: 50, name: 'Beast Within' }), makeCard({ id: 60, name: 'Arcane Denial' })])],
      [{ playerId: 1, cardId: 60 }],
    );
    expect(afterResync.map((i) => i.card.name)).toEqual(['Beast Within', 'Arcane Denial']);
  });

  it('surfaces explicit originalOwnerName from cardOwners even without annotation and strips duplicate Owner tag', () => {
    const items = summarizeStack([
      seat(1, 'Alice', []),
      seat(
        2,
        'Bob',
        [
          makeCard({ id: 20, name: 'Sol Ring', annotation: '' }),
          makeCard({ id: 21, name: 'Arcane Signet', annotation: 'Owner: Alice; Copied' }),
        ],
        { 20: 1, 21: 1 },
      ),
    ]);
    expect(items).toEqual([
      expect.objectContaining({
        key: '2:20',
        playerId: 2,
        playerName: 'Bob',
        originalOwnerName: 'Alice',
        card: expect.objectContaining({ name: 'Sol Ring', annotation: undefined }),
      }),
      expect.objectContaining({
        key: '2:21',
        playerId: 2,
        playerName: 'Bob',
        originalOwnerName: 'Alice',
        card: expect.objectContaining({ name: 'Arcane Signet', annotation: 'Copied' }),
      }),
    ]);
  });
});

describe('grouped trigger offers', () => {
  it('carries offerCount and counts a group as its member count', () => {
    const items = summarizeStack([
      seat(1, 'Alice', [
        makeCard({ id: 10, name: 'Treasure watcher', offerCount: 30 }),
        makeCard({ id: 11, name: 'Bolt' }),
        makeCard({ id: 12, name: 'Single', offerCount: 1 }),
      ]),
    ]);
    expect(items[0].card.offerCount).toBe(30);
    expect(items[1].card.offerCount).toBeUndefined();
    expect(items[2].card.offerCount).toBeUndefined();
    expect(stackMemberCount(items)).toBe(32);
  });
});
