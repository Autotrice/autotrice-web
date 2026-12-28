import { boardCardKey } from '../../../utils/boardCardKey';
import type { BattlefieldCardViewModel } from '../../ui/PlayerBoard/playerBoard.types';

export interface AttachmentLink {
  /** Names of the permanents attached to this card, sorted case-insensitively. */
  attachedNames: string[];
  /** Name of the permanent this card is attached to; undefined when its host is not on this battlefield. */
  attachedToName?: string;
}

// Case-insensitive but accent-aware, matching the deck lists' name ordering.
const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });

/**
 * Keyed by `boardCardKey`. Names the attachments around each card on one seat's battlefield display list: the permanents
 * attached to it, and for an attached card its host.
 *
 * The display list already holds this player's cards plus foreign cards attached to them, so a
 * card attached to another player (or another zone) is ignored. A child whose host left the
 * battlefield still reports itself, with no `attachedToName`.
 */
export function attachmentLinks(
  cards: readonly BattlefieldCardViewModel[],
  playerId: number,
): Map<string, AttachmentLink> {
  const byKey = new Map(cards.map((card) => [boardCardKey(card, playerId), card]));
  const attachedNamesByHost = new Map<string, string[]>();
  for (const card of cards) {
    if (card.attachTargetCardId == null || card.attachTargetPlayerId !== playerId) {
      continue;
    }
    const hostId = String(card.attachTargetCardId);
    attachedNamesByHost.set(hostId, [...(attachedNamesByHost.get(hostId) ?? []), card.name]);
  }

  const links = new Map<string, AttachmentLink>();
  for (const card of cards) {
    const key = boardCardKey(card, playerId);
    const attachedNames = [...(attachedNamesByHost.get(key) ?? [])].sort(byName);
    const attachedHere = card.attachTargetCardId != null && card.attachTargetPlayerId === playerId;
    if (attachedNames.length === 0 && !attachedHere) {
      continue;
    }
    const host = attachedHere ? byKey.get(String(card.attachTargetCardId)) : undefined;
    links.set(key, {
      attachedNames,
      ...(host ? { attachedToName: host.name } : {}),
    });
  }
  return links;
}
