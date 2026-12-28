import { ZoneName } from '@autotrice/sockatrice';
import { makeCard } from '@autotrice/data/testing';

import { buildSeatGameState } from '../__test-utils__/seatFixtures';
import { makeCardKey, makePlayerKey } from '../utils/CardRegistry/CardRegistryContext';
import type { ValidTargets } from './useValidTargets';
import { computeOffBoardTargets, playerZoneKey } from './useOffBoardTargets';

function makeTargets(overrides: Partial<ValidTargets> = {}): ValidTargets {
  return {
    cardKeys: new Set(),
    unknownCardKeys: new Set(),
    playerKeys: new Set(),
    wardCostsByCardKey: new Map(),
    minTargets: 1,
    maxTargets: 1,
    promptText: '',
    targetZones: [],
    allowDuplicateTargets: false,
    ...overrides,
  };
}

describe('computeOffBoardTargets', () => {
  const buildGame = () => {
    const state = buildSeatGameState({
      localPlayerId: 2,
      seats: [
        {
          playerId: 1,
          name: 'Alice',
          table: [makeCard({ id: 101, name: 'Grizzly Bears' })],
          grave: [makeCard({ id: 10, name: 'Lightning Bolt', providerId: 'bolt-id' })],
          exile: [makeCard({ id: 11, name: 'Swords to Plowshares', providerId: 'swords-id' })],
        },
        {
          playerId: 2,
          name: 'Bob',
          grave: [
            makeCard({ id: 20, name: 'Counterspell', providerId: 'cs-id' }),
            makeCard({ id: 21, name: 'Brainstorm', providerId: 'bs-id' }),
          ],
          exile: [makeCard({ id: 22, name: 'Path to Exile', providerId: 'pte-id' })],
        },
        {
          playerId: 3,
          name: 'Carol',
          grave: [makeCard({ id: 30, name: 'Sol Ring', providerId: 'sr-id' })],
        },
      ],
    });
    return state.games.games[1];
  };

  it('returns empty result when targets is null', () => {
    const result = computeOffBoardTargets(buildGame(), null, 2);
    expect(result.groups).toEqual([]);
    expect(result.totalCount).toBe(0);
    expect(result.hasOnBoardTargets).toBe(false);
    expect(result.autoOpen).toBe(false);
    expect(result.countByPlayerZone.size).toBe(0);
  });

  it('groups legal and unknown grave/exile targets with local player first then opponents in seat order', () => {
    const game = buildGame();
    // Seat order is [1, 2, 3]; local player is 2 so expected order is 2 (grave, exile), 1 (grave, exile), 3 (grave).
    const targets = makeTargets({
      cardKeys: new Set([
        makeCardKey(3, ZoneName.GRAVE, 30),
        makeCardKey(1, ZoneName.EXILE, 11),
        makeCardKey(2, ZoneName.GRAVE, 20),
        makeCardKey(2, ZoneName.EXILE, 22),
      ]),
      unknownCardKeys: new Set([
        makeCardKey(2, ZoneName.GRAVE, 21),
        makeCardKey(1, ZoneName.GRAVE, 10),
      ]),
    });

    const result = computeOffBoardTargets(game, targets, 2);
    expect(result.totalCount).toBe(6);
    expect(result.hasOnBoardTargets).toBe(false);
    expect(result.autoOpen).toBe(true);

    expect(result.groups.map((g) => ({
      playerId: g.playerId,
      playerName: g.playerName,
      isLocal: g.isLocal,
      zone: g.zone,
      cards: g.cards.map((c) => ({ id: c.cardId, name: c.name, scryfallId: c.scryfallId, isUnknown: c.isUnknown })),
    }))).toEqual([
      {
        playerId: 2,
        playerName: 'Bob',
        isLocal: true,
        zone: ZoneName.GRAVE,
        cards: [
          { id: 20, name: 'Counterspell', scryfallId: 'cs-id', isUnknown: false },
          { id: 21, name: 'Brainstorm', scryfallId: 'bs-id', isUnknown: true },
        ],
      },
      {
        playerId: 2,
        playerName: 'Bob',
        isLocal: true,
        zone: ZoneName.EXILE,
        cards: [
          { id: 22, name: 'Path to Exile', scryfallId: 'pte-id', isUnknown: false },
        ],
      },
      {
        playerId: 1,
        playerName: 'Alice',
        isLocal: false,
        zone: ZoneName.GRAVE,
        cards: [
          { id: 10, name: 'Lightning Bolt', scryfallId: 'bolt-id', isUnknown: true },
        ],
      },
      {
        playerId: 1,
        playerName: 'Alice',
        isLocal: false,
        zone: ZoneName.EXILE,
        cards: [
          { id: 11, name: 'Swords to Plowshares', scryfallId: 'swords-id', isUnknown: false },
        ],
      },
      {
        playerId: 3,
        playerName: 'Carol',
        isLocal: false,
        zone: ZoneName.GRAVE,
        cards: [
          { id: 30, name: 'Sol Ring', scryfallId: 'sr-id', isUnknown: false },
        ],
      },
    ]);

    expect(result.countByPlayerZone.get(playerZoneKey(2, ZoneName.GRAVE))).toBe(2);
    expect(result.countByPlayerZone.get(playerZoneKey(2, ZoneName.EXILE))).toBe(1);
    expect(result.countByPlayerZone.get(playerZoneKey(1, ZoneName.GRAVE))).toBe(1);
    expect(result.countByPlayerZone.get(playerZoneKey(1, ZoneName.EXILE))).toBe(1);
    expect(result.countByPlayerZone.get(playerZoneKey(3, ZoneName.GRAVE))).toBe(1);
    expect(result.countByPlayerZone.get(playerZoneKey(3, ZoneName.EXILE))).toBeUndefined();
  });

  it('sets hasOnBoardTargets true and autoOpen false when table, stack, or player targets exist', () => {
    const game = buildGame();
    const graveKey = makeCardKey(2, ZoneName.GRAVE, 20);

    const withTable = computeOffBoardTargets(game, makeTargets({
      cardKeys: new Set([graveKey, makeCardKey(1, ZoneName.TABLE, 101)]),
    }), 2);
    expect(withTable.totalCount).toBe(1);
    expect(withTable.hasOnBoardTargets).toBe(true);
    expect(withTable.autoOpen).toBe(false);

    const withUnknownStack = computeOffBoardTargets(game, makeTargets({
      cardKeys: new Set([graveKey]),
      unknownCardKeys: new Set([makeCardKey(1, ZoneName.STACK, 999)]),
    }), 2);
    expect(withUnknownStack.hasOnBoardTargets).toBe(true);
    expect(withUnknownStack.autoOpen).toBe(false);

    const withPlayer = computeOffBoardTargets(game, makeTargets({
      cardKeys: new Set([graveKey]),
      playerKeys: new Set([makePlayerKey(1)]),
    }), 2);
    expect(withPlayer.hasOnBoardTargets).toBe(true);
    expect(withPlayer.autoOpen).toBe(false);
  });

  it('prefers legal status when a card key appears in both legal and unknown sets', () => {
    const game = buildGame();
    const key = makeCardKey(2, ZoneName.GRAVE, 20);
    const result = computeOffBoardTargets(game, makeTargets({
      cardKeys: new Set([key]),
      unknownCardKeys: new Set([key]),
    }), 2);
    expect(result.totalCount).toBe(1);
    expect(result.groups[0].cards[0].isUnknown).toBe(false);
  });

  it('skips off-board keys not present in game zone state', () => {
    const game = buildGame();
    const result = computeOffBoardTargets(game, makeTargets({
      cardKeys: new Set([makeCardKey(2, ZoneName.GRAVE, 9999)]),
    }), 2);
    expect(result.totalCount).toBe(0);
    expect(result.groups).toEqual([]);
    expect(result.autoOpen).toBe(false);
  });
});
