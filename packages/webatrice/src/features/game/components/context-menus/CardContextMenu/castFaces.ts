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

/** Server rules capability bit 1: it honors Command_MoveCard active_face. */
export function supportsActiveFace(rulesCapabilities: bigint | undefined): boolean {
  return ((rulesCapabilities ?? 0n) >> 1n) & 1n ? true : false;
}

interface FaceMove {
  startZone?: string;
  targetZone?: string;
  cardsToMove?: { card?: readonly { cardId?: number; faceDown?: boolean }[] };
}

/** The card id of a face-up hand card moved to the stack or battlefield, the one move that offers a face choice. */
export function faceChoiceCardId(params: FaceMove, handZone: string, playZones: readonly string[]): number | undefined {
  const cards = params.cardsToMove?.card ?? [];
  if (
    params.startZone !== handZone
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
