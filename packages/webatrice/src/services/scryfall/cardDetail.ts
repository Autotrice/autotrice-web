import { cleanScryfallName, fetchCardById, fetchNamedCard, isScryfallId } from './client';

export interface ScryfallImageUris {
  small?: string;
  normal?: string;
  large?: string;
  png?: string;
}

export interface ScryfallDetail {
  id: string;
  name: string;
  layout?: string;
  mana_cost?: string;
  cmc?: number;
  type_line?: string;
  oracle_text?: string;
  flavor_text?: string;
  power?: string;
  toughness?: string;
  loyalty?: string;
  set?: string;
  collector_number?: string;
  image_uris?: ScryfallImageUris;
  card_faces?: Array<ScryfallDetailFace>;
  all_parts?: Array<{
    id?: string;
    name?: string;
    component?: string;
  }>;
}

export interface ScryfallDetailFace {
  name?: string;
  type_line?: string;
  oracle_text?: string;
  flavor_text?: string;
  mana_cost?: string;
  cmc?: number;
  power?: string;
  toughness?: string;
  loyalty?: string;
  image_uris?: ScryfallImageUris;
}

export interface DetailTarget {
  name: string;
  scryfallId?: string;
}

export function detailTargetKey(target: DetailTarget): string {
  return target.scryfallId ?? `name:${target.name}`;
}

// Hovering a board asks for the same few dozen cards over and over; each repeat used to be a
// Scryfall API request, and bursts of them ran into Scryfall's rate limit. Found cards are kept
// for the session (least recently used dropped first); misses and failures are asked again.
const DETAIL_MEMO_LIMIT = 1000;
const detailMemo = new Map<string, ScryfallDetail>();

function memoKey(scryfallId: string | undefined, name: string): string {
  return scryfallId && isScryfallId(scryfallId) ? `id:${scryfallId}` : `name:${cleanScryfallName(name).trim().toLowerCase()}`;
}

function recallDetail(key: string): ScryfallDetail | undefined {
  const hit = detailMemo.get(key);
  if (hit) {
    detailMemo.delete(key);
    detailMemo.set(key, hit);
  }
  return hit;
}

function rememberDetail(key: string, detail: ScryfallDetail) {
  detailMemo.delete(key);
  detailMemo.set(key, detail);
  while (detailMemo.size > DETAIL_MEMO_LIMIT) {
    detailMemo.delete(detailMemo.keys().next().value as string);
  }
}

export function clearScryfallDetailMemo(): void {
  detailMemo.clear();
}

export async function fetchScryfallDetail(
  scryfallId: string | undefined,
  name: string,
  signal?: AbortSignal,
): Promise<ScryfallDetail | null> {
  const key = memoKey(scryfallId, name);
  const hit = recallDetail(key);
  if (hit) {
    return hit;
  }
  // ART-PACKS: an art pack's printing id is unknown to Scryfall; the card's text comes by name.
  const detail = await (scryfallId && isScryfallId(scryfallId) ? fetchCardById(scryfallId, signal) : fetchNamedCard(name, signal));
  if (detail) {
    rememberDetail(key, detail);
  }
  return detail;
}

export function selectCardFace<F extends Pick<ScryfallDetailFace, 'name'>>(
  detail: { id?: string; name?: string; card_faces?: readonly F[] } | null | undefined,
  activeName: string,
): F | undefined {
  const faces = detail?.card_faces;
  if (!faces || faces.length === 0) {
    return undefined;
  }
  const stripToken = (s: string) => cleanScryfallName(s).trim();
  const active = activeName.toLowerCase();
  const activeStripped = stripToken(activeName).toLowerCase();
  return (
    faces.find((f) => f.name?.toLowerCase() === active)
    ?? faces.find((f) => f.name && stripToken(f.name).toLowerCase() === activeStripped)
    ?? faces.find((f) => f.name && active.includes(f.name.toLowerCase()))
    ?? faces.find((f) => f.name?.toLowerCase().includes(active))
    ?? faces[0]
  );
}

const FLIPPABLE_LAYOUTS = new Set([
  'transform',
  'modal_dfc',
  'reversible_card',
  'double_faced_token',
  'art_series',
  'flip',
]);

export function isFlippableDetail(
  detail: { layout?: string; card_faces?: readonly Pick<ScryfallDetailFace, 'name' | 'image_uris'>[] } | null | undefined,
): boolean {
  const faces = detail?.card_faces;
  if (!faces || faces.length < 2) {
    return false;
  }
  if (detail.layout && FLIPPABLE_LAYOUTS.has(detail.layout)) {
    return true;
  }
  return faces.filter((f) => Boolean(f.image_uris)).length >= 2;
}

export function selectCardFaceForDisplay<F extends Pick<ScryfallDetailFace, 'name'>>(
  detail: { id?: string; name?: string; card_faces?: readonly F[] } | null | undefined,
  activeName: string,
  flipped: boolean,
): F | undefined {
  const faces = detail?.card_faces;
  if (!faces || faces.length === 0) {
    return undefined;
  }
  const base = selectCardFace(detail, activeName);
  const baseIndex = base ? Math.max(0, faces.indexOf(base)) : 0;
  if (!flipped || faces.length < 2) {
    return faces[baseIndex];
  }
  return faces[(baseIndex + 1) % faces.length];
}

export function otherCardFace<F>(
  detail: { card_faces?: readonly F[] } | null | undefined,
  currentFace: F | undefined,
): F | undefined {
  const faces = detail?.card_faces;
  if (!faces || faces.length < 2) {
    return undefined;
  }
  const index = currentFace ? faces.indexOf(currentFace) : 0;
  return faces[((index < 0 ? 0 : index) + 1) % faces.length];
}

export function faceImageUrl(
  face: Pick<ScryfallDetailFace, 'image_uris'> | undefined,
  preferred: 'png' | 'large' | 'normal' = 'normal',
): string | undefined {
  const uris = face?.image_uris;
  if (!uris) {
    return undefined;
  }
  if (preferred === 'png') {
    return uris.png ?? uris.large ?? uris.normal ?? uris.small;
  }
  if (preferred === 'large') {
    return uris.large ?? uris.normal ?? uris.png ?? uris.small;
  }
  return uris.normal ?? uris.large ?? uris.png ?? uris.small;
}
