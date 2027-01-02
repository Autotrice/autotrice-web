/**
 * True when a RESOLVE_REFUSED notice is about moving a card, not about resolving a spell: a refused plot, foretell or
 * companion, one whose cost is left to pay by hand, or a plain move that could have been one. The server names the
 * action first in its reason. Used as a fallback when `Event_GameLogNotice.move_notice` is absent (pre-#4876
 * replays and older servers).
 */
export function isMoveNoticeReason(reason: string): boolean {
  return /^(?:plot|plotted|foretell|foretold|companion|manual move)\b/.test(reason);
}
