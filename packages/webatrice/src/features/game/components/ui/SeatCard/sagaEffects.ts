import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';
import { withBasicLandType } from './basicLandTypes';

function activeTypeLine(cardName: string, meta: SeatCardMeta | undefined): string {
  if (!meta) {
    return withBasicLandType(cardName, undefined);
  }
  if (meta.faces && meta.faces.length > 0) {
    const lower = cardName.toLowerCase();
    const matched = meta.faces.find((f) => f.name.toLowerCase() === lower);
    if (matched?.typeLine) {
      return matched.typeLine;
    }
  }
  return withBasicLandType(cardName, meta.typeLine);
}

export function isCreatureCard(
  card: { name: string; pt?: string; faceDown?: boolean },
  meta: SeatCardMeta | undefined,
): boolean {
  if (card.faceDown) {
    return !!card.pt;
  }
  const tl = activeTypeLine(card.name, meta);
  if (tl) {
    return /\bCreature\b/i.test(tl);
  }
  return !!card.pt;
}

export function isLandCard(cardName: string, meta: SeatCardMeta | undefined): boolean {
  return /\bLand\b/i.test(activeTypeLine(cardName, meta));
}
