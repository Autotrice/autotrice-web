import type { StackSummaryItem } from '../../TurnBar/stackSummary';

/** A server-offered trigger: a stack object that is destroyed when it leaves the stack. */
export function isTriggerOfferCard(card: { destroyOnZoneChange?: boolean; annotation?: string }): boolean {
  return Boolean(card.destroyOnZoneChange && /^Trigger:/i.test(card.annotation ?? ''));
}

export interface TriggerRow {
  item: StackSummaryItem;
  cardId: number;
  cardName: string;
  /** Chapter numeral when the trigger is a Saga chapter ("III", "2"), else undefined. */
  chapter?: string;
  /** The ability text after the "Trigger:" prefix. */
  text: string;
  /** The server refused to resolve it, or marked it manual/unsupported: the player handles it by hand. */
  manual: boolean;
  reason?: string;
}

const CHAPTER_WORD = /\bchapter\s+([IVX]{1,5}|\d{1,2})\b/i;
const CHAPTER_LEAD = /^([IVX]{1,5})\s*(?:[—–:]|-)\s/;
const MANUAL_MARK = /\b(manual(?:ly)?|unsupported)\b/i;

export function parseTriggerAnnotation(annotation: string | undefined): { text: string; chapter?: string } {
  const text = (annotation ?? '').replace(/^Trigger:\s*/i, '').trim();
  const chapter = CHAPTER_WORD.exec(text)?.[1] ?? CHAPTER_LEAD.exec(text)?.[1];
  return { text, ...(chapter ? { chapter } : {}) };
}

/**
 * The local player's own trigger items on the stack, in stack order, for the any-order list. Generic: any
 * trigger offer qualifies, Saga chapters are only recognised by their numeral. Nothing card-specific.
 */
export function buildTriggerRows(
  items: readonly StackSummaryItem[],
  localPlayerId: number | undefined,
  isTrigger: (card: StackSummaryItem['card']) => boolean,
  refusals: Readonly<Record<string, { reason: string } | undefined>> | undefined,
): TriggerRow[] {
  if (localPlayerId == null) {
    return [];
  }
  return items
    .filter((i) => i.playerId === localPlayerId && isTrigger(i.card))
    .map((item) => {
      const { text, chapter } = parseTriggerAnnotation(item.card.annotation);
      const refusal = refusals?.[`${item.playerId}:${item.cardId}`];
      return {
        item,
        cardId: item.cardId,
        cardName: item.card.name,
        ...(chapter ? { chapter } : {}),
        text,
        manual: Boolean(refusal) || MANUAL_MARK.test(item.card.annotation ?? ''),
        ...(refusal?.reason ? { reason: refusal.reason } : {}),
      };
    });
}
