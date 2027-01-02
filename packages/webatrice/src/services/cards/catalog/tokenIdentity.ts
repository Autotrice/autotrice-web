import { fetchTokenPrintings, isTokenName, tokenPrintingsNamed } from '../../scryfall/client';
import { peekNameImageId, rememberNameImage } from '../../scryfall/nameImages';
import type { ScryfallCard } from '../../scryfall/types';

/**
 * What the server says a token is. A token the server makes from a
 * Forge token script (Token effect) arrives with a name such as
 * "Human Token", its P/T, colour letter and an annotation holding its
 * keywords and rules text, but no provider id. Its art has to be found
 * by matching those characteristics: looking it up by name alone picks
 * whichever printing Scryfall or the card database returns first (a
 * "Treasure" name lookup returns the double-faced Dinosaur // Treasure
 * token, and a name can cover tokens with different abilities).
 */
export interface TokenIdentity {
  name: string;
  pt?: string;
  /** Server colour: w/u/b/r/g, several letters, `m` for multicoloured, empty for colourless. */
  color?: string;
  annotation?: string;
  /** Type line from the server ("Creature Shapeshifter"), when it sent one. */
  types?: string;
}

export function tokenIdentityKey(token: TokenIdentity): string {
  return JSON.stringify([
    token.name.trim().toLowerCase(), token.pt ?? '', (token.color ?? '').toLowerCase(), token.annotation ?? '',
    token.types ?? '',
  ]);
}

/** Rules text reduced to letters and digits, reminder text removed, for a loose comparison. */
function normalizeText(text: string | undefined): string {
  return (text ?? '')
    .replace(/\([^)]*\)/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function colorsMatch(serverColor: string | undefined, colors: readonly string[] | undefined): boolean {
  const have = new Set((colors ?? []).map((c) => c.toLowerCase()));
  const wire = (serverColor ?? '').trim().toLowerCase();
  if (!wire) {
    return have.size === 0;
  }
  if (wire === 'm') {
    return have.size >= 2;
  }
  const want = new Set(wire.replace(/[^wubrg]/g, '').split('').filter(Boolean));
  if (want.size === 0) {
    return true; // a colour the client cannot read: don't reject on it
  }
  return want.size === have.size && [...want].every((c) => have.has(c));
}

function typeWords(typeLine: string | undefined): string {
  const words = (typeLine ?? '').toLowerCase().split(/[^\p{L}'-]+/u).filter((w) => w && w !== 'token' && w !== '-');
  return [...new Set(words)].sort().join(' ');
}

function ptMatches(token: TokenIdentity, card: ScryfallCard): boolean {
  const printedPT = card.power != null && card.toughness != null ? `${card.power}/${card.toughness}` : '';
  return (token.pt ?? '').trim() === printedPT;
}

function textMatches(token: TokenIdentity, card: ScryfallCard): boolean {
  const printed = normalizeText(card.oracle_text);
  const annotation = normalizeText(token.annotation);
  return !printed || !annotation ? printed === annotation : annotation.includes(printed);
}

/**
 * True when a Scryfall token printing has the identity the server sent:
 * same name, a single face, P/T, colours, and rules text (a printing
 * with abilities the token lacks, or lacking ones it has, is another
 * token).
 */
export function tokenPrintingMatches(token: TokenIdentity, card: ScryfallCard): boolean {
  return !card.card_faces?.length
    && tokenPrintingsNamed([card], token.name).length > 0
    && ptMatches(token, card)
    && colorsMatch(token.color, card.colors)
    && textMatches(token, card);
}

/**
 * How much of the token a printing shows. Types and colours are what the picture shows; P/T counts least,
 * because counters and effects change it (a token first seen after a reconnect has its current P/T).
 */
function likeness(token: TokenIdentity, card: ScryfallCard): number {
  return (token.types && typeWords(token.types) === typeWords(card.type_line) ? 8 : 0)
    + (colorsMatch(token.color, card.colors) ? 4 : 0)
    + (textMatches(token, card) ? 2 : 0)
    + (ptMatches(token, card) ? 1 : 0);
}

/**
 * The token printing of that name most like `token`, the newest of equals; undefined when no token
 * has the name.
 */
export function pickTokenPrinting(token: TokenIdentity, printings: readonly ScryfallCard[]): ScryfallCard | undefined {
  let best: ScryfallCard | undefined;
  let bestLikeness = -1;
  for (const card of tokenPrintingsNamed(printings, token.name)) {
    const score = likeness(token, card);
    if (score > bestLikeness) {
      best = card;
      bestLikeness = score;
    }
  }
  return best;
}

const resolved = new Map<string, Promise<string | null>>();

/**
 * Scryfall id of the token printing most like `token`, or null when no
 * token has its name (or Scryfall is unreachable): the caller then draws
 * a plain generated token rather than a real card's art. Memoised per
 * identity for the session.
 */
export function resolveTokenArt(token: TokenIdentity): Promise<string | null> {
  const key = tokenIdentityKey(token);
  let pending = resolved.get(key);
  if (!pending) {
    pending = fetchTokenPrintings(token.name)
      .then((printings) => {
        const id = pickTokenPrinting(token, printings)?.id ?? null;
        // Places that only know the name (a flight, a prompt) show a token that is in the game.
        if (id && isTokenName(token.name) && !peekNameImageId(token.name)) {
          rememberNameImage(token.name, id);
        }
        return id;
      })
      .catch(() => {
        resolved.delete(key); // a failed fetch (rate limit, offline) may succeed later
        return null;
      });
    resolved.set(key, pending);
  }
  return pending;
}

/** Test hook: forget memoised resolutions. */
export function resetTokenArtCache(): void {
  resolved.clear();
}
