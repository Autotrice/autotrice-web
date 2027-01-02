import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import allowlist from './cardNameAllowlist.json';

/**
 * Ratchet on card-name literals in the client rule sources (plan-wave5 section 8, DH-W1).
 *
 * Card-specific rules are moving to the server. Until they are gone, this spec stops the name
 * tables from growing and forces the allowlist to shrink when a rule is deleted.
 *
 * Detection: parse each rule source with the TypeScript compiler and collect every string literal
 * whose text is lowercase card-name shaped (letters, spaces, commas, apostrophes, hyphens; at least
 * two characters) and is not in NON_NAME_WORDS (engine vocabulary such as zone, action and type
 * words). Imports, type-level literals and JSX attributes are ignored. The collected set for each
 * file must equal that file's entry in cardNameAllowlist.json, in both directions:
 *  - a name not on the list fails (do not add card rules to the client; add them to the server);
 *  - a listed name that no longer appears fails (delete it from the list so the list shrinks).
 *
 * Only add to NON_NAME_WORDS for words that are not card names.
 *
 * A second check covers every source of the game feature and looks inside longer strings, such as a chat message
 * that names a card: two or more capitalized words in a row are taken for a name. Put UI text in the i18n files,
 * and take a card's name and effect from the card itself. Only add to NON_CARD_TITLES for titles that are not cards.
 */

const UI_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SOURCES = [
  'SeatCard/manaIndicators.ts',
  'SeatCard/legacyManaFallback.ts',
  'SeatCard/landStatics.ts',
  'SeatCard/landSearchRules.ts',
  'PlayerBoard/useLandSearch.ts',
];

const GAME_DIR = resolve(UI_DIR, '../..');

const NAME_SHAPE = /^[a-z][a-z ,'-]+$/;

const NON_NAME_WORDS = new Set([
  // zones, phases, actions and card types used as rule vocabulary
  'battlefield', 'hand', 'end', 'exile', 'creature', 'historic', 'number',
  'draw', 'mill', 'scry', 'announce', 'transform', 'annotate', 'proliferate',
  // mana indicator vocabulary
  'color', 'colored', 'colorless', 'snow', 'generic', 'hybrid', 'phyrexian', 'divider', 'choose', 'all', 'any',
  // basic land names and types, used as type words
  'plains', 'island', 'swamp', 'mountain', 'forest', 'wastes',
  // which lands a static applies to, and the kinds of bonus mana
  'each land', 'all lands', 'nonbasic lands', 'lands you control', 'each land and ally you control', 'enchanted land',
  'every', 'nonbasic', 'own', 'enchanted', 'fixed', 'chosen', 'one', 'two', 'three',
  // the generic counter word of a "Remove X counters" cost (storage lands)
  'counter',
]);

/** Capitalized words in a row, with the small words names use between them: "Throne of the Dead Three". */
const TITLE_SHAPE = /\b[A-Z][a-z'’-]+,?(?: (?:(?:of|the|and|for|to|in|from|with|a) )*[A-Z][a-z'’-]+,?)+/g;

const NON_CARD_TITLES = new Set([
  // a type line
  'Basic Land',
  // rooms of the Undercity dungeon
  'Secret Entrance', 'Lost Well', 'Throne of the Dead Three',
]);

/** The text of every string and template literal in a source, without imports, literal types and JSX attributes. */
function literals(path: string): string[] {
  const sf = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isLiteralTypeNode(node) || ts.isJsxAttribute(node)) {
      return;
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      found.push(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return found;
}

function nameLiterals(relPath: string): string[] {
  const names = literals(resolve(UI_DIR, relPath)).filter((text) => NAME_SHAPE.test(text) && !NON_NAME_WORDS.has(text));
  return [...new Set(names)].sort();
}

function titlesIn(text: string): string[] {
  return (text.match(TITLE_SHAPE) ?? []).filter((title) => !NON_CARD_TITLES.has(title));
}

const gameSources = readdirSync(GAME_DIR, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.tsx?$/.test(file) && !/\.spec\.|test/i.test(file));

const lists = allowlist as Record<string, string[]>;

describe('card-name ratchet', () => {
  it('lists exactly the scanned sources', () => {
    expect(Object.keys(lists).sort()).toEqual([...SOURCES].sort());
  });

  describe.each(SOURCES)('%s', (file) => {
    const found = nameLiterals(file);
    const allowed = [...(lists[file] ?? [])].sort();

    it('has no card-name literal missing from the allowlist', () => {
      const added = found.filter((n) => !allowed.includes(n));
      expect(added, 'new card-name literals; move the rule to the server instead of the client').toEqual([]);
    });

    it('has no allowlisted name that is gone from the source', () => {
      const stale = allowed.filter((n) => !found.includes(n));
      expect(stale, 'remove these names from cardNameAllowlist.json').toEqual([]);
    });
  });

  it('finds a name inside a longer string', () => {
    expect(titlesIn('Forbidden Orchard: Target opponent creates a token.')).toEqual(['Forbidden Orchard']);
    expect(titlesIn('Enchanted by Throne of the Grim Captain, then')).toEqual(['Throne of the Grim Captain,']);
    expect(titlesIn('Target opponent draws a card.')).toEqual([]);
  });

  it('has no card name inside a string anywhere in the game feature', () => {
    expect(gameSources.length).toBeGreaterThan(100);
    const found = gameSources.flatMap((file) =>
      literals(resolve(GAME_DIR, file)).flatMap(titlesIn).map((title) => `${file}: ${title}`));
    expect(found, 'take the name from the card, and put UI text in the i18n files').toEqual([]);
  });
});
