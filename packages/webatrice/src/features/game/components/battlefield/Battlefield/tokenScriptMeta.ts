import type { SeatCardMeta } from '../../ui/PlayerBoard/useSeatCardMetadata';

export interface ScriptTokenFields {
  name: string;
  tokenScript?: string;
  types?: string;
  pt?: string;
  color?: string;
  annotation?: string;
  faceDown?: boolean;
}

const WIRE_COLORS = new Set(['W', 'U', 'B', 'R', 'G']);

/**
 * What the server says a token made from a script is, as card metadata: the type line from `types`,
 * the rules text from `annotation`, P/T and colours from the wire. Name lookups are never consulted,
 * because one name can cover tokens with different types and text. Undefined for any other card
 * (and for a face-down one), which resolves by name as before.
 */
export function scriptTokenMeta(card: ScriptTokenFields): SeatCardMeta | undefined {
  if (!card.tokenScript || card.faceDown) {
    return undefined;
  }
  const colors = (card.color ?? '').toUpperCase().split('').filter((c) => WIRE_COLORS.has(c));
  return {
    typeLine: card.types ?? '',
    ...(card.pt ? { pt: card.pt } : {}),
    ...(card.annotation ? { text: card.annotation } : {}),
    colors,
  };
}

export function cardMetaFor<M extends SeatCardMeta>(
  card: ScriptTokenFields,
  byName: ReadonlyMap<string, M>,
): SeatCardMeta | undefined {
  return scriptTokenMeta(card) ?? byName.get(card.name);
}
