import { useEffect, useMemo, useState } from 'react';

import { isOwnBoardCard } from '../../../utils/boardCardKey';
import type { QueryCardSupportFn } from '../GameBoardCell/useCardSupportCommands';
import { hasRulesText, type LandManaContext } from '../SeatCard/manaIndicators';

/**
 * The player's own permanents that the client has no rules text for but the server says have a mana
 * ability (cockatrice-commander#1199), by card name, with the ability's key ('' for a printed ability).
 * A script-made "Treasure Token" is the usual case: Scryfall has no card of that
 * name and Cockatrice's tokens.xml is only there after a manual import, so the client can't tell it makes mana.
 * Each name is asked once a game, with a card id (the server needs it for a token), before the card is tapped,
 * so the tap can go to the server instead of being made by hand, addressed by the key a static granted.
 */
export function useServerManaSources(
  gameId: number | undefined,
  enabled: boolean,
  queryCardSupport: QueryCardSupportFn | null,
  context: Pick<LandManaContext, 'cardMetaByName' | 'ownBattlefield' | 'ownPlayerId'>,
): ReadonlyMap<string, string> {
  const [answers, setAnswers] = useState<{ gameId: number | undefined; byName: ReadonlyMap<string, string | null> }>(
    () => ({ gameId, byName: new Map() }),
  );
  const known = answers.gameId === gameId ? answers.byName : EMPTY;

  // One card per unread name: the server describes a script-made token by its card id (its name is no card).
  const unknown = useMemo(() => {
    const names = new Map<string, number | undefined>();
    for (const card of context.ownBattlefield) {
      if (!isOwnBoardCard(card, context.ownPlayerId)) {
        continue; // Another player's attached card: its id would name one of this player's cards.
      }
      const meta = context.cardMetaByName.get(card.name);
      // Only once the client's own lookup has finished (an entry, even an empty one) and found no text.
      if (!card.faceDown && card.name && meta && !known.has(card.name) && !hasRulesText(card, meta)) {
        if (!names.has(card.name)) {
          const cardId = Number(card.id);
          names.set(card.name, card.id !== undefined && Number.isFinite(cardId) ? cardId : undefined);
        }
      }
    }
    return [...names].sort(([a], [b]) => a.localeCompare(b));
  }, [context, known]);
  const unknownKey = unknown.map(([name]) => name).join('\u0000');

  useEffect(() => {
    if (!enabled || !queryCardSupport || gameId == null || unknown.length === 0) {
      return;
    }
    let live = true;
    void Promise.all(unknown.map(async ([cardName, cardId]) => {
      const support = await queryCardSupport(gameId, cardId !== undefined ? { cardName, cardId } : { cardName })
        .catch(() => null);
      // The key the static granted, or '' for a printed ability; null when there is no automated mana ability.
      const manaAbility = support?.abilities.find((ability) => ability.isManaAbility && ability.automated);
      return [cardName, manaAbility ? manaAbility.abilityKey : null] as const;
    })).then((results) => {
      if (!live) {
        return;
      }
      setAnswers((prev) => {
        const byName = new Map(prev.gameId === gameId ? prev.byName : EMPTY);
        results.forEach(([name, abilityKey]) => byName.set(name, abilityKey));
        return { gameId, byName };
      });
    });
    return () => {
      live = false;
    };
    // unknownKey stands for unknown: re-ask only when the set of unread names changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, queryCardSupport, gameId, unknownKey]);

  return useMemo(() => {
    const sources = new Map<string, string>();
    known.forEach((abilityKey, name) => {
      if (abilityKey != null) {
        sources.set(name, abilityKey);
      }
    });
    return sources;
  }, [known]);
}

/** Asked, but no automated mana ability (or no answer yet). */
const EMPTY: ReadonlyMap<string, string | null> = new Map();
