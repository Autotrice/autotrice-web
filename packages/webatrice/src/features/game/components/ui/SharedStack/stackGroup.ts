import type { StackSummaryItem } from '../../TurnBar/stackSummary';

/** Default "Resolve N" batch size offered for a group of `members`. */
export const DEFAULT_BATCH = 5;

/** Members a grouped trigger offer stands for, or 1 when the item is not a group. */
export function groupMemberCount(card: StackSummaryItem['card']): number {
  return card.offerCount != null && card.offerCount > 1 ? card.offerCount : 1;
}

export function isGroupedOffer(card: StackSummaryItem['card']): boolean {
  return groupMemberCount(card) > 1;
}

/**
 * Maps a typed "Resolve N" value onto Command_ResolveCard.count. Anything unusable falls back to one member;
 * a value covering the whole group is sent as N (not 0) so it can never over-resolve if members were added.
 */
export function clampBatch(raw: number, members: number): number {
  if (!Number.isFinite(raw)) {
    return 1;
  }
  return Math.min(Math.max(Math.trunc(raw), 1), Math.max(members, 1));
}

/** The count to send for "Resolve all": 0 means every member. */
export const RESOLVE_ALL_COUNT = 0;

/** Text of a grouped offer without the trailing " x30" multiplier the server appends, for the expanded view. */
export function groupDescription(annotation: string | undefined): string {
  return (annotation ?? '').replace(/^Trigger:\s*/i, '').replace(/\s*x\d+\s*$/i, '').trim();
}
