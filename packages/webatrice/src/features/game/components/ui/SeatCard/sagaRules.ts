import type { SeatCardMeta } from '../PlayerBoard/useSeatCardMetadata';

/** Cockatrice card counter slot A (id 0) is the standard default counter used for Saga lore counters. */
export const LORE_COUNTER_ID = 0;

const ROMAN_TO_NUM: Readonly<Record<string, number>> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
};

const NUM_TO_ROMAN: readonly string[] = ['', 'I', 'II', 'III', 'IV', 'V', 'VI'];

export function toRomanNumeral(n: number): string {
  return NUM_TO_ROMAN[n] ?? String(n);
}

export interface SagaChapterEntry {
  chapter: number;
  roman: string;
  text: string;
}

export interface SagaTransformTarget {
  name: string;
  pt: string;
  color: string;
  text?: string;
}

export interface SagaInfo {
  finalChapter: number;
  chapters: readonly SagaChapterEntry[];
  /** The oracle text has Read ahead: the controller picks the starting chapter by hand. */
  hasReadAhead: boolean;
  transformTarget?: SagaTransformTarget;
}

export interface SagaBadgeState {
  currentLore: number;
  finalChapter: number;
}

export interface SagaBoardCardLike {
  id?: string;
  name: string;
  faceDown?: boolean;
  counters?: readonly { id: number; value: number; counterType?: string }[];
}

function activeFaceOf(cardName: string, meta: SeatCardMeta | undefined) {
  if (!meta) {
    return null;
  }
  if (meta.faces && meta.faces.length > 0) {
    const lower = cardName.toLowerCase();
    const matched = meta.faces.find((f) => f.name.toLowerCase() === lower);
    if (matched) {
      return {
        typeLine: matched.typeLine ?? meta.typeLine,
        text: matched.text ?? meta.text ?? '',
        faceIndex: meta.faces.indexOf(matched),
      };
    }
    const front = meta.faces[0];
    return {
      typeLine: front.typeLine ?? meta.typeLine,
      text: front.text ?? meta.text ?? '',
      faceIndex: 0,
    };
  }
  return {
    typeLine: meta.typeLine,
    text: meta.text ?? '',
    faceIndex: -1,
  };
}

/** The server's canonical id for the named `lore` counter (CTR-S1). */
export const NAMED_LORE_COUNTER_ID = 103;

export function loreCounterValue(card: Pick<SagaBoardCardLike, 'counters'>): number {
  // The server adds lore as the named counter (id 103); manual play uses slot A (id 0).
  const named = card.counters?.find((c) => c.counterType === 'lore' || c.id === NAMED_LORE_COUNTER_ID);
  return (named ?? card.counters?.find((c) => c.id === LORE_COUNTER_ID))?.value ?? 0;
}

/**
 * Parse chapter lines (e.g. `I — ...`, `I, II — ...`, `IV — ...`) from a Saga's oracle text.
 */
export function parseSagaChapters(text: string): SagaChapterEntry[] {
  const byChapter = new Map<number, string>();
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    const match = /^([IVX]+(?:\s*,\s*[IVX]+)*)\s*[—–-]\s*(.+)$/i.exec(line);
    if (!match) {
      continue;
    }
    const numerals = match[1].split(',').map((s) => s.trim().toUpperCase());
    const body = match[2].trim();
    for (const numeral of numerals) {
      const num = ROMAN_TO_NUM[numeral];
      if (num != null) {
        byChapter.set(num, body);
      }
    }
  }
  return Array.from(byChapter.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([chapter, body]) => ({
      chapter,
      roman: toRomanNumeral(chapter),
      text: body,
    }));
}

/** Resolve a Saga's chapter list and final chapter from its oracle text. */
export function resolveSagaInfo(
  card: Pick<SagaBoardCardLike, 'name' | 'faceDown'>,
  meta: SeatCardMeta | undefined,
): SagaInfo | null {
  if (card.faceDown) {
    return null;
  }
  const face = activeFaceOf(card.name, meta);
  if (!face || !/\bSaga\b/i.test(face.typeLine)) {
    return null;
  }

  const chapters = parseSagaChapters(face.text);
  const finalChapter = chapters.length > 0 ? chapters[chapters.length - 1].chapter : 3;

  let transformTarget: SagaTransformTarget | undefined;
  if (meta?.layout === 'transform' && meta.faces && meta.faces.length >= 2) {
    const other = meta.faces[face.faceIndex === 1 ? 0 : 1];
    if (other && other.name) {
      const pt = other.power != null && other.toughness != null ? `${other.power}/${other.toughness}` : '';
      const color = other.colors && other.colors.length > 0
        ? (other.colors.length > 1 ? 'm' : other.colors[0].toLowerCase())
        : '';
      transformTarget = { name: other.name, pt, color, text: other.text };
    }
  }

  return {
    finalChapter,
    chapters,
    hasReadAhead: /\bread ahead\b/i.test(face.text),
    ...(transformTarget ? { transformTarget } : {}),
  };
}

export function sagaBadgesEqual(
  a: SagaBadgeState | null | undefined,
  b: SagaBadgeState | null | undefined,
): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return a.currentLore === b.currentLore && a.finalChapter === b.finalChapter;
}

export function resolveSagaBadge(
  card: SagaBoardCardLike,
  meta: SeatCardMeta | undefined,
): SagaBadgeState | null {
  const info = resolveSagaInfo(card, meta);
  if (!info) {
    return null;
  }
  return {
    currentLore: loreCounterValue(card),
    finalChapter: info.finalChapter,
  };
}
