import type { LookupCardFace } from '../../../../../services/cards/catalog/types';

/** Layouts whose faces can each be cast or played from hand. Transform cards only cast the front face. */
const CASTABLE_FACE_LAYOUTS = new Set(['modal_dfc', 'adventure', 'split', 'omen', 'prepare']);

export interface CastFaceMeta {
  layout?: string;
  faces?: readonly LookupCardFace[];
}

/** Names of the faces a player can choose between when casting, or [] for a one-face card. */
export function castableFaceNames(meta: CastFaceMeta | undefined): string[] {
  if (!meta?.layout || !CASTABLE_FACE_LAYOUTS.has(meta.layout)) {
    return [];
  }
  const names = (meta.faces ?? []).map((f) => f.name).filter((n) => !!n);
  return names.length >= 2 ? names : [];
}

/** The face to display for a card on the stack or battlefield: the server's active face, else the card's name. */
export function shownFaceName(card: { name: string; activeFace?: string; faceDown?: boolean }): string {
  return !card.faceDown && card.activeFace ? card.activeFace : card.name;
}

/** Printed P/T for @p activeFace when present in @p meta.faces (undefined for non-creature faces). */
export function faceBasePT(
  meta: { pt?: string; faces?: readonly LookupCardFace[] } | undefined,
  activeFace?: string,
): string | undefined {
  if (activeFace && meta?.faces && meta.faces.length > 0) {
    const lower = activeFace.toLowerCase();
    const matched = meta.faces.find((f) => f.name.toLowerCase() === lower);
    if (matched) {
      return matched.power != null && matched.toughness != null ? `${matched.power}/${matched.toughness}` : undefined;
    }
  }
  return meta?.pt;
}

/**
 * @p meta as the face the card was cast as: that face's type line, text and P/T, without the whole card's cards.xml
 * table row (a "Creature // Sorcery" card is filed under creatures). Without face records (cards.xml data only) the
 * halves of @p cardName and the type line stand in for them. Unchanged when the face is not known.
 */
export function metaForFace<T extends CastFaceMeta & { typeLine?: string; tableRow?: number | null; pt?: string; text?: string }>(
  meta: T | undefined,
  activeFace: string | undefined,
  cardName: string,
): T | undefined {
  if (!meta || !activeFace) {
    return meta;
  }
  const typeLines = (meta.typeLine ?? '').split('//');
  const faces: readonly LookupCardFace[] = meta.faces
    ?? cardName.split('//').map((name, i) => ({ name: name.trim(), typeLine: typeLines[i]?.trim() }));
  const lower = activeFace.trim().toLowerCase();
  const face = faces.find((f) => f.name.trim().toLowerCase() === lower);
  if (!face?.typeLine) {
    return meta;
  }
  const pt = meta.faces ? faceBasePT(meta, activeFace) : face === faces[0] ? meta.pt : undefined;
  return { ...meta, typeLine: face.typeLine, tableRow: undefined, text: face.text ?? meta.text, pt };
}

/** True when @p activeFace of the card is an instant or sorcery: cast onto the stack, never put onto the battlefield. */
export function isSpellFace(meta: CastFaceMeta & { typeLine?: string } | undefined, activeFace: string, cardName: string): boolean {
  const typeLine = metaForFace(meta, activeFace, cardName)?.typeLine ?? '';
  return !typeLine.includes('//') && /\b(?:Instant|Sorcery)\b/i.test(typeLine);
}

/** True for the spell half of an Adventure card, which is exiled instead of going to the graveyard when it resolves. */
export function isAdventureSpellFace(faceMeta: { typeLine?: string } | undefined): boolean {
  const typeLine = faceMeta?.typeLine ?? '';
  return !typeLine.includes('//') && /\bAdventure\b/i.test(typeLine);
}

/**
 * The faces a graveyard card can be cast as, or [] when there is nothing to choose. A land face is played, never
 * cast, so it is left out: the server reads a land face on the stack as the front face.
 */
export function graveCastFaceNames(meta: CastFaceMeta | undefined): string[] {
  const spells = castableFaceNames(meta).filter((name) => {
    const face = meta?.faces?.find((f) => f.name === name);
    return !/\bLand\b/i.test(face?.typeLine ?? '');
  });
  return spells.length >= 2 ? spells : [];
}

/** Server rules capability bit 1: it honors Command_MoveCard active_face. */
export function supportsActiveFace(rulesCapabilities: bigint | undefined): boolean {
  return ((rulesCapabilities ?? 0n) >> 1n) & 1n ? true : false;
}

interface FaceMove {
  startZone?: string;
  targetZone?: string;
  cardsToMove?: { card?: readonly { cardId?: number; faceDown?: boolean }[] };
}

/** The card id of the single face-up card moved from @p sourceZone to one of @p playZones: a move that offers a face choice. */
export function faceChoiceCardId(params: FaceMove, sourceZone: string, playZones: readonly string[]): number | undefined {
  const cards = params.cardsToMove?.card ?? [];
  if (
    params.startZone !== sourceZone
    || !params.targetZone
    || !playZones.includes(params.targetZone)
    || cards.length !== 1
    || cards[0].faceDown
  ) {
    return undefined;
  }
  return cards[0].cardId;
}

/** The same move with the chosen face set on its single card. */
export function withActiveFace<T extends FaceMove>(params: T, face: string): T {
  const [card] = params.cardsToMove?.card ?? [];
  return { ...params, cardsToMove: { ...params.cardsToMove, card: [{ ...card, activeFace: face }] } } as T;
}
