import type { SeatCardMeta } from '../../PlayerBoard/useSeatCardMetadata';
import { stripReminderAndQuotedText } from '../../SeatCard/manaIndicators';

/** A cost: mana or tap symbols, a loyalty change, or the usual non-mana cost verbs. */
const COST_PART = new RegExp(
  [
    '\\{[^}]+\\}',
    '^\\s*[+\\u2212\\u2013-]?\\d+\\s*$',
    '^\\s*[+\\u2212\\u2013-]\\s*X\\s*$',
    '\\b(?:sacrifice|discard|pay|remove|exile|return|tap|untap|put|reveal|mill|exert|blight)\\b',
  ].join('|'),
  'i',
);
/** Keyword abilities the server activates from the battlefield, written without a colon. */
const COSTED_KEYWORD = /^\s*(?:equip|fortify|reconfigure|crew|saddle|station|outlast|level up|boast)\b/i;

/** Costed keywords whose cost taps the card itself (outlast is "{cost}, {T}"). */
const TAP_KEYWORD = /^\s*outlast\b/i;

/** Whether one line of rules text is a non-mana activated ability (`cost: effect`, or a costed keyword). */
function lineIsActivatedAbility(line: string): boolean {
  if (COSTED_KEYWORD.test(line)) {
    return true;
  }
  const colon = line.indexOf(':');
  if (colon <= 0) {
    return false;
  }
  if (!COST_PART.test(line.slice(0, colon))) {
    return false;
  }
  // "{T}: Add {G}." and Bloom Tender's "{T}: For each color among ..., add ..." are mana abilities; those stay on the arc.
  return !/^\s*(?:for each [^.,]*,\s*)?add\b/i.test(line.slice(colon + 1));
}

/**
 * Cheap, synchronous guess from the card's oracle text (already on the client) at whether a permanent might have a
 * non-mana activated ability, so the abilities pop-out is only offered where the server's list is worth asking for.
 * A card with no text (a vanilla creature, a basic land, a token the card database does not know) is never a
 * candidate. Every face of a multi-face card counts, since the showing face is not always the one the text is under.
 */
export function mayHaveActivatedAbility(meta: SeatCardMeta | undefined): boolean {
  return someLine(meta, lineIsActivatedAbility);
}

/**
 * The same guess for an ability that taps the permanent itself (`{T}` in its cost): the only kind that makes "tap this
 * card" a choice. Equipment or a "{2}: ..." permanent has none, so tapping it asks nothing.
 */
export function mayHaveTapAbility(meta: SeatCardMeta | undefined): boolean {
  return someLine(meta, (line) => lineIsActivatedAbility(line)
    && (TAP_KEYWORD.test(line) || /\{T\}/i.test(line.slice(0, Math.max(line.indexOf(':'), 0)))));
}

function someLine(meta: SeatCardMeta | undefined, test: (line: string) => boolean): boolean {
  if (!meta) {
    return false;
  }
  const texts = [meta.text, ...(meta.faces?.map((face) => face.text) ?? [])];
  return texts.some((text) => !!text && stripReminderAndQuotedText(text).split('\n').some(test));
}
