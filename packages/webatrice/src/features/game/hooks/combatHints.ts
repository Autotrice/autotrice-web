/**
 * Client-side legality hints for combat. Hints only dim, outline and explain: they never block a
 * click, and the server stays the authority (CBX-S2 would make them exact). They use fields the card
 * already carries, so Defender / CantAttack / flying are not known here.
 */
export type HintReason = 'tapped' | 'summoningSick' | 'notCreature';

export interface HintCard {
  tapped: boolean;
  summoningSick?: boolean;
  /** Effective haste (printed, granted by a static or until end of turn): a sick creature with it may attack. */
  hasHaste?: boolean;
  /** P/T text; a permanent without one is treated as not a creature. */
  pt?: string;
  faceDown?: boolean;
}

export interface CombatHint {
  legal: boolean;
  reason?: HintReason;
}

const LEGAL: CombatHint = { legal: true };

function creatureReason(card: HintCard): HintReason | undefined {
  // A face-down creature carries its P/T too (manifest, morph); only an empty one is a non-creature.
  return (card.pt ?? '').trim() === '' ? 'notCreature' : undefined;
}

/**
 * The P/T a hint judges a card by: the server's, else the printed one when the card is printed as a creature.
 * A creature can reach the battlefield without the server recording a P/T (webatrice #133); the card face
 * still shows the printed one, so the hint must not call it a non-creature.
 */
export function hintPT(serverPT: string | undefined, printed: { creature: boolean; pt?: string }): string | undefined {
  if ((serverPT ?? '').trim() !== '') {
    return serverPT;
  }
  return printed.creature ? printed.pt : undefined;
}

export function attackerHint(card: HintCard): CombatHint {
  const reason = creatureReason(card) ?? (card.tapped ? 'tapped' : isSummoningSick(card) ? 'summoningSick' : undefined);
  return reason ? { legal: false, reason } : LEGAL;
}

/**
 * A creature that came under its controller's control this turn and lacks haste
 * (rule 302.6): the server tracks it as `summoning_sick`, and `has_haste` is the
 * live haste form. Shared by the combat hints and the multi-card attack pick so
 * both judge sickness the same way.
 */
export function isSummoningSick(card: { summoningSick?: boolean; hasHaste?: boolean }): boolean {
  return !!card.summoningSick && !card.hasHaste;
}

export function blockerHint(card: HintCard): CombatHint {
  const reason = creatureReason(card) ?? (card.tapped ? 'tapped' : undefined);
  return reason ? { legal: false, reason } : LEGAL;
}
