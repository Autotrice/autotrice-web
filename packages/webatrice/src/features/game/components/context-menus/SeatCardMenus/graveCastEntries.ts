/**
 * Graveyard cast keywords: Flashback, Escape, Harmonize and Mayhem are cast by moving the
 * card from the graveyard to the stack (see Command_ActivateAbility's vendor comment), so
 * the pile menu offers them as moves, not activations.
 */
export interface GraveCastAbility {
  kind: 'flashback' | 'escape' | 'harmonize' | 'mayhem';
  labelKey:
    | 'CardMenu.castFlashback'
    | 'CardMenu.castEscape'
    | 'CardMenu.castHarmonize'
    | 'CardMenu.castMayhem';
}

const GRAVE_CAST_KEYWORDS: readonly {
  kind: GraveCastAbility['kind'];
  labelKey: GraveCastAbility['labelKey'];
  pattern: RegExp;
}[] = [
  // A keyword line starts the line, so reminder text and "Flashback {2}{R}" match while
  // prose such as "return target card with flashback" does not. \b keeps "Flashbacked"
  // and other words that merely contain the keyword out.
  { kind: 'flashback', labelKey: 'CardMenu.castFlashback', pattern: /^\s*Flashback\b/im },
  { kind: 'escape', labelKey: 'CardMenu.castEscape', pattern: /^\s*Escape\b/im },
  { kind: 'harmonize', labelKey: 'CardMenu.castHarmonize', pattern: /^\s*Harmonize\b/im },
  { kind: 'mayhem', labelKey: 'CardMenu.castMayhem', pattern: /^\s*Mayhem\b/im },
];

/** The cast keywords on a card's oracle text, in a stable order (flashback, escape, harmonize, mayhem), once each. */
export function graveCastAbilities(text: string | undefined): GraveCastAbility[] {
  if (!text) {
    return [];
  }
  return GRAVE_CAST_KEYWORDS
    .filter(({ pattern }) => pattern.test(text))
    .map(({ kind, labelKey }) => ({ kind, labelKey }));
}
