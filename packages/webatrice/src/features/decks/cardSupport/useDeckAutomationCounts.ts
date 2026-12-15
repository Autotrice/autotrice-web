import { useMemo } from 'react';

import { countAutomation, playedCardNames, type DeckAutomationCount } from './deckAutomation';
import { useDeckCardSupport } from './useDeckCardSupport';

/**
 * Each listed deck's automation count, by deck id (cockatrice-commander#1196), from the deck documents the list has
 * loaded. Every deck's cards go to the server together; decks without an answer yet are absent.
 */
export function useDeckAutomationCounts(
  documents: ReadonlyMap<number, string>,
  enabled = true,
): ReadonlyMap<number, DeckAutomationCount> {
  const namesByDeck = useMemo(() => {
    const out = new Map<number, string[]>();
    documents.forEach((xml, deckId) => out.set(deckId, playedCardNames(xml)));
    return out;
  }, [documents]);
  const allNames = useMemo(() => [...new Set([...namesByDeck.values()].flat())], [namesByDeck]);
  const verdicts = useDeckCardSupport(allNames, enabled);
  return useMemo(() => {
    const out = new Map<number, DeckAutomationCount>();
    if (!verdicts) {
      return out;
    }
    namesByDeck.forEach((names, deckId) => {
      const count = countAutomation(names, verdicts);
      if (count) {
        out.set(deckId, count);
      }
    });
    return out;
  }, [namesByDeck, verdicts]);
}
