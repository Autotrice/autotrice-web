import { useEffect, useMemo, useState } from 'react';

import { games } from '@cockatrice/datatrice';
import { ZoneName } from '@cockatrice/sockatrice';
import type { ServerInfo_Prompt } from '@cockatrice/sockatrice/generated';

import { lookupCardsCached, parseCod } from '@app/services';
import { useAppSelector } from '@app/store';

import { useGameId } from '../../components/ui/GameIdContext';
import { countDeckCreatureTypes, isCreatureTypePrompt } from './typeChoiceOrder';

const EMPTY_COUNTS: ReadonlyMap<string, number> = new Map();

/**
 * Creature-type counts for a type-choice prompt: the local deck's creature types plus the ones
 * on the local battlefield, keyed lower-case. Empty for every other prompt and while loading.
 */
export function useTypeChoiceOrder(prompt: ServerInfo_Prompt): ReadonlyMap<string, number> {
  const gameId = useGameId();
  const game = useAppSelector((state) => (gameId != null ? games.Selectors.getGame(state, gameId) : undefined));
  const isTypePrompt = isCreatureTypePrompt(prompt);
  const localPlayer = game?.localPlayerId != null ? game.players[game.localPlayerId] : undefined;
  const deckList = localPlayer?.deckList ?? '';
  const table = localPlayer?.zones[ZoneName.TABLE];

  const battlefieldNames = useMemo(
    () => (isTypePrompt && table
      ? table.order.flatMap((cardId) => {
        const name = table.byId[cardId]?.name;
        return name ? [name] : [];
      })
      : []),
    [isTypePrompt, table],
  );

  const deckCards = useMemo(() => {
    if (!isTypePrompt) {
      return [];
    }
    try {
      return parseCod(deckList).cards;
    } catch {
      // An empty or malformed deck list simply contributes no counts.
      return [];
    }
  }, [deckList, isTypePrompt]);

  const names = useMemo(
    () => [...new Set([...deckCards.map((card) => card.name), ...battlefieldNames])],
    [deckCards, battlefieldNames],
  );

  const [counts, setCounts] = useState<ReadonlyMap<string, number>>(EMPTY_COUNTS);

  useEffect(() => {
    setCounts(EMPTY_COUNTS);
    if (names.length === 0) {
      return undefined;
    }
    const controller = new AbortController();
    lookupCardsCached(names, controller.signal)
      .then((lookups) => {
        if (!controller.signal.aborted) {
          setCounts(countDeckCreatureTypes(deckCards, battlefieldNames, lookups));
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setCounts(EMPTY_COUNTS);
        }
      });
    return () => controller.abort();
  }, [names, deckCards, battlefieldNames]);

  return isTypePrompt ? counts : EMPTY_COUNTS;
}
