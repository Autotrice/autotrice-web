import { ZoneName } from '@autotrice/sockatrice';
import type { Enriched } from '@autotrice/data';
import type { ServerInfo_Card } from '@autotrice/sockatrice/generated';

import { stripDuplicateOwnerAnnotation } from '../ui/GameBoardCell/usePlayerSeatViewModel';

export interface StackSummaryItem {
  key: string;
  playerId: number;
  cardId: number;
  playerName: string | undefined;
  /** The opponent this trigger is about, who may resolve it too (server resolver_player_id). */
  resolverPlayerId?: number;
  /** Original owner's display name when the spell on the stack is owned by another player. */
  originalOwnerName?: string;
  card: {
    name: string;
    scryfallId: string;
    annotation?: string;
    faceDown?: boolean;
    destroyOnZoneChange?: boolean;
    activeFace?: string;
    abilityToken?: boolean;
    abilitySourceId?: number;
    /** Members a grouped trigger offer stands for (server offer_count); absent for a single trigger or a spell. */
    offerCount?: number;
  };
}

/** True for another player's trigger that the server lets this player resolve, because it is about them. */
export function mayResolveForController(
  ref: { playerId: number; resolverPlayerId?: number } | undefined,
  localPlayerId: number | undefined,
): boolean {
  return ref?.resolverPlayerId != null && ref.resolverPlayerId === localPlayerId && ref.playerId !== localPlayerId;
}

/** How many entries an item stands for: a grouped trigger offer counts as its member count. */
export function stackItemWeight(item: Pick<StackSummaryItem, 'card'>): number {
  const n = item.card.offerCount;
  return n != null && n > 1 ? n : 1;
}

/** Stack size as a player counts it: each group member is one entry. */
export function stackMemberCount(items: readonly Pick<StackSummaryItem, 'card'>[]): number {
  return items.reduce((sum, i) => sum + stackItemWeight(i), 0);
}

interface StackSeat {
  properties: { playerId: number; userInfo?: { name?: string } };
  zones: Record<string, {
    order: number[];
    byId: Record<number, ServerInfo_Card>;
    cardOwners?: Record<number, number>;
  } | undefined>;
}

export function summarizeStack(
  seats: readonly StackSeat[],
  stackOrder?: readonly Enriched.StackOrderRef[],
): StackSummaryItem[] {
  const seatNames = new Map<number, string>();
  for (const seat of seats) {
    if (seat.properties.userInfo?.name) {
      seatNames.set(seat.properties.playerId, seat.properties.userInfo.name);
    }
  }
  const byKey = new Map<string, StackSummaryItem>();
  const seatItems: StackSummaryItem[] = [];
  for (const seat of seats) {
    const playerId = seat.properties.playerId;
    const stack = seat.zones[ZoneName.STACK];
    if (!stack) {
      continue;
    }
    for (const id of stack.order) {
      const card = stack.byId[id];
      const key = `${playerId}:${id}`;
      const ownerId = stack.cardOwners?.[id];
      const originalOwnerName = ownerId != null && ownerId !== playerId
        ? (seatNames.get(ownerId) ?? `Player ${ownerId}`)
        : undefined;
      const item: StackSummaryItem = {
        key,
        playerId,
        cardId: id,
        playerName: seat.properties.userInfo?.name,
        ...(originalOwnerName ? { originalOwnerName } : {}),
        card: {
          name: card?.name ?? '',
          scryfallId: card?.providerId ?? '',
          annotation: stripDuplicateOwnerAnnotation(card?.annotation || undefined, originalOwnerName),
          ...(card?.faceDown ? { faceDown: true } : {}),
          ...(card?.destroyOnZoneChange ? { destroyOnZoneChange: true } : {}),
          ...(card?.activeFace && !card.faceDown ? { activeFace: card.activeFace } : {}),
          ...(card?.offerCount != null && card.offerCount > 1 ? { offerCount: card.offerCount } : {}),
          ...(card?.abilityToken
            ? { abilityToken: true, ...(card.abilitySourceId != null ? { abilitySourceId: card.abilitySourceId } : {}) }
            : {}),
        },
      };
      byKey.set(key, item);
      seatItems.push(item);
    }
  }
  if (!stackOrder?.length) {
    return seatItems;
  }
  const tracked: StackSummaryItem[] = [];
  const seen = new Set<string>();
  for (const ref of stackOrder) {
    const key = `${ref.playerId}:${ref.cardId}`;
    const item = byKey.get(key);
    if (item && !seen.has(key)) {
      seen.add(key);
      tracked.push(ref.resolverPlayerId != null ? { ...item, resolverPlayerId: ref.resolverPlayerId } : item);
    }
  }
  // Spells already on the stack before `stackOrder` began tracking (e.g. after a
  // resync/reconnect) predate anything pushed later via `pushStackOrder`, so they
  // belong underneath the tracked entries (bottom -> top LIFO order).
  const untracked = seatItems.filter((item) => !seen.has(item.key));
  return [...untracked, ...tracked];
}
