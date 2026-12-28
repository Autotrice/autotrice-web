import { useMemo } from 'react';
import { games, type Enriched } from '@autotrice/data';
import { ZoneName } from '@autotrice/sockatrice';
import { useAppSelector } from '@app/store';

import { makeCardKey, parseCardKey } from '../utils/CardRegistry/CardRegistryContext';
import type { ValidTargets } from './useValidTargets';

export type OffBoardZone = typeof ZoneName.GRAVE | typeof ZoneName.EXILE;

export interface OffBoardTargetCard {
  cardId: number;
  playerId: number;
  zone: OffBoardZone;
  cardKey: string;
  name: string;
  scryfallId: string;
  isUnknown: boolean;
}

export interface OffBoardTargetGroup {
  playerId: number;
  playerName: string;
  isLocal: boolean;
  zone: OffBoardZone;
  cards: OffBoardTargetCard[];
}

export interface OffBoardTargetsResult {
  groups: readonly OffBoardTargetGroup[];
  totalCount: number;
  hasOnBoardTargets: boolean;
  autoOpen: boolean;
  countByPlayerZone: ReadonlyMap<string, number>;
}

const EMPTY_COUNT_MAP: ReadonlyMap<string, number> = new Map();

export const EMPTY_OFF_BOARD_TARGETS: OffBoardTargetsResult = {
  groups: [],
  totalCount: 0,
  hasOnBoardTargets: false,
  autoOpen: false,
  countByPlayerZone: EMPTY_COUNT_MAP,
};

export function playerZoneKey(playerId: number, zone: string): string {
  return `${playerId}:${zone}`;
}

function isOffBoardZone(zone: string): zone is OffBoardZone {
  return zone === ZoneName.GRAVE || zone === ZoneName.EXILE;
}

function isOnBoardZone(zone: string): boolean {
  return zone === ZoneName.TABLE || zone === ZoneName.STACK;
}

function orderedPlayerIds(
  game: Enriched.GameEntry,
  presentPlayerIds: ReadonlySet<number>,
  localPlayerId: number | undefined,
): number[] {
  const seen = new Set<number>();
  const ordered: number[] = [];

  if (localPlayerId != null && presentPlayerIds.has(localPlayerId)) {
    ordered.push(localPlayerId);
    seen.add(localPlayerId);
  }

  for (const id of game.seatOrder ?? []) {
    if (presentPlayerIds.has(id) && !seen.has(id)) {
      ordered.push(id);
      seen.add(id);
    }
  }

  const remaining = Array.from(presentPlayerIds)
    .filter((id) => !seen.has(id))
    .sort((a, b) => a - b);
  ordered.push(...remaining);
  return ordered;
}

function zoneOrderIndexMap(zone: Enriched.ZoneEntry): Map<number, number> {
  const indexById = new Map<number, number>();
  zone.order.forEach((id, idx) => indexById.set(id, idx));
  return indexById;
}

/**
 * Pure computation of off-board (Graveyard / Exile) target groups and pile counts
 * from the active game snapshot and a server ValidTargets response.
 */
export function computeOffBoardTargets(
  game: Enriched.GameEntry | undefined,
  targets: ValidTargets | null,
  localPlayerId: number | undefined,
): OffBoardTargetsResult {
  if (!targets) {
    return EMPTY_OFF_BOARD_TARGETS;
  }

  let hasOnBoardTargets = targets.playerKeys.size > 0;
  const collected = new Map<string, { playerId: number; zone: OffBoardZone; cardId: number; isUnknown: boolean }>();

  const scanKeys = (keys: ReadonlySet<string>, isUnknown: boolean) => {
    for (const rawKey of keys) {
      const parsed = parseCardKey(rawKey);
      if (!parsed) {
        continue;
      }
      if (isOnBoardZone(parsed.zone)) {
        hasOnBoardTargets = true;
        continue;
      }
      if (!isOffBoardZone(parsed.zone)) {
        continue;
      }
      const key = makeCardKey(parsed.playerId, parsed.zone, parsed.cardId);
      if (!collected.has(key)) {
        collected.set(key, {
          playerId: parsed.playerId,
          zone: parsed.zone,
          cardId: parsed.cardId,
          isUnknown,
        });
      }
    }
  };

  // Scan legal targets before unknown targets so legal wins on any duplicate key.
  scanKeys(targets.cardKeys, false);
  scanKeys(targets.unknownCardKeys, true);

  if (!game || collected.size === 0) {
    return {
      groups: [],
      totalCount: 0,
      hasOnBoardTargets,
      autoOpen: false,
      countByPlayerZone: EMPTY_COUNT_MAP,
    };
  }

  const buckets = new Map<string, OffBoardTargetCard[]>();
  const presentPlayers = new Set<number>();
  const countByPlayerZone = new Map<string, number>();
  let totalCount = 0;

  for (const [cardKey, entry] of collected) {
    const player = game.players[entry.playerId];
    const zoneEntry = player?.zones[entry.zone];
    const card = zoneEntry?.byId[entry.cardId];
    if (!player || !zoneEntry || !card) {
      continue;
    }
    const pzKey = playerZoneKey(entry.playerId, entry.zone);
    let bucket = buckets.get(pzKey);
    if (!bucket) {
      bucket = [];
      buckets.set(pzKey, bucket);
    }
    bucket.push({
      cardId: entry.cardId,
      playerId: entry.playerId,
      zone: entry.zone,
      cardKey,
      name: card.name ?? '',
      scryfallId: card.providerId ?? '',
      isUnknown: entry.isUnknown,
    });
    presentPlayers.add(entry.playerId);
    countByPlayerZone.set(pzKey, (countByPlayerZone.get(pzKey) ?? 0) + 1);
    totalCount += 1;
  }

  if (totalCount === 0) {
    return {
      groups: [],
      totalCount: 0,
      hasOnBoardTargets,
      autoOpen: false,
      countByPlayerZone: EMPTY_COUNT_MAP,
    };
  }

  const groups: OffBoardTargetGroup[] = [];
  const zones: readonly OffBoardZone[] = [ZoneName.GRAVE, ZoneName.EXILE];
  for (const playerId of orderedPlayerIds(game, presentPlayers, localPlayerId)) {
    const player = game.players[playerId];
    const playerName = player?.properties.userInfo?.name || `P${playerId}`;
    const isLocal = localPlayerId != null && playerId === localPlayerId;
    for (const zone of zones) {
      const pzKey = playerZoneKey(playerId, zone);
      const cards = buckets.get(pzKey);
      if (!cards || cards.length === 0) {
        continue;
      }
      const zoneEntry = player?.zones[zone];
      if (zoneEntry) {
        const orderIndex = zoneOrderIndexMap(zoneEntry);
        cards.sort((a, b) => {
          const idxA = orderIndex.get(a.cardId);
          const idxB = orderIndex.get(b.cardId);
          if (idxA != null && idxB != null) {
            return idxA - idxB;
          }
          if (idxA != null) {
            return -1;
          }
          if (idxB != null) {
            return 1;
          }
          return a.cardId - b.cardId;
        });
      }
      groups.push({ playerId, playerName, isLocal, zone, cards });
    }
  }

  return {
    groups,
    totalCount,
    hasOnBoardTargets,
    autoOpen: totalCount > 0 && !hasOnBoardTargets,
    countByPlayerZone,
  };
}

/**
 * Collects legal and unknown targets located in Graveyard or Exile for the active game,
 * grouped by (player, zone) with the local player first and opponents in seat order.
 */
export function useOffBoardTargets(
  gameId: number | undefined,
  targets: ValidTargets | null,
  localPlayerId: number | undefined,
): OffBoardTargetsResult {
  const game = useAppSelector((state) => (gameId != null ? games.Selectors.getGame(state, gameId) : undefined));
  return useMemo(() => computeOffBoardTargets(game, targets, localPlayerId), [game, targets, localPlayerId]);
}
