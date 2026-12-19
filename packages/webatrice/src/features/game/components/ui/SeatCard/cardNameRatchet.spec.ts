import { readFileSync } from 'node:fs';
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
 */

const UI_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const SOURCES = [
  'SeatCard/manaIndicators.ts',
  'SeatCard/landStatics.ts',
  'SeatCard/counterRules.ts',
  'SeatCard/enchantressRules.ts',
  'SeatCard/landSearchRules.ts',
  'PlayerBoard/useCounterManipulation.ts',
  'PlayerBoard/useEnchantressPayoffs.ts',
  'PlayerBoard/useLandSearch.ts',
];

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
  'each land', 'all lands', 'nonbasic lands', 'lands you control', 'enchanted land',
  'every', 'nonbasic', 'own', 'enchanted', 'fixed', 'chosen', 'one', 'two', 'three',
  // the generic counter word of a "Remove X counters" cost (storage lands)
  'counter',
]);

function nameLiterals(relPath: string): string[] {
  const text = readFileSync(resolve(UI_DIR, relPath), 'utf8');
  const sf = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true);
  const found = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isLiteralTypeNode(node) || ts.isJsxAttribute(node)) {
      return;
    }
    if (ts.isStringLiteralLike(node) && NAME_SHAPE.test(node.text) && !NON_NAME_WORDS.has(node.text)) {
      found.add(node.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...found].sort();
}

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
});
