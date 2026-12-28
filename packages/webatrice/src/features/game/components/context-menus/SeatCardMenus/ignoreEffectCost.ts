/**
 * The mana a permanent lets any player pay to ignore its ban on searching libraries (Leonin Arbiter), as "{2}"; null for
 * every other card. Read from the rules text, as the server does not list this payment with the card's abilities. Only a
 * plain amount counts: the server takes no other payment for it.
 */
export function ignoreSearchBanCost(text: string | undefined): string | null {
  const match = /\bcan['\u2019]t search libraries\.\s+any player may pay (\{\d+\}) for that player to ignore this effect\b/i
    .exec(text ?? '');
  return match ? match[1] : null;
}
