import type { StackSummaryItem } from '../../TurnBar/stackSummary';
import type { ResolveOffer } from '../GameBoardCell/sendResolveOnce';

/** Default "Resolve N" batch size offered for a group of `members`. */
export const DEFAULT_BATCH = 5;

/** Members a grouped trigger offer stands for, or 1 when the item is not a group. */
export function groupMemberCount(card: Partial<StackSummaryItem['card']>): number {
  return card.offerCount != null && card.offerCount > 1 ? card.offerCount : 1;
}

/**
 * What a Resolve says besides the card: how many triggers the player sees in the offer, so that a press that comes
 * after somebody else's does nothing, and `controllerId` when it is another player's trigger.
 */
export function resolveOffer(
  card: Pick<StackSummaryItem['card'], 'annotation' | 'offerCount'>,
  controllerId?: number,
): ResolveOffer {
  return {
    ...(controllerId != null ? { playerId: controllerId } : {}),
    ...(controllerId != null || /^Trigger:/i.test(card.annotation ?? '') ? { expectedOfferCount: groupMemberCount(card) } : {}),
  };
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
